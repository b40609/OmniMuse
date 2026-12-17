import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OwnerLibrary, versionOf } from './library.mjs';
import { RoutineStore, normalizeSchedule, nextSlot, computeDueSlot } from './routines.mjs';
import { OrchestratorLedger } from './ledger.mjs';

const temp = () => mkdtempSync(join(tmpdir(), 'omnimuse-p2-'));
const output = (attemptId,summary) => ({attemptId,summary,status:'done',worker:'omi',bindingId:'first'});
const root = () => ({taskId:'root',ownerMemberId:'owner',title:'臺灣報價',status:'done',
  currentAttemptId:'first',attempts:[output('first','USD 50 / 月\n稅額未知')]});

test('P2 owner-only library retains a precise position, selection and read state after restart',()=>{
  const dir = temp();
  const library = new OwnerLibrary(dir);
  const task = root();
  const friend = {...root(),ownerMemberId:'friend',title:'PRIVATE',taskId:'friend',attempts:[output('secret','PRIVATE')]};
  const tasks = [task,friend,{...friend,ownerMemberId:'owner',teamRoot:'root'}];
  const view = () => new OwnerLibrary(dir).view(tasks,[]);
  assert.doesNotMatch(JSON.stringify(view()),/PRIVATE|secret/);
  assert.throws(()=>library.change(tasks,[],{action:'read',position:0,version:versionOf(friend.attempts[0])}));
  const v = view().versions.first;
  assert.equal(view().notices.length,1);
  const change = data => library.change(tasks,[],{version:v.id,...data});
  change({action:'read',position:1});
  change({action:'pin',pinned:true});
  change({action:'adopt',adoptionKey:null,currentAttemptId:'first',lines:[1]});
  assert.equal(view().last.position,1);
  assert.equal(view().versions.first.pinned,true);
  assert.deepEqual(view().versions.first.adopted,[1]);
  assert.equal(view().notices.length,0);
  assert.throws(()=>change({action:'adopt',adoptionKey:null,currentAttemptId:'first',lines:[0]}),/採用決定/);
  task.currentAttemptId='second';
  task.attempts.push(output('second','USD 600 / 年'));
  assert.equal(view().versions.second.number,2);
  assert.equal(view().notices.length,1);
  assert.throws(()=>change({action:'adopt',adoptionKey:view().versions.first.adoptionKey,currentAttemptId:'first',lines:[0]}));
  task.attempts[0].summary='更換的內容';
  assert.throws(()=>change({action:'read',position:0}),/變更/);
  assert.equal(view().last.unavailable,true);
  assert.deepEqual(view().stale,['root']);
});

test('P2 notices deduplicate on two devices and disappear when handled; independent questions stay visible',()=>{
  const lib = new OwnerLibrary(temp());
  const t=root();
  t.attempts[0].status=t.status='waiting_input';
  t.pendingQuestion={requestId:'a',question:'年繳？'};
  const list=()=>lib.view([t],[]).notices;
  const question=JSON.stringify([t.taskId,t.currentAttemptId,'a']);
  const now=Date.now();
  lib.change([t],[],{action:'defer',question,later:true},now);
  assert.equal(lib.view([t],[],undefined,now+3599999).notices.length,0);
  assert.equal(lib.view([t],[],undefined,now+3600000).notices.length,1);
  lib.change([t],[],{action:'defer',question,later:false});
  const notice=list()[0];
  assert.equal(notice.level,1);
  for (let i=0;i<2;i++) lib.change([t],[],{action:'dismiss',notice:notice.id});
  assert.equal(list().length,0);
  t.pendingQuestion.requestId='b';
  assert.equal(list().length,1);
  t.pendingQuestion=null;
  t.status='in_progress';
  assert.deepEqual(list().map(n=>n.level),[3]);
  t.status='blocked';
  assert.deepEqual(list().map(n=>n.level),[0]);
  t.status='cancelled';
  assert.equal(list().length,0);
});

test('P2 named zones skip nonexistent hours, fold once and bound late arrivals across midnight',()=>{
  const zone = (time,timeZone='America/New_York') => ({enabled:true,schedule:normalizeSchedule({type:'daily',time,timeZone})});
  assert.throws(()=>zone('00:00','Mars/Fixture'));
  assert.equal(nextSlot(zone('02:30'),Date.parse('2026-03-08T05:00Z')).due,Date.parse('2026-03-09T06:30Z'));
  const autumn=zone('01:30');
  autumn.lastTriggeredSlot=computeDueSlot(autumn,Date.parse('2026-11-01T05:30Z'));
  assert.equal(autumn.lastTriggeredSlot,'2026-11-01@01:30');
  assert.equal(computeDueSlot(autumn,Date.parse('2026-11-01T06:30Z')),null);
  assert.equal(computeDueSlot(zone('23:30','UTC'),Date.parse('2026-11-02T00:30Z')),'2026-11-01@23:30');
  assert.equal(computeDueSlot(zone('23:30','UTC'),Date.parse('2026-11-02T01:31Z')),null);
});

test('P2 skipped dates, stale skips and a timed pause do not replay or mutate the next occurrence',async()=>{
  const dir=temp();
  const ledger=new OrchestratorLedger(dir);
  const store=new RoutineStore(dir);
  const start=Date.parse('2026-12-20T00:00Z');
  const r=store.create({name:'晨報',prompt:'彙整',schedule:{type:'daily',timeZone:'Asia/Taipei',time:'08:30'}},start);
  const slot=nextSlot(r,start);
  store.plan(r.routineId,{skip:slot.key},start);
  assert.throws(()=>store.plan(r.routineId,{skip:slot.key},start));
  let calls=0;
  const tick=nowMs=>store.tick({ledger,nowMs,submitAndWake:()=>{calls++;return {};}});
  await tick(slot.due);
  await tick(slot.due+60000);
  assert.equal(calls,0);
  assert.equal(store.get(r.routineId).skipCount,1);
  const tomorrow=slot.due+86400000;
  store.plan(r.routineId,{pauseUntil:new Date(tomorrow+60000).toISOString()},slot.due);
  await tick(tomorrow+120000);
  assert.equal(calls,0);
  await tick(tomorrow+86400000);
  await tick(tomorrow+86400000);
  assert.equal(calls,1);
});

test('P2 repeated manual run returns the existing receipt and stale controls cannot undo a newer pause',async()=>{
  const dir=temp();
  const ledger=new OrchestratorLedger(dir);
  const store=new RoutineStore(dir);
  const r=store.create({name:'測試',prompt:'合成摘要',requestedTarget:'omi'});
  const requestId='00112233-0000-4000-8000-000000000000';
  const run = () => store.runRoutine(r.routineId,{ledger,manual:true,requestId,
    submitAndWake:payload=>ledger.submitTask(payload)});
  const first=await run();
  assert.equal(first.triggered,true);
  const repeat=await run();
  assert.equal(repeat.task.taskId,first.task.taskId);
  assert.equal(repeat.deduplicated,true);
  assert.equal(ledger.listTasks().length,1);
  const pauseUntil=new Date(Date.now()+3600000).toISOString();
  store.plan(r.routineId,{pauseUntil,previousPlan:null});
  assert.throws(()=>store.plan(r.routineId,{pauseUntil:null,previousPlan:null}),/新的排程設定/);
  assert.equal(store.get(r.routineId).pauseUntil,pauseUntil);
});
