import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { CORE, HOUR, PUBLIC, approve, dispatchRisk, eligible, observe, trafficSignal, validateState } from './policy.mjs'
import { health } from './cli.mjs'
import { base, inspect, permitWrite } from './native.mjs'
import { passiveEvidence, registerDirectory, statePath } from './storage.mjs'

const id = n => '12345678-0000-4000-8000-' + String(n).padStart(12, '0')
const w = { name: 'a', approvedNonPrimary: true, companyId: id(1), agentId: id(2), bindingId: id(3), generation: 1 }
const other = { ...w, name: 'b', agentId: id(4), bindingId: id(5) }
const origin = 'https://station.example.ts.net:18545'
const cfg = { origin, root: '/example/trial', workers: [w, other], runnerRevision: 'a'.repeat(40) }
const now = Date.UTC(2026, 0, 1)
const iso = ms => new Date(ms).toISOString()
const state = { ...w, version: 3, apiBase: origin, qualificationId: id(6), startedAt: iso(now), expiresAt: iso(now + 24 * HOUR),
  coreRevision: CORE, runnerRevision: cfg.runnerRevision, evidenceMode: 'live', environment: 'self-hosted',
  interventions: [], samples: [], stopped: false }
const binding = { id: w.bindingId, revision: 1, generation: 1, status: 'ready', credentialState: 'active',
  qualification: { id: state.qualificationId, expiresAt: state.expiresAt }, lastReceiverContactAt: iso(now),
  backgroundReplyVerified: true, liveAssignments: 0, uncertainOperations: 0, pendingInputs: 0,
  stop: { status: 'none', nativeEffectsUnknown: false } }
const board = { enabled: true, agentStatus: 'idle', publicOrigin: PUBLIC, binding }
const pending = { slot: 0, unattended: true, attempts: 0, verdict: 'pending' }
const contact = (ms, status = 200, route = 'signal') => ({ at: now + ms, route, status })

test('所有實際操作都要明示核准，額外參數一律拒絕', () => {
  const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url))
  for (const args of [['preflight'], ['start'], ['watch'], ['stop'], ['report'], ['start', '--approved-non-primary', 'extra']]) {
    const r = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env: {} })
    assert.equal(r.status, 1)
    assert.match(r.stdout, /explicit-approval-required|unexpected-arguments/)
    assert.equal(r.stderr, '')
  }
})

test('核准限私網本人來源、單或雙非主力，拒絕重複綁定或路徑', () => {
  approve(cfg, origin)
  approve({ ...cfg, workers: [w] }, origin)
  for (const url of [PUBLIC, origin + '/', origin + '/admin', 'https://station.example.ts.net', origin.replace('https:', 'http:')])
    assert.throws(() => approve(cfg, url), /private-origin/)
  for (const change of [{ name: 'a' }, { bindingId: w.bindingId }, { agentId: w.agentId },
    { name: '../b' }, { generation: 0 }, { approvedNonPrimary: false }])
    assert.throws(() => approve({ ...cfg, workers: [w, { ...other, ...change }] }, origin))
  assert.throws(() => approve({ ...cfg, workers: [] }, origin))
  assert.notEqual(statePath(cfg, w), statePath(cfg, other))
  const seen = new Set()
  registerDirectory(seen, { dev: 1, ino: 2 })
  registerDirectory(seen, { dev: 1, ino: 3 })
  assert.throws(() => registerDirectory(seen, { dev: 1, ino: 2 }), /directory-collision/)
})

test('歸屬、試跑長度、閒置時段、重複收據均不可竄改', () => {
  assert.equal(validateState(state, w, cfg), state)
  assert.equal(Array.from({ length: 24 }, (_, i) => i).filter(eligible).length, 21)
  for (const change of [{ agentId: other.agentId }, { generation: 2 }, { apiBase: PUBLIC }, { evidenceMode: 'synthetic' },
    { expiresAt: iso(now + HOUR) }, { samples: [pending, pending] },
    { samples: [{ slot: 9, issueId: id(7) }, { slot: 10, issueId: id(7) }] },
    ...[-1, 6, 7, 8, 24].map(slot => ({ samples: [{ slot }] }))])
    assert.throws(() => validateState({ ...state, ...change }, w, cfg))
})

test('只向固定本機健康端點發無認證 GET，拒絕異版、非認證模式和非 JSON', async () => {
  const healthy = { status: 'ok', deploymentMode: 'authenticated', commit: CORE }
  const calls = []
  const ok = await health(async (url, init) => { calls.push([url, init]); return Response.json(healthy) })
  assert.ok(ok)
  assert.equal(calls[0][0], 'http://127.0.0.1:18543/api/health')
  assert.equal(calls[0][1].redirect, 'error')
  assert.equal(calls[0][1].headers, undefined)
  for (const response of [Response.json({ ...healthy, commit: 'other' }), Response.json({ ...healthy, status: 'unhealthy' }),
    Response.json({ ...healthy, deploymentMode: 'local_trusted' }), new Response('html'), new Response(null, { status: 302 })])
    assert.equal(await health(async () => response), false)
  assert.equal(await health(async () => { throw Error('offline') }), false)
})

