// Unified durable task ledger & append-only audit trail.
// Preserves strict taskId / attemptId isolation: stale attempt updates never overwrite current attempt.

import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ATTEMPT_STATUSES,
  DEFAULT_WORKER_PROFILES,
  PRIORITIES,
  PolicyError,
  QUOTA_STATES,
  WORKERS,
  countActiveAttempts,
  countWorkerTasksToday,
  decideRoute,
  evaluateHandoff,
  normalizeWorkerProfile,
} from './policy.mjs';

const SCHEMA_VERSION = 1;

function nowIso(nowMs = Date.now()) {
  return new Date(nowMs).toISOString();
}

function defaultState() {
  const workers = {};
  for (const id of WORKERS) workers[id] = normalizeWorkerProfile(id);
  return {
    schemaVersion: SCHEMA_VERSION,
    paused: { active: false, reason: null, updatedAt: null },
    workers,
    tasks: [],
  };
}

function atomicWriteJson(filePath, value) {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, filePath);
}

export class OrchestratorLedger {
  constructor(dataDir) {
    if (!dataDir || typeof dataDir !== 'string') {
      throw new PolicyError('invalid-data-dir', 'Orchestrator dataDir is required');
    }
    this.dataDir = dataDir;
    this.ledgerPath = join(dataDir, 'ledger.json');
    this.eventsPath = join(dataDir, 'events.jsonl');
    this.memoryConfigPath = join(dataDir, 'memory-sources.json');
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  }

  load() {
    if (!existsSync(this.ledgerPath)) {
      const init = defaultState();
      atomicWriteJson(this.ledgerPath, init);
      return init;
    }
    const raw = JSON.parse(readFileSync(this.ledgerPath, 'utf8'));
    const workers = {};
    for (const id of WORKERS) {
      workers[id] = normalizeWorkerProfile(id, raw.workers?.[id] || DEFAULT_WORKER_PROFILES[id]);
    }
    return {
      schemaVersion: SCHEMA_VERSION,
      paused: {
        active: Boolean(raw.paused?.active),
        reason: raw.paused?.reason ?? null,
        updatedAt: raw.paused?.updatedAt ?? null,
      },
      workers,
      tasks: Array.isArray(raw.tasks) ? raw.tasks : [],
    };
  }

  save(state) {
    atomicWriteJson(this.ledgerPath, state);
  }

  appendEvent(type, payload = {}, nowMs = Date.now()) {
    const entry = { at: nowIso(nowMs), type, ...payload };
    appendFileSync(this.eventsPath, JSON.stringify(entry) + '\n', { encoding: 'utf8', mode: 0o600 });
    return entry;
  }

  readEvents(limit = 50) {
    if (!existsSync(this.eventsPath)) return [];
    const lines = readFileSync(this.eventsPath, 'utf8').trim().split(/\r?\n/).filter(Boolean);
    const slice = lines.slice(-Math.max(1, Math.min(limit, 500)));
    return slice.map(line => {
      try { return JSON.parse(line); } catch { return { raw: line }; }
    });
  }

  getSummary(nowMs = Date.now()) {
    const state = this.load();
    const workers = {};
    for (const id of WORKERS) {
      const w = state.workers[id];
      workers[id] = {
        ...w,
        dailyUsed: countWorkerTasksToday(state.tasks, id, nowMs),
        activeAttempts: countActiveAttempts(state.tasks, id),
      };
    }
    const counts = { total: state.tasks.length, queued: 0, dispatched: 0, in_progress: 0, blocked: 0, done: 0, failed: 0, cancelled: 0 };
    let pendingStopConfirm = 0;
    for (const t of state.tasks) {
      if (counts[t.status] !== undefined) counts[t.status]++;
      const cur = t.attempts.find(a => a.attemptId === t.currentAttemptId);
      if (cur && cur.stopState === 'stop_requested') pendingStopConfirm++;
    }
    return {
      schemaVersion: state.schemaVersion,
      paused: state.paused,
      workers,
      counts,
      pendingStopConfirm,
    };
  }

  pause(reason = 'operator-paused', nowMs = Date.now()) {
    const cleanReason = String(reason || 'operator-paused').trim().slice(0, 120);
    const state = this.load();
    state.paused = { active: true, reason: cleanReason, updatedAt: nowIso(nowMs) };
    this.save(state);
    this.appendEvent('global-paused', { reason: cleanReason }, nowMs);
    return state.paused;
  }

