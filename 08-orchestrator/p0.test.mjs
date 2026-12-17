import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OrchestratorLedger } from './ledger.mjs';
import { buildTaskPromptBody } from './adapters.mjs';
import { countGrantTasksToday, decideRoute } from './policy.mjs';
import { sliceMemory } from './memory.mjs';
import { computeDueSlot, RoutineStore } from './routines.mjs';
import { guidance, changeLesson } from './native/guidance.mjs';
import { comparePair } from './native/evidence.mjs';

const fresh = () => new OrchestratorLedger(mkdtempSync(join(tmpdir(), 'omnimuse-p0-')));
const input = { title: '合成', prompt: '會議紀錄', requestedTarget: 'omi', kind: 'background' };
const binding = { bindingId: 'old', workerId: 'omi', ownerMemberId: 'owner', teamEnabled: true,
  teamConnected: true, status: 'ready', backgroundReplyVerified: true, identityKey: 'verified-a' };
function lesson(project, version, text, field = 'style') {
  return { taskId: String(version), ownerMemberId: 'owner', executorMemberId: 'owner', project,
    prompt: input.prompt, status: 'done', currentAttemptId: 'a',
    attempts: [{ worker: 'omi', attemptId: 'a', status: 'done', revisionFeedback: '修改' }],
    team: { bindingId: 'old', identityKey: 'verified-a', lessons: [
      { skillId: 'notes', field, version, text, attemptId: 'a', expiresAt: 10000 },
    ] } };
}

test('R1 同身分重連才延續，改名不影響，同名換人、換主助理隔離', () => {
  const t = lesson('甲', 1, '甲私有');
  const state = { paused: {}, tasks: [t] };
  const reconnect = { ...binding, bindingId: 'new', label: '新名稱' };
  const next = { ...t, team: { bindingId: 'new', identityKey: binding.identityKey } };
  assert.equal(guidance(state, next, reconnect, 100)?.ownerNote?.text, '甲私有');
  assert.equal(guidance(state, next, { ...reconnect, identityKey: 'verified-b' }, 100)?.ownerNote, undefined);
  assert.equal(guidance({ ...state, primaryWorkerId: 'other' }, t, binding, 100)?.ownerNote, undefined);
});

test('R2 自動不借用，明示不分享不可指定借用者', () => {
  const ledger = fresh();
  const access = { actorMemberId: 'alice', allowedWorkerIds: ['omi'], grantsByWorker: { omi: { grantId: 'g', dailyTaskCap: 10 } } };
  const state = ledger.load();
  state.workers.omi.lendable = true;
  const route = patch => decideRoute({ ...input, ...access, ...patch }, state);
  assert.equal(route({}).allowed, true);
  assert.equal(route({ requestedTarget: 'auto' }).allowed, false);
  assert.equal(route({ allowSharing: false }).allowed, false);
  assert.equal(route({ prompt: '不要分享，整理會議' }).allowed, false);
});

test('R3 無專案不讀其他案，接收端沒有本機路徑，換手清除舊授權', () => {
  const ledger = fresh();
  const sources = ['甲', '乙'].map(project => {
    const path = join(ledger.dataDir, project + '.md');
    writeFileSync(path, project + '_PRIVATE');
    return { id: project, project, path, tags: [] };
  });
  assert.deepEqual(sliceMemory({ sources }).slices, []);
  const contextSlice = sliceMemory({ sources, project: '甲' });
  const { task, attempt } = ledger.submitTask({ ...input, project: '甲', projectPath: ledger.dataDir }, { contextSlice });
  const body = buildTaskPromptBody(task, attempt);
  assert.match(body, /甲_PRIVATE/);
  assert.ok(!body.includes(ledger.dataDir) && !body.includes('乙_PRIVATE'));
  const next = ledger.handoffTask(task.taskId, 'muse-trial');
  assert.equal(next.task.contextSlice, null);
  assert.doesNotMatch(buildTaskPromptBody(next.task, next.attempt), /PRIVATE/);
});

test('R4 欄位並存、專案隔離、停用與恢復繼承', () => {
  const ledger = fresh();
  const state = ledger.load();
  const t = lesson('甲', 3, '甲格式', 'format');
  state.tasks = [lesson(null, 1, '全域'), lesson('甲', 2, '甲偏好'), t, lesson('乙', 4, '乙私有')];
  ledger.save(state);
  const read = () => guidance(ledger.load(), t, binding, 100)?.ownerNote?.text;
  assert.match(read(), /甲格式/);
  assert.match(read(), /甲偏好/);
  assert.doesNotMatch(read(), /乙私有/);
  const apply = (action, latest) => changeLesson(ledger, '3', { action, latest, field: 'style', attemptId: 'a' }, binding, 100);
  apply('disable', 3);
  assert.equal(read(), '甲格式');
  assert.equal(apply('reset', 4).inherited, '全域');
  assert.match(read(), /全域/);
});

