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

test('D12.06 opt-in only, adopted corrections grouped by binding and project, no raw feedback or grants',()=>{
  const {ctx,pair}=fixture();
  const who=pair(), c=ctx();
  const change=(choice,id,extra={})=>changeDesk(c,{action:'learning',...who,choice,id,
    confirm:true,revision:c.state.desk.revision,...extra});
  const view=()=>deskView(c).learning;
  const add=(project,overrides={})=>{
    const taskId=randomUUID();
    const a={attemptId:taskId,revisionFromAttemptId:'prev',worker:who.workerId,bindingId:who.bindingId,
      status:'done',summary:'報告',revisionFeedback:'請先列結論。私人文字'};
    c.state.tasks.push({taskId,currentAttemptId:taskId,ownerMemberId:'owner',executorMemberId:'owner',
      project,attempts:[{attemptId:'prev',bindingId:who.bindingId},a],...overrides});
    c.library.adopted[taskId]={id:versionOf(a),lines:[0]};
  };
  add('甲'); add('甲'); add('乙'); add('甲',{grantId:'no'});
  assert.equal(view().enabled,false);
  change('enable');
  assert.deepEqual(view().suggestions,[]);
  add('甲');
  const [item]=view().suggestions;
  assert.equal(item.count,3);
  assert.doesNotMatch(JSON.stringify(view()),/私人文字/);
  change('skip',item.id);
  assert.deepEqual(view().suggestions,[]);
  add('甲');
  c.state.desk.mode='project';
  assert.throws(()=>change('assistant',item.id));
  change('project',item.id);
  assert.equal(c.state.desk.rules[0].project,'甲');
  assert.equal(c.state.desk.rules[0].value,item.value);
  assert.deepEqual(view().suggestions,[]);
  add('乙'); add('乙');
  change('mute',view().suggestions[0].id);
  add('乙');
  assert.deepEqual(view().suggestions,[]);
  assert.throws(()=>change('enable',null,{bindingId:'stale'}));
  change('disable');
  assert.equal(view().enabled,false);
});

test('D14.05 revision locations and attachment-sensitive versions', async()=>{
  const {revisionLocation}=await import('./ui-app.mjs');
  assert.equal(revisionLocation('text','abc','abc abc'),null);
  assert.equal(revisionLocation('text','abc','xxabc'),'第 3 至 5 字「abc」');
  assert.equal(revisionLocation('time','01:60:02'),null);
  assert.equal(revisionLocation('area','80,50,21,5'),null);
  assert.match(revisionLocation('area','80,50,20,5'),/寬 20%/);
  assert.equal(revisionLocation('cells','a1:b3'),'表格 A1:B3');
  assert.equal(revisionLocation('page','0'),null);
  const a={attemptId:'a',worker:'omi',bindingId:'b',summary:'相同'};
  assert.equal(versionOf(a),versionOf({...a,attachments:[{id:'legacy'}]}));
  assert.notEqual(versionOf(a),versionOf({...a,attachmentVersion:1,attachments:[{id:'file'}]}));
});

test('D15.02 device-local reminders prefill only explicit future times',async()=>{
  const {reminderTime}=await import('./ui-app.mjs');
  const now=new Date(2026,11,31,13,1);
  assert.equal(reminderTime('明天下午三點半提醒我收件',now),'2027-01-01T15:30');
  assert.equal(reminderTime('今晚八點提醒我收件',now),'2026-12-31T20:00');
  assert.equal(reminderTime('後天 09:10 提醒我收件',now),'2027-01-02T09:10');
  for(const s of ['今天上午十點','明天三點','明天 24:00','明天 10:70','下週'])
    assert.equal(reminderTime(s+'提醒我收件',now),'');
});

test('D12.10 D14.11 portable templates accept only public selections',async()=>{
  const {workTemplate}=await import('./ui-app.mjs');
  const valid={schema:'omnimuse-template/1',flow:'擷取待辦事項',role:'研究員',format:'條列',rule:'保留原幣及單位'};
  assert.match(workTemplate(valid),/擷取待辦事項/);
  assert.equal(workTemplate({...valid,project:'private'}),null);
  assert.equal(workTemplate({...valid,role:'private'}),null);
});

