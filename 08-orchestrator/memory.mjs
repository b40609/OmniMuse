// Explicit allowlist project memory slicing (no broad secret scanning).
// Optional local Qwen4 summarizer slot respects single-slot mutex lock (P0-A:13).

import { existsSync, openSync, closeSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { basename, isAbsolute, normalize, resolve } from 'node:path';

const FORBIDDEN_BASENAME = /(^|\.)(env|auth|pem|key|p12|pfx|kdbx)$|(secret|password|passwd|token|credential|doorbell)/i;

export function isAllowedMemoryPath(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) return false;
  if (!isAbsolute(filePath)) return false;
  const norm = normalize(filePath);
  if (norm.split(/[\\/]/).includes('..')) return false;
  const name = basename(norm);
  if (FORBIDDEN_BASENAME.test(name)) return false;
  return /\.(md|txt)$/i.test(name);
}

export function validateMemorySources(raw) {
  const list = Array.isArray(raw?.sources) ? raw.sources : Array.isArray(raw) ? raw : [];
  const valid = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || '').trim();
    const project = String(item.project || '').trim();
    const path = typeof item.path === 'string' ? resolve(item.path) : '';
    const tags = Array.isArray(item.tags) ? item.tags.map(t => String(t).toLowerCase()) : [];
    if (!id || !project || !isAllowedMemoryPath(path)) continue;
    const ownerMemberId = typeof item.ownerMemberId === 'string' && item.ownerMemberId.trim()
      ? item.ownerMemberId.trim()
      : 'owner';
    valid.push({ id, project, path, tags, personalOnly: Boolean(item.personalOnly), ownerMemberId });
  }
  return valid;
}

export function loadMemorySources(configPath) {
  if (!configPath || !existsSync(configPath)) return [];
  const parsed = JSON.parse(readFileSync(configPath, 'utf8'));
  return validateMemorySources(parsed);
}

function splitMarkdownSections(content) {
  const lines = content.split(/\r?\n/);
  const sections = [];
  let heading = '(頂部摘要)';
  let startLine = 1;
  let buf = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^#{1,3}\s+/.test(line) && buf.length > 0) {
      sections.push({ heading, startLine, endLine: i, text: buf.join('\n').trim() });
      heading = line.replace(/^#{1,3}\s+/, '').trim();
      startLine = i + 1;
      buf = [line];
    } else {
      if (/^#{1,3}\s+/.test(line) && buf.length === 0) {
        heading = line.replace(/^#{1,3}\s+/, '').trim();
        startLine = i + 1;
      }
      buf.push(line);
    }
  }
  if (buf.length > 0) {
    sections.push({ heading, startLine, endLine: lines.length, text: buf.join('\n').trim() });
  }
  return sections.filter(s => s.text.length > 0);
}

function tokenizeQuery(query = '', tags = []) {
  const tokens = new Set();
  for (const t of tags) {
    const clean = String(t || '').trim().toLowerCase();
    if (clean.length >= 2) tokens.add(clean);
  }
  const matches = String(query || '').toLowerCase().match(/[a-z0-9_-]{2,}|[\u4e00-\u9fff]{2,}/g) || [];
  for (const m of matches) {
    tokens.add(m);
    if (/^[\u4e00-\u9fff]{4,}$/.test(m)) {
      for (let i = 0; i < m.length - 1; i++) tokens.add(m.slice(i, i + 2));
    }
  }
  return [...tokens];
}

function scoreSection(section, tokens, sourceTags) {
  if (tokens.length === 0) return section.startLine === 1 ? 3 : 1;
  const hay = `${section.heading}\n${section.text}`.toLowerCase();
  let score = 0;
  for (const token of tokens) {
    if (section.heading.toLowerCase().includes(token)) score += 4;
    else if (hay.includes(token)) score += 2;
    if (sourceTags.includes(token)) score += 1;
  }
  if (section.startLine === 1) score += 0.5;
  return score;
}

export function sliceMemory({
  project = '',
  query = '',
  tags = [],
  maxChars = 2400,
  includePersonal = false,
  memberId = 'owner',
  sources = [],
} = {}) {
  const budget = Math.max(200, Math.min(Number(maxChars) || 2400, 12000));
  const targetProject = String(project || '').trim().toLowerCase();
  const effectiveMemberId = String(memberId || 'owner').trim() || 'owner';
  // Hard isolation: non-owner requests can NEVER read owner personal sources.
  const effectivePersonal = effectiveMemberId === 'owner' ? Boolean(includePersonal) : false;
  const tokens = tokenizeQuery(query, tags);
  const candidates = [];

  for (const src of sources) {
    const srcOwner = src.ownerMemberId || 'owner';
    if (srcOwner !== effectiveMemberId) continue;
    if (!isAllowedMemoryPath(src.path)) continue;
    if (src.personalOnly && !effectivePersonal) continue;
    if (targetProject && src.project.toLowerCase() !== targetProject && src.project !== '*') continue;
    if (!existsSync(src.path)) continue;
    let stat;
    try { stat = statSync(src.path); } catch { continue; }
    if (!stat.isFile() || stat.size > 512 * 1024) continue;
    const content = readFileSync(src.path, 'utf8');
    const sections = splitMarkdownSections(content);
    for (const sec of sections) {
      candidates.push({
        sourceId: src.id,
        project: src.project,
        path: src.path,
        heading: sec.heading,
        startLine: sec.startLine,
        endLine: sec.endLine,
        text: sec.text,
        score: scoreSection(sec, tokens, src.tags || []),
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.startLine - b.startLine);

  const selected = [];
  let used = 0;
  for (const c of candidates) {
    if (used >= budget) break;
    if (tokens.length > 0 && c.score <= 0 && selected.length > 0) continue;
    const remaining = budget - used;
    let snippet = c.text;
    let truncated = false;
    if (snippet.length > remaining) {
      if (remaining < 120 && selected.length > 0) break;
      snippet = snippet.slice(0, Math.max(80, remaining - 14)).trimEnd() + '\n...(已截斷)';
      truncated = true;
    }
    selected.push({
      sourceId: c.sourceId,
      project: c.project,
      path: c.path,
      heading: c.heading,
      startLine: c.startLine,
      endLine: c.endLine,
      score: c.score,
      chars: snippet.length,
      truncated,
      text: snippet,
    });
    used += snippet.length;
  }

  return {
    project: project || null,
    query: query || null,
    totalChars: used,
    maxChars: budget,
    sliceCount: selected.length,
    slices: selected,
    mode: 'deterministic-allowlist',
  };
}

// Single-slot non-blocking lock helper for optional local Qwen4 summarizer (P0-A:13).
// Never blocks or spawns competing local models when OmniKeep or another job holds the slot.
export async function withSingleInferenceSlot(lockPath, fn) {
  let fd;
  try {
    fd = openSync(lockPath, 'wx', 0o600);
  } catch (err) {
    if (err?.code === 'EEXIST') {
      return { acquired: false, reason: 'inference-slot-busy', result: null };
    }
    throw err;
  }
  try {
    const result = await fn();
    return { acquired: true, reason: null, result };
  } finally {
    try { closeSync(fd); } catch { }
    try { unlinkSync(lockPath); } catch { }
  }
}
