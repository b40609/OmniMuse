// Core deterministic routing, quota evidence, stop-state, handoff, and multi-member isolation guardrails.
// Zero I/O, zero LLM dependency: code owns permissions, budgets, state, and anti-dup.

export const OWNER_MEMBER_ID = 'owner';
export const WORKERS = Object.freeze(['omi', 'muse-trial', 't3']);
export const KINDS = Object.freeze(['auto', 'code', 'background', 'personal']);
export const PRIORITIES = Object.freeze(['critical', 'high', 'medium', 'low']);
export const SOURCE_TRUST_LEVELS = Object.freeze([
  'owner', 'member', 'delegated_member', 'worker', 'external_untrusted',
]);
export const QUOTA_STATES = Object.freeze(['unknown', 'available', 'exhausted']);
export const STOP_STATES = Object.freeze(['none', 'stop_requested', 'stop_confirmed', 'stop_unknown']);
export const ATTEMPT_STATUSES = Object.freeze([
  'queued', 'dispatched', 'in_progress', 'waiting_input', 'done', 'failed', 'timed_out', 'stopped', 'cancelled',
]);
export const TERMINAL_ATTEMPT_STATUSES = new Set(['done', 'failed', 'timed_out', 'stopped', 'cancelled']);
export const WORKER_ID_RE = /^[a-z0-9][a-z0-9_-]{1,47}$/;

export const DEFAULT_WORKER_PROFILES = Object.freeze({
  omi: Object.freeze({
    id: 'omi',
    label: '主力 Omi',
    channel: 'paperclip',
    ownerMemberId: OWNER_MEMBER_ID,
    builtin: true,
    primary: true,
    personalContextAllowed: true,
    t3Authority: true,
    lendable: false, // Primary Muse locked by default; owner may explicitly unlock (still zero personal memory when lent)
    enabled: true,
    grantActive: true,
    revoked: false,
    providerQuota: { status: 'unknown', updatedAt: null, reason: null },
    selfBudget: { dailyTaskCap: 40 },
  }),
  'muse-trial': Object.freeze({
    id: 'muse-trial',
    label: '非主力麻糬',
    channel: 'paperclip',
    ownerMemberId: OWNER_MEMBER_ID,
    builtin: true,
    primary: false,
    personalContextAllowed: false,
    t3Authority: false,
    lendable: true, // Non-primary Muse open for mutual lending by default
    enabled: true,
    grantActive: true,
    revoked: false,
    providerQuota: { status: 'unknown', updatedAt: null, reason: null },
    selfBudget: { dailyTaskCap: 60 },
  }),
  t3: Object.freeze({
    id: 't3',
    label: 'PC T3 執行層',
    channel: 't3',
    ownerMemberId: OWNER_MEMBER_ID,
    builtin: true,
    primary: false,
    personalContextAllowed: false,
    t3Authority: true,
    lendable: false, // Owner's local T3 can never be lent
    enabled: true,
    grantActive: true,
    revoked: false,
    providerQuota: { status: 'unknown', updatedAt: null, reason: null },
    selfBudget: { dailyTaskCap: 80 },
  }),
});

const CODE_PATTERNS = [
  /\b(code|bug|fix|refactor|test|tests|pytest|vitest|unit test|pr|pull request|commit|git|branch|merge|build|compile|lint|debug|benchmark|repo|api|endpoint|schema|migration|sql|typescript|javascript|python|powershell|script|cli)\b/i,
  /(寫程式|改扣|改程式|重構|修\s*bug|除錯|跑測試|單測|整合測試|程式碼|審查|發版|提交|合併|分支|實作|開發|腳本)/,
];

const PERSONAL_PATTERNS = [
  /\b(calendar|email|mail|reply|decision|approve|approval|personal|schedule|trip|meeting|contact)\b/i,
  /(個人|脈絡|行程|回覆|聯絡|寄信|決策|拍板|核准|提醒|協調|溝通|帳號|私密|家人|朋友)/,
];

