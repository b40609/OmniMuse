// Member invitations, scoped HttpOnly sessions, mutual cross-member worker lending grants,
// agent-to-agent permission matrix, isolated member notes, and hash-chained break-glass audit.
// Zero external dependencies; all invitation codes and session tokens are stored exclusively as SHA-256 hashes.

import { replaceFile } from './atomic.mjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { PolicyError } from './policy.mjs';

export const MEMBERS_SCHEMA_VERSION = 1;
export const OWNER_MEMBER_ID = 'owner';
export const DEFAULT_INVITE_TTL_HOURS = 72;
export const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60_000;
export const DEFAULT_INSPECTION_TTL_MS = 30 * 60_000;
export const MAX_NOTE_BYTES = 64 * 1024;
export const MAX_NOTES_PER_MEMBER = 40;
export const MAX_CUSTOM_WORKERS_PER_MEMBER = 3;

const REDEEM_WINDOW_MS = 10 * 60_000;
const REDEEM_MAX_FAILURES = 10;
const NOTE_NAME_RE = /^[a-zA-Z0-9\u4e00-\u9fff][a-zA-Z0-9\u4e00-\u9fff._ -]{0,60}\.(md|txt)$/i;
const FORBIDDEN_NOTE_RE = /(^|\.)(env|auth|pem|key|p12|pfx|kdbx)$|(secret|password|passwd|token|credential|doorbell)/i;

function nowIso(ms = Date.now()) {
  return new Date(ms).toISOString();
}

