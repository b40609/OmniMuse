// Standards-compliant OAuth2 PKCE (S256) + rotating refresh + immediate revocation
// compatible with Meta Muse authd / Secure Vault (`credentials.request_api_access`).

import { randomUUID } from 'node:crypto';
import {
  ACCESS_TOKEN_TTL_MS,
  AUTH_CODE_TTL_MS,
  CHALLENGE_TTL_MS,
  REFRESH_TOKEN_TTL_MS,
  opaqueSecret,
  sha256Base64Url,
  sha256Hex,
} from './store.mjs';

export const NATIVE_BASE_PATH = '/api/omnimuse/v1';
export const NATIVE_OAUTH_SCOPES = Object.freeze(['omnimuse:worker', 'offline_access']);

export class OAuthError extends Error {
  constructor(error, description, status = 400) {
    super(description || error);
    this.name = 'OAuthError';
    this.error = error;
    this.description = description || error;
    this.status = status;
  }

  toJSON() {
    return { error: this.error, error_description: this.description };
  }
}

export function isValidRedirectUri(uri) {
  if (typeof uri !== 'string' || uri.length > 2048) return false;
  try {
    const u = new URL(uri);
    return u.protocol === 'https:' && Boolean(u.hostname) && !u.username && !u.password && !u.hash;
  } catch {
    return false;
  }
}

