import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { startProxies, PUBLIC_HOST, LOOPBACK } from './proxy.mjs';

const origin = 'https://phone.example.test:18545';
const identity = { login: 'owner@example.test', allowedIps: ['100.64.0.2'] };
const owner = { host: new URL(origin).host, 'tailscale-user-login': identity.login,
  'x-forwarded-for': identity.allowedIps[0] };
const base = '/api/muse/v1/';
const asset = Buffer.from('const script = "本機驗收";\n'.repeat(150_000));

function send(port, path, headers = {}, method = 'GET', body, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: LOOPBACK, port, path, method, headers, agent: false,
      signal: AbortSignal.timeout(timeout) }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => resolve({ code: res.statusCode, headers: res.headers, data: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    if (Array.isArray(body)) {
      for (const chunk of body) req.write(chunk);
      req.end();
    } else req.end(body);
  });
}

async function setup(t, handler, options = {}) {
  const output = join(import.meta.dirname, '.test-output');
  mkdirSync(output, { recursive: true });
  const home = mkdtempSync(join(output, 'http-'));
  const upstream = http.createServer(handler);
  upstream.listen(0, LOOPBACK);
  await once(upstream, 'listening');
  t.after(() => { upstream.close(); upstream.closeAllConnections(); });
  const proxy = await startProxies({
    home, privateOrigin: origin, identity, upstreamPort: upstream.address().port,
    publicPort: 0, privatePort: 0, ...options,
  });
  t.after(proxy.close);
  assert.equal(readFileSync(join(home, 'traffic.jsonl'), 'utf8'), '');
  assert.equal(proxy.publicServer.address().address, LOOPBACK);
  assert.equal(proxy.privateServer.address().address, LOOPBACK);
  const publicPort = proxy.publicServer.address().port;
  const privatePort = proxy.privateServer.address().port;
  return { proxy, upstream, home, publicPort, privatePort,
    publicCall: (path, method, body, headers) => send(publicPort, path, { host: PUBLIC_HOST, ...headers }, method, body),
    board: (path, headers, method, body) => send(privatePort, path, { ...owner, ...headers }, method, body),
  };
}

test('v9 exact method/path and query policy, sanitized headers, anonymous traffic', async t => {
  const seen = [];
  const { publicCall, home, proxy } = await setup(t, async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    seen.push({ headers: req.headers, url: req.url, body });
    const status = { signal: 410, queries: 401, commands: 202, 'oauth/token': 400 }[req.url.slice(base.length)];
    res.writeHead(status ?? 200, { 'cache-control': 'public', 'set-cookie': 'marker=yes',
      'content-type': 'application/json', 'retry-after': '1', 'x-internal': 'marker' });
    res.end('{}');
  });
  for (const [path, method, headers] of [
    ['/', 'GET'], ['/api/health', 'GET'], ['/api/auth/get-session', 'GET'],
    [base + 'pair', 'POST'], [base + 'refresh', 'POST'], [base + 'cleanup', 'POST'],
    [base + 'detector-cleanup', 'POST'], [base + 'assets/8/client.py', 'GET'],
    [base + 'assets/9/client.py?x', 'GET'], [base + 'oauth/metadata?', 'GET'],
    [base + 'oauth/token', 'GET'], [base + 'signal', 'HEAD'], [base + 'signal', 'POST'],
    [base + 'signal/', 'GET'], [base + 'commands', 'OPTIONS'],
    [base + 'signal', 'GET', { host: 'wrong.example' }],
  ]) {
    const result = await publicCall(path, method, null, headers);
    assert.equal(result.code, 404, path);
    assert.equal(result.headers['cache-control'], 'no-store');
  }
  assert.equal(seen.length, 0);
  for (const route of ['assets/9/client.py', 'assets/9/manifest.json', 'assets/9/detector.sh',
    'assets/9/instructions.md', 'oauth/metadata', 'oauth/authorize?example', 'signal',
    'oauth/register', 'oauth/token', 'oauth/revoke', 'commands', 'queries']) {
    const method = ['oauth/register', 'oauth/token', 'oauth/revoke', 'commands', 'queries'].includes(route) ? 'POST' : 'GET';
    const result = await publicCall(base + route, method, method === 'POST' ? 'marker' : undefined, {
      cookie: 'name=marker', 'x-paperclip-muse-binding': 'marker', authorization: 'marker',
      'x-forwarded-for': 'marker', 'user-agent': 'Python-urllib/3.11',
    });
    assert.equal(result.code, { signal: 410, queries: 401, commands: 202, 'oauth/token': 400 }[route] ?? 200);
    assert.equal(result.headers['cache-control'], 'no-store');
    assert.equal(result.headers['referrer-policy'], 'no-referrer');
    assert.equal(result.headers['retry-after'], '1');
    assert.equal(result.headers['set-cookie'], undefined);
    assert.equal(result.headers['x-internal'], undefined);
    const record = seen.at(-1);
    assert.equal(record.headers.host, PUBLIC_HOST);
    assert.equal(record.headers.cookie, undefined);
    assert.equal(record.headers['x-forwarded-for'], undefined);
    assert.equal(record.headers.authorization, 'marker');
    assert.equal(record.headers['x-paperclip-muse-binding'], 'marker');
    assert.equal(record.body, method === 'POST' ? 'marker' : '');
  }
  const raw = readFileSync(join(home, 'traffic.jsonl'), 'utf8');
  assert.equal(proxy.logErrors, 0);
  assert.equal(raw.includes('marker'), false);
  const entries = raw.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(entries.map(({ at, ...event }) => {
    assert(Number.isSafeInteger(at) && at <= Date.now());
    return event;
  }), [{ route: 'signal', status: 410 }, { route: 'oauth/token', status: 400 },
    { route: 'commands', status: 202 }, { route: 'queries', status: 401 }]);
});

