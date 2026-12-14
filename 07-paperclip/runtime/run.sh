#!/usr/bin/env bash
set -euo pipefail
umask 077
for key in $(compgen -e); do
  [[ $key == OMNIMUSE_OPERATOR_PASSWORD ]] || export -n "$key"
done
mode=$1 data=$2 bundle=$3 origin=$4 profile=$5
here=$(cd "$(dirname "$0")" && pwd)
[[ $EUID != 0 && $data != "$bundle" && $data != /mnt/* ]]
[[ $profile == test || ($profile == live && $(id -un) == omnimuse) ]]
mkdir -p -m700 "$data"
[[ $(realpath "$data") == "$data" && $(stat -c %u:%a "$data") == "$EUID:700" ]]
exec 9>"$data/runtime.lock"
flock -n 9 || { echo "runtime locked" >&2; exit 1; }
cd "$bundle/repo/server"
export PATH="$bundle/node/bin:/usr/bin:/bin"
export HOME="$data" LANG=C.UTF-8
printf '%s  %s\n' \
  387126d71caa74a5e9cc1e724d4870234780c68c30e8d81e175f93ef46470c8c src/index.ts \
  0f554db8cd0ccd31389edbbdd442ee7baac0622a7bd12f2449868c904b26cffe src/services/scripts/v9/client.py |
  sha256sum --check --status
pg="$bundle/repo/node_modules/.pnpm/@embedded-postgres+linux-x64@18.1.0-beta.16/node_modules/@embedded-postgres/linux-x64/native"
pgcmd() { env -i HOME="$data" PATH="$PATH" LD_LIBRARY_PATH="$pg/lib" "$pg/bin/$1" "${@:2}" 9>&-; }
db="$data/postgres"
if [[ $mode == backup ]]; then
  [[ -f $data/ready && ! -e $db/postmaster.pid ]]
  mkdir -p "$data/backups"
  out=$(mktemp "$data/backups/$(date -u +%Y%m%d-%H%M%S)-XXXXXX.tar.gz")
  tar -C "$data" -czf "$out" postgres paperclip runtime.env profile ready
  gzip -t "$out"
  sha256sum "$out"
  exit
fi
if [[ ! -f $data/profile ]]; then
  [[ ! -e $db && ! -e $data/runtime.env && ! -e $data/ready ]]
  printf '%s\n' "$profile $origin" > "$data/profile"
fi
[[ $(cat "$data/profile") == "$profile $origin" ]]
if [[ ! -f $db/PG_VERSION ]]; then
  [[ ! -e $data/runtime.env && ! -e $data/ready ]]
  [[ $profile == test || -n ${OMNIMUSE_OPERATOR_PASSWORD:-} ]] || { echo 'Operator enrollment required' >&2; exit 1; }
  # No secret on the command line. initdb takes its input over a private pipe.
  dbpass=$(openssl rand -hex 32)
  {
    printf 'DATABASE_URL=postgres://paperclip:%s@127.0.0.1:18549/paperclip\n' "$dbpass"
    printf 'BETTER_AUTH_SECRET=%s\n' "$(openssl rand -hex 40)"
    printf 'PAPERCLIP_AGENT_JWT_SECRET=%s\n' "$(openssl rand -hex 40)"
    printf 'PAPERCLIP_SECRETS_MASTER_KEY=%s\n' "$(openssl rand -base64 32)"
  } > "$data/runtime.env"
  printf '%s\n' "$dbpass" | pgcmd initdb -D "$db" -U paperclip -A scram-sha-256 --pwfile=/dev/stdin --locale=C -E UTF8 >/dev/null
  unset dbpass
  cat >> "$db/postgresql.conf" <<'PG'
dynamic_shared_memory_type = mmap
listen_addresses = '127.0.0.1'
port = 18549
unix_socket_directories = ''
log_statement = 'none'
log_min_error_statement = panic
log_parameter_max_length_on_error = 0
PG
fi
[[ -f $data/runtime.env && $(stat -c %u:%a "$data/runtime.env") == "$EUID:600" ]]
if ! pgcmd pg_ctl -D "$db" status >/dev/null; then
  pgcmd pg_ctl -D "$db" -l /dev/null -w start >/dev/null
fi
trap 'pgcmd pg_ctl -D "$db" -m fast -w stop >/dev/null || exit 1' EXIT
mkdir -p "$data/paperclip"
export PAPERCLIP_RUNNER_BINARY="$bundle/artifact/package/dist/vendor/paperclip-runner/bin/linux-x64/paperclip-runnerd"
[[ -x $PAPERCLIP_RUNNER_BINARY && -f ../ui/dist/index.html ]]
export TSX_TSCONFIG_PATH="$PWD/omni-tsconfig.json"
node --env-file="$data/runtime.env" --import tsx/esm "$here/server.mjs" "$origin" "$profile" 9>&-
