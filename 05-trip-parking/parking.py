"""Omi trip handler. Only a 'replace' reply may leave the parking branch."""

import csv
import datetime as dt
import io
import itertools
import json
import math
import os
import re
import sqlite3
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlencode
from urllib.request import ProxyHandler, build_opener

from plans import (
    AERIAL,
    ALL_DAY,
    CURB_SOURCES,
    DRIVING,
    INFERRED,
    OBSERVED,
    OSM_LOT,
    SERVICES,
    STALL,
    STRATEGY,
    TAICHUNG,
    TRANSPORT,
    UNMARKED,
    YELLOW,
    classify,
    eligible,
    preferences,
    priority,
    travel_mode,
    vehicle,
    verified_choices,
    window,
)

TAIWAN = dt.timezone(dt.timedelta(hours=8))
TAINAN = (
    "https://soa.tainan.gov.tw/Api/Service/Get/d7349de7-2260-436f-afcb-6699373f0460"
)
LOCAL = build_opener(ProxyHandler({}))
EMPTY = (None, "", "null")
BLOCK = re.compile(
    "暫停|封閉|管制|施工|停止|預約|限用|專用|洽公|員工|私有|私人|月租|機車專|消費|折抵|收費|付費|計時|計次|限時|禁止過夜|不可過夜|臨停|限停|禁止停車|禁停"
)
FREE = {"免費", "免費停車", "免收費", "全天免費", "全日免費", "24小時免費"}


def point(pair):
    if isinstance(pair, dict):
        pair = (pair["latitude"], pair["longitude"])
    lat, lon = map(float, pair)
    if not (20 <= lat <= 27 and 117 <= lon <= 123):
        raise ValueError("座標超出台灣服務範圍")
    return lat, lon


def coord(p):
    return f"{p[0]:.6f},{p[1]:.6f}"


def meters(a, b):
    return math.hypot(
        (a[0] - b[0]) * 111195, (a[1] - b[1]) * 111195 * math.cos(math.radians(a[0]))
    )


def stamp(value):
    parsed = dt.datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        raise ValueError("缺少時區")
    return parsed


def resolve(db, target):
    if not isinstance(target, str):
        return point(target)
    name = target.strip()
    if re.fullmatch(r"\d+(?:\.\d+)?[,，]\s*\d+(?:\.\d+)?", name):
        return point(re.split("[,，]", name))
    if len(name) < 2:
        return None
    rows = db.execute(
        "SELECT lat,lon FROM poi WHERE name=? AND kind IN ('place','gate')", (name,)
    ).fetchall()
    if not rows and ("臺" in name or "台" in name):
        name = name.translate(str.maketrans("臺台", "台臺"))
        rows = db.execute(
            "SELECT lat,lon FROM poi WHERE name=? AND kind IN ('place','gate')", (name,)
        ).fetchall()
    if not rows and len(name) >= 3:
        matches = db.execute(
            """SELECT name,lat,lon FROM poi WHERE kind='place'
            AND instr(name,?) AND length(name)<=length(?)+12 ORDER BY ref DESC LIMIT 33""",
            (name, name),
        ).fetchall()
        if len(matches) > 32:
            return None
        suffixes = ("世界主題樂園", "主題遊樂園", "主題樂園", "遊樂區", "風景區")
        exact = [(y, x) for n, y, x in matches if n in [name + s for s in suffixes]]
        rows = exact or [(y, x) for n, y, x in matches if n.endswith(name)]
    if rows and all(meters(rows[0], p) <= 150 for p in rows):
        return point(rows[0])
    return None


def in_ring(p, ring):
    y, x = p
    inside = False
    for (a, b), (c, d) in itertools.pairwise(ring):
        if (b > y) != (d > y) and x < (c - a) * (y - b) / (d - b) + a:
            inside = not inside
    return inside


def county(root, dest):
    path = root / "counties.json"
    if not path.exists():
        return None
    for name, polygons in json.loads(path.read_bytes()).items():
        if any(
            in_ring(dest, polygon[0])
            and not any(in_ring(dest, hole) for hole in polygon[1:])
            for polygon in polygons
        ):
            return name
    return None


def nearby(db, p, radius):
    y, x = p
    dy, dx = radius / 110000, radius / 98000
    sql = "SELECT name,kind,lat,lon,ref,tags FROM poi WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?"
    return [
        (name, kind, (lat, lon), ref, json.loads(tags))
        for name, kind, lat, lon, ref, tags in db.execute(
            sql, (y - dy, y + dy, x - dx, x + dx)
        )
        if meters(p, (lat, lon)) <= radius
    ]


def curbs(db, dest, radius=600, junctions=None):
    """Coverage list, not parking rights. Sample both sides at <=20 m spacing."""
    y, x = dest
    dy, dx = (radius + 30) / 110000, (radius + 30) / 98000
    neighbors = defaultdict(set)
    sql = """SELECT ref,name,geometry FROM road JOIN bounds USING(ref)
        WHERE south<=? AND north>=? AND west<=? AND east>=? ORDER BY ref"""
    for ref, name, geometry in db.execute(sql, (y + dy, y - dy, x + dx, x - dx)):
        pts = json.loads(geometry)
        for i, (a, b) in enumerate(itertools.pairwise(pts)):
            length = meters(a, b)
            if junctions is not None and length >= 0.1:
                neighbors[tuple(a)].add(tuple(b))
                neighbors[tuple(b)].add(tuple(a))
            if length < 0.1 or meters(dest, a) > radius + length + 6:
                continue
            n = math.ceil(length / 20)
            scale = 111195 * math.cos(math.radians(a[0]))
            north, east = (b[0] - a[0]) * 111195, (b[1] - a[1]) * scale
            for j in range(n):
                t = (j + 0.5) / n
                for side in (1, -1):
                    p = (
                        a[0] + (north * t + side * east * 5 / length) / 111195,
                        a[1] + (east * t - side * north * 5 / length) / scale,
                    )
                    if meters(p, dest) <= radius:
                        yield {
                            "id": f"{ref}/{i}/{j}/{side}",
                            "road": name,
                            "point": point(p),
                            "status": "unverified",
                        }
    if junctions is not None:
        junctions.extend(
            ("junction", p)
            for p, arms in neighbors.items()
            if len(arms) >= 3 and meters(p, dest) <= radius + 30
        )


