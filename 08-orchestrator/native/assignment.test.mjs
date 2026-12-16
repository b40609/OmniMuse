import test from 'node:test';
import assert from 'node:assert/strict';
import { planningAdvice, selectAssistant } from './assignment.mjs';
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
