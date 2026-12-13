#!/bin/sh
# Run inside the OSRM host. Only start the two dedicated loopback routers.
set -eu
cd "$(dirname "$0")"
suffix=""
if [ -f "$1/map-release" ]; then
  release=$(cat "$1/map-release")
  case "$release" in ''|*[!0-9]*) exit 2;; esac
  suffix="-$release"
  export OMI_MAP_DIR="/root/omimuse-parking-$release"
  test -s "$OMI_MAP_DIR/tw.db" && test -s "$OMI_MAP_DIR/counties.json" || exit 2
else
  unset OMI_MAP_DIR
fi
for profile in foot car; do
  name="omi-parking-$profile$suffix"
  if [ "$(docker inspect --format '{{.State.Running}}' "$name")" != true ]; then
    docker start "$name" >/dev/null
  fi
  address=$(docker port "$name" 5000/tcp)
  case "$address" in 127.0.0.1:*) port=${address#*:};; *) exit 2;; esac
  case "$port" in ''|*[!0-9]*) exit 2;; esac
  if [ "$profile" = foot ]; then export OMI_FOOT_PORT="$port"; else export OMI_CAR_PORT="$port"; fi
  tries=0
  until curl -q -fs --noproxy '*' --max-time 1 "http://127.0.0.1:$port/nearest/v1/driving/120.28,23.1" >/dev/null; do
    tries=$((tries+1))
    [ "$tries" -lt 20 ] || exit 2
    sleep 0.5
  done
done
exec python3 -B parking.py "$@"
