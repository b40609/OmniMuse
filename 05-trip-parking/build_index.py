"""Build a new local OSM index. Never overwrite a live database."""

import datetime as dt
import json
import sqlite3
import sys
from pathlib import Path

import osmium as osm


def build(pbf, output):
    Path(output).touch(exist_ok=False)
    db = sqlite3.connect(output)
    db.executescript("""
        CREATE TABLE meta(stamp TEXT);
        CREATE TABLE poi(name TEXT, kind TEXT, lat REAL, lon REAL, ref TEXT, tags TEXT);
        CREATE TABLE road(ref INTEGER PRIMARY KEY, name TEXT, geometry TEXT);
        CREATE VIRTUAL TABLE bounds USING rtree(ref, south,north,west,east);
    """)
    stream = osm.FileProcessor(pbf, osm.osm.NODE | osm.osm.WAY).with_locations()
    stamp = stream.header.get("osmosis_replication_timestamp")
    dt.datetime.fromisoformat(stamp)
    db.execute("INSERT INTO meta VALUES (?)", (stamp,))
    stream.with_filter(
        osm.filter.KeyFilter(
            "highway",
            "amenity",
            "name",
            "name:zh",
            "public_transport",
            "entrance",
            "barrier",
            "emergency",
        )
    )
    roads = {
        "residential",
        "primary",
        "secondary",
        "tertiary",
        "trunk",
        "unclassified",
        "service",
        "living_street",
        "road",
    }
    for obj in stream:
        tags = obj.tags
        highway = tags.get("highway")
        name = tags.get("name:zh") or tags.get("name") or ""
        street = (
            highway in roads
            and obj.is_way()
            and tags.get("access") not in ("no", "private")
        )
        if tags.get("amenity") == "parking":
            kind = "lot"
        elif highway == "bus_stop" or tags.get("public_transport") in (
            "platform",
            "stop_position",
        ):
            kind = "stop"
        elif tags.get("emergency") == "fire_hydrant":
            kind = "hydrant"
        elif tags.get("entrance") or tags.get("barrier") == "gate":
            kind = "gate"
        elif name and not highway:
            kind = "place"
        elif street:
            kind = ""
        else:
            continue
        if obj.is_node():
            lat, lon = obj.location.lat, obj.location.lon
        else:
            pts = [(n.lat, n.lon) for n in obj.nodes if n.location.valid()]
            if not pts:
                continue
            ys, xs = zip(*pts)
            if street:
                db.execute(
                    "INSERT INTO road VALUES(?,?,?)",
                    (
                        obj.id,
                        tags.get("ref") or name or highway,
                        json.dumps(pts, separators=(",", ":")),
                    ),
                )
                db.execute(
                    "INSERT INTO bounds VALUES(?,?,?,?,?)",
                    (obj.id, min(ys), max(ys), min(xs), max(xs)),
                )
            if not kind:
                continue
            lat, lon = (min(ys) + max(ys)) / 2, (min(xs) + max(xs)) / 2
        detail = dict(tags) if kind == "lot" else {}
        db.execute(
            "INSERT INTO poi VALUES (?,?,?,?,?,?)",
            (
                name,
                kind,
                lat,
                lon,
                obj.type_str() + str(obj.id),
                json.dumps(detail, ensure_ascii=False),
            ),
        )
    db.executescript("""
        CREATE INDEX by_name ON poi(name);
        CREATE INDEX nearby ON poi(lat,lon);
    """)
    print(
        stamp,
        db.execute("SELECT kind,count(*) FROM poi GROUP BY kind").fetchall(),
        "roads",
        db.execute("SELECT count(*) FROM road").fetchone()[0],
    )
    db.close()


if __name__ == "__main__":
    build(*sys.argv[1:])
