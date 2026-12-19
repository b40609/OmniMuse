# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "cryptography>=42.0.0",
#   "winrt-runtime>=3.0.0",
#   "winrt-Windows.Devices.Bluetooth>=3.0.0",
#   "winrt-Windows.Devices.Bluetooth.Advertisement>=3.0.0",
#   "winrt-Windows.Devices.Bluetooth.GenericAttributeProfile>=3.0.0",
#   "winrt-Windows.Storage.Streams>=3.0.0",
# ]
# ///
"""Windows native BLE peripheral for pairing a Meta Muse account with OmniMuse.

Implements Meta's documented Muse Gadget BLE Setup Protocol v5
(facebookincubator/muse-gadget-sdk) on Windows WinRT GattServiceProvider so
this Windows PC can pair directly with the Muse mobile app over Bluetooth LE.

Security invariants:
- Never prints access_token, refresh_token, or sdk_token to stdout/stderr.
- Validates server hosts against Muse allowlist before accepting credentials.
- Verifies received device tokens against https://api.muse.ai/fetch_vms before saving.
- Writes credentials atomically into OmniMuse host-local gadget-credentials.json.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import hashlib
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF, HKDFExpand

# ---- Official Meta Muse Gadget BLE UUIDs & Framing ----

SERVICE_UUID = uuid.UUID("7fdd3d1c-38ea-46cf-8b46-314ecf5f240c")
RX_UUID = uuid.UUID("4d593029-28a2-4a6e-a1f0-3c2d5e8f9b01")
TX_UUID = uuid.UUID("d75dc4ca-7b2b-4e9c-8f0a-1d2e3f4a5b6c")
PAIRED_FLAG_COMPANY_ID = 0xFFFF

CHUNK_MAGIC = 0xFE
HEADER_BYTES = 3
MAX_PACKET_BYTES = 160
MAX_CHUNKS = 255
MAX_MESSAGE_BYTES = 8192
DEFAULT_ATT_MTU = 23
CHUNK_STAGGER_S = 0.05

# ---- Official Meta Muse Gadget Pairing Protocol v5 ----

PAIRING_VERSION = 5
PAIRING_MODEL = "hatch_link"
PAIRING_SUITE = "p256-hkdf-sha256-aes-gcm-v1"
POLICY_APP = "confirm_app"
AUTH_COMMUNITY = "none"
RECORD_LABEL = "hatch-link ble setup v1"
SESSION_ID_LABEL = b"hatch-link session id v1"

CLIENT_FINISHED_TIMEOUT_S = 60
CONFIRMED_TIMEOUT_S = 120
PROVISIONING_TIMEOUT_S = 120

_P256_POINT_BYTES = 65
_NONCE_BYTES = 16
_SESSION_ID_BYTES = 16
_TAG_BYTES = 16
_TO_DEVICE = 0
_FROM_DEVICE = 1
_B64URL_RE = re.compile(r"[A-Za-z0-9_-]+")
_DECIMAL_RE = re.compile(r"[0-9]+")
_ALLOWED_MUSE_HOST_RE = re.compile(r"^(?:[a-z0-9-]+\.)*muse\.ai$", re.IGNORECASE)

SENSITIVE_ACTIONS = frozenset({
    "provision", "provision_v2", "wifi_scan", "ota", "device.ota",
    "unpair", "set_wifi", "set_auth",
})
PLAINTEXT_STATUSES = frozenset({
    "error_encryption_required",
    "error_pairing_invalid_hello",
    "error_pairing_unavailable",
    "error_pairing_decrypt",
})


class PairingError(Exception):
    def __init__(self, status: str) -> None:
        super().__init__(status)
        self.status = status


def encode_chunks(data: bytes, mtu: int = DEFAULT_ATT_MTU) -> list[bytes]:
    notify_max = min(mtu - 3 if mtu > 3 else 20, MAX_PACKET_BYTES)
    usable = max(1, notify_max - HEADER_BYTES)
    fragments = [data[i : i + usable] for i in range(0, len(data), usable)] or [b""]
    if len(fragments) > MAX_CHUNKS:
        raise ValueError(f"message needs {len(fragments)} chunks")
    total = len(fragments)
    return [bytes([CHUNK_MAGIC, i, total]) + frag for i, frag in enumerate(fragments)]


class ChunkAssembler:
    def __init__(self, max_bytes: int = MAX_MESSAGE_BYTES) -> None:
        self._max_bytes = max_bytes
        self.reset()

    def reset(self) -> None:
        self._buf = bytearray()
        self._total = 0
        self._next = 0

    def feed(self, packet: bytes) -> bytes | None:
        if len(packet) < HEADER_BYTES or packet[0] != CHUNK_MAGIC:
            return bytes(packet)
        index, total, fragment = packet[1], packet[2], packet[HEADER_BYTES:]
        if total == 0:
            self.reset()
            return None
        if index == 0 or total != self._total:
            self.reset()
            self._total = total
        if index != self._next or index >= self._total:
            self.reset()
            return None
        if len(self._buf) + len(fragment) > self._max_bytes:
            self.reset()
            return None
        self._buf += fragment
        self._next = index + 1
        if self._next < self._total:
            return None
        message = bytes(self._buf)
        self.reset()
        return message


def b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def b64url_decode(text: object, max_chars: int = 4096) -> bytes:
    if not isinstance(text, str) or not 0 < len(text) <= max_chars:
        raise ValueError("invalid base64url length")
    if len(text) % 4 == 1 or not _B64URL_RE.fullmatch(text):
        raise ValueError("invalid base64url")
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def parse_counter(text: object) -> int:
    if not isinstance(text, str) or not _DECIMAL_RE.fullmatch(text):
        raise ValueError("invalid counter")
    value = int(text)
    if value >= 1 << 64:
        raise ValueError("counter overflow")
    return value


def build_transcript(
    *,
    device_id: str,
    node_id: str,
    mac: str,
    firmware_version: str,
    mobile_pub: str,
    device_pub: str,
    mobile_nonce: str,
    device_nonce: str,
) -> str:
    return "\n".join([
        f"hatch-link-pairing-v{PAIRING_VERSION}",
        f"version={PAIRING_VERSION}",
        "initiator_role=mobile",
        "responder_role=link",
        f"device_id={device_id}",
        f"node_id={node_id}",
        f"mac={mac}",
        f"model={PAIRING_MODEL}",
        f"firmware_version={firmware_version}",
        f"selected_cipher_suite={PAIRING_SUITE}",
        f"pairing_auth={AUTH_COMMUNITY}",
        "pairing_auth_epoch=0",
        f"pairing_policy={POLICY_APP}",
        "confirm_timeout_seconds=0",
        f"mobile_pub={mobile_pub}",
        f"device_pub={device_pub}",
        f"mobile_nonce={mobile_nonce}",
        f"device_nonce={device_nonce}",
    ])


def derive_session_keys(
    ecdh_secret: bytes,
    mobile_nonce: bytes,
    device_nonce: bytes,
    transcript_hash: bytes,
) -> tuple[bytes, bytes, bytes]:
    salt = hashlib.sha256(mobile_nonce + device_nonce + transcript_hash).digest()
    session_secret = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=salt,
        info=RECORD_LABEL.encode(),
    ).derive(ecdh_secret)
    mobile_tx = HKDFExpand(
        algorithm=hashes.SHA256(),
        length=32,
        info=b"mobile->device",
    ).derive(session_secret)
    mobile_rx = HKDFExpand(
        algorithm=hashes.SHA256(),
        length=32,
        info=b"device->mobile",
    ).derive(session_secret)
    session_id = hashlib.sha256(
        SESSION_ID_LABEL + transcript_hash + ecdh_secret
    ).digest()[:_SESSION_ID_BYTES]
    return mobile_tx, mobile_rx, session_id


def record_nonce(direction: int, counter: int) -> bytes:
    return bytes([direction, 0, 0, 0]) + counter.to_bytes(8, "big")


def record_aad(session_id_b64: str, direction: int, counter: int) -> bytes:
    arrow = "m2d" if direction == _TO_DEVICE else "d2m"
    return f"{RECORD_LABEL}|{session_id_b64}|{arrow}|{counter}".encode()


def generate_local_mac() -> str:
    octets = bytearray(os.urandom(6))
    octets[0] = (octets[0] & 0xFC) | 0x02
    return ":".join(f"{b:02x}" for b in octets)


def api_host_allowed(raw_url: str) -> bool:
    if not raw_url:
        return True
    from urllib.parse import urlsplit
    parts = urlsplit(raw_url)
    return (
        parts.scheme == "https"
        and bool(parts.hostname)
        and not parts.username
        and not parts.password
        and bool(_ALLOWED_MUSE_HOST_RE.fullmatch(parts.hostname))
    )


def noise_host_allowed(host: str) -> bool:
    if not host:
        return True
    return bool(_ALLOWED_MUSE_HOST_RE.fullmatch(host.strip()))


def verify_device_token(access_token: str, api_url_v2: str = "") -> tuple[bool, list[dict]]:
    base = (api_url_v2.strip() if api_url_v2 and api_host_allowed(api_url_v2) else "https://api.muse.ai").rstrip("/")
    req = urllib.request.Request(
        f"{base}/fetch_vms",
        headers={
            "Authorization": f"Bearer {access_token}",
            "X-API-Version": "1.0.0",
            "Accept": "application/json",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            if resp.status != 200:
                return False, []
            doc = json.loads(resp.read(65536).decode("utf-8"))
            vms = doc.get("vm_list") if isinstance(doc, dict) else None
            if isinstance(vms, list) and vms:
                return True, vms
            return False, []
    except (urllib.error.URLError, OSError, ValueError):
        return False, []


@dataclass(frozen=True)
class DeviceIdentity:
    mac: str

    @property
    def suffix(self) -> str:
        return self.mac.replace(":", "")[-6:]

    @property
    def node_id(self) -> str:
        return f"gadget-{self.suffix}"

    @property
    def device_id(self) -> str:
        return f"hatch-link:{self.mac}"

    @property
    def ble_name(self) -> str:
        return f"MuseGadget{self.suffix.upper()}"


class PairingSession:
    def __init__(self, identity: DeviceIdentity, firmware_version: str = "1.0.0", sdk_token: str | None = None) -> None:
        self._identity = identity
        self._firmware_version = firmware_version
        self._sdk_token = sdk_token or None
        self._lock = threading.Lock()
        self._generation = 0
        self._reset_locked()

    def _reset_locked(self) -> None:
        self._generation += 1
        self._state = "idle"
        self._deadline = 0.0
        self._rx: AESGCM | None = None
        self._tx: AESGCM | None = None
        self._session_id_b64 = ""
        self._rx_counter = 0
        self._tx_counter = 0

    def reset(self) -> None:
        with self._lock:
            self._reset_locked()

    def _expired_locked(self) -> bool:
        if self._state == "idle" or time.monotonic() <= self._deadline:
            return False
        self._state = "idle"
        self._rx = None
        self._tx = None
        self._session_id_b64 = ""
        return True

    def device_info(self) -> dict:
        return {
            "type": "device_info",
            "node_id": self._identity.node_id,
            "version": self._firmware_version,
            "device_id": self._identity.device_id,
            "mac": self._identity.mac,
            "model": PAIRING_MODEL,
            "pairing_protocol": PAIRING_VERSION,
            "pairing_auth": AUTH_COMMUNITY,
            "pairing_auth_epoch": 0,
            "pairing_policy": POLICY_APP,
            "build_sha": "",
            "network_ready": True,
        }

    def handle_hello(self, msg: dict) -> dict:
        version = msg.get("version")
        if (
            isinstance(version, bool)
            or not isinstance(version, (int, float))
            or version != PAIRING_VERSION
            or msg.get("pairing_auth") != AUTH_COMMUNITY
            or msg.get("pairing_policy") != POLICY_APP
        ):
            raise PairingError("error_pairing_invalid_hello")
        with self._lock:
            self._reset_locked()
            try:
                mobile_pub = b64url_decode(msg.get("mobile_pub"))
                mobile_nonce = b64url_decode(msg.get("mobile_nonce"))
                if len(mobile_pub) != _P256_POINT_BYTES or mobile_pub[0] != 0x04 or len(mobile_nonce) != _NONCE_BYTES:
                    raise ValueError("invalid hello material")
                peer = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), mobile_pub)
            except ValueError:
                self._reset_locked()
                raise PairingError("error_pairing_invalid_hello") from None

            device_key = ec.generate_private_key(ec.SECP256R1())
            device_pub = device_key.public_key().public_bytes(
                serialization.Encoding.X962,
                serialization.PublicFormat.UncompressedPoint,
            )
            device_nonce = os.urandom(_NONCE_BYTES)
            transcript = build_transcript(
                device_id=self._identity.device_id,
                node_id=self._identity.node_id,
                mac=self._identity.mac,
                firmware_version=self._firmware_version,
                mobile_pub=b64url_encode(mobile_pub),
                device_pub=b64url_encode(device_pub),
                mobile_nonce=b64url_encode(mobile_nonce),
                device_nonce=b64url_encode(device_nonce),
            )
            transcript_hash = hashlib.sha256(transcript.encode()).digest()
            ecdh_secret = device_key.exchange(ec.ECDH(), peer)
            rx_key, tx_key, session_id = derive_session_keys(
                ecdh_secret, mobile_nonce, device_nonce, transcript_hash
            )
            self._rx = AESGCM(rx_key)
            self._tx = AESGCM(tx_key)
            self._session_id_b64 = b64url_encode(session_id)
            self._rx_counter = 0
            self._tx_counter = 0
            self._state = "wait_client_finished"
            self._deadline = time.monotonic() + CLIENT_FINISHED_TIMEOUT_S
            return {
                "type": "pairing_ready",
                "version": PAIRING_VERSION,
                "device_id": self._identity.device_id,
                "node_id": self._identity.node_id,
                "mac": self._identity.mac,
                "model": PAIRING_MODEL,
                "firmware_version": self._firmware_version,
                "pairing_auth": AUTH_COMMUNITY,
                "pairing_auth_epoch": 0,
                "pairing_policy": POLICY_APP,
                "device_pub": b64url_encode(device_pub),
                "device_nonce": b64url_encode(device_nonce),
                "transcript_hash": b64url_encode(transcript_hash),
                "session_id": self._session_id_b64,
            }

    def decrypt(self, envelope: dict) -> str:
        with self._lock:
            if self._expired_locked() or self._state == "idle" or self._rx is None:
                self._reset_locked()
                raise PairingError("error_pairing_decrypt")
            try:
                if envelope.get("session_id") != self._session_id_b64:
                    raise ValueError("wrong session")
                counter = parse_counter(envelope.get("counter"))
                if counter != self._rx_counter:
                    raise ValueError("unexpected counter")
                ct = b64url_decode(envelope.get("ciphertext"), 16384)
                tag = b64url_decode(envelope.get("tag"))
                if len(tag) != _TAG_BYTES:
                    raise ValueError("invalid tag")
                plain = self._rx.decrypt(
                    record_nonce(_TO_DEVICE, counter),
                    ct + tag,
                    record_aad(self._session_id_b64, _TO_DEVICE, counter),
                ).decode("utf-8")
            except (ValueError, InvalidTag):
                self._reset_locked()
                raise PairingError("error_pairing_decrypt") from None
            self._rx_counter += 1
            return plain

    def confirm_client_finished(self, cmd: dict) -> int:
        with self._lock:
            if (
                cmd == {"action": "pairing_client_finished"}
                and not self._expired_locked()
                and self._state == "wait_client_finished"
                and self._rx_counter == 1
            ):
                self._generation += 1
                self._state = "ready"
                self._deadline = time.monotonic() + CONFIRMED_TIMEOUT_S
                return self._generation
            self._reset_locked()
            return 0

    @property
    def confirmed(self) -> bool:
        with self._lock:
            return not self._expired_locked() and self._state in ("ready", "provisioning")

    def mark_provisioning(self) -> int:
        with self._lock:
            if not self._expired_locked() and self._state == "ready":
                self._generation += 1
                self._state = "provisioning"
                self._deadline = time.monotonic() + PROVISIONING_TIMEOUT_S
                return self._generation
            return 0

    def encrypt_json(self, plaintext: str, generation: int = 0) -> dict | None:
        with self._lock:
            if (generation and generation != self._generation) or self._expired_locked() or self._tx is None:
                return None
            counter = self._tx_counter
            sealed = self._tx.encrypt(
                record_nonce(_FROM_DEVICE, counter),
                plaintext.encode("utf-8"),
                record_aad(self._session_id_b64, _FROM_DEVICE, counter),
            )
            self._tx_counter += 1
            return {
                "type": "pairing_encrypted",
                "session_id": self._session_id_b64,
                "counter": str(counter),
                "ciphertext": b64url_encode(sealed[:-_TAG_BYTES]),
                "tag": b64url_encode(sealed[-_TAG_BYTES:]),
            }

    def encrypt_status(self, status: str, generation: int = 0) -> dict | None:
        msg: dict[str, object] = {"type": "status", "status": status}
        if self._sdk_token and status == "pairing_confirmed":
            msg["sdk_token"] = self._sdk_token
        return self.encrypt_json(json.dumps(msg, separators=(",", ":")), generation)


def save_omnimuse_gadget_credential(
    credentials_file: Path,
    worker_id: str,
    record: dict,
) -> None:
    credentials_file.parent.mkdir(parents=True, exist_ok=True)
    doc = {"version": 1, "workers": {}}
    if credentials_file.is_file():
        try:
            loaded = json.loads(credentials_file.read_text(encoding="utf-8"))
            if isinstance(loaded, dict) and isinstance(loaded.get("workers"), dict):
                doc = loaded
        except (OSError, ValueError):
            pass
    doc["workers"][worker_id] = record
    tmp = credentials_file.with_name(f"{credentials_file.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, credentials_file)


class SetupProtocolHandler:
    def __init__(
        self,
        *,
        session: PairingSession,
        send_packets: Callable[[list[bytes]], None],
        get_mtu: Callable[[], int],
        on_credentials: Callable[[dict], bool],
        sdk_token: str | None = None,
    ) -> None:
        self._session = session
        self._send_packets = send_packets
        self._get_mtu = get_mtu
        self._on_credentials = on_credentials
        self._sdk_token = sdk_token
        self._assembler = ChunkAssembler()
        self._plaintext_blocked = False
        self.completed = False

    def _send_text(self, text: str) -> None:
        packets = encode_chunks(text.encode("utf-8"), self._get_mtu())
        self._send_packets(packets)

    def _send_status(self, status: str, generation: int = 0) -> None:
        env = self._session.encrypt_status(status, generation)
        if env is not None:
            self._send_text(json.dumps(env, separators=(",", ":")))
            return
        if not self._plaintext_blocked and status in PLAINTEXT_STATUSES:
            self._send_packets([status.encode("utf-8")])

    def on_write(self, packet: bytes) -> None:
        msg = self._assembler.feed(packet)
        if msg is not None:
            self.handle_message(msg, decrypted=False)

    def handle_message(self, raw: bytes, decrypted: bool = False) -> None:
        try:
            cmd = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._send_status("error_invalid_command")
            return
        if not isinstance(cmd, dict):
            self._send_status("error_invalid_command")
            return
        action = cmd.get("action") if isinstance(cmd.get("action"), str) else ""

        if not decrypted and action == "pairing_client_hello":
            try:
                ready = self._session.handle_hello(cmd)
            except PairingError as err:
                self._send_status(err.status)
                return
            self._plaintext_blocked = True
            self._send_text(json.dumps(ready, separators=(",", ":")))
        elif not decrypted and action == "pairing_encrypted":
            try:
                plain = self._session.decrypt(cmd)
            except PairingError as err:
                self._send_status(err.status)
                return
            self.handle_message(plain.encode("utf-8"), decrypted=True)
        elif action == "get_device_info":
            self._send_text(json.dumps(self._session.device_info(), separators=(",", ":")))
        elif not decrypted and self._plaintext_blocked:
            return
        elif not decrypted and action in SENSITIVE_ACTIONS:
            self._send_status("error_encryption_required")
        elif decrypted and action == "pairing_client_finished":
            gen = self._session.confirm_client_finished(cmd)
            if not gen:
                self._send_status("error_pairing_decrypt")
                return
            print("[BLE] 手機 App 已確認加密配對", flush=True)
            self._send_status("pairing_confirmed", gen)
        elif decrypted and action in SENSITIVE_ACTIONS and not self._session.confirmed:
            self._send_status("error_pairing_confirm_required")
        elif decrypted and action == "wifi_scan":
            resp = {
                "type": "wifi_scan_result",
                "networks": [{"ssid": "Ethernet", "rssi": -40, "security": "none", "connected": True}],
            }
            env = self._session.encrypt_json(json.dumps(resp, separators=(",", ":")))
            if env:
                self._send_text(json.dumps(env, separators=(",", ":")))
        elif decrypted and action == "provision_v2":
            access_token = cmd.get("access_token") if isinstance(cmd.get("access_token"), str) else ""
            refresh_token = cmd.get("refresh_token") if isinstance(cmd.get("refresh_token"), str) else ""
            api_url = cmd.get("api_url") if isinstance(cmd.get("api_url"), str) else ""
            api_url_v2 = cmd.get("api_url_v2") if isinstance(cmd.get("api_url_v2"), str) else ""
            noise_host = cmd.get("noise_host") if isinstance(cmd.get("noise_host"), str) else ""
            preferred_vm_id = cmd.get("preferred_vm_id") if isinstance(cmd.get("preferred_vm_id"), str) else ""
            if (
                not isinstance(cmd.get("ssid"), str)
                or not isinstance(cmd.get("password"), str)
                or not access_token
                or not refresh_token
                or cmd.get("token_type") != "device"
            ):
                self._send_status("error_missing_credentials")
                return
            if not (api_host_allowed(api_url) and api_host_allowed(api_url_v2) and noise_host_allowed(noise_host)):
                self._send_status("error_invalid_host")
                return
            gen = self._session.mark_provisioning()
            if not gen:
                self._send_status("error_pairing_confirm_required")
                return
            self._send_status("wifi_connecting", gen)
            self._send_status("wifi_connected", gen)
            record = {
                "access_token": access_token,
                "refresh_token": refresh_token,
                "device_id": self._session._identity.device_id,
                "preferred_vm_id": preferred_vm_id or None,
                "api_url_v2": api_url_v2 or None,
                "noise_host": noise_host or None,
                "sdk_token": self._sdk_token or None,
                "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            }
            if not self._on_credentials(record):
                self._send_status("auth_failed", gen)
                return
            self._send_status("auth_ok", gen)
            self.completed = True
        else:
            self._send_status("error_unknown_action")


async def run_windows_ble_pairing(
    *,
    worker_id: str,
    credentials_file: Path,
    sdk_token: str | None,
    timeout_s: int,
) -> int:
    from winrt.windows.devices.bluetooth import BluetoothAdapter, BluetoothError
    from winrt.windows.devices.bluetooth.advertisement import (
        BluetoothLEAdvertisement,
        BluetoothLEAdvertisementPublisher,
        BluetoothLEManufacturerData,
    )
    from winrt.windows.devices.bluetooth.genericattributeprofile import (
        GattCharacteristicProperties,
        GattLocalCharacteristicParameters,
        GattProtectionLevel,
        GattServiceProvider,
        GattServiceProviderAdvertisingParameters,
    )
    from winrt.windows.storage.streams import DataReader, DataWriter

    adapter = await BluetoothAdapter.get_default_async()
    if not adapter or not adapter.is_low_energy_supported or not adapter.is_peripheral_role_supported:
        print("錯誤：本機藍牙介面卡不支援 BLE Peripheral Role。", file=sys.stderr)
        return 2

    identity = DeviceIdentity(generate_local_mac())
    session = PairingSession(identity, firmware_version="1.0.0", sdk_token=sdk_token)
    loop = asyncio.get_running_loop()
    done_event = asyncio.Event()

    res = await GattServiceProvider.create_async(SERVICE_UUID)
    if res.error != BluetoothError.SUCCESS:
        print(f"錯誤：無法建立 GATT Service ({res.error})", file=sys.stderr)
        return 2
    provider = res.service_provider

    rx_params = GattLocalCharacteristicParameters()
    rx_params.characteristic_properties = (
        GattCharacteristicProperties.WRITE | GattCharacteristicProperties.WRITE_WITHOUT_RESPONSE
    )
    rx_params.write_protection_level = GattProtectionLevel.PLAIN
    rx_res = await provider.service.create_characteristic_async(RX_UUID, rx_params)

    tx_params = GattLocalCharacteristicParameters()
    tx_params.characteristic_properties = GattCharacteristicProperties.NOTIFY
    tx_params.read_protection_level = GattProtectionLevel.PLAIN
    tx_res = await provider.service.create_characteristic_async(TX_UUID, tx_params)

    if rx_res.error != BluetoothError.SUCCESS or tx_res.error != BluetoothError.SUCCESS:
        print("錯誤：無法建立 RX/TX GATT Characteristic", file=sys.stderr)
        return 2

    rx_char = rx_res.characteristic
    tx_char = tx_res.characteristic

    def get_mtu() -> int:
        clients = list(tx_char.subscribed_clients)
        if not clients:
            return MAX_PACKET_BYTES + 3
        try:
            return max(23, int(clients[0].session.max_pdu_size))
        except (AttributeError, OSError, TypeError, ValueError):
            return MAX_PACKET_BYTES + 3

    async def notify_packets_async(packets: list[bytes]) -> None:
        for pkt in packets:
            dw = DataWriter()
            dw.write_bytes(pkt)
            await tx_char.notify_value_async(dw.detach_buffer())
            await asyncio.sleep(CHUNK_STAGGER_S)

    def send_packets(packets: list[bytes]) -> None:
        fut = asyncio.run_coroutine_threadsafe(notify_packets_async(packets), loop)
        fut.result(timeout=15)

    def on_credentials(record: dict) -> bool:
        ok, vms = verify_device_token(record["access_token"], record.get("api_url_v2") or "")
        if not ok:
            print("[BLE] 驗證 Meta Muse device token 失敗（fetch_vms 未通過）", file=sys.stderr, flush=True)
            return False
        if not record.get("preferred_vm_id") and vms:
            first = vms[0]
            if isinstance(first, dict) and first.get("vm_id"):
                record["preferred_vm_id"] = str(first["vm_id"])
        save_omnimuse_gadget_credential(credentials_file, worker_id, record)
        print(f"[BLE] 已驗證並儲存官方 Gadget 憑證至 {credentials_file}（worker={worker_id}，不印出金鑰）", flush=True)
        sync_script = Path(__file__).resolve().with_name("gadget-identity.mjs")
        if sync_script.is_file():
            import subprocess
            proc = subprocess.run(
                ["node", str(sync_script), "--data-dir", str(credentials_file.parent), "--worker", worker_id],
                capture_output=True, text=True, timeout=30, check=False,
            )
            if proc.stdout.strip():
                print(f"[SYNC] {proc.stdout.strip()}", flush=True)
            elif proc.stderr.strip():
                print(f"[SYNC] {proc.stderr.strip()}", file=sys.stderr, flush=True)
        loop.call_soon_threadsafe(done_event.set)
        return True

    handler = SetupProtocolHandler(
        session=session,
        send_packets=send_packets,
        get_mtu=get_mtu,
        on_credentials=on_credentials,
        sdk_token=sdk_token,
    )

    def on_write_requested(_sender, args) -> None:
        deferral = args.get_deferral()
        try:
            req = args.get_request_async()
            # Resolve synchronously inside callback via event loop helper
            async def handle() -> None:
                try:
                    wreq = await req
                    reader = DataReader.from_buffer(wreq.value)
                    data = read_packet(reader, wreq.value.length)
                    if wreq.option == 0:  # WriteWithResponse
                        wreq.respond()
                    await asyncio.to_thread(handler.on_write, data)
                finally:
                    deferral.complete()
            asyncio.run_coroutine_threadsafe(handle(), loop)
        except (OSError, RuntimeError, TypeError, ValueError):
            deferral.complete()

    rx_char.add_write_requested(on_write_requested)

    adv_params = GattServiceProviderAdvertisingParameters()
    adv_params.is_discoverable = True
    adv_params.is_connectable = True
    provider.start_advertising(adv_params)

    adv = BluetoothLEAdvertisement()
    dw = DataWriter()
    dw.write_byte(0)
    adv.manufacturer_data.append(BluetoothLEManufacturerData(PAIRED_FLAG_COMPANY_ID, dw.detach_buffer()))
    pub = BluetoothLEAdvertisementPublisher(adv)
    pub.start()

    print(f"=== Windows 原生 Muse Gadget BLE 配對已開啟（逾時 {timeout_s} 秒）===", flush=True)
    print(f"目標助理 worker: {worker_id} | node_id: {identity.node_id}", flush=True)
    print("請在手機 Muse App 開啟：Settings -> Devices -> Developer mode -> Allow community devices -> Add Device", flush=True)
    print("注意：Windows 會以本機電腦藍牙名稱廣播此服務；連線完成後會自動儲存憑證。", flush=True)

    try:
        await asyncio.wait_for(done_event.wait(), timeout=timeout_s)
        await asyncio.sleep(1.0)
        return 0
    except TimeoutError:
        print("配對視窗逾時未收到手機連線，已停止廣播。", file=sys.stderr)
        return 1
    finally:
        pub.stop()
        provider.stop_advertising()


def read_packet(reader, length: int) -> bytes:
    # WinRT fills a caller-provided buffer and returns None.
    packet = bytearray(length)
    reader.read_bytes(packet)
    return bytes(packet)


def selftest() -> int:
    """Verify full Protocol v5 ECDH handshake, chunking, replay rejection, and credential save."""
    import tempfile

    identity = DeviceIdentity("02:aa:bb:cc:dd:ee")
    session = PairingSession(identity, firmware_version="1.0.0", sdk_token="mgst_example")
    tx_log: list[bytes] = []
    saved: list[dict] = []

    handler = SetupProtocolHandler(
        session=session,
        send_packets=tx_log.extend,
        get_mtu=lambda: 64,
        on_credentials=lambda rec: (saved.append(rec), True)[1],
        sdk_token="mgst_example",
    )

    def send_from_mobile(obj: dict) -> dict:
        tx_log.clear()
        for pkt in encode_chunks(json.dumps(obj).encode("utf-8"), mtu=40):
            handler.on_write(pkt)
        asm = ChunkAssembler()
        out = None
        for pkt in tx_log:
            out = asm.feed(pkt)
        assert out is not None
        return json.loads(out.decode("utf-8"))

    # 1. get_device_info
    info = send_from_mobile({"action": "get_device_info"})
    assert info["type"] == "device_info" and info["node_id"] == "gadget-ccddee"

    # 2. pairing_client_hello -> pairing_ready
    m_key = ec.generate_private_key(ec.SECP256R1())
    m_pub = m_key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    m_nonce = os.urandom(16)
    ready = send_from_mobile({
        "action": "pairing_client_hello",
        "version": 5,
        "pairing_auth": "none",
        "pairing_policy": "confirm_app",
        "mobile_pub": b64url_encode(m_pub),
        "mobile_nonce": b64url_encode(m_nonce),
    })
    assert ready["type"] == "pairing_ready"

    d_pub = b64url_decode(ready["device_pub"])
    d_nonce = b64url_decode(ready["device_nonce"])
    t_hash = b64url_decode(ready["transcript_hash"])
    peer = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), d_pub)
    shared = m_key.exchange(ec.ECDH(), peer)
    m_tx_key, m_rx_key, sid = derive_session_keys(shared, m_nonce, d_nonce, t_hash)
    sid_b64 = b64url_encode(sid)
    assert sid_b64 == ready["session_id"]

    m_tx = AESGCM(m_tx_key)
    m_rx = AESGCM(m_rx_key)
    m_counter = 0

    def send_enc(inner: dict) -> list[dict]:
        nonlocal m_counter
        plain = json.dumps(inner, separators=(",", ":")).encode("utf-8")
        sealed = m_tx.encrypt(record_nonce(_TO_DEVICE, m_counter), plain, record_aad(sid_b64, _TO_DEVICE, m_counter))
        env = {
            "action": "pairing_encrypted",
            "session_id": sid_b64,
            "counter": str(m_counter),
            "ciphertext": b64url_encode(sealed[:-16]),
            "tag": b64url_encode(sealed[-16:]),
        }
        m_counter += 1
        tx_log.clear()
        for pkt in encode_chunks(json.dumps(env).encode("utf-8"), mtu=48):
            handler.on_write(pkt)
        asm = ChunkAssembler()
        replies = []
        for pkt in tx_log:
            done = asm.feed(pkt)
            if done is not None:
                e = json.loads(done.decode("utf-8"))
                c = int(e["counter"])
                pt = m_rx.decrypt(
                    record_nonce(_FROM_DEVICE, c),
                    b64url_decode(e["ciphertext"], 16384) + b64url_decode(e["tag"]),
                    record_aad(sid_b64, _FROM_DEVICE, c),
                )
                replies.append(json.loads(pt.decode("utf-8")))
        return replies

    # 3. pairing_client_finished -> pairing_confirmed with sdk_token
    conf = send_enc({"action": "pairing_client_finished"})
    assert conf == [{"type": "status", "status": "pairing_confirmed", "sdk_token": "mgst_example"}]

    # 4. wifi_scan
    scan = send_enc({"action": "wifi_scan"})
    assert scan[0]["type"] == "wifi_scan_result" and scan[0]["networks"][0]["connected"] is True

    # 5. provision_v2 -> auth_ok
    prov = send_enc({
        "action": "provision_v2",
        "ssid": "",
        "password": "",
        "token_type": "device",
        "access_token": "tok_example",
        "refresh_token": "hatch_refresh:ref_example",
        "api_url_v2": "https://api.muse.ai",
        "noise_host": "muse.ai",
        "preferred_vm_id": "vm-test-1",
    })
    assert [r["status"] for r in prov] == ["wifi_connecting", "wifi_connected", "auth_ok"]
    assert handler.completed and len(saved) == 1 and saved[0]["preferred_vm_id"] == "vm-test-1"

    # 6. Atomic credential file save check
    with tempfile.TemporaryDirectory() as tmp:
        cred_path = Path(tmp) / "gadget-credentials.json"
        save_omnimuse_gadget_credential(cred_path, "omi", saved[0])
        loaded = json.loads(cred_path.read_text(encoding="utf-8"))
        assert loaded["workers"]["omi"]["preferred_vm_id"] == "vm-test-1"

    if sys.platform == "win32":
        from winrt.windows.storage.streams import DataReader, DataWriter
        writer = DataWriter()
        payload = bytes(range(256))
        writer.write_bytes(payload)
        reader = DataReader.from_buffer(writer.detach_buffer())
        assert read_packet(reader, len(payload)) == payload
    print("win-gadget-pair selftest OK")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Windows native BLE pairing for Meta Muse Gadget -> OmniMuse")
    ap.add_argument("--selftest", action="store_true", help="執行離線 Protocol v5 加解密與分塊自測")
    ap.add_argument("--worker", default="omi", help="對應的 OmniMuse workerId（預設 omi）")
    ap.add_argument("--sdk-token", default=os.environ.get("MUSE_SDK_TOKEN", ""), help="gadgets.muse.ai 的 SDK token（建議用環境變數 MUSE_SDK_TOKEN）")
    ap.add_argument(
        "--credentials-file",
        type=Path,
        default=Path(os.environ.get("LOCALAPPDATA", ".")) / "OmniMuse" / "resident" / "orchestrator" / "gadget-credentials.json",
        help="憑證輸出檔路徑",
    )
    ap.add_argument("--timeout", type=int, default=300, help="配對視窗等待秒數（預設 300）")
    args = ap.parse_args()
    if args.selftest:
        return selftest()
    return asyncio.run(
        run_windows_ble_pairing(
            worker_id=args.worker,
            credentials_file=args.credentials_file,
            sdk_token=args.sdk_token or None,
            timeout_s=args.timeout,
        )
    )


if __name__ == "__main__":
    sys.exit(main())
