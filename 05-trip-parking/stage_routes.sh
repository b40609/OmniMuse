#!/bin/sh
# Usage: run inside the OSRM WSL distribution with a NEW release id.
# This prepares containers only. Activation is a separate operation.
set -eu
id=$1
case "$id" in ''|*[!0-9]*) exit 2;; esac
src=$2
target=/root/omimuse-parking-$id
for f in tw.osm.pbf tw.db counties.json road_rules.json; do test -s "$src/$f"; done
python3 -B - "$src" <<'PY'
import json,sqlite3,sys
from pathlib import Path
src=Path(sys.argv[1])
db=sqlite3.connect((src/"tw.db").resolve().as_uri()+"?mode=ro",uri=True)
if (db.execute("pragma quick_check").fetchone()!=("ok",)
    or json.loads((src/"road_rules.json").read_bytes())["stamp"]!=db.execute("select stamp from meta").fetchone()[0]
    or db.execute("select count(*) from road").fetchone()[0]<500000
    or len(json.loads((src/"counties.json").read_bytes()))!=22):
    raise SystemExit("incomplete map")
print(db.execute("select stamp from meta").fetchone())
PY
mkdir "$target"
cp "$src/tw.osm.pbf" "$src/tw.db" "$src/counties.json" "$src/road_rules.json" "$target/"
image=$(docker inspect omi-parking-foot --format '{{.Image}}')
for mode in foot car; do
  dir=$target/$mode
  mkdir "$dir"
  ln "$target/tw.osm.pbf" "$dir/tw.osm.pbf"
  for op in extract partition customize; do
    set -- -t 4 /data/tw.osrm
    if [ "$op" = extract ]; then set -- -t 4 -p "/opt/$mode.lua" /data/tw.osm.pbf; fi
    docker run --rm -v "$dir:/data" "$image" "osrm-$op" "$@" > "$dir/$op.log" 2>&1
  done
  docker create --name "omi-parking-$mode-$id" -p 127.0.0.1::5000 -v "$dir:/data:ro" "$image" osrm-routed -t 3 --algorithm mld /data/tw.osrm
done
