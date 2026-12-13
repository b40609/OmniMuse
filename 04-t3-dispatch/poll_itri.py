#!/usr/bin/env python3
"""Poll itri-pc collector via SSH/Tailscale, store snapshot + diff summary.
State: ~/workspace/goals/omi-pc-link/hidden_files/ (fallback ~/workspace/pc-link/state/)
Prints one JSON line: status ok|paused|offline, changes list."""
import json
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

import dispatch

HOME = Path.home()
STATE_DIR = HOME / "workspace/goals/omi-pc-link/hidden_files"
if not STATE_DIR.parent.exists():
    STATE_DIR = HOME / "workspace/pc-link/state"
STATE_DIR.mkdir(parents=True, exist_ok=True)
STATE = STATE_DIR / "itri-state.json"
LOG = STATE_DIR / "itri-poll.log"

SSH = [
    "ssh", "-i", str(HOME / ".ssh/omi-pc-link"),
    "-o", f"ProxyCommand=python3 {HOME}/workspace/pc-link/ssh_proxy.py %h %p",
    "-o", "BatchMode=yes", "-o", "ConnectTimeout=30",
    "-o", f"UserKnownHostsFile={HOME}/workspace/pc-link/known_hosts",
    "-o", "StrictHostKeyChecking=accept-new",
    "user@<你的Tailscale IP>",
    "powershell -NoProfile -ExecutionPolicy Bypass -File C:/Users/user/.omi/collector.ps1 -GuardWiredIntranet",
]


def load_prev():
    if STATE.exists():
        try:
            return json.loads(STATE.read_text())
        except (OSError, ValueError):
            return None
    return None


def main():
    now = datetime.now(UTC).isoformat()
    prev = load_prev()
    try:
        out = subprocess.run(SSH, check=False, capture_output=True, timeout=120)
        if out.returncode != 0:
            raise RuntimeError(out.stderr.decode(errors="replace")[-500:])
        snap = json.loads(out.stdout.decode("utf-8-sig"))
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as e:
        result = {"time": now, "status": "offline", "error": str(e)[:300],
                  "last_ok": (prev or {}).get("time")}
        with LOG.open("a") as f:
            f.write(json.dumps(result, ensure_ascii=False) + "\n")
        print(json.dumps(result, ensure_ascii=False))
        return 0

    changes = []
    if prev:
        if prev.get("paused") != snap.get("paused"):
            changes.append(f"paused {prev.get('paused')} -> {snap.get('paused')}")
        prev_repos = {r["path"]: r for r in prev.get("repos", [])}
        for r in snap.get("repos", []):
            p = prev_repos.get(r["path"])
            if not p:
                changes.append(f"new repo {r['path']}")
                continue
            if p.get("head") != r.get("head"):
                changes.append(f"{r['path']} HEAD {p.get('head')} -> {r.get('head')}")
            dd = (r.get("dirtyFiles") or 0) - (p.get("dirtyFiles") or 0)
            if abs(dd) >= 20:
                changes.append(f"{r['path']} dirty {p.get('dirtyFiles')} -> {r.get('dirtyFiles')}")
    jobs = []
    if not snap.get("paused"):
        jobs = dispatch.reconcile()
        for job in jobs:
            if job["state"] != "pending" or job["status"] not in ("running", "queued", "starting"):
                updates = len(job.get("followupRunIds", []))
                changes.append(f'dispatch {job["dispatchId"]} {job["state"]} {job["status"]}'
                               f' followups={updates}')
    snap["_polled_at"] = now
    STATE.write_text(json.dumps(snap, ensure_ascii=False))
    result = {"time": now, "status": "paused" if snap.get("paused") else "ok",
              "hostname": snap.get("hostname"), "repos": len(snap.get("repos", [])),
              "dirty_total": sum(r.get("dirtyFiles") or 0 for r in snap.get("repos", [])),
              "changes": changes, "dispatchJobs": jobs}
    with LOG.open("a") as f:
        f.write(json.dumps(result, ensure_ascii=False) + "\n")
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
