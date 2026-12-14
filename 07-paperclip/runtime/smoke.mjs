// No Serve, Cloudflare, real account or external network. Every run gets its own cluster.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync, execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { request } from 'node:http';
import { createServer } from 'node:https';
import { once } from 'node:events';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { startProxies } from '../service/proxy.mjs';
import { supervise } from '../service/supervisor.mjs';
import { boardFetch } from '../trial/board-origin.mjs';

const run = 'omnimuse-local-' + randomBytes(8).toString('hex');
const origin = 'https://phone.example.test:18545';
const password = randomBytes(32).toString('hex');
const cwd = import.meta.dirname;
const env = process.env;
Object.assign(env, {
  OMNIMUSE_LOCAL_TEST: '1', OMNIMUSE_PRIVATE_ORIGIN: origin, OMNIMUSE_WSL_USER: 'nobody',
  OMNIMUSE_HOME: join(env.LOCALAPPDATA, 'OmniMuse', run), OMNIMUSE_DATA: '/var/tmp/' + run,
  OMNIMUSE_OPERATOR_PASSWORD: password,
});
console.log(run);
const identity = { login: 'owner@example.test', allowedIps: ['100.64.0.2'] };
async function browser() {
  const bridge = (req, res, head) => {
    if (req.headers.host !== '127.0.0.1:' + fixture.address().port) return res.destroy();
    const headers = { ...req.headers, host: new URL(origin).host,
      'tailscale-user-login': identity.login, 'x-forwarded-for': identity.allowedIps[0], origin };
    const proxy = request({ host: '127.0.0.1', port: 18544, path: req.url, method: req.method, headers });
    proxy.on('error', () => res.destroy());
    proxy.on('response', r => {
      if (head) return res.destroy();
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    proxy.on('upgrade', (r, socket, data) => {
      res.write('HTTP/1.1 101 Switching Protocols\r\n');
      for (const [name, value] of Object.entries(r.headers)) res.write(name + ': ' + value + '\r\n');
      res.write('\r\n');
      res.write(data);
      socket.write(head);
      for (const s of [res, socket]) s.on('error', () => s.destroy());
      socket.pipe(res).pipe(socket);
    });
    req.pipe(proxy);
  };
  // One ephemeral self-signed identity, kept in the fixture's private pipe only.
  const pair = spawnSync('wsl.exe', ['-u', 'nobody', '-e', 'bash', '-o', 'pipefail', '-ec',
    'openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost -addext subjectAltName=IP:127.0.0.1 -keyout /dev/stdout | cat'],
  { stdio: ['ignore', 'pipe', 'ignore'] });
  assert.equal(pair.status, 0);
  const pem = pair.stdout;
  const fixture = createServer({ key: pem, cert: pem }, bridge).on('upgrade', bridge).listen(0, '127.0.0.1');
  pem.fill(0);
  await once(fixture, 'listening');
  try {
    const run = spawn('python', ['browser.py', String(fixture.address().port)], { cwd, stdio: 'inherit' });
    assert.equal((await once(run, 'close'))[0], 0, 'browser');
  } finally { fixture.close(); }
}
function get(path, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: 18544, path, agent: false,
      method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(30000), headers: {
        host: new URL(origin).host, 'tailscale-user-login': identity.login,
        'x-forwarded-for': identity.allowedIps[0], origin, ...headers,
      } }, async res => {
      try {
        const chunks = [];
        for await (const chunk of res) chunks.push(chunk);
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) });
      } catch (error) { reject(error); }
    });
    req.on('error', reject);
    req.end(body);
  });
}
async function challenge() {
  const board = 'https://phone.example.ts.net:18545';
  const url = board + '/api/cli-auth/challenges';
  // Translate only the local fixture's hostname. Drain the response without inspecting it.
  const send = (_, init) => new Promise((resolve, reject) => {
    const source = new Headers(init.headers).get('origin');
    const req = request({ host: '127.0.0.1', port: 18544, path: '/api/cli-auth/challenges',
      method: 'POST', agent: false, signal: AbortSignal.timeout(10000), headers: {
        host: new URL(origin).host, 'tailscale-user-login': identity.login,
        'x-forwarded-for': identity.allowedIps[0], 'content-type': 'application/json',
        ...(source ? { origin: source === board ? origin : source } : {})
      } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject);
    req.end(init.body);
  });
  const init = { method: 'POST', body: JSON.stringify({ command: 'auth login', requestedAccess: 'board' }) };
  const login = boardFetch(board, send);
  assert.equal(await send(url, init), 403);
  assert.equal(await login(url, { ...init, headers: { origin: 'https://other.example.test' } }), 403);
  assert.equal(await login(url + '?other', init), 403);
  assert.equal(await login(url, init), 201);
  console.log('board challenge missing/foreign/other=403 scoped=201 (no approval)');
}
async function edge() {
  try {
    const result = await promisify(execFile)('python', ['check-edge.py', '--local'], { cwd });
    console.log(result.stdout.trim());
  } catch (error) {
    console.error(error.stdout, error.stderr);
    throw new Error('edge check');
  }
}
const child = spawn(process.execPath, ['start.mjs'], { cwd, stdio: ['pipe', 'pipe', 'inherit'] });
const exit = once(child, 'close');
let proxies;
try {
  let ready = false;
  child.stdout.on('data', data => {
    if (data.toString().includes('OmniMuse ready')) ready = true;
  });
  for (let i = 0; i < 480 && !ready && child.exitCode === null; i++) await wait(250);
  assert(ready, 'runtime startup');
  proxies = await startProxies({ identity });
  await edge();
  await challenge();
  assert.equal((await get('/', { 'tailscale-user-login': 'other@example.test' })).status, 403);
  const index = await get('/');
  assert.equal(index.status, 200);
  const asset = index.body.toString().match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  assert(asset, 'missing UI');
  const original = await get(asset);
  assert.equal(original.status, 200);
  for (const [codec, decode] of [['gzip', gunzipSync], ['br', brotliDecompressSync]]) {
    const res = await get(asset, { 'accept-encoding': codec });
    assert.equal(res.headers['content-encoding'], codec);
    assert.equal(res.headers['cache-control'], 'private, max-age=300');
    assert(decode(res.body).equals(original.body) && res.body.length < original.body.length);
    console.log(codec, original.body.length, '->', res.body.length, 'bytes');
  }
  const login = await get('/api/auth/sign-in/email', { 'content-type': 'application/json' },
    JSON.stringify({ email: 'operator@example.test', password }));
  assert.equal(login.status, 200, 'operator sign-in');
  assert.equal(login.headers['cache-control'], 'no-store');
  const cookies = login.headers['set-cookie'];
  assert(cookies?.some(s => /; Secure/i.test(s) && /; HttpOnly/i.test(s)));
  const cookie = cookies.map(s => s.split(';')[0]).join('; ');
  const companies = await get('/api/companies', { cookie });
  assert.equal(companies.status, 200, 'operator company list');
  assert.equal(companies.headers['cache-control'], 'no-store');
  const list = JSON.parse(companies.body);
  assert(list.length === 1 && list[0].name === 'OmniMuse Trial');
  console.log('private operator, one company, no-store OK');
  if (process.argv.includes('--browser')) await browser();
} finally {
  await proxies?.close();
  child.stdin.end();
  assert.equal((await exit)[0], 0, 'runtime stop');
}
delete env.OMNIMUSE_OPERATOR_PASSWORD;
const backup = execFileSync(process.execPath, ['start.mjs', 'backup'], { cwd, encoding: 'utf8' });
assert(/^[a-f0-9]{64} /.test(backup));
console.log('cold backup', backup.slice(0, 64));
const service = await supervise({}, { pollMs: 500 });
try {
  for (let i = 0; i < 240 && !service.status().ready; i++) await wait(500);
  assert(service.status().ready && !service.status().restarts.runtime);
  await edge();
} finally {
  const status = await service.close();
  assert(!status.shutdownFailed && !status.logErrors && status.components.runtime === 'stopped');
}
console.log('restart and clean shutdown OK');
