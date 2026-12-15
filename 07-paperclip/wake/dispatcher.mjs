import { appendFileSync, closeSync, existsSync, fstatSync, lstatSync, openSync, readSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { POLL, requireThat } from '../trial/policy.mjs'
import { observeWake, selectNextIssue, shouldRingDoorbell } from './policy.mjs'

export const bindingPath = w => '/api/companies/' + w.companyId + '/agents/' + w.agentId + '/muse-binding'
export const issuesPath = w => '/api/companies/' + w.companyId + '/issues?' + new URLSearchParams({
  assigneeAgentId: w.agentId,
  status: 'backlog,todo,in_progress',
  limit: '50',
  sortField: 'created',
  sortDir: 'asc',
})

/**
 * Incremental traffic.jsonl reader resilient to file rotation/truncation for long-running wake watch.
 * Optionally tails the last `initialWindowBytes` on startup so recent signals are visible immediately
 * without scanning megabytes of old history.
 */
export function tailJournal(file, { startAtEnd = false, initialWindowBytes = 65_536, minTimestamp = 0 } = {}) {
  let offset = 0
  let identity = null
  let carry = ''
  let initialized = false
  return () => {
    if (!existsSync(file)) return []
    const stat = lstatSync(file)
    requireThat(stat.isFile(), 'missing-traffic')
    const fd = openSync(file, 'r')
    try {
      const { dev, ino, size } = fstatSync(fd)
      const currentId = dev + ':' + ino
      let rotated = false
      if (!initialized) {
        initialized = true
        identity = currentId
        if (startAtEnd && size > initialWindowBytes) {
          offset = size - initialWindowBytes
          rotated = true
        }
      } else if (identity !== currentId || size < offset) {
        identity = currentId
        offset = 0
        carry = ''
      }
      if (size === offset) return []
      const bytes = Buffer.alloc(Math.min(size - offset, 8 * 1024 * 1024))
      const n = readSync(fd, bytes, 0, bytes.length, offset)
      offset += n
      let chunk = carry + bytes.subarray(0, n).toString('utf8')
      if (rotated) {
        const nl = chunk.indexOf('\n')
        chunk = nl >= 0 ? chunk.slice(nl + 1) : ''
      }
      const lines = chunk.split('\n')
      carry = lines.pop() ?? ''
      if (carry.length > 1024) carry = ''
      const events = []
      for (const line of lines) {
        if (!line.trim()) continue
        try {
          const parsed = JSON.parse(line)
          if (Number.isSafeInteger(parsed?.at) && parsed.at >= minTimestamp) events.push(parsed)
        } catch {
          // Ignore malformed partial line on rotation boundary.
        }
      }
      return events
    } finally {
      closeSync(fd)
    }
  }
}

export async function dispatchWorker(api, worker, options = {}) {
  const { now = Date.now(), dryRun = false, requireBindingContact = false, contactTtlMs } = options
  const connection = await api.get(bindingPath(worker))
  const issues = await api.get(issuesPath(worker))
  const decision = selectNextIssue(connection, worker, issues, { now, requireBindingContact, contactTtlMs })
  if (decision.action !== 'promote' || dryRun) {
    return { worker: worker.name, ...decision, dryRun }
  }
  try {
    const updated = await api.patch('/api/issues/' + decision.issueId, {
      status: 'todo',
      expectedStatusVersion: decision.expectedStatusVersion,
    })
    return {
      worker: worker.name,
      action: 'promoted',
      issueId: decision.issueId,
      identifier: updated?.identifier ?? decision.identifier,
      previousStatusVersion: decision.expectedStatusVersion,
      newStatus: updated?.status ?? 'todo',
      remainingBacklog: Math.max(0, decision.backlogCount - 1),
    }
  } catch (error) {
    const status = error?.status
    if (status === 409) {
      return {
        worker: worker.name,
        action: 'skip',
        reason: 'cas-conflict',
        issueId: decision.issueId,
        identifier: decision.identifier,
      }
    }
    if (status === 402 || status === 429) {
      return {
        worker: worker.name,
        action: 'pause',
        reason: 'quota-or-limit',
        status,
        issueId: decision.issueId,
      }
    }
    throw error
  }
}

export function emitEvent(logFile, record, sink = line => console.log(line)) {
  const line = JSON.stringify({ at: Date.now(), ...record })
  if (logFile) appendFileSync(logFile, line + '\n', { mode: 0o600 })
  sink(line)
  return line
}

export async function watchWake({
  config,
  checkHealth,
  readTraffic,
  dispatch,
  probeBacklog = null,
  ringDoorbell = null,
  doorbellState = {},
  isPaused = () => false,
  onPause = () => {},
  emit = () => {},
  signal,
  now = () => Date.now(),
  sleep = delay,
  pollMs = POLL,
}) {
  const link = {}
  const lastDispatchedAt = new Map()
  const lastProbedAt = new Map()
  const multiWorker = config.workers.length > 1
  let heartbeatAt = 0
  const maybeRingDoorbell = async (w, ts) => {
    if (!w.doorbellEmail || !probeBacklog || !ringDoorbell) return
    const lastProbe = lastProbedAt.get(w.name) || 0
    if (ts - lastProbe < config.doorbellPollMs) return
    lastProbedAt.set(w.name, ts)
    try {
      const decision = await probeBacklog(w, {
        now: ts,
        online: false,
        requireBindingContact: false,
        contactTtlMs: config.contactTtlMs,
      })
      const bell = shouldRingDoorbell(doorbellState, w, decision, ts, {
        cooldownMs: config.doorbellCooldownMs,
        maxPerDay: config.doorbellMaxPerDay,
        maxAttemptsPerIssue: config.doorbellMaxAttemptsPerIssue,
      })
      if (bell.action === 'ring') {
        await ringDoorbell(w, bell, ts)
        emit({
          worker: w.name,
          action: 'doorbell-sent',
          to: bell.to,
          issueId: bell.issueId,
          identifier: bell.identifier,
        })
      }
    } catch (error) {
      emit({ worker: w.name, action: 'doorbell-error', message: error?.message || 'doorbell-failed' })
    }
  }
  while (!signal?.aborted) {
    const ts = now()
    let healthy = false
    let events = []
    try {
      healthy = await checkHealth()
      events = readTraffic(ts)
    } catch (error) {
      emit({ alert: 'monitor-error', message: error?.message || 'read-failed' })
      await sleep(pollMs, undefined, { signal }).catch(() => {})
      continue
    }
    const alerts = observeWake(link, ts, healthy, events, {
      signalTtlMs: config.signalTtlMs,
      sleepGapMs: config.sleepGapMs,
    })
    for (const alert of alerts) {
      if (alert === 'quota-or-limit') onPause('quota-or-limit')
      emit({
        alert,
        local: healthy,
        online: link.online,
        wakeCount: link.wakeCount || 0,
        lastSleepMs: link.lastSleepMs ?? null,
      })
    }
    const paused = isPaused()
    const wokeNow = alerts.includes('woke') || alerts.includes('online')
    if (link.online && !paused) {
      for (const w of config.workers) {
        const lastAt = lastDispatchedAt.get(w.name) || 0
        if (!wokeNow && ts - lastAt < config.cooldownMs) continue
        try {
          const result = await dispatch(w, {
            now: ts,
            online: link.online,
            requireBindingContact: multiWorker,
            contactTtlMs: config.contactTtlMs,
          })
          lastDispatchedAt.set(w.name, ts)
          if (result.action === 'pause') {
            onPause(result.reason || 'quota-or-limit')
            emit(result)
            break
          }
          if (result.action === 'promoted' || (wokeNow && result.reason !== 'backlog-empty')) {
            emit(result)
          }
          if (result.action === 'skip' && result.reason === 'worker-sleeping') {
            if (healthy) await maybeRingDoorbell(w, ts)
          } else {
            lastProbedAt.delete(w.name)
          }
        } catch (error) {
          lastDispatchedAt.set(w.name, ts)
          emit({ worker: w.name, action: 'error', message: error?.message || 'dispatch-failed' })
        }
      }
    } else if (healthy && !link.online && !paused && probeBacklog && ringDoorbell) {
      for (const w of config.workers) {
        await maybeRingDoorbell(w, ts)
      }
    }
    if (ts >= heartbeatAt) {
      emit({
        kind: 'heartbeat',
        local: healthy,
        online: link.online,
        paused,
        lastSignalAt: link.last ?? null,
        wakeCount: link.wakeCount || 0,
      })
      heartbeatAt = ts + 60_000
    }
    await sleep(pollMs, undefined, { signal }).catch(() => {})
  }
  return { wakeCount: link.wakeCount || 0, lastSignalAt: link.last ?? null }
}

export function wakePaths(dataRoot) {
  const root = join(dataRoot, 'wake')
  return {
    root,
    config: join(root, 'workers.json'),
    pause: join(root, 'pause.json'),
    events: join(root, 'events.jsonl'),
    doorbellEnv: join(root, 'doorbell.env'),
    doorbellState: join(root, 'doorbell-state.json'),
  }
}
