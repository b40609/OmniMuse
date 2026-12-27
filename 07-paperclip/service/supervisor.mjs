import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import http from 'node:http';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { checkOrigin, startProxies, LOOPBACK, PORTS } from './proxy.mjs';
import { launch, openServe, openTunnel, validateTunnel } from './network.mjs';

const runtimePath = fileURLToPath(new URL('../runtime/start.mjs', import.meta.url));

async function pause(ms, signal) {
  try { await delay(ms, null, { signal }); }
  catch (error) { if (error.name !== 'AbortError') throw error; }
}

export function probe(port, path, host, signal) {
  return new Promise(resolve => {
    const req = http.get({ hostname: LOOPBACK, port, path, headers: { host }, agent: false,
      signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]) }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        data += chunk;
        if (data.length > 256 * 1024) res.destroy();
      });
      res.on('end', () => {
        if (res.statusCode !== 200) return resolve(false);
        if (path === '/ready') return resolve(true);
        try { resolve(JSON.parse(data).status === 'ok'); }
        catch { resolve(false); }
      });
      res.on('close', () => resolve(false));
      res.on('error', () => resolve(false));
    });
    req.on('error', () => resolve(false));
  });
}

// Never mistake an existing listener for our child.
async function requireFree(port, upstream = false) {
  // Windows can retain the WSL forwarding port after its listener has gone away.
  if (upstream && process.platform === 'win32') {
    return new Promise((resolve, reject) => {
      const socket = net.connect(port, LOOPBACK);
      socket.setTimeout(4000, () => socket.destroy(new Error('Upstream check timed out')));
      socket.once('connect', () => {
        socket.destroy();
        reject(Object.assign(new Error('Upstream already running'), { code: 'EADDRINUSE' }));
      });
      socket.once('error', error => error.code === 'ECONNREFUSED' ? resolve() : reject(error));
    });
  }
  const server = net.createServer(socket => socket.destroy());
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, LOOPBACK, () => server.close(resolve));
  });
}

