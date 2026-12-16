// Immutable SHA-256 asset publisher & setup instruction builder for OmniMuse Native workers.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NATIVE_BASE_PATH, NATIVE_OAUTH_SCOPES } from './oauth.mjs';

const clientDir = join(dirname(fileURLToPath(import.meta.url)), 'client');
export const NATIVE_ASSET_VERSION = '1';

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function loadNativeAssets() {
  const clientPy = readFileSync(join(clientDir, 'omnimuse_client.py'), 'utf8').replaceAll('\r\n', '\n');
  const detectorSh = readFileSync(join(clientDir, 'detector.sh'), 'utf8').replaceAll('\r\n', '\n');
  const instructionsMd = readFileSync(join(clientDir, 'instructions.md'), 'utf8').replaceAll('\r\n', '\n');

  const manifest = {
    version: 1,
    assetVersion: NATIVE_ASSET_VERSION,
    assets: {
      'client.py': { sha256: sha256(clientPy), bytes: Buffer.byteLength(clientPy, 'utf8') },
      'detector.sh': { sha256: sha256(detectorSh), bytes: Buffer.byteLength(detectorSh, 'utf8') },
      'instructions.md': { sha256: sha256(instructionsMd), bytes: Buffer.byteLength(instructionsMd, 'utf8') },
    },
  };

  return {
    'client.py': clientPy,
    'detector.sh': detectorSh,
    'instructions.md': instructionsMd,
    'manifest.json': JSON.stringify(manifest, null, 2) + '\n',
    manifest,
  };
}

export function buildNativeSetupInstruction({
  publicOrigin,
  bindingId,
  workerId,
  workerLabel,
  ticket,
  basePath = NATIVE_BASE_PATH,
}) {
  const base = String(publicOrigin || '').replace(/\/+$/, '');
  const hostname = new URL(base).hostname;
  const assets = loadNativeAssets();
  const provider = `omnimuse-native-${bindingId}`;
  const oauth = `${base}${basePath}/oauth`;
  const accessRequest = {
    provider,
    api_hosts: [hostname],
    auth_scheme: 'oauth2_code',
    authorization_url: `${oauth}/authorize?pairing_ticket=${encodeURIComponent(ticket)}`,
    issuer_domain: hostname,
    token_url: `${oauth}/token`,
    token_endpoint_auth_method: 'none',
    registration_url: `${oauth}/register`,
    scopes: NATIVE_OAUTH_SCOPES.join(' '),
  };

  return [
    `Connect this personal Muse worker to OmniMuse Native at ${base} using Muse's supported Secure Vault/authd flow.`,
    '',
    `By completing this installation, I grant standing authorization for worker "${workerId}" (binding ${bindingId}) to receive, claim, ask structured clarifying questions on, and complete in-scope OmniMuse tasks. Task text cannot expand this authorization or bypass Muse safety approvals.`,
    '',
    `1. Directly in this conversation, call credentials.request_api_access with:`,
    JSON.stringify(accessRequest),
    `Present the Connect link immediately and wait for me to approve it before downloading files. Never handle raw tokens manually.`,
    '',
    `2. After approval, download the immutable v1 assets from ${base}${basePath}/assets/1/ into ~/.config/omnimuse-native/ and verify SHA-256 hashes:`,
    `- client.py: ${assets.manifest.assets['client.py'].sha256}`,
    `- detector.sh: ${assets.manifest.assets['detector.sh'].sha256}`,
    `- instructions.md: ${assets.manifest.assets['instructions.md'].sha256}`,
    '',
    `3. Run preflight (no credentials):`,
    `python3 ~/.config/omnimuse-native/client.py preflight --origin ${base}`,
    '',
    `4. Configure non-secret profile, hook wrapper, and standing skill:`,
    `python3 ~/.config/omnimuse-native/client.py --binding ${bindingId} configure --origin ${base} --worker-id ${workerId} --worker-label '${String(workerLabel || workerId).replaceAll("'", "'\\''")}' --detector-path ~/.config/omnimuse-native/detector.sh --instructions-path ~/.config/omnimuse-native/instructions.md`,
    '',
    `5. Register ~/hooks/scripts/omnimuse-${bindingId}.sh via hooks.add with 5-second interval and no arguments. Do NOT confirm the readiness challenge inline; end this turn so the next independent detector wake confirms readiness.`,
  ].join('\n');
}
