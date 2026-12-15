// Runs inside WSL under `omnimuse` using existing stored_board auth to create a Paperclip `backlog` issue.
// Zero modification to upstream Paperclip; never prints secrets or tokens.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

async function main() {
  const payload = JSON.parse(process.argv[2] || '{}');
  const { workerName, title, description, priority, origin, upstream, workersConfig } = payload;
  if (!workerName || !title || !origin || !upstream || !workersConfig) {
    throw new Error('invalid-paperclip-bridge-payload');
  }
  if (!existsSync(workersConfig)) throw new Error('workers-config-missing');
  const cfg = JSON.parse(readFileSync(workersConfig, 'utf8'));
  const worker = (cfg.workers || []).find(w => w.name === workerName);
  if (!worker) throw new Error(`worker-not-configured:${workerName}`);

  const loaderPath = ['cli', 'server', '.']
    .map(pkg => join(upstream, pkg, 'node_modules/tsx/dist/loader.mjs'))
    .find(existsSync);
  if (!loaderPath) throw new Error('tsx-loader-missing');

  // Re-exec with tsx loader if not already loaded
  if (!process.env.OMNIMUSE_TSX_LOADED) {
    const { execFileSync } = await import('node:child_process');
    const tsconfig = join(upstream, 'server/omni-tsconfig.json');
    const env = { ...process.env, OMNIMUSE_TSX_LOADED: '1', TSX_DISABLE_CACHE: '1' };
    if (existsSync(tsconfig)) env.TSX_TSCONFIG_PATH = tsconfig;
    const out = execFileSync(process.execPath, [
      '--import', pathToFileURL(loaderPath).href,
      process.argv[1],
      process.argv[2],
    ], { env, cwd: upstream, encoding: 'utf8', timeout: 20_000, maxBuffer: 512_000 });
    process.stdout.write(out);
    return;
  }

  const send = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const target = new URL(url);
    if (target.origin !== origin || !target.pathname.startsWith('/api/')) {
      throw new Error('wrong-origin');
    }
    const headers = new Headers(init?.headers);
    if ((init?.method || 'GET').toUpperCase() !== 'GET' && !headers.has('origin')) {
      headers.set('origin', origin);
    }
    return send(url, { ...init, headers, redirect: 'error', signal: init?.signal || AbortSignal.timeout(15_000) });
  };

  const commonUrl = pathToFileURL(join(upstream, 'cli/src/commands/client/common.ts')).href;
  const { resolveCommandContext } = await import(commonUrl);
  const ctx = resolveCommandContext({ apiBase: origin, companyId: worker.companyId });
  if (ctx.authSource !== 'stored_board') throw new Error('stored-board-auth-required');

  // Strictly create in `backlog` so resident-wake.sh watch handles doorbell & CAS promotion safely.
  const created = await ctx.api.post(`/api/companies/${encodeURIComponent(worker.companyId)}/issues`, {
    title,
    description,
    status: 'backlog',
    priority: priority || 'medium',
    assigneeAgentId: worker.agentId,
  });

  console.log(JSON.stringify({
    issueId: created.id,
    identifier: created.identifier || null,
    status: created.status || 'backlog',
    worker: workerName,
  }));
}

if (import.meta.main) {
  main().catch(err => {
    console.error('orchestrator-paperclip:' + (err?.message || 'failed'));
    process.exitCode = 1;
  });
}
