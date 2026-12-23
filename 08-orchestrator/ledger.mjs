// Unified durable task ledger & append-only audit trail.
// Preserves strict taskId / attemptId isolation, dynamic multi-member worker registry,
// privacy-by-default redaction for owner views, and mutual-lending guardrails.

import { OriginalStore, decodeOriginal } from './originals.mjs';
import { replaceFile } from './atomic.mjs';
import { emptyDesk, analyzeTrackedChanges } from './continuity.mjs';
import { randomUUID, createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ATTEMPT_STATUSES,
  DEFAULT_WORKER_PROFILES,
  OWNER_MEMBER_ID,
  PRIORITIES,
  PolicyError,
  QUOTA_STATES,
  SOURCE_TRUST_LEVELS,
  WORKERS,
  WORKER_ID_RE,
  countActiveAttempts,
  countGrantTasksToday,
  countWorkerTasksToday,
  decideRoute,
  evaluateHandoff,
  sharingAllowed,
  normalizeWorkerProfile,
} from './policy.mjs';

const SCHEMA_VERSION = 1;
const REDACTED_TEXT = '[受隱私隔離保護]';

function nowIso(nowMs = Date.now()) {
  return new Date(nowMs).toISOString();
}

function defaultState() {
  const workers = {};
  for (const id of WORKERS) workers[id] = normalizeWorkerProfile(id);
  return {
    schemaVersion: SCHEMA_VERSION,
    primaryWorkerId: 'omi',
    desk: emptyDesk(),
    paused: { active: false, reason: null, updatedAt: null },
    workers,
    tasks: [],
  };
}

function atomicWriteJson(filePath, value) {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  replaceFile(tmp, filePath);
}

