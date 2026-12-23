import http from 'node:http';
import { sideChatOptions } from '../../08-orchestrator/native/side-chats.mjs';
import { entry } from '../runtime/entry.mjs';
import { createOrchestratorHandler } from '../../08-orchestrator/http.mjs';
import { appendFileSync, existsSync, lstatSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { pipeline } from 'node:stream';
import { constants, createBrotliCompress, createGzip } from 'node:zlib';

export const PUBLIC_HOST = 'muse.omnikit.dpdns.org';
export const LOOPBACK = '127.0.0.1';
export const PORTS = Object.freeze({ upstream: 18543, private: 18544, serve: 18545, public: 18546, metrics: 18547 });
const TIMEOUT = 90_000;
const BASE = '/api/muse/v1/';
// 89c6e38a packages/shared/src/muse-protocol.ts:40-55, live-lab.ts:299-316
const routes = new Set([
  'GET assets/9/manifest.json', 'GET assets/9/client.py', 'GET assets/9/detector.sh',
  'GET assets/9/instructions.md', 'GET oauth/metadata', 'GET oauth/authorize', 'GET signal',
  'POST oauth/register', 'POST oauth/token', 'POST oauth/revoke', 'POST queries', 'POST commands',
]);
const cleanup = new Set(['POST cleanup', 'POST detector-cleanup']);
const recorded = new Set(['signal', 'queries', 'commands', 'oauth/token']);
const requestFields = ['authorization', 'x-paperclip-muse-binding', 'content-type', 'accept'];
const privateFields = [...requestFields, 'cookie', 'content-length', 'accept-language', 'origin',
  'referer', 'user-agent', 'sec-fetch-site', 'if-none-match', 'if-modified-since', 'range', 'if-range'];
const responseFields = ['content-type', 'content-length', 'retry-after', 'www-authenticate'];
const noStore = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' };

export function checkOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin !== value || url.port !== String(PORTS.serve)) {
    throw new Error('Invalid OMNIMUSE_PRIVATE_ORIGIN');
  }
  return url.host;
}

function pick(source, names) {
  const result = {};
  for (const key of names) if (typeof source[key] === 'string') result[key] = source[key];
  return result;
}

function deny(res, status) {
  if (res.headersSent || res.destroyed) return res.destroy();
  res.writeHead(status, noStore).end();
}

function validRedirect(location, path) {
  try {
    const dest = new URL(location);
    const target = new URL(new URL(path, 'https://' + PUBLIC_HOST).searchParams.get('redirect_uri'));
    return dest.protocol === 'https:' && !dest.username && !dest.password && !dest.hash &&
      dest.origin === target.origin && dest.pathname === target.pathname &&
      dest.searchParams.get('iss') === 'https://' + PUBLIC_HOST + BASE + 'oauth' &&
      Boolean(dest.searchParams.get('code'));
  } catch {
    return false;
  }
}

function encoding(header = '') {
  const weights = new Map();
  for (const part of header.toLowerCase().split(',')) {
    const [name, q] = part.trim().split(/\s*;\s*q\s*=\s*/);
    weights.set(name, q === undefined ? 1 : Number(q));
  }
  const score = name => weights.get(name) ?? weights.get('*') ?? 0;
  if (score('br') > 0 && score('br') >= score('gzip')) return 'br';
  return score('gzip') > 0 ? 'gzip' : null;
}

function privateResponse(req, upstream) {
  const headers = { ...upstream.headers };
  for (const key of ['connection', 'keep-alive', 'transfer-encoding', 'trailer', 'upgrade',
    'proxy-authenticate', 'proxy-authorization', 'te', 'expires', 'surrogate-control',
    'cdn-cache-control', ...(headers.connection || '').toLowerCase().split(/,\s*/)]) {
    delete headers[key];
  }
  const path = req.url.split('?')[0];
  const asset = /^\/assets\/[a-zA-Z0-9_./-]+$/.test(path) && !path.split('/').includes('..') &&
    ['GET', 'HEAD'].includes(req.method) && [200, 206, 304].includes(upstream.statusCode) &&
    !headers['set-cookie'];
  headers['cache-control'] = asset ? 'private, max-age=300' : 'no-store';
  const type = headers['content-type'] || '';
  if (headers['content-encoding'] || headers['content-range'] || [204, 304].includes(upstream.statusCode) ||
      /^text\/event-stream/i.test(type) || !/^(?:text\/|application\/(?:json|javascript|[\w.-]+\+json|xml)|image\/svg\+xml)/i.test(type)) {
    return { headers };
  }
  if (headers.vary !== '*' && !/\baccept-encoding\b/i.test(headers.vary)) {
    headers.vary = [headers.vary, 'Accept-Encoding'].filter(Boolean).join(', ');
  }
  const codec = encoding(req.headers['accept-encoding']);
  if (!codec) return { headers };
  delete headers['content-length'];
  delete headers['accept-ranges'];
  if (headers.etag?.startsWith('"')) headers.etag = 'W/' + headers.etag;
  headers['content-encoding'] = codec;
  if (req.method === 'HEAD') return { headers };
  const compressor = codec === 'br'
    ? createBrotliCompress({ params: { [constants.BROTLI_PARAM_QUALITY]: 4 },
        flush: asset ? constants.BROTLI_OPERATION_PROCESS : constants.BROTLI_OPERATION_FLUSH })
    : createGzip({ level: 5, flush: asset ? constants.Z_NO_FLUSH : constants.Z_SYNC_FLUSH });
  return { headers, compressor };
}

