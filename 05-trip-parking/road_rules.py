"""Build exclusion evidence alongside the OSM release, including older indexes."""

import json
import sys
from pathlib import Path


def way_ban(tags):
    # Treat trunk and either-side restrictions conservatively, even if unsigned.
    if tags.get("highway") in {
        "trunk",
        "trunk_link",
        "motorway",
        "motorway_link",
        "construction",
    } or any(tags.get(k) == "yes" for k in ("motorroad", "expressway")):
        return "controlled"
    for key in ("bridge", "tunnel", "construction"):
        if tags.get(key, "no") != "no":
            return key
    if tags.get("junction") in ("roundabout", "circular"):
        return "roundabout"
    if tags.get("motor_vehicle") in ("no", "private") or tags.get("vehicle") in (
        "no",
        "private",
    ):
        return "access"
    for key, value in tags.items():
        if key.endswith(":fee") and value == "no":
            continue
        if key.startswith("parking:") and (
            value in ("no", "private", "customers", "permit", "residents")
            or "no_parking" in value
            or "no_stopping" in value
            or "conditional" in key
            or "restriction" in key
            or "fee" in key
            and value != "no"
            or "ticket" in value
            or "paid" in value
        ):
            return "parking"
    return None


def service(obj):
    tags = obj.tags
    if tags.get("shop") == "convenience":
        kind = "convenience"
    elif tags.get("amenity") == "fuel":
        kind = "fuel"
    else:
        return
    if any(
        tags.get(k) in ("private", "no", "permit")
        for k in ("access", "vehicle", "motor_vehicle")
    ):
        return
    name = tags.get("name") or tags.get("brand") or tags.get("operator")
    if not name:
        return
    if obj.is_node():
        return [kind, name, obj.location.lat, obj.location.lon]
    nodes = [(n.lat, n.lon) for n in obj.nodes if n.location.valid()]
    if nodes and obj.is_closed():
        return [kind, name, *(round(sum(v) / len(v), 7) for v in zip(*nodes[:-1]))]


def build_rules(pbf, output):
    import osmium as osm

    stream = osm.FileProcessor(pbf, osm.osm.NODE | osm.osm.WAY)
    stream.with_locations().with_filter(
        osm.filter.KeyFilter("highway", "railway", "amenity", "emergency", "shop")
    )
    services = []
    blocked, points = {}, []
    for obj in stream:
        tags = obj.tags
        if stop := service(obj):
            services.append(stop)
        highway = tags.get("highway")
        if obj.is_way():
            if highway and (reason := way_ban(dict(tags))):
                blocked[str(obj.id)] = reason
            continue
        if highway == "crossing":
            kind = "crossing"
        elif highway in ("traffic_signals", "stop", "give_way"):
            kind = "junction"
        elif tags.get("railway") in ("level_crossing", "crossing"):
            kind = "rail"
        elif tags.get("amenity") == "taxi":
            kind = "taxi"
        elif tags.get("emergency") == "fire_service_inlet":
            kind = "fire_access"
        else:
            continue
        points.append([kind, obj.location.lat, obj.location.lon])
    data = {
        "stamp": stream.header.get("osmosis_replication_timestamp"),
        "blocked": blocked,
        "points": points,
        "services": services,
    }
    Path(output).write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    print(
        data["stamp"],
        "blocked ways",
        len(blocked),
        "hazards",
        len(points),
        "services",
        len(services),
    )


if __name__ == "__main__":
    build_rules(*sys.argv[1:])
