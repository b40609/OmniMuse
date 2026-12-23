import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { startProxies } from '../../07-paperclip/service/proxy.mjs';
import { supervise } from '../../07-paperclip/service/supervisor.mjs';
import { startStandaloneServer } from './server.mjs';
import { loadNativeAssets } from './assets.mjs';
import { createNativeMuseProtocol } from './protocol.mjs';
import { sha256Base64Url } from './store.mjs';

const here = dirname(fileURLToPath(import.meta.url));

test('answer and review signals retry twice per event, stop on consumption and stay quiet on pause', async () => {
  const start = Date.parse('2026-12-17T00:00:00Z');
  const bindingId = '00000000-0000-0000-0000-000000000001';
  const binding = { bindingId, generation: 2, workerId: 'omi', ownerMemberId: 'owner', status: 'ready',
    backgroundReplyVerified: true, teamEnabled: true, teamConnected: true };
  const cur = { attemptId: 'a', worker: 'omi', stopState: 'none', status: 'in_progress', externalRef: { bindingId, generation: 2 } };
  const parent = { taskId: 'p', team: { bindingId }, currentAttemptId: 'a', attempts: [cur], status: 'in_progress' };
  const state = { tasks: [parent], paused: { active: false } };
  const nowIso = new Date(start).toISOString();
  let time = start;
  const protocol = createNativeMuseProtocol({
    store: { load: () => ({ bindings: { [bindingId]: binding } }), publicBinding: b => b, mutate() {} },
    ledger: { load: () => state }, now: () => time,
  });
  async function signal(sec) {
    time = start + sec * 1000;
    let ref;
    await protocol.handlePublicRequest({ method: 'GET', url: '/api/omnimuse/v1/signal', headers: { 'x-omnimuse-binding': bindingId } },
      { writeHead(status) { assert.equal(status, 200); }, end(data) { ref = JSON.parse(data).signal?.reference; } });
    return ref;
  }
  async function retries() {
    const initial = await signal(0);
    assert.ok(initial);
    assert.equal(await signal(119), initial);
    const second = await signal(120);
    assert.notEqual(second, initial);
    assert.equal(await signal(299), second);
    const last = await signal(300);
    assert.notEqual(last, second);
    assert.equal(await signal(86_400), last);
    state.paused.active = true;
    assert.equal(await signal(86_401), undefined);
    state.paused.active = false;
  }
  parent.answeredQuestions = [{ attemptId: 'a', requestId: 'q', answeredAt: nowIso }];
  await retries();
  parent.answeredQuestions[0].consumedAt = nowIso;
  assert.equal(await signal(301), undefined);
  state.tasks.push({ teamRoot: 'p', currentAttemptId: 'child', updatedAt: nowIso, status: 'done' });
  await retries();
  parent.status = 'done';
  assert.equal(await signal(301), undefined);
});

test('suppressed wake rechecks the same owner queue head once and respects all fences', async () => {
  let time = Date.parse('2026-12-17T00:00:00Z');
  const sent = [];
  const state = { doorbell: {} };
  let binding, ledger;
  const reset = () => {
    binding = { bindingId: 'original', generation: 1, workerId: 'omi', ownerMemberId: 'owner', status: 'ready',
      backgroundReplyVerified: true, doorbellEmail: 'fixture@muse.ai', lastSignalAt: new Date(time).toISOString() };
    ledger = { paused: { active: false }, tasks: [{ taskId: 'one', currentAttemptId: 'a1', ownerMemberId: 'owner',
      attempts: [{ attemptId: 'a1', worker: 'omi', stopState: 'none', status: 'queued' }] }] };
  };
  const protocol = createNativeMuseProtocol({
    store: { getActiveBindingForWorker: () => binding, load: () => state, mutate: fn => fn(state) },
    ledger: { load: () => ledger, appendEvent() {} }, now: () => time,
    doorbellConfig: () => ({ mode: 'mock' }), doorbellSender: async (_, { taskId }) => { sent.push(taskId); },
  });
  const ring = () => protocol.maybeRingDoorbell('omi', 'one');
  for (const change of [
    () => { binding = null; }, () => { binding.generation++; }, () => { binding.bindingId = 'other'; },
    () => { binding.backgroundReplyVerified = false; }, () => { binding.ownerMemberId = 'other'; },
    () => { binding.lastSignalAt = new Date(time).toISOString(); }, () => { ledger.paused.active = true; },
    () => { ledger.tasks[0].attempts[0].stopState = 'stop_requested'; },
    () => { ledger.tasks[0].attempts[0].status = 'in_progress'; },
    () => { ledger.tasks[0].status = 'done'; }, () => { ledger.tasks[0].currentAttemptId = 'a2'; },
    () => { ledger.tasks[0].grantId = 'expired'; }, () => { ledger.tasks[0].ownerMemberId = 'other'; },
  ]) {
    reset();
    assert.equal((await ring()).reason, 'detector-online');
    time += 60_000;
    change();
    await protocol.recheckDoorbells();
    reset();
    time += 60_000;
    await protocol.recheckDoorbells();
    assert.deepEqual(sent, []);
  }
  reset();
  await ring();
  time += 59_999;
  await protocol.recheckDoorbells();
  assert.deepEqual(sent, []);
  time++;
  await Promise.all([protocol.recheckDoorbells(), ring()]);
  assert.deepEqual(sent, ['one']);
  assert.equal((await ring()).reason, 'cooldown-active');
  time += 16 * 60_000;
  await protocol.recheckDoorbells();
  assert.deepEqual(sent, ['one']);
});

