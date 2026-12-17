// Public HTTP controller for invited friend members (/app and /api/member/v1/*).
// Enforces HttpOnly SameSite=Strict session cookies, strict Origin CSRF checks,
// namespace isolation (tasks/notes/workers), hard T3 prohibition, mutual lending grants,
// and transparent break-glass inspection notices & consent.

import { invitationsFor, submitReview } from './collaboration.mjs';
import { OWNER_MEMBER_ID, PolicyError, decideRoute } from './policy.mjs';
import { canAutoAssign } from './native/team.mjs';
import { sliceMemory } from './memory.mjs';
import { buildNativeSetupInstruction } from './native/assets.mjs';
import { renderMemberPortalPage } from './member-ui.mjs';

export const MEMBER_COOKIE_NAME = 'omnimuse_member_session';
const MAX_BODY_BYTES = 128 * 1024;
const COMMON_HEADERS = Object.freeze({
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
});
const JSON_HEADERS = Object.freeze({
  ...COMMON_HEADERS,
  'content-type': 'application/json; charset=utf-8',
});

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { ...JSON_HEADERS, ...extraHeaders });
  res.end(JSON.stringify(payload));
}

export function parseCookies(cookieHeader = '') {
  const out = {};
  for (const part of String(cookieHeader || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function buildSessionCookie(token, { secure = true, maxAgeSec = 30 * 24 * 3600 } = {}) {
  const parts = [
    `${MEMBER_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function buildClearCookie({ secure = true } = {}) {
  const parts = [
    `${MEMBER_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

async function readJsonBody(req) {
  const cl = Number(req.headers['content-length'] || 0);
  if (cl > MAX_BODY_BYTES) {
    throw new PolicyError('payload-too-large', 'Request body exceeds 128 KiB limit');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new PolicyError('payload-too-large', 'Request body exceeds 128 KiB limit');
    }
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new PolicyError('invalid-json', 'Malformed JSON request body');
  }
}

function errorStatus(err) {
  if (!(err instanceof PolicyError)) return 500;
  if (err.code === 'payload-too-large') return 413;
  if (err.code === 'rate-limited') return 429;
  if (['task-not-found', 'attempt-not-found', 'note-not-found', 'grant-not-found', 'inspection-not-found', 'unknown-worker', 'unknown-target'].includes(err.code)) return 404;
  if (['task-forbidden', 'grant-forbidden', 'inspection-forbidden', 't3-cannot-be-lent', 't3-permission-denied', 'worker-not-lendable', 'worker-not-owned-by-lender', 'worker-forbidden'].includes(err.code)) return 403;
  if (['route-refused', 'revision-refused', 'handoff-refused', 'grant-already-exists', 'grant-revoked', 'grant-expired', 'already-approved', 'worker-already-exists', 'inspection-not-pending', 'attempt-already-done'].includes(err.code)) return 409;
  return 400;
}

export function createMemberHandler({
  ledger,
  memberStore,
  native,
  nativeStore,
  publicOrigin,
  secureCookie = true,
  allowedOrigins = null,
} = {}) {
  const normalizedPublicOrigin = String(publicOrigin || 'https://muse.omnikit.dpdns.org').replace(/\/+$/, '');
  const originSet = new Set(Array.isArray(allowedOrigins) && allowedOrigins.length ? allowedOrigins : [normalizedPublicOrigin]);

  function checkCsrfOrigin(req) {
    if (req.method === 'GET' || req.method === 'HEAD') return true;
    const origin = req.headers.origin;
    if (!origin) return false;
    return originSet.has(origin.replace(/\/+$/, ''));
  }

  function getClientKey(req) {
    return String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown')
      .split(',')[0]
      .trim();
  }

  function requireSession(req) {
    const cookies = parseCookies(req.headers.cookie);
    const raw = cookies[MEMBER_COOKIE_NAME];
    const auth = memberStore.authenticateSession(raw);
    if (!auth) return null;
    return { ...auth, rawToken: raw };
  }

  async function handlePublicMemberRequest(req, res) {
    const parsedUrl = new URL(req.url, 'https://local.invalid');
    const path = parsedUrl.pathname;

    if ((req.method === 'GET' || req.method === 'HEAD') && path === '/app') {
      if (req.method === 'HEAD') {
        res.writeHead(200, { ...COMMON_HEADERS, 'content-type': 'text/html; charset=utf-8' });
        res.end();
        return true;
      }
      renderMemberPortalPage(res);
      return true;
    }

    if (!path.startsWith('/api/member/v1/')) {
      return false;
    }

    const sub = path.slice('/api/member/v1'.length);

    if (req.method !== 'GET' && req.method !== 'HEAD' && !checkCsrfOrigin(req)) {
      sendJson(res, 403, { ok: false, error: 'origin-not-allowed', message: 'Invalid request origin' });
      return true;
    }

    try {
      if (req.method === 'GET' && sub === '/session') {
        const session = requireSession(req);
        sendJson(res, 200, { ok: true, authenticated: Boolean(session) });
        return true;
      }

      // 1. Public invite / relogin redemption (rate limited)
      if (req.method === 'POST' && sub === '/redeem') {
        const body = await readJsonBody(req);
        const result = memberStore.redeemInvite({
          code: body.code,
          displayName: body.displayName,
          clientKey: getClientKey(req),
        });
        ledger.appendEvent('member-session-issued', {
          memberId: result.member.memberId,
          sessionId: result.sessionId,
        });
        sendJson(
          res,
          200,
          { ok: true, member: result.member, expiresAt: result.expiresAt },
          { 'set-cookie': buildSessionCookie(result.sessionToken, { secure: secureCookie }) },
        );
        return true;
      }

      if (req.method === 'POST' && sub === '/logout') {
        const cookies = parseCookies(req.headers.cookie);
        const raw = cookies[MEMBER_COOKIE_NAME];
        if (raw) memberStore.revokeSessionToken(raw);
        sendJson(res, 200, { ok: true }, { 'set-cookie': buildClearCookie({ secure: secureCookie }) });
        return true;
      }

      // All remaining endpoints require a valid, active member session cookie
      const session = requireSession(req);
      if (!session) {
        sendJson(res, 401, { ok: false, error: 'unauthorized', message: 'Valid member session required' });
        return true;
      }
      const { memberId, member } = session;

      if (req.method === 'POST' && sub === '/reviews') {
        const body = await readJsonBody(req);
        const active = requireSession(req);
        if (active?.memberId !== memberId) throw new PolicyError('task-forbidden','登入已失效');
        submitReview(ledger,memberId,body,nativeStore);
        sendJson(res,200,{ok:true});
        return true;
      }

      // 2. Member workspace overview
      if (req.method === 'GET' && sub === '/me') {
        const ledgerState = ledger.load();
        const { allowedWorkerIds, grantsByWorker } = memberStore.getAccessibleWorkers(memberId, ledgerState.workers);
        const bindings = nativeStore.listBindings({ ownerMemberId: memberId });
        const bindingsByWorker = new Map();
        for (const b of bindings) {
          if (b.status !== 'revoked' && !bindingsByWorker.has(b.workerId)) {
            bindingsByWorker.set(b.workerId, b);
          }
        }

        const accessibleWorkers = allowedWorkerIds.map(id => {
          const w = ledgerState.workers[id];
          const isOwn = (w.ownerMemberId || OWNER_MEMBER_ID) === memberId;
          const grant = grantsByWorker[id] || null;
          const activeBinding = isOwn ? (bindingsByWorker.get(id) || null) : null;
          const binding = isOwn ? activeBinding : nativeStore.getActiveBindingForWorker(id);
          const ready = canAutoAssign(binding, w.ownerMemberId, ledgerState) &&
            decideRoute({ actorMemberId: memberId, requestedTarget: id, allowedWorkerIds, grantsByWorker,
              sourceTrust: 'member', kind: 'background', t3Allowed: false }, ledgerState).allowed;
          return {
            ready,
            id: w.id,
            label: w.label,
            ownership: isOwn ? 'own' : 'lent',
            ownerMemberId: w.ownerMemberId || OWNER_MEMBER_ID,
            lendable: Boolean(w.lendable),
            enabled: Boolean(w.enabled),
            dailyTaskCap: isOwn ? w.selfBudget?.dailyTaskCap : grant?.dailyTaskCap,
            grantId: grant?.grantId || null,
            grantCapabilities: grant?.capabilities || null,
            grantExpiresAt: grant?.expiresAt || null,
            nativeBindingStatus: activeBinding?.status || null,
            bindingGeneration: binding?.generation ?? null,
            nativeBindingId: activeBinding?.bindingId || null,
            backgroundReplyVerified: Boolean(activeBinding?.backgroundReplyVerified),
          };
        });

        // Minimal directory of lendable workers from other active members (no private tasks/notes exposed)
        const allMembers = memberStore.listMembers().filter(m => m.status === 'active');
        const memberNameById = new Map(allMembers.map(m => [m.memberId, m.displayName]));
        const lendableDirectory = Object.values(ledgerState.workers)
          .filter(w => w.id !== 't3' && w.channel !== 't3' && w.lendable === true && w.enabled && !w.revoked)
          .filter(w => (w.ownerMemberId || OWNER_MEMBER_ID) !== memberId)
          .filter(w => memberNameById.has(w.ownerMemberId || OWNER_MEMBER_ID))
          .map(w => ({
            workerId: w.id,
            label: w.label,
            ownerMemberId: w.ownerMemberId || OWNER_MEMBER_ID,
            ownerName: memberNameById.get(w.ownerMemberId || OWNER_MEMBER_ID),
          }));

        const peers = allMembers
          .filter(m => m.memberId !== memberId)
          .map(m => ({ memberId: m.memberId, displayName: m.displayName, role: m.role }));

        const grants = memberStore.listGrants({ memberId });
        const pendingGrantApprovals = grants.filter(g =>
          (g.status === 'proposed_by_lender' && g.borrowerMemberId === memberId) ||
          (g.status === 'proposed_by_borrower' && g.lenderMemberId === memberId),
        );
        const inspections = memberStore.listInspections({ targetMemberId: memberId });
        const pendingInspections = inspections.filter(i => i.status === 'pending_consent');
        const audit = memberStore.readAudit({ targetMemberId: memberId, limit: 50 });
        const taskInbox = ledger.getAttentionInbox(ledgerState, memberId);
        const tasks = ledger.listTasks({ viewerMemberId: memberId });
        const notes = memberStore.listMemberNotes(memberId).map(n => ({ name: n.name, bytes: n.bytes, updatedAt: n.updatedAt }));

        sendJson(res, 200, {
          ok: true,
          paused: ledgerState.paused,
          member,
          reviews: invitationsFor(ledgerState,memberId,nativeStore),
          unavailableLoans: grants.filter(g=>g.borrowerMemberId===memberId && g.effectiveActive && !g.usable)
            .map(g=>g.workerLabel),
          accessibleWorkers,
          ownBindings: bindings,
          lendableDirectory,
          peers,
          grants,
          pendingGrantApprovals,
          inspections,
          pendingInspections,
          audit,
          attention: {
            ...taskInbox,
            pendingGrantApprovals,
            pendingInspections,
            totalItems: taskInbox.questions.length + taskInbox.blockers.length + pendingGrantApprovals.length + pendingInspections.length,
          },
          tasks,
          notes,
        });
        return true;
      }

      // 3. Member tasks (strictly scoped to memberId)
      if (req.method === 'GET' && sub === '/tasks') {
        const status = parsedUrl.searchParams.get('status') || null;
        sendJson(res, 200, { ok: true, tasks: ledger.listTasks({ status, viewerMemberId: memberId }) });
        return true;
      }

      if (req.method === 'POST' && sub === '/tasks') {
        const body = await readJsonBody(req);
        const ledgerState = ledger.load();
        const { allowedWorkerIds, grantsByWorker } = memberStore.getAccessibleWorkers(memberId, ledgerState.workers);
        // Hard block: friends can never target owner's T3 or request owner's personal context
        if (body.requestedTarget === 't3') {
          throw new PolicyError('t3-permission-denied', 'Friends are not permitted to dispatch tasks to owner T3');
        }
        const candidates = body.live === false ? allowedWorkerIds : allowedWorkerIds.filter(id => {
          const binding = nativeStore.getActiveBindingForWorker(id);
          return canAutoAssign(binding, ledgerState.workers[id]?.ownerMemberId, ledgerState);
        });
        if (body.expectedGrantId !== grantsByWorker[body.requestedTarget]?.grantId)
          throw new PolicyError('route-refused','借用授權已變更，請重新選擇。');
        const memberSources = memberStore.getMemberMemorySources(memberId);
        const borrowing = body.requestedTarget && body.requestedTarget !== 'auto' &&
          ledgerState.workers[body.requestedTarget]?.ownerMemberId !== memberId;
        const contextSlice = borrowing || body.includeMemory === false ? null : sliceMemory({
          project: '*',
          query: `${body.title || ''} ${body.prompt || ''}`,
          maxChars: Number(body.maxChars) || 2400,
          includePersonal: false,
          memberId,
          sources: memberSources,
        });
        const submitted = ledger.submitTask(
          {
            title: body.title,
            prompt: body.prompt,
            kind: body.kind === 'personal' ? 'background' : (body.kind || 'background'),
            requestedTarget: body.requestedTarget || 'auto',
            priority: body.priority || 'medium',
            allowSharing: body.allowSharing,
            requiresFile: body.requiresFile,
            expectedGeneration: body.expectedGeneration,
            includeMemory: body.includeMemory,
            idempotencyKey: body.idempotencyKey || null,
            t3Allowed: false,
            requiresPersonalContext: false,
            sourceTrust: 'member',
          },
          {
            contextSlice,
            actorMemberId: memberId,
            allowedWorkerIds: candidates,
            grantsByWorker,
          },
        );
        let doorbell = null;
        if (body.live !== false && !submitted.deduplicated) {
          const activeNative = nativeStore.getActiveBindingForWorker(submitted.attempt.worker);
          if (activeNative && activeNative.status === 'ready') {
            try {
              doorbell = await native.maybeRingDoorbell(submitted.attempt.worker, submitted.task.taskId);
            } catch (err) {
              doorbell = { sent: false, reason: err?.message || 'doorbell-failed' };
            }
          }
        }
        sendJson(res, 201, { ok: true, doorbell: doorbell ? { sent: Boolean(doorbell.sent) } : null, ...submitted });
        return true;
      }

      const taskActionMatch = /^\/tasks\/([a-zA-Z0-9_-]+)\/(answer|revise|stop-request)$/.exec(sub);
      if (req.method === 'POST' && taskActionMatch) {
        const [, taskId, action] = taskActionMatch;
        const body = await readJsonBody(req);
        const existing = ledger.getTaskForViewer(taskId, { viewerMemberId: memberId });
        if (!existing) throw new PolicyError('task-not-found', `Task not found: ${taskId}`);

        if (action === 'answer') {
          const result = ledger.answerQuestion(taskId, body.requestId, body.answer, Date.now(), { actorMemberId: memberId });
          let doorbell = null;
          if (result.attempt?.worker) {
            try { doorbell = await native.maybeRingDoorbell(result.attempt.worker, taskId); } catch { doorbell = null; }
          }
          sendJson(res, 200, { ok: true, doorbell, ...result });
          return true;
        }
        if (action === 'revise') {
          const ledgerState = ledger.load();
          const { allowedWorkerIds, grantsByWorker } = memberStore.getAccessibleWorkers(memberId, ledgerState.workers);
          const revised = ledger.requestRevision(taskId, {
            baseAttemptId: body.baseAttemptId ?? body.attemptId,
            feedback: body.feedback,
            target: body.target || null,
            t3Allowed: false,
            actorMemberId: memberId,
            allowedWorkerIds,
            grantsByWorker,
          });
          let doorbell = null;
          const activeNative = nativeStore.getActiveBindingForWorker(revised.attempt.worker);
          if (activeNative && activeNative.status === 'ready') {
            try { doorbell = await native.maybeRingDoorbell(revised.attempt.worker, taskId); } catch { doorbell = null; }
          }
          sendJson(res, 200, { ok: true, doorbell, ...revised });
          return true;
        }
        if (action === 'stop-request') {
          const attemptId = body.attemptId || existing.currentAttemptId;
          if (attemptId !== existing.currentAttemptId) throw new PolicyError('attempt-not-found', '請重新整理任務');
          const stopped = ledger.requestStop(taskId, attemptId, body.reason || 'member-stop-request');
          if (stopped.attempt.stopState === 'stop_requested') {
            native.maybeRingDoorbell(stopped.attempt.worker, taskId).catch(() => {});
          }
          sendJson(res, 200, { ok: true, ...stopped });
          return true;
        }
      }

      // 4. Isolated member notes (private memory workspace)
      if (req.method === 'GET' && sub === '/notes') {
        const notes = memberStore.listMemberNotes(memberId).map(n => ({ name: n.name, bytes: n.bytes, updatedAt: n.updatedAt }));
        sendJson(res, 200, { ok: true, notes });
        return true;
      }

      const noteReadMatch = /^\/notes\/([^/]+)$/.exec(sub);
      if (req.method === 'GET' && noteReadMatch) {
        const note = memberStore.readMemberNote(memberId, decodeURIComponent(noteReadMatch[1]));
        sendJson(res, 200, { ok: true, note });
        return true;
      }

      if (req.method === 'POST' && sub === '/notes') {
        const body = await readJsonBody(req);
        const saved = memberStore.saveMemberNote(memberId, body.name, body.content);
        sendJson(res, 201, { ok: true, note: { name: saved.name, bytes: saved.bytes } });
        return true;
      }

      const noteDeleteMatch = /^\/notes\/([^/]+)\/delete$/.exec(sub);
      if (req.method === 'POST' && noteDeleteMatch) {
        const deleted = memberStore.deleteMemberNote(memberId, decodeURIComponent(noteDeleteMatch[1]));
        sendJson(res, 200, { ok: true, ...deleted });
        return true;
      }

      // 5. Member's own native Muse workers (register, pair, revoke, config)
      if (req.method === 'POST' && sub === '/workers') {
        if (!member.allowCustomWorkers) {
          throw new PolicyError('worker-forbidden', 'Custom worker registration is disabled for this account');
        }
        const body = await readJsonBody(req);
        const ledgerState = ledger.load();
        const ownCount = Object.values(ledgerState.workers).filter(w => (w.ownerMemberId || OWNER_MEMBER_ID) === memberId).length;
        if (ownCount >= (member.maxCustomWorkers || 3)) {
          throw new PolicyError('worker-limit-reached', `Maximum ${member.maxCustomWorkers || 3} workers allowed`);
        }
        const slug = String(body.slug || body.id || 'muse')
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 20) || 'muse';
        const shortMem = memberId.replace(/^mem_/, '').slice(0, 6);
        const workerId = `m-${shortMem}-${slug}`;
        const label = String(body.label || `${member.displayName} 的 Muse`).trim().slice(0, 60);
        const created = ledger.registerWorker({
          id: workerId,
          label,
          ownerMemberId: memberId,
          lendable: body.lendable !== false,
          dailyTaskCap: Number.isInteger(Number(body.dailyTaskCap)) ? Number(body.dailyTaskCap) : 40,
        });
        sendJson(res, 201, { ok: true, worker: created });
        return true;
      }

      const workerActionMatch = /^\/workers\/([a-z0-9_-]+)\/(pair|revoke|config)$/.exec(sub);
      if (req.method === 'POST' && workerActionMatch) {
        const [, workerId, action] = workerActionMatch;
        const body = await readJsonBody(req);
        const ledgerState = ledger.load();
        const w = ledgerState.workers[workerId];
        if (!w || (w.ownerMemberId || OWNER_MEMBER_ID) !== memberId) {
          throw new PolicyError('worker-forbidden', `You do not own worker: ${workerId}`);
        }
        if (action === 'pair') {
          const doorbellEmail = body.doorbellEmail ? String(body.doorbellEmail).trim() : null;
          const { binding, ticket } = nativeStore.createPairing({
            workerId,
            workerLabel: w.label,
            ownerMemberId: memberId,
            doorbellEmail,
          });
          const setupInstruction = buildNativeSetupInstruction({
            publicOrigin: normalizedPublicOrigin,
            bindingId: binding.bindingId,
            workerId: binding.workerId,
            workerLabel: binding.workerLabel,
            ticket,
          });
          ledger.appendEvent('native-pairing-created', {
            bindingId: binding.bindingId,
            worker: binding.workerId,
            ownerMemberId: memberId,
            generation: binding.generation,
          });
          sendJson(res, 201, { ok: true, binding, setupInstruction, expiresAt: binding.ticketExpiresAt });
          return true;
        }
        if (action === 'revoke') {
          const active = nativeStore.getActiveBindingForWorker(workerId);
          if (!active) throw new PolicyError('binding-not-found', `No active binding for worker: ${workerId}`);
          const revoked = nativeStore.revokeBinding(active.bindingId, { reason: body.reason || 'member-revoked' });
          ledger.appendEvent('native-binding-revoked', {
            bindingId: revoked.bindingId,
            worker: workerId,
            ownerMemberId: memberId,
            generation: revoked.generation,
          });
          sendJson(res, 200, { ok: true, binding: revoked });
          return true;
        }
        if (action === 'config') {
          const updated = ledger.setWorkerQuota(workerId, undefined, {
            lendable: typeof body.lendable === 'boolean' ? body.lendable : undefined,
            enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
            dailyTaskCap: Number.isInteger(Number(body.dailyTaskCap)) ? Number(body.dailyTaskCap) : undefined,
            label: typeof body.label === 'string' ? body.label : undefined,
          });
          sendJson(res, 200, { ok: true, worker: updated });
          return true;
        }
      }

      // 6. Mutual lending grants (propose / approve / revoke)
      if (req.method === 'GET' && sub === '/grants') {
        sendJson(res, 200, { ok: true, grants: memberStore.listGrants({ memberId }) });
        return true;
      }

      if (req.method === 'POST' && sub === '/grants/propose') {
        const body = await readJsonBody(req);
        const ledgerState = ledger.load();
        const worker = ledgerState.workers[String(body.workerId || '').trim()];
        if (!worker) throw new PolicyError('unknown-worker', 'Target worker not found');
        const workerOwner = worker.ownerMemberId || OWNER_MEMBER_ID;
        const lenderMemberId = workerOwner;
        const borrowerMemberId = workerOwner === memberId
          ? String(body.borrowerMemberId || '').trim()
          : memberId;
        const grant = memberStore.proposeGrant({
          actorMemberId: memberId,
          lenderMemberId,
          borrowerMemberId,
          worker,
          dailyTaskCap: Number(body.dailyTaskCap) || 15,
          expiresInDays: Number(body.expiresInDays) || 30,
          capabilities: body.capabilities || {},
          note: body.note || '',
        });
        ledger.appendEvent('lending-grant-proposed', {
          grantId: grant.grantId,
          lenderMemberId: grant.lenderMemberId,
          borrowerMemberId: grant.borrowerMemberId,
          workerId: grant.workerId,
          actorMemberId: memberId,
        });
        sendJson(res, 201, { ok: true, grant });
        return true;
      }

      const grantActionMatch = /^\/grants\/([a-zA-Z0-9_-]+)\/(approve|revoke)$/.exec(sub);
      if (req.method === 'POST' && grantActionMatch) {
        const [, grantId, action] = grantActionMatch;
        const body = await readJsonBody(req);
        if (action === 'approve') {
          const grant = memberStore.approveGrant(grantId, memberId);
          ledger.appendEvent('lending-grant-approved', {
            grantId: grant.grantId,
            actorMemberId: memberId,
            status: grant.status,
          });
          sendJson(res, 200, { ok: true, grant });
          return true;
        }
        if (action === 'revoke') {
          const grant = memberStore.revokeGrant(grantId, memberId, body.reason || 'member-revoked-grant');
          const halted = ledger.requestStopForGrant(grantId, 'lending-grant-revoked');
          ledger.appendEvent('lending-grant-revoked', {
            grantId: grant.grantId,
            actorMemberId: memberId,
            haltedTasks: halted.affected.length,
          });
          sendJson(res, 200, { ok: true, grant, haltedTasks: halted.affected });
          return true;
        }
      }

      // 7. Auditable Break-Glass Inspection Notices & Member Consent
      if (req.method === 'GET' && sub === '/inspections') {
        sendJson(res, 200, {
          ok: true,
          inspections: memberStore.listInspections({ targetMemberId: memberId }),
          audit: memberStore.readAudit({ targetMemberId: memberId, limit: 100 }),
        });
        return true;
      }

      const inspRespondMatch = /^\/inspections\/([a-zA-Z0-9_-]+)\/respond$/.exec(sub);
      if (req.method === 'POST' && inspRespondMatch) {
        const [, inspectionId] = inspRespondMatch;
        const body = await readJsonBody(req);
        const updated = memberStore.respondInspection(inspectionId, memberId, {
          decision: body.decision,
          note: body.note || '',
        });
        sendJson(res, 200, { ok: true, inspection: updated });
        return true;
      }

      sendJson(res, 404, { ok: false, error: 'not-found', message: 'Unknown member API endpoint' });
      return true;
    } catch (err) {
      const status = errorStatus(err);
      const extra = err instanceof PolicyError && err.details?.retryAfterSec
        ? { 'retry-after': String(err.details.retryAfterSec) }
        : {};
      sendJson(
        res,
        status,
        {
          ok: false,
          error: err instanceof PolicyError ? err.code : 'internal-error',
          message: err?.message || 'Unexpected error',
          details: err instanceof PolicyError ? err.details : null,
        },
        extra,
      );
      return true;
    }
  }

  return { handlePublicMemberRequest };
}
