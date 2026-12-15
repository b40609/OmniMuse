import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync, realpathSync,
  openSync, closeSync, readSync, fstatSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { approve, requireThat, validateState, trafficSignal, POLL, CORE } from './policy.mjs'

const hashes = {
  'scripts/smoke/muse-qualification.ts': '2d2289d6965e44591436f14b1044f88057846a755b6df889ad3c53d28396e87a',
  'scripts/smoke/muse-qualification-report.mjs': '0c842da2bf0a9c9db35c7461318df99db55091a2cbc42fcd94e2b9acfccbe89d',
  'cli/src/commands/client/common.ts': 'e8f56a3d354bb2ffe69c8141ba867889026da2bef59d5bc8c71dc1295a8b9f5f',
  'cli/src/client/http.ts': '99de4bfa4942b0c05eacc16afdc913fab7610919ba7fdabfe036908e386603c8',
  'cli/src/client/board-auth.ts': '3abf51cf0ae3560f4474bbbfc98a8cb562a0ddad2245f0b7cef4bd5b7d5cd848'
}
export const hash = value => createHash('sha256').update(value).digest('hex')
export function pin(upstream) {
  requireThat(isAbsolute(upstream), 'absolute-upstream-required')
  for (const [file, digest] of Object.entries(hashes)) {
    requireThat(hash(readFileSync(join(upstream, file), 'utf8').replaceAll('\r\n', '\n')) === digest, 'upstream-changed')
  }
  const loader = ['cli', 'server'].map(pkg => join(upstream, pkg, 'node_modules/tsx/dist/loader.mjs')).find(existsSync)
  return { core: CORE, pinnedFiles: Object.keys(hashes).length, loader }
}

function secure(path, dir = false) {
  const st = lstatSync(path)
  requireThat((dir ? st.isDirectory() : st.isFile() && st.nlink === 1) &&
    realpathSync(path) === path && (st.mode & 0o077) === 0 && st.uid === process.getuid(), 'unsafe-private-path')
  return st
}

function safeFile(file) {
  try { return secure(file) } catch (e) {
    if (e.code !== 'ENOENT') throw e
    return null
  }
}

export function settings(env = process.env) {
  const { OMNIMUSE_HOME: home, OMNIMUSE_PRIVATE_ORIGIN: origin, OMNIMUSE_UPSTREAM: upstream } = env
  const data = env.OMNIMUSE_DATA || home
  requireThat(process.platform === 'linux' && [home, data, upstream].every(p => p && isAbsolute(p) && resolve(p) === p),
    'use-absolute-linux-paths')
  const root = join(data, 'trial')
  secure(root, true)
  for (let p = root; ; p = dirname(p)) {
    requireThat(!existsSync(join(p, '.git')) && p !== upstream, 'state-inside-source')
    if (p === dirname(p)) break
  }
  const approved = join(root, 'approved.json')
  secure(approved)
  const config = JSON.parse(readFileSync(approved, 'utf8'))
  approve(config, origin)
  const digest = hash(JSON.stringify({ config, origin, upstream, home }))
  const stamp = join(root, 'approved.sha256')
  if (safeFile(stamp)) requireThat(readFileSync(stamp, 'utf8') === digest, 'approval-changed')
  return { ...config, home, root, origin, upstream, digest, stamp,
    traffic: join(home, 'traffic.jsonl'), halt: join(root, 'halt.json'), stop: join(root, 'stop.json') }
}

export function prepare(cfg, start) {
  if (start && !safeFile(cfg.stamp)) writeFileSync(cfg.stamp, cfg.digest, { flag: 'wx', mode: 0o600, flush: true })
  secure(cfg.stamp)
  requireThat(readFileSync(cfg.stamp, 'utf8') === cfg.digest, 'approval-changed')
  safeFile(cfg.stop)
  safeFile(cfg.halt)
  const dirs = new Set()
  for (const w of cfg.workers) {
    const path = join(cfg.root, w.name)
    if (start && !existsSync(path)) mkdirSync(path, { mode: 0o700 })
    registerDirectory(dirs, secure(path, true))
    const file = statePath(cfg, w)
    safeFile(file + '.tmp')
    if (start) requireThat(!safeFile(file), 'campaign-exists')
    else safeFile(file)
  }
}