def tainan(data, conflicts=None):
    if data.get("success") is not True or not data["data"]:
        raise ValueError("臺南資料失敗")
    located = []
    for row in data["data"]:
        try:
            pos = point(re.split("[,，]", row["經緯度"]))
        except (KeyError, ValueError, TypeError):
            continue
        if 22.8 < pos[0] < 23.45 and 119.99 < pos[1] < 120.7:
            located.append((pos, row))
    counts = Counter(pos for pos, _ in located)
    for pos, row in located:
        try:
            name = row["停車場名稱"]
            allowed = (
                counts[pos] == 1
                and row["停車場型態"] == "公有免費停車場"
                and int(row["一般小型車數量"]) > 0
                and row["收費時間"] in EMPTY
                and row["收費費率"] in EMPTY
                and isinstance(name, str)
                and name.strip()
                and not BLOCK.search(name + str(row["備註欄"]))
                and not re.search(r"慢充|快充|充電專用|https?://|[\n\r]", name)
                and str(row["即時車位"]).strip() != "0"
            )
        except (KeyError, ValueError, TypeError, OverflowError):
            allowed = False
        if allowed:
            yield name, pos, "臺南市公有免費停車場"
        elif conflicts is not None:
            conflicts.append(pos)


CITY_FEEDS = {
    "tn": TAINAN,
    "paid": "https://soa.tainan.gov.tw/Api/Service/Get/24b8d897-7971-45f9-8489-b4918ee41ed7",
    "private": "https://soa.tainan.gov.tw/Api/Service/Get/3d9abc60-8192-4e8a-9c75-3d14ec979ddf",
    "available": "https://soa.tainan.gov.tw/Api/Service/Get/91073f40-d251-42cc-9f4c-88e8937c9911",
}


def cached_feed(path, now, url, decode, ttl=3600):
    if not path.exists() or not 0 <= now.timestamp() - path.stat().st_mtime < ttl:
        data = subprocess.check_output(
            ["curl", "-q", "-fsS", "--max-time", "8", url],
            timeout=10,
            stderr=subprocess.DEVNULL,
        )
        payload = decode(data)
        with NamedTemporaryFile(dir=path.parent, delete=False) as out:
            out.write(data)
        Path(out.name).replace(path)
        return payload
    return decode(path.read_bytes())


def refresh_tainan(root, now, kind):
    def decode(data):
        payload = json.loads(data)
        if payload.get("success") is not True or not payload["data"]:
            raise ValueError("臺南資料空白")
        return payload

    return cached_feed(
        root / (kind + ".json"),
        now,
        CITY_FEEDS[kind],
        decode,
        180 if kind == "available" else 3600,
    )


def taichung_feeds(root, now):
    base = "https://newdatacenter.taichung.gov.tw/api/v1/no-auth/resource.download?rid="

    def read(data):
        rows = list(
            csv.DictReader(io.StringIO(data.decode("utf-8-sig").lstrip("\ufeff")))
        )
        if not rows or "項次" not in rows[0]:
            raise ValueError("臺中資料格式不符")
        return rows

    return (
        cached_feed(
            root / "tc-fees.csv",
            now,
            base + "098d6e7d-9615-4f78-be30-d902436c9a02",
            read,
        ),
        cached_feed(
            root / "tc-points.csv",
            now,
            base + "c047b32f-b57a-459c-abd4-5969885c60a6",
            read,
        ),
    )


def taichung(fees, locations):
    """City lot identifiers are only meaningful within the public operator list."""
    free = {"免費", "交通局免費"}
    ids = Counter(r["編號"] for r in fees)
    public = [r for r in locations if r["停車場類別"] == "公有"]
    points = Counter(r["停車場編號"] for r in public)
    by_id = {r["編號"]: r for r in fees}
    for loc in public:
        number = loc["停車場編號"]
        try:
            pos = point((loc["緯度（Y座標）"], loc["經度（X座標）"]))
        except (ValueError, TypeError):
            continue
        if not number or ids[number] != 1 or points[number] != 1:
            yield "", pos, "conflict"
            continue
        row = by_id[number]
        name = row["停車場名稱"]
        if (
            row["收費資訊"] in free
            and row["收費時段"] in free | {"24HR"}
            and row["車格數"].isdigit()
            and int(row["車格數"]) > 0
            and name
            and not BLOCK.search(name)
            and not re.search(r"機車|大客車|貨車|無障礙|https?://|[\r\n]", name)
        ):
            yield name, pos, TAICHUNG
        else:
            yield name, pos, "conflict"


def city_conflicts(feeds, now):
    # Operator's fee schedule conflicts with the city's free list (see README).
    yield (23.096305, 120.284649)
    for kind in ("paid", "private", "available"):
        if feeds[kind]["success"] is not True or not feeds[kind]["data"]:
            raise ValueError("缺少臺南對照資料")
        for row in feeds[kind]["data"]:
            if kind == "available" and row["chargeFee"] in EMPTY:
                if str(row["car"]) != "0":
                    continue
                updated = dt.datetime.fromisoformat(row["update_time"]).replace(
                    tzinfo=TAIWAN
                )
                if not 0 <= (now - updated).total_seconds() <= 900:
                    continue
            raw = row["經緯度"] if kind == "paid" else row["lnglat"]
            try:
                yield point(re.split("[,，]", raw))
            except ValueError:
                continue


ALL_DAY_OPEN = re.compile(r"(?:全天|全日|(?<!\d)24小時)開放|開放(?:全天|全日|24小時)")


