#!/bin/sh
# Run inside the OSRM host. Only start the two dedicated loopback routers.
set -eu
cd "$(dirname "$0")"
for profile in foot car; do
  name="omi-parking-$profile"
  if [ "$(docker inspect --format '{{.State.Running}}' "$name")" != true ]; then
    docker start "$name" >/dev/null
  fi
done
for port in 5127 5128; do
  tries=0
  until curl -q -fs --noproxy '*' --max-time 1 "http://127.0.0.1:$port/nearest/v1/driving/120.28,23.1" >/dev/null; do
    tries=$((tries+1))
    [ "$tries" -lt 20 ] || exit 2
    sleep 0.5
  done
done
exec python3 -B parking.py "$@"
