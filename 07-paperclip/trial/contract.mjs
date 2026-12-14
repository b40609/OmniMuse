// Explicit offline integration run. Load the real pinned TS script without its filesystem/auth adapters.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { CORE, HOUR, PUBLIC, project, validateState } from './policy.mjs'
import { pin } from './storage.mjs'
import { base, permitWrite, reconcile } from './native.mjs'

const root = process.env.OMNIMUSE_UPSTREAM
pin(root)
const script = join(root, 'scripts/smoke/muse-qualification.ts')
const source = pathToFileURL(script).href
const id = n => '12345678-0000-4000-8000-' + String(n).padStart(12, '0')
const w = { name: 'a', companyId: id(1), agentId: id(2), bindingId: id(3), generation: 1 }
const origin = 'https://fixture.invalid'
const runnerRevision = 'a'.repeat(40)
const start = Date.UTC(2026, 0, 1)
const iso = ms => new Date(ms).toISOString()
const expiry = start + 24 * HOUR
const campaign = base(w) + '/qualification'
const privateFile = 'in-memory-only.json'
const shim = 'data:text/javascript,' + encodeURIComponent(
  'export const {mkdir, readFile, open, rename, rm, getStoredBoardCredential} = globalThis.fixtureIO;'
)

test('釘版 start/check/stop/report 跑 24 小時合成收據，只有 21 次建立且不重派', async t => {
  let now = start, state, prior, tmp, epoch, authCalls = 0, lock = false, removed = false
  const tasks = new Map(), assignments = [], methods = []
  const b = { id: w.bindingId, generation: 1, revision: 1, status: 'ready', credentialState: 'active',
    backgroundReplyVerified: true, liveAssignments: 0, uncertainOperations: 0, pendingInputs: 0,
    stop: { status: 'none', nativeEffectsUnknown: false }, cleanup: { pending: false } }
  const connection = { enabled: true, publicOrigin: PUBLIC, binding: b }
  // No file creation, stored credential, HTTP socket or upstream write in this test.
  globalThis.fixtureIO = {
    mkdir: async p => { if (p.endsWith('.lock')) { assert.equal(lock, false); lock = true } },
    readFile: async () => {
      if (!state) throw Object.assign(new Error('empty'), { code: 'ENOENT' })
      return JSON.stringify(state)
    },
    open: async () => ({ writeFile: async data => { tmp = JSON.parse(data) }, sync: async () => {}, close: async () => {} }),
    rename: async () => { state = tmp },
    rm: async p => { assert.ok(p.endsWith('.lock')); lock = false },
    getStoredBoardCredential: apiBase => { assert.equal(apiBase, origin); authCalls++; return {} }
  }
  const hooks = registerHooks({
    resolve(specifier, ctx, next) {
      if (ctx.parentURL?.startsWith(source + '?')) {
        if (specifier === 'node:fs/promises' || specifier === '../../cli/src/client/board-auth.js')
          return { shortCircuit: true, url: shim }
        assert.ok(['node:crypto', 'node:path', './muse-qualification-report.mjs'].includes(specifier), specifier)
      }
      return next(specifier, ctx)
    }
  })
  const argv = process.argv
  t.after(() => { hooks.deregister(); process.argv = argv; globalThis.fixtureIO = undefined })
  t.mock.method(Date, 'now', () => now)
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname: path, origin: host } = new URL(url)
    assert.equal(host, origin)
    assert.equal(init.redirect, 'error')
    if (init.method !== 'GET') {
      const body = JSON.parse(init.body)
      assert.ok(permitWrite({ command: current, w, state, prior, path, method: init.method, body, held: false, now }))
      methods.push(init.method)
      if (path === campaign && init.method === 'POST') {
        epoch = { qualificationId: body.qualificationId, startedAt: iso(start), expiresAt: iso(expiry), revision: 2 }
        return Response.json(epoch)
      }
      if (path === campaign && init.method === 'DELETE') {
        b.status = 'revoked'
        b.credentialState = 'revoked'
        return new Response(null, { status: 204 })
      }
      assert.equal(path, '/api/companies/' + w.companyId + '/issues')
      assert.ok(!tasks.has(body.idempotencyKey))
      const index = tasks.size
      const task = { id: id(100 + index), createdAt: iso(now) }
      tasks.set(body.idempotencyKey, task)
      assignments.push({ issueId: task.id, id: id(200 + index), runId: id(300 + index), status: 'settled',
        offeredAt: iso(now + 1), claimedAt: iso(now + 2), nativeAcceptedAt: iso(now + 3),
        acceptedResultAt: iso(now + 4), finalizedAt: iso(now + 5) })
      return Response.json(task)
    }
    if (path === base(w)) return Response.json({ ...connection, binding: { ...b, lastReceiverContactAt: iso(now) } })
    if (path === campaign) {
      const timestamps = now >= expiry ? Array.from({ length: 17_281 }, (_, i) => iso(start + i * 5_000)) : []
      return Response.json({ ...epoch, assignments, authorityRevoked: b.status === 'revoked',
        deadlineEnforcedAt: now >= expiry ? iso(expiry) : null, cadenceEvidenceComplete: now >= expiry,
        contacts: [{ timestamps, contacts: timestamps.length }], idleWindows: [
          { startedAt: iso(start + 6 * HOUR), endedAt: iso(start + 9 * HOUR) }
        ], detectorCleanup: removed ? { bindingId: b.id, generation: 1, qualificationId: epoch.qualificationId,
          source: 'operator_runtime_attestation', observedAt: iso(expiry + 1), recordedAt: iso(expiry + 2) } : null })
    }
    const receipt = assignments.find(a => path.endsWith(a.runId))
    if (receipt) return Response.json({ id: receipt.runId, companyId: w.companyId, agentId: w.agentId,
      nativeIssueId: receipt.issueId, status: 'succeeded', runtimeMode: 'native' })
    if (path.endsWith('/documents/report')) return Response.json({ body: 'offline document' })
    assert.ok(assignments.some(a => path.endsWith(a.issueId)))
    return Response.json({ status: 'done' })
  })
  let sequence = 0, output, current
  t.mock.method(console, 'log', data => { output = JSON.parse(data) })
  const invoke = async command => {
    current = command
    prior = structuredClone(state)
    process.argv = [process.execPath, script, command, '--state', privateFile]
    if (command === 'start') process.argv.push('--environment', 'self-hosted', '--evidence-mode', 'live',
      '--api-base', origin, '--company-id', w.companyId, '--agent-id', w.agentId, '--core-revision', CORE,
      '--runner-revision', runnerRevision)
    output = null
    await import(source + '?offline=' + ++sequence)
    assert.equal(lock, false)
    assert.ok(output)
    validateState(state, w, { origin, runnerRevision })
    return output
  }
  assert.equal((await invoke('start')).plannedSamples, 21)
  for (let hour = 0; hour < 24; hour++) {
    now = start + hour * HOUR
    await invoke('check')
    now += 60_000
    await invoke('check')
    if (hour >= 6 && hour < 9) assert.equal(tasks.size, 6)
  }
  assert.equal(tasks.size, 21)
  now = expiry
  const stop = await invoke('stop')
  assert.equal(stop.authorityRevoked, true)
  assert.equal(stop.qualificationPassed, false)
  assert.equal(stop.successfulNativeTasks, 21)
  now += 3
  removed = true
  Object.assign(b.cleanup, { detectorRemoved: true, detectorRemovalRequested: true })
  const report = await invoke('report')
  assert.equal(report.qualificationPassed, true)
  assert.equal(report.releaseQualified, false)
  assert.equal(project(report, state, b, false).passed, false)
  assert.equal(project(report, state, b, false).serverZero, false)
  const api = { get: async path => {
    assert.equal(path, campaign + '?bindingId=' + w.bindingId + '&qualificationId=' + state.qualificationId)
    return { ...epoch, assignments }
  } }
  b.assignmentsMatch = await reconcile(api, w, state)
  assert.equal(b.assignmentsMatch, true)
  assignments.push(assignments[0])
  assert.equal(await reconcile(api, w, state), false)
  assignments.pop()
  assert.equal(project(report, state, b, false).passed, true)
  assert.equal(project(report, state, b, false).serverZero, true)
  assert.equal(project({ ...report, fractionWithinSevenSeconds: 0.899 }, state, b, false).passed, false)
  assert.equal(project({ ...report, receiverIntervals: 12_341 }, state, b, false).passed, false)
  assert.equal(project({ ...report, sustainedIdleVerified: false }, state, b, false).passed, false)
  assert.equal(project({ ...report, detectorEvidenceSource: null }, state, b, false).serverZero, false)
  assert.equal(project(report, state, b, true).passed, false)
  assert.equal(project(report, state, { ...b, uncertainOperations: 1 }, false).serverZero, false)
  assert.equal(methods.filter(m => m === 'POST').length, 22)
  assert.equal(methods.filter(m => m === 'DELETE').length, 1)
  assert.ok(authCalls > 100)
})
