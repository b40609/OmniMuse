#!/usr/bin/env python3
"""Dispatch a task to T3 on itri-pc.

Default: Agy Opus rotation (KAI 2026-12-12), then Agy Sonnet, then Codex.
Specified vendor: --provider X --model Y skips rotation entirely (required
for cross-vendor review; message text naming a vendor does not count).

After starting a thread the actual provider/model reported by T3 is
verified against the request; a mismatch is a hard error, never a success.
Completion is harvested by polling `t3 thread show` instead of `--wait`,
with a durable checkpoint for pending runs. Only terminal runs can succeed.

Usage:
  dispatch.py <project_path> <title> <message_file> [branch]
  dispatch.py <project_path> <title> <message_file> --provider codex \
      --model gpt-6.3-astra --option reasoningEffort=low [--branch B]
  dispatch.py ... --dry-run   # print plan JSON, do not dispatch
  dispatch.py --reconcile     # check outstanding jobs without starting another run
  dispatch.py --ack ID        # close a ready job after reading the ledger
Prints JSON: {ok, provider, model, verified, threadId, reply, attempts:[...]}
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path

HOST = "user@<你的Tailscale IP>"
KEY = os.path.expanduser("~/.ssh/omi-pc-link")
PROXY = f"python3 {os.path.expanduser('~/workspace/pc-link/ssh_proxy.py')} %h %p"
KH = os.path.expanduser("~/workspace/pc-link/known_hosts")
STATE = os.path.expanduser("~/workspace/goals/omi-pc-link/hidden_files/dispatch-state.json")
COOLDOWN_SEC = 5 * 3600  # Agy quota window is 5h (KAI 2026-12-12)
# Codex Fast (serviceTier=priority) free for KAI's Business plan until
# 2026-12-30 23:59 Asia/Taipei (KAI confirmed 2026-12-12); after that it
# costs 2x usage, so auto-revert to default by date, no manual switch.
FAST_UNTIL = 1798646340  # 2026-12-30 23:59 +08:00


def codex_service_tier(now=None):
    return "priority" if (now or time.time()) < FAST_UNTIL else "default"

AGY_POOL = ["antigravity_1102kj", "antigravity_ka924", "antigravity_kuodff",
            "antigravity_ryan", "antigravity_stk608", "antigravity_ava",
            "antigravity_kai", "antigravity", "antigravity_itri"]

REMOTE = r'''
import json
import os
import subprocess
import sys
import time
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
config_path = Path(sys.argv[1])
journal = config_path.with_suffix(".job.json")
cfg = json.loads(config_path.read_text(encoding="utf-8"))
T3 = r"C:\Users\user\.t3\bin\t3.cmd"
POLL_SEC = cfg.get("poll_sec", 15)
TIMEOUT_SEC = cfg.get("timeout_sec", 1800)

def run_t3(args, timeout=120, stdin_text=None):
    out = subprocess.run([T3] + args, capture_output=True, text=True,
                         input=stdin_text,
                         encoding="utf-8", errors="replace", timeout=timeout)
    return (out.stdout or "") + (out.stderr or "")

def safe_title(title):
    # t3.cmd is a batch file: cmd metacharacters/newlines in an argument
    # truncate the rest of the command line (including --provider/--model),
    # silently falling back to the project default provider. The message
    # itself goes via stdin ("-") for the same reason (2026-12-12 bug:
    # specified codex dispatches landed on antigravity_stk608/neon).
    import re
    t = re.sub(r'[\r\n"&|%<>^]+', " ", title or "omi-dispatch")
    return re.sub(r"\s+", " ", t).strip()[:80] or "omi-dispatch"

def parse_json(text):
    text = text.strip()
    for cand in [text] + [ln.strip() for ln in text.splitlines()]:
        if cand.startswith("{") or cand.startswith("["):
            try:
                return json.loads(cand)
            except ValueError:
                pass
    return None

def thread_obj(obj):
    # `t3 thread show --json` shape: {thread:{...}, messages:[...], error}
    if isinstance(obj, dict) and isinstance(obj.get("thread"), dict):
        return obj["thread"]
    return obj if isinstance(obj, dict) else {}

def actual_provider_model(obj):
    # Read only the thread object; a recursive walk can pick up provider/
    # model fields from nested message metadata and mis-verify.
    t = thread_obj(obj)
    return t.get("providerInstanceId") or t.get("providerId"), \
        t.get("model") or t.get("modelId")

def last_assistant_reply(obj, run_id):
    msgs = obj.get("messages") if isinstance(obj, dict) else None
    if not isinstance(msgs, list):
        msgs = []
    for m in reversed(msgs):
        if isinstance(m, dict) and m.get("role") == "assistant" and m.get("runId") == run_id:
            t = m.get("text") or m.get("content")
            return t if isinstance(t, str) and t.strip() else None
    return None

def classify(err):
    low = (err or "").lower()
    if any(k in low for k in ("quota reached", "quota exceeded",
                              "third-party quota", "individual quota",
                              "usage limit reached", "rate limit exceeded",
                              "limit reached", "resource exhausted", "429")):
        return "quota"
    if "not advertised" in low or "did not accept" in low:
        return "model_unavailable"
    if "disabled" in low:
        return "provider_disabled"
    return "error"

def parse_reset_sec(err):
    import re
    m = re.search(r"resets in\s+(?:(\d+)d)?\s*(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+)s)?",
                  (err or "").lower())
    if not m or not any(m.groups()):
        return None
    days, h, mi, sec = (int(g or 0) for g in m.groups())
    return (days * 24 + h) * 3600 + mi * 60 + sec

def historical_run(thread_id, run_id):
    # CLI show only exposes the latest status. Never borrow it for an older run.
    import sqlite3
    from contextlib import closing
    db = Path.home() / ".t3/userdata/statev2.sqlite"
    try:
        with closing(sqlite3.connect(db.as_uri() + "?mode=ro", uri=True, timeout=2)) as con:
            row = con.execute("""
                SELECT status, provider_instance_id, json_extract(payload_json, '$.modelSelection.model')
                FROM orchestration_v2_projection_runs WHERE thread_id=? AND run_id=?
            """, (thread_id, run_id)).fetchone()
            if not row:
                return None
            message = con.execute("""
                SELECT json_extract(payload_json, '$.text'), streaming
                FROM orchestration_v2_projection_messages
                WHERE thread_id=? AND run_id=? AND role='assistant'
                ORDER BY created_at DESC, rowid DESC LIMIT 1
            """, (thread_id, run_id)).fetchone()
    except sqlite3.Error:
        return None
    return {"thread": {"threadId": thread_id, "latestRunId": run_id, "status": row[0],
                       "providerInstanceId": row[1], "model": row[2]},
            "messages": [{"runId": run_id, "role": "assistant", "text": message[0]}]
                        if message and not message[1] else []}


def task_status(reply):
    for prefix, status in (("【卡住】", "blocked"), ("【等你決定】", "needs_decision"),
                           ("【進行中】", "in_progress")):
        if reply.lstrip(" \t\r\n*#").startswith(prefix):
            return status
    return "completed"


def notification_runs(thread_id, run_id):
    # Keep notification turns separate. A new user turn ends this chain.
    import sqlite3
    from contextlib import closing
    db = Path.home() / ".t3/userdata/statev2.sqlite"
    runs = []
    try:
        with closing(sqlite3.connect(db.as_uri() + "?mode=ro", uri=True, timeout=2)) as con:
            for rid, source in con.execute("""
                SELECT r.run_id, json_extract(m.payload_json, '$.notification.source.kind')
                FROM orchestration_v2_projection_runs r
                LEFT JOIN orchestration_v2_projection_messages m
                  ON m.thread_id=r.thread_id AND m.run_id=r.run_id
                 AND m.message_id=json_extract(r.payload_json, '$.userMessageId')
                WHERE r.thread_id=? AND r.ordinal > (
                    SELECT ordinal FROM orchestration_v2_projection_runs
                    WHERE thread_id=? AND run_id=?)
                ORDER BY r.ordinal
            """, (thread_id, thread_id, run_id)):
                if source != "background_command":
                    break
                runs.append((rid, source))
    except sqlite3.Error:
        return None
    return runs


def followups(job):
    runs = notification_runs(job["threadId"], job["runId"])
    if runs is None:
        return None
    results = []
    for rid, source in runs:
        show = historical_run(job["threadId"], rid)
        if not show:
            return None
        status = thread_obj(show)["status"]
        ap, am = actual_provider_model(show)
        item = {"runId": rid, "source": source, "runStatus": status}
        if (ap, am) != (job["candidate"]["provider"], job["candidate"]["model"]):
            item["status"] = "provider_mismatch"
        elif status == "completed":
            reply = last_assistant_reply(show, rid)
            if not reply:
                return None
            item.update(status=task_status(reply), reply=reply)
        elif status in ("failed", "cancelled", "interrupted", "rolled_back"):
            item["status"] = status
        else:
            return None
        results.append(item)
    return results


def inspect_run(job, timeout):
    ids = {"threadId": job["threadId"], "runId": job["runId"]}
    cand = job["candidate"]
    attempts = job["attempts"]
    def pending(status):
        return {**ids, "ok": False, "pending": True, "status": status,
                "attempts": attempts + [{**cand, **ids, "result": "timeout"}]}

    if not ids["runId"]:
        return pending("missing_run_id")
    try:
        show = parse_json(run_t3(["thread", "show", "--messages", "50", "--json",
                                  ids["threadId"]], timeout=timeout))
    except (subprocess.TimeoutExpired, OSError):
        return pending("show_unavailable")
    t = thread_obj(show)
    if t.get("threadId") != ids["threadId"]:
        return pending("thread_unverified")
    if not t.get("latestRunId"):
        return pending("run_unverified")
    has_background = bool(t.get("pendingBackgroundTasks"))
    advanced = t.get("latestRunId") != ids["runId"]
    if advanced:
        show = historical_run(ids["threadId"], ids["runId"])
        if not show:
            return pending("run_unverified")
        t = thread_obj(show)
    ap, am = actual_provider_model(show)
    actual = {"actualProvider": ap, "actualModel": am}
    attempt = {**cand, **ids}
    if (ap and ap != cand["provider"]) or (am and am != cand["model"]):
        return {**ids, **actual, "ok": False, "error": "provider_mismatch",
                "requested": cand, "attempts": attempts + [
                    {**attempt, **actual, "result": "provider_mismatch"}]}
    status = (t.get("status") or "").lower()
    success = status in ("completed", "done", "finished")
    if t.get("waitingForInput") or t.get("pendingRequestCount"):
        return pending("awaiting_input")
    if not success and status not in ("failed", "error", "cancelled", "canceled",
                                      "interrupted", "rolled_back"):
        return pending(status or "unknown")
    reply = last_assistant_reply(show, ids["runId"])
    if reply and len(reply) < 400 and classify(reply) == "quota":
        err = reply
    elif success:
        if not ap or not am:
            return pending("provider_unverified")
        if not reply:
            return pending("awaiting_reply")
        outcome = task_status(reply)
        updates = followups(job) if advanced else []
        if updates is None:
            return pending("awaiting_followup")
        if outcome == "completed":
            outcome = next((u["status"] for u in updates if u["status"] != "completed"), outcome)
        return {**ids, **actual, "ok": outcome == "completed" and not has_background,
                "status": "background_pending" if has_background else outcome,
                "runStatus": "completed", "followups": updates, "pending": has_background,
                "watch": outcome != "completed", "provider": ap, "model": am,
                "verified": True, "reply": reply, "harvestedFromWaiting": False,
                "attempts": attempts + [{**attempt, "result": outcome, "verified": True}]}
    else:
        err = show.get("error")
        if not isinstance(err, str) or not err:
            err = status
    kind = classify(err)
    return {**ids, "ok": False, "error": kind, "attempts": attempts + [
        {**attempt, "result": kind, "error": err.strip()[:300], "reset_sec": parse_reset_sec(err)}]}


def checkpoint(data):
    temp = journal.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    # Windows can briefly hold the destination open. Retry the atomic
    # rename under the worker lock, never the dispatch that preceded it.
    for attempt in range(5):
        try:
            os.replace(temp, journal)
            return
        except PermissionError as exc:
            if getattr(exc, "winerror", None) not in (5, 32, 33) or attempt == 4:
                raise
            time.sleep(0.025 * (2 ** attempt))


def dispatch_task():
    attempts = []
    for idx, cand in enumerate(cfg["candidates"]):
        if any(a["provider"] == cand["provider"] and a["result"] in ("quota", "provider_disabled")
               for a in attempts):
            continue
        # Do not let a disconnect during rotation revive the previous candidate.
        checkpoint({"starting": True, "attempts": attempts})
        # Message via stdin ("-"): putting it on the t3.cmd command line lets
        # newlines/metacharacters eat --provider/--model (misroute bug).
        args = ["thread", "start", cfg["project"], "-",
                "--title", safe_title(cfg["title"]),
                "--provider", cand["provider"], "--model", cand["model"]]
        opts = cand.get("options") or ([cand["option"]] if cand.get("option") else [])
        for o in opts:
            args += ["--option", o]
        if cfg.get("branch"):
            args += ["--worktree", "HEAD", "--branch",
                     cfg["branch"] if idx == 0 else cfg["branch"] + "-" + str(idx)]
        args += ["--json"]  # no --wait: poll below
        try:
            text = run_t3(args, stdin_text=cfg["message"])
        except subprocess.TimeoutExpired:
            return {"ok": False, "pending": True, "status": "start_unconfirmed",
                    "attempts": attempts + [{**cand, "result": "timeout"}]}
        parsed = parse_json(text)
        thread_id = None
        if isinstance(parsed, dict):
            thread_id = parsed.get("threadId") or thread_obj(parsed).get("threadId")
        if not thread_id:
            err = (parsed or {}).get("error") if isinstance(parsed, dict) else None
            if not isinstance(err, str) or not err:
                err = text.strip()[-300:]
            kind = classify(err)
            attempts.append({**cand, "result": kind, "error": str(err)[:300],
                             "reset_sec": parse_reset_sec(str(err))})
            if kind == "error":
                break
            continue
        run_id = parsed.get("runId") or thread_obj(parsed).get("runId")
        job = {"threadId": thread_id, "runId": run_id, "candidate": cand, "attempts": attempts}
        checkpoint(job)
        deadline = time.monotonic() + TIMEOUT_SEC
        while True:
            result = inspect_run(job, max(1, min(120, deadline - time.monotonic())))
            if not result.get("pending"):
                break
            remaining = deadline - time.monotonic()
            if remaining <= 0 or not run_id:
                return result
            time.sleep(min(POLL_SEC, remaining))
        if result.get("error") not in ("quota", "model_unavailable", "provider_disabled"):
            return result
        attempts = result["attempts"]
    return {"ok": False, "attempts": attempts}


def resume():
    # A retry is always read-only. It must never create another thread.
    job = json.loads(journal.read_text(encoding="utf-8"))
    if "result" in job:
        return job["result"]
    if job.get("starting"):
        return {"ok": False, "pending": True, "status": "start_unconfirmed",
                "attempts": job["attempts"]}
    return inspect_run(job, 30)


# SSH can drop while Windows is still rotating providers. A concurrent
# collector must not pin the VM ledger to a superseded attempt.
if sys.platform == "win32":
    import msvcrt
    worker_lock = journal.with_suffix(".lock").open("a+b")
    worker_lock.seek(0)
    try:
        msvcrt.locking(worker_lock.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError:
        worker_lock.close()
        print(json.dumps({"ok": False, "pending": True, "status": "worker_busy", "attempts": []}))
        sys.exit(0)

try:
    if sys.argv[2:] == ["--resume"]:
        result = resume()
    else:
        result = dispatch_task()
        if not result.get("pending") and not result.get("watch"):
            checkpoint({"result": result})
finally:
    if sys.platform == "win32":
        worker_lock.close()
print(json.dumps(result, ensure_ascii=False))
'''


def load_state():
    try:
        return json.loads(Path(STATE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def exhausted_until(st, provider):
    v = st.get(provider)
    if isinstance(v, dict):
        return v.get("until", 0)
    if isinstance(v, (int, float)):  # legacy: timestamp quota was hit
        return v + COOLDOWN_SEC
    return 0


def save_state(st):
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    tmp = STATE + ".tmp." + str(os.getpid())
    Path(tmp).write_text(json.dumps(st, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, STATE)


def record_quota(attempts):
    """Merge quota hits into state under a file lock (parallel-safe)."""
    import fcntl
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    with open(STATE + ".lock", "w") as lk:
        fcntl.flock(lk, fcntl.LOCK_EX)
        st = load_state()
        now = time.time()
        for att in attempts:
            if att.get("result") == "quota":
                reset = att.get("reset_sec") or COOLDOWN_SEC
                if exhausted_until(st, att["provider"]) >= now + reset:
                    continue
                st[att["provider"]] = {"until": now + reset,
                                       "reason": (att.get("error") or "")[:200],
                                       "recorded_at": now}
        save_state(st)


def rotation_candidates():
    order_env = os.environ.get("OMI_DISPATCH_ORDER")
    pool = order_env.split(",") if order_env else AGY_POOL
    st = load_state()
    now = time.time()
    pool = [p for p in pool if exhausted_until(st, p) <= now]
    cands = [{"provider": p, "model": "claude-opus-5-5",
              "option": "thought_level=medium"} for p in pool]
    cands += [{"provider": p, "model": "claude-sonnet-5-5",
               "option": "thought_level=medium"} for p in pool]
    if exhausted_until(st, "codex") <= now:
        cands.append({"provider": "codex", "model": "gpt-6.3-astra",
                      "options": ["reasoningEffort=high",
                                  f"serviceTier={codex_service_tier()}"]})
    return cands


def ssh(*remote_cmd, stdin=None, timeout=1900):
    cmd = ["ssh", "-i", KEY, "-o", f"ProxyCommand={PROXY}", "-o", "BatchMode=yes",
           "-o", f"UserKnownHostsFile={KH}", HOST, *remote_cmd]
    return subprocess.run(cmd, check=False, capture_output=True, text=True, input=stdin, timeout=timeout)


def scp(local, remote):
    cmd = ["scp", "-q", "-i", KEY, "-o", f"ProxyCommand={PROXY}", "-o", "BatchMode=yes",
           "-o", f"UserKnownHostsFile={KH}", local, f"{HOST}:{remote}"]
    subprocess.run(cmd, check=True, timeout=120)


def ledger_dir():
    return Path(STATE).parent / "dispatch-jobs"


def write_job(path, job):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False, encoding="utf-8") as f:
        json.dump(job, f, ensure_ascii=False)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name, path)


def run_remote(dispatch_id, timeout, resume=False):
    base = "C:/Users/user/.omi/"
    command = (f"python {base}dispatch_rotate_{dispatch_id}.py "
               f"{base}dispatch_cfg_{dispatch_id}.json")
    if resume:
        command += " --resume"
    try:
        out = ssh(command, timeout=timeout)
        for line in reversed((out.stdout or "").splitlines()):
            if line.strip().startswith("{"):
                result = json.loads(line)
                if not isinstance(result, dict) or not isinstance(result.get("ok"), bool):
                    continue
                if not isinstance(result.get("attempts"), list):
                    continue
                if result["ok"] and not (result.get("threadId") and result.get("runId")
                                         and result.get("verified") and result.get("reply")):
                    continue
                return result
    except (OSError, subprocess.TimeoutExpired, ValueError):
        pass
    return {"ok": False, "pending": True, "status": "transport_error",
            "error": "no result", "attempts": []}


def collect(path, job, *, resume):
    result = run_remote(job["dispatchId"], 60 if resume else job["timeout"] + 600, resume)
    result["dispatchId"] = job["dispatchId"]
    previous = job.get("result", {})
    if previous.get("watch") and result.get("pending") and not result.get("reply"):
        result = {**previous, "trackingError": result["status"]}
    elif result.get("status") in ("transport_error", "worker_busy"):
        result = {**previous, **result, "attempts": previous.get("attempts", [])}
    elif any(previous.get(k) and previous[k] != result.get(k) for k in ("threadId", "runId")):
        result = {**previous, "ok": False, "pending": True, "status": "identity_mismatch"}
    # A pending response includes earlier quota attempts. Do not extend their
    # cooldown on every sweep, or count the temporary timeout as a final attempt.
    quotas = [a for a in result["attempts"] if a["result"] == "quota"]
    count = job.get("quotaCount", 0)
    if len(quotas) > count:
        record_quota(quotas[count:])
        job["quotaCount"] = len(quotas)
    job["result"] = result
    ready = resume or result.get("watch") or result.get("followups")
    job["state"] = "pending" if result.get("pending") else ("ready" if ready else "closed")
    write_job(path, job)
    return result


def reconcile(ack=None):
    """Called by the VM collector. Keep late results visible until explicit receipt."""
    import fcntl
    events = []
    for path in sorted(ledger_dir().glob("*.json")):
        if ack and path.stem != ack:
            continue
        try:
            with path.with_suffix(".lock").open("a") as lock:
                try:
                    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    continue  # Foreground dispatch or another poll owns this job.
                job = json.loads(path.read_text(encoding="utf-8"))
                if job["dispatchId"] != path.stem or uuid.UUID(hex=path.stem).hex != path.stem:
                    raise ValueError("invalid dispatch ID")
                if ack:
                    if job["state"] == "ready":
                        job["state"] = "closed"
                        write_job(path, job)
                        events.append({"dispatchId": ack, "state": "closed"})
                    continue
                if job["state"] == "closed":
                    continue
                if job["state"] == "pending" or job["result"].get("watch"):
                    collect(path, job, resume=True)
                result = job["result"]
                events.append({"dispatchId": path.stem, "state": job["state"],
                               "threadId": result.get("threadId"), "runId": result.get("runId"),
                               "status": result.get("status") or result.get("error") or
                                         ("completed" if result["ok"] else "failed"),
                               "followupRunIds": [u["runId"] for u in result.get("followups", [])],
                               "path": str(path)})
        except (OSError, KeyError, TypeError, ValueError) as exc:
            events.append({"dispatchId": path.stem, "state": "ledger_error",
                           "status": type(exc).__name__})
    return events


def submit(cfg):
    import fcntl
    dispatch_id = uuid.uuid4().hex
    path = ledger_dir() / f"{dispatch_id}.json"
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        cfg_path = Path(td) / "dispatch_cfg.json"
        helper_path = Path(td) / "dispatch_rotate.py"
        cfg_path.write_text(json.dumps(cfg, ensure_ascii=False), encoding="utf-8")
        helper_path.write_text(REMOTE, encoding="utf-8")
        scp(str(cfg_path), f"C:/Users/user/.omi/dispatch_cfg_{dispatch_id}.json")
        scp(str(helper_path), f"C:/Users/user/.omi/dispatch_rotate_{dispatch_id}.py")
    with path.with_suffix(".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        job = {"dispatchId": dispatch_id, "state": "pending", "timeout": cfg["timeout_sec"],
               "project": cfg["project"], "title": cfg["title"], "createdAt": time.time()}
        write_job(path, job)  # Before SSH: a disconnect must not erase ownership.
        return collect(path, job, resume=False)


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if argv == ["--reconcile"] or (len(argv) == 2 and argv[0] == "--ack"):
        ack = argv[1] if argv[0] == "--ack" else None
        if ack == "":
            return 1
        events = reconcile(ack)
        print(json.dumps(events, ensure_ascii=False))
        return int(ack is not None and not any(e["state"] == "closed" for e in events))
    ap = argparse.ArgumentParser(description="Dispatch a task to T3 on itri-pc")
    ap.add_argument("project")
    ap.add_argument("title")
    ap.add_argument("message_file")
    ap.add_argument("branch_pos", nargs="?", default=None,
                    help="legacy positional branch")
    ap.add_argument("--branch", default=None)
    ap.add_argument("--provider", default=None,
                    help="specified provider instance; skips Agy rotation")
    ap.add_argument("--model", default=None,
                    help="specified model; required with --provider")
    ap.add_argument("--option", action="append", default=None, help="e.g. reasoningEffort=low (repeatable)")
    ap.add_argument("--timeout-sec", type=int, default=1800)
    ap.add_argument("--poll-sec", type=int, default=15)
    ap.add_argument("--dry-run", action="store_true",
                    help="print the dispatch plan as JSON; do not dispatch")
    a = ap.parse_args(argv)
    if bool(a.provider) != bool(a.model):
        ap.error("--provider and --model must be given together")

    if a.provider:
        cand = {"provider": a.provider, "model": a.model}
        opts = list(a.option or [])
        if a.provider.startswith("codex") and not any(
                o.startswith("serviceTier=") for o in opts):
            opts.append(f"serviceTier={codex_service_tier()}")
        if opts:
            cand["options"] = opts
        candidates = [cand]
        mode = "specified"
    else:
        candidates = rotation_candidates()
        mode = "rotation"

    cfg = {"project": a.project, "title": a.title,
           "message": Path(a.message_file).read_text(encoding="utf-8"),
           "branch": a.branch or a.branch_pos,
           "candidates": candidates,
           "timeout_sec": a.timeout_sec, "poll_sec": a.poll_sec}
    if a.dry_run:
        plan = {k: v for k, v in cfg.items() if k != "message"}
        plan["mode"] = mode
        plan["message_chars"] = len(cfg["message"])
        plan["dry_run"] = True
        print(json.dumps(plan, ensure_ascii=False))
        return 0

    if not candidates:
        print(json.dumps({"ok": False, "error": "all_providers_cooling_down"}))
        return 1
    result = submit(cfg)
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
