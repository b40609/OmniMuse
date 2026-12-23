// Trusted read-only source readers for OmniMuse:
// 1. Muse native VM reader (SERVICE_DAEMON GET /chat/history via Noise_XX_25519_AESGCM_SHA256)
// 2. OmniKeep optional read-only SQLite bookmark reader (node:sqlite readOnly: true, opt-in & revocable)
//
// Security invariants:
// - Strictly read-only: never writes to Muse chat or OmniKeep DB (never changes is_read / progress).
// - List queries never return body text; read queries require exact id + version match.
// - Never exposes credentials, tokens, or raw provider errors to browser callers.

import { setTimeout as sleep } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_MUSE_API_BASE, ownerVmMatches,
  buildNoiseUrl,
  fetchMuseVms,
  refreshMuseDeviceToken,
} from './gadget-identity.mjs';
import {
  ServiceType,
  openBinaryWebSocket,
  openGadgetNoiseSession,
} from './gadget-noise.mjs';

const VALID_ID_RE = /^[a-zA-Z0-9_.:-]{1,160}$/;
const COMPLETED_STATUSES = new Set(['completed', 'done', 'finished', 'ok', 'success']);
const UNFINISHED_STATUSES = new Set([
  'pending', 'queued', 'running', 'in_progress', 'waiting', 'waiting_input',
  'needs_input', 'paused', 'blocked', 'failed', 'error', 'interrupted', 'open',
]);

function firstLineTitle(text, fallback = '未命名項目') {
  const clean = String(text || '')
    .replace(/\r/g, '\n')
    .split('\n')
    .map(s => s.trim())
    .find(Boolean);
  return (clean || fallback).slice(0, 180);
}

function parseSqlTimestampMs(raw, fallbackMs) {
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  const str = String(raw || '').trim();
  if (!str) return fallbackMs;
  const isoLike = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(str)
    ? str.replace(' ', 'T') + (str.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(str) ? '' : 'Z')
    : str;
  const parsed = Date.parse(isoLike);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.min(parsed, Date.now()) : fallbackMs;
}

function extractPresentationText(ev) {
  const p = ev?.payload && typeof ev.payload === 'object' ? ev.payload : {};
  const parts = [];
  for (const cand of [ev?.display_text, p.display_text, p.fallback_text, typeof p.content === 'string' ? p.content : '']) {
    if (typeof cand === 'string' && cand.trim()) {
      parts.push(cand.trim());
      break;
    }
  }
  if (!parts.length && p.data && typeof p.data === 'object') {
    for (const k of ['title', 'name', 'summary', 'description', 'text', 'url']) {
      if (typeof p.data[k] === 'string' && p.data[k].trim()) {
        parts.push(p.data[k].trim());
      }
    }
  }
  return parts.join('\n').trim();
}

function formatResourcesText(resources) {
  if (!Array.isArray(resources) || !resources.length) return '';
  const lines = [];
  for (const r of resources.slice(0, 20)) {
    if (!r || typeof r !== 'object') continue;
    const label = typeof r.label === 'string' && r.label.trim() ? r.label.trim() : (r.kind || '參考');
    const uri = typeof r.uri === 'string' && r.uri.trim() ? r.uri.trim() : '';
    if (uri) lines.push(`- ${label}: ${uri}`);
    else if (label) lines.push(`- ${label}`);
  }
  return lines.length ? '\n\n參考來源：\n' + lines.join('\n') : '';
}

function isEventUnfinished(ev) {
  const p = ev?.payload && typeof ev.payload === 'object' ? ev.payload : {};
  if (typeof p.status === 'string' && p.status.trim()) {
    const s = p.status.trim().toLowerCase();
    if (!COMPLETED_STATUSES.has(s)) return true;
  }
  if (p.state && typeof p.state === 'object') {
    for (const k of ['status', 'phase', 'state']) {
      if (typeof p.state[k] === 'string' && UNFINISHED_STATUSES.has(p.state[k].trim().toLowerCase())) {
        return true;
      }
    }
    if (p.state.done === false || p.state.completed === false) return true;
  } else if (typeof p.state === 'string' && UNFINISHED_STATUSES.has(p.state.trim().toLowerCase())) {
    return true;
  }
  return false;
}

function isEventArtifact(ev) {
  const p = ev?.payload && typeof ev.payload === 'object' ? ev.payload : {};
  if (ev?.event_name === 'delta.presentation') return true;
  if (Array.isArray(ev?.resources) && ev.resources.length > 0) return true;
  if (typeof p.image_path === 'string' && p.image_path.trim()) return true;
  if (Array.isArray(p.widgets) && p.widgets.length > 0) return true;
  return false;
}

