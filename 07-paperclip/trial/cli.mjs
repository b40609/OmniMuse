import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { CORE, POLL, Refused, observe, project, requireThat } from './policy.mjs'
import { afterRevoke, event, journal, lease, marker, pin, prepare, readState, settings, statePath } from './storage.mjs'

const approval = '--approved-non-primary'
const help = [
  'node cli.mjs doctor | health',
  'node cli.mjs preflight|start|watch|stop|report --approved-non-primary',
  'node cli.mjs halt quota|blocked|intervention',
  'start 先建立原生資格試跑，再持續監測。watch 只接回原試跑。stop 會撤權。'
]
const reason = e => e instanceof Refused ? e.message : 'trial-error'
const emit = value => console.log(JSON.stringify(value))

export async function health(request = fetch) {
  try {
    const response = await request('http://127.0.0.1:18543/api/health', {
      signal: AbortSignal.timeout(3_500), redirect: 'error'
    })
    if (response.status !== 200 || !response.headers.get('content-type')?.includes('application/json')) return false
    const body = await response.json()
    return body.status === 'ok' && body.deploymentMode === 'authenticated' && (body.commit == null || body.commit === CORE)
  } catch { return false }
}

export async function native(cfg, w, command) {
  const { loader } = pin(cfg.upstream)
  requireThat(loader, 'tsx-loader-required')
  const env = { TSX_DISABLE_CACHE: '1', PAPERCLIP_TELEMETRY_DISABLED: '1', PAPERCLIP_NO_BROWSER: '1' }
  for (const key of ['HOME', 'PATH', 'LANG', 'PAPERCLIP_HOME', 'PAPERCLIP_AUTH_STORE', 'PAPERCLIP_INSTANCE_ID',
    'OMNIMUSE_HOME', 'OMNIMUSE_DATA', 'OMNIMUSE_PRIVATE_ORIGIN', 'OMNIMUSE_UPSTREAM']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  const tsconfig = join(cfg.upstream, 'server/omni-tsconfig.json')
  if (existsSync(tsconfig)) env.TSX_TSCONFIG_PATH = tsconfig
  const script = fileURLToPath(new URL('./native.mjs', import.meta.url))
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [
      '--import', pathToFileURL(loader).href, script, command, w.name, approval
    ], { env, cwd: cfg.upstream, timeout: 120_000, maxBuffer: 512_000 })
    return JSON.parse(stdout)
  } catch (e) {
    const tag = /^trial:([a-z-]+)$/m.exec(e.stderr || '')?.[1]
    const quota = /Paperclip returned HTTP (402|429);/.test(e.stderr || '')
    throw new Refused(quota ? 'quota-or-limit' : tag || 'native-' + command + '-failed')
  }
}

function freeze(cfg, cause, name) {
  marker(cfg.halt, cause)
  event(cfg, { alert: cause, worker: name, dispatch: 'halted' })
}

function monitor(cfg, from, until) {
  const link = { until }
  const read = journal(cfg.traffic, from)
  let busy = false, nextRecord = 0
  async function tick() {
    if (busy) return
    busy = true
    try {
      const local = await health()
      const now = Date.now()
      if (now >= link.until || existsSync(cfg.stop)) {
        link.online = false
        lease(cfg, false)
        return
      }
      const alerts = observe(link, now, local, read(now))
      for (const alert of alerts) {
        if (['protocol-rejected', 'quota-or-limit', 'receiver-gap'].includes(alert)) {
          if (!existsSync(cfg.halt) && !existsSync(cfg.stop)) freeze(cfg, alert)
        } else event(cfg, { alert, local, lastOutageMs: link.lastOutageMs })
      }
      lease(cfg, link.online)
      if (now >= nextRecord) {
        event(cfg, { local, edgeOnline: link.online, lastSignalAt: link.last, providerQuota: 'unavailable',
          dispatch: existsSync(cfg.halt) || existsSync(cfg.stop) || !link.online ? 'held' : 'gated' })
        nextRecord = now + 60_000
      }
    } catch (e) {
      link.online = false
      if (!existsSync(cfg.halt)) freeze(cfg, reason(e))
    } finally { busy = false }
  }
  return { tick, link }
}

export async function verify(cfg, w, stop, invoke = native) {
  const state = readState(cfg, w)
  requireThat(state?.startedAt, 'missing-or-unresolved-state')
  let result, stopError
  if (stop) {
    // Never remove an upstream lock. Let the in-flight command finish.
    const lock = statePath(cfg, w) + '.lock'
    const until = Date.now() + 125_000
    while (existsSync(lock) && Date.now() < until) await delay(500)
    try { result = await invoke(cfg, w, 'stop') }
    catch (e) { stopError = reason(e) }
  }
  const binding = await invoke(cfg, w, 'binding')
  const revoked = binding.status === 'revoked' && binding.credentialState === 'revoked'
  if (revoked) marker(join(cfg.root, w.name, 'revoked.json'), 'observed-revoked')
  // A DELETE can succeed even if the native tool then fails during sample reads.
  try {
    result ??= await invoke(cfg, w, 'report')
    return { worker: w.name, stopError, edgeSinceRevocation: afterRevoke(cfg, w),
      ...project(result, readState(cfg, w), binding, existsSync(cfg.halt)) }
  } catch (e) {
    return { worker: w.name, stopError, error: reason(e), revoked, serverZero: false, passed: false,
      missing: ['native-report', 'detector', 'remote-worker', 'old-authority'] }
  }
}

