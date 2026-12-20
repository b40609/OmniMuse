import { createHash } from 'node:crypto';
// Official Meta Muse Gadget identity & avatar synchronizer.
// Implements the documented Muse Gadget API flow (facebookincubator/muse-gadget-sdk):
//   1. GET /fetch_vms (with optional single-attempt /device_token/refresh on 401)
//   2. Noise_XX_25519_AESGCM_SHA256 over WebSocket /v1/noise
//   3. SERVICE_GADGET: GET /api/gadget/me (Muse display name)
//   4. SERVICE_GADGET: GET /api/gadget/identity (updated_ms, avatar still URLs & renditions)
//   5. Bounded image fetch + magic-byte validation -> store.confirmIdentity()
//
// Security invariants:
// - Credentials live only on host disk (0600) and are never returned to the browser or ledger.
// - Never fabricate identity, name, or avatar when absent or unauthorized.
// - Preserve the last valid personal image on transient fetch failure / 202 pending.
// - Reject account changes via store.confirmIdentity('identity-changed').

import { replaceFile } from '../atomic.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  NoiseProtocolError,
  ServiceType,
  openBinaryWebSocket,
  openGadgetNoiseSession,
} from './gadget-noise.mjs';

export const DEFAULT_MUSE_API_BASE = 'https://api.muse.ai';
export function ownerVmMatches(binding, vmId) {
  return !!vmId && !!binding?.identityKey &&
    binding.identityKey===createHash('sha256').update(JSON.stringify(['owner',GADGET_ISSUER,vmId])).digest('hex');
}

export const GADGET_ISSUER = 'meta-muse-gadget';
export const MAX_AVATAR_BYTES = 190_000; // Base64 stays strictly under store.mjs 256,000-char cap.
const FETCH_TIMEOUT_MS = 15_000;
const ALLOWED_API_HOST_RE = /^(?:(?:[a-z0-9-]+\.)*muse\.ai|hatch-api\.meta\.ai)$/i;
const ALLOWED_NOISE_HOST_RE = /^(?:(?:[a-z0-9-]+\.)*muse\.ai|(?:[a-z0-9-]+\.)*metaaivm\.com)$/i;
const ALLOWED_IMAGE_HOST_RE = /^(?:(?:[a-z0-9-]+\.)*muse\.ai|(?:[a-z0-9-]+\.)*metaaivm\.com|(?:[a-z0-9-]+\.)*meta\.ai|(?:[a-z0-9-]+\.)*fbcdn\.net|(?:[a-z0-9-]+\.)*fbsbx\.com)$/i;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

function atomicWriteJson(filePath, value) {
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  replaceFile(tmp, filePath);
}

export function isAllowedHost(hostname, pattern, allowLoopback = false) {
  if (!hostname || typeof hostname !== 'string') return false;
  const host = hostname.toLowerCase();
  if (allowLoopback && LOOPBACK_HOSTS.has(host)) return true;
  return pattern.test(host);
}

export function normalizeApiBase(raw, { allowLoopback = false } = {}) {
  const input = typeof raw === 'string' && raw.trim() ? raw.trim() : DEFAULT_MUSE_API_BASE;
  let u;
  try {
    u = new URL(input);
  } catch {
    throw new Error('invalid-api-base');
  }
  const schemeOk = u.protocol === 'https:' || (allowLoopback && u.protocol === 'http:' && LOOPBACK_HOSTS.has(u.hostname.toLowerCase()));
  if (!schemeOk || u.username || u.password || u.search || u.hash || !isAllowedHost(u.hostname, ALLOWED_API_HOST_RE, allowLoopback)) {
    throw new Error('disallowed-api-base');
  }
  return u.origin + u.pathname.replace(/\/+$/, '');
}

export function detectImageMime(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
      buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
    return 'image/png';
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
      buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) {
    return 'image/webp';
  }
  return null;
}

export function imageBufferToDataUrl(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  if (!buf.length || buf.length > MAX_AVATAR_BYTES) return null;
  const mime = detectImageMime(buf);
  if (!mime) return null;
  return `data:${mime};base64,${buf.toString('base64')}`;
}

