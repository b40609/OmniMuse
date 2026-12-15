// Private HTTP handler for /operator/orchestrator and /operator/api/*
// Mounted exclusively behind Tailscale owner identity & Origin checks in proxy.mjs.

import { PolicyError, decideRoute } from './policy.mjs';
import { loadMemorySources, sliceMemory } from './memory.mjs';
import { OrchestratorLedger } from './ledger.mjs';
import { dispatchAttemptLive, probeResidentInfrastructure, syncPaperclipTasks } from './adapters.mjs';
import { renderOrchestratorPage } from './ui.mjs';

const MAX_BODY_BYTES = 64 * 1024;
const JSON_HEADERS = Object.freeze({
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
});

function sendJson(res, status, payload) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, JSON_HEADERS);
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  const contentLength = Number(req.headers['content-length'] || 0);
  if (contentLength > MAX_BODY_BYTES) {
    throw new PolicyError('payload-too-large', 'Request body exceeds 64 KiB limit');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new PolicyError('payload-too-large', 'Request body exceeds 64 KiB limit');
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
  if (err.code === 'task-not-found' || err.code === 'attempt-not-found') return 404;
  if (err.code === 'handoff-refused' || err.code === 'route-refused' || err.code === 'attempt-already-done') return 409;
  return 400;
}

