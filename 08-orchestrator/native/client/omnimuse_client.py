#!/usr/bin/env python3
"""OmniMuse Native Secure Vault worker client (protocol v1).

Design invariants inherited from verified Muse transport practices:
- Zero credentials on disk or in LLM prompt; relies exclusively on Meta Muse authd dynamic_credentials.py.
- Strict HTTPS public origin, NoRedirect, bounded response size (2 MiB), 120s timeout, fixed path allowlist.
- Atomic 0600 file writes with fsync and fcntl locking for local non-secret profile metadata.
- Mandatory idempotency command keys on every state-mutating command.
"""

import argparse
import importlib.util
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from urllib.parse import urlparse

VERSION = "1"
BASE_PATH = "/api/omnimuse/v1"
REQUEST_TIMEOUT_SECONDS = 120
MAX_BYTES = 2_000_000
ROOT = Path.home() / ".config" / "omnimuse-native"
HOOK_ROOT = Path.home() / "hooks" / "scripts"
SKILL_ROOT = Path.home() / "workspace" / "skills"
AUTHD_HELPER_PATH = Path("/opt/hatch/skills/skill-creator/bin/dynamic_credentials.py")
AUTHD = None


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


HTTP = urllib.request.build_opener(NoRedirect)


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def validate_uuid(value, label="bindingId"):
    try:
        if str(uuid.UUID(value)) != value:
            raise ValueError()
    except (ValueError, TypeError, AttributeError):
        raise RuntimeError(f"Invalid {label}") from None
    return value


def validate_origin(value):
    parsed = urlparse(value)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
        or parsed.path not in ("", "/")
    ):
        raise RuntimeError("A valid public HTTPS OmniMuse origin is required")
    return value.rstrip("/")


def atomic_save_text(path: Path, text: str, mode: int = 0o600):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(path.parent, 0o700)
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    with os.fdopen(fd, "w", encoding="utf-8") as stream:
        stream.write(text)
        stream.flush()
        os.fsync(stream.fileno())
    os.chmod(tmp, mode)
    os.replace(tmp, path)
    dir_fd = os.open(path.parent, os.O_RDONLY)
    try:
        os.fsync(dir_fd)
    finally:
        os.close(dir_fd)


def atomic_save_json(path: Path, value):
    atomic_save_text(path, json.dumps(value, ensure_ascii=False, indent=2) + "\n", 0o600)


def load_authd():
    global AUTHD
    if AUTHD is None:
        try:
            spec = importlib.util.spec_from_file_location("omnimuse_dynamic_credentials", AUTHD_HELPER_PATH)
            if spec is None or spec.loader is None:
                raise RuntimeError("Missing authd module spec")
            helper = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(helper)
            AUTHD = helper
        except (OSError, ImportError, AttributeError, RuntimeError):
            raise RuntimeError("Muse Secure Vault helper is unavailable; run inside supported Muse VM") from None
    return AUTHD


class BoundedResponse:
    def __init__(self, response):
        self.response = response
        self.remaining = MAX_BYTES

    def __getattr__(self, name):
        return getattr(self.response, name)

    def read(self, amount=None):
        limit = self.remaining + 1 if amount is None or amount < 0 else min(amount, self.remaining + 1)
        data = self.response.read(limit)
        if len(data) > self.remaining:
            raise RuntimeError("OmniMuse response exceeds transport limit")
        self.remaining -= len(data)
        return data


def request_json(req, decode):
    try:
        with HTTP.open(req, timeout=REQUEST_TIMEOUT_SECONDS) as resp:
            if resp.status not in (200, 201) or resp.headers.get_content_type() != "application/json":
                raise RuntimeError(f"Unexpected OmniMuse HTTP {resp.status}")
            return decode(BoundedResponse(resp))
    except urllib.error.HTTPError as err:
        detail = ""
        try:
            detail = err.read(512).decode("utf-8", errors="replace").strip()
        except (OSError, ValueError):
            detail = ""
        raise RuntimeError(f"OmniMuse HTTP {err.code}: {detail or 'request rejected'}") from None
    except TimeoutError:
        raise RuntimeError("transport_timeout_or_permission_wait: review Muse site approval then retry safely") from None
    except urllib.error.URLError as err:
        is_timeout = type(err.reason) is TimeoutError
        msg = (
            "transport_timeout_or_permission_wait: review Muse site approval then retry safely"
            if is_timeout
            else "OmniMuse transport unavailable; check site approval or connectivity"
        )
        raise RuntimeError(msg) from None


def authed_post(profile, relative_path, body):
    if relative_path not in ("/poll", "/commands"):
        raise RuntimeError("Unsupported OmniMuse endpoint")
    base = validate_origin(profile["origin"])
    url = base + BASE_PATH + relative_path
    parsed = urlparse(url)
    encoded = canonical(body)
    if len(encoded) > 262_144:
        raise RuntimeError("Request exceeds 256 KiB transport limit")
    req = urllib.request.Request(
        url,
        data=encoded,
        headers={"Accept": "application/json", "Content-Type": "application/json"},
        method="POST",
    )
    helper = load_authd()
    try:
        helper.add_surrogate_to_request(
            req,
            credential_name=profile["credentialName"],
            entry_name="access_token",
            allowed_hosts=[parsed.hostname],
        )
    except (OSError, ValueError, RuntimeError, KeyError, AttributeError):
        raise RuntimeError("Muse Secure Vault authorization unavailable; reconnect via OAuth flow") from None
    return request_json(req, helper.read_json_response)


def binding_dir(binding_id):
    return ROOT / validate_uuid(binding_id)