test('D13.02 check-in is opt-in, zone specific, skippable and respects weekdays',async()=>{
  const {dailyCheckIn}=await import('./ui-app.mjs');
  const pref={zone:'Asia/Taipei',weekdays:true,at:'17:00'};
  const now=new Date('2026-12-18T09:00:00Z');
  assert.equal(dailyCheckIn({},now),'');
  assert.equal(dailyCheckIn(pref,now),'2026-12-18');
  assert.equal(dailyCheckIn({...pref,dismissed:'2026-12-18'},now),'');
  assert.equal(dailyCheckIn(pref,new Date(+now-1)),'');
  assert.equal(dailyCheckIn(pref,new Date(+now+86400000)),'');
});

test('D14.12 encrypted transfer payload includes inert private attachment previews only by opt-in',()=>{
  const old=fixture(), next=fixture();
  old.publish(old.pair());
  const state=old.ledger.load();
  state.tasks[0].attempts[0].attachments=[{name:'備註.txt',previewText:'PRIVATE_FILE',internal:'EXCLUDED'}];
  old.ledger.save(state);
  assert.doesNotMatch(JSON.stringify(old.move('export')),/PRIVATE_FILE/);
  const data=old.move('export',{includeAttachments:true});
  assert.doesNotMatch(JSON.stringify(data),/EXCLUDED/);
  const malicious=structuredClone(data);
  malicious.archive[0].attachments[0].dataUrl='data:text/html;base64,AAAA';
  assert.throws(()=>next.move('restore',{data:malicious}));
  next.move('restore',{data});
  assert.equal(next.view().archive[0].attachments[0].previewText,'PRIVATE_FILE');
  assert.doesNotMatch(JSON.stringify(next.move('export')),/PRIVATE_FILE/);
});

test('D14.12 alternate original directory deduplicates, verifies file types, review period and capacity',async()=>{
  const {OriginalStore,decodeOriginal}=await import('./originals.mjs');
  const directory=mkdtempSync(join(tmpdir(),'om-external-'));
  const store=new OriginalStore('unused',{directory,limitBytes:3,reviewDays:3});
  const file=decodeOriginal('text/plain','YWJj');
  assert.throws(()=>decodeOriginal('application/pdf','YWJj'));
  assert.throws(()=>decodeOriginal('image/svg+xml','YWJj'));
  assert.throws(()=>store.read('../invalid'));
  store.save([file,file]);store.save([file]);
  assert.equal(store.read(file.sha256).toString(),'abc');
  assert.deepEqual(store.usage(Date.now()+4*86400000),{external:true,limitBytes:3,reviewDays:3,bytes:3,count:1,review:1});
  assert.throws(()=>store.save([decodeOriginal('text/plain','ZA==')]));
  store.relocate(file.sha256,true);
  assert.equal(store.usage().count,0);
  assert.throws(()=>store.read(file.sha256));
  assert.equal(store.read(file.sha256,true).toString(),'abc');
  assert.throws(()=>store.relocate(file.sha256,true));
  store.relocate(file.sha256,false);
  assert.equal(store.usage().count,1);
});

test('D13.05 派送失敗與重試可由同一識別追查，已成功重播不再派送',async()=>{
  const {ledger,routines}=fixture();
  const {routineId}=routines.create({name:'摘要',prompt:'PRIVATE_INPUT',requestedTarget:'omi',
    schedule:{type:'interval',intervalMinutes:15}});
  const requestId=randomUUID();
  let calls=0;
  const run=()=>routines.runRoutine(routineId,{ledger,manual:true,requestId,submitAndWake:async body=>{
    if (++calls===1) throw new Error('offline');
    return ledger.submitTask(body);
  }});
  assert.equal((await run()).triggered,false);
  const {task}=await run();
  assert.equal((await run()).deduplicated,true);
  assert.equal(calls,2);
  const events=ledger.readEvents().filter(e=>e.routineId===routineId && e.slotKey==='manual:'+requestId);
  assert.deepEqual(events.map(e=>e.type),['routine-dispatch-started','routine-failed','routine-dispatch-started','routine-triggered']);
  assert.equal(events.at(-1).taskId,task.taskId);
  assert.ok(!JSON.stringify(events).includes('PRIVATE_INPUT'));
});