export function registerDirectory(dirs, { dev, ino }) {
  const key = dev + ':' + ino
  requireThat(!dirs.has(key), 'directory-collision')
  dirs.add(key)
}

export const statePath = (cfg, w) => join(cfg.root, w.name, 'qualification.json')
export function lease(cfg, online) {
  const file = join(cfg.root, 'health.json')
  if (online !== undefined) {
    safeFile(file)
    writeFileSync(file, JSON.stringify({ at: Date.now(), online }), { mode: 0o600 })
    return
  }
  if (!safeFile(file)) return false
  const last = JSON.parse(readFileSync(file, 'utf8'))
  const age = Date.now() - last.at
  return last.online === true && age >= 0 && age < 3 * POLL
}
export function readState(cfg, w) {
  const file = statePath(cfg, w)
  if (!safeFile(file)) return null
  return validateState(JSON.parse(readFileSync(file, 'utf8')), w, cfg)
}
export function marker(path, reason) {
  try {
    writeFileSync(path, JSON.stringify({ at: Date.now(), reason }) + '\n', { flag: 'wx', mode: 0o600, flush: true })
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
    secure(path)
  }
}
export function event(cfg, data) {
  const file = join(cfg.root, 'events.jsonl')
  safeFile(file)
  const line = JSON.stringify({ at: Date.now(), ...data })
  appendFileSync(file, line + '\n', { mode: 0o600 })
  console.log(line)
}

// Read whole records only. Rebuild from the original start on watcher restart.
export function journal(file, from) {
  let offset = 0, identity, carry = '', previous = 0
  return (now = Date.now()) => {
    requireThat(lstatSync(file).isFile(), 'missing-traffic')
    const fd = openSync(file, 'r')
    try {
      const { dev, ino, size } = fstatSync(fd)
      identity ??= dev + ':' + ino
      requireThat(identity === dev + ':' + ino && size >= offset && size - offset <= 32_000_000, 'traffic-discontinuity')
      const bytes = Buffer.alloc(size - offset)
      offset += readSync(fd, bytes, 0, bytes.length, offset)
      requireThat(offset === size, 'traffic-short-read')
      const lines = (carry + bytes.toString('utf8')).split('\n')
      carry = lines.pop()
      requireThat(carry.length < 512, 'invalid-traffic')
      const events = []
      for (const line of lines) {
        const entry = JSON.parse(line)
        requireThat(Number.isSafeInteger(entry.at) && entry.at <= now + POLL && entry.at >= previous, 'traffic-clock')
        previous = entry.at
        if (entry.at >= from) events.push(entry)
      }
      return events
    } finally { closeSync(fd) }
  }
}

export function passiveEvidence(rows) {
  const counts = { signal410: 0, access401: 0, token400: 0, attributed: false }
  for (const row of rows) {
    trafficSignal(row)
    if (row.route === 'signal' && row.status === 410) counts.signal410++
    if (['queries', 'commands'].includes(row.route) && row.status === 401) counts.access401++
    if (row.route === 'oauth/token' && row.status === 400) counts.token400++
  }
  return counts
}

export function afterRevoke(cfg, w) {
  const file = join(cfg.root, w.name, 'revoked.json')
  if (!safeFile(file)) return null
  const { at } = JSON.parse(readFileSync(file, 'utf8'))
  requireThat(Number.isSafeInteger(at) && at > 0 && at <= Date.now(), 'invalid-revocation-clock')
  try { return { from: at, ...passiveEvidence(journal(cfg.traffic, at)()) } }
  catch { return null }
}
