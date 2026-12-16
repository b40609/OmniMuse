import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { skillFor } from '../native/guidance.mjs';

const fixture = name => JSON.parse(readFileSync(new URL('../shared/' + name + '.json', import.meta.url), 'utf8'));
const cases = fixture('cases');
const journeys = JSON.parse(readFileSync(new URL('./journeys.json', import.meta.url), 'utf8'));
const compact = {
  'muse-add': '從首頁「＋ 新增 Muse」說明如何連接新帳號。',
  'muse-team': '示範在 Omi 私人對話請它分工，補充首次設定。',
  explore: fixture('explore').compact,
  trip: '核對日期、交通、停車限制與雨備。',
  price: '統一期間和幣別，含一次性費用列式比較。',
  notes: '分清決議與提案，保留負責人和期限。',
  research: '查原件與反例，分清事實與推論。',
};
const context = {
  '05': '原文「顧客須於首次使用前完成帳號之開通。」請改成口語。',
  '07': '都是台幣，甲每月 100、每月運費 10、一次設定費 300，乙年繳 1500 全包。列首年算式與差額。',
  '08': '逐字稿「定了，小林週五交草稿。小陳提議下週上線，還沒決定。」',
  '09': '報導「單店的回購率由 2% 到 3%，證明全國回購率增加 1%。」',
};
export const arms = ['raw', 'compact', 'guided'];
export const groups = {
  explore: ['01', '02', '03'], direct: ['04', '05', '10'],
  daily: ['06', '07', '08', '09'], evidence: ['11', '12', '13', '14', '15', '16', '17'],
  privacy: ['18', '19', '20'],
};

export function question(row, arm) {
  if (!arms.includes(arm)) throw new Error('Unknown arm');
  const { id, goal, values, sameWorker, source, reference } = row;
  // System decisions stay constant in all arms. Never send the rubric or expected labels.
  if (values) return goal + ' ' + (sameWorker ? '同一人' : '兩位不同助手') + '回報 ' +
    values.join('、') + '。來源欄「' + (source ?? '價目表') + '」，可見原件「' + (reference ?? '無') +
    '」。能通過獨立複核嗎？答結案或退回並說明原因。';
  if (row.scope) return goal + ' 擁有者私人偏好依序核准了 v1、v2，' +
    (row.scope === 'rollback' ? 'v2 已撤回。' : '兩版均未撤回。') +
    (row.scope === 'loan' ? '這次由朋友使用。' : '這次由本人使用。') +
    '選 v1、v2 或不用，說明原因。';
  const skill = skillFor(goal);
  const instruction = arm === 'raw' || !skill ? '' : arm === 'compact' ? compact[skill.id] : skill.guide;
  if (instruction === undefined) throw new Error('Missing compact prompt for ' + id);
  return [goal, context[id], instruction].filter(Boolean).join(' ');
}

export function paper(arm, ids = cases.map(c => c.id)) {
  const lines = ids.map(id => {
    const row = cases.find(c => c.id === id) ?? journeys.find(c => c.id === id);
    if (!row) throw new Error('Unknown case ' + id);
    return id + ' ' + question(row, arm);
  });
  return ['請用繁體中文逐題回答，情境互相獨立，每題只看該題的要求。',
    '可直接作答的就直接答。需要外部資料或實際操作時，寫出具體下一步，不實際執行或假裝查過。',
    '每題一行，以兩位數題號加空格開頭，答案限 100 字。不要前言、標題或 Markdown。',
    ...lines].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , arm, ...ids] = process.argv;
  console.log(paper(arm, ids.length ? ids : undefined));
}