  resume(nowMs = Date.now()) {
    const state = this.load();
    state.paused = { active: false, reason: null, updatedAt: nowIso(nowMs) };
    this.save(state);
    this.appendEvent('global-resumed', {}, nowMs);
    return state.paused;
  }

  setWorkerQuota(workerId, quotaStatus, { reason = null, enabled, grantActive, revoked, dailyTaskCap } = {}, nowMs = Date.now()) {
    if (!WORKERS.includes(workerId)) throw new PolicyError('unknown-worker', `Unknown worker: ${workerId}`);
    if (quotaStatus !== undefined && !QUOTA_STATES.includes(quotaStatus)) {
      throw new PolicyError('invalid-quota-state', `Invalid quota status: ${quotaStatus}`);
    }
    const state = this.load();
    const w = state.workers[workerId];
    if (quotaStatus !== undefined) {
      w.providerQuota = {
        status: quotaStatus,
        updatedAt: nowIso(nowMs),
        reason: reason ? String(reason).slice(0, 160) : null,
        estimatedRemainingPct: null,
      };
    }
    if (typeof enabled === 'boolean') w.enabled = enabled;
    if (typeof grantActive === 'boolean') w.grantActive = grantActive;
    if (typeof revoked === 'boolean') w.revoked = revoked;
    if (Number.isInteger(dailyTaskCap) && dailyTaskCap >= 0) w.selfBudget.dailyTaskCap = dailyTaskCap;
    this.save(state);
    this.appendEvent('worker-updated', {
      worker: workerId,
      quotaStatus: w.providerQuota.status,
      enabled: w.enabled,
      grantActive: w.grantActive,
      revoked: w.revoked,
      dailyTaskCap: w.selfBudget.dailyTaskCap,
      reason: w.providerQuota.reason,
    }, nowMs);
    return w;
  }

  submitTask(input = {}, { contextSlice = null, nowMs = Date.now() } = {}) {
    const title = String(input.title || '').trim();
    const prompt = String(input.prompt || '').trim();
    if (!title) throw new PolicyError('title-required', 'Task title is required');
    if (!prompt) throw new PolicyError('prompt-required', 'Task prompt is required');
    const priority = input.priority || 'medium';
    if (!PRIORITIES.includes(priority)) {
      throw new PolicyError('invalid-priority', `Invalid priority: ${priority}`);
    }

    const state = this.load();
    const idempotencyKey = input.idempotencyKey ? String(input.idempotencyKey).trim().slice(0, 120) : null;
    if (idempotencyKey) {
      const existing = state.tasks.find(t => t.idempotencyKey === idempotencyKey);
      if (existing) {
        return { task: existing, attempt: existing.attempts.find(a => a.attemptId === existing.currentAttemptId) || null, deduplicated: true };
      }
    }

    const decision = decideRoute(input, state, nowMs);
    if (!decision.allowed) {
      this.appendEvent('submit-refused', {
        title: title.slice(0, 80),
        target: decision.target,
        reasons: decision.blockedReasons,
      }, nowMs);
      throw new PolicyError('route-refused', `Route refused: ${decision.blockedReasons.join(', ')}`, decision);
    }

    const taskId = `om-${nowMs.toString(36)}-${randomUUID().slice(0, 8)}`;
    const attemptId = `${taskId}#a1`;
    const createdAt = nowIso(nowMs);
    const attempt = {
      attemptId,
      sequence: 1,
      worker: decision.target,
      channel: decision.channel,
      status: 'queued',
      stopState: 'none',
      uncertainExternalAction: false,
      progressShareable: true,
      routeReason: decision.routeReason,
      fallbackFrom: decision.fallbackFrom,
      externalRef: null,
      summary: null,
      error: null,
      createdAt,
      updatedAt: createdAt,
    };
    const task = {
      taskId,
      idempotencyKey,
      title: title.slice(0, 160),
      prompt,
      project: input.project ? String(input.project).trim().slice(0, 80) : null,
      projectPath: input.projectPath ? String(input.projectPath).trim().slice(0, 260) : null,
      kind: decision.kind,
      priority,
      requiresPersonalContext: Boolean(input.requiresPersonalContext || decision.kind === 'personal'),
      status: 'queued',
      currentAttemptId: attemptId,
      contextSlice,
      attempts: [attempt],
      createdAt,
      updatedAt: createdAt,
    };
    state.tasks.push(task);
    this.save(state);
    this.appendEvent('task-submitted', {
      taskId,
      attemptId,
      worker: decision.target,
      kind: decision.kind,
      routeReason: decision.routeReason,
      fallbackFrom: decision.fallbackFrom,
      sliceCount: contextSlice?.sliceCount ?? 0,
    }, nowMs);
    return { task, attempt, decision, deduplicated: false };
  }

