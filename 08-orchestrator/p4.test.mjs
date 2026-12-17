import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOrchestratorHandler } from './http.mjs';
import { OwnerLibrary, versionOf } from './library.mjs';
import { changeDesk, deskView, attachment, resolveRequest, pinRequest } from './continuity.mjs';
import { transfer } from './transfer.mjs';
import { portableFile } from './desk-ui.mjs';

function fixture() {
  const dataDir=mkdtempSync(join(tmpdir(),'omnimuse-p4-'));
  const {ledger,nativeStore:store,routines}=createOrchestratorHandler({dataDir,routineTickMs:0});
  const library=new OwnerLibrary(dataDir);
  let now=Date.now();
  const ctx=()=>({ledger,state:ledger.load(),store,routines,library:library.load(),now});
  function pair(workerId='omi') {
    const {binding}=store.createPairing({workerId});
    store.mutate(s=>Object.assign(s.bindings[binding.bindingId],{status:'ready',backgroundReplyVerified:true,lastSignalAt:new Date(now).toISOString()}));
    return {bindingId:binding.bindingId,workerId};
  }
  const view=()=>deskView(ctx());
  const change=(action,fields={})=>{
    const c=ctx();
    changeDesk(c,{revision:c.state.desk.revision,action,confirm:true,days:2,...fields});
    ledger.save(c.state);
  };
  const move=(action,body={})=>transfer(ctx(),ledger,{revision:view().revision,action,confirm:true,...body});
  function publish(who) {
    const {task,attempt}=ledger.submitTask({requestedTarget:who.workerId,project:'甲',title:'報價',prompt:'PRIVATE_INPUT'});
    const done=ledger.recordAttemptUpdate(task.taskId,attempt.attemptId,{status:'done',summary:'USD 25\nNOT_ADOPTED'});
    const version=versionOf(done.attempt);
    library.change(ledger.listTasks(),[],{action:'adopt',adoptionKey:null,currentAttemptId:attempt.attemptId,version,lines:[0]});
    const adoptionKey=library.load().adopted[task.taskId].key;
    change('reference',{...who,project:'甲',adoptionKey,version});
    return {task,attempt,version,adoptionKey,ref:view().references[0].id};
  }
  return {ctx,view,change,move,pair,publish,ledger,routines,store,library,advance:ms=>{now+=ms;}};
}

test('P4 no personal defaults, exact project, precedence per field, preview binding, reset and forgetting',()=>{
  const {ctx,pair,view,change,advance}=fixture();
  assert.deepEqual(view().rules,[]);
  const who=pair(), other=pair('muse-trial');
  const rules=extra=>resolveRequest(ctx(),{...who,...extra}).preview.map(x=>x.value);
  const set=(scope,value,project='',field='格式')=>change('rule',{...who,scope,field,value,project});
  set('personal','摘要');
  set('assistant','表格');
  set('project','甲限定','甲');
  set('assistant','繁體中文','','語言');
  assert.deepEqual(rules({project:'甲'}),['甲限定','繁體中文']);
  assert.deepEqual(rules({project:'乙'}),['表格','繁體中文']);
  assert.deepEqual(rules({project:'甲',once:'僅這次',field:'格式'}),['繁體中文','僅這次']);
  assert.deepEqual(rules(other),[]);
  const r=view().rules.find(r=>r.scope==='project');
  assert.equal(r.inherited,'表格');
  change('disable',{id:r.id});
  assert.deepEqual(rules({project:'甲'}),['繁體中文']);
  assert.throws(()=>change('reset',{id:r.id,inherited:'錯誤'}));
  change('reset',{id:r.id,inherited:'表格'});
  assert.deepEqual(rules({project:'甲'}),['表格','繁體中文']);
  change('mode',{mode:'project'});
  assert.deepEqual(rules({project:'乙'}),[]);
  assert.throws(()=>set('personal','不寫入'));
  change('mode',{mode:'read'});
  assert.throws(()=>set('project','不寫入','甲'));
  change('mode',{mode:'fresh'});
  assert.deepEqual(rules({}),[]);
  change('mode',{mode:'normal'});
  const first=view().rules[0];
  change('forget',{id:first.id});
  assert.equal(view().forgotten[0].id,first.id);
  assert.doesNotMatch(JSON.stringify(view()),/摘要/);
  advance(2*86400000);
  assert.deepEqual(rules({}),[]);
  assert.throws(()=>change('mode',{mode:'fresh',revision:0}));
  const replacement=pair();
  assert.deepEqual(rules(replacement),[]);
  assert.throws(()=>rules(who));
});