// Privacy-by-default redaction: owner sees friend task metadata & resource usage,
// never content, unless an active auditable break-glass inspection unlocks that exact taskId.
export function redactTaskForOwner(task, { unlocked = false, inspection = null } = {}) {
  if (!task) return null;
  const ownerId = task.ownerMemberId || OWNER_MEMBER_ID;
  if (ownerId === OWNER_MEMBER_ID || unlocked) {
    return {
      ...task,
      ownerMemberId: ownerId,
      redacted: false,
      ...(unlocked && inspection ? {
        breakGlassUnlocked: true,
        breakGlassInspectionId: inspection.inspectionId,
        breakGlassMode: inspection.mode,
        breakGlassExpiresAt: inspection.expiresAt,
      } : {}),
    };
  }
  return {
    taskId: task.taskId,
    parentTaskId: task.parentTaskId || null,
    routineId: task.routineId || null,
    ownerMemberId: ownerId,
    executorMemberId: task.executorMemberId || OWNER_MEMBER_ID,
    grantId: task.grantId || null,
    delegationDepth: task.delegationDepth || 0,
    initiatedByWorkerId: task.initiatedByWorkerId || null,
    title: REDACTED_TEXT,
    prompt: REDACTED_TEXT,
    project: null,
    projectPath: null,
    kind: task.kind,
    priority: task.priority,
    sourceTrust: task.sourceTrust || 'member',
    requiresPersonalContext: false,
    status: task.status,
    currentAttemptId: task.currentAttemptId,
    pendingQuestion: task.pendingQuestion ? {
      requestId: task.pendingQuestion.requestId,
      attemptId: task.pendingQuestion.attemptId,
      question: REDACTED_TEXT,
      options: [],
      askedAt: task.pendingQuestion.askedAt,
    } : null,
    answeredQuestions: [],
    revisions: (task.revisions || []).map(r => ({
      revisionNo: r.revisionNo,
      fromAttemptId: r.fromAttemptId,
      toAttemptId: r.toAttemptId,
      feedback: REDACTED_TEXT,
      previousSummary: null,
      requestedAt: r.requestedAt,
    })),
    contextSlice: null,
    attempts: (task.attempts || []).map(a => ({
      ...a,
      nativeMessage: undefined,
      attachments: undefined,
      summary: a.summary ? REDACTED_TEXT : null,
      error: a.error ? '[已遮罩]' : null,
      revisionFeedback: a.revisionFeedback ? REDACTED_TEXT : null,
      stopReason: a.stopReason || null,
    })),
    redacted: true,
    privacyNotice: '受隱私隔離保護（需經可稽核例外查閱流程才可檢視內容）',
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

export class OrchestratorLedger {
  constructor(dataDir,originalOptions) {
    if (!dataDir || typeof dataDir !== 'string') {
      throw new PolicyError('invalid-data-dir', 'Orchestrator dataDir is required');
    }
    this.originals=new OriginalStore(dataDir,originalOptions);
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
    // Load any dynamic member-owned workers persisted in ledger
    for (const [id, rawWorker] of Object.entries(raw.workers || {})) {
      if (workers[id]) continue;
      if (!rawWorker || typeof rawWorker !== 'object' || !rawWorker.ownerMemberId) continue;
      try {
        workers[id] = normalizeWorkerProfile(id, rawWorker);
      } catch {
        // Skip malformed worker record safely
      }
    }
    const primary = raw.primaryWorkerId || 'omi';
    for (const worker of Object.values(workers)) {
      worker.primary = worker.id === primary;
      // Choosing a coordinator does not grant access to personal memory.
      if (!worker.primary || (worker.personalContextAllowed && this.retainsPersonalAccess?.(worker.id) === false)) {
        worker.personalContextAllowed = false;
      }
    }
    const tasks = Array.isArray(raw.tasks)
      ? raw.tasks.map(t => ({
        ...t,
        ownerMemberId: t.ownerMemberId || OWNER_MEMBER_ID,
      }))
      : [];
    return {
      schemaVersion: SCHEMA_VERSION,
      primaryWorkerId: raw.primaryWorkerId || 'omi',
      desk: raw.desk ?? emptyDesk(),
      rooms: Array.isArray(raw.rooms) ? raw.rooms : [],
      paused: {
        active: Boolean(raw.paused?.active),
        reason: raw.paused?.reason ?? null,
        updatedAt: raw.paused?.updatedAt ?? null,
      },
      workers,
      tasks,
    };
  }

  save(state) {
    analyzeTrackedChanges(state);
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

  registerWorker({
    id,
    label,
    ownerMemberId = OWNER_MEMBER_ID,
    lendable = true,
    specialty = '',
    dailyTaskCap = 40,
  } = {}, nowMs = Date.now()) {
    const cleanId = String(id || '').trim().toLowerCase();
    if (!WORKER_ID_RE.test(cleanId)) {
      throw new PolicyError('invalid-worker-id', 'Worker ID must be 2..48 chars of lowercase letters, digits, _ or -');
    }
    if (DEFAULT_WORKER_PROFILES[cleanId]) {
      throw new PolicyError('worker-already-exists', `Reserved worker ID: ${cleanId}`);
    }
    const state = this.load();
    if (state.workers[cleanId]) {
      throw new PolicyError('worker-already-exists', `Worker already exists: ${cleanId}`);
    }
    const profile = normalizeWorkerProfile(cleanId, {
      label: String(label || cleanId).trim().slice(0, 60),
      ownerMemberId,
      specialty,
      lendable: Boolean(lendable),
      selfBudget: { dailyTaskCap: Number.isInteger(dailyTaskCap) ? dailyTaskCap : 40 },
    });
    state.workers[cleanId] = profile;
    this.save(state);
    this.appendEvent('worker-registered', {
      worker: cleanId,
      ownerMemberId,
      lendable: profile.lendable,
      dailyTaskCap: profile.selfBudget.dailyTaskCap,
    }, nowMs);
    return profile;
  }

  getSummary(nowMs = Date.now()) {
    const state = this.load();
    const workers = {};
    for (const [id, w] of Object.entries(state.workers)) {
      workers[id] = {
        ...w,
        dailyUsed: countWorkerTasksToday(state.tasks, id, nowMs),
        activeAttempts: countActiveAttempts(state.tasks, id),
      };
    }
    const counts = {
      total: 0, queued: 0, dispatched: 0, in_progress: 0,
      waiting_input: 0, blocked: 0, done: 0, failed: 0, cancelled: 0,
    };
    const memberTaskCounts = {};
    let pendingStopConfirm = 0;
    for (const t of state.tasks) {
      const mId = t.ownerMemberId || OWNER_MEMBER_ID;
      memberTaskCounts[mId] = (memberTaskCounts[mId] || 0) + 1;
      if (mId !== OWNER_MEMBER_ID) continue;
      counts.total++;
      if (counts[t.status] !== undefined) counts[t.status]++;
      const cur = t.attempts.find(a => a.attemptId === t.currentAttemptId);
      if (cur && cur.stopState === 'stop_requested' && mId === OWNER_MEMBER_ID) pendingStopConfirm++;
    }
    return {
      schemaVersion: state.schemaVersion,
      paused: state.paused,
      workers,
      counts,
      memberTaskCounts,
      pendingStopConfirm,
      attention: this.getAttentionInbox(state, OWNER_MEMBER_ID),
    };
  }

  // Unified Attention / Decision Inbox + Grouped Provider Limits
  // Strictly scoped by memberId so friend questions never leak into owner's inbox and vice versa.
  getAttentionInbox(preloadedState = null, memberId = OWNER_MEMBER_ID) {
    const state = preloadedState || this.load();
    const blockers = [];
    const questions = [];
    const stopConfirmations = [];
    const limitGroups = new Map();

    for (const task of state.tasks) {
      const taskOwner = task.ownerMemberId || OWNER_MEMBER_ID;
      if (taskOwner !== memberId) continue;
      if (task.status === 'done' || task.status === 'cancelled') continue;
      const cur = task.attempts.find(a => a.attemptId === task.currentAttemptId);
      if (!cur) continue;
      const overdue = task.status === 'queued' && Date.now() - Date.parse(cur.createdAt) >= 300_000;
      if (task.status === 'blocked' || overdue) {
        blockers.push({ taskId: task.taskId, title: task.title, worker: cur.worker,
          reason: overdue ? '超過五分鐘仍未接單' : cur.uncertainExternalAction ? '外部操作結果未知' :
            cur.progressShareable === false ? '目前進度不可分享' : cur.error || '工作已停止或受阻',
          nextStep: overdue ? '檢查指定助理連線，確認是否仍可接單' : '檢查交付內容與外部結果，確認停止後再決定下一步' });
      }
      if (task.status === 'waiting_input' && task.pendingQuestion) {
        questions.push({
          kind: 'question',
          taskId: task.taskId,
          attemptId: cur.attemptId,
          worker: cur.worker,
          title: task.title,
          requestId: task.pendingQuestion.requestId,
          question: task.pendingQuestion.question,
          context: task.pendingQuestion.context || {},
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

    // Include exhausted workers owned by this member even when 0 active tasks
    for (const [id, w] of Object.entries(state.workers)) {
      if ((w.ownerMemberId || OWNER_MEMBER_ID) !== memberId) continue;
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
      blockers,
      totalItems: blockers.length + questions.length + stopConfirmations.length + providerLimits.length,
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

  setWorkerQuota(
    workerId,
    quotaStatus,
    { reason = null, enabled, grantActive, revoked, dailyTaskCap, lendable, label, specialty } = {},
    nowMs = Date.now(),
  ) {
    const state = this.load();
    const w = state.workers[workerId];
    if (!w) throw new PolicyError('unknown-worker', `Unknown worker: ${workerId}`);
    if (quotaStatus !== undefined && !QUOTA_STATES.includes(quotaStatus)) {
      throw new PolicyError('invalid-quota-state', `Invalid quota status: ${quotaStatus}`);
    }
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
    if (typeof lendable === 'boolean') {
      if ((w.id === 't3' || w.channel === 't3') && lendable === true) {
        throw new PolicyError('t3-cannot-be-lent', 'Owner local T3 worker can never be marked lendable');
      }
      w.lendable = lendable;
    }
    if (typeof label === 'string' && label.trim()) {
      w.label = label.trim().slice(0, 60);
    }
    if (typeof specialty === 'string') w.specialty = specialty.trim().slice(0, 80);
    if (Number.isInteger(dailyTaskCap) && dailyTaskCap >= 0) w.selfBudget.dailyTaskCap = dailyTaskCap;
    this.save(state);
    this.appendEvent('worker-updated', {
      worker: workerId,
      ownerMemberId: w.ownerMemberId || OWNER_MEMBER_ID,
      quotaStatus: w.providerQuota.status,
      enabled: w.enabled,
      grantActive: w.grantActive,
      revoked: w.revoked,
      lendable: w.lendable,
      dailyTaskCap: w.selfBudget.dailyTaskCap,
      reason: w.providerQuota.reason,
    }, nowMs);
    return w;
  }

  // Stage related submissions against one snapshot. No child can be claimed
  // before the full plan has passed routing, budgets and ownership checks.
  submitBatch(build, { preview = false } = {}) {
    const state = this.load();
    const events = [];
    const submit = (input, options) => this.submitTask(input, { ...options, batch: { state, events, preview } });
    const result = build(state, submit);
    if (preview) return result;
    this.save(state);
    for (const args of events) this.appendEvent(...args);
    return result;
  }

  recipient(worker, input = {}, previous = null) {
    if (!this.bindingForWorker || worker === 't3') return {};
    const active = this.bindingForWorker(worker);
    const bindingId = active?.bindingId ?? null;
    const generation = active?.generation ?? null;
    if ((input.expectedBindingId !== undefined && input.expectedBindingId !== bindingId) ||
        (input.expectedGeneration !== undefined && input.expectedGeneration !== generation) ||
        (previous?.worker === worker && (previous.bindingId ?? previous.externalRef?.bindingId ?? null) !== bindingId)) {
      throw new PolicyError('route-refused', '指定助理的連線已更換，請重新選擇');
    }
    return { bindingId, generation };
  }

  submitTask(
    input = {},
    {
      contextSlice = null,
      nowMs = Date.now(),
      actorMemberId = null,
      allowedWorkerIds = null,
      grantsByWorker = null,
      batch = null,
      sideChat = false,
      interactive = false,
      workspace = null,
      sourcePin = null,
      team = null,
    } = {},
  ) {
    const title = String(input.title || '').trim();
    const prompt = String(input.prompt || '').trim();
    if (!title) throw new PolicyError('title-required', 'Task title is required');
    if (!prompt) throw new PolicyError('prompt-required', 'Task prompt is required');
    const priority = input.priority || 'medium';
    if (!PRIORITIES.includes(priority)) {
      throw new PolicyError('invalid-priority', `Invalid priority: ${priority}`);
    }
    const effectiveOwner = actorMemberId || input.actorMemberId || input.ownerMemberId || OWNER_MEMBER_ID;
    const isOwner = effectiveOwner === OWNER_MEMBER_ID;
    const sourceTrust = input.sourceTrust || (isOwner ? 'owner' : 'member');
    if (!SOURCE_TRUST_LEVELS.includes(sourceTrust)) {
      throw new PolicyError('invalid-source-trust', `Invalid sourceTrust: ${sourceTrust}`);
    }

    const state = batch?.state ?? this.load();
    const parentTaskId = input.parentTaskId ? String(input.parentTaskId).trim() : null;
    if (parentTaskId) {
      const parent = state.tasks.find(t => t.taskId === parentTaskId);
      if (!parent) throw new PolicyError('parent-task-not-found', `Parent task not found: ${parentTaskId}`);
      if ((parent.ownerMemberId || OWNER_MEMBER_ID) !== effectiveOwner) {
        throw new PolicyError('parent-task-forbidden', 'Cannot attach child task to another member task');
      }
    }
    const idempotencyKey = input.idempotencyKey ? String(input.idempotencyKey).trim().slice(0, 120) : null;
    const requestDigest = idempotencyKey && createHash('sha256').update(JSON.stringify([
      title, prompt, input.requestedTarget, input.kind, priority, input.project, input.projectPath,
      input.requiresPersonalContext, input.requiresFile, input.includeMemory, input.allowSharing,
      input.expectedGeneration, input.expectedBindingId, input.teamMode, input.reference, parentTaskId,
      ...(workspace ? [workspace] : []),
      ...(sourcePin ? [sourcePin] : []),
      ...(input.sourceVersion ? [input.sourceVersion] : []),
    ])).digest('hex');
    if (idempotencyKey) {
      const existing = state.tasks.find(
        t => t.idempotencyKey === idempotencyKey && (t.ownerMemberId || OWNER_MEMBER_ID) === effectiveOwner,
      );
      if (existing) {
        if (existing.requestDigest !== requestDigest) throw new PolicyError('revision-refused', '相同送出識別已用於不同內容');
        return { task: existing, attempt: existing.attempts.find(a => a.attemptId === existing.currentAttemptId) || null, deduplicated: true };
      }
    }

    const routeInput = {
      ...input,
      actorMemberId: effectiveOwner,
      sourceTrust,
      ...(allowedWorkerIds ? { allowedWorkerIds } : {}),
      ...(grantsByWorker ? { grantsByWorker } : {}),
    };
    const decision = decideRoute(routeInput, state, nowMs);
    if (!decision.allowed) {
      if (!batch?.preview) this.appendEvent('submit-refused', {
        ownerMemberId: effectiveOwner,
        ...(isOwner ? { title: title.slice(0, 80) } : {}),
        target: decision.target,
        reasons: decision.blockedReasons,
      }, nowMs);
      throw new PolicyError('route-refused', `Route refused: ${decision.blockedReasons.join(', ')}`, decision);
    }

    const targetWorker = state.workers[decision.target];
    const executorMemberId = targetWorker?.ownerMemberId || OWNER_MEMBER_ID;
    const isCrossMember = effectiveOwner !== executorMemberId;
    const taskId = `om-${nowMs.toString(36)}-${randomUUID().slice(0, 8)}`;
    const attemptId = `${taskId}#a1`;
    const createdAt = nowIso(nowMs);
    const attempt = {
      attemptId,
      sequence: 1,
      ...(interactive && isOwner && !isCrossMember && !decision.grantId && !parentTaskId ?
        {interactive:true, ...(sideChat ? {claimDeadline:nowMs+15000} : {})} : {}),
      ...(sideChat && isOwner && !isCrossMember && !decision.grantId && !parentTaskId ? {sessionId:randomUUID()} : {}),
      worker: decision.target,
      ...this.recipient(decision.target, input),
      ...(isOwner && decision.routeReason === 'background-offload-to-secondary' &&
          decision.target !== state.primaryWorkerId ? {automatic:true} : {}),
      grantId: decision.grantId || null,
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
      ...(team ? { team } : {}),
      ...(workspace ? { workspace } : {}),
      ...(sourcePin ? {sourcePin} : {}),
      ...(isOwner && input.sourceVersion ? { sourceVersion: input.sourceVersion } : {}),
      routineId: input.routineId ? String(input.routineId).trim().slice(0, 80) : null,
      ownerMemberId: effectiveOwner,
      executorMemberId,
      grantId: decision.grantId || null,
      delegationDepth: Number.isInteger(input.delegationDepth) ? input.delegationDepth : 0,
      initiatedByWorkerId: input.initiatedByWorkerId ? String(input.initiatedByWorkerId).trim().slice(0, 60) : null,
      idempotencyKey,
      requestDigest,
      allowSharing: sharingAllowed(input),
      requiresFile: input.requiresFile === true || /(?:交付|提供|產出|製作|附上|匯出|生成|輸出|給我).{0,20}(?:檔案|附件|PDF|\.docx|\.xlsx|\.pptx)/iu.test(prompt),
      title: title.slice(0, 160),
      prompt,
      project: !isCrossMember && input.project ? String(input.project).trim().slice(0, 80) : null,
      projectPath: !isCrossMember && isOwner && input.projectPath ? String(input.projectPath).trim().slice(0, 260) : null,
      kind: decision.kind,
      priority,
      sourceTrust,
      requiresPersonalContext: isOwner && !isCrossMember && Boolean(input.requiresPersonalContext || decision.kind === 'personal'),
      status: 'queued',
      currentAttemptId: attemptId,
      pendingQuestion: null,
      answeredQuestions: [],
      revisions: [],
      contextSlice: isCrossMember ? null : contextSlice,
      attempts: [attempt],
      createdAt,
      updatedAt: createdAt,
    };
    state.tasks.push(task);
    if (!batch) this.save(state);
    const submittedEvent = {
      taskId,
      attemptId,
      ownerMemberId: effectiveOwner,
      executorMemberId,
      grantId: task.grantId,
      worker: decision.target,
      kind: decision.kind,
      routeReason: decision.routeReason,
      fallbackFrom: decision.fallbackFrom,
      delegationDepth: task.delegationDepth,
      sliceCount: task.contextSlice?.sliceCount ?? 0,
    };
    if (batch) batch.events.push(['task-submitted', submittedEvent, nowMs]);
    else this.appendEvent('task-submitted', submittedEvent, nowMs);
    return { task, attempt, decision, deduplicated: false };
  }

  getTask(taskId) {
    const state = this.load();
    return state.tasks.find(t => t.taskId === taskId) || null;
  }

  // Scoped task read with privacy-by-default redaction for owner and strict ownership check for friends.
  getTaskForViewer(taskId, { viewerMemberId = OWNER_MEMBER_ID, inspection = null } = {}) {
    const task = this.getTask(taskId);
    if (!task) return null;
    const ownerId = task.ownerMemberId || OWNER_MEMBER_ID;
    if (viewerMemberId === OWNER_MEMBER_ID) {
      const unlocked = ownerId === OWNER_MEMBER_ID || Boolean(inspection && inspection.scope?.taskId === taskId);
      return redactTaskForOwner(task, { unlocked, inspection });
    }
    if (ownerId !== viewerMemberId) return null; // Never leak existence of another member's task
    return { ...task, ownerMemberId: ownerId, redacted: false };
  }

  listTasks({
    status = null,
    worker = null,
    ownerMemberId = null,
    viewerMemberId = null,
    unlockedTaskIds = null,
  } = {}) {
    const state = this.load();
    const filtered = state.tasks.filter(t => {
      const tOwner = t.ownerMemberId || OWNER_MEMBER_ID;
      if (ownerMemberId && tOwner !== ownerMemberId) return false;
      if (viewerMemberId && viewerMemberId !== OWNER_MEMBER_ID && tOwner !== viewerMemberId) return false;
      if (status && t.status !== status) return false;
      if (worker) {
        const cur = t.attempts.find(a => a.attemptId === t.currentAttemptId);
        if (!cur || cur.worker !== worker) return false;
      }
      return true;
    }).slice().reverse();

    if (viewerMemberId === OWNER_MEMBER_ID) {
      const unlockedSet = unlockedTaskIds instanceof Set ? unlockedTaskIds : new Set();
      return filtered.map(t => redactTaskForOwner(t, { unlocked: unlockedSet.has(t.taskId) }));
    }
    return filtered;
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
    if (patch.sessionId && patch.sessionId === attempt.lateSessionId) {
      attempt.sessionId = patch.sessionId;
      delete attempt.lateSessionId;
    }
    if (patch.nativeMessage) attempt.nativeMessage=patch.nativeMessage;
    if (patch.review) {
      attempt.review = patch.review;
      attempt.reviewedAt = nowIso(nowMs);
    }
    if (patch.sourceCheck) attempt.sourceCheck = patch.sourceCheck;
    if (patch.summary !== undefined) attempt.summary = patch.summary ? String(patch.summary).slice(0, task.ownerMemberId===OWNER_MEMBER_ID && !task.grantId ? 64000 : 4000) : null;
    if (Array.isArray(patch.attachments)) {
      const originals=[];
      if (patch.attachments.length>8) throw new PolicyError('revision-refused','每次交件最多八份附件。');
      const seenSha = new Set();
      const ids = new Set();
      const clean = [];
      for (const raw of patch.attachments) {
        if (!raw || typeof raw !== 'object') continue;
        const name = String(raw.name || '').replace(/[\x00-\x1f\\/]+/g, '_').trim().slice(0, 120);
        const mime = String(raw.mime || 'application/octet-stream').trim().toLowerCase().slice(0, 80);
        const original=raw.contentBase64!==undefined ? decodeOriginal(mime,raw.contentBase64) : null;
        if (original && (!name || task.ownerMemberId!=='owner' || task.executorMemberId!=='owner' ||
            task.grantId || task.roomId || task.teamRoot || attempt.grantId || attempt.status!=='done'))
          throw new PolicyError('revision-refused','原檔只供本人私有交件使用。');
        if (!name || /(?:html|svg|javascript|ecmascript|script)/i.test(mime)) continue;
        const size = Number.isInteger(raw.size) && raw.size >= 0 ? raw.size : 0;
        let sha256 = typeof raw.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(raw.sha256.trim())
          ? raw.sha256.trim().toLowerCase()
          : null;
        const previewText = typeof raw.previewText === 'string' && raw.previewText.trim()
          ? raw.previewText.slice(0, 4000)
          : null;
        const dataUrl = typeof raw.dataUrl === 'string' && raw.dataUrl.length <= 190_000 &&
          /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(raw.dataUrl)
          ? raw.dataUrl
          : null;
        if (dataUrl) sha256=createHash('sha256').update(Buffer.from(dataUrl.split(',')[1],'base64')).digest('hex');
        if (original) {
          if (dataUrl && sha256!==original.sha256) throw new PolicyError('revision-refused','附圖與原檔不一致。');
          sha256=original.sha256;
          originals.push(original);
        } else if (previewText && !dataUrl) sha256=createHash('sha256').update(previewText).digest('hex');
        if (sha256 && seenSha.has(sha256)) continue;
        if (sha256) seenSha.add(sha256);
        let id=typeof raw.id === 'string' && /^[a-zA-Z0-9_.:-]{1,80}$/.test(raw.id) ? raw.id : 'att-'+(clean.length+1);
        while (ids.has(id)) id=randomUUID();
        ids.add(id);
        clean.push({
          id,
          name,
          mime,
          size:original?.bytes.length ?? size,
          ...(original?{original:original.ext}:{}),
          sha256,
          previewText,
          dataUrl,
        });
        if (clean.length >= 8) break;
      }
      this.originals.save(originals);
      attempt.attachments = clean;
      attempt.attachmentVersion = 1;
    }
    if (patch.error !== undefined) attempt.error = patch.error ? String(patch.error).slice(0, 1000) : null;
    if (attempt.status === 'done' && task.requiresFile && !attempt.verifiedArtifactId) {
      attempt.status = 'failed';
      attempt.error = '缺少已驗證的交付檔案';
    }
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
      ownerMemberId: task.ownerMemberId || OWNER_MEMBER_ID,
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
    if (attempt.status === 'queued' && task.currentAttemptId === attemptId && task.ownerMemberId && (task.roomId || task.teamRoot || attempt.automatic || task.ownerMemberId !== OWNER_MEMBER_ID)) {
      task.status = attempt.status = 'cancelled';
      task.pendingQuestion = null;
      attempt.stopState = 'stop_confirmed';
      task.updatedAt = attempt.updatedAt = nowIso(nowMs);
      this.save(state);
      this.appendEvent('queued-task-cancelled', { taskId, attemptId, ownerMemberId: task.ownerMemberId }, nowMs);
      return { task, attempt };
    }
    attempt.stopNonce = attempt.stopNonce || randomUUID();
    attempt.updatedAt = nowIso(nowMs);
    if (task.currentAttemptId === attemptId) task.updatedAt = nowIso(nowMs);
    this.save(state);
    this.appendEvent('stop-requested', {
      taskId,
      attemptId,
      ownerMemberId: task.ownerMemberId || OWNER_MEMBER_ID,
      stopNonce: attempt.stopNonce,
      reason: attempt.stopReason,
    }, nowMs);
    return { task, attempt };
  }

  // Automatically halt or cancel tasks executing under a revoked mutual lending grant.
  requestStopForGrant(grantId, reason = 'lending-grant-revoked', nowMs = Date.now()) {
    if (!grantId) return { affected: [] };
    const state = this.load();
    const ts = nowIso(nowMs);
    const affected = [];
    for (const task of state.tasks) {
      if (task.grantId !== grantId) continue;
      if (task.status === 'done' || task.status === 'cancelled') continue;
      const cur = task.attempts.find(a => a.attemptId === task.currentAttemptId);
      if (!cur || cur.status === 'done' || cur.status === 'cancelled') continue;
      if (cur.status === 'queued') {
        cur.status = 'cancelled';
        cur.stopState = 'stop_confirmed';
        cur.stopReason = reason;
        cur.updatedAt = ts;
        task.status = 'cancelled';
        task.pendingQuestion = null;
        task.updatedAt = ts;
        affected.push({ taskId: task.taskId, attemptId: cur.attemptId, worker: cur.worker, action: 'cancelled-queued' });
      } else {
        cur.stopState = 'stop_requested';
        cur.stopReason = reason;
        cur.stopNonce = cur.stopNonce || randomUUID();
        cur.updatedAt = ts;
        task.updatedAt = ts;
        affected.push({ taskId: task.taskId, attemptId: cur.attemptId, worker: cur.worker, action: 'stop-requested', stopNonce: cur.stopNonce });
      }
    }
    if (affected.length > 0) {
      this.save(state);
      this.appendEvent('grant-revoked-tasks-halted', { grantId, reason, count: affected.length }, nowMs);
    }
    return { affected };
  }

  // Structured ask/resume on the same task & attempt
  askQuestion(taskId, attemptId, { requestId, question, options = [], reason, recommendation, impact, delayCost } = {}, nowMs = Date.now()) {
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
    if (!attempt || ['done', 'failed', 'stopped', 'timed_out', 'cancelled'].includes(attempt.status) || attempt.stopState !== 'none') {
      throw new PolicyError('attempt-not-active', 'Attempt is not active');
    }
    const ts = nowIso(nowMs);
    if (task.pendingQuestion) throw new PolicyError('stale-attempt', '請先回答目前的問題');
    const used = (task.answeredQuestions || []).some(q => q.requestId === cleanReqId);
    task.pendingQuestion = {
      requestId: used ? randomUUID() : cleanReqId,
      externalRequestId: cleanReqId,
      attemptId,
      question: cleanQuestion.slice(0, 2000),
      context: Object.fromEntries(Object.entries({ reason, recommendation, impact, delayCost })
        .filter(([, value]) => typeof value === 'string' && value.trim())
        .map(([field, value]) => [field, value.trim().slice(0, 500)])),
      options: cleanOptions,
      askedAt: ts,
    };
    task.status = 'waiting_input';
    attempt.status = 'waiting_input';
    attempt.updatedAt = ts;
    task.updatedAt = ts;
    this.save(state);
    this.appendEvent('question-asked', {
      taskId,
      attemptId,
      ownerMemberId: task.ownerMemberId || OWNER_MEMBER_ID,
      requestId: task.pendingQuestion.requestId,
    }, nowMs);
    return { task, attempt, question: task.pendingQuestion };
  }

  answerQuestion(taskId, requestId, answer, nowMs = Date.now(), { actorMemberId = null } = {}) {
    const cleanAnswer = String(answer || '').trim();
    if (!cleanAnswer) throw new PolicyError('answer-required', 'Answer text is required');
    const state = this.load();
    const task = state.tasks.find(t => t.taskId === taskId);
    if (!task) throw new PolicyError('task-not-found', `Task not found: ${taskId}`);
    if (actorMemberId && (task.ownerMemberId || OWNER_MEMBER_ID) !== actorMemberId) {
      throw new PolicyError('task-forbidden', 'Only the task owner can answer this question');
    }
    if (task.status !== 'waiting_input' || task.pendingQuestion?.attemptId !== task.currentAttemptId ||
        task.pendingQuestion.requestId !== requestId || task.attempts.find(a => a.attemptId === task.currentAttemptId)?.stopState !== 'none') {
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
    this.appendEvent('question-answered', {
      taskId,
      attemptId: task.currentAttemptId,
      ownerMemberId: task.ownerMemberId || OWNER_MEMBER_ID,
      requestId,
    }, nowMs);
    return { task, attempt, answered };
  }

  // Freeze entire parent + descendant task tree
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
    confirmed,
    uncertainExternalAction,
    progressShareable,
    note = null,
  } = {}, nowMs = Date.now()) {
    const state = this.load();
    const task = state.tasks.find(t => t.taskId === taskId);
    if (!task) throw new PolicyError('task-not-found', `Task not found: ${taskId}`);
    const attempt = task.attempts.find(a => a.attemptId === attemptId);
    if (!attempt) throw new PolicyError('attempt-not-found', `Attempt not found: ${attemptId}`);

    confirmed = confirmed === true;
    attempt.stopState = confirmed ? 'stop_confirmed' : 'stop_unknown';
    attempt.uncertainExternalAction = typeof uncertainExternalAction === 'boolean' ? uncertainExternalAction : true;
    attempt.progressShareable = typeof progressShareable === 'boolean' ? progressShareable : false;
    if (confirmed && !['done', 'failed', 'timed_out', 'cancelled'].includes(attempt.status)) {
      attempt.status = 'stopped';
    }
    if (note) attempt.stopNote = String(note).slice(0, 300);
    attempt.updatedAt = nowIso(nowMs);
    if (task.currentAttemptId === attemptId && confirmed && attempt.status !== 'done') {
      task.pendingQuestion = null;
      task.status = 'blocked';
      task.updatedAt = nowIso(nowMs);
    }
    this.save(state);
    this.appendEvent('stop-resolved', {
      taskId,
      attemptId,
      ownerMemberId: task.ownerMemberId || OWNER_MEMBER_ID,
      stopState: attempt.stopState,
      uncertainExternalAction: attempt.uncertainExternalAction,
      progressShareable: attempt.progressShareable,
    }, nowMs);
    return { task, attempt };
  }

  handoffTask(
    taskId,
    targetWorkerId,
    {
      reason = 'operator-handoff',
      t3Allowed = true,
      nowMs = Date.now(),
      actorMemberId = null,
      allowedWorkerIds = null,
      grant = null, expectedBindingId, baseAttemptId,
    } = {},
  ) {
    const state = this.load();
    const targetWorker = state.workers[targetWorkerId];
    if (!targetWorker) {
      throw new PolicyError('unknown-worker', `Unknown target worker: ${targetWorkerId}`);
    }
    const task = state.tasks.find(t => t.taskId === taskId);
    if (!task) throw new PolicyError('task-not-found', `Task not found: ${taskId}`);
    if (task.sourcePin) throw new PolicyError('handoff-refused','指定來源不可換手，請重新選擇來源。');
    if (task.team || task.teamRoot || task.roomId) throw new PolicyError('handoff-refused', '團隊任務請交由主助理協調修訂');
    const taskOwner = task.ownerMemberId || OWNER_MEMBER_ID;
    if (actorMemberId && actorMemberId !== taskOwner) {
      throw new PolicyError('task-forbidden', 'Only the task owner can hand off this task');
    }
    const currentAttempt = task.attempts.find(a => a.attemptId === task.currentAttemptId) || null;
    const grantDailyUsed = grant ? countGrantTasksToday(state.tasks, grant.grantId, nowMs) : 0;

    if (baseAttemptId && baseAttemptId !== task.currentAttemptId) throw new PolicyError('handoff-refused', '工作輪次已更新，請重新確認');
    const check = evaluateHandoff({
      task,
      currentAttempt,
      targetWorker,
      globalPaused: state.paused.active,
      dailyUsed: countWorkerTasksToday(state.tasks, targetWorkerId, nowMs),
      t3Allowed: taskOwner === OWNER_MEMBER_ID ? t3Allowed : false,
      activeT3Attempts: targetWorkerId === 't3' ? countActiveAttempts(state.tasks, 't3') : 0,
      actorMemberId: taskOwner,
      allowedWorkerIds,
      grant,
      grantDailyUsed,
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
      ...this.recipient(targetWorkerId, { expectedBindingId }, currentAttempt),
      grantId: grant?.grantId || null,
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
    task.executorMemberId = targetWorker.ownerMemberId || OWNER_MEMBER_ID;
    for (const previous of task.attempts) {
      if (!Object.hasOwn(previous, 'grantId')) previous.grantId = task.grantId || null;
    }
    task.pendingQuestion = null;
    if (currentAttempt.worker !== targetWorkerId) {
      task.contextSlice = task.projectPath = task.project = null;
    }
    task.grantId = grant?.grantId || null;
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
  requestRevision(
    taskId,
    {
      feedback,
      baseAttemptId, expectedBindingId,
      reference = null,
      target = null,
      t3Allowed = true,
      nowMs = Date.now(),
      actorMemberId = null,
      allowedWorkerIds = null,
      grantsByWorker = null,
    } = {},
  ) {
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
    const taskOwner = task.ownerMemberId || OWNER_MEMBER_ID;
    if (actorMemberId && actorMemberId !== taskOwner) {
      throw new PolicyError('task-forbidden', 'Only the task owner can request a revision');
    }
    const currentAttempt = task.attempts.find(a => a.attemptId === task.currentAttemptId) || null;
    if (!currentAttempt) {
      throw new PolicyError('attempt-not-found', `Current attempt not found for task: ${taskId}`);
    }
    if ((baseAttemptId || task.revisions?.length) && baseAttemptId !== task.currentAttemptId) {
      throw new PolicyError('revision-refused', '版本已更新，請比較最新交件後再修訂', {
        baseAttemptId, expectedBindingId, currentAttemptId: task.currentAttemptId, latestSummary: currentAttempt.summary });
    }
    if ((currentAttempt.status !== 'done' && currentAttempt.stopState !== 'stop_confirmed') ||
        currentAttempt.uncertainExternalAction || currentAttempt.progressShareable === false ||
        (!sharingAllowed(task) && target && target !== currentAttempt.worker)) {
      throw new PolicyError('revision-refused', '請先確認停止、外部結果與分享權限');
    }
    const revisableStatuses = ['done', 'failed', 'timed_out', 'stopped'];
    if (!revisableStatuses.includes(currentAttempt.status)) {
      throw new PolicyError(
        'revision-refused',
        `Cannot request revision while attempt is ${currentAttempt.status}`,
        { reasons: ['attempt-still-active'] },
      );
    }

    if (task.roomId) throw new PolicyError('revision-refused', '發言與整合受討論預算限制，請回專案討論或另開任務');
    if (task.teamRoot && !state.tasks.some(t => t.taskId === task.teamRoot && t.status === 'in_progress')) {
      throw new PolicyError('revision-refused', '請先重新開啟主任務，再修訂分工結果');
    }
    const targetWorkerId = target ? String(target).trim() : currentAttempt.worker;
    if (task.sourcePin && (targetWorkerId !== task.sourcePin.workerId ||
        this.bindingForWorker?.(targetWorkerId)?.bindingId !== task.sourcePin.bindingId)) {
      throw new PolicyError('revision-refused', '指定來源限原連線修訂，請重新選擇來源。');
    }
    if ((task.team || task.teamRoot) && targetWorkerId !== currentAttempt.worker) {
      throw new PolicyError('revision-refused', '團隊任務請交給原 Muse 修訂');
    }
    const targetWorker = state.workers[targetWorkerId];
    if (!targetWorker) {
      throw new PolicyError('unknown-worker', `Unknown target worker: ${targetWorkerId}`);
    }
    const workerOwner = targetWorker.ownerMemberId || OWNER_MEMBER_ID;
    const isCrossMember = taskOwner !== workerOwner;
    const grant = grantsByWorker ? (grantsByWorker[targetWorkerId] || null) : null;
    const reasons = [];
    if (Array.isArray(allowedWorkerIds) && !allowedWorkerIds.includes(targetWorkerId)) {
      reasons.push('worker-access-denied');
    }
    if (isCrossMember) {
      if (!grant) reasons.push('mutual-lending-grant-required');
      else if (task.grantId !== grant.grantId) reasons.push('lending-grant-changed');
      else if (countGrantTasksToday(state.tasks, grant.grantId, nowMs) >= (grant.dailyTaskCap ?? 0)) {
        reasons.push('lending-grant-budget-exceeded');
      }
    }
    if (!targetWorker?.enabled) reasons.push('target-disabled');
    if (targetWorker?.revoked) reasons.push('target-revoked');
    if (!targetWorker?.grantActive) reasons.push('target-grant-inactive');
    // Fixed typo: personalContextAllowed (was allowsPersonalContext)
    if (task.requiresPersonalContext && !targetWorker?.personalContextAllowed) {
      reasons.push('personal-context-isolation-violation');
    }
    if (targetWorker?.providerQuota?.status === 'exhausted') reasons.push('target-provider-quota-exhausted');
    const dailyUsed = countWorkerTasksToday(state.tasks, targetWorkerId, nowMs);
    if (dailyUsed >= (targetWorker?.selfBudget?.dailyTaskCap ?? 0)) {
      reasons.push('target-daily-budget-exhausted');
    }
    if (targetWorkerId === 't3' || targetWorker.channel === 't3') {
      if (taskOwner !== OWNER_MEMBER_ID || !t3Allowed) reasons.push('t3-not-allowed');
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
      previousSummary: currentAttempt.worker === targetWorkerId ? currentAttempt.summary : null,
      requestedAt: ts,
    };
    const nextAttempt = {
      attemptId: nextAttemptId,
      sequence: nextSeq,
      worker: targetWorkerId,
      ...this.recipient(targetWorkerId, { expectedBindingId }, currentAttempt),
      grantId: grant?.grantId || null,
      channel: targetWorker.channel,
      status: 'queued',
      stopState: 'none',
      uncertainExternalAction: false,
      progressShareable: true,
      routeReason: 'operator-revision',
      revisionNo,
      ...(currentAttempt.sessionId && targetWorkerId===currentAttempt.worker ? {sessionId:currentAttempt.sessionId} : {}),
      revisionFromAttemptId: currentAttempt.attemptId,
      revisionFeedback: revisionRecord.feedback,
      externalRef: null,
      summary: null,
      error: null,
      createdAt: ts,
      updatedAt: ts,
    };
    task.executorMemberId = workerOwner;
    for (const previous of task.attempts) {
      if (!Object.hasOwn(previous, 'grantId')) previous.grantId = task.grantId || null;
    }
    task.pendingQuestion = null;
    if (currentAttempt.worker !== targetWorkerId) {
      task.contextSlice = task.projectPath = task.project = null;
    }
    task.grantId = grant?.grantId || null;
    task.revisions.push(revisionRecord);
    if (reference && task.team?.mode === 'project') {
      task.team.reference = reference;
      nextAttempt.referenceRetry = true;
    }
    task.attempts.push(nextAttempt);
    task.currentAttemptId = nextAttemptId;
    task.pendingQuestion = null;
    task.status = 'queued';
    task.updatedAt = ts;
    this.save(state);
    this.appendEvent('revision-requested', {
      taskId,
      ownerMemberId: taskOwner,
      revisionNo,
      fromAttemptId: currentAttempt.attemptId,
      toAttemptId: nextAttemptId,
      targetWorker: targetWorkerId,
    }, nowMs);
    return { task, attempt: nextAttempt, revision: revisionRecord, previousAttempt: currentAttempt };
  }
}
