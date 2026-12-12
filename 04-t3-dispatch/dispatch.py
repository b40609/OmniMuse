#!/usr/bin/env python3
"""Dispatch a task to T3 on itri-pc.

Default: Agy Opus rotation (KAI 2026-12-12), then Agy Sonnet, then Codex.
Specified vendor: --provider X --model Y skips rotation entirely (required
for cross-vendor review; message text naming a vendor does not count).

After starting a thread the actual provider/model reported by T3 is
verified against the request; a mismatch is a hard error, never a success.
Completion is harvested by polling `t3 thread show` instead of `--wait`,
because a finished model can sit in `waiting` and hang --wait forever.

Usage:
  dispatch.py <project_path> <title> <message_file> [branch]
  dispatch.py <project_path> <title> <message_file> --provider codex \
      --model gpt-6.3-astra --option reasoningEffort=low [--branch B]
  dispatch.py ... --dry-run   # print plan JSON, do not dispatch
Prints JSON: {ok, provider, model, verified, threadId, reply, attempts:[...]}
"""
import argparse, json, os, subprocess, sys, tempfile, time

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
import json, subprocess, sys, time
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
cfg = json.load(open(r"C:\Users\user\.omi\dispatch_cfg.json", encoding="utf-8"))
T3 = r"C:\Users\user\.t3\bin\t3.cmd"
POLL_SEC = cfg.get("poll_sec", 15)
TIMEOUT_SEC = cfg.get("timeout_sec", 1800)
# A thread in waiting/idle with an assistant reply, unchanged for this many
# consecutive polls, is treated as finished (the --wait hang workaround).
WAITING_STABLE_POLLS = 2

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
            except Exception:
                pass
    return None