test('15 秒訊號失聯即暫停，復線記錄時間，超過 60 秒缺口不得抹除', () => {
  const link = {}
  assert.deepEqual(observe(link, now, true, [contact(0)]), ['online'])
  assert.deepEqual(observe(link, now + 20_000, true, []), ['disconnected'])
  assert.equal(link.online, false)
  assert.deepEqual(observe(link, now + 35_000, true, [contact(35_000)]), ['reconnected'])
  assert.equal(link.lastOutageMs, 15_000)
  assert.deepEqual(observe(link, now + 40_000, false, [contact(40_000)]), ['disconnected'])
  assert.deepEqual(observe(link, now + 100_001, true, [contact(100_001)]), ['receiver-gap', 'reconnected'])
  assert.deepEqual(observe(link, now + 105_000, true, [contact(105_000, 502)]), ['disconnected'])
  assert.deepEqual(observe(link, now + 110_000, true, [contact(110_000)]), ['reconnected'])
})

test('限額、拒絕與被動撤權訊號分開統計，不能從共用通道推算個別撤權', () => {
  for (const code of [402, 429]) assert.equal(trafficSignal(contact(0, code)), 'quota-or-limit')
  assert.equal(trafficSignal(contact(0, 403)), 'protocol-rejected')
  assert.equal(trafficSignal(contact(0, 200, 'commands')), null)
  assert.throws(() => trafficSignal(contact(0, 200, 'other')))
  assert.deepEqual(passiveEvidence([contact(0, 410), contact(1, 401, 'queries'), contact(2, 401, 'commands'),
    contact(3, 400, 'oauth/token'), contact(4, 401)]), { signal410: 1, access401: 2, token400: 1, attributed: false })
})

test('兩邊 binding、世代、試跑 ID、公開來源都要核對', async () => {
  const api = value => ({ get: async path => { assert.equal(path, base(w)); return value } })
  assert.equal((await inspect(api(board), w, state, 'check', now)).status, 'ready')
  await inspect(api({ ...board, binding: { ...binding, qualification: null } }), w, null, 'preflight', now)
  for (const change of [{ id: other.bindingId }, { generation: 2 }, { qualification: null },
    { qualification: { ...binding.qualification, id: id(22) } }, { pendingInputs: 1 }, { uncertainOperations: 1 },
    { liveAssignments: 1 }, { lastReceiverContactAt: iso(now - 60_001) }])
    await assert.rejects(inspect(api({ ...board, binding: { ...binding, ...change } }), w, state, 'check', now))
  await assert.rejects(inspect(api({ ...board, publicOrigin: origin }), w, state, 'binding', now), /binding-changed/)
})

test('待辦受阻、用量錯誤、原輪錯配、建立回覆遺失都停派', async () => {
  const inFlight = { ...state, samples: [{ ...pending, issueId: id(7), runId: id(8) }] }
  const run = { id: id(8), agentId: w.agentId, companyId: w.companyId, nativeIssueId: id(7), status: 'running' }
  const api = (status, override = {}) => ({ get: async path => {
    if (path === base(w)) return board
    if (path === '/api/issues/' + id(7) + '?view=core') return { id: id(7), companyId: w.companyId, status }
    assert.equal(path, '/api/heartbeat-runs/' + id(8))
    return { ...run, ...override }
  } })
  await inspect(api('in_progress'), w, inFlight, 'check', now)
  await assert.rejects(inspect(api('blocked'), w, inFlight, 'check', now), /blocked/)
  await assert.rejects(inspect(api('in_progress', { errorCode: 'budget_blocked' }), w, inFlight, 'check', now), /quota-or-limit/)
  await assert.rejects(inspect(api('in_progress', { agentId: other.agentId }), w, inFlight, 'check', now), /run-mismatch/)
  assert.equal(dispatchRisk(board, { ...state, samples: [pending] }, null, now), 'lost-create-response')
  assert.equal(dispatchRisk(board, { ...state, samples: [{ ...pending, attempts: 2 }] }, null, now), 'failed-or-duplicate')
})

test('實際寫入前再檢查時段、原鍵、停派與所有者，撤權只准原試跑', () => {
  const req = { command: 'check', w, prior: state, state: { ...state, samples: [pending] }, now, held: false, method: 'POST',
    path: '/api/companies/' + w.companyId + '/issues',
    body: { idempotencyKey: 'muse-qualification:' + state.qualificationId + ':0', assigneeAgentId: w.agentId } }
  assert.ok(permitWrite(req))
  for (const change of [{ held: true }, { now: now + HOUR }, { command: 'report' }, { prior: req.state },
    { body: { ...req.body, idempotencyKey: 'changed' } }, { body: { ...req.body, assigneeAgentId: other.agentId } },
    { state: { ...state, samples: [{ ...pending, issueId: id(7) }] } }])
    assert.equal(permitWrite({ ...req, ...change }), false)
  const stop = { ...req, held: true, command: 'stop', method: 'DELETE', path: base(w) + '/qualification',
    body: { bindingId: w.bindingId, qualificationId: state.qualificationId } }
  assert.ok(permitWrite(stop))
  assert.equal(permitWrite({ ...stop, command: 'report' }), false)
  assert.equal(permitWrite({ ...stop, body: { ...stop.body, bindingId: other.bindingId } }), false)
})
