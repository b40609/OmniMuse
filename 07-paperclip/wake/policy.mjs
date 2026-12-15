import { POLL, PUBLIC, Refused, UUID, requireThat, trafficSignal } from '../trial/policy.mjs'

export const DEFAULT_SIGNAL_TTL_MS = 3 * POLL
export const DEFAULT_CONTACT_TTL_MS = 90_000
export const DEFAULT_COOLDOWN_MS = 20_000
export const DEFAULT_SLEEP_GAP_MS = 60_000
export const DEFAULT_DOORBELL_POLL_MS = 60_000
export const DEFAULT_DOORBELL_COOLDOWN_MS = 15 * 60_000
export const DEFAULT_DOORBELL_MAX_PER_DAY = 24
export const DEFAULT_DOORBELL_MAX_ATTEMPTS_PER_ISSUE = 2
const PRIORITY_RANK = { critical: 0, high: 1, medium: 2, low: 3 }
const ALLOWED_AGENT_STATUS = new Set(['active', 'idle', 'running'])
const ACTIVE_ISSUE_STATUS = new Set(['todo', 'in_progress'])
const PATCH_ISSUE_PATH = /^\/api\/issues\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/
const MUSE_MAIL_RE = /^[a-z0-9][a-z0-9._-]{1,62}@muse\.ai$/

export function validateConfig(config, origin) {
  requireThat(typeof origin === 'string' && origin.length > 0, 'private-origin-required')
  let url
  try { url = new URL(origin) } catch { throw new Refused('private-origin-required') }
  requireThat(url.protocol === 'https:' && url.origin === origin && url.port === '18545' &&
    /^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(url.hostname), 'private-origin-required')
  requireThat(config && typeof config === 'object' && Array.isArray(config.workers) &&
    config.workers.length >= 1 && config.workers.length <= 4, 'worker-count')
  const seen = { name: new Set(), agentId: new Set(), bindingId: new Set() }
  for (const w of config.workers) {
    requireThat(w && typeof w === 'object' && typeof w.name === 'string' &&
      /^[a-z0-9][a-z0-9_-]{0,31}$/.test(w.name) &&
      [w.companyId, w.agentId, w.bindingId].every(id => typeof id === 'string' && UUID.test(id)) &&
      Number.isSafeInteger(w.generation) && w.generation > 0, 'invalid-worker')
    if (w.doorbellEmail !== undefined) {
      requireThat(typeof w.doorbellEmail === 'string' && MUSE_MAIL_RE.test(w.doorbellEmail), 'invalid-doorbell-email')
    }
    for (const field of ['name', 'agentId', 'bindingId']) {
      requireThat(!seen[field].has(w[field]), 'worker-collision')
      seen[field].add(w[field])
    }
  }
  const signalTtlMs = config.signalTtlMs ?? DEFAULT_SIGNAL_TTL_MS
  const contactTtlMs = config.contactTtlMs ?? DEFAULT_CONTACT_TTL_MS
  const cooldownMs = config.cooldownMs ?? DEFAULT_COOLDOWN_MS
  const sleepGapMs = config.sleepGapMs ?? DEFAULT_SLEEP_GAP_MS
  const doorbellPollMs = config.doorbellPollMs ?? DEFAULT_DOORBELL_POLL_MS
  const doorbellCooldownMs = config.doorbellCooldownMs ?? DEFAULT_DOORBELL_COOLDOWN_MS
  const doorbellMaxPerDay = config.doorbellMaxPerDay ?? DEFAULT_DOORBELL_MAX_PER_DAY
  const doorbellMaxAttemptsPerIssue = config.doorbellMaxAttemptsPerIssue ?? DEFAULT_DOORBELL_MAX_ATTEMPTS_PER_ISSUE
  for (const [value, min, max] of [
    [signalTtlMs, POLL, 120_000],
    [contactTtlMs, 30_000, 600_000],
    [cooldownMs, 5_000, 300_000],
    [sleepGapMs, 15_000, 3_600_000],
    [doorbellPollMs, 15_000, 600_000],
    [doorbellCooldownMs, 60_000, 3_600_000],
    [doorbellMaxPerDay, 1, 96],
    [doorbellMaxAttemptsPerIssue, 1, 5],
  ]) {
    requireThat(Number.isSafeInteger(value) && value >= min && value <= max, 'invalid-timing')
  }
  return {
    ...config,
    signalTtlMs,
    contactTtlMs,
    cooldownMs,
    sleepGapMs,
    doorbellPollMs,
    doorbellCooldownMs,
    doorbellMaxPerDay,
    doorbellMaxAttemptsPerIssue,
  }
}

