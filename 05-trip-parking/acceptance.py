"""Replay a real trip through dispatch, retaining the generated reply, not sending it."""

import json
import re
from urllib.parse import parse_qs, urlsplit

from omi_gate import dispatch, fetch
from parking import coord


def replay():
    event = {
        "text": "南科考古館，開車出發",
        "location": {"latitude": 23.11, "longitude": 120.28},
        "finish": "北港朝天宮",
    }
    calls = []

    def normal(_):
        raise RuntimeError("開車行程進入一般模型")

    def run(request):
        result = fetch(request)
        calls.append(result)
        return result

    reply = dispatch(event, normal, run)
    if len(calls) != 1 or not calls[0]["complete"]:
        raise RuntimeError("未完成單次查核")
    result = calls[0]
    points = re.findall(r"(\d+\.\d+,\d+\.\d+)，步行約 \d+ 分", reply)
    links = re.findall(r"https://www\.google\.com/maps/dir/\?\S+", reply)
    if len(points) != 3 or len(set(points)) != 3 or len(links) != 2:
        raise RuntimeError("備案或連結不符")
    first, direct = [parse_qs(urlsplit(u).query) for u in links]
    if (
        first["waypoints"] != ["|".join(points)]
        or first["origin"] != ["23.110000,120.280000"]
        or first["destination"] != [coord(result["audit"]["destination"])]
        or direct["destination"] != [coord(result["audit"]["finish"])]
        or "waypoints" in direct
        or "origin" in direct
    ):
        raise RuntimeError("路線順序或定位不符")
    print(
        json.dumps(
            {
                "input": event,
                "model_calls": 0,
                "parking_calls": len(calls),
                "reply": reply,
                "warnings": result["warnings"],
                "check": "3 ordered stops + direct OK",
            },
            ensure_ascii=False,
        ),
        flush=True,
    )
    shoulder = dispatch({"text": "劍湖山，開車出發"}, normal)
    if "已核 1/3" not in shoulder or shoulder.count("待查推估") != 2:
        raise RuntimeError("推估不得列入已核")
    if "雲212南側（公車站對面） 23.614600,120.577200，曾實停免費" not in shoulder:
        raise RuntimeError("未辨識實停路肩")
    route = re.search(r"https://www\.google\.com/maps/dir/\?\S+", shoulder)
    if not route or parse_qs(urlsplit(route[0]).query)["waypoints"] != [
        "23.614600,120.577200"
    ]:
        raise RuntimeError("實停路肩未列入導航")
    print(
        json.dumps(
            {"reply": shoulder, "check": "observed shoulder OK"}, ensure_ascii=False
        )
    )


if __name__ == "__main__":
    replay()
