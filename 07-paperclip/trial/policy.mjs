export const CORE = '89c6e38ad182962d6deb99f58580b822131316f2'
export const PUBLIC = 'https://muse.omnikit.dpdns.org'
export const HOUR = 3_600_000
export const SLOT_COUNT = 21
export const POLL = 5_000
export const MAX_GAP = 60_000
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export const eligible = slot => Number.isInteger(slot) && slot >= 0 && slot < 24 && (slot < 6 || slot >= 9)
const distinct = items => new Set(items).size === items.length

export class Refused extends Error {}
export function requireThat(condition, reason) {
  if (!condition) throw new Refused(reason)
}

export function approve(config, origin) {
  const url = new URL(origin)
  requireThat(url.protocol === 'https:' && url.origin === origin && url.port === '18545' &&
    /^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(url.hostname), 'private-origin-required')
  const { workers, runnerRevision } = config
  requireThat(typeof runnerRevision === 'string' && /^[0-9a-f]{40}$/.test(runnerRevision) &&
    !/^0+$/.test(runnerRevision), 'runner-revision-required')
  requireThat(Array.isArray(workers) && [1, 2].includes(workers.length), 'worker-count')
  for (const w of workers) {
    requireThat(w.approvedNonPrimary === true && ['a', 'b'].includes(w.name) &&
      [w.companyId, w.agentId, w.bindingId].every(id => typeof id === 'string' && UUID.test(id)) &&
      Number.isSafeInteger(w.generation) && w.generation > 0, 'unapproved-worker')
  }
  for (const field of ['agentId', 'bindingId', 'name']) {
    requireThat(distinct(workers.map(w => w[field])), 'worker-collision')
  }
}

export function validateState(state, w, { origin, runnerRevision }) {
  requireThat(state.version === 3 && state.apiBase === origin && state.environment === 'self-hosted' &&
    state.coreRevision === CORE && state.runnerRevision === runnerRevision && state.evidenceMode === 'live' &&
    ['companyId', 'agentId', 'bindingId', 'generation'].every(field => state[field] === w[field]) &&
    UUID.test(state.qualificationId) && typeof state.stopped === 'boolean', 'state-owner-mismatch')
  if (state.startedAt || state.expiresAt) {
    requireThat(Date.parse(state.expiresAt) - Date.parse(state.startedAt) === 24 * HOUR, 'duration-changed')
  }
  requireThat(Array.isArray(state.interventions) && Array.isArray(state.samples) &&
    state.samples.length <= SLOT_COUNT && distinct(state.samples.map(s => s.slot)) &&
    state.samples.every(s => eligible(s.slot)), 'invalid-slots')
  for (const field of ['issueId', 'assignmentId', 'runId']) {
    const ids = state.samples.filter(s => s[field] !== undefined).map(s => s[field])
    requireThat(ids.every(id => UUID.test(id)) && distinct(ids), 'invalid-receipt-identity')
  }
  return state
}

export function checkConnection(connection, worker, state) {
  const b = connection?.binding
  requireThat(connection?.publicOrigin === PUBLIC && b?.id === worker.bindingId &&
    b.generation === worker.generation && Number.isSafeInteger(b.revision) && b.revision > 0, 'binding-changed')
  requireThat(state ? b.qualification?.id === state.qualificationId && b.qualification.expiresAt === state.expiresAt
    : b.qualification === null, 'campaign-changed')
  return b
}

export function dispatchRisk(connection, state, issue, now) {
  const b = connection.binding
  if (connection.enabled !== true || b.status !== 'ready' || b.credentialState !== 'active' ||
    b.backgroundReplyVerified !== true || b.stop?.status !== 'none' || b.stop.nativeEffectsUnknown !== false)
    return 'binding-not-ready'
  if (b.pendingInputs !== 0 || ['blocked', 'cancelled', 'canceled', 'in_review'].includes(issue?.status))
    return 'blocked'
  if (!['active', 'idle', 'running'].includes(connection.agentStatus)) return 'agent-unavailable'
  if (b.uncertainOperations !== 0 || ![0, 1].includes(b.liveAssignments)) return 'uncertain-work'
  if (b.liveAssignments && !state?.samples.some(s => s.verdict === 'pending')) return 'unexpected-work'
  const age = now - Date.parse(b.lastReceiverContactAt)
  if (!(age >= -POLL && age <= MAX_GAP)) return 'receiver-stale'
  if (state?.interventions.length) return 'intervention'
  if (state?.samples.some(s => s.attempts > 1 || s.verdict === 'terminal_failure')) return 'failed-or-duplicate'
  if (state?.samples.some(s => !s.issueId)) return 'lost-create-response'
  if (issue && !['todo', 'backlog', 'in_progress', 'done'].includes(issue.status)) return 'unknown-issue-status'
  return null
}

