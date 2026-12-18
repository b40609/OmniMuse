// Pure Node.js implementation of Meta Muse Gadget Noise_XX_25519_AESGCM_SHA256
// and Protobuf service framing (compatible with facebookincubator/muse-gadget-sdk).
// Zero external dependencies.

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

export const PROTOCOL_NAME = Buffer.from('Noise_XX_25519_AESGCM_SHA256', 'ascii');
export const DH_KEY_LEN = 32;
export const AEAD_TAG_LEN = 16;
export const MIN_MSG2_LEN = DH_KEY_LEN + (DH_KEY_LEN + AEAD_TAG_LEN) + AEAD_TAG_LEN;
export const MIN_MSG3_LEN = DH_KEY_LEN + AEAD_TAG_LEN + AEAD_TAG_LEN;
export const MAX_CHUNK_PAYLOAD = 65489;
export const MAX_TOTAL_CHUNKS = 256;
export const MAX_ASSEMBLY_BYTES = 16 * 1024 * 1024;

export const ServiceType = Object.freeze({
  SERVICE_DAEMON: 0,
  SERVICE_SENTINEL: 1,
  SERVICE_VAULT: 2,
  SERVICE_AUTHD: 3,
  SERVICE_GADGET: 6,
});

const X25519_SPKI_PREFIX = Buffer.from('302a300506032b656e032100', 'hex');
const X25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b656e04220420', 'hex');
const ALL_ZEROS_32 = Buffer.alloc(32);

const X25519_LOW_ORDER_POINTS = [
  Buffer.alloc(32),
  Buffer.concat([Buffer.from([1]), Buffer.alloc(31)]),
  Buffer.from([
    0xe0, 0xeb, 0x7a, 0x7c, 0x3b, 0x41, 0xb8, 0xae,
    0x16, 0x56, 0xe3, 0xfa, 0xf1, 0x9f, 0xc4, 0x6a,
    0xda, 0x09, 0x8d, 0xeb, 0x9c, 0x32, 0xb1, 0xfd,
    0x86, 0x62, 0x05, 0x16, 0x5f, 0x49, 0xb8, 0x00,
  ]),
  Buffer.from([
    0x5f, 0x9c, 0x95, 0xbc, 0xa3, 0x50, 0x8c, 0x24,
    0xb1, 0xd0, 0xb1, 0x55, 0x9c, 0x83, 0xef, 0x5b,
    0x04, 0x44, 0x5c, 0xc4, 0x58, 0x1c, 0x8e, 0x86,
    0xd8, 0x22, 0x4e, 0xdd, 0xd0, 0x9f, 0x11, 0x57,
  ]),
  Buffer.from([
    0xec, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f,
  ]),
  Buffer.from([
    0xed, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f,
  ]),
  Buffer.from([
    0xee, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f,
  ]),
];

export class NoiseProtocolError extends Error {
  constructor(message) {
    super(message);
    this.name = 'NoiseProtocolError';
  }
}

function hmacSha256(key, data) {
  return createHmac('sha256', key).update(data).digest();
}

function hkdf2(chainingKey, ikm) {
  const tempKey = hmacSha256(chainingKey, ikm);
  const out1 = hmacSha256(tempKey, Buffer.from([1]));
  const out2 = hmacSha256(tempKey, Buffer.concat([out1, Buffer.from([2])]));
  return [out1, out2];
}

function buildNonceIv(nonce) {
  if (typeof nonce !== 'bigint' || nonce < 0n || nonce > 0xffffffffffffffffn) {
    throw new NoiseProtocolError('nonce outside uint64 range');
  }
  const iv = Buffer.alloc(12);
  iv.writeBigUInt64BE(nonce, 4);
  return iv;
}

function generateX25519KeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('x25519');
  const spki = publicKey.export({ format: 'der', type: 'spki' });
  const rawPublic = spki.subarray(spki.length - DH_KEY_LEN);
  return { privateKey, publicKeyBytes: Buffer.from(rawPublic) };
}

export function x25519KeyPairFromRawPrivate(rawPrivate) {
  const privBuf = Buffer.from(rawPrivate);
  if (privBuf.length !== DH_KEY_LEN) throw new NoiseProtocolError('invalid x25519 private key length');
  const privateKey = createPrivateKey({
    key: Buffer.concat([X25519_PKCS8_PREFIX, privBuf]),
    format: 'der',
    type: 'pkcs8',
  });
  const spki = createPublicKey(privateKey).export({ format: 'der', type: 'spki' });
  return { privateKey, publicKeyBytes: Buffer.from(spki.subarray(spki.length - DH_KEY_LEN)) };
}

function x25519Dh(privateKey, publicKeyBytes) {
  const pub = Buffer.from(publicKeyBytes);
  if (pub.length !== DH_KEY_LEN) throw new NoiseProtocolError('x25519: invalid public key length');
  for (const low of X25519_LOW_ORDER_POINTS) {
    if (timingSafeEqual(pub, low)) throw new NoiseProtocolError('x25519: rejected low-order public key');
  }
  const publicKey = createPublicKey({
    key: Buffer.concat([X25519_SPKI_PREFIX, pub]),
    format: 'der',
    type: 'spki',
  });
  const shared = diffieHellman({ privateKey, publicKey });
  if (timingSafeEqual(shared, ALL_ZEROS_32)) {
    throw new NoiseProtocolError('x25519: DH produced all-zeros output');
  }
  return shared;
}

