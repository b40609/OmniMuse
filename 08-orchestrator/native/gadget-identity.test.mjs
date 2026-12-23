import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { createOrchestratorHandler } from '../http.mjs';
import {
  CipherState,
  NoiseFrameDecoder,
  NoiseXXResponder,
  ServiceType,
  decodeServiceFrame,
  decodeServiceRequest,
  encodeNoiseFrames,
  encodeServiceFrame,
  encodeServiceResponse,
} from './gadget-noise.mjs';
import { detectImageMime, parseGadgetIdentityPayload, pickRenditionSize } from './gadget-identity.mjs';

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const WEBP_SYNTH = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x14, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP'),
  Buffer.from('VP8 '),
  Buffer.from([0x08, 0x00, 0x00, 0x00, 0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, 0x01, 0x00]),
]);

function encodeServerWsBinary(payload) {
  const data = Buffer.from(payload);
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x82, len]);
  } else if (len <= 65535) {
    header = Buffer.alloc(4);
    header[0] = 0x82;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x82;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, data]);
}

async function startMockMuseServer(state) {
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const bodyText = Buffer.concat(chunks).toString('utf8');
    if (req.method === 'GET' && req.url === '/fetch_vms') {
      const auth = req.headers.authorization || '';
      if (auth !== `Bearer ${state.validAccessToken}`) {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        vm_list: [{
          vm_id: state.vmId,
          vm_name: state.vmName,
          vm_ws_url: `ws://127.0.0.1:${server.address().port}/v1/noise`,
          vm_auth_token: state.vmAuthToken,
          default: true,
        }],
      }));
      return;
    }
    if (req.method === 'POST' && req.url === '/device_token/refresh') {
      const auth = req.headers.authorization || '';
      const parsed = JSON.parse(bodyText || '{}');
      if (auth === `Bearer hatch_refresh:${state.validRefreshToken}` && parsed.device_id === state.deviceId) {
        state.refreshCount += 1;
        state.validAccessToken = state.nextAccessToken;
        state.validRefreshToken = state.nextRefreshToken;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          access_token: state.validAccessToken,
          refresh_token: `hatch_refresh:${state.validRefreshToken}`,
        }));
        return;
      }
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid_refresh' }));
      return;
    }
    res.writeHead(404).end();
  });

  server.on('upgrade', (req, socket) => {
    if (req.url !== '/v1/noise' || req.headers.authorization !== `Bearer ${state.vmAuthToken}`) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    const key = req.headers['sec-websocket-key'];
    const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );

    const responder = new NoiseXXResponder();
    responder.initialize();
    let stage = 'msg1';
    let sendCipher = null;
    let recvCipher = null;
    const frameDecoder = new NoiseFrameDecoder();
    let buf = Buffer.alloc(0);

    const handleBinary = payload => {
      if (stage === 'msg1') {
        const msg2 = responder.readMessage1AndWriteMessage2(payload);
        stage = 'msg3';
        socket.write(encodeServerWsBinary(msg2));
        return;
      }
      if (stage === 'msg3') {
        responder.readMessage3(payload);
        [sendCipher, recvCipher] = responder.split();
        stage = 'transport';
        return;
      }
      const plain = recvCipher.decryptWithAd(Buffer.alloc(0), payload);
      const assembled = frameDecoder.decode(plain);
      if (assembled === null) return;
      const srvReq = decodeServiceRequest(assembled);
      const frame = decodeServiceFrame(srvReq.payload);
      assert.equal(frame.kind, 'request');
      const { path, headers } = frame.value;
      assert.equal(srvReq.service,path.startsWith('/fs/raw/') || path.startsWith('/chat/history?')
        ? ServiceType.SERVICE_DAEMON : ServiceType.SERVICE_GADGET);
      const ifNoneMatch = headers.find(h => h.key.toLowerCase() === 'if-none-match')?.value || null;
      const reply = state.onGadgetRequest(path, ifNoneMatch);
      const respFrame = encodeServiceFrame({
        streamId: frame.streamId,
        kind: 'response',
        value: {
          status: reply.status,
          headers: reply.headers || [],
          body: Buffer.isBuffer(reply.body) ? reply.body : Buffer.from(reply.body || ''),
          endBody: true,
        },
      });
      const srvResp = encodeServiceResponse({ payload: respFrame });
      for (const chunk of encodeNoiseFrames(srvResp)) {
        const ct = sendCipher.encryptWithAd(Buffer.alloc(0), chunk);
        socket.write(encodeServerWsBinary(ct));
      }
    };

    socket.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 2) {
        const opcode = buf[0] & 0x0f;
        const masked = (buf[1] & 0x80) !== 0;
        let len = buf[1] & 0x7f;
        let off = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          off = 4;
        } else if (len === 127) {
          if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2));
          off = 10;
        }
        const maskLen = masked ? 4 : 0;
        if (buf.length < off + maskLen + len) return;
        const payload = Buffer.from(buf.subarray(off + maskLen, off + maskLen + len));
        if (masked) {
          const mask = buf.subarray(off, off + 4);
          for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
        }
        buf = buf.subarray(off + maskLen + len);
        if (opcode === 0x8) {
          socket.end();
          return;
        }
        if (opcode === 0x2) handleBinary(payload);
      }
    });
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return server;
}

