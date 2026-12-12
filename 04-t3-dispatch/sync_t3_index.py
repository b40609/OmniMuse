#!/usr/bin/env python3
"""Sync T3 conversations from itri-pc into a local SQLite FTS5 index (redacted).
Usage: sync_t3_index.py [--full] | search <query> [limit] | stats"""
import gzip
import json
import re
import sqlite3
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

HOME = Path.home()
INDEX = HOME / "workspace/goals/omi-pc-link/hidden_files/t3-index.sqlite"
EXPORT_GZ = HOME / "workspace/goals/omi-pc-link/hidden_files/t3-export.jsonl.gz"
SSH_BASE = [
    "ssh", "-i", str(HOME / ".ssh/omi-pc-link"),
    "-o", f"ProxyCommand=python3 {HOME}/workspace/pc-link/ssh_proxy.py %h %p",
    "-o", "BatchMode=yes", "-o", "ConnectTimeout=30",
    "-o", f"UserKnownHostsFile={HOME}/workspace/pc-link/known_hosts",
    "-o", "StrictHostKeyChecking=accept-new",
    "user@<你的Tailscale IP>",
]
SCP_BASE = ["scp", "-q"] + SSH_BASE[1:-1]

REDACTIONS = [
    (re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?-----END [A-Z ]*PRIVATE KEY-----", re.S), "[REDACTED-PRIVATE-KEY]"),
    (re.compile(r"\b(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[A-Za-z0-9_-]{20,})\b"), "[REDACTED-KEY]"),
    (re.compile(r"(?i)\b(bearer)\s+[A-Za-z0-9._~+/=-]{16,}"), r"\1 [REDACTED]"),
    (re.compile(r"(?i)\b(password|passwd|api[_-]?key|secret|token)\s*[:=]\s*\S+"), r"\1=[REDACTED]"),
]


def redact(text):
    for pat, repl in REDACTIONS:
        text = pat.sub(repl, text or "")
    return text


def connect():
    INDEX.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(INDEX)
    con.executescript("""
        CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);
        CREATE TABLE IF NOT EXISTS projects(project_id TEXT PRIMARY KEY, title TEXT,
            workspace_root TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT);
        CREATE TABLE IF NOT EXISTS threads(thread_id TEXT PRIMARY KEY, project_id TEXT,
            title TEXT, provider TEXT, runtime_mode TEXT, created_at TEXT, updated_at TEXT,
            archived_at TEXT, deleted_at TEXT);
        CREATE TABLE IF NOT EXISTS messages(message_id TEXT PRIMARY KEY, thread_id TEXT,
            run_id TEXT, role TEXT, created_at TEXT, updated_at TEXT, text TEXT, attachments INT);
        CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
            text, content='messages', content_rowid='rowid', tokenize='trigram');
        CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
            INSERT INTO messages_fts(rowid, text) VALUES (new.rowid, new.text); END;
        CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
            INSERT INTO messages_fts(messages_fts, rowid, text) VALUES('delete', old.rowid, old.text); END;
        CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE ON messages BEGIN
            INSERT INTO messages_fts(messages_fts, rowid, text) VALUES('delete', old.rowid, old.text);
            INSERT INTO messages_fts(rowid, text) VALUES (new.rowid, new.text); END;
    """)
    return con


def sync(full=False):
    con = connect()
    since = ""
    if not full:
        row = con.execute("SELECT v FROM meta WHERE k='watermark'").fetchone()
        since = row[0] if row else ""
    subprocess.run(SCP_BASE + [str(HOME / "workspace/pc-link/export_t3.py"),
                               "user@<你的Tailscale IP>:C:/Users/user/.omi/export_t3.py"],
                   check=True, timeout=120)
    cmd = "python C:/Users/user/.omi/export_t3.py"
    if since:
        cmd += f' "{since}"'
    subprocess.run(SSH_BASE + [cmd], check=True, timeout=600, capture_output=True)
    subprocess.run(SCP_BASE + ["user@<你的Tailscale IP>:C:/Users/user/.omi/t3-export.jsonl.gz",
                               str(EXPORT_GZ)], check=True, timeout=600)
    subprocess.run(SSH_BASE + ["del C:\\Users\\user\\.omi\\t3-export.jsonl.gz"],
                   timeout=60, capture_output=True)
    counts = {"project": 0, "thread": 0, "message": 0}
    max_updated = since
    with gzip.open(EXPORT_GZ, "rt", encoding="utf-8") as f:
        for line in f:
            d = json.loads(line)
            kind = d.pop("kind")
            counts[kind] += 1
            if kind == "project":
                con.execute("INSERT OR REPLACE INTO projects VALUES (?,?,?,?,?,?)",
                            (d["project_id"], d["title"], d["workspace_root"],
                             d["created_at"], d["updated_at"], d["deleted_at"]))
            elif kind == "thread":
                con.execute("INSERT OR REPLACE INTO threads VALUES (?,?,?,?,?,?,?,?,?)",
                            (d["thread_id"], d["project_id"], redact(d["title"] or ""),
                             d["default_provider"], d["runtime_mode"], d["created_at"],
                             d["updated_at"], d["archived_at"], d["deleted_at"]))
                max_updated = max(max_updated, d["updated_at"] or "")
            else:
                con.execute("INSERT OR REPLACE INTO messages VALUES (?,?,?,?,?,?,?,?)",
                            (d["message_id"], d["thread_id"], d["run_id"], d["role"],
                             d["created_at"], d["updated_at"], redact(d["text"]),
                             d["attachments"]))
                max_updated = max(max_updated, d["updated_at"] or "")
    con.execute("INSERT OR REPLACE INTO meta VALUES ('watermark', ?)", (max_updated,))
    con.execute("INSERT OR REPLACE INTO meta VALUES ('last_sync', ?)",
                (datetime.now(timezone.utc).isoformat(),))
    con.commit()
    EXPORT_GZ.unlink(missing_ok=True)
    print(json.dumps({"synced": counts, "since": since or "full",
                      "watermark": max_updated}, ensure_ascii=False))


def search(query, limit=10):
    con = connect()
    rows = con.execute(
        """SELECT t.title, p.title, m.role, m.created_at,
                  snippet(messages_fts, 0, '【', '】', '…', 24), m.thread_id
           FROM messages_fts JOIN messages m ON m.rowid = messages_fts.rowid
           JOIN threads t ON t.thread_id = m.thread_id
           LEFT JOIN projects p ON p.project_id = t.project_id
           WHERE messages_fts MATCH ? ORDER BY rank LIMIT ?""",
        (query, limit)).fetchall()
    for title, project, role, created, snip, tid in rows:
        print(f"[{project}] {title} | {role} {created} | thread={tid}\n  {snip}\n")
    if not rows:
        print("no matches")


def stats():
    con = connect()
    for table in ("projects", "threads", "messages"):
        print(table, con.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])
    print("meta", con.execute("SELECT * FROM meta").fetchall())
    print("index_bytes", INDEX.stat().st_size)


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "search":
        search(sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 10)
    elif len(sys.argv) > 1 and sys.argv[1] == "stats":
        stats()
    else:
        sync(full="--full" in sys.argv)
