// Core OmniMuse Native Muse protocol HTTP controller (zero Paperclip, zero PostgreSQL).
// Mountable both behind 07-paperclip/service/proxy.mjs (dual-track) and standalone server.mjs.

import { PolicyError } from '../policy.mjs';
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

function computeSignalReference({ binding, tasks }) {
  const tokens = [];
  if (binding.challenge && !binding.challenge.verifiedAt && Date.parse(binding.challenge.expiresAt) > Date.now()) {
    tokens.push(`challenge:${binding.challenge.nonce}`);
  }
  for (const task of tasks) {
    if (task.status === 'done' || task.status === 'cancelled') continue;
    const cur = task.attempts.find(a => a.attemptId === task.currentAttemptId);
    if (!cur || cur.worker !== binding.workerId) continue;
    if (cur.stopState === 'stop_requested') {
      tokens.push(`stop:${task.taskId}:${cur.attemptId}:${cur.stopNonce || '1'}`);
    } else if (cur.status === 'queued') {
      tokens.push(`queued:${task.taskId}:${cur.attemptId}`);
    } else if (cur.status === 'in_progress' && Array.isArray(task.answeredQuestions)) {
      const unconsumed = task.answeredQuestions.filter(q => !q.consumedAt);
      if (unconsumed.length > 0) {
        tokens.push(`resume:${task.taskId}:${cur.attemptId}:${unconsumed[unconsumed.length - 1].requestId}`);
      }
    }
  }
  if (!tokens.length) return null;
  tokens.sort();
  return 'sha256:' + sha256Hex(`${binding.bindingId}:${binding.generation}:${tokens.join('|')}`);
}