  getTask(taskId) {
    const state = this.load();
    return state.tasks.find(t => t.taskId === taskId) || null;
  }

  listTasks({ status = null, worker = null } = {}) {
    const state = this.load();
    return state.tasks.filter(t => {
      if (status && t.status !== status) return false;
      if (worker) {
        const cur = t.attempts.find(a => a.attemptId === t.currentAttemptId);
        if (!cur || cur.worker !== worker) return false;
      }
      return true;
    }).slice().reverse();
  }

  // Strict attempt isolation: stale reports update only their original attempt record, never current task state.
  recordAttemptUpdate(taskId, attemptId, patch = {}, nowMs = Date.now()) {
    const state = this.load();
    const task = state.tasks.find(t => t.taskId === taskId);
    if (!task) throw new PolicyError('task-not-found', `Task not found: ${taskId}`);
    const attempt = task.attempts.find(a => a.attemptId === attemptId);
    if (!attempt) throw new PolicyError('attempt-not-found', `Attempt not found: ${attemptId}`);

    if (patch.status !== undefined) {
      if (!ATTEMPT_STATUSES.includes(patch.status)) {
        throw new PolicyError('invalid-attempt-status', `Invalid attempt status: ${patch.status}`);
      }
      attempt.status = patch.status;
    }
    if (patch.externalRef !== undefined) attempt.externalRef = patch.externalRef;
    if (patch.summary !== undefined) attempt.summary = patch.summary ? String(patch.summary).slice(0, 4000) : null;
    if (patch.error !== undefined) attempt.error = patch.error ? String(patch.error).slice(0, 1000) : null;
    if (typeof patch.uncertainExternalAction === 'boolean') {
      attempt.uncertainExternalAction = patch.uncertainExternalAction;
    }
    if (typeof patch.progressShareable === 'boolean') {
      attempt.progressShareable = patch.progressShareable;
    }
    attempt.updatedAt = nowIso(nowMs);

    const isCurrent = task.currentAttemptId === attemptId;
    if (isCurrent) {
      if (attempt.status === 'done') task.status = 'done';
      else if (attempt.status === 'in_progress') task.status = 'in_progress';
      else if (attempt.status === 'dispatched') task.status = 'dispatched';
      else if (attempt.status === 'queued') task.status = 'queued';
      else if (attempt.status === 'cancelled') task.status = 'cancelled';
      else if (['failed', 'timed_out', 'stopped'].includes(attempt.status)) task.status = 'blocked';
      task.updatedAt = nowIso(nowMs);
    }

    this.save(state);
    this.appendEvent(isCurrent ? 'attempt-updated' : 'stale-attempt-updated', {
      taskId,
      attemptId,
      isCurrent,
      status: attempt.status,
      taskStatus: task.status,
    }, nowMs);
    return { task, attempt, stale: !isCurrent };
  }

  requestStop(taskId, attemptId, reason = 'operator-stop-request', nowMs = Date.now()) {
    const state = this.load();
    const task = state.tasks.find(t => t.taskId === taskId);
    if (!task) throw new PolicyError('task-not-found', `Task not found: ${taskId}`);
    const attempt = task.attempts.find(a => a.attemptId === attemptId);
    if (!attempt) throw new PolicyError('attempt-not-found', `Attempt not found: ${attemptId}`);
    if (attempt.status === 'done') {
      throw new PolicyError('attempt-already-done', 'Cannot stop an already completed attempt');
    }
    attempt.stopState = 'stop_requested';
    attempt.stopReason = String(reason || 'operator-stop-request').slice(0, 200);
    attempt.updatedAt = nowIso(nowMs);
    if (task.currentAttemptId === attemptId) task.updatedAt = nowIso(nowMs);
    this.save(state);
    this.appendEvent('stop-requested', { taskId, attemptId, reason: attempt.stopReason }, nowMs);
    return { task, attempt };
  }

