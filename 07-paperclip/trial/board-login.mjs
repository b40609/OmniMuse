// Run separately from the unattended monitor. The native CLI handles browser
// approval and its own credential store. Never copy its URL or return value.
import { accessSync, constants, readFileSync, statSync } from 'node:fs'
import { join, delimiter } from 'node:path'
import { pathToFileURL } from 'node:url'
import { pin } from './storage.mjs'
import { boardFetch } from './board-origin.mjs'

const { OMNIMUSE_UPSTREAM: root, OMNIMUSE_DATA: data, OMNIMUSE_PRIVATE_ORIGIN: origin } = process.env
const probe = process.argv[2] === 'probe'
try {
  if (process.platform !== 'linux' || process.getuid() === 0 || process.argv.length !== 3 ||
      (!probe && process.argv[2] !== '--approved-browser-login')) throw Error()
  const { loader } = pin(root)
  process.umask(0o077)
  const base = probe ? 'https://phone.example.ts.net:18545' : origin
  const done = Error()
  const check = (url, init) => {
    if (url === base + '/api/cli-auth/challenges' && init.method === 'POST' &&
        init.headers.get('origin') === base && init.redirect === 'error') throw done
    throw Error()
  }
  globalThis.fetch = boardFetch(base, probe ? check : globalThis.fetch)
  await import(pathToFileURL(loader).href)
  const { loginBoardCli } = await import(pathToFileURL(join(root, 'cli/src/client/board-auth.ts')).href)
  let company
  if (!probe) {
    const dir = statSync(data)
    if (!dir.isDirectory() || dir.uid !== process.getuid() || (dir.mode & 0o777) !== 0o700 ||
        process.env.HOME !== data || process.env.PAPERCLIP_NO_BROWSER ||
        readFileSync(join(data, 'profile'), 'utf8').trim() !== 'live ' + base) throw Error()
    company = readFileSync(join(data, 'ready'), 'utf8').trim()
    if (!/^[a-f0-9-]{36}$/.test(company)) throw Error()
    if (!process.env.PATH.split(delimiter).some(dir => {
      try { accessSync(join(dir, 'xdg-open'), constants.X_OK); return true } catch { return false }
    })) throw Error()
  }
  try {
    await loginBoardCli({ apiBase: base, publicBaseUrl: base, requestedAccess: 'board',
      requestedCompanyId: company, openBrowser: !probe, print: false })
    if (probe) throw Error()
    console.log('board login approved')
  } catch (error) {
    if (!probe || error !== done) throw Error()
    console.log('offline native board challenge origin OK')
  }
} catch {
  console.error('board login unavailable or not approved')
  process.exitCode = 1
}