export function createNativeMuseProtocol({
  store,
  ledger,
  publicOrigin,
  basePath = NATIVE_BASE_PATH,
  doorbellEnvFile = null,
  doorbellSender = sendNativeDoorbell,
  now = () => Date.now(),
} = {}) {
  const oauth = createNativeOAuth({ store, publicOrigin, basePath });
  const assets = loadNativeAssets();

  async function maybeRingDoorbell(workerId, taskId) {
    const binding = store.getActiveBindingForWorker(workerId);
    if (!binding || !binding.doorbellEmail) {
      return { sent: false, reason: 'no-doorbell-email' };
    }
    const nowMs = now();
    const lastSignalMs = binding.lastSignalAt ? Date.parse(binding.lastSignalAt) : 0;
    if (lastSignalMs && nowMs - lastSignalMs < SIGNAL_SLEEP_THRESHOLD_MS) {
      return { sent: false, reason: 'worker-already-awake' };
    }
    const cfg = loadDoorbellConfig(process.env, doorbellEnvFile);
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
    if (!elig.allowed) return { sent: false, reason: elig.reason };

    await doorbellSender(cfg, { workerId, to: binding.doorbellEmail, taskId });
    store.mutate(s => {
      recordDoorbellInState(s.doorbell, { workerId, taskId, nowMs });
    });
    ledger.appendEvent('native-doorbell-sent', { worker: workerId, taskId, to: binding.doorbellEmail }, nowMs);
    return { sent: true, to: binding.doorbellEmail };
  }

  function handlePoll(auth, body, nowMs) {
    if (body.bindingId && body.bindingId !== auth.bindingId) {
      throw new OAuthError('invalid_request', 'bindingId does not match Bearer grant', 403);
    }
    const binding = store.mutate(state => {
      const b = state.bindings[auth.bindingId];
      if (!b || b.status === 'revoked' || b.generation !== auth.generation) {
        throw new OAuthError('invalid_token', 'Binding fenced or revoked', 401);
      }
      b.lastWorkerActivityAt = new Date(nowMs).toISOString();
      return store.publicBinding(b);
    });

    const ledgerState = ledger.load();
    const paused = Boolean(ledgerState.paused?.active);
    const challenge = (binding.challenge && !binding.challenge.verifiedAt && Date.parse(binding.challenge.expiresAt) > nowMs)
      ? { nonce: binding.challenge.nonce, expiresAt: binding.challenge.expiresAt }
      : null;

    const queuedTasks = [];
    const resumedTasks = [];
    const stopRequests = [];

    for (const task of ledgerState.tasks) {
      if (task.status === 'done' || task.status === 'cancelled') continue;
      const cur = task.attempts.find(a => a.attemptId === task.currentAttemptId);
      if (!cur || cur.worker !== binding.workerId) continue;

      if (cur.stopState === 'stop_requested') {
        stopRequests.push({
          taskId: task.taskId,
          attemptId: cur.attemptId,
          stopNonce: cur.stopNonce || '1',
          reason: cur.stopReason || 'operator-stop-request',
        });
        continue;
      }

      if (paused || !binding.backgroundReplyVerified) continue;

      if (cur.status === 'queued') {
        queuedTasks.push({
          taskId: task.taskId,
          attemptId: cur.attemptId,
          title: task.title,
          priority: task.priority,
          kind: task.kind,
          sourceTrust: task.sourceTrust || 'owner',
          project: task.project,
          promptBody: buildTaskPromptBody(task, cur),
        });
      } else if (cur.status === 'in_progress' && Array.isArray(task.answeredQuestions)) {
        const unconsumed = task.answeredQuestions.filter(q => !q.consumedAt);
        if (unconsumed.length > 0) {
          resumedTasks.push({
            taskId: task.taskId,
            attemptId: cur.attemptId,
            title: task.title,
            answeredQuestions: unconsumed,
          });
        }
      }
    }

    return {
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
      queuedTasks: queuedTasks.slice(0, 1), // Single concurrency per wake turn
      resumedTasks,
    };
  }

  function handleCommand(auth, body, nowMs) {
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
    const binding = preState.bindings[auth.bindingId];
    if (!binding || binding.status === 'revoked' || binding.generation !== auth.generation) {
      throw new OAuthError('invalid_token', 'Binding fenced or revoked', 401);
    }
    const existingReceipt = store.lookupReceiptInState(preState, auth.bindingId, auth.generation, commandKey);
    if (existingReceipt) {
      if (existingReceipt.requestHash !== requestHash) {
        return { status: 409, payload: { ok: false, error: 'idempotency-key-payload-mismatch', commandKey } };
      }
      return { status: existingReceipt.status, payload: { ...existingReceipt.response, replayed: true } };
    }

    const saveAndReturn = (status, payload) => {
      store.mutate(s => {
        if (s.bindings[auth.bindingId]) {
          s.bindings[auth.bindingId].lastWorkerActivityAt = new Date(nowMs).toISOString();
        }
        store.recordReceiptInState(s, auth.bindingId, auth.generation, commandKey, requestHash, status, payload, nowMs);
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

    const taskId = String(body.taskId || '');
    const attemptId = String(body.attemptId || '');
    const task = ledger.getTask(taskId);
    if (!task) return { status: 404, payload: { ok: false, error: 'task-not-found' } };
    const attempt = task.attempts.find(a => a.attemptId === attemptId);
    if (!attempt || attempt.worker !== auth.workerId) {
      return { status: 403, payload: { ok: false, error: 'attempt-out-of-scope' } };
    }
    if (task.currentAttemptId !== attemptId && command !== 'worker.quiescent') {
      return { status: 409, payload: { ok: false, error: 'attempt-fenced-by-newer-attempt' } };
    }

    if (command === 'task.claim') {
      if (attempt.status !== 'queued') {
        return { status: 409, payload: { ok: false, error: `cannot-claim-from-${attempt.status}` } };
      }
      const updated = ledger.recordAttemptUpdate(taskId, attemptId, {
        status: 'in_progress',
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
        promptBody: buildTaskPromptBody(updated.task, updated.attempt),
      });
    }

    if (command === 'task.ask') {
      const asked = ledger.askQuestion(taskId, attemptId, {
        requestId: body.requestId,
        question: body.question,
        options: body.options || [],
      }, nowMs);
      return saveAndReturn(200, { ok: true, command, taskId, attemptId, status: 'waiting_input', question: asked.question });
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
        summary: body.summary ? String(body.summary).slice(0, 4000) : null,
        error: disposition === 'blocked' ? String(body.error || 'worker-blocked').slice(0, 400) : null,
      }, nowMs);
      return saveAndReturn(200, {
        ok: true,
        command,
        taskId,
        attemptId,
        status: updated.task.status,
        disposition,
      });
    }

    if (command === 'worker.quiescent') {
      const stopNonce = String(body.stopNonce || '');
      if (attempt.stopNonce && stopNonce !== attempt.stopNonce) {
        return { status: 409, payload: { ok: false, error: 'stop-nonce-mismatch' } };
      }
      const nativeEffectsUnknown = body.nativeEffectsUnknown === true;
      const confirmed = ledger.confirmStop(taskId, attemptId, {
        confirmed: true,
        uncertainExternalAction: nativeEffectsUnknown,
        progressShareable: body.progressShareable !== false,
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
        const binding = state.bindings[bindingId];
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
        store.mutate(s => {
          if (s.bindings[bindingId]) {
            s.bindings[bindingId].lastSignalAt = new Date(nowMs).toISOString();
          }
        });
        const tasks = ledger.load().tasks;
        const ref = computeSignalReference({ binding, tasks });
        sendJson(res, 200, { version: 1, signal: ref ? { reference: ref } : null });
        return true;
      }

      // 4. Authenticated worker transport endpoints
      if (req.method === 'POST' && sub === '/poll') {
        const auth = oauth.authenticateBearer(req.headers.authorization, nowMs);
        const body = await readBody(req, MAX_API_BODY);
        sendJson(res, 200, handlePoll(auth, body, nowMs));
        return true;
      }
      if (req.method === 'POST' && sub === '/commands') {
        const auth = oauth.authenticateBearer(req.headers.authorization, nowMs);
        const body = await readBody(req, MAX_API_BODY);
        const result = handleCommand(auth, body, nowMs);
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
    handlePublicRequest,
  };
}