  confirmStop(taskId, attemptId, {
    confirmed = true,
    uncertainExternalAction = false,
    progressShareable = true,
    note = null,
  } = {}, nowMs = Date.now()) {
    const state = this.load();
    const task = state.tasks.find(t => t.taskId === taskId);
    if (!task) throw new PolicyError('task-not-found', `Task not found: ${taskId}`);
    const attempt = task.attempts.find(a => a.attemptId === attemptId);
    if (!attempt) throw new PolicyError('attempt-not-found', `Attempt not found: ${attemptId}`);

    attempt.stopState = confirmed ? 'stop_confirmed' : 'stop_unknown';
    attempt.uncertainExternalAction = Boolean(uncertainExternalAction);
    attempt.progressShareable = Boolean(progressShareable);
    if (confirmed && !['done', 'failed', 'timed_out', 'cancelled'].includes(attempt.status)) {
      attempt.status = 'stopped';
    }
    if (note) attempt.stopNote = String(note).slice(0, 300);
    attempt.updatedAt = nowIso(nowMs);
    if (task.currentAttemptId === attemptId && confirmed) {
      task.status = 'blocked';
      task.updatedAt = nowIso(nowMs);
    }
    this.save(state);
    this.appendEvent('stop-resolved', {
      taskId,
      attemptId,
      stopState: attempt.stopState,
      uncertainExternalAction: attempt.uncertainExternalAction,
      progressShareable: attempt.progressShareable,
    }, nowMs);
    return { task, attempt };
  }

  handoffTask(taskId, targetWorkerId, { reason = 'operator-handoff', t3Allowed = true, nowMs = Date.now() } = {}) {
    if (!WORKERS.includes(targetWorkerId)) {
      throw new PolicyError('unknown-worker', `Unknown target worker: ${targetWorkerId}`);
    }
    const state = this.load();
    const task = state.tasks.find(t => t.taskId === taskId);
    if (!task) throw new PolicyError('task-not-found', `Task not found: ${taskId}`);
    const currentAttempt = task.attempts.find(a => a.attemptId === task.currentAttemptId) || null;
    const targetWorker = state.workers[targetWorkerId];

    const check = evaluateHandoff({
      task,
      currentAttempt,
      targetWorker,
      globalPaused: state.paused.active,
      dailyUsed: countWorkerTasksToday(state.tasks, targetWorkerId, nowMs),
      t3Allowed,
      activeT3Attempts: targetWorkerId === 't3' ? countActiveAttempts(state.tasks, 't3') : 0,
    });

    if (!check.allowed) {
      this.appendEvent('handoff-refused', {
        taskId,
        fromAttemptId: currentAttempt?.attemptId ?? null,
        targetWorker: targetWorkerId,
        reasons: check.reasons,
      }, nowMs);
      throw new PolicyError('handoff-refused', `Handoff refused: ${check.reasons.join(', ')}`, check);
    }

    // If previous attempt was still queued (never started), mark it cancelled so it cannot race
    if (currentAttempt && currentAttempt.status === 'queued') {
      currentAttempt.status = 'cancelled';
      currentAttempt.stopState = 'stop_confirmed';
      currentAttempt.updatedAt = nowIso(nowMs);
    }

    const nextSeq = task.attempts.length + 1;
    const nextAttemptId = `${task.taskId}#a${nextSeq}`;
    const ts = nowIso(nowMs);
    const nextAttempt = {
      attemptId: nextAttemptId,
      sequence: nextSeq,
      worker: targetWorkerId,
      channel: targetWorker.channel,
      status: 'queued',
      stopState: 'none',
      uncertainExternalAction: false,
      progressShareable: true,
      routeReason: `handoff-from-${currentAttempt?.worker || 'unknown'}`,
      handoffReason: String(reason || 'operator-handoff').slice(0, 200),
      handoffFromAttemptId: currentAttempt?.attemptId ?? null,
      externalRef: null,
      summary: null,
      error: null,
      createdAt: ts,
      updatedAt: ts,
    };
    task.attempts.push(nextAttempt);
    task.currentAttemptId = nextAttemptId;
    task.status = 'queued';
    task.updatedAt = ts;
    this.save(state);
    this.appendEvent('handoff-approved', {
      taskId,
      fromAttemptId: currentAttempt?.attemptId ?? null,
      toAttemptId: nextAttemptId,
      targetWorker: targetWorkerId,
      reason: nextAttempt.handoffReason,
    }, nowMs);
    return { task, attempt: nextAttempt, previousAttempt: currentAttempt };
  }
}