function forward(req, res, options, route, body) {
  const upstream = http.request(options, result => {
    const status = result.statusCode;
    let headers, compressor;
    if (route) {
      headers = { ...pick(result.headers, responseFields), ...noStore };
      if (status >= 300 && status < 400) {
        if (status !== 303 || route !== 'oauth/authorize' || !validRedirect(result.headers.location, req.url)) {
          result.destroy();
          return deny(res, 502);
        }
        headers.location = result.headers.location;
      }
    } else {
      ({ headers, compressor } = privateResponse(req, result));
    }
    res.writeHead(status, headers);
    res.flushHeaders();
    pipeline(result, ...(compressor ? [compressor] : []), res, err => {
      if (err) upstream.destroy();
    });
  });
  upstream.on('timeout', () => upstream.destroy());
  upstream.on('error', () => deny(res, 502));
  req.on('error', () => upstream.destroy());
  res.on('close', () => upstream.destroy());
  if (route) upstream.end(body);
  else req.pipe(upstream);
}

function upgrade(req, socket, head, options) {
  Object.assign(options.headers, pick(req.headers, ['sec-websocket-key', 'sec-websocket-version',
    'sec-websocket-protocol', 'sec-websocket-extensions']), { connection: 'Upgrade', upgrade: 'websocket' });
  const upstream = http.request(options);
  socket.on('error', () => socket.destroy());
  socket.on('close', () => upstream.destroy());
  upstream.on('error', () => socket.destroy());
  upstream.on('timeout', () => upstream.destroy());
  upstream.on('response', res => { res.destroy(); socket.destroy(); });
  upstream.on('upgrade', (res, peer, extra) => {
    if (socket.destroyed || res.statusCode !== 101) return peer.destroy();
    peer.setTimeout(0);
    peer.on('error', () => peer.destroy());
    peer.on('close', () => socket.destroy());
    socket.on('close', () => peer.destroy());
    socket.write('HTTP/1.1 101 Switching Protocols\r\n');
    for (let i = 0; i < res.rawHeaders.length; i += 2) {
      socket.write(res.rawHeaders[i] + ': ' + res.rawHeaders[i + 1] + '\r\n');
    }
    socket.write('\r\n');
    if (head.length) peer.write(head);
    if (extra.length) socket.write(extra);
    socket.pipe(peer).pipe(socket);
  });
  upstream.end();
}