export function projectMuseHistoryEvents(events, { kind, project = '', since = null, museName = 'Muse', now = Date.now() }) {
  // Muse main chat is not scoped to a local OmniMuse project; keep project isolation strict.
  if (project) return [];
  const out = [];
  for (const ev of Array.isArray(events) ? events : []) {
    if (!ev || typeof ev !== 'object') continue;
    const id = typeof ev.message_id === 'string' ? ev.message_id.trim() : '';
    if (!VALID_ID_RE.test(id)) continue;
    const rawTs = Number(ev.occurred_at_ms);
    if (!Number.isSafeInteger(rawTs) || rawTs < 0) continue;
    const createdAt = Math.min(rawTs, now);
    if (since && createdAt < since) continue;

    const seq = Number.isSafeInteger(ev.seq) && ev.seq >= 0 ? ev.seq : 0;
    const updatedMs = Number.isSafeInteger(ev.display_text_updated_at_ms) && ev.display_text_updated_at_ms > 0
      ? ev.display_text_updated_at_ms
      : rawTs;
    const version = `v${seq}-${updatedMs}`;
    if (!VALID_ID_RE.test(version)) continue;

    const eventName = String(ev.event_name || '');
    const unfinished = isEventUnfinished(ev);
    const artifact = isEventArtifact(ev);
    const isMessage = eventName === 'message.assistant' || eventName === 'message.user';

    if (kind === 'history' && !isMessage) continue;
    if (kind === 'unfinished' && !unfinished) continue;
    if (kind === 'artifact' && !artifact) continue;

    const p = ev.payload && typeof ev.payload === 'object' ? ev.payload : {};
    const baseText = extractPresentationText(ev);
    const resourcesText = formatResourcesText(ev.resources);
    const original=(baseText + resourcesText).trim();
    const fullText=original.slice(0,7900);
    const presKind = typeof p.kind === 'string' ? p.kind.trim() : '';
    const isBinaryOnly = kind === 'artifact' && !fullText && (presKind === 'file' || presKind === 'image' || Boolean(p.image_path));
    const readable = !isBinaryOnly && fullText.length > 0;
    const fallbackTitle = presKind
      ? `[${presKind}] ${p.data?.filename || p.data?.name || p.image_path || id}`
      : (kind === 'artifact' ? `原生作品 ${id.slice(0, 12)}` : `對話紀錄 ${id.slice(0, 12)}`);
    const title = firstLineTitle(baseText || p.data?.title || p.data?.filename || p.data?.name, fallbackTitle);
    const creator = ev.role === 'user' ? '使用者' : (museName || 'Muse');

    out.push({
      id,
      version,
      kind,
      project: '',
      title,
      createdAt,
      creator,
      ...(isMessage ? {role:eventName==='message.assistant'?'assistant':'user',
        complete:original.length<=7900} : {}),
      editable: false,
      readable,
      dispatchable: readable && original.length<=7900,
      text: readable ? fullText : '',
    });
  }
  return out;
}

// A failed or malformed provider response must never look like an empty inbox.
export function parseMuseHistoryPage(body) {
  let parsed;
  try { parsed=JSON.parse(body.toString('utf8')); } catch {}
  if (parsed?.ok!==true || !Array.isArray(parsed.result?.chat_events))
    throw new Error('muse-history-invalid-response');
  return {events:parsed.result.chat_events,hasMore:parsed.result.has_more===true};
}

// Retry only a rejected WebSocket upgrade, before any history request or chat message is sent.
export async function openHistorySocket(connect, authorized, signal, timeoutMs, delays = [350, 1000]) {
  const deadline = performance.now() + timeoutMs;
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    if (!authorized()) throw new Error('unauthorized');
    const remaining = Math.floor(deadline - performance.now());
    if (remaining <= 0) throw new Error('muse-history-timeout');
    let socket;
    try {
      socket = await connect(remaining);
    } catch (err) {
      if (attempt >= delays.length || ![502, 503, 504].includes(err?.httpStatus)) throw err;
      const delay = delays[attempt];
      if (deadline - performance.now() <= delay) throw err;
      await sleep(delay, undefined, { signal });
      continue;
    }
    try {
      signal?.throwIfAborted();
      if (!authorized()) throw new Error('unauthorized');
      return socket;
    } catch (err) {
      socket.close();
      throw err;
    }
  }
}

