import net from 'node:net';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isAbsolute, join } from 'node:path';
import { mkdirSync, realpathSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { checkOrigin, LOOPBACK, PORTS } from './proxy.mjs';
import { validateTunnel } from './network.mjs';
import { probe, supervise } from './supervisor.mjs';

function channel(home) {
  if (process.platform !== 'win32') return join(home, 'supervisor.sock');
  const id = createHash('sha256').update(home.toLowerCase()).digest('hex').slice(0, 32);
  return '\\\\.\\pipe\\omnimuse-' + id;
}

function request(path, action) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(path, () => socket.write(action + '\n'));
    let response = '';
    socket.setTimeout(45_000, () => socket.destroy(new Error('Control timeout')));
    socket.on('data', chunk => { response += chunk; });
    socket.on('error', error => {
      if (['ENOENT', 'ECONNREFUSED'].includes(error.code)) resolve({ running: false });
      // The channel exists but belongs to another privilege level (for example a
      // supervisor started from an elevated session). That is not "stopped".
      else if (['EPERM', 'EACCES'].includes(error.code)) resolve({ running: true, ready: false, pid: null, accessDenied: true });
      else reject(error);
    });
    socket.on('end', () => {
      try { resolve(JSON.parse(response)); }
      catch (error) { reject(error); }
    });
  });
}

// The control channel is closed to us, so judge readiness from the loopback listeners only.
// Serve, log writes and the supervisor mode cannot be confirmed this way.
async function observe(state, { privateOrigin, tunnelFile, ports = PORTS }) {
  const unverified = ['serve', 'logs', 'mode'];
  let authority;
  // Still report a running supervisor. No output would read as "stopped" to the watchdog.
  try { authority = checkOrigin(privateOrigin); }
  catch { return { ...state, ready: false, unverified: [...unverified, 'origin'] }; }
  const signal = AbortSignal.timeout(5000);
  // Both proxies refuse a request without their expected host, which also identifies them.
  const refuses = (port, status) => fetch('http://' + LOOPBACK + ':' + port + '/', { signal, redirect: 'manual' })
    .then(async res => { await res.body?.cancel(); return res.status === status; }, () => false);
  const [privateProxy, publicProxy, runtime, tunnel] = await Promise.all([
    refuses(ports.private, 403),
    refuses(ports.public, 404),
    process.env.OMNIMUSE_NATIVE_ONLY === '1' || probe(ports.upstream, '/api/health', authority, signal),
    !tunnelFile || probe(ports.metrics, '/ready', LOOPBACK, signal),
  ]);
  return { ...state, ready: privateProxy && publicProxy && runtime && tunnel, unverified };
}

async function run(path, config, dependencies) {
  const server = net.createServer();
  let service, stopping;
  const shutdown = () => {
    if (!stopping) {
      server.close();
      stopping = service.then(s => s.close());
    }
    return stopping;
  };
  server.on('connection', socket => {
    socket.on('error', () => socket.destroy());
    socket.setTimeout(3000, () => socket.destroy());
    let message = '';
    socket.on('data', async chunk => {
      message += chunk;
      if (message.length > 8) return socket.destroy();
      if (!message.endsWith('\n')) return;
      socket.pause();
      socket.setTimeout(0);
      try {
        if (message === 'status\n') socket.end(JSON.stringify((await service).status()));
        else if (message === 'stop\n') socket.end(JSON.stringify(await shutdown()));
        else socket.destroy();
      } catch { socket.destroy(); }
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(path, resolve);
  });
  service = supervise(config, dependencies);
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  try { await service; }
  catch (error) { server.close(); throw error; }
}

const print = value => console.log(JSON.stringify(value));

export async function main(dependencies) {
  const [action, ...flags] = process.argv.slice(2);
  if (!['start', 'run', 'status', 'stop'].includes(action) ||
      flags.some(flag => !['--serve', '--tunnel', '--allow-cleanup', '--native-only'].includes(flag)) ||
      (['status', 'stop'].includes(action) && flags.length)) {
    throw new Error('Invalid arguments');
  }
  const { OMNIMUSE_HOME: home, OMNIMUSE_PRIVATE_ORIGIN: privateOrigin, OMNIMUSE_TUNNEL_FILE: tunnelFile } = process.env;
  if (!home || !isAbsolute(home)) throw new Error('Absolute home required');
  const starting = action === 'start' || action === 'run';
  if (starting) mkdirSync(home, { recursive: true, mode: 0o700 });
  let path;
  try { path = channel(realpathSync(home)); }
  catch (error) {
    if (!starting && error.code === 'ENOENT') return print({ running: false });
    throw error;
  }
  if (!starting) {
    let state = await request(path, action);
    if (action === 'status' && state.accessDenied) {
      state = await observe(state, { privateOrigin, tunnelFile, ports: dependencies?.ports });
    }
    if (action === 'stop' && (state.accessDenied || state.components?.serve === 'restore-failed' || state.shutdownFailed)) {
      process.exitCode = 1;
    }
    return print(state);
  }
  const mode = {
    serve: flags.includes('--serve'),
    tunnel: flags.includes('--tunnel'),
    allowCleanup: flags.includes('--allow-cleanup'),
    ...(flags.includes('--native-only') ? { nativeOnly: true } : {}),
  };
  const authority = checkOrigin(privateOrigin);
  if (mode.serve && !authority.endsWith('.ts.net:18545')) throw new Error('Invalid Serve host');
  if ((mode.serve || mode.tunnel) && process.env.OMNIMUSE_LOCAL_TEST === '1') throw new Error('Local test only');
  if (mode.tunnel) validateTunnel(tunnelFile);
  if (action === 'run') return run(path, { home, privateOrigin, tunnelFile, ...mode }, dependencies);

  let state = await request(path, 'status');
  if (state.accessDenied) {
    // Never start a second supervisor next to one we cannot control.
    process.exitCode = 1;
    return print(await observe(state, { privateOrigin, tunnelFile, ports: dependencies?.ports }));
  }
  let child;
  if (!state.running) {
    child = spawn(process.execPath, [process.argv[1], 'run', ...flags], {
      detached: true, windowsHide: true, stdio: 'ignore',
    });
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('spawn', resolve);
    });
    child.unref();
  }
  const deadline = Date.now() + 150_000;
  while (!state.ready && Date.now() < deadline) {
    if (state.running && [state.restarts, state.startFailures].some(counts =>
      Object.values(counts ?? {}).some(n => n > 0))) break;
    await delay(200);
    state = await request(path, 'status');
    if (!state.running && child?.exitCode != null) break;
  }
  if (!state.ready || JSON.stringify(state.mode) !== JSON.stringify(mode)) process.exitCode = 1;
  print(state);
}

if (import.meta.main) main().catch(() => {
  console.error('Service command failed. Check action, absolute OMNIMUSE_HOME, private origin, ports and selected mode.');
  process.exitCode = 1;
});
