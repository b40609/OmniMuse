// Durable atomic state store for OmniMuse Native Muse protocol.
// Zero PostgreSQL, zero plaintext secrets on disk (all tickets, codes, tokens stored as SHA-256 hashes).

import { replaceFile } from '../atomic.mjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const NATIVE_SCHEMA_VERSION = 1;
export const TICKET_TTL_MS = 10 * 60_000;
export const AUTH_CODE_TTL_MS = 60_000;
export const ACCESS_TOKEN_TTL_MS = 15 * 60_000;
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60_000;
export const CHALLENGE_TTL_MS = 10 * 60_000;
const MAX_UNBOUND_CLIENTS = 64;
const MAX_RECEIPTS = 1000;

export function sha256Hex(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

export function sha256Base64Url(value) {
  return createHash('sha256').update(String(value)).digest('base64url');
}

export function opaqueSecret(prefix, bytes = 24) {
  return `${prefix}${randomBytes(bytes).toString('base64url')}`;
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

function defaultState() {
  return {
    schemaVersion: NATIVE_SCHEMA_VERSION,
    bindings: {},      // bindingId -> BindingRecord
    clients: {},       // clientId -> DynamicClient
    authCodes: {},     // codeHash -> AuthCodeRecord
    grants: {},        // grantId -> GrantRecord
    accessTokens: {},  // tokenHash -> AccessTokenRecord
    refreshTokens: {}, // tokenHash -> RefreshTokenRecord
    receipts: {},      // `${bindingId}:${generation}:${commandKey}` -> { requestHash, status, response, at }
    doorbell: {},      // workerId -> { day, dailyCount, lastSentAt, issueCounts: {} }
  };
}

function atomicWriteJson(filePath, value) {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  replaceFile(tmp, filePath);
}

// Local operator holds survive restarts without mutating or resubmitting any task.
function readHolds(dir) {
  if (!dir) return new Set();
  let ids;
  try { ids = JSON.parse(readFileSync(join(dir, 'queue-holds.json'), 'utf8')); }
  catch (err) {
    if (err.code === 'ENOENT') return new Set();
    throw err;
  }
  if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string' && id.trim()))
    throw Error('invalid-queue-holds');
  return new Set(ids);
}

export class NativeProtocolStore {
  constructor(dataDir) {
    if (!dataDir || typeof dataDir !== 'string') {
      throw new Error('NativeProtocolStore requires dataDir');
    }
    this.dataDir = dataDir;
    this.queueHolds = readHolds(dataDir);
    this.statePath = join(dataDir, 'native-protocol.json');
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  }

  load() {
    if (!existsSync(this.statePath)) {
      const init = defaultState();
      atomicWriteJson(this.statePath, init);
      return init;
    }
    const raw = JSON.parse(readFileSync(this.statePath, 'utf8'));
    return {
      ...defaultState(),
      ...raw,
      schemaVersion: NATIVE_SCHEMA_VERSION,
    };
  }

  save(state) {
    atomicWriteJson(this.statePath, state);
  }

  mutate(fn) {
    const state = this.load();
    const result = fn(state);
    this.save(state);
    return result;
  }

  createPairing({ workerId, workerLabel = workerId, ownerMemberId = 'owner', doorbellEmail = null, replaceBindingId = null } = {}, nowMs = Date.now()) {
    if (!workerId || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(workerId)) {
      throw new Error('invalid-worker-id');
    }
    if (doorbellEmail !== null && doorbellEmail !== '' && !/^[a-z0-9._%+-]+@muse\.ai$/i.test(doorbellEmail)) {
      throw new Error('doorbell-must-be-muse-ai');
    }
    const ticket = opaqueSecret('om_pair_', 24);
    const ticketHash = sha256Hex(ticket);

    return this.mutate(state => {
      let generation = 1;
      let bindingId = randomUUID();
      if (replaceBindingId && state.bindings[replaceBindingId]) {
        const prev = state.bindings[replaceBindingId];
        generation = prev.generation + 1;
        prev.status = 'revoked';
        prev.revokedAt = new Date(nowMs).toISOString();
        this.#revokeBindingGrantsInState(state, prev.bindingId, nowMs);
      } else {
        // Compute next generation across any prior bindings for this workerId
        for (const existing of Object.values(state.bindings)) {
          if (existing.workerId === workerId) {
            generation = Math.max(generation, existing.generation + 1);
            if (existing.status !== 'revoked') {
              existing.status = 'revoked';
              existing.revokedAt = new Date(nowMs).toISOString();
              this.#revokeBindingGrantsInState(state, existing.bindingId, nowMs);
            }
          }
        }
      }

      const nowIso = new Date(nowMs).toISOString();
      const binding = {
        bindingId,
        workerId,
        workerLabel: String(workerLabel || workerId).slice(0, 80),
        ownerMemberId: String(ownerMemberId || 'owner').trim() || 'owner',
        generation,
        revision: 1,
        status: 'pairing', // pairing -> connected -> ready -> revoked
        paired: false,
        backgroundReplyVerified: false,
        ticketHash,
        ticketExpiresAt: new Date(nowMs + TICKET_TTL_MS).toISOString(),
        grantId: null,
        challenge: null,
        doorbellEmail: doorbellEmail ? doorbellEmail.trim().toLowerCase() : null,
        lastSignalAt: null,
        lastWorkerActivityAt: null,
        lastVerifiedReplyAt: null,
        stopBoundary: {
          status: 'none',
          stopNonce: null,
          taskId: null,
          attemptId: null,
          nativeEffectsUnknown: false,
          updatedAt: null,
        },
        cleanup: {
          detectorRemovalRequested: false,
          detectorRemoved: false,
          workerQuiescenceReported: false,
        },
        createdAt: nowIso,
        updatedAt: nowIso,
        revokedAt: null,
      };
      state.bindings[bindingId] = binding;
      return { binding: this.publicBinding(binding), ticket };
    });
  }

  _effectiveOwnerMemberId(b) {
    if (!b) return null;
    if (Object.hasOwn(b, 'ownerMemberId')) return b.ownerMemberId;
    return ['omi', 'muse-trial'].includes(b.workerId) ? 'owner' : null;
  }

  // Called only by a trusted identity verifier. Pairing requests, labels and
  // self-reported client fields never establish continuity.
  confirmIdentity(bindingId, issuer, subject, profile) {
    if (![issuer, subject].every(v => typeof v === 'string' && v.trim())) throw new Error('missing-identity');
    const result = this.mutate(state => {
      const b = state.bindings[bindingId];
      if (b?.status !== 'ready') throw new Error('inactive-binding');
      const ownerMemberId = this._effectiveOwnerMemberId(b);
      const key = sha256Hex(JSON.stringify([ownerMemberId, issuer, subject]));
      const legacyKey = !Object.hasOwn(b, 'ownerMemberId')
        ? sha256Hex(JSON.stringify([undefined, issuer, subject]))
        : null;
      if (b.identityKey && b.identityKey !== key && b.identityKey !== legacyKey) throw new Error('identity-changed');
      if (!Object.hasOwn(b, 'ownerMemberId') && ownerMemberId === 'owner') {
        b.ownerMemberId = 'owner';
      }
      // Fence only a newly identified duplicate. Never transfer authority or merge records.
      if (!b.identityKey && Object.values(state.bindings).some(other =>
          other.workerId !== b.workerId && other.status === 'ready' &&
          this._effectiveOwnerMemberId(other) === ownerMemberId && other.identityKey === key)) {
        b.status = 'revoked';
        b.revokedAt = b.updatedAt = new Date().toISOString();
        b.revokeReason = 'identity-already-connected';
        b.revision++;
        b.ticketHash = b.challenge = null;
        this.#revokeBindingGrantsInState(state,bindingId,Date.now());
        return null;
      }
      b.identityKey = key;
      // Only an authenticated adapter can supply these optional display fields.
      // A new binding never inherits profile data from a previous occupant.
      if (profile !== undefined && ownerMemberId === 'owner' && !b.profileDisabled) {
        const display = { syncedAt: new Date().toISOString() };
        for (const field of ['name', 'description', 'appearance', 'language', 'tone', 'personality', 'introduction']) {
          const value = profile?.[field];
          if (typeof value === 'string' && value.trim()) {
            display[field] = value.trim().slice(0, field === 'name' ? 80 : 400);
          }
        }
        const avatar = profile?.avatar;
        if (typeof avatar === 'string' && avatar.length <= 256000 &&
            /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar)) {
          display.avatar = avatar;
        }
        b.ownerProfile = display;
      }
      return this.publicBinding(b);
    });
    if (!result) throw new Error('identity-already-connected');
    return result;
  }

  ownerProfiles() {
    const {bindings, ownerAliases = {}} = this.load();
    return Object.fromEntries(Object.values(bindings)
      .filter(b => this._effectiveOwnerMemberId(b) === 'owner' && b.status === 'ready' && b.identityKey &&
        (b.ownerProfile || ownerAliases[b.identityKey]))
      .map(b => [b.bindingId, { ...b.ownerProfile, ...(ownerAliases[b.identityKey] ?
        { alias:ownerAliases[b.identityKey] } : {}) } ]));
  }

  setProfileSync(bindingId, enabled, previous) {
    return this.mutate(state=>{
      const b=state.bindings[bindingId];
      if (this._effectiveOwnerMemberId(b)!=='owner' || b.status!=='ready' || !b.identityKey ||
          typeof enabled!=='boolean' || enabled!==!!b.profileDisabled ||
          previous!==(b.ownerProfile?.syncedAt ?? null)) return false;
      b.profileDisabled=!enabled;
      if (!enabled) b.sideChatOptIn=false;
      if (!enabled) delete b.ownerProfile;
      return true;
    });
  }

  setOwnerAlias(bindingId, alias, previous) {
    return this.mutate(state => {
      const b = state.bindings[bindingId];
      if (this._effectiveOwnerMemberId(b) !== 'owner' || b.status !== 'ready' || !b.identityKey ||
          typeof alias !== 'string' || alias.length > 80 || /[\x00-\x1f]/u.test(alias) ||
          (state.ownerAliases?.[b.identityKey] || '') !== previous) return false;
      state.ownerAliases ??= {};
      if (alias.trim()) state.ownerAliases[b.identityKey] = alias.trim();
      else delete state.ownerAliases[b.identityKey];
      return true;
    });
  }

  publicBinding(b) {
    if (!b) return null;
    const copy = { ...b };
    // Pre-membership pairings had no owner field. Never reinterpret an
    // explicit value (even an invalid one) as the owner's identity.
    if (!Object.hasOwn(b, 'ownerMemberId') && ['omi', 'muse-trial'].includes(b.workerId)) {
      copy.ownerMemberId = 'owner';
    }
    copy.isPrimary = copy.workerId === (this.primaryWorker?.() || 'omi');
    delete copy.ownerProfile;
    delete copy.queueWake;
    delete copy.lastOfferedAttemptId;
    delete copy.ticketHash;
    return copy;
  }

  getBinding(bindingId) {
    const state = this.load();
    return this.publicBinding(state.bindings[bindingId] || null);
  }

  listBindings({ ownerMemberId = null } = {}) {
    const state = this.load();
    return Object.values(state.bindings)
      .map(b => this.publicBinding(b))
      .filter(b => !ownerMemberId || b.ownerMemberId === ownerMemberId)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  // Read raw records here. publicBinding asks the ledger for the current primary.
  retainsPersonalAccess(workerId) {
    const bindings = Object.values(this.load().bindings).filter(b => b.workerId === workerId);
    if (!bindings.length) return true;
    const first = bindings.find(b => b.generation === 1);
    const latest = bindings.reduce((a, b) => a.generation > b.generation ? a : b);
    return latest.status === 'ready' && (latest === first ||
      (!!first?.identityKey && first.identityKey === latest.identityKey));
  }

  getActiveBindingForWorker(workerId) {
    const state = this.load();
    const matches = Object.values(state.bindings)
      .filter(b => b.workerId === workerId && b.status !== 'revoked')
      .sort((a, b) => b.generation - a.generation);
    return this.publicBinding(matches[0] || null);
  }

  issueReadinessChallenge(bindingId, nowMs = Date.now()) {
    return this.mutate(state => {
      const b = state.bindings[bindingId];
      if (!b || b.status === 'revoked') throw new Error('binding-not-active');
      if (!b.paired) throw new Error('binding-not-paired');
      const nonce = opaqueSecret('om_chk_', 18);
      b.challenge = {
        nonce,
        issuedAt: new Date(nowMs).toISOString(),
        expiresAt: new Date(nowMs + CHALLENGE_TTL_MS).toISOString(),
        verifiedAt: null,
      };
      b.revision += 1;
      b.updatedAt = new Date(nowMs).toISOString();
      return this.publicBinding(b);
    });
  }

  revokeBinding(bindingId, { reason = 'operator-revoked' } = {}, nowMs = Date.now()) {
    return this.mutate(state => {
      const b = state.bindings[bindingId];
      if (!b) throw new Error('binding-not-found');
      const nowIso = new Date(nowMs).toISOString();
      b.status = 'revoked';
      b.revokedAt = nowIso;
      b.revokeReason = String(reason || 'operator-revoked').slice(0, 160);
      b.ticketHash = null;
      b.challenge = null;
      b.revision += 1;
      b.updatedAt = nowIso;
      b.stopBoundary = {
        ...b.stopBoundary,
        status: b.stopBoundary?.status === 'worker_quiescent' ? 'worker_quiescent' : 'cannot_confirm',
        nativeEffectsUnknown: true,
        updatedAt: nowIso,
      };
      this.#revokeBindingGrantsInState(state, bindingId, nowMs);
      return this.publicBinding(b);
    });
  }

  #revokeBindingGrantsInState(state, bindingId, nowMs) {
    const nowIso = new Date(nowMs).toISOString();
    for (const grant of Object.values(state.grants)) {
      if (grant.bindingId === bindingId && !grant.revokedAt) {
        grant.revokedAt = nowIso;
      }
    }
    for (const [hash, at] of Object.entries(state.accessTokens)) {
      if (at.bindingId === bindingId) delete state.accessTokens[hash];
    }
    for (const [hash, rt] of Object.entries(state.refreshTokens)) {
      if (rt.bindingId === bindingId) rt.revokedAt = nowIso;
    }
    for (const [hash, ac] of Object.entries(state.authCodes)) {
      if (ac.bindingId === bindingId) delete state.authCodes[hash];
    }
  }

  pruneExpiredInState(state, nowMs = Date.now()) {
    for (const [hash, ac] of Object.entries(state.authCodes)) {
      if (ac.expiresAtMs <= nowMs || ac.usedAt) delete state.authCodes[hash];
    }
    for (const [hash, at] of Object.entries(state.accessTokens)) {
      if (at.expiresAtMs <= nowMs) delete state.accessTokens[hash];
    }
    // Cap dynamic clients to prevent public DCR bloat
    const clientEntries = Object.entries(state.clients);
    if (clientEntries.length > MAX_UNBOUND_CLIENTS) {
      const boundIds = new Set(Object.values(state.grants).filter(g => !g.revokedAt).map(g => g.clientId));
      const removable = clientEntries
        .filter(([id]) => !boundIds.has(id))
        .sort((a, b) => (a[1].issuedAtMs || 0) - (b[1].issuedAtMs || 0));
      while (Object.keys(state.clients).length > MAX_UNBOUND_CLIENTS && removable.length > 0) {
        const [dropId] = removable.shift();
        delete state.clients[dropId];
      }
    }
    const receiptKeys = Object.keys(state.receipts);
    if (receiptKeys.length > MAX_RECEIPTS) {
      const sorted = receiptKeys.sort((a, b) => (state.receipts[a].atMs || 0) - (state.receipts[b].atMs || 0));
      for (const k of sorted.slice(0, receiptKeys.length - MAX_RECEIPTS)) {
        delete state.receipts[k];
      }
    }
  }

  recordReceiptInState(state, bindingId, generation, commandKey, requestHash, status, response, nowMs = Date.now()) {
    const key = `${bindingId}:${generation}:${commandKey}`;
    state.receipts[key] = { requestHash, status, response, atMs: nowMs };
    this.pruneExpiredInState(state, nowMs);
  }

  lookupReceiptInState(state, bindingId, generation, commandKey) {
    return state.receipts[`${bindingId}:${generation}:${commandKey}`] || null;
  }
}
