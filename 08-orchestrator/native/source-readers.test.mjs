import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { createOrchestratorHandler } from '../http.mjs';
import {
  createMuseGadgetSourceReader,
  createOmniKeepReadOnlyReader,
  projectMuseHistoryEvents,
  parseMuseHistoryPage,
  openHistorySocket,
} from './source-readers.mjs';
import { ServiceType } from './gadget-noise.mjs';
import { versionOf } from '../library.mjs';

function makeTempOmniKeepDb(dir) {
  const dbPath = join(dir, 'omnikeep-test.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE items (
      id TEXT PRIMARY KEY,
      url TEXT UNIQUE NOT NULL,
      source_type TEXT NOT NULL,
      category_name TEXT DEFAULT 'Inbox',
      title_l1 TEXT NOT NULL,
      summary_l1 TEXT NOT NULL,
      tech_tags TEXT NOT NULL DEFAULT '[]',
      deep_analysis TEXT,
      content_raw TEXT,
      author TEXT,
      published_date TEXT,
      cover_image TEXT,
      is_starred INTEGER DEFAULT 0,
      is_read INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      user_note TEXT DEFAULT '',
      archived_at TEXT DEFAULT NULL,
      last_accessed_at TEXT DEFAULT NULL
    );
  `);
  const nowSql = new Date(Date.now() - 60_000).toISOString().replace('T', ' ').slice(0, 19);
  db.prepare(
    `INSERT INTO items (id, url, source_type, category_name, title_l1, summary_l1, deep_analysis, author, is_read, created_at, updated_at, user_note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
  ).run(
    'ok-item-1',
    'https://example.com/guide',
    'web',
    'Research',
    'BLE 配對架構筆記',
    '這是摘要內容，不應出現在索引清單。',
    '深入分析與可行性評估。',
    'Alice',
    nowSql,
    nowSql,
    '需要評估相容性',
  );
  db.prepare(
    `INSERT INTO items (id, url, source_type, category_name, title_l1, summary_l1, author, is_read, created_at, updated_at, archived_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
  ).run(
    'ok-archived',
    'https://example.com/old',
    'web',
    'Research',
    '已封存條目',
    '不該出現',
    'Bob',
    nowSql,
    nowSql,
    nowSql,
  );
  db.close();
  return dbPath;
}

async function apiJson(handler, method, url, body = null) {
  const chunks = body === null ? [] : [Buffer.from(JSON.stringify(body))];
  const req = Object.assign(Readable.from(chunks), {
    method,
    headers: body === null ? {} : { 'content-type': 'application/json' },
    url: '/operator/api' + url,
  });
  let status = 0;
  let headers = {};
  let raw = '';
  const res = {
    writeHead(s, h) { status = s; headers = h; },
    end(d) { raw = d ? String(d) : ''; },
  };
  await handler(req, res);
  return { status, headers, data: raw ? JSON.parse(raw) : null };
}

test('D03.02 D14.03 projectMuseHistoryEvents classifies history, unfinished, and artifacts accurately', () => {
  const now = Date.now();
  const events = [
    {
      message_id: 'msg_hist_1',
      seq: 101,
      occurred_at_ms: now - 30_000,
      display_text_updated_at_ms: now - 25_000,
      event_name: 'message.assistant',
      role: 'assistant',
      display_text: '第一行標題\n詳細對話內容',
      payload: { status: 'completed' },
      resources: [],
    },
    {
      message_id: 'msg_unfin_1',
      seq: 102,
      occurred_at_ms: now - 20_000,
      display_text_updated_at_ms: now - 20_000,
      event_name: 'message.assistant',
      role: 'assistant',
      display_text: '尚未完成的研究步驟',
      payload: { status: 'in_progress' },
      resources: [],
    },
    {
      message_id: 'msg_art_text',
      seq: 103,
      occurred_at_ms: now - 10_000,
      display_text_updated_at_ms: now - 10_000,
      event_name: 'delta.presentation',
      role: 'assistant',
      display_text: '原生簡報草稿',
      payload: { kind: 'external_link', state: { status: 'completed' } },
      resources: [{ kind: 'citation', label: '文件來源', uri: 'https://example.org/spec' }],
    },
    {
      message_id: 'msg_art_bin',
      seq: 104,
      occurred_at_ms: now - 5_000,
      display_text_updated_at_ms: now - 5_000,
      event_name: 'delta.presentation',
      role: 'assistant',
      display_text: '',
      payload: { kind: 'file', data: { filename: 'report.pdf' } },
      resources: [],
    },
  ];

  const history = projectMuseHistoryEvents(events, { kind: 'history', museName: 'Mochi', now });
  assert.equal(history.length, 2);
  assert.equal(history[0].title, '第一行標題');
  assert.equal(history[0].creator, 'Mochi');
  assert.equal(history[0].readable, true);

  const unfinished = projectMuseHistoryEvents(events, { kind: 'unfinished', museName: 'Mochi', now });
  assert.equal(unfinished.length, 1);
  assert.equal(unfinished[0].id, 'msg_unfin_1');

  const artifacts = projectMuseHistoryEvents(events, { kind: 'artifact', museName: 'Mochi', now });
  assert.equal(artifacts.length, 2);
  const textArt = artifacts.find(a => a.id === 'msg_art_text');
  const binArt = artifacts.find(a => a.id === 'msg_art_bin');
  assert.equal(textArt.readable, true);
  assert.match(textArt.text, /https:\/\/example\.org\/spec/);
  assert.equal(binArt.readable, false);
  assert.equal(binArt.dispatchable, false);

  // Strict project isolation: Muse main chat does not leak into named projects.
  assert.equal(projectMuseHistoryEvents(events, { kind: 'history', project: 'Alpha', now }).length, 0);
});

test('D07.04 OmniKeep read-only reader requires opt-in, never modifies is_read, and revokes immediately', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omnimuse-ok-ro-'));
  const dbPath = makeTempOmniKeepDb(dir);
  const handler = createOrchestratorHandler({
    dataDir: dir,
    routineTickMs: 0,
    enableDefaultSourceReaders: true,
    omnikeepDbPath: dbPath,
  });
  const { bindingId } = handler.nativeStore.createPairing({ workerId: 'omi' }).binding;
  handler.nativeStore.mutate(s => Object.assign(s.bindings[bindingId], { status: 'ready', backgroundReplyVerified: true }));
  handler.nativeStore.confirmIdentity(bindingId, 'meta-muse-gadget', 'vm-1', { name: 'Mochi' });

  // Opt-in disabled by default.
  let st = await apiJson(handler, 'GET', '/status');
  assert.equal(st.data.sourceAccess.omnikeepAvailable, true);
  assert.equal(st.data.sourceAccess.omnikeepEnabled, false);
  assert.equal(st.data.sourceReaders.includes('omnikeep'), false);

  const deniedBefore = await apiJson(handler, 'POST', '/sources', {
    workerId: 'omi', bindingId, source: 'omnikeep', kind: 'bookmark', days: null, action: 'list', project: '',
  });
  assert.equal(deniedBefore.status, 409);

  // Enable read-only access.
  const enabled = await apiJson(handler, 'POST', '/source-access', { source: 'omnikeep', enabled: true });
  assert.equal(enabled.status, 200);
  assert.equal(enabled.data.sourceAccess.omnikeepEnabled, true);

  st = await apiJson(handler, 'GET', '/status');
  assert.equal(st.data.sourceReaders.includes('omnikeep'), true);

  // List returns metadata only (no summary text leaked, archived excluded).
  const listed = await apiJson(handler, 'POST', '/sources', {
    workerId: 'omi', bindingId, source: 'omnikeep', kind: 'bookmark', days: null, action: 'list', project: '',
  });
  assert.equal(listed.status, 200);
  assert.equal(listed.data.items.length, 1);
  assert.equal(listed.data.items[0].id, 'ok-item-1');
  assert.doesNotMatch(JSON.stringify(listed.data), /這是摘要內容/);

  // Read returns clean text + dispatch fingerprint.
  const read = await apiJson(handler, 'POST', '/sources', {
    workerId: 'omi', bindingId, source: 'omnikeep', kind: 'bookmark', days: null, action: 'read',
    project: '', id: listed.data.items[0].id, version: listed.data.items[0].version,
  });
  assert.equal(read.status, 200);
  assert.match(read.data.text, /BLE 配對架構筆記/);
  assert.match(read.data.text, /這是摘要內容/);
  assert.ok(read.data.fingerprint);

  // Verify DB stayed strictly untouched (is_read=0, last_accessed_at=NULL).
  const roCheck = new DatabaseSync(dbPath, { readOnly: true });
  const row = roCheck.prepare('SELECT is_read, last_accessed_at FROM items WHERE id = ?').get('ok-item-1');
  roCheck.close();
  assert.equal(row.is_read, 0);
  assert.equal(row.last_accessed_at, null);

  // Revoke takes effect immediately.
  const revoked = await apiJson(handler, 'POST', '/source-access', { source: 'omnikeep', enabled: false });
  assert.equal(revoked.status, 200);
  assert.equal(revoked.data.sourceAccess.omnikeepEnabled, false);
  const deniedAfter = await apiJson(handler, 'POST', '/sources', {
    workerId: 'omi', bindingId, source: 'omnikeep', kind: 'bookmark', days: null, action: 'list', project: '',
  });
  assert.equal(deniedAfter.status, 409);
});

test('D14.12 attachments deduplicate by SHA-256 and reject HTML/SVG MIME types', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omnimuse-att-'));
  const handler = createOrchestratorHandler({ dataDir: dir, routineTickMs: 0 });
  const { task, attempt } = handler.ledger.submitTask({
    title: '附件測試', prompt: '請附帶檔案', requestedTarget: 'omi',
  });
  const sha = createHash('sha256').update('same-content').digest('hex');
  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  handler.ledger.recordAttemptUpdate(task.taskId, attempt.attemptId, {
    status: 'done',
    summary: '完成交付',
    attachments: [
      { id: 'a1', name: 'chart.png', mime: 'image/png', size: 68, sha256: sha, dataUrl: tinyPng },
      { id: 'a2', name: 'chart-dup.png', mime: 'image/png', size: 68, sha256: sha, dataUrl: tinyPng },
      { id: 'a3', name: 'bad.svg', mime: 'image/svg+xml', size: 12, previewText: '<svg onload=alert(1)>' },
      { id: 'a4', name: 'bad.html', mime: 'text/html', size: 12, previewText: '<script>1</script>' },
      { id: 'a5', name: 'notes.txt', mime: 'text/plain', size: 9, previewText: 'pure text' },
    ],
  });
  const saved = handler.ledger.getTask(task.taskId).attempts[0];
  assert.equal(saved.attachments.length, 2);
  assert.deepEqual(saved.attachments.map(a => a.name), ['chart.png', 'notes.txt']);
});

test('D14.11 D07.05 routine bound to sourceVersion tracks upstream updates and propagates lineage', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omnimuse-rt-lineage-'));
  const handler = createOrchestratorHandler({ dataDir: dir, routineTickMs: 0 });
  const { bindingId } = handler.nativeStore.createPairing({ workerId: 'omi' }).binding;
  handler.nativeStore.mutate(s => Object.assign(s.bindings[bindingId], { status: 'ready', backgroundReplyVerified: true }));
  handler.nativeStore.confirmIdentity(bindingId, 'fixture', 'vm-1', { name: 'Mochi' });

  const { task, attempt } = handler.ledger.submitTask({
    title: '費率基準表', prompt: '整理價格', requestedTarget: 'omi',
  });
  handler.ledger.recordAttemptUpdate(task.taskId, attempt.attemptId, {
    status: 'done',
    summary: '方案 A：每月 USD 50',
  });
  const v1 = versionOf(handler.ledger.getTask(task.taskId).attempts[0]);

  const rtRes = await apiJson(handler, 'POST', '/routines', {
    name: '每週費率追蹤',
    prompt: '核對費率變動',
    requestedTarget: 'omi',
    schedule: { type: 'daily', time: '09:00' },
    sourceVersion: v1,
  });
  assert.equal(rtRes.status, 201);
  assert.equal(rtRes.data.routine.sourceVersion, v1);

  // Produce v2 on parent task -> library view flags routine update.
  const rev = handler.ledger.requestRevision(task.taskId, { feedback: '更新為最新報價', actorMemberId: 'owner' });
  handler.ledger.recordAttemptUpdate(task.taskId, rev.attempt.attemptId, {
    status: 'done',
    summary: '方案 A：每月 USD 65',
  });
  const st = await apiJson(handler, 'GET', '/tasks');
  const lib = st.data.library;
  assert.equal(lib.links[task.taskId].routines.length, 1);
  assert.equal(lib.routineUpdates[rtRes.data.routine.routineId].number, 1);
  assert.equal(lib.routineUpdates[rtRes.data.routine.routineId].latestNumber, 2);
  assert.ok(lib.notices.some(n => n.routineId === rtRes.data.routine.routineId && n.sourceUpdate === true));
});

test('歷史來源區分空清單、錯誤回應與缺少欄位，不回傳上游錯誤內容', () => {
  const decode=value=>parseMuseHistoryPage(Buffer.from(value));
  assert.deepEqual(decode('{"ok":true,"result":{"chat_events":[]}}'),{events:[],hasMore:false});
  for (const bad of ['invalid','{"ok":false,"error":"private"}','{"ok":true,"result":{}}','null']) {
    assert.throws(()=>decode(bad),{message:'muse-history-invalid-response'});
  }
});

test('history retries transient upgrades within one budget, never retries authentication', async () => {
  const budgets = [];
  const failure = httpStatus => Object.assign(new Error(), { httpStatus });
  const ws = await openHistorySocket(async ms => {
    budgets.push(ms);
    if (budgets.length === 1) throw failure(502);
    return 'connected';
  }, () => true, undefined, 3000);
  assert.equal(ws, 'connected');
  assert.equal(budgets.length, 2);
  assert.ok(budgets[1] < budgets[0]);
  for (const [status, expected] of [[401, 1], [403, 1], [503, 3]]) {
    let calls = 0;
    await assert.rejects(openHistorySocket(async () => {
      calls++;
      throw failure(status);
    }, () => true, undefined, 5000), { httpStatus: status });
    assert.equal(calls, expected);
  }
});

test('history abort and revocation prevent reconnect or use of a late socket', async () => {
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(openHistorySocket(async () => {
    calls++;
    controller.abort();
    throw Object.assign(new Error(), { httpStatus: 504 });
  }, () => true, controller.signal, 5000), { name: 'AbortError' });
  assert.equal(calls, 1);
  let active = true, closed = false;
  await assert.rejects(openHistorySocket(async () => {
    active = false;
    return { close() { closed = true; } };
  }, () => active, undefined, 5000), /unauthorized/);
  assert.ok(closed);
});

test('suspended owner VM skips all upgrades and rechecks state on the next request', async () => {
  const identityKey = createHash('sha256').update(JSON.stringify(['owner','meta-muse-gadget','vm1'])).digest('hex');
  const scope = { source:'muse', kind:'history', bindingId:'b', workerId:'w', identityKey };
  let state = 'SUSPENDED', upgrades = 0;
  const reader = createMuseGadgetSourceReader({
    nativeStore: { getActiveBindingForWorker: () => ({ ...scope, status:'ready', ownerMemberId:'owner' }) },
    credentialStore: { getWorker: () => ({ access_token:'fixture', noise_host:'api.muse.ai' }) },
    fetchImpl: async () => Response.json({ vm_list:[{ vm_id:'vm1', vm_state:state, vm_auth_token:'fixture' }] }),
    openWs: async () => { upgrades++; throw new Error('upgrade attempted'); },
  });
  for (const action of ['list','read']) await assert.rejects(reader[action](scope), /muse-history-suspended/);
  assert.equal(upgrades, 0);
  state = 'RUNNING';
  await assert.rejects(reader.list(scope), /upgrade attempted/);
  assert.equal(upgrades, 1);
});
