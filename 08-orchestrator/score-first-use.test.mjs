import test from 'node:test';
import assert from 'node:assert/strict';
import { firstUseTemplate, scoreFirstUse } from './score-first-use.mjs';

const sample = n => Array.from({length:n}, (_,i) =>
  ['human.find','human.first','human.pending'].map(task_id => ({
    session_id: 'U0'+(i+1)+'-20261220', task_id, elapsed_sec:task_id==='human.first'?60:5, verdict:'PASS'
  }))).flat();

test('first use counts 80% per task, rejects repeated blockers across tasks', () => {
  const rows=sample(5);
  Object.assign(rows[1],{verdict:'FAIL_ASSISTED',target_component:'new'});
  assert.equal(scoreFirstUse(rows).passed,true);
  Object.assign(rows[3],{verdict:'FAIL_TIMEOUT',target_component:'new'});
  assert.deepEqual(scoreFirstUse(rows).repeated,['new']);
  assert.equal(scoreFirstUse(rows).passed,false);
  const four=sample(4);
  Object.assign(four[0],{elapsed_sec:5.1,verdict:'FAIL_SLOW'});
  assert.equal(scoreFirstUse(four).passed,false);
});

test('first use rejects missing or duplicated observations and inconsistent times', () => {
  const rows=sample(3);
  assert.ok(scoreFirstUse(rows).passed);
  assert.throws(()=>scoreFirstUse(rows.slice(1)));
  assert.throws(()=>scoreFirstUse([...rows,rows[0]]));
  assert.throws(()=>scoreFirstUse(sample(6)));
  rows[1].elapsed_sec=60.1;
  assert.throws(()=>scoreFirstUse(rows));
  rows[1].verdict='FAIL_TIMEOUT';
  assert.throws(()=>scoreFirstUse(rows));
});

test('空白首用紀錄不能過關，三題各自套用時限並依人去重', () => {
  assert.throws(()=>firstUseTemplate(2,'20261221'));
  assert.throws(()=>firstUseTemplate(5,'20260229'));
  const rows=firstUseTemplate(5,'20261221');
  assert.equal(rows.length,15);
  assert.throws(()=>scoreFirstUse(rows));
  for (const row of rows) Object.assign(row,{elapsed_sec:4.9,verdict:'PASS'});
  assert.ok(scoreFirstUse(rows).passed);
  rows[0].elapsed_sec=4.99;
  assert.throws(()=>scoreFirstUse(rows));
  Object.assign(rows[0],{elapsed_sec:30,verdict:'FAIL_TIMEOUT',target_component:' NewBtn '});
  Object.assign(rows[1],{verdict:'FAIL_ASSISTED',target_component:'newbtn'});
  assert.ok(scoreFirstUse(rows).passed);
  Object.assign(rows[5],{verdict:'FAIL_TIMEOUT',target_component:'ＮｅｗＢｔｎ'});
  assert.deepEqual(scoreFirstUse(rows),{total:5,passes:{'human.find':4,'human.first':4,'human.pending':4},
    repeated:['newbtn'],passed:false});
});