export function createMuseGadgetSourceReader({
  credentialStore,
  nativeStore,
  fetchImpl = globalThis.fetch,
  openWs = openBinaryWebSocket,
  allowLoopback = false,
  timeoutMs = 10_000,
  historyLimit = 100,
} = {}) {
  function checkOwnerBinding(scope) {
    if (!scope || scope.source !== 'muse') return null;
    if (!['history', 'unfinished', 'artifact'].includes(scope.kind)) return null;
    const binding = nativeStore?.getActiveBindingForWorker?.(scope.workerId);
    if (!binding || binding.bindingId !== scope.bindingId || binding.status !== 'ready' ||
        binding.ownerMemberId !== 'owner' || binding.profileDisabled ||
        !binding.identityKey || binding.identityKey !== scope.identityKey) {
      return null;
    }
    const cred = credentialStore?.getWorker?.(scope.workerId);
    if (!cred?.access_token) return null;
    return { binding, cred };
  }

  async function fetchHistory(workerId, cred, signal, scope) {
    if (signal?.aborted) throw new Error('aborted');
    const apiBase = cred.api_url_v2 || DEFAULT_MUSE_API_BASE;
    let vmRes = await fetchMuseVms({
      accessToken: cred.access_token,
      apiBase,
      wantVmId: cred.preferred_vm_id || '',
      fetchImpl,
      allowLoopback,
      timeoutMs,
    });
    if (!vmRes.ok && vmRes.authFailed && cred.refresh_token && cred.device_id) {
      const refreshed = await refreshMuseDeviceToken({
        refreshToken: cred.refresh_token,
        deviceId: cred.device_id,
        apiBase,
        sdkToken: cred.sdk_token,
        fetchImpl,
        allowLoopback,
        timeoutMs,
      });
      if (refreshed.ok) {
        credentialStore.updateCacheMeta(workerId, {
          access_token: refreshed.access_token,
          refresh_token: refreshed.refresh_token,
        });
        vmRes = await fetchMuseVms({
          accessToken: refreshed.access_token,
          apiBase,
          wantVmId: cred.preferred_vm_id || '',
          fetchImpl,
          allowLoopback,
          timeoutMs,
        });
      }
    }
    if (!vmRes.ok) throw new Error('muse-vm-unavailable');
    if (signal?.aborted) throw new Error('aborted');

    if (!ownerVmMatches(scope,vmRes.vm.vmId)) throw new Error('identity-changed');
    if (vmRes.vm.suspended) throw new Error('muse-history-suspended');
    const noiseUrl = buildNoiseUrl(vmRes.vm, cred.noise_host, allowLoopback);
    const ws = await openHistorySocket(
      remaining => openWs(noiseUrl, { Authorization: `Bearer ${vmRes.vm.vmAuthToken}` }, { timeoutMs: remaining }),
      () => Boolean(checkOwnerBinding(scope)), signal, timeoutMs,
    );
    const onAbort = () => { try { ws.close(); } catch {} };
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const session = await openGadgetNoiseSession(ws, { timeoutMs });
      const res = await session.request({
        method: 'GET',
        path: `/chat/history?limit=${historyLimit}`,
        service: ServiceType.SERVICE_DAEMON,
        timeoutMs,
        maxBytes: 4_000_000,
      });
      if (res.status !== 200) throw new Error(`muse-history-http-${res.status}`);
      return parseMuseHistoryPage(res.body);
    } finally {
      signal?.removeEventListener('abort', onAbort);
      try { ws.close(); } catch {}
    }
  }

  return {
    async authorized(scope) {
      return Boolean(checkOwnerBinding(scope));
    },
    async list(scope, signal) {
      const verified = checkOwnerBinding(scope);
      if (!verified) throw new Error('unauthorized');
      const profile = nativeStore?.ownerProfiles?.()?.[scope.bindingId];
      const museName = profile?.alias || profile?.name || 'Muse';
      const { events, hasMore } = await fetchHistory(scope.workerId, verified.cred, signal, scope);
      const projected = projectMuseHistoryEvents(events, {
        kind: scope.kind,
        project: scope.project || '',
        since: scope.since || null,
        museName,
      });
      // Strip body text at list layer (defense in depth).
      const items = projected.map(({ text: _drop, dispatchable: _d, ...meta }) => meta);
      return {
        identityKey: scope.identityKey,
        bindingId: scope.bindingId,
        items,
        more: hasMore,
      };
    },
    async read(scope, signal) {
      const verified = checkOwnerBinding(scope);
      if (!verified) throw new Error('unauthorized');
      const profile = nativeStore?.ownerProfiles?.()?.[scope.bindingId];
      const museName = profile?.alias || profile?.name || 'Muse';
      const { events } = await fetchHistory(scope.workerId, verified.cred, signal, scope);
      const projected = projectMuseHistoryEvents(events, {
        kind: scope.kind,
        project: scope.project || '',
        since: scope.since || null,
        museName,
      });
      const hit = projected.find(item => item.id === scope.id && item.version === scope.version && item.readable);
      return {
        identityKey: scope.identityKey,
        bindingId: scope.bindingId,
        item: hit || null,
      };
    },
  };
}