export class PolicyError extends Error {
  constructor(code, message, details = null) {
    super(message || code);
    this.name = 'PolicyError';
    this.code = code;
    this.details = details;
  }
}

export function normalizeWorkerProfile(id, raw = {}) {
  const base = DEFAULT_WORKER_PROFILES[id];
  if (base) {
    const quotaStatus = QUOTA_STATES.includes(raw?.providerQuota?.status)
      ? raw.providerQuota.status
      : base.providerQuota.status;
    // Hard security rule: local T3 is NEVER lendable regardless of raw input.
    const lendable = base.id === 't3'
      ? false
      : (raw.lendable === undefined ? base.lendable : Boolean(raw.lendable));
    return {
      id: base.id,
      label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim().slice(0, 60) : base.label,
      specialty: String(raw.specialty || '').trim().slice(0, 80),
      channel: base.channel,
      ownerMemberId: OWNER_MEMBER_ID,
      builtin: true,
      primary: base.primary,
      personalContextAllowed: base.personalContextAllowed,
      t3Authority: base.t3Authority,
      lendable,
      enabled: raw.enabled === undefined ? base.enabled : Boolean(raw.enabled),
      grantActive: raw.grantActive === undefined ? base.grantActive : Boolean(raw.grantActive),
      revoked: raw.revoked === undefined ? base.revoked : Boolean(raw.revoked),
      providerQuota: {
        status: quotaStatus,
        updatedAt: raw?.providerQuota?.updatedAt ?? null,
        reason: raw?.providerQuota?.reason ?? null,
        // Explicitly never infer remaining percentage from unknown provider quota.
        estimatedRemainingPct: null,
      },
      selfBudget: {
        dailyTaskCap: Number.isInteger(raw?.selfBudget?.dailyTaskCap) && raw.selfBudget.dailyTaskCap >= 0
          ? raw.selfBudget.dailyTaskCap
          : base.selfBudget.dailyTaskCap,
      },
    };
  }

  // Dynamic member-owned native Muse worker
  if (!id || !WORKER_ID_RE.test(id)) {
    throw new PolicyError('unknown-worker', `Unknown or invalid worker: ${id}`);
  }
  const ownerMemberId = typeof raw.ownerMemberId === 'string' && raw.ownerMemberId.trim()
    ? raw.ownerMemberId.trim()
    : null;
  if (!ownerMemberId) {
    throw new PolicyError('unknown-worker', `Unknown worker: ${id}`);
  }
  const quotaStatus = QUOTA_STATES.includes(raw?.providerQuota?.status)
    ? raw.providerQuota.status
    : 'unknown';
  return {
    id,
    label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim().slice(0, 60) : id,
    specialty: String(raw.specialty || '').trim().slice(0, 80),
    channel: 'native',
    ownerMemberId,
    builtin: false,
    primary: false,
    personalContextAllowed: false, // Never receives owner's personal memory
    t3Authority: false,            // Never commands owner's local T3
    lendable: raw.lendable === undefined ? true : Boolean(raw.lendable),
    enabled: raw.enabled === undefined ? true : Boolean(raw.enabled),
    grantActive: raw.grantActive === undefined ? true : Boolean(raw.grantActive),
    revoked: raw.revoked === undefined ? false : Boolean(raw.revoked),
    providerQuota: {
      status: quotaStatus,
      updatedAt: raw?.providerQuota?.updatedAt ?? null,
      reason: raw?.providerQuota?.reason ?? null,
      estimatedRemainingPct: null,
    },
    selfBudget: {
      dailyTaskCap: Number.isInteger(raw?.selfBudget?.dailyTaskCap) && raw.selfBudget.dailyTaskCap >= 0
        ? raw.selfBudget.dailyTaskCap
        : 40,
    },
  };
}