export async function supervise({
  home = process.env.OMNIMUSE_HOME, privateOrigin = process.env.OMNIMUSE_PRIVATE_ORIGIN,
  serve = false, tunnel = false, allowCleanup = false, nativeOnly = false, tunnelFile = process.env.OMNIMUSE_TUNNEL_FILE,
} = {}, {
  ports = PORTS, runtime = runtimePath, startServe = openServe, startTunnel = openTunnel,
  pollMs = 5000, startupMs = 120_000, retryMs = 1000, missLimit = 3,
} = {}) {
  const authority = checkOrigin(privateOrigin);
  if (tunnel) validateTunnel(tunnelFile);
  if (serve && !authority.endsWith('.ts.net:18545')) throw new Error('Invalid Serve host');
  if ((serve || tunnel) && process.env.OMNIMUSE_LOCAL_TEST === '1') throw new Error('Local test only');
  if (!nativeOnly) await requireFree(ports.upstream, true);
  if (tunnel) await requireFree(ports.metrics);
  const stop = new AbortController();
  const signal = stop.signal;
  const state = { runtime: nativeOnly ? 'off' : 'starting', serve: serve ? 'waiting' : 'off', tunnel: tunnel ? 'waiting' : 'off' };
  const restarts = { runtime: 0, serve: 0, tunnel: 0 };
  const startFailures = { runtime: 0, serve: 0, tunnel: 0 };
  const errors = { runtime: 0, serve: 0, tunnel: 0 };
  const transientMisses = { runtime: 0, serve: 0, tunnel: 0 };
  let serveSession, runtimeChild, closePromise, shutdownFailed = false;
  const runtimeReady = () => !signal.aborted && (nativeOnly || (state.runtime === 'ready' && runtimeChild?.running));
  const proxies = await startProxies({
    home, privateOrigin, allowCleanup, nativeOnly, ready: runtimeReady,
    identity: () => state.serve === 'ready' && serveSession?.identity(),
    privatePort: ports.private, publicPort: ports.public, upstreamPort: ports.upstream,
  });

  let recovery, serveAlert;
  function idle() {
    const dir = process.env.OMNIMUSE_ORCHESTRATOR_DIR || join(home, 'orchestrator');
    try {
      const { tasks } = JSON.parse(readFileSync(join(dir, 'ledger.json'), 'utf8'));
      return Array.isArray(tasks) && tasks.every(t =>
        ['done', 'blocked', 'cancelled', 'failed', 'timed_out', 'stopped'].includes(t.status));
    } catch { return false; }
  }

  async function create(name) {
    if (name === 'serve') {
      serveSession = await startServe(authority, { signal, recovery });
      return serveSession;
    }
    const core = name === 'runtime';
    const port = core ? ports.upstream : ports.metrics;
    await requireFree(port, core);
    if (signal.aborted) return null;
    const child = core
      ? launch(process.execPath, [runtime], {
        stdio: ['pipe', 'pipe', 'ignore'],
        env: { ...process.env, OMNIMUSE_HOME: home, OMNIMUSE_PRIVATE_ORIGIN: privateOrigin },
      })
      : startTunnel(tunnelFile);
    if (core) runtimeChild = child;
    return {
      child, close: () => child.close(),
      check: current => (!core || child.announced) &&
        probe(port, core ? '/api/health' : '/ready', core ? authority : LOOPBACK, current),
    };
  }

  // While tailscaled is unavailable, access stays closed. Never write a saved snapshot back over user changes.
  async function verifyRestoration(session) {
    state.serve = 'restore-failed';
    let previous;
    while (!signal.aborted && session.restored) {
      await pause(pollMs, signal);
      if (signal.aborted) break;
      try {
        if (!nativeOnly || !session.recoveryTarget) {
          if (await session.restored()) return true;
          serveAlert = 'serve-manual-review';
          continue;
        }
        const target = await session.recoveryTarget();
        serveAlert = target ? 'serve-waiting-idle' : 'serve-conflict';
        if (target && isDeepStrictEqual(previous, target) && idle()) {
          recovery = { ...target, idle, attempted: false };
          return true;
        }
        previous = target;
      } catch { errors.serve++; previous = undefined; serveAlert = 'serve-unavailable'; }
    }
    // A changed unrelated route does not mean our foreground child failed to stop.
    try { return !!(await session.recoveryTarget?.()); }
    catch { return false; }
  }

  // Keep independently healthy edges up while the origin recovers. Proxies return 503 until ready.
  async function watch(name) {
    let attempts = 0;
    while (!signal.aborted && name !== 'runtime' && !runtimeReady()) await pause(Math.min(500, pollMs), signal);
    while (!signal.aborted) {
      let session;
      try {
        state[name] = 'starting';
        session = await create(name);
        if (!session) break;
        const { child } = session;
        const lifetime = AbortSignal.any([signal, child.signal]);
        const deadline = Date.now() + startupMs;
        let healthy = false, misses = 0, consecutive = 0;
        while (!lifetime.aborted) {
          const ok = await session.check(lifetime);
          if (lifetime.aborted) break;
          if (!ok) consecutive = 0;
          if (!ok && name === 'serve' && healthy && session.waitingForNetwork) {
            // Access stays closed. Restarting the listener cannot restore connectivity.
            state.serve = 'waiting-network';
            misses = 0;
            await pause(pollMs, lifetime);
            continue;
          }
          if (ok) {
            if (name === 'serve') {
              serveAlert = undefined;
              // Seven consecutive probes span 30 seconds at the default 5s interval.
              if (recovery && ++consecutive >= 7) recovery = undefined;
            }
            state[name] = 'ready';
            healthy = true;
            misses = attempts = 0;
          } else {
            state[name] = healthy ? 'unhealthy' : 'starting';
            if (healthy) {
              transientMisses[name]++;
              if (++misses >= missLimit) break;
            } else if (Date.now() >= deadline) break;
          }
          await pause(ok ? pollMs : Math.min(pollMs, 1000), lifetime);
        }
      } catch {
        // Configuration, identity and subprocess diagnostics can contain private data.
        errors[name]++;
        if (name === 'serve' && recovery && !recovery.attempted) {
          // Preflight failed. Re-sample using the closed session and its original owner.
          if (!await verifyRestoration(serveSession)) { shutdownFailed = true; return; }
        }
      } finally {
        state[name] = signal.aborted ? 'stopping' : 'retrying';
        if (session) {
          try {
            const outcome = await session.close();
            if (signal.aborted && name === 'runtime' && outcome?.code !== 0) {
              errors[name]++;
              shutdownFailed = true;
            }
          } catch {
            errors[name]++;
            if (name === 'serve') {
              if ((!recovery || signal.aborted) && !await verifyRestoration(session)) {
                shutdownFailed = true;
                return;
              }
            } else shutdownFailed = true;
          }
        }
      }
      if (signal.aborted) break;
      if (name === 'serve' && recovery?.attempted) {
        state.serve = serveAlert = 'serve-recovery-failed';
        return;
      }
      if (session) restarts[name]++;
      else startFailures[name]++;
      await pause(Math.min(retryMs * 2 ** Math.min(attempts++, 5), 30_000), signal);
    }
    state[name] = 'stopped';
  }

  const jobs = nativeOnly ? [] : [watch('runtime')];
  if (serve) jobs.push(watch('serve'));
  if (tunnel) jobs.push(watch('tunnel'));
  function status() {
    return {
      running: !signal.aborted, ready: Boolean(runtimeReady() && !proxies.logErrors &&
        (!serve || state.serve === 'ready') && (!tunnel || state.tunnel === 'ready')),
      pid: process.pid, components: { ...state }, restarts: { ...restarts }, errors: { ...errors },
      startFailures: { ...startFailures }, transientMisses: { ...transientMisses },
      ...(serveAlert && { serveAlert }),
      shutdownFailed, logErrors: proxies.logErrors,
      mode: { serve, tunnel, allowCleanup, ...(nativeOnly ? { nativeOnly: true } : {}) },
    };
  }
  async function shutdown() {
    stop.abort();
    await Promise.all([proxies.close(), ...jobs]);
    return status();
  }
  return { status, close: () => closePromise ??= shutdown() };
}
