import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { comparePair, missingFields, parseEvidence, supports, verifyDocument } from './evidence.mjs';
import { guidance, skillFor } from './guidance.mjs';

const cases = JSON.parse(readFileSync(new URL('../shared/cases.json', import.meta.url), 'utf8'));
const binding = { bindingId: 'local', workerId: 'omi', ownerMemberId: 'owner',
  teamEnabled: true, teamConnected: true, status: 'ready', backgroundReplyVerified: true };
function root(id, prompt, version) {
  const attemptId = id + '#a1';
  const lessons = version ? [{ skillId: 'notes', text: '偏好 ' + version, attemptId, version, expiresAt: 1000 }] : [];
  return { taskId: id, prompt, status: version ? 'done' : 'queued', ownerMemberId: 'owner', executorMemberId: 'owner',
    currentAttemptId: attemptId, attempts: [{ attemptId, worker: 'omi', status: version ? 'done' : 'queued' }],
    team: { bindingId: 'local', lessons } };
}
function pairFor({ values, source = '原始文件', sameWorker }) {
  return values.map((value, i) => ({
    status: 'done', currentAttemptId: 'v2', attempts: [{ attemptId: 'v1', worker: 'old' + i }, {
      attemptId: 'v2', worker: sameWorker ? 'a' : 'w' + i,
      summary: '來源：' + source + '\n原文：基本版 ' + value + ' 元\n核對值：' + value,
    }],
  }));
}
const snapshot = () => ({ paused: { active: false }, tasks: [root('a', '會議紀錄', 1), root('b', '會議紀錄', 2)] });

test('product help stays distinct from editing, redesign and actual work', () => {
  const add = '怎麼新增 Muse？';
  assert.equal(skillFor('Muse 怎麼新增第二個帳號？').id, 'muse-add');
  assert.equal(skillFor('主 Muse 分工怎麼用？').id, 'muse-team');
  assert.equal(skillFor('請具體說明', add).id, 'muse-add');
  assert.equal(skillFor('比較價格', add).id, 'price');
  assert.equal(skillFor('不要上網', add), null);
  for (const goal of ['翻譯「怎麼新增 Muse？」', '如何新增 Gmail 第二個帳號？', 'Muse 怎麼新增 Gmail 帳號？',
    '不要新增 Muse，如何分工？', '請主 Muse 派任務給小禾']) assert.equal(skillFor(goal), null, goal);
  for (const goal of ['如何加一個 Muse 的報價？', 'Omi 請分工比較哪個便宜', '請 Muse 查價格', 'Omi 請分工查哪裡價格低'])
    assert.equal(skillFor(goal).id, 'price', goal);
  assert.equal(skillFor('怎麼設計新增 Muse 的流程？').id, 'explore');
  assert.match(skillFor('怎麼改善主 Muse 的分工介面？').guide, /首頁/);
  assert.doesNotMatch(skillFor('設計 Agent 工作流').guide, /首頁/);
});

test('conversational setup questions can put Muse or the action first', () => {
  for (const goal of ['怎麼把另一個 Muse 加進來？', '哪裡可以綁定第二個 Muse？',
    '新增 Muse 的按鈕在哪？', '我有兩個 Muse 帳號，另一個怎麼接？'])
    assert.equal(skillFor(goal)?.id, 'muse-add', goal);
  for (const goal of ['請問要怎麼叫 Omi 找其他助手一起做？', '想讓 Omi 分工，我該怎麼說？',
    '主 Muse 要怎麼派任務給其他 Muse？']) assert.equal(skillFor(goal)?.id, 'muse-team', goal);
  for (const goal of ['Omi 請分工查詢明天哪裡有免費停車場', '如何讓 Omi 查詢停車費？'])
    assert.equal(skillFor(goal)?.id, 'trip', goal);
  assert.equal(skillFor('如何讓 Muse 接下一份工作？'), null);
  assert.equal(skillFor('不要綁定第二個 Muse，怎麼繼續？'), null);
});

test('product help uses labels present in the owner interface in action order', () => {
  const ui = readFileSync(new URL('../ui.mjs', import.meta.url), 'utf8');
  for (const [goal, labels] of [
    ['怎麼新增 Muse？', ['＋ 新增 Muse', '取得連接指令', 'Connect', '已連接', '試派第一件事', '交辦']],
    ['怎麼請 Omi 分工？', ['我的 Muse', '啟用智慧分工', '協作指令', '可用名單']],
  ]) {
    const { guide } = skillFor(goal);
    let start = 0;
    for (const label of labels) {
      assert.ok(ui.includes(label), label);
      const index = guide.indexOf(label, start);
      assert.ok(index >= start, label);
      start = index + label.length;
    }
  }
});

test('fixed evaluation set has 20 unique prompts and ids', () => {
  assert.equal(cases.length, 20);
  for (const key of ['goal', 'id']) assert.equal(new Set(cases.map(c => c[key])).size, 20);
});

for (const c of cases) test(c.id + ' ' + c.goal, () => {
  if ('skill' in c) {
    const skill = skillFor(c.goal);
    assert.equal(skill?.id ?? null, c.skill);
    if (c.skill === 'explore') assert.match(skill.guide, /成熟方案.*整合.*一手.*驗收/);
  } else if (c.values) {
    const result = comparePair(pairFor(c), { check: '費用', reference: c.reference }, c.goal);
    assert.equal(result.status, c.status);
  } else {
    const state = snapshot();
    const request = root('new', c.goal);
    if (c.scope === 'loan') Object.assign(request, { ownerMemberId: 'friend', grantId: 'loan' });
    if (c.scope === 'rollback') state.tasks[1].team.lessons[0].revokedAt = 'today';
    assert.equal(guidance(state, request, binding, 100)?.ownerNote?.version ?? null, c.expectedVersion);
  }
});

