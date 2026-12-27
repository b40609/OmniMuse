import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import net from 'node:net';
import { supervise } from './supervisor.mjs';
import { connectorArgs, launch, openServe, owner } from './network.mjs';

const origin = 'https://pc.example.ts.net:18545';
const authority = new URL(origin).host;
const runtime = join(import.meta.dirname, 'fixtures', 'origin.mjs');
const cli = join(import.meta.dirname, 'fixtures', 'cli.mjs');
const machine = 'http://127.0.0.1:18544';
const base = { TCP: {}, Web: {}, AllowFunnel: {} };
for (const port of [18780, 2388, 3773, 5000, 8770]) {
  base.TCP[port] = { HTTPS: true };
  base.Web['pc.example.ts.net:' + port] = { Handlers: { '/': { Proxy: 'http://127.0.0.1:' + port } } };
}
const userStatus = {
  BackendState: 'Running', Self: { DNSName: 'pc.example.ts.net.', UserID: 1, Online: true,
    TailscaleIPs: ['100.64.0.1'] }, User: { 1: { LoginName: 'owner@example.test' } },
  Peer: {
    phone: { UserID: 1, TailscaleIPs: ['100.64.0.2'] },
    friend: { UserID: 2, TailscaleIPs: ['100.64.0.3'] },
    tagged: { UserID: 1, Tags: ['tag:other'], TailscaleIPs: ['100.64.0.4'] },
  },
};

function temporaryHome() {
  const output = join(import.meta.dirname, '.test-output');
  mkdirSync(output, { recursive: true });
  return mkdtempSync(join(output, 'service-'));
}

async function localPorts() {
  const ports = {};
  const servers = [];
  try {
    for (const name of ['upstream', 'private', 'public', 'metrics']) {
      const server = net.createServer();
      servers.push(server);
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      ports[name] = server.address().port;
    }
    return ports;
  } finally {
    await Promise.all(servers.map(s => new Promise(resolve => s.close(resolve))));
  }
}

async function eventually(check) {
  const deadline = Date.now() + 8000;
  do {
    if (await check()) return;
    await delay(60);
  } while (Date.now() < deadline);
  assert.fail('condition not reached');
}

function readTrace(home) {
  return readFileSync(join(home, 'lifecycle.txt'), 'utf8').trim().split('\n');
}

