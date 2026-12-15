// Read-only WSL bridge under `omnimuse` using stored_board auth to inspect Paperclip issue status & result documents.
// Zero modification to upstream Paperclip; never prints secrets or tokens.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

function pickSummaryFromDocs(docs) {
  if (!Array.isArray(docs) || docs.length === 0) return null;
  const preferred = docs.find(d => d?.key === 'result' && typeof d.body === 'string' && d.body.trim())
    || docs.find(d => typeof d?.body === 'string' && d.body.trim());
  if (!preferred) return null;
  return {
    documentId: preferred.id || null,
    key: preferred.key || null,
    title: preferred.title || null,
    summary: preferred.body.trim().slice(0, 4000),
    updatedAt: preferred.updatedAt || null,
  };
}

async function main() {
  const payload = JSON.parse(process.argv[2] || '{}');
  const { items, origin, upstream, workersConfig } = payload;
  if (!Array.isArray(items) || !origin || !upstream || !workersConfig) {
    throw new Error('invalid-paperclip-sync-payload');
  }
  if (!existsSync(workersConfig)) throw new Error('workers-config-missing');
  const cfg = JSON.parse(readFileSync(workersConfig, 'utf8'));
  const firstCompany = (cfg.workers || [])[0]?.companyId;
  if (!firstCompany) throw new Error('no-workers-configured');

  const loaderPath = ['cli', 'server', '.']
    .map(pkg => join(upstream, pkg, 'node_modules/tsx/dist/loader.mjs'))
    .find(existsSync);
  if (!loaderPath) throw new Error('tsx-loader-missing');

  if (!process.env.OMNIMUSE_TSX_LOADED) {
    const { execFileSync } = await import('node:child_process');
    const tsconfig = join(upstream, 'server/omni-tsconfig.json');
    const env = { ...process.env, OMNIMUSE_TSX_LOADED: '1', TSX_DISABLE_CACHE: '1' };
    if (existsSync(tsconfig)) env.TSX_TSCONFIG_PATH = tsconfig;
    const out = execFileSync(process.execPath, [
      '--import', pathToFileURL(loaderPath).href,
      process.argv[1],
      process.argv[2],
    ], { env, cwd: upstream, encoding: 'utf8', timeout: 25_000, maxBuffer: 2 * 1024 * 1024 });
    process.stdout.write(out);
    return;
  }

  const send = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const target = new URL(url);
    const method = (init?.method || 'GET').toUpperCase();
    if (target.origin !== origin || !target.pathname.startsWith('/api/')) {
      throw new Error('wrong-origin');
    }
    // Strictly read-only sync bridge
    if (method !== 'GET') {
      throw new Error('sync-bridge-read-only');
    }
    return send(url, { ...init, redirect: 'error', signal: init?.signal || AbortSignal.timeout(15_000) });
  };

  const commonUrl = pathToFileURL(join(upstream, 'cli/src/commands/client/common.ts')).href;
  const { resolveCommandContext } = await import(commonUrl);
  const ctx = resolveCommandContext({ apiBase: origin, companyId: firstCompany });
  if (ctx.authSource !== 'stored_board') throw new Error('stored-board-auth-required');

  const results = [];
  for (const item of items) {
    const issueId = String(item.issueId || '').trim();
    if (!issueId) continue;
    try {
      const issue = await ctx.api.get(`/api/issues/${encodeURIComponent(issueId)}`);
      let docInfo = null;
      if (['done', 'in_review', 'blocked', 'in_progress'].includes(issue?.status)) {
        try {
          const docs = await ctx.api.get(`/api/issues/${encodeURIComponent(issueId)}/documents`);
          docInfo = pickSummaryFromDocs(docs);
        } catch {
          docInfo = null;
        }
        if (!docInfo && issue?.status === 'done') {
          try {
            const comments = await ctx.api.get(`/api/issues/${encodeURIComponent(issueId)}/comments`);
            if (Array.isArray(comments) && comments.length > 0) {
              const latest = [...comments].reverse().find(c => typeof c?.body === 'string' && c.body.trim());
              if (latest) {
                docInfo = {
                  documentId: null,
                  key: 'comment',
                  title: null,
                  summary: latest.body.trim().slice(0, 4000),
                  updatedAt: latest.updatedAt || latest.createdAt || null,
                };
              }
            }
          } catch {
            // Optional fallback
          }
        }
      }
      results.push({
        ok: true,
        issueId,
        identifier: issue?.identifier || null,
        remoteStatus: issue?.status || null,
        statusVersion: issue?.statusVersion ?? null,
        updatedAt: issue?.updatedAt || null,
        resultDocumentId: docInfo?.documentId || null,
        resultKey: docInfo?.key || null,
        summary: docInfo?.summary || null,
      });
    } catch (err) {
      results.push({
        ok: false,
        issueId,
        error: err?.status ? `http-${err.status}` : (err?.message || 'fetch-failed'),
      });
    }
  }

  console.log(JSON.stringify({ ok: true, results }));
}

if (import.meta.main) {
  main().catch(err => {
    console.error('orchestrator-paperclip-sync:' + (err?.message || 'failed'));
    process.exitCode = 1;
  });
}