test('P4 exact adoption, references, dependencies, sleep, tracking and invalidation',()=>{
  const {ctx,pair,view,change,publish,ledger,advance}=fixture();
  const who=pair();
  const {task,version,ref}=publish(who);
  const preview=()=>resolveRequest(ctx(),{...who,project:'甲'});
  assert.deepEqual(preview().preview.map(p=>p.value),['USD 25']);
  assert.deepEqual(resolveRequest(ctx(),{...who,project:'乙'}).preview,[]);
  assert.throws(()=>change('reference',{...who,project:'甲',version,adoptionKey:'old'}));
  change('track',{ref});
  change('plan',{title:'預算',project:'甲',steps:'判斷\n執行'});
  const id=view().plans[0].id;
  const step={id,ref,value:'依據報價',index:0};
  assert.throws(()=>change('step',{...step,index:1}));
  change('sleep',{id});
  assert.throws(()=>change('step',step));
  change('sleep',{id});
  change('step',step);
  assert.deepEqual(view().references[0].plans,['預算']);
  const body={workspace:preview(),requestedTarget:'omi',expectedBindingId:who.bindingId,project:'甲',
    allowSharing:false,kind:'background',requireContact:true};
  const workspace=pinRequest(ctx(),body);
  const derived=ledger.submitTask({...body,title:'估算',prompt:'計算'},{workspace});
  const delivered=()=>attachment(ctx(),derived.task,derived.attempt);
  assert.match(delivered(),/USD 25/);
  assert.equal(view().references[0].tasks[0].id,derived.task.taskId);
  const old=view().tracks[0];
  ledger.requestRevision(task.taskId,{feedback:'更新報價'});
  assert.equal(delivered(),'');
  assert.throws(()=>pinRequest(ctx(),body));
  assert.ok(view().plans[0].steps[0].issue);
  const track=view().tracks[0];
  assert.equal(track.changed,true);
  assert.throws(()=>change('ack',{id:track.id,key:old.key}));
  change('ack',{id:track.id,key:track.key});
  assert.equal(view().tracks[0].changed,false);
  advance(3*86400000);
  assert.equal(view().tracks[0].expired,true);
});

test('P4 authenticated encrypted backup, no plaintext or reusable authority, damaged input fails closed',async()=>{
  const secret=randomUUID();
  const data={marker:'SYNTHETIC_PRIVATE'};
  const bytes=new Uint8Array(await (await portableFile(secret,data)).arrayBuffer());
  assert.ok(!Buffer.from(bytes).includes(data.marker));
  assert.deepEqual(await portableFile(secret,bytes,true),data);
  await assert.rejects(portableFile(randomUUID(),bytes,true));
  bytes[40]^=1;
  await assert.rejects(portableFile(secret,bytes,true));
});