export class CipherState {
  constructor() {
    this._key = null;
    this._nonce = 0n;
    this._poisoned = false;
  }

  _assertAlive() {
    if (this._poisoned) throw new NoiseProtocolError('CipherState: poisoned after prior failure');
  }

  initializeKey(key) {
    this._assertAlive();
    const raw = Buffer.from(key);
    if (raw.length !== 32) throw new NoiseProtocolError('CipherState: AES-GCM key must be 32 bytes');
    this._key = raw;
    this._nonce = 0n;
  }

  _nextNonce() {
    if (this._nonce >= BigInt(Number.MAX_SAFE_INTEGER)) {
      this._poisoned = true;
      throw new NoiseProtocolError('CipherState: nonce exhausted');
    }
    const current = this._nonce;
    this._nonce += 1n;
    return current;
  }

  encryptWithAd(ad, plaintext) {
    this._assertAlive();
    const pt = Buffer.from(plaintext);
    if (!this._key) return pt;
    const nonce = this._nextNonce();
    try {
      const cipher = createCipheriv('aes-256-gcm', this._key, buildNonceIv(nonce));
      cipher.setAAD(Buffer.from(ad));
      const enc = cipher.update(pt);
      const fin = cipher.final();
      const tag = cipher.getAuthTag();
      return Buffer.concat([enc, fin, tag]);
    } catch (err) {
      this._poisoned = true;
      throw new NoiseProtocolError(`CipherState: encrypt failed: ${err.message}`);
    }
  }

  decryptWithAd(ad, ciphertext) {
    this._assertAlive();
    const ct = Buffer.from(ciphertext);
    if (!this._key) return ct;
    if (ct.length < AEAD_TAG_LEN) {
      this._poisoned = true;
      throw new NoiseProtocolError('CipherState: ciphertext shorter than tag');
    }
    const nonce = this._nextNonce();
    try {
      const body = ct.subarray(0, ct.length - AEAD_TAG_LEN);
      const tag = ct.subarray(ct.length - AEAD_TAG_LEN);
      const decipher = createDecipheriv('aes-256-gcm', this._key, buildNonceIv(nonce));
      decipher.setAAD(Buffer.from(ad));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(body), decipher.final()]);
    } catch {
      this._poisoned = true;
      throw new NoiseProtocolError('CipherState: decrypt failed');
    }
  }
}

class SymmetricState {
  constructor() {
    this._ck = Buffer.alloc(32);
    this._h = Buffer.alloc(32);
    this._cipher = new CipherState();
  }

  initialize() {
    const padded = Buffer.alloc(32);
    PROTOCOL_NAME.copy(padded, 0);
    this._h = padded;
    this._ck = Buffer.from(padded);
    this.mixHash(Buffer.alloc(0));
  }

  mixHash(data) {
    this._h = createHash('sha256').update(this._h).update(data).digest();
  }

  mixKey(ikm) {
    const [ck, tempK] = hkdf2(this._ck, ikm);
    this._ck = ck;
    this._cipher = new CipherState();
    this._cipher.initializeKey(tempK);
  }

  encryptAndHash(plaintext) {
    const ct = this._cipher.encryptWithAd(this._h, plaintext);
    this.mixHash(ct);
    return ct;
  }

  decryptAndHash(ciphertext) {
    const pt = this._cipher.decryptWithAd(this._h, ciphertext);
    this.mixHash(ciphertext);
    return pt;
  }

  split() {
    const [k1, k2] = hkdf2(this._ck, Buffer.alloc(0));
    this._ck = Buffer.alloc(32);
    this._h = Buffer.alloc(32);
    const c1 = new CipherState();
    c1.initializeKey(k1);
    const c2 = new CipherState();
    c2.initializeKey(k2);
    return [c1, c2];
  }
}

export class NoiseXXInitiator {
  constructor() {
    this._ss = new SymmetricState();
    this._e = null;
    this._s = null;
    this._re = null;
    this._rs = null;
    this._phase = 'created';
  }

  initialize() {
    if (this._phase !== 'created') throw new NoiseProtocolError('NoiseXX: wrong phase');
    this._ss.initialize();
    this._phase = 'initialized';
  }

  writeMessage1() {
    if (this._phase !== 'initialized') throw new NoiseProtocolError('NoiseXX: wrong phase');
    try {
      this._e = generateX25519KeyPair();
      this._ss.mixHash(this._e.publicKeyBytes);
      this._ss.encryptAndHash(Buffer.alloc(0));
      this._phase = 'msg1_sent';
      return this._e.publicKeyBytes;
    } catch (err) {
      this._phase = 'dead';
      throw err;
    }
  }