export async function startProxies({
  home = process.env.OMNIMUSE_HOME, privateOrigin = process.env.OMNIMUSE_PRIVATE_ORIGIN,
  identity = null, allowCleanup = false, nativeOnly = false, ready = () => true, orchestrator = null,
  upstreamPort = PORTS.upstream, publicPort = PORTS.public, privatePort = PORTS.private,
} = {}) {
  const authority = checkOrigin(privateOrigin);
  if (!isAbsolute(home)) throw new Error('Absolute OMNIMUSE_HOME required');
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const defaultOmniKeepDb = process.env.OMNIMUSE_OMNIKEEP_DB
    || (existsSync(join(homedir(), 'Desktop', 'OmniKeep', 'omnikeep.db'))
      ? join(homedir(), 'Desktop', 'OmniKeep', 'omnikeep.db')
      : null);
  const orchestratorHandler = orchestrator || createOrchestratorHandler({
    dataDir: process.env.OMNIMUSE_ORCHESTRATOR_DIR || join(home, 'orchestrator'),
    doorbellEnvFile: process.env.OMNIMUSE_DOORBELL_ENV || join(home, 'doorbell.env'),
    enableDefaultSourceReaders: true,
    ...sideChatOptions(),
    omnikeepDbPath: defaultOmniKeepDb,
  });
  const log = join(home, 'traffic.jsonl');
  const existing = lstatSync(log, { throwIfNoEntry: false });
  if (existing && !existing.isFile()) throw new Error('Invalid traffic file');
  // The trial reader can attach before the first poll. Never truncate earlier observations.
  appendFileSync(log, '', { mode: 0o600 });
  let logErrors = 0;
  const target = (req, headers) => ({
    host: LOOPBACK, port: upstreamPort, method: req.method, path: req.url, headers, timeout: TIMEOUT,
  });
  async function machine(req, res) {
    const path = req.url.split('?')[0];
    const route = path.slice(BASE.length);
    const key = req.method + ' ' + route;
    if (req.headers.host !== PUBLIC_HOST || !path.startsWith(BASE) || req.url.includes('#') ||
        (!routes.has(key) && !(allowCleanup && cleanup.has(key))) ||
        (req.url.includes('?') && route !== 'oauth/authorize')) return deny(res, 404);
    if (recorded.has(route)) res.once('finish', () => {
      const event = { at: Date.now(), route, status: res.statusCode };
      try {
        appendFileSync(log, JSON.stringify(event) + '\n', { mode: 0o600 });
      } catch {
        logErrors++;
      }
    });
    if (!ready()) return deny(res, 503);
    const limit = route.startsWith('oauth/') ? 16_384 : 262_144;
    const chunks = [];
    let size = 0;
    if (+req.headers['content-length'] > limit) return deny(res, 413);
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > limit) { req.resume(); return deny(res, 413); }
      chunks.push(chunk);
    }
    if (req.method === 'GET' && size) return deny(res, 400);
    const headers = { host: PUBLIC_HOST, ...pick(req.headers, requestFields) };
    if (req.method === 'POST') headers['content-length'] = String(size);
    if (!ready()) return deny(res, 503);
    forward(req, res, target(req, headers), route, Buffer.concat(chunks));
  }
  function authorized(req, ws = false) {
    const id = typeof identity === 'function' ? identity() : identity;
    const h = req.headers;
    return id?.login && h.host === authority && h['tailscale-user-login'] === id.login &&
      id.allowedIps.includes(h['x-forwarded-for']) && req.url.startsWith('/') && !req.url.startsWith('//') &&
      (h.origin === privateOrigin || (!ws && !h.origin && ['GET', 'HEAD'].includes(req.method)));
  }
  const board = req => target(req, {
    host: authority, 'x-forwarded-proto': 'https', 'x-forwarded-host': authority,
    ...pick(req.headers, privateFields),
  });
  const privateServer = http.createServer((req, res) => {
    if (!authorized(req)) return deny(res, 403);
    const reqPath = req.url.split('?')[0];
    if (reqPath === '/operator/orchestrator' || reqPath.startsWith('/operator/api/')) {
      Promise.resolve(orchestratorHandler(req, res)).catch(() => deny(res, 500));
      return;
    }
    if (nativeOnly) {
      if (req.method === 'GET' && (reqPath === '/' || reqPath === '/operator')) {
        res.writeHead(302, {
          location: '/operator/orchestrator',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer',
        });
        res.end();
        return;
      }
      return deny(res, 404);
    }
    if (!ready()) return deny(res, 503);
    if (req.method === 'GET' && req.url === '/operator') return entry(res);
    forward(req, res, board(req));
  });
  privateServer.on('upgrade', (req, socket, head) => {
    if (nativeOnly || !ready() || !authorized(req, true) || req.headers.upgrade?.toLowerCase() !== 'websocket') return socket.destroy();
    const check = setInterval(() => {
      if (!ready() || !authorized(req, true)) socket.destroy();
    }, 5000);
    socket.once('close', () => clearInterval(check));
    upgrade(req, socket, head, board(req));
  });
  const publicServer = http.createServer((req, res) => {
    const reqPath = req.url.split('?')[0];
    if (req.headers.host === PUBLIC_HOST && reqPath.startsWith('/api/omnimuse/v1/') && orchestratorHandler?.native) {
      Promise.resolve(orchestratorHandler.native.handlePublicRequest(req, res)).catch(() => deny(res, 502));
      return;
    }
    if (req.headers.host === PUBLIC_HOST && (reqPath === '/app' || reqPath.startsWith('/api/member/v1/')) && orchestratorHandler?.member) {
      Promise.resolve(orchestratorHandler.member.handlePublicMemberRequest(req, res)).catch(() => deny(res, 502));
      return;
    }
    if (nativeOnly) {
      if (req.headers.host === PUBLIC_HOST && (reqPath === '/api/muse/v1/signal' || reqPath === '/api/muse/v1/oauth/token')) {
        // Retire legacy Paperclip channel: return 410 Gone so any dormant legacy detector disables itself cleanly.
        res.writeHead(410, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ error: 'legacy_paperclip_retired' }));
        return;
      }
      return deny(res, 404);
    }
    machine(req, res).catch(() => deny(res, 502));
  });
  publicServer.on('upgrade', (_req, socket) => socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n'));
  const sockets = new Set();
  async function close() {
    orchestratorHandler?.stopTimers?.();
    const closed = [publicServer, privateServer].filter(s => s.listening)
      .map(s => new Promise(resolve => s.close(resolve)));
    for (const socket of sockets) socket.destroy();
    await Promise.all(closed);
  }
  try {
    for (const [server, port] of [[privateServer, privatePort], [publicServer, publicPort]]) {
      server.on('connection', socket => {
        sockets.add(socket);
        socket.once('close', () => sockets.delete(socket));
      });
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, LOOPBACK, resolve);
      });
    }
  } catch (error) {
    await close();
    throw error;
  }
  return { publicServer, privateServer, close, get logErrors() { return logErrors; } };
}