/**
 * Observe anonymous traffic.jsonl events for wake transitions.
 * Unlike 24h qualification, long receiver silence is normal VM sleep;
 * returning from silence emits a `woke` alert to trigger immediate dispatch.
 */
export function observeWake(link, now, healthy, events, options = {}) {
  const signalTtlMs = options.signalTtlMs ?? DEFAULT_SIGNAL_TTL_MS
  const sleepGapMs = options.sleepGapMs ?? DEFAULT_SLEEP_GAP_MS
  const alerts = []
  let wokeFromSleep = false
  for (const e of events) {
    const signal = trafficSignal(e)
    if (signal === 'contact') {
      if (link.last && e.at - link.last > sleepGapMs) {
        link.lastSleepMs = e.at - link.last
        wokeFromSleep = true
      }
      link.last = Math.max(link.last || 0, e.at)
      link.gatewayDown = false
    } else if (signal === 'gateway-down') {
      link.gatewayDown = true
    } else if (signal === 'quota-or-limit') {
      alerts.push('quota-or-limit')
    } else if (signal === 'protocol-rejected') {
      alerts.push(e.route === 'signal' && e.status === 410 ? 'receiver-revoked' : 'protocol-rejected')
    }
  }
  const online = Boolean(healthy && !link.gatewayDown && link.last && now - link.last <= signalTtlMs)
  if (online && !link.online) {
    link.wakeCount = (link.wakeCount || 0) + 1
    alerts.push(wokeFromSleep || link.downSince ? 'woke' : 'online')
    if (link.downSince) {
      link.lastSleepMs = Math.max(link.lastSleepMs || 0, now - link.downSince)
      link.downSince = null
    }
  } else if (!online && link.online) {
    link.downSince = now
    alerts.push('sleeping')
  } else if (online && wokeFromSleep) {
    link.wakeCount = (link.wakeCount || 0) + 1
    alerts.push('woke')
  }
  link.online = online
  return [...new Set(alerts)]
}

function rankPriority(priority) {
  return Object.hasOwn(PRIORITY_RANK, priority) ? PRIORITY_RANK[priority] : 2
}

function compareIssues(a, b) {
  const p = rankPriority(a.priority) - rankPriority(b.priority)
  if (p !== 0) return p
  const ta = Date.parse(a.createdAt || '') || 0
  const tb = Date.parse(b.createdAt || '') || 0
  if (ta !== tb) return ta - tb
  return String(a.id).localeCompare(String(b.id))
}

/**
 * Decide whether to promote exactly one backlog issue to `todo` via Paperclip's native CAS API.
 * Enforces single-concurrency and zero-uncertainty barriers.
 */