export function createNativeOAuth({ store, publicOrigin, basePath = NATIVE_BASE_PATH }) {
  const normalizedOrigin = String(publicOrigin || '').replace(/\/+$/, '');
  const resource = `${normalizedOrigin}${basePath}`;
  const issuer = `${resource}/oauth`;

  function metadata() {
    return {
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      registration_endpoint: `${issuer}/register`,
      revocation_endpoint: `${issuer}/revoke`,
      resource,
      scopes_supported: [...NATIVE_OAUTH_SCOPES],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      response_types_supported: ['code'],
      token_endpoint_auth_methods_supported: ['none'],
      code_challenge_methods_supported: ['S256'],
      authorization_response_iss_parameter_supported: true,
    };
  }

  function register(body = {}, nowMs = Date.now()) {
    const clientName = typeof body.client_name === 'string' ? body.client_name.trim() : '';
    const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
    const authMethod = body.token_endpoint_auth_method ?? 'none';
    const grantTypes = Array.isArray(body.grant_types) ? body.grant_types : ['authorization_code', 'refresh_token'];
    const responseTypes = Array.isArray(body.response_types) ? body.response_types : ['code'];

    if (!clientName || clientName.length > 100) {
      throw new OAuthError('invalid_client_metadata', 'client_name is required (1..100 chars)');
    }
    if (authMethod !== 'none') {
      throw new OAuthError('invalid_client_metadata', 'Only public PKCE clients (token_endpoint_auth_method=none) are supported');
    }
    if (!redirectUris.length || redirectUris.length > 10 || !redirectUris.every(isValidRedirectUri)) {
      throw new OAuthError('invalid_client_metadata', 'At least one valid HTTPS redirect_uri is required');
    }
    if (grantTypes.some(g => g !== 'authorization_code' && g !== 'refresh_token')) {
      throw new OAuthError('invalid_client_metadata', 'Only authorization_code and refresh_token grants are supported');
    }
    if (responseTypes.some(r => r !== 'code')) {
      throw new OAuthError('invalid_client_metadata', 'Only response_type=code is supported');
    }

    const clientId = opaqueSecret('om_client_', 18);
    const issuedAt = Math.floor(nowMs / 1000);
    store.mutate(state => {
      state.clients[clientId] = {
        clientId,
        clientName,
        redirectUris,
        grantTypes,
        responseTypes,
        tokenEndpointAuthMethod: 'none',
        issuedAtMs: nowMs,
      };
      store.pruneExpiredInState(state, nowMs);
    });

    return {
      client_id: clientId,
      client_id_issued_at: issuedAt,
      client_name: clientName,
      redirect_uris: redirectUris,
      token_endpoint_auth_method: 'none',
      grant_types: grantTypes,
      response_types: responseTypes,
    };
  }

  function authorize(query = {}, nowMs = Date.now()) {
    const clientId = String(query.client_id || '');
    const redirectUri = String(query.redirect_uri || '');
    const responseType = String(query.response_type || '');
    const codeChallenge = String(query.code_challenge || '');
    const codeChallengeMethod = String(query.code_challenge_method || '');
    const scopeStr = String(query.scope || NATIVE_OAUTH_SCOPES.join(' '));
    const stateParam = query.state !== undefined ? String(query.state) : null;
    const targetResource = query.resource !== undefined ? String(query.resource) : resource;
    const pairingTicket = String(query.pairing_ticket || '');

    if (responseType !== 'code') {
      throw new OAuthError('unsupported_response_type', 'response_type must be code');
    }
    if (targetResource !== resource) {
      throw new OAuthError('invalid_target', 'resource does not match this OmniMuse endpoint');
    }
    if (codeChallengeMethod !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)) {
      throw new OAuthError('invalid_request', 'Valid S256 PKCE code_challenge is required');
    }
    if (!pairingTicket || pairingTicket.length < 20 || pairingTicket.length > 200) {
      throw new OAuthError('invalid_request', 'A one-use pairing_ticket is required');
    }
    const scopes = [...new Set(scopeStr.split(/\s+/).filter(Boolean))];
    if (!scopes.includes('omnimuse:worker') || !scopes.includes('offline_access') ||
        scopes.some(s => !NATIVE_OAUTH_SCOPES.includes(s))) {
      throw new OAuthError('invalid_scope', 'Scopes must include omnimuse:worker and offline_access');
    }

    const ticketHash = sha256Hex(pairingTicket);
    const code = opaqueSecret('om_code_', 24);
    const codeHash = sha256Hex(code);

    store.mutate(state => {
      const client = state.clients[clientId];
      if (!client || !client.redirectUris.includes(redirectUri)) {
        throw new OAuthError('invalid_request', 'Unknown client_id or unregistered redirect_uri');
      }
      const binding = Object.values(state.bindings).find(
        b => b.ticketHash === ticketHash && b.status === 'pairing' && !b.revokedAt,
      );
      if (!binding) {
        throw new OAuthError('invalid_grant', 'Invalid or already consumed pairing_ticket');
      }
      if (Date.parse(binding.ticketExpiresAt) <= nowMs) {
        throw new OAuthError('invalid_grant', 'Pairing ticket has expired');
      }

      // Consume one-use ticket immediately and create scoped grant + readiness challenge
      const grantId = randomUUID();
      const nowIso = new Date(nowMs).toISOString();
      binding.ticketHash = null;
      binding.status = 'connected';
      binding.paired = true;
      binding.grantId = grantId;
      binding.revision += 1;
      binding.updatedAt = nowIso;
      binding.challenge = {
        nonce: opaqueSecret('om_chk_', 18),
        issuedAt: nowIso,
        expiresAt: new Date(nowMs + CHALLENGE_TTL_MS).toISOString(),
        verifiedAt: null,
      };

      state.grants[grantId] = {
        grantId,
        bindingId: binding.bindingId,
        workerId: binding.workerId,
        generation: binding.generation,
        clientId,
        scopes,
        createdAt: nowIso,
        revokedAt: null,
      };

      state.authCodes[codeHash] = {
        grantId,
        bindingId: binding.bindingId,
        generation: binding.generation,
        clientId,
        redirectUri,
        codeChallenge,
        scopes,
        expiresAtMs: nowMs + AUTH_CODE_TTL_MS,
        usedAt: null,
      };
      store.pruneExpiredInState(state, nowMs);
    });

    const dest = new URL(redirectUri);
    dest.searchParams.set('code', code);
    dest.searchParams.set('iss', issuer);
    if (stateParam !== null) dest.searchParams.set('state', stateParam);
    return dest.toString();
  }

  function token(body = {}, nowMs = Date.now()) {
    const grantType = String(body.grant_type || '');
    const clientId = String(body.client_id || '');

    if (grantType === 'authorization_code') {
      const code = String(body.code || '');
      const redirectUri = String(body.redirect_uri || '');
      const codeVerifier = String(body.code_verifier || '');
      if (!code || !clientId || !redirectUri || !/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier)) {
        throw new OAuthError('invalid_request', 'Missing authorization_code parameters or invalid code_verifier');
      }
      const codeHash = sha256Hex(code);
      const accessToken = opaqueSecret('om_at_', 24);
      const refreshToken = opaqueSecret('om_rt_', 24);

      return store.mutate(state => {
        const record = state.authCodes[codeHash];
        if (!record || record.usedAt || record.expiresAtMs <= nowMs) {
          throw new OAuthError('invalid_grant', 'Authorization code invalid or expired');
        }
        if (record.clientId !== clientId || record.redirectUri !== redirectUri) {
          throw new OAuthError('invalid_grant', 'Client or redirect_uri mismatch');
        }
        if (sha256Base64Url(codeVerifier) !== record.codeChallenge) {
          throw new OAuthError('invalid_grant', 'PKCE code_verifier verification failed');
        }
        const grant = state.grants[record.grantId];
        const binding = state.bindings[record.bindingId];
        if (!grant || grant.revokedAt || !binding || binding.status === 'revoked' || binding.generation !== grant.generation) {
          throw new OAuthError('invalid_grant', 'Binding or grant has been revoked');
        }

        // Single-use auth code
        delete state.authCodes[codeHash];
        const nowIso = new Date(nowMs).toISOString();
        binding.lastWorkerActivityAt = nowIso;

        state.accessTokens[sha256Hex(accessToken)] = {
          grantId: grant.grantId,
          bindingId: binding.bindingId,
          workerId: binding.workerId,
          generation: binding.generation,
          clientId,
          scopes: grant.scopes,
          expiresAtMs: nowMs + ACCESS_TOKEN_TTL_MS,
        };
        state.refreshTokens[sha256Hex(refreshToken)] = {
          grantId: grant.grantId,
          bindingId: binding.bindingId,
          workerId: binding.workerId,
          generation: binding.generation,
          clientId,
          scopes: grant.scopes,
          expiresAtMs: nowMs + REFRESH_TOKEN_TTL_MS,
          rotatedAt: null,
          revokedAt: null,
        };
        store.pruneExpiredInState(state, nowMs);

        return {
          access_token: accessToken,
          token_type: 'Bearer',
          expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
          refresh_token: refreshToken,
          scope: grant.scopes.join(' '),
        };
      });
    }

    if (grantType === 'refresh_token') {
      const incoming = String(body.refresh_token || '');
      if (!incoming || !clientId) {
        throw new OAuthError('invalid_request', 'refresh_token and client_id are required');
      }
      const inHash = sha256Hex(incoming);
      const nextAccess = opaqueSecret('om_at_', 24);
      const nextRefresh = opaqueSecret('om_rt_', 24);

      return store.mutate(state => {
        const record = state.refreshTokens[inHash];
        if (!record) {
          throw new OAuthError('invalid_grant', 'Unknown refresh token');
        }
        const grant = state.grants[record.grantId];
        const binding = state.bindings[record.bindingId];
        if (record.rotatedAt) {
          // Replay of rotated refresh token -> immediately fence entire grant
          if (grant) grant.revokedAt = new Date(nowMs).toISOString();
          for (const [h, at] of Object.entries(state.accessTokens)) {
            if (at.grantId === record.grantId) delete state.accessTokens[h];
          }
          throw new OAuthError('invalid_grant', 'Refresh token replay detected; grant revoked');
        }
        if (record.revokedAt || record.expiresAtMs <= nowMs || record.clientId !== clientId ||
            !grant || grant.revokedAt || !binding || binding.status === 'revoked' ||
            binding.generation !== record.generation) {
          throw new OAuthError('invalid_grant', 'Refresh token expired or revoked');
        }

        const nowIso = new Date(nowMs).toISOString();
        record.rotatedAt = nowIso;
        binding.lastWorkerActivityAt = nowIso;

        state.accessTokens[sha256Hex(nextAccess)] = {
          grantId: grant.grantId,
          bindingId: binding.bindingId,
          workerId: binding.workerId,
          generation: binding.generation,
          clientId,
          scopes: grant.scopes,
          expiresAtMs: nowMs + ACCESS_TOKEN_TTL_MS,
        };
        state.refreshTokens[sha256Hex(nextRefresh)] = {
          grantId: grant.grantId,
          bindingId: binding.bindingId,
          workerId: binding.workerId,
          generation: binding.generation,
          clientId,
          scopes: grant.scopes,
          expiresAtMs: nowMs + REFRESH_TOKEN_TTL_MS,
          rotatedAt: null,
          revokedAt: null,
        };
        store.pruneExpiredInState(state, nowMs);

        return {
          access_token: nextAccess,
          token_type: 'Bearer',
          expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
          refresh_token: nextRefresh,
          scope: grant.scopes.join(' '),
        };
      });
    }

    throw new OAuthError('unsupported_grant_type', 'Only authorization_code and refresh_token are supported');
  }

  function revoke(body = {}, nowMs = Date.now()) {
    const tok = String(body.token || '');
    const clientId = String(body.client_id || '');
    if (!tok || !clientId) {
      throw new OAuthError('invalid_request', 'token and client_id are required');
    }
    const h = sha256Hex(tok);
    store.mutate(state => {
      const at = state.accessTokens[h];
      const rt = state.refreshTokens[h];
      const target = (at && at.clientId === clientId) ? at : (rt && rt.clientId === clientId) ? rt : null;
      if (!target) return; // RFC 7009: unknown token still returns 200
      const nowIso = new Date(nowMs).toISOString();
      if (state.grants[target.grantId]) {
        state.grants[target.grantId].revokedAt = nowIso;
      }
      for (const [k, a] of Object.entries(state.accessTokens)) {
        if (a.grantId === target.grantId) delete state.accessTokens[k];
      }
      for (const r of Object.values(state.refreshTokens)) {
        if (r.grantId === target.grantId) r.revokedAt = nowIso;
      }
    });
    return { revoked: true };
  }

  function authenticateBearer(authHeader, nowMs = Date.now()) {
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      throw new OAuthError('invalid_token', 'Bearer token required', 401);
    }
    const raw = authHeader.slice(7).trim();
    if (!raw || raw.length > 256) {
      throw new OAuthError('invalid_token', 'Invalid Bearer token', 401);
    }
    const h = sha256Hex(raw);
    const state = store.load();
    const record = state.accessTokens[h];
    if (!record || record.expiresAtMs <= nowMs) {
      throw new OAuthError('invalid_token', 'Access token invalid or expired', 401);
    }
    const grant = state.grants[record.grantId];
    const binding = state.bindings[record.bindingId];
    if (!grant || grant.revokedAt || !binding || binding.status === 'revoked' || binding.generation !== record.generation) {
      throw new OAuthError('invalid_token', 'Binding or grant has been revoked', 401);
    }
    return {
      bindingId: binding.bindingId,
      workerId: binding.workerId,
      generation: binding.generation,
      grantId: grant.grantId,
      scopes: record.scopes,
    };
  }

  return { resource, issuer, metadata, register, authorize, token, revoke, authenticateBearer };
}