def read_tdx(payload, now, warnings=None):
    """Trusted local TDX city CarPark snapshot. Reject unknown and conditional rates."""
    age = (now - stamp(payload["UpdateTime"])).total_seconds()
    if not 0 <= age <= 86400:
        raise ValueError("TDX 時效")
    malformed = False
    for row in payload["CarParks"]:
        # A broken neighbour must not discard fee vetoes elsewhere in the snapshot.
        try:
            pos = row.get("CarParkPosition") or row.get("Position")
            p = point([pos["PositionLat"], pos["PositionLon"]])
        except (AttributeError, KeyError, TypeError, ValueError, OverflowError):
            malformed = True
            continue
        label = row.get("CarParkName")
        name = label.get("Zh_tw") if isinstance(label, dict) else None
        if not isinstance(name, str) or not name.strip():
            malformed = True
            yield "", p, "conflict"
            continue
        text = str(row.get("FareDescription", "")).strip().rstrip("。")
        desc = re.sub(r"\s+", "", str(row.get("Description", "")))
        # Only an explicit opening period can consume the duration "24小時".
        # Keep every other duration visible to the restriction check.
        detail = name + " " + desc
        restrictions = ALL_DAY_OPEN.sub("全天開放", detail)
        if (
            text in FREE
            and row.get("ChargeTypes") in (None, [], [4], 4)
            and row.get("ChargeType") in (None, 4)
            and not BLOCK.search(name + desc)
            and not re.search(r"https?://|[\n\r]", name)
            and "元" not in desc
            and not re.search(
                r"僅|限|最多|最長|專屬|住戶|居民|會員|不得|假日|平日|分鐘|小時|\d\s*元|"
                r"不開放|非公有|私人|顧客|不可|禁止|時段|不含|禁停|夜間|除外|暫停|"
                r"計費|拖吊|另計|逾時|超時|隔日|當日免費|前一天|"
                r"[非不未無沒](?:有|提供|是|為|能|法|再|保證|一定|對外)?(?:全天|全日|開放)|"
                r"全天開放(?:內|後|以內|之內|以後|之後)|(?:全天|全日)[非不未無沒]|(?:前|逾|超過|每次)全天開放|\d{1,2}[:：]\d{2}",
                restrictions,
            )
            and not any(
                row.get(k) not in EMPTY
                for k in (
                    "FareRemark",
                    "VehicleRestriction",
                    "SpecialOffer",
                    "SpecialOfferDescription",
                    "VehicleRestrictionDescription",
                    "Restriction",
                    "ServiceTime",
                    "ServiceTimes",
                )
            )
            and re.search("小型車|小客車|汽車", desc)
            and re.search("24小時|全天|全日", desc)
            and re.search("公有|公共停車場", name + desc)
        ):
            open_all_day = ALL_DAY_OPEN.search(desc)
            yield name, p, ALL_DAY if open_all_day else "TDX"
        else:
            yield name, p, "conflict"
    if malformed and warnings is not None:
        warnings.append("TDX 部分場站缺欄或座標無效")


CURB_CHECKS = {
    "public_road",
    "edge_not_lane",
    "width_ok",
    "no_sign_or_marking_ban",
    "clear_access",
    "outside_junction_and_stop",
    "clear_fire_access",
    "no_crossing_or_sidewalk",
    "no_obstruction",
    "free_all_day",
    "no_special_restriction",
    "no_temporary_control",
    "legal_direction",
}


# 道路交通安全規則 §111 I 2, §112 I 1. Keep statutory distances
# separate from the location tolerance used with map points.
LEGAL_METERS = {"junction": 10, "stop": 10, "hydrant": 5, "fire_exit": 5}
MAP_BUFFER = 5
PRECAUTION = 10  # screening only, not a statutory setback for entrances


def curb_ban(row, mode="car"):
    """An explicit restriction always overrides positive evidence."""
    if (
        any(row.get(k) is False for k in CURB_CHECKS)
        or row.get("marking", "white_edge") not in ("unmarked", "white_edge", "stall")
        or row.get("road_kind", "ordinary") != "ordinary"
        or row.get("prohibitions")
        or ("fee" in row and row["fee"] not in ("no", "免費", "free"))
        or row.get("maxstay")
        or row.get("temporary_only")
        or (
            "allowed_modes" in row
            and (
                not isinstance(row["allowed_modes"], list)
                or mode not in row["allowed_modes"]
            )
        )
        or row.get("hazard")
    ):
        return True
    for key, limit in LEGAL_METERS.items():
        if key + "_m" in row:
            value = row[key + "_m"]
            if type(value) not in (float, int) or not limit < value < math.inf:
                return True
    distances = []
    for key in ("front_cm", "rear_cm"):
        if key in row:
            if type(row[key]) not in (int, float) or not 0 <= row[key] < math.inf:
                return True
            distances.append(row[key])
    if distances:
        return min(distances) > 30 if mode == "yellow" else max(distances) > 40
    return False


def road_screen(maps, root, version, sweep, dest, hazards, services=None):
    """The same PBF is required for way IDs and restrictions."""
    for path in (maps / "road_rules.json", root / "road_rules.json"):
        if not path.is_file():
            continue
        try:
            rules = json.loads(path.read_bytes())
            if rules["stamp"] != version or not rules["blocked"] or not rules["points"]:
                continue
            nearby_points = [
                (kind, point((lat, lon)))
                for kind, lat, lon in rules["points"]
                if abs(lat - dest[0]) < 0.007 and abs(lon - dest[1]) < 0.008
            ]
            for sample in sweep:
                reason = rules["blocked"].get(sample["id"].split("/")[0])
                if reason:
                    sample["blocked"] = reason
            if services is not None:
                services.extend(rules.get("services", []))
            hazards.extend(nearby_points)
            return True
        except (ValueError, TypeError, KeyError, OSError, AttributeError):
            continue
    for sample in sweep:
        sample["blocked"] = "missing_rules"
    return False


def curb_restrictions(records, now, *, white_only=False, mode="car"):
    for row in records:
        excludes = (
            row.get("marking", "white_edge") != "white_edge"
            if white_only
            else curb_ban(row, mode)
        )
        if (
            row.get("source") in {"authority", "field_audit"}
            and excludes
            and stamp(row["checked"]) <= now < stamp(row["expires"])
        ):
            yield row.get("hazard") or "restriction", point(row["point"])


def verified_curbs(records, now, hazards, until, mode="car"):
    for row in records:
        p = point(row["point"])
        if (
            row.get("source") not in {"authority", "field_audit"}
            or not row.get("reference")
            or not row.get("side")
            or not all(row.get(k) is True for k in CURB_CHECKS)
            or curb_ban(row, mode)
            or not 0 <= (now - stamp(row["checked"])).total_seconds() <= 86400
            or not until
            < stamp(row["expires"])
            <= stamp(row["checked"]) + dt.timedelta(days=1)
        ):
            continue
        if restricted(p, hazards, ()):
            continue
        if not re.search(
            r"https?://|[\n\r]|私人|禁停|付費|收費", row["road"] + row["side"]
        ):
            yield (
                row["road"] + row["side"],
                p,
                {"stall": STALL, "unmarked": UNMARKED}.get(
                    row.get("marking"), "路側查核"
                ),
                row["sample_id"],
                row["road"],
            )