export function selectNextIssue(connection, worker, issues, options = {}) {
  const { now = Date.now(), requireBindingContact = false, contactTtlMs = DEFAULT_CONTACT_TTL_MS } = options
  const b = connection?.binding
  if (connection?.enabled !== true) return { action: 'skip', reason: 'provider-disabled' }
  if (connection.publicOrigin !== PUBLIC) return { action: 'skip', reason: 'public-origin-mismatch' }
  if (!b || b.id !== worker.bindingId || b.generation !== worker.generation) {
    return { action: 'skip', reason: 'binding-mismatch' }
  }
  if (b.status !== 'ready' || b.credentialState !== 'active' || b.backgroundReplyVerified !== true) {
    return { action: 'skip', reason: 'binding-not-ready' }
  }
  if (!ALLOWED_AGENT_STATUS.has(connection.agentStatus)) {
    return { action: 'skip', reason: 'agent-unavailable' }
  }
  if (b.stop?.status !== 'none' || b.stop?.nativeEffectsUnknown !== false) {
    return { action: 'skip', reason: 'stop-hold-present' }
  }
  if (b.liveAssignments !== 0) return { action: 'skip', reason: 'assignment-in-flight' }
  if (b.pendingInputs !== 0) return { action: 'skip', reason: 'pending-user-input' }
  if (b.uncertainOperations !== 0) return { action: 'skip', reason: 'uncertain-operations' }
  if (requireBindingContact) {
    const contactAt = Date.parse(b.lastReceiverContactAt || '')
    const age = now - contactAt
    if (!Number.isFinite(contactAt) || age < -POLL || age > contactTtlMs) {
      return { action: 'skip', reason: 'worker-sleeping' }
    }
  }
  if (!Array.isArray(issues)) return { action: 'skip', reason: 'invalid-issue-list' }
  const owned = issues.filter(item => item && item.assigneeAgentId === worker.agentId)
  const active = owned.find(item => ACTIVE_ISSUE_STATUS.has(item.status) || item.checkoutRunId || item.executionRunId)
  if (active) {
    return { action: 'skip', reason: 'active-task-present', issueId: active.id, identifier: active.identifier ?? null }
  }
  const candidates = owned.filter(item =>
    item.status === 'backlog' &&
    typeof item.id === 'string' && UUID.test(item.id) &&
    Number.isSafeInteger(item.statusVersion) && item.statusVersion >= 0
  ).sort(compareIssues)
  if (!candidates.length) return { action: 'skip', reason: 'backlog-empty' }
  const next = candidates[0]
  return {
    action: 'promote',
    issueId: next.id,
    identifier: next.identifier ?? null,
    expectedStatusVersion: next.statusVersion,
    backlogCount: candidates.length,
  }
}

/**
 * Zero-trust write gate: only permits Paperclip's native status-only backlog->todo CAS promotion.
 */
export function permitWakeWrite({ path, method, body, online, paused }) {
  if (paused || !online || method !== 'PATCH') return false
  if (typeof path !== 'string' || !PATCH_ISSUE_PATH.test(path)) return false
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  const keys = Object.keys(body)
  return keys.length === 2 &&
    body.status === 'todo' &&
    Number.isSafeInteger(body.expectedStatusVersion) &&
    body.expectedStatusVersion >= 0
}

/**
 * Guardrail for sending a Muse Mail wake doorbell while the VM is asleep.
 * Enforces per-worker cooldown, daily cap, and per-issue retry cap.
 */
export function shouldRingDoorbell(state, worker, decision, now = Date.now(), options = {}) {
  const cooldownMs = options.cooldownMs ?? DEFAULT_DOORBELL_COOLDOWN_MS
  const maxPerDay = options.maxPerDay ?? DEFAULT_DOORBELL_MAX_PER_DAY
  const maxAttemptsPerIssue = options.maxAttemptsPerIssue ?? DEFAULT_DOORBELL_MAX_ATTEMPTS_PER_ISSUE
  if (!worker?.doorbellEmail || !MUSE_MAIL_RE.test(worker.doorbellEmail)) {
    return { action: 'skip', reason: 'doorbell-not-configured' }
  }
  if (!decision || decision.action !== 'promote' || !decision.issueId) {
    return { action: 'skip', reason: decision?.reason || 'no-promotable-backlog' }
  }
  const prev = state?.[worker.name] || {}
  if (prev.lastSentAt && now - prev.lastSentAt < cooldownMs) {
    return { action: 'skip', reason: 'doorbell-cooldown' }
  }
  const day = new Date(now).toISOString().slice(0, 10)
  const dailyCount = prev.day === day ? (prev.dailyCount || 0) : 0
  if (dailyCount >= maxPerDay) {
    return { action: 'skip', reason: 'doorbell-daily-limit' }
  }
  const issueAttempts = prev.lastIssueId === decision.issueId ? (prev.issueAttempts || 0) : 0
  if (issueAttempts >= maxAttemptsPerIssue) {
    return { action: 'skip', reason: 'doorbell-issue-limit' }
  }
  return {
    action: 'ring',
    to: worker.doorbellEmail,
    issueId: decision.issueId,
    identifier: decision.identifier ?? null,
  }
}