export function pickRenditionSize(renditions, targetEdge = 256, maxEdge = 512) {
  const sizes = renditions?.sizes;
  const formats = renditions?.formats;
  if (!Array.isArray(sizes) || !Array.isArray(formats) || !formats.includes('webp')) return 0;
  let above = 0;
  let below = 0;
  for (const raw of sizes) {
    if (!Number.isInteger(raw) || raw < 1 || raw > maxEdge) continue;
    if (raw >= targetEdge) {
      if (!above || raw < above) above = raw;
    } else if (raw > below) {
      below = raw;
    }
  }
  return above || below;
}

export function parseGadgetIdentityPayload(payload, { preferLight = false } = {}) {
  if (!payload || typeof payload !== 'object' || payload.ok !== true || !payload.result || typeof payload.result !== 'object') {
    return null;
  }
  const result = payload.result;
  const updatedMs = Number.isInteger(result.updated_ms) && result.updated_ms >= 0 ? String(result.updated_ms) : null;
  const name = typeof result.muse_name === 'string' && result.muse_name.trim()
    ? result.muse_name.trim()
    : (typeof result.name === 'string' && result.name.trim() ? result.name.trim() : null);
  const avatar = result.avatar;
  const image = avatar && typeof avatar === 'object' ? avatar.image : null;
  let avatarUrl = null;
  if (image && typeof image === 'object') {
    const order = preferLight ? ['light', 'dark'] : ['dark', 'light'];
    for (const key of order) {
      const candidate = image[key];
      if (typeof candidate === 'string' && candidate.trim() && candidate.length <= 2048) {
        avatarUrl = candidate.trim();
        break;
      }
    }
    if (avatarUrl) {
      const size = pickRenditionSize(avatar.still_renditions);
      if (size > 0 && !/[?&]format=webp(?:&|$)/i.test(avatarUrl)) {
        avatarUrl += (avatarUrl.includes('?') ? '&' : '?') + `size=${size}&format=webp`;
      }
    }
  }
  const fields = {};
  for (const f of ['description', 'appearance', 'language', 'tone', 'personality', 'introduction']) {
    if (typeof result[f] === 'string' && result[f].trim()) fields[f] = result[f].trim();
  }
  return {
    name,
    updatedMs,
    avatarExplicitlyCleared: avatar === null,
    avatarUrl,
    fields,
  };
}

function headerValue(headers, name) {
  const lower = name.toLowerCase();
  for (const h of headers || []) {
    if (typeof h?.key === 'string' && h.key.toLowerCase() === lower) return h.value;
  }
  return null;
}

function extractVmIdFromUrl(urlStr) {
  try {
    const host = new URL(urlStr).hostname;
    const dot = host.indexOf('.');
    return dot > 0 ? host.slice(0, dot) : '';
  } catch {
    return '';
  }
}

export function buildNoiseUrl(vmEntry, noiseHost, allowLoopback) {
  const vmId = vmEntry.vmId || vmEntry.vm_id;
  if (noiseHost && vmId) {
    const host = String(noiseHost).trim().toLowerCase();
    if (!isAllowedHost(host, ALLOWED_NOISE_HOST_RE, allowLoopback)) throw new Error('disallowed-vm-host');
    const scheme = (allowLoopback && LOOPBACK_HOSTS.has(host)) ? 'ws' : 'wss';
    return `${scheme}://${host}/v1/noise?vm_id=${encodeURIComponent(vmId)}`;
  }
  const raw = vmEntry.vmWsUrl || vmEntry.vm_ws_url || vmEntry.vm_url || '';
  if (raw) {
    const u = new URL(raw);
    const secure = u.protocol === 'wss:' || u.protocol === 'https:';
    const local = allowLoopback && (u.protocol === 'ws:' || u.protocol === 'http:') && LOOPBACK_HOSTS.has(u.hostname.toLowerCase());
    if (!secure && !local) throw new Error('disallowed-vm-url');
    if (!isAllowedHost(u.hostname, ALLOWED_NOISE_HOST_RE, allowLoopback)) throw new Error('disallowed-vm-host');
    u.protocol = secure ? 'wss:' : 'ws:';
    if (!u.pathname || u.pathname === '/') u.pathname = '/v1/noise';
    return u.toString();
  }
  throw new Error('missing-vm-ws-url');
}

export class GadgetCredentialStore {
  constructor(filePath, { allowLoopback = false } = {}) {
    this.filePath = filePath;
    this.allowLoopback = allowLoopback;
  }

