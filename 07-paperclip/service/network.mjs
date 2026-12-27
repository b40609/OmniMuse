import { spawn, execFile } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { statSync } from 'node:fs';
import { isIP } from 'node:net';
import { createInterface } from 'node:readline';
import { promisify, isDeepStrictEqual } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { LOOPBACK, PORTS } from './proxy.mjs';

const execute = promisify(execFile);
const tailscale = process.platform === 'win32' ? 'tailscale.exe' : 'tailscale';
const cloudflared = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
const target = 'http://' + LOOPBACK + ':' + PORTS.private;
const sleep = ms => delay(ms, undefined, { ref: false });

export function launch(file, args, options = {}) {
  const child = spawn(file, args, { windowsHide: true, stdio: 'ignore', ...options });
  const closed = new Promise(resolve => child.once('close', (code, signal) => resolve({ code, signal })));
  let running = true;
  let announced = false;
  if (child.stdout) {
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    lines.on('line', line => { if (line === 'OmniMuse ready') announced = true; });
    lines.on('error', () => child.stdout.destroy());
  }
  const lifetime = new AbortController();
  const exited = new Promise(resolve => {
    function done() { running = false; lifetime.abort(); resolve(); }
    child.once('error', done);
    child.once('exit', done);
  });
  // On Windows an EOF is the cooperative shutdown signal for runtime/start.mjs.
  child.stdin?.on('error', () => child.stdin.destroy());
  return {
    get running() { return running; }, get announced() { return announced; }, exited, signal: lifetime.signal,
    async close() {
      if (running && child.stdin) {
        child.stdin.end();
        await Promise.race([exited, sleep(15_000)]);
      }
      if (running) child.kill('SIGTERM');
      await Promise.race([exited, sleep(5_000)]);
      if (running) child.kill('SIGKILL');
      return closed;
    },
  };
}

async function readStatus(...args) {
  const { stdout } = await execute(tailscale, [...args, '--json'], {
    windowsHide: true, timeout: 6000, maxBuffer: 4 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}

export function owner(status, authority) {
  const self = status.Self;
  const login = status.User?.[self?.UserID]?.LoginName;
  if (status.BackendState !== 'Running' || !login || !self.Online ||
      self.DNSName?.replace(/\.$/, '') + ':' + PORTS.serve !== authority ||
      !/^[a-z0-9.-]+\.ts\.net:18545$/.test(authority)) {
    throw new Error('Tailscale identity unavailable');
  }
  const devices = [self, ...Object.values(status.Peer ?? {})]
    .filter(device => device.UserID === self.UserID && !device.Tags?.length);
  const allowedIps = devices.flatMap(device => device.TailscaleIPs ?? []).filter(ip => isIP(ip));
  if (!allowedIps.length) throw new Error('No owner device');
  return { login, allowedIps };
}

function noFunnel(snapshot) {
  return !Object.values(snapshot.AllowFunnel ?? {}).some(Boolean);
}

function available(base) {
  return base && typeof base === 'object' && !Array.isArray(base) && noFunnel(base) &&
    !base.TCP?.[PORTS.serve] && !Object.keys(base.Web ?? {}).some(k => k.endsWith(':' + PORTS.serve)) &&
    !Object.keys(base.Foreground ?? {}).length;
}

// Never use --bg, reset or off. Only the process launched here owns the foreground listener.
export async function openServe(authority, { read = readStatus, start = launch, signal, recovery } = {}) {
  let identity = owner(await read('status'), authority);
  const baseline = await read('serve', 'status');
  if (signal?.aborted) return null;
  if (!available(baseline)) throw new Error('Serve conflict');
  if (recovery && (identity.login !== recovery.login ||
      !isDeepStrictEqual(baseline, recovery.snapshot) || !recovery.idle())) {
    throw new Error('Serve recovery preconditions changed');
  }
  // Only crossing the spawn boundary consumes a recovery attempt.
  if (recovery) recovery.attempted = true;
  const child = start(tailscale, ['serve', '--https=' + PORTS.serve, target]);
  let until = 0;
  let offline = false;
  async function restored() {
    return isDeepStrictEqual(await read('serve', 'status'), baseline);
  }
  return {
    child, restored,
    async recoveryTarget() {
      const snapshot = await read('serve', 'status');
      if (!child.running && available(snapshot)) return { snapshot, login: identity.login };
    },
    identity: () => child.running && Date.now() < until ? identity : null,
    get waitingForNetwork() { return offline && child.running; },
    async check() {
      offline = false;
      let status, current;
      try {
        [status, current] = await Promise.all([read('status'), read('serve', 'status')]);
      } catch {
        until = 0;
        return false;
      }
      const { Foreground, ...rest } = current ?? {};
      const { Foreground: _initial, ...original } = baseline;
      const entries = Object.values(Foreground ?? {});
      if (!isDeepStrictEqual(rest, original) || entries.length > 1) {
        until = 0;
        throw new Error('Serve configuration changed');
      }
      if (entries.length) {
        const fg = entries[0];
        if (!noFunnel(fg) || Object.keys(fg.Web ?? {}).length !== 1 ||
            Object.keys(fg.Web[authority]?.Handlers ?? {}).length !== 1 ||
            fg.Web[authority]?.Handlers?.['/']?.Proxy !== target) {
          until = 0;
          throw new Error('Unexpected Serve listener');
        }
      }
      if (status?.BackendState === 'Running' && status?.Self?.Online === false &&
          status.Self?.DNSName?.replace(/\.$/, '') + ':' + PORTS.serve === authority &&
          status.User?.[status.Self?.UserID]?.LoginName === identity.login) {
        until = 0;
        // Retain only our verified listener. A missing listener is a normal miss.
        offline = entries.length === 1;
        return false;
      }
      let next;
      try { next = owner(status, authority); }
      catch (error) { until = 0; throw error; }
      if (next.login !== identity.login) {
        until = 0;
        throw new Error('Tailscale owner changed');
      }
      if (!entries.length) { until = 0; return false; }
      identity = next;
      until = Date.now() + 25_000;
      return true;
    },
    async close() {
      until = 0;
      await child.close();
      for (let n = 0; n < 20; n++) {
        if (await restored()) return;
        await delay(250);
      }
      throw new Error('Serve baseline not restored');
    },
  };
}

// Remotely managed, pre-provisioned connector. Only cloudflared opens its authorization file.
export function connectorArgs(file) {
  if (!file || !isAbsolute(file)) throw new Error('Absolute OMNIMUSE_TUNNEL_FILE required');
  return ['tunnel', '--no-autoupdate', '--loglevel', 'error', '--metrics', LOOPBACK + ':' + PORTS.metrics,
    'run', '--token-file', file];
}

export function validateTunnel(file) {
  connectorArgs(file);
  if (!statSync(file).isFile()) throw new Error('Tunnel file missing');
}

export function openTunnel(file) {
  // Do not inherit TUNNEL_TOKEN or implicit Cloudflare profile/environment overrides.
  const env = {};
  for (const name of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'LANG', 'ProgramData']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  return launch(cloudflared, connectorArgs(file), { env });
}
