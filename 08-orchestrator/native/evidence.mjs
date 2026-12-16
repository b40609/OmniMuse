import { get } from 'node:https';
import { lookup } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { PolicyError } from '../policy.mjs';

const clean = text => String(text ?? '').normalize('NFKC').replace(/\s+/gu, ' ').trim();
const missing = text => !clean(text) || /^(?:待查|待確認|待補|無法|未知|不明|沒有|未查|不確定|[無-]$|N\/A|TBD|unknown|\?+$)/iu.test(clean(text));
const field = (summary, name) => {
  const lines = summary.split(/\r?\n/u).map(clean).filter(s => s.startsWith(name + ':'));
  return lines.length === 1 ? lines[0].slice(name.length + 1).trim() : '';
};
export function missingFields(fields, summary) {
  return (fields || []).filter(f => missing(field(summary, clean(f).replace(/:$/u, ''))));
}

export function checkValue(summary) {
  const lines = String(summary || '').trim().split(/\r?\n/u);
  const match = /^核對值[：:]\s*(.{1,100})$/u.exec(lines.at(-1).trim());
  return match?.[1].trim() || null;
}

// Preserve signs, decimal places, units and currencies. Do not match 500 in 1500 or 500.50.
const normalize = value => clean(value).replace(/(?<=\d),(?=\d{3}(?!\d))/gu, '').replace(/−/gu, '-');
export function supports(text, value) {
  if (missing(value)) return false;
  const expected = normalize(value);
  const line = normalize(text);
  if (/^[+-]?\d+(?:\.\d+)?$/u.test(expected)) {
    return (line.match(/[+-]?\d+(?:\.\d+)?/gu) || []).includes(expected);
  }
  const escaped = expected.replace(/[.*+?^$()|[\]\\{}]/gu, '\\$&');
  return new RegExp('(?<![\\d.+-])' + escaped + '(?!\\d|\\.\\d)', 'u').test(line);
}

export function parseEvidence(summary) {
  const source = field(summary, '來源');
  const quote = field(summary, '原文');
  const value = checkValue(summary);
  if (missing(source) || source.length > 500 || quote.length < 4 || quote.length > 500 ||
      missing(quote) || !supports(quote, value)) return null;
  return { source, quote };
}

export function ownerReference(text) {
  if (typeof text !== 'string' || text.trim().length < 4 || text.length > 500 || /[\r\n]/u.test(text.trim()) || missing(text)) {
    throw new PolicyError('invalid-reference', '請貼上含核對值的一行原文，4 至 500 字');
  }
  return text.trim();
}

// Trust only material outside the pair. A web goal comes from the owner. A chat goal
// is composed by Omi and therefore cannot serve as an independent source.
export function comparePair(pair, team, goal) {
  const attempts = pair.map(t => t?.attempts.find(a => a.attemptId === t.currentAttemptId));
  const values = pair.map((t, i) => t?.status === 'done' ? checkValue(attempts[i]?.summary) : null);
  const distinctWorkers = !!attempts[0]?.worker && !!attempts[1]?.worker && attempts[0].worker !== attempts[1].worker;
  const evidence = attempts.map(a => parseEvidence(a?.summary || ''));
  const result = { question: team.check, values, distinctWorkers, evidence };
  if (values.length !== 2 || values.includes(null)) return { ...result, status: 'pending' };
  if (!distinctWorkers) return { ...result, status: 'same-worker' };
  if (values.some(missing)) return { ...result, status: 'unknown' };
  if (normalize(values[0]) !== normalize(values[1])) return { ...result, status: 'conflict' };
  if (!evidence.every(Boolean)) return { ...result, status: 'incomplete' };
  if (team.reference && !supports(team.reference, values[0])) return { ...result, status: 'contradicted' };
  if (attempts.some(a => a.sourceCheck === 'mismatch')) return { ...result, status: 'contradicted' };
  const basis = team.reference ? 'reference'
    : attempts.some(a => a.sourceCheck === 'confirmed') ? 'page'
    : team.origin !== 'chat' && evidence.some(e => e.source === '任務原文' && clean(goal).includes(e.quote)) ? 'goal'
    : null;
  return { ...result, basis, status: basis ? 'match' : 'unverified' };
}

// A model may select an exact, operator-approved public document. It cannot choose
// a request path, query string, redirect, credentials or a private destination.
const reserved = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
]) reserved.addSubnet(network, prefix);

function publicLookup(host, options, callback) {
  lookup(host, { family: 4 }, (err, address) => {
    if (err || reserved.check(address)) return callback(new Error('unavailable-source'));
    callback(null, address, 4);
  });
}

function readDocument(url) {
  return new Promise((resolve, reject) => {
    const request = get(url, {
      agent: false, family: 4, lookup: publicLookup, signal: AbortSignal.timeout(5000),
    }, response => {
      const type = response.headers['content-type'] || '';
      if (response.statusCode !== 200 || !/^text\/(?:html|plain)(?:;|$)/iu.test(type)) {
        response.destroy();
        return reject(new Error('unsupported-source'));
      }
      const chunks = [];
      let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > 512 * 1024) response.destroy(new Error('large-source'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(/^text\/plain/iu.test(type) ? raw : raw
          .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/giu, ' ')
          .replace(/<[^<>]*>/gu, ' ').replace(/&nbsp;/giu, ' ').replace(/&amp;/giu, '&'));
      });
    });
    request.on('error', reject);
  });
}

export async function verifyDocument(evidence, approved = process.env.OMNIMUSE_REFERENCE_URLS || '', read = readDocument) {
  if (!evidence || !approved.split(/\s+/u).includes(evidence.source)) return 'unavailable';
  try {
    const url = new URL(evidence.source);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash ||
        isIP(url.hostname) || !url.hostname.includes('.') || url.href !== evidence.source) return 'unavailable';
    return clean(await read(url)).includes(evidence.quote) ? 'confirmed' : 'mismatch';
  } catch {
    return 'unavailable';
  }
}