YELLOW_BAN = re.compile(r"國道(?!\s*3甲)|[台臺]\s*(?:74|76|65|2己)(?!\d)|環東大道")
STOP_NAME = re.compile(r"[\w .()（）\-·、&'／]{1,60}")
MAX_METERS, MAX_SECONDS = 500, 120


def routed(points, mode, end_radius=60, geometry=False):
    port = int(
        os.getenv(
            {
                "foot": "OMI_FOOT_PORT",
                "yellow": "OMI_YELLOW_PORT",
                "car": "OMI_CAR_PORT",
            }[mode],
            {"foot": "5127", "yellow": "5001", "car": "5128"}[mode],
        )
    )
    profile = "foot" if mode == "foot" else "driving"
    path = ";".join(coord(p[::-1]) for p in points)
    radii = ";".join(["60"] + ["35"] * (len(points) - 2) + [str(end_radius)])
    query = "overview=full&geometries=geojson" if geometry else "overview=false"
    if len(points) > 2:
        query += "&continue_straight=true"
    if mode == "yellow":
        query += "&steps=true"
    url = f"http://127.0.0.1:{port}/route/v1/{profile}/{path}?{query}&radiuses={radii}"
    try:
        with LOCAL.open(url, timeout=2) as res:
            reply = json.load(res)
        if reply["code"] != "Ok":
            return None
        leg = reply["routes"][0]
        if mode == "yellow" and any(
            YELLOW_BAN.search(str(step.get(k, "")))
            for part in leg["legs"]
            for step in part["steps"]
            for k in ("name", "ref", "destinations")
        ):
            return None
        gap = sum(w["distance"] for w in reply["waypoints"])
        if leg["distance"] + gap < meters(points[0], points[-1]) * 0.93:
            return None
        leg["gap"] = gap
        return leg
    except (OSError, KeyError, ValueError, IndexError):
        return None


def route(a, b, mode, end_radius=60):
    leg = routed([a, b], mode, end_radius)
    return leg["duration"] + leg["gap"] / 1.2 if leg else None


def service_allowed(kind, name):
    # OSM shop=convenience also includes parcel counters and small grocers.
    if not STOP_NAME.fullmatch(name) or BLOCK.search(name):
        return False
    if kind == "convenience":
        return bool(
            re.search(
                "7-?Eleven|7-11|全家|FamilyMart|萊爾富|Hi-Life|OK(?:超商|便利|[- ]?Mart|$)|便利商店",
                name,
                re.IGNORECASE,
            )
        )
    return kind == "fuel" and not re.search("瓦斯|加氣|柴油專|漁船|漁港", name)


def along_route(origin, end, mode, requested, services):
    """Shortlist on the original polyline, then price the entire diversion together."""
    direct = routed([origin, end], mode, geometry=True)
    if not direct:
        return None
    grid = defaultdict(list)
    for kind, name, lat, lon in services:
        if kind in requested and service_allowed(kind, name):
            grid[int(lat * 1000), int(lon * 1000)].append((kind, name, (lat, lon)))
    nearest = {}
    for i, (lon, lat) in enumerate(direct["geometry"]["coordinates"]):
        x, y = int(lat * 1000), int(lon * 1000)
        for dx, dy in itertools.product((-1, 0, 1), repeat=2):
            for stop in grid.get((x + dx, y + dy), ()):
                d = meters((lat, lon), stop[2])
                if d <= 60 and (stop not in nearest or d < nearest[stop][0]):
                    nearest[stop] = (d, i)
    pool = []
    for kind in requested:
        pool.extend(
            sorted(
                (d, i, k, n, p) for (k, n, p), (d, i) in nearest.items() if k == kind
            )[:6]
        )
    best = None
    for size in range(len(requested), 0, -1):
        for group in itertools.combinations(pool, size):
            if len({r[2] for r in group}) != size:
                continue
            stops = [
                {"kind": k, "name": n, "point": p}
                for _, i, k, n, p in sorted(group, key=lambda row: row[1])
            ]
            via = routed([origin, *(s["point"] for s in stops), end], mode)
            if not via:
                continue
            # Include the out-and-back gap between a mapped POI and the road.
            gap = 2 * max(0, via["gap"] - direct["gap"])
            distance = math.ceil(max(0, via["distance"] - direct["distance"]) + gap)
            seconds = math.ceil(
                max(0, via["duration"] - direct["duration"]) + gap / 1.2
            )
            if (
                distance <= min(MAX_METERS, direct["distance"] * 0.1)
                and seconds <= MAX_SECONDS
                and (
                    not best or (seconds, distance) < (best["seconds"], best["meters"])
                )
            ):
                best = {"stops": stops, "seconds": seconds, "meters": distance}
        if best:
            return best
    return None


def rank(items, dest, origin, routing=route, *, mode="car", scenario="outing"):
    walking = []
    for name, pos, source in sorted(items, key=lambda item: meters(dest, item[1])):
        if meters(pos, dest) > 1800:
            break
        if not eligible(source, scenario) or BLOCK.search(name):
            continue
        secs = routing(pos, dest, "foot", 100)
        if secs is not None and secs <= 1500:
            walking.append(
                {
                    "minutes": max(1, math.ceil(secs / 60)),
                    "name": name,
                    "point": pos,
                    "source": source,
                    **classify(source),
                }
            )
    chosen = []
    start = origin
    # A short walk to an estimate must not displace a routable, verified stop.
    for item in sorted(
        walking,
        key=lambda c: (c["source"] in (INFERRED, AERIAL), priority(c, scenario)),
    ):
        pos = item["point"]
        if any(
            meters(pos, c["point"]) < 60 or c["name"] == item["name"] for c in chosen
        ):
            continue
        if start and routing(start, pos, mode) is None:
            continue
        if routing(pos, dest, mode, 100) is None:
            continue
        chosen.append(item)
        if item["source"] not in (INFERRED, AERIAL):
            start = pos
        if len(chosen) == 3:
            break
    return sorted(chosen, key=lambda c: priority(c, scenario))


