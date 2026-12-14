"""Exercise the deployed gate (local only). Keep the output private."""

import json
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from parking import coord
from plans import INFERRED, OBSERVED, verified_choices


def run(root, origin, gate):
    park = "劍湖山世界主題樂園"
    cases = [
        ({"mode": "car", "destination": park, "location": origin}, "outing", "car"),
        ({"text": f"開車去{park}，短停買東西", "location": origin}, "quick", "car"),
        ({"text": f"騎黃牌重機去{park}，短停", "location": origin}, "quick", "yellow"),
        ({"text": f"開車去{park}，過夜"}, "overnight", "car"),
        (
            {"text": "開車去南科考古館，沿途超商和加油", "location": "22.997,120.212"},
            "outing",
            "car",
        ),
        (
            {
                "text": "騎黃牌去南科考古館，順路超商和加油",
                "location": "22.997,120.212",
            },
            "outing",
            "yellow",
        ),
        (
            {"mode": "car", "destination": "南科考古館", "stops": ["fuel"]},
            "outing",
            "car",
        ),
    ]
    for i, (event, scenario, mode) in enumerate(cases):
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
        plan = result["audit"]["plan"]
        options = plan["options"]
        reply = result["reply"]
        assert (plan["scenario"], plan["vehicle"]) == (scenario, mode)
        verified = verified_choices(options)
        assert plan["verified_count"] == len(verified)
        assert result["action"] == "replace" and result["complete"] is (
            len(verified) == 3
        )
        assert f"已核 {len(verified)}/3" in reply
        assert "以現場標誌為準" in reply and not re.search("付費|收費|月租|折抵", reply)
        assert all(
            "免費" in o["fee"] and o["kind"] and o["risk"] and o["stay"]
            for o in options
        )
        links = [
            parse_qs(urlsplit(url).query)
            for url in re.findall(r"https://www\.google\.com/maps/dir/\?\S+", reply)
        ]
        points = [coord(c["point"]) for c in verified]
        assert (
            re.findall(r"(\d+\.\d+,\d+\.\d+)，(?:曾實停免費，)?步行約 \d+ 分", reply)
            == points
        )
        if scenario == "overnight":
            assert not options and not links and "無過夜依據" in reply
            continue
        assert (
            len(set(points)) == (1 if i < 3 else 3)
            and len({coord(c["point"]) for c in options}) == 3
            and len(links) == (3 if i in (4, 5) else 2)
        )
        assert (
            links[-1]["destination"] == [coord(result["audit"]["finish"])]
            and "waypoints" not in links[-1]
        )
        if mode == "yellow":
            assert all(link.get("avoid") == ["highways"] for link in links)
            assert "30 公分" in reply and "40 公分" not in reply
        if i < 3:
            assert options[0]["source"] == (OBSERVED if i == 0 else INFERRED)
            assert [c["source"] for c in verified] == [OBSERVED]
            assert sum(c["source"] == INFERRED for c in options) == 2
            assert not result["complete"] and "雲212" in reply and "同段推估" in reply
        if i in (4, 5):
            detour = plan["detour"]
            assert {s["kind"] for s in detour["stops"]} == {"convenience", "fuel"}
            assert 0 <= detour["seconds"] <= 120 and 0 <= detour["meters"] <= 500
            assert links[0]["waypoints"] == [
                "|".join(coord(s["point"]) for s in detour["stops"])
            ]
            assert links[0]["destination"] == [points[0]] == links[1]["origin"]
            assert links[1]["waypoints"] == ["|".join(points[1:])]
            assert links[1]["destination"] == [coord(result["audit"]["destination"])]
        else:
            assert links[0]["waypoints"] == ["|".join(points)]
            if i == 6:
                assert plan["detour"] is None and "未能確認順路" in reply
    print(f"{len(cases)} scenario checks OK", file=sys.stderr)


if __name__ == "__main__":
    run(Path(sys.argv[1]), sys.argv[2], sys.argv[3])
