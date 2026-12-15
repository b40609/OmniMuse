import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PUBLIC } from '../trial/policy.mjs'
import { observeWake, permitWakeWrite, selectNextIssue, shouldRingDoorbell, validateConfig } from './policy.mjs'
import { dispatchWorker, tailJournal, watchWake } from './dispatcher.mjs'
import { loadDoorbellTransport, recordDoorbellSent, sendDoorbellMail } from './doorbell.mjs'

const ORIGIN = 'https://itri-pc.tailb1f9ce.ts.net:18545'
const COMPANY = '99d67e16-952a-4fd4-b258-4ffcb6af1cb2'
const AGENT_A = 'afde1747-32a0-438b-b336-dcaab05963f7'
const BINDING_A = '4371628d-8e83-414b-9918-c9d69b3551e1'
const AGENT_B = '11111111-1111-4111-8111-111111111111'
const BINDING_B = '22222222-2222-4222-8222-222222222222'
const ISSUE_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
const ISSUE_2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
const ISSUE_3 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3'

const WORKER_A = { name: 'muse-trial', companyId: COMPANY, agentId: AGENT_A, bindingId: BINDING_A, generation: 1 }

function makeConnection(overrides = {}) {
  return {
    enabled: true,
    publicOrigin: PUBLIC,
    agentStatus: 'idle',
    binding: {
      id: BINDING_A,
      generation: 1,
      status: 'ready',
      credentialState: 'active',
      backgroundReplyVerified: true,
      liveAssignments: 0,
      pendingInputs: 0,
      uncertainOperations: 0,
      lastReceiverContactAt: new Date(1_797_300_000_000).toISOString(),
      stop: { status: 'none', nativeEffectsUnknown: false },
      ...overrides.binding,
    },
    ...overrides,
    ...(overrides.binding ? {
      binding: {
        id: BINDING_A,
        generation: 1,
        status: 'ready',
        credentialState: 'active',
        backgroundReplyVerified: true,
        liveAssignments: 0,
        pendingInputs: 0,
        uncertainOperations: 0,
        lastReceiverContactAt: new Date(1_797_300_000_000).toISOString(),
        stop: { status: 'none', nativeEffectsUnknown: false },
        ...overrides.binding,
      },
    } : {}),
  }
}

function tempDir() {
  const base = join(import.meta.dirname, '.test-output')
  mkdirSync(base, { recursive: true })
  return mkdtempSync(join(base, 'wake-'))
}

test('validateConfig enforces private origin, valid worker UUIDs, uniqueness, and timing bounds', () => {
  const cfg = validateConfig({ workers: [WORKER_A] }, ORIGIN)
  assert.equal(cfg.workers.length, 1)
  assert.equal(cfg.signalTtlMs, 15_000)
  assert.throws(() => validateConfig({ workers: [WORKER_A] }, 'https://muse.omnikit.dpdns.org'), /private-origin/)
  assert.throws(() => validateConfig({ workers: [] }, ORIGIN), /worker-count/)
  assert.throws(() => validateConfig({ workers: [WORKER_A, WORKER_A] }, ORIGIN), /worker-collision/)
  assert.throws(() => validateConfig({ workers: [{ ...WORKER_A, generation: 0 }] }, ORIGIN), /invalid-worker/)
  assert.throws(() => validateConfig({ workers: [WORKER_A], cooldownMs: 100 }, ORIGIN), /invalid-timing/)
})

test('observeWake treats multi-hour VM silence as normal sleep and emits woke on signal return', () => {
  const link = {}
  const t0 = 1_797_265_720_000
  assert.deepEqual(observeWake(link, t0 + 2_000, true, [{ at: t0, route: 'signal', status: 200 }]), ['online'])
  assert.equal(link.online, true)
  assert.equal(link.wakeCount, 1)

  // 20 seconds without signal -> sleeping (not fatal).
  assert.deepEqual(observeWake(link, t0 + 20_000, true, []), ['sleeping'])
  assert.equal(link.online, false)

  // 4 hours later VM wakes up and refreshes OAuth + sends signal 200.
  const tWake = t0 + 4 * 3_600_000
  const alerts = observeWake(link, tWake + 1_000, true, [
    { at: tWake - 500, route: 'oauth/token', status: 200 },
    { at: tWake, route: 'signal', status: 200 },
  ])
  assert.deepEqual(alerts, ['woke'])
  assert.equal(link.online, true)
  assert.equal(link.wakeCount, 2)
  assert.ok(link.lastSleepMs >= 4 * 3_600_000 - 20_000)

  // Quota and revocation signals are reported cleanly without crashing.
  assert.deepEqual(
    observeWake(link, tWake + 5_000, true, [{ at: tWake + 4_000, route: 'commands', status: 429 }]),
    ['quota-or-limit'],
  )
  assert.deepEqual(
    observeWake(link, tWake + 10_000, true, [{ at: tWake + 9_000, route: 'signal', status: 410 }]),
    ['receiver-revoked'],
  )
})