function omnikeepItemVersion(row) {
  const sig = `${row?.updated_at || row?.created_at || ''}|${row?.title_l1 || ''}|${row?.summary_l1 ? row.summary_l1.length : 0}`;
  return 'v' + createHash('sha256').update(sig).digest('hex').slice(0, 12);
}

function formatOmniKeepText(row, maxLen = 7900) {
  const sections = [];
  if (row.title_l1) sections.push(`標題：${String(row.title_l1).trim()}`);
  if (row.category_name) sections.push(`分類：${String(row.category_name).trim()}`);
  if (row.url) sections.push(`來源：${String(row.url).trim()}`);
  if (row.author) sections.push(`作者：${String(row.author).trim()}`);
  if (row.summary_l1 && String(row.summary_l1).trim()) {
    sections.push(`\n摘要：\n${String(row.summary_l1).trim()}`);
  }
  if (row.user_note && String(row.user_note).trim()) {
    sections.push(`\n個人筆記：\n${String(row.user_note).trim()}`);
  }
  if (row.deep_analysis && String(row.deep_analysis).trim()) {
    sections.push(`\n深度整理：\n${String(row.deep_analysis).trim()}`);
  }
  return sections.join('\n').trim().slice(0, maxLen);
}

export function createOmniKeepReadOnlyReader({
  dbPath,
  isAuthorized = () => false,
  maxTextLength = 7900,
} = {}) {
  function openReadOnly() {
    if (!dbPath || !existsSync(dbPath)) throw new Error('omnikeep-db-missing');
    return new DatabaseSync(dbPath, { readOnly: true });
  }

  return {
    async authorized(scope) {
      if (!scope || scope.source !== 'omnikeep' || scope.kind !== 'bookmark') return false;
      if (!dbPath || !existsSync(dbPath)) return false;
      return Boolean(await isAuthorized(scope));
    },
    async list(scope) {
      if (!await this.authorized(scope)) throw new Error('unauthorized');
      const db = openReadOnly();
      try {
        const project = String(scope.project || '').trim();
        const rows = project
          ? db.prepare(
              'SELECT id, url, source_type, category_name, title_l1, summary_l1, author, created_at, updated_at ' +
              'FROM items WHERE archived_at IS NULL AND category_name = ? ORDER BY created_at DESC LIMIT 200',
            ).all(project)
          : db.prepare(
              'SELECT id, url, source_type, category_name, title_l1, summary_l1, author, created_at, updated_at ' +
              'FROM items WHERE archived_at IS NULL ORDER BY created_at DESC LIMIT 200',
            ).all();
        const now = Date.now();
        const items = [];
        for (const row of rows) {
          const id = String(row.id || '').trim();
          if (!VALID_ID_RE.test(id)) continue;
          const createdAt = parseSqlTimestampMs(row.created_at, now);
          if (scope.since && createdAt < scope.since) continue;
          const title = firstLineTitle(row.title_l1, row.url || id);
          items.push({
            id,
            version: omnikeepItemVersion(row),
            kind: 'bookmark',
            project,
            title,
            createdAt,
            creator: String(row.author || row.source_type || 'OmniKeep').trim().slice(0, 80),
            editable: false,
            readable: true,
          });
        }
        return {
          identityKey: scope.identityKey,
          bindingId: scope.bindingId,
          items,
          more: rows.length >= 200,
        };
      } finally {
        db.close();
      }
    },
    async read(scope) {
      if (!await this.authorized(scope)) throw new Error('unauthorized');
      const db = openReadOnly();
      try {
        const project = String(scope.project || '').trim();
        const row = db.prepare(
          'SELECT id, url, source_type, category_name, title_l1, summary_l1, deep_analysis, user_note, author, created_at, updated_at ' +
          'FROM items WHERE id = ? AND archived_at IS NULL LIMIT 1',
        ).get(scope.id);
        if (!row) return { identityKey: scope.identityKey, bindingId: scope.bindingId, item: null };
        if (project && String(row.category_name || '').trim() !== project) {
          return { identityKey: scope.identityKey, bindingId: scope.bindingId, item: null };
        }
        const version = omnikeepItemVersion(row);
        if (version !== scope.version) {
          return { identityKey: scope.identityKey, bindingId: scope.bindingId, item: null };
        }
        const text = formatOmniKeepText(row, maxTextLength);
        const createdAt = parseSqlTimestampMs(row.created_at, Date.now());
        return {
          identityKey: scope.identityKey,
          bindingId: scope.bindingId,
          item: text ? {
            id: String(row.id).trim(),
            version,
            kind: 'bookmark',
            project,
            title: firstLineTitle(row.title_l1, row.url || row.id),
            createdAt,
            creator: String(row.author || row.source_type || 'OmniKeep').trim().slice(0, 80),
            editable: false,
            readable: true,
            dispatchable: true,
            text,
          } : null,
        };
      } finally {
        db.close();
      }
    },
  };
}
