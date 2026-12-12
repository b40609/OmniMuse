#!/usr/bin/env python3
"""Run t3 CLI on itri-pc over SSH/Tailscale and parse its JSON output.
Usage: t3_ssh.py list <project-path> | show <thread-id> [messages] | raw <args...>"""
import json
import subprocess
import sys
from pathlib import Path

HOME = Path.home()
SSH = [
    "ssh", "-i", str(HOME / ".ssh/omi-pc-link"),
    "-o", f"ProxyCommand=python3 {HOME}/workspace/pc-link/ssh_proxy.py %h %p",
    "-o", "BatchMode=yes", "-o", "ConnectTimeout=30",
    "-o", f"UserKnownHostsFile={HOME}/workspace/pc-link/known_hosts",
    "-o", "StrictHostKeyChecking=accept-new",
    "user@<你的Tailscale IP>",
]
T3 = r"C:\Users\user\.t3\bin\t3.cmd"


def run(remote_cmd: str):
    out = subprocess.run(SSH + [remote_cmd], capture_output=True, timeout=180)
    if out.returncode != 0:
        sys.stderr.write(out.stderr.decode(errors="replace")[-1000:])
        raise SystemExit(out.returncode)
    return out.stdout.decode("utf-8-sig")


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "list":
        print(run(f'{T3} thread list --project "{sys.argv[2]}" --json'))
    elif cmd == "show":
        n = sys.argv[3] if len(sys.argv) > 3 else "20"
        print(run(f"{T3} thread show --messages {n} --json {sys.argv[2]}"))
    elif cmd == "raw":
        print(run(T3 + " " + " ".join(sys.argv[2:])))
    else:
        raise SystemExit(f"unknown command {cmd}")
