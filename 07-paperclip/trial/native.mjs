// Launched with the pinned checkout's tsx loader. No shell, browser login, or raw child output.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { CORE, HOUR, Refused, checkConnection, dispatchRisk, eligible, requireThat } from './policy.mjs'
import { lease, marker, pin, prepare, readState, settings, statePath } from './storage.mjs'

export const base = w => '/api/companies/' + w.companyId + '/agents/' + w.agentId + '/muse-binding'

export function permitWrite({ command, w, state, prior, path, method, body, held, now }) {
  const campaign = base(w) + '/qualification'
  if (path === campaign && body.bindingId === w.bindingId && body.qualificationId === state.qualificationId) {
    if (method === 'DELETE') {
      return command === 'stop' || (command === 'check' && now >= Date.parse(state.expiresAt))
    }
    return !held && command === 'start' && method === 'POST' && body.generation === w.generation &&
      body.expectedRevision === state.expectedRevision && !state.startedAt
  }
  if (held || command !== 'check' || method !== 'POST' || state.stopped || state.interventions.length ||
    path !== '/api/companies/' + w.companyId + '/issues' || body.assigneeAgentId !== w.agentId) return false
  if (!prior || state.samples.length !== prior.samples.length + 1 ||
    state.qualificationId !== prior.qualificationId ||
    !prior.samples.every((s, i) => s.issueId && state.samples[i].issueId === s.issueId &&
      state.samples[i].slot === s.slot)) return false
  const slot = Math.floor((now - Date.parse(state.startedAt)) / HOUR)
  const pending = state.samples.filter(s => s.verdict !== 'succeeded')
  return eligible(slot) && state.samples.every(s => s.unattended === true && (s.verdict !== 'succeeded' ||
    (s.attempts === 1 && s.nativeSucceeded === true && s.issueId && s.runId && s.assignmentId && s.documentSha256))) &&
    pending.length === 1 && pending[0].slot === slot && !pending[0].issueId &&
    pending[0].verdict === 'pending' && pending[0].attempts === 0 &&
    body.idempotencyKey === 'muse-qualification:' + state.qualificationId + ':' + slot
}

function guard(cfg, w, command, prior) {
  const send = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const target = new URL(url)
    requireThat(target.origin === cfg.origin && target.pathname.startsWith('/api/'), 'wrong-origin')
    const method = init?.method || 'GET'
    if (method !== 'GET') {
      const state = readState(cfg, w)
      requireThat(state && permitWrite({ command, w, state, prior, path: target.pathname, method,
        body: JSON.parse(init.body), held: existsSync(cfg.stop) || existsSync(cfg.halt) ||
          (method !== 'DELETE' && !lease(cfg)), now: Date.now() }), 'write-refused')
    }
    // Leave authentication entirely to the upstream CLI. Never inspect or record its headers.
    const result = await send(url, { ...init, redirect: 'error', signal: init?.signal || AbortSignal.timeout(15_000) })
    if ([402, 429].includes(result.status)) marker(cfg.halt, 'quota-or-limit')
    return result
  }
}

// A fresh board read catches extra work and diverging IDs even if the cached grader still passes.
export async function reconcile(api, w, state) {
  const query = new URLSearchParams({ bindingId: w.bindingId, qualificationId: state.qualificationId })
  const e = await api.get(base(w) + '/qualification?' + query)
  requireThat(e?.qualificationId === state.qualificationId && e.startedAt === state.startedAt &&
    e.expiresAt === state.expiresAt && Array.isArray(e.assignments), 'campaign-changed')
  const times = ['offeredAt', 'claimedAt', 'nativeAcceptedAt', 'acceptedResultAt', 'finalizedAt']
  return e.assignments.length === state.samples.length && state.samples.every(s => {
    const assignments = e.assignments.filter(a => a.issueId === s.issueId)
    const a = assignments[0]
    return assignments.length === 1 && a.status === 'settled' && a.runId === s.runId &&
      a.id === s.assignmentId && times.every(key => a[key] && a[key] === s[key])
  })
}