async function conclude(cfg, stop, requirePass = !stop, invoke = native) {
  if (stop) marker(cfg.stop, 'stop-requested')
  const results = await Promise.all(cfg.workers.map(async w => {
    try { return await verify(cfg, w, stop, invoke) }
    catch (e) { return { worker: w.name, error: reason(e), revoked: null, serverZero: false, passed: false } }
  }))
  for (const result of results) event(cfg, result)
  if (!results.every(r => !r.stopError && (requirePass ? r.passed : r.serverZero))) process.exitCode = 2
}

export async function watch(cfg, start, invoke = native, sleep = delay) {
  const states = cfg.workers.map(w => readState(cfg, w))
  if (!start) requireThat(states.every(s => s?.startedAt) &&
    new Set(states.map(s => s.qualificationId)).size === states.length, 'missing-or-duplicate-campaign')
  const from = start ? Date.now() - 3 * POLL : Math.min(...states.map(s => Date.parse(s.startedAt)))
  if (!start && states.every(s => s.stopped || Date.now() >= Date.parse(s.expiresAt))) return conclude(cfg, true, true, invoke)
  requireThat(!existsSync(cfg.stop), 'stop-requested')
  const { tick, link } = monitor(cfg, from, start ? Infinity : Math.min(...states.map(s => Date.parse(s.expiresAt))))
  await tick()
  const timer = setInterval(tick, POLL)
  try {
    if (start) {
      requireThat(link.online && !existsSync(cfg.halt) && !existsSync(cfg.stop), 'preflight-offline-or-held')
      await Promise.all(cfg.workers.map(w => invoke(cfg, w, 'preflight')))
      try {
        for (const w of cfg.workers) {
          const ack = await invoke(cfg, w, 'start')
          const state = readState(cfg, w)
          requireThat(ack.started === true && ack.expiresAt === state?.expiresAt && ack.plannedSamples === 21 &&
            ack.requestedPollIntervalMs === POLL, 'bad-start-receipt')
          link.until = Math.min(link.until, Date.parse(state.expiresAt))
          event(cfg, { worker: w.name, started: true, expiresAt: state.expiresAt })
        }
      } catch (e) {
        freeze(cfg, reason(e))
        throw e
      }
    }
    const next = new Map()
    while (!existsSync(cfg.stop)) {
      let ended = 0
      for (const w of cfg.workers) {
        const s = readState(cfg, w)
        requireThat(s?.startedAt, 'missing-or-unresolved-state')
        if (s.stopped || Date.now() >= Date.parse(s.expiresAt)) { ended++; continue }
        if (Date.now() < link.until && link.online && !existsSync(cfg.halt) && Date.now() >= (next.get(w.name) || 0)) {
          try {
            const r = await invoke(cfg, w, 'check')
            const updated = readState(cfg, w)
            const status = { worker: w.name, samples: updated.samples.length, stopped: updated.stopped,
              nativeSuccesses: r.successfulNativeTasks, lastSlot: updated.samples.at(-1)?.slot }
            if (updated.samples.some(x => x.attempts > 1 || x.verdict === 'terminal_failure')) freeze(cfg, 'failed-or-duplicate', w.name)
            event(cfg, status)
          } catch (e) {
            freeze(cfg, reason(e), w.name)
          }
          next.set(w.name, Date.now() + 60_000)
        }
      }
      if (ended === cfg.workers.length) return await conclude(cfg, true, true, invoke)
      await sleep(POLL)
    }
  } finally { clearInterval(timer) }
}

export async function main(args) {
  const [command, arg, ...extra] = args
  if (!args.length || (args.length === 1 && command === '--help')) return console.log(help.join('\n'))
  if (command === 'doctor' && !arg) {
    const { core, pinnedFiles, loader } = pin(process.env.OMNIMUSE_UPSTREAM)
    emit({ core, pinnedFiles, tsxLoader: Boolean(loader), linux: process.platform === 'linux', offline: true })
    return
  }
  if (command === 'health' && !arg) {
    const ok = await health()
    emit({ ok })
    if (!ok) process.exitCode = 2
    return
  }
  requireThat(!extra.length, 'unexpected-arguments')
  if (command === 'halt' && ['quota', 'blocked', 'intervention'].includes(arg)) return freeze(settings(), arg)
  requireThat(arg === approval && ['preflight', 'start', 'watch', 'stop', 'report'].includes(command), 'explicit-approval-required')
  const cfg = settings()
  if (command === 'stop') marker(cfg.stop, 'stop-requested')
  const { loader } = pin(cfg.upstream)
  requireThat(loader, 'tsx-loader-required')
  prepare(cfg, command === 'start' || command === 'preflight')
  if (command === 'preflight') {
    requireThat(!existsSync(cfg.stop) && !existsSync(cfg.halt) && await health(), 'preflight-offline-or-held')
    const link = {}, now = Date.now()
    const alerts = observe(link, now, true, journal(cfg.traffic, now - 3 * POLL)(now))
    requireThat(link.online && alerts.every(alert => alert === 'online'), 'preflight-traffic')
    await Promise.all(cfg.workers.map(w => native(cfg, w, command)))
    return emit({ preflight: true, workers: cfg.workers.map(w => w.name), dispatched: 0 })
  }
  if (command === 'stop' || command === 'report') return conclude(cfg, command === 'stop')
  await watch(cfg, command === 'start')
}

if (import.meta.main) main(process.argv.slice(2)).catch(e => {
  emit({ error: reason(e), verified: false })
  process.exitCode = 1
})
