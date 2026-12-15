import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { CORE, HOUR, Refused } from './policy.mjs'

// Exercise private Linux file invariants in memory, even on Windows. No temp files or credentials.
const files = new Map()
const fail = code => { throw Object.assign(Error(code), { code }) }
let sequence = 0
const file = (path, text, mode, dir = false) => {
  const entry = { text, dev: 1, ino: ++sequence, uid: process.getuid(), mode, nlink: 1,
    isFile: () => !dir, isDirectory: () => dir }
  files.set(path, entry)
  return entry
}
const stat = path => files.get(path) || fail('ENOENT')
const fake = {
  existsSync: path => files.has(path), lstatSync: stat, realpathSync: path => path,
  mkdirSync: (path, options) => file(path, '', options.mode, true),
  readFileSync: path => stat(path).text,
  writeFileSync: (path, text, opts) => {
    if (opts.flag === 'wx' && files.has(path)) fail('EEXIST')
    file(path, text, opts.mode)
  },
  appendFileSync: (path, text, opts) => file(path, (files.get(path)?.text || '') + text, opts.mode),
  openSync: path => path, closeSync: () => {},
  fstatSync: path => ({ ...stat(path), size: Buffer.byteLength(stat(path).text) }),
  readSync: (path, bytes, target, length, from) => Buffer.from(stat(path).text).copy(bytes, target, from, from + length)
}

const id = n => '12345678-0000-4000-8000-' + String(n).padStart(12, '0')
const w = { name: 'a', companyId: id(1), agentId: id(2), bindingId: id(3), generation: 1 }
const other = { ...w, name: 'b', agentId: id(4), bindingId: id(5) }
const root = join('private', 'trial')
const cfg = { root, workers: [w, other], digest: 'fixture', stamp: join(root, 'approved.sha256'),
  halt: join(root, 'halt.json'), stop: join(root, 'stop.json'), traffic: 'traffic.jsonl',
  origin: 'https://fixture.invalid', runnerRevision: 'a'.repeat(40) }
const start = Date.UTC(2026, 0, 1)
const state = { ...w, version: 3, apiBase: cfg.origin, qualificationId: id(6), startedAt: new Date(start).toISOString(),
  expiresAt: new Date(start + 24 * HOUR).toISOString(), coreRevision: CORE, runnerRevision: cfg.runnerRevision,
  evidenceMode: 'live', environment: 'self-hosted', interventions: [], samples: [], stopped: false }