test('owner notes expire, stay private across bindings, and are suspended on revision', () => {
  const state = snapshot();
  const job = root('new', '整理會議紀錄');
  assert.equal(guidance(state, job, binding, 1000).ownerNote, undefined);
  for (const mutation of [{ ownerMemberId: 'friend' }, { grantId: 'loan' }, { executorMemberId: 'friend' }, { parentTaskId: 'parent' }]) {
    assert.equal(guidance(state, { ...job, ...mutation }, binding, 100), null);
  }
  assert.equal(guidance(state, job, { ...binding, bindingId: 'replacement' }, 100), null);
  assert.equal(guidance(state, job, { ...binding, workerId: 'helper' }, 100), null);
  state.tasks[1].status = 'queued';
  assert.equal(guidance(state, job, binding, 100).ownerNote.version, 1);
  state.paused.active = true;
  assert.equal(guidance(state, job, binding, 100), null);
});

test('a parent or child opt-out always takes priority over a matching skill', () => {
  assert.equal(skillFor('查詢價格', '改善介面，請不要上網'), null);
  assert.equal(skillFor('請只改錯字', '改善介面'), null);
  assert.equal(skillFor('列出取捨', '改善介面').id, 'explore');
});

test('successive approvals on one task roll back to its previous unexpired version', () => {
  const task = root('a', '會議紀錄', 1);
  const state = { paused: { active: false }, tasks: [task] };
  const job = root('new', '整理會議紀錄');
  task.currentAttemptId = 'a#a2';
  task.attempts.push({ attemptId: 'a#a2', worker: 'omi', status: 'done' });
  task.team.lessons.push({ ...task.team.lessons[0], version: 2, attemptId: 'a#a2', text: '修正' });
  assert.equal(guidance(state, job, binding, 100).ownerNote.version, 2);
  task.team.lessons[1].revokedAt = 'today';
  assert.equal(guidance(state, job, binding, 100).ownerNote.version, 1);
  assert.equal(guidance(state, job, binding, 1000).ownerNote, undefined);
});

test('quoted amount requires a distinct token, signed number, and actual source', () => {
  for (const quote of ['月費 1500 元', '月費 500.50 元', '退款 -500 元', '退款 −500 元', '退款 5,500 元']) {
    assert.ok(!supports(quote, '500'), quote);
  }
  assert.ok(supports('票價 1,200,000 元', '1200000'));
  assert.ok(!supports('票價 1500 元', '500 元'));
  assert.deepEqual(missingFields(['來源'], '來源：待查'), ['來源']);
  assert.deepEqual(missingFields(['價格'], '價格：參考價格'), []);
  assert.deepEqual(missingFields(['價格'], '沒有價格\n備註：查詢價格'), ['價格']);
  assert.equal(parseEvidence('來源：公報\n原文：月費 1500 元\n核對值：500'), null);
});

test('a web brief may be checked directly, an Omi paraphrase cannot verify itself', () => {
  const pair = pairFor({ values: ['520', '520'], source: '任務原文' });
  const goal = '基本版 520 元，幫我比價';
  assert.equal(comparePair(pair, {}, goal).basis, 'goal');
  assert.equal(comparePair(pair, { origin: 'chat' }, goal).status, 'unverified');
  assert.equal(comparePair(pair, {}, '基本版 500 元').status, 'unverified');
});

test('exact approved HTTPS documents only, quote mismatch or failed reads stay unverified', async () => {
  const source = 'https://prices.example.com/annual';
  const evidence = { source, quote: '每年 1200 元' };
  let requests = 0;
  const read = async url => { requests++; assert.equal(url.href, source); return '費用每年 1200 元'; };
  for (const bad of ['http://prices.example.com/annual', 'https://127.0.0.1/', source + '?x=1',
    'https://prices.example.com:8080/annual', source + '#part', 'https://example.invalid/']) {
    assert.equal(await verifyDocument({ ...evidence, source: bad }, bad === 'https://example.invalid/' ? source : bad, read), 'unavailable');
  }
  assert.equal(await verifyDocument(evidence, '', read), 'unavailable');
  assert.equal(requests, 0);
  assert.equal(await verifyDocument(evidence, source, read), 'confirmed');
  const plans = async () => '方案 A 每年 990 元；方案 B 每年 1200 元';
  const scoped = { ...evidence, check: '方案 A 每年', value: '1200' };
  assert.equal(await verifyDocument(scoped, source, plans), 'mismatch');
  assert.equal(await verifyDocument({ ...scoped, check: '方案 B 每年' }, source, plans), 'confirmed');
  assert.equal(await verifyDocument({ ...evidence, quote: '每年 500 元' }, source, read), 'mismatch');
  assert.equal(await verifyDocument(evidence, source, async () => { throw new Error('offline'); }), 'unavailable');
  const pair = pairFor({ values: ['520', '520'], source });
  pair[0].attempts[1].sourceCheck = 'confirmed';
  assert.equal(comparePair(pair, {}, '').basis, 'page');
  pair[1].attempts[1].sourceCheck = 'mismatch';
  assert.equal(comparePair(pair, {}, '').status, 'contradicted');
});
