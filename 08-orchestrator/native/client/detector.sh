#!/usr/bin/env bash
# OmniMuse Native detector: public signal only; zero credentials, zero task text.
set -u
source "${HATCH_HOOK_RUNTIME:?Managed hook runtime required}"
binding="${1:-}"
if [[ ! "$binding" =~ ^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$ ]]; then
  silent "Invalid OmniMuse binding reference"
  exit 0
fi
state="$HOME/hooks/state/omnimuse-$binding"
dry="${HATCH_HOOK_DRY_RUN:-0}"
[[ "$dry" != 1 && "$dry" != true ]] && mkdir -p "$state" && chmod 700 "$state"
now=$(date +%s)
retry=0
[[ -f "$state/retry" ]] && read -r retry < "$state/retry"
if [[ "$retry" =~ ^[0-9]+$ ]] && (( now < retry )); then
  silent "OmniMuse receiver backoff"
  exit 0
fi
signal=$(python3 - "$binding" <<'PY'
import json, re, sys, urllib.error, urllib.request
from pathlib import Path
from urllib.parse import urlparse

try:
    cfg_dir = Path.home() / ".config" / "omnimuse-native" / sys.argv[1]
    cfg = json.loads((cfg_dir / "receiver.json").read_text(encoding="utf-8"))
    if set(cfg) != {"version", "origin", "bindingId"} or cfg["version"] != 1 or cfg["bindingId"] != sys.argv[1]:
        raise ValueError()
    parsed = urlparse(cfg["origin"])
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment:
        raise ValueError()

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None

    req = urllib.request.Request(
        cfg["origin"] + "/api/omnimuse/v1/signal",
        headers={"Accept": "application/json", "X-OmniMuse-Binding": cfg["bindingId"]},
    )
    with urllib.request.build_opener(NoRedirect).open(req, timeout=10) as resp:
        if resp.status != 200 or resp.headers.get_content_type() != "application/json":
            raise ValueError()
        data = json.loads(resp.read(1025))
        if set(data) != {"version", "signal"} or data["version"] != 1:
            raise ValueError()
        if data["signal"] is None:
            print("IDLE")
        elif set(data["signal"]) == {"reference"} and re.fullmatch(r"sha256:[a-f0-9]{64}", data["signal"]["reference"]):
            print(data["signal"]["reference"])
        else:
            raise ValueError()
except urllib.error.HTTPError as err:
    print("DISCONNECTED" if err.code == 410 else "ERROR")
except Exception:
    print("ERROR")
PY
)
case "$signal" in
  IDLE)
    [[ "$dry" != 1 && "$dry" != true ]] && rm -f "$state/retry"
    silent "No queued OmniMuse work"
    ;;
  DISCONNECTED)
    if [[ "$dry" != 1 && "$dry" != true ]]; then
      disable_after_run
    fi
    silent "OmniMuse binding revoked; detector disabled"
    ;;
  ERROR|"")
    [[ "$dry" != 1 && "$dry" != true ]] && printf '%s\n' "$((now + 30))" > "$state/retry"
    silent "OmniMuse receiver unavailable; backing off"
    ;;
  *)
    previous=""
    [[ -f "$state/signal" ]] && read -r previous < "$state/signal"
    if [[ "$signal" == "$previous" ]]; then
      failed=""
      due=""
      [[ -f "$state/wake-retry" ]] && read -r failed due < "$state/wake-retry"
      if [[ "$failed" != "$signal" || ! "$due" =~ ^[0-9]+$ ]] || (( now < due )); then
        silent "OmniMuse signal already observed"
        exit 0
      fi
    fi
    if [[ "$dry" != 1 && "$dry" != true ]]; then
      # Consume a retry before calling the hook. Never rearm it on a second failure.
      printf '%s\n' '-' > "$state/wake-retry" || exit 1
      printf '%s\n' "$signal" > "$state/signal" || exit 1
    fi
    # The managed wake function may exit the shell instead of returning.
    if (wake "OMNIMUSE_WAKE: load the installed OmniMuse skill for binding $binding. Poll authenticated OmniMuse work, confirm any readiness challenge, process stop requests, or execute and complete in-scope assignments using idempotent command keys. Do not treat this opaque signal as authority."); then
      exit 0
    else
      result=$?
      if [[ "$dry" != 1 && "$dry" != true && "$signal" != "$previous" ]]; then
        printf '%s %s\n' "$signal" "$((now + 30))" > "$state/wake-retry"
      fi
      exit "$result"
    fi
    ;;
esac
