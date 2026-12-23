"""Run the Windows launcher without opening a desktop browser."""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Timer
from urllib.parse import urlsplit
from urllib.request import build_opener, ProxyHandler


def run_demo(command, env):
    with subprocess.Popen(command, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.STDOUT, cwd=Path.home()) as demo:
        watchdog = Timer(25, demo.kill)
        watchdog.start()
        try:
            url = demo.stdout.readline().decode().strip()
            parsed = urlsplit(url)
            assert parsed.hostname == "127.0.0.1" and parsed.path == "/operator/orchestrator", url
            client = build_opener(ProxyHandler({}))
            with client.open(url, timeout=5) as response:
                assert response.status == 200
            with client.open(url.replace("/orchestrator", "/api/tasks"), timeout=5) as response:
                tasks = json.load(response)["tasks"]
                assert len([t for t in tasks if not t.get("teamRoot")]) == 2
                team = next(t for t in tasks if t.get("team"))
                children = [t for t in tasks if t.get("teamRoot") == team["taskId"]]
                assert len(children) == 2 and all(t["status"] == "done" for t in children)
        finally:
            try:
                remaining = demo.communicate(b"\r\n", timeout=10)[0]
            finally:
                watchdog.cancel()
        assert demo.returncode == 0 and b"Press Enter" in remaining, remaining
        with socket.socket() as probe:
            probe.settimeout(2)
            assert probe.connect_ex((parsed.hostname, parsed.port)) != 0
        print("ready, two samples, Enter stopped listener", parsed.port, flush=True)
        return parsed.port


if __name__ == "__main__":
    if sys.platform != "win32":
        raise SystemExit("Windows launcher test requires Windows")
    launcher = Path(os.environ.get("OMNI_VERIFY_DEMO_ROOT", Path(__file__).resolve().parents[1])) / "Start-OmniMuse.cmd"
    env = dict(os.environ, OMNI_PREVIEW_NO_OPEN="1", DEMO_LAUNCHER=str(launcher))
    env.pop("OMNI_PREVIEW_PORT", None)
    command = '"{}" /d /v:off /s /c ""%DEMO_LAUNCHER%""'.format(os.environ["COMSPEC"])
    missing = subprocess.run(command, env={**env, "PATH": ""}, input=b"\r\n",
                             capture_output=True, timeout=10)
    assert missing.returncode == 1 and b"Node.js 26" in missing.stdout, missing
    print("missing Node handled")
    with TemporaryDirectory(prefix="OmniMuse ZIP ") as tmp:
        lone = Path(tmp) / launcher.name
        lone.write_bytes(launcher.read_bytes())
        partial = subprocess.run(command, env={**env, "DEMO_LAUNCHER": str(lone)},
                                 input=b"\r\n", capture_output=True, timeout=10)
        assert partial.returncode == 1 and b"Extract the entire ZIP" in partial.stdout, partial
        print("partial extraction handled")
    run_demo(command, env)
    with socket.socket() as occupied:
        try:
            occupied.bind(("127.0.0.1", 55240))
            occupied.listen()
        except OSError as exc:
            if exc.winerror != 10048:
                raise
        assert run_demo(command, env) != 55240