async function callHandler(handler, method, url, body = null) {
  const chunks = body ? [Buffer.from(JSON.stringify(body), 'utf8')] : [];
  const req = {
    method,
    url,
    headers: body ? { 'content-type': 'application/json', 'content-length': String(chunks[0].length) } : {},
    async *[Symbol.asyncIterator]() {
      for (const c of chunks) yield c;
    },
  };
  let status = 200;
  let data = '';
  const res = {
    headersSent: false,
    destroyed: false,
    writeHead(s) { status = s; this.headersSent = true; },
    end(d) { if (d) data += String(d); },
  };
  await handler(req, res);
  return { status, body: data ? JSON.parse(data) : null, raw: data };
}

test('gadget identity helpers validate magic bytes and still renditions', () => {
  assert.equal(detectImageMime(PNG_1X1), 'image/png');
  assert.equal(detectImageMime(WEBP_SYNTH), 'image/webp');
  assert.equal(detectImageMime(Buffer.from('<html>not an image</html>')), null);
  assert.equal(pickRenditionSize({ sizes: [128, 256, 512], formats: ['webp', 'jpeg'] }), 256);
  assert.equal(pickRenditionSize({ sizes: [128, 256], formats: ['jpeg'] }), 0);

  const parsed = parseGadgetIdentityPayload({
    ok: true,
    result: {
      updated_ms: 1734500000000,
      avatar: {
        image: { dark: '/api/gadget/avatar?v=1', light: '/api/gadget/avatar?v=2' },
        still_renditions: { sizes: [128, 256], formats: ['webp'] },
      },
    },
  });
  assert.equal(parsed.updatedMs, '1734500000000');
  assert.equal(parsed.avatarUrl, '/api/gadget/avatar?v=1&size=256&format=webp');
});

