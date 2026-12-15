// Launched with the pinned checkout's tsx loader. Uses stored_board CLI auth only; never prints secrets.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Refused, requireThat } from '../trial/policy.mjs'
import { pin } from '../trial/storage.mjs'
import { permitWakeWrite } from './policy.mjs'
import { dispatchWorker } from './dispatcher.mjs'

function guardFetch(origin, pauseFile, online) {
  const send = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const target = new URL(url)
    requireThat(target.origin === origin && target.pathname.startsWith('/api/'), 'wrong-origin')
    const method = (init?.method || 'GET').toUpperCase()
    let nextInit = init
    if (method !== 'GET') {
      const body = init?.body ? JSON.parse(String(init.body)) : null
      requireThat(permitWakeWrite({
        path: target.pathname,
        method,
        body,
        online,
        paused: existsSync(pauseFile),
      }), 'write-refused')
      const headers = new Headers(init?.headers)
      if (!headers.has('origin')) headers.set('origin', origin)
      nextInit = { ...init, headers }
    }
    return send(url, { ...nextInit, redirect: 'error', signal: init?.signal || AbortSignal.timeout(15_000) })
  }
}

async function main() {
  const [mode, payloadJson] = process.argv.slice(2)
  requireThat(['status', 'dispatch'].includes(mode) && typeof payloadJson === 'string', 'invalid-bridge-args')
  const payload = JSON.parse(payloadJson)
  const { origin, upstream, pauseFile, worker, online, requireBindingContact, contactTtlMs } = payload
  pin(upstream)
  guardFetch(origin, pauseFile, mode === 'dispatch' && Boolean(online))
  const commonUrl = pathToFileURL(join(upstream, 'cli/src/commands/client/common.ts')).href
  const { resolveCommandContext } = await import(commonUrl)
  const ctx = resolveCommandContext({ apiBase: origin, companyId: worker.companyId })
  requireThat(ctx.authSource === 'stored_board' && ctx.api.apiBase === origin, 'native-login-required')
  const result = await dispatchWorker(ctx.api, worker, {
    dryRun: mode === 'status',
    requireBindingContact: Boolean(requireBindingContact),
    contactTtlMs,
  })
  console.log(JSON.stringify(result))
}

if (import.meta.main) {
  main().catch(error => {
    const tag = error instanceof Refused ? error.message : (error?.status ? 'http-' + error.status : 'bridge-failure')
    console.error('wake:' + tag)
    process.exitCode = 1
  })
}