export function classifyTaskKind(input = {}) {
  const explicit = input.kind || 'auto';
  if (!KINDS.includes(explicit)) {
    throw new PolicyError('invalid-kind', `Invalid task kind: ${explicit}`);
  }
  if (explicit !== 'auto') {
    return { kind: explicit, reason: 'explicit-kind' };
  }
  if (input.requiresPersonalContext === true) {
    return { kind: 'personal', reason: 'requires-personal-context' };
  }
  const text = `${input.title || ''}\n${input.prompt || ''}`;
  const hasCodeSignal = Boolean(input.projectPath) || CODE_PATTERNS.some(re => re.test(text));
  const hasPersonalSignal = PERSONAL_PATTERNS.some(re => re.test(text));
  if (hasPersonalSignal && !hasCodeSignal) {
    return { kind: 'personal', reason: 'personal-signal' };
  }
  if (hasCodeSignal) {
    return { kind: 'code', reason: input.projectPath ? 'project-path-and-code-signal' : 'code-signal' };
  }
  return { kind: 'background', reason: 'default-offload-background' };
}

export function countWorkerTasksToday(tasks = [], workerId, nowMs = Date.now()) {
  const dayPrefix = new Date(nowMs).toISOString().slice(0, 10);
  let count = 0;
  for (const task of tasks) {
    for (const attempt of task.attempts || []) {
      if (attempt.worker === workerId && typeof attempt.createdAt === 'string' && attempt.createdAt.startsWith(dayPrefix)) {
        count++;
      }
    }
  }
  return count;
}

export function countGrantTasksToday(tasks = [], grantId, nowMs = Date.now()) {
  if (!grantId) return 0;
  const dayPrefix = new Date(nowMs).toISOString().slice(0, 10);
  let count = 0;
  for (const task of tasks) {
    for (const attempt of task.attempts || []) {
      if ((Object.hasOwn(attempt, 'grantId') ? attempt.grantId : task.grantId) !== grantId) continue;
      if (typeof attempt.createdAt === 'string' && attempt.createdAt.startsWith(dayPrefix)) {
        count++;
      }
    }
  }
  return count;
}

export function checkWorkerEligibility(worker, {
  globalPaused = false,
  dailyUsed = 0,
  requiresPersonalContext = false,
  t3Allowed = true,
  activeT3Attempts = 0,
  sourceTrust = 'owner',
  actorMemberId = OWNER_MEMBER_ID,
  allowedWorkerIds = null,
  grant = null,
  grantDailyUsed = 0,
} = {}) {
  const reasons = [];
  if (globalPaused) reasons.push('global-paused');
  if (!worker) return { eligible: false, reasons: ['unknown-worker'] };

  const workerOwner = worker.ownerMemberId || OWNER_MEMBER_ID;
  const isCrossMember = actorMemberId !== workerOwner;

  if (Array.isArray(allowedWorkerIds) && !allowedWorkerIds.includes(worker.id)) {
    reasons.push('worker-access-denied');
  }
  if (isCrossMember) {
    if (!grant) {
      reasons.push('mutual-lending-grant-required');
    } else if (grantDailyUsed >= (grant.dailyTaskCap ?? 0)) {
      reasons.push('lending-grant-budget-exceeded');
    }
    if (requiresPersonalContext) {
      reasons.push('cross-member-personal-context-forbidden');
    }
  }

  if (!worker.enabled) reasons.push('worker-disabled');
  if (!worker.grantActive || worker.revoked) reasons.push('worker-grant-revoked');
  if (worker.providerQuota?.status === 'exhausted') reasons.push('provider-quota-exhausted');
  if (dailyUsed >= (worker.selfBudget?.dailyTaskCap ?? 0)) reasons.push('self-budget-exceeded');
  if (requiresPersonalContext && !worker.personalContextAllowed && actorMemberId === OWNER_MEMBER_ID) {
    reasons.push('personal-context-not-permitted');
  }
  if (sourceTrust === 'external_untrusted' || sourceTrust === 'delegated_member') {
    if (worker.id === 't3' || worker.channel === 't3') reasons.push('untrusted-source-cannot-trigger-t3');
    if (requiresPersonalContext) reasons.push('untrusted-source-cannot-access-personal');
  }
  if (worker.id === 't3' || worker.channel === 't3') {
    if (actorMemberId !== OWNER_MEMBER_ID || !t3Allowed) reasons.push('t3-permission-denied');
    if (activeT3Attempts > 0) reasons.push('t3-single-gate-busy');
  }
  return { eligible: reasons.length === 0, reasons: [...new Set(reasons)] };
}