test('私有檔案、代理增量和停止後缺證流程', async t => {
  const storageURL = new URL('./storage.mjs?memory', import.meta.url).href
  const cliURL = new URL('./cli.mjs?memory', import.meta.url).href
  globalThis.fixtureFs = fake
  const mockURL = 'data:text/javascript,' + encodeURIComponent('export const {' + Object.keys(fake).join(',') + '} = globalThis.fixtureFs')
  const hooks = registerHooks({ resolve(specifier, ctx, next) {
    if ([storageURL, cliURL].includes(ctx.parentURL)) {
      if (specifier === 'node:fs') return { shortCircuit: true, url: mockURL }
      if (specifier === './storage.mjs') return { shortCircuit: true, url: storageURL }
    }
    return next(specifier, ctx)
  } })
  const original = process.getuid
  if (!original) process.getuid = () => 1001
  t.after(() => { hooks.deregister(); process.getuid = original; globalThis.fixtureFs = undefined })
  const { prepare, statePath, lease, journal, marker, readState } = await import(storageURL)
  const { verify, watch } = await import(cliURL)
  let now = start
  t.mock.method(Date, 'now', () => now)

  await t.test('可重試尚未派工的相同配置，綁定檔不可替換或共用', () => {
    prepare(cfg, true)
    prepare(cfg, true)
    assert.throws(() => prepare({ ...cfg, digest: 'changed' }, true), /approval-changed/)
    const b = stat(join(root, 'b'))
    b.ino = stat(join(root, 'a')).ino
    assert.throws(() => prepare(cfg, false), /directory-collision/)
    b.ino = ++sequence
    b.mode = 0o755
    assert.throws(() => prepare(cfg, false), /unsafe-private-path/)
    b.mode = 0o700
    const path = statePath(cfg, w)
    const saved = file(path, JSON.stringify(state), 0o600)
    assert.throws(() => prepare(cfg, true), /campaign-exists/)
    saved.nlink = 2
    assert.throws(() => readState(cfg, w), /unsafe-private-path/)
    saved.nlink = 1
    assert.deepEqual(readState(cfg, w), state)
  })

  await t.test('健康許可 15 秒失效，停派紀錄不可覆蓋', () => {
    assert.equal(lease(cfg), false)
    lease(cfg, true)
    assert.ok(lease(cfg))
    now += 15_000
    assert.equal(lease(cfg), false)
    lease(cfg, false)
    assert.equal(lease(cfg), false)
    marker(cfg.halt, 'blocked')
    marker(cfg.halt, 'quota')
    assert.equal(JSON.parse(stat(cfg.halt).text).reason, 'blocked')
  })

  await t.test('只消費完整新行，拒絕截斷、換檔和時鐘倒退', () => {
    const first = { at: start, route: 'signal', status: 200 }
    const second = { ...first, at: now }
    const stream = file(cfg.traffic, JSON.stringify(first) + '\n' + JSON.stringify(second), 0o600)
    const read = journal(cfg.traffic, start)
    assert.deepEqual(read(), [first])
    assert.deepEqual(read(), [])
    stream.text += '\n'
    assert.deepEqual(read(), [second])
    stream.text += JSON.stringify(first) + '\n'
    assert.throws(read, /traffic-clock/)
    stream.text = ''
    assert.throws(read, /traffic-discontinuity/)
    const restart = journal(cfg.traffic, start)
    restart()
    stream.ino++
    assert.throws(restart, /traffic-discontinuity/)
  })

  await t.test('撤權成功但收據讀取失敗時另查 binding，保留未驗狀態', async () => {
    const calls = []
    const result = await verify(cfg, w, true, async (current, worker, command) => {
      assert.equal(current, cfg)
      assert.equal(worker, w)
      calls.push(command)
      if (command === 'binding') return { status: 'revoked', credentialState: 'revoked' }
      throw new Refused('unavailable')
    })
    assert.deepEqual(calls, ['stop', 'binding', 'report'])
    assert.equal(result.revoked, true)
    assert.equal(result.passed, false)
    assert.equal(result.serverZero, false)
    assert.ok(result.missing.includes('detector'))
    assert.equal(JSON.parse(stat(join(root, 'a', 'revoked.json')).text).at, now)
  })

  await t.test('雙工作者先檢查再啟動，第一人觸發停派時第二人不建立任務，到期兩人都嘗試撤權', async t => {
    const live = { ...cfg, root: 'isolated', stop: 'isolated-stop', halt: 'isolated-halt' }
    const calls = [], output = []
    const originalExit = process.exitCode
    t.after(() => { process.exitCode = originalExit })
    t.mock.method(console, 'log', data => output.push(JSON.parse(data)))
    t.mock.method(globalThis, 'fetch', async url => {
      assert.equal(url, 'http://127.0.0.1:18543/api/health')
      return Response.json({ status: 'ok', deploymentMode: 'authenticated', commit: CORE })
    })
    now = start
    file(live.traffic, JSON.stringify({ at: now, route: 'signal', status: 200 }) + '\n', 0o600)
    const invoke = async (current, worker, command) => {
      calls.push(command + '-' + worker.name)
      if (command === 'preflight') return {}
      if (command === 'start') {
        const record = { ...state, ...worker, qualificationId: worker.name === 'a' ? id(6) : id(7) }
        file(statePath(current, worker), JSON.stringify(record), 0o600)
        return { started: true, expiresAt: state.expiresAt, plannedSamples: 21, requestedPollIntervalMs: 5000 }
      }
      if (command === 'check') throw new Refused('quota-or-limit')
      if (command === 'binding' && worker.name === 'b') return { status: 'revoked', credentialState: 'revoked' }
      throw new Refused('missing-evidence')
    }
    await watch(live, true, invoke, async ms => {
      assert.equal(ms, 5000)
      now += 24 * HOUR
    })
    assert.deepEqual(calls.slice(0, 5), ['preflight-a', 'preflight-b', 'start-a', 'start-b', 'check-a'])
    assert.equal(calls.includes('check-b'), false)
    assert.ok(calls.includes('stop-a') && calls.includes('stop-b'))
    assert.equal(JSON.parse(stat(live.halt).text).reason, 'quota-or-limit')
    assert.equal(JSON.parse(stat(live.stop).text).reason, 'stop-requested')
    assert.ok(output.some(r => r.worker === 'b' && r.revoked && !r.serverZero))
    assert.equal(process.exitCode, 2)
  })
})