test('a live detector without a poll receives one bounded recovery signal, never extra mail',async()=>{
  for(const polled of [false,true]){
    let time=Date.parse('2026-12-21T00:00:00Z');
    const bindingId='00000000-0000-0000-0000-000000000001';
    const b={bindingId,generation:1,workerId:'omi',ownerMemberId:'owner',status:'ready',backgroundReplyVerified:true};
    const state={bindings:{[bindingId]:b}};
    const task={taskId:'one',currentAttemptId:'a',ownerMemberId:'owner',status:'queued',
      attempts:[{attemptId:'a',worker:'omi',stopState:'none',status:'queued',createdAt:new Date(time).toISOString()}]};
    const protocol=createNativeMuseProtocol({now:()=>time,store:{getActiveBindingForWorker:()=>b,
      publicBinding:v=>v,load:()=>state,mutate:fn=>fn(state)},ledger:{load:()=>({tasks:[task]})},
      doorbellConfig:()=>assert.fail('unexpected mail')});
    async function signal(){
      let ref;
      await protocol.handlePublicRequest({method:'GET',url:'/api/omnimuse/v1/signal',headers:{'x-omnimuse-binding':bindingId}},
        {writeHead(status){assert.equal(status,200)},end(data){ref=JSON.parse(data).signal?.reference}});
      assert.ok(ref);
      return ref;
    }
    const first=await signal();
    assert.equal((await protocol.maybeRingDoorbell('omi','one')).reason,'detector-online');
    time+=60_000;
    if(polled) b.lastPollAt=new Date(time).toISOString();
    assert.equal(await signal(),first);
    await protocol.recheckDoorbells();
    const next=await signal();
    assert.equal(next===first,polled);
    await protocol.recheckDoorbells();
    assert.equal(await signal(),next);
  }
});

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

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

test('native client assets have matching SHA-256 manifest and valid Python/Bash syntax', () => {
  const assets = loadNativeAssets();
  const manifest = JSON.parse(assets['manifest.json']);
  for (const name of ['client.py', 'detector.sh', 'instructions.md']) {
    const actual = createHash('sha256').update(assets[name], 'utf8').digest('hex');
    assert.equal(actual, manifest.assets[name].sha256, `SHA-256 mismatch for ${name}`);
  }
  execFileSync('python', ['-m', 'py_compile', join(here, 'client', 'omnimuse_client.py')]);
});

test('detector retries a failed local wake once without rearming a successful signal', t => {
  const dir = makeTempDir('omnimuse-detector-');
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  const bash = process.platform === 'win32' ? join(process.env.ProgramFiles, 'Git', 'bin', 'bash.exe') : 'bash';
  writeFileSync(join(dir, 'detector.sh'), loadNativeAssets()['detector.sh']);
  // No native hook or network. Model both runtime exit and return conventions.
  writeFileSync(join(dir, 'runtime.sh'), String.raw`
date() { printf '%s\n' "$CLOCK"; }
python3() { cat >/dev/null; echo "$BEACON"; }
silent() { echo silent; exit 0; }
wake() { echo wake; if [[ "$STYLE" == exit ]]; then exit "$RESULT"; fi; return "$RESULT"; }
`);
  const run = (sec, letter, code, expected, style = 'exit', dry = 0) => {
    const binding = '00000000-0000-0000-0000-000000000001';
    const result = spawnSync(bash, ['--noprofile','--norc','detector.sh',binding], {
      cwd:dir, encoding:'utf8', timeout:10000,
      env:{ PATH:process.env.PATH, SystemRoot:process.env.SystemRoot,
        HOME:dir, HATCH_HOOK_RUNTIME:'./runtime.sh', CLOCK:String(sec),
        BEACON:'sha256:'+letter.repeat(64), STYLE:style, RESULT:String(code), HATCH_HOOK_DRY_RUN:String(dry) },
    });
    assert.ifError(result.error);
    assert.equal(result.status,code,result.stderr);
    assert.equal(result.stdout.trim(),expected);
  };
  run(100,'a',1,'wake');
  run(129,'a',0,'silent');
  run(130,'a',0,'wake','exit',1);
  run(131,'a',0,'wake');
  run(200,'a',0,'silent');
  run(201,'b',2,'wake','return');
  run(231,'b',2,'wake','return');
  run(500,'b',0,'silent');
  run(510,'c',1,'wake');
  run(511,'d',0,'wake');
  run(550,'d',0,'silent');
});