  readMessage2(msg) {
    if (this._phase !== 'msg1_sent') throw new NoiseProtocolError('NoiseXX: wrong phase');
    const buf = Buffer.from(msg);
    if (buf.length < MIN_MSG2_LEN) {
      this._phase = 'dead';
      throw new NoiseProtocolError('NoiseXX: message 2 too short');
    }
    try {
      let off = 0;
      this._re = buf.subarray(off, off + DH_KEY_LEN);
      this._ss.mixHash(this._re);
      off += DH_KEY_LEN;

      const ee = x25519Dh(this._e.privateKey, this._re);
      this._ss.mixKey(ee);

      this._rs = this._ss.decryptAndHash(buf.subarray(off, off + DH_KEY_LEN + AEAD_TAG_LEN));
      off += DH_KEY_LEN + AEAD_TAG_LEN;

      const es = x25519Dh(this._e.privateKey, this._rs);
      this._ss.mixKey(es);

      const payload = this._ss.decryptAndHash(buf.subarray(off));
      this._phase = 'msg2_read';
      return payload;
    } catch (err) {
      this._phase = 'dead';
      throw err;
    }
  }

  writeMessage3() {
    if (this._phase !== 'msg2_read') throw new NoiseProtocolError('NoiseXX: wrong phase');
    try {
      this._s = generateX25519KeyPair();
      const encS = this._ss.encryptAndHash(this._s.publicKeyBytes);
      const se = x25519Dh(this._s.privateKey, this._re);
      this._ss.mixKey(se);
      const encPayload = this._ss.encryptAndHash(Buffer.alloc(0));
      this._phase = 'msg3_sent';
      return Buffer.concat([encS, encPayload]);
    } catch (err) {
      this._phase = 'dead';
      throw err;
    }
  }

  split() {
    if (this._phase !== 'msg3_sent') throw new NoiseProtocolError('NoiseXX: wrong phase');
    this._phase = 'split';
    this._e = null;
    this._s = null;
    this._re = null;
    return this._ss.split();
  }
}

export class NoiseXXResponder {
  constructor(payload = Buffer.alloc(0)) {
    this._ss = new SymmetricState();
    this._e = null;
    this._s = null;
    this._re = null;
    this._payload = Buffer.from(payload);
    this._phase = 'created';
  }

  initialize() {
    if (this._phase !== 'created') throw new NoiseProtocolError('NoiseXX: wrong phase');
    this._ss.initialize();
    this._phase = 'initialized';
  }

  readMessage1AndWriteMessage2(msg1) {
    if (this._phase !== 'initialized') throw new NoiseProtocolError('NoiseXX: wrong phase');
    const buf = Buffer.from(msg1);
    if (buf.length < DH_KEY_LEN) {
      this._phase = 'dead';
      throw new NoiseProtocolError('NoiseXX: message 1 too short');
    }
    try {
      this._re = buf.subarray(0, DH_KEY_LEN);
      this._ss.mixHash(this._re);
      this._ss.decryptAndHash(buf.subarray(DH_KEY_LEN));

      this._e = generateX25519KeyPair();
      this._ss.mixHash(this._e.publicKeyBytes);
      const ee = x25519Dh(this._e.privateKey, this._re);
      this._ss.mixKey(ee);

      this._s = generateX25519KeyPair();
      const encS = this._ss.encryptAndHash(this._s.publicKeyBytes);
      const es = x25519Dh(this._s.privateKey, this._re);
      this._ss.mixKey(es);

      const encPayload = this._ss.encryptAndHash(this._payload);
      this._phase = 'msg2_read';
      return Buffer.concat([this._e.publicKeyBytes, encS, encPayload]);
    } catch (err) {
      this._phase = 'dead';
      throw err;
    }
  }

  readMessage3(msg3) {
    if (this._phase !== 'msg2_read') throw new NoiseProtocolError('NoiseXX: wrong phase');
    const buf = Buffer.from(msg3);
    if (buf.length < MIN_MSG3_LEN) {
      this._phase = 'dead';
      throw new NoiseProtocolError('NoiseXX: message 3 too short');
    }
    try {
      let off = 0;
      const rs = this._ss.decryptAndHash(buf.subarray(off, off + DH_KEY_LEN + AEAD_TAG_LEN));
      off += DH_KEY_LEN + AEAD_TAG_LEN;
      const se = x25519Dh(this._e.privateKey, rs);
      this._ss.mixKey(se);
      this._ss.decryptAndHash(buf.subarray(off));
      this._phase = 'msg3_sent';
    } catch (err) {
      this._phase = 'dead';
      throw err;
    }
  }

  split() {
    if (this._phase !== 'msg3_sent') throw new NoiseProtocolError('NoiseXX: wrong phase');
    this._phase = 'split';
    this._e = null;
    this._s = null;
    this._re = null;
    // Responder receives on c1, sends on c2.
    const [recv, send] = this._ss.split();
    return [send, recv];
  }
}

// ---- Minimal Protobuf wire encoder / decoder ----

