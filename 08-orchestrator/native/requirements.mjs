// Check explicit details in an Omi hand-in. These matches say nothing about
// whether a recommendation is sound or an external action actually happened.
import { missingFields } from './evidence.mjs';

// Muse often prints "2026-12-18（週五）15:00". Join only a matching ISO
// calendar date and weekday, without crossing clauses or changing recurrence.
function joinWeekday(match, iso, weekday) {
  const date = new Date(iso + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== iso ||
      '日一二三四五六'[date.getUTCDay()] !== weekday) return match;
  return iso + ' 週' + weekday;
}

const normalize = text => text.normalize('NFKC').replace(/周/g, '週').replace(/星期|禮拜/g, '週').replace(/每個週/g, '每週')
  .replace(/(?<![\d-])(\d{4}-\d{2}-\d{2})[ \t]*\(週([一二三四五六日])\)(?=[ \t]*\d{1,2}:\d{2})/g, joinWeekday)
  .replace(/每週[ \t]*週?(?=[一二三四五六日末])/g, '每週')
  .replace(/週天/g, '週日').replace(/這週/g, '本週').replace(/今日/g, '今天').replace(/明日/g, '明天')
  .replace(/明早/g, '明天上午').replace(/明晚/g, '明天晚上').replace(/早上/g, '上午');

const number = '[0-9零〇一二兩三四五六七八九十]';
function integer(value) {
  const digits = value.replace(/〇/g, '零').replace(/兩/g, '二')
    .replace(/[零一二三四五六七八九]/g, c => '零一二三四五六七八九'.indexOf(c));
  if (/^\d{1,4}$/.test(digits)) return Number(digits);
  const match = /^(\d?)十(\d?)$/.exec(digits);
  return match ? Number(match[1] || 1) * 10 + Number(match[2]) : NaN;
}

const amount = new RegExp('(?<![第另每約近數幾多各至到~–.%-]|' + number + ')(' + number +
  '{1,4})[ \\t]*(個人|人|位|筆|份|張|組|件|台|個)(?![至到~–-]' + number + ')', 'gu');
const date = '(?:每週[一二三四五六日末]?|[上下本]?週[一二三四五六日末]|[上下本]週|[上下本每]月|每天|每日|今天|明天|後天|昨天)';
const time = '(?:(上午|下午|晚上|中午|凌晨)[ \\t]*)?(' + number + '{1,3})(?:點(?:半|(' + number + '{1,3})分)?|:(\\d{2})(?!\\d))';
const when = new RegExp('(' + date + ')(?:[ \\t]*' + time + ')?|(?<!' + number + ')' + time, 'gu');

function details(text) {
  const result = [];
  // In "週五三人" the weekday digit is not part of the headcount.
  const quantities = text.replace(/週[一二三四五六]/g, '$& ');
  for (const match of quantities.matchAll(amount)) {
    const [, raw, unit] = match;
    const count = integer(raw);
    const tail = quantities.slice(match.index + match[0].length).trimStart();
    // Avoid turning idioms, ordinal numbers and generic "一個想法" into quotas.
    if (!count || /^(?:左右|以上|以下|以內|之一)/.test(tail)) continue;
    const person = ['人', '個人', '位'].includes(unit);
    if (person && /^(?:助手|Muse|同事)/i.test(tail) && count === 1) continue;
    const object = person ? '' : /^(?:標籤|訂單|收據|發票|帳號|報價|附件|照片|檔案)/.exec(tail)?.[0] || '';
    if (!object && !person && (unit === '個' || count === 1)) continue;
    result.push({ kind: person ? 'people' : 'quantity', text: match[0] + object,
      slot: person ? 'people' : unit, object, count });
  }
  for (const match of text.matchAll(when)) {
    const day = match[1]?.replace('每日', '每天') || '';
    // The two alternatives capture a date (optionally with clock) or a clock alone.
    const [period, raw, minutes, digital] = match.slice(day ? 2 : 6);
    let clock = '';
    if (raw) {
      let hour = integer(raw);
      const minute = match[0].endsWith('半') ? 30 : integer(minutes || digital || '0');
      if (!(hour <= 23 && minute <= 59) || (period && hour > 12)) continue;
      // "有一點難用" and "給我三點建議" are not appointments.
      if (!day && !period && !digital && !minutes && !match[0].endsWith('半') &&
          !/(?:在|到|約|改成|改為|改到)$/.test(text.slice(0, match.index).trimEnd())) continue;
      if (period && hour === 12 && period !== '中午' && period !== '下午') hour = 0;
      if (['下午', '晚上', '中午'].includes(period) && hour < 12) hour += 12;
      clock = hour + ':' + String(minute).padStart(2, '0');
    }
    result.push({ kind: 'time', slot: 'time', day, clock, text: match[0].trim() });
  }
  return result;
}

