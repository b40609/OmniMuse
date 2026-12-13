"""Omi message adapter. All transport input is data, never shell text."""

import json
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from parking import INFERRED, OBSERVED, TAICHUNG, coord, meters, parse, point, render

REMOTE_DIR = "/mnt/c/osrm-tw/omi-parking-1213"
REMOTE = f"wsl.exe -d Ubuntu-24.04 --exec sh {REMOTE_DIR}/trip.sh {REMOTE_DIR} --bridge"
FIELDS = ("mode", "destination", "location", "origin", "finish", "until", "city")
SOURCES = {"路側查核", "TDX", "臺南市公有免費停車場", OBSERVED, INFERRED, TAICHUNG}
SAFE = "這次未能核實免費停車與路線，先不提供未確認的停車點。"


def command():
    if os.environ.get("OMI_PARKING_LOCAL"):
        root = Path(os.environ["OMI_PARKING_LOCAL"]).resolve()
        return ["sh", str(root / "trip.sh"), str(root), "--bridge"]
    folder = str(Path.home() / "workspace/pc-link")
    if folder not in sys.path:
        sys.path.insert(0, folder)
    from t3_ssh import SSH

    return [*SSH, REMOTE]


def city_snapshot(city):
    # Only the Muse host performs authentication. The PC receives public data.
    if not city or not re.fullmatch("[A-Za-z]{3,24}", city):
        return None
    if not all(k in os.environ for k in ("TDX_CLIENT_ID", "TDX_CLIENT_SECRET")):
        return None
    endpoint = "https://tdx.transportdata.tw/"
    form = urlencode(
        {
            "grant_type": "client_credentials",
            "client_id": os.environ["TDX_CLIENT_ID"],
            "client_secret": os.environ["TDX_CLIENT_SECRET"],
        }
    ).encode()
    with urlopen(
        Request(
            endpoint + "auth/realms/TDXConnect/protocol/openid-connect/token", data=form
        ),
        timeout=5,
    ) as response:
        auth = json.load(response)
    addr = (
        endpoint
        + "api/basic/v1/Parking/OffStreet/CarPark/City/"
        + city
        + "?%24format=JSON"
    )
    with urlopen(
        Request(addr, headers={"Authorization": "Bearer " + auth["access_token"]}),
        timeout=8,
    ) as response:
        snapshot = json.load(response)
    return {"UpdateTime": snapshot["UpdateTime"], "CarParks": snapshot["CarParks"]}


def fetch(event):
    folder = Path.home() / "workspace/parking-data"
    data = {
        kind: [json.loads(p.read_bytes()) for p in folder.glob(kind + "-*.json")]
        for kind in ("tdx", "stops")
    }
    if (folder / "curbs.json").exists():
        data["curbs"] = json.loads((folder / "curbs.json").read_bytes())
    verified = remote(event, data)
    city = verified.get("audit", {}).get("city") or event.get("city")
    issue = None
    try:
        live = city_snapshot(city)
    except (OSError, KeyError, TypeError, ValueError):
        live = None
        issue = "TDX 即時查詢失效"
    if live:
        data["tdx"].append(live)
        return remote(event, data)
    if issue:
        verified.setdefault("warnings", []).append(issue)
    return verified


def remote(event, data):
    packet = {"event": event, "data": data}
    proc = subprocess.run(
        command(),
        check=False,
        input=json.dumps(packet).encode(),
        capture_output=True,
        timeout=50,
    )
    if proc.returncode not in (0, 2):
        raise OSError("停車服務未就緒")
    return json.loads(proc.stdout)


def check(result, label):
    if result["action"] != "replace":
        raise ValueError("查核未通過")
    audit = result["audit"]
    dest, finish = point(audit["destination"]), point(audit["finish"])
    origin = point(audit["origin"]) if audit["origin"] else None
    choices = result["choices"]
    if len(choices) > 3 or result["complete"] is not (len(choices) == 3):
        raise ValueError("數量不一致")
    seen = []
    for c in choices:
        p = point(c["point"])
        if (
            c["source"] not in SOURCES
            or not c["name"]
            or type(c["minutes"]) is not int
            or not 1 <= c["minutes"] <= 25
            or meters(p, dest) > 1800
            or re.search(
                r"[\x00-\x1f]|https?://|收費|付費|私人|私有|禁停|折抵", c["name"]
            )
            or any(
                meters(q["point"], p) < 60
                or q["name"] == c["name"]
                or q["minutes"] > c["minutes"]
                for q in seen
            )
        ):
            raise ValueError("候選不符")
        seen.append(c)
    title = (
        label
        if isinstance(label, str) and re.fullmatch(r"[\w 、，,（）()·.-]{1,64}", label)
        else coord(dest)
    )
    return render(
        title,
        dest,
        choices,
        origin,
        finish,
        result.get("leads", []),
        audit.get("center"),
    )


def intercept(event, backend=fetch):
    """Return None only for non-car messages. Never append model output."""
    try:
        active, target = parse(event)
        if not active:
            return None
        if not target:
            return {"action": "hold", "reply": "尚未辨識出開車目的地，暫不提供停車點。"}
        request = {key: event[key] for key in FIELDS if key in event}
        request.update(mode="car", destination=target)
        result = backend(request)
        reply = check(result, target)
        return {
            "action": "replace",
            "reply": reply,
            "complete": result["complete"],
            "warnings": result["warnings"],
            "audit": result["audit"],
        }
    except (
        ImportError,
        OSError,
        subprocess.SubprocessError,
        TypeError,
        KeyError,
        AttributeError,
        ValueError,
        IndexError,
    ) as exc:
        return {"action": "hold", "reply": SAFE, "reason": type(exc).__name__}


def dispatch(event, normal_reply, backend=fetch):
    reply = intercept(event, backend)
    return normal_reply(event) if reply is None else reply["reply"]


if __name__ == "__main__":
    sys.stdin.reconfigure(encoding="utf-8-sig")
    sys.stdout.reconfigure(encoding="utf-8")
    decision = intercept(json.load(sys.stdin))
    print(json.dumps(decision or {"action": "pass"}, ensure_ascii=False))
    sys.exit(2 if decision and decision["action"] == "hold" else 0)