test('OAuth 303 only for matching callback and issuer, size limits and explicit cleanup', async t => {
  let calls = 0;
  const redirect = 'https://receiver.example.test/callback';
  const location = redirect + '?iss=https://' + PUBLIC_HOST + base + 'oauth&code=example';
  const { publicCall } = await setup(t, (req, res) => {
    calls++;
    req.resume();
    if (req.url.includes('oauth/')) res.writeHead(303, { location });
    res.end();
  }, { allowCleanup: true });
  assert.equal((await publicCall(base + 'oauth/authorize?redirect_uri=' + encodeURIComponent(redirect))).headers.location, location);
  assert.equal((await publicCall(base + 'oauth/authorize?redirect_uri=https://else.example.test')).code, 502);
  assert.equal((await publicCall(base + 'oauth/metadata')).code, 502);
  assert.equal((await publicCall(base + 'cleanup', 'POST')).code, 200);
  assert.equal((await publicCall(base + 'detector-cleanup', 'POST')).code, 200);
  assert.equal((await publicCall(base + 'commands', 'POST', [Buffer.alloc(262144), 'a'])).code, 413);
  assert.equal((await publicCall(base + 'oauth/register', 'POST', Buffer.alloc(16385))).code, 413);
  assert.equal(calls, 5);
});

test('operator entry requires owner identity and stays private without forwarding', async t => {
  let calls = 0;
  const { board, publicCall, privatePort } = await setup(t, (_req, res) => {
    calls++;
    res.end();
  });
  assert.equal((await publicCall('/operator')).code, 404);
  assert.equal((await send(privatePort, '/operator')).code, 403);
  const result = await board('/operator');
  assert.equal(result.code, 200);
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.match(result.headers['content-type'], /^text\/html/);
  assert.equal(calls, 0);
});

test('private identity, same origin, gzip/br and private-only asset cache', async t => {
  let forwarded;
  const { board, privatePort } = await setup(t, (req, res) => {
    forwarded = req.headers;
    req.resume();
    res.writeHead(200, { 'content-type': 'text/javascript', 'content-length': asset.length,
      'cache-control': 'public', 'vary': 'Origin', etag: '"file"' });
    res.end(asset);
  });
  assert.equal((await send(privatePort, '/')).code, 403);
  for (const headers of [{ host: PUBLIC_HOST }, { 'tailscale-user-login': 'another' },
    { 'x-forwarded-for': '100.64.0.3' }, { 'x-forwarded-for': '100.64.0.2, 100.64.0.3' },
    { origin: 'https://else.example.test' }]) {
    assert.equal((await board('/', headers)).code, 403);
  }
  assert.equal((await board('/api/do', {}, 'POST')).code, 403);
  assert.equal(forwarded, undefined);
  for (const [encoding, expected, decompress] of [
    ['gzip', 'gzip', gunzipSync], ['gzip, br', 'br', brotliDecompressSync],
    ['gzip;q=0.7, br;q=0', 'gzip', gunzipSync],
  ]) {
    const { data, headers } = await board('/assets/app.js?v=3', { 'accept-encoding': encoding });
    assert.equal(headers['content-encoding'], expected);
    assert.equal(headers['cache-control'], 'private, max-age=300');
    assert.equal(headers['content-length'], undefined);
    assert.equal(headers.vary, 'Origin, Accept-Encoding');
    assert(data.length < asset.length / 10);
    assert(decompress(data).equals(asset));
    t.diagnostic(expected + ' bytes ' + asset.length + ' -> ' + data.length);
  }
  const result = await board('/api/do', { origin, 'accept-encoding': 'br;q=0, gzip;q=0', cookie: 'user=sample' }, 'POST', 'sample');
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.equal(result.headers['content-encoding'], undefined);
  assert(result.data.equals(asset));
  assert.equal(forwarded.cookie, 'user=sample');
  assert.equal(forwarded['x-forwarded-proto'], 'https');
  assert.equal(forwarded['tailscale-user-login'], undefined);
  for (const path of ['/', '/assets/../api/status', '/assets/%2e%2e/api/status']) {
    assert.equal((await board(path, {}, 'HEAD')).headers['cache-control'], 'no-store');
  }
});

