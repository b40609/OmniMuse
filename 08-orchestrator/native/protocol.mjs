// Core OmniMuse Native Muse protocol HTTP controller (zero Paperclip, zero PostgreSQL).
// Mountable both behind 07-paperclip/service/proxy.mjs (dual-track) and standalone server.mjs.

import { OWNER_MEMBER_ID, PolicyError } from '../policy.mjs';
import { buildTaskPromptBody } from '../adapters.mjs';
import { loadNativeAssets } from './assets.mjs';
import {
  evaluateDoorbellEligibility,
  loadDoorbellConfig,
  recordDoorbellInState,
  sendNativeDoorbell,
} from './doorbell.mjs';
import { NATIVE_BASE_PATH, OAuthError, createNativeOAuth } from './oauth.mjs';
import { canonicalJson, sha256Hex } from './store.mjs';
import { roomAccess } from '../collaboration.mjs';
import { isLateSideClaim } from './side-chats.mjs';
import { coordinator, planTeam, followUp, reviewTeam, teamInbox, roster } from './team.mjs';
import { planningAdvice } from './assignment.mjs';
import { checkValue, missingFields, parseEvidence, verifyDocument } from './evidence.mjs';
import { guidance, prepareGoal } from './guidance.mjs';
import { requirementsFor } from './requirements.mjs';

const MAX_OAUTH_BODY = 16 * 1024;
const MAX_API_BODY = 256 * 1024;
const SIGNAL_SLEEP_THRESHOLD_MS = 60_000;

const COMMON_HEADERS = Object.freeze({
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
});

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { ...COMMON_HEADERS, 'content-type': 'application/json; charset=utf-8', ...extraHeaders });
  res.end(JSON.stringify(payload));
}

function sendText(res, status, text, contentType = 'text/plain; charset=utf-8') {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { ...COMMON_HEADERS, 'content-type': contentType });
  res.end(text);
}

async function readBody(req, limit) {
  const cl = Number(req.headers['content-length'] || 0);
  if (cl > limit) throw new OAuthError('invalid_request', 'Payload too large', 413);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new OAuthError('invalid_request', 'Payload too large', 413);
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) return {};
  const ct = String(req.headers['content-type'] || '').toLowerCase();
  if (ct.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(raw).entries());
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new OAuthError('invalid_request', 'Malformed request body', 400);
  }
}

// Signal, poll, claim and wake recovery must agree on the same eligible head.
function sameRecipient(attempt, binding) {
  if (!attempt || attempt.worker !== binding.workerId) return false;
  const pin = Object.hasOwn(attempt, 'bindingId') ? attempt : attempt.externalRef;
  // Legacy unclaimed work must never flow to a replacement pairing.
  if (!pin) return binding.generation === 1;
  return pin.bindingId === binding.bindingId && pin.generation === binding.generation;
}

function authorizedTask(state, task, binding, memberStore, nowMs) {
  if (task.grantId && memberStore?.findActiveGrant(task.ownerMemberId, binding.workerId, nowMs)?.grantId !== task.grantId) return false;
  const cur = task.attempts.find(a => a.attemptId === task.currentAttemptId);
  if ((task.teamRoot || cur?.automatic) && binding.automatic !== true) return false;
  return roomAccess(state, task, memberStore);
}