function extract(input) {
  const text = normalize(input);
  const result = details(text);
  for (const [, prefix, list] of text.matchAll(/(必填(?:欄位)?|必須包含|一定要有|必須有)[: \t]*([^，,。！？!?；;\n]{1,60})(?=[，,。！？!?；;\n]|$)/gu)) {
    for (const item of list.split('、')) {
      const name = item.trim().replace(/^「(.+)」$/, '$1');
      if (name && name.length <= 20) {
        const kind = prefix.startsWith('必填') ? 'field' : 'condition';
        if (kind === 'condition' && result.some(item => item.text === name)) continue;
        result.push({ kind, slot: kind + ':' + name, text: name });
      }
    }
  }
  if (/(?:想找|需要|要有|必須|限定)免費停車/.test(text)) {
    result.push({ kind: 'condition', slot: 'condition:免費停車', text: '免費停車' });
  }
  return result;
}

// A change to one detail (e.g. "週五下午三點改到下午四點") preserves the others.
function amend(items, update) {
  const times = items.filter(item => item.kind === 'time');
  const changed = update.filter(item => item.kind === 'time');
  if (times.length === 1 && changed.length === 1) {
    const [next] = changed;
    next.day ||= times[0].day;
    next.clock ||= times[0].clock;
    next.text = [next.day, next.clock].filter(Boolean).join(' ');
  }
  return items.filter(old => !update.some(next => next.slot === old.slot &&
    (!old.object || !next.object || next.object === old.object))).concat(update);
}

// Only original owner input and ledger revisions may change the checklist.
function checklist(task) {
  const instructions = [task.prompt, ...(task.revisions || []).map(revision => revision.feedback)];
  let items = [];
  for (const instruction of instructions) {
    const changes = instruction.split(/(?=改成|改為|改到)/u);
    for (const change of changes) items = amend(items, extract(change));
  }
  return [...new Map(items.map(item => [item.kind + ':' + item.text, item])).values()];
}

const publicItem = ({ kind, text }) => ({ kind, text });
export function requirementsFor(task) {
  return checklist(task).map(publicItem);
}

export function missingRequirements(task, summary) {
  const text = normalize(summary);
  const found = details(text);
  const expected = checklist(task);
  const recurring = item => item.day?.startsWith('每');
  const addedRepeat = !expected.some(recurring) && /(?:設為|設定為|改為|^|[，,。；;\n])\s*每(?:天|日|週|月)重複/u.test(text);
  return expected.filter(item => {
    if (item.kind === 'field') return missingFields([item.text], text).length > 0;
    if (item.kind === 'condition') {
      return !text.split(/[，,。；;\n]/).some(part => {
        const index = part.indexOf(item.text);
        return index >= 0 && !/(?:沒有|不含|無|缺少|未提供)$/.test(part.slice(0, index).trim()) &&
          !/^(?:\s*:\s*$|[:\s]*(?:待查|待確認|待補|未知|TBD|沒有|未提供))/i.test(part.slice(index + item.text.length));
      });
    }
    if (item.kind === 'time') {
      return addedRepeat || !found.some(other => other.kind === 'time' &&
        (item.day ? other.day === item.day || other.day === '本' + item.day || item.day === '本' + other.day : !recurring(other)) &&
        (!item.clock || other.clock === item.clock));
    }
    return !found.some(other => other.slot === item.slot && other.count === item.count &&
      (!item.object || item.object === other.object));
  }).map(publicItem);
}