export async function inspect(api, w, state, command, now = Date.now()) {
  const connection = await api.get(base(w))
  const b = checkConnection(connection, w, state)
  let issue
  if (command === 'check') {
    const pending = state.samples.filter(s => s.verdict === 'pending')
    requireThat(pending.length <= 1, 'multiple-pending')
    if (pending[0]?.issueId) {
      issue = await api.get('/api/issues/' + pending[0].issueId + '?view=core')
      requireThat(issue?.id === pending[0].issueId && issue.companyId === w.companyId, 'issue-mismatch')
      if (pending[0].runId) {
        const run = await api.get('/api/heartbeat-runs/' + pending[0].runId)
        requireThat(run?.id === pending[0].runId && run.agentId === w.agentId &&
          run.companyId === w.companyId && run.nativeIssueId === issue.id, 'run-mismatch')
        if (/^(budget_|rate_limit|quota_)/.test(run.errorCode)) throw new Refused('quota-or-limit')
        if (['failed', 'cancelled', 'canceled', 'timed_out', 'blocked'].includes(run.status))
          throw new Refused('blocked')
      }
    }
  }
  if (['preflight', 'start', 'check'].includes(command)) {
    const risk = dispatchRisk(connection, state, issue, now)
    if (risk) throw new Refused(risk)
  }
  // Project only the binding fields needed after a stop or a report.
  return { status: b.status, credentialState: b.credentialState, liveAssignments: b.liveAssignments,
    pendingInputs: b.pendingInputs, uncertainOperations: b.uncertainOperations,
    stop: { status: b.stop?.status, nativeEffectsUnknown: b.stop?.nativeEffectsUnknown },
    cleanup: { pending: b.cleanup?.pending, detectorRemoved: b.cleanup?.detectorRemoved,
      workerQuiescenceReported: b.cleanup?.workerQuiescenceReported } }
}

async function main() {
  const [command, name, confirmation, ...extra] = process.argv.slice(2)
  requireThat(!extra.length && confirmation === '--approved-non-primary' &&
    ['preflight', 'start', 'check', 'stop', 'report', 'binding'].includes(command), 'explicit-approval-required')
  const cfg = settings()
  pin(cfg.upstream)
  prepare(cfg, false)
  const w = cfg.workers.find(worker => worker.name === name)
  requireThat(w, 'unapproved-worker')
  const state = readState(cfg, w)
  requireThat(['preflight', 'start'].includes(command) ? !state : !!state?.startedAt, 'missing-or-unresolved-state')
  guard(cfg, w, command, state)
  const source = path => pathToFileURL(join(cfg.upstream, path)).href
  // The native stop must run before sample/document queries, even on a failing board read.
  if (command !== 'stop' && command !== 'report') {
    const { resolveCommandContext } = await import(source('cli/src/commands/client/common.ts'))
    const ctx = resolveCommandContext({ apiBase: cfg.origin, companyId: w.companyId })
    requireThat(ctx.authSource === 'stored_board' && ctx.api.apiBase === cfg.origin, 'native-login-required')
    const binding = await inspect(ctx.api, w, state, command)
    if (command === 'binding' || command === 'preflight') {
      if (command === 'binding') {
        try { binding.assignmentsMatch = await reconcile(ctx.api, w, state) }
        catch { binding.assignmentsMatch = null }
      }
      console.log(JSON.stringify(binding))
      return
    }
  }
  const script = 'scripts/smoke/muse-qualification.ts'
  process.argv = [process.execPath, join(cfg.upstream, script), command, '--state', statePath(cfg, w)]
  if (command === 'start') process.argv.push('--api-base', cfg.origin, '--company-id', w.companyId,
    '--agent-id', w.agentId, '--core-revision', CORE, '--runner-revision', cfg.runnerRevision,
    '--environment', 'self-hosted', '--evidence-mode', 'live')
  await import(source(script))
}

if (import.meta.main) {
  main().catch(error => {
    console.error('trial:' + (error instanceof Refused ? error.message : 'native-failure'))
    process.exitCode = 1
  })
}