test('end-to-end Noise XX Gadget sync: name, avatar, refresh, ETag, corruption retention, account switch, disable', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omnimuse-gadget-'));
  const mockState = {
    validAccessToken: 'tok-v1',
    validRefreshToken: 'ref-v1',
    nextAccessToken: 'tok-v2',
    nextRefreshToken: 'ref-v2',
    deviceId: 'hatch-link:02:11:22:33:44:55',
    vmId: 'vm-alpha-001',
    vmName: 'FallbackName',
    vmAuthToken: 'vm-bearer-secret-1',
    refreshCount: 0,
    museName: '小禾',
    identityStatus: 200,
    avatarMode: 'png',
    avatarEtag: '"etag-png-1"',
    requestedPaths: [],
    onGadgetRequest(path, ifNoneMatch) {
      mockState.requestedPaths.push({ path, ifNoneMatch });
      if (mockState.missing && path==='/fs/raw/IDENTITY.md') return {status:503,body:''};
      if (path.startsWith('/fs/raw/')) return {status:200,
        body:path.endsWith('/IDENTITY.md') ? (mockState.identityFile||'Name: Muse\n') : '同步測試'};
      if (path.startsWith('/chat/history?')) return {status:200,body:JSON.stringify({ok:true,result:{chat_events:[
        {message_id:'origin',seq:3,event_name:'message.assistant',occurred_at_ms:17,display_text:'原對話第一行',payload:{text:'原對話第一行'}}
      ]}})};
      if (path === '/api/gadget/me') {
        return {
          status: 200,
          body: JSON.stringify({ ok: true, result: { muse_name: mockState.museName } }),
        };
      }
      if (path === '/api/gadget/identity') {
        if (mockState.identityStatus !== 200) {
          return { status: mockState.identityStatus, body: JSON.stringify({ ok: false }) };
        }
        return {
          status: 200,
          body: JSON.stringify({
            ok: true,
            result: {
              updated_ms: 1734500000123,
              description: '專注研究與整理',
              avatar: {
                image: { dark: '/api/gadget/avatar/still?rev=1', light: '/api/gadget/avatar/still?rev=1&mode=light' },
                still_renditions: mockState.avatarMode === 'webp' ? { sizes: [128, 256], formats: ['webp'] } : null,
              },
            },
          }),
        };
      }
      if (path.startsWith('/api/gadget/avatar/still')) {
        if (mockState.avatarMode === 'pending') return { status: 202, body: '' };
        if (mockState.avatarMode === 'corrupt') return { status: 200, body: Buffer.from('not-an-image-bytes-at-all') };
        if (ifNoneMatch && ifNoneMatch === mockState.avatarEtag) return { status: 304, body: '' };
        if (mockState.avatarMode === 'webp') {
          return { status: 200, headers: [{ key: 'ETag', value: '"etag-webp-2"' }], body: WEBP_SYNTH };
        }
        return { status: 200, headers: [{ key: 'ETag', value: mockState.avatarEtag }], body: PNG_1X1 };
      }
      return { status: 404, body: '' };
    },
  };

  const server = await startMockMuseServer(mockState);
  const apiBase = `http://127.0.0.1:${server.address().port}`;
  const handler = createOrchestratorHandler({
    dataDir: dir,
    routineTickMs: 0,
    // Pairing writes must stay in this fixture even when a service path is inherited.
    gadgetSyncOptions: { allowLoopback: true, credentialsFile: join(dir, 'gadget-credentials.json') },
    enableDefaultSourceReaders:true,
  });

  try {
    // Prepare ready owner binding for omi
    const { binding } = handler.nativeStore.createPairing({ workerId: 'omi', workerLabel: 'Omi' });
    handler.nativeStore.mutate(s => Object.assign(s.bindings[binding.bindingId], {
      paired: true,
      status: 'ready',
      backgroundReplyVerified: true,
      lastSignalAt: new Date().toISOString(),
    }));

    // 1. Configure official Gadget pairing & sync immediately (also verifies no secret leak in HTTP status or ledger)
    const pairRes = await callHandler(handler, 'POST', '/operator/api/native/gadget-pairing', {
      workerId: 'omi',
      syncNow: true,
      pairing: {
        access_token: 'tok-v1',
        refresh_token: 'hatch_refresh:ref-v1',
        device_id: mockState.deviceId,
        preferred_vm_id: mockState.vmId,
        api_url_v2: apiBase,
      },
    });
    assert.equal(pairRes.status, 200);
    assert.equal(pairRes.body.ok, true);
    assert.equal(pairRes.body.syncResult.ok, true);
    assert.equal(pairRes.body.syncResult.nameSynced, true);
    assert.equal(pairRes.body.syncResult.avatarSynced, true);
    assert.equal(pairRes.body.syncResult.avatarStatus, 'updated');

    const who={workerId:'omi',bindingId:binding.bindingId};
    const post=(path,data={})=>callHandler(handler,'POST','/operator/api/'+path,{...who,...data});
    const initial=await post('native/brain-sync');
    assert.equal(initial.body.okCount,10);
    const record=()=>handler.gadgetBrain.readFile(who.bindingId,'IDENTITY.md');
    const prepared=await post('native/brain-learn',{action:'prepare-update',kind:'identity-name',
      expectedHash:record().sha256,line:1,value:'New'});
    assert.equal(prepared.status,200);
    const change=prepared.body.prepared;
    assert.equal(handler.gadgetBrain.readFile(who.bindingId,change.targetPath,change.backupId).content,'Name: Muse\n');
    mockState.identityFile='Name: New\n';
    assert.equal((await post('native/brain-sync')).status,200);
    assert.equal(record().sha256,change.afterHash);
    assert.equal((await post('native/brain-learn',{action:'prepare-update',kind:'identity-name',
      expectedHash:change.expectedHash,line:1,value:'Other'})).status,400);
    mockState.missing=true;
    const partial=await post('native/brain-sync');
    assert.equal(partial.body.error,'brain-incomplete');
    assert.equal(record().sha256,change.afterHash);
    mockState.missing=false;
    const history={source:'muse',kind:'history',days:null};
    const views=await post('sources',{action:'list',...history});
    assert.equal(views.body.items[0].id,'origin');
    const found=await post('sources',{action:'read',...history,id:'origin',version:views.body.items[0].version});
    assert.equal(found.body.text,'原對話第一行');

    const statusRes = await callHandler(handler, 'GET', '/operator/api/status');
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.raw.includes('tok-v1'), false, 'access_token must never appear in status');
    assert.equal(statusRes.raw.includes('ref-v1'), false, 'refresh_token must never appear in status');
    assert.equal(statusRes.raw.includes(mockState.vmAuthToken), false, 'vm_auth_token must never appear in status');
    assert.equal(statusRes.body.gadgetIdentity.omi.configured, true);

    const profile1 = statusRes.body.ownerProfiles[binding.bindingId];
    assert.equal(profile1.name, '小禾');
    assert.equal(profile1.description, '專注研究與整理');
    assert.ok(profile1.avatar.startsWith('data:image/png;base64,'));
    const omiBinding1 = statusRes.body.nativeBindings.find(b => b.bindingId === binding.bindingId);
    assert.ok(omiBinding1.identityKey);

    // 2. ETag 304 retains existing image without redownloading
    const res304 = await callHandler(handler, 'POST', '/operator/api/native/sync-profile', {
      workerId: 'omi',
      bindingId: binding.bindingId,
    });
    assert.equal(res304.status, 200);
    assert.equal(res304.body.avatarStatus, 'unchanged');
    assert.equal(handler.nativeStore.ownerProfiles()[binding.bindingId].avatar, profile1.avatar);

    // 3. Rename & avatar change to WebP + rendition query
    mockState.museName = '阿禾';
    mockState.avatarMode = 'webp';
    const resUpdated = await callHandler(handler, 'POST', '/operator/api/native/sync-profile', {
      workerId: 'omi',
      bindingId: binding.bindingId,
    });
    assert.equal(resUpdated.status, 200);
    assert.equal(resUpdated.body.avatarStatus, 'updated');
    const profile2 = handler.nativeStore.ownerProfiles()[binding.bindingId];
    assert.equal(profile2.name, '阿禾');
    assert.ok(profile2.avatar.startsWith('data:image/webp;base64,'));
    assert.ok(mockState.requestedPaths.some(r => r.path.includes('size=256&format=webp')));

    // 4. 202 Pending & corrupt bytes must preserve the last valid personal image
    mockState.avatarMode = 'pending';
    const resPending = await callHandler(handler, 'POST', '/operator/api/native/sync-profile', {
      workerId: 'omi',
      bindingId: binding.bindingId,
    });
    assert.equal(resPending.status, 200);
    assert.equal(resPending.body.avatarStatus, 'pending');
    assert.equal(handler.nativeStore.ownerProfiles()[binding.bindingId].avatar, profile2.avatar);

    mockState.avatarMode = 'corrupt';
    const resCorrupt = await callHandler(handler, 'POST', '/operator/api/native/sync-profile', {
      workerId: 'omi',
      bindingId: binding.bindingId,
    });
    assert.equal(resCorrupt.status, 200);
    assert.equal(resCorrupt.body.avatarStatus, 'retained-previous');
    assert.equal(handler.nativeStore.ownerProfiles()[binding.bindingId].avatar, profile2.avatar);

    // 5. Expired access_token triggers single-attempt /device_token/refresh and succeeds
    mockState.validAccessToken = 'expired-on-server';
    mockState.avatarMode = 'webp';
    const resRefreshed = await callHandler(handler, 'POST', '/operator/api/native/sync-profile', {
      workerId: 'omi',
      bindingId: binding.bindingId,
    });
    assert.equal(resRefreshed.status, 200);
    assert.equal(mockState.refreshCount, 1);
    const savedCreds = JSON.parse(readFileSync(join(dir, 'gadget-credentials.json'), 'utf8'));
    assert.equal(savedCreds.workers.omi.access_token, 'tok-v2');

    // 6a. When preferred_vm_id no longer matches any VM on account, refuse fallback to another VM (502)
    mockState.vmId = 'vm-different-999';
    mockState.museName = '冒充者';
    const resMissingPreferred = await callHandler(handler, 'POST', '/operator/api/native/sync-profile', {
      workerId: 'omi',
      bindingId: binding.bindingId,
    });
    assert.equal(resMissingPreferred.status, 502);
    assert.equal(resMissingPreferred.body.error, 'gadget-vm-unavailable');
    assert.equal(handler.nativeStore.ownerProfiles()[binding.bindingId].name, '阿禾');

    // 6b. Even if credentials explicitly point to another VM for the same binding, confirmIdentity rejects with 409 identity-changed
    await callHandler(handler, 'POST', '/operator/api/native/gadget-pairing', {
      workerId: 'omi',
      pairing: {
        access_token: 'tok-v2',
        preferred_vm_id: 'vm-different-999',
        api_url_v2: apiBase,
      },
    });
    const resChanged = await callHandler(handler, 'POST', '/operator/api/native/sync-profile', {
      workerId: 'omi',
      bindingId: binding.bindingId,
    });
    assert.equal(resChanged.status, 409);
    assert.equal(resChanged.body.error, 'identity-changed');
    assert.equal(handler.nativeStore.ownerProfiles()[binding.bindingId].name, '阿禾');

    // 7. Disabling profile sync clears data and blocks subsequent sync attempts
    mockState.vmId = 'vm-alpha-001';
    const syncedAt = handler.nativeStore.ownerProfiles()[binding.bindingId].syncedAt;
    const disableRes = await callHandler(handler, 'POST', '/operator/api/native/profile-sync', {
      workerId: 'omi',
      bindingId: binding.bindingId,
      enabled: false,
      previous: syncedAt,
      confirm: true,
    });
    assert.equal(disableRes.status, 200);
    const syncWhileDisabled = await callHandler(handler, 'POST', '/operator/api/native/sync-profile', {
      workerId: 'omi',
      bindingId: binding.bindingId,
    });
    assert.equal(syncWhileDisabled.status, 409);
    assert.equal(syncWhileDisabled.body.error, 'profile-sync-disabled');

    // 8. Missing gadget.identity.read scope on a fresh binding reports scopeMissing honestly without fake avatar
    const { binding: b2 } = handler.nativeStore.createPairing({ workerId: 'muse-trial', workerLabel: 'Trial' });
    handler.nativeStore.mutate(s => Object.assign(s.bindings[b2.bindingId], {
      paired: true,
      status: 'ready',
      backgroundReplyVerified: true,
      lastSignalAt: new Date().toISOString(),
    }));
    mockState.vmId = 'vm-beta-002';
    mockState.museName = '麻糬原名';
    mockState.identityStatus = 403;
    const scopeRes = await callHandler(handler, 'POST', '/operator/api/native/gadget-pairing', {
      workerId: 'muse-trial',
      syncNow: true,
      pairing: {
        access_token: 'tok-v2',
        preferred_vm_id: 'vm-beta-002',
        api_url_v2: apiBase,
      },
    });
    assert.equal(scopeRes.status, 200);
    assert.equal(scopeRes.body.syncResult.ok, true);
    assert.equal(scopeRes.body.syncResult.nameSynced, true);
    assert.equal(scopeRes.body.syncResult.avatarSynced, false);
    assert.equal(scopeRes.body.syncResult.scopeMissing, true);
    assert.equal(scopeRes.body.syncResult.avatarStatus, 'missing-identity-scope');
    assert.equal(handler.nativeStore.ownerProfiles()[b2.bindingId].name, '麻糬原名');
    assert.equal(handler.nativeStore.ownerProfiles()[b2.bindingId].avatar, undefined);

    // 9. Reject disallowed api_url_v2 and noise_host at pairing time (SSRF protection)
    const evilUrlRes = await callHandler(handler, 'POST', '/operator/api/native/gadget-pairing', {
      workerId: 'omi',
      pairing: { access_token: 'tok-x', api_url_v2: 'https://evil.example' },
    });
    assert.equal(evilUrlRes.status, 400);
    assert.equal(evilUrlRes.body.error, 'invalid-gadget-pairing');
    const evilHostRes = await callHandler(handler, 'POST', '/operator/api/native/gadget-pairing', {
      workerId: 'omi',
      pairing: { access_token: 'tok-x', noise_host: 'evil.example' },
    });
    assert.equal(evilHostRes.status, 400);
    assert.equal(evilHostRes.body.error, 'invalid-gadget-pairing');
  } finally {
    handler.stopTimers?.();
    await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CipherState rejects tampered ciphertext and poisons state', () => {
  const key = Buffer.alloc(32, 7);
  const enc = new CipherState();
  const dec = new CipherState();
  enc.initializeKey(key);
  dec.initializeKey(key);
  const ct = enc.encryptWithAd(Buffer.from('ad'), Buffer.from('hello'));
  const tampered = Buffer.from(ct);
  tampered[0] ^= 0xff;
  assert.throws(() => dec.decryptWithAd(Buffer.from('ad'), tampered), /decrypt failed/);
  assert.throws(() => dec.decryptWithAd(Buffer.from('ad'), ct), /poisoned/);
});