test('P4 stopped migration, inert restore and explicit next-slot activation without replay',async()=>{
  const old=fixture(),next=fixture();
  const who=old.pair();
  old.publish(who);
  old.change('rule',{...who,scope:'personal',field:'格式',value:'摘要'});
  old.change('plan',{project:'甲',title:'計畫',steps:'完成盤點\n檢查'});
  old.change('step',{id:old.view().plans[0].id,index:0,value:'確認',ref:old.view().references[0].id});
  const r=old.routines.create({name:'提醒',prompt:'合成指示',projectPath:'LOCAL_PATH',requestedTarget:'omi',
    expectedBindingId:who.bindingId,schedule:{type:'interval',intervalMinutes:30}},old.ctx().now-3600000);
  const s=old.ledger.load();
  s.tasks.push({...s.tasks[0],ownerMemberId:'friend',title:'FRIEND_ONLY'});
  old.ledger.save(s);
  old.move('freeze');
  const data=old.move('export');
  assert.doesNotMatch(JSON.stringify(data),/PRIVATE_INPUT|LOCAL_PATH|FRIEND_ONLY|bindingId|expectedBindingId|grantId|accessToken/);
  assert.throws(()=>old.routines.update(r.routineId,{enabled:true}));
  const never=async()=>{throw Error('unexpected dispatch');};
  await assert.rejects(old.routines.runRoutine(r.routineId,{ledger:old.ledger,manual:true,submitAndWake:never}));
  assert.deepEqual(await old.routines.tick({ledger:old.ledger,submitAndWake:never}),[]);
  assert.throws(()=>next.move('restore',{data:{...data,plans:[{}]}}));
  next.move('restore',{data});
  assert.equal(next.view().mode,'read');
  assert.deepEqual(next.view().archive[0].adopted,[0]);
  assert.equal(next.view().plans[0].sleeping,true);
  assert.equal(next.view().plans[0].steps[0].decision,'確認');
  assert.deepEqual(next.ledger.listTasks(),[]);
  assert.throws(()=>next.move('restore',{data}));
  const pending=next.view().pending;
  const item=pending.find(x=>x.kind==='routine');
  assert.throws(()=>next.move('accept',{id:item.id,sole:true,...who}));
  const target=next.pair();
  assert.throws(()=>next.move('accept',{id:item.id,...target}));
  next.move('accept',{id:item.id,...target,sole:true});
  const copy=next.routines.list()[0];
  assert.equal(copy.enabled,false);
  await assert.rejects(next.routines.runRoutine(copy.routineId,{ledger:next.ledger,manual:true,submitAndWake:never}),/確認啟用/);
  assert.equal(copy.expectedBindingId,target.bindingId);
  assert.throws(()=>next.move('accept',{id:item.id,...target,sole:true}));
  const start=next.ctx().now+3650000;
  next.routines.update(copy.routineId,{enabled:true},start);
  const tick=nowMs=>next.routines.tick({ledger:next.ledger,submitAndWake:async body=>next.ledger.submitTask(body),nowMs});
  assert.deepEqual(await tick(start),[]);
  assert.equal((await tick(start+1800000)).length,1);
  assert.deepEqual(await tick(start+1800000),[]);
  assert.equal(next.ledger.listTasks().length,1);
  next.change('mode',{mode:'normal'});
  for (const p of next.view().pending) next.move('accept',{id:p.id,...target});
  assert.equal(next.view().plans[0].steps[0].issue,'');
  assert.deepEqual(resolveRequest(next.ctx(),{...target,project:'甲'}).preview.map(r=>r.value),['摘要','USD 25']);
});