test('SSE arrives before upstream end, close cancels active stream and releases both ports', { timeout: 5000 }, async t => {
  let finish;
  const { proxy, privatePort } = await setup(t, (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: first\n\n');
    finish = once(res, 'close');
  });
  const request = http.get({ hostname: LOOPBACK, port: privatePort, path: '/api/events',
    headers: { ...owner, 'accept-encoding': 'gzip, br' } });
  const [response] = await once(request, 'response');
  assert.equal(response.headers['content-encoding'], undefined);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal((await once(response, 'data'))[0].toString(), 'data: first\n\n');
  await proxy.close();
  await finish;
  assert(!proxy.privateServer.listening && !proxy.publicServer.listening);
});

test('private WebSocket handshake and bidirectional stream', { timeout: 5000 }, async t => {
  const { upstream, privatePort } = await setup(t, (_req, res) => res.end());
  upstream.on('upgrade', (req, socket) => {
    assert.equal(req.headers.origin, origin);
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.pipe(socket);
  });
  const request = http.get({ hostname: LOOPBACK, port: privatePort, path: '/api/live',
    headers: { ...owner, origin, connection: 'Upgrade', upgrade: 'websocket' } });
  const [, socket] = await once(request, 'upgrade');
  t.after(() => socket.destroy());
  socket.write('frame');
  assert.equal((await once(socket, 'data'))[0].toString(), 'frame');
});

test('HTTP failures return 502 and failed bind rolls back first listener', async t => {
  const { publicCall, upstream, privatePort, proxy, home } = await setup(t, (_req, res) => res.destroy());
  assert.equal((await publicCall(base + 'signal')).code, 502);
  await proxy.close();
  await assert.rejects(startProxies({ home, privateOrigin: origin, privatePort, publicPort: upstream.address().port }),
    { code: 'EADDRINUSE' });
  const fresh = await startProxies({ home, privateOrigin: origin, privatePort, publicPort: 0 });
  await fresh.close();
});

if (process.env.OMNIMUSE_TEST_SLOW === '1') {
  test('slow origin remains available beyond sixty seconds', { timeout: 80_000 }, async t => {
    const { privatePort } = await setup(t, (_req, res) => setTimeout(() => res.end('ok'), 61_000));
    const start = Date.now();
    const result = await send(privatePort, '/api/delay', owner, 'GET', undefined, 75_000);
    const elapsed = Date.now() - start;
    assert(elapsed >= 60_000);
    assert.equal(result.code, 200);
    assert.equal(result.headers['cache-control'], 'no-store');
    assert.equal(result.data.toString(), 'ok');
    t.diagnostic('slow HTTP ' + elapsed + ' ms 200 no-store');
  });
}

if (process.env.OMNIMUSE_TEST_PYTHON) {
  test('Python urllib default UA over loopback', async t => {
    const { publicPort } = await setup(t, (_req, res) => res.end('{}'));
    const script = [
      'import sys, urllib.request as u',
      'r=u.Request("http://127.0.0.1:"+sys.argv[1]+"/api/muse/v1/oauth/metadata",headers={"Host":sys.argv[2]})',
      'opener=u.build_opener(u.ProxyHandler({}))',
      'with opener.open(r,timeout=4) as s: print(s.status,s.getheader("Cache-Control"),r.get_header("User-agent"))',
    ].join('\n');
    const result = await promisify(execFile)(process.env.OMNIMUSE_TEST_PYTHON, ['-I', '-B', '-c', script,
      String(publicPort), PUBLIC_HOST], { windowsHide: true });
    t.diagnostic(result.stdout.trim());
    assert.match(result.stdout, /^200 no-store Python-urllib\//);
  });
}