test('D07.06 D12.09 跨日重載只接續目前決定與下一步',()=>{
 const {view,ctx,change,advance}=fixture();
 change('plan',{title:'年度報價',project:'甲',steps:'詢價\n比價\n核定'});
 const id=view().plans[0].id;
 change('step',{id,index:0,value:'已取得三份'});
 change('decision',{id,value:'三家'});
 change('decision',{id,value:'四家',supersedes:0});
 change('sleep',{id});advance(90000000);
 assert.equal(view().plans[0].sleeping,true);
 assert.throws(()=>change('step',{id,index:1,value:'比價'}));
 change('sleep',{id});
 const p=view().plans[0];
 assert.equal(p.title,'年度報價');assert.equal(p.steps.find(s=>!s.done).title,'比價');
 assert.equal(p.notes.at(-1).value,'四家');assert.equal(p.notes.at(-1).supersedes,0);
 change('step',{id,index:1,value:'完成'});assert.equal(view().plans[0].steps.find(s=>!s.done).title,'核定');
 assert.equal(ctx().state.tasks.length,0);
});
test('D13.02 D07.03 追蹤防重複、確認及停止',()=>{
 const {pair,publish,view,change,ledger}=fixture();
 const {ref,task}=publish(pair());change('track',{ref});assert.throws(()=>change('track',{ref}));
 const id=view().tracks[0].id;change('toggleTrack',{id});assert.equal(view().tracks[0].paused,true);
 change('toggleTrack',{id});ledger.requestRevision(task.taskId,{feedback:'重查'});
 const key=view().tracks[0].key;
 for(let i=0;i<3;i++){assert.equal(view().tracks.length,1);assert.equal(view().tracks[0].key,key)}
 change('ack',{id,key});assert.equal(view().tracks[0].changed,false);
 change('stopTrack',{id});assert.deepEqual(view().tracks,[]);
});

test('D06.02 D12.02 D12.09 逐欄核對偏好來源、單次覆寫、還原與過期',()=>{
  const {pair,ctx,view,change,advance}=fixture();
  const who=pair(), other=pair('muse-trial');
  const fields=['格式','語言','核對方式','其他'];
  const read=(options={})=>resolveRequest(ctx(),{...who,project:'甲',...options}).preview;
  for (const scope of ['personal','assistant','project']) {
    for (const field of fields) {
      change('rule',{...who,scope,field,project:scope==='project'?'甲':'',value:scope+field});
    }
    assert.deepEqual(read(),fields.map(field=>({scope,field,value:scope+field})));
  }
  assert.deepEqual(read(other),[]);
  assert.ok(read({project:'乙'}).every(r=>r.scope==='assistant'));
  for (const field of fields) {
    const override=read({field,once:'臨時'});
    assert.equal(override.length,4);
    assert.deepEqual(override.find(r=>r.field===field),{field,value:'臨時',scope:'once'});
    assert.deepEqual(override.filter(r=>r.field!==field),read().filter(r=>r.field!==field));
    const current=view().rules.find(r=>r.scope==='project' && r.field===field);
    assert.equal(current.inherited,'assistant'+field);
    change('reset',{id:current.id,inherited:current.inherited});
    assert.equal(read().find(r=>r.field===field).scope,'assistant');
  }
  advance(3*86400000);
  assert.deepEqual(read(),[]);
});

test('D07.03 追蹤只在版本或結果變動分析一次，暫停和過期不分析',()=>{
  const {pair,publish,change,view,ledger}=fixture();
  const {ref,task}=publish(pair());
  change('track',{ref});
  const read=()=>view().tracks[0];
  assert.equal(read().analysis,undefined);
  const touch=()=>{const state=ledger.load();state.tasks[0].updatedAt=new Date().toISOString();ledger.save(state);};
  touch();
  assert.equal(read().analysis,undefined);
  ledger.requestRevision(task.taskId,{feedback:'補充'});
  assert.equal(read().analysis.sequence,1);
  touch();touch();
  assert.equal(read().analysis.sequence,1);
  change('toggleTrack',{id:read().id});
  ledger.recordAttemptUpdate(task.taskId,ledger.getTask(task.taskId).currentAttemptId,{status:'done',summary:'補充完畢'});
  assert.equal(read().analysis.sequence,1);
  change('toggleTrack',{id:read().id});
  assert.equal(read().analysis.sequence,2);
  const state=ledger.load();state.desk.tracks[0].until=1;ledger.save(state);
  ledger.requestRevision(task.taskId,{feedback:'第三版',baseAttemptId:ledger.getTask(task.taskId).currentAttemptId});
  assert.equal(read().analysis.sequence,2);
  assert.equal(ledger.listTasks().length,1);
});
