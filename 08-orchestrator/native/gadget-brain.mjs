// Official Meta Muse VM brain-file reader & 30-snapshot backup store.
// Reads the 10 official VM workspace/config files via Noise_XX_25519_AESGCM_SHA256
// (SERVICE_DAEMON GET /fs/raw/<path>) using the host's 0600 Gadget credentials.
//
// Security invariants:
// - Strictly read-only on the VM; never writes raw files over unpermitted /fs/write.
// - Strict allowlist of 10 official paths; no path traversal or arbitrary file reads.
// - Scoped strictly by bindingId; rebinding isolates snapshots and learned practices.
// - Never exposes Gadget tokens or raw auth headers to callers.

import { replaceFile } from '../atomic.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  DEFAULT_MUSE_API_BASE, ownerVmMatches,
  buildNoiseUrl,
  fetchMuseVms,
  refreshMuseDeviceToken,
} from './gadget-identity.mjs';
import {
  NoiseProtocolError,
  ServiceType,
  openBinaryWebSocket,
  openGadgetNoiseSession,
} from './gadget-noise.mjs';

export const MAX_BRAIN_FILE_BYTES = 256 * 1024;
export const MAX_BRAIN_BACKUPS = 30;
export const MEMORY_COMFORT_BYTES = 25_000;
const FETCH_TIMEOUT_MS = 15_000;

export const BRAIN_FILES = Object.freeze([
  { path: 'SOUL.md', label: '說話個性', group: 'core', summary: '語氣、誠實原則與不可逾越的底線' },
  { path: 'MEMORY.md', label: '長期記憶', group: 'core', summary: '記住你的偏好、習慣與重要事實' },
  { path: 'AGENTS.md', label: '做事原則', group: 'core', summary: '查證步驟、派工規則與安全邊界' },
  { path: 'IDENTITY.md', label: '身分名片', group: 'profile', summary: '名字、形象與自我定位' },
  { path: 'USER.md', label: '關於你', group: 'profile', summary: '你的背景、偏好稱呼與使用習慣' },
  { path: 'TOOLS.md', label: '常用工具', group: 'ops', summary: '允許使用的本機工具與環境備註' },
  { path: 'HEARTBEAT.md', label: '定期巡檢', group: 'ops', summary: '定時喚醒時要主動檢查的事項' },
  { path: 'PROACTIVE_PREFERENCES.md', label: '主動提醒', group: 'ops', summary: '何時主動通知與安靜時段偏好' },
  { path: 'config/skills.yaml', label: '已裝技能', group: 'config', summary: '額外加裝的自訂與社群技能清單' },
  { path: 'config/home.yaml', label: '工作區設定', group: 'config', summary: '預設工作目錄與執行環境參數' },
]);

export const ALLOWED_BRAIN_PATHS = new Set(BRAIN_FILES.map(f => f.path));

export const ENHANCEMENT_PACKS = Object.freeze([
  {
    id: 'verify-first',
    targetPath: 'SOUL.md',
    title: '強化：查證優先、未測老實標註',
    desc: '不猜測或硬湊答案；沒實測過就清楚標「待驗證」，長結果自動拆段方便你挑著採用。',
    keepHint: '完整保留你原本養好的語氣與個性，只疊加查證原則。',
    addLines: [
      '沒把握的事先查證來源與實機狀態，未實測過明確標註「待驗證」。',
      '長報告拆成可獨立閱讀與逐段採用的重點段落，先給結論再補依據。',
    ],
  },
  {
    id: 'concise-conclusion',
    targetPath: 'SOUL.md',
    title: '強化：結論先行、去除客套廢話',
    desc: '第一段直接給結論與需要你拍板的選項，省去冗長開場白。',
    keepHint: '保留既有角色性格與語言習慣，僅精簡回答結構。',
    addLines: [
      '回覆一律結論與需拍板事項優先，省略重複鋪陳與客套開場。',
    ],
  },
  {
    id: 't3-delegate',
    targetPath: 'AGENTS.md',
    title: '強化：寫程式與測試交由本機電腦處理',
    desc: '遇上改程式、跑測試或跨檔修補時，轉交本機工作站處理並附可重查證據。',
    keepHint: '保留你原有的工具與安全原則，補充程式類工作分工邊界。',
    addLines: [
      '程式實作與測試驗證優先轉交本機 T3 Code，完成後回報實際測試結果。',
    ],
  },
]);