def directions(dest, choices=(), origin=None, mode="car"):
    args = {"api": 1, "travelmode": "driving", "destination": coord(dest)}
    if mode == "yellow":
        args["avoid"] = "highways"
    if choices:
        args["waypoints"] = "|".join(coord(c["point"]) for c in choices)
    if origin:
        args["origin"] = coord(origin)
    return "https://www.google.com/maps/dir/?" + urlencode(args)


def closures(notes, now, until):
    first = now.astimezone(TAIWAN).date()
    last = until.astimezone(TAIWAN).date()
    for row in notes.get("closures", []):
        if dt.date.fromisoformat(
            row["start"]
        ) <= last and first <= dt.date.fromisoformat(row["end"]):
            yield point(row["point"])


def restricted(pos, hazards, conflicts):
    return any(meters(pos, p) <= 35 for p in conflicts) or any(
        meters(pos, p)
        <= (LEGAL_METERS[kind] + MAP_BUFFER if kind in LEGAL_METERS else PRECAUTION)
        for kind, p in hazards
    )


def nearest_sample(sweep, road, pos):
    return min(
        (s for s in sweep if s["road"] == road and meters(s["point"], pos) <= 8),
        key=lambda s: meters(s["point"], pos),
        default=None,
    )


def observed_shoulders(root, sweep, choices, hazards, conflicts, mode="car"):
    """Keep undated and conflicting records visible for follow-up."""
    path = root / "observations.json"
    if not path.exists():
        return []
    leads = []
    for row in json.loads(path.read_bytes()):
        if row.get("source") != "observed_free" or row.get("type") != "white_edge":
            continue
        pos = point(row["point"])
        if any(meters(pos, item["point"]) < 60 for item in choices + leads):
            continue
        match = nearest_sample(sweep, row["road"], pos)
        if not match:
            continue
        blocked = (
            match.get("blocked")
            or restricted(pos, hazards, conflicts)
            or curb_ban(row, mode)
            or row.get("marking", "white_edge") != "white_edge"
        )
        leads.append(
            {
                "name": row["name"],
                "point": pos,
                "sample": match["id"],
                "road": row["road"],
                "reported": row.get("reported"),
                "status": "conflict" if blocked else "observed_free",
            }
        )
    return leads


def recent(date, now, until):
    try:
        day = dt.date.fromisoformat(date)
    except (ValueError, TypeError):
        return False
    return (
        day <= now.astimezone(TAIWAN).date()
        and (until.astimezone(TAIWAN).date() - day).days < 30
    )


def shoulder_options(leads, edges, sweep, hazards, conflicts, now, until, mode="car"):
    """Join individual aerial observations to dated, same-side free reports."""
    days = {t.astimezone(TAIWAN).strftime("%m-%d") for t in (now, until)}
    for lead in leads:
        if (
            lead["status"] != "observed_free"
            or not recent(lead["reported"], now, until)
            or restricted(lead["point"], hazards, conflicts)
        ):
            continue
        way, _, _, side = lead["sample"].split("/")
        sections = [
            e
            for e in edges
            if (e["road"], e["way"], e["side"]) == (lead["road"], way, side)
        ]
        if any(days.intersection(e.get("avoid", [])) for e in sections):
            lead["status"] = "conflict"
            continue
        yield lead["name"], lead["point"], OBSERVED
        for section in sections:
            yield from aerial_bays(
                section, sweep, hazards, conflicts, now, until, mode, lead
            )


def aerial_tile(bay):
    """Match a PHOTO2 tile to the claimed point, without loading it at runtime."""
    tile = re.fullmatch(
        r"https://wmts\.nlsc\.gov\.tw/wmts/PHOTO2/default/GoogleMapsCompatible/(19|20)/(\d{1,7})/(\d{1,7})",
        str(bay.get("photo")),
    )
    if not tile:
        return False
    zoom, row, col = map(int, tile.groups())
    lat, lon = point(bay["point"])
    scale = 2**zoom
    y = math.asinh(math.tan(math.radians(lat))) / math.pi
    return int((1 - y) * scale / 2) == row and int((lon + 180) * scale / 360) == col


def aerial_bays(section, sweep, hazards, conflicts, now, until, mode, lead=None):
    """Only individually reviewed bays qualify. An unreviewed sample is never a bay."""
    way, side = section["way"], section["side"]
    if any(
        t.astimezone(TAIWAN).strftime("%m-%d") in section.get("avoid", [])
        for t in (now, until)
    ):
        return
    if not recent(section["reviewed"], now, until):
        return
    for bay in section["bays"]:
        if not lead and (bay.get("marking") != "white_edge" or not aerial_tile(bay)):
            continue
        pos = point(bay["point"])
        width = bay.get("width_m")
        if (
            curb_ban(bay, mode)
            or (
                "width_m" in bay
                and (type(width) not in (int, float) or not 2.3 <= width < math.inf)
            )
            or bay.get("marking", "white_edge") != "white_edge"
            or not bay.get("photo")
            or not (
                bay.get("evidence") == "vehicle_outside_edge"
                or (bay.get("evidence") == "edge_width" and width is not None)
            )
        ):
            continue
        if lead and not 60 <= meters(pos, lead["point"]) <= 350:
            continue
        if restricted(pos, hazards, conflicts):
            continue
        sample = nearest_sample(sweep, section["road"], pos)
        if (
            sample
            and not sample.get("blocked")
            and sample["id"].startswith(way + "/")
            and sample["id"].endswith("/" + side)
        ):
            yield bay["name"], pos, INFERRED if lead else AERIAL


def arrival(local, center, entrances):
    """Match both OSM IDs in the local map. Never substitute an arbitrary gate."""
    gates = {
        entrances[ref]
        for _, kind, pos, ref, _ in local
        if kind == "place" and ref in entrances and meters(pos, center) < 1
    }
    matches = [
        pos
        for _, kind, pos, ref, _ in local
        if kind == "gate" and ref in gates and meters(pos, center) <= 500
    ]
    return matches[0] if len(matches) == 1 else center


