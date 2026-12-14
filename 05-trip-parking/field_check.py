"""Run the deployed stdin gate. Output contains location data, keep it private."""

import json
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from parking import coord, point
from plans import OBSERVED, verified_choices

PLACES = (
    "北成公園",
    "箔子寮公園",
    "柳營科技工業區服務中心",
    "林默娘公園",
    "總頭公園",
    "國安一號公園",
    "臺北車站",
)


def check_reply(event, result):
    reply = result["reply"]
    if result["action"] != "replace" or "以現場標誌為準" not in reply:
        raise ValueError("沒有取得可查核的回覆")
    stops = re.findall(r"(\d+\.\d+,\d+\.\d+)，(?:曾實停免費，)?步行約 (\d+) 分", reply)
    points = [s[0] for s in stops]
    plan = result["audit"]["plan"]
    verified = verified_choices(plan["options"])
    if (
        points != [coord(c["point"]) for c in verified]
        or plan["verified_count"] != len(points)
        or f"已核 {len(points)}/3" not in reply
    ):
        raise ValueError("已核資料與回覆不符")
    if (
        result["complete"] is not (len(stops) == 3)
        or len(set(points)) != len(points)
        or len(points) > 3
        or any(not 1 <= int(t) <= 25 for _, t in stops)
        or re.search(r"收費|付費|折抵|月租", reply)
    ):
        raise ValueError("數量、時間或免費條件不符")
    links = re.findall(r"https://www\.google\.com/maps/dir/\?\S+", reply)
    if len(links) != (2 if points else 0):
        raise ValueError("連結數量不符")
    if not points:
        return
    first, last = [parse_qs(urlsplit(link).query) for link in links]
    audit = result["audit"]
    if (
        first.get("waypoints") != ["|".join(points)]
        or "waypoints" in last
        or first.get("destination") != [coord(audit["destination"])]
        or last.get("destination") != [coord(audit["finish"])]
        or "origin" in last
        or first.get("travelmode") != ["driving"]
        or last.get("travelmode") != ["driving"]
    ):
        raise ValueError("導航路徑不符")
    if "location" in event:
        if first.get("origin") != [coord(point(event["location"].split(",")))]:
            raise ValueError("起點不符")
        if (
            "23.614600,120.577200" not in points
            or "雲212" not in reply
            or "曾實停免費" not in reply
        ):
            raise ValueError("未導航到實停路肩")


def run(root, origin, gate):
    events = [{"mode": "car", "destination": "劍湖山世界主題樂園", "location": origin}]
    events.extend({"mode": "car", "destination": n} for n in PLACES)
    results = []
    for event in events:
        proc = subprocess.run(
            [sys.executable, "-B", gate],
            env=dict(os.environ, OMI_PARKING_LOCAL=str(root.resolve())),
            input=json.dumps(event).encode(),
            capture_output=True,
            timeout=60,
            check=True,
        )
        result = json.loads(proc.stdout)
        print(
            json.dumps({"input": event, "output": result}, ensure_ascii=False),
            flush=True,
        )
        check_reply(event, result)
        if "location" in event:
            plan = result["audit"]["plan"]
            if [c["source"] for c in verified_choices(plan["options"])] != [OBSERVED]:
                raise ValueError("劍湖山應只有一處實停")
        results.append(result["complete"])
    print(
        f"Janfusun={results[0]} other={sum(results[1:])}/{len(PLACES)}", file=sys.stderr
    )
    if results[0] or sum(results[1:]) <= len(PLACES) // 2:
        raise SystemExit(1)


if __name__ == "__main__":
    run(Path(sys.argv[1]), sys.argv[2], sys.argv[3])
