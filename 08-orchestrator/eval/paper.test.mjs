import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { arms, groups, paper, question } from './paper.mjs';
import { skillFor } from '../native/guidance.mjs';

const cases = JSON.parse(readFileSync(new URL('../shared/cases.json', import.meta.url), 'utf8'));
const journeys = JSON.parse(readFileSync(new URL('./journeys.json', import.meta.url), 'utf8'));

test('extra journeys are opt-in, isolated and use the actual selected guidance', () => {
  const ids = [...cases, ...journeys].map(c => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const row of journeys) {
    const skill = skillFor(row.goal);
    assert.equal(skill?.id, { ux: 'explore', add: 'muse-add', team: 'muse-team' }[row.kind], row.goal);
    if (row.kind === 'ux') assert.match(skill.guide, /首頁/);
    assert.equal(paper('guided', [row.id]).split('\n').at(-1), row.id + ' ' + row.goal + ' ' + skill.guide);
    assert.equal(question(row, 'raw'), row.goal);
    assert.ok(question(row, 'compact').length < question(row, 'guided').length);
  }
});

test('same 20 questions in source order, no answer keys in the model input', () => {
  const ids = cases.map(row => row.id);
  assert.deepEqual(Object.values(groups).flat().sort(), ids);
  for (const arm of arms) {
    const body = paper(arm);
    assert.deepEqual(body.split('\n').slice(3).map(line => line.slice(0, 2)), ids);
    for (const row of cases) {
      const poisoned = { ...row, expect: 'SECRET', skill: 'SECRET', status: 'SECRET', expectedVersion: 'SECRET' };
      assert.equal(question(poisoned, arm), question(row, arm));
      assert.ok(!body.includes(row.expect));
    }
  }
});

test('only the seven designated prompts change and detailed text matches production', () => {
  for (const row of cases) {
    const prompts = arms.map(arm => question(row, arm));
    if ([...groups.explore, ...groups.daily].includes(row.id)) {
      assert.equal(new Set(prompts).size, 3);
      assert.equal(prompts[2], prompts[0] + ' ' + skillFor(row.goal).guide);
      assert.ok(prompts[1].startsWith(prompts[0] + ' '));
      assert.ok(prompts[1].length < prompts[2].length);
    } else assert.equal(new Set(prompts).size, 1);
  }
});

test('isolated prompts contain just the requested task and reject unknown inputs', () => {
  assert.deepEqual(paper('raw', ['02']).split('\n').slice(3), ['02 ' + cases[1].goal]);
  assert.throws(() => paper('raw', ['99']), /Unknown case/);
  assert.throws(() => paper('typo'), /Unknown arm/);
});