export function sha256Hex(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

function opaqueToken(prefix, bytes = 24) {
  return `${prefix}${randomBytes(bytes).toString('base64url')}`;
}

function atomicWriteJson(filePath, value) {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  replaceFile(tmp, filePath);
}

function defaultState(nowMs = Date.now()) {
  const ts = nowIso(nowMs);
  return {
    schemaVersion: MEMBERS_SCHEMA_VERSION,
    members: {
      [OWNER_MEMBER_ID]: {
        memberId: OWNER_MEMBER_ID,
        role: 'owner',
        displayName: '擁有者',
        status: 'active',
        t3Allowed: true,
        allowCustomWorkers: true,
        maxCustomWorkers: 16,
        createdAt: ts,
        updatedAt: ts,
        revokedAt: null,
      },
    },
    invites: {},
    sessions: {},
    grants: {},
    inspections: {},
    agentCallLog: {}, // grantId -> [timestampMs, ...]
  };
}

function isGrantActive(grant, nowMs = Date.now()) {
  if (!grant) return false;
  if (grant.status !== 'active') return false;
  if (!grant.lenderApprovedAt || !grant.borrowerApprovedAt) return false;
  if (grant.revokedAt) return false;
  if (grant.expiresAt && Date.parse(grant.expiresAt) <= nowMs) return false;
  return true;
}

function isInspectionActive(ins, nowMs = Date.now()) {
  if (!ins) return false;
  if (ins.status !== 'active') return false;
  if (ins.revokedAt) return false;
  if (!ins.expiresAt || Date.parse(ins.expiresAt) <= nowMs) return false;
  return true;
}

export class MemberStore {
  constructor(dataDir) {
    if (!dataDir || typeof dataDir !== 'string') {
      throw new PolicyError('invalid-data-dir', 'MemberStore dataDir is required');
    }
    this.dataDir = dataDir;
    this.filePath = join(dataDir, 'members.json');
    this.auditPath = join(dataDir, 'breakglass-audit.jsonl');
    this.membersRoot = join(dataDir, 'members');
    this.redeemFailures = new Map(); // ip -> [tsMs, ...]
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    mkdirSync(this.membersRoot, { recursive: true, mode: 0o700 });
  }

  load(nowMs = Date.now()) {
    if (!existsSync(this.filePath)) {
      const init = defaultState(nowMs);
      atomicWriteJson(this.filePath, init);
      return init;
    }
    const raw = JSON.parse(readFileSync(this.filePath, 'utf8'));
    const base = defaultState(nowMs);
    const state = {
      ...base,
      ...raw,
      schemaVersion: MEMBERS_SCHEMA_VERSION,
      members: { ...base.members, ...(raw.members || {}) },
      invites: raw.invites || {},
      sessions: raw.sessions || {},
      grants: raw.grants || {},
      inspections: raw.inspections || {},
      agentCallLog: raw.agentCallLog || {},
    };
    // Ensure owner record is always intact and cannot be downgraded
    state.members[OWNER_MEMBER_ID] = {
      ...base.members[OWNER_MEMBER_ID],
      ...(state.members[OWNER_MEMBER_ID] || {}),
      memberId: OWNER_MEMBER_ID,
      role: 'owner',
      status: 'active',
      t3Allowed: true,
    };
    return state;
  }

  save(state) {
    atomicWriteJson(this.filePath, state);
  }

  mutate(fn, nowMs = Date.now()) {
    const state = this.load(nowMs);
    const result = fn(state);
    this.save(state);
    return result;
  }

  // Append-only hash-chained break-glass audit log (tamper-evident for both owner & member).
  appendAudit(type, payload = {}, nowMs = Date.now()) {
    let prevHash = '0'.repeat(64);
    let seq = 1;
    if (existsSync(this.auditPath)) {
      const lines = readFileSync(this.auditPath, 'utf8').trim().split(/\r?\n/).filter(Boolean);
      seq = lines.length + 1;
      if (lines.length > 0) {
        try {
          const last = JSON.parse(lines[lines.length - 1]);
          if (typeof last.entryHash === 'string') prevHash = last.entryHash;
        } catch {
          prevHash = 'corrupted';
        }
      }
    }
    const body = {
      seq,
      at: nowIso(nowMs),
      type,
      ...payload,
      prevHash,
    };
    const entryHash = sha256Hex(JSON.stringify(body));
    const full = { ...body, entryHash };
    appendFileSync(this.auditPath, JSON.stringify(full) + '\n', { encoding: 'utf8', mode: 0o600 });
    return full;
  }

  readAudit({ targetMemberId = null, limit = 100 } = {}) {
    if (!existsSync(this.auditPath)) return { entries: [], chainValid: true };
    const lines = readFileSync(this.auditPath, 'utf8').trim().split(/\r?\n/).filter(Boolean);
    let prevHash = '0'.repeat(64);
    let chainValid = true;
    const all = [];
    for (const line of lines) {
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        chainValid = false;
        continue;
      }
      const { entryHash, ...rest } = parsed;
      const expected = sha256Hex(JSON.stringify(rest));
      if (parsed.prevHash !== prevHash || entryHash !== expected) {
        chainValid = false;
      }
      prevHash = typeof entryHash === 'string' ? entryHash : 'invalid';
      if (!targetMemberId || parsed.targetMemberId === targetMemberId) {
        all.push(parsed);
      }
    }
    return {
      entries: all.slice(-Math.max(1, Math.min(Number(limit) || 100, 500))).reverse(),
      chainValid,
      totalEntries: lines.length,
    };
  }

  // --- Members & Invitations ---

  listMembers() {
    const state = this.load();
    return Object.values(state.members).sort((a, b) => {
      if (a.memberId === OWNER_MEMBER_ID) return -1;
      if (b.memberId === OWNER_MEMBER_ID) return 1;
      return String(b.createdAt).localeCompare(String(a.createdAt));
    });
  }

  getMember(memberId) {
    const state = this.load();
    return state.members[memberId] || null;
  }

  requireActiveMember(memberId) {
    const m = this.getMember(memberId);
    if (!m || m.status !== 'active') {
      throw new PolicyError('member-not-active', `Member is not active: ${memberId}`);
    }
    return m;
  }

  listInvites(nowMs = Date.now()) {
    const state = this.load(nowMs);
    return Object.values(state.invites)
      .map(inv => {
        const copy = { ...inv };
        delete copy.codeHash;
        copy.expired = Date.parse(inv.expiresAt) <= nowMs;
        copy.usable = !inv.revokedAt && !copy.expired && (inv.usedCount || 0) < (inv.maxUses || 1);
        return copy;
      })
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  createInvite({
    label = '',
    ttlHours = DEFAULT_INVITE_TTL_HOURS,
    allowCustomWorkers = true,
    maxCustomWorkers = MAX_CUSTOM_WORKERS_PER_MEMBER,
    reloginMemberId = null,
  } = {}, nowMs = Date.now()) {
    const hours = Number(ttlHours);
    if (!Number.isFinite(hours) || hours < 1 || hours > 168) {
      throw new PolicyError('invalid-invite-ttl', 'ttlHours must be between 1 and 168');
    }
    const cleanLabel = String(label || '').trim().slice(0, 80);
    const code = opaqueToken(reloginMemberId ? 'om_login_' : 'om_inv_', 21);
    const codeHash = sha256Hex(code);
    const inviteId = `inv-${nowMs.toString(36)}-${randomUUID().slice(0, 8)}`;

    const invite = this.mutate(state => {
      if (reloginMemberId) {
        const target = state.members[reloginMemberId];
        if (!target || target.memberId === OWNER_MEMBER_ID || target.status !== 'active') {
          throw new PolicyError('member-not-found', `Active friend member not found: ${reloginMemberId}`);
        }
      }
      const ts = nowIso(nowMs);
      const record = {
        inviteId,
        codeHash,
        kind: reloginMemberId ? 'relogin' : 'signup',
        reloginMemberId: reloginMemberId || null,
        label: cleanLabel || (reloginMemberId ? `重登碼 (${state.members[reloginMemberId]?.displayName})` : '受邀朋友'),
        allowCustomWorkers: Boolean(allowCustomWorkers),
        maxCustomWorkers: Math.max(0, Math.min(Number(maxCustomWorkers) || MAX_CUSTOM_WORKERS_PER_MEMBER, 5)),
        maxUses: 1,
        usedCount: 0,
        expiresAt: nowIso(nowMs + Math.round(hours * 3600_000)),
        claimedByMemberId: null,
        claimedAt: null,
        revokedAt: null,
        createdAt: ts,
      };
      state.invites[inviteId] = record;
      const pub = { ...record };
      delete pub.codeHash;
      return pub;
    }, nowMs);

    return { invite, code };
  }

  revokeInvite(inviteId, nowMs = Date.now()) {
    return this.mutate(state => {
      const inv = state.invites[inviteId];
      if (!inv) throw new PolicyError('invite-not-found', `Invite not found: ${inviteId}`);
      inv.revokedAt = nowIso(nowMs);
      const pub = { ...inv };
      delete pub.codeHash;
      return pub;
    }, nowMs);
  }

  #checkRedeemRateLimit(clientKey, nowMs) {
    const key = String(clientKey || 'unknown');
    const list = (this.redeemFailures.get(key) || []).filter(ts => nowMs - ts < REDEEM_WINDOW_MS);
    if (list.length >= REDEEM_MAX_FAILURES) {
      this.redeemFailures.set(key, list);
      throw new PolicyError('rate-limited', 'Too many invalid invite attempts; try again later', { retryAfterSec: 600 });
    }
    this.redeemFailures.set(key, list);
  }

  #recordRedeemFailure(clientKey, nowMs) {
    const key = String(clientKey || 'unknown');
    const list = (this.redeemFailures.get(key) || []).filter(ts => nowMs - ts < REDEEM_WINDOW_MS);
    list.push(nowMs);
    this.redeemFailures.set(key, list);
  }

  redeemInvite({ code, displayName = '', clientKey = 'unknown' } = {}, nowMs = Date.now()) {
    this.#checkRedeemRateLimit(clientKey, nowMs);
    const cleanCode = String(code || '').trim();
    if (!cleanCode || cleanCode.length < 16 || cleanCode.length > 200) {
      this.#recordRedeemFailure(clientKey, nowMs);
      throw new PolicyError('invalid-invite-code', 'Invalid invitation code');
    }
    const codeHash = sha256Hex(cleanCode);
    const sessionToken = opaqueToken('om_sess_', 32);
    const sessionHash = sha256Hex(sessionToken);

    try {
      const result = this.mutate(state => {
        const inv = Object.values(state.invites).find(i => i.codeHash === codeHash);
        if (!inv || inv.revokedAt || (inv.usedCount || 0) >= (inv.maxUses || 1)) {
          throw new PolicyError('invalid-invite-code', 'Invitation code is invalid or already used');
        }
        if (Date.parse(inv.expiresAt) <= nowMs) {
          throw new PolicyError('invite-expired', 'Invitation code has expired');
        }

        const ts = nowIso(nowMs);
        let member;
        if (inv.kind === 'relogin' && inv.reloginMemberId) {
          member = state.members[inv.reloginMemberId];
          if (!member || member.status !== 'active') {
            throw new PolicyError('member-not-active', 'Member account is no longer active');
          }
          if (displayName && String(displayName).trim()) {
            member.displayName = String(displayName).trim().slice(0, 40);
          }
          member.updatedAt = ts;
        } else {
          const cleanName = String(displayName || inv.label || '').trim().slice(0, 40);
          if (!cleanName) {
            throw new PolicyError('display-name-required', 'Display name is required');
          }
          const memberId = `mem_${randomBytes(6).toString('hex')}`;
          member = {
            memberId,
            role: 'member',
            displayName: cleanName,
            status: 'active',
            t3Allowed: false, // Hard default: friends cannot command owner's local T3
            allowCustomWorkers: inv.allowCustomWorkers !== false,
            maxCustomWorkers: inv.maxCustomWorkers ?? MAX_CUSTOM_WORKERS_PER_MEMBER,
            inviteId: inv.inviteId,
            createdAt: ts,
            updatedAt: ts,
            revokedAt: null,
          };
          state.members[memberId] = member;
        }

        inv.usedCount = (inv.usedCount || 0) + 1;
        inv.claimedByMemberId = member.memberId;
        inv.claimedAt = ts;

        const sessionId = randomUUID();
        state.sessions[sessionHash] = {
          sessionId,
          memberId: member.memberId,
          createdAt: ts,
          expiresAtMs: nowMs + DEFAULT_SESSION_TTL_MS,
          lastSeenAt: ts,
          revokedAt: null,
        };
        this.#pruneSessionsInState(state, nowMs);
        return { member: { ...member }, sessionId, expiresAt: nowIso(nowMs + DEFAULT_SESSION_TTL_MS) };
      }, nowMs);

      // Provision isolated member notes directory
      mkdirSync(this.getMemberNotesDir(result.member.memberId), { recursive: true, mode: 0o700 });
      return { ...result, sessionToken };
    } catch (err) {
      if (err instanceof PolicyError && ['invalid-invite-code', 'invite-expired'].includes(err.code)) {
        this.#recordRedeemFailure(clientKey, nowMs);
      }
      throw err;
    }
  }

  authenticateSession(rawToken, nowMs = Date.now()) {
    if (typeof rawToken !== 'string' || !rawToken.trim() || rawToken.length > 256) return null;
    const hash = sha256Hex(rawToken.trim());
    const state = this.load(nowMs);
    const sess = state.sessions[hash];
    if (!sess || sess.revokedAt || sess.expiresAtMs <= nowMs) return null;
    const member = state.members[sess.memberId];
    if (!member || member.status !== 'active') return null;
    return {
      sessionId: sess.sessionId,
      memberId: member.memberId,
      member: { ...member },
    };
  }

  revokeSessionToken(rawToken, nowMs = Date.now()) {
    if (typeof rawToken !== 'string' || !rawToken.trim()) return false;
    const hash = sha256Hex(rawToken.trim());
    return this.mutate(state => {
      if (!state.sessions[hash]) return false;
      delete state.sessions[hash];
      return true;
    }, nowMs);
  }

  setMemberStatus(memberId, status, { reason = null, t3Allowed } = {}, nowMs = Date.now()) {
    if (memberId === OWNER_MEMBER_ID) {
      throw new PolicyError('cannot-modify-owner', 'Cannot suspend or revoke the owner account');
    }
    if (status !== undefined && !['active', 'suspended', 'revoked'].includes(status)) {
      throw new PolicyError('invalid-member-status', `Invalid member status: ${status}`);
    }
    return this.mutate(state => {
      const m = state.members[memberId];
      if (!m) throw new PolicyError('member-not-found', `Member not found: ${memberId}`);
      const ts = nowIso(nowMs);
      if (status !== undefined) {
        m.status = status;
        m.statusReason = reason ? String(reason).slice(0, 160) : null;
        if (status === 'revoked') m.revokedAt = ts;
      }
      if (typeof t3Allowed === 'boolean') {
        m.t3Allowed = t3Allowed;
      }
      m.updatedAt = ts;

      const revokedGrantIds = [];
      if (m.status !== 'active') {
        // Immediately kill all sessions of suspended/revoked member
        for (const [h, s] of Object.entries(state.sessions)) {
          if (s.memberId === memberId) delete state.sessions[h];
        }
        // Revoke all lending grants involving this member if revoked
        if (m.status === 'revoked') {
          for (const g of Object.values(state.grants)) {
            if ((g.lenderMemberId === memberId || g.borrowerMemberId === memberId) && g.status !== 'revoked') {
              g.status = 'revoked';
              g.revokedAt = ts;
              g.revokedBy = OWNER_MEMBER_ID;
              g.revokeReason = 'member-revoked';
              revokedGrantIds.push(g.grantId);
            }
          }
        }
      }
      return { member: { ...m }, revokedGrantIds };
    }, nowMs);
  }

  #pruneSessionsInState(state, nowMs) {
    for (const [h, s] of Object.entries(state.sessions)) {
      if (s.revokedAt || s.expiresAtMs <= nowMs) delete state.sessions[h];
    }
  }

  // --- Isolated Member Notes Storage ---

  getMemberNotesDir(memberId) {
    if (!memberId || !/^(owner|mem_[a-f0-9]{12})$/.test(memberId)) {
      throw new PolicyError('invalid-member-id', `Invalid memberId: ${memberId}`);
    }
    return join(this.membersRoot, memberId, 'notes');
  }

  listMemberNotes(memberId) {
    const dir = this.getMemberNotesDir(memberId);
    if (!existsSync(dir)) return [];
    const results = [];
    for (const entry of readdirSync(dir)) {
      if (!NOTE_NAME_RE.test(entry) || FORBIDDEN_NOTE_RE.test(entry)) continue;
      const full = join(dir, entry);
      let st;
      try { st = lstatSync(full); } catch { continue; }
      if (!st.isFile() || st.isSymbolicLink() || st.size > MAX_NOTE_BYTES) continue;
      results.push({
        name: entry,
        bytes: st.size,
        updatedAt: st.mtime.toISOString(),
        path: full,
      });
    }
    return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  saveMemberNote(memberId, name, content) {
    this.requireActiveMember(memberId);
    const cleanName = basename(String(name || '').trim());
    if (!NOTE_NAME_RE.test(cleanName) || FORBIDDEN_NOTE_RE.test(cleanName)) {
      throw new PolicyError('invalid-note-name', 'Note filename must end with .md or .txt and contain no secret patterns');
    }
    const text = String(content ?? '');
    if (!text.trim()) {
      throw new PolicyError('note-content-required', 'Note content cannot be empty');
    }
    if (Buffer.byteLength(text, 'utf8') > MAX_NOTE_BYTES) {
      throw new PolicyError('note-too-large', 'Note exceeds 64 KiB limit');
    }
    const dir = this.getMemberNotesDir(memberId);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const existing = this.listMemberNotes(memberId);
    if (!existing.some(n => n.name === cleanName) && existing.length >= MAX_NOTES_PER_MEMBER) {
      throw new PolicyError('notes-limit-reached', `Maximum ${MAX_NOTES_PER_MEMBER} notes per member`);
    }
    const full = resolve(dir, cleanName);
    if (!full.startsWith(resolve(dir))) {
      throw new PolicyError('invalid-note-path', 'Path traversal rejected');
    }
    writeFileSync(full, text, { encoding: 'utf8', mode: 0o600 });
    return { name: cleanName, bytes: Buffer.byteLength(text, 'utf8'), path: full };
  }

  readMemberNote(memberId, name) {
    const cleanName = basename(String(name || '').trim());
    if (!NOTE_NAME_RE.test(cleanName) || FORBIDDEN_NOTE_RE.test(cleanName)) {
      throw new PolicyError('invalid-note-name', 'Invalid note filename');
    }
    const dir = this.getMemberNotesDir(memberId);
    const full = resolve(dir, cleanName);
    if (!full.startsWith(resolve(dir)) || !existsSync(full)) {
      throw new PolicyError('note-not-found', `Note not found: ${cleanName}`);
    }
    const st = lstatSync(full);
    if (!st.isFile() || st.isSymbolicLink()) {
      throw new PolicyError('invalid-note-path', 'Refusing non-regular file');
    }
    return { name: cleanName, content: readFileSync(full, 'utf8'), bytes: st.size };
  }

  deleteMemberNote(memberId, name) {
    const cleanName = basename(String(name || '').trim());
    if (!NOTE_NAME_RE.test(cleanName) || FORBIDDEN_NOTE_RE.test(cleanName)) {
      throw new PolicyError('invalid-note-name', 'Invalid note filename');
    }
    const dir = this.getMemberNotesDir(memberId);
    const full = resolve(dir, cleanName);
    if (!full.startsWith(resolve(dir)) || !existsSync(full)) {
      throw new PolicyError('note-not-found', `Note not found: ${cleanName}`);
    }
    unlinkSync(full);
    return { deleted: true, name: cleanName };
  }

  getMemberMemorySources(memberId) {
    const notes = this.listMemberNotes(memberId);
    return notes.map(n => ({
      id: `member:${memberId}:${n.name}`,
      project: '*',
      path: n.path,
      tags: [n.name.replace(/\.(md|txt)$/i, '').toLowerCase()],
      personalOnly: false,
      ownerMemberId: memberId,
    }));
  }

  // --- Mutual Cross-Member Worker Lending Grants & Agent Interaction Matrix ---

  listGrants({ memberId = null, workerId = null, activeOnly = false } = {}, nowMs = Date.now()) {
    const state = this.load(nowMs);
    return Object.values(state.grants)
      .filter(g => {
        if (memberId && g.lenderMemberId !== memberId && g.borrowerMemberId !== memberId) return false;
        if (workerId && g.workerId !== workerId) return false;
        if (activeOnly && !isGrantActive(g, nowMs)) return false;
        return true;
      })
      .map(g => ({
        ...g,
        effectiveActive: isGrantActive(g, nowMs),
        usable: isGrantActive(g, nowMs) && this.usableGrant(g),
        lenderName: state.members[g.lenderMemberId]?.displayName || g.lenderMemberId,
        borrowerName: state.members[g.borrowerMemberId]?.displayName || g.borrowerMemberId,
      }))
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  proposeGrant({
    actorMemberId,
    lenderMemberId,
    borrowerMemberId,
    worker,
    dailyTaskCap = 15,
    expiresInDays = 30,
    capabilities = {},
    note = '',
  } = {}, nowMs = Date.now()) {
    if (!actorMemberId || (actorMemberId !== lenderMemberId && actorMemberId !== borrowerMemberId)) {
      throw new PolicyError('grant-actor-invalid', 'Actor must be either the lender or the borrower');
    }
    if (!lenderMemberId || !borrowerMemberId || lenderMemberId === borrowerMemberId) {
      throw new PolicyError('grant-same-member', 'Lender and borrower must be distinct members');
    }
    if (!worker || !worker.id) {
      throw new PolicyError('unknown-worker', 'Worker profile is required');
    }
    if (worker.id === 't3' || worker.channel === 't3') {
      throw new PolicyError('t3-cannot-be-lent', 'Owner local T3 worker cannot be lent to other members');
    }
    if ((worker.ownerMemberId || OWNER_MEMBER_ID) !== lenderMemberId) {
      throw new PolicyError('worker-not-owned-by-lender', `Worker ${worker.id} is not owned by ${lenderMemberId}`);
    }
    if (worker.lendable !== true) {
      throw new PolicyError('worker-not-lendable', `Worker ${worker.id} is not open for lending`);
    }
    const cap = Number(dailyTaskCap);
    if (!Number.isInteger(cap) || cap < 1 || cap > 200) {
      throw new PolicyError('invalid-daily-cap', 'dailyTaskCap must be an integer between 1 and 200');
    }
    const days = Number(expiresInDays);
    if (!Number.isFinite(days) || days < 1 || days > 365) {
      throw new PolicyError('invalid-grant-expiry', 'expiresInDays must be between 1 and 365');
    }

    const caps = {
      submit_task: capabilities.submit_task !== false,
      ask_borrower: capabilities.ask_borrower !== false,
      agent_to_agent: capabilities.agent_to_agent === true,
      maxAgentDepth: Math.max(1, Math.min(Number(capabilities.maxAgentDepth) || 2, 2)),
      maxAgentCallsPerHour: Math.max(1, Math.min(Number(capabilities.maxAgentCallsPerHour) || 10, 30)),
    };

    return this.mutate(state => {
      const lender = state.members[lenderMemberId];
      const borrower = state.members[borrowerMemberId];
      if (!lender || lender.status !== 'active') {
        throw new PolicyError('member-not-active', `Lender is not active: ${lenderMemberId}`);
      }
      if (!borrower || borrower.status !== 'active') {
        throw new PolicyError('member-not-active', `Borrower is not active: ${borrowerMemberId}`);
      }
      // Prevent duplicate pending/active grant for same (lender, borrower, worker)
      const dup = Object.values(state.grants).find(
        g => g.lenderMemberId === lenderMemberId &&
          g.borrowerMemberId === borrowerMemberId &&
          g.workerId === worker.id &&
          ['proposed_by_lender', 'proposed_by_borrower', 'active'].includes(g.status) &&
          (!g.expiresAt || Date.parse(g.expiresAt) > nowMs),
      );
      if (dup) {
        throw new PolicyError('grant-already-exists', `Active or pending grant already exists: ${dup.grantId}`);
      }

      const ts = nowIso(nowMs);
      const grantId = `gr-${nowMs.toString(36)}-${randomUUID().slice(0, 8)}`;
      const isLenderProposing = actorMemberId === lenderMemberId;
      const grant = {
        grantId,
        lenderMemberId,
        borrowerMemberId,
        workerId: worker.id,
        workerLabel: worker.label || worker.id,
        bindingId: this.bindingForGrant?.(worker.id)?.bindingId ?? null,
        status: isLenderProposing ? 'proposed_by_lender' : 'proposed_by_borrower',
        lenderApprovedAt: isLenderProposing ? ts : null,
        borrowerApprovedAt: isLenderProposing ? null : ts,
        capabilities: caps,
        dailyTaskCap: cap,
        note: String(note || '').trim().slice(0, 200) || null,
        expiresAt: nowIso(nowMs + Math.round(days * 24 * 3600_000)),
        revokedAt: null,
        revokedBy: null,
        revokeReason: null,
        createdAt: ts,
        updatedAt: ts,
      };
      state.grants[grantId] = grant;
      return {
        ...grant,
        effectiveActive: false,
        lenderName: lender.displayName,
        borrowerName: borrower.displayName,
      };
    }, nowMs);
  }

  approveGrant(grantId, actorMemberId, nowMs = Date.now()) {
    return this.mutate(state => {
      const g = state.grants[grantId];
      if (!g) throw new PolicyError('grant-not-found', `Grant not found: ${grantId}`);
      if (g.status === 'revoked') throw new PolicyError('grant-revoked', 'Cannot approve a revoked grant');
      if (g.expiresAt && Date.parse(g.expiresAt) <= nowMs) {
        throw new PolicyError('grant-expired', 'Grant proposal has expired');
      }
      if (actorMemberId !== g.lenderMemberId && actorMemberId !== g.borrowerMemberId) {
        throw new PolicyError('grant-forbidden', 'Only the lender or borrower can approve this grant');
      }
      const ts = nowIso(nowMs);
      if (actorMemberId === g.lenderMemberId) {
        if (g.lenderApprovedAt) throw new PolicyError('already-approved', 'Lender already approved; awaiting borrower');
        g.lenderApprovedAt = ts;
      } else {
        if (g.borrowerApprovedAt) throw new PolicyError('already-approved', 'Borrower already approved; awaiting lender');
        g.borrowerApprovedAt = ts;
      }
      if (g.lenderApprovedAt && g.borrowerApprovedAt) {
        g.status = 'active';
      }
      g.updatedAt = ts;
      return {
        ...g,
        effectiveActive: isGrantActive(g, nowMs),
        usable: isGrantActive(g, nowMs) && this.usableGrant(g),
        lenderName: state.members[g.lenderMemberId]?.displayName || g.lenderMemberId,
        borrowerName: state.members[g.borrowerMemberId]?.displayName || g.borrowerMemberId,
      };
    }, nowMs);
  }

  revokeGrant(grantId, actorMemberId, reason = 'revoked-by-party', nowMs = Date.now()) {
    return this.mutate(state => {
      const g = state.grants[grantId];
      if (!g) throw new PolicyError('grant-not-found', `Grant not found: ${grantId}`);
      // Either party OR the system owner can revoke any grant
      if (actorMemberId !== g.lenderMemberId && actorMemberId !== g.borrowerMemberId && actorMemberId !== OWNER_MEMBER_ID) {
        throw new PolicyError('grant-forbidden', 'Not authorized to revoke this grant');
      }
      const ts = nowIso(nowMs);
      g.status = 'revoked';
      g.revokedAt = ts;
      g.revokedBy = actorMemberId;
      g.revokeReason = String(reason || 'revoked-by-party').slice(0, 160);
      g.updatedAt = ts;
      return { ...g, effectiveActive: false };
    }, nowMs);
  }

  // Returns active mutual lending grant for (borrower -> worker), or null.
  // Only a trusted host adapter can attest to isolation in both directions.
  // A grant, a separate chat, or an assertion from the worker is not evidence.
  usableGrant(grant) {
    const b = this.bindingForGrant?.(grant.workerId);
    return !!b && this.lendingAllowed?.(grant.workerId) === true && b.bindingId === grant.bindingId && b.ownerMemberId === grant.lenderMemberId &&
      b.status === 'ready' && b.backgroundReplyVerified && this.verifyIsolation?.(grant, b) === true;
  }

  findActiveGrant(borrowerMemberId, workerId, nowMs = Date.now()) {
    const state = this.load(nowMs);
    for (const g of Object.values(state.grants)) {
      if (g.borrowerMemberId === borrowerMemberId && g.workerId === workerId && isGrantActive(g, nowMs) && this.usableGrant(g)) {
        const lender = state.members[g.lenderMemberId];
        const borrower = state.members[g.borrowerMemberId];
        if (lender?.status === 'active' && borrower?.status === 'active') {
          return { ...g };
        }
      }
    }
    return null;
  }

  // Computes the exact worker IDs accessible to a member (own workers + mutually approved lent workers).
  getAccessibleWorkers(memberId, workersMap = {}, nowMs = Date.now()) {
    const state = this.load(nowMs);
    const member = state.members[memberId];
    if (!member || member.status !== 'active') return { allowedWorkerIds: [], grantsByWorker: {} };

    const allowed = new Set();
    const grantsByWorker = {};

    for (const [id, w] of Object.entries(workersMap)) {
      const ownerId = w.ownerMemberId || OWNER_MEMBER_ID;
      if (ownerId === memberId) {
        // Double-check T3 restriction
        if (id === 't3' && !member.t3Allowed) continue;
        allowed.add(id);
      }
    }

    for (const g of Object.values(state.grants)) {
      if (g.borrowerMemberId !== memberId || !isGrantActive(g, nowMs)) continue;
      if (g.capabilities?.submit_task === false || !this.usableGrant(g)) continue;
      const w = workersMap[g.workerId];
      if (!w || !w.lendable || w.id === 't3' || w.channel === 't3') continue;
      const lender = state.members[g.lenderMemberId];
      if (!lender || lender.status !== 'active') continue;
      allowed.add(g.workerId);
      grantsByWorker[g.workerId] = { ...g };
    }

    return { allowedWorkerIds: [...allowed], grantsByWorker };
  }

  // Enforce hourly rate limit for cross-member agent-to-agent delegation calls.
  checkAndRecordAgentCall(grantId, maxPerHour, nowMs = Date.now()) {
    const windowMs = 60 * 60_000;
    return this.mutate(state => {
      const list = (state.agentCallLog[grantId] || []).filter(ts => nowMs - ts < windowMs);
      if (list.length >= maxPerHour) {
        state.agentCallLog[grantId] = list;
        return { allowed: false, usedInLastHour: list.length, limit: maxPerHour };
      }
      list.push(nowMs);
      state.agentCallLog[grantId] = list;
      return { allowed: true, usedInLastHour: list.length, limit: maxPerHour };
    }, nowMs);
  }

  // --- Auditable Break-Glass Exception Inspection ---

  listInspections({ targetMemberId = null } = {}, nowMs = Date.now()) {
    const state = this.load(nowMs);
    return Object.values(state.inspections)
      .filter(i => !targetMemberId || i.targetMemberId === targetMemberId)
      .map(i => {
        const activeNow = isInspectionActive(i, nowMs);
        const derivedStatus = (i.status === 'active' && !activeNow) ? 'expired' : i.status;
        return {
          ...i,
          status: derivedStatus,
          effectiveActive: activeNow,
          targetMemberName: state.members[i.targetMemberId]?.displayName || i.targetMemberId,
        };
      })
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  requestInspection({
    targetMemberId,
    taskId,
    reason,
    mode = 'consented', // 'consented' (default) | 'emergency'
    ttlMinutes = 30,
  } = {}, nowMs = Date.now()) {
    if (!targetMemberId || targetMemberId === OWNER_MEMBER_ID) {
      throw new PolicyError('invalid-inspection-target', 'Break-glass inspection applies only to friend member tasks');
    }
    const cleanTaskId = String(taskId || '').trim();
    if (!cleanTaskId) throw new PolicyError('task-id-required', 'Specific taskId is required for minimum-scope inspection');
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 6) {
      throw new PolicyError('inspection-reason-required', 'A specific reason (>= 6 chars) is required before notification');
    }
    if (!['consented', 'emergency'].includes(mode)) {
      throw new PolicyError('invalid-inspection-mode', 'Inspection mode must be consented or emergency');
    }
    const mins = Math.max(5, Math.min(Number(ttlMinutes) || 30, 120));

    const record = this.mutate(state => {
      const target = state.members[targetMemberId];
      if (!target) throw new PolicyError('member-not-found', `Member not found: ${targetMemberId}`);
      const ts = nowIso(nowMs);
      const inspectionId = `insp-${nowMs.toString(36)}-${randomUUID().slice(0, 8)}`;
      const isEmergency = mode === 'emergency';
      const ins = {
        inspectionId,
        requestedBy: OWNER_MEMBER_ID,
        targetMemberId,
        scope: { taskId: cleanTaskId },
        mode,
        reason: cleanReason.slice(0, 400),
        status: isEmergency ? 'active' : 'pending_consent',
        notifiedAt: ts, // Prior notice is ALWAYS written immediately before any unlock
        memberDecisionAt: null,
        memberDecisionNote: null,
        unlockedAt: isEmergency ? ts : null,
        expiresAt: isEmergency ? nowIso(nowMs + mins * 60_000) : null,
        ttlMinutes: mins,
        readCount: 0,
        lastReadAt: null,
        revokedAt: null,
        createdAt: ts,
        updatedAt: ts,
      };
      state.inspections[inspectionId] = ins;
      return { ...ins, effectiveActive: isEmergency, targetMemberName: target.displayName };
    }, nowMs);

    this.appendAudit(
      mode === 'emergency' ? 'inspection-emergency-unlocked' : 'inspection-requested',
      {
        inspectionId: record.inspectionId,
        requestedBy: OWNER_MEMBER_ID,
        targetMemberId,
        taskId: cleanTaskId,
        mode,
        reason: record.reason,
        notifiedAt: record.notifiedAt,
        expiresAt: record.expiresAt,
      },
      nowMs,
    );
    return record;
  }

  respondInspection(inspectionId, memberId, { decision, note = '' } = {}, nowMs = Date.now()) {
    if (!['consent', 'deny', 'revoke'].includes(decision)) {
      throw new PolicyError('invalid-decision', 'Decision must be consent, deny, or revoke');
    }
    const updated = this.mutate(state => {
      const ins = state.inspections[inspectionId];
      if (!ins) throw new PolicyError('inspection-not-found', `Inspection not found: ${inspectionId}`);
      if (ins.targetMemberId !== memberId && memberId !== OWNER_MEMBER_ID) {
        throw new PolicyError('inspection-forbidden', 'Not authorized to respond to this inspection');
      }
      if (decision !== 'revoke' && ins.targetMemberId !== memberId) {
        throw new PolicyError('inspection-forbidden', 'Only the target member can consent or deny');
      }
      const ts = nowIso(nowMs);
      if (decision === 'consent') {
        if (ins.status !== 'pending_consent') {
          throw new PolicyError('inspection-not-pending', `Inspection is already ${ins.status}`);
        }
        ins.status = 'active';
        ins.memberDecisionAt = ts;
        ins.memberDecisionNote = String(note || '').trim().slice(0, 200) || null;
        ins.unlockedAt = ts;
        ins.expiresAt = nowIso(nowMs + (ins.ttlMinutes || 30) * 60_000);
      } else if (decision === 'deny') {
        if (ins.status !== 'pending_consent') {
          throw new PolicyError('inspection-not-pending', `Inspection is already ${ins.status}`);
        }
        ins.status = 'denied';
        ins.memberDecisionAt = ts;
        ins.memberDecisionNote = String(note || '').trim().slice(0, 200) || null;
      } else if (decision === 'revoke') {
        ins.status = 'revoked';
        ins.revokedAt = ts;
        ins.revokedBy = memberId;
      }
      ins.updatedAt = ts;
      return { ...ins, effectiveActive: isInspectionActive(ins, nowMs) };
    }, nowMs);

    this.appendAudit(
      decision === 'consent' ? 'inspection-consented' : decision === 'deny' ? 'inspection-denied' : 'inspection-revoked',
      {
        inspectionId,
        actorMemberId: memberId,
        targetMemberId: updated.targetMemberId,
        taskId: updated.scope?.taskId || null,
        mode: updated.mode,
        note: updated.memberDecisionNote || null,
        expiresAt: updated.expiresAt,
      },
      nowMs,
    );
    return updated;
  }

  getActiveInspectionForTask(taskId, nowMs = Date.now()) {
    const state = this.load(nowMs);
    for (const ins of Object.values(state.inspections)) {
      if (ins.scope?.taskId === taskId && isInspectionActive(ins, nowMs)) {
        return { ...ins };
      }
    }
    return null;
  }

  recordInspectionRead(inspectionId, nowMs = Date.now()) {
    const rec = this.mutate(state => {
      const ins = state.inspections[inspectionId];
      if (!ins || !isInspectionActive(ins, nowMs)) {
        throw new PolicyError('inspection-not-active', 'No active break-glass inspection grant');
      }
      const ts = nowIso(nowMs);
      ins.readCount = (ins.readCount || 0) + 1;
      ins.lastReadAt = ts;
      ins.updatedAt = ts;
      return { ...ins };
    }, nowMs);

    this.appendAudit(
      'inspection-read',
      {
        inspectionId,
        actorMemberId: OWNER_MEMBER_ID,
        targetMemberId: rec.targetMemberId,
        taskId: rec.scope?.taskId || null,
        mode: rec.mode,
        readCount: rec.readCount,
      },
      nowMs,
    );
    return rec;
  }
}