test('R5 重送只建一單，相同外部題號的舊答案不可覆寫新問題', () => {
  const l = fresh();
  const send = () => l.submitTask({ ...input, idempotencyKey: 'one' });
  const { task: { taskId }, attempt: { attemptId } } = send();
  assert.equal(send().task.taskId, taskId);
  assert.equal(l.load().tasks.length, 1);
  const ask = question => l.askQuestion(taskId, attemptId, { requestId: 'q', question }).question.requestId;
  const first = ask('第一題');
  l.answerQuestion(taskId, first, '手機');
  const second = ask('第二題');
  assert.throws(() => l.answerQuestion(taskId, first, '舊桌面'));
  l.answerQuestion(taskId, second, '新決定');
  assert.deepEqual(l.getTask(taskId).answeredQuestions.map(a => a.answer), ['手機', '新決定']);
  assert.throws(() => l.submitTask({ ...input, prompt: '已修改', idempotencyKey: 'one' }));
});

test('R6 連修兩輪保留限制，拒絕過期版本', () => {
  const l = fresh();
  const { task: { taskId }, attempt: { attemptId } } = l.submitTask(input);
  const revise = baseAttemptId => l.requestRevision(taskId, { feedback: '再改', baseAttemptId });
  l.recordAttemptUpdate(taskId, attemptId, { status: 'done', summary: '字'.repeat(2010) + '保留限制' });
  const second = revise(attemptId);
  l.recordAttemptUpdate(taskId, second.attempt.attemptId, { status: 'done', summary: '第二版' });
  assert.throws(() => revise(attemptId), /版本/);
  const third = revise(second.attempt.attemptId);
  assert.match(buildTaskPromptBody(third.task, third.attempt), /保留限制/);
});

test('R6 指定檔案無附件不得完成', () => {
  const l = fresh();
  const { task, attempt } = l.submitTask({ ...input, requiresFile: true });
  l.recordAttemptUpdate(task.taskId, attempt.attemptId, { status: 'done', summary: '已完成' });
  assert.equal(l.getTask(task.taskId).status, 'blocked');
});

const clock = hhmm => Date.parse('2026-01-01T' + hhmm + ':00+08:00');
const routine = { name: '晨報', prompt: '晨報', schedule: { type: 'daily', time: '08:30', timezoneOffsetMinutes: 480 } };
test('R7 過時不補跑，全域及個別暫停跨時段不補跑', async () => {
  assert.equal(computeDueSlot(routine, clock('23:59')), null);
  for (const global of [true, false]) {
    const ledger = fresh();
    const store = new RoutineStore(ledger.dataDir);
    const r = store.create(routine, clock('07:00'));
    if (global) { ledger.pause('pause', clock('08:00')); ledger.resume(clock('08:31')); }
    else { store.update(r.routineId, { enabled: false }, clock('08:00')); store.update(r.routineId, { enabled: true }, clock('08:31')); }
    let calls = 0;
    await store.tick({ ledger, nowMs: clock('08:32'), submitAndWake: () => ++calls });
    assert.equal(calls, 0);
  }
});

test('R7 兩端同步觸發一次，等待期間修改兩項設定不倒退', async () => {
  const ledger = fresh();
  const store = new RoutineStore(ledger.dataDir);
  const ids = ['A', 'B'].map(name => store.create({ ...routine, name }, clock('07:00')).routineId);
  let calls = 0;
  const gate = Promise.withResolvers();
  const tick = () => store.tick({ ledger, nowMs: clock('08:30'), submitAndWake: async payload => {
    calls++;
    const submitted = ledger.submitTask(payload, { nowMs: clock('08:30') });
    await gate.promise;
    return submitted;
  } });
  const pending = [tick()];
  store.update(ids[1], { enabled: false }, clock('08:30'));
  pending.push(tick());
  store.update(ids[0], { enabled: false }, clock('08:31'));
  gate.resolve();
  await Promise.all(pending);
  assert.equal(calls, 1);
  assert.equal(ledger.listTasks().length, 1);
  assert.equal(ledger.listTasks()[0].routineId, ids[0]);
  assert.ok(store.load().routines.every(r => !r.enabled));
});

test('R8 每次執行依當時授權計算，未知外部結果禁止重試', () => {
  const createdAt = new Date().toISOString();
  const tasks = [{ grantId: 'B', attempts: ['A', 'B'].map(grantId => ({ grantId, createdAt })) }];
  for (const id of ['A', 'B']) assert.equal(countGrantTasksToday(tasks, id), 1);
  const l = fresh();
  const { task, attempt } = l.submitTask(input);
  l.recordAttemptUpdate(task.taskId, attempt.attemptId, { status: 'timed_out', uncertainExternalAction: true });
  assert.throws(() => l.requestRevision(task.taskId, { feedback: '重做' }));
});

