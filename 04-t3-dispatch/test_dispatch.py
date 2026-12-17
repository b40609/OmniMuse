"""Exercise the uploaded source, including restart, without starting T3 jobs."""
import contextlib
import io
import json
import os
import runpy
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import dispatch

CAND = {"provider": "example", "model": "test"}
START = {"threadId": "thread", "runId": "target"}


def show(status="completed", messages=(("target", "answer"),), **fields):
    thread = {"threadId": "thread", "latestRunId": "target", "status": status,
              "providerInstanceId": "example", "model": "test", **fields}
    return {"thread": thread, "messages": [
        {"role": "assistant", "runId": rid, "text": text} for rid, text in messages]}


class Output(io.StringIO):
    def reconfigure(self, **kwargs):
        pass


class DispatchTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.cfg = self.root / "config.json"
        self.config = {"project": "example", "title": "Title", "message": "task",
                       "candidates": [CAND], "poll_sec": 1, "timeout_sec": 3}
        self.calls = []
        self.clock = 0
        self.disconnect = False
        self.enterContext(patch.object(Path, "home", return_value=self.root))
        self.enterContext(patch.object(dispatch, "STATE", str(self.root / "state.json")))
        if sys.platform == "win32":
            self.enterContext(patch.dict(sys.modules, {"fcntl": Mock(LOCK_EX=2, LOCK_NB=4)}))

    def run_helper(self, *responses, resume=False):
        self.cfg.write_text(json.dumps(self.config), encoding="utf-8")
        worker = self.root / "worker.py"
        worker.write_text(dispatch.REMOTE, encoding="utf-8")
        queue = list(responses)

        def fake_run(cmd, **kwargs):
            self.calls.append(cmd[2])
            value = queue.pop(0) if len(queue) > 1 else queue[0]
            if isinstance(value, Exception):
                raise value
            return subprocess.CompletedProcess(cmd, 0, json.dumps(value), "")

        def advance(delay):
            self.clock += delay

        argv = ["worker.py", str(self.cfg)] + (["--resume"] if resume else [])
        with (patch.object(sys, "argv", argv), patch("subprocess.run", fake_run),
              patch("time.sleep", advance), patch("time.time", lambda: self.clock),
              patch("time.monotonic", lambda: self.clock),
              contextlib.redirect_stdout(Output()) as out, contextlib.suppress(SystemExit)):
            runpy.run_path(str(worker), run_name="__main__")
        return json.loads(out.getvalue())

    def test_transient_checkpoint_failure_does_not_repeat_dispatch(self):
        replace = os.replace
        failures = []

        def busy_once(src, dest):
            if "result" in json.loads(src.read_text(encoding="utf-8")) and not failures:
                failures.append(src)
                exc = PermissionError("busy")
                exc.winerror = 5
                raise exc
            return replace(src, dest)

        with patch("os.replace", busy_once):
            result = self.run_helper(START, show())
        self.assertTrue(result["ok"])
        self.assertEqual(len(failures), 1)
        self.assertEqual(self.calls.count("start"), 1)
        self.assertEqual(self.run_helper(resume=True), result)
        self.assertEqual(self.calls.count("start"), 1)

    def test_persistent_checkpoint_failure_stops_and_releases_worker_lock(self):
        exc = PermissionError("busy")
        exc.winerror = 32
        with patch("os.replace", side_effect=exc) as replace:
            with self.assertRaises(PermissionError):
                self.run_helper(START, show())
            self.assertEqual(replace.call_count, 5)
        self.assertFalse(self.calls)
        self.assertTrue(self.run_helper(START, show())["ok"])

    def test_stable_wait_is_pending(self):
        for state in ("waiting", "idle", "awaiting_input"):
            with self.subTest(state=state):
                result = self.run_helper(START, show(state))
                self.assertFalse(result["ok"])
                self.assertTrue(result["pending"])
                self.assertEqual(result["status"], state)

    def test_only_requested_run_can_supply_text_or_quota(self):
        result = self.run_helper(START, show(messages=(
            ("target", "answer"), ("old", "quota exceeded"), (None, "stale"))))
        self.assertEqual(result["reply"], "answer")
        self.assertEqual(result["runId"], "target")

    def test_missing_output_then_late_result_after_restart(self):
        first = self.run_helper(START, show(messages=(("old", "stale"), ("target", "  "))))
        self.assertFalse(first["ok"])
        self.assertEqual(first["status"], "awaiting_reply")
        late = self.run_helper(show(), resume=True)
        self.assertEqual((late["ok"], late["reply"]), (True, "answer"))
        self.assertEqual(self.calls.count("start"), 1)

    def test_wait_then_terminal(self):
        result = self.run_helper(START, show("waiting"), show("waiting"),
                                 show(messages=(("target", "final"),)))
        self.assertEqual(result["reply"], "final")
        self.assertFalse(result["harvestedFromWaiting"])

    def test_provider_mismatch_stops_rotation(self):
        self.config["candidates"].append({"provider": "backup", "model": "test"})
        result = self.run_helper(START, show(providerInstanceId="wrong"))
        self.assertEqual(result["error"], "provider_mismatch")
        self.assertEqual(self.calls, ["start", "show"])

    def test_quota_rotation_preserves_reset(self):
        self.config["candidates"].append({"provider": "backup", "model": "test"})
        result = self.run_helper(START, show(messages=(("target", "quota exceeded resets in 2h 3m"),)),
                                 START, show(providerInstanceId="backup"))
        self.assertEqual(result["provider"], "backup")
        self.assertEqual(result["attempts"][0]["reset_sec"], 7380)


    def test_missing_or_different_run_never_borrows_latest(self):
        result = self.run_helper({"threadId": "thread"}, show())
        self.assertEqual(result["status"], "missing_run_id")
        for snapshot in (show(latestRunId="other"), show(latestRunId=None), show(threadId="other"),
                         show(model=None), show(waitingForInput=True),
                         show(pendingRequestCount=1)):
            with self.subTest(snapshot=snapshot):
                result = self.run_helper(START, snapshot)
                self.assertTrue(result["pending"])
                self.assertFalse(result["ok"])
        self.assertEqual(self.run_helper(START, show(model="wrong"))["error"], "provider_mismatch")

    def install_transport(self, *steps):
        responses = iter(steps)

        def remote(cmd, timeout):
            step = next(responses)
            resume = cmd.endswith(" --resume")
            self.assertEqual(resume, bool(self.calls))
            if not resume:
                self.assertEqual(len(list(dispatch.ledger_dir().glob("*.json"))), 1)
            result = self.run_helper(*step, resume=resume)
            if not resume and self.disconnect:
                raise subprocess.TimeoutExpired(cmd, timeout)
            return subprocess.CompletedProcess(cmd, 0, json.dumps(result), "")

        self.enterContext(patch.object(dispatch, "scp"))
        self.enterContext(patch.object(dispatch, "ssh", side_effect=remote))

    def test_poll_recovers_after_1800_seconds_until_ack(self):
        import poll_itri

        self.config.update(poll_sec=15, timeout_sec=1800)
        self.install_transport((START, show("running")), (show(),))
        first = dispatch.submit(self.config)
        self.assertEqual(self.clock, 1800)
        self.assertTrue(first["pending"])
        self.assertEqual(dispatch.reconcile(first["dispatchId"]), [])

        def poll(paused):
            snap = json.dumps({"paused": paused}).encode()
            process = subprocess.CompletedProcess([], 0, snap, b"")
            with (patch("subprocess.run", return_value=process),
                  contextlib.redirect_stdout(Output()) as output):
                self.assertEqual(poll_itri.main(), 0)
            return json.loads(output.getvalue())

        self.assertEqual(poll(True)["dispatchJobs"], [])
        event, = poll(False)["dispatchJobs"]
        self.assertEqual((event["state"], event["runId"]), ("ready", "target"))
        self.assertNotIn("answer", poll_itri.LOG.read_text(encoding="utf-8"))
        saved = json.loads(Path(event["path"]).read_text(encoding="utf-8"))
        self.assertEqual(saved["result"]["reply"], "answer")
        self.assertEqual(poll(False)["dispatchJobs"], [event])
        self.assertEqual(dispatch.reconcile(event["dispatchId"])[0]["state"], "closed")
        self.assertEqual(dispatch.reconcile(), [])
        self.assertEqual(self.calls.count("start"), 1)

    def test_disconnect_after_start_never_resubmits(self):
        self.disconnect = True
        self.install_transport((START, show("running")), (show(),))
        first = dispatch.submit(self.config)
        self.assertEqual(first["status"], "transport_error")
        event, = dispatch.reconcile()
        self.assertEqual((event["dispatchId"], event["state"]), (first["dispatchId"], "ready"))
        self.assertEqual(self.calls.count("start"), 1)

    def test_quota_skips_second_model_on_same_account_and_keeps_longest_reset(self):
        self.config["candidates"].extend([{"provider": "example", "model": "another"},
                                          {"provider": "backup", "model": "test"}])
        result = self.run_helper({"error": "quota exceeded resets in 4d 2h 5m"},
                                 START, show(providerInstanceId="backup"))
        self.assertEqual(result["provider"], "backup")
        self.assertEqual(self.calls.count("start"), 2)
        self.assertEqual(result["attempts"][0]["reset_sec"], 98 * 3600 + 300)
        with patch("time.time", return_value=1000):
            dispatch.record_quota(result["attempts"])
            dispatch.record_quota([{"provider": "example", "result": "quota", "reset_sec": 20},
                                   {"provider": "codex", "result": "quota", "reset_sec": 60}])
            self.assertEqual(dispatch.exhausted_until(dispatch.load_state(), "example"), 1000 + 98 * 3600 + 300)
            with patch.dict("os.environ", {"OMI_DISPATCH_ORDER": "example"}):
                self.assertEqual(dispatch.rotation_candidates(), [])

    def test_quota_not_extended_on_every_sweep(self):
        self.config["candidates"].append({"provider": "backup", "model": "test"})
        running = show("running", providerInstanceId="backup")
        self.install_transport(({"error": "quota exceeded resets in 10m"}, START, running), (running,))
        with patch("time.time", return_value=1000):
            dispatch.submit(self.config)
        with patch("time.time", return_value=1200):
            dispatch.reconcile()
            self.assertEqual(dispatch.exhausted_until(dispatch.load_state(), "example"), 1600)
            with patch.dict("os.environ", {"OMI_DISPATCH_ORDER": "example,backup"}):
                self.assertEqual([c["provider"] for c in dispatch.rotation_candidates()],
                                 ["backup", "backup", "codex"])

    def test_blocked_then_background_notification_excludes_later_user_turn(self):
        self.install_transport((START, show(messages=(("target", "【卡住】original"),))),
                               (show(latestRunId="unrelated"),))
        first = dispatch.submit(self.config)
        self.assertFalse(first["ok"])
        self.assertEqual(first["status"], "blocked")
        db = self.root / ".t3/userdata/statev2.sqlite"
        db.parent.mkdir(parents=True)
        with contextlib.closing(sqlite3.connect(db)) as con:
            con.executescript("""
                CREATE TABLE orchestration_v2_projection_runs(
                    thread_id, run_id, ordinal, status, provider_instance_id, payload_json);
                CREATE TABLE orchestration_v2_projection_messages(
                    thread_id, run_id, message_id, role, payload_json, streaming, created_at);
            """)
            for n, (rid, reply, notification) in enumerate((
                    ("target", "【卡住】original", False), ("follow", "【卡住】late", True),
                    ("unrelated", "unrelated", False), ("another", "ignore", True))):
                payload = {"modelSelection": {"model": "test"}, "userMessageId": rid}
                con.execute("INSERT INTO orchestration_v2_projection_runs VALUES (?,?,?,?,?,?)",
                            ("thread", rid, n, "completed", "example", json.dumps(payload)))
                note = {"notification": {"source": {"kind": "background_command"}}}
                for role, data in [("user", note if notification else {}), ("assistant", {"text": reply})]:
                    con.execute("INSERT INTO orchestration_v2_projection_messages VALUES (?,?,?,?,?,?,?)",
                                ("thread", rid, rid if role == "user" else rid + "-a",
                                 role, json.dumps(data), 0, n))
            con.commit()
        event, = dispatch.reconcile()
        self.assertEqual(event["followupRunIds"], ["follow"])
        result = json.loads(Path(event["path"]).read_text(encoding="utf-8"))["result"]
        self.assertEqual((result["runId"], result["reply"]), ("target", "【卡住】original"))
        self.assertEqual(result["followups"][0]["reply"], "【卡住】late")
        self.assertEqual(result["followups"][0]["status"], "blocked")
        self.assertEqual(self.calls.count("start"), 1)

    def test_background_still_pending_and_legacy_cli(self):
        result = self.run_helper(START, show(pendingBackgroundTasks=[{"id": "pending"}]))
        self.assertEqual(result["status"], "background_pending")
        self.assertFalse(result["ok"])
        with contextlib.redirect_stdout(Output()) as out:
            self.assertEqual(dispatch.main(["project", "title", str(self.cfg), "branch",
                                            "--provider", "example", "--model", "test", "--dry-run"]), 0)
        plan = json.loads(out.getvalue())
        self.assertEqual((plan["branch"], plan["mode"], plan["candidates"]), ("branch", "specified", [CAND]))


    def test_waiting_for_input_never_rotates_on_quota_text(self):
        self.config["candidates"].append({"provider": "backup", "model": "test"})
        result = self.run_helper(START, show("awaiting_input", (("target", "quota exceeded"),)))
        self.assertTrue(result["pending"])
        self.assertEqual(self.calls.count("start"), 1)

    def test_late_mismatched_run_keeps_original_identity(self):
        self.install_transport((START, show("running")),)
        first = dispatch.submit(self.config)
        other = {"ok": True, "verified": True, "reply": "wrong answer", "attempts": [],
                 "threadId": "thread", "runId": "different"}
        with patch.object(dispatch, "run_remote", return_value=other):
            event, = dispatch.reconcile()
        self.assertEqual((event["runId"], event["status"]), (first["runId"], "identity_mismatch"))
        self.assertNotIn("wrong answer", Path(event["path"]).read_text(encoding="utf-8"))

    def test_malformed_ledger_does_not_hide_another_result(self):
        self.install_transport((START, show("waiting")), (show(),))
        first = dispatch.submit(self.config)
        (dispatch.ledger_dir() / "000.json").write_text("{", encoding="utf-8")
        bad, good = dispatch.reconcile()
        self.assertEqual(bad["state"], "ledger_error")
        self.assertEqual((good["state"], good["dispatchId"]), ("ready", first["dispatchId"]))


if __name__ == "__main__":
    unittest.main()