def render(label, dest, choices, origin, finish, leads=(), center=None, plan=None):
    plan = plan or {}
    mode = plan.get("vehicle", "car")
    scenario = plan.get("scenario", "outing")
    vehicle_label = "騎黃牌重機" if mode == "yellow" else "開車"
    lines = [f"{vehicle_label}去{label}｜免費停車", STRATEGY[scenario]]
    if plan.get("until"):
        lines.append(
            "預計停到 "
            + stamp(plan["until"]).astimezone(TAIWAN).strftime("%m/%d %H:%M")
            + "（台灣時間）"
        )
    stops_to_visit = verified_choices(choices)
    lines.append(f"已核 {len(stops_to_visit)}/3（依來源紀錄，仍須現場確認）")
    for i, item in enumerate(stops_to_visit, 1):
        if item["source"] == OBSERVED:
            place = f"{item['name']} {coord(item['point'])}，曾實停免費"
        else:
            place = f"{item['name']}（{item['source']}） {coord(item['point'])}"
        info = classify(item["source"])
        lines.append(
            f"{i}. 【{info['kind']}・風險{info['risk']}】{place}，步行約 {item['minutes']} 分｜{info['stay']}"
        )
    for item in choices:
        if item["source"] in (INFERRED, AERIAL):
            lines.append(
                f"待查推估（不計入、不導航）｜{item['name']}（{item['source']}） "
                f"{coord(item['point'])}，估計步行 {item['minutes']} 分"
            )
    if mode == "yellow" and choices:
        lines.append(
            "黃牌可停小型車格，先看車種限制與場規。路邊順向靠邊，前輪或後輪外側距路緣不逾 30 公分（道安規則第 112 條）。Maps 會重算，已設避開高速公路，仍須核對禁行路段。"
        )
    if any(c["source"] in (OBSERVED, INFERRED, AERIAL, "路側查核") for c in choices):
        lines.append(
            "路肩須整車停在白線外，確認無紅黃線、禁停牌、私人告示或費用。遇彎道、險坡、狹路警告標誌、槽化線、交通島或施工路段就跳過。"
        )
    if any(c["source"] == AERIAL for c in choices):
        lines.append(
            "航照僅見白線外有車，未實停，寬度、產權與告示待現場確認。勿擋住戶或店家出入口，整車放不下或需繳費就跳過。"
        )
    if any(c["source"] == OSM_LOT for c in choices):
        lines.append(
            "OpenStreetMap 標示開放且免費，未現勘。若有繳費、車種或時段限制就跳過。"
        )
    if any(c["source"] == INFERRED for c in choices):
        lines.append(
            "同段推估依航照及附近實停紀錄，未逐點實停，告示與實際寬度待現場確認。"
        )
    if any(c["source"] in CURB_SOURCES for c in choices):
        lines.append(
            "白線或無標線都不保證能停。避開路口 10 公尺內、站牌前後各 10 公尺內、消防栓與消防車出入口 5 公尺內，"
            "勿占行人動線、公共場所出入口或妨礙通行（道安規則第 111、112 條）。"
            + (
                "順向靠右（單行道靠邊），前後輪外側距路緣各不超過 40 公分。"
                if mode == "car"
                else ""
            )
        )
    choices = stops_to_visit
    if len(choices) < 3:
        lines.append(
            "無過夜依據的路側與場站均略過。"
            if scenario == "overnight"
            else "其他位置尚待查核。"
        )
    for lead in leads:
        pos = point(lead["point"])
        if (
            lead["status"] not in {"observed_free", "conflict"}
            or meters(pos, dest) > 610
            or not re.fullmatch(r"[\w（）()、 -]{1,45}", lead["name"])
        ):
            raise ValueError("路肩資料不符")
        note = (
            "附近有站牌、出入口或其他限制疑慮，不列入導航。"
            if lead["status"] == "conflict"
            else "當日標誌、管制與通行空間待查，不列入導航。"
        )
        lines.append(f"白線路肩候選｜{lead['name']} {coord(pos)}，曾實停免費。{note}")
    detour = plan.get("detour")
    found = set()
    if detour:
        stops = detour["stops"]
        found = {s["kind"] for s in stops}
        names = " → ".join(SERVICES[s["kind"]] + " " + s["name"] for s in stops)
        lines.append(
            f"順路補給｜{names}，全程多約 {detour['meters']} 公尺、{detour['seconds']} 秒，不含停留。營業與停放依店規，不列為停車備案。"
        )
        lines.append(
            "先補給到第 1 處 " + directions(choices[0]["point"], stops, origin, mode)
        )
    for k in plan.get("requested", []):
        if k not in found:
            lines.append(SERVICES[k] + "未能確認順路，略過。")
    if choices:
        if detour and len(choices) > 1:
            lines.append(
                "第 1 處無位再續行 "
                + directions(dest, choices[1:], choices[0]["point"], mode)
            )
        elif not detour:
            lines.append("依序找位 " + directions(dest, choices, origin, mode))
        lines.append("停留後直達終點 " + directions(finish, mode=mode))
    endpoint = (
        "地圖標示的主要入口"
        if center and meters(point(center), dest) > 1
        else "地圖定位點"
    )
    lines.append(
        f"步行估至{endpoint}，空位與臨時管制未確認，以現場標誌為準。路網 © OpenStreetMap contributors (ODbL)"
    )
    return "\n".join(lines)


def parse(event):
    if not travel_mode(event):
        return False, None
    if event.get("destination"):
        return True, event["destination"]

    text = event.get("text", "")
    # A later explicit change wins, but a time or an errand is not a destination.
    target = r"(?:前往|去|往|到|目的地[是為：: ]*|前進)\s*(.+)"
    transport = rf"(?:改(?:成|為)?)?(?:{DRIVING}|{YELLOW})"
    prefix = rf"(?:我要|我|現在|今天|明天)?{transport}"
    neg_head = r"(?:[不沒別](?:要|再|用|有|想|是)?|並非|沒有(?:要|再)?)"
    explicit_change = (
        rf"(?:改(?:去|往|到|前往)|目的地[是為：: ]*|改(?:成|為)?(?:{DRIVING}|{YELLOW}))"
    )
    split_text = re.sub(
        rf"(?P<neg>{neg_head})?(?P<chg>改(?:去|往|到|前往))",
        lambda m: m[0] if m["neg"] else "\n" + m["chg"],
        text,
    )
    dest = None
    after_mode = False
    for clause in re.split(r"[，,。！？；;\n]", split_text):
        clause = clause.partition("停到")[0].strip()
        if not clause:
            continue
        if re.search(
            rf"(?:順路|沿途|途中|路上|中途|沿路|先[去到](?:加油|超商|便利商店))|"
            rf"{neg_head}(?:改)?(?:去|往|到|前往|前進)",
            clause,
        ):
            after_mode = False
            continue
        match = re.search(target, clause)
        if match:
            candidate = re.split(
                rf"改(?:成|為)?(?:{DRIVING}|{YELLOW})|開車出發|出發|順路|沿途|過夜|短停|買東西|找免費停車|免費停車|找停車|停車|附近有|怎麼走| +(?:我|現在)?開車",
                match[1],
            )[0].strip()
            if candidate and (dest is None or re.search(explicit_change, clause)):
                dest = candidate
        elif (
            after_mode
            and not TRANSPORT.search(clause)
            and not re.search(r"過夜|短停|買東西|找車位|出發|停車|加油|超商", clause)
        ):
            dest = clause
        after_mode = bool(re.fullmatch(prefix, clause))
    if not dest:
        match = re.match(rf"^{prefix}[，,：: ]+([^，,。！？\n]+)", text) or re.match(
            rf"^([^，,。！？\n]+?)[，, ]+{prefix}", text
        )
        if match and not TRANSPORT.search(match[1]):
            dest = match[1].strip()
    return True, dest