// The edge journal has no binding identity. Only the native report can qualify a worker.
export function trafficSignal(event) {
  const { at, route, status } = event
  requireThat(Number.isSafeInteger(at) && at > 0 && ['signal', 'queries', 'commands', 'oauth/token'].includes(route) &&
    Number.isInteger(status) && status >= 100 && status <= 599, 'invalid-traffic')
  if (status === 402 || status === 429) return 'quota-or-limit'
  if (status >= 400 && status < 500) return 'protocol-rejected'
  if (status >= 500) return 'gateway-down'
  return route === 'signal' && status === 200 ? 'contact' : null
}

export function observe(link, now, healthy, events) {
  const alerts = []
  for (const e of events) {
    const signal = trafficSignal(e)
    if (signal === 'contact') {
      if (link.last && e.at - link.last > MAX_GAP) alerts.push('receiver-gap')
      link.last = Math.max(link.last || 0, e.at)
      link.gatewayDown = false
    } else if (signal === 'gateway-down') {
      link.gatewayDown = true
    } else if (signal) alerts.push(signal)
  }
  if (link.last && now - link.last > MAX_GAP) alerts.push('receiver-gap')
  const online = healthy && !link.gatewayDown && !!link.last && now - link.last <= 3 * POLL
  if (online !== link.online) {
    alerts.push(online ? link.downSince ? 'reconnected' : 'online' : 'disconnected')
    if (!online) link.downSince = now
    else if (link.downSince) {
      link.lastOutageMs = now - link.downSince
      link.downSince = null
    }
  }
  link.online = online
  return [...new Set(alerts)]
}

export function project(report, state, b, halted) {
  requireThat(report.schema === 'paperclip.muse-qualification.v4' && report.startedAt === state.startedAt &&
    report.expiresAt === state.expiresAt && report.provenance?.coreRevision === CORE &&
    report.provenance.runnerRevision === state.runnerRevision && report.provenance.mode === 'live' &&
    report.provenance.environment === 'self-hosted' && report.samples?.length === state.samples.length, 'report-mismatch')
  const receipts = state.samples.filter((s, i) => {
    const r = report.samples[i]
    const times = [s.queuedAt, s.offeredAt, s.claimedAt, s.nativeAcceptedAt, s.acceptedResultAt, s.finalizedAt].map(Date.parse)
    return s.issueId && s.assignmentId && s.runId && s.verdict === 'succeeded' &&
      s.nativeSucceeded === true && s.unattended === true && s.attempts === 1 &&
      /^[0-9a-f]{64}$/.test(s.documentSha256) && r.documentSha256 === s.documentSha256 &&
      r.nativeSucceeded === true && r.attempts === 1 && r.slot === s.slot && r.unattended === true &&
      Math.floor((times[0] - Date.parse(state.startedAt)) / HOUR) === s.slot &&
      times.every((t, j) => Number.isFinite(t) && t <= Date.parse(state.expiresAt) && (!j || t >= times[j - 1]))
  }).length
  const revoked = report.authorityRevoked === true && b.status === 'revoked' && b.credentialState === 'revoked'
  const idle = b.liveAssignments === 0 && b.pendingInputs === 0 && b.uncertainOperations === 0 &&
    b.stop?.nativeEffectsUnknown === false && ['none', 'operator_attested'].includes(b.stop.status) &&
    report.unresolvedRemoteWork === false
  const detector = report.detectorRemovalReported === true && report.deadlineCleanupVerified === true &&
    ['authenticated_worker_report', 'operator_runtime_attestation'].includes(report.detectorEvidenceSource) &&
    b.cleanup?.detectorRemoved === true && b.cleanup.pending === false
  const nativePassed = report.qualificationPassed === true
  const serverZero = revoked && idle && detector && state.stopped && b.assignmentsMatch === true
  const passed = nativePassed && !halted && serverZero &&
    receipts >= 20 && receipts === state.samples.length && receipts === report.successfulNativeTasks &&
    state.interventions.length === 0 && report.cadenceEvidenceComplete === true &&
    report.requestedPollIntervalMs === POLL && report.receiverIntervals >= Math.floor(24 * HOUR / 7000) &&
    report.fractionWithinSevenSeconds >= 0.9 &&
    report.sustainedIdleVerified === true && Date.now() >= Date.parse(state.expiresAt)
  return {
    planned: SLOT_COUNT, created: state.samples.length, receipts, nativePassed, passed,
    coverage: report.cadenceEvidenceComplete, intervals: report.receiverIntervals,
    fractionWithinSevenSeconds: report.fractionWithinSevenSeconds,
    sustainedIdle: report.sustainedIdleVerified, reasons: report.reasons, halted,
    revoked, noUncertainWork: idle, detectorAfterDeadline: detector, assignmentsMatch: b.assignmentsMatch,
    detectorSource: report.detectorEvidenceSource, serverZero,
    remoteQuiescence: b.cleanup?.workerQuiescenceReported === true ? 'worker-reported' : 'unverified',
    oldSignal410: 'unverified', oldAccess401: 'unverified', refresh400: 'unverified',
    providerQuota: 'unavailable', releaseQualified: false
  }
}
