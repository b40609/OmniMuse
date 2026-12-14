import { main } from '../cli.mjs';
import { join } from 'node:path';

if (process.argv.some(arg => arg.startsWith('--'))) throw new Error('Local test only');
await main({
  runtime: join(import.meta.dirname, 'origin.mjs'),
  ports: JSON.parse(process.env.TEST_PORTS),
  pollMs: 70, retryMs: 80, startupMs: 5000,
});