// Same symptom as a supervisor started elevated: the pipe exists, but this user may not open it.
test('CLI reports a supervisor behind a denied pipe as running and never starts another', {
  timeout: 40_000, skip: process.platform !== 'win32',
}, async t => {
  const ports = await localPorts();
  const home = temporaryHome();
  const name = 'omnimuse-' + createHash('sha256').update(realpathSync(home).toLowerCase()).digest('hex').slice(0, 32);
  const holder = spawn('pwsh.exe', ['-NoProfile', '-NonInteractive', '-Command', `
    $acl = [IO.Pipes.PipeSecurity]::new()
    $system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
    $acl.AddAccessRule([IO.Pipes.PipeAccessRule]::new($system, 'FullControl', 'Allow'))
    $pipe = [IO.Pipes.NamedPipeServerStreamAcl]::Create('${name}', 'InOut', 1, 'Byte', 'Asynchronous', 0, 0, $acl)
    [Console]::Out.WriteLine('ready')
    [Console]::In.ReadLine() | Out-Null
    $pipe.Dispose()`], { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
  const servers = [];
  t.after(async () => {
    holder.stdin.end('\n');
    if (holder.exitCode === null) await once(holder, 'exit');
    for (const server of servers) server.close();
  });
  await once(holder.stdout, 'data');
  const env = { ...process.env, OMNIMUSE_HOME: home, OMNIMUSE_PRIVATE_ORIGIN: origin, OMNIMUSE_NATIVE_ONLY: '1',
    OMNIMUSE_TUNNEL_FILE: join(home, 'tunnel.auth'), TEST_PORTS: JSON.stringify(ports) };
  const command = async (action, extra = {}) => {
    try {
      const { stdout } = await promisify(execFile)(process.execPath, [cli, action],
        { windowsHide: true, timeout: 10000, env: { ...env, ...extra } });
      return { code: 0, ...JSON.parse(stdout) };
    } catch (error) { return { code: error.code, ...JSON.parse(error.stdout) }; }
  };
  const down = { running: true, ready: false, pid: null, accessDenied: true, unverified: ['serve', 'logs', 'mode'] };
  assert.deepEqual(await command('status'), { code: 0, ...down });
  const listen = async (port, status) => {
    const server = http.createServer((_req, res) => res.writeHead(status).end());
    servers.push(server);
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
  };
  await listen(ports.private, 403);
  assert.equal((await command('status')).ready, false, 'tunnel is still down');
  await listen(ports.metrics, 200);
  assert.equal((await command('status')).ready, false, 'public proxy is still down');
  await listen(ports.public, 404);
  assert.deepEqual(await command('status'), { code: 0, ...down, ready: true });
  assert.deepEqual(await command('status', { OMNIMUSE_PRIVATE_ORIGIN: 'https://wrong.example' }),
    { code: 0, ...down, unverified: ['serve', 'logs', 'mode', 'origin'] });
  assert.deepEqual(await command('start'), { code: 1, ...down, ready: true });
  assert.deepEqual(await command('stop'), { code: 1, running: true, ready: false, pid: null, accessDenied: true });
});

test('real CLI processes, idempotence, runtime crash and health recovery, EOF shutdown', { timeout: 30_000 }, async t => {
  const ports = await localPorts();
  const home = temporaryHome();
  const env = { ...process.env, OMNIMUSE_HOME: home, OMNIMUSE_PRIVATE_ORIGIN: origin,
    TEST_RUNTIME_PORT: String(ports.upstream), TEST_PORTS: JSON.stringify(ports) };
  const command = async action => {
    const result = await promisify(execFile)(process.execPath, [cli, action], { windowsHide: true, timeout: 10000, env });
    assert.equal(result.stderr, '');
    return JSON.parse(result.stdout);
  };
  t.after(() => command('stop'));
  assert.equal((await command('status')).running, false);
  const started = await command('start');
  assert.equal(started.ready, true);
  assert.deepEqual(started.components, { runtime: 'ready', serve: 'off', tunnel: 'off' });
  assert.equal((await command('start')).pid, started.pid);
  assert.deepEqual(readTrace(home), ['runtime started']);
  assert.equal((await fetch('http://127.0.0.1:' + ports.private + '/')).status, 403);
  const endpoint = 'http://127.0.0.1:' + ports.upstream;
  const initial = await (await fetch(endpoint + '/')).json();
  await (await fetch(endpoint + '/exit')).text();
  await eventually(async () => {
    const state = await command('status');
    return state.ready && state.restarts.runtime === 1;
  });
  const second = await (await fetch(endpoint + '/')).json();
  assert.notEqual(second.pid, initial.pid);
  await (await fetch(endpoint + '/stall')).text();
  await eventually(async () => {
    const state = await command('status');
    return state.ready && state.restarts.runtime === 2;
  });
  const stopped = await command('stop');
  assert.equal(stopped.running, false);
  assert.equal(stopped.shutdownFailed, false);
  assert.deepEqual(readTrace(home), ['runtime started', 'runtime started', 'runtime EOF', 'runtime started', 'runtime EOF']);
  t.diagnostic('runtime restarts=' + stopped.restarts.runtime + ' EOF=2');
  assert.deepEqual(await command('stop'), { running: false });
  assert.deepEqual(await command('status'), { running: false });
  assert.equal((await command('start')).ready, true);
  await command('stop');
  for (const port of [ports.upstream, ports.private, ports.public]) {
    const socket = net.connect(port, '127.0.0.1');
    assert.equal((await once(socket, 'error'))[0].code, 'ECONNREFUSED');
  }
});

test('owner device filtering, foreground-only Serve lifecycle, fail closed on conflict and Funnel', async () => {
  assert.deepEqual(owner(userStatus, authority).allowedIps, ['100.64.0.1', '100.64.0.2']);
  assert.throws(() => owner(userStatus, 'other.example.ts.net:18545'));
  assert.throws(() => owner({ ...userStatus, BackendState: 'Stopped' }, authority));
  const before = structuredClone(base);
  let current = base, running = false;
  const read = async cmd => cmd === 'status' ? userStatus : current;
  const start = (file, args) => {
    assert.match(file, /^tailscale(\.exe)?$/);
    assert.deepEqual(args, ['serve', '--https=18545', machine]);
    running = true;
    return { get running() { return running; }, close() { running = false; current = base; } };
  };
  for (const conflict of [{ TCP: { 18545: {} } }, { Web: { [authority]: {} } },
    { AllowFunnel: { [authority]: true } }, { Foreground: { another: {} } }]) {
    current = { ...base, ...conflict };
    await assert.rejects(openServe(authority, { read, start }), /conflict/);
    assert.equal(running, false);
  }
  current = base;
  const session = await openServe(authority, { read, start });
  assert.equal(session.identity(), null);
  assert.equal(await session.check(), false);
  current = { ...base, Foreground: { ours: {
    Web: { [authority]: { Handlers: { '/': { Proxy: machine } } } },
  } } };
  assert.equal(await session.check(), true);
  assert.equal(session.identity().login, 'owner@example.test');
  current.Foreground.ours.AllowFunnel = { [authority]: true };
  await assert.rejects(session.check(), /listener/);
  await session.close();
  assert.equal(session.identity(), null);
  assert.deepEqual(current, before);
});

test('connector arguments use only a file path, mock network edges reconnect independently', { timeout: 15_000 }, async t => {
  assert.throws(() => connectorArgs('relative'));
  assert.deepEqual(connectorArgs(runtime), ['tunnel', '--no-autoupdate', '--loglevel', 'error',
    '--metrics', '127.0.0.1:18547', 'run', '--token-file', runtime]);
  const ports = await localPorts();
  const home = temporaryHome();
  const env = { ...process.env, OMNIMUSE_HOME: home, OMNIMUSE_PRIVATE_ORIGIN: origin };
  const previous = process.env.TEST_RUNTIME_PORT;
  process.env.TEST_RUNTIME_PORT = String(ports.upstream);
  const local = process.env.OMNIMUSE_LOCAL_TEST;
  delete process.env.OMNIMUSE_LOCAL_TEST;
  t.after(() => {
    if (previous === undefined) delete process.env.TEST_RUNTIME_PORT;
    else process.env.TEST_RUNTIME_PORT = previous;
    if (local !== undefined) process.env.OMNIMUSE_LOCAL_TEST = local;
  });
  let serveChild, restorations = 0;
  const supervisor = await supervise({ home, privateOrigin: origin, tunnel: true, serve: true,
    tunnelFile: runtime }, {
    runtime, ports, pollMs: 60, retryMs: 60, startupMs: 3000,
    startTunnel: file => {
      assert.equal(file, runtime);
      return launch(process.execPath, [runtime, String(ports.metrics)], { env });
    },
    startServe: async () => {
      const child = serveChild = launch(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'] });
      return {
        child, check: async () => child.running, identity: () => owner(userStatus, authority),
        async close() {
          await child.close();
          if (!restorations) throw new Error('status unavailable');
        },
        async restored() { return ++restorations >= 2; },
      };
    },
  });
  t.after(supervisor.close);
  await eventually(() => supervisor.status().ready);
  await (await fetch('http://127.0.0.1:' + ports.metrics + '/exit')).text();
  await eventually(() => supervisor.status().ready && supervisor.status().restarts.tunnel === 1);
  await serveChild.close();
  await eventually(() => supervisor.status().ready && supervisor.status().restarts.serve === 1);
  assert.equal(restorations, 2);
  assert.deepEqual(supervisor.status().restarts, { runtime: 0, serve: 1, tunnel: 1 });
  const result = await supervisor.close();
  assert.equal(result.running, false);
  assert.equal(result.shutdownFailed, false);
  assert.deepEqual(result.components, { runtime: 'stopped', serve: 'stopped', tunnel: 'stopped' });
  assert.equal(readTrace(home).filter(v => v === 'runtime EOF').length, 1);
});

test('production flags are unavailable in local-test profile and occupied origin is rejected', async t => {
  const home = temporaryHome();
  const ports = await localPorts();
  const server = net.createServer();
  server.listen(ports.upstream, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  await assert.rejects(supervise({ home, privateOrigin: origin }, { runtime, ports }), { code: 'EADDRINUSE' });
  const local = process.env.OMNIMUSE_LOCAL_TEST;
  process.env.OMNIMUSE_LOCAL_TEST = '1';
  try {
    await assert.rejects(supervise({ home, privateOrigin: origin, serve: true }, { runtime, ports }), /Local test only/);
  } finally {
    if (local === undefined) delete process.env.OMNIMUSE_LOCAL_TEST;
    else process.env.OMNIMUSE_LOCAL_TEST = local;
  }
});

test('Serve check debounces transient CLI/offline blips fail-closed while still rejecting Funnel and config drift', async () => {
  let current = { ...base, Foreground: { ours: {
    Web: { [authority]: { Handlers: { '/': { Proxy: machine } } } },
  } } };
  let status = structuredClone(userStatus);
  let failRead = false;
  let running = false;
  const read = async cmd => {
    if (failRead) throw new Error('tailscale status timeout');
    return cmd === 'status' ? status : current;
  };
  const start = () => {
    running = true;
    return { get running() { return running; }, close() { running = false; current = base; } };
  };
  const initialCurrent = current;
  current = base;
  const session = await openServe(authority, { read, start });
  current = initialCurrent;
  assert.equal(await session.check(), true);
  assert.equal(session.identity().login, 'owner@example.test');

  // Transient CLI read failure: fail-closed (identity null) and returns false instead of throwing.
  failRead = true;
  assert.equal(await session.check(), false);
  assert.equal(session.identity(), null);
  failRead = false;
  assert.equal(await session.check(), true);
  assert.equal(session.identity().login, 'owner@example.test');

  // Transient Self.Online=false while BackendState=Running and same owner: fail-closed and returns false.
  status = { ...userStatus, Self: { ...userStatus.Self, Online: false } };
  assert.equal(await session.check(), false);
  assert.equal(session.identity(), null);

  // Even while Self.Online=false, Funnel injection must still throw immediately.
  current = structuredClone(initialCurrent);
  current.Foreground.ours.AllowFunnel = { [authority]: true };
  await assert.rejects(session.check(), /listener/);

  // Baseline Serve mutation must still throw immediately.
  current = structuredClone(initialCurrent);
  current.TCP[9999] = { HTTPS: true };
  await assert.rejects(session.check(), /configuration changed/);

  // BackendState=Stopped is not a transient online blip and must still throw.
  current = structuredClone(initialCurrent);
  status = { ...userStatus, BackendState: 'Stopped' };
  await assert.rejects(session.check(), /identity unavailable/);

  current = initialCurrent;
  await session.close();
});

test('supervisor absorbs short Serve blips without restarting and restarts after missLimit consecutive misses', { timeout: 15_000 }, async t => {
  const ports = await localPorts();
  const home = temporaryHome();
  const previous = process.env.TEST_RUNTIME_PORT;
  process.env.TEST_RUNTIME_PORT = String(ports.upstream);
  const local = process.env.OMNIMUSE_LOCAL_TEST;
  delete process.env.OMNIMUSE_LOCAL_TEST;
  t.after(() => {
    if (previous === undefined) delete process.env.TEST_RUNTIME_PORT;
    else process.env.TEST_RUNTIME_PORT = previous;
    if (local !== undefined) process.env.OMNIMUSE_LOCAL_TEST = local;
  });
  let blipRemaining = 0;
  let hardFail = false;
  const supervisor = await supervise({ home, privateOrigin: origin, serve: true }, {
    runtime, ports, pollMs: 50, retryMs: 50, startupMs: 3000, missLimit: 3,
    startServe: async () => {
      const child = launch(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'] });
      return {
        child,
        identity: () => !blipRemaining && !hardFail ? owner(userStatus, authority) : null,
        async check() {
          if (hardFail) return false;
          if (blipRemaining > 0) { blipRemaining--; return false; }
          return child.running;
        },
        async close() { await child.close(); },
        async restored() { return true; },
      };
    },
  });
  t.after(supervisor.close);
  await eventually(() => supervisor.status().ready);

  // Two consecutive misses (< missLimit=3) must recover with zero Serve restarts.
  blipRemaining = 2;
  await eventually(() => blipRemaining === 0 && supervisor.status().ready && supervisor.status().transientMisses.serve >= 2);
  assert.equal(supervisor.status().restarts.serve, 0);
  assert.equal(supervisor.status().errors.serve, 0);

  // Sustained failure (>= missLimit=3) triggers a real Serve restart and recovery.
  hardFail = true;
  await eventually(() => supervisor.status().restarts.serve >= 1);
  hardFail = false;
  await eventually(() => supervisor.status().ready);
  assert.ok(supervisor.status().restarts.serve >= 1);
  assert.ok(supervisor.status().transientMisses.serve >= 5);
});

test('Serve waits offline with no identity, rechecks peers, and still rejects drift', { timeout: 15000 }, async t => {
  const ports = await localPorts();
  const local = process.env.OMNIMUSE_LOCAL_TEST;
  delete process.env.OMNIMUSE_LOCAL_TEST;
  t.after(() => {
    if (local !== undefined) process.env.OMNIMUSE_LOCAL_TEST = local;
  });
  let launches = 0, offlineChecks = 0, attempts = 0, session;
  const status = structuredClone(userStatus);
  let current = base;
  const read = async cmd => {
    if (cmd !== 'status') return current;
    if (!status.Self.Online) offlineChecks++;
    return status;
  };
  const start = () => {
    launches++;
    current = { ...base, Foreground: { ours: {
      Web: { [authority]: { Handlers: { '/': { Proxy: machine } } } },
    } } };
    const controller = new AbortController();
    return {
      get running() { return !controller.signal.aborted; },
      signal: controller.signal,
      async close() { controller.abort(); current = base; },
    };
  };
  const supervisor = await supervise({ home: temporaryHome(), privateOrigin: origin, nativeOnly: true, serve: true }, {
    ports, pollMs: 40, retryMs: 50, missLimit: 2,
    async startServe(host, { signal }) {
      if (++attempts === 1) throw Error('initial status unavailable');
      session = await openServe(host, { signal, read, start });
      return session;
    },
  });
  t.after(supervisor.close);
  await eventually(() => supervisor.status().ready);
  assert.equal(supervisor.status().startFailures.serve, 1);
  assert.equal(supervisor.status().restarts.serve, 0);
  status.Self.Online = false;
  await eventually(() => offlineChecks >= 5);
  assert.equal(supervisor.status().components.serve, 'waiting-network');
  assert.equal(supervisor.status().ready, false);
  assert.equal(session.identity(), null);
  delete status.Peer.phone;
  status.Self.Online = true;
  await eventually(() => supervisor.status().ready);
  assert.deepEqual(session.identity().allowedIps, ['100.64.0.1']);
  assert.equal(launches, 1);
  status.Self.Online = false;
  await eventually(() => supervisor.status().components.serve === 'waiting-network');
  current.Foreground.ours.AllowFunnel = { [authority]: true };
  await eventually(() => supervisor.status().restarts.serve > 0);
  assert.equal(session.identity(), null);
  assert.equal(supervisor.status().ready, false);
});

test('Serve rechecks owner, routes and idle work before spawning a recovery child', async () => {
  let launches = 0;
  for (const change of [{ login: 'changed' }, { snapshot: {} }, { idle: () => false }]) {
    await assert.rejects(openServe(authority, {
      read: async cmd => cmd === 'status' ? userStatus : base,
      start: () => launches++,
      recovery: { login: 'owner@example.test', snapshot: base, idle: () => true, ...change },
    }), /preconditions/);
  }
  assert.equal(launches, 0);
});

test('Serve recovery after unrelated route drift', { concurrency: true, timeout: 15000 }, async t => {
  const scenarios = ['idle', 'busy', 'conflict', 'failed', 'stop', 'brief', 'late-work', 'logout', 'stable', 'spawn-error'];
  await Promise.all(scenarios.map(mode => t.test(mode, async t => {
    const home = temporaryHome();
    const dir = join(home, 'orchestrator');
    mkdirSync(dir, { recursive: true });
    const ledger = tasks => writeFileSync(join(dir, 'ledger.json'), JSON.stringify({ tasks }));
    ledger(['busy', 'stop'].includes(mode) ? [{ status: 'in_progress' }] : []);
    let snapshot = structuredClone(base), foreground, launches = 0;
    let interrupted = false, offline = false, childController, healthyChecks = 0;
    const read = async cmd => cmd === 'status' ? (offline ? { BackendState: 'Stopped' } : userStatus) :
      foreground ? { ...snapshot, Foreground: foreground } : snapshot;
    function start() {
      const child = childController = new AbortController();
      launches++;
      if (launches === 2 && mode === 'spawn-error') throw new Error('spawn failed');
      foreground = { ours: { Web: { [authority]: { Handlers: { '/': { Proxy: machine } } } } } };
      if (launches === 2 && mode === 'failed') child.abort();
      if (launches > 1 && mode === 'brief') setTimeout(() => child.abort(), 10);
      return {
        signal: child.signal, get running() { return !child.signal.aborted; },
        close() { child.abort(); foreground = undefined; },
      };
    }
    const supervisor = await supervise({ home, privateOrigin: origin, nativeOnly: true, serve: true }, {
      ports: await localPorts(), pollMs: 20, retryMs: 20,
      async startServe(host, options) {
        if (options.recovery && !interrupted) {
          interrupted = true;
          if (mode === 'late-work') ledger([{ status: 'in_progress' }]);
          if (mode === 'logout') offline = true;
        }
        const session = await openServe(host, { ...options, read, start });
        const check = session.check;
        session.check = async () => {
          const ok = await check();
          if (ok && launches === 2) healthyChecks++;
          return ok;
        };
        return session;
      },
    });
    t.after(supervisor.close);
    await eventually(() => supervisor.status().ready);
    snapshot = structuredClone(base);
    snapshot.TCP[mode === 'conflict' ? 18545 : 9999] = { HTTPS: true };
    const expected = structuredClone(snapshot);
    if (['busy', 'conflict', 'stop'].includes(mode)) {
      await eventually(() => supervisor.status().components.serve === 'restore-failed');
      await delay(160);
      assert.equal(launches, 1);
      if (mode === 'conflict') return assert.equal(supervisor.status().serveAlert, 'serve-conflict');
      if (mode === 'stop') return assert.equal((await supervisor.close()).shutdownFailed, false);
      ledger([]);
    }
    if (mode === 'late-work' || mode === 'logout') {
      await eventually(() => interrupted);
      await delay(120);
      assert.equal(launches, 1);
      offline = false;
      ledger([]);
      await eventually(() => supervisor.status().ready);
    }
    await eventually(() => launches >= 2);
    await delay(200); // many more polls must not cause another attempt
    assert.equal(launches, 2);
    assert.deepEqual(snapshot, expected);
    if (mode === 'brief') assert.equal(healthyChecks, 1);
    if (mode === 'stable') {
      await eventually(() => healthyChecks >= 7);
      childController.abort();
      await eventually(() => launches === 3 && supervisor.status().ready);
    }
    const failed = ['failed', 'brief', 'spawn-error'].includes(mode);
    assert.equal(supervisor.status().ready, !failed);
    assert.equal(supervisor.status().serveAlert, failed ? 'serve-recovery-failed' : undefined);
  })));
});