test('R9 同份文件引用錯方案、幣別、期限及第三人異議', () => {
  const worker = (id, quote, value) => ({ status: 'done', currentAttemptId: id, attempts: [
    { attemptId: id, worker: id, summary: '來源：文件\n原文：' + quote + '\n核對值：' + value },
  ] });
  const right = '基本版每月 520 台幣';
  for (const wrong of ['進階版每月 920 台幣', '基本版每月 920 美元', '基本版每年 920 台幣']) {
    const team = { check: '基本版每月台幣', reference: right + '；' + wrong };
    const pair = [worker('a', wrong, 920), worker('b', wrong, 920)];
    assert.notEqual(comparePair(pair, team, '').status, 'match');
    const fromGoal = structuredClone(pair);
    for (const t of fromGoal) t.attempts[0].summary = t.attempts[0].summary.replace('來源：文件', '來源：任務原文');
    assert.notEqual(comparePair(fromGoal, { check: team.check }, team.reference).status, 'match');
    pair[0].attempts[0].sourceCheck = 'confirmed';
    assert.notEqual(comparePair(pair, { check: team.check }, '').status, 'match');
    const good = [worker('a', right, 520), worker('b', right, 520)];
    assert.equal(comparePair(good, team, '').status, 'match');
    assert.notEqual(comparePair(good, team, '', [worker('c', wrong, 920)]).status, 'match');
  }
});

test('R10 逾時與受阻可見，停止不可預填安全', () => {
  const l = fresh();
  const { task, attempt } = l.submitTask(input, { nowMs: 1000 });
  const check = () => assert.ok(l.getAttentionInbox().blockers.some(b => b.taskId === task.taskId && b.reason && b.nextStep));
  check();
  l.recordAttemptUpdate(task.taskId, attempt.attemptId, { status: 'failed', uncertainExternalAction: true, progressShareable: false });
  check();
  const result = l.confirmStop(task.taskId, attempt.attemptId, {}).attempt;
  assert.equal(result.stopState, 'stop_unknown');
  assert.equal(result.uncertainExternalAction, true);
  assert.equal(result.progressShareable, false);
});

test('R8 跨兩項授權實際換手、額度分計、舊回報不能改變目前狀態', () => {
  const l = fresh();
  const grantsByWorker = {};
  for (const id of ['aa', 'bb']) {
    l.registerWorker({ id, label: id, ownerMemberId: id, lendable: true });
    grantsByWorker[id] = { grantId: 'grant-' + id, dailyTaskCap: 3 };
  }
  const access = { actorMemberId: 'alice', allowedWorkerIds: ['aa', 'bb'], grantsByWorker };
  const { task, attempt } = l.submitTask({ ...input, requestedTarget: 'aa' }, access);
  const handoff = () => l.handoffTask(task.taskId, 'bb', { ...access, grant: grantsByWorker.bb });
  l.recordAttemptUpdate(task.taskId, attempt.attemptId, { status: 'in_progress' });
  assert.throws(handoff);
  l.confirmStop(task.taskId, attempt.attemptId, { confirmed: true, uncertainExternalAction: false, progressShareable: true });
  const next = handoff();
  l.recordAttemptUpdate(task.taskId, next.attempt.attemptId, { status: 'in_progress' });
  l.recordAttemptUpdate(task.taskId, attempt.attemptId, { status: 'done', summary: '過時' });
  const current = l.getTask(task.taskId);
  assert.equal(current.status, 'in_progress');
  assert.equal(current.currentAttemptId, next.attempt.attemptId);
  for (const grant of Object.values(grantsByWorker)) assert.equal(countGrantTasksToday([current], grant.grantId), 1);
});

test('P4 原有修正偏好遵守記憶模式，忘記單一來源後保留不含原文的查核紀錄',()=>{
  const ledger=fresh();
  const state=ledger.load();
  const task=lesson('甲',2,'ONLY_LESSON','format');
  state.tasks=[lesson(null,1,'全域'),task];
  const read=()=>guidance(ledger.load(),task,binding,100)?.ownerNote?.text;
  state.desk.mode='project';
  ledger.save(state);
  assert.equal(read(),'ONLY_LESSON');
  state.desk.mode='fresh';
  ledger.save(state);
  assert.equal(read(),undefined);
  const apply=body=>changeLesson(ledger,'2',{attemptId:'a',version:2,...body},binding,100);
  assert.throws(()=>apply({action:'approve',field:'new',latest:2,text:'new'}),/記憶模式/);
  assert.throws(()=>apply({action:'forget'}),/確認/);
  apply({action:'forget',confirm:true});
  const after=ledger.load();
  assert.equal(after.desk.forgotten[0].taskId,'2');
  assert.doesNotMatch(JSON.stringify(after),/ONLY_LESSON/);
  after.desk.mode='normal';
  ledger.save(after);
  assert.equal(read(),'全域');
});