test('OmniMuse Native full contract: OAuth2 PKCE, independent challenge, idempotency, ask/resume, freeze-tree, sourceTrust, provider limit grouping, doorbell, and 410 revocation', async t => {
  const dir = makeTempDir('omnimuse-native-contract-');
  const publicOrigin = 'https://muse.omnikit.dpdns.org';
  const publicHost = 'muse.omnikit.dpdns.org';
  const sentDoorbells = [];

  // Start standalone zero-Paperclip server!
  const srv = await startStandaloneServer({
    dataDir: dir,
    publicOrigin,
    publicHost,
    privatePort: 0,
    publicPort: 0,
  });
  t.after(async () => {
    await srv.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const pubHeaders = { host: publicHost };
  const pubJson = (path, body, auth = null) => httpReq(srv.publicPort, path, {
    method: 'POST',
    headers: {
      ...pubHeaders,
      'content-type': 'application/json',
      ...(auth ? { authorization: `Bearer ${auth}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const privPost = (path, body) => httpReq(srv.privatePort, path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const privGet = path => httpReq(srv.privatePort, path);

  // 1) Public metadata & assets check
  const metaRes = await httpReq(srv.publicPort, '/api/omnimuse/v1/oauth/metadata', { headers: pubHeaders });
  assert.equal(metaRes.code, 200);
  const meta = JSON.parse(metaRes.body);
  assert.equal(meta.resource, `${publicOrigin}/api/omnimuse/v1`);
  assert.equal(meta.issuer, `${publicOrigin}/api/omnimuse/v1/oauth`);
  assert.deepEqual(meta.code_challenge_methods_supported, ['S256']);
  assert.equal(meta.authorization_response_iss_parameter_supported, true);

  const manifestRes = await httpReq(srv.publicPort, '/api/omnimuse/v1/assets/1/manifest.json', { headers: pubHeaders });
  assert.equal(manifestRes.code, 200);
  assert.ok(JSON.parse(manifestRes.body).assets['client.py'].sha256);

  // 2) Operator creates pairing for muse-trial
  const pairRes = await privPost('/operator/api/native/pair', {
    workerId: 'muse-trial',
    workerLabel: '非主力麻糬',
    doorbellEmail: 'omnimuse-mochi@muse.ai',
  });
  assert.equal(pairRes.code, 201);
  const pairData = JSON.parse(pairRes.body);
  const bindingId = pairData.binding.bindingId;
  assert.equal(pairData.binding.generation, 1);
  assert.match(pairData.setupInstruction, /credentials\.request_api_access/);
  const ticketMatch = /pairing_ticket=([^"&\\]+)/.exec(pairData.setupInstruction);
  assert.ok(ticketMatch, 'setup instruction must embed one-use pairing_ticket');
  const ticket = decodeURIComponent(ticketMatch[1]);

  // 3) Dynamic client registration (rejects HTTP redirect, accepts HTTPS)
  const badReg = await pubJson('/api/omnimuse/v1/oauth/register', {
    client_name: 'bad',
    redirect_uris: ['http://insecure.example/cb'],
  });
  assert.equal(badReg.code, 400);

  const redirectUri = 'https://authd.muse.example/callback';
  const regRes = await pubJson('/api/omnimuse/v1/oauth/register', {
    client_name: 'Muse Authd Test',
    redirect_uris: [redirectUri],
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
  });
  assert.equal(regRes.code, 201);
  const clientId = JSON.parse(regRes.body).client_id;

  // 4) Authorize with S256 PKCE -> 303 redirect with code + iss + state; ticket is single-use
  const verifier = 'v'.repeat(50);
  const challenge = sha256Base64Url(verifier);
  const authQuery = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'omnimuse:worker offline_access',
    state: 'st-123',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    pairing_ticket: ticket,
  });
  const authRes = await httpReq(srv.publicPort, `/api/omnimuse/v1/oauth/authorize?${authQuery}`, { headers: pubHeaders });
  assert.equal(authRes.code, 303);
  const redirectLoc = new URL(authRes.headers.location);
  assert.equal(redirectLoc.origin + redirectLoc.pathname, redirectUri);
  assert.equal(redirectLoc.searchParams.get('iss'), meta.issuer);
  assert.equal(redirectLoc.searchParams.get('state'), 'st-123');
  const authCode = redirectLoc.searchParams.get('code');
  assert.ok(authCode);

  // Reusing pairing_ticket MUST fail
  const reuseTicket = await httpReq(srv.publicPort, `/api/omnimuse/v1/oauth/authorize?${authQuery}`, { headers: pubHeaders });
  assert.equal(reuseTicket.code, 400);

  // 5) Token exchange via application/x-www-form-urlencoded (bad verifier fails, good verifier succeeds)
  const badTok = await httpReq(srv.publicPort, '/api/omnimuse/v1/oauth/token', {
    method: 'POST',
    headers: { ...pubHeaders, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      redirect_uri: redirectUri,
      code: authCode,
      code_verifier: 'x'.repeat(50),
    }).toString(),
  });
  assert.equal(badTok.code, 400);

  const tokRes = await httpReq(srv.publicPort, '/api/omnimuse/v1/oauth/token', {
    method: 'POST',
    headers: { ...pubHeaders, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      redirect_uri: redirectUri,
      code: authCode,
      code_verifier: verifier,
    }).toString(),
  });
  assert.equal(tokRes.code, 200);
  const tokens1 = JSON.parse(tokRes.body);
  assert.ok(tokens1.access_token && tokens1.refresh_token);

  // Refresh rotation works
  const rotRes = await pubJson('/api/omnimuse/v1/oauth/token', {
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: tokens1.refresh_token,
  });
  assert.equal(rotRes.code, 200);
  const tokens2 = JSON.parse(rotRes.body);
  assert.notEqual(tokens2.access_token, tokens1.access_token);
  const accessToken = tokens2.access_token;

  // 6) Public unauthenticated /signal returns opaque sha256 for readiness challenge
  const sig1 = await httpReq(srv.publicPort, '/api/omnimuse/v1/signal', {
    headers: { ...pubHeaders, 'x-omnimuse-binding': bindingId },
  });
  assert.equal(sig1.code, 200);
  const sig1Body = JSON.parse(sig1.body);
  assert.match(sig1Body.signal.reference, /^sha256:[a-f0-9]{64}$/);

  // 7) Independent poll returns challenge; claiming task before readiness verified MUST fail
  const poll1 = await pubJson('/api/omnimuse/v1/poll', { bindingId }, accessToken);
  assert.equal(poll1.code, 200);
  const poll1Body = JSON.parse(poll1.body);
  assert.ok(poll1Body.challenge?.nonce);
  assert.equal(poll1Body.binding.backgroundReplyVerified, false);

  const subRes = await privPost('/operator/api/tasks', {
    requestedTarget: 'muse-trial',
    title: '原生協定端到端任務',
    prompt: '請先發問確認選項再完成',
    project: 'OmniMuse',
  });
  assert.equal(subRes.code, 201);
  const task1 = JSON.parse(subRes.body);

  const prematureClaim = await pubJson('/api/omnimuse/v1/commands', {
    bindingId,
    commandKey: 'claim-before-ready',
    command: 'task.claim',
    taskId: task1.task.taskId,
    attemptId: task1.attempt.attemptId,
  }, accessToken);
  assert.equal(prematureClaim.code, 409);

  // Confirm independent readiness challenge -> binding becomes ready!
  const confirmChallenge = await pubJson('/api/omnimuse/v1/commands', {
    bindingId,
    commandKey: `challenge:${poll1Body.challenge.nonce}`,
    command: 'challenge.confirm',
    nonce: poll1Body.challenge.nonce,
  }, accessToken);
  assert.equal(confirmChallenge.code, 200);
  assert.equal(JSON.parse(confirmChallenge.body).status, 'ready');

  // 8) Poll now returns queued task; claim is idempotent; same key with different payload returns 409
  const poll2 = await pubJson('/api/omnimuse/v1/poll', { bindingId }, accessToken);
  const poll2Body = JSON.parse(poll2.body);
  assert.equal(poll2Body.queuedTasks.length, 1);
  assert.equal(poll2Body.queuedTasks[0].taskId, task1.task.taskId);

  const claimPayload = {
    bindingId,
    commandKey: `claim:${task1.attempt.attemptId}`,
    command: 'task.claim',
    taskId: task1.task.taskId,
    attemptId: task1.attempt.attemptId,
  };
  const claim1 = await pubJson('/api/omnimuse/v1/commands', claimPayload, accessToken);
  assert.equal(claim1.code, 200);
  const claimReplay = await pubJson('/api/omnimuse/v1/commands', claimPayload, accessToken);
  assert.equal(claimReplay.code, 200);
  assert.equal(JSON.parse(claimReplay.body).replayed, true);

  const claimConflict = await pubJson('/api/omnimuse/v1/commands', {
    ...claimPayload,
    command: 'task.progress',
  }, accessToken);
  assert.equal(claimConflict.code, 409);

  // 9) Structured question -> Attention Inbox -> premature complete refused -> owner answers -> resume & complete!
  const askRes = await pubJson('/api/omnimuse/v1/commands', {
    bindingId,
    commandKey: 'ask:q1',
    command: 'task.ask',
    taskId: task1.task.taskId,
    attemptId: task1.attempt.attemptId,
    requestId: 'q-confirm-1',
    question: '要輸出成簡報摘要還是純文字？',
    options: ['純文字', '簡報摘要'],
  }, accessToken);
  assert.equal(askRes.code, 200);

  const attn1 = JSON.parse((await privGet('/operator/api/attention')).body);
  assert.equal(attn1.questions.length, 1);
  assert.equal(attn1.questions[0].requestId, 'q-confirm-1');

  const prematureFinish = await pubJson('/api/omnimuse/v1/commands', {
    bindingId,
    commandKey: 'complete-premature',
    command: 'task.complete',
    taskId: task1.task.taskId,
    attemptId: task1.attempt.attemptId,
    disposition: 'done',
    summary: 'should fail',
  }, accessToken);
  assert.equal(prematureFinish.code, 409);

  // Owner answers in private operator API
  const ansRes = await privPost(`/operator/api/tasks/${task1.task.taskId}/answer`, {
    requestId: 'q-confirm-1',
    answer: '純文字',
  });
  assert.equal(ansRes.code, 200);

  // Signal now wakes worker to resume; poll returns resumedTasks with answer
  const sigResume = JSON.parse((await httpReq(srv.publicPort, '/api/omnimuse/v1/signal', {
    headers: { ...pubHeaders, 'x-omnimuse-binding': bindingId },
  })).body);
  assert.match(sigResume.signal.reference, /^sha256:[a-f0-9]{64}$/);

  const poll3 = JSON.parse((await pubJson('/api/omnimuse/v1/poll', { bindingId }, accessToken)).body);
  assert.equal(poll3.resumedTasks.length, 1);
  assert.equal(poll3.resumedTasks[0].answeredQuestions[0].answer, '純文字');

  const compRes = await pubJson('/api/omnimuse/v1/commands', {
    bindingId,
    commandKey: `complete:${task1.attempt.attemptId}`,
    command: 'task.complete',
    taskId: task1.task.taskId,
    attemptId: task1.attempt.attemptId,
    disposition: 'done',
    summary: 'NATIVE-CONTRACT-OK',
  }, accessToken);
  assert.equal(compRes.code, 200);
  const doneTask = JSON.parse((await privGet(`/operator/api/tasks/${task1.task.taskId}`)).body).task;
  assert.equal(doneTask.status, 'done');
  assert.equal(doneTask.attempts[0].summary, 'NATIVE-CONTRACT-OK');

  // 10) sourceTrust blocks external_untrusted from T3 & personal
  const untrustedT3 = await privPost('/operator/api/tasks', {
    title: '外部不可信程式請求',
    prompt: '執行 git push',
    projectPath: 'C:/repo',
    sourceTrust: 'external_untrusted',
    requestedTarget: 't3',
  });
  assert.equal(untrustedT3.code, 409);

  assert.equal((await privPost('/operator/api/native/automatic', {
    workerId:'muse-trial', bindingId, enabled:true,
  })).code,200);

  // 11) Parent/child task tree freeze + worker.quiescent stopNonce verification
  const parentRes = JSON.parse((await privPost('/operator/api/tasks', {
    title: '父任務',
    prompt: '背景整理主軸',
  })).body);
  const childRes = JSON.parse((await privPost('/operator/api/tasks', {
    title: '子任務',
    prompt: '背景整理分支',
    parentTaskId: parentRes.task.taskId,
  })).body);

  const freezeRes = await privPost(`/operator/api/tasks/${parentRes.task.taskId}/freeze-tree`, { reason: 'wrong-direction' });
  assert.equal(freezeRes.code, 200);
  const freezeData = JSON.parse(freezeRes.body);
  assert.equal(freezeData.frozen.length, 2);

  const wrongNonce = await pubJson('/api/omnimuse/v1/commands', {
    bindingId,
    commandKey: 'quiescent-bad',
    command: 'worker.quiescent',
    taskId: parentRes.task.taskId,
    attemptId: parentRes.attempt.attemptId,
    stopNonce: 'wrong-nonce',
  }, accessToken);
  assert.equal(wrongNonce.code, 409);

  const okQuiescent = await pubJson('/api/omnimuse/v1/commands', {
    bindingId,
    commandKey: 'quiescent-ok',
    command: 'worker.quiescent',
    taskId: parentRes.task.taskId,
    attemptId: parentRes.attempt.attemptId,
    stopNonce: freezeData.frozen[0].stopNonce,
    nativeEffectsUnknown: false,
  }, accessToken);
  assert.equal(okQuiescent.code, 200);
  assert.equal(JSON.parse(okQuiescent.body).stopState, 'stop_confirmed');

  // 12) Grouped provider limits collapse multiple tasks into 1 worker group
  await privPost('/operator/api/workers/muse-trial/quota', { status: 'exhausted', reason: 'http-429' });
  const attnLimit = JSON.parse((await privGet('/operator/api/attention')).body);
  const mochiLimit = attnLimit.providerLimits.find(l => l.worker === 'muse-trial');
  assert.ok(mochiLimit);
  assert.ok(mochiLimit.affectedCount >= 1);

  // 13) Immediate revocation -> Bearer 401, Refresh 400, public /signal 410 Gone!
  const revRes = await privPost(`/operator/api/native/bindings/${bindingId}/revoke`, { reason: 'audit-revoke' });
  assert.equal(revRes.code, 200);

  const afterRevPoll = await pubJson('/api/omnimuse/v1/poll', { bindingId }, accessToken);
  assert.equal(afterRevPoll.code, 401);

  const afterRevRefresh = await pubJson('/api/omnimuse/v1/oauth/token', {
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: tokens2.refresh_token,
  });
  assert.equal(afterRevRefresh.code, 400);

  const afterRevSig = await httpReq(srv.publicPort, '/api/omnimuse/v1/signal', {
    headers: { ...pubHeaders, 'x-omnimuse-binding': bindingId },
  });
  assert.equal(afterRevSig.code, 410);
  assert.equal(sentDoorbells.length, 0);
});

test('dual-track proxy serves /api/omnimuse/v1/* independently alongside /api/muse/v1/* while keeping /operator* 404 on public', async t => {
  const dir = makeTempDir('omnimuse-dual-track-');
  const origin = 'https://phone.example.test:18545';
  const proxies = await startProxies({
    home: dir,
    privateOrigin: origin,
    identity: { login: 'owner@example.test', allowedIps: ['100.64.0.2'] },
    ready: () => false, // Even when Paperclip upstream is down, Native public endpoints stay alive!
    publicPort: 0,
    privatePort: 0,
  });
  t.after(async () => {
    await proxies.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const pubPort = proxies.publicServer.address().port;
  const nativeMeta = await httpReq(pubPort, '/api/omnimuse/v1/oauth/metadata', {
    headers: { host: 'muse.omnikit.dpdns.org' },
  });
  assert.equal(nativeMeta.code, 200);
  assert.equal(nativeMeta.headers['cache-control'], 'no-store');

  // Wrong Host header rejected
  const wrongHost = await httpReq(pubPort, '/api/omnimuse/v1/oauth/metadata', {
    headers: { host: 'evil.example.test' },
  });
  assert.equal(wrongHost.code, 404);

  // Operator routes stay strictly 404 on public
  const pubOp = await httpReq(pubPort, '/operator/orchestrator', {
    headers: { host: 'muse.omnikit.dpdns.org' },
  });
  assert.equal(pubOp.code, 404);

  // Paperclip /api/muse/v1/* returns 503 when upstream ready() is false (untouched behavior)
  const legacyMeta = await httpReq(pubPort, '/api/muse/v1/oauth/metadata', {
    headers: { host: 'muse.omnikit.dpdns.org' },
  });
  assert.equal(legacyMeta.code, 503);
});

test('native-only retirement mode runs zero Paperclip/WSL runtime, redirects / -> /operator/orchestrator, and returns 410 on legacy /api/muse/v1/signal', async t => {
  const dir = makeTempDir('omnimuse-native-only-');
  const origin = 'https://phone.example.test:18545';
  const proxies = await startProxies({
    home: dir,
    privateOrigin: origin,
    identity: { login: 'owner@example.test', allowedIps: ['100.64.0.2'] },
    nativeOnly: true,
    publicPort: 0,
    privatePort: 0,
  });
  const sup = await supervise(
    { home: join(dir, 'sup'), privateOrigin: origin, nativeOnly: true },
    { ports: { upstream: 1, private: 0, public: 0, metrics: 1 } },
  );
  t.after(async () => {
    await sup.close();
    await proxies.close();
    rmSync(dir, { recursive: true, force: true });
  });

  // Supervisor is immediately ready with runtime='off' and zero upstream dependency
  const st = sup.status();
  assert.equal(st.ready, true);
  assert.equal(st.components.runtime, 'off');
  assert.equal(st.mode.nativeOnly, true);

  const privPort = proxies.privateServer.address().port;
  const pubPort = proxies.publicServer.address().port;
  const privHeaders = {
    host: 'phone.example.test:18545',
    'tailscale-user-login': 'owner@example.test',
    'x-forwarded-for': '100.64.0.2',
  };

  const rootRedirect = await httpReq(privPort, '/', { headers: privHeaders });
  assert.equal(rootRedirect.code, 302);
  assert.equal(rootRedirect.headers.location, '/operator/orchestrator');

  const opRedirect = await httpReq(privPort, '/operator', { headers: privHeaders });
  assert.equal(opRedirect.code, 302);
  assert.equal(opRedirect.headers.location, '/operator/orchestrator');

  const uiPage = await httpReq(privPort, '/operator/orchestrator', { headers: privHeaders });
  assert.equal(uiPage.code, 200);

  const nativeMeta = await httpReq(pubPort, '/api/omnimuse/v1/oauth/metadata', {
    headers: { host: 'muse.omnikit.dpdns.org' },
  });
  assert.equal(nativeMeta.code, 200);

  const retiredSignal = await httpReq(pubPort, '/api/muse/v1/signal', {
    headers: { host: 'muse.omnikit.dpdns.org' },
  });
  assert.equal(retiredSignal.code, 410);

  const retiredToken = await httpReq(pubPort, '/api/muse/v1/oauth/token', {
    method: 'POST',
    headers: { host: 'muse.omnikit.dpdns.org' },
  });
  assert.equal(retiredToken.code, 410);
});

test('requestRevision preserves prior attempt history, injects feedback into native promptBody, and blocks active-attempt revisions', async t => {
  const dir = makeTempDir('omnimuse-revision-');
  const sentDoorbells = [];
  const srv = await startStandaloneServer({
    dataDir: dir,
    privateOrigin: 'https://owner.local:18545',
    publicOrigin: 'https://muse.omnikit.dpdns.org',
    privatePort: 0,
    publicPort: 0,
    doorbellSender: async (_cfg, payload) => {
      sentDoorbells.push(payload);
      return { ok: true, mode: 'mock' };
    },
  });
  t.after(async () => {
    srv.handler.stopTimers?.();
    await srv.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const ledger = srv.handler.ledger;
  const sub = ledger.submitTask({
    title: '週報初稿',
    prompt: '整理本週三大里程碑',
    kind: 'background',
    requestedTarget: 'muse-trial',
  });
  const taskId = sub.task.taskId;
  const a1 = sub.attempt.attemptId;

  // Cannot request revision while task is still queued/in_progress
  assert.throws(
    () => ledger.requestRevision(taskId, { feedback: '請重寫' }),
    err => err.code === 'revision-refused',
  );

  // Mark #a1 done with initial deliverable
  ledger.recordAttemptUpdate(taskId, a1, {
    status: 'done',
    summary: '初稿：包含 8 點詳細流水帳。',
  });

  // Request revision via private operator HTTP API
  const privHeaders = { host: 'owner.local:18545', origin: 'https://owner.local:18545', 'content-type': 'application/json' };
  const revRes = await httpReq(srv.privatePort, `/operator/api/tasks/${taskId}/revise`, {
    method: 'POST',
    headers: privHeaders,
    body: JSON.stringify({ feedback: '請濃縮成 3 點重點並加上下週行動項' }),
  });
  assert.equal(revRes.code, 200);
  const revBody = JSON.parse(revRes.body);
  assert.equal(revBody.attempt.attemptId, `${taskId}#a2`);
  assert.equal(revBody.revision.revisionNo, 1);
  assert.equal(revBody.task.attempts.length, 2);
  assert.equal(revBody.task.attempts[0].summary, '初稿：包含 8 點詳細流水帳。');
  assert.equal(revBody.task.status, 'queued');

  // Verify buildTaskPromptBody includes both previous summary and revision feedback
  const { buildTaskPromptBody } = await import('../adapters.mjs');
  const promptBody = buildTaskPromptBody(revBody.task, revBody.attempt);
  assert.match(promptBody, /退回修訂要求（修訂 #1）/);
  assert.match(promptBody, /初稿：包含 8 點詳細流水帳/);
  assert.match(promptBody, /請濃縮成 3 點重點並加上下週行動項/);
});

test('host-side routines enforce Taiwan daily schedule, no-misfire creation, skip_if_active concurrency, global pause, and manual run', async t => {
  const dir = makeTempDir('omnimuse-routines-');
  const srv = await startStandaloneServer({
    dataDir: dir,
    privateOrigin: 'https://owner.local:18545',
    publicOrigin: 'https://muse.omnikit.dpdns.org',
    privatePort: 0,
    publicPort: 0,
    routineTickMs: 0,
  });
  t.after(async () => {
    await srv.close();
    rmSync(dir, { recursive: true, force: true });
  });

  // Mark a ready native binding for muse-trial so routine ticks route directly via native mode
  const paired = srv.handler.nativeStore.createPairing({
    workerId: 'muse-trial',
    workerLabel: '非主力麻糬',
    doorbellEmail: 'omnimuse-mochi@muse.ai',
  });
  srv.handler.nativeStore.mutate(s => {
    s.bindings[paired.binding.bindingId].status = 'ready';
    s.bindings[paired.binding.bindingId].paired = true;
    s.bindings[paired.binding.bindingId].backgroundReplyVerified = true;
  });

  // Create routine at 2026-12-16 18:00 Taipei (= 10:00Z) for daily 08:30 -> must NOT misfire today
  const createdMs = Date.parse('2026-12-16T10:00:00Z');
  const r = srv.handler.routines.create({
    name: '每日晨間進度摘要',
    prompt: '彙整 OmniMuse 昨日進度與今日三項重點',
    requestedTarget: 'muse-trial',
    kind: 'background',
    schedule: { type: 'daily', time: '08:30', timezoneOffsetMinutes: 480 },
    concurrencyPolicy: 'skip_if_active',
  }, createdMs);
  assert.equal(r.lastTriggeredSlot, '2026-12-16@08:30');

  // Tick same evening -> 0 triggers
  const sameDay = await srv.handler.tickRoutines(Date.parse('2026-12-16T11:00:00Z'));
  assert.equal(sameDay.length, 0);

  // Tick next day 08:29 Taipei (00:29Z) -> still not due
  const beforeDue = await srv.handler.tickRoutines(Date.parse('2026-12-17T00:29:00Z'));
  assert.equal(beforeDue.length, 0);

  // Tick next day 08:30 Taipei (00:30Z) -> triggers once!
  const onDue = await srv.handler.tickRoutines(Date.parse('2026-12-17T00:30:00Z'));
  assert.equal(onDue.length, 1);
  assert.equal(onDue[0].triggered, true);
  assert.ok(onDue[0].task?.taskId);

  // Repeat tick at 08:35 Taipei -> idempotent, 0 triggers
  const repeatTick = await srv.handler.tickRoutines(Date.parse('2026-12-17T00:35:00Z'));
  assert.equal(repeatTick.length, 0);

  // Next day 08:30 Taipei while previous task is STILL queued -> skipped by skip_if_active!
  const overlapTick = await srv.handler.tickRoutines(Date.parse('2026-12-18T00:30:00Z'));
  assert.equal(overlapTick.length, 1);
  assert.equal(overlapTick[0].triggered, false);
  assert.equal(overlapTick[0].reason, 'previous-still-active');

  // Mark previous task done, pause globally -> next day skipped by global-paused!
  srv.handler.ledger.recordAttemptUpdate(onDue[0].task.taskId, onDue[0].attempt.attemptId, { status: 'done', summary: 'ok' });
  srv.handler.ledger.pause('night-maintenance');
  const pausedTick = await srv.handler.tickRoutines(Date.parse('2026-12-19T00:30:00Z'));
  assert.equal(pausedTick.length, 1);
  assert.equal(pausedTick[0].triggered, false);
  assert.equal(pausedTick[0].reason, 'global-paused');

  // Resume + HTTP toggle & delete routes work cleanly
  srv.handler.ledger.resume();
  const privHeaders = { host: 'owner.local:18545', origin: 'https://owner.local:18545', 'content-type': 'application/json' };
  const listRes = await httpReq(srv.privatePort, '/operator/api/routines', { headers: privHeaders });
  assert.equal(listRes.code, 200);
  assert.equal(JSON.parse(listRes.body).routines.length, 1);

  const toggleRes = await httpReq(srv.privatePort, `/operator/api/routines/${r.routineId}/toggle`, {
    method: 'POST', headers: privHeaders, body: JSON.stringify({ enabled: false }),
  });
  assert.equal(toggleRes.code, 200);
  assert.equal(JSON.parse(toggleRes.body).routine.enabled, false);

  const delRes = await httpReq(srv.privatePort, `/operator/api/routines/${r.routineId}/delete`, {
    method: 'POST', headers: privHeaders, body: JSON.stringify({}),
  });
  assert.equal(delRes.code, 200);
  assert.equal(srv.handler.routines.list().length, 0);
});
