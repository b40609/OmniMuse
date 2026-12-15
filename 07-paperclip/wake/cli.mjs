import { execFile } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { POLL, Refused, requireThat } from '../trial/policy.mjs'
import { pin } from '../trial/storage.mjs'
import { health } from '../trial/cli.mjs'
import { observeWake, validateConfig } from './policy.mjs'
import { emitEvent, tailJournal, wakePaths, watchWake } from './dispatcher.mjs'
import {
  loadDoorbellTransport,
  readDoorbellState,
  recordDoorbellSent,
  sendDoorbellMail,
  writeDoorbellState,
} from './doorbell.mjs'

const APPROVAL = '--approved-wake'
const HELP = [
  'node cli.mjs doctor | health | status',
  'node cli.mjs once|watch --approved-wake',
  'node cli.mjs pause <reason> | resume',
  '監看匿名 traffic.jsonl，偵測 Muse VM 喚醒後以原生 CAS API 每次從 backlog 晉升 1 件 todo。',
]
const emit = value => console.log(JSON.stringify(value))
const reason = e => e instanceof Refused ? e.message : 'wake-error'

function secure(path, dir = false) {
  const st = lstatSync(path)
  requireThat((dir ? st.isDirectory() : st.isFile() && st.nlink === 1) &&
    realpathSync(path) === path && (st.mode & 0o077) === 0 && st.uid === process.getuid(), 'unsafe-private-path')
  return st
}

function loadSettings(env = process.env) {
  const { OMNIMUSE_HOME: home, OMNIMUSE_PRIVATE_ORIGIN: origin, OMNIMUSE_UPSTREAM: upstream } = env
  const data = env.OMNIMUSE_DATA || home
  requireThat(process.platform === 'linux' && [home, data, upstream].every(p => p && isAbsolute(p) && resolve(p) === p),
    'use-absolute-linux-paths')
  const paths = wakePaths(data)
  secure(paths.root, true)
  for (let p = paths.root; ; p = dirname(p)) {
    requireThat(!existsSync(join(p, '.git')) && p !== upstream, 'state-inside-source')
    if (p === dirname(p)) break
  }
  secure(paths.config)
  const config = validateConfig(JSON.parse(readFileSync(paths.config, 'utf8')), origin)
  return { ...config, home, data, origin, upstream, paths, traffic: join(home, 'traffic.jsonl') }
}

async function runBridge(cfg, mode, worker, options = {}) {
  const { loader } = pin(cfg.upstream)
  requireThat(loader, 'tsx-loader-required')
  const env = { TSX_DISABLE_CACHE: '1', PAPERCLIP_TELEMETRY_DISABLED: '1', PAPERCLIP_NO_BROWSER: '1' }
  for (const key of ['HOME', 'PATH', 'LANG', 'PAPERCLIP_HOME', 'PAPERCLIP_AUTH_STORE', 'PAPERCLIP_INSTANCE_ID']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  const tsconfig = join(cfg.upstream, 'server/omni-tsconfig.json')
  if (existsSync(tsconfig)) env.TSX_TSCONFIG_PATH = tsconfig
  const script = fileURLToPath(new URL('./bridge.mjs', import.meta.url))
  const payload = JSON.stringify({
    origin: cfg.origin,
    upstream: cfg.upstream,
    pauseFile: cfg.paths.pause,
    worker,
    online: Boolean(options.online),
    requireBindingContact: Boolean(options.requireBindingContact),
    contactTtlMs: cfg.contactTtlMs,
  })
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [
      '--import', pathToFileURL(loader).href, script, mode, payload,
    ], { env, cwd: cfg.upstream, timeout: 30_000, maxBuffer: 512_000 })
    return JSON.parse(stdout)
  } catch (error) {
    const tag = /^wake:([a-z0-9-]+)$/m.exec(error.stderr || '')?.[1]
    throw new Refused(tag || 'bridge-failed')
  }
}

function writePause(pauseFile, why) {
  try {
    writeFileSync(pauseFile, JSON.stringify({ at: Date.now(), reason: String(why || 'operator-paused').slice(0, 120) }) + '\n',
      { flag: 'wx', mode: 0o600, flush: true })
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    secure(pauseFile)
  }
}