function encodeVarint(value) {
  let v = BigInt.asUintN(64, BigInt(value));
  const out = [];
  while (v >= 0x80n) {
    out.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  out.push(Number(v));
  return Buffer.from(out);
}

function readVarint(buf, offset) {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < buf.length && shift < 70n) {
    const b = buf[pos++];
    result |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) return [result, pos];
    shift += 7n;
  }
  throw new NoiseProtocolError('protobuf: truncated or overflow varint');
}

function fieldTag(fieldNumber, wireType) {
  return encodeVarint((fieldNumber << 3) | wireType);
}

function encodeDelimited(fieldNumber, data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  return Buffer.concat([fieldTag(fieldNumber, 2), encodeVarint(buf.length), buf]);
}

function encodeVarintField(fieldNumber, value) {
  return Buffer.concat([fieldTag(fieldNumber, 0), encodeVarint(value)]);
}

function readDelimited(buf, offset) {
  const [lenBig, pos] = readVarint(buf, offset);
  const len = Number(lenBig);
  if (!Number.isSafeInteger(len) || len < 0 || pos + len > buf.length) {
    throw new NoiseProtocolError('protobuf: truncated delimited field');
  }
  return [buf.subarray(pos, pos + len), pos + len];
}

function skipField(buf, offset, wireType) {
  if (wireType === 0) return readVarint(buf, offset)[1];
  if (wireType === 1) return offset + 8;
  if (wireType === 2) return readDelimited(buf, offset)[1];
  if (wireType === 5) return offset + 4;
  throw new NoiseProtocolError(`protobuf: unsupported wire type ${wireType}`);
}

export function encodeHeader({ key = '', value = '' }) {
  const parts = [];
  if (key) parts.push(encodeDelimited(1, Buffer.from(key, 'utf8')));
  if (value) parts.push(encodeDelimited(2, Buffer.from(value, 'utf8')));
  return Buffer.concat(parts);
}

export function decodeHeader(buf) {
  let key = '';
  let value = '';
  let off = 0;
  while (off < buf.length) {
    const [tag, next] = readVarint(buf, off);
    off = next;
    const field = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    if (field === 1 && wire === 2) {
      const [raw, p] = readDelimited(buf, off);
      key = raw.toString('utf8');
      off = p;
    } else if (field === 2 && wire === 2) {
      const [raw, p] = readDelimited(buf, off);
      value = raw.toString('utf8');
      off = p;
    } else {
      off = skipField(buf, off, wire);
    }
  }
  return { key, value };
}

export function encodeApplicationRequest({ verb = '', path = '', headers = [], body = Buffer.alloc(0), endBody = true }) {
  const parts = [];
  if (verb) parts.push(encodeDelimited(1, Buffer.from(verb, 'utf8')));
  if (path) parts.push(encodeDelimited(2, Buffer.from(path, 'utf8')));
  for (const h of headers) parts.push(encodeDelimited(3, encodeHeader(h)));
  const b = Buffer.from(body);
  if (b.length) parts.push(encodeDelimited(4, b));
  if (endBody) parts.push(encodeVarintField(5, 1));
  return Buffer.concat(parts);
}

export function decodeApplicationRequest(buf) {
  let verb = '';
  let path = '';
  const headers = [];
  let body = Buffer.alloc(0);
  let endBody = false;
  let off = 0;
  while (off < buf.length) {
    const [tag, next] = readVarint(buf, off);
    off = next;
    const field = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    if (field === 1 && wire === 2) {
      const [raw, p] = readDelimited(buf, off);
      verb = raw.toString('utf8');
      off = p;
    } else if (field === 2 && wire === 2) {
      const [raw, p] = readDelimited(buf, off);
      path = raw.toString('utf8');
      off = p;
    } else if (field === 3 && wire === 2) {
      const [raw, p] = readDelimited(buf, off);
      headers.push(decodeHeader(raw));
      off = p;
    } else if (field === 4 && wire === 2) {
      const [raw, p] = readDelimited(buf, off);
      body = Buffer.from(raw);
      off = p;
    } else if (field === 5 && wire === 0) {
      const [raw, p] = readVarint(buf, off);
      endBody = raw !== 0n;
      off = p;
    } else {
      off = skipField(buf, off, wire);
    }
  }
  return { verb, path, headers, body, endBody };
}

export function encodeApplicationResponse({ status = 0, headers = [], body = Buffer.alloc(0), endBody = true }) {
  const parts = [];
  if (status !== 0) parts.push(encodeVarintField(1, status));
  for (const h of headers) parts.push(encodeDelimited(2, encodeHeader(h)));
  const b = Buffer.from(body);
  if (b.length) parts.push(encodeDelimited(3, b));
  if (endBody) parts.push(encodeVarintField(4, 1));
  return Buffer.concat(parts);
}

