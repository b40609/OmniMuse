"""End-to-end local exercise. Requires deployed data, two routers and WSL."""

import json
import os
import subprocess
import sys
from pathlib import Path
from time import monotonic
from urllib.parse import parse_qs, urlsplit

from omi_gate import intercept
from parking import meters


def test_live(root):
    os.environ["OMI_PARKING_LOCAL"] = str(root)
    complete = 0
    places = (
        "南科考古館",
        "劍湖山",
        "北港朝天宮",
        "安平古堡",
        "赤崁樓",
        "奇美博物館",
        "臺北101",
        "高雄市立美術館",
    )
    for name in places:
        t = monotonic()
        result = intercept({"text": "開車去" + name})
        audit = result.get("audit", {})
        reply = result["reply"]
        count = reply.count("步行約")
        print(
            name,
            result["action"],
            count,
            audit.get("samples"),
            round(monotonic() - t, 2),
            flush=True,
        )
        assert audit.get("city"), name
        assert "收費" not in reply and "沒有合法" not in reply
        assert reply.count("https://") == (2 if count else 0)
        if name == "南科考古館":
            assert count == 3
            assert "停2立體停車場" not in reply
            first, last = [
                parse_qs(urlsplit(line.split()[-1]).query)
                for line in reply.splitlines()
                if "https://" in line
            ]
            assert (
                len(first["waypoints"][0].split("|")) == 3 and "waypoints" not in last
            )
        if name in ("劍湖山", "北港朝天宮"):
            assert audit.get("samples", 0) > 100
        assert result["complete"] is (count == 3)
        if name == "劍湖山":
            assert count == 1 and "已核 1/3" in reply
        complete += int(result["complete"])
    trace = json.loads(
        subprocess.run(
            ["sh", str(root / "trip.sh"), str(root), "--audit"],
            input=json.dumps({"text": "開車去劍湖山"}).encode(),
            capture_output=True,
            timeout=50,
            check=False,
        ).stdout
    )
    target = (23.61460, 120.57720)
    candidates = [p for p in trace["review"] if p["road"] == "雲212"]
    nearest = min(candidates, key=lambda p: meters(p["point"], target))
    print("雲212", nearest, round(meters(nearest["point"], target), 2), "m")
    assert meters(nearest["point"], target) < 6 and nearest["status"] == "unverified"
    print("complete", complete, "/", len(places))


if __name__ == "__main__":
    test_live(Path(sys.argv[1]))