test('side chat: paired adapter checks owner before transport and again before sending',async()=>{
  const {pairedSender,sideChatOptions,sdkSender}=await import('./side-chats.mjs');
  const vmId='synthetic',sessionId='09a0fceb-325f-4d4c-90c6-ff0011223344';
  const binding={workerId:'omi',identityKey:createHash('sha256').update(JSON.stringify(['owner','meta-muse-gadget',vmId])).digest('hex')};
  const store={getWorker:()=>({preferred_vm_id:vmId,device_id:'hatch-link:00:11:22:33:44:55',noise_host:'test.muse.ai'})};
  let valid=true,closed=0;
  const posts=[];
  const send=pairedSender(store,{
    lookup:async()=>({ok:true,vm:{vmId}}),
    connect:async()=>({close:()=>closed++}),
    open:async()=>({request:async req=>{
      assert.equal(req.path,'/chat/stream');
      assert.equal(req.method,'POST');
      posts.push(JSON.parse(req.body.toString()));
      return {status:200,body:Buffer.from('{"ok":true}')};
    }})
  });
  const input={binding,sessionId,message:'synthetic',valid:()=>valid};
  await send(input);
  assert.deepEqual(posts,[{message:'synthetic',session_id:sessionId,output_modality:'text',device_id:'gadget-334455'}]);
  await assert.rejects(send({...input,binding:{...binding,identityKey:'wrong'}}));
  let checks=0;
  await assert.rejects(send({...input,valid:()=>++checks<5}));
  assert.equal(closed,2);assert.equal(posts.length,1);
  const worker=store.getWorker();
  store.getWorker=()=>worker;
  worker.device_id='gadget-a1b2c3';
  await send(input);
  assert.equal(posts[1].device_id,worker.device_id);
  await assert.rejects(send({...input,binding:{...binding,identityKey:'wrong'}}),/unverified-device/);
  for (const bad of ['gadget-', 'gadget-abcdeX', 'gadget-a1b2c3-extra', null, ['gadget-a1b2c3']]) {
    worker.device_id=bad;
    await assert.rejects(send(input),/unverified-device/);
  }
  assert.equal(posts.length,2);
  assert.deepEqual(sideChatOptions({}),{});
  assert.throws(()=>sideChatOptions({OMNIMUSE_GADGET_CLI:'relative'}));
  await sdkSender(process.execPath,async(path,args,opts)=>{
    assert.deepEqual(args,['send-user-msg','--session-id',sessionId,'synthetic']);
    assert.equal(opts.shell,false);
  })(input);
});