def walk(obj):
    if isinstance(obj, dict):
        yield obj
        for v in obj.values():
            yield from walk(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from walk(v)

def find_field(obj, names):
    for node in walk(obj):
        for n in names:
            v = node.get(n)
            if isinstance(v, str) and v:
                return v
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

def last_assistant_reply(obj):
    msgs = obj.get("messages") if isinstance(obj, dict) else None
    if not isinstance(msgs, list):
        msgs = []
    for m in reversed(msgs):
        if isinstance(m, dict) and m.get("role") == "assistant":
            t = m.get("text") or m.get("content")
            if isinstance(t, str) and t.strip():
                return t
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
    m = re.search(r"resets in\s+(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+)s)?",
                  (err or "").lower())
    if not m or not any(m.groups()):
        return None
    h, mi, sec = (int(g or 0) for g in m.groups())
    return h * 3600 + mi * 60 + sec

attempts = []
for idx, cand in enumerate(cfg["candidates"]):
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
        attempts.append({**cand, "result": "timeout"})
        break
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

    # Verify actual provider/model as soon as the thread exists.
    deadline = time.time() + TIMEOUT_SEC
    stable_waiting = 0
    last_reply = None
    final = None
    while time.time() < deadline:
        try:
            show = parse_json(run_t3(["thread", "show", "--messages", "50",
                                      "--json", thread_id]))
        except subprocess.TimeoutExpired:
            show = None
        if show is None:
            time.sleep(POLL_SEC)
            continue
        ap, am = actual_provider_model(show)
        if (ap and ap != cand["provider"]) or (am and am != cand["model"]):
            attempts.append({**cand, "result": "provider_mismatch",
                             "threadId": thread_id,
                             "actualProvider": ap, "actualModel": am})
            print(json.dumps({"ok": False, "error": "provider_mismatch",
                              "requested": cand, "actualProvider": ap,
                              "actualModel": am, "threadId": thread_id,
                              "attempts": attempts}, ensure_ascii=False))
            sys.exit(0)
        status = (thread_obj(show).get("status") or "").lower()
        reply = last_assistant_reply(show)
        if (status not in ("running", "starting") and reply
                and len(reply) < 400 and classify(reply) == "quota"):
            attempts.append({**cand, "result": "quota", "threadId": thread_id,
                             "error": reply.strip()[:300],
                             "reset_sec": parse_reset_sec(reply)})
            final = {"failed": True, "kind": "quota"}
            break
        if status in ("completed", "done", "finished"):
            final = {"status": status, "reply": reply,
                     "verified": bool(ap or am),
                     "actualProvider": ap, "actualModel": am}
            break
        if status in ("failed", "error", "cancelled", "canceled"):
            # Top-level error only; recursive search returned threadId.
            err = show.get("error") if isinstance(show, dict) else None
            if not isinstance(err, str) or not err:
                err = status
            kind = classify(err)
            attempts.append({**cand, "result": kind, "threadId": thread_id,
                             "error": str(err)[:300],
                             "reset_sec": parse_reset_sec(str(err))})
            final = {"failed": True, "kind": kind}
            break
        if status in ("waiting", "idle", "awaiting_input") and reply:
            stable_waiting = stable_waiting + 1 if reply == last_reply else 1
            last_reply = reply
            if stable_waiting >= WAITING_STABLE_POLLS:
                final = {"status": status, "reply": reply,
                         "verified": bool(ap or am),
                         "actualProvider": ap, "actualModel": am,
                         "harvestedFromWaiting": True}
                break
        else:
            stable_waiting = 0
        time.sleep(POLL_SEC)

    if final and not final.get("failed"):
        attempts.append({**cand, "result": "completed", "threadId": thread_id,
                         "verified": final["verified"]})
        print(json.dumps({"ok": True, "provider": cand["provider"],
                          "model": cand["model"],
                          "verified": final["verified"],
                          "actualProvider": final["actualProvider"],
                          "actualModel": final["actualModel"],
                          "harvestedFromWaiting": bool(final.get("harvestedFromWaiting")),
                          "threadId": thread_id, "reply": final["reply"],
                          "attempts": attempts}, ensure_ascii=False))
        sys.exit(0)
    if final and final.get("failed"):
        if final["kind"] == "error":
            break
        continue
    attempts.append({**cand, "result": "timeout", "threadId": thread_id})
    break
print(json.dumps({"ok": False, "attempts": attempts}, ensure_ascii=False))
'''


def load_state():
    try:
        return json.load(open(STATE, encoding="utf-8"))
    except Exception:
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
    json.dump(st, open(tmp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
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
    cands.append({"provider": "codex", "model": "gpt-6.3-astra",
                  "options": ["reasoningEffort=high",
                              f"serviceTier={codex_service_tier()}"]})
    return cands


def ssh(*remote_cmd, stdin=None, timeout=1900):
    cmd = ["ssh", "-i", KEY, "-o", f"ProxyCommand={PROXY}", "-o", "BatchMode=yes",
           "-o", f"UserKnownHostsFile={KH}", HOST, *remote_cmd]
    return subprocess.run(cmd, capture_output=True, text=True, input=stdin, timeout=timeout)


def scp(local, remote):
    cmd = ["scp", "-q", "-i", KEY, "-o", f"ProxyCommand={PROXY}", "-o", "BatchMode=yes",
           "-o", f"UserKnownHostsFile={KH}", local, f"{HOST}:{remote}"]
    subprocess.run(cmd, check=True, timeout=120)


def main(argv=None):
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
           "message": open(a.message_file, encoding="utf-8").read(),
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

    import uuid
    run_id = uuid.uuid4().hex[:12]
    remote_cfg = f"C:/Users/user/.omi/dispatch_cfg_{run_id}.json"
    remote_helper = f"C:/Users/user/.omi/dispatch_rotate_{run_id}.py"
    # remote helper reads its cfg path from argv[1]
    helper = REMOTE.replace(
        'cfg = json.load(open(r"C:\\Users\\user\\.omi\\dispatch_cfg.json", encoding="utf-8"))',
        'cfg = json.load(open(sys.argv[1], encoding="utf-8"))')
    with tempfile.TemporaryDirectory() as td:
        cfg_path = os.path.join(td, "dispatch_cfg.json")
        helper_path = os.path.join(td, "dispatch_rotate.py")
        json.dump(cfg, open(cfg_path, "w", encoding="utf-8"), ensure_ascii=False)
        open(helper_path, "w", encoding="utf-8").write(helper)
        scp(cfg_path, remote_cfg)
        scp(helper_path, remote_helper)
    out = ssh(f"python {remote_helper} {remote_cfg}", timeout=a.timeout_sec + 600)
    result = None
    for line in (out.stdout or "").splitlines():
        if line.strip().startswith("{"):
            result = json.loads(line)
    if result is None:
        print(json.dumps({"ok": False, "error": "no result",
                          "stdout": (out.stdout or "")[-500:],
                          "stderr": (out.stderr or "")[-500:]}, ensure_ascii=False))
        return 1
    record_quota(result.get("attempts", []))
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