export async function main(args = process.argv.slice(2)) {
  const [command, arg, ...extra] = args
  if (!args.length || (args.length === 1 && command === '--help')) return console.log(HELP.join('\n'))
  if (command === 'doctor' && !arg) {
    const { core, pinnedFiles, loader } = pin(process.env.OMNIMUSE_UPSTREAM)
    return emit({ core, pinnedFiles, tsxLoader: Boolean(loader), linux: process.platform === 'linux', mode: 'wake' })
  }
  if (command === 'health' && !arg) {
    const ok = await health()
    emit({ ok })
    if (!ok) process.exitCode = 2
    return
  }
  requireThat(!extra.length, 'unexpected-arguments')
  const cfg = loadSettings()
  if (command === 'pause') {
    requireThat(typeof arg === 'string' && /^[a-z0-9_-]{1,64}$/i.test(arg), 'pause-reason-required')
    writePause(cfg.paths.pause, arg)
    return emit({ paused: true, reason: arg })
  }
  if (command === 'resume' && !arg) {
    if (existsSync(cfg.paths.pause)) {
      secure(cfg.paths.pause)
      unlinkSync(cfg.paths.pause)
    }
    return emit({ paused: false })
  }
  if (command === 'status' && !arg) {
    const ok = await health()
    const read = tailJournal(cfg.traffic, { startAtEnd: true, minTimestamp: Date.now() - 24 * 3_600_000 })
    const link = {}
    observeWake(link, Date.now(), ok, read(), { signalTtlMs: cfg.signalTtlMs, sleepGapMs: cfg.sleepGapMs })
    const workers = []
    for (const w of cfg.workers) {
      workers.push(await runBridge(cfg, 'status', w, {
        online: link.online,
        requireBindingContact: cfg.workers.length > 1,
      }))
    }
    const doorbellConfigured = Boolean(loadDoorbellTransport(process.env, cfg.paths.doorbellEnv))
    return emit({
      local: ok,
      online: link.online,
      paused: existsSync(cfg.paths.pause),
      doorbellConfigured,
      lastSignalAt: link.last ?? null,
      workers,
    })
  }
  requireThat(arg === APPROVAL && ['once', 'watch'].includes(command), 'explicit-approval-required')
  pin(cfg.upstream)
  mkdirSync(cfg.paths.root, { recursive: true, mode: 0o700 })
  if (command === 'once') {
    const ok = await health()
    const read = tailJournal(cfg.traffic, { startAtEnd: true, minTimestamp: Date.now() - cfg.signalTtlMs * 2 })
    const link = {}
    observeWake(link, Date.now(), ok, read(), { signalTtlMs: cfg.signalTtlMs, sleepGapMs: cfg.sleepGapMs })
    if (!link.online || existsSync(cfg.paths.pause)) {
      return emit({ dispatched: 0, local: ok, online: link.online, paused: existsSync(cfg.paths.pause) })
    }
    const results = []
    for (const w of cfg.workers) {
      const r = await runBridge(cfg, 'dispatch', w, {
        online: true,
        requireBindingContact: cfg.workers.length > 1,
      })
      if (r.action === 'pause') writePause(cfg.paths.pause, r.reason || 'quota-or-limit')
      emitEvent(cfg.paths.events, r)
      results.push(r)
    }
    return emit({ dispatched: results.filter(r => r.action === 'promoted').length, results })
  }
  const ac = new AbortController()
  const stop = () => ac.abort()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  const readTraffic = tailJournal(cfg.traffic, { startAtEnd: true, minTimestamp: Date.now() - cfg.signalTtlMs * 2 })
  const doorbellTransport = loadDoorbellTransport(process.env, cfg.paths.doorbellEnv)
  const doorbellState = readDoorbellState(cfg.paths.doorbellState)
  await watchWake({
    config: cfg,
    checkHealth: () => health(),
    readTraffic,
    dispatch: (w, opts) => runBridge(cfg, 'dispatch', w, opts),
    probeBacklog: doorbellTransport ? (w, opts) => runBridge(cfg, 'status', w, opts) : null,
    ringDoorbell: doorbellTransport
      ? async (w, bell, ts) => {
        await sendDoorbellMail(doorbellTransport, {
          workerName: w.name,
          to: bell.to,
          issueId: bell.issueId,
          identifier: bell.identifier,
        })
        recordDoorbellSent(doorbellState, w.name, bell.issueId, ts)
        writeDoorbellState(cfg.paths.doorbellState, doorbellState)
      }
      : null,
    doorbellState,
    isPaused: () => existsSync(cfg.paths.pause),
    onPause: why => writePause(cfg.paths.pause, why),
    emit: record => emitEvent(cfg.paths.events, record),
    signal: ac.signal,
    pollMs: POLL,
  })
}

if (import.meta.main) {
  main().catch(error => {
    emit({ error: reason(error), ok: false })
    process.exitCode = 1
  })
}
