// Local lifecycle fixture. It has no external dependencies or persistent state except the lifecycle trace.
import http from 'node:http';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

const home = process.env.OMNIMUSE_HOME;
const origin = process.env.OMNIMUSE_PRIVATE_ORIGIN;
const role = process.argv[2] ? 'edge' : 'runtime';
const port = Number(process.argv[2] || process.env.TEST_RUNTIME_PORT);
const record = event => appendFileSync(join(home, 'lifecycle.txt'), role + ' ' + event + '\n');
let status = 'ok';
let announced = false;
const server = http.createServer((req, res) => {
  req.resume();
  if (req.url === '/exit') {
    res.end('bye', () => process.exit(9));
    return;
  }
  if (req.url === '/stall') status = 'starting';
  if (req.url === '/api/health' && !announced) record('premature health check');
  if (req.url === '/api/health' && req.headers.host !== new URL(origin).host) res.statusCode = 400;
  res.end(JSON.stringify({ status, pid: process.pid }));
});
server.listen(port, '127.0.0.1', () => {
  record('started');
  if (role !== 'runtime') return;
  console.log('not OmniMuse ready');
  setTimeout(() => {
    announced = true;
    process.stdout.write('OmniMuse ');
    setImmediate(() => process.stdout.write('ready\r\n'));
  }, 240);
});
if (role === 'runtime') {
  process.stdin.on('end', () => {
    record('EOF');
    server.close(() => process.exit(0));
    server.closeAllConnections();
  }).resume();
}