def load_profile(binding_id):
    path = binding_dir(binding_id) / "profile.json"
    if not path.is_file():
        raise RuntimeError("Binding not configured; run configure first")
    return json.loads(path.read_text(encoding="utf-8"))


def cmd_preflight(args):
    base = validate_origin(args.origin)
    req = urllib.request.Request(base + BASE_PATH + "/oauth/metadata", headers={"Accept": "application/json"})
    value = request_json(req, lambda r: json.loads(r.read()))
    if value.get("resource") != base + BASE_PATH or value.get("issuer") != base + BASE_PATH + "/oauth":
        raise RuntimeError("OAuth metadata mismatch")
    print(json.dumps({"ok": True, "issuer": value["issuer"], "resource": value["resource"], "clientVersion": VERSION}))


def cmd_configure(args):
    import fcntl  # Only the on-device configuration step needs POSIX locking.

    bid = validate_uuid(args.binding)
    base = validate_origin(args.origin)
    bdir = binding_dir(bid)
    bdir.mkdir(parents=True, exist_ok=True, mode=0o700)
    lock_path = bdir / ".lock"
    with open(lock_path, "w", encoding="utf-8") as lock_file:
        fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX)
        provider = f"omnimuse-native-{bid}"
        profile = {
            "version": 1,
            "bindingId": bid,
            "origin": base,
            "workerId": args.worker_id,
            "workerLabel": args.worker_label or args.worker_id,
            "credentialName": f"custom.{provider}",
            "clientVersion": VERSION,
        }
        receiver = {"version": 1, "origin": base, "bindingId": bid}
        atomic_save_json(bdir / "profile.json", profile)
        atomic_save_json(bdir / "receiver.json", receiver)

        # Install executable managed detector wrapper pointing to installed detector.sh
        detector_src = Path(args.detector_path).resolve()
        if not detector_src.is_file():
            raise RuntimeError("detector.sh not found at --detector-path")
        hook_script = HOOK_ROOT / f"omnimuse-{bid}.sh"
        wrapper = f"#!/usr/bin/env bash\nexec bash {json.dumps(str(detector_src))} {json.dumps(bid)}\n"
        atomic_save_text(hook_script, wrapper, 0o700)

        # Install discoverable standing-delegation SKILL.md
        instr_src = Path(args.instructions_path).resolve()
        if not instr_src.is_file():
            raise RuntimeError("instructions.md not found at --instructions-path")
        skill_dir = SKILL_ROOT / f"omnimuse-{bid}"
        scope_header = (
            f"---\nname: omnimuse-{bid}\n"
            f"description: Standing delegation for OmniMuse native worker {args.worker_id} (binding {bid}).\n---\n\n"
            f"## Bound Scope\n- bindingId: `{bid}`\n- workerId: `{args.worker_id}`\n- origin: `{base}`\n"
            f"- client: `{Path(__file__).resolve()}`\n\n"
        )
        atomic_save_text(skill_dir / "SKILL.md", scope_header + instr_src.read_text(encoding="utf-8"), 0o600)
        print(json.dumps({"ok": True, "bindingId": bid, "hookScript": str(hook_script), "skillPath": str(skill_dir / 'SKILL.md')}))


def cmd_poll(args):
    profile = load_profile(args.binding)
    res = authed_post(profile, "/poll", {"bindingId": profile["bindingId"], "clientVersion": VERSION})
    print(json.dumps(res, ensure_ascii=False))


def cmd_command(args):
    profile = load_profile(args.binding)
    key = (args.key or "").strip()
    if not key or len(key) > 160:
        raise RuntimeError("A stable --key (1..160 chars) is required for every command")
    raw = sys.stdin.read()
    body = json.loads(raw)
    if not isinstance(body, dict):
        raise TypeError("Command stdin must be a JSON object")
    # The selected profile and CLI key must survive replay of a saved payload.
    envelope = {
        **body,
        "bindingId": profile["bindingId"],
        "commandKey": key,
        "clientVersion": VERSION,
    }
    res = authed_post(profile, "/commands", envelope)
    print(json.dumps(res, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description="OmniMuse Native Muse worker client")
    parser.add_argument("--binding", help="OmniMuse binding UUID")
    sub = parser.add_subparsers(dest="action", required=True)

    p_pre = sub.add_parser("preflight", help="Verify public OAuth metadata without credentials")
    p_pre.add_argument("--origin", required=True)
    p_pre.set_defaults(func=cmd_preflight)

    p_cfg = sub.add_parser("configure", help="Write non-secret profile, hook wrapper, and standing skill")
    p_cfg.add_argument("--origin", required=True)
    p_cfg.add_argument("--worker-id", required=True)
    p_cfg.add_argument("--worker-label", default="")
    p_cfg.add_argument("--detector-path", required=True)
    p_cfg.add_argument("--instructions-path", required=True)
    p_cfg.set_defaults(func=cmd_configure)

    p_poll = sub.add_parser("poll", help="Poll authenticated work, readiness challenge, or stop requests")
    p_poll.set_defaults(func=cmd_poll)

    p_cmd = sub.add_parser("command", help="Submit an idempotent state-changing command via stdin JSON")
    p_cmd.add_argument("--key", required=True)
    p_cmd.set_defaults(func=cmd_command)

    args = parser.parse_args()
    if args.action != "preflight" and not args.binding:
        raise RuntimeError("--binding is required")
    args.func(args)


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, ValueError, TypeError, OSError, json.JSONDecodeError) as exc:
        print(json.dumps({"ok": False, "error": str(exc)}), file=sys.stderr)
        sys.exit(1)
