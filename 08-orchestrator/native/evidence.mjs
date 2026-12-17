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
// Match the value in its own clause. A number elsewhere on the page
// cannot establish a plan, currency or billing period.
function scopeTerms(text) {
  const normalized = clean(text).toLowerCase().replace(/方案\s+([a-z甲乙丙丁])/gu, '方案$1').replace(/月費|月繳/g, '每月').replace(/年費|年繳/g, '每年')
    .replace(/新?台幣|新臺幣|twd|nt\$/g, '台幣').replace(/usd|美金/g, '美元');
  return [
    normalized.match(/基本版|標準版|進階版|專業版|企業版|免費版|入門版|高階版|方案[a-z甲乙丙丁]|[甲乙丙丁]方案|[a-z]+版/gu),
    normalized.match(/台幣|美元|人民幣|歐元|日圓|港幣|cny|jpy|eur/gu),
    normalized.match(/每月|每年|每季|每日|每週|一次性/gu),
    normalized.match(/\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?|\d+\s*(?:天|個月|年期)/gu),
  ].map(group => [...new Set(group || [])]);
}

function contextualSupport(reference, check, value, evidence) {
  const requested = scopeTerms(check);
  const clauses = reference.split(/[；;。\n，、|]|,(?!\d{3})/u).filter(c => /\d/.test(c) || supports(c, value));
  const matches = clauses.filter(c => supports(c, value) && scopeTerms(c).every((terms, i) =>
    terms.length <= 1 && (!requested[i].length || (requested[i].length === 1 && terms.includes(requested[i][0])))));
  if (matches.length !== 1) return false;
  const actual = scopeTerms(matches[0]);
  if (clauses.length > 1 && !requested.some(group => group.length)) return false;
  return evidence.every(e => scopeTerms(e.quote).every((terms, i) => terms.every(term => (!actual[i].length && !requested[i].length) || actual[i].includes(term))));
}

export function comparePair(pair, team, goal, others = []) {
  const attempts = pair.map(t => t?.attempts.find(a => a.attemptId === t.currentAttemptId));
  const values = pair.map((t, i) => t?.status === 'done' ? checkValue(attempts[i]?.summary) : null);
  const distinctWorkers = !!attempts[0]?.worker && !!attempts[1]?.worker && attempts[0].worker !== attempts[1].worker;
  const evidence = attempts.map(a => parseEvidence(a?.summary || ''));
  const dissent = others.filter(Boolean).flatMap(task => {
    const attempt = task.attempts.find(a => a.attemptId === task.currentAttemptId);
    const summary = attempt?.summary || '';
    const value = checkValue(summary);
    return (value && normalize(value) !== normalize(values[0] || '')) || /有異議|不同意|不一致|有誤|相矛盾|待釐清/u.test(summary)
      ? [{ worker: attempt.worker, summary }] : [];
  });
  const result = { question: team.check, values, distinctWorkers, evidence, dissent };
  if (dissent.length) return { ...result, status: 'conflict', gap: '其他助理提出異議，需釐清差異' };
  if (values.length !== 2 || values.includes(null)) return { ...result, status: 'pending' };
  if (!distinctWorkers) return { ...result, status: 'same-worker' };
  if (values.some(missing)) return { ...result, status: 'unknown' };
  if (normalize(values[0]) !== normalize(values[1])) return { ...result, status: 'conflict' };
  if (!evidence.every(Boolean)) return { ...result, status: 'incomplete' };
  if (team.reference && !contextualSupport(team.reference, team.check, values[0], evidence))
    return { ...result, status: 'contradicted', gap: '原件未能唯一支持指定條件與核對值' };
  if (attempts.some(a => a.sourceCheck === 'mismatch')) return { ...result, status: 'contradicted' };
  const confirmed = attempts.findIndex(a => a.sourceCheck === 'confirmed');
  const quotedGoal = team.origin !== 'chat' && evidence.some(e => e.source === '任務原文' && clean(goal).includes(e.quote));
  const basis = team.reference ? 'reference'
    : confirmed >= 0 ? 'page' : quotedGoal ? 'goal' : null;
  const source = basis === 'page' ? evidence[confirmed].quote : basis === 'goal' ? goal : null;
  if (source && !contextualSupport(source, team.check, values[0], evidence)) {
    return { ...result, status: 'contradicted', gap: '引文未能唯一支持指定條件與核對值' };
  }
  return { ...result, basis, status: basis ? 'match' : 'unverified',
    ...(basis ? { reason: '兩位助理的核對值一致，符合' + ({ reference: '補充原文', page: '核准網頁', goal: '交辦原文' })[basis] } : { gap: '缺少可核對的原件' }) };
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
    const document = await read(url);
    if (!clean(document).includes(evidence.quote)) return 'mismatch';
    if (evidence.check && !contextualSupport(document, evidence.check, evidence.value, [evidence])) return 'mismatch';
    return 'confirmed';
  } catch {
    return 'unavailable';
  }
}