test('side chat: a delivered message is confirmed by the documented 2xx acknowledgement',async()=>{
  const {pairedSender}=await import('./side-chats.mjs');
  const vmId='synthetic';
  const binding={workerId:'omi',identityKey:createHash('sha256').update(JSON.stringify(['owner','meta-muse-gadget',vmId])).digest('hex')};
  const store={getWorker:()=>({preferred_vm_id:vmId,device_id:'gadget-a1b2c3',noise_host:'test.muse.ai'})};
  const reply=(status,body)=>pairedSender(store,{
    lookup:async()=>({ok:true,vm:{vmId}}),connect:async()=>({close(){}}),
    open:async()=>({request:async()=>({status,body:Buffer.from(body)})}),
  })({binding,sessionId:'09a0fceb-325f-4d4c-90c6-ff0011223344',message:'synthetic',valid:()=>true});
  // Both forms appear in muse-gadget-sdk, beken/components/mg_chat/host/test_chat.c.
  await reply(200,'{"result":{"message_id":"u1","reply_to_message_id":""}}');
  await reply(200,'{"message_id":"u2"}');
  await reply(202,'{"message_id":"u3"}');
  await reply(200,'{"ok":true}');
  for (const [status,body] of [[200,'{}'],[200,''],[200,'<html>'],[200,'null'],[200,'{"message_id":""}'],
    [200,'{"ok":false,"message_id":"u4"}'],[200,'{"error":"busy","message_id":"u5"}'],[500,'{"message_id":"u6"}']])
    await assert.rejects(reply(status,body),error=>error.message==='unconfirmed' && error.httpStatus===status);
});