test('selectNextIssue enforces single concurrency, zero uncertainty, priority ordering, and multi-worker contact check', () => {
  const now = 1_797_300_010_000
  const issues = [
    { id: ISSUE_1, identifier: 'OMT-1', status: 'backlog', statusVersion: 0, priority: 'low', assigneeAgentId: AGENT_A, createdAt: '2026-12-15T01:00:00Z' },
    { id: ISSUE_2, identifier: 'OMT-2', status: 'backlog', statusVersion: 3, priority: 'high', assigneeAgentId: AGENT_A, createdAt: '2026-12-15T02:00:00Z' },
    { id: ISSUE_3, identifier: 'OMT-3', status: 'backlog', statusVersion: 1, priority: 'high', assigneeAgentId: AGENT_A, createdAt: '2026-12-15T01:30:00Z' },
    { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', identifier: 'OMT-9', status: 'backlog', statusVersion: 0, priority: 'critical', assigneeAgentId: AGENT_B, createdAt: '2026-12-15T00:00:00Z' },
  ]
  // Picks highest priority owned by AGENT_A, breaking ties by earliest createdAt (ISSUE_3 before ISSUE_2).
  const pick = selectNextIssue(makeConnection(), WORKER_A, issues, { now })
  assert.deepEqual(pick, {
    action: 'promote',
    issueId: ISSUE_3,
    identifier: 'OMT-3',
    expectedStatusVersion: 1,
    backlogCount: 3,
  })

  // Any active todo/in_progress or checkout blocks promotion.
  const withTodo = [...issues, { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', identifier: 'OMT-4', status: 'todo', statusVersion: 1, assigneeAgentId: AGENT_A }]
  assert.equal(selectNextIssue(makeConnection(), WORKER_A, withTodo, { now }).reason, 'active-task-present')

  // Binding barriers block promotion.
  assert.equal(selectNextIssue(makeConnection({ enabled: false }), WORKER_A, issues, { now }).reason, 'provider-disabled')
  assert.equal(selectNextIssue(makeConnection({ binding: { liveAssignments: 1 } }), WORKER_A, issues, { now }).reason, 'assignment-in-flight')
  assert.equal(selectNextIssue(makeConnection({ binding: { pendingInputs: 1 } }), WORKER_A, issues, { now }).reason, 'pending-user-input')
  assert.equal(selectNextIssue(makeConnection({ binding: { uncertainOperations: 1 } }), WORKER_A, issues, { now }).reason, 'uncertain-operations')
  assert.equal(selectNextIssue(makeConnection({ binding: { stop: { status: 'cannot_confirm', nativeEffectsUnknown: false } } }), WORKER_A, issues, { now }).reason, 'stop-hold-present')
  assert.equal(selectNextIssue(makeConnection({ binding: { status: 'revoked' } }), WORKER_A, issues, { now }).reason, 'binding-not-ready')

  // Multi-worker mode requires fresh per-binding lastReceiverContactAt.
  const stale = makeConnection({ binding: { lastReceiverContactAt: new Date(now - 300_000).toISOString() } })
  assert.equal(selectNextIssue(stale, WORKER_A, issues, { now, requireBindingContact: false }).action, 'promote')
  assert.equal(selectNextIssue(stale, WORKER_A, issues, { now, requireBindingContact: true, contactTtlMs: 90_000 }).reason, 'worker-sleeping')
})

test('permitWakeWrite only allows exact status-only backlog->todo CAS PATCH when online and unpaused', () => {
  const path = '/api/issues/' + ISSUE_1
  assert.equal(permitWakeWrite({ path, method: 'PATCH', body: { status: 'todo', expectedStatusVersion: 0 }, online: true, paused: false }), true)
  assert.equal(permitWakeWrite({ path, method: 'PATCH', body: { status: 'todo', expectedStatusVersion: 0 }, online: false, paused: false }), false)
  assert.equal(permitWakeWrite({ path, method: 'PATCH', body: { status: 'todo', expectedStatusVersion: 0 }, online: true, paused: true }), false)
  assert.equal(permitWakeWrite({ path, method: 'POST', body: { status: 'todo', expectedStatusVersion: 0 }, online: true, paused: false }), false)
  assert.equal(permitWakeWrite({ path, method: 'PATCH', body: { status: 'done', expectedStatusVersion: 0 }, online: true, paused: false }), false)
  assert.equal(permitWakeWrite({ path, method: 'PATCH', body: { status: 'todo', expectedStatusVersion: 0, title: 'x' }, online: true, paused: false }), false)
  assert.equal(permitWakeWrite({ path, method: 'PATCH', body: { status: 'todo' }, online: true, paused: false }), false)
  assert.equal(permitWakeWrite({ path: '/api/companies/' + COMPANY + '/issues', method: 'PATCH', body: { status: 'todo', expectedStatusVersion: 0 }, online: true, paused: false }), false)
})

test('dispatchWorker handles CAS promotion, 409 conflict skip, and 429 pause', async () => {
  const issue = { id: ISSUE_1, identifier: 'OMT-1', status: 'backlog', statusVersion: 2, priority: 'medium', assigneeAgentId: AGENT_A, createdAt: '2026-12-15T01:00:00Z' }
  const calls = []
  const okApi = {
    async get(p) { return p.includes('/muse-binding') ? makeConnection() : [issue] },
    async patch(p, body) { calls.push([p, body]); return { ...issue, status: 'todo', statusVersion: 3 } },
  }
  const promoted = await dispatchWorker(okApi, WORKER_A)
  assert.equal(promoted.action, 'promoted')
  assert.equal(promoted.issueId, ISSUE_1)
  assert.deepEqual(calls, [['/api/issues/' + ISSUE_1, { status: 'todo', expectedStatusVersion: 2 }]])

  const conflictApi = {
    async get(p) { return p.includes('/muse-binding') ? makeConnection() : [issue] },
    async patch() { throw Object.assign(new Error('conflict'), { status: 409 }) },
  }
  assert.equal((await dispatchWorker(conflictApi, WORKER_A)).reason, 'cas-conflict')

  const quotaApi = {
    async get(p) { return p.includes('/muse-binding') ? makeConnection() : [issue] },
    async patch() { throw Object.assign(new Error('rate limit'), { status: 429 }) },
  }
  assert.equal((await dispatchWorker(quotaApi, WORKER_A)).action, 'pause')
})

test('tailJournal survives rotation/truncation and startAtEnd skips truncated first line', () => {
  const dir = tempDir()
  const file = join(dir, 'traffic.jsonl')
  writeFileSync(file, JSON.stringify({ at: 1000, route: 'signal', status: 200 }) + '\n')
  const read = tailJournal(file)
  assert.equal(read().length, 1)
  assert.equal(read().length, 0)
  appendFileSync(file, JSON.stringify({ at: 6000, route: 'signal', status: 200 }) + '\n')
  assert.equal(read()[0].at, 6000)

  // Rotate file (new inode) -> resets offset cleanly without throwing.
  renameSync(file, join(dir, 'traffic.old.jsonl'))
  writeFileSync(file, JSON.stringify({ at: 11000, route: 'signal', status: 200 }) + '\n')
  assert.equal(read()[0].at, 11000)

  // startAtEnd on larger file skips partial leading line.
  const big = join(dir, 'big.jsonl')
  const rows = Array.from({ length: 120 }, (_, i) => JSON.stringify({ at: 10_000 + i * 5_000, route: 'signal', status: 200 }))
  writeFileSync(big, rows.join('\n') + '\n')
  const tailed = tailJournal(big, { startAtEnd: true, initialWindowBytes: 200 })
  const initial = tailed()
  assert.ok(initial.length >= 2 && initial.at(-1).at === 10_000 + 119 * 5_000)
})

test('end-to-end cross-wake simulation: 3 backlog issues delivered across 2 multi-hour VM sleeps with 0 duplicates and 0 blocked', async () => {
  const cfg = validateConfig({ workers: [WORKER_A], cooldownMs: 10_000, signalTtlMs: 15_000, sleepGapMs: 60_000 }, ORIGIN)
  const store = [
    { id: ISSUE_1, identifier: 'OMT-1', status: 'backlog', statusVersion: 0, priority: 'medium', assigneeAgentId: AGENT_A, createdAt: '2026-12-15T00:01:00Z' },
    { id: ISSUE_2, identifier: 'OMT-2', status: 'backlog', statusVersion: 0, priority: 'high', assigneeAgentId: AGENT_A, createdAt: '2026-12-15T00:02:00Z' },
    { id: ISSUE_3, identifier: 'OMT-3', status: 'backlog', statusVersion: 0, priority: 'low', assigneeAgentId: AGENT_A, createdAt: '2026-12-15T00:03:00Z' },
  ]
  let liveAssignments = 0
  const promotedOrder = []
  const api = {
    async get(path) {
      if (path.includes('/muse-binding')) return makeConnection({ binding: { liveAssignments } })
      return store.filter(i => ['backlog', 'todo', 'in_progress'].includes(i.status))
    },
    async patch(path, body) {
      const id = path.split('/').pop()
      const item = store.find(i => i.id === id)
      if (!item || item.status !== 'backlog' || item.statusVersion !== body.expectedStatusVersion) {
        throw Object.assign(new Error('conflict'), { status: 409 })
      }
      item.status = body.status
      item.statusVersion += 1
      liveAssignments = 1
      promotedOrder.push(item.identifier)
      return item
    },
  }

  // Timeline:
  // tick 0 (00:00): VM sleeping (no traffic) -> 0 promotions
  // tick 1 (04:00): Wake #1 -> immediately promotes OMT-2 (high priority)
  // tick 2 (04:00:05): OMT-2 still running -> blocked by single concurrency
  // tick 3 (04:00:30): OMT-2 finishes while VM still awake -> promotes OMT-1
  // tick 4 (04:01:00): OMT-1 finishes, VM goes back to sleep (04:01:30)
  // tick 5 (07:30): Wake #2 (3.5h sleep) -> immediately promotes OMT-3
  const base = 1_797_264_000_000
  const steps = [
    { ts: base, traffic: [] },
    { ts: base + 4 * 3_600_000, traffic: [{ at: base + 4 * 3_600_000 - 1000, route: 'signal', status: 200 }] },
    { ts: base + 4 * 3_600_000 + 5_000, traffic: [{ at: base + 4 * 3_600_000 + 4_000, route: 'signal', status: 200 }] },
    { ts: base + 4 * 3_600_000 + 30_000, finish: ISSUE_2, traffic: [{ at: base + 4 * 3_600_000 + 29_000, route: 'signal', status: 200 }] },
    { ts: base + 4 * 3_600_000 + 90_000, finish: ISSUE_1, traffic: [] },
    { ts: base + 7.5 * 3_600_000, traffic: [{ at: base + 7.5 * 3_600_000 - 1000, route: 'signal', status: 200 }] },
  ]
  let idx = 0
  const ac = new AbortController()
  const logs = []
  const summary = await watchWake({
    config: cfg,
    checkHealth: async () => true,
    readTraffic: () => {
      const step = steps[idx]
      if (step.finish) {
        const done = store.find(i => i.id === step.finish)
        done.status = 'done'
        liveAssignments = 0
      }
      return step.traffic
    },
    dispatch: (w, opts) => dispatchWorker(api, w, opts),
    emit: rec => logs.push(rec),
    now: () => steps[idx].ts,
    sleep: async () => {
      idx++
      if (idx >= steps.length) ac.abort()
    },
    signal: ac.signal,
  })
  assert.deepEqual(promotedOrder, ['OMT-2', 'OMT-1', 'OMT-3'])
  assert.equal(summary.wakeCount, 2)
  assert.equal(store.filter(i => i.status === 'blocked').length, 0)
  assert.ok(logs.some(e => e.alert === 'woke' && e.lastSleepMs >= 3 * 3_600_000))
})

test('CLI refuses write commands without explicit --approved-wake flag', async () => {
  const cli = join(import.meta.dirname, 'cli.mjs')
  await assert.rejects(
    promisify(execFile)(process.execPath, [cli, 'once'], { windowsHide: true, timeout: 5000 }),
    err => err.code === 1 && /explicit-approval-required|use-absolute-linux-paths/.test(err.stdout || ''),
  )
})

test('validateConfig restricts doorbellEmail strictly to @muse.ai', () => {
  const ok = validateConfig({
    workers: [{ ...WORKER_A, doorbellEmail: 'omnimuse-mochi@muse.ai' }],
  }, ORIGIN)
  assert.equal(ok.workers[0].doorbellEmail, 'omnimuse-mochi@muse.ai')
  assert.throws(
    () => validateConfig({ workers: [{ ...WORKER_A, doorbellEmail: 'someone@gmail.com' }] }, ORIGIN),
    /invalid-doorbell-email/,
  )
  assert.throws(
    () => validateConfig({ workers: [{ ...WORKER_A, doorbellEmail: 'bad\r\n@muse.ai' }] }, ORIGIN),
    /invalid-doorbell-email/,
  )
})

test('shouldRingDoorbell enforces cooldown, daily cap, per-issue cap, and UTC day rollover', () => {
  const w = { ...WORKER_A, doorbellEmail: 'omnimuse-mochi@muse.ai' }
  const dec = { action: 'promote', issueId: ISSUE_1, identifier: 'OMT-1' }
  const state = {}
  const t0 = Date.parse('2026-12-15T08:00:00.000Z')

  assert.equal(shouldRingDoorbell(state, w, dec, t0).action, 'ring')
  recordDoorbellSent(state, w.name, ISSUE_1, t0)

  // Cooldown blocks immediate re-send
  assert.equal(shouldRingDoorbell(state, w, dec, t0 + 60_000, { cooldownMs: 900_000 }).reason, 'doorbell-cooldown')

  // After cooldown, second attempt on same issue is allowed (maxAttemptsPerIssue=2)
  assert.equal(shouldRingDoorbell(state, w, dec, t0 + 900_000, { cooldownMs: 900_000 }).action, 'ring')
  recordDoorbellSent(state, w.name, ISSUE_1, t0 + 900_000)

  // Third attempt on same issue is blocked
  assert.equal(
    shouldRingDoorbell(state, w, dec, t0 + 2 * 900_000, { cooldownMs: 900_000, maxAttemptsPerIssue: 2 }).reason,
    'doorbell-issue-limit',
  )

  // Different issue respects daily cap
  const dec2 = { action: 'promote', issueId: ISSUE_2, identifier: 'OMT-2' }
  assert.equal(
    shouldRingDoorbell(state, w, dec2, t0 + 2 * 900_000, { cooldownMs: 900_000, maxPerDay: 2 }).reason,
    'doorbell-daily-limit',
  )

  // Next UTC day resets daily count
  const nextDay = Date.parse('2026-12-16T00:05:00.000Z')
  assert.equal(
    shouldRingDoorbell(state, w, dec2, nextDay, { cooldownMs: 900_000, maxPerDay: 2 }).action,
    'ring',
  )
})

test('loadDoorbellTransport and sendDoorbellMail support resend and reject missing config', async () => {
  assert.equal(loadDoorbellTransport({}), null)
  const transport = loadDoorbellTransport({
    OMNIMUSE_DOORBELL_MODE: 'resend',
    OMNIMUSE_RESEND_API_KEY: 're_test_dummy',
    OMNIMUSE_DOORBELL_FROM: 'wake@example.test',
  })
  assert.equal(transport.mode, 'resend')
  let called = null
  const res = await sendDoorbellMail(
    transport,
    { workerName: 'muse-trial', to: 'omnimuse-mochi@muse.ai', issueId: ISSUE_1, identifier: 'OMT-3' },
    async (url, init) => {
      called = { url, body: JSON.parse(init.body), auth: init.headers.Authorization }
      return { ok: true, status: 200 }
    },
  )
  assert.deepEqual(res, { ok: true, mode: 'resend' })
  assert.equal(called.url, 'https://api.resend.com/emails')
  assert.deepEqual(called.body.to, ['omnimuse-mochi@muse.ai'])
  assert.match(called.body.subject, /muse-trial/)
})

test('watchWake rings doorbell once while VM sleeps, then promotes backlog immediately on wake', async () => {
  const w = { ...WORKER_A, doorbellEmail: 'omnimuse-mochi@muse.ai' }
  const cfg = validateConfig({
    workers: [w],
    doorbellPollMs: 30_000,
    doorbellCooldownMs: 900_000,
  }, ORIGIN)
  const store = [
    { id: ISSUE_1, identifier: 'OMT-9', assigneeAgentId: AGENT_A, status: 'backlog', priority: 'high', statusVersion: 0, createdAt: '2026-12-15T00:00:00Z' },
  ]
  const api = {
    async get(path) { return path.includes('/muse-binding') ? makeConnection() : store },
    async patch(path, body) {
      const id = path.split('/').pop()
      const item = store.find(i => i.id === id)
      item.status = body.status
      item.statusVersion += 1
      return item
    },
  }
  const bellState = {}
  const rings = []
  const logs = []
  const base = 1_797_320_000_000
  const steps = [
    { ts: base, traffic: [] },
    { ts: base + 35_000, traffic: [] }, // still sleeping within cooldown -> must NOT ring again
    { ts: base + 60_000, traffic: [{ at: base + 59_000, route: 'signal', status: 200 }] }, // VM woke -> promote
  ]
  let idx = 0
  const ac = new AbortController()
  await watchWake({
    config: cfg,
    checkHealth: async () => true,
    readTraffic: () => steps[idx].traffic,
    dispatch: (worker, opts) => dispatchWorker(api, worker, opts),
    probeBacklog: (worker, opts) => dispatchWorker(api, worker, { ...opts, dryRun: true }),
    ringDoorbell: async (worker, bell, ts) => {
      rings.push({ worker: worker.name, to: bell.to, issueId: bell.issueId })
      recordDoorbellSent(bellState, worker.name, bell.issueId, ts)
    },
    doorbellState: bellState,
    emit: rec => logs.push(rec),
    now: () => steps[idx].ts,
    sleep: async () => {
      idx++
      if (idx >= steps.length) ac.abort()
    },
    signal: ac.signal,
  })
  assert.equal(rings.length, 1)
  assert.equal(rings[0].to, 'omnimuse-mochi@muse.ai')
  assert.equal(store[0].status, 'todo')
  assert.ok(logs.some(e => e.action === 'doorbell-sent' && e.identifier === 'OMT-9'))
  assert.ok(logs.some(e => e.action === 'promoted' && e.identifier === 'OMT-9'))
})

test('watchWake rings doorbell for a sleeping worker independently while another worker stays online', async () => {
  const workerA = { ...WORKER_A, doorbellEmail: 'omnimuse-mochi@muse.ai' }
  const workerB = {
    name: 'omi',
    companyId: COMPANY,
    agentId: AGENT_B,
    bindingId: BINDING_B,
    generation: 1,
    doorbellEmail: 'ibd@muse.ai',
  }
  const cfg = validateConfig({
    workers: [workerA, workerB],
    cooldownMs: 10_000,
    contactTtlMs: 90_000,
    doorbellPollMs: 30_000,
    doorbellCooldownMs: 900_000,
  }, ORIGIN)
  const base = 1_797_330_000_000
  const contactAt = {
    [AGENT_A]: base - 600_000, // muse-trial asleep (10 min stale)
    [AGENT_B]: base - 5_000,   // omi awake
  }
  const store = [
    { id: ISSUE_1, identifier: 'OMT-10', assigneeAgentId: AGENT_A, status: 'backlog', priority: 'high', statusVersion: 0, createdAt: '2026-12-15T00:00:00Z' },
  ]
  const api = {
    async get(path) {
      if (path.includes('/muse-binding')) {
        const isB = path.includes(AGENT_B)
        return makeConnection({
          binding: {
            id: isB ? BINDING_B : BINDING_A,
            lastReceiverContactAt: new Date(isB ? contactAt[AGENT_B] : contactAt[AGENT_A]).toISOString(),
          },
        })
      }
      return store
    },
    async patch(path, body) {
      const id = path.split('/').pop()
      const item = store.find(i => i.id === id)
      item.status = body.status
      item.statusVersion += 1
      return item
    },
  }
  const bellState = {}
  const rings = []
  const logs = []
  const steps = [
    // tick 0: omi keeps link.online=true, muse-trial is worker-sleeping with backlog -> rings muse-trial only
    { ts: base, traffic: [{ at: base - 1_000, route: 'signal', status: 200 }] },
    // tick 1 (+35s): muse-trial still sleeping within doorbellCooldownMs -> must NOT ring again
    { ts: base + 35_000, traffic: [{ at: base + 34_000, route: 'signal', status: 200 }] },
    // tick 2 (+50s): muse-trial wakes up from doorbell -> lastReceiverContactAt refreshes -> promoted to todo
    { ts: base + 50_000, wakeA: true, traffic: [{ at: base + 49_000, route: 'signal', status: 200 }] },
  ]
  let idx = 0
  const ac = new AbortController()
  await watchWake({
    config: cfg,
    checkHealth: async () => true,
    readTraffic: () => {
      const step = steps[idx]
      contactAt[AGENT_B] = step.ts - 2_000
      if (step.wakeA) contactAt[AGENT_A] = step.ts - 1_000
      return step.traffic
    },
    dispatch: (worker, opts) => dispatchWorker(api, worker, opts),
    probeBacklog: (worker, opts) => dispatchWorker(api, worker, { ...opts, dryRun: true }),
    ringDoorbell: async (worker, bell, ts) => {
      rings.push({ worker: worker.name, to: bell.to, issueId: bell.issueId })
      recordDoorbellSent(bellState, worker.name, bell.issueId, ts)
    },
    doorbellState: bellState,
    emit: rec => logs.push(rec),
    now: () => steps[idx].ts,
    sleep: async () => {
      idx++
      if (idx >= steps.length) ac.abort()
    },
    signal: ac.signal,
  })
  assert.equal(rings.length, 1)
  assert.equal(rings[0].worker, 'muse-trial')
  assert.equal(rings[0].to, 'omnimuse-mochi@muse.ai')
  assert.equal(store[0].status, 'todo')
  assert.ok(logs.some(e => e.worker === 'muse-trial' && e.action === 'doorbell-sent' && e.identifier === 'OMT-10'))
  assert.ok(logs.some(e => e.worker === 'muse-trial' && e.action === 'promoted' && e.identifier === 'OMT-10'))
})

test('watchWake isolates doorbell failure on a sleeping worker without blocking awake worker dispatch', async () => {
  const workerA = { ...WORKER_A, doorbellEmail: 'omnimuse-mochi@muse.ai' }
  const workerB = {
    name: 'omi',
    companyId: COMPANY,
    agentId: AGENT_B,
    bindingId: BINDING_B,
    generation: 1,
    doorbellEmail: 'ibd@muse.ai',
  }
  const cfg = validateConfig({
    workers: [workerA, workerB],
    cooldownMs: 10_000,
    contactTtlMs: 90_000,
    doorbellPollMs: 30_000,
  }, ORIGIN)
  const base = 1_797_340_000_000
  const store = [
    { id: ISSUE_1, identifier: 'OMT-11', assigneeAgentId: AGENT_A, status: 'backlog', priority: 'high', statusVersion: 0, createdAt: '2026-12-15T00:00:00Z' },
    { id: ISSUE_2, identifier: 'OMT-12', assigneeAgentId: AGENT_B, status: 'backlog', priority: 'medium', statusVersion: 0, createdAt: '2026-12-15T00:01:00Z' },
  ]
  const api = {
    async get(path) {
      if (path.includes('/muse-binding')) {
        const isB = path.includes(AGENT_B)
        return makeConnection({
          binding: {
            id: isB ? BINDING_B : BINDING_A,
            lastReceiverContactAt: new Date(isB ? base - 2_000 : base - 600_000).toISOString(),
          },
        })
      }
      return store
    },
    async patch(path, body) {
      const id = path.split('/').pop()
      const item = store.find(i => i.id === id)
      item.status = body.status
      item.statusVersion += 1
      return item
    },
  }
  const logs = []
  let ran = false
  const ac = new AbortController()
  await watchWake({
    config: cfg,
    checkHealth: async () => true,
    readTraffic: () => [{ at: base - 1_000, route: 'signal', status: 200 }],
    dispatch: (worker, opts) => dispatchWorker(api, worker, opts),
    probeBacklog: (worker, opts) => dispatchWorker(api, worker, { ...opts, dryRun: true }),
    ringDoorbell: async () => { throw new Error('smtp-down') },
    doorbellState: {},
    emit: rec => logs.push(rec),
    now: () => base,
    sleep: async () => {
      if (!ran) { ran = true; ac.abort() }
    },
    signal: ac.signal,
  })
  assert.equal(store[0].status, 'backlog')
  assert.equal(store[1].status, 'todo')
  assert.ok(logs.some(e => e.worker === 'muse-trial' && e.action === 'doorbell-error' && e.message === 'smtp-down'))
  assert.ok(logs.some(e => e.worker === 'omi' && e.action === 'promoted' && e.identifier === 'OMT-12'))
})
