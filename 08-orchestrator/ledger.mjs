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
  SOURCE_TRUST_LEVELS,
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
    const counts = {
      total: state.tasks.length, queued: 0, dispatched: 0, in_progress: 0,
      waiting_input: 0, blocked: 0, done: 0, failed: 0, cancelled: 0,
    };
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
      attention: this.getAttentionInbox(state),
    };
  }

  // Unified Attention / Decision Inbox + Grouped Provider Limits (inspired by Paperclip attention.ts)
  getAttentionInbox(preloadedState = null) {
    const state = preloadedState || this.load();
    const questions = [];
    const stopConfirmations = [];
    const limitGroups = new Map();

    for (const task of state.tasks) {
      if (task.status === 'done' || task.status === 'cancelled') continue;
      const cur = task.attempts.find(a => a.attemptId === task.currentAttemptId);
      if (!cur) continue;
      if (task.status === 'waiting_input' && task.pendingQuestion) {
        questions.push({
          kind: 'question',
          taskId: task.taskId,
          attemptId: cur.attemptId,
          worker: cur.worker,
          title: task.title,
          requestId: task.pendingQuestion.requestId,
          question: task.pendingQuestion.question,
          options: task.pendingQuestion.options || [],
          askedAt: task.pendingQuestion.askedAt,
        });
      }
      if (cur.stopState === 'stop_requested' || cur.stopState === 'stop_unknown') {
        stopConfirmations.push({
          kind: 'stop_confirmation',
          taskId: task.taskId,
          attemptId: cur.attemptId,
          worker: cur.worker,
          title: task.title,
          stopState: cur.stopState,
          stopReason: cur.stopReason || null,
          updatedAt: cur.updatedAt,
        });
      }
      const w = state.workers[cur.worker];
      if (w?.providerQuota?.status === 'exhausted') {
        if (!limitGroups.has(cur.worker)) {
          limitGroups.set(cur.worker, {
            kind: 'provider_limit',
            worker: cur.worker,
            label: w.label,
            reason: w.providerQuota.reason || 'provider-quota-exhausted',
            updatedAt: w.providerQuota.updatedAt,
            affectedTaskIds: [],
          });
        }
        limitGroups.get(cur.worker).affectedTaskIds.push(task.taskId);
      }
    }

    // Also include exhausted workers even when 0 active tasks so operator knows before submitting
    for (const [id, w] of Object.entries(state.workers)) {
      if (w.providerQuota?.status === 'exhausted' && !limitGroups.has(id)) {
        limitGroups.set(id, {
          kind: 'provider_limit',
          worker: id,
          label: w.label,
          reason: w.providerQuota.reason || 'provider-quota-exhausted',
          updatedAt: w.providerQuota.updatedAt,
          affectedTaskIds: [],
        });
      }
    }

    const providerLimits = [...limitGroups.values()].map(g => ({
      ...g,
      affectedCount: g.affectedTaskIds.length,
    }));

    return {
      totalItems: questions.length + stopConfirmations.length + providerLimits.length,
      questions,
      stopConfirmations,
      providerLimits,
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
    const sourceTrust = input.sourceTrust || 'owner';
    if (!SOURCE_TRUST_LEVELS.includes(sourceTrust)) {
      throw new PolicyError('invalid-source-trust', `Invalid sourceTrust: ${sourceTrust}`);
    }

    const state = this.load();
    const parentTaskId = input.parentTaskId ? String(input.parentTaskId).trim() : null;
    if (parentTaskId && !state.tasks.some(t => t.taskId === parentTaskId)) {
      throw new PolicyError('parent-task-not-found', `Parent task not found: ${parentTaskId}`);
    }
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
      parentTaskId,
      routineId: input.routineId ? String(input.routineId).trim().slice(0, 80) : null,
      idempotencyKey,
      title: title.slice(0, 160),
      prompt,
      project: input.project ? String(input.project).trim().slice(0, 80) : null,
      projectPath: input.projectPath ? String(input.projectPath).trim().slice(0, 260) : null,
      kind: decision.kind,
      priority,
      sourceTrust,
      requiresPersonalContext: Boolean(input.requiresPersonalContext || decision.kind === 'personal'),
      status: 'queued',
      currentAttemptId: attemptId,
      pendingQuestion: null,
      answeredQuestions: [],
      revisions: [],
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
      if (attempt.status === 'done') { task.status = 'done'; task.pendingQuestion = null; }
      else if (attempt.status === 'waiting_input') task.status = 'waiting_input';
      else if (attempt.status === 'in_progress') task.status = 'in_progress';
      else if (attempt.status === 'dispatched') task.status = 'dispatched';
      else if (attempt.status === 'queued') task.status = 'queued';
      else if (attempt.status === 'cancelled') { task.status = 'cancelled'; task.pendingQuestion = null; }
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
    attempt.stopNonce = attempt.stopNonce || randomUUID();
    attempt.updatedAt = nowIso(nowMs);
    if (task.currentAttemptId === attemptId) task.updatedAt = nowIso(nowMs);
    this.save(state);
    this.appendEvent('stop-requested', { taskId, attemptId, stopNonce: attempt.stopNonce, reason: attempt.stopReason }, nowMs);
    return { task, attempt };
  }

  // Structured ask/resume on the same task & attempt (Paperclip structured question heritage)
  askQuestion(taskId, attemptId, { requestId, question, options = [] } = {}, nowMs = Date.now()) {
    const cleanReqId = String(requestId || '').trim();
    const cleanQuestion = String(question || '').trim();
    if (!cleanReqId || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,120}$/.test(cleanReqId)) {
      throw new PolicyError('invalid-request-id', 'Valid requestId is required');
    }
    if (!cleanQuestion) throw new PolicyError('question-required', 'Question text is required');
    const cleanOptions = Array.isArray(options) ? options.map(o => String(o).trim()).filter(Boolean).slice(0, 8) : [];

    const state = this.load();
    const task = state.tasks.find(t => t.taskId === taskId);
    if (!task) throw new PolicyError('task-not-found', `Task not found: ${taskId}`);
    if (task.currentAttemptId !== attemptId) {
      throw new PolicyError('stale-attempt', 'Cannot ask question from a non-current attempt');
    }
    const attempt = task.attempts.find(a => a.attemptId === attemptId);
    if (!attempt || attempt.status === 'done' || attempt.status === 'cancelled') {
      throw new PolicyError('attempt-not-active', 'Attempt is not active');
    }
    const ts = nowIso(nowMs);
    task.pendingQuestion = {
      requestId: cleanReqId,
      attemptId,
      question: cleanQuestion.slice(0, 2000),
      options: cleanOptions,
      askedAt: ts,
    };
    task.status = 'waiting_input';
    attempt.status = 'waiting_input';
    attempt.updatedAt = ts;
    task.updatedAt = ts;
    this.save(state);
    this.appendEvent('question-asked', { taskId, attemptId, requestId: cleanReqId }, nowMs);
    return { task, attempt, question: task.pendingQuestion };
  }

  answerQuestion(taskId, requestId, answer, nowMs = Date.now()) {
    const cleanAnswer = String(answer || '').trim();
    if (!cleanAnswer) throw new PolicyError('answer-required', 'Answer text is required');
    const state = this.load();
    const task = state.tasks.find(t => t.taskId === taskId);
    if (!task) throw new PolicyError('task-not-found', `Task not found: ${taskId}`);
    if (!task.pendingQuestion || task.pendingQuestion.requestId !== requestId) {
      throw new PolicyError('question-not-found', `Pending question not found: ${requestId}`);
    }
    const attempt = task.attempts.find(a => a.attemptId === task.currentAttemptId);
    const ts = nowIso(nowMs);
    const answered = {
      ...task.pendingQuestion,
      answer: cleanAnswer.slice(0, 4000),
      answeredAt: ts,
      consumedAt: null,
    };
    task.answeredQuestions = Array.isArray(task.answeredQuestions) ? task.answeredQuestions : [];
    task.answeredQuestions.push(answered);
    task.pendingQuestion = null;
    task.status = 'in_progress';
    if (attempt) {
      attempt.status = 'in_progress';
      attempt.updatedAt = ts;
    }
    task.updatedAt = ts;
    this.save(state);
    this.appendEvent('question-answered', { taskId, attemptId: task.currentAttemptId, requestId }, nowMs);
    return { task, attempt, answered };
  }

  // Freeze entire parent + descendant task tree (inspired by Paperclip issueTreeHolds)
  freezeTaskTree(rootTaskId, reason = 'operator-tree-freeze', nowMs = Date.now()) {
    const cleanReason = String(reason || 'operator-tree-freeze').slice(0, 200);
    const state = this.load();
    const root = state.tasks.find(t => t.taskId === rootTaskId);
    if (!root) throw new PolicyError('task-not-found', `Task not found: ${rootTaskId}`);

    const collected = new Set([rootTaskId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const t of state.tasks) {
        if (t.parentTaskId && collected.has(t.parentTaskId) && !collected.has(t.taskId)) {
          collected.add(t.taskId);
          grew = true;
        }
      }
    }

    const ts = nowIso(nowMs);
    const frozen = [];
    const affectedWorkers = new Set();
    for (const t of state.tasks) {
      if (!collected.has(t.taskId)) continue;
      if (t.status === 'done' || t.status === 'cancelled') continue;
      const cur = t.attempts.find(a => a.attemptId === t.currentAttemptId);
      if (!cur || cur.status === 'done' || cur.status === 'cancelled') continue;
      cur.stopState = 'stop_requested';
      cur.stopReason = cleanReason;
      cur.stopNonce = cur.stopNonce || randomUUID();
      cur.updatedAt = ts;
      t.updatedAt = ts;
      affectedWorkers.add(cur.worker);
      frozen.push({ taskId: t.taskId, attemptId: cur.attemptId, worker: cur.worker, stopNonce: cur.stopNonce });
    }
    this.save(state);
    this.appendEvent('task-tree-frozen', {
      rootTaskId,
      reason: cleanReason,
      frozenCount: frozen.length,
      affectedWorkers: [...affectedWorkers],
    }, nowMs);
    return { rootTaskId, frozen, affectedWorkers: [...affectedWorkers] };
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

  // Request Revision on a completed / blocked / failed deliverable without overwriting previous attempt history.
  requestRevision(taskId, { feedback, target = null, t3Allowed = true, nowMs = Date.now() } = {}) {
    const cleanFeedback = String(feedback || '').trim();
    if (!cleanFeedback) {
      throw new PolicyError('revision-feedback-required', 'Revision feedback is required');
    }
    const state = this.load();
    if (state.paused.active) {
      throw new PolicyError('revision-refused', 'Global pause is active', { reasons: ['global-paused'] });
    }
    const task = state.tasks.find(t => t.taskId === taskId);
    if (!task) throw new PolicyError('task-not-found', `Task not found: ${taskId}`);
    const currentAttempt = task.attempts.find(a => a.attemptId === task.currentAttemptId) || null;
    if (!currentAttempt) {
      throw new PolicyError('attempt-not-found', `Current attempt not found for task: ${taskId}`);
    }
    const revisableStatuses = ['done', 'failed', 'timed_out', 'stopped'];
    if (!revisableStatuses.includes(currentAttempt.status)) {
      throw new PolicyError(
        'revision-refused',
        `Cannot request revision while attempt is ${currentAttempt.status}`,
        { reasons: ['attempt-still-active'] },
      );
    }

    const targetWorkerId = target ? String(target).trim() : currentAttempt.worker;
    if (!WORKERS.includes(targetWorkerId)) {
      throw new PolicyError('unknown-worker', `Unknown target worker: ${targetWorkerId}`);
    }
    const targetWorker = state.workers[targetWorkerId];
    const reasons = [];
    if (!targetWorker?.enabled) reasons.push('target-disabled');
    if (targetWorker?.revoked) reasons.push('target-revoked');
    if (!targetWorker?.grantActive) reasons.push('target-grant-inactive');
    if (task.requiresPersonalContext && !targetWorker?.allowsPersonalContext) {
      reasons.push('personal-context-isolation-violation');
    }
    if (targetWorker?.providerQuota?.status === 'exhausted') reasons.push('target-provider-quota-exhausted');
    const dailyUsed = countWorkerTasksToday(state.tasks, targetWorkerId, nowMs);
    if (targetWorker?.selfBudget?.dailyTaskCap > 0 && dailyUsed >= targetWorker.selfBudget.dailyTaskCap) {
      reasons.push('target-daily-budget-exhausted');
    }
    if (targetWorkerId === 't3') {
      if (!t3Allowed) reasons.push('t3-not-allowed');
      if (countActiveAttempts(state.tasks, 't3') >= 1) reasons.push('t3-concurrency-limit');
    }
    if (reasons.length) {
      this.appendEvent('revision-refused', { taskId, targetWorker: targetWorkerId, reasons }, nowMs);
      throw new PolicyError('revision-refused', `Revision refused: ${reasons.join(', ')}`, { reasons });
    }

    const nextSeq = task.attempts.length + 1;
    const nextAttemptId = `${task.taskId}#a${nextSeq}`;
    const ts = nowIso(nowMs);
    task.revisions = Array.isArray(task.revisions) ? task.revisions : [];
    const revisionNo = task.revisions.length + 1;
    const revisionRecord = {
      revisionNo,
      fromAttemptId: currentAttempt.attemptId,
      toAttemptId: nextAttemptId,
      feedback: cleanFeedback.slice(0, 4000),
      previousSummary: currentAttempt.summary ? String(currentAttempt.summary).slice(0, 2000) : null,
      requestedAt: ts,
    };
    const nextAttempt = {
      attemptId: nextAttemptId,
      sequence: nextSeq,
      worker: targetWorkerId,
      channel: targetWorker.channel,
      status: 'queued',
      stopState: 'none',
      uncertainExternalAction: false,
      progressShareable: true,
      routeReason: 'operator-revision',
      revisionNo,
      revisionFromAttemptId: currentAttempt.attemptId,
      revisionFeedback: revisionRecord.feedback,
      externalRef: null,
      summary: null,
      error: null,
      createdAt: ts,
      updatedAt: ts,
    };
    task.revisions.push(revisionRecord);
    task.attempts.push(nextAttempt);
    task.currentAttemptId = nextAttemptId;
    task.pendingQuestion = null;
    task.status = 'queued';
    task.updatedAt = ts;
    this.save(state);
    this.appendEvent('revision-requested', {
      taskId,
      revisionNo,
      fromAttemptId: currentAttempt.attemptId,
      toAttemptId: nextAttemptId,
      targetWorker: targetWorkerId,
    }, nowMs);
    return { task, attempt: nextAttempt, revision: revisionRecord, previousAttempt: currentAttempt };
  }
}