  _loadRaw() {
    if (!this.filePath || !existsSync(this.filePath)) return { version: 1, workers: {} };
    const raw = JSON.parse(readFileSync(this.filePath, 'utf8'));
    if (!raw || typeof raw !== 'object' || typeof raw.workers !== 'object') return { version: 1, workers: {} };
    return raw;
  }

  _saveRaw(doc) {
    if (!this.filePath) throw new Error('no-credentials-path');
    atomicWriteJson(this.filePath, doc);
  }

  getWorker(workerId) {
    const entry = this._loadRaw().workers?.[workerId];
    return entry && typeof entry === 'object' ? { ...entry } : null;
  }

  setWorker(workerId, input) {
    if (!workerId || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(workerId)) throw new Error('invalid-worker-id');
    const accessToken = String(input?.access_token || input?.accessToken || '').trim();
    if (!accessToken) throw new Error('missing-access-token');
    const refreshToken = String(input?.refresh_token || input?.refreshToken || '').trim() || null;
    const deviceId = String(input?.device_id || input?.deviceId || input?.node_id || '').trim() || null;
    const preferredVmId = String(input?.preferred_vm_id || input?.vm_id || input?.vmId || '').trim() || null;
    const rawApiUrl = String(input?.api_url_v2 || input?.apiUrlV2 || '').trim();
    const apiUrlV2 = rawApiUrl ? normalizeApiBase(rawApiUrl, { allowLoopback: this.allowLoopback }) : null;
    const rawNoiseHost = String(input?.noise_host || input?.noiseHost || '').trim().toLowerCase();
    if (rawNoiseHost && !isAllowedHost(rawNoiseHost, ALLOWED_NOISE_HOST_RE, this.allowLoopback)) {
      throw new Error('disallowed-noise-host');
    }
    const noiseHost = rawNoiseHost || null;
    const sdkToken = String(input?.sdk_token || input?.sdkToken || '').trim() || null;
    const doc = this._loadRaw();
    const prev = doc.workers[workerId] || {};
    doc.workers[workerId] = {
      access_token: accessToken,
      refresh_token: refreshToken,
      device_id: deviceId,
      preferred_vm_id: preferredVmId,
      api_url_v2: apiUrlV2,
      noise_host: noiseHost,
      sdk_token: sdkToken,
      etag: prev.etag || null,
      avatar_path: prev.avatar_path || null,
      updated_ms: prev.updated_ms || null,
      updatedAt: new Date().toISOString(),
    };
    this._saveRaw(doc);
    return this.summaryFor(workerId);
  }

  updateCacheMeta(workerId, patch) {
    const doc = this._loadRaw();
    if (!doc.workers[workerId]) return;
    Object.assign(doc.workers[workerId], patch, { updatedAt: new Date().toISOString() });
    this._saveRaw(doc);
  }

  removeWorker(workerId) {
    const doc = this._loadRaw();
    if (!doc.workers[workerId]) return false;
    delete doc.workers[workerId];
    this._saveRaw(doc);
    return true;
  }

  summaryFor(workerId) {
    const w = this.getWorker(workerId);
    if (!w) return { configured: false };
    return {
      configured: true,
      hasRefreshToken: Boolean(w.refresh_token),
      vmId: w.preferred_vm_id || null,
      updatedAt: w.updatedAt || null,
    };
  }

  summaryAll() {
    const doc = this._loadRaw();
    const out = {};
    for (const [workerId, w] of Object.entries(doc.workers || {})) {
      if (!w?.access_token) continue;
      out[workerId] = {
        configured: true,
        hasRefreshToken: Boolean(w.refresh_token),
        vmId: w.preferred_vm_id || null,
        updatedAt: w.updatedAt || null,
      };
    }
    return out;
  }
}

