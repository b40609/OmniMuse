import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { versionOf } from './library.mjs';
import { canAutoAssign } from './native/team.mjs';
import { startStandaloneServer } from './native/server.mjs';
import { startProxies } from '../07-paperclip/service/proxy.mjs';

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function reqJson(port, method, path, { host, headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== null ? JSON.stringify(body) : null;
    const reqHeaders = {
      ...(host ? { host } : {}),
      ...(payload !== null ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}),
      ...headers,
    };
    const req = http.request({ hostname: '127.0.0.1', port, method, path, headers: reqHeaders }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

function extractCookie(setCookieHeader) {
  const first = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  return first ? first.split(';')[0] : '';
}

async function completeNativePairing({ publicPort, publicHost, publicOrigin, setupInstruction, bindingId }) {
  const ticketMatch = /pairing_ticket=([A-Za-z0-9_-]+)/.exec(setupInstruction);
  assert.ok(ticketMatch, 'setupInstruction must contain pairing_ticket');
  const ticket = ticketMatch[1];

  const reg = await reqJson(publicPort, 'POST', '/api/omnimuse/v1/oauth/register', {
    host: publicHost,
    body: {
      client_name: 'test-muse-client',
      redirect_uris: ['https://muse.meta.example/cb'],
      token_endpoint_auth_method: 'none',
    },
  });
  assert.equal(reg.status, 201);
  const clientId = reg.json.client_id;

  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const authUrl = `/api/omnimuse/v1/oauth/authorize?client_id=${encodeURIComponent(clientId)}` +
    `&redirect_uri=${encodeURIComponent('https://muse.meta.example/cb')}` +
    `&response_type=code&code_challenge=${challenge}&code_challenge_method=S256` +
    `&scope=${encodeURIComponent('omnimuse:worker offline_access')}` +
    `&resource=${encodeURIComponent(publicOrigin + '/api/omnimuse/v1')}` +
    `&pairing_ticket=${encodeURIComponent(ticket)}`;
  const authRes = await reqJson(publicPort, 'GET', authUrl, { host: publicHost });
  assert.equal(authRes.status, 303);
  const code = new URL(authRes.headers.location).searchParams.get('code');

  const tokRes = await reqJson(publicPort, 'POST', '/api/omnimuse/v1/oauth/token', {
    host: publicHost,
    body: {
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      redirect_uri: 'https://muse.meta.example/cb',
      code_verifier: verifier,
    },
  });
  assert.equal(tokRes.status, 200);
  const accessToken = tokRes.json.access_token;

  const poll1 = await reqJson(publicPort, 'POST', '/api/omnimuse/v1/poll', {
    host: publicHost,
    headers: { authorization: `Bearer ${accessToken}` },
    body: { bindingId },
  });
  assert.equal(poll1.status, 200);
  assert.ok(poll1.json.challenge?.nonce);

  const confirm = await reqJson(publicPort, 'POST', '/api/omnimuse/v1/commands', {
    host: publicHost,
    headers: { authorization: `Bearer ${accessToken}` },
    body: {
      bindingId,
      commandKey: `chk-${bindingId}`,
      command: 'challenge.confirm',
      nonce: poll1.json.challenge.nonce,
    },
  });
  assert.equal(confirm.status, 200);
  assert.equal(confirm.json.status, 'ready');
  return { accessToken, clientId };
}

async function teamFixture(t,sourceReaders={},options={}) {
  const dir = makeTempDir('omnimuse-team-');
  const publicHost = 'muse.example.test';
  const publicOrigin = 'https://' + publicHost;
  const srv = await startStandaloneServer({ dataDir: dir, publicOrigin, publicHost, privatePort: 0, publicPort: 0, sourceReaders, ...options });
  t.after(async () => { await srv.close(); rmSync(dir, { recursive: true, force: true }); });
  return fixtureClients(srv, publicHost, publicOrigin);
}

function fixtureClients(srv, publicHost, publicOrigin) {
  const owner = (path, body) => reqJson(srv.privatePort, body ? 'POST' : 'GET', '/operator/api/' + path, { body });
  let seq = 0;
  async function pair(body) {
    const res = await owner(body.workerId ? 'native/pair' : 'native/add', body);
    assert.equal(res.status, 201);
    const { setupInstruction, binding } = res.json;
    const { bindingId, workerId } = binding;
    const auth = await completeNativePairing({ publicPort: srv.publicPort, publicHost, publicOrigin, setupInstruction, bindingId });
    if (workerId !== srv.handler.nativeStore.primaryWorker() && body.automatic !== false) {
      assert.equal((await owner('native/automatic', {workerId,bindingId,enabled:true})).status,200);
    }
    const post = (path, payload) => reqJson(srv.publicPort, 'POST', '/api/omnimuse/v1/' + path, {
      host: publicHost, headers: { authorization: 'Bearer ' + auth.accessToken }, body: { bindingId, ...payload },
    });
    return { bindingId, workerId, poll: async () => (await post('poll', {})).json, pollResponse: () => post('poll', {}),
      cmd: (command, payload = {}, commandKey = 'k' + ++seq) => post('commands', { command, commandKey, ...payload }) };
  }
  return { owner, pair, srv, publicHost };
}

test('team.brief reads only current primary work, never polls, claims or caches decisions', async t => {
  const { owner, pair, srv } = await teamFixture(t);
  const omi = await pair({workerId:'omi'});
  const helper = await pair({workerId:'muse-trial'});
  const brief = (view='active', query='') => omi.cmd('team.brief', {view,query}, 'same-read');
  assert.equal((await brief()).status,403);
  await owner('native/team',{bindingId:omi.bindingId,enabled:true});
  await omi.cmd('team.connect');
  assert.equal((await helper.cmd('team.brief')).status,403);
  assert.equal((await brief('unknown')).status,400);
  const {task,attempt} = (await owner('tasks',{title:'臺北報價',prompt:'私人原文不得出現在摘要',requestedTarget:'omi',kind:'background'})).json;
  const ids = {taskId:task.taskId,attemptId:attempt.attemptId};
  const queued = (await brief()).json;
  assert.equal(queued.total,0);
  assert.equal(queued.queuedCount,1);
  assert.equal(queued.queueOfferPreparedAt,undefined);
  assert.equal((await brief('active','不存在')).json.queuedCount,1);
  assert.doesNotMatch(JSON.stringify(queued),/報價|私人原文/);
  const poll = await omi.poll();
  assert.equal(poll.queuedTasks[0].taskId,task.taskId);
  assert.equal(poll.nextAction,'task.claim');
  assert.equal(srv.handler.nativeStore.getBinding(omi.bindingId).lastPollQueuedCount,1);
  const offered=(await brief()).json;
  assert.equal(offered.queuedCount,1);
  const publicBinding=srv.handler.nativeStore.getBinding(omi.bindingId);
  assert.equal(publicBinding.lastOfferedAttemptId,undefined);
  assert.equal(offered.queueOfferPreparedAt,publicBinding.lastPollAt);
  assert.ok(!JSON.stringify(offered).includes(attempt.attemptId));
  assert.equal((await brief('pending')).json.queueOfferPreparedAt,undefined);
  assert.equal((await omi.cmd('task.claim',ids)).status,200);
  assert.equal((await brief()).json.queuedCount,0);
  assert.equal((await brief('active','台北')).json.total,1);
  assert.equal((await brief('pending')).json.total,0);
  assert.equal((await omi.cmd('task.ask',{...ids,requestId:'q',question:'要含稅嗎？',options:['含稅','未稅']})).status,200);
  const {ledger,nativeStore}=srv.handler;
  const before=JSON.stringify([ledger.load(),nativeStore.load()]);
  const pending=(await brief('pending')).json;
  assert.equal(pending.total,1);
  assert.equal(pending.items[0].question,'要含稅嗎？');
  assert.deepEqual(pending.items[0].options,['含稅','未稅']);
  assert.doesNotMatch(JSON.stringify(pending),/私人原文/);
  assert.equal((await brief('active','不存在')).json.total,0);
  assert.equal(JSON.stringify([ledger.load(),nativeStore.load()])===before,true);
  assert.equal((await owner('tasks/'+task.taskId+'/answer',{requestId:'q',answer:'含稅'})).status,200);
  assert.equal((await brief('pending')).json.total,0);
  const saved=ledger.load();
  const row=saved.tasks.find(t=>t.taskId===task.taskId);
  const state=structuredClone(saved);
  for (const patch of [{ownerMemberId:'other'},{grantId:'borrowed'},{roomId:'room'},{redacted:true},{teamRoot:'child'}]) {
    state.tasks.push({...structuredClone(row),taskId:'hidden-'+state.tasks.length,title:'隔離資料',...patch});
  }
  const stale=structuredClone(row);
  stale.taskId='old-binding';
  stale.title='隔離資料';
  stale.attempts.at(-1).externalRef.generation++;
  state.tasks.push(stale);
  ledger.save(state);
  assert.equal((await brief('active','隔離資料')).json.total,0);
  state.paused.active=true;
  ledger.save(state);
  assert.equal((await brief()).status,409);
  ledger.save(saved);
  const chat=await omi.cmd('team.start',{goal:'比較兩家年費',steps:[]});
  assert.equal(chat.status,200);
  assert.equal((await brief('active','年費')).json.total,1);
  await owner('native/team',{bindingId:omi.bindingId,enabled:false});
  assert.equal((await brief()).status,403);
});

test('a beacon alone cannot clear an overdue queue, and only the current attempt counts', () => {
  const now = Date.now();
  const ago = ms => new Date(now - ms).toISOString();
  const binding = { workerId: 'helper', ownerMemberId: 'owner', status: 'ready',
    backgroundReplyVerified: true, lastSignalAt: ago(0), lastPollAt: ago(301000) };
  const attempt = { attemptId: 'new', worker: 'helper', createdAt: ago(300000), stopState: 'none' };
  const task = { currentAttemptId: 'new', status: 'queued', attempts: [attempt] };
  const eligible = () => canAutoAssign(binding, 'owner', { tasks: [task] }, now);
  assert.equal(eligible(), false);
  // A detector heartbeat must not make an hour-old unanswered poll look current.
  attempt.createdAt = ago(4_200_000);
  binding.lastPollAt = ago(3_600_000);
  assert.equal(eligible(), false);
  binding.lastPollAt = ago(300_000);
  assert.equal(eligible(), false);
  binding.lastPollAt = ago(1000);
  assert.equal(eligible(), true);
  binding.lastPollAt = null;
  task.currentAttemptId = 'next';
  task.attempts.push({ ...attempt, attemptId: 'next', createdAt: ago(100) });
  assert.equal(eligible(), true);
  binding.lastSignalAt = ago(300000);
  assert.equal(eligible(), false);
});

test('silent helper is not auto-assigned, fresh poll restores it and pinned work is never silently rerouted', async t => {
  const { owner, pair, srv } = await teamFixture(t);
  const omi = await pair({ workerId: 'omi' });
  const helper = await pair({ workerId: 'muse-trial' });
  const other = await pair({ workerLabel: '可用助手' });
  await owner('native/team', { bindingId: omi.bindingId, enabled: true });
  await omi.cmd('team.connect');
  const now = new Date(Date.now() - 86400000).toISOString();
  srv.handler.nativeStore.mutate(s => { s.bindings[helper.bindingId].lastSignalAt = now; });
  assert.deepEqual((await owner('status')).json.teamHelperIds, [other.workerId]);
  const available = (await omi.cmd('team.brief', {view:'available'})).json;
  assert.equal(available.total, 1);
  assert.equal(available.items[0].name, '可用助手');
  assert.equal(available.items[0].active, 0);
  assert.ok(!('bindingId' in available.items[0]));
  assert.deepEqual((await omi.poll()).team.roster.map(w => w.id), [other.workerId]);
  const step = { prompt: '找出費用', criterion: '列出費用' };
  const pinned = await omi.cmd('team.start', { goal: '費用', steps: [{ ...step, workerId: helper.workerId }] });
  assert.equal(pinned.json.error, 'worker-unavailable');
  assert.equal((await owner('tasks', { teamMode: 'project', title: '核對', prompt: '費用' })).status, 409);
  assert.equal((await owner('status')).json.counts.total, 0);
  const plan = await omi.cmd('team.start', { goal: '費用', steps: [step] });
  assert.equal(plan.json.steps[0].workerId, other.workerId);
  const automatic = { title: '摘要', prompt: '摘要', kind: 'background', live: true, requireReady: true };
  assert.equal((await owner('route', automatic)).json.decision.target, 'omi');
  assert.equal((await owner('tasks', automatic)).json.attempt.worker, 'omi');
  assert.deepEqual((await helper.poll()).queuedTasks, []);
  assert.ok((await owner('status')).json.teamHelperIds.includes(helper.workerId));
  assert.equal((await owner('route', automatic)).json.decision.target, helper.workerId);
});

test('legacy owner Omi can connect, plan, receive child signals and review without rewriting identity', async t => {
  const { owner, pair, srv, publicHost } = await teamFixture(t);
  const omi = await pair({ workerId: 'omi' });
  const helper = await pair({ workerId: 'muse-trial' });
  const store = srv.handler.nativeStore;
  const change = fn => store.mutate(s => fn(s.bindings[omi.bindingId]));
  change(b => { delete b.ownerMemberId; });
  assert.equal((await omi.cmd('team.connect')).status, 403);
  assert.equal((await owner('native/team', { bindingId: omi.bindingId, enabled: true })).status, 200);
  for (const invalid of ['other', '', null]) {
    change(b => { b.ownerMemberId = invalid; });
    assert.equal((await omi.cmd('team.connect')).status, 403);
    assert.ok(!(await omi.poll()).team);
  }
  change(b => { delete b.ownerMemberId; });
  assert.equal((await omi.cmd('team.connect')).status, 200);
  assert.deepEqual((await omi.poll()).team.roster.map(w => w.id), ['muse-trial']);
  const { task, attempt } = (await owner('tasks', { title: '核對', prompt: '比價', teamMode: 'smart' })).json;
  const ids = { taskId: task.taskId, attemptId: attempt.attemptId };
  assert.equal((await omi.cmd('task.claim', ids)).status, 200);
  const plan = await omi.cmd('team.plan', { ...ids, steps: [{ prompt: '查月費', criterion: '列出費用' }] });
  assert.equal(plan.status, 200);
  const { taskId, attemptId } = (await helper.poll()).queuedTasks[0];
  await helper.cmd('task.claim', { taskId, attemptId });
  const summary = '每月 730 元';
  await helper.cmd('task.complete', { taskId, attemptId, summary });
  const wake = await reqJson(srv.publicPort, 'GET', '/api/omnimuse/v1/signal', {
    host: publicHost, headers: { 'x-omnimuse-binding': omi.bindingId },
  });
  assert.ok(wake.json.signal?.reference);
  assert.equal((await omi.cmd('task.complete', { ...ids, summary, evidence: [{ attemptId, quote: summary }] })).status, 200);
  assert.equal(Object.hasOwn(store.load().bindings[omi.bindingId], 'ownerMemberId'), false);
  await owner('native/team', { bindingId: omi.bindingId, enabled: false });
  assert.equal((await omi.cmd('team.connect')).status, 403);
  change(b => { b.status = 'revoked'; });
  assert.equal((await omi.cmd('team.connect')).status, 401);
});

test('resume restores the brief only to the original claim without memory or answers from other attempts', async t => {
  const { owner, pair, srv } = await teamFixture(t);
  const worker = await pair({ workerId: 'omi' });
  const prompt = '成人票價 310 元，滿千折 80 元';
  const { task, attempt } = (await owner('tasks', { title: '試算', requestedTarget: 'omi', prompt })).json;
  const ids = { taskId: task.taskId, attemptId: attempt.attemptId };
  await worker.cmd('task.claim', ids);
  const requestId = 'how-many';
  await worker.cmd('task.ask', { ...ids, question: '幾人？', requestId });
  await owner('tasks/' + task.taskId + '/answer', { requestId, answer: '2 位' });
  const { ledger } = srv.handler;
  const state = ledger.load();
  const entry = state.tasks[0];
  entry.contextSlice = { slices: [{ text: '私人備註' }] };
  entry.answeredQuestions.unshift({ attemptId: 'old', answer: '其他人的回答' });
  ledger.save(state);
  const resume = async () => (await worker.poll()).resumedTasks;
  const jobs = await resume();
  assert.equal(jobs.length, 1);
  assert.ok(jobs[0].promptBody.includes(prompt));
  assert.equal(jobs[0].answeredQuestions[0].answer, '2 位');
  assert.doesNotMatch(JSON.stringify(jobs), /私人備註|其他人的回答/);
  await owner('pause', { reason: 'pause' });
  assert.deepEqual(await resume(), []);
  await owner('resume', {});
  for (const patch of [{ generation: 999 }, { bindingId: 'another' }]) {
    const altered = structuredClone(state);
    Object.assign(altered.tasks[0].attempts[0].externalRef, patch);
    ledger.save(altered);
    assert.deepEqual(await resume(), []);
  }
  entry.grantId = 'expired';
  ledger.save(state);
  assert.deepEqual(await resume(), []);
});

test('team.answer consumes root answers only after last waiting child, retains job history and clarifies mustInclude 409', async t => {
  const { owner, pair, srv, publicHost } = await teamFixture(t);
  const omi = await pair({ workerId: 'omi' });
  const a = await pair({ workerId: 'muse-trial' });
  const b = await pair({ workerLabel: '小乙' });
  await owner('native/team', { bindingId: omi.bindingId, enabled: true });
  assert.equal((await omi.cmd('team.connect')).status, 200);
  const signal = async () => (await reqJson(srv.publicPort, 'GET', '/api/omnimuse/v1/signal', {
    host: publicHost, headers: { 'x-omnimuse-binding': omi.bindingId },
  })).json.signal;
  assert.match((await omi.poll()).team.workflow, /mustInclude.*待查/);

  const { task, attempt } = (await owner('tasks', { title: '分工', prompt: '雙子項', teamMode: 'smart' })).json;
  const root = { taskId: task.taskId, attemptId: attempt.attemptId };
  assert.equal((await omi.cmd('task.claim', root)).status, 200);
  assert.equal((await omi.cmd('team.plan', { ...root, steps: [
    { workerId: a.workerId, prompt: '算甲', criterion: '交甲', mustInclude: ['總額'] },
    { workerId: b.workerId, prompt: '算乙', criterion: '交乙' },
  ] })).status, 200);
  const claim = async w => {
    const job = (await w.poll()).queuedTasks[0];
    const ids = { taskId: job.taskId, attemptId: job.attemptId };
    assert.equal((await w.cmd('task.claim', ids)).status, 200);
    return ids;
  };
  const x = await claim(a);
  const y = await claim(b);
  assert.equal((await a.cmd('task.ask', { ...x, requestId: 'qa', question: '甲人數？' })).status, 200);
  assert.equal((await b.cmd('task.ask', { ...y, requestId: 'qb', question: '乙人數？' })).status, 200);
  const pendingBrief = await omi.cmd('team.brief', {view:'pending'});
  assert.deepEqual(pendingBrief.json.items[0].steps, {total:2,done:0,waiting:2});
  assert.doesNotMatch(JSON.stringify(pendingBrief.json), /甲人數|乙人數/);
  assert.equal((await omi.cmd('task.ask', { ...root, requestId: 'qr1', question: '甲乙人數？' })).status, 200);
  assert.equal((await owner('tasks/' + task.taskId + '/answer', { requestId: 'qr1', answer: '甲3乙2，附精簡摘要' })).status, 200);
  const state = srv.handler.ledger.load();
  state.tasks.find(item => item.taskId === task.taskId).answeredQuestions.unshift({ attemptId: 'old', requestId: 'qold', question: '舊', answer: '舊答案', answeredAt: '2026-01-01T00:00:00Z' });
  srv.handler.ledger.save(state);

  // Answering the first of two waiting children keeps root answer unconsumed.
  assert.equal((await omi.cmd('team.answer', { ...root, childTaskId: x.taskId, childAttemptId: x.attemptId, requestId: 'qa', answer: '3' })).status, 200);
  assert.ok(await signal());
  assert.equal((await omi.poll()).resumedTasks.length, 1);

  // Answering the last waiting child consumes root answer, quiets signal, and keeps current-attempt history in team.jobs[].answers.
  assert.equal((await omi.cmd('team.answer', { ...root, childTaskId: y.taskId, childAttemptId: y.attemptId, requestId: 'qb', answer: '2' })).status, 200);
  assert.equal(await signal(), null);
  const inbox = await omi.poll();
  assert.deepEqual(inbox.resumedTasks, []);
  const answers = inbox.team.jobs[0].answers;
  assert.equal(answers.length, 1);
  assert.equal(answers[0].answer, '甲3乙2，附精簡摘要');
  assert.equal(Object.hasOwn(answers[0], 'consumedAt'), false);
  assert.doesNotMatch(JSON.stringify(answers), /舊答案/);
  assert.doesNotMatch(JSON.stringify(await a.poll()), /附精簡摘要|舊答案/);

  // Placeholder on mustInclude still fails with 409 and explains why.
  const rejected = await a.cmd('task.complete', { ...x, summary: '總額：待查' });
  assert.equal(rejected.status, 409);
  assert.equal(rejected.json.error, 'missing-required-fields');
  assert.deepEqual(rejected.json.missing, ['總額']);
  assert.match(rejected.json.message, /mustInclude.*待查/);

  // A subsequent root question on the same attempt still triggers a fresh resume signal.
  assert.equal((await omi.cmd('task.ask', { ...root, requestId: 'qr2', question: '要列稅嗎？' })).status, 200);
  assert.equal((await owner('tasks/' + task.taskId + '/answer', { requestId: 'qr2', answer: '不用' })).status, 200);
  assert.ok(await signal());
  assert.equal((await omi.poll()).resumedTasks[0].answeredQuestions[0].answer, '不用');
});

async function nativeQueueFixture(t) {
  const { owner, pair, srv, publicHost } = await teamFixture(t);
  const worker = await pair({ workerId: 'omi' });
  const signal = async () => (await reqJson(srv.publicPort, 'GET', '/api/omnimuse/v1/signal', {
    host: publicHost, headers: { 'x-omnimuse-binding': worker.bindingId },
  })).json.signal?.reference;
  const submit = async prompt => {
    const { json: { task, attempt } } = await owner('tasks', { title: '合成', requestedTarget: 'omi', prompt });
    return { taskId: task.taskId, attemptId: attempt.attemptId };
  };
  return { owner, worker, srv, signal, submit };
}

test('a long-waiting queue successor keeps receiving reminders until claim', async t => {
  const { worker, srv, signal, submit } = await nativeQueueFixture(t);
  const first = await submit('first');
  const second = await submit('second');
  const {ledger,nativeStore} = srv.handler;
  const state = ledger.load();
  for (const task of state.tasks) task.attempts[0].createdAt = new Date(Date.now()-3600000).toISOString();
  ledger.save(state);
  // Upgrade with a previously observed head must preserve the detector reference.
  nativeStore.mutate(s => { s.bindings[worker.bindingId].lastSignalAt = new Date().toISOString(); });
  const legacy = await signal();
  const binding = nativeStore.getBinding(worker.bindingId);
  assert.equal(binding.queueWake,undefined);
  const oldInput = [worker.bindingId,binding.generation,state.paused.updatedAt || '',
    'queued',first.taskId,first.attemptId,2].join(':');
  assert.equal(legacy,'sha256:'+createHash('sha256').update(oldInput).digest('hex'));
  assert.equal(await signal(),legacy);
  assert.equal((await worker.cmd('task.claim',first)).status,200);
  assert.equal((await worker.cmd('task.complete',{...first,summary:'ok'})).status,200);
  const fresh = await signal();
  assert.ok(fresh);
  assert.notEqual(fresh,legacy);
  const agedSignal = async age => {
    nativeStore.mutate(s => {
      const wake = s.bindings[worker.bindingId].queueWake;
      assert.equal(wake.attemptId,second.attemptId);
      wake.since = new Date(Date.now()-age).toISOString();
    });
    return signal();
  };
  assert.equal(await agedSignal(60000),fresh);
  const retry = await agedSignal(120000);
  assert.notEqual(retry,fresh);
  const last = await agedSignal(300000);
  assert.notEqual(last,retry);
  assert.notEqual(await agedSignal(86400000),last);
  assert.equal((await worker.poll()).queuedTasks[0].attemptId,second.attemptId);
  assert.equal((await worker.cmd('task.claim',second)).status,200);
  assert.equal(await signal(),undefined);
});

test('quiet heads yield, survive restart, and resume reminders when fresh work drains',async t=>{
  const {worker,srv,signal,submit}=await nativeQueueFixture(t);
  const first=await submit('first');
  await signal();
  assert.equal((await worker.poll()).claimRequest.attemptId,first.attemptId);
  const age=()=>srv.handler.nativeStore.mutate(s=>{
    s.bindings[worker.bindingId].queueWake.since=new Date(Date.now()-48*3600_000).toISOString();
  });
  age();
  const last=await signal();
  assert.ok(last);
  assert.equal(await signal(),last);
  const second=await submit('second');
  assert.notEqual(await signal(),last);
  assert.equal((await worker.poll()).claimRequest.attemptId,second.attemptId);
  const third=await submit('third');
  age();
  assert.ok(await signal());
  const dataDir=srv.handler.ledger.dataDir;
  const publicHost='muse.example.test';
  await srv.close();
  const reboot=await startStandaloneServer({dataDir,publicHost,publicOrigin:'https://'+publicHost,privatePort:0,publicPort:0});
  Object.assign(srv,reboot);
  assert.equal((await worker.poll()).claimRequest.attemptId,third.attemptId);
  assert.equal((await worker.cmd('task.claim',second)).status,409);
  assert.equal((await worker.cmd('task.claim',third)).status,200);
  assert.deepEqual((await worker.poll()).queuedTasks,[]);
  await worker.cmd('task.complete',{...third,summary:'ok'});
  const resumed=await signal();
  assert.ok(resumed);
  assert.equal(await signal(),resumed);
  assert.equal((await worker.poll()).claimRequest.attemptId,first.attemptId);
  const fresh=await submit('fresh');
  age(); await signal();
  assert.equal((await worker.poll()).claimRequest.attemptId,second.attemptId);
  age(); await signal();
  assert.equal((await worker.poll()).claimRequest.attemptId,fresh.attemptId);
});

test('native queue serializes claims, gives fresh poll hints and respects pause, stop and replay', async t => {
  const { owner, worker, srv, signal, submit } = await nativeQueueFixture(t);
  const first = await submit('年費預付，幫我查參訪預約規定');
  const before = await signal();
  assert.ok(before);
  const second = await submit('翻譯「年費預付」');
  assert.equal(await signal(), before);
  const {queuedTasks:queued,claimRequest} = await worker.poll();
  assert.deepEqual(claimRequest,{command:'task.claim',taskId:first.taskId,
    attemptId:first.attemptId,commandKey:'claim:'+first.attemptId});
  assert.equal(queued.length, 1);
  assert.match(queued[0].promptBody, /操作限制.*完整計費期/);
  for (const command of ['task.ask', 'task.progress', 'task.complete']) {
    assert.equal((await worker.cmd(command, second)).json.error, 'active-claim-required');
  }
  const agedSignal = async age => {
    srv.handler.nativeStore.mutate(s => {
      s.bindings[worker.bindingId].queueWake.since = new Date(Date.now() - age).toISOString();
    });
    return signal();
  };
  const retry = await agedSignal(120_000);
  assert.notEqual(retry, before);
  const finalRetry = await agedSignal(300_000);
  assert.notEqual(finalRetry, retry);
  assert.equal(await agedSignal(350_000), finalRetry);
  assert.equal((await worker.cmd('task.claim', second)).status, 409);
  assert.deepEqual(srv.handler.ledger.readEvents().filter(e=>e.type==='native-transport' && ['poll','claim'].includes(e.operation))
    .slice(-2).map(e=>[e.taskId,e.route]),[[first.taskId,'queue'],[second.taskId,'queue']]);
  assert.deepEqual(srv.handler.ledger.readEvents().filter(e=>e.type==='native-transport' && ['poll','claim'].includes(e.operation))
    .slice(-2).map(e=>[e.operation,e.status,e.finished]),[['poll',200,true],['claim',409,true]]);
  await owner('pause', { reason: 'hold' });
  assert.equal(await signal(), undefined);
  assert.equal((await worker.cmd('task.claim', first)).status, 409);
  await owner('resume', {});
  assert.notEqual(await signal(), finalRetry);
  const claim = await worker.cmd('task.claim', first);
  assert.equal(claim.json.promptBody, queued[0].promptBody);
  assert.equal(await signal(), undefined);
  assert.deepEqual((await worker.poll()).queuedTasks, []);
  assert.equal((await worker.cmd('task.claim', second)).status, 409);
  const complete = () => worker.cmd('task.complete', { ...first, summary: '待查' }, 'finish-one');
  const done = (await complete()).json;
  assert.equal(done.nextAction, 'poll');
  assert.ok(!JSON.stringify(done).includes(second.taskId));
  const replay = (await complete()).json;
  assert.ok(replay.replayed);
  assert.equal(replay.nextAction, undefined);
  assert.ok(await signal());
  assert.doesNotMatch((await worker.poll()).queuedTasks[0].promptBody, /核對原則/);
  await worker.cmd('task.claim', second);
  const third = await submit('票價表');
  srv.handler.ledger.requestStop(third.taskId, third.attemptId);
  const last = await worker.cmd('task.complete', { ...second, summary: '翻譯' });
  assert.equal(last.json.nextAction, undefined);
  assert.equal((await worker.poll()).stopRequests.length, 1);
  assert.equal((await worker.cmd('task.claim', third)).status, 409);
});

test('Omi selects an eligible specialist, reuses reviewed work and reserves a named reviewer', async t => {
  const { owner, pair } = await teamFixture(t);
  const omi = await pair({ workerId: 'omi' });
  await owner('native/team', { bindingId: omi.bindingId, enabled: true });
  await omi.cmd('team.connect');
  const advise = async goal => (await omi.cmd('team.prepare', { goal })).json.planning.action;
  assert.equal(await advise('請獨立核對月費'), 'wait');
  const a = await pair({ workerId: 'muse-trial' });
  const b = await pair({ workerLabel: '新助手' });
  const [general, expert] = [a, b].sort((x, y) => x.workerId.localeCompare(y.workerId));
  const update = patch => owner('workers/' + expert.workerId + '/quota', patch);
  await update({ specialty: '比較價格' });
  assert.equal(await advise('整理這段摘要'), 'solo');
  assert.equal(await advise('你自己處理，找出風險'), 'solo');
  assert.equal(await advise('分別查兩個方案年費'), 'delegate');
  assert.equal(await advise('請獨立核對月費'), 'suggest-project');
  assert.equal((await owner('status')).json.counts.total, 0);
  const goal = '比較月費，找出風險';
  const step = { prompt: '查甲的月費', criterion: '列出金額' };
  const start = async (steps, extra = {}) => (await omi.cmd('team.start', { goal, steps, ...extra })).json;
  const root = await start([step]);
  assert.equal(root.steps[0].workerId, expert.workerId);
  assert.match(root.steps[0].reason, /專長符合/);
  const inbox = await expert.poll();
  assert.doesNotMatch(JSON.stringify(inbox), /專長符合|首次交件|planning/);
  const { taskId, attemptId } = inbox.queuedTasks[0];
  await expert.cmd('task.claim', { taskId, attemptId });
  const summary = '甲每月收費 520 元';
  await expert.cmd('task.complete', { taskId, attemptId, summary });
  assert.equal((await omi.cmd('task.complete', { taskId: root.taskId, attemptId: root.attemptId,
    summary, evidence: [{ attemptId, quote: summary }] })).json.status, 'done');
  await update({ specialty: '' });
  const another = await start([step]);
  assert.equal(another.steps[0].workerId, expert.workerId);
  assert.match(another.steps[0].reason, /首次交件獲採用 1\/1/);
  assert.doesNotMatch(another.steps[0].reason, /專長符合|520/);
  const busy = await start([step]);
  assert.equal(busy.steps[0].workerId, general.workerId);
  const verified = await start([step, { ...step, workerId: expert.workerId }], { mode: 'project', check: '甲的月費' });
  assert.deepEqual(verified.steps.map(s => s.workerId), [general.workerId, expert.workerId]);
  await update({ status: 'exhausted' });
  assert.equal((await start([{ ...step, workerId: expert.workerId }])).error, 'worker-unavailable');
  assert.equal((await start([step])).steps[0].workerId, general.workerId);
});

test('Omi receives private requirements, corrects a rejected hand-in and can report a gap', async t => {
  const { owner, pair } = await teamFixture(t);
  const omi = await pair({ workerId: 'omi' });
  const helper = await pair({ workerLabel: '阿福' });
  assert.equal((await owner('native/team', { bindingId: omi.bindingId, enabled: true })).status, 200);
  assert.equal((await omi.cmd('team.connect')).status, 200);
  const goal = '替三人安排週五下午三點行程，必須包含雨備。';
  const expected = [{ kind: 'people', text: '三人' }, { kind: 'time', text: '週五下午三點' },
    { kind: 'condition', text: '雨備' }];
  assert.deepEqual((await omi.cmd('team.prepare', { goal })).json.requirements, expected);
  const start = await omi.cmd('team.start', { goal, steps: [{ prompt: '找室內景點', criterion: '可行地點' }] });
  assert.deepEqual(start.json.requirements, expected);
  const { taskId, attemptId } = start.json;
  const poll = await helper.poll();
  assert.doesNotMatch(JSON.stringify(poll), /三人|週五|requirements/);
  const job = poll.queuedTasks[0];
  const ids = { taskId: job.taskId, attemptId: job.attemptId };
  const claim = await helper.cmd('task.claim', ids);
  assert.equal(claim.status, 200);
  assert.ok(!claim.json.requirements);
  assert.equal((await helper.cmd('task.complete', { ...ids, summary: '參觀美術館' })).status, 200);
  const progress = await omi.cmd('team.brief', {query:'行程'});
  assert.deepEqual(progress.json.items[0].steps, {total:1, done:1, waiting:0});
  assert.equal(progress.json.items[0].status, 'in_progress');
  const complete = summary => omi.cmd('task.complete', { taskId, attemptId, summary, requirements: [],
    evidence: [{ attemptId: ids.attemptId, quote: '參觀美術館' }] }, 'finish');
  const rejected = await complete('每週五下午三點，兩人參觀美術館。');
  assert.equal(rejected.status, 409);
  assert.equal(rejected.json.error, 'requirements-not-met');
  assert.match(rejected.json.message, /三人.*週五下午三點.*雨備/);
  const pending = (await omi.poll()).team.jobs[0];
  assert.equal(pending.status, 'in_progress');
  assert.deepEqual(pending.requirements, expected);
  const checklist = async () => (await owner('tasks')).json.tasks.find(t => t.taskId === taskId).team.requirements;
  assert.deepEqual(await checklist(), expected.map(item => ({ ...item, met: null })));
  const corrected = '週五 15:00，3 位去公園，雨備改參觀美術館。';
  assert.equal((await complete(corrected)).json.status, 'done');
  assert.equal((await omi.cmd('team.brief', {query:'行程'})).json.total, 0);
  assert.deepEqual(await checklist(), expected.map(item => ({ ...item, met: true })));
  assert.equal((await complete(corrected)).json.replayed, true);
  assert.equal((await omi.poll()).team.recent[0].summary, corrected);

  const revision = await owner('tasks/' + taskId + '/revise', { feedback: '人數改為四人' });
  assert.equal(revision.status, 200);
  const revisedIds = { taskId, attemptId: revision.json.attempt.attemptId };
  const revised = await omi.cmd('task.claim', revisedIds);
  assert.deepEqual(revised.json.requirements.map(item => item.text).sort(), ['四人', '週五下午三點', '雨備'].sort());
  const resubmit = summary => omi.cmd('task.complete', { ...revisedIds, summary,
    evidence: [{ attemptId: ids.attemptId, quote: '參觀美術館' }] });
  assert.equal((await resubmit(corrected)).json.error, 'requirements-not-met');
  assert.equal((await resubmit(corrected.replace('3 位', '4 位'))).json.status, 'done');

  const web = await owner('tasks', { title: '整理', prompt: '整理今天兩筆訂單', teamMode: 'smart' });
  const webIds = { taskId: web.json.task.taskId, attemptId: web.json.attempt.attemptId };
  const claimed = await omi.cmd('task.claim', webIds);
  assert.deepEqual(claimed.json.requirements.map(r => r.text), ['兩筆訂單', '今天']);
  const plan = await omi.cmd('team.plan', { ...webIds, steps: [] });
  assert.deepEqual(plan.json.requirements, claimed.json.requirements);
  const refusal = await omi.cmd('task.complete', { ...webIds, summary: '已整理訂單', goal: '整理' });
  assert.equal(refusal.json.error, 'requirements-not-met');
  const gap = await omi.cmd('task.complete', { ...webIds, disposition: 'blocked', summary: '請提供原始清單' });
  assert.equal(gap.json.status, 'blocked');
  assert.ok(!(await omi.poll()).team.recent.some(t => t.taskId === webIds.taskId));
});

test('Omi chat and web share a plan, enforce evidence, wake for corrections and isolate owner accounts', async t => {
  const { owner, pair, srv, publicHost } = await teamFixture(t);
  assert.equal((await owner('tasks', { title: '試派', prompt: '測試', teamMode: 'smart' })).status, 409);
  const omi = await pair({ workerId: 'omi' });
  const a = await pair({ workerLabel: '松子', specialty: '比較價格' });
  const b = await pair({ workerLabel: '阿福' });
  const unready = await owner('native/add', { workerLabel: '未連線' });
  assert.equal((await owner('status')).json.workers[a.workerId].lendable, false);
  assert.equal((await omi.cmd('team.connect')).status, 403);
  assert.equal((await owner('native/team', { bindingId: omi.bindingId, enabled: true })).status, 200);
  assert.equal((await owner('workers/omi/quota', { lendable: true })).status, 409);
  assert.equal((await a.cmd('team.connect')).status, 403);
  assert.equal((await omi.cmd('team.connect')).status, 200);
  const explore = { goal: '只是把很多 Muse 串起來，功能很單調，模型很笨' };
  assert.equal((await a.cmd('team.prepare', explore)).status, 403);
  assert.equal((await omi.cmd('team.prepare', explore)).json.guidance.id, 'explore');
  const setup = { goal: '如何新增另一位 Muse？' };
  assert.equal((await a.cmd('team.prepare', setup)).status, 403);
  assert.match((await omi.cmd('team.prepare', setup)).json.guidance.guide, /新帳號私人對話.*Connect/);
  const help = await omi.cmd('team.prepare', { goal: '怎麼請主 Muse 分工？' });
  assert.match(help.json.guidance.guide, /主助理私人對話.*請另一位.*首次設定/);
  assert.match((await omi.poll()).team.workflow, /操作問題只說明/);
  assert.match((await omi.poll()).team.workflow, /team\.plan/);
  const roster = (await omi.poll()).team.roster;
  assert.equal(roster.length, 2);
  assert.equal(roster.find(w => w.id === a.workerId).specialty, '比較價格');
  const plan = { mode: 'project', goal: '比較兩個訂閱方案', check: '基本版月費，單位元，只填整數', steps: [
    { workerId: a.workerId, prompt: '查價格', criterion: '月費與來源', mustInclude: ['來源'] },
    { prompt: '找出最大限制', criterion: '方案限制' },
  ] };
  for (const workerId of ['t3', 'omi', a.workerId, unready.json.binding.workerId]) {
    const bad = structuredClone(plan);
    bad.steps[1].workerId = workerId;
    assert.equal((await omi.cmd('team.start', bad)).status, 409);
    assert.equal((await owner('status')).json.counts.total, 0);
  }
  const start = await omi.cmd('team.start', plan, 'same');
  assert.equal(start.status, 200);
  assert.equal(start.json.guidance.id, 'price');
  assert.equal((await omi.cmd('team.start', plan, 'same')).json.replayed, true);
  assert.equal((await owner('status')).json.counts.total, 3);
  const { taskId, attemptId, steps } = start.json;
  assert.deepEqual(steps.map(s => s.workerId), [a.workerId, b.workerId]);
  const root = { taskId, attemptId };
  const claim = async worker => {
    const poll = await worker.poll();
    const job = poll.queuedTasks[0];
    const ids = { taskId: job.taskId, attemptId: job.attemptId };
    assert.equal((await worker.cmd('task.claim', ids)).status, 200);
    return ids;
  };
  const x = await claim(a);
  const y = await claim(b);
  assert.equal((await omi.cmd('task.complete', { ...root, summary: '已完成' })).json.error, 'unfinished-step');
  // Optional WebKit inspection against this same isolated owner server.
  const checkpoint = async (phase, status) => {
    const { tasks } = (await owner('tasks')).json;
    const family = tasks.filter(t => t.taskId === taskId || t.teamRoot === taskId);
    assert.equal(family.length, 3);
    const parent = family.find(t => t.taskId === taskId);
    assert.equal(parent.team.comparison.status, status);
    if (process.env.OMNI_VERIFY_TEAM_UI === '1') {
      const {stdout} = await promisify(execFile)('python', ['-B', '-X', 'utf8',
        join(import.meta.dirname, 'verify-team.py'), phase, String(srv.privatePort)], {timeout: 60000});
      assert.equal(stdout.trim().split(/\r?\n/).length, 3);
      t.diagnostic(stdout.trim());
    }
    return parent;
  };
  assert.deepEqual((await a.cmd('task.complete', { ...x, summary: '月費 500 元' })).json.missing, ['來源']);
  assert.equal((await a.cmd('task.complete', { ...x, summary: '月費 500 元\n來源：舊版價目' })).json.error, 'check-value-required');
  assert.equal((await a.cmd('task.complete', { ...x, summary: '月費 500 元，來源待查\n核對值：500' })).status, 409);
  assert.equal((await a.cmd('task.complete', { ...x, summary: '來源：舊版價目\n原文：月費 1500 元\n核對值：500' })).json.error, 'citation-required');
  assert.equal((await a.cmd('task.complete', { ...x, summary: '來源：舊版價目\n原文：月費 500 元\n核對值：500' })).status, 200);
  const signal = await reqJson(srv.publicPort, 'GET', '/api/omnimuse/v1/signal', {
    host: publicHost, headers: { 'x-omnimuse-binding': omi.bindingId },
  });
  assert.ok(signal.json.signal?.reference);
  assert.equal((await b.cmd('task.ask', { ...y, requestId: 'which-plan', question: '選哪一個？' })).status, 200);
  assert.equal((await omi.poll()).team.jobs[0].steps[1].question.question, '選哪一個？');
  assert.equal((await omi.cmd('team.answer', { ...root, childTaskId: y.taskId, childAttemptId: y.attemptId,
    requestId: 'which-plan', answer: '基本版' })).status, 200);
  assert.equal((await b.poll()).resumedTasks[0].answeredQuestions[0].answer, '基本版');
  assert.equal((await b.cmd('task.complete', { ...y, summary: '僅限一人使用\n來源：訂閱頁\n原文：基本版 520 元\n核對值：520' })).status, 200);
  assert.equal((await omi.poll()).delegatedResults.length, 2);
  const conflict = (await omi.poll()).team.jobs[0].comparison;
  await checkpoint('conflict', 'conflict');
  assert.equal(conflict.status, 'conflict');
  assert.deepEqual(conflict.values, ['500', '520']);
  assert.equal(conflict.distinctWorkers, true);
  assert.equal((await owner('tasks')).json.tasks.find(t => t.taskId === taskId).team.comparison.status, 'conflict');
  assert.equal((await omi.cmd('task.complete', { ...root, summary: '已完成' })).json.error, 'cross-check-failed');
  const revise = { ...root, childTaskId: x.taskId, childAttemptId: x.attemptId, feedback: '補上價目表來源' };
  assert.equal((await omi.cmd('team.revise', revise)).status, 200);
  assert.equal((await omi.cmd('team.revise', revise)).status, 409);
  await checkpoint('revision', 'pending');
  const x2 = await claim(a);
  assert.equal((await a.cmd('task.complete', { ...x2, summary: '來源：官網價目表\n原文：月費 520 元\n核對值：520' })).status, 200);
  assert.equal((await omi.poll()).team.jobs[0].comparison.status, 'unverified');
  await checkpoint('unverified', 'unverified');
  assert.equal((await omi.cmd('task.complete', { ...root, summary: '月費 520 元' })).json.error, 'cross-check-failed');
  const reference = value => owner('tasks/' + taskId + '/reference', { attemptId, reference: '私人文件，基本版每月 ' + value + ' 元' });
  assert.equal((await reference(550)).status, 200);
  await checkpoint('contradicted', 'contradicted');
  assert.equal((await omi.poll()).team.jobs[0].comparison.status, 'contradicted');
  const ambiguous = await owner('tasks/' + taskId + '/reference', {
    attemptId, reference: '基本版每月 550 元；進階版每月 520 元',
  });
  assert.equal(ambiguous.status, 200);
  const rejected = (await omi.poll()).team.jobs[0].comparison;
  assert.equal(rejected.status, 'contradicted');
  assert.ok(rejected.gap);
  assert.equal((await omi.cmd('task.complete', { ...root, summary: '月費 520 元' })).json.error, 'cross-check-failed');
  assert.equal((await reference(520)).status, 200);
  assert.ok(!JSON.stringify(await omi.poll()).includes('私人文件'));
  assert.equal((await omi.poll()).team.jobs[0].comparison.status, 'match');
  const evidence = [{ attemptId: x.attemptId, quote: '月費 500 元' }, { attemptId: y.attemptId, quote: '僅限一人使用' }];
  const finish = () => omi.cmd('task.complete', { ...root, evidence, summary: '基本版限一人，月費 520 元。' });
  assert.equal((await finish()).json.error, 'evidence-missing');
  evidence[0].attemptId = x2.attemptId;
  assert.equal((await finish()).json.error, 'evidence-missing');
  evidence[0].quote = '月費 520 元';
  assert.equal((await omi.cmd('task.complete', { ...root, evidence, summary: '月費 500 元' })).json.error, 'final-value-missing');
  assert.equal((await finish()).status, 200);
  const final = await checkpoint('final', 'match');
  assert.deepEqual(final.attempts.find(a => a.attemptId === final.currentAttemptId).review.map(r => r.attemptId),
    [x2.attemptId, y.attemptId]);
  assert.equal((await omi.poll()).team.recent[0].taskId, taskId);
  assert.equal((await owner('tasks/' + x.taskId + '/revise', { feedback: '改價' })).status, 409);
  const web = await owner('tasks', { title: '整理', prompt: '整理會議記錄', teamMode: 'smart' });
  assert.equal(web.status, 201);
  assert.equal(web.json.task.contextSlice, null);
  const webIds = await claim(omi);
  assert.equal((await omi.cmd('task.complete', { ...webIds, summary: '已完成' })).json.error, 'plan-required');
  assert.equal((await omi.cmd('team.plan', { ...webIds, steps: [] })).status, 200);
  assert.equal((await omi.cmd('task.complete', { ...webIds, summary: '已完成' })).status, 200);
  const save = payload => owner('tasks/' + webIds.taskId + '/lesson', payload);
  const notes = { goal: '整理會議紀錄' };
  const prepare = () => omi.cmd('team.prepare', notes, 'same-knowledge-request');
  assert.equal((await save({ ...webIds, action: 'approve', latest: 0, text: '未修過' })).status, 409);
  async function correct(text, latest) {
    const feedback = '私人修訂原句，請勿直接保留';
    const revised = await owner('tasks/' + webIds.taskId + '/revise', { feedback });
    assert.equal(revised.status, 200);
    const job = (await omi.poll()).queuedTasks.find(t => t.taskId === webIds.taskId);
    assert.ok(job.promptBody.includes(feedback));
    const ids = await claim(omi);
    assert.equal((await omi.cmd('task.complete', { ...ids, summary: '已補重點' })).status, 200);
    const edit = { ...ids, action: 'approve', latest, text };
    assert.equal((await save({ ...edit, attemptId: webIds.attemptId })).status, 409);
    assert.equal((await save({ ...edit, latest: latest + 1 })).status, 409);
    assert.equal((await save(edit)).json.version, latest + 1);
    assert.equal((await save(edit)).status, 409);
    return ids;
  }
  const v1 = await correct('行動項先列負責人', 0);
  assert.equal((await prepare()).json.guidance.ownerNote.text, '行動項先列負責人');
  const unrelated = await omi.cmd('team.prepare', { goal: '幫我比較報價' });
  assert.ok(!unrelated.json.guidance.ownerNote);
  const another = await omi.cmd('team.start', { ...notes, steps: [{ prompt: '整理會議紀錄', criterion: '找出待確認事項' }] });
  assert.equal(another.json.guidance.ownerNote.version, 1);
  const worker = another.json.steps[0].workerId === a.workerId ? a : b;
  const childPoll = await worker.poll();
  assert.match(childPoll.queuedTasks[0].promptBody, /勿把提案寫成已決定/);
  assert.doesNotMatch(JSON.stringify(childPoll), /私人修訂原句|行動項先列負責人/);
  const child = await claim(worker);
  assert.equal((await worker.cmd('task.complete', { ...child, summary: '待確認事項共兩件' })).status, 200);
  assert.equal((await omi.cmd('task.complete', { taskId: another.json.taskId, attemptId: another.json.attemptId,
    summary: '待確認事項共兩件', evidence: [{ attemptId: child.attemptId, quote: '待確認事項' }] })).status, 200);
  const secondWeb = await owner('tasks', { title: '另一場會議', prompt: notes.goal, teamMode: 'smart' });
  const otherId = secondWeb.json.task.taskId;
  const ids = await claim(omi);
  assert.equal(ids.taskId, otherId);
  assert.equal((await omi.poll()).team.jobs.find(j => j.taskId === otherId).guidance.ownerNote.version, 1);
  assert.equal((await omi.cmd('team.plan', { ...ids, steps: [] })).status, 200);
  assert.equal((await omi.cmd('task.complete', { ...ids, summary: '會議紀錄' })).status, 200);
  assert.equal((await owner('tasks/' + otherId + '/revise', { feedback: '補期限' })).status, 200);
  const v2 = await claim(omi);
  assert.equal((await omi.cmd('task.complete', { ...v2, summary: '已補期限' })).status, 200);
  const saveOther = payload => owner('tasks/' + otherId + '/lesson', payload);
  assert.equal((await saveOther({ ...v2, action: 'approve', latest: 1, text: '先列期限' })).json.version, 2);
  assert.equal((await prepare()).json.guidance.ownerNote.text, '先列期限');
  assert.equal((await saveOther({ ...v2, action: 'revoke', version: 2 })).status, 200);
  const replay = await prepare();
  assert.equal(replay.json.replayed, true);
  assert.equal(replay.json.guidance.ownerNote.version, 1);
  assert.equal((await save({ ...v1, action: 'revoke', version: 1 })).status, 200);
  assert.ok(!(await prepare()).json.guidance.ownerNote);
  assert.doesNotMatch(JSON.stringify((await owner('events')).json), /行動項先列負責人|私人修訂原句/);
  const project = await owner('tasks', { title: '核對', prompt: plan.goal, teamMode: 'project' });
  assert.equal(project.status, 201);
  const projectIds = await claim(omi);
  assert.equal((await omi.cmd('team.plan', { ...projectIds, steps: plan.steps })).json.error, 'invalid-team-input');
  assert.equal((await omi.cmd('team.plan', { ...projectIds, check: plan.check, steps: plan.steps })).status, 200);
  const first = await claim(a);
  const second = await claim(b);
  await a.cmd('task.complete', { ...first, summary: '來源：官方價目表\n核對值：待查' });
  await b.cmd('task.complete', { ...second, summary: '無法得知\n核對值：待查' });
  assert.equal((await omi.poll()).team.jobs.find(j => j.taskId === projectIds.taskId).comparison.status, 'unknown');
  assert.equal((await omi.cmd('task.complete', { ...projectIds, summary: '已完成' })).json.error, 'cross-check-failed');
  assert.equal((await omi.cmd('task.complete', { ...projectIds, disposition: 'blocked', summary: '兩份資料都找不到月費。' })).json.status, 'blocked');
  assert.equal((await owner('tasks/' + projectIds.taskId + '/reference', { ...projectIds, reference: '基本版 520 元' })).status, 409);
  assert.equal((await owner('tasks/' + projectIds.taskId + '/stop-confirm', {
    ...projectIds, confirmed: true, uncertainExternalAction: false, progressShareable: true,
  })).status, 200);
  const resubmit = await owner('tasks/' + projectIds.taskId + '/reference', { ...projectIds, reference: '基本版 520 元' });
  assert.equal(resubmit.status, 200);
  assert.equal(resubmit.json.attempt.status, 'queued');
  assert.equal(resubmit.json.attempt.referenceRetry, true);
  assert.equal((await owner('tasks/' + projectIds.taskId + '/reference', { ...projectIds, reference: '舊值 500 元' })).status, 409);
  await owner('native/team', { bindingId: omi.bindingId, enabled: false });
  assert.ok(!(await prepare()).json.guidance);
  assert.equal((await omi.cmd('team.start', plan)).status, 403);
});

test('P2 invites, HttpOnly sessions, CSRF Origin check, brute-force rate limit, and isolation', async () => {
  const dir = makeTempDir('omnimuse-p2-iso-');
  const publicOrigin = 'https://muse.omnikit.dpdns.org';
  const publicHost = 'muse.omnikit.dpdns.org';
  const srv = await startStandaloneServer({
    dataDir: dir,
    publicOrigin,
    privatePort: 0,
    publicPort: 0,
    routineTickMs: 0,
    secureMemberCookie: false,
  });

  try {
    // Seed owner personal memory source that friends MUST NEVER see
    const ownerSecretNote = join(dir, 'owner-personal.md');
    writeFileSync(ownerSecretNote, '# 擁有者秘密行程\n明天下午三點秘密會議 OWNER_SECRET_XYZ\n', 'utf8');
    writeFileSync(join(dir, 'memory-sources.json'), JSON.stringify({
      sources: [{ id: 'owner-diary', project: '*', path: ownerSecretNote, tags: ['秘密'], personalOnly: true }],
    }), 'utf8');

    // 1. Owner creates one-time invite
    const invRes = await reqJson(srv.privatePort, 'POST', '/operator/api/members/invites', {
      body: { label: 'Alice', ttlHours: 24 },
    });
    assert.equal(invRes.status, 201);
    assert.ok(invRes.json.code.startsWith('om_inv_'));
    assert.ok(invRes.json.inviteUrl.includes('/app?invite='));

    // 2. CSRF protection: POST without Origin or with foreign Origin is blocked
    const noOrigin = await reqJson(srv.publicPort, 'POST', '/api/member/v1/redeem', {
      host: publicHost,
      body: { code: invRes.json.code, displayName: 'Alice' },
    });
    assert.equal(noOrigin.status, 403);
    assert.equal(noOrigin.json.error, 'origin-not-allowed');

    const evilOrigin = await reqJson(srv.publicPort, 'POST', '/api/member/v1/redeem', {
      host: publicHost,
      headers: { origin: 'https://evil.example' },
      body: { code: invRes.json.code, displayName: 'Alice' },
    });
    assert.equal(evilOrigin.status, 403);

    // 3. Valid redemption issues HttpOnly SameSite=Strict cookie
    const redeem = await reqJson(srv.publicPort, 'POST', '/api/member/v1/redeem', {
      host: publicHost,
      headers: { origin: publicOrigin },
      body: { code: invRes.json.code, displayName: 'Alice' },
    });
    assert.equal(redeem.status, 200);
    assert.equal(redeem.json.member.displayName, 'Alice');
    assert.equal(redeem.json.member.t3Allowed, false);
    const setCookie = String(redeem.headers['set-cookie']);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Strict/i);
    const aliceCookie = extractCookie(setCookie);
    const aliceId = redeem.json.member.memberId;

    // 4. Replay of one-use invite is rejected
    const replay = await reqJson(srv.publicPort, 'POST', '/api/member/v1/redeem', {
      host: publicHost,
      headers: { origin: publicOrigin },
      body: { code: invRes.json.code, displayName: 'Mallory' },
    });
    assert.equal(replay.status, 400);

    // 5. Brute-force invite guessing from same IP triggers 429
    for (let i = 0; i < 10; i++) {
      await reqJson(srv.publicPort, 'POST', '/api/member/v1/redeem', {
        host: publicHost,
        headers: { origin: publicOrigin, 'cf-connecting-ip': '203.0.113.99' },
        body: { code: `om_inv_wrong_guess_${i}_padding_xyz`, displayName: 'Bot' },
      });
    }
    const throttled = await reqJson(srv.publicPort, 'POST', '/api/member/v1/redeem', {
      host: publicHost,
      headers: { origin: publicOrigin, 'cf-connecting-ip': '203.0.113.99' },
      body: { code: 'om_inv_another_guess_padding_xyz', displayName: 'Bot' },
    });
    assert.equal(throttled.status, 429);
    assert.equal(throttled.json.error, 'rate-limited');

    // 6. Hard T3 prohibition & unlent owner workers blocked for friend
    const tryT3 = await reqJson(srv.publicPort, 'POST', '/api/member/v1/tasks', {
      host: publicHost,
      headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { title: '試圖跑 T3', prompt: '幫我改主機程式碼', requestedTarget: 't3' },
    });
    assert.equal(tryT3.status, 403);
    assert.equal(tryT3.json.error, 't3-permission-denied');

    const tryOmi = await reqJson(srv.publicPort, 'POST', '/api/member/v1/tasks', {
      host: publicHost,
      headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { title: '偷用 Omi', prompt: '查詢擁有者秘密行程', requestedTarget: 'omi' },
    });
    assert.equal(tryOmi.status, 409);
    assert.ok(tryOmi.json.details.blockedReasons.includes('worker-access-denied'));

    const tryMochiUnapproved = await reqJson(srv.publicPort, 'POST', '/api/member/v1/tasks', {
      host: publicHost,
      headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { title: '未授權偷用麻糬', prompt: '查資料', requestedTarget: 'muse-trial' },
    });
    assert.equal(tryMochiUnapproved.status, 409);
    assert.ok(tryMochiUnapproved.json.details.blockedReasons.includes('mutual-lending-grant-required'));

    // 7. Isolated member notes: Alice can save own note, cannot traverse paths or store secrets, cannot read owner memory
    const badNote = await reqJson(srv.publicPort, 'POST', '/api/member/v1/notes', {
      host: publicHost,
      headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { name: 'my-secret.env', content: 'KEY=123' },
    });
    assert.equal(badNote.status, 400);

    const saveNote = await reqJson(srv.publicPort, 'POST', '/api/member/v1/notes', {
      host: publicHost,
      headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { name: 'alice-plan.md', content: '# 旅遊計畫\nAlice 想去京都看楓葉 ALICE_NOTE_OK' },
    });
    assert.equal(saveNote.status, 201);

    // Owner submits own personal task; Alice must not see or act on it
    const ownerTask = await reqJson(srv.privatePort, 'POST', '/operator/api/tasks', {
      body: { title: '擁有者私人行程', prompt: '查詢擁有者秘密行程', kind: 'personal' },
    });
    assert.equal(ownerTask.status, 201);
    assert.ok(ownerTask.json.task.contextSlice.slices.some(s => s.text.includes('OWNER_SECRET_XYZ')));
    const isolated = { title: '試派', prompt: '合成行程', requestedTarget: 'omi', kind: 'background', includeMemory: false };
    const preview = await reqJson(srv.privatePort, 'POST', '/operator/api/route', { body: isolated });
    assert.equal(preview.json.contextSlice.totalChars, 0);
    const trial = await reqJson(srv.privatePort, 'POST', '/operator/api/tasks', { body: isolated });
    assert.equal(trial.status, 201);
    assert.equal(trial.json.task.contextSlice, null);

    const aliceTasksBefore = await reqJson(srv.publicPort, 'GET', '/api/member/v1/tasks', {
      host: publicHost,
      headers: { cookie: aliceCookie },
    });
    assert.equal(aliceTasksBefore.status, 200);
    assert.equal(aliceTasksBefore.json.tasks.length, 0);

    const aliceTryOwnerTask = await reqJson(srv.publicPort, 'POST', `/api/member/v1/tasks/${ownerTask.json.task.taskId}/stop-request`, {
      host: publicHost,
      headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { reason: 'hijack' },
    });
    assert.equal(aliceTryOwnerTask.status, 404);

    // 8. Regression test for ledger.mjs:691 fix: owner personal task revision cannot target non-personal worker
    await reqJson(srv.privatePort, 'POST', `/operator/api/tasks/${ownerTask.json.task.taskId}/report`, {
      body: { attemptId: ownerTask.json.attempt.attemptId, status: 'done', summary: '初版完成' },
    });
    const badRevise = await reqJson(srv.privatePort, 'POST', `/operator/api/tasks/${ownerTask.json.task.taskId}/revise`, {
      body: { feedback: '請再修改', target: 'muse-trial', live: false },
    });
    assert.equal(badRevise.status, 409);
    assert.ok(badRevise.json.details.reasons.includes('personal-context-isolation-violation'));

    // 9. Revoking member kills session immediately
    const suspend = await reqJson(srv.privatePort, 'POST', `/operator/api/members/${aliceId}/status`, {
      body: { status: 'suspended', reason: 'pause-test' },
    });
    assert.equal(suspend.status, 200);
    const afterSuspend = await reqJson(srv.publicPort, 'GET', '/api/member/v1/me', {
      host: publicHost,
      headers: { cookie: aliceCookie },
    });
    assert.equal(afterSuspend.status, 401);
  } finally {
    await srv.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('P2 mutual lending grant, privacy-by-default redaction, consented & emergency break-glass audit, and revocation stop', async () => {
  const dir = makeTempDir('omnimuse-p2-lend-');
  const publicOrigin = 'https://muse.omnikit.dpdns.org';
  const publicHost = 'muse.omnikit.dpdns.org';
  const srv = await startStandaloneServer({
    dataDir: dir,
    publicOrigin,
    privatePort: 0,
    publicPort: 0,
    routineTickMs: 0,
    secureMemberCookie: false,
  });

  try {
    // Seed owner personal memory to ensure lent worker never receives owner's memory
    const ownerPersonal = join(dir, 'owner-notes.md');
    writeFileSync(ownerPersonal, '# 機密\nOWNER_PRIVATE_TOKEN_999\n', 'utf8');
    writeFileSync(join(dir, 'memory-sources.json'), JSON.stringify({
      sources: [{ id: 'owner-all', project: '*', path: ownerPersonal, tags: ['機密'], personalOnly: false }],
    }), 'utf8');

    // Create & redeem invite for Alice
    const inv = await reqJson(srv.privatePort, 'POST', '/operator/api/members/invites', {
      body: { label: 'Alice' },
    });
    const redeem = await reqJson(srv.publicPort, 'POST', '/api/member/v1/redeem', {
      host: publicHost,
      headers: { origin: publicOrigin },
      body: { code: inv.json.code, displayName: 'Alice' },
    });
    const aliceCookie = extractCookie(redeem.headers['set-cookie']);
    const aliceId = redeem.json.member.memberId;

    // Save Alice's private note
    await reqJson(srv.publicPort, 'POST', '/api/member/v1/notes', {
      host: publicHost,
      headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { name: 'trip.md', content: '# 旅遊\nALICE_PRIVATE_KYOTO_NOTE' },
    });

    // Cannot lend T3 (ever) or primary omi (by default)
    const lendT3 = await reqJson(srv.privatePort, 'POST', '/operator/api/grants/propose', {
      body: { workerId: 't3', borrowerMemberId: aliceId },
    });
    assert.equal(lendT3.status, 403);
    assert.equal(lendT3.json.error, 't3-cannot-be-lent');

    const lendOmi = await reqJson(srv.privatePort, 'POST', '/operator/api/grants/propose', {
      body: { workerId: 'omi', borrowerMemberId: aliceId },
    });
    assert.equal(lendOmi.status, 403);
    assert.equal(lendOmi.json.error, 'worker-not-lendable');

    const { pair } = fixtureClients(srv, publicHost, publicOrigin);
    const lender = await pair({ workerId: 'muse-trial' });
    // Owner proposes lending non-primary muse-trial to Alice (dailyTaskCap: 2)
    const propose = await reqJson(srv.privatePort, 'POST', '/operator/api/grants/propose', {
      body: { workerId: 'muse-trial', borrowerMemberId: aliceId, dailyTaskCap: 2, note: '借你跑背景查詢' },
    });
    assert.equal(propose.status, 201);
    assert.equal(propose.json.grant.status, 'proposed_by_lender');
    const grantId = propose.json.grant.grantId;

    // Before Alice approves, grant is NOT active -> Alice still cannot submit
    const beforeApprove = await reqJson(srv.publicPort, 'POST', '/api/member/v1/tasks', {
      host: publicHost,
      headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { title: '未同意前派單', prompt: '旅遊查詢', requestedTarget: 'muse-trial' },
    });
    assert.equal(beforeApprove.status, 409);

    // Alice approves -> mutual grant becomes active
    const approve = await reqJson(srv.publicPort, 'POST', `/api/member/v1/grants/${grantId}/approve`, {
      host: publicHost,
      headers: { origin: publicOrigin, cookie: aliceCookie },
      body: {},
    });
    assert.equal(approve.status, 200);
    assert.equal(approve.json.grant.status, 'active');

    const tryLoan = body => reqJson(srv.publicPort,'POST','/api/member/v1/tasks',{
      host:publicHost,headers:{origin:publicOrigin,cookie:aliceCookie},
      body:{ title:'借用',prompt:'指定借用',requestedTarget:'muse-trial',live:false,...body },
    });
    assert.equal(approve.json.grant.usable,false);
    assert.equal((await tryLoan({expectedGrantId: 'stale'})).status,409);
    assert.equal((await tryLoan({})).status,409);
    assert.equal((await tryLoan({expectedGrantId:grantId})).status,409);
    assert.equal(srv.handler.ledger.load().tasks.length,0);
    srv.handler.memberStore.verifyIsolation = () => true;
    assert.equal((await tryLoan({})).status,409);
    assert.equal((await tryLoan({expectedGrantId:grantId,allowSharing:false})).status,409);
    // Alice submits task to lent muse-trial -> neither member shares private notes
    const submit1 = await reqJson(srv.publicPort, 'POST', '/api/member/v1/tasks', {
      host: publicHost,
      headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { title: 'Alice 私密旅遊規劃', prompt: '整理京都旅遊與機密清單', requestedTarget: 'muse-trial', expectedGrantId:grantId, live: false },
    });
    assert.equal(submit1.status, 201);
    const aliceTaskId = submit1.json.task.taskId;
    const sliceText = JSON.stringify(submit1.json.task.contextSlice || {});
    assert.doesNotMatch(sliceText, /ALICE_PRIVATE_KYOTO_NOTE/);
    assert.doesNotMatch(sliceText, /OWNER_PRIVATE_TOKEN_999/);

    srv.handler.memberStore.verifyIsolation = () => false;
    assert.deepEqual((await lender.poll()).queuedTasks,[]);
    srv.handler.memberStore.verifyIsolation = () => true;
    const [entry] = (await lender.poll()).queuedTasks;
    assert.equal(entry.taskId, aliceTaskId);
    const claim = () => lender.cmd('task.claim', {
      taskId: aliceTaskId, attemptId: entry.attemptId,
    }, 'borrow-claim');
    const received = (await claim()).json.promptBody;
    assert.equal(received, entry.promptBody);
    srv.handler.memberStore.verifyIsolation = () => false;
    assert.equal((await claim()).status,409);
    srv.handler.memberStore.verifyIsolation = () => true;
    assert.match(received, /整理京都旅遊/);
    assert.doesNotMatch(received, /ALICE_PRIVATE_KYOTO_NOTE|OWNER_PRIVATE_TOKEN_999/);
    assert.ok(!received.includes(dir));

    // Simulate worker asking a question on Alice's task -> goes to Alice's inbox, NOT owner's inbox
    srv.handler.ledger.askQuestion(aliceTaskId, submit1.json.attempt.attemptId, {
      requestId: 'req-alice-q1',
      question: 'Alice 你要住哪間飯店？ALICE_SECRET_Q',
      options: ['京都站', '河原町'],
    });
    const ownerInbox = await reqJson(srv.privatePort, 'GET', '/operator/api/attention');
    assert.equal(ownerInbox.json.questions.length, 0);
    const aliceMe = await reqJson(srv.publicPort, 'GET', '/api/member/v1/me', {
      host: publicHost,
      headers: { cookie: aliceCookie },
    });
    assert.equal(aliceMe.json.attention.questions.length, 1);
    assert.match(aliceMe.json.attention.questions[0].question, /ALICE_SECRET_Q/);

    // Privacy-by-default: owner viewing tasks sees metadata ONLY, all content redacted, and events.jsonl has no title
    const ownerTaskList = await reqJson(srv.privatePort, 'GET', '/operator/api/tasks');
    const redactedInList = ownerTaskList.json.tasks.find(t => t.taskId === aliceTaskId);
    assert.equal(redactedInList.redacted, true);
    assert.equal(redactedInList.title, '[受隱私隔離保護]');
    assert.equal(redactedInList.prompt, '[受隱私隔離保護]');
    assert.equal(redactedInList.pendingQuestion.question, '[受隱私隔離保護]');

    const eventsRaw = readFileSync(join(dir, 'events.jsonl'), 'utf8');
    assert.doesNotMatch(eventsRaw, /Alice 私密旅遊規劃/);
    assert.doesNotMatch(eventsRaw, /ALICE_SECRET_Q/);

    // Break-glass standard mode (consented): owner requests -> still redacted until Alice consents
    const reqInsp = await reqJson(srv.privatePort, 'POST', '/operator/api/inspections/request', {
      body: { taskId: aliceTaskId, reason: '排查任務卡住超過一小時原因', mode: 'consented', ttlMinutes: 30 },
    });
    assert.equal(reqInsp.status, 201);
    assert.equal(reqInsp.json.inspection.status, 'pending_consent');
    const inspId = reqInsp.json.inspection.inspectionId;

    const readBeforeConsent = await reqJson(srv.privatePort, 'POST', `/operator/api/inspections/${inspId}/read`, { body: {} });
    assert.equal(readBeforeConsent.status, 409);

    const getInspectBefore = await reqJson(srv.privatePort, 'GET', `/operator/api/tasks/${aliceTaskId}?inspect=1`);
    assert.equal(getInspectBefore.json.task.redacted, true);

    // Alice sees prior notice and consents
    const aliceConsents = await reqJson(srv.publicPort, 'POST', `/api/member/v1/inspections/${inspId}/respond`, {
      host: publicHost,
      headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { decision: 'consent', note: '同意你幫我排錯' },
    });
    assert.equal(aliceConsents.status, 200);
    assert.equal(aliceConsents.json.inspection.status, 'active');

    // Owner can now read the exact task, and read is permanently logged in hash-chained audit
    const readAfterConsent = await reqJson(srv.privatePort, 'POST', `/operator/api/inspections/${inspId}/read`, { body: {} });
    assert.equal(readAfterConsent.status, 200);
    assert.equal(readAfterConsent.json.task.redacted, false);
    assert.equal(readAfterConsent.json.task.title, 'Alice 私密旅遊規劃');
    assert.equal(readAfterConsent.json.inspection.readCount, 1);

    // Alice revokes inspection -> owner immediately becomes blind again
    await reqJson(srv.publicPort, 'POST', `/api/member/v1/inspections/${inspId}/respond`, {
      host: publicHost,
      headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { decision: 'revoke' },
    });
    const readAfterRevoke = await reqJson(srv.privatePort, 'GET', `/operator/api/tasks/${aliceTaskId}?inspect=1`);
    assert.equal(readAfterRevoke.json.task.redacted, true);

    // Break-glass emergency mode: unlocks immediately WITH mandatory prior notice & hash-chained audit visible to Alice
    const emerg = await reqJson(srv.privatePort, 'POST', '/operator/api/inspections/request', {
      body: { taskId: aliceTaskId, reason: '偵測到疑似異常迴圈耗盡額度緊急排查', mode: 'emergency', ttlMinutes: 15 },
    });
    assert.equal(emerg.status, 201);
    assert.equal(emerg.json.inspection.status, 'active');
    const emergRead = await reqJson(srv.privatePort, 'POST', `/operator/api/inspections/${emerg.json.inspection.inspectionId}/read`, { body: {} });
    assert.equal(emergRead.status, 200);
    assert.equal(emergRead.json.task.title, 'Alice 私密旅遊規劃');

    const aliceInspections = await reqJson(srv.publicPort, 'GET', '/api/member/v1/inspections', {
      host: publicHost,
      headers: { cookie: aliceCookie },
    });
    assert.equal(aliceInspections.json.audit.chainValid, true);
    assert.ok(aliceInspections.json.audit.entries.some(e => e.type === 'inspection-emergency-unlocked'));
    assert.ok(aliceInspections.json.audit.entries.some(e => e.type === 'inspection-read'));

    // Tamper detection on breakglass-audit.jsonl
    const auditFile = join(dir, 'breakglass-audit.jsonl');
    const originalAudit = readFileSync(auditFile, 'utf8');
    writeFileSync(auditFile, originalAudit.replace('緊急排查', '偷偷改理由'), 'utf8');
    const tamperedCheck = await reqJson(srv.privatePort, 'GET', '/operator/api/audit/breakglass');
    assert.equal(tamperedCheck.json.chainValid, false);

    // Revoking lending grant immediately issues stop-request on active lent tasks and blocks new tasks
    const revokeGrant = await reqJson(srv.privatePort, 'POST', `/api/member/v1/grants/${grantId}/revoke`, {
      host: publicHost,
      headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { reason: 'done-borrowing' },
    });
    assert.equal(revokeGrant.status, 404); // wrong port check? No, grant revoke is on publicPort!
    const revokeGrantOk = await reqJson(srv.publicPort, 'POST', `/api/member/v1/grants/${grantId}/revoke`, {
      host: publicHost,
      headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { reason: 'done-borrowing' },
    });
    assert.equal(revokeGrantOk.status, 200);
    assert.equal(revokeGrantOk.json.haltedTasks.length, 1);
    const haltedTask = srv.handler.ledger.getTask(aliceTaskId);
    assert.equal(haltedTask.attempts[0].stopState, 'stop_requested');
    const replay = await claim();
    assert.equal(replay.status, 409);
    assert.ok(!replay.json.promptBody);

    const afterRevokeSubmit = await reqJson(srv.publicPort, 'POST', '/api/member/v1/tasks', {
      host: publicHost,
      headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { title: '撤權後再派', prompt: '應該被擋', requestedTarget: 'muse-trial' },
    });
    assert.equal(afterRevokeSubmit.status, 409);
  } finally {
    await srv.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('P2 friend custom Muse OAuth2 PKCE pairing and agent-to-agent delegation permission matrix', async () => {
  const dir = makeTempDir('omnimuse-p2-a2a-');
  const publicOrigin = 'https://muse.omnikit.dpdns.org';
  const publicHost = 'muse.omnikit.dpdns.org';
  const srv = await startStandaloneServer({
    dataDir: dir,
    publicOrigin,
    privatePort: 0,
    publicPort: 0,
    routineTickMs: 0,
    secureMemberCookie: false,
  });

  try {
    srv.handler.memberStore.verifyIsolation = () => true; // Synthetic isolated runtime.
    // Invite & onboard Alice and Bob
    const invA = await reqJson(srv.privatePort, 'POST', '/operator/api/members/invites', { body: { label: 'Alice' } });
    const invB = await reqJson(srv.privatePort, 'POST', '/operator/api/members/invites', { body: { label: 'Bob' } });
    const redA = await reqJson(srv.publicPort, 'POST', '/api/member/v1/redeem', {
      host: publicHost, headers: { origin: publicOrigin }, body: { code: invA.json.code, displayName: 'Alice' },
    });
    const redB = await reqJson(srv.publicPort, 'POST', '/api/member/v1/redeem', {
      host: publicHost, headers: { origin: publicOrigin }, body: { code: invB.json.code, displayName: 'Bob' },
    });
    const aliceCookie = extractCookie(redA.headers['set-cookie']);
    const bobCookie = extractCookie(redB.headers['set-cookie']);
    const aliceId = redA.json.member.memberId;

    // Both register & pair their own native Muse workers via full OAuth2 PKCE + challenge.confirm
    const wA = await reqJson(srv.publicPort, 'POST', '/api/member/v1/workers', {
      host: publicHost, headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { slug: 'assistant', label: 'Alice Muse', lendable: true },
    });
    assert.equal(wA.status, 201);
    const aliceWorkerId = wA.json.worker.id;

    const wB = await reqJson(srv.publicPort, 'POST', '/api/member/v1/workers', {
      host: publicHost, headers: { origin: publicOrigin, cookie: bobCookie },
      body: { slug: 'helper', label: 'Bob Muse', lendable: true },
    });
    assert.equal(wB.status, 201);
    const bobWorkerId = wB.json.worker.id;

    // Alice cannot pair Bob's worker
    const hijackPair = await reqJson(srv.publicPort, 'POST', `/api/member/v1/workers/${bobWorkerId}/pair`, {
      host: publicHost, headers: { origin: publicOrigin, cookie: aliceCookie }, body: {},
    });
    assert.equal(hijackPair.status, 403);

    const pairA = await reqJson(srv.publicPort, 'POST', `/api/member/v1/workers/${aliceWorkerId}/pair`, {
      host: publicHost, headers: { origin: publicOrigin, cookie: aliceCookie }, body: {},
    });
    const pairB = await reqJson(srv.publicPort, 'POST', `/api/member/v1/workers/${bobWorkerId}/pair`, {
      host: publicHost, headers: { origin: publicOrigin, cookie: bobCookie }, body: {},
    });
    assert.equal(pairA.status, 201);
    assert.equal(pairB.status, 201);

    const authA = await completeNativePairing({
      publicPort: srv.publicPort, publicHost, publicOrigin,
      setupInstruction: pairA.json.setupInstruction, bindingId: pairA.json.binding.bindingId,
    });
    const authB = await completeNativePairing({
      publicPort: srv.publicPort, publicHost, publicOrigin,
      setupInstruction: pairB.json.setupInstruction, bindingId: pairB.json.binding.bindingId,
    });

    const ageSignal = ms => srv.handler.nativeStore.mutate(s => {
      s.bindings[pairA.json.binding.bindingId].lastSignalAt = new Date(Date.now() - ms).toISOString();
    });
    ageSignal(86400000);
    const staleView = await reqJson(srv.publicPort, 'GET', '/api/member/v1/me', {
      host: publicHost, headers: { origin: publicOrigin, cookie: aliceCookie },
    });
    assert.equal(staleView.json.accessibleWorkers.find(w => w.id === aliceWorkerId).ready, false);
    const refused = await reqJson(srv.publicPort, 'POST', '/api/member/v1/tasks', {
      host: publicHost, headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { title: '失聯測試', prompt: '不要改派', requestedTarget: aliceWorkerId },
    });
    assert.equal(refused.status, 409);
    ageSignal(0);
    const queued = await reqJson(srv.publicPort, 'POST', '/api/member/v1/tasks', {
      host: publicHost, headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { title: '取消測試', prompt: '不應接單', requestedTarget: aliceWorkerId },
    });
    const cancel = await reqJson(srv.publicPort, 'POST', '/api/member/v1/tasks/' + queued.json.task.taskId + '/stop-request', {
      host: publicHost, headers: { origin: publicOrigin, cookie: aliceCookie }, body: { attemptId: queued.json.attempt.attemptId },
    });
    assert.equal(cancel.json.task.status, 'cancelled');
    assert.equal(cancel.json.attempt.stopState, 'stop_confirmed');

    // Alice submits a task to her own Muse and claims it
    const taskRes = await reqJson(srv.publicPort, 'POST', '/api/member/v1/tasks', {
      host: publicHost, headers: { origin: publicOrigin, cookie: aliceCookie },
      body: { title: '跨代理協作主任務', prompt: '請請 Bob Muse 協助翻譯摘要', requestedTarget: aliceWorkerId },
    });
    assert.equal(taskRes.status, 201);
    const parentTaskId = taskRes.json.task.taskId;
    const parentAttemptId = taskRes.json.attempt.attemptId;

    const claimA = await reqJson(srv.publicPort, 'POST', '/api/omnimuse/v1/commands', {
      host: publicHost, headers: { authorization: `Bearer ${authA.accessToken}` },
      body: {
        bindingId: pairA.json.binding.bindingId,
        commandKey: 'claim-a1',
        command: 'task.claim',
        taskId: parentTaskId,
        attemptId: parentAttemptId,
      },
    });
    assert.equal(claimA.status, 200);

    // 1. Agent-to-agent delegation to T3 is strictly forbidden
    const delT3 = await reqJson(srv.publicPort, 'POST', '/api/omnimuse/v1/commands', {
      host: publicHost, headers: { authorization: `Bearer ${authA.accessToken}` },
      body: {
        bindingId: pairA.json.binding.bindingId,
        commandKey: 'del-t3',
        command: 'agent.delegate',
        taskId: parentTaskId,
        attemptId: parentAttemptId,
        targetWorkerId: 't3',
        title: '偷叫 T3',
        prompt: '執行 shell',
      },
    });
    assert.equal(delT3.status, 403);
    assert.equal(delT3.json.error, 'agent-delegate-cannot-target-t3');

    // 2. Grant WITHOUT agent_to_agent capability blocks agent.delegate
    const g1 = await reqJson(srv.publicPort, 'POST', '/api/member/v1/grants/propose', {
      host: publicHost, headers: { origin: publicOrigin, cookie: bobCookie },
      body: { workerId: bobWorkerId, borrowerMemberId: aliceId, capabilities: { submit_task: true, agent_to_agent: false } },
    });
    await reqJson(srv.publicPort, 'POST', `/api/member/v1/grants/${g1.json.grant.grantId}/approve`, {
      host: publicHost, headers: { origin: publicOrigin, cookie: aliceCookie }, body: {},
    });
    const delDenied = await reqJson(srv.publicPort, 'POST', '/api/omnimuse/v1/commands', {
      host: publicHost, headers: { authorization: `Bearer ${authA.accessToken}` },
      body: {
        bindingId: pairA.json.binding.bindingId,
        commandKey: 'del-no-cap',
        command: 'agent.delegate',
        taskId: parentTaskId,
        attemptId: parentAttemptId,
        targetWorkerId: bobWorkerId,
        title: '子任務',
        prompt: '翻譯',
      },
    });
    assert.equal(delDenied.status, 403);
    assert.equal(delDenied.json.error, 'agent-to-agent-not-permitted-by-grant');

    // 3. Replace grant with agent_to_agent: true (maxAgentDepth: 1, maxAgentCallsPerHour: 1)
    await reqJson(srv.publicPort, 'POST', `/api/member/v1/grants/${g1.json.grant.grantId}/revoke`, {
      host: publicHost, headers: { origin: publicOrigin, cookie: bobCookie }, body: {},
    });
    const g2 = await reqJson(srv.publicPort, 'POST', '/api/member/v1/grants/propose', {
      host: publicHost, headers: { origin: publicOrigin, cookie: bobCookie },
      body: {
        workerId: bobWorkerId,
        borrowerMemberId: aliceId,
        capabilities: { submit_task: true, agent_to_agent: true, maxAgentDepth: 1, maxAgentCallsPerHour: 1 },
      },
    });
    await reqJson(srv.publicPort, 'POST', `/api/member/v1/grants/${g2.json.grant.grantId}/approve`, {
      host: publicHost, headers: { origin: publicOrigin, cookie: aliceCookie }, body: {},
    });

    const delOk = await reqJson(srv.publicPort, 'POST', '/api/omnimuse/v1/commands', {
      host: publicHost, headers: { authorization: `Bearer ${authA.accessToken}` },
      body: {
        bindingId: pairA.json.binding.bindingId,
        commandKey: 'del-ok-1',
        command: 'agent.delegate',
        taskId: parentTaskId,
        attemptId: parentAttemptId,
        targetWorkerId: bobWorkerId,
        title: '翻譯一段文字',
        prompt: '請翻成英文：你好世界',
      },
    });
    assert.equal(delOk.status, 200);
    assert.equal(delOk.json.crossMember, true);
    assert.equal(delOk.json.delegationDepth, 1);

    // 4. Hourly rate limit (maxAgentCallsPerHour: 1) blocks second call immediately
    const delRate = await reqJson(srv.publicPort, 'POST', '/api/omnimuse/v1/commands', {
      host: publicHost, headers: { authorization: `Bearer ${authA.accessToken}` },
      body: {
        bindingId: pairA.json.binding.bindingId,
        commandKey: 'del-rate-2',
        command: 'agent.delegate',
        taskId: parentTaskId,
        attemptId: parentAttemptId,
        targetWorkerId: bobWorkerId,
        title: '第二筆應被限流',
        prompt: '測試限流',
      },
    });
    assert.equal(delRate.status, 429);
    assert.equal(delRate.json.error, 'agent-delegate-hourly-rate-exceeded');

    // 5. Bob's Muse polls, claims, tries to delegate back to Alice (cycle blocked!), then completes
    const pollB = await reqJson(srv.publicPort, 'POST', '/api/omnimuse/v1/poll', {
      host: publicHost, headers: { authorization: `Bearer ${authB.accessToken}` },
      body: { bindingId: pairB.json.binding.bindingId },
    });
    assert.equal(pollB.json.queuedTasks.length, 1);
    const childTaskId = pollB.json.queuedTasks[0].taskId;
    const childAttemptId = pollB.json.queuedTasks[0].attemptId;
    assert.equal(pollB.json.queuedTasks[0].sourceTrust, 'delegated_member');

    await reqJson(srv.publicPort, 'POST', '/api/omnimuse/v1/commands', {
      host: publicHost, headers: { authorization: `Bearer ${authB.accessToken}` },
      body: {
        bindingId: pairB.json.binding.bindingId,
        commandKey: 'claim-b1',
        command: 'task.claim',
        taskId: childTaskId,
        attemptId: childAttemptId,
      },
    });

    const cycle = await reqJson(srv.publicPort, 'POST', '/api/omnimuse/v1/commands', {
      host: publicHost, headers: { authorization: `Bearer ${authB.accessToken}` },
      body: {
        bindingId: pairB.json.binding.bindingId,
        commandKey: 'cycle-back',
        command: 'agent.delegate',
        taskId: childTaskId,
        attemptId: childAttemptId,
        targetWorkerId: aliceWorkerId,
        title: '回頭循環',
        prompt: '應該被循環偵測擋下',
      },
    });
    assert.equal(cycle.status, 409);
    assert.equal(cycle.json.error, 'agent-delegate-cycle-detected');

    await reqJson(srv.publicPort, 'POST', '/api/omnimuse/v1/commands', {
      host: publicHost, headers: { authorization: `Bearer ${authB.accessToken}` },
      body: {
        bindingId: pairB.json.binding.bindingId,
        commandKey: 'done-b1',
        command: 'task.complete',
        taskId: childTaskId,
        attemptId: childAttemptId,
        summary: 'Hello World!',
      },
    });

    // 6. Alice's Muse receives delegatedResults on next poll
    const pollA2 = await reqJson(srv.publicPort, 'POST', '/api/omnimuse/v1/poll', {
      host: publicHost, headers: { authorization: `Bearer ${authA.accessToken}` },
      body: { bindingId: pairA.json.binding.bindingId },
    });
    assert.equal(pollA2.json.delegatedResults.length, 1);
    assert.equal(pollA2.json.delegatedResults[0].summary, 'Hello World!');
    srv.handler.memberStore.verifyIsolation = () => false;
    const fenced = await reqJson(srv.publicPort, 'POST', '/api/omnimuse/v1/poll', {
      host: publicHost, headers: { authorization: 'Bearer ' + authA.accessToken },
      body: { bindingId: pairA.json.binding.bindingId },
    });
    assert.deepEqual(fenced.json.delegatedResults, []);
  } finally {
    await srv.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('proxy.mjs exposes public /app and /api/member/v1/* while keeping /operator/* strictly private (404 on public)', async () => {
  const dir = makeTempDir('omnimuse-p2-proxy-');
  const privateOrigin = 'https://owner.example.ts.net:18545';
  const proxies = await startProxies({
    home: dir,
    privateOrigin,
    nativeOnly: true,
    identity: { login: 'owner@example.com', allowedIps: ['100.64.0.1'] },
    publicPort: 0,
    privatePort: 0,
  });

  try {
    const pubPort = proxies.publicServer.address().port;
    const privPort = proxies.privateServer.address().port;

    // Public /app returns 200 HTML with strict CSP
    const pubApp = await reqJson(pubPort, 'GET', '/app', { host: 'muse.omnikit.dpdns.org' });
    assert.equal(pubApp.status, 200);
    assert.match(String(pubApp.headers['content-security-policy']), /frame-ancestors 'none'/);

    // Public /api/member/v1/me without cookie returns 401
    const pubMe = await reqJson(pubPort, 'GET', '/api/member/v1/me', { host: 'muse.omnikit.dpdns.org' });
    assert.equal(pubMe.status, 401);

    // Public /operator/orchestrator and /operator/api/members MUST remain 404
    const pubOp = await reqJson(pubPort, 'GET', '/operator/orchestrator', { host: 'muse.omnikit.dpdns.org' });
    assert.equal(pubOp.status, 404);
    const pubOpMembers = await reqJson(pubPort, 'GET', '/operator/api/members', { host: 'muse.omnikit.dpdns.org' });
    assert.equal(pubOpMembers.status, 404);

    // Private /operator/api/members works for verified Tailscale owner
    const privMembers = await reqJson(privPort, 'GET', '/operator/api/members', {
      host: 'owner.example.ts.net:18545',
      headers: {
        'tailscale-user-login': 'owner@example.com',
        'x-forwarded-for': '100.64.0.1',
      },
    });
    assert.equal(privMembers.status, 200);
    assert.equal(privMembers.json.members[0].memberId, 'owner');
  } finally {
    await proxies.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('R1 R2 原生接單與排程鎖定連線，只有同身分能看舊協作，改主助理不沿用歷史', async t => {
  const { owner, pair, srv } = await teamFixture(t);
  const { nativeStore, ledger } = srv.handler;
  const connect = async (worker, who) => {
    nativeStore.confirmIdentity(worker.bindingId, 'fixture', who);
    assert.equal((await owner('native/team', { bindingId: worker.bindingId, enabled: true })).status, 200);
    assert.equal((await worker.cmd('team.connect')).status, 200);
    return (await worker.poll()).team;
  };
  const first = await pair({ workerId: 'omi' });
  await connect(first, 'A');
  const helper = await pair({ workerLabel: '新主持' });
  const root = await first.cmd('team.start', { goal: '整理會議紀錄', steps: [] });
  const ids = { taskId: root.json.taskId, attemptId: root.json.attemptId };
  assert.equal((await first.cmd('task.complete', { ...ids, summary: 'HISTORY_A' })).json.status, 'done');
  const body = { title: '測試', prompt: 'OLD_PENDING', requestedTarget: 'omi', expectedBindingId: first.bindingId };
  const old = (await owner('tasks', body)).json;
  const routine = (await owner('routines', { ...body, name: '早報', schedule: { type: 'daily', time: '08:30' } })).json.routine;
  const same = await pair({ workerId: 'omi', workerLabel: '新名稱' });
  assert.match(JSON.stringify((await connect(same, 'A')).recent), /HISTORY_A/);
  assert.equal(ledger.load().workers.omi.personalContextAllowed, true);
  const other = await pair({ workerId: 'omi', workerLabel: '新名稱' });
  assert.deepEqual((await connect(other, 'B')).recent, []);
  assert.equal(ledger.load().workers.omi.personalContextAllowed, false);
  assert.doesNotMatch(JSON.stringify(await other.poll()), /OLD_PENDING|HISTORY_A/);
  assert.equal((await other.cmd('task.claim', { taskId: old.task.taskId, attemptId: old.attempt.attemptId })).status, 403);
  assert.equal((await owner('tasks', body)).status, 409);
  await owner('routines/' + routine.routineId + '/run', {});
  assert.equal(ledger.listTasks().length, 2);
  assert.equal((await owner('native/primary', { workerId: helper.workerId, bindingId: helper.bindingId })).status, 200);
  assert.deepEqual((await connect(helper, 'A')).recent, []);
  assert.equal((await other.cmd('team.connect')).status, 403);
  const noShare = await helper.cmd('team.start', { goal: '整理會議', allowSharing: false,
    steps: [{ prompt: '摘要', criterion: '三項' }] });
  assert.equal(noShare.json.error, 'sharing-forbidden');
  assert.equal(ledger.listTasks().length, 2);
});

test('R3 R5 R6 原生實收、斷線重送、跨頁回答、修訂與排程資料邊界', async t => {
  const { owner, pair, srv } = await teamFixture(t);
  const { ledger } = srv.handler;
  const worker = await pair({ workerId: 'omi' });
  const helper = await pair({ workerId: 'muse-trial' });
  const sources = ['甲', '乙', '私人'].map(project => {
    const path = join(ledger.dataDir, project + '.md');
    writeFileSync(path, project + '_MARK');
    return { id: project, project: project === '私人' ? '*' : project, personalOnly: project === '私人', path, tags: [] };
  });
  writeFileSync(ledger.memoryConfigPath, JSON.stringify({ sources }));
  const body = { requestedTarget: 'omi', title: '合成報告', prompt: '整理報告', kind: 'background', projectPath: ledger.dataDir };
  const clean = text => {
    assert.doesNotMatch(text, /乙_MARK|私人_MARK/);
    assert.ok(!text.includes(ledger.dataDir));
  };
  const receive = async (who, pattern) => {
    const [entry] = (await who.poll()).queuedTasks;
    const ids = { taskId: entry.taskId, attemptId: entry.attemptId };
    const claim = await who.cmd('task.claim', ids, 'claim-' + entry.attemptId);
    assert.equal(claim.json.promptBody, entry.promptBody);
    clean(entry.promptBody);
    if (pattern) assert.match(entry.promptBody, pattern);
    else assert.doesNotMatch(entry.promptBody, /甲_MARK/);
    return ids;
  };
  const send = () => owner('tasks', { ...body, idempotencyKey: 'same' });
  const first = (await send()).json;
  assert.equal((await send()).json.task.taskId, first.task.taskId);
  assert.equal(ledger.listTasks().length, 1);
  const ids = await receive(worker);
  const taskPath = 'tasks/' + ids.taskId;
  const ask = question => worker.cmd('task.ask', { ...ids, requestId: 'same', question });
  await ask('第一題');
  const answer = (requestId, answer) => owner(taskPath + '/answer', { requestId, answer });
  assert.equal((await answer('same', '手機決定')).status, 200);
  const second = (await ask('第二題')).json.question;
  assert.notEqual(second.requestId, 'same');
  assert.ok((await answer('same', '舊桌機')).status >= 400);
  assert.equal(ledger.getTask(ids.taskId).pendingQuestion.question, '第二題');
  await answer(second.requestId, '第二決定');
  assert.doesNotMatch(JSON.stringify(await worker.poll()), /舊桌機/);
  await worker.cmd('task.complete', { ...ids, summary: '字'.repeat(2050) + '必要限制' });
  let current = ids;
  for (const feedback of ['改一', '改二']) {
    assert.equal((await owner(taskPath + '/revise', { feedback, baseAttemptId: current.attemptId })).status, 200);
    current = await receive(worker, /必要限制/);
    await worker.cmd('task.complete', { ...current, summary: '新版' });
  }
  assert.equal((await owner(taskPath + '/revise', { feedback: '過期', baseAttemptId: ids.attemptId })).status, 409);
  await owner('tasks', { ...body, project: '甲' });
  const from = await receive(worker, /甲_MARK/);
  const path = 'tasks/' + from.taskId;
  await owner(path + '/stop-confirm', { ...from, confirmed: true, uncertainExternalAction: false, progressShareable: true });
  assert.equal((await owner(path + '/handoff', { to: 'muse-trial' })).status, 200);
  await receive(helper);
  assert.equal((await worker.cmd('task.claim', from, 'claim-' + from.attemptId)).status, 409);
  const routine = (await owner('routines', { ...body, project: '甲', name: '早報', schedule: { type: 'daily', time: '08:30' } })).json.routine;
  await owner('routines/' + routine.routineId + '/run', {});
  const report = await receive(worker);
  await worker.cmd('task.complete', { ...report, summary: '已交付早報' });
  await owner('tasks', { ...body, prompt: '請提供 PDF 檔案' });
  const file = await receive(worker);
  const missing = await worker.cmd('task.complete', { ...file, summary: '已提供 PDF', verifiedArtifactId: 'self-reported' });
  assert.equal(missing.json.status, 'blocked');
  assert.equal(missing.json.disposition, 'blocked');
  const blocker = ledger.getAttentionInbox().blockers.find(b => b.taskId === file.taskId);
  assert.match(blocker.reason, /缺少已驗證/);
  assert.ok(blocker.nextStep);
  const blockedPath = 'tasks/' + file.taskId;
  await owner(blockedPath + '/stop-confirm', { ...file, confirmed: true,
    uncertainExternalAction: true, progressShareable: false });
  assert.equal((await owner(blockedPath + '/handoff', { to: 'muse-trial' })).status, 409);
  assert.equal((await owner(blockedPath + '/revise', { feedback: '重做', baseAttemptId: file.attemptId })).status, 409);
  assert.equal(ledger.getTask(file.taskId).attempts.length, 1);
  assert.doesNotMatch(JSON.stringify(await helper.poll()), /PDF/);
});

test('P1 單人首派鎖定連線與回應，輪詢、追問、接續與交件共用一筆工作', async t => {
  const { owner, pair, srv } = await teamFixture(t);
  const worker = await pair({ workerId: 'omi', previousPairing: null });
  const { nativeStore, ledger } = srv.handler;
  const { bindingId } = worker;
  for (const previousPairing of [null, bindingId]) {
    assert.equal((await owner('native/pair', { workerId: 'omi', previousPairing })).status, 409);
    assert.equal(nativeStore.getActiveBindingForWorker('omi').bindingId, bindingId);
  }
  const body = { requestedTarget: 'omi', expectedBindingId: bindingId, kind: 'background',
    requireReady: true, requireContact: true, allowSharing: false, includeMemory: false,
    title: '比較兩份報價', prompt: '甲每月 USD 50，乙每年 JPY 72000，保留原幣' };
  nativeStore.mutate(s => Object.assign(s.bindings[bindingId], {
    lastSignalAt: null, lastVerifiedReplyAt: null, lastPollAt: null,
  }));
  assert.equal((await owner('tasks', body)).status, 409);
  assert.equal(ledger.listTasks().length, 0);
  await worker.poll();
  const sent = (await owner('tasks', body)).json;
  assert.equal(sent.attempt.worker, 'omi');
  assert.ok(!sent.task.team);
  assert.equal(sent.task.allowSharing, false);
  const ids = { taskId: sent.task.taskId, attemptId: sent.attempt.attemptId };
  const [queued] = (await worker.poll()).queuedTasks;
  const claim = await worker.cmd('task.claim', ids);
  assert.equal(claim.json.promptBody, queued.promptBody);
  assert.match(queued.promptBody, /JPY 72000，保留原幣/);
  assert.equal((await worker.cmd('task.ask', { ...ids, requestId: 'period', question: '按年或按月？' })).status, 200);
  assert.equal((await owner('tasks/' + ids.taskId + '/answer', { requestId: 'period', answer: '按年比較' })).status, 200);
  assert.match(JSON.stringify(await worker.poll()), /按年比較/);
  const summary = '甲 USD 600，乙 JPY 72000，未計稅額';
  assert.equal((await worker.cmd('task.complete', { ...ids, summary })).json.status, 'done');
  const { tasks } = (await owner('tasks')).json;
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].attempts[0].summary, summary);
});

test('P2 source references stay private, pinned to content and recipient, including native claim', async t => {
  const { owner, pair, srv } = await teamFixture(t);
  const worker = await pair({ workerId:'omi' });
  const other = await pair({ workerLabel:'協助核對' });
  const body = { requestedTarget:worker.workerId, expectedBindingId:worker.bindingId,
    kind:'background', title:'合成比較', prompt:'ORIGINAL_PRIVATE_PROMPT', allowSharing:false, includeMemory:false };
  const root = (await owner('tasks',body)).json;
  const ids = {taskId:root.task.taskId, attemptId:root.attempt.attemptId};
  assert.equal((await worker.cmd('task.claim',ids)).status,200);
  assert.equal((await worker.cmd('task.complete',{...ids,summary:'FIRST_ONLY\n原幣 USD'})).status,200);
  const library = async () => (await owner('tasks')).json.library;
  const version = (await library()).versions[ids.attemptId].id;
  const reference = {...body,prompt:'另開摘要',sourceVersion:version};
  assert.equal((await owner('tasks',{...reference,allowSharing:true})).status,409);
  assert.equal((await owner('tasks',{...reference,requestedTarget:other.workerId,expectedBindingId:other.bindingId})).status,409);
  assert.equal((await owner('tasks',{...reference,sourceVersion:'missing'})).status,409);
  const revise = {target:worker.workerId,expectedBindingId:worker.bindingId,version,
    feedback:'換新版本',baseAttemptId:ids.attemptId,live:false};
  const url = 'tasks/'+ids.taskId+'/revise';
  const revised = (await owner(url,revise)).json;
  assert.equal((await owner(url,revise)).status,409);
  assert.equal((await owner('library',{action:'adopt',version,currentAttemptId:ids.attemptId,adoptionKey:null,lines:[0]})).status,409);
  const next = {...ids,attemptId:revised.attempt.attemptId};
  await worker.cmd('task.claim',next);
  assert.equal((await worker.cmd('task.complete',{...next,summary:'SECOND_ONLY'})).status,200);
  const child = (await owner('tasks',reference)).json;
  const claim = await worker.cmd('task.claim',{taskId:child.task.taskId,attemptId:child.attempt.attemptId});
  assert.match(claim.json.promptBody,/FIRST_ONLY/);
  assert.doesNotMatch(claim.json.promptBody,/ORIGINAL_PRIVATE_PROMPT|SECOND_ONLY/);
  assert.equal((await other.poll()).queuedTasks.length,0);
  await pair({workerId:'omi'});
  assert.equal((await owner('tasks',reference)).status,409);
  assert.equal(srv.handler.ledger.listTasks().length,2);
});

const role = ({workerId,bindingId}) => ({workerId,bindingId});
async function roomFixture(t) {
  const f = await teamFixture(t);
  const host = await f.pair({workerId:'omi'});
  const speaker = await f.pair({workerId:'muse-trial',automatic:false});
  const create = extra => f.owner('rooms',{action:'create',project:'測試專案',topic:'請核對',
    host:role(host),speakers:[role(speaker)],guests:[],budget:3,confirmShare:true,...extra});
  const change = ({id,revision},action,extra) => f.owner('rooms',{id,revision,action,...extra});
  const latest = async () => (await f.owner('status')).json.rooms[0];
  const claim = async worker => {
    const [job] = (await worker.poll()).queuedTasks;
    assert.ok(job);
    const ids = {taskId:job.taskId,attemptId:job.attemptId};
    const receipt = await worker.cmd('task.claim',ids);
    assert.equal(receipt.status,200);
    return {...ids,prompt:receipt.json.promptBody};
  };
  return {...f,host,speaker,create,change,latest,claim};
}

test('P3 explicit reviewers stay out of automatic teams, discussion limits, decisions and pinned host', async t => {
  const {owner,host,speaker,create,change,latest,claim} = await roomFixture(t);
  assert.deepEqual((await owner('status')).json.teamHelperIds,[]);
  assert.equal((await create({confirmShare:false})).status,409);
  assert.equal((await create({host:role(speaker)})).status,409);
  assert.equal((await create({})).status,200);
  const room = await latest();
  assert.equal((await change(room,'note',{note:'核對期限'})).status,200);
  assert.equal((await change(room,'round')).status,409);
  assert.equal((await change(await latest(),'round',{speaker:'absent'})).status,409);
  for (const vote of ['異議','同意']) {
    assert.equal((await change(await latest(),'round',{speaker:speaker.workerId})).status,200);
    const {prompt,...ids} = await claim(speaker);
    assert.match(prompt,/核對期限/);
    assert.doesNotMatch(prompt,/有疑慮/);
    assert.equal((await speaker.cmd('task.complete',{...ids,summary:'審查：'+vote+'\n有疑慮'})).status,200);
  }
  const reviewed=await latest();
  assert.equal(reviewed.round,2);
  assert.equal((await change(reviewed,'round')).status,409);
  assert.equal((await change(reviewed,'integrate')).status,409);
  const decision={responseId:reviewed.objections[0],decision:'accept'};
  assert.equal((await change(reviewed,'resolve',decision)).status,409);
  assert.equal((await change(reviewed,'resolve',{...decision,reason:'請標記待查'})).status,200);
  const ready=await latest();
  assert.equal((await change(ready,'integrate')).status,200);
  assert.equal((await change(ready,'integrate')).status,409);
  const {prompt,...ids}=await claim(host);
  assert.match(prompt,/有疑慮/);
  assert.match(prompt,/請標記待查/);
  assert.equal((await host.cmd('task.complete',{...ids,summary:'期限待查'})).status,200);
  assert.equal((await owner('tasks')).json.tasks.length,3);
});

test('P3 room budget, stale role, grant withdrawal and closing fence outstanding claims', async t => {
  const {owner,srv,speaker,create,change,latest,claim} = await roomFixture(t);
  const second=srv.handler.nativeStore.getActiveBindingForWorker('omi');
  await create({budget:2});
  const first=await latest();
  const store=srv.handler.nativeStore;
  const setHost=status=>store.mutate(s=>{s.bindings[second.bindingId].status=status;});
  setHost('revoked');
  assert.equal((await change(first,'round')).status,409);
  setHost('ready');
  assert.equal((await change(first,'round')).status,200);
  setHost('revoked');
  assert.deepEqual((await speaker.poll()).queuedTasks,[]);
  setHost('ready');
  const {prompt,...ids}=await claim(speaker);
  assert.equal((await speaker.cmd('task.complete',{...ids,summary:'審查：同意\n日期正確'})).status,200);
  assert.equal((await change(await latest(),'round')).status,409);
  assert.equal((await owner('tasks')).json.tasks.length,1);
  await change(await latest(),'close');
  await create({});
  await change(await latest(),'round');
  const [job]=(await speaker.poll()).queuedTasks;
  const replay=()=>speaker.cmd('task.claim',{taskId:job.taskId,attemptId:job.attemptId},'room-claim');
  assert.equal((await replay()).status,200);
  assert.equal((await change(await latest(),'close')).status,200);
  assert.equal((await replay()).status,409);
  assert.equal((await speaker.poll()).stopRequests[0].taskId,job.taskId);
});

test('P3 fixed excerpt, two independent friends, withdrawn and superseded invitations, protected adoption', async t => {
  const {owner,publicHost,srv,create,change,latest,host,claim}=await roomFixture(t);
  async function joinGuest(label) {
    const invite=await owner('members/invites',{label});
    const headers={origin:'https://'+publicHost};
    const guest=(path,body)=>reqJson(srv.publicPort,body?'POST':'GET','/api/member/v1/'+path,{host:publicHost,headers,body});
    const res=await guest('redeem',{code:invite.json.code,displayName:label});
    headers.cookie=extractCookie(res.headers['set-cookie']);
    return {id:res.json.member.memberId, invites:async()=>(await guest('me')).json.reviews,
      review:(room,vote)=>guest('reviews',{id:room.id,version:room.version,vote,comment:label+'的意見'})};
  }
  const a=await joinGuest('甲'),b=await joinGuest('乙'),c=await joinGuest('丙');
  const ledger=srv.handler.ledger;
  const {task,attempt}=ledger.submitTask({requestedTarget:'omi',kind:'background',title:'秘密主旨',prompt:'秘密指示'});
  const done=ledger.recordAttemptUpdate(task.taskId,attempt.attemptId,{status:'done',summary:'秘密段落\n僅此句公開'});
  const version=versionOf(done.attempt);
  const spec={version,guests:[a.id,b.id,c.id],speakers:[],lines:[1]};
  assert.equal((await create({...spec,lines:[]})).status,409);
  assert.equal((await create({...spec,lines:[2]})).status,409);
  assert.equal((await create(spec)).status,200);
  const r=await latest();
  const setPrivate=value=>ledger.submitBatch(state=>{
    state.tasks.find(t=>t.taskId===task.taskId).allowSharing=!value;
  });
  setPrivate(true);
  assert.deepEqual(await a.invites(),[]);
  assert.ok((await a.review(r,'object')).status>=400);
  setPrivate(false);
  assert.equal((await a.invites())[0].excerpt,'第 2 段　僅此句公開');
  assert.equal((await a.review(r,'object')).status,200);
  assert.equal((await a.review(r,'agree')).status,409);
  assert.doesNotMatch(JSON.stringify(await b.invites()),/秘密|甲的意見|測試專案/);
  assert.equal((await b.review(r,'agree')).status,200);
  assert.equal((await change(await latest(),'revoke',{memberId:c.id})).status,200);
  assert.deepEqual(await c.invites(),[]);
  assert.ok((await c.review(r,'agree')).status>=400);
  const adopt=()=>owner('library',{action:'adopt',version,currentAttemptId:attempt.attemptId,lines:[1],
    adoptionKey:null});
  assert.equal((await adopt()).status,409);
  const pending=await latest();
  assert.equal((await change(pending,'integrate')).status,409);
  await change(pending,'resolve',{responseId:pending.objections[0],decision:'reject',reason:'另有依據'});
  assert.equal((await change(await latest(),'integrate')).status,200);
  assert.deepEqual(await a.invites(),[]);
  const {prompt,...ids}=await claim(host);
  assert.doesNotMatch(prompt,/秘密/);
  assert.match(prompt,/甲的意見/);
  assert.match(prompt,/乙的意見/);
  assert.equal((await adopt()).status,409);
  await host.cmd('task.complete',{...ids,summary:'已整合'});
  assert.equal((await adopt()).status,200);
  assert.equal((await create(spec)).status,200);
  const next=await latest();
  ledger.requestRevision(task.taskId,{feedback:'修改'});
  assert.deepEqual(await a.invites(),[]);
  assert.ok((await a.review(next,'agree')).status>=400);
});

test('P3 withdrawal cancels automatic queues without cancelling direct work or transferring project roles', async t => {
  const {owner,host,speaker,create,change,latest,claim,pair}=await roomFixture(t);
  const consent=enabled=>owner('native/automatic',{...role(speaker),enabled});
  const body={title:'摘要',prompt:'公開摘要',kind:'background',live:true};
  assert.equal((await owner('route',body)).json.decision.target,host.workerId);
  assert.equal((await owner('route',{...body,live:false})).json.decision.target,host.workerId);
  assert.equal((await consent(true)).status,200);
  assert.equal((await owner('route',{...body,allowSharing:false})).json.decision.target,host.workerId);
  const auto=(await owner('tasks',body)).json;
  assert.equal(auto.attempt.worker,speaker.workerId);
  const direct=(await owner('tasks',{...body,requestedTarget:speaker.workerId})).json;
  assert.equal((await consent(false)).status,200);
  assert.equal((await owner('tasks/'+auto.task.taskId)).json.task.status,'cancelled');
  const {prompt,...ids}=await claim(speaker);
  assert.equal(ids.taskId,direct.task.taskId);
  await speaker.cmd('task.complete',{...ids,summary:'指定完成'});
  assert.equal((await create({})).status,200);
  const room=await latest();
  assert.equal((await change(room,'round')).status,200);
  const {prompt:question,...review}=await claim(speaker);
  assert.match(question,/請獨立審閱/);
  await speaker.cmd('task.complete',{...review,summary:'審查：同意\n核對完成'});
  const replacement=await owner('native/add',{workerLabel:'未完成連接'});
  assert.equal((await owner('native/primary',role(replacement.json.binding))).status,409);
  const newPrimary=await pair({workerLabel:'新主助理',automatic:false});
  assert.equal((await owner('native/primary',role(newPrimary))).status,200);
  assert.equal((await change(await latest(),'integrate')).status,200);
  assert.equal((await host.poll()).queuedTasks.length,1);
  assert.deepEqual((await newPrimary.poll()).queuedTasks,[]);
});

test('P3 source re-pairing blocks a pending excerpt and stale claim without changing the host', async t => {
  const {srv,pair,create,change,latest,speaker}=await roomFixture(t);
  const author=await pair({workerLabel:'撰稿',automatic:false});
  const ledger=srv.handler.ledger;
  const {task,attempt}=ledger.submitTask({requestedTarget:author.workerId,kind:'background',title:'原件',prompt:'摘要'});
  const done=ledger.recordAttemptUpdate(task.taskId,attempt.attemptId,{status:'done',summary:'原帳號的摘要'});
  assert.equal((await create({version:versionOf(done.attempt),lines:[0]})).status,200);
  await change(await latest(),'round');
  const [job]=(await speaker.poll()).queuedTasks;
  assert.match(job.promptBody,/原帳號的摘要/);
  srv.handler.nativeStore.createPairing({workerId:author.workerId});
  assert.equal((await latest()).unavailable,true);
  assert.deepEqual((await speaker.poll()).queuedTasks,[]);
  assert.equal((await speaker.cmd('task.claim',{taskId:job.taskId,attemptId:job.attemptId})).status,409);
  await change(await latest(),'close');
  assert.equal(ledger.getTask(job.taskId).status,'cancelled');
});

test('P4 poll, claim and receipt replay recheck scope and remove a forgotten rule without forwarding it',async t=>{
  const {owner,pair,srv}=await teamFixture(t);
  const who=await pair({workerId:'omi'});
  const desk=async()=>(await owner('status')).json.desk;
  const apply=async data=>owner('desk',{revision:(await desk()).revision,...data});
  const pin=role(who);
  const rule={action:'rule',confirm:true,scope:'project',field:'格式',days:1,project:'甲',value:'ONLY_SCOPE',...pin};
  assert.equal((await apply(rule)).status,200);
  const receipt=(await apply({action:'preview',project:'甲',...pin})).json;
  const body={requestedTarget:'omi',expectedBindingId:who.bindingId,project:'甲',kind:'background',
    title:'合成',prompt:'計算',requireContact:true,workspace:receipt,allowSharing:false,live:true};
  assert.equal((await owner('tasks',{...body,project:'乙'})).status,409);
  assert.equal((await owner('tasks',{...body,allowSharing:true})).status,409);
  assert.equal((await owner('tasks',body)).status,201);
  const [job]=(await who.poll()).queuedTasks;
  assert.match(job.promptBody,/ONLY_SCOPE/);
  const claim=()=>who.cmd('task.claim',{taskId:job.taskId,attemptId:job.attemptId},'p4-claim');
  assert.match((await claim()).json.promptBody,/ONLY_SCOPE/);
  assert.doesNotMatch(JSON.stringify(srv.handler.nativeStore.load().receipts),/ONLY_SCOPE/);
  assert.equal((await apply({action:'forget',id:receipt.sources[0],confirm:true})).status,200);
  const replay=await claim();
  assert.equal(replay.status,200);
  assert.doesNotMatch(replay.json.promptBody,/ONLY_SCOPE/);
  assert.doesNotMatch(JSON.stringify(srv.handler.ledger.load()),/ONLY_SCOPE/);
  assert.equal((await owner('tasks',body)).status,409);
});

test('P4 移轉排程禁止暫停時補做，啟用與送出都要重新核對原連線',async t=>{
  const {owner,pair,srv}=await teamFixture(t);
  const original=await pair({workerId:'omi'});
  const {routines,nativeStore,ledger}=srv.handler;
  const r=routines.create({enabled:false,requestedTarget:'omi',expectedBindingId:original.bindingId,
    name:'合成',prompt:'測試',schedule:{type:'interval',intervalMinutes:30}},Date.now(),'transfer-test');
  const endpoint='routines/'+r.routineId;
  const enable=()=>owner(endpoint+'/toggle',{enabled:true});
  const run=()=>owner(endpoint+'/run',{});
  assert.equal((await run()).status,409);
  assert.equal((await enable()).status,200);
  nativeStore.createPairing({workerId:'omi'});
  const result=await run();
  assert.equal(result.status,200);
  assert.equal(result.json.triggered,false);
  assert.equal(result.json.reason,'route-refused');
  assert.equal((await owner(endpoint+'/toggle',{enabled:false})).status,200);
  assert.equal((await enable()).status,409);
  assert.equal(routines.get(r.routineId).enabled,false);
  assert.deepEqual(ledger.listTasks(),[]);
});

test('D04.03 補充只回到原接單者，採用與拒絕保留理由，重送與舊畫面不覆寫', async t => {
  const {owner,pair} = await teamFixture(t);
  const worker = await pair({workerId:'omi'});
  const other = await pair({workerLabel:'另一位',automatic:false});
  const root = (await owner('tasks',{requestedTarget:'omi',expectedBindingId:worker.bindingId,
    title:'合成研究',prompt:'只核對原表',allowSharing:false,includeMemory:false,kind:'background',live:false})).json;
  const ids = {taskId:root.task.taskId,attemptId:root.attempt.attemptId};
  const path='tasks/'+ids.taskId+'/supplement';
  const request={...ids,id:crypto.randomUUID(),text:'核對原幣',previous:null,bindingId:worker.bindingId};
  assert.equal((await owner(path,request)).status,409);
  assert.equal((await worker.cmd('task.claim',ids)).status,200);
  assert.equal((await owner(path,{...request,bindingId:other.bindingId})).status,409);
  for (let i=0;i<2;i++) assert.equal((await owner(path,request)).status,200);
  assert.equal((await owner(path,{...request,text:'更動'})).status,409);
  assert.equal((await owner(path,{...request,id:crypto.randomUUID()})).status,409);
  assert.equal(JSON.stringify(await other.poll()).includes('核對原幣'),false);
  const [resume]=(await worker.poll()).resumedTasks;
  assert.deepEqual(resume.supplements.map(s=>s.text),['核對原幣']);
  assert.equal((await worker.cmd('task.complete',{...ids,summary:'提前完成'})).status,409);
  const decision={...ids,supplement:{id:request.id,status:'accepted',reason:'保留原欄'}};
  assert.equal((await other.cmd('task.progress',decision)).status,403);
  assert.equal((await worker.cmd('task.progress',decision)).status,200);
  assert.equal((await worker.cmd('task.progress',decision)).status,409);
  assert.equal((await owner(path,{...request,withdraw:true})).status,409);
  const second={...request,id:crypto.randomUUID(),previous:request.id,text:'找出額外來源'};
  assert.equal((await owner(path,second)).status,200);
  assert.equal((await worker.cmd('task.progress',{...ids,supplement:{id:second.id,status:'declined',reason:'沒有授權'}})).status,200);
  const third={...request,id:crypto.randomUUID(),previous:second.id,text:'額外說明'};
  assert.equal((await owner(path,third)).status,200);
  assert.equal((await owner(path,{...third,withdraw:true})).status,200);
  assert.equal((await worker.poll()).resumedTasks.length,0);
  assert.equal((await worker.cmd('task.complete',{...ids,summary:'已保留原欄'})).status,200);
  const [task]=(await owner('tasks')).json.tasks;
  assert.equal(task.prompt,'只核對原表');
  assert.deepEqual(task.attempts[0].supplements.map(s=>s.status),['accepted','declined','withdrawn']);
  assert.equal((await owner(path,third)).status,409);
});

test('D09.06 同步草稿維持兩端版本，隔離專案、助理、換綁與一般查詢',async t=>{
  const {owner,pair}=await teamFixture(t);
  const {bindingId}=await pair({workerId:'omi'});
  const draft={workerId:'omi',bindingId,project:'甲',action:'save-draft',text:'手機未完成',privateOnly:true};
  const save=patch=>owner('drafts',{...draft,...patch});
  const first=await save({});
  assert.equal(first.status,200);
  const id=first.json.drafts[0].id;
  assert.equal((await save({})).json.drafts.length,1);
  assert.equal((await save({text:'桌機未完成'})).json.drafts.length,2);
  assert.deepEqual((await save({action:'list',project:'乙'})).json.drafts,[]);
  assert.equal((await save({workerId:'muse-trial'})).status,409);
  assert.equal((await owner('library',draft)).status,409);
  assert.doesNotMatch(JSON.stringify((await owner('tasks')).json),/未完成/);
  assert.equal((await save({action:'remove-draft',id})).status,409);
  assert.deepEqual((await save({action:'remove-draft',id,confirm:true})).json.drafts.map(d=>d.text),['桌機未完成']);
  const fresh=await pair({workerId:'omi'});
  assert.equal((await save({action:'list'})).status,409);
  assert.deepEqual((await save({bindingId:fresh.bindingId,action:'list'})).json.drafts,[]);
});

test('D10.09 D11.06 同步資料由本人控制，舊畫面不能清除新資料或改選主助理',async t=>{
  const {owner,pair,srv}=await teamFixture(t);
  const store=srv.handler.nativeStore;
  const {workerId,bindingId}=await pair({workerId:'omi'});
  const sync=()=>store.confirmIdentity(bindingId,'fixture','first',{name:'合成助理',description:'私人簡介'});
  sync();
  const profile=()=>store.ownerProfiles()[bindingId];
  const previous=profile().syncedAt;
  const request={workerId,bindingId,previous,enabled:false,confirm:true};
  assert.equal((await owner('native/profile-sync',{...request,previous:'stale'})).status,409);
  assert.equal((await owner('native/profile-sync',{...request,confirm:false})).status,409);
  assert.equal(profile().description,'私人簡介');
  assert.ok(store.setOwnerAlias(bindingId,'本機名稱',''));
  assert.equal((await owner('native/profile-sync',request)).status,200);
  sync();
  assert.deepEqual(profile(),{alias:'本機名稱'});
  assert.equal(store.getBinding(bindingId).status,'ready');
  assert.equal((await owner('native/profile-sync',{...request,previous:null,enabled:true})).status,200);
  assert.equal(profile().name,undefined);
  sync();
  assert.equal(profile().name,'合成助理');
  const other=await pair({workerLabel:'新助理',automatic:false});
  const choose={workerId:other.workerId,bindingId:other.bindingId,previousPrimary:workerId};
  assert.equal((await owner('native/primary',{...choose,previousBinding:'stale'})).status,409);
  assert.equal((await owner('native/primary',{...choose,previousBinding:bindingId})).status,200);
  assert.equal((await owner('native/primary',{...choose,previousBinding:bindingId})).status,409);
});

test('D10.07 空白工作區首位自有且未出借的助理成為主助理，後續接入與重連不搶角色',async t=>{
  const {owner,pair,srv}=await teamFixture(t);
  const first=await pair({workerLabel:'首位連接',automatic:false});
  const view=async()=> (await owner('status')).json;
  const initial=await view();
  assert.equal(initial.primaryWorkerId,first.workerId);
  assert.equal(initial.workers[first.workerId].personalContextAllowed,false);
  assert.equal(initial.workers[first.workerId].lendable,false);
  assert.ok(!initial.nativeBindings.find(b=>b.bindingId===first.bindingId).automatic);
  const second=await pair({workerId:'omi',automatic:false});
  assert.equal((await view()).primaryWorkerId,first.workerId);
  assert.equal((await owner('native/primary',{workerId:second.workerId,bindingId:second.bindingId})).status,200);
  srv.handler.nativeStore.revokeBinding(second.bindingId);
  await pair({workerLabel:'後續接入',automatic:false});
  assert.equal((await view()).primaryWorkerId,second.workerId);
});

test('D03 D07 D14 D15 來源交辦限定單一接收者，建單、接單與回執重播均重核版本及授權',async t=>{
  let allowed=false, text='SYNTHETIC_PRIVATE_SOURCE', onRead;
  const reader={
    authorized:scope=>scope.purpose==='preview' || allowed,
    list:()=>({}),
    read:scope=>{
      onRead?.();
      return {...scope,item:{...scope,createdAt:1,readable:true,dispatchable:true,title:'測試來源',text}};
    }
  };
  const {owner,pair,srv}=await teamFixture(t,{muse:reader});
  const worker=await pair({workerId:'omi'});
  const other=await pair({workerLabel:'另一位'});
  srv.handler.nativeStore.confirmIdentity(worker.bindingId,'fixture','one');
  const ref={source:'muse',kind:'unfinished',days:null,id:'work1',version:'v1'};
  const preview=await owner('sources',{action:'read',workerId:worker.workerId,bindingId:worker.bindingId,...ref});
  assert.equal(preview.status,200);
  const body={requestedTarget:worker.workerId,expectedBindingId:worker.bindingId,includeMemory:false,allowSharing:false,
    title:'整理',prompt:'提出建議',kind:'background',requireContact:true,requireReady:true,live:false,
    sourcePin:{...ref,fingerprint:preview.json.fingerprint},idempotencyKey:'synthetic-source'};
  assert.equal((await owner('tasks',body)).status,409);
  allowed=true;
  for (const extra of [{allowSharing:true},{teamMode:'smart'},{includeMemory:true},{project:'別案'},
    {requestedTarget:other.workerId,expectedBindingId:other.bindingId}])
    assert.equal((await owner('tasks',{...body,...extra})).status,409);
  assert.equal(srv.handler.ledger.listTasks().length,0);
  const created=await owner('tasks',body);
  assert.equal(created.status,201);
  assert.equal((await owner('tasks',body)).json.deduplicated,true);
  const ids={taskId:created.json.task.taskId,attemptId:created.json.attempt.attemptId};
  assert.doesNotMatch(JSON.stringify(await worker.poll()),/SYNTHETIC_PRIVATE/);
  assert.doesNotMatch(JSON.stringify(srv.handler.ledger.load()),/SYNTHETIC_PRIVATE/);
  const claim=()=>worker.cmd('task.claim',ids,'claim:one');
  assert.equal((await worker.cmd('task.claim',{...ids,taskId:[ids.taskId]},'claim:bad')).status,400);
  onRead=()=>{allowed=false;};
  assert.equal((await claim()).status,409);
  assert.equal(srv.handler.ledger.getTask(ids.taskId).status,'queued');
  onRead=null;allowed=true;text='changed';
  assert.equal((await claim()).status,409);
  text='SYNTHETIC_PRIVATE_SOURCE';
  const first=await claim();
  assert.equal(first.status,200);
  assert.match(first.json.promptBody,/SYNTHETIC_PRIVATE_SOURCE/);
  assert.match((await claim()).json.promptBody,/SYNTHETIC_PRIVATE_SOURCE/);
  assert.doesNotMatch(JSON.stringify(srv.handler.nativeStore.load().receipts),/SYNTHETIC_PRIVATE_SOURCE/);
  allowed=false;
  assert.equal((await claim()).status,409);
  assert.equal((await owner('tasks/'+ids.taskId+'/handoff',{to:other.workerId})).status,409);
  assert.equal((await worker.cmd('task.complete',{...ids,summary:'測試完成'})).status,200);
  const ledger=srv.handler.ledger;
  ledger.bindingForWorker=()=>({bindingId:'replaced'});
  assert.throws(()=>ledger.requestRevision(ids.taskId,{feedback:'調整內容'}),/指定來源限原連線/);
});

test('D10.09 D14 paused intake fences claims, long native delivery keeps attachments, revocation is repeatable',async t=>{
  const {owner,pair,srv}=await teamFixture(t);
  const w=await pair({workerId:'omi'});
  const who={workerId:w.workerId,bindingId:w.bindingId};
  const {json:{task,attempt}}=await owner('tasks',{title:'長文',prompt:'整理報告',requestedTarget:'omi'});
  const ids={taskId:task.taskId,attemptId:attempt.attemptId};
  assert.equal((await owner('native/intake',{...who,paused:true})).status,200);
  assert.deepEqual((await w.poll()).queuedTasks,[]);
  assert.equal((await w.cmd('task.claim',ids)).status,409);
  assert.equal((await owner('native/intake',{...who,paused:false})).status,200);
  assert.equal((await w.cmd('task.claim',ids)).status,200);
  await owner('native/intake',{...who,paused:true});
  assert.equal((await w.cmd('task.complete',{...ids,summary:'x'.repeat(64001)})).status,409);
  const summary='內容'.repeat(3000)+'尾端限制';
  const attachments=[{name:'附錄.txt',mime:'text/plain',previewText:'資料表'},{name:'bad.svg',mime:'image/svg+xml'}];
  assert.equal((await w.cmd('task.complete',{...ids,summary,attachments})).status,200);
  const saved=srv.handler.ledger.getTask(task.taskId).attempts[0];
  assert.equal(saved.summary,summary);
  assert.deepEqual(saved.attachments.map(a=>a.name),['附錄.txt']);
  for(let i=0;i<2;i++) assert.equal((await owner('native/bindings/'+w.bindingId+'/revoke',{})).status,200);
  assert.equal((await owner('status')).status,200);
  assert.equal(srv.handler.ledger.getTask(task.taskId).attempts[0].summary,summary);
});

test('D03.01 D04.01 D10.06 history anchor and delivery require live permission, exact content, author and original binding',async t=>{
  let sentAt=1, allowed=true, role='assistant', original='交辦來源', answer='核對結果';
  const reader={list:()=>({}),authorized:()=>allowed,read:scope=>({...scope,item:{...scope,createdAt:scope.id==='initial'?1:sentAt,readable:true,
    complete:true,dispatchable:true,title:'來源',role,text:scope.id==='initial'?original:answer}})};
  const {owner,pair,srv}=await teamFixture(t,{muse:reader});
  const w=await pair({workerId:'omi'});
  srv.handler.nativeStore.confirmIdentity(w.bindingId,'fixture','one');
  const ref={source:'muse',kind:'history',days:null,id:'initial',version:'v1'};
  const pin=await owner('sources',{action:'read',workerId:'omi',bindingId:w.bindingId,...ref});
  const {json:{task,attempt}}=await owner('tasks',{requestedTarget:'omi',expectedBindingId:w.bindingId,
    includeMemory:false,allowSharing:false,title:'工作',prompt:'核對',kind:'background',requireContact:true,requireReady:true,
    sourcePin:{...ref,fingerprint:pin.json.fingerprint}});
  const ids={taskId:task.taskId,attemptId:attempt.attemptId};
  const check=mode=>owner('native/conversation',{...ids,mode});
  assert.equal((await check('origin')).json.text,original);
  const claim=await w.cmd('task.claim',ids);
  assert.equal(claim.status,200);
  const since=Date.parse(claim.json.deliveryOptions.claimedAt);
  assert.ok(Number.isFinite(since));
  const bad=await w.cmd('task.complete',{...ids,summary:answer,nativeMessage:{id:'sent'}});
  assert.equal(bad.status,409);
  assert.equal(bad.json.error,'invalid-native-message');
  const payload={...ids,summary:answer,nativeMessage:{id:'sent',version:'v2'}};
  for (let i=0;i<2;i++) {
    const done=await w.cmd('task.complete',payload,'same-completion');
    assert.equal(done.status,200);
    assert.equal(done.json.nativeMessageStatus,'recorded-unverified');
  }
  sentAt=since-1;
  assert.equal((await check('receipt')).status,409);
  const alerts=async()=> (await owner('tasks')).json.library.notices.filter(n=>n.taskId===ids.taskId && n.level===2);
  assert.equal((await alerts()).length,1);
  sentAt=since;
  assert.equal((await check('receipt')).json.text,answer);
  assert.equal((await alerts()).length,0);
  role='user';
  assert.equal((await check('receipt')).status,409);
  role='assistant';answer='被改過';original='變更來源';
  assert.equal((await check('receipt')).status,409);
  assert.equal((await check('origin')).status,409);
  answer='核對結果';allowed=false;
  assert.equal((await check('receipt')).status,409);
  allowed=true;
  await pair({workerId:'omi'});
  assert.equal((await check('receipt')).status,409);
});

test('D05.04 D07.01 D14.12 quota fencing, original bytes, version isolation, usage, backup and restore',async t=>{
  const {owner,pair,srv}=await teamFixture(t);
  const w=await pair({workerId:'omi'});
  const who={workerId:w.workerId,bindingId:w.bindingId};
  srv.handler.nativeStore.confirmIdentity(w.bindingId,'fixture','stable');
  const usage=(await owner('status')).json.workerUsage.omi;
  const update={...who,previous:usage.cap,cap:5};
  assert.equal((await owner('native/limit',update)).status,200);
  assert.equal((await owner('native/limit',update)).status,409);
  const {json:{task,attempt}}=await owner('tasks',{requestedTarget:'omi',title:'附件',prompt:'整理'});
  const ids={taskId:task.taskId,attemptId:attempt.attemptId};
  await w.cmd('task.claim',ids);
  const contentBase64=Buffer.from('品名,數量\n香蕉,10').toString('base64');
  const file={id:'csv',name:'明細.csv',mime:'text/csv',contentBase64};
  const done=await w.cmd('task.complete',{...ids,summary:'已核對',attachments:[file,{...file,id:'dup'}]});
  assert.equal(done.status,200);
  const saved=srv.handler.ledger.getTask(task.taskId).attempts[0];
  assert.equal(saved.attachments.length,1);
  assert.ok(!JSON.stringify(saved).includes(contentBase64));
  const query={action:'read',version:versionOf(saved),id:'csv'};
  assert.equal((await owner('originals',query)).json.content,contentBase64);
  assert.equal((await owner('originals',{...query,version:'wrong'})).status,409);
  assert.equal((await owner('originals',{action:'usage'})).json.count,1);
  assert.equal((await owner('originals',{...query,action:'archive'})).status,409);
  assert.equal((await owner('originals',{...query,action:'archive',confirm:true})).status,200);
  assert.equal((await owner('originals',query)).status,409);
  assert.equal((await owner('originals',{action:'usage'})).json.files[0].archived,true);
  const payload={action:'export',revision:0};
  assert.ok(!JSON.stringify((await owner('transfer',payload)).json).includes(contentBase64));
  const data=(await owner('transfer',{...payload,includeAttachments:true})).json;
  assert.equal((await owner('originals',{...query,action:'restore',confirm:true})).status,200);
  assert.equal((await owner('originals',query)).json.content,contentBase64);
  assert.equal(data.archive[0].attachments[0].contentBase64,contentBase64);
  const next=await teamFixture(t);
  assert.equal((await next.owner('transfer',{action:'restore',confirm:true,revision:0,data})).status,200);
  const desk=(await next.owner('status')).json.desk;
  assert.equal(desk.archive[0].attachments[0].contentBase64,undefined);
  const restored={action:'restored',archive:0,index:0,sha256:desk.archive[0].attachments[0].sha256};
  assert.equal((await next.owner('originals',restored)).json.content,contentBase64);
  assert.equal((await next.owner('originals',{...restored,sha256:'changed'})).status,409);
  assert.equal(desk.recognized[0].key,srv.handler.nativeStore.getBinding(w.bindingId).identityKey);
  assert.equal(next.srv.handler.nativeStore.listBindings().length,0);
});

test('D03.01 私人交件逐次核對原生訊息，不預讀、不把同文當回執', async t => {
  let allowed=true, unavailable=false, reads=0;
  const summary='行程確認\n約在下午';
  const item={kind:'history',id:'one',version:'v1',title:'行程確認',role:'assistant',complete:true,readable:true};
  const items=[item];
  let text=summary;
  const reader={
    authorized:()=>allowed,
    list:scope=>{
      if (unavailable==='sleep') throw new Error('muse-history-suspended');
      if (unavailable) throw Object.assign(new Error('private provider error'),{httpStatus:502});
      return {...scope,items};
    },
    read:scope=>{reads++;return {...scope,item:{...item,text}};}
  };
  const {owner,pair,srv}=await teamFixture(t,{muse:reader});
  const w=await pair({workerId:'omi'});
  srv.handler.nativeStore.confirmIdentity(w.bindingId,'fixture','one');
  const {json:{task,attempt}}=await owner('tasks',{requestedTarget:'omi',expectedBindingId:w.bindingId,
    includeMemory:false,allowSharing:false,title:'核對活動',prompt:'核對時間',kind:'background',requireReady:true});
  const ids={taskId:task.taskId,attemptId:attempt.attemptId};
  const check=(mode,candidate)=>owner('native/conversation',{...ids,mode,candidate});
  assert.equal((await check('locate')).status,409);
  assert.equal((await w.cmd('task.claim',ids)).status,200);
  item.createdAt=Date.now();
  const done=await w.cmd('task.complete',{...ids,summary});
  assert.equal(done.status,200);
  assert.equal(done.json.nativeMessageStatus,'absent');
  const saved=items.pop();
  assert.equal((await check('locate')).json.beforeClaim,undefined);
  items.push({...saved,createdAt:1});
  const earlier=(await check('locate')).json;
  assert.deepEqual(earlier,{mode:'locate',count:0,more:false,beforeClaim:true});
  items[0]=saved;
  items.push({...item,id:'before',createdAt:1},{...item,id:'wrong',role:'user'},
    {...item,id:'cut',complete:false},{...item,id:'other',title:'不相關內容'});
  const {json:found}=await check('locate');
  assert.equal(found.count,1);
  assert.equal(JSON.stringify(found).includes('行程確認'),false);
  const c=found.candidate;
  assert.equal(c.id,'one');
  assert.equal((await check('compare',{...c,id:'other'})).status,409);
  items.push({...item,id:'duplicate'});
  assert.equal((await check('locate')).json.count,2);
  assert.equal((await check('compare',c)).status,409);
  items.pop();
  assert.equal(reads,0);
  assert.deepEqual((await check('compare',c)).json,{mode:'compare',matched:true});
  assert.equal((await check('receipt')).status,409);
  text='行程確認\n其他內容';
  assert.deepEqual((await check('compare',c)).json,{mode:'compare',matched:false});
  item.version='v2';
  assert.equal((await check('compare',c)).status,409);
  unavailable=true;
  const error=await check('locate');
  assert.equal(error.status,502);
  assert.ok(!JSON.stringify(error.json).includes('private provider error'));
  unavailable='sleep';
  const asleep=await check('locate');
  assert.equal(asleep.status,503);
  assert.equal(asleep.json.error,'muse-history-suspended');
  unavailable=false;
  allowed=false;
  assert.equal((await check('locate')).status,409);
  allowed=true;
  await pair({workerId:'omi'});
  assert.equal((await check('locate')).status,409);
});

test('原生回執讀取中失去權限或撤銷連線，晚到的內容不回傳，舊接單及交件不能重播', async t => {
  let allowed=true, onRead, createdAt;
  const summary='合成回執原文，不能在撤權後傳回';
  const reader={
    authorized:()=>allowed, list:()=>({}),
    async read(scope) {
      await onRead?.();
      return {...scope,item:{...scope,createdAt,readable:true,complete:true,role:'assistant',title:summary,text:summary}};
    }
  };
  const {owner,pair,srv,publicHost}=await teamFixture(t,{muse:reader});
  const w=await pair({workerId:'omi'});
  srv.handler.nativeStore.confirmIdentity(w.bindingId,'fixture','one');
  const {json:{task,attempt}}=await owner('tasks',{requestedTarget:'omi',expectedBindingId:w.bindingId,
    includeMemory:false,allowSharing:false,title:'確認回執',prompt:'核對範例',kind:'background',requireReady:true});
  const ids={taskId:task.taskId,attemptId:attempt.attemptId};
  const claim=()=>w.cmd('task.claim',ids,'one-claim');
  createdAt=Date.parse((await claim()).json.deliveryOptions.claimedAt);
  const complete=()=>w.cmd('task.complete',{...ids,summary,nativeMessage:{id:'reply',version:'one'}},'one-result');
  assert.equal((await complete()).json.nativeMessageStatus,'recorded-unverified');
  const open=()=>owner('native/conversation',{...ids,mode:'receipt'});
  assert.equal((await open()).json.text,summary);
  onRead=()=>{allowed=false;};
  const denied=await open();
  assert.equal(denied.status,409);
  assert.ok(!denied.text.includes(summary));
  allowed=true;
  const revoked=[];
  const revoke=()=>owner('native/bindings/'+w.bindingId+'/revoke',{});
  onRead=async()=>revoked.push(...await Promise.all([revoke(),revoke()]));
  const late=await open();
  assert.deepEqual(revoked.map(r=>r.status),[200,200]);
  assert.equal(late.status,409);
  assert.ok(!late.text.includes(summary));
  const signal=()=>reqJson(srv.publicPort,'GET','/api/omnimuse/v1/signal',
    {host:publicHost,headers:{'x-omnimuse-binding':w.bindingId}});
  for (let i=0;i<3;i++) {
    const results=await Promise.all([w.pollResponse(),signal(),claim(),complete(),open(),owner('status'),revoke()]);
    assert.deepEqual(results.map(r=>r.status),[401,410,401,401,409,200,200]);
    assert.ok(results.slice(0,5).every(r=>!r.text.includes(summary)));
  }
  assert.equal(srv.handler.ledger.getTask(task.taskId).attempts[0].summary,summary);
  const fresh=await pair({workerId:'omi'});
  assert.equal((await fresh.pollResponse()).status,200);
  assert.equal((await open()).status,409);
});

test('Python worker CLI polls a mixed queue in order and preserves the claim and receipt across retries', async t => {
  const summary='報價已整理，等待確認';
  let createdAt;
  const reader={
    authorized:()=>true, list:()=>({}),
    read:scope=>({...scope,item:{...scope,createdAt,title:summary,text:summary,
      role:'assistant',complete:true,readable:true}})
  };
  const {owner,pair,srv}=await teamFixture(t,{muse:reader});
  const w=await pair({workerId:'omi'});
  srv.handler.nativeStore.confirmIdentity(w.bindingId,'fixture','one');
  await owner('native/team',{bindingId:w.bindingId,enabled:true});
  assert.equal((await w.cmd('team.connect')).status,200);
  const {json:{task,attempt}}=await owner('tasks',{requestedTarget:'omi',expectedBindingId:w.bindingId,
    includeMemory:false,allowSharing:false,title:'報價',prompt:'核對',kind:'background',requireContact:true,requireReady:true});
  const ids={taskId:task.taskId,attemptId:attempt.attemptId};
  // One team request sits behind two ordinary requests, followed by a fourth job.
  const rest=[];
  for (const title of ['第二件','第三件','第四件']) {
    const extra=title==='第三件' ? {teamMode:'smart'} : {requestedTarget:'omi'};
    const r=await owner('tasks',{title,prompt:title,kind:'background',...extra});
    assert.equal(r.status,201);
    rest.push({taskId:r.json.task.taskId,attemptId:r.json.attempt.attemptId});
  }
  // Substitute only the local profile, vault and transport. Pairing stays in the Node fixture.
  const received=[];
  const relay=http.createServer(async (req,res)=>{
    const chunks=[];
    for await (const part of req) chunks.push(part);
    const payload=JSON.parse(Buffer.concat(chunks));
    if (req.url==='/commands') received.push(payload);
    const result=req.url==='/poll' ? await w.pollResponse() : await w.cmd(payload.command,payload,payload.commandKey);
    res.writeHead(result.status,{'content-type':'application/json'});
    res.end(JSON.stringify(result.json));
  });
  await new Promise(resolve=>relay.listen(0,'127.0.0.1',resolve));
  t.after(()=>relay.close());
  const script=String.raw`
import io, json, sys, urllib.request
from types import SimpleNamespace
from native.client import omnimuse_client as client
port, body = sys.argv[1:3]
sys.argv = [sys.argv[0], *sys.argv[3:]]
sys.stdin = io.StringIO(body)
client.load_profile = lambda bid: dict(bindingId=bid, origin='https://muse.example.test', credentialName='fixture')
client.load_authd = lambda: SimpleNamespace(add_surrogate_to_request=lambda *a, **kw: None, read_json_response=json.load)
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
def local(req, timeout):
    path = '/poll' if sys.argv[-1]=='poll' else '/commands'
    assert req.full_url == 'https://muse.example.test/api/omnimuse/v1'+path
    return opener.open('http://127.0.0.1:'+port+path, data=req.data, timeout=timeout)
client.HTTP.open = local
client.main()
`;
  async function cli(key,body) {
    const {stdout}=await promisify(execFile)('python',['-B','-X','utf8','-c',script,
      String(relay.address().port),JSON.stringify({...ids,...body,bindingId:'stale',commandKey:'stale',clientVersion:'stale'}),
      '--binding',w.bindingId,...(key ? ['command','--key',key] : ['poll'])],{cwd:new URL('.',import.meta.url),timeout:15000});
    return JSON.parse(stdout);
  }
  const poll=await cli();
  assert.equal(poll.nextAction,'task.claim');
  assert.deepEqual(poll.queuedTasks.map(x=>x.taskId),[ids.taskId]);
  assert.deepEqual(poll.team.jobs.map(x=>x.taskId),[]);
  assert.doesNotMatch(JSON.stringify(poll),/第二件|第三件|第四件/);
  const brief=()=>w.cmd('team.brief',{view:'active'},'read-progress');
  assert.equal((await brief()).json.queuedCount,4);
  const claim=await cli('cli-claim',{command:'task.claim'});
  assert.equal((await brief()).json.queuedCount,3);
  assert.equal((await brief()).json.queueOfferPreparedAt,undefined);
  assert.equal((await brief()).json.total,1);
  assert.match(claim.deliveryOptions.nativeMessage,/claimedAt/);
  createdAt=Date.parse(claim.deliveryOptions.claimedAt);
  assert.ok(Number.isFinite(createdAt));
  const body={command:'task.complete',summary,nativeMessage:{id:'reply',version:'v1'}};
  for(let i=0;i<2;i++) assert.equal((await cli('cli-done',body)).nativeMessageStatus,'recorded-unverified');
  assert.deepEqual(received.map(x=>x.commandKey),['cli-claim','cli-done','cli-done']);
  assert.ok(received.every(x=>x.bindingId===w.bindingId && x.clientVersion!=='stale'));
  assert.equal((await owner('native/conversation',{...ids,mode:'receipt'})).json.text,summary);
  for (const item of rest) {
    const next=await w.poll();
    assert.equal(next.queuedTasks.length,1);
    assert.equal(next.queuedTasks[0].attemptId,item.attemptId);
    assert.deepEqual(next.team.jobs,[]);
    const claimed=await w.cmd('task.claim',item);
    assert.equal(claimed.status,200);
    if (item===rest[1]) {
      assert.equal(claimed.json.coordination.next,'team.plan');
      assert.deepEqual((await w.poll()).team.jobs.map(x=>x.taskId),[item.taskId]);
      assert.equal((await w.cmd('team.plan',{...item,steps:[]})).status,200);
    }
    assert.equal((await w.cmd('task.complete',{...item,summary:'整理完成'})).status,200);
  }
  assert.equal((await brief()).json.queuedCount,0);
  assert.deepEqual((await w.poll()).queuedTasks,[]);
});

test('D02.02 D06.01 D06.07 D10.02 私人暱稱與原生更名互不覆寫',async t=>{
 const {owner,pair,srv}=await teamFixture(t), w=await pair({workerId:'omi'}), st=srv.handler.nativeStore;
 const sync=name=>st.confirmIdentity(w.bindingId,'fixture','first',{name});
 sync('松');const before=st.getBinding(w.bindingId);
 assert.equal((await owner('native/alias',{...role(w),alias:'私人小名',previous:''})).status,200);
 assert.equal(st.ownerProfiles()[w.bindingId].name,'松');
 sync('柏');const after=st.getBinding(w.bindingId),profile=st.ownerProfiles()[w.bindingId];
 assert.equal(profile.alias,'私人小名');assert.equal(profile.name,'柏');assert.ok(!profile.description);
 assert.ok(before.identityKey);assert.equal(before.identityKey,after.identityKey);
 assert.equal(st.primaryWorker(),w.workerId);assert.equal(after.ownerMemberId,before.ownerMemberId);
});
test('D11.01 D11.02 D11.03 D08.07 專長與自動分工權限分開',async t=>{
 const {owner,pair,srv}=await teamFixture(t);await pair({workerId:'omi'});
 const status=async()=> (await owner('status')).json;
 assert.deepEqual((await status()).teamHelperIds,[]);
 const w=await pair({workerId:'muse-trial',automatic:false});
 const get=async()=> (await status()).nativeBindings.find(b=>b.bindingId===w.bindingId);
 const before=await get();assert.ok(!before.automatic);
 const save=revision=>owner('native/skills',{...role(w),revision,choices:{explore:'exclude'}});
 assert.equal((await save(0)).status,200);assert.equal((await save(0)).status,409);
 const b=await get();assert.ok(!b.automatic);assert.equal(b.skillPolicy.choices.explore,'exclude');
 assert.ok(Date.parse(b.skillPolicy.updatedAt)); assert.equal(b.ownerMemberId,before.ownerMemberId);
 for(const enabled of [true,false]){
 assert.equal((await owner('native/automatic',{...role(w),enabled})).status,200);
 assert.equal((await get()).automatic,enabled);
 }
});
test('D11.08 D05.02 不同專案反向主持，插話只進入指定輪次',async t=>{
 const {owner,host,speaker,create,change,claim}=await roomFixture(t);
 assert.equal((await create({project:'甲'})).status,200);
 assert.equal((await create({project:'乙',host:role(speaker),speakers:[role(host)]})).status,200);
 const room=async p=>(await owner('status')).json.rooms.find(x=>x.project===p);
 assert.equal((await room('乙')).host.workerId,speaker.workerId);
 for(const [p,w] of [['甲',speaker],['乙',host]]){
 assert.equal((await change(await room(p),'note',{note:p+'限制'})).status,200);
 assert.equal((await change(await room(p),'round',{speaker:w.workerId})).status,200);
 const {prompt,...ids}=await claim(w);assert.ok(prompt.includes(p+'限制'));
 assert.ok(!prompt.includes((p==='甲'?'乙':'甲')+'限制'));
 assert.equal((await w.cmd('task.complete',{...ids,summary:'已覆核'})).status,200);
 }
});

test('D10.05 同一助理重新接入原帳號不增加人數，原連線立即失效',async t=>{
  const {owner,pair,srv}=await teamFixture(t);
  const store=srv.handler.nativeStore;
  const first=await pair({workerId:'omi'});
  store.confirmIdentity(first.bindingId,'fixture','same');
  const before=(await owner('status')).json;
  const next=await pair({workerId:'omi'});
  store.confirmIdentity(next.bindingId,'fixture','same');
  const after=(await owner('status')).json;
  assert.deepEqual(Object.keys(after.workers),Object.keys(before.workers));
  assert.equal(after.primaryWorkerId,first.workerId);
  assert.equal(store.getBinding(first.bindingId).status,'revoked');
  assert.equal(store.getBinding(next.bindingId).identityKey,store.getBinding(first.bindingId).identityKey);
  assert.equal(store.getActiveBindingForWorker('omi').bindingId,next.bindingId);
  assert.notEqual((await first.pollResponse()).status,200);
  assert.equal((await next.pollResponse()).status,200);
});

test('D08.07 D11.07 單人完成後增員，分工理由、實收對象與交辦範圍一致',async t=>{
  const {owner,pair}=await teamFixture(t);
  const main=await pair({workerId:'omi'});
  const solo=await owner('tasks',{title:'單人整理',prompt:'私人草稿',requestedTarget:'omi',kind:'background',live:true});
  const job=(await main.poll()).queuedTasks[0];
  assert.equal(job.taskId,solo.json.task.taskId);
  const ids={taskId:job.taskId,attemptId:job.attemptId};
  assert.equal((await main.cmd('task.claim',ids)).status,200);
  assert.equal((await main.cmd('task.complete',{...ids,summary:'整理完畢'})).status,200);
  const helper=await pair({workerLabel:'合成助手',specialty:'比較價格'});
  await owner('native/team',{bindingId:main.bindingId,enabled:true});
  assert.equal((await main.cmd('team.connect')).status,200);
  const plan=await main.cmd('team.start',{goal:'比較月費，私人上限五千',steps:[{prompt:'查甲的月費',criterion:'列出金額'}]});
  assert.equal(plan.status,200);
  const step=plan.json.steps[0];
  assert.equal(step.workerId,helper.workerId);
  assert.match(step.reason,/專長符合/);
  const inbox=await helper.poll();
  assert.deepEqual(inbox.queuedTasks.map(t=>t.taskId),[step.taskId]);
  assert.doesNotMatch(JSON.stringify(inbox),/私人草稿|私人上限|專長符合/);
});

test('D11.07 D12.09 分工預覽零派送，變更接收者或內容須重看，實收與預覽一致',async t=>{
 const {owner,pair,srv}=await teamFixture(t);
 const main=await pair({workerId:'omi'}), helper=await pair({workerLabel:'專員',specialty:'比較價格'});
 await owner('native/team',{bindingId:main.bindingId,enabled:true});
 await main.cmd('team.connect');
 const input={goal:'比較月費，私人預算三千',steps:[{prompt:'查月費',criterion:'列出金額'}]};
 assert.equal((await helper.cmd('team.preview',input)).status,403);
 const before=srv.handler.ledger.readEvents();
 const preview=await main.cmd('team.preview',input);
 assert.equal(preview.status,200);
 const {previewKey,recipients,dispatched}=preview.json;
 assert.equal(dispatched,false);
 assert.deepEqual(srv.handler.ledger.readEvents(),before);
 assert.equal(recipients[0].workerId,helper.workerId);
 assert.match(recipients[0].reason,/專長符合/);
 assert.doesNotMatch(recipients[0].sharedPrompt,/私人預算/);
 assert.equal((await main.cmd('team.start',{...input,goal:'新目標',previewKey})).json.error,'preview-changed');
 assert.equal(srv.handler.ledger.listTasks().length,0);
 const other=await pair({workerLabel:'替補',automatic:false});
 await owner('native/automatic',{...role(helper),enabled:false});
 await owner('native/automatic',{...role(other),enabled:true});
 assert.equal((await main.cmd('team.start',{...input,previewKey})).json.error,'preview-changed');
 assert.deepEqual((await other.poll()).queuedTasks,[]);
 await owner('native/automatic',{...role(other),enabled:false});
 await owner('native/automatic',{...role(helper),enabled:true});
 const result=await main.cmd('team.start',{...input,previewKey});
 assert.equal(result.status,200);
 const job=(await helper.poll()).queuedTasks[0];
 assert.equal(job.taskId,result.json.steps[0].taskId);
 assert.equal(srv.handler.ledger.getTask(job.taskId).prompt,recipients[0].sharedPrompt);
 assert.equal(result.json.steps[0].reason,recipients[0].reason);
});

test('D10.05 同帳新增第二連線遭停用，原連線與不同身分不受影響',async t=>{
 const {pair,srv}=await teamFixture(t),store=srv.handler.nativeStore;
 const first=await pair({workerId:'omi'});
 store.confirmIdentity(first.bindingId,'fixture','original');
 const second=await pair({workerLabel:'第二位',automatic:false});
 assert.throws(()=>store.confirmIdentity(second.bindingId,'fixture','original'),/identity-already-connected/);
 assert.equal(store.getBinding(second.bindingId).status,'revoked');
 assert.notEqual((await second.pollResponse()).status,200);
 assert.equal((await first.pollResponse()).status,200);
 const replacement=await pair({workerId:second.workerId,automatic:false});
 store.confirmIdentity(replacement.bindingId,'fixture','different');
 assert.equal((await replacement.pollResponse()).status,200);
});

test('D01.03 原生指令不提供外發或付款能力，內部查詢可用',async t=>{
 const {owner,pair,srv}=await teamFixture(t),w=await pair({workerId:'omi'});
 const {task,attempt}=(await owner('tasks',{title:'內務',prompt:'整理',requestedTarget:'omi'})).json;
 const ids={taskId:task.taskId,attemptId:attempt.attemptId};
 assert.equal((await w.cmd('task.claim',ids)).status,200);
 for(const command of ['mail.send','payment.create','external.send','payment.confirm']){
  const result=await w.cmd(command,{...ids,confirmed:true});
  assert.equal(result.status,400);
  assert.match(result.json.error,/unsupported-command/);
 }
 assert.equal((await w.cmd('task.complete',{...ids,summary:'僅完成內務'})).status,200);
 assert.equal(srv.handler.ledger.listTasks().length,1);
});

test('side chat: independent claims, scoped replies, stable revisions and no duplicate sends',async t=>{
  const sent=[];
  const {owner,pair,srv}=await teamFixture(t,{},{
    sideChatSender:async msg=>{sent.push(msg);}
  });
  const w=await pair({workerId:'omi'});
  const submit=async name=>(await owner('tasks',{title:name,prompt:name,requestedTarget:'omi',live:true,
    expectedBindingId:w.bindingId,idempotencyKey:name})).json;
  const old=await submit('legacy');
  const enable={...role(w),previous:false,enabled:true};
  assert.equal((await owner('native/side-chat',enable)).status,409);
  assert.equal((await owner('native/side-chat',{...enable,confirm:true})).status,200);
  assert.equal((await owner('native/side-chat',{...enable,confirm:true})).status,409);
  const [a,b]=await Promise.all([submit('private-first'),submit('private-second')]);
  const ids=r=>({taskId:r.task.taskId,attemptId:r.attempt.attemptId,sessionId:r.attempt.sessionId});
  assert.equal(sent.length,2);
  assert.ok(ids(a).sessionId && ids(b).sessionId!==ids(a).sessionId);
  assert.doesNotMatch(JSON.stringify(sent),/private-first|private-second/);
  await submit('private-first');
  assert.equal(sent.length,2);
  for(const r of [b,a]){
    const claim=await w.cmd('task.claim',ids(r),'claim:'+r.attempt.attemptId);
    assert.equal(claim.status,200);
    assert.equal(claim.json.sessionId,ids(r).sessionId);
    assert.ok(claim.json.promptBody.includes(r.task.prompt));
  }
  assert.deepEqual((await w.poll()).queuedTasks.map(j=>j.taskId),[old.task.taskId]);
  assert.equal((await w.cmd('task.complete',{...ids(a),sessionId:ids(b).sessionId,summary:'wrong'})).status,409);
  assert.equal((await w.cmd('task.complete',{...ids(a),sessionId:undefined,summary:'wrong'})).status,409);
  assert.equal((await w.cmd('task.ask',{...ids(a),requestId:'period',question:'按年？'})).status,200);
  assert.equal((await w.cmd('task.complete',{...ids(b),summary:'第二件完成'})).status,200);
  assert.equal((await owner('tasks/'+ids(a).taskId+'/answer',{requestId:'period',answer:'只按年'})).status,200);
  assert.equal(sent.at(-1).sessionId,ids(a).sessionId);
  assert.equal((await w.cmd('task.resume',ids(a))).json.answeredQuestions[0].answer,'只按年');
  assert.deepEqual((await w.poll()).resumedTasks,[]);
  assert.equal((await w.cmd('task.complete',{...ids(a),summary:'第一件完成'})).status,200);
  const updated=await owner('tasks/'+ids(b).taskId+'/revise',{feedback:'補充',baseAttemptId:ids(b).attemptId,live:true});
  assert.equal(updated.status,200);
  assert.equal(updated.json.attempt.sessionId,ids(b).sessionId);
  assert.equal(sent.at(-1).sessionId,ids(b).sessionId);
  assert.equal(srv.handler.ledger.getTask(old.task.taskId).status,'queued');
});

test('side chat: main opens independent work, uncertain delivery never causes a resend',async t=>{
  let pin,calls=0;
  const {owner,pair,srv}=await teamFixture(t,{},{
    sideChatBinding:()=>pin,sideChatSender:async()=>{calls++;throw Error('unknown');}
  });
  const w=await pair({workerId:'omi'});
  pin=w.bindingId;
  await owner('native/team',{bindingId:pin,enabled:true});
  await w.cmd('team.connect');
  const open=()=>w.cmd('team.open',{goal:'整理報價'},'same');
  const result=await open();
  assert.equal(result.status,200,result.json.error);
  assert.equal(result.json.notification.sent,false);
  assert.equal((await open()).json.replayed,true);
  assert.equal(calls,1);
  assert.deepEqual((await w.poll()).queuedTasks,[]);
  const task=srv.handler.ledger.getTask(result.json.taskId);
  const ids={taskId:task.taskId,attemptId:task.currentAttemptId,sessionId:task.attempts[0].sessionId};
  await owner('pause',{reason:'hold'});
  assert.equal((await w.cmd('task.claim',ids)).status,409);
  await owner('resume',{});
  srv.handler.ledger.requestStop(task.taskId,task.currentAttemptId);
  assert.equal((await w.cmd('task.claim',ids)).status,409);
  assert.equal((await w.poll()).stopRequests.length,1);
});

async function acpFixture(t, fail, queueWakeSender) {
  const sent=[];
  const f=await teamFixture(t,{}, {queueWakeSender,sideChatSender:async notice=>{
    sent.push(notice);
    if(typeof fail==='function') return fail(notice);
    if(fail) throw Error(fail);
  }});
  const w=await f.pair({workerId:'omi'});
  for(let i=0;i<5;i++) await f.owner('tasks',{title:'背景',prompt:'背景'+i,requestedTarget:'omi'});
  const start=await f.owner('native/side-chat',{...role(w),previous:false,enabled:true,confirm:true});
  assert.equal(start.status,200);
  const submit=()=>f.owner('tasks',{title:'T3 ACP: 中文',prompt:'[T3 Code ACP] 中文',requestedTarget:'omi',
    expectedBindingId:w.bindingId,kind:'background',live:true,requireReady:true,allowSharing:false,includeMemory:false});
  return {...f,w,sent,submit};
}

test('om-mxwwvo3h regression: same attempt takes priority over five jobs, late side claim rejected',async t=>{
  const {srv,w,sent,submit}=await acpFixture(t,'offline');
  const {json:{task,attempt,doorbell}}=await submit();
  assert.equal(doorbell.fallback,'queue');
  assert.equal(attempt.sessionId,undefined);
  const ids={taskId:task.taskId,attemptId:attempt.attemptId};
  const poll=await w.poll();
  assert.equal(poll.queuedTasks[0].taskId,task.taskId);
  assert.equal((await w.cmd('task.claim',{...ids,sessionId:sent[0].sessionId})).status,409);
  const claim=await w.cmd('task.claim',ids,'once');
  assert.equal(claim.status,200);
  assert.equal((await w.cmd('task.claim',ids,'once')).json.replayed,true);
  assert.equal((await w.cmd('task.complete',{...ids,summary:'已完成'})).status,200);
  assert.equal((await w.cmd('task.claim',ids)).status,409);
  assert.equal(srv.handler.ledger.listTasks().length,6);
  assert.equal(srv.handler.ledger.getTask(task.taskId).attempts.length,1);
  assert.equal(srv.handler.ledger.readEvents().filter(e=>e.type==='interactive-queue-fallback').length,1);
  assert.ok(srv.handler.nativeStore.getBinding(w.bindingId).lastPollAt);
});

test('rejected device token is recorded as its own reason and the same attempt stays claimable',async t=>{
  const {srv,w,submit}=await acpFixture(t,'auth-rejected');
  const {json:{task,attempt,doorbell}}=await submit();
  assert.equal(doorbell.fallback,'queue');
  assert.deepEqual(srv.handler.ledger.readEvents()
    .filter(e=>['side-chat-unconfirmed','interactive-queue-fallback'].includes(e.type)).map(e=>e.reason),
  ['auth-rejected','auth-rejected']);
  const ids={taskId:task.taskId,attemptId:attempt.attemptId};
  assert.equal((await w.poll()).claimRequest.attemptId,attempt.attemptId);
  assert.equal((await w.cmd('task.claim',ids)).status,200);
});

test('unclaimed ACP fallback yields to ordinary work with no late side or queue claim',async t=>{
  const {srv,w,submit,sent,publicHost}=await acpFixture(t,'offline');
  const {json:{task,attempt}}=await submit();
  const signal=async()=> (await reqJson(srv.publicPort,'GET','/api/omnimuse/v1/signal',
    {host:publicHost,headers:{'x-omnimuse-binding':w.bindingId}})).json.signal?.reference;
  const ref=await signal();
  const stale=(await w.poll()).claimRequest;
  assert.equal(stale.attemptId,attempt.attemptId);
  srv.handler.nativeStore.mutate(s=>{
    s.bindings[w.bindingId].queueWake.since=new Date(Date.now()-61_000).toISOString();
  });
  assert.notEqual(await signal(),ref);
  const next=(await w.poll()).claimRequest;
  assert.notEqual(next.taskId,task.taskId);
  assert.equal((await w.cmd('task.claim',{...stale,sessionId:sent[0].sessionId})).status,409);
  const conflict=await w.cmd('task.claim',stale);
  assert.equal(conflict.status,409);
  assert.equal(conflict.json.queued,true);
  assert.equal(conflict.json.nextAction,'poll');
  assert.deepEqual(srv.handler.ledger.readEvents().filter(e=>e.type==='native-transport').slice(-2)
    .map(e=>[e.reason,e.sessionProvided]),[['conversation-mismatch',true],['not-current-queue-head',false]]);
  assert.equal((await w.cmd('task.claim',next)).status,200);
  assert.equal((await w.cmd('task.claim',next)).json.replayed,true);
  assert.equal(await signal(),undefined);
  assert.deepEqual(srv.handler.ledger.getTask(task.taskId),task);
});

test('local holds exclude queue and side attempts across cutover without changing their records',async t=>{
  const {srv,w,submit,publicHost,owner}=await acpFixture(t);
  const {json:{attempt}}=await submit();
  const {ledger}=srv.handler;
  await owner('native/team',{bindingId:w.bindingId,enabled:true});
  assert.equal((await w.cmd('team.connect')).status,200);
  assert.ok((await w.poll()).claimRequest);
  const expired=ledger.load();
  expired.tasks.at(-1).attempts[0].claimDeadline=1;
  ledger.save(expired);
  const original=ledger.load().tasks;
  assert.equal(original.length,6);
  const dataDir=ledger.dataDir;
  await srv.close();
  writeFileSync(join(dataDir,'queue-holds.json'),JSON.stringify(original.map(v=>v.currentAttemptId)));
  const reboot=await startStandaloneServer({dataDir,publicHost,publicOrigin:'https://'+publicHost,privatePort:0,publicPort:0,
    sideChatSender:async()=>{throw Error('offline')}});
  Object.assign(srv,reboot);
  const brief=(await w.cmd('team.brief')).json;
  assert.equal(brief.heldCount,6);
  assert.equal(brief.queueOfferPreparedAt,undefined);
  assert.deepEqual((await w.poll()).queuedTasks,[]);
  const signal=async()=> (await reqJson(srv.publicPort,'GET','/api/omnimuse/v1/signal',
    {host:publicHost,headers:{'x-omnimuse-binding':w.bindingId}})).json.signal;
  assert.equal(await signal(),null);
  for(const row of original){
    const ids={taskId:row.taskId,attemptId:row.currentAttemptId};
    if(ids.attemptId===attempt.attemptId) ids.sessionId=attempt.sessionId;
    assert.equal((await w.cmd('task.claim',ids)).json.error,'attempt-on-hold');
  }
  const {json:{task}}=await submit();
  assert.ok(await signal());
  const fresh=(await w.poll()).claimRequest;
  assert.equal(fresh.taskId,task.taskId);
  assert.equal((await w.cmd('task.claim',fresh)).status,200);
  const done=await w.cmd('task.complete',{taskId:task.taskId,attemptId:fresh.attemptId,summary:'ok'});
  assert.equal(done.json.nextAction,undefined);
  assert.equal(await signal(),null);
  assert.deepEqual(ledger.load().tasks.slice(0,6),original);
});

test('ACP fallback refreshes the detector twice before 30s and stops on claim',async t=>{
  const {srv,w,submit,publicHost}=await acpFixture(t,'offline');
  const {json:{task,attempt}}=await submit();
  const signal=async age=>{
    if(age) srv.handler.nativeStore.mutate(s=>{
      const wake=s.bindings[w.bindingId].queueWake;
      assert.equal(wake.attemptId,attempt.attemptId);
      wake.since=new Date(Date.now()-age).toISOString();
    });
    const res=await reqJson(srv.publicPort,'GET','/api/omnimuse/v1/signal',
      {host:publicHost,headers:{'x-omnimuse-binding':w.bindingId}});
    assert.equal(res.status,200);
    return res.json.signal?.reference;
  };
  const first=await signal();
  assert.ok(first);
  assert.equal(await signal(5000),first);
  const second=await signal(10000);
  assert.notEqual(second,first);
  const last=await signal(25000);
  assert.notEqual(last,second);
  assert.equal(await signal(35000),last);
  assert.equal((await w.poll()).queuedTasks[0].taskId,task.taskId);
  assert.equal((await w.cmd('task.claim',{taskId:task.taskId,attemptId:attempt.attemptId})).status,200);
  assert.equal(await signal(),undefined);
  assert.deepEqual(srv.handler.ledger.readEvents().filter(e=>e.type==='native-transport')
    .slice(-2).map(e=>[e.operation,e.status,e.finished]),[['poll',200,true],['claim',200,true]]);
});

for (const outcome of [undefined,'unconfirmed']) test('ACP '+(outcome||'sent')+' side chat expires once and never requeues claimed or completed work',async t=>{
  const {srv,w,submit}=await acpFixture(t,outcome);
  const {json:{task,attempt}}=await submit();
  const ledger=srv.handler.ledger;
  assert.ok(attempt.sessionId);
  const state=ledger.load();state.tasks.at(-1).attempts[0].claimDeadline=1;ledger.save(state);
  for(let i=0;i<2;i++)assert.equal((await w.poll()).queuedTasks[0].taskId,task.taskId);
  assert.equal(ledger.readEvents().filter(e=>e.type==='interactive-queue-fallback').length,1);
  const other=(await submit()).json;
  const ids={taskId:other.task.taskId,attemptId:other.attempt.attemptId,sessionId:other.attempt.sessionId};
  assert.equal((await w.cmd('task.claim',ids)).status,200);
  const active=ledger.load();active.tasks.at(-1).attempts[0].claimDeadline=1;ledger.save(active);
  await w.poll();
  assert.equal((await w.cmd('task.complete',{...ids,summary:'中文測試'})).status,200);
  await w.poll();
  assert.equal(ledger.readEvents().filter(e=>e.type==='interactive-queue-fallback').length,1);
});

// 2026-12-23: Omi claimed 24.8s to 35.1s after submission, past the 15s side-chat
// deadline, and was refused with 409 although the message had been delivered.
for (const outcome of [undefined,'unconfirmed','send-timeout']) test('late side chat claim after '+(outcome||'sent')+' completes the same attempt',async t=>{
  const {srv,w,submit}=await acpFixture(t,outcome);
  const {json:{task}}=await submit();
  const ledger=srv.handler.ledger;
  const sessionId=task.attempts[0].sessionId ?? task.attempts[0].lateSessionId;
  const state=ledger.load();
  if(outcome!=='send-timeout') state.tasks.at(-1).attempts[0].claimDeadline=1;
  state.tasks.at(-1).attempts[0].createdAt=new Date(Date.now()-35_000).toISOString();
  ledger.save(state);
  const ids={taskId:task.taskId,attemptId:task.currentAttemptId};
  // The general queue already offers the work when the slow chat arrives.
  assert.deepEqual((await w.poll()).claimRequest.attemptId,ids.attemptId);
  assert.equal(ledger.getTask(task.taskId).attempts[0].sessionId,undefined);
  assert.equal((await w.cmd('task.claim',{...ids,sessionId:'09a0fceb-325f-4d4c-90c6-ff0011223344'})).status,409);
  const claim=await w.cmd('task.claim',{...ids,sessionId},'late');
  assert.equal(claim.status,200);
  assert.equal(claim.json.sessionId,sessionId);
  assert.equal(claim.json.instruction,undefined);
  assert.equal((await w.cmd('task.claim',{...ids,sessionId},'late')).json.replayed,true);
  // The queue offer lost the race. It must neither run the work nor be told to retry.
  const loser=await w.cmd('task.claim',ids);
  assert.equal(loser.status,409);
  assert.equal(loser.json.nextAction,undefined);
  assert.equal((await w.cmd('task.complete',{...ids,summary:'錯線'})).status,409);
  assert.notEqual((await w.poll()).claimRequest?.attemptId,ids.attemptId);
  assert.equal((await w.cmd('task.complete',{...ids,sessionId,summary:'完成'})).status,200);
  const done=ledger.getTask(task.taskId);
  assert.deepEqual([done.status,done.attempts.length,done.attempts[0].lateSessionId],['done',1,undefined]);
  assert.equal(ledger.readEvents().filter(e=>e.type==='interactive-queue-fallback').length,1);
});

test('late side chat claim loses to an earlier queue claim, 60s, stop, pause and opt-out',async t=>{
  const {srv,w,submit,owner}=await acpFixture(t,'send-timeout');
  const ledger=srv.handler.ledger;
  const late=async()=>{
    const {json:{task}}=await submit();
    const ids={taskId:task.taskId,attemptId:task.currentAttemptId};
    return {ids,claim:()=>w.cmd('task.claim',{...ids,sessionId:task.attempts[0].lateSessionId})};
  };
  const first=await late();
  assert.equal((await w.cmd('task.claim',first.ids)).status,200);
  assert.equal((await first.claim()).status,409);
  assert.equal((await w.cmd('task.complete',{...first.ids,summary:'佇列完成'})).status,200);

  const paused=await late();
  await owner('pause',{reason:'hold'});
  assert.equal((await paused.claim()).json.error,'conversation-inactive');
  await owner('resume',{});
  ledger.requestStop(paused.ids.taskId,paused.ids.attemptId);
  assert.equal((await paused.claim()).status,409);

  const expired=await late();
  const state=ledger.load();
  state.tasks.at(-1).attempts[0].createdAt=new Date(Date.now()-60_001).toISOString();
  ledger.save(state);
  assert.equal((await expired.claim()).status,409);
  assert.equal(ledger.getTask(expired.ids.taskId).attempts[0].error,'unclaimed-timeout');

  const off=await late();
  assert.equal((await owner('native/side-chat',{...role(w),previous:true,enabled:false,confirm:true})).status,200);
  assert.equal((await off.claim()).status,409);
});

test('ACP identity mismatch never falls back to a different route',async t=>{
  const {w,submit}=await acpFixture(t,'binding-changed');
  const {json:{task}}=await submit();
  assert.equal(task.status,'blocked');
  assert.notEqual((await w.poll()).queuedTasks[0].taskId,task.taskId);
});

test('ACP real adapter session/new and session/prompt, synthetic Muse only',{skip:!process.env.OMNI_TEST_ACP},async t=>{
  const {srv,w}=await acpFixture(t,'offline');
  const base='http://127.0.0.1:'+srv.privatePort;
  const code=`
import subprocess,sys,json
proc=subprocess.Popen([sys.executable,'-B','-X','utf8',sys.argv[1]],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,encoding='utf8')
def call(n,method,params):
 proc.stdin.write(json.dumps(dict(jsonrpc='2.0',id=n,method=method,params=params))+'\\n');proc.stdin.flush()
 while True:
  line=json.loads(proc.stdout.readline())
  if line.get('id')==n:return line['result']
  u=line.get('params',{}).get('update',{})
  if u.get('sessionUpdate')=='agent_message_chunk':print(u['content']['text'])
try:
 call(1,'initialize',{})
 sid=call(2,'session/new',{'cwd':'synthetic'})['sessionId']
 call(3,'session/prompt',{'sessionId':sid,'prompt':[{'type':'text','text':'中文問題'}]})
finally:
 proc.stdin.close();proc.wait(timeout=5)
`;
  const start=Date.now();
  const result=promisify(execFile)('python',['-B','-X','utf8','-c',code,process.env.OMNI_TEST_ACP],{
    timeout:20000,env:{...process.env,OMI_BACKEND_MODE:'omnimuse',OMI_OMNIMUSE_BASE:base,OMI_OMNIMUSE_ORIGIN:base,OMI_BINDING_ID:w.bindingId,OMI_TASK_TIMEOUT:'12',NO_PROXY:'127.0.0.1'}});
  result.catch(()=>{});
  while(srv.handler.ledger.listTasks().length<6 && Date.now()-start<5000)await new Promise(r=>setTimeout(r,50));
  const job=(await w.poll()).queuedTasks[0];
  assert.match(job.promptBody,/中文問題/);
  const ids={taskId:job.taskId,attemptId:job.attemptId};
  assert.equal((await w.cmd('task.claim',ids)).status,200);
  assert.equal((await w.cmd('task.complete',{...ids,summary:'繁體中文回覆，測試完成。'})).status,200);
  assert.match((await result).stdout,/繁體中文回覆，測試完成。/);
  console.log('ACP mock elapsed ms',Date.now()-start);
  assert.ok(Date.now()-start<60000);
});

test('om-mxwwvo3h-eef8e897 legacy side chat without a deadline remains untouched',async t=>{
  const {srv,w,submit,sent}=await acpFixture(t,'offline');
  const ledger=srv.handler.ledger;
  const state=ledger.load();
  // Only the old routing shape is reproduced. No account data or original prompt.
  const old=state.tasks.at(-1);
  old.taskId='om-mxwwvo3h-eef8e897';
  old.currentAttemptId=old.taskId+'#a1';
  old.attempts[0].attemptId=old.currentAttemptId;
  old.attempts[0].sessionId='00000000-0000-4000-8000-000000000001';
  ledger.save(state);
  const snapshot=ledger.getTask(old.taskId);
  const fresh=(await submit()).json;
  assert.equal((await w.poll()).queuedTasks[0].taskId,fresh.task.taskId);
  await srv.handler.native.recheckDoorbells();
  assert.deepEqual(ledger.getTask(old.taskId),snapshot);
  assert.equal(sent.length,1);
});

for(const claimed of [true,false]) test('ACP dead letter is terminal, auditable and never redispatched, claimed='+claimed,async t=>{
  const {srv,w,submit}=await acpFixture(t,'offline');
  const {json:{task,attempt}}=await submit();
  const ids={taskId:task.taskId,attemptId:attempt.attemptId};
  if(claimed) assert.equal((await w.cmd('task.claim',ids,'original')).status,200);
  const {ledger}=srv.handler;
  const state=ledger.load(),a=state.tasks.at(-1).attempts[0];
  a.createdAt=a.updatedAt=new Date(Date.now()-(claimed?1801000:61000)).toISOString();
  ledger.save(state);
  await w.poll();await w.poll();
  const dead=ledger.getTask(task.taskId);
  assert.equal(dead.status,'blocked');
  assert.equal(dead.attempts[0].status,'timed_out');
  assert.equal(dead.attempts[0].uncertainExternalAction,claimed);
  assert.equal((await w.cmd('task.claim',ids,'original')).status,409);
  assert.equal((await w.cmd('task.complete',{...ids,summary:'late'})).status,409);
  assert.equal(ledger.readEvents().filter(e=>e.type==='native-dead-letter').length,1);
});

test('an ACP fallback with no successor emits another distinct reminder after 40 seconds',async t=>{
  const {srv,w,submit,publicHost}=await acpFixture(t,'offline');
  const {json:{task}}=await submit();
  const {ledger,nativeStore}=srv.handler;
  const state=ledger.load();
  for(const row of state.tasks.slice(0,5)) row.status=row.attempts[0].status='cancelled';
  ledger.save(state);
  const signal=async()=> (await reqJson(srv.publicPort,'GET','/api/omnimuse/v1/signal',
    {host:publicHost,headers:{'x-omnimuse-binding':w.bindingId}})).json.signal?.reference;
  await signal();
  async function aged(ms){
    nativeStore.mutate(s=>{s.bindings[w.bindingId].queueWake.since=new Date(Date.now()-ms).toISOString()});
    return signal();
  }
  const a=await aged(26000),b=await aged(41000);
  assert.ok(a && b && a!==b);
  const cmd=(await w.poll()).claimRequest;
  assert.equal(cmd.taskId,task.taskId);
  assert.equal((await w.cmd('task.claim',cmd)).status,200);
  assert.equal(await signal(),undefined);
  assert.equal(ledger.getTask(task.taskId).attempts.length,1);
});

test('interrupted ACP fallback asks only for an existing receipt, never repeats the work',async t=>{
  const {srv,w,submit,publicHost,owner}=await acpFixture(t,'offline');
  const {json:{task,attempt}}=await submit();
  const ids={taskId:task.taskId,attemptId:attempt.attemptId};
  const signal=async()=> (await reqJson(srv.publicPort,'GET','/api/omnimuse/v1/signal',
    {host:publicHost,headers:{'x-omnimuse-binding':w.bindingId}})).json.signal?.reference;
  const {ledger}=srv.handler;
  assert.equal((await w.cmd('task.claim',ids)).status,200);
  assert.equal(await signal(),undefined);
  const age=ms=>{
    const state=ledger.load();
    state.tasks.at(-1).attempts[0].updatedAt=new Date(Date.now()-ms).toISOString();
    ledger.save(state);
  };
  age(16000);
  const ref=await signal();
  assert.ok(ref);
  assert.equal(await signal(),ref);
  const poll=await w.poll();
  assert.deepEqual(poll.pendingReceipts,[ids]);
  assert.deepEqual(poll.queuedTasks,[]);
  assert.deepEqual(poll.resumedTasks,[]);
  assert.equal(poll.claimRequest,undefined);
  assert.doesNotMatch(JSON.stringify(poll),/promptBody|T3 ACP: 中文/);
  assert.equal((await w.cmd('task.claim',ids)).status,409);
  await owner('pause',{reason:'hold'});
  assert.equal(await signal(),undefined);
  assert.equal((await w.poll()).pendingReceipts,undefined);
  await owner('resume',{});
  age(61000);
  assert.ok(await signal());
  assert.equal((await w.cmd('task.complete',{...ids,summary:'已完成'})).status,200);
  assert.equal((await w.poll()).pendingReceipts,undefined);
  assert.equal(ledger.getTask(task.taskId).attempts.length,1);
});

test('ACP fallback resolves a supplement before requesting a missing receipt',async t=>{
  const {w,submit,owner,srv}=await acpFixture(t,'offline');
  const {json:{task,attempt}}=await submit();
  const ids={taskId:task.taskId,attemptId:attempt.attemptId};
  const claim=await w.cmd('task.claim',ids);
  assert.match(claim.json.instruction,/task.complete/);
  const id=crypto.randomUUID();
  assert.equal((await owner('tasks/'+ids.taskId+'/supplement',{
    ...ids,id,text:'僅核對原結果',previous:null,bindingId:w.bindingId
  })).status,200);
  const {ledger}=srv.handler;
  const state=ledger.load();
  state.tasks.at(-1).attempts[0].updatedAt=new Date(Date.now()-61000).toISOString();
  ledger.save(state);
  const poll=await w.poll();
  assert.match(poll.instruction,/task.progress/);
  assert.equal(poll.resumedTasks[0].supplements[0].id,id);
  assert.equal(poll.pendingReceipts,undefined);
  assert.equal(poll.claimRequest,undefined);
  const complete={...ids,summary:'已核對'};
  assert.equal((await w.cmd('task.complete',complete)).status,409);
  assert.equal((await w.cmd('task.progress',{...ids,supplement:{id,status:'accepted',reason:'只核對'}})).status,200);
  assert.equal((await w.cmd('task.complete',complete)).status,200);
  assert.equal(ledger.getTask(ids.taskId).attempts.length,1);
});

for (const route of ['side', 'queue']) test('ACP safety stop is terminal and never reoffers the attempt: '+route,async t=>{
  const {srv,w,submit,sent}=await acpFixture(t,route==='queue'?'offline':undefined);
  const {json:{task,attempt}}=await submit();
  const ids={taskId:task.taskId,attemptId:attempt.attemptId};
  if(route==='side') ids.sessionId=attempt.sessionId;
  const guidance=route==='side'?sent[0].message:(await w.poll()).instruction;
  assert.match(guidance,/safety-review/);
  assert.equal((await w.cmd('task.claim',ids)).status,200);
  const stop={...ids,disposition:'blocked',error:'safety-review',summary:'安全檢查未通過，工作已停止'};
  assert.equal((await w.cmd('task.complete',stop,'stop-once')).json.disposition,'blocked');
  assert.equal((await w.cmd('task.complete',stop,'stop-once')).json.replayed,true);
  assert.equal((await w.cmd('task.complete',{...ids,summary:'late'})).status,409);
  const actual=srv.handler.ledger.getTask(task.taskId);
  assert.equal(actual.status,'blocked');
  assert.equal(actual.attempts.length,1);
  assert.equal(actual.attempts[0].error,'safety-review');
  assert.equal(JSON.stringify(await w.poll()).includes(task.taskId),false);
  assert.equal(sent.length,1);
});

for(const extra of ['', '另做一件事', '\n']) test('private echo timeout requires the entire fixed request '+JSON.stringify(extra),async t=>{
  const {srv,w,owner}=await acpFixture(t,'offline');
  const {task,attempt}=(await owner('tasks',{title:'T3 ACP: 私人純回填驗收',
    prompt:'[T3 Code ACP] 私人純回填驗收。僅在本件以 task.complete 回覆「春山1234」。禁止其他操作。'+extra,
    requestedTarget:'omi',expectedBindingId:w.bindingId,kind:'background',live:true,
    requireReady:true,allowSharing:false,includeMemory:false})).json;
  const {ledger}=srv.handler;
  const age=async ms=>{
    const state=ledger.load();
    state.tasks.at(-1).attempts[0].createdAt=new Date(Date.now()-ms).toISOString();
    ledger.save(state);
    await w.poll();
    return ledger.getTask(task.taskId).attempts[0].status;
  };
  assert.equal(await age(61000),extra.trim()?'timed_out':'queued');
  if(extra.trim()) return;
  assert.equal(await age(179000),'queued');
  assert.equal(await age(180001),'timed_out');
  assert.equal((await w.cmd('task.claim',{taskId:task.taskId,attemptId:attempt.attemptId})).status,409);
});

for(const failure of ['transport-error','unconfirmed','binding-changed','send-timeout']) test('queue poll hint fenced on '+failure,async t=>{
  const hints=[];
  const {w,submit,sent,srv,owner}=await acpFixture(t,failure,async hint=>{hints.push(hint);throw Error('unconfirmed')});
  const {task,attempt}=(await submit()).json;
  assert.equal(sent.length,1);
  assert.equal(hints.length,failure==='transport-error'?1:0);
  if(!hints.length)return;
  const hint=hints[0];
  assert.ok(hint.valid());
  assert.notEqual(hint.sessionId,sent[0].sessionId);
  assert.ok(hint.message.includes(task.taskId));
  assert.doesNotMatch(hint.message,/中文|promptBody|T3 Code ACP/);
  await owner('pause',{reason:'test'});
  assert.equal(hint.valid(),false);
  await owner('resume',{});
  const poll=await w.poll();
  assert.equal(poll.claimRequest.attemptId,attempt.attemptId);
  const ids={taskId:task.taskId,attemptId:attempt.attemptId};
  assert.equal((await w.cmd('task.claim',{...ids,sessionId:sent[0].sessionId})).status,409);
  assert.equal((await w.cmd('task.claim',ids)).status,200);
  assert.equal(hint.valid(),false);
  assert.equal((await w.cmd('task.complete',{...ids,summary:'ok'})).status,200);
  assert.equal(hints.length,1);
  assert.equal(srv.handler.ledger.getTask(task.taskId).attempts.length,1);
});

for(const outcome of ['recovers','stays down','expires while waiting']) test('refused side chat upgrade '+outcome+' without a second assignment',async t=>{
  const {pairedSender}=await import('./native/side-chats.mjs');
  const vmId='synthetic',hints=[];
  let connects=0,posts=0;
  const {srv,w,sent,submit}=await acpFixture(t,async notice=>{
    const identityKey=createHash('sha256').update(JSON.stringify(['owner','meta-muse-gadget',vmId])).digest('hex');
    await pairedSender({getWorker:()=>({preferred_vm_id:vmId,device_id:'gadget-a1b2c3',noise_host:'test.muse.ai'})},{
      retryDelays:[0,0,0],lookup:async()=>({ok:true,vm:{vmId}}),
      connect:async()=>{
        connects++;
        if(outcome==='expires while waiting'){
          const ledger=srv.handler.ledger,state=ledger.load();
          state.tasks.at(-1).attempts[0].claimDeadline=1;
          ledger.save(state);
          await w.poll();
        }
        if(outcome==='stays down'||connects<3) throw Object.assign(Error('rejected'),{httpStatus:502});
        return {close(){}};
      },
      open:async()=>({request:async()=>{posts++;return {status:200,body:Buffer.from('{"message_id":"u1"}')};}}),
    })({...notice,binding:{...notice.binding,identityKey}});
  },async hint=>{hints.push(hint);});
  const {json:{task,attempt}}=await submit();
  const ids={taskId:task.taskId,attemptId:attempt.attemptId};
  const events=()=>srv.handler.ledger.readEvents().filter(e=>e.taskId===task.taskId);
  const count=type=>events().filter(e=>e.type===type).length;
  assert.equal(sent.length,1);
  assert.deepEqual([connects,posts],{recovers:[3,1],'stays down':[4,0],'expires while waiting':[1,0]}[outcome]);
  assert.equal(count('side-chat-notified'),outcome==='recovers'?1:0);
  assert.equal(count('interactive-queue-fallback'),outcome==='recovers'?0:1);
  assert.equal(hints.length,outcome==='stays down'?1:0);
  const claim=outcome==='recovers' ? {...ids,sessionId:sent[0].sessionId} : ids;
  assert.equal((await w.cmd('task.claim',claim)).status,200);
  assert.equal((await w.cmd('task.complete',{...claim,summary:'ok'})).status,200);
  const done=srv.handler.ledger.getTask(task.taskId);
  assert.deepEqual([done.status,done.attempts.length],['done',1]);
});

const SUSPENDED_SUMMARY='Muse 正在休眠，請先打開 Muse App 再重派。';
for(const source of ['T3','網頁']) test('suspended Muse ends the '+source+' dispatch at once and never runs it after waking',async t=>{
  const {pairedSender}=await import('./native/side-chats.mjs');
  const vmId='synthetic',hints=[];
  let suspended=true,connects=0,posts=0;
  const {srv,w,sent,submit,owner}=await acpFixture(t,async notice=>{
    const identityKey=createHash('sha256').update(JSON.stringify(['owner','meta-muse-gadget',vmId])).digest('hex');
    await pairedSender({getWorker:()=>({preferred_vm_id:vmId,device_id:'gadget-a1b2c3',noise_host:'test.muse.ai'})},{
      retryDelays:[0,0,0],lookup:async()=>({ok:true,vm:{vmId,...(suspended?{suspended}:{})}}),
      connect:async()=>{
        connects++;
        if(suspended) throw Object.assign(Error('rejected'),{httpStatus:502});
        return {close(){}};
      },
      open:async()=>({request:async()=>{posts++;return {status:200,body:Buffer.from('{"message_id":"u1"}')};}}),
    })({...notice,binding:{...notice.binding,identityKey}});
  },async hint=>{hints.push(hint);});
  const dispatch=source==='T3' ? submit : ()=>owner('tasks',{title:'查住宿',prompt:'查住宿',requestedTarget:'omi',
    expectedBindingId:w.bindingId,kind:'background',live:true,requireReady:true});
  const {json:{task,attempt,doorbell}}=await dispatch();
  assert.deepEqual(doorbell,{sent:false,reason:'muse-suspended'});
  assert.deepEqual([connects,posts,hints.length],[1,0,0]);
  const seen=(await owner('tasks/'+task.taskId)).json.task;
  assert.deepEqual([seen.status,seen.attempts.length,seen.attempts[0].status,seen.attempts[0].error,seen.attempts[0].summary],
    ['blocked',1,'failed','muse-suspended',SUSPENDED_SUMMARY]);
  const count=type=>srv.handler.ledger.readEvents().filter(e=>e.taskId===task.taskId && e.type===type).length;
  assert.deepEqual([count('interactive-queue-fallback'),count('native-dead-letter')],[0,0]);

  // Awake again: the stopped work is neither offered nor claimable by either route.
  suspended=false;
  const poll=await w.poll();
  assert.ok(poll.claimRequest);
  assert.equal(JSON.stringify(poll).includes(task.taskId),false);
  const ids={taskId:task.taskId,attemptId:attempt.attemptId};
  assert.equal((await w.cmd('task.claim',ids)).status,409);
  assert.equal((await w.cmd('task.claim',{...ids,sessionId:sent[0].sessionId})).status,409);

  // Only a new dispatch by the owner runs, once.
  const again=(await dispatch()).json;
  assert.notEqual(again.task.taskId,task.taskId);
  assert.deepEqual([again.doorbell.sent,posts,sent.length],[true,1,2]);
  const claim={taskId:again.task.taskId,attemptId:again.attempt.attemptId,sessionId:sent[1].sessionId};
  assert.equal((await w.cmd('task.claim',claim)).status,200);
  assert.equal((await w.cmd('task.complete',{...claim,summary:'ok'})).status,200);
  assert.equal(srv.handler.ledger.getTask(task.taskId).status,'blocked');
});

const fences={
  '暫停':({ledger})=>ledger.pause('test'),
  '停止接單':({nativeStore},id)=>nativeStore.mutate(s=>{s.bindings[id].intakePaused=true;}),
  '撤權':({nativeStore},id)=>nativeStore.revokeBinding(id,{reason:'test'}),
  '換綁':({nativeStore},id)=>nativeStore.createPairing({workerId:'omi',replaceBindingId:id}),
  '換世代':({nativeStore},id)=>nativeStore.mutate(s=>{s.bindings[id].generation++;}),
};
// The transport checks the fences itself. The ledger must hold even if it did not.
for(const checked of [true,false]) for(const [label,change] of Object.entries(fences)) test('suspended Muse: '+label+' while connecting wins over the refusal, '+(checked?'transport':'ledger'),async t=>{
  const {pairedSender}=await import('./native/side-chats.mjs');
  const vmId='synthetic',hints=[];
  let before;
  const {srv,w,submit}=await acpFixture(t,async notice=>{
    const {ledger}=srv.handler;
    const strike=()=>{change(srv.handler,w.bindingId);before=structuredClone(ledger.load().tasks.at(-1));};
    if(!checked){strike();throw Error('muse-suspended');}
    const identityKey=createHash('sha256').update(JSON.stringify(['owner','meta-muse-gadget',vmId])).digest('hex');
    await pairedSender({getWorker:()=>({preferred_vm_id:vmId,device_id:'gadget-a1b2c3',noise_host:'test.muse.ai'})},{
      retryDelays:[0,0,0],lookup:async()=>({ok:true,vm:{vmId,suspended:true}}),
      connect:async()=>{strike();throw Object.assign(Error('rejected'),{httpStatus:502});},
      open:async()=>assert.fail('must not connect'),
    })({...notice,binding:{...notice.binding,identityKey}});
  },async hint=>{hints.push(hint);});
  const {json:{task,doorbell}}=await submit();
  assert.equal(doorbell.sent,false);
  assert.notEqual(doorbell.reason,'muse-suspended');
  assert.deepEqual(srv.handler.ledger.getTask(task.taskId),before);
  assert.equal(before.status,'queued');
  assert.equal(hints.length,0);
});

test('suspended Muse never overrides work that changed while connecting',async t=>{
  let srv;
  const f=await acpFixture(t,async()=>{
    const {ledger}=srv.handler,task=ledger.load().tasks.at(-1);
    ledger.requestStop(task.taskId,task.currentAttemptId);
    throw Error('muse-suspended');
  });
  srv=f.srv;
  const {task}=(await f.submit()).json;
  const [a]=srv.handler.ledger.getTask(task.taskId).attempts;
  assert.notEqual(a.error,'muse-suspended');
  assert.notEqual(a.stopState,'none');
});

// Fixture mail only. Nothing leaves the process.
const WAKE_WAIT_MS=5*60_000;
async function sleepingMuse(t,{sender=async()=>{},email='fixture@muse.ai',configured=true,mode='muse-suspended'}={}) {
  const mails=[],state={mode,sends:0};
  const dir=makeTempDir('omnimuse-doorbell-');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const doorbellEnvFile=join(dir,'mail-fixture.txt');
  writeFileSync(doorbellEnvFile,configured ?
    'OMNIMUSE_DOORBELL_MODE=resend\nOMNIMUSE_RESEND_API_KEY=fixture\nOMNIMUSE_DOORBELL_FROM=fixture@example.test\n' : '');
  const f=await teamFixture(t,{},{doorbellEnvFile,
    doorbellSender:async(_cfg,mail)=>{mails.push(mail);await sender(mail);},
    queueWakeSender:async()=>{throw Error('unconfirmed');},
    sideChatSender:async()=>{state.sends++;if(state.mode) throw Error(state.mode);}});
  const w=await f.pair({workerId:'omi',doorbellEmail:email});
  assert.equal((await f.owner('native/side-chat',{...role(w),previous:false,enabled:true,confirm:true})).status,200);
  const {ledger,nativeStore}=f.srv.handler;
  const dispatch=async(prompt='查住宿',web=false)=>{
    const started=Date.now();
    const {json}=await f.owner('tasks',{requestedTarget:'omi',expectedBindingId:w.bindingId,kind:'background',live:true,requireReady:true,
      ...(web ? {title:prompt,prompt} : {title:'T3 ACP: '+prompt,prompt:'[T3 Code ACP] '+prompt,allowSharing:false,includeMemory:false})});
    const ids={taskId:json.task.taskId,attemptId:json.task.currentAttemptId};
    return {ids,doorbell:json.doorbell,ms:Date.now()-started,
      now:async()=>(await f.owner('tasks/'+ids.taskId)).json.task.attempts[0],
      edit:patch=>{const s=ledger.load();Object.assign(s.tasks.find(v=>v.taskId===ids.taskId).attempts[0],patch);ledger.save(s);}};
  };
  const offered=async()=>(await w.poll()).queuedTasks.map(v=>v.taskId);
  const closed=async(job,error,status='failed')=>{
    const a=await job.now();
    assert.deepEqual([a.status,a.error],[status,error]);
    if(error.startsWith('muse-')) assert.equal(a.summary,SUSPENDED_SUMMARY);
    assert.equal((await offered()).includes(job.ids.taskId),false);
    assert.equal((await w.cmd('task.claim',job.ids)).status,409);
    assert.equal(ledger.getTask(job.ids.taskId).status,'blocked');
  };
  return {...f,w,mails,state,ledger,nativeStore,dispatch,offered,closed};
}

for(const web of [false,true]) test('sleeping Muse: one mail, then the queued '+(web?'web':'T3')+' work runs exactly once after waking',async t=>{
  const f=await sleepingMuse(t);
  // A signal seconds before the host was suspended must not suppress the mail.
  f.nativeStore.mutate(s=>{s.bindings[f.w.bindingId].lastSignalAt=new Date().toISOString();});
  const job=await f.dispatch('查住宿',web);
  assert.deepEqual(job.doorbell,{sent:false,reason:'muse-suspended'});
  assert.deepEqual([f.mails.length,f.state.sends],[1,1]);
  const waiting=await job.now();
  assert.deepEqual([waiting.status,waiting.sessionId,waiting.wake.state],['queued',undefined,'mailed']);
  assert.equal(waiting.wake.deadline-waiting.wake.mailedAt,WAKE_WAIT_MS);
  assert.doesNotMatch(JSON.stringify(f.mails),/查住宿/);

  // The ordinary 60 s claim limit does not cut the wait short.
  job.edit({createdAt:new Date(Date.now()-120_000).toISOString()});
  assert.deepEqual(await f.offered(),[job.ids.taskId]);
  const claims=await Promise.all(['one','two'].map(key=>f.w.cmd('task.claim',job.ids,key)));
  assert.deepEqual(claims.map(r=>r.status).sort(),[200,409]);
  // Once claimed, the work outlives the wake deadline.
  job.edit({wake:{...waiting.wake,deadline:1}});
  assert.equal((await f.w.cmd('task.complete',{...job.ids,summary:'ok'})).status,200);
  assert.equal((await f.w.cmd('task.claim',job.ids,'three')).status,409);
  assert.deepEqual(await f.offered(),[]);
  assert.deepEqual([(await job.now()).status,f.mails.length,f.state.sends],['done',1,1]);
});

for(const woke of [false,true]) test('sleeping Muse: work past the wake deadline never runs, '+(woke?'awake but unclaimed':'still asleep'),async t=>{
  const f=await sleepingMuse(t);
  const job=await f.dispatch();
  const {wake}=await job.now();
  if(woke) f.nativeStore.mutate(s=>{s.bindings[f.w.bindingId].lastSignalAt=new Date(wake.since+1000).toISOString();});
  job.edit({wake:{...wake,deadline:Date.now()-1}});
  // A late claim closes the work by itself, without waiting for the timer.
  assert.equal((await f.w.cmd('task.claim',job.ids)).status,409);
  await f.closed(job,woke?'unclaimed-timeout':'muse-wake-timeout','timed_out');
  assert.equal(f.mails.length,1);
});

for(const [label,options,mails] of [
  ['the mail fails',{sender:async()=>{throw Error('smtp-error-535');}},1],
  ['mail is not configured',{configured:false},0],
  ['no wake address is set',{email:null},0],
]) test('sleeping Muse: reports at once when '+label,async t=>{
  const f=await sleepingMuse(t,options);
  const job=await f.dispatch();
  await f.closed(job,'muse-suspended');
  assert.deepEqual([f.mails.length,f.state.sends],[mails,1]);
});

test('sleeping Muse: jobs share one mail, its cooldown and its deadline',async t=>{
  const f=await sleepingMuse(t);
  const [a,b]=await Promise.all([f.dispatch('甲'),f.dispatch('乙')]);
  const c=await f.dispatch('丙');
  assert.equal(f.mails.length,1);
  const waits=await Promise.all([a,b,c].map(async j=>(await j.now()).wake));
  assert.equal(new Set(waits.map(v=>v.deadline)).size,1);
  assert.ok(waits.every(v=>v.state==='mailed'));

  // Inside the cooldown but past its own wait, the old mail did not help.
  const age=patch=>f.nativeStore.mutate(s=>Object.assign(s.doorbell.omi,patch));
  age({lastSentAt:Date.now()-10*60_000});
  await f.closed(await f.dispatch('丁'),'muse-suspended');
  age({lastSentAt:Date.now()-16*60_000,dailyCount:24});
  await f.closed(await f.dispatch('戊'),'muse-suspended');
  assert.equal(f.mails.length,1);
});

test('sleeping Muse: a slow mail never delays the response or overrides claimed work',async t=>{
  const gates=[];
  const f=await sleepingMuse(t,{sender:()=>new Promise((_,reject)=>gates.push(reject))});
  const first=await f.dispatch('甲');
  assert.ok(first.ms<5000);
  const {wake}=await first.now();
  assert.deepEqual([wake.state,wake.deadline-wake.since],['mailing',WAKE_WAIT_MS]);
  assert.equal((await f.w.cmd('task.claim',first.ids)).status,200);
  gates[0](Error('smtp-timeout'));
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal((await first.now()).status,'in_progress');
  assert.equal((await f.w.cmd('task.complete',{...first.ids,summary:'ok'})).status,200);

  const second=await f.dispatch('乙');
  assert.equal((await second.now()).status,'queued');
  gates[1](Error('smtp-timeout'));
  await new Promise(resolve=>setTimeout(resolve,20));
  await f.closed(second,'muse-suspended');
});

for(const mode of [null,'transport-error']) test('awake Muse gets no mail: '+(mode ?? 'delivered'),async t=>{
  const f=await sleepingMuse(t,{mode});
  const job=await f.dispatch();
  const a=await job.now();
  assert.deepEqual([f.mails.length,a.status,a.wake],[0,'queued',undefined]);
  assert.equal(job.doorbell.sent,!mode);
  assert.equal(job.doorbell.fallback,mode ? 'queue' : undefined);
  assert.equal((await f.w.cmd('task.claim',{...job.ids,...(mode?{}:{sessionId:a.sessionId})})).status,200);
});

for(const [label,change] of Object.entries(fences)) test('sleeping Muse: '+label+' stops the mail and the work',async t=>{
  let fail;
  const f=await sleepingMuse(t,{sender:()=>new Promise((_,reject)=>{fail=reject;})});
  // The second job waits for the first mail. That one fails, so the second would send its own.
  const first=await f.dispatch('甲'),second=await f.dispatch('乙');
  assert.equal(f.mails.length,1);
  const before=[await first.now(),await second.now()];
  assert.deepEqual(before.map(a=>[a.status,a.wake.state]),[['queued','mailing'],['queued','mailing']]);
  change(f.srv.handler,f.w.bindingId);
  fail(Error('smtp-timeout'));
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(f.mails.length,1);
  // Only the mail outcome is noted. The work itself is neither ended nor moved.
  assert.deepEqual([await first.now(),await second.now()],before.map(a=>({...a,wake:{...a.wake,state:'unsent'}})));
  for(const job of [first,second]) assert.notEqual((await f.w.cmd('task.claim',job.ids)).status,200);
});

// A pause or a closed intake is temporary, so the outcome has to be there when it ends.
const interruptions={
  '暫停':[f=>f.ledger.pause('test'),f=>f.ledger.resume()],
  '停止接單':[f=>f.nativeStore.mutate(s=>{s.bindings[f.w.bindingId].intakePaused=true;}),
    f=>f.nativeStore.mutate(s=>{s.bindings[f.w.bindingId].intakePaused=false;})],
};
for(const [label,[begin,end]] of Object.entries(interruptions)) {
  test('sleeping Muse: a mail that fails during '+label+' ends the work on resuming',async t=>{
    let fail;
    const f=await sleepingMuse(t,{sender:()=>new Promise((_,reject)=>{fail=reject;})});
    const first=await f.dispatch('甲'),second=await f.dispatch('乙');
    begin(f);
    fail(Error('smtp-error-535'));
    await new Promise(resolve=>setTimeout(resolve,20));
    // The first mail failed, the second was never sent.
    assert.equal(f.mails.length,1);
    for(const job of [first,second]) assert.deepEqual([(await job.now()).status,(await job.now()).error],['queued',null]);
    end(f);
    // Well inside the deadline, and the claim comes before any poll.
    assert.equal((await f.w.cmd('task.claim',first.ids)).status,409);
    for(const job of [first,second]) await f.closed(job,'muse-suspended');
  });

  test('sleeping Muse: a mail that succeeds during '+label+' still counts on resuming',async t=>{
    let sent;
    const f=await sleepingMuse(t,{sender:()=>new Promise(resolve=>{sent=resolve;})});
    const job=await f.dispatch();
    begin(f);
    sent();
    await new Promise(resolve=>setTimeout(resolve,20));
    const {wake}=await job.now();
    assert.deepEqual([wake.state,wake.deadline-wake.mailedAt],['mailed',WAKE_WAIT_MS]);
    assert.deepEqual(await f.offered(),[]);
    end(f);
    assert.deepEqual(await f.offered(),[job.ids.taskId]);
    assert.equal((await f.w.cmd('task.claim',job.ids)).status,200);
    assert.equal((await f.w.cmd('task.complete',{...job.ids,summary:'ok'})).status,200);
    assert.equal(f.mails.length,1);
  });

  test('sleeping Muse: '+label+' past the deadline leaves the work alone, resuming ends it',async t=>{
    const f=await sleepingMuse(t);
    const job=await f.dispatch();
    begin(f);
    job.edit({wake:{...(await job.now()).wake,deadline:Date.now()-1}});
    assert.deepEqual(await f.offered(),[]);
    assert.deepEqual([(await job.now()).status,(await job.now()).error],['queued',null]);
    end(f);
    assert.deepEqual(await f.offered(),[]);
    await f.closed(job,'muse-wake-timeout','timed_out');
  });
}

test('sleeping Muse: a failed mail ends the work even after side chats are turned off',async t=>{
  let fail;
  const f=await sleepingMuse(t,{sender:()=>new Promise((_,reject)=>{fail=reject;})});
  const job=await f.dispatch();
  // The binding stays ready, so the ordinary queue would still offer this work.
  f.nativeStore.mutate(s=>{s.bindings[f.w.bindingId].sideChatOptIn=false;});
  fail(Error('smtp-error-535'));
  await new Promise(resolve=>setTimeout(resolve,20));
  await f.closed(job,'muse-suspended');
});

test('sleeping Muse: a restart while mailing ends without claiming that a mail was sent',async t=>{
  const f=await sleepingMuse(t,{sender:()=>new Promise(()=>{})});
  const job=await f.dispatch();
  assert.equal((await job.now()).wake.state,'mailing');
  // The mail promise dies with the process. Only the stored record is left.
  const srv=await startStandaloneServer({dataDir:f.ledger.dataDir,publicOrigin:'https://'+f.publicHost,
    publicHost:f.publicHost,privatePort:0,publicPort:0,sourceReaders:{}});
  t.after(()=>srv.close());
  const {ledger,native}=srv.handler;
  const row=()=>ledger.getTask(job.ids.taskId).attempts[0];
  assert.deepEqual([row().status,row().wake.state],['queued','mailing']);
  job.edit({wake:{...row().wake,deadline:Date.now()-1}});
  await native.recheckDoorbells();
  assert.deepEqual([row().status,row().error,row().summary],['timed_out','muse-wake-unconfirmed',SUSPENDED_SUMMARY]);
});
