"""Exercise the packaged gate against the live maps. Keep JSONL output private."""

import json
import os
import subprocess
import sys
from pathlib import Path

from field_check import check_reply
from parking import coord
from plans import AERIAL, INFERRED, OBSERVED, verified_choices

REQUIRED = ("六福村主題遊樂園", "劍湖山世界主題樂園")
EXTRA = (
    "臺北車站",
    "蝙蝠洞公園",
    "甘塘路公園",
    "塔塔加遊客中心",
    "花蓮文化創意產業園區",
    "恆春天后宮",
    "海濱公園(馬卡巴嗨公園)",
    "鐵砧山旅客服務中心",
)


def run(root, gate):
    passed = []
    for name in REQUIRED + EXTRA:
        event = {"mode": "car", "destination": name}
        proc = subprocess.run(
            [sys.executable, "-B", gate],
            env=dict(os.environ, OMI_PARKING_LOCAL=str(root.resolve())),
            input=json.dumps(event).encode(),
            capture_output=True,
            timeout=60,
            check=False,
        )
        sys.stdout.buffer.write(proc.stdout)
        sys.stdout.buffer.flush()
        result = json.loads(proc.stdout)
        audit = result.get("audit", {})
        options = audit.get("plan", {}).get("options", [])
        print(
            name,
            audit.get("city"),
            result.get("complete"),
            f"verified={len(verified_choices(options))}/3",
            [o["minutes"] for o in options],
            file=sys.stderr,
            flush=True,
        )
        proc.check_returncode()
        check_reply(event, result)
        if name in REQUIRED:
            expected = (
                [AERIAL] * 3 if name == REQUIRED[0] else [OBSERVED, INFERRED, INFERRED]
            )
            if [c["source"] for c in options] != expected or result["complete"]:
                raise ValueError("指定地點的實停與推估分級不符")
        if len(options) != result["reply"].count("步行約 ") + result["reply"].count(
            "估計步行 "
        ) or any(
            coord(o["point"]) not in result["reply"] or "免費" not in o["fee"]
            for o in options
        ):
            raise ValueError("候選數量與回覆不符")
        passed.append(result["complete"])
    score = sum(passed[len(REQUIRED) :])
    print(f"extra {score}/{len(EXTRA)}", file=sys.stderr)
    if any(passed[: len(REQUIRED)]) or score * 2 <= len(EXTRA):
        raise SystemExit("指定目的地或跨縣市多數未達標")


if __name__ == "__main__":
    run(Path(sys.argv[1]), sys.argv[2])
