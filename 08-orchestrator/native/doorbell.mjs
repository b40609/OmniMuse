// Built-in Muse Mail doorbell wake engine (pure Node.js: SMTPS 465 or Resend API).
// Zero external dependencies; reads credentials from private 0600 env file, never prints secrets.

import { existsSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import tls from 'node:tls';

export const DEFAULT_DOORBELL_COOLDOWN_MS = 15 * 60_000;
export const DEFAULT_DOORBELL_DAILY_CAP = 24;
export const DEFAULT_DOORBELL_ISSUE_CAP = 2;

function parseEnvFile(filePath) {
  if (!filePath || !existsSync(filePath)) return {};
  const out = {};
  for (const rawLine of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

export function loadDoorbellConfig(env = process.env, envFile = null) {
  const merged = { ...parseEnvFile(envFile), ...env };
  const mode = String(merged.OMNIMUSE_DOORBELL_MODE || '').trim().toLowerCase();
  const hasSmtp = Boolean(merged.OMNIMUSE_SMTP_USER && merged.OMNIMUSE_SMTP_PASS);
  const hasResend = Boolean(merged.OMNIMUSE_RESEND_API_KEY && merged.OMNIMUSE_DOORBELL_FROM);
  if (mode === 'resend' || (!mode && hasResend && !hasSmtp)) {
    const apiKey = String(merged.OMNIMUSE_RESEND_API_KEY || '').trim();
    const from = String(merged.OMNIMUSE_DOORBELL_FROM || '').trim();
    if (!apiKey || !from) return null;
    return { mode: 'resend', apiKey, from };
  }
  if (mode === 'smtp' || (!mode && hasSmtp)) {
    const host = String(merged.OMNIMUSE_SMTP_HOST || 'smtp.gmail.com').trim();
    const port = Number(merged.OMNIMUSE_SMTP_PORT || 465);
    const user = String(merged.OMNIMUSE_SMTP_USER || '').trim();
    const pass = merged.OMNIMUSE_SMTP_PASS;
    const from = String(merged.OMNIMUSE_SMTP_FROM || user).trim();
    if (!host || !user || !pass || !from || port !== 465) return null;
    return { mode: 'smtp', host, port, user, pass, from };
  }
  return null;
}

export function evaluateDoorbellEligibility(doorbellState = {}, {
  workerId,
  to,
  taskId,
  nowMs = Date.now(),
  cooldownMs = DEFAULT_DOORBELL_COOLDOWN_MS,
  dailyCap = DEFAULT_DOORBELL_DAILY_CAP,
  issueCap = DEFAULT_DOORBELL_ISSUE_CAP,
} = {}) {
  if (!to || !/^[a-z0-9._%+-]+@muse\.ai$/i.test(to)) {
    return { allowed: false, reason: 'invalid-doorbell-address' };
  }
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const w = doorbellState[workerId] || { day, dailyCount: 0, lastSentAt: 0, issueCounts: {} };
  const dailyCount = w.day === day ? (w.dailyCount || 0) : 0;
  const issueCount = w.issueCounts?.[taskId] || 0;
  if (dailyCount >= dailyCap) return { allowed: false, reason: 'daily-cap-reached' };
  if (issueCount >= issueCap) return { allowed: false, reason: 'task-cap-reached' };
  if (w.lastSentAt && nowMs - w.lastSentAt < cooldownMs) {
    return { allowed: false, reason: 'cooldown-active', retryAfterMs: cooldownMs - (nowMs - w.lastSentAt) };
  }
  return { allowed: true, reason: null };
}

export function recordDoorbellInState(doorbellState, { workerId, taskId, nowMs = Date.now() }) {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const prev = doorbellState[workerId] || { day, dailyCount: 0, lastSentAt: 0, issueCounts: {} };
  const dailyCount = prev.day === day ? (prev.dailyCount || 0) + 1 : 1;
  const issueCounts = { ...(prev.issueCounts || {}) };
  issueCounts[taskId] = (issueCounts[taskId] || 0) + 1;
  doorbellState[workerId] = { day, dailyCount, lastSentAt: nowMs, issueCounts };
}

function sendSmtps(cfg, { to, subject, text }) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host, timeout: 15_000 });
    let buf = '';
    const queue = [];
    const readResp = () => new Promise((res, rej) => queue.push({ res, rej }));
    const fail = err => {
      socket.destroy();
      while (queue.length) queue.shift().rej(err);
      reject(err);
    };
    socket.on('error', fail);
    socket.on('timeout', () => fail(new Error('smtp-timeout')));
    socket.on('data', chunk => {
      buf += chunk.toString('utf8');
      const lines = buf.split('\r\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (/^\d{3} /.test(line) && queue.length) {
          queue.shift().res({ code: Number(line.slice(0, 3)), line });
        }
      }
    });
    const sendCmd = async (cmd, expectCodes) => {
      socket.write(cmd + '\r\n');
      const r = await readResp();
      if (!expectCodes.includes(r.code)) throw new Error(`smtp-error-${r.code}`);
      return r;
    };
    (async () => {
      const greet = await readResp();
      if (greet.code !== 220) throw new Error(`smtp-greet-${greet.code}`);
      await sendCmd('EHLO omnimuse.local', [250]);
      await sendCmd('AUTH LOGIN', [334]);
      await sendCmd(Buffer.from(cfg.user).toString('base64'), [334]);
      await sendCmd(Buffer.from(cfg.pass).toString('base64'), [235]);
      await sendCmd(`MAIL FROM:<${cfg.from}>`, [250]);
      await sendCmd(`RCPT TO:<${to}>`, [250, 251]);
      await sendCmd('DATA', [354]);
      const msgId = `<${randomUUID()}@omnimuse.local>`;
      const body = [
        `From: ${cfg.from}`,
        `To: ${to}`,
        `Subject: ${subject}`,
        `Message-ID: ${msgId}`,
        `Date: ${new Date().toUTCString()}`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=utf-8',
        '',
        text,
        '.',
      ].join('\r\n');
      await sendCmd(body, [250]);
      await sendCmd('QUIT', [221, 250]).catch(() => {});
      socket.end();
      resolve({ ok: true, mode: 'smtp', messageId: msgId });
    })().catch(fail);
  });
}

export async function sendNativeDoorbell(cfg, { workerId, to, taskId }) {
  if (!cfg) throw new Error('doorbell-not-configured');
  if (!/^[a-z0-9._%+-]+@muse\.ai$/i.test(to)) throw new Error('invalid-doorbell-address');
  // Zero sensitive content in doorbell email: opaque wake ping only.
  const subject = `OmniMuse wake doorbell [${workerId}]`;
  const text = `OmniMuse native wake ping for worker=${workerId} ref=${taskId}. No sensitive task data is included in this email.`;
  if (cfg.mode === 'smtp') {
    return sendSmtps(cfg, { to, subject, text });
  }
  if (cfg.mode === 'resend') {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${cfg.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: cfg.from, to: [to], subject, text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`resend-http-${res.status}`);
    return { ok: true, mode: 'resend' };
  }
  throw new Error('unsupported-doorbell-mode');
}
