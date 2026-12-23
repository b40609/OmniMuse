import test from 'node:test';
import assert from 'node:assert/strict';
import { allocateSteps, planningAdvice, selectAssistant } from './assignment.mjs';
import { skillFor } from './guidance.mjs';

const candidates = ['a', 'b'].map(id => ({ id, bindingId: 'helper-' + id, active: 0 }));
const pick = (tasks, extra = {}) => selectAssistant({
  tasks, candidates, bindingId: 'primary', skill: skillFor('比較月費'), assigned: new Set(), ...extra,
});

function reviewed(i, revised = false) {
  const owner = { ownerMemberId: 'owner', executorMemberId: 'owner', status: 'done' };
  const attemptId = 'result-' + i;
  const attempt = { attemptId, worker: 'b', externalRef: { bindingId: 'helper-b' } };
  return [
    { ...owner, taskId: 'root-' + i, team: { bindingId: 'primary' }, currentAttemptId: 'final-' + i,
      attempts: [{ worker: 'omi', attemptId: 'final-' + i, review: [{ attemptId, quote: '私人內容' }] }] },
    { ...owner, teamRoot: 'root-' + i, assignmentSkill: 'price', currentAttemptId: attemptId,
      attempts: revised ? [{ attemptId: 'old-' + i }, attempt] : [attempt] },
  ];
}

test('selection excludes other bindings, loaned tasks, stale reviews and unrelated skills', () => {
  assert.equal(pick(reviewed(1)).target.id, 'b');
  for (const change of [
    (root, child) => { child.attempts[0].externalRef.bindingId = 'old'; },
    root => { root.team.bindingId = 'other-omi'; },
    root => { root.status = 'in_progress'; },
    root => { root.attempts[0].review[0].attemptId = 'old'; },
    (root, child) => { child.grantId = 'grant'; },
    (root, child) => { child.ownerMemberId = 'friend'; },
    (root, child) => { child.assignmentSkill = 'trip'; },
  ]) {
    const tasks = reviewed(1);
    change(...tasks);
    assert.equal(pick(tasks).target.id, 'a');
    assert.doesNotMatch(pick(tasks).reason, /採用|私人內容/);
  }
});

test('only ten latest reviewed hand-ins count and a revision does not count as first pass', () => {
  const tasks = Array.from({ length: 11 }, (_, i) => reviewed(i, i === 10)).flat();
  assert.match(pick(tasks).reason, /9\/10/);
  assert.doesNotMatch(pick(tasks).reason, /私人內容/);
  assert.equal(pick(tasks, { assigned: new Set(['b']) }).target.id, 'a');
  assert.equal(pick(tasks, { requested: 'missing' }).target, undefined);
});

test('planning distinguishes an explicit verification mode from advice and simple help', () => {
  const task = { prompt: '比較月費', team: { mode: 'project' } };
  assert.equal(planningAdvice(task, 1).action, 'wait');
  assert.equal(planningAdvice(task, 2).action, 'verify');
  assert.equal(planningAdvice({ prompt: '怎麼請 Omi 分工？' }, 2).action, 'solo');
  assert.equal(planningAdvice({ prompt: '不用交叉驗證，請整理摘要' }, 2).action, 'solo');
  assert.equal(planningAdvice({ prompt: '週五下午三點替三人安排行程，必須包含雨備' }, 1).action, 'delegate');
});

test('P3 whole-plan assignment reserves scarce skills, pinned workers and daily capacity', () => {
  const skill = skillFor('比較月費');
  const pool = candidates.map(w => ({ ...w, remaining:1, specialty:w.id === 'a' ? skill.title : '' }));
  const plan = steps => allocateSteps({ tasks:[], candidates:pool, steps, independent:true });
  assert.deepEqual(plan([{}, {skill}]).map(x=>x.target.id), ['b','a']);
  assert.deepEqual(plan([{skill}, {workerId:'a'}]).map(x=>x.target.id), ['b','a']);
  assert.equal(plan([{}, {}, {}]), undefined);
  pool[0].remaining = 2;
  assert.equal(plan([{workerId:'a'}, {workerId:'a'}]), undefined);
  assert.deepEqual(plan([{}, {skill}, {workerId:'a'}]).map(x=>x.target.id), ['b','a','a']);
  assert.equal(plan([{workerId:'offline'}]), undefined);
});

test('D05.06 私人能力統計與派工共用樣本和重設範圍，排除其他連線和借用',async()=>{
  const {reviewedSkills}=await import('./assignment.mjs');
  const tasks=reviewed(1);
  tasks[1].createdAt='2026-01-01T00:00Z';
  tasks[1].attempts[0].updatedAt='2026-01-01T00:03Z';
  const desk={mode:'normal'};
  const view=()=>reviewedSkills({tasks,desk},{workerId:'omi',bindingId:'primary'},['helper-b']);
  assert.deepEqual(view()['helper-b'],[{skill:'比較費用',first:1,total:1,averageMinutes:3}]);
  tasks[0].attempts[0].reviewedAt='2026-01-01T00:05:00.000Z';
  assert.equal(view()['helper-b'][0].reviewedAt,tasks[0].attempts[0].reviewedAt);
  desk.mode='project';
  assert.deepEqual(view(),{});
  desk.mode='normal';
  desk.skillResets={primary:{'helper-b':Date.parse('2026-01-02T00:00Z')}};
  assert.deepEqual(view(),{});
  assert.equal(pick(tasks,{resets:desk.skillResets}).target.id,'a');
  tasks[1].createdAt='2026-01-03T00:00Z';
  assert.equal(pick(tasks,{resets:desk.skillResets}).target.id,'b');
  tasks[1].grantId='grant';
  assert.deepEqual(view(),{});
});

test('D11.02 owner exclusions apply to automatic and pinned steps without fallback',()=>{
  const team=candidates.map(w=>({...w,choices:{price:w.id==='a'?'exclude':'prefer'}}));
  assert.equal(pick([],{candidates:team}).target.id,'b');
  assert.equal(pick([],{candidates:team,requested:'a'}).target,undefined);
  assert.equal(pick([],{candidates:team,requested:'a',skill:null}).target.id,'a');
});
