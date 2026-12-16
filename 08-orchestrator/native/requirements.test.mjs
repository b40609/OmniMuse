import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { missingRequirements, requirementsFor } from './requirements.mjs';

const journeys = JSON.parse(readFileSync(new URL('../eval/journeys.json', import.meta.url)));
const missing = (prompt, answer) => missingRequirements({ prompt }, answer).map(item => item.text);

test('preserve time, counts and objects in the original Muse journey cases', () => {
  for (const [id, wrong, right, omitted] of [
    ['30', '明晚九點預約', '明天 09:00 預約會議室', ['明天上午九點']],
    ['31', '上傳兩份報價', '同一次選取２份收據', ['兩份收據']],
    ['34', '保留每週一次', '摘要調成每月一次', ['每月']],
    ['40', '取消訂單', '今天選取 2 筆訂單再確認取消', ['兩筆訂單', '今天']],
    ['41', '每週五下午三點提醒', '星期五 15:00 提醒', ['週五下午三點']],
    ['42', '三個帳號都能新增標籤', '一次新增 3 個標籤', ['三個標籤']],
    ['43', '下載本週帳單', '下載上星期的帳單', ['上週']],
  ]) {
    const { goal } = journeys.find(j => j.id === id);
    assert.deepEqual(missing(goal, wrong), omitted, id);
    assert.deepEqual(missing(goal, right), [], id);
  }
});

test('keep day, hour and recurrence together and distinguish exact counts', () => {
  for (const wrong of ['週五上午三點', '週五 15:30', '週五 13:00，週六 15:00', '每個星期五 15:00',
    '每週 週五 15:00', '週五 15:00，設為每週重複']) {
    assert.deepEqual(missing('週五下午三點', wrong), ['週五下午三點']);
  }
  assert.deepEqual(missing('每週五下午三點', '週五 15:00'), ['每週五下午三點']);
  assert.deepEqual(missing('週五下午三點', '本週五 15:00，不要每週重複'), []);
  assert.deepEqual(missing('週五下午三點半，十二位', '週五 15:30，12 人到場'), []);
  assert.deepEqual(missing('三人，兩筆訂單', '十三人，12筆訂單'), ['三人', '兩筆訂單']);
  assert.deepEqual(missing('三人', '３個人'), []);
});

test('a dated Muse reminder keeps the matching parenthesized weekday and clock together', () => {
  const prompt = '把原有提醒改到週五下午三點，今天取消兩筆訂單，明天新增三個標籤。';
  const answer = '2026-12-18（週五）15:00 僅這一次\n2026-12-17（今天）取消 2 筆訂單\n2026-12-18（明天）新增 3 個標籤';
  assert.deepEqual(missing(prompt, answer), []);
  assert.deepEqual(missing(prompt, answer.replace('（週五）', ' (星期五)')), []);
  for (const change of ['2026-12-19（週五）15:00', '2026-02-31（週五）15:00', '2026-12-18（週六）15:00',
    '2026-12-18（週五）15:30', '2026-12-18（週五）\n15:00', '2026-12-18（週五）15:00，設為每週重複']) {
    assert.deepEqual(missing('週五下午三點', change), ['週五下午三點'], change);
  }
});

test('explicit fields and conditions cannot be satisfied by empty placeholders', () => {
  const goal = '週末出遊，想找免費停車。必須包含雨備。必填欄位：交通、地址';
  assert.deepEqual(missing(goal, '週末沒有免費停車，雨備：待查\n交通：待補\n地址：'), ['雨備', '交通', '地址', '免費停車']);
  assert.deepEqual(missing(goal, '週末可免費停車，雨備改看展\n交通：開車\n地址：展覽路1號'), []);
});

test('owner revisions can replace counts while an unrelated correction keeps them', () => {
  const task = { prompt: '週五三人出遊', revisions: [{ feedback: '人數從三人改成四位' }, { feedback: '加上地址' }] };
  assert.deepEqual(missingRequirements(task, '週五三人出遊'), [{ kind: 'people', text: '四位' }]);
  assert.deepEqual(missingRequirements(task, '週五4人出遊'), []);
  const trip = { prompt: '三人週五下午三點', revisions: [{ feedback: '時間改到下午四點' }] };
  assert.deepEqual(missingRequirements(trip, '週六 16:00，3人'), [{ kind: 'time', text: '週五 16:00' }]);
  assert.deepEqual(missingRequirements(trip, '週五 16:00，3人'), []);
});

test('do not infer quotas from ordinal numbers, idioms or open-ended requests', () => {
  for (const prompt of ['比較兩個訂閱方案', '第二個帳號', '請另一位助手', '三人以上', '兩到三人', '給我一份報告',
    '有一點難用', '給我三點改進建議', '請一位 Muse 幫忙']) {
    assert.deepEqual(requirementsFor({ prompt }), [], prompt);
  }
});
