import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import tls from 'node:tls'
import { Refused, requireThat } from '../trial/policy.mjs'

const SAFE_HEADER = /^[^\r\n]{1,200}$/
const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i

function parseEnvFile(path) {
  const out = {}
  const raw = readFileSync(path, 'utf8')
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    let val = trimmed.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    if (/^[A-Z0-9_]+$/.test(key)) out[key] = val
  }
  return out
}

function checkPrivateFile(path) {
  const st = lstatSync(path)
  requireThat(st.isFile() && st.nlink === 1 && realpathSync(path) === path, 'unsafe-doorbell-env')
  if (process.platform !== 'win32') {
    requireThat((st.mode & 0o077) === 0 && st.uid === process.getuid(), 'unsafe-doorbell-env')
  }
}

/**
 * Load doorbell mail transport from env or private 0600 doorbell.env.
 * Returns null if unconfigured (doorbell stays quietly disabled).
 */
export function loadDoorbellTransport(env = process.env, envFile = null) {
  let fileEnv = {}
  if (envFile && existsSync(envFile)) {
    checkPrivateFile(envFile)
    fileEnv = parseEnvFile(envFile)
  }
  const merged = { ...fileEnv, ...env }
  const mode = (merged.OMNIMUSE_DOORBELL_MODE || '').trim().toLowerCase()
  const hasSmtp = Boolean(merged.OMNIMUSE_SMTP_USER && merged.OMNIMUSE_SMTP_PASS)
  const hasResend = Boolean(merged.OMNIMUSE_RESEND_API_KEY && merged.OMNIMUSE_DOORBELL_FROM)

  if (mode === 'resend' || (!mode && hasResend && !hasSmtp)) {
    if (!hasResend) return null
    const from = merged.OMNIMUSE_DOORBELL_FROM.trim()
    requireThat(EMAIL_RE.test(from) && SAFE_HEADER.test(from), 'invalid-doorbell-from')
    return {
      mode: 'resend',
      from,
      apiKey: merged.OMNIMUSE_RESEND_API_KEY.trim(),
    }
  }
  if (mode === 'smtp' || (!mode && hasSmtp)) {
    if (!hasSmtp) return null
    const host = (merged.OMNIMUSE_SMTP_HOST || 'smtp.gmail.com').trim()
    const port = Number(merged.OMNIMUSE_SMTP_PORT || 465)
    const user = merged.OMNIMUSE_SMTP_USER.trim()
    const pass = merged.OMNIMUSE_SMTP_PASS
    const from = (merged.OMNIMUSE_SMTP_FROM || user).trim()
    requireThat(/^[a-z0-9.-]+$/i.test(host) && Number.isSafeInteger(port) && port === 465, 'invalid-smtp-target')
    requireThat(EMAIL_RE.test(from) && SAFE_HEADER.test(from) && SAFE_HEADER.test(user), 'invalid-smtp-user')
    return { mode: 'smtp', host, port, user, pass, from }
  }
  return null
}

export function readDoorbellState(file) {
  if (!file || !existsSync(file)) return {}
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function writeDoorbellState(file, state) {
  if (!file) return
  writeFileSync(file, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 })
}

export function recordDoorbellSent(state, workerName, issueId, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10)
  const prev = state[workerName] || {}
  const dailyCount = prev.day === day ? (prev.dailyCount || 0) + 1 : 1
  const issueAttempts = prev.lastIssueId === issueId ? (prev.issueAttempts || 0) + 1 : 1
  state[workerName] = {
    lastSentAt: now,
    day,
    dailyCount,
    lastIssueId: issueId,
    issueAttempts,
  }
  return state[workerName]
}

/**
 * Minimal zero-dependency SMTPS (port 465 implicit TLS) client using AUTH PLAIN.
 */
export function sendSmtpMail({ host, port = 465, user, pass, from, to, subject, text, timeoutMs = 15_000, tlsOptions = {} }) {
  requireThat(EMAIL_RE.test(from) && EMAIL_RE.test(to), 'invalid-email-address')
  requireThat(SAFE_HEADER.test(subject) && SAFE_HEADER.test(from) && SAFE_HEADER.test(to), 'unsafe-mail-header')
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host, port, servername: host, ...tlsOptions })
    let settled = false
    let buf = ''
    let pending = null
    const finish = (err, val) => {
      if (settled) return
      settled = true
      socket.destroy()
      if (err) reject(err)
      else resolve(val)
    }
    socket.setTimeout(timeoutMs, () => finish(new Refused('doorbell-smtp-timeout')))
    socket.on('error', () => finish(new Refused('doorbell-smtp-error')))

    const readReply = () => new Promise((res, rej) => {
      pending = { res, rej, lines: [] }
      drain()
    })
    const drain = () => {
      if (!pending) return
      while (true) {
        const idx = buf.indexOf('\r\n')
        if (idx < 0) return
        const line = buf.slice(0, idx)
        buf = buf.slice(idx + 2)
        pending.lines.push(line)
        if (/^\d{3} /.test(line)) {
          const code = Number(line.slice(0, 3))
          const { res } = pending
          pending = null
          res({ code, line })
          return
        }
      }
    }
    socket.on('data', chunk => {
      buf += chunk.toString('utf8')
      drain()
    })
    const cmd = async (line, expectCodes) => {
      if (line !== null) socket.write(line + '\r\n')
      const reply = await readReply()
      if (!expectCodes.includes(reply.code)) {
        throw new Refused('doorbell-smtp-' + reply.code)
      }
      return reply
    }

    ;(async () => {
      await cmd(null, [220])
      await cmd('EHLO omnimuse.local', [250])
      const auth = Buffer.from(`\0${user}\0${pass}`, 'utf8').toString('base64')
      await cmd('AUTH PLAIN ' + auth, [235])
      await cmd(`MAIL FROM:<${from}>`, [250])
      await cmd(`RCPT TO:<${to}>`, [250, 251])
      await cmd('DATA', [354])
      const safeBody = String(text || '').replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..')
      const message = [
        `From: <${from}>`,
        `To: <${to}>`,
        `Subject: ${subject}`,
        `Date: ${new Date().toUTCString()}`,
        'Content-Type: text/plain; charset=utf-8',
        '',
        safeBody,
        '.',
      ].join('\r\n')
      await cmd(message, [250])
      await cmd('QUIT', [221]).catch(() => {})
      finish(null, { ok: true, mode: 'smtp' })
    })().catch(err => finish(err))
  })
}

export async function sendDoorbellMail(transport, { workerName, to, issueId, identifier }, fetchImpl = globalThis.fetch) {
  requireThat(transport && typeof transport === 'object', 'doorbell-not-configured')
  const subject = `Wake doorbell [${workerName}]`
  const text = `Automated wake doorbell for Paperclip backlog dispatch (${identifier || issueId}). No reply needed.`
  if (transport.mode === 'smtp') {
    return sendSmtpMail({ ...transport, to, subject, text })
  }
  if (transport.mode === 'resend') {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + transport.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: transport.from, to: [to], subject, text }),
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) throw new Refused('doorbell-resend-' + res.status)
    return { ok: true, mode: 'resend' }
  }
  throw new Refused('unsupported-doorbell-mode')
}
