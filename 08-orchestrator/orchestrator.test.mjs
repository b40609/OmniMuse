import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { decideRoute, evaluateHandoff } from './policy.mjs';
import { isAllowedMemoryPath, sliceMemory, validateMemorySources, withSingleInferenceSlot } from './memory.mjs';
import { OrchestratorLedger } from './ledger.mjs';
import { buildTaskPromptBody, mapPaperclipStatusToAttemptPatch, syncPaperclipTasks } from './adapters.mjs';
import { startProxies } from '../07-paperclip/service/proxy.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const cliPath = join(here, 'cli.mjs');

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

test('decideRoute routes code->t3, background->muse-trial, personal->omi and respects single T3 gate & privacy fallback', () => {
  const dir = makeTempDir('omnimuse-orch-route-');
  try {
    const ledger = new OrchestratorLedger(dir);
    const state = ledger.load();

    // Unknown quota must never guess percentage
    assert.equal(state.workers.omi.providerQuota.status, 'unknown');
    assert.equal(state.workers.omi.providerQuota.estimatedRemainingPct, null);

    const codeRoute = decideRoute({
      title: '修復 wake.test.mjs 單元測試',
      prompt: '更新斷言並執行 node --test',
      projectPath: 'C:/Users/user/Desktop/OmniMuse',
    }, state);
    assert.equal(codeRoute.allowed, true);
    assert.equal(codeRoute.target, 't3');
    assert.equal(codeRoute.kind, 'code');
    assert.equal(codeRoute.singleT3Gate, true);

    const bgRoute = decideRoute({
      title: '彙整本週開源動態',
      prompt: '整理重點並列出連結',
    }, state);
    assert.equal(bgRoute.allowed, true);
    assert.equal(bgRoute.target, 'muse-trial');
    assert.equal(bgRoute.kind, 'background');

    const personalRoute = decideRoute({
      title: '確認明日行程與回覆信件',
      prompt: '核對行程衝突並準備回覆草稿',
    }, state);
    assert.equal(personalRoute.allowed, true);
    assert.equal(personalRoute.target, 'omi');
    assert.equal(personalRoute.kind, 'personal');

    // When muse-trial is exhausted, background safely falls back to omi
    ledger.setWorkerQuota('muse-trial', 'exhausted', { reason: 'http-429' });
    const bgFallback = decideRoute({
      title: '背景資料彙整',
      prompt: '整理一般文件摘要',
    }, ledger.load());
    assert.equal(bgFallback.allowed, true);
    assert.equal(bgFallback.target, 'omi');
    assert.equal(bgFallback.fallbackFrom, 'muse-trial');

    // When omi is exhausted, personal task MUST NOT silently downgrade to muse-trial or t3
    ledger.setWorkerQuota('muse-trial', 'available');
    ledger.setWorkerQuota('omi', 'exhausted', { reason: 'quota-reached' });
    const personalBlocked = decideRoute({
      title: '私人決策確認',
      prompt: '涉及個人帳號與行程拍板',
      requiresPersonalContext: true,
    }, ledger.load());
    assert.equal(personalBlocked.allowed, false);
    assert.ok(personalBlocked.blockedReasons.includes('provider-quota-exhausted'));

    // Single T3 gate: active T3 attempt blocks concurrent second T3 explicit submit
    ledger.setWorkerQuota('omi', 'available');
    ledger.submitTask({
      title: '實作功能 A',
      prompt: '寫測試',
      projectPath: 'C:/repo',
      requestedTarget: 't3',
    });
    const secondT3 = decideRoute({
      title: '實作功能 B',
      prompt: '改 API',
      projectPath: 'C:/repo',
      requestedTarget: 't3',
    }, ledger.load());
    assert.equal(secondT3.allowed, false);
    assert.ok(secondT3.blockedReasons.includes('t3-single-gate-busy'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ledger enforces idempotency, strict stop-state handoff guardrails, and stale attempt isolation', () => {
  const dir = makeTempDir('omnimuse-orch-ledger-');
  try {
    const ledger = new OrchestratorLedger(dir);

    // Idempotent submit
    const first = ledger.submitTask({
      title: '整理公開文件',
      prompt: '收集重點摘要',
      idempotencyKey: 'idem-001',
    });
    const dup = ledger.submitTask({
      title: '整理公開文件',
      prompt: '收集重點摘要',
      idempotencyKey: 'idem-001',
    });
    assert.equal(dup.deduplicated, true);
    assert.equal(dup.task.taskId, first.task.taskId);
    assert.equal(ledger.listTasks().length, 1);

    const taskId = first.task.taskId;
    const a1 = first.attempt.attemptId;
    assert.equal(first.attempt.worker, 'muse-trial');

    // Mark in_progress -> direct handoff MUST fail
    ledger.recordAttemptUpdate(taskId, a1, { status: 'in_progress' });
    assert.throws(
      () => ledger.handoffTask(taskId, 'omi'),
      err => err.code === 'handoff-refused' && err.details.reasons.includes('stop-not-requested-or-confirmed'),
    );

    // Request stop -> still pending confirmation -> MUST fail
    ledger.requestStop(taskId, a1, 'quota-429');
    assert.throws(
      () => ledger.handoffTask(taskId, 'omi'),
      err => err.code === 'handoff-refused' && err.details.reasons.includes('stop-pending-confirmation'),
    );

    // Mark stop_unknown -> MUST fail
    ledger.confirmStop(taskId, a1, { confirmed: false });
    assert.throws(
      () => ledger.handoffTask(taskId, 'omi'),
      err => err.code === 'handoff-refused' && err.details.reasons.includes('stop-state-unknown'),
    );

    // Mark stop_confirmed but uncertainExternalAction=true -> MUST fail
    ledger.confirmStop(taskId, a1, { confirmed: true, uncertainExternalAction: true, progressShareable: true });
    assert.throws(
      () => ledger.handoffTask(taskId, 'omi'),
      err => err.code === 'handoff-refused' && err.details.reasons.includes('uncertain-external-action'),
    );

    // Mark stop_confirmed + safe external action + progressShareable=false -> MUST fail
    ledger.confirmStop(taskId, a1, { confirmed: true, uncertainExternalAction: false, progressShareable: false });
    assert.throws(
      () => ledger.handoffTask(taskId, 'omi'),
      err => err.code === 'handoff-refused' && err.details.reasons.includes('progress-not-shareable'),
    );

    // Mark stop_confirmed + safe + shareable -> handoff succeeds -> creates #a2
    ledger.confirmStop(taskId, a1, { confirmed: true, uncertainExternalAction: false, progressShareable: true });
    const handed = ledger.handoffTask(taskId, 'omi', { reason: 'mochi-429' });
    const a2 = handed.attempt.attemptId;
    assert.equal(a2, `${taskId}#a2`);
    assert.equal(handed.attempt.worker, 'omi');
    assert.equal(handed.task.currentAttemptId, a2);
    assert.equal(handed.task.status, 'queued');

    // Attempt isolation: stale #a1 late failure report MUST NOT overwrite #a2 or task status
    ledger.recordAttemptUpdate(taskId, a2, { status: 'in_progress' });
    const staleRes = ledger.recordAttemptUpdate(taskId, a1, { status: 'failed', error: 'late-timeout' });
    assert.equal(staleRes.stale, true);
    const reloaded = ledger.getTask(taskId);
    assert.equal(reloaded.status, 'in_progress');
    assert.equal(reloaded.currentAttemptId, a2);
    assert.equal(reloaded.attempts[0].error, 'late-timeout');
    assert.equal(reloaded.attempts[1].status, 'in_progress');

    // Complete #a2 -> task done
    ledger.recordAttemptUpdate(taskId, a2, { status: 'done', summary: 'OMI-HANDOFF-OK' });
    assert.equal(ledger.getTask(taskId).status, 'done');

    // Global pause blocks new submissions
    ledger.pause('maintenance');
    assert.throws(
      () => ledger.submitTask({ title: '暫停測試', prompt: '不應放行' }),
      err => err.code === 'route-refused' && err.details.blockedReasons.includes('global-paused'),
    );
    ledger.resume();
    const afterResume = ledger.submitTask({ title: '恢復後測試', prompt: '正常放行' });
    assert.equal(afterResume.task.status, 'queued');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('evaluateHandoff allows queued (not-yet-started) attempt and blocks revoked targets', () => {
  const task = {
    taskId: 'om-1',
    status: 'queued',
    kind: 'background',
    requiresPersonalContext: false,
    attempts: [{ attemptId: 'om-1#a1', status: 'queued', stopState: 'none', uncertainExternalAction: false, progressShareable: true }],
  };
  const ok = evaluateHandoff({
    task,
    currentAttempt: task.attempts[0],
    targetWorker: {
      id: 'omi', enabled: true, grantActive: true, revoked: false, personalContextAllowed: true,
      providerQuota: { status: 'unknown' }, selfBudget: { dailyTaskCap: 10 },
    },
  });
  assert.equal(ok.allowed, true);

  const revoked = evaluateHandoff({
    task,
    currentAttempt: task.attempts[0],
    targetWorker: {
      id: 'omi', enabled: true, grantActive: false, revoked: true, personalContextAllowed: true,
      providerQuota: { status: 'available' }, selfBudget: { dailyTaskCap: 10 },
    },
  });
  assert.equal(revoked.allowed, false);
  assert.ok(revoked.reasons.includes('worker-grant-revoked'));
});

test('memory allowlist rejects secret files, slices relevant sections within budget, and enforces single inference slot', async () => {
  const dir = makeTempDir('omnimuse-orch-mem-');
  try {
    const nowMd = join(dir, 'NOW.md');
    const personalMd = join(dir, 'personal-notes.md');
    const secretEnv = join(dir, 'doorbell.env');
    writeFileSync(nowMd, [
      '# OmniMuse 進度',
      '目前正在做 P1 Orchestrator。',
      '## 門鈴喚醒',
      '雙機自動門鈴 15 秒喚醒已驗證。',
      '## 停車專案',
      '南科考古館路線規劃驗證通過。',
    ].join('\n'), 'utf8');
    writeFileSync(personalMd, '# 個人備忘\n私人行程安排與聯絡資訊。', 'utf8');
    writeFileSync(secretEnv, 'OMNIMUSE_SMTP_PASS=never-read', 'utf8');

    assert.equal(isAllowedMemoryPath(secretEnv), false);
    assert.equal(isAllowedMemoryPath(join(dir, 'tunnel.auth')), false);
    assert.equal(isAllowedMemoryPath('relative/NOW.md'), false);
    assert.equal(isAllowedMemoryPath(nowMd), true);

    const sources = validateMemorySources([
      { id: 'now', project: 'OmniMuse', path: nowMd, tags: ['orchestrator'] },
      { id: 'personal', project: 'OmniMuse', path: personalMd, personalOnly: true },
      { id: 'bad', project: 'OmniMuse', path: secretEnv },
    ]);
    assert.equal(sources.length, 2);

    const secondarySlice = sliceMemory({
      project: 'OmniMuse',
      query: '門鈴喚醒 進度',
      maxChars: 500,
      includePersonal: false,
      sources,
    });
    assert.ok(secondarySlice.sliceCount >= 1);
    assert.equal(secondarySlice.slices[0].heading, '門鈴喚醒');
    assert.ok(secondarySlice.slices.every(s => s.sourceId !== 'personal'));
    assert.ok(secondarySlice.totalChars <= 500);

    const primarySlice = sliceMemory({
      project: 'OmniMuse',
      query: '私人行程',
      maxChars: 500,
      includePersonal: true,
      sources,
    });
    assert.ok(primarySlice.slices.some(s => s.sourceId === 'personal'));

    const promptBody = buildTaskPromptBody(
      { taskId: 'om-9', title: '測試', prompt: '執行確認', kind: 'background', priority: 'medium', contextSlice: secondarySlice },
      { attemptId: 'om-9#a1' },
    );
    assert.match(promptBody, /按需記憶切片（白名單）/);
    assert.match(promptBody, /門鈴喚醒/);

    // Single inference slot lock (non-blocking busy rejection)
    const lockPath = join(dir, 'qwen-slot.lock');
    let secondAttemptResult = null;
    const firstAttemptResult = await withSingleInferenceSlot(lockPath, async () => {
      secondAttemptResult = await withSingleInferenceSlot(lockPath, async () => 'should-not-run');
      return 'ok-first';
    });
    assert.equal(firstAttemptResult.acquired, true);
    assert.equal(firstAttemptResult.result, 'ok-first');
    assert.equal(secondAttemptResult.acquired, false);
    assert.equal(secondAttemptResult.reason, 'inference-slot-busy');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI executes full submit -> stop-request -> stop-confirm -> handoff -> status workflow', () => {
  const dir = makeTempDir('omnimuse-orch-cli-');
  try {
    const run = args => JSON.parse(execFileSync(process.execPath, [cliPath, ...args, '--data-dir', dir], {
      encoding: 'utf8',
    }));
    const sub = run(['submit', '--title', '背景整理', '--prompt', '彙整資料']);
    assert.equal(sub.ok, true);
    assert.equal(sub.attempt.worker, 'muse-trial');

    run(['report', sub.task.taskId, sub.attempt.attemptId, '--status', 'in_progress']);
    run(['stop-request', sub.task.taskId, sub.attempt.attemptId, '--reason', 'test-stop']);
    run(['stop-confirm', sub.task.taskId, sub.attempt.attemptId]);
    const handed = run(['handoff', sub.task.taskId, '--to', 'omi', '--reason', 'takeover']);
    assert.equal(handed.ok, true);
    assert.equal(handed.attempt.worker, 'omi');
    assert.equal(handed.attempt.sequence, 2);

    const summary = run(['status']);
    assert.equal(summary.counts.total, 1);
    assert.equal(summary.workers.omi.dailyUsed, 1);
    assert.equal(summary.workers['muse-trial'].dailyUsed, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function httpReq(port, path, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', c => { data += c; });
      res.on('end', () => resolve({ code: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (body !== null) req.end(body);
    else req.end();
  });
}

test('private proxy mounts /operator/orchestrator & /operator/api/* securely, stays 404 on public, and works even when Paperclip upstream is not ready', async t => {
  const dir = makeTempDir('omnimuse-orch-proxy-');
  const origin = 'https://phone.example.test:18545';
  const authority = 'phone.example.test:18545';
  const identity = { login: 'owner@example.test', allowedIps: ['100.64.0.2'] };
  let upstreamReady = false; // Simulate Paperclip/primary down!

  const proxies = await startProxies({
    home: dir,
    privateOrigin: origin,
    identity,
    ready: () => upstreamReady,
    publicPort: 0,
    privatePort: 0,
  });
  t.after(async () => {
    await proxies.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const privPort = proxies.privateServer.address().port;
  const pubPort = proxies.publicServer.address().port;
  const ownerGetHeaders = {
    host: authority,
    'tailscale-user-login': identity.login,
    'x-forwarded-for': '100.64.0.2',
  };
  const ownerPostHeaders = {
    ...ownerGetHeaders,
    origin,
    'content-type': 'application/json',
  };

  // 1) Public edge strictly rejects orchestrator routes with 404 no-store
  const pubUi = await httpReq(pubPort, '/operator/orchestrator', { headers: { host: 'muse.omnikit.dpdns.org' } });
  assert.equal(pubUi.code, 404);
  const pubApi = await httpReq(pubPort, '/operator/api/status', { headers: { host: 'muse.omnikit.dpdns.org' } });
  assert.equal(pubApi.code, 404);

  // 2) Private without Tailscale identity -> 403
  assert.equal((await httpReq(privPort, '/operator/orchestrator')).code, 403);
  assert.equal((await httpReq(privPort, '/operator/api/status')).code, 403);

  // 3) Private POST without Origin (CSRF check) -> 403
  const noOriginPost = await httpReq(privPort, '/operator/api/pause', {
    method: 'POST',
    headers: { ...ownerGetHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ reason: 'csrf-test' }),
  });
  assert.equal(noOriginPost.code, 403);

  // 4) Even with upstreamReady=false, owner can access /operator/orchestrator & API (decoupled entry!)
  const uiRes = await httpReq(privPort, '/operator/orchestrator', { headers: ownerGetHeaders });
  assert.equal(uiRes.code, 200);
  assert.equal(uiRes.headers['cache-control'], 'no-store');
  assert.match(uiRes.headers['content-security-policy'], /default-src 'none'/);
  const script = uiRes.body.match(/<script>([\s\S]*?)<\/script>/)[1].replace(/\r\n?/g, '\n');
  const hash = (await import('node:crypto')).createHash('sha256').update(script).digest('base64');
  assert.ok(uiRes.headers['content-security-policy'].includes("script-src 'sha256-" + hash + "'"));
  assert.match(uiRes.body, /OmniMuse Orchestrator/);

  const statusRes = await httpReq(privPort, '/operator/api/status', { headers: ownerGetHeaders });
  assert.equal(statusRes.code, 200);
  assert.equal(JSON.parse(statusRes.body).counts.total, 0);

  // 5) Submit task, test 409 handoff guard, stop-request, stop-confirm, handoff succeed
  const createRes = await httpReq(privPort, '/operator/api/tasks', {
    method: 'POST',
    headers: ownerPostHeaders,
    body: JSON.stringify({ title: '背景巡檢任務', prompt: '整理系統狀態' }),
  });
  assert.equal(createRes.code, 201);
  const created = JSON.parse(createRes.body);
  assert.equal(created.attempt.worker, 'muse-trial');

  await httpReq(privPort, `/operator/api/tasks/${created.task.taskId}/report`, {
    method: 'POST',
    headers: ownerPostHeaders,
    body: JSON.stringify({ attemptId: created.attempt.attemptId, status: 'in_progress' }),
  });

  const refused = await httpReq(privPort, `/operator/api/tasks/${created.task.taskId}/handoff`, {
    method: 'POST',
    headers: ownerPostHeaders,
    body: JSON.stringify({ to: 'omi' }),
  });
  assert.equal(refused.code, 409);

  await httpReq(privPort, `/operator/api/tasks/${created.task.taskId}/stop-request`, {
    method: 'POST',
    headers: ownerPostHeaders,
    body: JSON.stringify({ attemptId: created.attempt.attemptId }),
  });
  await httpReq(privPort, `/operator/api/tasks/${created.task.taskId}/stop-confirm`, {
    method: 'POST',
    headers: ownerPostHeaders,
    body: JSON.stringify({ attemptId: created.attempt.attemptId, confirmed: true }),
  });
  const unknown = await httpReq(privPort, `/operator/api/tasks/${created.task.taskId}/handoff`, {
    method: 'POST', headers: ownerPostHeaders, body: JSON.stringify({ to: 'omi' }),
  });
  assert.equal(unknown.code, 409);
  await httpReq(privPort, `/operator/api/tasks/${created.task.taskId}/stop-confirm`, {
    method: 'POST', headers: ownerPostHeaders,
    body: JSON.stringify({ attemptId: created.attempt.attemptId, confirmed: true, uncertainExternalAction: false, progressShareable: true }),
  });
  const okHandoff = await httpReq(privPort, `/operator/api/tasks/${created.task.taskId}/handoff`, {
    method: 'POST',
    headers: ownerPostHeaders,
    body: JSON.stringify({ to: 'omi', reason: 'operator-verified' }),
  });
  assert.equal(okHandoff.code, 200);
  assert.equal(JSON.parse(okHandoff.body).attempt.worker, 'omi');

  const syncRes = await httpReq(privPort, '/operator/api/sync', {
    method: 'POST',
    headers: ownerPostHeaders,
    body: JSON.stringify({}),
  });
  assert.equal(syncRes.code, 200);
  assert.equal(JSON.parse(syncRes.body).checked, 0);
});

test('syncPaperclipTasks reconciles remote backlog->in_progress->done with result summary and handles blocked', async () => {
  const dir = makeTempDir('omnimuse-orch-sync-');
  try {
    const ledger = new OrchestratorLedger(dir);
    const s1 = ledger.submitTask({ title: '同步任務 A', prompt: '產生結果文件' });
    const s2 = ledger.submitTask({ title: '同步任務 B', prompt: '模擬阻塞任務' });

    ledger.recordAttemptUpdate(s1.task.taskId, s1.attempt.attemptId, {
      status: 'dispatched',
      externalRef: { channel: 'paperclip', issueId: 'iss-1', identifier: 'OMT-901', status: 'backlog' },
    });
    ledger.recordAttemptUpdate(s2.task.taskId, s2.attempt.attemptId, {
      status: 'dispatched',
      externalRef: { channel: 'paperclip', issueId: 'iss-2', identifier: 'OMT-902', status: 'backlog' },
    });

    // Pass 1: iss-1 in_progress, iss-2 still backlog -> only iss-1 updated
    const r1 = await syncPaperclipTasks(ledger, {
      syncAdapter: async () => [
        { ok: true, issueId: 'iss-1', identifier: 'OMT-901', remoteStatus: 'in_progress', summary: null },
        { ok: true, issueId: 'iss-2', identifier: 'OMT-902', remoteStatus: 'backlog', summary: null },
      ],
    });
    assert.equal(r1.checked, 2);
    assert.equal(r1.updated, 1);
    assert.equal(ledger.getTask(s1.task.taskId).status, 'in_progress');
    assert.equal(ledger.getTask(s2.task.taskId).status, 'dispatched');

    // Pass 2: iss-1 done with summary, iss-2 blocked
    const r2 = await syncPaperclipTasks(ledger, {
      syncAdapter: async () => [
        { ok: true, issueId: 'iss-1', identifier: 'OMT-901', remoteStatus: 'done', resultDocumentId: 'doc-1', summary: 'SYNC-RESULT-OK' },
        { ok: true, issueId: 'iss-2', identifier: 'OMT-902', remoteStatus: 'blocked', summary: null },
      ],
    });
    assert.equal(r2.checked, 2);
    assert.equal(r2.updated, 2);
    const t1 = ledger.getTask(s1.task.taskId);
    const t2 = ledger.getTask(s2.task.taskId);
    assert.equal(t1.status, 'done');
    assert.equal(t1.attempts[0].summary, 'SYNC-RESULT-OK');
    assert.equal(t1.attempts[0].externalRef.resultDocumentId, 'doc-1');
    assert.equal(t2.status, 'blocked');
    assert.equal(t2.attempts[0].error, 'paperclip-blocked');

    // Pass 3: already-done t1 is skipped on subsequent sync
    assert.equal(mapPaperclipStatusToAttemptPatch({ ok: false }, t1.attempts[0]), null);
    const r3 = await syncPaperclipTasks(ledger, {
      syncAdapter: async items => {
        assert.equal(items.length, 1);
        assert.equal(items[0].issueId, 'iss-2');
        return [{ ok: true, issueId: 'iss-2', identifier: 'OMT-902', remoteStatus: 'blocked', summary: null }];
      },
    });
    assert.equal(r3.checked, 1);
    assert.equal(r3.updated, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