export async function fetchMuseVms({
  accessToken,
  apiBase = DEFAULT_MUSE_API_BASE,
  wantVmId = '',
  fetchImpl = globalThis.fetch,
  allowLoopback = false,
  timeoutMs = FETCH_TIMEOUT_MS,
}) {
  const root = normalizeApiBase(apiBase, { allowLoopback });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${root}/fetch_vms`, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'X-API-Version': '1.0.0',
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, authFailed: true, status: res.status };
    }
    if (res.status !== 200) {
      return { ok: false, authFailed: false, status: res.status };
    }
    const doc = await res.json();
    const list = Array.isArray(doc?.vm_list) ? doc.vm_list : [];
    let pick = null;
    for (const entry of list) {
      if (!entry || typeof entry !== 'object' || typeof entry.vm_auth_token !== 'string' || !entry.vm_auth_token) continue;
      const vmId = (typeof entry.vm_id === 'string' && entry.vm_id.trim())
        ? entry.vm_id.trim()
        : extractVmIdFromUrl(entry.vm_ws_url || entry.vm_url || '');
      if (!vmId) continue;
      if (wantVmId) {
        if (vmId === wantVmId) { pick = { ...entry, vm_id: vmId }; break; }
      } else if (!pick || entry.default === true) {
        pick = { ...entry, vm_id: vmId };
      }
    }
    if (!pick) return { ok: false, authFailed: false, status: 404, reason: 'vm-not-found' };
    return {
      ok: true,
      vm: {
        vmId: pick.vm_id,
        ...(pick.vm_state === 'SUSPENDED' ? { suspended: true } : {}),
        vmName: typeof pick.vm_name === 'string' && pick.vm_name.trim() ? pick.vm_name.trim() : null,
        vmAuthToken: pick.vm_auth_token,
        vmWsUrl: pick.vm_ws_url || pick.vm_url || null,
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function refreshMuseDeviceToken({
  refreshToken,
  deviceId,
  apiBase = DEFAULT_MUSE_API_BASE,
  sdkToken = null,
  fetchImpl = globalThis.fetch,
  allowLoopback = false,
  timeoutMs = FETCH_TIMEOUT_MS,
}) {
  if (!refreshToken || !deviceId) return { ok: false, status: null };
  const root = normalizeApiBase(apiBase, { allowLoopback });
  const rawRefresh = String(refreshToken).split(':').at(-1);
  const body = { device_id: deviceId, ...(sdkToken ? { sdk_token: sdkToken } : {}) };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${root}/device_token/refresh`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        Authorization: `Bearer hatch_refresh:${rawRefresh}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (res.status !== 200) return { ok: false, status: res.status };
    let data = await res.json();
    if (data && typeof data === 'object' && data.payload && typeof data.payload === 'object') data = data.payload;
    if (data?.access_token && data?.refresh_token) {
      return { ok: true, status: 200, access_token: data.access_token, refresh_token: data.refresh_token };
    }
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchExternalAvatar(urlString, { etag = null, fetchImpl = globalThis.fetch, allowLoopback = false, timeoutMs = FETCH_TIMEOUT_MS }) {
  const u = new URL(urlString);
  const secure = u.protocol === 'https:';
  const local = allowLoopback && u.protocol === 'http:' && LOOPBACK_HOSTS.has(u.hostname.toLowerCase());
  if ((!secure && !local) || u.username || u.password || !isAllowedHost(u.hostname, ALLOWED_IMAGE_HOST_RE, allowLoopback)) {
    return { status: 'disallowed-url' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = {};
    if (etag) headers['If-None-Match'] = etag;
    const res = await fetchImpl(u.toString(), { method: 'GET', redirect: 'manual', headers, signal: controller.signal });
    if (res.status === 304) return { status: 'unchanged' };
    if (res.status === 202) return { status: 'pending' };
    if (res.status !== 200 && res.status !== 206) return { status: 'http-error', httpStatus: res.status };
    const buf = Buffer.from(await res.arrayBuffer());
    const dataUrl = imageBufferToDataUrl(buf);
    if (!dataUrl) return { status: 'invalid-image' };
    return { status: 'updated', dataUrl, etag: res.headers.get('etag') || null };
  } catch {
    return { status: 'network-error' };
  } finally {
    clearTimeout(timer);
  }
}

export async function syncBindingFromGadget({
  nativeStore,
  credentialStore,
  workerId,
  bindingId,
  preferLight = false,
  fetchImpl = globalThis.fetch,
  openWs = openBinaryWebSocket,
  allowLoopback = false,
  timeoutMs = FETCH_TIMEOUT_MS,
}) {
  const binding = nativeStore.getActiveBindingForWorker(workerId);
  if (!binding || binding.bindingId !== bindingId || binding.status !== 'ready' || binding.ownerMemberId !== 'owner') {
    return { ok: false, code: 'binding-not-ready' };
  }
  if (binding.profileDisabled) {
    return { ok: false, code: 'profile-sync-disabled' };
  }
  const cred = credentialStore?.getWorker(workerId);
  if (!cred?.access_token) {
    return { ok: false, code: 'gadget-credentials-missing' };
  }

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

  if (!vmRes.ok) {
    return {
      ok: false,
      code: vmRes.authFailed ? 'gadget-auth-rejected' : 'gadget-vm-unavailable',
      httpStatus: vmRes.status || null,
    };
  }

  const vm = vmRes.vm;
  const noiseUrl = buildNoiseUrl(vm, cred.noise_host, allowLoopback);
  const existingProfile = nativeStore.ownerProfiles()[bindingId] || null;
  let ws;
  try {
    ws = await openWs(noiseUrl, { Authorization: `Bearer ${vm.vmAuthToken}` }, { timeoutMs });
  } catch (err) {
    return {ok:false,code:'gadget-noise-failed',httpStatus:Number(err.httpStatus)||null};
  }

  let museName = null;
  let identityParsed = null;
  let avatarResult = { status: 'absent' };
  let scopeMissing = false;

  try {
    const session = await openGadgetNoiseSession(ws, { timeoutMs });
    const meResp = await session.request({ method: 'GET', path: '/api/gadget/me', service: ServiceType.SERVICE_GADGET });
    const idResp = await session.request({ method: 'GET', path: '/api/gadget/identity', service: ServiceType.SERVICE_GADGET });

    if (meResp.status === 200) {
      try {
        const meJson = JSON.parse(meResp.body.toString('utf8'));
        const candidate = meJson?.result?.muse_name;
        if (typeof candidate === 'string' && candidate.trim()) museName = candidate.trim();
      } catch {}
    }

    if (idResp.status === 401 || idResp.status === 403) {
      scopeMissing = true;
    } else if (idResp.status === 200) {
      try {
        identityParsed = parseGadgetIdentityPayload(JSON.parse(idResp.body.toString('utf8')), { preferLight });
      } catch {}
    }

    if (identityParsed?.avatarUrl) {
      const targetUrl = identityParsed.avatarUrl;
      const knownEtag = (existingProfile?.avatar && cred.avatar_path === targetUrl && cred.etag) ? cred.etag : null;
      if (targetUrl.startsWith('/')) {
        const reqHeaders = knownEtag ? [{ key: 'If-None-Match', value: knownEtag }] : [];
        const imgResp = await session.request({
          method: 'GET',
          path: targetUrl,
          headers: reqHeaders,
          service: ServiceType.SERVICE_GADGET,
          maxBytes: MAX_AVATAR_BYTES + 1024,
        }).catch(() => null);
        if (!imgResp) {
          avatarResult = { status: 'network-error' };
        } else if (imgResp.status === 304) {
          avatarResult = { status: 'unchanged' };
        } else if (imgResp.status === 202) {
          avatarResult = { status: 'pending' };
        } else if (imgResp.status === 200 || imgResp.status === 206) {
          const dataUrl = imageBufferToDataUrl(imgResp.body);
          avatarResult = dataUrl
            ? { status: 'updated', dataUrl, etag: headerValue(imgResp.headers, 'etag') }
            : { status: 'invalid-image' };
        } else {
          avatarResult = { status: 'http-error', httpStatus: imgResp.status };
        }
      } else {
        avatarResult = await fetchExternalAvatar(targetUrl, { etag: knownEtag, fetchImpl, allowLoopback, timeoutMs });
      }
    }
  } catch (err) {
    if (err instanceof NoiseProtocolError) {
      return { ok: false, code: 'gadget-noise-failed' };
    }
    throw err;
  } finally {
    ws.close();
  }

  const resolvedName = museName || identityParsed?.name || vm.vmName || existingProfile?.name || null;
  let resolvedAvatar = null;
  let avatarStatus = avatarResult.status;

  if (avatarResult.status === 'updated') {
    resolvedAvatar = avatarResult.dataUrl;
  } else if (avatarResult.status === 'unchanged' && existingProfile?.avatar) {
    resolvedAvatar = existingProfile.avatar;
  } else if (identityParsed?.avatarExplicitlyCleared) {
    resolvedAvatar = null;
    avatarStatus = 'cleared';
  } else if (existingProfile?.avatar) {
    // Preserve last valid personal image on transient error / 202 pending / missing scope.
    resolvedAvatar = existingProfile.avatar;
    if (avatarStatus !== 'pending') avatarStatus = scopeMissing ? 'missing-scope-retained' : 'retained-previous';
  } else if (scopeMissing) {
    avatarStatus = 'missing-identity-scope';
  }

  const profile = {
    ...(existingProfile?.description ? { description: existingProfile.description } : {}),
    ...(identityParsed?.fields || {}),
    ...(resolvedName ? { name: resolvedName } : {}),
    ...(resolvedAvatar ? { avatar: resolvedAvatar } : {}),
  };

  let updatedBinding;
  try {
    updatedBinding = nativeStore.confirmIdentity(bindingId, GADGET_ISSUER, vm.vmId, profile);
  } catch (err) {
    if (err?.message === 'identity-changed') {
      return { ok: false, code: 'identity-changed' };
    }
    return { ok: false, code: err?.message || 'confirm-identity-failed' };
  }

  credentialStore.updateCacheMeta(workerId, {
    preferred_vm_id: vm.vmId,
    ...(identityParsed?.avatarUrl ? { avatar_path: identityParsed.avatarUrl } : {}),
    ...(avatarResult.etag ? { etag: avatarResult.etag } : {}),
    ...(identityParsed?.updatedMs ? { updated_ms: identityParsed.updatedMs } : {}),
  });

  return {
    ok: true,
    binding: updatedBinding,
    vmId: vm.vmId,
    nameSynced: Boolean(resolvedName),
    avatarSynced: Boolean(resolvedAvatar),
    avatarStatus,
    scopeMissing,
  };
}

export function createGadgetIdentitySync({
  dataDir,
  nativeStore,
  credentialsFile = process.env.OMNIMUSE_GADGET_CREDENTIALS_FILE || join(dataDir, 'gadget-credentials.json'),
  fetchImpl = globalThis.fetch,
  openWs = openBinaryWebSocket,
  allowLoopback = false,
} = {}) {
  const credentialStore = new GadgetCredentialStore(credentialsFile, { allowLoopback });
  return {
    credentialStore,
    summary() {
      return credentialStore.summaryAll();
    },
    configureWorker(workerId, record) {
      return credentialStore.setWorker(workerId, record);
    },
    removeWorker(workerId) {
      return credentialStore.removeWorker(workerId);
    },
    syncWorker(workerId, bindingId, opts = {}) {
      return syncBindingFromGadget({
        nativeStore,
        credentialStore,
        workerId,
        bindingId,
        preferLight: Boolean(opts.preferLight),
        fetchImpl,
        openWs,
        allowLoopback,
      });
    },
  };
}

if (import.meta.main) {
  const { NativeProtocolStore } = await import('./store.mjs');
  const args = process.argv.slice(2);
  const argVal = (flag, fallback = null) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
  };
  const dataDir = argVal('--data-dir', process.env.OMNIMUSE_ORCHESTRATOR_DIR || join(process.env.LOCALAPPDATA || '.', 'OmniMuse', 'resident', 'orchestrator'));
  const workerId = argVal('--worker', 'omi');
  const preferLight = args.includes('--light');
  const nativeStore = new NativeProtocolStore(dataDir);
  const b = nativeStore.getActiveBindingForWorker(workerId);
  if (!b || b.status !== 'ready') {
    console.log(JSON.stringify({ ok: false, code: 'binding-not-ready', workerId }));
    process.exit(1);
  }
  const sync = createGadgetIdentitySync({ dataDir, nativeStore });
  const result = await sync.syncWorker(workerId, b.bindingId, { preferLight });
  console.log(JSON.stringify({
    ok: result.ok,
    code: result.code || null,
    workerId,
    nameSynced: Boolean(result.nameSynced),
    avatarSynced: Boolean(result.avatarSynced),
    avatarStatus: result.avatarStatus || null,
    scopeMissing: Boolean(result.scopeMissing),
  }));
  process.exit(result.ok ? 0 : 1);
}