export function decodeApplicationResponse(buf) {
  let status = 0;
  const headers = [];
  let body = Buffer.alloc(0);
  let endBody = false;
  let off = 0;
  while (off < buf.length) {
    const [tag, next] = readVarint(buf, off);
    off = next;
    const field = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    if (field === 1 && wire === 0) {
      const [raw, p] = readVarint(buf, off);
      status = Number(BigInt.asIntN(32, raw));
      off = p;
    } else if (field === 2 && wire === 2) {
      const [raw, p] = readDelimited(buf, off);
      headers.push(decodeHeader(raw));
      off = p;
    } else if (field === 3 && wire === 2) {
      const [raw, p] = readDelimited(buf, off);
      body = Buffer.from(raw);
      off = p;
    } else if (field === 4 && wire === 0) {
      const [raw, p] = readVarint(buf, off);
      endBody = raw !== 0n;
      off = p;
    } else {
      off = skipField(buf, off, wire);
    }
  }
  return { status, headers, body, endBody };
}

export function decodeBodyChunk(buf) {
  let data = Buffer.alloc(0);
  let endBody = false;
  let off = 0;
  while (off < buf.length) {
    const [tag, next] = readVarint(buf, off);
    off = next;
    const field = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    if (field === 1 && wire === 2) {
      const [raw, p] = readDelimited(buf, off);
      data = Buffer.from(raw);
      off = p;
    } else if (field === 2 && wire === 0) {
      const [raw, p] = readVarint(buf, off);
      endBody = raw !== 0n;
      off = p;
    } else {
      off = skipField(buf, off, wire);
    }
  }
  return { data, endBody };
}

export function decodeReset(buf) {
  let code = 0;
  let reason = '';
  let off = 0;
  while (off < buf.length) {
    const [tag, next] = readVarint(buf, off);
    off = next;
    const field = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    if (field === 1 && wire === 0) {
      const [raw, p] = readVarint(buf, off);
      code = Number(BigInt.asIntN(32, raw));
      off = p;
    } else if (field === 2 && wire === 2) {
      const [raw, p] = readDelimited(buf, off);
      reason = raw.toString('utf8');
      off = p;
    } else {
      off = skipField(buf, off, wire);
    }
  }
  return { code, reason };
}

export function encodeServiceFrame({ streamId = 0, kind = null, value = null }) {
  const parts = [];
  if (streamId !== 0) parts.push(encodeVarintField(1, streamId));
  if (kind === 'request') parts.push(encodeDelimited(2, encodeApplicationRequest(value)));
  else if (kind === 'response') parts.push(encodeDelimited(3, encodeApplicationResponse(value)));
  return Buffer.concat(parts);
}

export function decodeServiceFrame(buf) {
  let streamId = 0;
  let kind = null;
  let value = null;
  let off = 0;
  while (off < buf.length) {
    const [tag, next] = readVarint(buf, off);
    off = next;
    const field = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    if (field === 1 && wire === 0) {
      const [raw, p] = readVarint(buf, off);
      streamId = Number(BigInt.asIntN(64, raw));
      off = p;
    } else if (field === 2 && wire === 2) {
      const [raw, p] = readDelimited(buf, off);
      kind = 'request';
      value = decodeApplicationRequest(raw);
      off = p;
    } else if (field === 3 && wire === 2) {
      const [raw, p] = readDelimited(buf, off);
      kind = 'response';
      value = decodeApplicationResponse(raw);
      off = p;
    } else if (field === 4 && wire === 2) {
      const [raw, p] = readDelimited(buf, off);
      kind = 'body_chunk';
      value = decodeBodyChunk(raw);
      off = p;
    } else if (field === 5 && wire === 2) {
      const [raw, p] = readDelimited(buf, off);
      kind = 'reset';
      value = decodeReset(raw);
      off = p;
    } else {
      off = skipField(buf, off, wire);
    }
  }
  return { streamId, kind, value };
}

export function encodeServiceRequest({ service = ServiceType.SERVICE_DAEMON, payload = Buffer.alloc(0) }) {
  const parts = [];
  if (service !== ServiceType.SERVICE_DAEMON) parts.push(encodeVarintField(1, service));
  const p = Buffer.from(payload);
  if (p.length) parts.push(encodeDelimited(2, p));
  return Buffer.concat(parts);
}

export function decodeServiceRequest(buf) {
  let service = ServiceType.SERVICE_DAEMON;
  let payload = Buffer.alloc(0);
  let off = 0;
  while (off < buf.length) {
    const [tag, next] = readVarint(buf, off);
    off = next;
    const field = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    if (field === 1 && wire === 0) {
      const [raw, p] = readVarint(buf, off);
      service = Number(raw);
      off = p;
    } else if (field === 2 && wire === 2) {
      const [raw, p] = readDelimited(buf, off);
      payload = Buffer.from(raw);
      off = p;
    } else {
      off = skipField(buf, off, wire);
    }
  }
  return { service, payload };
}

export function encodeServiceResponse({ payload = Buffer.alloc(0) }) {
  const p = Buffer.from(payload);
  return p.length ? encodeDelimited(1, p) : Buffer.alloc(0);
}

export function decodeServiceResponse(buf) {
  let payload = Buffer.alloc(0);
  let off = 0;
  while (off < buf.length) {
    const [tag, next] = readVarint(buf, off);
    off = next;
    const field = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    if (field === 1 && wire === 2) {
      const [raw, p] = readDelimited(buf, off);
      payload = Buffer.from(raw);
      off = p;
    } else {
      off = skipField(buf, off, wire);
    }
  }
  return { payload };
}

