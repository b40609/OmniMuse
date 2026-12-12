#!/usr/bin/env python3
"""Run ON itri-pc: export T3 projects/threads/messages (read-only SQLite) to gz JSONL.
Never touches auth tables. Usage: export_t3.py [since_iso] [out_path]"""
import gzip
import json
import sqlite3
import sys

DB = r"C:\Users\user\.t3\userdata\statev2.sqlite"
since = sys.argv[1] if len(sys.argv) > 1 else ""
out_path = sys.argv[2] if len(sys.argv) > 2 else r"C:\Users\user\.omi\t3-export.jsonl.gz"

con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True, timeout=60)
con.row_factory = sqlite3.Row

with gzip.open(out_path, "wt", encoding="utf-8") as f:
    for r in con.execute(
        "SELECT project_id,title,workspace_root,created_at,updated_at,deleted_at FROM projection_projects"
    ):
        f.write(json.dumps({"kind": "project", **dict(r)}, ensure_ascii=False) + "\n")
    q = ("SELECT thread_id,project_id,title,default_provider,runtime_mode,interaction_mode,"
         "created_at,updated_at,archived_at,deleted_at FROM orchestration_v2_projection_threads")
    args = ()
    if since:
        q += " WHERE updated_at > ?"
        args = (since,)
    for r in con.execute(q, args):
        f.write(json.dumps({"kind": "thread", **dict(r)}, ensure_ascii=False) + "\n")
    q = ("SELECT message_id,thread_id,run_id,role,created_at,updated_at,payload_json "
         "FROM orchestration_v2_projection_messages")
    if since:
        q += " WHERE updated_at > ?"
    for r in con.execute(q, args):
        d = dict(r)
        payload = json.loads(d.pop("payload_json") or "{}")
        d["text"] = payload.get("text") or ""
        d["attachments"] = len(payload.get("attachments") or [])
        f.write(json.dumps({"kind": "message", **d}, ensure_ascii=False) + "\n")

print(out_path)
