import net from 'node:net';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isAbsolute, join } from 'node:path';
import { mkdirSync, realpathSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { checkOrigin } from './proxy.mjs';
import { validateTunnel } from './network.mjs';
import { supervise } from './supervisor.mjs';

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
      else reject(error);
    });
    socket.on('end', () => {
      try { resolve(JSON.parse(response)); }
      catch (error) { reject(error); }
    });
  });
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
    const state = await request(path, action);
    if (action === 'stop' && (state.components?.serve === 'restore-failed' || state.shutdownFailed)) {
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