export function encodeNoiseFrames(data) {
  const buf = Buffer.from(data);
  const chunkId = randomBytes(8).readBigInt64BE(0);
  const totalChunks = Math.max(1, Math.ceil(buf.length / MAX_CHUNK_PAYLOAD));
  if (totalChunks > MAX_TOTAL_CHUNKS) throw new NoiseProtocolError('payload too large for noise framing');
  const frames = [];
  for (let i = 0; i < totalChunks; i++) {
    const slice = buf.subarray(i * MAX_CHUNK_PAYLOAD, (i + 1) * MAX_CHUNK_PAYLOAD);
    const parts = [];
    if (chunkId !== 0n) parts.push(encodeVarintField(1, chunkId));
    if (i !== 0) parts.push(encodeVarintField(2, i));
    parts.push(encodeVarintField(3, totalChunks));
    if (slice.length) parts.push(encodeDelimited(4, slice));
    frames.push(Buffer.concat(parts));
  }
  return frames;
}

export class NoiseFrameDecoder {
  constructor() {
    this._pending = new Map();
    this._poisoned = false;
  }

  decode(frameBytes) {
    if (this._poisoned) throw new NoiseProtocolError('NoiseFrameDecoder: poisoned');
    try {
      let chunkId = 0n;
      let chunkIndex = 0;
      let totalChunks = 1;
      let payload = Buffer.alloc(0);
      let off = 0;
      const buf = Buffer.from(frameBytes);
      while (off < buf.length) {
        const [tag, next] = readVarint(buf, off);
        off = next;
        const field = Number(tag >> 3n);
        const wire = Number(tag & 7n);
        if (field === 1 && wire === 0) {
          const [raw, p] = readVarint(buf, off);
          chunkId = BigInt.asIntN(64, raw);
          off = p;
        } else if (field === 2 && wire === 0) {
          const [raw, p] = readVarint(buf, off);
          chunkIndex = Number(raw);
          off = p;
        } else if (field === 3 && wire === 0) {
          const [raw, p] = readVarint(buf, off);
          totalChunks = Number(raw);
          off = p;
        } else if (field === 4 && wire === 2) {
          const [raw, p] = readDelimited(buf, off);
          payload = Buffer.from(raw);
          off = p;
        } else {
          off = skipField(buf, off, wire);
        }
      }
      if (totalChunks < 1 || totalChunks > MAX_TOTAL_CHUNKS) throw new NoiseProtocolError('invalid totalChunks');
      if (chunkIndex < 0 || chunkIndex >= totalChunks) throw new NoiseProtocolError('chunkIndex out of range');
      if (payload.length > MAX_CHUNK_PAYLOAD) throw new NoiseProtocolError('chunk payload too large');

      let asm = this._pending.get(chunkId);
      if (!asm) {
        if (this._pending.size >= 16) throw new NoiseProtocolError('too many pending assemblies');
        asm = { total: totalChunks, chunks: new Map(), bytes: 0 };
        this._pending.set(chunkId, asm);
      }
      if (asm.total !== totalChunks || asm.chunks.has(chunkIndex)) {
        throw new NoiseProtocolError('inconsistent chunk framing');
      }
      asm.bytes += payload.length;
      if (asm.bytes > MAX_ASSEMBLY_BYTES) throw new NoiseProtocolError('assembly exceeded budget');
      asm.chunks.set(chunkIndex, payload);
      if (asm.chunks.size < asm.total) return null;
      this._pending.delete(chunkId);
      if (asm.total === 1) return asm.chunks.get(0);
      const ordered = [];
      for (let i = 0; i < asm.total; i++) ordered.push(asm.chunks.get(i));
      return Buffer.concat(ordered);
    } catch (err) {
      this._poisoned = true;
      throw err;
    }
  }
}

export class NoiseTransport {
  constructor(sendCipher, recvCipher) {
    this._send = sendCipher;
    this._recv = recvCipher;
    this._decoder = new NoiseFrameDecoder();
    this._nextStreamId = 1;
  }

  encryptHttpRequest({ method = 'GET', path, body = Buffer.alloc(0), headers = [], service = ServiceType.SERVICE_GADGET }) {
    const streamId = this._nextStreamId++;
    const frame = encodeServiceFrame({
      streamId,
      kind: 'request',
      value: { verb: method, path, headers, body, endBody: true },
    });
    const reqBytes = encodeServiceRequest({ service, payload: frame });
    const chunks = encodeNoiseFrames(reqBytes);
    const frames = chunks.map(c => this._send.encryptWithAd(Buffer.alloc(0), c));
    return { streamId, frames };
  }

  decryptFrame(ciphertext) {
    const plain = this._recv.decryptWithAd(Buffer.alloc(0), ciphertext);
    const assembled = this._decoder.decode(plain);
    if (assembled === null) return null;
    const { payload } = decodeServiceResponse(assembled);
    return decodeServiceFrame(payload);
  }
}

