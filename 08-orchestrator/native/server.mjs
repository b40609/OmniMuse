#!/usr/bin/env node
// Standalone zero-Paperclip, zero-PostgreSQL, zero-WSL OmniMuse Native server.
// Runs both:
//   - Private operator UI & API (bind 127.0.0.1:OMNIMUSE_PRIVATE_PORT, default 18564)
//   - Public Muse protocol API  (bind 127.0.0.1:OMNIMUSE_PUBLIC_PORT,  default 18566)
// Ready for direct standalone open-source deployment behind Tailscale Serve + Cloudflare Tunnel.

import http from 'node:http';
import { sideChatOptions } from './side-chats.mjs';
import { join } from 'node:path';
import { createOrchestratorHandler } from '../http.mjs';

export async function startStandaloneServer({
  dataDir = process.env.OMNIMUSE_ORCHESTRATOR_DIR || join(process.env.LOCALAPPDATA || '.', 'OmniMuse', 'native'),
  publicOrigin = process.env.OMNIMUSE_PUBLIC_ORIGIN || 'https://muse.omnikit.dpdns.org',
  publicHost = new URL(publicOrigin).hostname,
  privatePort = Number(process.env.OMNIMUSE_PRIVATE_PORT || 18564),
  publicPort = Number(process.env.OMNIMUSE_PUBLIC_PORT || 18566),
  doorbellEnvFile = process.env.OMNIMUSE_DOORBELL_ENV || null,
  doorbellSender = undefined,
  routineTickMs = 30_000,
  secureMemberCookie = true,
  memberAllowedOrigins = null,
  sourceReaders = {},
  sideChatBinding, sideChatSender, queueWakeSender,
} = {}) {
  const orch = createOrchestratorHandler({
    dataDir,
    publicOrigin,
    doorbellEnvFile,
    ...(doorbellSender ? { doorbellSender } : {}),
    routineTickMs,
    secureMemberCookie,
    memberAllowedOrigins,
    sourceReaders, queueWakeSender, ...(sideChatSender ? {sideChatBinding,sideChatSender} : sideChatOptions()),
  });

  const privateServer = http.createServer((req, res) => {
    Promise.resolve(orch(req, res)).then(handled => {
      if (!handled && !res.headersSent) {
        res.writeHead(404, { 'cache-control': 'no-store' });
        res.end('Not Found');
      }
    }).catch(() => {
      if (!res.headersSent) res.writeHead(500, { 'cache-control': 'no-store' });
      res.end();
    });
  });

  const publicServer = http.createServer((req, res) => {
    if (req.headers.host !== publicHost) {
      res.writeHead(404, { 'cache-control': 'no-store' });
      res.end();
      return;
    }
    const reqPath = req.url.split('?')[0];
    const handlerPromise = (reqPath === '/app' || reqPath.startsWith('/api/member/v1/'))
      ? Promise.resolve(orch.member.handlePublicMemberRequest(req, res))
      : Promise.resolve(orch.native.handlePublicRequest(req, res));
    handlerPromise.then(handled => {
      if (!handled && !res.headersSent) {
        res.writeHead(404, { 'cache-control': 'no-store' });
        res.end();
      }
    }).catch(() => {
      if (!res.headersSent) res.writeHead(500, { 'cache-control': 'no-store' });
      res.end();
    });
  });

  await Promise.all([
    new Promise((resolve, reject) => {
      privateServer.once('error', reject);
      privateServer.listen(privatePort, '127.0.0.1', resolve);
    }),
    new Promise((resolve, reject) => {
      publicServer.once('error', reject);
      publicServer.listen(publicPort, '127.0.0.1', resolve);
    }),
  ]);

  return {
    handler: orch,
    privateServer,
    publicServer,
    privatePort: privateServer.address().port,
    publicPort: publicServer.address().port,
    close: () => {
      orch.stopTimers?.();
      privateServer.closeAllConnections?.();
      publicServer.closeAllConnections?.();
      return Promise.all([
        new Promise(r => privateServer.close(r)),
        new Promise(r => publicServer.close(r)),
      ]);
    },
  };
}

if (import.meta.main) {
  startStandaloneServer().then(srv => {
    console.log(JSON.stringify({
      ok: true,
      mode: 'omnimuse-native-standalone',
      privatePort: srv.privatePort,
      publicPort: srv.publicPort,
    }));
  }).catch(err => {
    console.error(err?.message || err);
    process.exitCode = 1;
  });
}
