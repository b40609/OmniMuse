"""Record preselected out-of-sample replies without using any field labels."""

import hashlib
import json
import os
import sys
from datetime import datetime
from pathlib import Path
from time import monotonic

from omi_gate import intercept
from parking import TAIWAN

GROUPS = {
    "市區": "臺北市政府 新竹市政府 臺中市政府 嘉義市政府 臺南市政府 高雄市政府",
    "郊區": "白河水庫 烏山頭水庫 日月潭 石門水庫 曾文水庫 梅山公園",
    "景點": "臺北市立動物園 國立故宮博物院 國立自然科學博物館 億載金城 安平樹屋 駁二藝術特區",
    "車站": "臺北車站 板橋車站 桃園車站 新竹車站 嘉義車站 臺南車站",
}


def capture(root, target):
    os.environ["OMI_PARKING_LOCAL"] = str(root)
    start = datetime.now(TAIWAN)
    records = []
    with target.open("x", encoding="utf8") as f:
        for group, names in GROUPS.items():
            for name in names.split():
                t = monotonic()
                response = intercept({"text": name + "，開車出發"})
                item = {
                    "at": start.isoformat(),
                    "group": group,
                    "destination": name,
                    "elapsed_s": round(monotonic() - t, 3),
                    "result": response,
                }
                f.write(json.dumps(item, ensure_ascii=False) + "\n")
                f.flush()
                records.append(response)
    print(
        "n",
        len(records),
        "replace",
        sum(r["action"] == "replace" for r in records),
        "complete",
        sum(bool(r.get("complete")) for r in records),
        "sha256",
        hashlib.sha256(target.read_bytes()).hexdigest(),
    )


if __name__ == "__main__":
    capture(Path(sys.argv[1]), Path(sys.argv[2]))