// ---- Minimal RFC 6455 Binary WebSocket client with custom Authorization header ----

function encodeWsFrame(opcode, payload, mask = true) {
  const data = Buffer.from(payload);
  const len = data.length;
  let headerLen = 2 + (mask ? 4 : 0);
  if (len >= 126 && len <= 65535) headerLen += 2;
  else if (len > 65535) headerLen += 8;
  const out = Buffer.alloc(headerLen + len);
  out[0] = 0x80 | (opcode & 0x0f);
  let off = 2;
  if (len < 126) {
    out[1] = (mask ? 0x80 : 0) | len;
  } else if (len <= 65535) {
    out[1] = (mask ? 0x80 : 0) | 126;
    out.writeUInt16BE(len, 2);
    off = 4;
  } else {
    out[1] = (mask ? 0x80 : 0) | 127;
    out.writeBigUInt64BE(BigInt(len), 2);
    off = 10;
  }
  if (mask) {
    const key = randomBytes(4);
    key.copy(out, off);
    off += 4;
    for (let i = 0; i < len; i++) out[off + i] = data[i] ^ key[i & 3];
  } else {
    data.copy(out, off);
  }
  return out;
}

export function openBinaryWebSocket(urlString, headers = {}, { timeoutMs = 20_000, maxMessageBytes = 4 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlString);
    const isSecure = u.protocol === 'wss:' || u.protocol === 'https:';
    if (!isSecure && u.protocol !== 'ws:' && u.protocol !== 'http:') {
      return reject(new NoiseProtocolError(`Unsupported WebSocket scheme: ${u.protocol}`));
    }
    const wsKey = randomBytes(16).toString('base64');
    const expectedAccept = createHash('sha1')
      .update(wsKey + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64');
    const mod = isSecure ? https : http;
    let settled = false;
    const req = mod.request({
      host: u.hostname,
      port: u.port || (isSecure ? 443 : 80),
      path: `${u.pathname}${u.search}`,
      method: 'GET',
      headers: {
        ...headers,
        Upgrade: 'websocket',
        Connection: 'Upgrade',
        'Sec-WebSocket-Key': wsKey,
        'Sec-WebSocket-Version': '13',
      },
      timeout: timeoutMs,
    });

    const fail = err => {
      if (!settled) {
        settled = true;
        req.destroy();
        reject(err);
      }
    };
    req.on('timeout', () => fail(new NoiseProtocolError('WebSocket upgrade timed out')));
    req.on('error', err => fail(new NoiseProtocolError(`WebSocket error: ${err.message}`)));
    req.on('response', res => {
      res.resume();
      const err = new NoiseProtocolError(`WebSocket rejected with HTTP ${res.statusCode}`);
      err.httpStatus = res.statusCode;
      fail(err);
    });
    req.on('upgrade', (res, socket, head) => {
      if (settled) return socket.destroy();
      if (res.headers['sec-websocket-accept'] !== expectedAccept) {
        socket.destroy();
        return fail(new NoiseProtocolError('Invalid Sec-WebSocket-Accept'));
      }
      settled = true;
      let buf = head && head.length ? Buffer.from(head) : Buffer.alloc(0);
      const queue = [];
      const waiters = [];
      let closed = false;
      let closeErr = null;
      let fragChunks = null;

      const pushMsg = msg => {
        if (waiters.length) waiters.shift().resolve(msg);
        else queue.push(msg);
      };
      const endAll = err => {
        if (closed) return;
        closed = true;
        closeErr = err || new NoiseProtocolError('WebSocket closed');
        while (waiters.length) waiters.shift().reject(closeErr);
      };

      const drain = () => {
        while (buf.length >= 2) {
          const b0 = buf[0];
          const b1 = buf[1];
          const fin = (b0 & 0x80) !== 0;
          const opcode = b0 & 0x0f;
          const masked = (b1 & 0x80) !== 0;
          let len = b1 & 0x7f;
          let off = 2;
          if (len === 126) {
            if (buf.length < 4) return;
            len = buf.readUInt16BE(2);
            off = 4;
          } else if (len === 127) {
            if (buf.length < 10) return;
            const big = buf.readBigUInt64BE(2);
            if (big > BigInt(maxMessageBytes)) {
              socket.destroy();
              return endAll(new NoiseProtocolError('WebSocket frame exceeds limit'));
            }
            len = Number(big);
            off = 10;
          }
          if (len > maxMessageBytes) {
            socket.destroy();
            return endAll(new NoiseProtocolError('WebSocket frame exceeds limit'));
          }
          const maskLen = masked ? 4 : 0;
          if (buf.length < off + maskLen + len) return;
          let payload = Buffer.from(buf.subarray(off + maskLen, off + maskLen + len));
          if (masked) {
            const maskKey = buf.subarray(off, off + 4);
            for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i & 3];
          }
          buf = buf.subarray(off + maskLen + len);
          if (opcode === 0x8) {
            socket.end();
            return endAll(new NoiseProtocolError('WebSocket closed by peer'));
          }
          if (opcode === 0x9) {
            if (!socket.destroyed) socket.write(encodeWsFrame(0x0a, payload, true));
            continue;
          }
          if (opcode === 0x0a) continue;
          if (opcode === 0x1) {
            socket.destroy();
            return endAll(new NoiseProtocolError('Unexpected WebSocket text frame'));
          }
          if (opcode === 0x2) {
            if (fin) pushMsg(payload);
            else fragChunks = [payload];
          } else if (opcode === 0x0 && fragChunks) {
            fragChunks.push(payload);
            const total = fragChunks.reduce((n, c) => n + c.length, 0);
            if (total > maxMessageBytes) {
              socket.destroy();
              return endAll(new NoiseProtocolError('Fragmented WebSocket message exceeds limit'));
            }
            if (fin) {
              pushMsg(Buffer.concat(fragChunks));
              fragChunks = null;
            }
          }
        }
      };

      socket.on('data', chunk => {
        buf = Buffer.concat([buf, chunk]);
        drain();
      });
      socket.on('error', err => endAll(new NoiseProtocolError(`WebSocket socket error: ${err.message}`)));
      socket.on('close', () => endAll(new NoiseProtocolError('WebSocket closed')));
      if (buf.length) drain();

      resolve({
        sendBinary(data) {
          if (closed || socket.destroyed) throw new NoiseProtocolError('WebSocket not open');
          socket.write(encodeWsFrame(0x2, data, true));
        },
        recvBinary(waitMs = timeoutMs) {
          if (queue.length) return Promise.resolve(queue.shift());
          if (closed) return Promise.reject(closeErr);
          return new Promise((resFn, rejFn) => {
            const timer = setTimeout(() => {
              const idx = waiters.indexOf(entry);
              if (idx >= 0) waiters.splice(idx, 1);
              rejFn(new NoiseProtocolError('WebSocket receive timed out'));
            }, waitMs);
            const entry = {
              resolve(v) { clearTimeout(timer); resFn(v); },
              reject(e) { clearTimeout(timer); rejFn(e); },
            };
            waiters.push(entry);
          });
        },
        close() {
          if (!closed) {
            try { if (!socket.destroyed) socket.write(encodeWsFrame(0x8, Buffer.alloc(0), true)); } catch {}
            socket.end();
            endAll(new NoiseProtocolError('WebSocket closed locally'));
          }
        },
      });
    });
    req.end();
  });
}