function atomicWriteJson(filePath, value) {
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  replaceFile(tmp, filePath);
}

function sha256Text(text) {
  return createHash('sha256').update(String(text || ''), 'utf8').digest('hex');
}

function computeBundleHash(filesMap) {
  const h = createHash('sha256');
  for (const spec of BRAIN_FILES) {
    const f = filesMap[spec.path];
    h.update(spec.path);
    h.update(':');
    h.update(f?.exists ? (f.sha256 || '') : 'MISSING');
    h.update('\n');
  }
  return h.digest('hex');
}

export function parseSkillsYaml(yamlText) {
  if (typeof yamlText !== 'string' || !yamlText.trim()) return { skills: [], duplicates: [] };
  const skills = [];
  const lines = yamlText.split(/\r?\n/);
  let current = null;
  let inSkillsList = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (/^skills\s*:/.test(trimmed)) {
      inSkillsList = true;
      continue;
    }
    const listStart = /^-\s*(?:name\s*:\s*)?["']?([a-zA-Z0-9._:/-]+)["']?/.exec(trimmed);
    if (listStart && (inSkillsList || !trimmed.includes(':') || /^-\s*name\s*:/.test(trimmed))) {
      if (current) skills.push(current);
      current = { name: listStart[1], enabled: true, description: '', source: '' };
      continue;
    }
    const mapEntry = /^([a-zA-Z0-9._-]+)\s*:\s*$/.exec(rawLine);
    if (mapEntry && !inSkillsList && !rawLine.startsWith(' ') && !['skills', 'version', 'settings'].includes(mapEntry[1])) {
      if (current) skills.push(current);
      current = { name: mapEntry[1], enabled: true, description: '', source: '' };
      continue;
    }
    if (current) {
      const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/.exec(trimmed);
      if (kv) {
        const key = kv[1];
        const val = kv[2].replace(/^["']|["']$/g, '').trim();
        if (key === 'name' && val) current.name = val;
        else if (key === 'enabled') current.enabled = val !== 'false';
        else if (key === 'description') current.description = val;
        else if (key === 'source' || key === 'path') current.source = val;
      }
    }
  }
  if (current) skills.push(current);

  const byStem = new Map();
  const duplicates = [];
  for (const s of skills) {
    if (!s.enabled) continue;
    const stem = s.name.toLowerCase().replace(/^@[^/]+\//, '').replace(/[-_](v\d+|skill|tool|helper)$/i, '');
    const tokens = stem.split(/[-_:/.]+/).filter(t => t.length >= 3);
    for (const tok of tokens) {
      if (!byStem.has(tok)) byStem.set(tok, []);
      byStem.get(tok).push(s.name);
    }
  }
  const seenPairs = new Set();
  for (const [topic, names] of byStem.entries()) {
    const uniq = [...new Set(names)];
    if (uniq.length > 1) {
      const key = uniq.slice().sort().join('|');
      if (!seenPairs.has(key)) {
        seenPairs.add(key);
        duplicates.push({ topic, names: uniq });
      }
    }
  }
  return { skills, duplicates };
}

export function analyzeMemoryFile(text) {
  const raw = typeof text === 'string' ? text : '';
  const bytes = Buffer.byteLength(raw, 'utf8');
  const pct = Math.min(100, Math.round((bytes / MEMORY_COMFORT_BYTES) * 100));
  const status = pct >= 90 ? 'critical' : pct >= 78 ? 'warn' : 'ok';

  const entries = raw
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => /^[-*•]\s+/.test(l) || /^\d+\.\s+/.test(l));

  // Detect near-duplicate lines via normalized prefixes/tokens
  const seen = new Map();
  const duplicateSamples = [];
  for (const line of entries) {
    const norm = line
      .replace(/^[-*•\d.]+\s*/, '')
      .normalize('NFKC')
      .replace(/[：:，,。.!！?？\s`*_]/g, '')
      .toLowerCase();
    if (norm.length < 6) continue;
    const sig = norm.slice(0, 14);
    if (seen.has(sig)) {
      duplicateSamples.push([seen.get(sig), line]);
    } else {
      seen.set(sig, line);
    }
  }

  return {
    bytes,
    comfortBytes: MEMORY_COMFORT_BYTES,
    pct,
    status,
    entryCount: entries.length,
    duplicateCount: duplicateSamples.length,
    duplicateSamples: duplicateSamples.slice(0, 5),
  };
}

export function analyzeBrainRecord(record) {
  if (!record?.latest) return null;
  const files = record.latest.files || {};
  const mem = analyzeMemoryFile(files['MEMORY.md']?.content || '');
  const soulText = files['SOUL.md']?.content || '';
  const agentsText = files['AGENTS.md']?.content || '';
  const { skills, duplicates } = parseSkillsYaml(files['config/skills.yaml']?.content || '');
  // Preparing a preview is not evidence that Muse wrote it.
  const autoMatchedPacks = ENHANCEMENT_PACKS.filter(p => {
    const target = files[p.targetPath]?.content || '';
    return p.addLines.every(ln => target.includes(ln));
  }).map(p => p.id);

  return {
    syncedAt: record.latest.syncedAt,
    vmId: record.latest.vmId || null,
    backupCount: (record.backups || []).length,
    maxBackups: MAX_BRAIN_BACKUPS,
    memory: mem,
    soulBytes: files['SOUL.md']?.bytes || 0,
    soulExists: Boolean(files['SOUL.md']?.exists),
    agentsBytes: files['AGENTS.md']?.bytes || 0,
    agentsExists: Boolean(files['AGENTS.md']?.exists),
    skillCount: skills.filter(s => s.enabled).length,
    skills,
    skillDuplicates: duplicates,
    appliedPacks: autoMatchedPacks,
    fileSummaries: BRAIN_FILES.map(spec => {
      const f = files[spec.path];
      return {
        path: spec.path,
        label: spec.label,
        group: spec.group,
        summary: spec.summary,
        exists: Boolean(f?.exists),
        bytes: f?.bytes || 0,
        sha256: f?.sha256 ? f.sha256.slice(0, 12) : null,
      };
    }),
  };
}

export class BrainSnapshotStore {
  constructor(filePath) {
    this.filePath = filePath;
  }

  _loadRaw() {
    if (!this.filePath || !existsSync(this.filePath)) return { version: 1, bindings: {} };
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf8'));
      if (!raw || typeof raw !== 'object' || typeof raw.bindings !== 'object') {
        return { version: 1, bindings: {} };
      }
      return raw;
    } catch {
      return { version: 1, bindings: {} };
    }
  }

  _saveRaw(doc) {
    if (!this.filePath) throw new Error('no-brain-store-path');
    atomicWriteJson(this.filePath, doc);
  }

  getBindingRecord(bindingId) {
    if (!bindingId) return null;
    const doc = this._loadRaw();
    return doc.bindings?.[bindingId] || null;
  }

  saveSync(bindingId, { vmId, files, syncedAt = new Date().toISOString(), forceBackup = false, backupReason = 'auto-sync' }) {
    const doc = this._loadRaw();
    const prev = doc.bindings[bindingId] || { latest: null, backups: [], enhancements: {}, practices: [] };
    const bundleHash = computeBundleHash(files);
    const latest = { syncedAt, vmId: vmId || null, bundleHash, files };
    const backups = Array.isArray(prev.backups) ? prev.backups.slice() : [];
    const lastHash = backups[0]?.bundleHash || null;

    let backupCreated = false;
    if (forceBackup || !backups.length || bundleHash !== lastHash) {
      let fileCount = 0;
      let totalBytes = 0;
      for (const spec of BRAIN_FILES) {
        const f = files[spec.path];
        if (f?.exists) {
          fileCount++;
          totalBytes += f.bytes || 0;
        }
      }
      backups.unshift({
        backupId: 'bk-' + randomUUID().slice(0, 8),
        createdAt: syncedAt,
        reason: backupReason,
        vmId: vmId || null,
        bundleHash,
        fileCount,
        totalBytes,
        files,
      });
      if (backups.length > MAX_BRAIN_BACKUPS) backups.length = MAX_BRAIN_BACKUPS;
      backupCreated = true;
    }

    doc.bindings[bindingId] = { ...prev, latest, backups };
    this._saveRaw(doc);
    return { record: doc.bindings[bindingId], backupCreated };
  }

  createManualBackup(bindingId, reason = 'manual-snapshot') {
    const doc = this._loadRaw();
    const rec = doc.bindings[bindingId];
    if (!rec?.latest) return null;
    const files = rec.latest.files;
    let fileCount = 0;
    let totalBytes = 0;
    for (const spec of BRAIN_FILES) {
      const f = files[spec.path];
      if (f?.exists) {
        fileCount++;
        totalBytes += f.bytes || 0;
      }
    }
    const entry = {
      backupId: 'bk-' + randomUUID().slice(0, 8),
      createdAt: new Date().toISOString(),
      reason,
      vmId: rec.latest.vmId || null,
      bundleHash: rec.latest.bundleHash,
      fileCount,
      totalBytes,
      files,
    };
    const backups = [entry, ...(rec.backups || [])].slice(0, MAX_BRAIN_BACKUPS);
    doc.bindings[bindingId] = { ...rec, backups };
    this._saveRaw(doc);
    return { backup: entry, backupCount: backups.length };
  }

  addPractice(bindingId, { title, detail, sourceTaskId = null, sourceTitle = null }) {
    const doc = this._loadRaw();
    const rec = doc.bindings[bindingId] || { latest: null, backups: [], enhancements: {}, practices: [] };
    const cleanTitle = String(title || '').trim().slice(0, 100);
    const cleanDetail = String(detail || '').trim().slice(0, 2000);
    if (!cleanTitle || !cleanDetail) throw new Error('invalid-practice');
    const practice = {
      id: 'pr-' + randomUUID().slice(0, 8),
      title: cleanTitle,
      detail: cleanDetail,
      sourceTaskId,
      sourceTitle: sourceTitle ? String(sourceTitle).slice(0, 140) : null,
      createdAt: new Date().toISOString(),
      usedCount: 0,
      lastUsedAt: null,
      promotedAt: null,
      skillSlug: null,
    };
    const practices = [practice, ...(rec.practices || [])].slice(0, 50);
    doc.bindings[bindingId] = { ...rec, practices };
    this._saveRaw(doc);
    return practice;
  }

  recordPracticeUse(bindingId, practiceId) {
    if (!bindingId || !practiceId) return null;
    const doc = this._loadRaw();
    const rec = doc.bindings[bindingId];
    if (!rec?.practices) return null;
    const item = rec.practices.find(p => p.id === practiceId);
    if (!item) return null;
    item.usedCount = (Number.isSafeInteger(item.usedCount) && item.usedCount >= 0 ? item.usedCount : 0) + 1;
    item.lastUsedAt = new Date().toISOString();
    this._saveRaw(doc);
    return item;
  }

  promotePractice(bindingId, practiceId) {
    const doc = this._loadRaw();
    const rec = doc.bindings[bindingId];
    if (!rec?.practices) return null;
    const item = rec.practices.find(p => p.id === practiceId);
    if (!item) return null;
    const slug = item.skillSlug || ('learned-' + item.id.slice(3, 9));
    item.promotedAt = new Date().toISOString();
    item.skillSlug = slug;
    this._saveRaw(doc);
    return item;
  }

  markEnhancementPrepared(bindingId, packId) {
    const doc = this._loadRaw();
    const rec = doc.bindings[bindingId] || { latest: null, backups: [], enhancements: {}, practices: [] };
    rec.enhancements = { ...(rec.enhancements || {}), [packId]: { preparedAt: new Date().toISOString() } };
    doc.bindings[bindingId] = rec;
    this._saveRaw(doc);
    return rec.enhancements;
  }

  removePractice(bindingId, practiceId) {
    const doc = this._loadRaw();
    const rec = doc.bindings[bindingId];
    if (!rec?.practices) return false;
    const next = rec.practices.filter(p => p.id !== practiceId);
    if (next.length === rec.practices.length) return false;
    rec.practices = next;
    this._saveRaw(doc);
    return true;
  }

  listBackups(bindingId) {
    const rec = this.getBindingRecord(bindingId);
    return (rec?.backups || []).map(b => ({
      backupId: b.backupId,
      createdAt: b.createdAt,
      reason: b.reason,
      fileCount: b.fileCount,
      totalBytes: b.totalBytes,
      bundleHash: b.bundleHash?.slice(0, 12) || null,
    }));
  }

  readFile(bindingId, path, backupId = null) {
    if (!ALLOWED_BRAIN_PATHS.has(path)) return null;
    const rec = this.getBindingRecord(bindingId);
    if (!rec) return null;
    const src = backupId
      ? (rec.backups || []).find(b => b.backupId === backupId)
      : rec.latest;
    if (!src) return null;
    const file = src.files?.[path] || { exists: false, bytes: 0, sha256: null, incomplete: false, content: '' };
    return {
      path,
      exists: Boolean(file.exists),
      bytes: file.bytes || 0,
      sha256: file.sha256 || null,
      incomplete:!!file.incomplete,
      content: file.content || '',
      syncedAt: src.syncedAt || src.createdAt || null,
      backupId: backupId || null,
    };
  }

  summaryFor(bindingId) {
    const rec = this.getBindingRecord(bindingId);
    if (!rec) {
      return {
        analysis: null,
        practices: [],
        backups: [],
        enhancementPacks: ENHANCEMENT_PACKS,
      };
    }
    const analysis = analyzeBrainRecord(rec);
    const enabledSkills = new Set((analysis?.skills || []).filter(s => s.enabled).map(s => s.name));
    const practices = (rec.practices || []).map(pr => ({
      ...pr,
      usedCount: Number.isSafeInteger(pr.usedCount) && pr.usedCount >= 0 ? pr.usedCount : 0,
      installed: Boolean(pr.skillSlug && enabledSkills.has(pr.skillSlug)),
    }));
    return {
      analysis,
      practices,
      backups: this.listBackups(bindingId),
      enhancementPacks: ENHANCEMENT_PACKS,
    };
  }
}

export async function syncBrainFromGadget({
  nativeStore,
  credentialStore,
  brainStore,
  workerId,
  bindingId,
  forceBackup = false,
  canSave = () => true,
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
  if (!ownerVmMatches(binding,vm.vmId)) return {ok:false,code:'identity-changed'};
  const noiseUrl = buildNoiseUrl(vm, cred.noise_host, allowLoopback);
  let ws;
  try {
    ws = await openWs(noiseUrl, { Authorization: `Bearer ${vm.vmAuthToken}` }, { timeoutMs });
  } catch (err) {
    return {ok:false,code:'gadget-noise-failed',httpStatus:Number(err.httpStatus)||null};
  }

  const files = {};
  let forbiddenCount = 0;
  let okCount = 0;

  try {
    const session = await openGadgetNoiseSession(ws, { timeoutMs });
    for (const spec of BRAIN_FILES) {
      const resp = await session.request({
        method: 'GET',
        path: `/fs/raw/${spec.path}`,
        service: ServiceType.SERVICE_DAEMON,
        maxBytes: MAX_BRAIN_FILE_BYTES + 1024,
      }).catch(() => null);

      if (!resp) {
        files[spec.path] = { exists: false, bytes: 0, sha256: null, content: '' };
        continue;
      }
      if (resp.status === 401 || resp.status === 403) {
        forbiddenCount++;
        files[spec.path] = { exists: false, bytes: 0, sha256: null, content: '' };
        continue;
      }
      if (resp.status === 200 || resp.status === 206) {
        okCount++;
        const buf = Buffer.isBuffer(resp.body) ? resp.body : Buffer.from(resp.body || '');
        const clipped = buf.length > MAX_BRAIN_FILE_BYTES ? buf.subarray(0, MAX_BRAIN_FILE_BYTES) : buf;
        const content = clipped.toString('utf8');
        files[spec.path] = {
          exists: true,
          incomplete: resp.status===206 || clipped.length!==buf.length,
          bytes: buf.length,
          sha256: sha256Text(content),
          content,
        };
      } else {
        files[spec.path] = { exists: false, bytes: 0, sha256: null, content: '' };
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

  if (okCount === 0 && forbiddenCount === BRAIN_FILES.length) {
    return { ok: false, code: 'brain-scope-missing' };
  }

  const current = nativeStore.getActiveBindingForWorker(workerId);
  if (!ownerVmMatches(current,vm.vmId) || current.bindingId!==bindingId || current.status!=='ready' ||
      current.ownerMemberId!=='owner' || current.profileDisabled || !canSave())
    return { ok:false, code:'binding-not-ready' };
  if (!okCount) return { ok:false, code:'brain-empty' };
  const previous=brainStore.getBindingRecord?.(bindingId)?.latest;
  if (previous && Object.entries(previous.files).some(([path,file])=>file.exists &&
      (!files[path]?.exists || files[path].incomplete))) {
    return {ok:false,code:'brain-incomplete'};
  }

  const saved = brainStore.saveSync(bindingId, {
    vmId: vm.vmId,
    files,
    forceBackup,
    backupReason: forceBackup ? 'manual-sync' : 'auto-sync',
  });

  return {
    ok: true,
    vmId: vm.vmId,
    okCount,
    backupCreated: saved.backupCreated,
    summary: brainStore.summaryFor(bindingId),
  };
}

export function buildMuseUpdateInstruction({ bindingId, brainStore, kind, packId = null, practiceId = null,
  path = null, backupId = null, expectedHash, line, value }) {
  const rec = brainStore.getBindingRecord(bindingId);
  if (kind === 'restore-file') {
    if (!ALLOWED_BRAIN_PATHS.has(path) || !backupId || !expectedHash) {
      throw new Error('請選擇有效的備份與檔案後再還原。');
    }
    const current = rec?.latest?.files?.[path];
    if (!current?.exists || current.incomplete || expectedHash !== sha256Text(current.content)) {
      throw new Error('目前檔案未完整同步或已變更，請先同步大腦再還原。');
    }
    const backupFile = brainStore.readFile(bindingId, path, backupId);
    if (!backupFile?.exists || backupFile.incomplete) {
      throw new Error('找不到完整的備份檔案，無法產生還原指令。');
    }
    if (backupFile.content === current.content) {
      throw new Error('此備份與目前版本內容相同，無需還原。');
    }
    const safetyBackup = brainStore.createManualBackup(bindingId, 'before-restore-file');
    const afterHash = sha256Text(backupFile.content);
    const instruction = [
      `請將 ~/${path} 還原為先前備份的版本。先比對目前檔案的 SHA-256，若不符或無法核對就停止並回報。`,
      `目前檔案 SHA-256 ${expectedHash}`,
      '確認相符後，將檔案完整替換為以下 JSON 字串還原後的內容，不改動其他檔案或權限：',
      JSON.stringify(backupFile.content),
      '完成後請只回覆「已還原」，我會在 OmniMuse 點選「同步大腦」核對生效。',
    ].join('\n');
    return {
      kind,
      targetPath: path,
      sourceBackupId: backupId,
      expectedHash,
      afterHash,
      backupId: safetyBackup.backup.backupId,
      backupCount: safetyBackup.backupCount,
      title: `從備份還原 ${path}`,
      keepPreview: current.content.slice(0, 600) || '（目前檔案為空）',
      addPreview: backupFile.content.slice(0, 600) || '（備份檔案為空）',
      instruction,
    };
  }
  if (kind==='identity-name' || kind==='forget-line') {
    const rename=kind==='identity-name';
    const targetPath=rename?'IDENTITY.md':'MEMORY.md';
    const file=rec?.latest?.files?.[targetPath];
    if (!file?.exists || file.incomplete || !file.content || !expectedHash ||
        expectedHash!==sha256Text(file.content) || !Number.isSafeInteger(line) || line<1)
      throw new Error('原檔未完整同步或已變更，請重新核對。');
    const parts=file.content.split(/(\r?\n)/);
    const i=(line-1)*2;
    const prior=parts[i];
    if (!prior?.trim() || prior.length>500 || /^\s*#/.test(prior) ||
        parts.filter((v,j)=>j%2===0 && v.trim()===prior.trim()).length!==1)
      throw new Error('請選擇明確且唯一的資料行。');
    let replacement='';
    if (rename) {
      const match=prior.match(/^(\s*(?:[-*]\s*)?(?:\*\*)?(?:name|名稱|名字|姓名|暱稱)(?:\*\*)?\s*[:：](?:\*\*)?\s*)(.+)$/iu);
      if (!match || typeof value!=='string' || !/^[\p{L}\p{M}\p{N} ._·-]{1,48}$/u.test(value.trim()) ||
          value.trim()===match[2].trim()) throw new Error('請選擇姓名欄位，輸入不同的新名稱。');
      replacement=match[1]+value.trim();
      parts[i]=replacement;
    } else if (i+1<parts.length) parts.splice(i,2);
    else parts.splice(i ? i-1:0,i ? 2:1);
    const expected=parts.join('');
    const backup=brainStore.createManualBackup(bindingId,'before-'+kind);
    return {kind,targetPath,line,expectedHash,afterHash:sha256Text(expected),backupId:backup.backup.backupId,
      backupCount:backup.backupCount,title:rename?'變更原生身分檔名稱':'忘記指定的原生記憶',
      keepPreview:'第 '+line+' 行 · '+prior,addPreview:rename?replacement:'只移除此行。之前的本機備份仍會保留。',
      instruction:[
        '只處理 ~/'+targetPath+' 第 '+line+' 行。先比對整個檔案的 SHA-256，若不符或無法核對就停止並回報。',
        '原檔 SHA-256 '+expectedHash,
        rename?'以以下 JSON 字串的值替換此行，保留換行符號：'+JSON.stringify(replacement):
          '刪除此行和緊接的換行符號。若此行在檔尾且沒有換行符號，改移除前一個換行符號。',
        '其餘位元組保持不變，不更改帳號、權限或其他檔案。完成後回報結果，不回傳記憶內容。'
      ].join('\n')};
  }
  let backup = null;
  if (rec?.latest) {
    backup = brainStore.createManualBackup(bindingId, `before-${kind}`);
  }

  if (kind === 'enhancement' && packId) {
    const pack = ENHANCEMENT_PACKS.find(p => p.id === packId);
    if (!pack) throw new Error('unknown-enhancement-pack');
    brainStore.markEnhancementPrepared(bindingId, packId);
    const existing = rec?.latest?.files?.[pack.targetPath]?.content || '';
    const keepPreview = existing
      ? existing.split(/\r?\n/).filter(l => l.trim()).slice(0, 4).join('\n')
      : '保留你原本的所有人格與習慣設定（完整不覆寫）。';
    const addPreview = pack.addLines.map(l => `・${l}`).join('\n');
    const instruction = [
      `請在不覆寫原有內容的前提下，將以下「${pack.title}」條目附加到你的 ~/${pack.targetPath} 末端：`,
      '',
      ...pack.addLines.map(l => `- ${l}`),
      '',
      '完成後請只回覆「已更新」，我會在 OmniMuse 點選「同步大腦」確認生效。',
    ].join('\n');
    return {
      kind,
      packId,
      title: pack.title,
      targetPath: pack.targetPath,
      keepPreview,
      addPreview,
      instruction,
      backupId: backup?.backup?.backupId || null,
      backupCount: backup?.backupCount ?? (rec?.backups?.length || 0),
    };
  }

  if (kind === 'memory-merge') {
    const mem = analyzeMemoryFile(rec?.latest?.files?.['MEMORY.md']?.content || '');
    const samplePairs = mem.duplicateSamples.map(([a, b]) => `・保留「${a.slice(0, 36)}」並合併「${b.slice(0, 36)}」`).join('\n');
    const instruction = [
      '請幫我整理你的 ~/MEMORY.md（目前佔用 ' + mem.pct + '% 空間）：',
      '1. 只合併語意重複的條目，絕不刪除任何一條有效偏好或事實。',
      '2. 將偏步驟類的規則移入 memory/方法.md，讓常駐記憶維持精簡。',
      '完成後請簡短列出合併前後的條數變化。',
    ].join('\n');
    return {
      kind,
      title: '合併重複長期記憶（不刪資料）',
      targetPath: 'MEMORY.md',
      keepPreview: `目前共有 ${mem.entryCount} 條常駐偏好（空間 ${mem.pct}%）。`,
      addPreview: samplePairs || '未偵測到明顯重複。請 Muse 再檢查語意相同的項目。',
      instruction,
      backupId: backup?.backup?.backupId || null,
      backupCount: backup?.backupCount ?? (rec?.backups?.length || 0),
    };
  }

  if (kind === 'skill-dedupe') {
    const { duplicates } = parseSkillsYaml(rec?.latest?.files?.['config/skills.yaml']?.content || '');
    if (!duplicates.length) throw new Error('目前未偵測到同類重複技能。');
    const groupsText = duplicates.map(d => `・主題「${d.topic}」：${d.names.join('、')}`).join('\n');
    const instruction = [
      '請幫我檢查 ~/config/skills.yaml 中功能重疊的技能組：',
      groupsText,
      '1. 每組只保留最常用且完整的一個啟用，其餘設為 enabled: false（只停用，絕不刪除檔案）。',
      '2. 若不確定哪一個較常用，請先列出差異向我確認，不要擅自刪除。',
      '完成後請簡短列出保留與停用的技能名稱，我會在 OmniMuse 同步確認。',
    ].join('\n');
    return {
      kind,
      title: '整理重複技能（只停用、不刪檔）',
      targetPath: 'config/skills.yaml',
      keepPreview: `偵測到 ${duplicates.length} 組功能重疊的啟用技能：\n${groupsText}`,
      addPreview: '每組保留一個常用技能、其餘改為停用（隨時可重新啟用，不刪除原檔）。',
      instruction,
      backupId: backup?.backup?.backupId || null,
      backupCount: backup?.backupCount ?? (rec?.backups?.length || 0),
    };
  }

  if (kind === 'promote-skill' && practiceId) {
    const item = brainStore.promotePractice(bindingId, practiceId);
    if (!item) throw new Error('practice-not-found');
    const skillMd = [
      `---`,
      `name: ${item.skillSlug}`,
      `description: ${item.title}`,
      `---`,
      ``,
      `# ${item.title}`,
      ``,
      item.detail,
    ].join('\n');
    const instruction = [
      `請把我們確認好用的做法升級為按需載入的自訂技能（寫入 ~/workspace/custom-skills/${item.skillSlug}/SKILL.md，並確認已啟用）：`,
      '',
      '```markdown',
      skillMd,
      '```',
      '',
      '完成後請回覆「技能已安裝」，之後我在對話提到這個流程時請自動套用。',
    ].join('\n');
    return {
      kind,
      title: `升級「${item.title}」為專屬技能`,
      skillSlug: item.skillSlug,
      targetPath: `workspace/custom-skills/${item.skillSlug}/SKILL.md`,
      keepPreview: `做法來源：${item.sourceTitle || '成果閱讀室'}（不佔用常駐 MEMORY.md 空間）。`,
      addPreview: skillMd,
      instruction,
      backupId: backup?.backup?.backupId || null,
      backupCount: backup?.backupCount ?? (rec?.backups?.length || 0),
    };
  }

  throw new Error('unsupported-update-kind');
}

export function createGadgetBrainSync({
  dataDir,
  nativeStore,
  credentialStore,
  storeFile = join(dataDir, 'brain-snapshots.json'),
  fetchImpl = globalThis.fetch,
  openWs = openBinaryWebSocket,
  allowLoopback = false,
} = {}) {
  const brainStore = new BrainSnapshotStore(storeFile);
  return {
    brainStore,
    summaryFor(bindingId) {
      return brainStore.summaryFor(bindingId);
    },
    listBackups(bindingId) {
      return brainStore.listBackups(bindingId);
    },
    readFile(bindingId, path, backupId = null) {
      return brainStore.readFile(bindingId, path, backupId);
    },
    createBackup(bindingId, reason) {
      return brainStore.createManualBackup(bindingId, reason);
    },
    addPractice(bindingId, input) {
      return brainStore.addPractice(bindingId, input);
    },
    recordPracticeUse(bindingId, practiceId) {
      return brainStore.recordPracticeUse(bindingId, practiceId);
    },
    removePractice(bindingId, practiceId) {
      return brainStore.removePractice(bindingId, practiceId);
    },
    prepareUpdate(bindingId, opts) {
      return buildMuseUpdateInstruction({ bindingId, brainStore, ...opts });
    },
    syncWorker(workerId, bindingId, opts = {}) {
      return syncBrainFromGadget({
        nativeStore,
        credentialStore,
        brainStore,
        workerId,
        bindingId,
        forceBackup: Boolean(opts.forceBackup),
        canSave: opts.canSave,
        fetchImpl,
        openWs,
        allowLoopback,
      });
    },
  };
}