test('side chat: expired device token is renewed once, other lookup failures never renew',async()=>{
  const {pairedSender}=await import('./side-chats.mjs');
  const vmId='synthetic',sessionId='09a0fceb-325f-4d4c-90c6-ff0011223344';
  const binding={workerId:'omi',identityKey:createHash('sha256').update(JSON.stringify(['owner','meta-muse-gadget',vmId])).digest('hex')};
  const setup=({good,renewed,denied={ok:false,authFailed:true,status:401},onLookup,onRenew})=>{
    const worker={preferred_vm_id:vmId,device_id:'gadget-a1b2c3',noise_host:'test.muse.ai',
      access_token:'old',refresh_token:'refresh-old',sdk_token:'sdk'};
    const log={lookups:[],refreshes:[],posts:0,outcomes:[]};
    const store={getWorker:()=>({...worker}),updateCacheMeta:(_id,patch)=>Object.assign(worker,patch)};
    const send=pairedSender(store,{
      lookup:async({accessToken})=>{
        log.lookups.push(accessToken);
        onLookup?.(worker);
        return accessToken===good ? {ok:true,vm:{vmId}} : denied;
      },
      refresh:async request=>{ log.refreshes.push(request); await onRenew?.(worker); return renewed; },
      onRefresh:event=>log.outcomes.push(event),
      connect:async()=>({close(){}}),
      open:async()=>({request:async()=>{ log.posts++; return {status:200,body:Buffer.from('{"ok":true}')}; }}),
    });
    return {worker,log,run:(valid=()=>true)=>send({binding,sessionId,message:'synthetic',valid})};
  };
  const tokens={ok:true,access_token:'new',refresh_token:'refresh-new'};

  const expired=setup({good:'new',renewed:tokens});
  await expired.run();
  assert.deepEqual(expired.log.lookups,['old','new']);
  assert.equal(expired.log.refreshes.length,1);
  assert.equal(expired.log.refreshes[0].refreshToken,'refresh-old');
  assert.equal(expired.log.refreshes[0].deviceId,'gadget-a1b2c3');
  assert.deepEqual([expired.worker.access_token,expired.worker.refresh_token],['new','refresh-new']);
  assert.equal(expired.log.posts,1);
  await expired.run();
  assert.equal(expired.log.refreshes.length,1);

  const rejected=setup({good:'never',renewed:{ok:false,status:401}});
  await assert.rejects(rejected.run(),/^Error: auth-rejected$/);
  assert.equal(rejected.worker.access_token,'old');
  assert.equal(rejected.log.posts,0);

  const stillRejected=setup({good:'never',renewed:tokens});
  await assert.rejects(stillRejected.run(),/^Error: auth-rejected$/);
  assert.equal(stillRejected.log.refreshes.length,1);

  const outage=setup({good:'never',renewed:tokens,denied:{ok:false,authFailed:false,status:503}});
  await assert.rejects(outage.run(),/^Error: lookup-unavailable$/);
  assert.equal(outage.log.refreshes.length,0);

  // Another sync renewed the pair while this lookup was in flight.
  const raced=setup({good:'new',renewed:tokens,onLookup:w=>{ w.access_token='new'; }});
  await raced.run();
  assert.equal(raced.log.refreshes.length,0);

  const repaired=setup({good:'new',renewed:tokens,onLookup:w=>{ w.device_id='gadget-ffffff'; }});
  await assert.rejects(repaired.run(),/^Error: binding-changed$/);
  assert.equal(repaired.log.refreshes.length,0);

  assert.deepEqual(expired.log.outcomes,[{worker:'omi',outcome:'renewed'}]);
  assert.deepEqual(rejected.log.outcomes,[{worker:'omi',outcome:'rejected'}]);

  // Parallel chats share one renewal. A second one would replay a rotated token.
  const parallel=setup({good:'new',renewed:tokens,onRenew:()=>new Promise(r=>setTimeout(r,20))});
  await Promise.all([parallel.run(),parallel.run()]);
  assert.equal(parallel.log.refreshes.length,1);
  assert.equal(parallel.log.posts,2);

  // Neither an outage nor a server error says the pairing was rejected.
  for (const broken of [{onRenew:()=>{ throw new TypeError('fetch failed: secret'); }},{renewed:{ok:false,status:503}}]) {
    const offline=setup({good:'new',renewed:tokens,...broken});
    await assert.rejects(offline.run(),/^Error: lookup-unavailable$/);
    assert.deepEqual(offline.log.outcomes,[{worker:'omi',outcome:'unreachable'}]);
    assert.equal(offline.worker.refresh_token,'refresh-old');
  }

  // Paired again while the renewal was in flight: the new device keeps its own tokens.
  const repairedLate=setup({good:'new',renewed:tokens,
    onRenew:w=>Object.assign(w,{device_id:'gadget-ffffff',access_token:'other',refresh_token:'refresh-other'})});
  await assert.rejects(repairedLate.run(),/^Error: binding-changed$/);
  assert.deepEqual([repairedLate.worker.access_token,repairedLate.worker.refresh_token],['other','refresh-other']);
  assert.equal(repairedLate.log.posts,0);

  // Renewed by another sync meanwhile: keep and use that pair.
  const superseded=setup({good:'theirs',renewed:tokens,
    onRenew:w=>Object.assign(w,{access_token:'theirs',refresh_token:'refresh-theirs'})});
  await superseded.run();
  assert.deepEqual([superseded.worker.access_token,superseded.worker.refresh_token],['theirs','refresh-theirs']);

  // The attempt expired during the renewal. Nothing is sent, but the rotated pair must survive.
  let live=true;
  const lapsed=setup({good:'new',renewed:tokens,onRenew:()=>{ live=false; }});
  await assert.rejects(lapsed.run(()=>live),/^Error: binding-changed$/);
  assert.equal(lapsed.log.posts,0);
  assert.equal(lapsed.worker.refresh_token,'refresh-new');

  let checks=0;
  const withdrawn=setup({good:'new',renewed:tokens});
  await assert.rejects(withdrawn.run(()=>++checks<2),/^Error: binding-changed$/);
  assert.equal(withdrawn.log.refreshes.length,0);
});