export async function openGadgetNoiseSession(ws, { timeoutMs = 15_000 } = {}) {
  const initiator = new NoiseXXInitiator();
  initiator.initialize();
  ws.sendBinary(initiator.writeMessage1());
  const msg2 = await ws.recvBinary(timeoutMs);
  initiator.readMessage2(msg2);
  ws.sendBinary(initiator.writeMessage3());
  const [sendCipher, recvCipher] = initiator.split();
  const transport = new NoiseTransport(sendCipher, recvCipher);

  return {
    async request(spec) {
      const { streamId, frames } = transport.encryptHttpRequest({
        method: spec.method || 'GET',
        path: spec.path,
        headers: spec.headers || [],
        body: spec.body || Buffer.alloc(0),
        service: spec.service ?? ServiceType.SERVICE_GADGET,
      });
      for (const f of frames) ws.sendBinary(f);

      let status = 0;
      let headers = [];
      const bodyParts = [];
      let totalBytes = 0;
      const maxBytes = spec.maxBytes || 256 * 1024;
      let done = false;
      while (!done) {
        const raw = await ws.recvBinary(timeoutMs);
        const frame = transport.decryptFrame(raw);
        if (!frame || frame.streamId !== streamId) continue;
        if (frame.kind === 'reset') {
          throw new NoiseProtocolError(`Stream reset (${frame.value.code}): ${frame.value.reason}`);
        }
        if (frame.kind === 'response') {
          status = frame.value.status;
          headers = frame.value.headers || [];
          if (frame.value.body?.length) {
            totalBytes += frame.value.body.length;
            if (totalBytes > maxBytes) throw new NoiseProtocolError('Response body exceeds limit');
            bodyParts.push(frame.value.body);
          }
          if (frame.value.endBody) done = true;
        } else if (frame.kind === 'body_chunk') {
          if (frame.value.data?.length) {
            totalBytes += frame.value.data.length;
            if (totalBytes > maxBytes) throw new NoiseProtocolError('Response body exceeds limit');
            bodyParts.push(frame.value.data);
          }
          if (frame.value.endBody) done = true;
        }
      }
      return { status, headers, body: Buffer.concat(bodyParts) };
    },
    close() {
      ws.close();
    },
  };
}

// Convenience wrapper for executing a batch of requests over one Noise XX handshake.
export async function performGadgetNoiseRequests(ws, requests, { timeoutMs = 15_000 } = {}) {
  const session = await openGadgetNoiseSession(ws, { timeoutMs });
  const results = [];
  for (const spec of requests) {
    results.push(await session.request(spec));
  }
  return results;
}
