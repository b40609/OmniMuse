// Windows owns Serve and cloudflared. Paperclip and PostgreSQL share one Linux lock.
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const env = process.env;
const windows = process.platform === 'win32';
const command = process.argv[2] ?? 'run';
assert(['run', 'backup'].includes(command));
const data = env.OMNIMUSE_DATA;
const bundle = env.OMNIMUSE_BUNDLE;
for (const dir of [data, bundle]) {
  assert(/^\/[a-zA-Z0-9_.\/-]+$/.test(dir) && !dir.includes('..') && !dir.startsWith('/mnt/'),
    'Use absolute WSL paths for OMNIMUSE_DATA and OMNIMUSE_BUNDLE');
}
const origin = env.OMNIMUSE_PRIVATE_ORIGIN;
const local = env.OMNIMUSE_LOCAL_TEST === '1';
assert(local ? origin === 'https://phone.example.test:18545' :
  /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net:18545$/.test(origin), 'Unexpected private origin');
const user = env.OMNIMUSE_WSL_USER || (local ? 'nobody' : 'omnimuse');
assert(/^[a-z_][a-z0-9_-]*$/.test(user) && user !== 'root' && (local || user !== 'nobody'));
let script = fileURLToPath(new URL('run.sh', import.meta.url));
if (windows) script = execFileSync('wsl.exe', ['-u', user, '-e', 'wslpath', '-u', script],
  { encoding: 'utf8' }).trim();
const args = ['bash', script, command, data, bundle, origin, local ? 'test' : 'live'];
const child = spawn(windows ? 'wsl.exe' : args.shift(), windows ? ['-u', user, '-e', ...args] : args, {
  windowsHide: true, stdio: ['pipe', 'inherit', 'inherit'],
  env: { ...env, WSLENV: 'OMNIMUSE_OPERATOR_PASSWORD/u' }
});
const stop = () => child.stdin.end();
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
process.stdin.on('end', stop).resume();
child.on('close', code => process.exit(code ?? 1));