test('side chat: only a refused upgrade is retried and the message is posted once',async()=>{
  const {pairedSender}=await import('./side-chats.mjs');
  const vmId='synthetic';
  const binding={workerId:'omi',identityKey:createHash('sha256').update(JSON.stringify(['owner','meta-muse-gadget',vmId])).digest('hex')};
  const store={getWorker:()=>({preferred_vm_id:vmId,device_id:'gadget-a1b2c3',noise_host:'test.muse.ai'})};
  const refused=httpStatus=>Object.assign(Error('WebSocket rejected'),{httpStatus});
  const run=async({upgrades=[],openError,postError,reply='{"message_id":"u1"}',valid=()=>true,onConnect,suspended})=>{
    const log={connects:0,closed:0,posts:0,refused:[],budgets:[]};
    const send=pairedSender(store,{retryDelays:[0,0,0],onRefused:event=>log.refused.push(event),
      lookup:async()=>({ok:true,vm:{vmId,...(suspended?{suspended}:{})}}),
      connect:async(_url,_headers,{timeoutMs})=>{
        log.budgets.push(timeoutMs);
        const failure=upgrades[log.connects++];
        onConnect?.(log.connects);
        if (failure) throw failure;
        return {close:()=>log.closed++};
      },
      open:async()=>{
        if (openError) throw openError;
        return {request:async()=>{ log.posts++; if (postError) throw postError; return {status:200,body:Buffer.from(reply)}; }};
      }});
    try { await send({binding,sessionId:'09a0fceb-325f-4d4c-90c6-ff0011223344',message:'synthetic',valid}); }
    catch (error) { log.error=error; }
    return log;
  };

  const recovered=await run({upgrades:[refused(502),refused(503),refused(504)]});
  assert.equal(recovered.error,undefined);
  assert.deepEqual([recovered.connects,recovered.posts,recovered.closed],[4,1,1]);
  assert.deepEqual(recovered.refused,[502,503,504].map(httpStatus=>({worker:'omi',httpStatus,suspended:false})));
  assert.ok(recovered.budgets.every(ms=>ms>0 && ms<=8000));

  const down=await run({upgrades:Array(9).fill(refused(502))});
  assert.deepEqual([down.error.httpStatus,down.connects,down.posts],[502,4,0]);

  // A suspended host ends the retries at its first 502. Other refusals still retry.
  const asleep=await run({suspended:true,upgrades:Array(9).fill(refused(502))});
  assert.equal(asleep.error.message,'muse-suspended');
  assert.deepEqual([asleep.connects,asleep.posts],[1,0]);
  assert.deepEqual(asleep.refused,[{worker:'omi',httpStatus:502,suspended:true}]);
  const stale=await run({suspended:true,upgrades:[refused(503)]});
  assert.deepEqual([stale.error,stale.connects,stale.posts],[undefined,2,1]);

  for (const failure of [refused(401),refused(403),refused(500),Error('WebSocket upgrade timed out')]) {
    const once=await run({upgrades:[failure]});
    assert.equal(once.error,failure);
    assert.deepEqual([once.connects,once.posts],[1,0]);
  }

  // Past the upgrade the message may have arrived, so nothing is sent again.
  for (const late of [{openError:refused(502)},{postError:refused(502)},{reply:'{}'}]) {
    const once=await run(late);
    assert.ok(once.error);
    assert.deepEqual([once.connects,once.posts,once.closed],[1,late.openError?0:1,1]);
  }

  // Work withdrawn or claimed while waiting is never sent.
  // A suspended host changes nothing here: the withdrawal comes first.
  for (const suspended of [false,true]) for (const [refusals,connects,closed] of [[1,1,0],[0,1,1]]) {
    let live=true;
    const gone=await run({suspended,upgrades:Array(refusals).fill(refused(502)),valid:()=>live,onConnect:()=>{ live=false; }});
    assert.equal(gone.error.message,'attempt-changed');
    assert.deepEqual([gone.connects,gone.posts,gone.closed],[connects,0,closed]);
  }
});