export function countActiveAttempts(tasks = [], workerId) {
  let count = 0;
  for (const task of tasks) {
    const active = (task.attempts || []).find(a => a.attemptId === task.currentAttemptId);
    if (active && active.worker === workerId && ['queued', 'dispatched', 'in_progress', 'waiting_input'].includes(active.status)) {
      count++;
    }
  }
  return count;
}

export function sharingAllowed(input) {
  return input.allowSharing !== false && !/不要分享|不分享|不得分享|禁止分享|只給你|不要轉交|不可轉交|不可分享|不准分享|不要分派/u.test(
    [input.title, input.prompt].join(' '));
}

export function decideRoute(input = {}, state = {}, nowMs = Date.now()) {
  const workers = state.workers || {};
  const tasks = state.tasks || [];
  const globalPaused = Boolean(state.paused?.active);
  const actorMemberId = input.actorMemberId || OWNER_MEMBER_ID;
  const isOwner = actorMemberId === OWNER_MEMBER_ID;
  const t3Allowed = isOwner ? input.t3Allowed !== false : false;
  const sourceTrust = input.sourceTrust || (isOwner ? 'owner' : 'member');
  if (!SOURCE_TRUST_LEVELS.includes(sourceTrust)) {
    throw new PolicyError('invalid-source-trust', `Invalid sourceTrust: ${sourceTrust}`);
  }

  const allowedWorkerIds = Array.isArray(input.allowedWorkerIds) ? input.allowedWorkerIds : null;
  const grantsByWorker = input.grantsByWorker || {};

  const requiresPersonalContext = isOwner ? Boolean(input.requiresPersonalContext) : false;
  const { kind, reason: kindReason } = classifyTaskKind(input);
  const effectivePersonal = isOwner && (requiresPersonalContext || kind === 'personal');

  const requestedTarget = input.requestedTarget && input.requestedTarget !== 'auto'
    ? input.requestedTarget
    : null;

  const lookupWorker = id => {
    if (workers[id]) return workers[id];
    if (DEFAULT_WORKER_PROFILES[id]) return normalizeWorkerProfile(id);
    return null;
  };

  if (requestedTarget && !lookupWorker(requestedTarget)) {
    throw new PolicyError('unknown-target', `Unknown target worker: ${requestedTarget}`);
  }

  const evalWorker = id => {
    const w = lookupWorker(id);
    if (!w) return { worker: null, dailyUsed: 0, eligible: false, reasons: ['unknown-worker'] };
    const dailyUsed = countWorkerTasksToday(tasks, id, nowMs);
    const activeT3 = (id === 't3' || w.channel === 't3') ? countActiveAttempts(tasks, 't3') : 0;
    if ((w.ownerMemberId || OWNER_MEMBER_ID) !== actorMemberId && !sharingAllowed(input)) {
      return { worker: w, eligible: false, reasons: ['sharing-forbidden'] };
    }
    const grant = grantsByWorker[id] || null;
    const grantDailyUsed = grant ? countGrantTasksToday(tasks, grant.grantId, nowMs) : 0;
    return {
      worker: w,
      dailyUsed,
      grant,
      ...checkWorkerEligibility(w, {
        globalPaused,
        dailyUsed,
        requiresPersonalContext: effectivePersonal,
        t3Allowed,
        activeT3Attempts: activeT3,
        sourceTrust,
        actorMemberId,
        allowedWorkerIds,
        grant,
        grantDailyUsed,
      }),
    };
  };

  // Friend member routing: strictly bounded to member's own workers + mutually lent workers (never owner's T3 or unlent workers).
  if (!isOwner) {
    if (requestedTarget) {
      const ev = evalWorker(requestedTarget);
      return {
        allowed: ev.eligible,
        target: requestedTarget,
        channel: ev.worker?.channel || 'native',
        kind: kind === 'personal' ? 'background' : kind,
        kindReason,
        routeReason: 'member-explicit-target',
        fallbackFrom: null,
        quotaEvidence: ev.worker?.providerQuota?.status || 'unknown',
        singleT3Gate: false,
        grantId: ev.grant?.grantId || null,
        executorMemberId: ev.worker?.ownerMemberId || OWNER_MEMBER_ID,
        blockedReasons: ev.eligible ? [] : ev.reasons,
      };
    }

    const candidates = (allowedWorkerIds || []).filter(id =>
      id !== 't3' && lookupWorker(id)?.ownerMemberId === actorMemberId);

    let lastBlocked = ['no-accessible-worker'];
    for (const candidate of candidates) {
      const ev = evalWorker(candidate);
      if (ev.eligible) {
        const isOwn = (ev.worker.ownerMemberId || OWNER_MEMBER_ID) === actorMemberId;
        return {
          allowed: true,
          target: candidate,
          channel: ev.worker.channel,
          kind: kind === 'personal' ? 'background' : kind,
          kindReason,
          routeReason: isOwn ? 'member-own-worker' : 'member-lent-worker',
          fallbackFrom: null,
          quotaEvidence: ev.worker.providerQuota.status,
          singleT3Gate: false,
          grantId: ev.grant?.grantId || null,
          executorMemberId: ev.worker.ownerMemberId || OWNER_MEMBER_ID,
          blockedReasons: [],
        };
      }
      lastBlocked = ev.reasons;
    }

    return {
      allowed: false,
      target: candidates[0] || null,
      channel: null,
      kind: kind === 'personal' ? 'background' : kind,
      kindReason,
      routeReason: 'member-auto-route',
      fallbackFrom: null,
      quotaEvidence: 'unknown',
      singleT3Gate: false,
      grantId: null,
      executorMemberId: null,
      blockedReasons: lastBlocked,
    };
  }

  // Owner routing (preserves 100% backward compatibility with P1/N1/N2)
  let preferred;
  let routeReason;
  if (requestedTarget) {
    preferred = requestedTarget;
    routeReason = 'explicit-target';
  } else if (kind === 'code') {
    preferred = 't3';
    routeReason = 'code-to-single-t3-gate';
  } else if (kind === 'personal') {
    preferred = state.primaryWorkerId || 'omi';
    routeReason = 'personal-to-primary-omi';
  } else {
    preferred = 'muse-trial';
    routeReason = 'background-offload-to-secondary';
  }

  const primaryEval = evalWorker(preferred);
  if (primaryEval.eligible) {
    return {
      allowed: true,
      target: preferred,
      channel: primaryEval.worker.channel,
      kind,
      kindReason,
      routeReason,
      fallbackFrom: null,
      quotaEvidence: primaryEval.worker.providerQuota.status,
      singleT3Gate: preferred === 't3',
      grantId: primaryEval.grant?.grantId || null,
      executorMemberId: primaryEval.worker.ownerMemberId || OWNER_MEMBER_ID,
      blockedReasons: [],
    };
  }

  // Safe fallback rules: only when caller did not forbid fallback and not explicitly pinned
  const allowFallback = input.allowFallback !== false && !requestedTarget;
  const fallbackOrder = kind === 'background'
    ? [state.primaryWorkerId || 'omi']
    : kind === 'code'
      ? [state.primaryWorkerId || 'omi']
      : []; // personal tasks never silently downgrade to secondary or T3

  if (allowFallback) {
    for (const candidate of fallbackOrder) {
      const check = evalWorker(candidate);
      if (check.eligible) {
        return {
          allowed: true,
          target: candidate,
          channel: check.worker.channel,
          kind,
          kindReason,
          routeReason: `fallback-from-${preferred}`,
          fallbackFrom: preferred,
          fallbackWhy: primaryEval.reasons,
          quotaEvidence: check.worker.providerQuota.status,
          singleT3Gate: candidate === 't3',
          grantId: check.grant?.grantId || null,
          executorMemberId: check.worker.ownerMemberId || OWNER_MEMBER_ID,
          blockedReasons: [],
        };
      }
    }
  }

  return {
    allowed: false,
    target: preferred,
    channel: primaryEval.worker?.channel || null,
    kind,
    kindReason,
    routeReason,
    fallbackFrom: null,
    quotaEvidence: primaryEval.worker?.providerQuota?.status || 'unknown',
    singleT3Gate: preferred === 't3',
    grantId: primaryEval.grant?.grantId || null,
    executorMemberId: primaryEval.worker?.ownerMemberId || OWNER_MEMBER_ID,
    blockedReasons: primaryEval.reasons,
  };
}