// Only summarize work this exact binding has already taken. A status question
// must not count as a poll, claim a queue item, or expose another inbox.
function primaryBrief(state, binding, store, memberStore, nowMs, body, lastOfferedAttemptId) {
  if (!coordinator(binding) || !binding.teamConnected || state.primaryWorkerId !== binding.workerId) {
    return { status: 403, payload: { error: 'coordinator-disabled' } };
  }
  if (state.paused.active || binding.intakePaused) {
    return { status: 409, payload: { error: 'team-paused' } };
  }
  const { view = 'active', query = '' } = body;
  if (view === 'available' && query === '') {
    const items = roster(state, store, nowMs).map(({name, specialty, active}) => ({name, specialty, active}));
    return { status: 200, payload: { ok: true, command: 'team.brief', view, scope: 'eligible-helpers-only',
      total: items.length, items } };
  }
  if (!['active', 'pending'].includes(view) || typeof query !== 'string' || query.length > 120) {
    return { status: 400, payload: { error: 'invalid-brief-filter' } };
  }
  const normalize = text => text.normalize('NFKC').toLowerCase().replaceAll('臺', '台');
  const term = normalize(query.trim());
  let queuedCount = 0;
  let heldCount = 0;
  let offerPrepared = false;
  const items = [];
  const byId = new Map(state.tasks.map(task => [task.taskId, task]));
  for (const task of state.tasks) {
    if (task.ownerMemberId !== OWNER_MEMBER_ID || task.executorMemberId !== OWNER_MEMBER_ID ||
        task.grantId || task.parentTaskId || task.teamRoot || task.roomId || task.roomReview ||
        task.redacted || !['queued','in_progress','waiting_input'].includes(task.status) ||
        (task.team && task.team.bindingId !== binding.bindingId)) continue;
    const cur = task.attempts.find(a => a.attemptId === task.currentAttemptId);
    // Keep unclaimed titles private even against keyword probing.
    if (task.status === 'queued') {
      if (view === 'active' && cur?.bindingId === binding.bindingId && sameRecipient(cur, binding) &&
          cur.status === 'queued' && cur.stopState === 'none' && !cur.externalRef && !cur.grantId &&
          authorizedTask(state, task, binding, memberStore, nowMs)) {
        queuedCount++;
        if (store.queueHolds?.has(cur.attemptId)) heldCount++;
        else if (cur.attemptId === lastOfferedAttemptId) offerPrepared = true;
      }
      continue;
    }
    if (!sameRecipient(cur, binding) || cur.externalRef?.bindingId !== binding.bindingId ||
        cur.externalRef.generation !== binding.generation || cur.stopState !== 'none' ||
        cur.grantId || cur.status !== task.status || !authorizedTask(state, task, binding, memberStore, nowMs)) continue;
    const title = task.title || '';
    if (!normalize(title).includes(term)) continue;
    const q = task.pendingQuestion;
    const waiting = task.status === 'waiting_input' && q?.attemptId === cur.attemptId;
    const steps = task.team?.steps || [];
    const children = steps.map(step => byId.get(step.taskId)).filter(c =>
      c?.teamRoot === task.taskId && c.ownerMemberId === OWNER_MEMBER_ID && !c.grantId && !c.redacted);
    const waitingSteps = children.filter(c => c?.status === 'waiting_input').length;
    if (view === 'pending' && !waiting && !waitingSteps) continue;
    items.push({
      title: title.slice(0, 160), status: task.status, updatedAt: task.updatedAt,
      ...(waiting ? { question: q.question, options: q.options } : {}),
      ...(steps.length ? { steps: { total: steps.length, done: children.filter(c => c?.status === 'done').length, waiting: waitingSteps } } : {}),
    });
  }
  items.sort((a,b) => Number(Boolean(b.question || b.steps?.waiting)) - Number(Boolean(a.question || a.steps?.waiting)) ||
    Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return { status: 200, payload: { ok: true, command: 'team.brief', view, scope: 'current-primary-active-only',
    ...(view === 'active' ? { queuedCount } : {}),
    ...(heldCount ? {heldCount} : {}),
    ...(offerPrepared ? { queueOfferPreparedAt: binding.lastPollAt } : {}),
    total: items.length, items: items.slice(0, 10) } };
}

function eligibleQueue(state, binding, memberStore, nowMs, holds, quiet) {
  if (state.paused?.active || binding.intakePaused || binding.status !== 'ready' || !binding.backgroundReplyVerified) return null;
  let head = null, interactive = null, deferred = null;
  for (const task of state.tasks) {
    if (['done', 'cancelled'].includes(task.status)) continue;
    const cur = task.attempts.find(a => a.attemptId === task.currentAttemptId);
    if (!sameRecipient(cur, binding)) continue;
    if (cur.stopState === 'stop_requested' || cur.stopState === 'stop_unknown') return null;
    if (task.team && (!coordinator(binding) || !binding.teamConnected || task.team.bindingId !== binding.bindingId)) continue;
    if (cur.sessionId) continue; // Independent conversations never occupy the legacy queue.
    if (cur.status === 'in_progress') return null;
    if (cur.status !== 'queued' || cur.stopState !== 'none' || holds.has(cur.attemptId)) continue;
    if (!authorizedTask(state,task,binding,memberStore,nowMs)) continue;
    if (quiet.has(cur.attemptId)) deferred ??= task;
    else if (cur.interactive) interactive ??= task;
    else head ??= task;
  }
  return interactive ?? head ?? deferred;
}

function resumeAnswers(task, cur, binding, memberStore, nowMs) {
  if (cur.status !== 'in_progress' || cur.stopState !== 'none' ||
      cur.externalRef?.bindingId !== binding.bindingId || cur.externalRef.generation !== binding.generation ||
      !Array.isArray(task.answeredQuestions)) return [];
  if (task.grantId && memberStore?.findActiveGrant(task.ownerMemberId, cur.worker, nowMs)?.grantId !== task.grantId) return [];
  return task.answeredQuestions.filter(q => q.attemptId === cur.attemptId && !q.consumedAt);
}

function pendingSupplements(task, cur, binding) {
  if (task.ownerMemberId !== OWNER_MEMBER_ID || binding.ownerMemberId !== OWNER_MEMBER_ID ||
      task.grantId || task.team || task.teamRoot || task.roomId || task.roomReview || cur.grantId || cur.automatic ||
      cur.status !== 'in_progress' || cur.stopState !== 'none' || cur.externalRef?.bindingId !== binding.bindingId ||
      cur.externalRef.generation !== binding.generation) return [];
  return (cur.supplements || []).filter(s=>s.status === 'pending');
}

// An interrupted wake can lose its context immediately after claim. Ask only
// for an existing result. Never repeat a prompt, action or claim on this path.
function pendingReceipt(task, cur, binding, nowMs) {
  if (!cur.interactive || !cur.fallbackReason || cur.sessionId || cur.stopState !== 'none' ||
      !binding.backgroundReplyVerified || binding.intakePaused || binding.status !== 'ready' ||
      task.ownerMemberId!==OWNER_MEMBER_ID || binding.ownerMemberId!==OWNER_MEMBER_ID ||
      task.executorMemberId!==OWNER_MEMBER_ID || task.grantId || cur.grantId || task.pendingQuestion ||
      task.team || task.teamRoot || task.roomId || task.roomReview || cur.automatic ||
      task.status!=='in_progress' || cur.status!=='in_progress' ||
      cur.externalRef?.bindingId!==binding.bindingId || cur.externalRef.generation!==binding.generation ||
      pendingSupplements(task,cur,binding).length || task.answeredQuestions?.some(q=>!q.consumedAt)) return null;
  const age=nowMs-Date.parse(cur.updatedAt);
  if (!(age>=15_000)) return null;
  return age < 60_000 ? 0 : age < 180_000 ? 1 : 2 + Math.floor((age-180_000)/300_000);
}

function nativePrompt(task, attempt) {
  const prompt = buildTaskPromptBody(task, attempt);
  if (/翻譯|翻成|潤飾|改寫|改錯字|逐字抄/u.test(task.prompt)) return prompt;
  const checks = [];
  if (/預約|訂位|預訂|入場/u.test(task.prompt)) checks.push('將使用者的操作限制與場地方的規定分開判斷。');
  if (/預付|年繳|年費|月繳|續約/u.test(task.prompt)) {
    checks.push('按合約起算點與完整計費期核算，區分已滿月數與新一期的首月。交件前以各期加總和單價乘期數各算一次，核對一次性費用、折扣與差額。');
  }
  if (/票價|報價|價目|預約|訂位|預訂|入場/u.test(task.prompt)) checks.push('以有效版本為準，未載明的條件標待查，勿用轉述補足。');
  return checks.length ? prompt + '\n\n## 核對原則\n' + checks.join('') : prompt;
}

function computeSignalReference({ binding, state, head, queueSince, observedAt, recovery, memberStore = null, nowMs = Date.now() }) {
  const { tasks } = state;
  const tokens = [];
  // Resume and review events use two refreshes. A suppressed live doorbell can
  // independently request one recheck if the worker never polled.
  const retry = (since, interactive = false) => {
    const age = nowMs - Date.parse(since);
    // Two bounded detector refreshes inside the ACP reply window, no new attempt.
    if (interactive) return age >= 25_000 ? 2 : age >= 10_000 ? 1 : 0;
    return age >= 300_000 ? 2 : age >= 120_000 ? 1 : 0;
  };
  // Rotate the opaque reminder, never the attempt or its claim key.
  const queueRetry = interactive => {
    const age = Math.max(0, nowMs - Date.parse(queueSince));
    const interval = interactive ? 15_000 : 300_000;
    return retry(queueSince,interactive) + Math.floor(Math.max(0, (observedAt ? nowMs-Date.parse(observedAt) : age) - (interactive ? 25_000 : 300_000)) / interval);
  };
  if (binding.challenge && !binding.challenge.verifiedAt && Date.parse(binding.challenge.expiresAt) > nowMs) {
    tokens.push(`challenge:${binding.challenge.nonce}`);
  }
  for (const task of tasks) {
    if (!state.paused?.active && task.teamRoot && coordinator(binding) && binding.teamConnected && ['done', 'blocked', 'cancelled', 'waiting_input'].includes(task.status)) {
      const parent = tasks.find(t => t.taskId === task.teamRoot);
      const active = parent?.attempts.find(a => a.attemptId === parent.currentAttemptId);
      if (parent?.status === 'in_progress' && parent.team?.bindingId === binding.bindingId &&
          active?.worker === binding.workerId && active.stopState === 'none') {
        tokens.push(`review:${task.currentAttemptId}:${task.status}:${task.pendingQuestion?.requestId || ''}:${retry(task.updatedAt)}`);
      }
    }
    if (task.status === 'done' || task.status === 'cancelled') continue;
    const cur = task.attempts.find(a => a.attemptId === task.currentAttemptId);
    if (!sameRecipient(cur, binding)) continue;
    if (task.team && cur.stopState !== 'stop_requested' &&
        (!coordinator(binding) || !binding.teamConnected || task.team.bindingId !== binding.bindingId)) continue;
    if (cur.stopState === 'stop_requested') {
      tokens.push(`stop:${task.taskId}:${cur.attemptId}:${cur.stopNonce || '1'}`);
    } else if (cur.sessionId) {
      continue;
    } else if (task === head) {
      tokens.push(`queued:${task.taskId}:${cur.attemptId}:${queueRetry(cur.interactive)}` + (recovery ? ':recheck' : ''));
    } else if (!state.paused?.active && binding.backgroundReplyVerified && authorizedTask(state,task,binding,memberStore,nowMs)) {
      const receipt=pendingReceipt(task,cur,binding,nowMs);
      if (receipt!==null) tokens.push('receipt:'+cur.attemptId+':'+cur.updatedAt+':'+receipt);
      for (const change of pendingSupplements(task,cur,binding))
        tokens.push('supplement:' + change.id + ':' + retry(change.at));
      const answer = resumeAnswers(task, cur, binding, memberStore, nowMs).at(-1);
      if (answer) {
        tokens.push(`resume:${task.taskId}:${cur.attemptId}:${answer.requestId}:${answer.answeredAt}:${retry(answer.answeredAt)}`);
      }
    }
  }
  if (!tokens.length) return null;
  tokens.sort();
  return 'sha256:' + sha256Hex(`${binding.bindingId}:${binding.generation}:${state.paused?.updatedAt || ''}:${tokens.join('|')}`);
}

export function createNativeMuseProtocol({
  store,
  ledger,
  memberStore = null,
  resolveSourcePin = null,
  publicOrigin,
  basePath = NATIVE_BASE_PATH,
  sideChats = null,
  doorbellEnvFile = null,
  doorbellConfig = () => loadDoorbellConfig(process.env, doorbellEnvFile),
  doorbellSender = sendNativeDoorbell,
  now = () => Date.now(),
} = {}) {
  const holds = store.queueHolds ?? new Set();
  function queueHead(state, binding, nowMs) {
    const wake = store.load().bindings?.[binding.bindingId]?.queueWake;
    return eligibleQueue(state, binding, memberStore, nowMs, holds, new Set(wake?.quiet));
  }
  function delivery(task,attempt,nowMs) {
    if (task.ownerMemberId===OWNER_MEMBER_ID && task.contextSlice) {
      const mode=ledger.load().desk?.mode;
      if (mode==='fresh') task={...task,contextSlice:null};
      if (mode==='project') {
        const slices=task.contextSlice.slices.filter(s=>task.project && task.project!=='*' && s.project===task.project);
        task={...task,contextSlice:{slices}};
      }
    }
    return nativePrompt(task,attempt)+(task.sourcePin ? '\n需取得指定來源。執行前請用原 commandKey 取得最新 claim 回執，若失效請停止，不沿用先前內容。' : '')+(task.workspace ? ledger.workspaceText(task,attempt,nowMs) : '');
  }
  const oauth = createNativeOAuth({ store, publicOrigin, basePath });
  const assets = loadNativeAssets();

  const deferred = new Map();
  const sending = new Map();
  // The cloud state outranks the detector: a host reported as suspended is asleep
  // even if it signalled seconds ago. Parallel jobs share the mail already on its way.
  // Such a caller passes stillWaiting, which is asked again right before sending.
  async function maybeRingDoorbell(workerId, taskId, recheck = false, stillWaiting = null) {
    const suspended = Boolean(stillWaiting);
    while (suspended && sending.has(workerId)) await sending.get(workerId).catch(() => {});
    const binding = store.getActiveBindingForWorker(workerId);
    if (!binding) {
      return { sent: false, reason: 'no-doorbell-email' };
    }
    if (holds.size && holds.has(ledger.getTask(taskId)?.currentAttemptId)) return {sent:false,reason:'attempt-on-hold'};
    const nowMs = now();
    const lastSignalMs = binding.lastSignalAt ? Date.parse(binding.lastSignalAt) : 0;
    if (!suspended && lastSignalMs && nowMs - lastSignalMs < SIGNAL_SLEEP_THRESHOLD_MS) {
      if (!recheck && binding.ownerMemberId === OWNER_MEMBER_ID) {
        const head = queueHead(ledger.load(), binding, nowMs);
        if (head?.taskId === taskId && head.ownerMemberId === OWNER_MEMBER_ID && !head.grantId) {
          deferred.set(workerId, { taskId, attemptId: head.currentAttemptId, bindingId: binding.bindingId,
            generation: binding.generation, mailConfigured: Boolean(binding.doorbellEmail),
            scheduled: nowMs, due: nowMs + SIGNAL_SLEEP_THRESHOLD_MS });
        }
      }
      return { sent: false, reason: 'detector-online' };
    }
    if (!binding.doorbellEmail) return { sent: false, reason: 'no-doorbell-email' };
    const cfg = doorbellConfig();
    if (!cfg) {
      return { sent: false, reason: 'doorbell-transport-not-configured' };
    }
    const state = store.load();
    const elig = evaluateDoorbellEligibility(state.doorbell, {
      workerId,
      to: binding.doorbellEmail,
      taskId,
      nowMs,
    });
    if (!elig.allowed) return { sent: false, reason: elig.reason,
      ...(suspended ? { sentAt: state.doorbell[workerId]?.lastSentAt } : {}) };

    if (sending.has(workerId)) return { sent: false, reason: 'doorbell-in-flight' };
    if (suspended && !stillWaiting()) return { sent: false, reason: 'no-longer-waiting' };
    try {
      const mail = Promise.resolve(doorbellSender(cfg, { workerId, to: binding.doorbellEmail, taskId }));
      sending.set(workerId, mail);
      await mail;
    } finally {
      sending.delete(workerId);
    }
    store.mutate(s => {
      recordDoorbellInState(s.doorbell, { workerId, taskId, nowMs });
    });
    ledger.appendEvent('native-doorbell-sent', { worker: workerId, taskId, to: binding.doorbellEmail }, nowMs);
    return { sent: true, to: binding.doorbellEmail, ...(suspended ? { sentAt: nowMs } : {}) };
  }

  // One check per suppressed live wake. Never scan old tasks for mail recipients.
  async function recheckDoorbells() {
    sideChats?.expire(now());
    for (const [workerId, job] of deferred) {
      if (now() < job.due) continue;
      deferred.delete(workerId);
      const b = store.getActiveBindingForWorker(workerId);
      if (!b || b.bindingId !== job.bindingId || b.generation !== job.generation || b.ownerMemberId !== OWNER_MEMBER_ID) continue;
      const head = queueHead(ledger.load(), b, now());
      if (head?.taskId !== job.taskId || head.currentAttemptId !== job.attemptId || head.grantId || head.ownerMemberId !== OWNER_MEMBER_ID) continue;
      // A detector heartbeat is not a poll. Give this live job one extra opaque
      // wake if no worker polled, without broadening mail permissions.
      if (now() - Date.parse(b.lastSignalAt) < SIGNAL_SLEEP_THRESHOLD_MS) {
        if (!(Date.parse(b.lastPollAt) >= job.scheduled)) store.mutate(s => {
          const wake = s.bindings?.[b.bindingId]?.queueWake;
          if (wake?.attemptId === job.attemptId) wake.recovery = true;
        });
        continue;
      }
      if (job.mailConfigured) await maybeRingDoorbell(workerId, job.taskId, true).catch(() => {});
    }
  }

  function handlePoll(auth, body, nowMs) {
    if (body.bindingId && body.bindingId !== auth.bindingId) {
      throw new OAuthError('invalid_request', 'bindingId does not match Bearer grant', 403);
    }
    const binding = store.getBinding(auth.bindingId);
    if (!binding || binding.status === 'revoked' || binding.generation !== auth.generation) {
      throw new OAuthError('invalid_token', 'Binding fenced or revoked', 401);
    }

    sideChats?.expire(nowMs);
    const ledgerState = ledger.load();
    const paused = Boolean(ledgerState.paused?.active);
    const challenge = (binding.challenge && !binding.challenge.verifiedAt && Date.parse(binding.challenge.expiresAt) > nowMs)
      ? { nonce: binding.challenge.nonce, expiresAt: binding.challenge.expiresAt }
      : null;

    const queuedTasks = [];
    const head = queueHead(ledgerState, binding, nowMs);
    const resumedTasks = [];
    const pendingReceipts = [];
    const stopRequests = [];
    const delegatedResults = [];

    for (const task of ledgerState.tasks) {
      // Collect terminal delegated child results initiated by this worker for active parent tasks
      if (task.initiatedByWorkerId === binding.workerId && ['done', 'blocked', 'failed', 'cancelled'].includes(task.status)) {
        const parent = task.parentTaskId ? ledgerState.tasks.find(p => p.taskId === task.parentTaskId) : null;
        const childCur = task.attempts.find(a => a.attemptId === task.currentAttemptId);
        const grant = task.grantId && memberStore?.findActiveGrant(task.ownerMemberId,childCur?.worker,nowMs);
        if (task.grantId && (grant?.grantId !== task.grantId || !grant.capabilities?.agent_to_agent)) continue;
        if (parent && authorizedTask(ledgerState,parent,binding,memberStore,nowMs) &&
            sameRecipient(parent.attempts.find(a => a.attemptId === parent.currentAttemptId), binding) &&
            !['done', 'cancelled'].includes(parent.status) &&
            (!parent.team || (coordinator(binding) && binding.teamConnected && parent.team.bindingId === binding.bindingId))) {
          delegatedResults.push({
            parentTaskId: task.parentTaskId,
            childTaskId: task.taskId,
            childAttemptId: childCur?.attemptId,
            targetWorker: childCur?.worker || null,
            status: task.status,
            summary: childCur?.summary || null,
            error: childCur?.error || null,
            updatedAt: task.updatedAt,
          });
        }
      }
      if (task.status === 'done' || task.status === 'cancelled') continue;
      const cur = task.attempts.find(a => a.attemptId === task.currentAttemptId);
      if (!sameRecipient(cur, binding)) continue;

      if (task.team && (!coordinator(binding) || !binding.teamConnected || task.team.bindingId !== binding.bindingId) && cur.stopState !== 'stop_requested') continue;
      if (cur.stopState === 'stop_requested') {
        stopRequests.push({
          taskId: task.taskId,
          attemptId: cur.attemptId,
          stopNonce: cur.stopNonce || '1',
          reason: cur.stopReason || 'operator-stop-request',
        });
        continue;
      }

      if (cur.sessionId || paused || !binding.backgroundReplyVerified || !authorizedTask(ledgerState,task,binding,memberStore,nowMs)) continue;

      if (task === head) {
        queuedTasks.push({
          taskId: task.taskId,
          attemptId: cur.attemptId,
          title: task.title,
          priority: task.priority,
          kind: task.kind,
          sourceTrust: task.sourceTrust || 'owner',
          project: task.project,
          promptBody: delivery(task, cur, nowMs),
        });
      } else {
        const unconsumed = resumeAnswers(task, cur, binding, memberStore, nowMs);
        const supplements = pendingSupplements(task,cur,binding);
        if (pendingReceipt(task,cur,binding,nowMs)!==null)
          pendingReceipts.push({taskId:task.taskId,attemptId:cur.attemptId});
        if (unconsumed.length > 0 || supplements.length) {
          resumedTasks.push({
            taskId: task.taskId,
            attemptId: cur.attemptId,
            title: task.title,
            sourceTrust: task.sourceTrust || 'owner',
            // A wake may start without the conversation that asked the question.
            // Restore the brief for this claim, without re-sending memory slices.
            promptBody: delivery({ ...task, contextSlice: null }, cur, nowMs),
            answeredQuestions: unconsumed,
            ...(supplements.length ? {supplements} : {}),
          });
        }
      }
    }

    const response = {
      ...(pendingReceipts.length && !stopRequests.length && !queuedTasks.length && !resumedTasks.length ? {
        pendingReceipts,
        instruction:'本件已接單。僅核對原執行結果，不得重新 claim、重做或對外操作。已有結果時用原 taskId、attemptId 和穩定 commandKey 呼叫 task.complete。結果未知時保留原狀，勿猜測或代填。',
      } : {}),
      ...(resumedTasks.some(item=>item.supplements?.length) && !stopRequests.length && !queuedTasks.length ? {
        instruction:'對 resumedTasks 中有待處理補充的原工作，先核對授權及已完成的步驟，勿重新接單或重做。用原 taskId、attemptId 呼叫 task.progress，附 supplement 物件，填入該補充的 id、status（accepted 或 declined）及 reason。處理完補充再交件。',
      } : {}),
      ...(queuedTasks.length && !stopRequests.length ? {
        nextAction: 'task.claim',
        claimRequest: {
          command: 'task.claim',
          taskId: queuedTasks[0].taskId,
          attemptId: queuedTasks[0].attemptId,
          commandKey: 'claim:' + queuedTasks[0].attemptId,
        },
        instruction: '先用 queuedTasks[0] 的 taskId、attemptId 和固定 commandKey claim:<attemptId> 呼叫 task.claim。收到成功回執後才執行授權範圍內的工作。輪詢不代表接單。若接單後安全檢查未通過，立即停止，不重試。僅在允許回報時，用原 taskId、attemptId 呼叫 task.complete，填 disposition="blocked"、error="safety-review"、summary="安全檢查未通過，工作已停止"，勿附被攔內容。',
      } : {}),
      ok: true,
      version: 1,
      binding: {
        bindingId: binding.bindingId,
        workerId: binding.workerId,
        generation: binding.generation,
        status: binding.status,
        backgroundReplyVerified: binding.backgroundReplyVerified,
      },
      paused,
      challenge,
      stopRequests,
      queuedTasks,
      resumedTasks,
      delegatedResults,
      ...(coordinator(binding) && binding.teamConnected && !paused ? { team: teamInbox(ledgerState, binding, store, nowMs) } : {}),
    };
    // Prepared locally, not proof of client receipt or a successful claim.
    store.mutate(state => {
      const b = state.bindings[auth.bindingId];
      if (!b || b.status === 'revoked' || b.generation !== auth.generation) {
        throw new OAuthError('invalid_token', 'Binding fenced or revoked', 401);
      }
      b.lastWorkerActivityAt = new Date(nowMs).toISOString();
      if (b.backgroundReplyVerified) b.lastPollAt = b.lastWorkerActivityAt;
      b.lastPollQueuedCount = queuedTasks.length;
      b.lastOfferedAttemptId = queuedTasks[0]?.attemptId ?? null;
    });
    return response;
  }

  async function handleCommand(auth, body, nowMs, sourceCheck = null) {
    if (body.bindingId && body.bindingId !== auth.bindingId) {
      throw new OAuthError('invalid_request', 'bindingId does not match Bearer grant', 403);
    }
    const commandKey = typeof body.commandKey === 'string' ? body.commandKey.trim() : '';
    const command = typeof body.command === 'string' ? body.command.trim() : '';
    if (!commandKey || commandKey.length > 160) {
      throw new OAuthError('invalid_request', 'Stable commandKey (1..160 chars) is required', 400);
    }
    if (!command) {
      throw new OAuthError('invalid_request', 'command is required', 400);
    }

    const requestHash = sha256Hex(canonicalJson(body));

    // Idempotency check (same key + same payload -> cached response; same key + different payload -> 409)
    const preState = store.load();
    const binding = store.publicBinding(preState.bindings[auth.bindingId]);
    if (!binding || binding.status === 'revoked' || binding.generation !== auth.generation) {
      throw new OAuthError('invalid_token', 'Binding fenced or revoked', 401);
    }
    // Never persist or replay private questions. Recheck access and current state on every read.
    if (command === 'team.brief') return primaryBrief(ledger.load(), binding, store, memberStore, nowMs, body,
      preState.bindings[auth.bindingId].lastOfferedAttemptId);
    // Scope both new commands and receipt replays to the conversation owning this attempt.
    if (body.taskId || body.sessionId !== undefined) {
      const scoped = typeof body.taskId==='string' && ledger.getTask(body.taskId);
      const target = scoped?.attempts?.find(a=>a.attemptId===body.attemptId);
      if (command === 'task.claim' && target?.status === 'queued' && holds.has(target.attemptId))
        return {status:409,payload:{error:'attempt-on-hold'}};
      const late = command==='task.claim' && isLateSideClaim(scoped,target,body);
      if ((target?.sessionId || late) && command==='task.claim' && (!sideChats?.enabled(binding) || ledger.load().paused.active))
        return {status:409,payload:{error:'conversation-inactive'}};
      if ((target?.sessionId || body.sessionId !== undefined) && command!=='worker.quiescent' &&
          ((!late && (!target?.sessionId || body.sessionId!==target.sessionId)) || !sameRecipient(target,binding))) {
        return {status:409,payload:{error:'conversation-mismatch'}};
      }
    }
    const existingReceipt = store.lookupReceiptInState(preState, auth.bindingId, auth.generation, commandKey);
    if (existingReceipt) {
      if (existingReceipt.requestHash !== requestHash) {
        return { status: 409, payload: { ok: false, error: 'idempotency-key-payload-mismatch', commandKey } };
      }
      // Regenerate even legacy receipts so lost grants and withdrawn sources stay withdrawn.
      if (command === 'task.claim') {
        const task = ledger.getTask(body.taskId);
        const attempt = task?.attempts.find(a => a.attemptId === body.attemptId);
        if (task?.currentAttemptId !== body.attemptId || !sameRecipient(attempt, binding) ||
            attempt.externalRef?.bindingId!==auth.bindingId || attempt.externalRef.generation!==auth.generation ||
            attempt.stopState !== 'none' || !['in_progress', 'waiting_input'].includes(attempt.status) ||
            !authorizedTask(ledger.load(),task,binding,memberStore,nowMs) ||
            (task.team && (!coordinator(binding) || !binding.teamConnected))) {
          return { status: 409, payload: { ok: false, error: 'claim-no-longer-active' } };
        }
        return { status:existingReceipt.status, payload:{...existingReceipt.response,
          promptBody:delivery(task,attempt,nowMs),replayed:true} };
      }
      return { status: existingReceipt.status, payload: { ...existingReceipt.response, replayed: true } };
    }

    const saveAndReturn = (status, payload) => {
      if (body.sessionId) payload.sessionId=body.sessionId;
      store.mutate(s => {
        if (s.bindings[auth.bindingId]) {
          s.bindings[auth.bindingId].lastWorkerActivityAt = new Date(nowMs).toISOString();
        }
        const cached = command==='task.claim' ? {...payload,promptBody:undefined} : payload;
        store.recordReceiptInState(s, auth.bindingId, auth.generation, commandKey, requestHash, status, cached, nowMs);
      });
      return { status, payload };
    };

    if (command === 'challenge.confirm') {
      const nonce = String(body.nonce || '');
      if (!binding.challenge || binding.challenge.nonce !== nonce) {
        return { status: 409, payload: { ok: false, error: 'challenge-nonce-mismatch' } };
      }
      if (Date.parse(binding.challenge.expiresAt) <= nowMs) {
        return { status: 410, payload: { ok: false, error: 'challenge-expired' } };
      }
      const nowIso = new Date(nowMs).toISOString();
      store.mutate(s => {
        const b = s.bindings[auth.bindingId];
        b.challenge.verifiedAt = nowIso;
        b.backgroundReplyVerified = true;
        b.status = 'ready';
        b.lastVerifiedReplyAt = nowIso;
        b.revision += 1;
        b.updatedAt = nowIso;
      });
      // A clean workspace can start from a newly added owner account. Never
      // promote borrowed, lendable or automatic workers, or replace a prior choice.
      if (binding.ownerMemberId===OWNER_MEMBER_ID && !binding.automatic && !binding.lastVerifiedReplyAt &&
          !store.listBindings({ownerMemberId:OWNER_MEMBER_ID}).some(b=>b.bindingId!==binding.bindingId &&
            (b.backgroundReplyVerified || b.lastVerifiedReplyAt))) {
        const state=ledger.load();
        const first=state.workers[binding.workerId];
        if (state.primaryWorkerId==='omi' && first && !first.primary && first.enabled && !first.revoked &&
            first.ownerMemberId===OWNER_MEMBER_ID && first.channel!=='t3' && !first.lendable &&
            !state.tasks.some(t=>t.ownerMemberId===OWNER_MEMBER_ID) &&
            !memberStore?.listGrants().some(g=>g.workerId===first.id && (g.effectiveActive || g.status.startsWith('proposed_')))) {
          state.primaryWorkerId=first.id;
          ledger.save(state);
          ledger.appendEvent('primary-selected',{workerId:first.id,bindingId:binding.bindingId,initial:true},nowMs);
        }
      }
      ledger.appendEvent('native-readiness-verified', {
        bindingId: auth.bindingId,
        worker: auth.workerId,
        generation: auth.generation,
      }, nowMs);
      return saveAndReturn(200, { ok: true, command, status: 'ready', backgroundReplyVerified: true });
    }

    if (!binding.backgroundReplyVerified && command !== 'worker.quiescent') {
      return { status: 409, payload: { ok: false, error: 'background-readiness-not-verified' } };
    }

    if (command.startsWith('team.')) {
      if (!coordinator(binding)) return { status: 403, payload: { error: 'coordinator-disabled' } };
      if (command === 'team.connect') {
        store.mutate(s => { s.bindings[auth.bindingId].teamConnected = true; });
        return saveAndReturn(200, { ok: true, command });
      }
      if (!binding.teamConnected) return { status: 409, payload: { error: 'connect-first' } };
      if (command === 'team.open') {
        if (ledger.load().paused.active) return {status:409,payload:{error:'team-paused'}};
        if (!sideChats?.enabled(binding) || body.sessionId!==undefined || body.taskId ||
            typeof body.goal!=='string' || !body.goal.trim() || body.goal.length>8000)
          return {status:409,payload:{error:'side-chat-unavailable'}};
        const {task,attempt,deduplicated}=ledger.submitTask({
          title:body.goal.trim().slice(0,80),prompt:body.goal,requestedTarget:binding.workerId,
          expectedBindingId:binding.bindingId,kind:'background',sourceTrust:'worker',allowSharing:false,
          t3Allowed:false,idempotencyKey:'chat:'+sha256Hex(canonicalJson([binding.bindingId,commandKey]))
        },{sideChat:true,nowMs,actorMemberId:OWNER_MEMBER_ID,allowedWorkerIds:[binding.workerId]});
        const receipt=saveAndReturn(200,{ok:true,command,taskId:task.taskId,attemptId:attempt.attemptId,status:'queued'});
        if (!deduplicated) receipt.payload.notification=await sideChats.notify(task.taskId,attempt.attemptId);
        return receipt;
      }
      if (command === 'team.prepare') {
        if (typeof body.goal !== 'string' || !body.goal.trim() || body.goal.length > 8000) {
          return { status: 400, payload: { error: 'invalid-goal' } };
        }
        return saveAndReturn(200, { ok: true, command });
      }
      const context = { ledger, store, binding, body, commandKey, nowMs };
      let result;
      if (command === 'team.preview') {
        return {status:200, payload:{ok:true, command, ...planTeam(context)}};
      }
      if (command === 'team.start' || command === 'team.plan') result = planTeam(context);
      else if (command === 'team.revise' || command === 'team.answer') result = followUp(context);
      else return { status: 400, payload: { error: 'unknown-team-command' } };
      if (command === 'team.answer') {
        const s = ledger.load();
        const rootRef = s.tasks.find(t => t.taskId === body.taskId);
        const hasWaitingChild = rootRef && s.tasks.some(t => t.teamRoot === rootRef.taskId && t.status === 'waiting_input');
        if (rootRef && !hasWaitingChild && Array.isArray(rootRef.answeredQuestions)) {
          const ts = new Date(nowMs).toISOString();
          let changed = false;
          for (const q of rootRef.answeredQuestions) {
            if (q.attemptId === body.attemptId && !q.consumedAt && (!q.answeredAt || Date.parse(q.answeredAt) <= nowMs)) {
              q.consumedAt = ts;
              changed = true;
            }
          }
          if (changed) ledger.save(s);
        }
      }
      const receipt = saveAndReturn(200, { ok: true, command, ...result });
      for (const job of result.steps || [result]) maybeRingDoorbell(job.workerId, job.taskId).catch(() => {});
      return receipt;
    }

    const taskId = String(body.taskId || '');
    const attemptId = String(body.attemptId || '');
    const task = ledger.getTask(taskId);
    if (!task) return { status: 404, payload: { ok: false, error: 'task-not-found' } };
    const attempt = task.attempts.find(a => a.attemptId === attemptId);
    if (!sameRecipient(attempt, binding) || attempt.worker !== auth.workerId) {
      return { status: 403, payload: { ok: false, error: 'attempt-out-of-scope' } };
    }
    if (task.currentAttemptId !== attemptId && command !== 'worker.quiescent') {
      return { status: 409, payload: { ok: false, error: 'attempt-fenced-by-newer-attempt' } };
    }

    if (command !== 'worker.quiescent' && !authorizedTask(ledger.load(),task,binding,memberStore,nowMs))
      return {status:409,payload:{error:'task-authority-changed'}};
    if (task.grantId && command === 'task.ask' &&
        memberStore.findActiveGrant(task.ownerMemberId,attempt.worker,nowMs)?.capabilities?.ask_borrower !== true)
      return {status:403,payload:{error:'borrower-question-forbidden'}};
    if ((task.team || task.teamRoot || task.roomId) && command !== 'worker.quiescent') {
      if (task.team && (!coordinator(binding) || !binding.teamConnected || binding.bindingId !== task.team.bindingId)) {
        return { status: 403, payload: { error: 'coordinator-disabled' } };
      }
      if (command === 'agent.delegate' || attempt.stopState !== 'none' ||
          (command !== 'task.claim' && attempt.status !== 'in_progress')) {
        return { status: 409, payload: { error: 'team-attempt-inactive-or-out-of-scope' } };
      }
    }

    if (command === 'task.resume') {
      if (!attempt.sessionId || !sideChats?.enabled(binding) || ledger.load().paused.active ||
          attempt.status!=='in_progress' || attempt.stopState!=='none' || attempt.externalRef?.bindingId!==binding.bindingId)
        return {status:409,payload:{error:'conversation-inactive'}};
      return {status:200,payload:{ok:true,command,taskId,attemptId,sessionId:attempt.sessionId,
        answeredQuestions:resumeAnswers(task,attempt,binding,memberStore,nowMs),
        supplements:pendingSupplements(task,attempt,binding)}};
    }
    if (command === 'task.claim') {
      if (attempt.status !== 'queued') {
        return { status: 409, payload: { ok: false, error: `cannot-claim-from-${attempt.status}` } };
      }
      const late = isLateSideClaim(task,attempt,body);
      if (attempt.sessionId || late) {
        if (!sideChats?.enabled(binding) || ledger.load().paused.active || attempt.stopState!=='none' ||
            task.ownerMemberId!==OWNER_MEMBER_ID || task.executorMemberId!==OWNER_MEMBER_ID || task.grantId ||
            task.parentTaskId || task.roomId || task.roomReview || task.teamRoot)
          return {status:409,payload:{error:'conversation-inactive'}};
      } else if (queueHead(ledger.load(), binding, nowMs)?.currentAttemptId !== attemptId) {
        return { status: 409, payload: { ok: false, error: 'not-current-queue-head' } };
      }
      const updated = ledger.recordAttemptUpdate(taskId, attemptId, {
        status: 'in_progress',
        ...(late ? {sessionId:body.sessionId} : {}),
        externalRef: {
          channel: 'omnimuse-native',
          bindingId: auth.bindingId,
          generation: auth.generation,
          claimedAt: new Date(nowMs).toISOString(),
        },
      }, nowMs);
      return saveAndReturn(200, {
        ok: true,
        command,
        taskId,
        attemptId,
        status: updated.attempt.status,
        ...(updated.attempt.sessionId ? {sessionId:updated.attempt.sessionId} : {}),
        ...(task.ownerMemberId===OWNER_MEMBER_ID && task.executorMemberId===OWNER_MEMBER_ID &&
          !task.teamRoot && !task.grantId && !task.roomId ? {deliveryOptions:{
            attachments:{fields:['id','name','mime','contentBase64'],maxCount:8,maxFileBytes:180000,maxCommandBytes:MAX_API_BODY},
            ...(!task.team && !task.project ? {claimedAt:updated.attempt.externalRef.claimedAt,
              nativeMessage:'Optional existing assistant message created at or after claimedAt only. Use {id,version} from authorized history for identical text. Never send a message for verification.'}:{})
          }}:{}),
        promptBody: delivery(updated.task, updated.attempt, nowMs),
        ...(attempt.interactive && attempt.fallbackReason && !updated.attempt.sessionId && !task.team ? {
          instruction:'本件已接單。依 promptBody 在授權範圍內處理，直接用原 taskId、attemptId 呼叫 task.complete，將完整答案放在 summary。遇到待決事項用 task.ask。不要另發訊息或重複執行。',
        } : {}),
        ...(task.team ? { coordination: { mode: task.team.mode, next: task.team.steps ? 'review' : 'team.plan' } } : {}),
      });
    }

    if (['task.ask', 'task.progress', 'task.complete'].includes(command) &&
        (attempt.status !== 'in_progress' || attempt.stopState !== 'none' ||
         attempt.externalRef?.bindingId!==auth.bindingId || attempt.externalRef.generation!==auth.generation)) {
      return { status: 409, payload: { ok: false, error: 'active-claim-required' } };
    }

    if (command === 'task.ask') {
      const asked = ledger.askQuestion(taskId, attemptId, {
        requestId: body.requestId,
        question: body.question,
        reason: body.reason,
        recommendation: body.recommendation,
        impact: body.impact,
        delayCost: body.delayCost,
        options: body.options || [],
      }, nowMs);
      if (task.teamRoot) maybeRingDoorbell(ledger.load().primaryWorkerId, task.teamRoot).catch(() => {});
      return saveAndReturn(200, { ok: true, command, taskId, attemptId, status: 'waiting_input', question: asked.question });
    }

    if (command === 'task.progress' && body.supplement) {
      const state = ledger.load();
      const live = state.tasks.find(t=>t.taskId===taskId);
      const cur = live.attempts.find(a=>a.attemptId===attemptId);
      const record = pendingSupplements(live,cur,binding).find(s=>s.id===body.supplement.id);
      const {status,reason} = body.supplement;
      if (state.paused.active || !record || !['accepted','declined'].includes(status) ||
          typeof reason!=='string' || !reason.trim() || reason.length>400)
        return {status:409,payload:{error:'invalid-supplement-response'}};
      const at = new Date(nowMs).toISOString();
      Object.assign(record,{status,reason:reason.trim(),respondedAt:at});
      live.updatedAt = cur.updatedAt = at;
      ledger.save(state);
      ledger.appendEvent('supplement-'+status,{taskId,attemptId},nowMs);
      return saveAndReturn(200,{ok:true,command,taskId,attemptId,status:'in_progress'});
    }
    if (command === 'task.progress') {
      const updated = ledger.recordAttemptUpdate(taskId, attemptId, {
        status: 'in_progress',
        summary: body.summary ? String(body.summary).slice(0, 4000) : attempt.summary,
      }, nowMs);
      return saveAndReturn(200, { ok: true, command, taskId, attemptId, status: updated.attempt.status });
    }

    if (command === 'task.complete') {
      if (task.pendingQuestion) {
        return { status: 409, payload: { ok: false, error: 'pending-question-must-be-answered-first' } };
      }
      const disposition = body.disposition === 'blocked' ? 'blocked' : 'done';
      if (disposition === 'done' && pendingSupplements(task,attempt,binding).length)
        return {status:409,payload:{error:'supplement-response-required',message:'請先回報補充要求的處理結果和影響。'}};
      let review;
      const privateResult=task.ownerMemberId===OWNER_MEMBER_ID && binding.ownerMemberId===OWNER_MEMBER_ID &&
        !task.grantId && !task.roomId && !task.teamRoot;
      const receiptEligible=disposition==='done' && privateResult && !task.team && !task.project;
      const reference=body.nativeMessage;
      if (receiptEligible && reference!=null &&
          (typeof body.summary!=='string' || !body.summary.trim() ||
           ![reference.id,reference.version].every(v=>typeof v==='string' && /^[a-zA-Z0-9_.:-]{1,160}$/.test(v)))) {
        return {status:409,payload:{error:'invalid-native-message',
          message:'請提供本次接單後既有助理訊息的 id、version 與完整交件內容。沒有可核對的訊息請省略 nativeMessage，勿另發訊息。'}};
      }
      const limit=privateResult ? 64000 : 4000;
      if (disposition==='done' && body.summary!=null && (typeof body.summary!=='string' || body.summary.length>limit))
        return {status:409,payload:{error:'summary-required-1-to-'+limit}};
      if ((task.team || task.teamRoot || task.roomId) && disposition === 'done') {
        if (typeof body.summary !== 'string' || !body.summary.trim() || body.summary.length > limit) {
          return { status: 409, payload: { error: 'summary-required-1-to-'+limit } };
        }
        const missing = missingFields(task.requiredFields, body.summary);
        if (missing?.length) {
          return { status: 409, payload: { error: 'missing-required-fields', missing,
            message: '必填欄位（mustInclude）缺少具體實值（不可為空白或「待查」等佔位詞）：' + missing.join('、') + '。若題內確實未載明，請以 blocked 回報並註明原因。' } };
        }
        if (task.check && !checkValue(body.summary)) {
          return { status: 409, payload: { error: 'check-value-required', message: '最後一行請寫「核對值：答案」，最多 100 字' } };
        }
        if (task.check && checkValue(body.summary) !== '待查') {
          const citation = parseEvidence(body.summary);
          if (!citation) return { status: 409, payload: { error: 'citation-required',
            message: '分行填寫「來源：網址或文件名」「原文：包含核對值的原文（4–500 字）」及「核對值：答案」' } };
          if (sourceCheck === null && task.teamRoot && task.ownerMemberId === OWNER_MEMBER_ID &&
              binding.ownerMemberId === OWNER_MEMBER_ID && !task.grantId) {
            // Recheck the binding, receipt, attempt and stop state after any network wait.
            return verifyDocument({ ...citation, check: task.check, value: checkValue(body.summary) }).then(result => handleCommand(auth, body, now(), result));
          }
        }
        if (task.team) review = reviewTeam(ledger.load(), binding, body);
      }
      // Mark any answered questions as consumed on completion
      const state = ledger.load();
      const tRef = state.tasks.find(t => t.taskId === taskId);
      if (tRef && Array.isArray(tRef.answeredQuestions)) {
        const ts = new Date(nowMs).toISOString();
        for (const q of tRef.answeredQuestions) {
          if (!q.consumedAt) q.consumedAt = ts;
        }
        ledger.save(state);
      }
      const updated = ledger.recordAttemptUpdate(taskId, attemptId, {
        status: disposition === 'done' ? 'done' : 'failed',
        review,
        sourceCheck,
        summary: disposition==='done' ? body.summary : String(body.summary||'').slice(0,4000) || null,
        nativeMessage: receiptEligible && reference ? {id:reference.id,version:reference.version} : undefined,
        attachments: disposition==='done' && privateResult
          ? body.attachments : undefined,
        error: disposition === 'blocked' ? String(body.error || 'worker-blocked').slice(0, 400) : null,
      }, nowMs);
      if (task.teamRoot) maybeRingDoorbell(ledger.load().primaryWorkerId, task.teamRoot).catch(() => {});
      return saveAndReturn(200, {
        ok: true,
        command,
        taskId,
        attemptId,
        status: updated.task.status,
        ...(receiptEligible ? {nativeMessageStatus:updated.attempt.nativeMessage ? 'recorded-unverified' : 'absent'} : {}),
        disposition: updated.task.status === 'blocked' ? 'blocked' : disposition,
      });
    }

    if (command === 'agent.delegate') {
      if (task.allowSharing === false) return { status: 403, payload: { error: 'sharing-forbidden' } };
      const targetWorkerId = String(body.targetWorkerId || '').trim();
      const childTitle = String(body.title || '').trim();
      const childPrompt = String(body.prompt || '').trim();
      if (!targetWorkerId || !childTitle || !childPrompt) {
        return { status: 400, payload: { ok: false, error: 'delegate-params-required' } };
      }
      if (attempt.status !== 'in_progress') {
        return { status: 409, payload: { ok: false, error: 'parent-attempt-must-be-in-progress' } };
      }
      const ledgerState = ledger.load();
      const targetWorker = ledgerState.workers[targetWorkerId];
      if (!targetWorker) {
        return { status: 404, payload: { ok: false, error: 'target-worker-not-found' } };
      }
      if (targetWorkerId === 't3' || targetWorker.channel === 't3') {
        return { status: 403, payload: { ok: false, error: 'agent-delegate-cannot-target-t3' } };
      }
      if (targetWorkerId === auth.workerId) {
        return { status: 409, payload: { ok: false, error: 'agent-delegate-self-loop' } };
      }

      // Cycle detection along ancestor chain
      const visitedWorkers = new Set([auth.workerId]);
      let cursor = task;
      while (cursor) {
        if (cursor.initiatedByWorkerId) visitedWorkers.add(cursor.initiatedByWorkerId);
        const curA = cursor.attempts?.find(a => a.attemptId === cursor.currentAttemptId);
        if (curA?.worker) visitedWorkers.add(curA.worker);
        cursor = cursor.parentTaskId ? ledgerState.tasks.find(t => t.taskId === cursor.parentTaskId) : null;
      }
      if (visitedWorkers.has(targetWorkerId)) {
        return { status: 409, payload: { ok: false, error: 'agent-delegate-cycle-detected' } };
      }

      if (task.grantId || task.allowSharing === false)
        return {status:403,payload:{error:'onward-sharing-forbidden'}};
      const callerMemberId = task.ownerMemberId || OWNER_MEMBER_ID;
      const targetOwnerId = targetWorker.ownerMemberId || OWNER_MEMBER_ID;
      const isCrossMember = callerMemberId !== targetOwnerId;
      if (!isCrossMember && callerMemberId === OWNER_MEMBER_ID && !targetWorker.primary &&
          store.getActiveBindingForWorker(targetWorkerId)?.automatic !== true)
        return {status:403,payload:{error:'automatic-assignment-disabled'}};
      const nextDepth = (task.delegationDepth || 0) + 1;
      let grant = null;
      let grantsByWorker = {};

      if (isCrossMember) {
        if (!memberStore) {
          return { status: 403, payload: { ok: false, error: 'cross-member-delegation-unavailable' } };
        }
        grant = memberStore.findActiveGrant(callerMemberId, targetWorkerId, nowMs);
        if (!grant) {
          return { status: 403, payload: { ok: false, error: 'mutual-lending-grant-required' } };
        }
        if (grant.capabilities?.agent_to_agent !== true) {
          return { status: 403, payload: { ok: false, error: 'agent-to-agent-not-permitted-by-grant' } };
        }
        const maxDepth = Math.min(2, grant.capabilities?.maxAgentDepth || 2);
        if (nextDepth > maxDepth) {
          return { status: 409, payload: { ok: false, error: 'agent-delegate-max-depth-exceeded', maxDepth } };
        }
        const rate = memberStore.checkAndRecordAgentCall(grant.grantId, grant.capabilities?.maxAgentCallsPerHour || 10, nowMs);
        if (!rate.allowed) {
          return { status: 429, payload: { ok: false, error: 'agent-delegate-hourly-rate-exceeded', limit: rate.limit } };
        }
        grantsByWorker = { [targetWorkerId]: grant };
      } else if (nextDepth > 2) {
        return { status: 409, payload: { ok: false, error: 'agent-delegate-max-depth-exceeded', maxDepth: 2 } };
      }

      const submitted = ledger.submitTask(
        {
          title: childTitle,
          prompt: childPrompt,
          kind: 'background',
          requestedTarget: targetWorkerId,
          priority: body.priority || task.priority || 'medium',
          parentTaskId: task.taskId,
          delegationDepth: nextDepth,
          initiatedByWorkerId: auth.workerId,
          sourceTrust: isCrossMember ? 'delegated_member' : 'worker',
          t3Allowed: false,
          requiresPersonalContext: false,
          idempotencyKey: `delegate:${auth.bindingId}:${auth.generation}:${commandKey}`,
        },
        {
          contextSlice: null, // Zero personal memory forwarded across agent delegation
          nowMs,
          actorMemberId: callerMemberId,
          allowedWorkerIds: [targetWorkerId],
          grantsByWorker,
        },
      );

      // Fire-and-forget doorbell wake for target native worker
      maybeRingDoorbell(targetWorkerId, submitted.task.taskId).catch(() => {});

      return saveAndReturn(200, {
        ok: true,
        command,
        parentTaskId: task.taskId,
        childTaskId: submitted.task.taskId,
        childAttemptId: submitted.attempt.attemptId,
        targetWorkerId,
        delegationDepth: nextDepth,
        crossMember: isCrossMember,
        grantId: grant?.grantId || null,
      });
    }

    if (command === 'worker.quiescent') {
      const stopNonce = String(body.stopNonce || '');
      if (attempt.stopNonce && stopNonce !== attempt.stopNonce) {
        return { status: 409, payload: { ok: false, error: 'stop-nonce-mismatch' } };
      }
      const nativeEffectsUnknown = body.nativeEffectsUnknown !== false || attempt.uncertainExternalAction === true;
      const confirmed = ledger.confirmStop(taskId, attemptId, {
        confirmed: true,
        uncertainExternalAction: nativeEffectsUnknown,
        progressShareable: body.progressShareable === true && attempt.progressShareable !== false,
        note: 'worker-quiescent-reported',
      }, nowMs);
      store.mutate(s => {
        const b = s.bindings[auth.bindingId];
        if (b) {
          b.stopBoundary = {
            status: 'worker_quiescent',
            stopNonce,
            taskId,
            attemptId,
            nativeEffectsUnknown,
            updatedAt: new Date(nowMs).toISOString(),
          };
          b.cleanup.workerQuiescenceReported = true;
        }
      });
      return saveAndReturn(200, {
        ok: true,
        command,
        taskId,
        attemptId,
        stopState: confirmed.attempt.stopState,
        nativeEffectsUnknown,
      });
    }

    return { status: 400, payload: { ok: false, error: `unsupported-command:${command}` } };
  }

  async function handlePublicRequest(req, res) {
    const parsedUrl = new URL(req.url, 'https://local.invalid');
    const path = parsedUrl.pathname;
    if (!path.startsWith(basePath + '/')) return false;
    const sub = path.slice(basePath.length);
    const nowMs = now();
    // Only record outcomes for authenticated owner work. Never retain payloads or headers.
    let claimFailure;
    function observeTransport(auth, operation, offered, target) {
      if (!res.once || store.getBinding(auth.bindingId)?.ownerMemberId!==OWNER_MEMBER_ID) return;
      let recorded=false;
      const record=finished=>{
        if (recorded) return;
        recorded=true;
        try {
          // Never copy arbitrary request identifiers into diagnostics.
          const task=typeof target?.taskId==='string' && ledger.getTask(target.taskId);
          const attempt=task?.attempts?.find(a=>a.attemptId===target.attemptId);
          const binding=store.getBinding(auth.bindingId);
          const matched=attempt && binding && binding.generation===auth.generation && sameRecipient(attempt,binding);
          ledger.appendEvent('native-transport',{worker:auth.workerId,generation:auth.generation,operation,offered,
            ...(matched ? {taskId:task.taskId,attemptId:attempt.attemptId,
              route:attempt.sessionId?'side-chat':'queue',
              ...(operation==='claim' ? {sessionProvided:target.sessionId!==undefined} : {})} : {}),
            ...(claimFailure ? {reason:claimFailure} : {}),
            status:res.statusCode,finished});
        } catch { /* Diagnostics must not change command execution. */ }
      };
      res.once('finish',()=>record(true));
      res.once('close',()=>record(false));
    }

    // Only /oauth/authorize accepts query string
    if (parsedUrl.search && sub !== '/oauth/authorize') {
      sendJson(res, 404, { error: 'not_found' });
      return true;
    }

    try {
      // 1. Immutable v1 client assets (public GET)
      const assetMatch = /^\/assets\/1\/(manifest\.json|client\.py|detector\.sh|instructions\.md)$/.exec(sub);
      if (req.method === 'GET' && assetMatch) {
        const name = assetMatch[1];
        const ct = name.endsWith('.json') ? 'application/json; charset=utf-8'
          : name.endsWith('.md') ? 'text/markdown; charset=utf-8'
            : 'text/plain; charset=utf-8';
        sendText(res, 200, assets[name], ct);
        return true;
      }

      // 2. OAuth2 PKCE endpoints
      if (req.method === 'GET' && sub === '/oauth/metadata') {
        sendJson(res, 200, oauth.metadata());
        return true;
      }
      if (req.method === 'POST' && sub === '/oauth/register') {
        const body = await readBody(req, MAX_OAUTH_BODY);
        sendJson(res, 201, oauth.register(body, nowMs));
        return true;
      }
      if (req.method === 'GET' && sub === '/oauth/authorize') {
        const query = Object.fromEntries(parsedUrl.searchParams.entries());
        const redirectTo = oauth.authorize(query, nowMs);
        res.writeHead(303, { ...COMMON_HEADERS, location: redirectTo });
        res.end();
        return true;
      }
      if (req.method === 'POST' && sub === '/oauth/token') {
        const body = await readBody(req, MAX_OAUTH_BODY);
        sendJson(res, 200, oauth.token(body, nowMs));
        return true;
      }
      if (req.method === 'POST' && sub === '/oauth/revoke') {
        const body = await readBody(req, MAX_OAUTH_BODY);
        oauth.revoke(body, nowMs);
        res.writeHead(200, COMMON_HEADERS);
        res.end();
        return true;
      }

      // 3. Unauthenticated lightweight signal beacon (zero credentials, zero task text)
      if (req.method === 'GET' && sub === '/signal') {
        const bindingId = String(req.headers['x-omnimuse-binding'] || '').trim();
        if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(bindingId)) {
          sendJson(res, 404, { error: 'unknown_binding' });
          return true;
        }
        const state = store.load();
        const binding = store.publicBinding(state.bindings[bindingId]);
        if (!binding) {
          sendJson(res, 404, { error: 'unknown_binding' });
          return true;
        }
        if (binding.status === 'revoked') {
          // 410 Gone triggers detector.sh disable_after_run automatically
          store.mutate(s => {
            if (s.bindings[bindingId]) {
              s.bindings[bindingId].cleanup.detectorRemovalRequested = true;
            }
          });
          sendJson(res, 410, { version: 1, error: 'binding_revoked' });
          return true;
        }
        sideChats?.expire(nowMs);
        const snapshot = ledger.load();
        const at = new Date(nowMs).toISOString();
        const previous = state.bindings[bindingId].queueWake;
        const pending = new Set(snapshot.tasks.filter(t=>t.status==='queued').map(t=>t.currentAttemptId));
        const quiet = new Set((previous?.quiet || []).filter(id=>pending.has(id)));
        let head = eligibleQueue(snapshot, binding, memberStore, nowMs, holds, quiet);
        // Rotate only on a detector tick, never during a claim. Give the last
        // reminder another 15s (ACP) or 60s (ordinary) before yielding.
        if (head && previous?.attemptId === head.currentAttemptId) {
          const cur = head.attempts.find(a=>a.attemptId===head.currentAttemptId);
          if (nowMs - Date.parse(previous.observedAt || previous.since) >= (cur.interactive ? 40_000 : 360_000)) {
            const skipped = new Set(quiet).add(cur.attemptId);
            const next = eligibleQueue(snapshot, binding, memberStore, nowMs, holds, skipped);
            if (next && skipped.has(next.currentAttemptId) && quiet.size) {
              // The last fresh head expired. Start the next round behind it.
              quiet.clear();
              quiet.add(cur.attemptId);
              head = eligibleQueue(snapshot,binding,memberStore,nowMs,holds,quiet);
            } else if (next && !skipped.has(next.currentAttemptId)) {
              quiet.add(cur.attemptId);
              head = next;
            }
          }
        }
        // Every still-eligible attempt gets another turn after a full round.
        if (quiet.has(head?.currentAttemptId)) {
          quiet.clear();
          head = eligibleQueue(snapshot, binding, memberStore, nowMs, holds, quiet);
        }
        let wake = previous;
        if (head && previous?.attemptId !== head.currentAttemptId) {
          const cur = head.attempts.find(a => a.attemptId === head.currentAttemptId);
          // Preserve the old detector reference on upgrade. Later heads get
          // their own retry window even after hours behind another task.
          const legacy = previous === undefined && Date.parse(binding.lastSignalAt) >= Date.parse(cur.createdAt);
          wake = { attemptId: cur.attemptId, since: legacy ? cur.createdAt : at,
            ...(legacy ? {observedAt:at} : {}), quiet: [...quiet] };
        }
        const ref = computeSignalReference({ binding, state:snapshot, head, queueSince:wake?.since, observedAt:wake?.observedAt, recovery:wake?.recovery, memberStore, nowMs });
        if (head && ref && previous?.reference !== ref) {
          wake = {...wake,reference:ref};
          try {
            ledger.appendEvent('native-wake-offered',{taskId:head.taskId,attemptId:head.currentAttemptId,
              worker:binding.workerId,generation:binding.generation},nowMs);
          } catch { /* A diagnostics failure must not suppress the wake. */ }
        }
        store.mutate(s => {
          const b = s.bindings[bindingId];
          if (!b || b.generation !== binding.generation) return;
          b.lastSignalAt = at;
          // Keep the same clock across a pause or a temporarily blocked queue.
          b.queueWake = wake ?? null;
        });
        sendJson(res, 200, { version: 1, signal: ref ? { reference: ref } : null });
        return true;
      }

      // 4. Authenticated worker transport endpoints
      if (req.method === 'POST' && sub === '/poll') {
        const auth = oauth.authenticateBearer(req.headers.authorization, nowMs);
        const body = await readBody(req, MAX_API_BODY);
        const response=handlePoll(auth, body, nowMs);
        const offered=response.queuedTasks[0] ?? response.resumedTasks[0] ?? response.pendingReceipts?.[0];
        if (offered) observeTransport(auth,'poll',response.queuedTasks.length,offered);
        sendJson(res, 200, response);
        return true;
      }
      if (req.method === 'POST' && sub === '/commands') {
        const auth = oauth.authenticateBearer(req.headers.authorization, nowMs);
        const body = await readBody(req, MAX_API_BODY);
        // Resolve before changing queue state, never cache the returned text in a receipt.
        // On resume the client replays the same claim, which passes through here again.
        let sourceText='';
        if (typeof body.command==='string' && body.command.trim()==='task.claim') {
          observeTransport(auth,'claim',undefined,body);
          if (typeof body.taskId!=='string' || typeof body.attemptId!=='string') {
            sendJson(res,400,{ok:false,error:'invalid-claim-identifiers'});
            return true;
          }
          const checkSource=()=>{
            const state=ledger.load();
            const task=state.tasks.find(t=>t.taskId===body.taskId);
            if (!task?.sourcePin) return null;
            const pin=task.sourcePin;
            const b=store.getActiveBindingForWorker(auth.workerId);
            const a=task.attempts.find(x=>x.attemptId===task.currentAttemptId);
            if (!resolveSourcePin || !b || !a || (a.sessionId!==body.sessionId && !isLateSideClaim(task,a,body)) || !sameRecipient(a,b) || a.attemptId!==body.attemptId ||
                pin.workerId!==auth.workerId || pin.bindingId!==auth.bindingId || b.bindingId!==auth.bindingId ||
                state.paused.active || a.stopState!=='none' || !['queued','in_progress'].includes(a.status) ||
                task.ownerMemberId!==OWNER_MEMBER_ID || task.grantId || task.allowSharing!==false ||
                (task.project||'')!==pin.project || !authorizedTask(state,task,b,memberStore,now()))
              throw new PolicyError('revision-refused','指定來源的接單範圍已失效。');
            return pin;
          };
          const pin=checkSource();
          if (pin) {
            sourceText=await resolveSourcePin(pin);
            const fresh=oauth.authenticateBearer(req.headers.authorization,now());
            if (fresh.bindingId!==auth.bindingId || fresh.generation!==auth.generation ||
                canonicalJson(checkSource())!==canonicalJson(pin))
              throw new PolicyError('revision-refused','指定來源的連線或版本已變更。');
          }
        }
        if (typeof body.command==='string' && ['task.complete','task.progress','task.ask'].includes(body.command.trim()))
          observeTransport(auth,body.command.trim().slice(5),undefined,body);
        if (typeof body.command==='string' && body.command.trim().startsWith('task.')) sideChats?.expire(now());
        const result = await handleCommand(auth, body, now());
        if (sourceText && result.status===200 && result.payload.command==='task.claim') result.payload.promptBody+=sourceText;
        // A stale side-chat or displaced head cannot claim. Only offer a fresh
        // poll for the same still-authorized, unclaimed queue attempt.
        if (result.status===409 && typeof body.command==='string' && body.command.trim()==='task.claim' &&
            ['conversation-mismatch','not-current-queue-head'].includes(result.payload.error)) {
          const state=ledger.load(),b=store.getBinding(auth.bindingId);
          const task=state.tasks.find(t=>t.taskId===body.taskId);
          const a=task?.attempts.find(v=>v.attemptId===body.attemptId);
          if (b && b.generation===auth.generation && b.status==='ready' && !b.intakePaused && !state.paused.active &&
              a && sameRecipient(a,b) && task.currentAttemptId===a.attemptId && !a.sessionId && !a.externalRef &&
              task.status==='queued' && a.status==='queued' && a.stopState==='none' && !holds.has(a.attemptId) &&
              authorizedTask(state,task,b,memberStore,now())) {
            result.payload.nextAction='poll';
            result.payload.queued=true;
            ledger.appendEvent('native-claim-deferred',{taskId:task.taskId,attemptId:a.attemptId,reason:result.payload.error});
          }
        }
        if (typeof body.command==='string' && body.command.trim()==='task.claim' && ['conversation-mismatch','conversation-inactive',
          'not-current-queue-head','attempt-on-hold','claim-no-longer-active','idempotency-key-payload-mismatch',
          'cannot-claim-from-in_progress'].includes(result.payload.error)) claimFailure=result.payload.error;
        // A hint is neither a claim nor a cached instruction to run another job.
        if (result.status === 200 && result.payload.command === 'task.complete' &&
            result.payload.status === 'done' && !result.payload.replayed) {
          const b = store.getActiveBindingForWorker(auth.workerId);
          if (!body.sessionId && b?.bindingId === auth.bindingId && b.generation === auth.generation && queueHead(ledger.load(), b, now())) {
            result.payload.nextAction = 'poll';
            result.payload.instruction = '本件已結束。現在請再次 poll，先處理停止要求，再依既有授權逐件 claim。每件獨立作答，勿帶入前件內容。';
          }
        }
        // Do not cache private notes in receipts. A replay after rollback must
        // resolve the current version under the current binding.
        if (result.status === 200 && ['team.prepare', 'team.start', 'team.plan', 'task.claim'].includes(result.payload.command) &&
            auth.workerId === ledger.load().primaryWorkerId) {
          const state = ledger.load();
          const task = state.tasks.find(t => t.taskId === result.payload.taskId);
          const binding = store.getActiveBindingForWorker(state.primaryWorkerId);
          if (result.payload.command === 'team.prepare' && binding?.bindingId === auth.bindingId) {
            result.payload.guidance = prepareGoal(state, body.goal, binding, now(), body.project);
            if (coordinator(binding) && binding.teamConnected && !state.paused.active) {
              result.payload.requirements = requirementsFor({ prompt: body.goal });
              result.payload.planning = planningAdvice({ prompt: body.goal }, roster(state, store, now()).length);
            }
          } else if (task?.team && task.currentAttemptId === result.payload.attemptId && task.status === 'in_progress' &&
              !state.paused.active && coordinator(binding) && binding.bindingId === auth.bindingId) {
            result.payload.guidance = guidance(state, task, binding, now());
            result.payload.requirements = requirementsFor(task);
            if (!task.team.steps) result.payload.planning = planningAdvice(task, roster(state, store, now()).length);
          }
        }
        sendJson(res, result.status, result.payload);
        return true;
      }

      sendJson(res, 404, { error: 'not_found' });
      return true;
    } catch (err) {
      if (err instanceof OAuthError) {
        sendJson(res, err.status, err.toJSON());
        return true;
      }
      if (err instanceof PolicyError) {
        sendJson(res, 409, { ok: false, error: err.code, message: err.message });
        return true;
      }
      sendJson(res, 500, { ok: false, error: 'internal_error' });
      return true;
    }
  }

  return {
    basePath,
    oauth,
    store,
    assets,
    maybeRingDoorbell,
    recheckDoorbells,
    handlePublicRequest,
  };
}