def hold(reason):
    return {"action": "hold", "reason": reason}


def lot_conflict(name, tags, mode):
    """An explicit restriction also vetoes nearby candidates from other feeds."""
    label = " ".join(
        [name, *(tags.get(k, "") for k in ("name", "operator", "description", "note"))]
    )
    return (
        tags.get("access", "yes") not in ("yes", "public")
        or tags.get("fee", "no") != "no"
        or any(
            tags.get(key, "yes") not in ("yes", "public")
            or key + ":conditional" in tags
            for key in (
                "vehicle",
                "motor_vehicle",
                "motorcycle" if mode == "yellow" else "motorcar",
            )
        )
        or tags.get("opening_hours", "24/7") != "24/7"
        or tags.get("maxstay")
        or tags.get("overnight") == "no"
        or any(
            k.endswith(":conditional") or k.startswith(("charge", "fee:", "payment:"))
            for k in tags
        )
        or any(k in tags for k in ("emergency", "parking:condition", "restriction"))
        or bool(BLOCK.search(label))
        or bool(
            re.search(
                r"[\x00-\x1f]|https?://|大客車|大型車|貨車|聯結車|無障礙|機車|自行車|巴士|遊覽車|"
                r"限[定供]|顧客|繳費|每小時|元/|\d\s*元|private|paid|customers|reserved",
                label,
                re.IGNORECASE,
            )
        )
    )


def mapped_lot(name, tags, pos, dest, mode):
    """Missing proof prevents selection but is not itself a cross-feed veto."""
    if (
        mode != "car"
        or tags.get("fee") != "no"
        or tags.get("access") not in ("yes", "public")
        or tags.get("parking", "surface") != "surface"
        or lot_conflict(name, tags, mode)
    ):
        return None
    if not name or name == "停車場":
        operator = tags.get("operator", "")
        if operator.endswith("停車場"):
            return operator
        east = (pos[1] - dest[1]) * math.cos(math.radians(dest[0]))
        bearing = math.degrees(math.atan2(east, pos[0] - dest[0]))
        direction = ("北", "東北", "東", "東南", "南", "西南", "西", "西北")[
            round(bearing / 45) % 8
        ]
        return f"無名停車場（目的地{direction}方直線約{round(meters(pos, dest), -1):.0f}公尺）"
    return name