// Strict handoff gate implementing P0-A rules (lines 10-12):
// Only allow a next attempt when previous attempt never started OR is stop_confirmed,
// has no uncertain external side effects, progress is shareable, grants & budget valid.
export function evaluateHandoff({
  task,
  currentAttempt,
  targetWorker,
  globalPaused = false,
  dailyUsed = 0,
  maxAttemptsPerTask = 4,
  t3Allowed = true,
  activeT3Attempts = 0,
  actorMemberId = OWNER_MEMBER_ID,
  allowedWorkerIds = null,
  grant = null,
  grantDailyUsed = 0,
} = {}) {
  const reasons = [];
  if (!task) return { allowed: false, reasons: ['task-not-found'] };
  if (!sharingAllowed(task) && currentAttempt?.worker !== targetWorker?.id) reasons.push('sharing-forbidden');
  if (task.status === 'done' || task.status === 'cancelled') {
    reasons.push(`task-already-${task.status}`);
  }
  if ((task.attempts?.length || 0) >= maxAttemptsPerTask) {
    reasons.push('max-attempts-reached');
  }
  if (!currentAttempt) {
    reasons.push('current-attempt-missing');
  } else {
    if (currentAttempt.status === 'done') {
      reasons.push('current-attempt-already-done');
    } else if (currentAttempt.status === 'queued') {
      // Safe: confirmed not yet started on worker
      if (currentAttempt.stopState !== 'none') reasons.push('stop-state-unknown');
    } else {
      // Dispatched, in_progress, failed, timed_out, or stopped must prove safe stop
      if (currentAttempt.stopState === 'none') {
        reasons.push('stop-not-requested-or-confirmed');
      } else if (currentAttempt.stopState === 'stop_requested') {
        reasons.push('stop-pending-confirmation');
      } else if (currentAttempt.stopState === 'stop_unknown') {
        reasons.push('stop-state-unknown');
      } else if (currentAttempt.stopState !== 'stop_confirmed') {
        reasons.push('invalid-stop-state');
      }
      if (!TERMINAL_ATTEMPT_STATUSES.has(currentAttempt.status)) {
        reasons.push('current-attempt-not-terminal');
      }
    }
    if (currentAttempt.uncertainExternalAction === true) {
      reasons.push('uncertain-external-action');
    }
    if (currentAttempt.progressShareable === false) {
      reasons.push('progress-not-shareable');
    }
  }

  const requiresPersonal = Boolean(task.requiresPersonalContext || task.kind === 'personal');
  const elig = checkWorkerEligibility(targetWorker, {
    globalPaused,
    dailyUsed,
    requiresPersonalContext: requiresPersonal,
    t3Allowed,
    activeT3Attempts,
    sourceTrust: task.sourceTrust || 'owner',
    actorMemberId: task.ownerMemberId || actorMemberId,
    allowedWorkerIds,
    grant,
    grantDailyUsed,
  });
  for (const r of elig.reasons) reasons.push(r);

  return {
    allowed: reasons.length === 0,
    reasons: [...new Set(reasons)],
  };
}