test('P4 expired sources invalidate derived knowledge, impact and plan links, including after migration',()=>{
  const f=fixture();
  const who=f.pair();
  const {ref}=f.publish(who);
  const preview=()=>resolveRequest(f.ctx(),{...who,project:'甲'});
  const body={workspace:preview(),requestedTarget:'omi',expectedBindingId:who.bindingId,project:'甲',
    allowSharing:false,kind:'background',requireContact:true};
  const workspace=pinRequest(f.ctx(),body);
  const {task,attempt}=f.ledger.submitTask({...body,title:'衍生',prompt:'估算'},{workspace});
  const done=f.ledger.recordAttemptUpdate(task.taskId,attempt.attemptId,{status:'done',summary:'USD 75'});
  const version=versionOf(done.attempt);
  f.library.change(f.ledger.listTasks(),[],{action:'adopt',adoptionKey:null,currentAttemptId:attempt.attemptId,version,lines:[0]});
  f.change('reference',{...who,project:'甲',version,days:10,adoptionKey:f.library.load().adopted[task.taskId].key});
  const child=f.view().references[1];
  assert.deepEqual(child.upstream,[ref]);
  f.change('plan',{title:'決策',project:'甲',steps:'估價'});
  f.change('step',{id:f.view().plans[0].id,index:0,value:'三份',ref:child.id});
  assert.deepEqual(f.view().references[0].plans,['決策']);
  assert.equal(preview().preview.length,2);
  const copy=fixture();
  copy.move('restore',{data:f.move('export')});
  const target=copy.pair();
  copy.change('mode',{mode:'normal'});
  const [a,b]=copy.view().pending;
  assert.throws(()=>copy.move('accept',{id:b.id,...target}),/上游/);
  for (const x of [a,b]) copy.move('accept',{id:x.id,...target});
  for (const [current,pin] of [[f,who],[copy,target]]) {
    assert.equal(current.view().references[1].issue,'');
    current.advance(3*86400000);
    assert.equal(current.view().references[0].issue,'已過期');
    assert.match(current.view().plans[0].steps[0].issue,/上游/);
    assert.deepEqual(resolveRequest(current.ctx(),{...pin,project:'甲'}).preview,[]);
    assert.deepEqual(current.move('export').pending,[]);
  }
  assert.equal(attachment(f.ctx(),task,attempt),'');
});

test('P4 a running source cannot be imported for execution, cancellation never enables a schedule',()=>{
  const f=fixture(),next=fixture();
  f.routines.create({name:'提醒',prompt:'合成',schedule:{type:'interval',intervalMinutes:15}});
  next.move('restore',{data:f.move('export')});
  const who=next.pair();
  assert.throws(()=>next.move('accept',{...who,id:next.view().pending[0].id,sole:true}),/原機/);
  assert.deepEqual(next.routines.list(),[]);
  f.move('freeze');
  assert.throws(()=>f.move('cancelFreeze'),/本機/);
  f.move('cancelFreeze',{sole:true});
  const [paused]=f.routines.list();
  assert.equal(paused.transferLocked,false);
  assert.equal(paused.enabled,false);
});

test('D15.07 已決事項按專案明示附加，取代、休眠、全新模式或換綁後不重播',()=>{
  const {ctx,pair,view,change,ledger}=fixture();
  const who=pair();
  change('plan',{title:'計費',project:'甲',steps:'比價'});
  const id=view().plans[0].id;
  change('decision',{id,value:'用年費'});
  const preview=(project='甲')=>resolveRequest(ctx(),{...who,project,includeDecisions:true});
  assert.deepEqual(resolveRequest(ctx(),{...who,project:'甲'}).preview,[]);
  assert.throws(()=>preview('乙'));
  const body={workspace:preview(),requestedTarget:'omi',expectedBindingId:who.bindingId,project:'甲',
    allowSharing:false,kind:'background',requireContact:true};
  assert.throws(()=>pinRequest(ctx(),{...body,allowSharing:true}));
  const workspace=pinRequest(ctx(),body);
  const {task,attempt}=ledger.submitTask({...body,title:'比價',prompt:'計算'},{workspace});
  const delivered=()=>attachment(ctx(),task,attempt);
  assert.match(delivered(),/用年費/);
  change('decision',{id,value:'改月費',supersedes:0});
  assert.equal(delivered(),'');
  assert.throws(()=>pinRequest(ctx(),body));
  assert.throws(()=>change('decision',{id,value:'錯誤取代',supersedes:0}));
  assert.deepEqual(preview().preview.map(n=>n.value),['改月費']);
  assert.equal(view().plans[0].notes.length,2);
  change('sleep',{id});
  assert.throws(()=>preview());
  change('sleep',{id});
  change('mode',{mode:'fresh'});
  assert.throws(()=>preview());
  change('mode',{mode:'normal'});
  pair();
  assert.throws(()=>preview());
});