def handle(event, root, now=None, trusted=None):
    active, target = parse(event)
    if not active:
        return {"action": "pass"}
    if not target:
        return hold("目的地尚未解析")
    now = now or dt.datetime.now(TAIWAN)
    trusted = trusted or {}
    mode = vehicle(event)
    scenario, requested = preferences(event)
    scenario, until = window(event, now, scenario)
    if until <= now or until > now + dt.timedelta(hours=24):
        return hold("請在出發前重新查核時效")
    maps = Path(os.getenv("OMI_MAP_DIR", root))
    db = sqlite3.connect((maps / "tw.db").resolve().as_uri() + "?mode=ro", uri=True)
    try:
        version = db.execute("SELECT stamp FROM meta").fetchone()[0]
        if not 0 <= (now - stamp(version)).days <= 30:
            return hold("路網過期")
        center = resolve(db, target)
        if not center:
            return hold("地點同名或缺少座標")
        notes_path = root / "map_notes.json"
        notes = json.loads(notes_path.read_bytes()) if notes_path.exists() else {}
        dest = center
        if (
            notes.get("entrances")
            and isinstance(target, str)
            and not re.match(r"^\s*\d+\.", target)
        ):
            dest = arrival(nearby(db, center, 500), center, notes["entrances"])
        finish = resolve(db, event["finish"]) if event.get("finish") else dest
        if finish == center:
            finish = dest
        if not finish:
            return hold("地點同名或缺少座標")
        origin = event.get("location") or event.get("origin")
        origin = resolve(db, origin) if origin else None
        local = nearby(db, dest, 1850)
        junctions = []
        sweep = list(curbs(db, dest, junctions=junctions))
    finally:
        db.close()
    items, warnings, conflicts = [], [], list(closures(notes, now, until))
    city = county(maps, dest)
    hazards = junctions + [
        (kind, pos)
        for _, kind, pos, _, _ in local
        if kind in ("stop", "gate", "hydrant")
    ]
    services = []
    screened = road_screen(
        maps, root, version, sweep, dest, hazards, services if requested else None
    )
    if not screened:
        warnings.append("缺同版道路限制資料，路側暫不導航")
    lots = [(name, pos, tags) for name, kind, pos, _, tags in local if kind == "lot"]
    for name, pos, tags in lots:
        if lot_conflict(name, tags, mode):
            conflicts.append(pos)
        elif label := mapped_lot(name, tags, pos, dest, mode):
            items.append((label, pos, OSM_LOT))
    if city == "Tainan" or (
        not city and 22.8 < dest[0] < 23.45 and 119.99 < dest[1] < 120.7
    ):
        try:
            feeds = {k: refresh_tainan(root, now, k) for k in CITY_FEEDS}
            conflicts.extend(city_conflicts(feeds, now))
            items.extend(tainan(feeds["tn"], conflicts))
        except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError):
            return hold("臺南停車對照資料失效")
    if city == "Taichung":
        try:
            for name, pos, source in list(taichung(*taichung_feeds(root, now))):
                if source == "conflict":
                    conflicts.append(pos)
                else:
                    items.append((name, pos, source))
        except (
            OSError,
            ValueError,
            TypeError,
            KeyError,
            csv.Error,
            subprocess.SubprocessError,
        ):
            return hold("臺中停車對照資料失效")
    feeds = list(root.glob("tdx-*.json"))
    snapshots = trusted.get("tdx", [])
    if not feeds and not snapshots:
        warnings.append("未取得 TDX 快照")
    for path in feeds + snapshots:
        try:
            payload = json.loads(path.read_bytes()) if isinstance(path, Path) else path
            for name, pos, source in read_tdx(payload, now, warnings):
                if source == "conflict":
                    conflicts.append(pos)
                else:
                    items.append((name, pos, source))
        except (KeyError, ValueError, OSError, TypeError):
            warnings.append("TDX 缺欄或過期")
    for path in list(root.glob("stops-*.json")) + trusted.get("stops", []):
        for stop in json.loads(path.read_bytes()) if isinstance(path, Path) else path:
            pos = stop["StopPosition"]
            hazards.append(("stop", point([pos["PositionLat"], pos["PositionLon"]])))
    audit = root / "curbs.json"
    records = (json.loads(audit.read_bytes()) if audit.exists() else []) + trusted.get(
        "curbs", []
    )
    if records:
        hazards.extend(curb_restrictions(records, now, mode=mode))
        active = list(verified_curbs(records, now, hazards, until, mode))
        # Keep one alternative per physical stretch and require a matching scanned side.
        for name, pos, source, sample, road in active:
            if any(
                not s.get("blocked")
                and s["id"] == sample
                and s["road"] == road
                and meters(s["point"], pos) <= 5
                for s in sweep
            ):
                items.append((name, pos, source))
    # A current unmarked-road survey can still qualify on its own, but it
    # contradicts a report that relies on a white edge at the same location.
    shoulder_hazards = hazards + list(curb_restrictions(records, now, white_only=True))
    leads = observed_shoulders(root, sweep, [], shoulder_hazards, conflicts, mode)
    items.extend(
        shoulder_options(
            leads,
            notes.get("edges", []),
            sweep,
            shoulder_hazards,
            conflicts,
            now,
            until,
            mode,
        )
    )
    if screened:
        shoulder_hazards.extend(
            ("restriction", lead["point"])
            for lead in leads
            if lead["status"] == "conflict"
        )
        for section in notes.get("aerial_edges", []):
            items.extend(
                aerial_bays(
                    section, sweep, shoulder_hazards, conflicts, now, until, mode
                )
            )
    items = [
        i
        for i in items
        if meters(i[1], dest) <= 1800
        and not any(meters(i[1], p) <= 35 for p in conflicts)
    ]
    choices = rank(items, dest, origin, mode=mode, scenario=scenario)
    if scenario == "overnight":
        leads = []
    verified = verified_choices(choices)
    if mode == "yellow" and not verified:
        warnings.append("無符合條件的黃牌候選或路徑，未改用汽車路網")
    detour = (
        along_route(origin, verified[0]["point"], mode, requested, services)
        if origin and verified and requested
        else None
    )
    plan = {
        "scenario": scenario,
        "vehicle": mode,
        "until": until.isoformat(timespec="minutes"),
        "requested": requested,
        "detour": detour,
        "options": choices,
        "verified_count": len(verified),
    }
    leads = [
        lead
        for lead in leads
        if all(meters(lead["point"], c["point"]) >= 60 for c in choices)
    ][:3]
    if any(c["source"] == INFERRED for c in choices):
        warnings.append("同段路肩免費依附近實停推估，告示待確認")
    if any(c["source"] == AERIAL for c in choices):
        warnings.append("航照推估，未實停，白線外淨寬、私人告示及費用待現場確認")
    label = target if isinstance(target, str) else coord(dest)
    if len(verified) < 3:
        warnings.append("可靠候選或可驗證路徑不足三處，需補查")
    return {
        "action": "replace",
        "complete": len(verified) == 3,
        "choices": choices,
        "reply": render(label, dest, choices, origin, finish, leads, center, plan),
        "leads": leads,
        "warnings": warnings,
        "audit": {
            "plan": plan,
            "destination": dest,
            "center": center,
            "city": city,
            "origin": origin,
            "finish": finish,
            "stops": sum(k == "stop" for k, _ in hazards),
            "road_rules": version if screened else None,
            "curb_screen": [
                {
                    "point": c["point"],
                    "nearest_m": {
                        kind: min(
                            (
                                round(meters(c["point"], p), 1)
                                for k, p in hazards
                                if k == kind
                            ),
                            default=None,
                        )
                        for kind in (*LEGAL_METERS, "gate", "crossing")
                    },
                }
                for c in choices
                if c["source"] in CURB_SOURCES
            ],
            "lots": len(lots),
            "samples": len(sweep),
            "sides": len(
                {(s["id"].split("/")[0], s["id"].split("/")[-1]) for s in sweep}
            ),
        },
        "review": sweep,
    }


def main():
    sys.stdin.reconfigure(encoding="utf-8-sig")
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        payload = json.load(sys.stdin)
        if "--bridge" in sys.argv:
            result = handle(
                payload["event"], Path(sys.argv[1]), trusted=payload["data"]
            )
        else:
            result = handle(payload, Path(sys.argv[1]))
        if "--audit" in sys.argv:
            for lead in result.get("leads", []):
                lead["street_view"] = (
                    "https://www.google.com/maps/@"
                    + "?"
                    + urlencode(
                        {
                            "api": 1,
                            "map_action": "pano",
                            "viewpoint": coord(lead["point"]),
                        }
                    )
                )
        if "--audit" not in sys.argv:
            result.pop("review", None)
    except (
        IndexError,
        KeyError,
        ValueError,
        TypeError,
        AttributeError,
        OSError,
        sqlite3.Error,
    ) as error:
        result = hold(type(error).__name__)
    print(json.dumps(result, ensure_ascii=False))
    return 2 if result["action"] == "hold" else 0


if __name__ == "__main__":
    sys.exit(main())