export function createOrchestratorHandler({
  dataDir,
  dispatchLive = dispatchAttemptLive,
  probeLive = probeResidentInfrastructure,
  syncLive = (ledger, opts) => syncPaperclipTasks(ledger, opts),
} = {}) {
  const ledger = new OrchestratorLedger(dataDir);

  return async function handleOrchestrator(req, res) {
    const parsedUrl = new URL(req.url, 'https://local.invalid');
    const path = parsedUrl.pathname;

    if (req.method === 'GET' && path === '/operator/orchestrator') {
      renderOrchestratorPage(res);
      return true;
    }

    if (!path.startsWith('/operator/api/')) {
      return false;
    }

    const sub = path.slice('/operator/api'.length);
    try {
      if (req.method === 'GET' && sub === '/status') {
        const summary = ledger.getSummary();
        if (parsedUrl.searchParams.get('probe') === '1') {
          summary.liveProbe = await probeLive();
        }
        sendJson(res, 200, summary);
        return true;
      }

      if (req.method === 'GET' && sub === '/events') {
        const limit = Number(parsedUrl.searchParams.get('limit')) || 50;
        sendJson(res, 200, { events: ledger.readEvents(limit) });
        return true;
      }

      if (req.method === 'GET' && sub === '/tasks') {
        const status = parsedUrl.searchParams.get('status') || null;
        const worker = parsedUrl.searchParams.get('worker') || null;
        sendJson(res, 200, { tasks: ledger.listTasks({ status, worker }) });
        return true;
      }

      const taskMatch = /^\/tasks\/([a-zA-Z0-9_-]+)$/.exec(sub);
      if (req.method === 'GET' && taskMatch) {
        const task = ledger.getTask(taskMatch[1]);
        if (!task) throw new PolicyError('task-not-found', `Task not found: ${taskMatch[1]}`);
        sendJson(res, 200, { task });
        return true;
      }

      if (req.method === 'POST' && sub === '/pause') {
        const body = await readJsonBody(req);
        sendJson(res, 200, { ok: true, paused: ledger.pause(body.reason || 'operator-paused') });
        return true;
      }

      if (req.method === 'POST' && sub === '/resume') {
        await readJsonBody(req);
        sendJson(res, 200, { ok: true, paused: ledger.resume() });
        return true;
      }

      if (req.method === 'POST' && sub === '/sync') {
        const body = await readJsonBody(req);
        const synced = await syncLive(ledger, { taskId: body.taskId || null });
        sendJson(res, 200, synced);
        return true;
      }

      if (req.method === 'POST' && sub === '/route') {
        const body = await readJsonBody(req);
        const state = ledger.load();
        const decision = decideRoute(body, state);
        const sources = loadMemorySources(ledger.memoryConfigPath);
        const contextSlice = sliceMemory({
          project: body.project || '',
          query: `${body.title || ''} ${body.prompt || ''}`,
          maxChars: Number(body.maxChars) || 2400,
          includePersonal: decision.target === 'omi',
          sources,
        });
        sendJson(res, 200, { decision, contextSlice });
        return true;
      }

      if (req.method === 'POST' && sub === '/tasks') {
        const body = await readJsonBody(req);
        const state = ledger.load();
        const preview = decideRoute(body, state);
        const sources = loadMemorySources(ledger.memoryConfigPath);
        const contextSlice = sliceMemory({
          project: body.project || '',
          query: `${body.title || ''} ${body.prompt || ''}`,
          maxChars: Number(body.maxChars) || 2400,
          includePersonal: preview.target === 'omi',
          sources,
        });
        const submitted = ledger.submitTask(body, { contextSlice });
        if (body.live === true && !submitted.deduplicated) {
          try {
            const live = await dispatchLive(submitted.task, submitted.attempt);
            const updated = ledger.recordAttemptUpdate(submitted.task.taskId, submitted.attempt.attemptId, live);
            sendJson(res, 201, { ok: true, live: true, ...updated, decision: submitted.decision });
            return true;
          } catch (err) {
            ledger.recordAttemptUpdate(submitted.task.taskId, submitted.attempt.attemptId, {
              status: 'failed',
              error: err?.message || 'live-dispatch-failed',
            });
            sendJson(res, 502, {
              ok: false,
              error: 'live-dispatch-failed',
              message: err?.message || 'Live dispatch failed',
              taskId: submitted.task.taskId,
              attemptId: submitted.attempt.attemptId,
            });
            return true;
          }
        }
        sendJson(res, 201, { ok: true, live: false, ...submitted });
        return true;
      }

      const actionMatch = /^\/tasks\/([a-zA-Z0-9_-]+)\/(report|stop-request|stop-confirm|handoff)$/.exec(sub);
      if (req.method === 'POST' && actionMatch) {
        const [, taskId, action] = actionMatch;
        const body = await readJsonBody(req);
        if (action === 'report') {
          const result = ledger.recordAttemptUpdate(taskId, body.attemptId, {
            status: body.status,
            summary: body.summary,
            error: body.error,
            externalRef: body.externalRef,
            uncertainExternalAction: body.uncertainExternalAction,
            progressShareable: body.progressShareable,
          });
          sendJson(res, 200, { ok: true, ...result });
          return true;
        }
        if (action === 'stop-request') {
          const result = ledger.requestStop(taskId, body.attemptId, body.reason);
          sendJson(res, 200, { ok: true, ...result });
          return true;
        }
        if (action === 'stop-confirm') {
          const result = ledger.confirmStop(taskId, body.attemptId, {
            confirmed: body.confirmed !== false,
            uncertainExternalAction: Boolean(body.uncertainExternalAction),
            progressShareable: body.progressShareable !== false,
            note: body.note || null,
          });
          sendJson(res, 200, { ok: true, ...result });
          return true;
        }
        if (action === 'handoff') {
          const handed = ledger.handoffTask(taskId, body.to, {
            reason: body.reason,
            t3Allowed: body.t3Allowed !== false,
          });
          if (body.live === true) {
            const live = await dispatchLive(handed.task, handed.attempt);
            const updated = ledger.recordAttemptUpdate(handed.task.taskId, handed.attempt.attemptId, live);
            sendJson(res, 200, { ok: true, live: true, ...updated });
            return true;
          }
          sendJson(res, 200, { ok: true, live: false, ...handed });
          return true;
        }
      }

      const workerQuotaMatch = /^\/workers\/([a-z0-9-]+)\/quota$/.exec(sub);
      if (req.method === 'POST' && workerQuotaMatch) {
        const body = await readJsonBody(req);
        const worker = ledger.setWorkerQuota(workerQuotaMatch[1], body.status, {
          reason: body.reason,
          enabled: body.enabled,
          grantActive: body.grantActive,
          revoked: body.revoked,
          dailyTaskCap: body.dailyTaskCap,
        });
        sendJson(res, 200, { ok: true, worker });
        return true;
      }

      sendJson(res, 404, { ok: false, error: 'not-found', message: 'Unknown operator API endpoint' });
      return true;
    } catch (err) {
      const status = errorStatus(err);
      sendJson(res, status, {
        ok: false,
        error: err instanceof PolicyError ? err.code : 'internal-error',
        message: err?.message || 'Unexpected error',
        details: err instanceof PolicyError ? err.details : null,
      });
      return true;
    }
  };
}
