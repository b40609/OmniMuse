import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OwnerLibrary, versionOf } from './library.mjs';
import { RoutineStore, normalizeSchedule, nextSlot, computeDueSlot } from './routines.mjs';
import { continuationRows, suggestedAction, noticeBadge, searchOwnerRows } from './ui-app.mjs';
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

test('D13.01 同一時間提醒去重，重新啟動、已讀與完成狀態分開',()=>{
  const dir=temp();
  const change=body=>new OwnerLibrary(dir).change([],[],body,100);
  const list=now=>new OwnerLibrary(dir).view([],[],undefined,now);
  assert.throws(()=>change({action:'remind',label:'過去',due:100}));
  for(let i=0;i<2;i++) change({action:'remind',label:'看報價',due:200});
  assert.equal(list(199).notices.length,0);
  assert.equal(list(200).reminders.length,1);
  const [notice]=list(200).notices;
  assert.equal(notice.level,1);
  new OwnerLibrary(dir).change([],[],{action:'dismiss',notice:notice.id},201);
  assert.equal(list(202).notices.length,0);
  assert.equal(list(202).reminders.length,1);
  change({action:'finish-reminder',id:notice.reminderId});
  assert.equal(list(203).reminders.length,0);
});

test('D13.03 D13.04 週一收件可跨日提前，補跑窗口、時效和暫停不互相覆寫',async()=>{
  const dir=temp();
  const store=new RoutineStore(dir), ledger=new OrchestratorLedger(dir);
  const start=Date.parse('2026-12-20T22:00Z');
  const schedule={time:'00:15',type:'weekly',timeZone:'UTC',daysOfWeek:[1],
    prepareMinutes:45,graceMinutes:5,freshMinutes:60};
  for (const bad of [{prepareMinutes:-1},{graceMinutes:121},{freshMinutes:0.5}])
    assert.throws(()=>normalizeSchedule({...schedule,...bad}));
  const r=store.create({name:'週報',prompt:'整理',schedule},start);
  const slot=nextSlot(r,start);
  assert.deepEqual(slot,{key:'2026-12-21@00:15',due:Date.parse('2026-12-20T23:30Z'),deliverBy:Date.parse('2026-12-21T00:15Z')});
  assert.equal(computeDueSlot(r,slot.due-1),null);
  assert.equal(computeDueSlot(r,slot.due+300000),slot.key);
  assert.equal(computeDueSlot(r,slot.due+300001),null);
  assert.equal(computeDueSlot({...r,resumedAt:new Date(slot.due+1).toISOString()},slot.due+2),null);
  const calls=[];
  for(const nowMs of [slot.due,slot.due+1]) await store.tick({ledger,nowMs,submitAndWake:payload=>calls.push(payload)});
  assert.equal(calls.length,1);
  assert.match(calls[0].prompt,/整理.*2026-12-21T00:15.*60 分鐘/s);
  assert.equal(nextSlot(store.get(r.routineId),slot.due).key,'2026-12-28@00:15');
});

test('D13.06 D13.07 跨夜安靜、例外、各連線密度與合併上限不清掉原件',()=>{
  const list=[{id:'urgent',level:0},{id:'q',level:1,taskId:'a'},
    {id:'v1',level:2,taskId:'b',bindingId:'one'},{id:'v2',level:2,taskId:'b',bindingId:'one'},
    {id:'progress',level:3,taskId:'c',bindingId:'two'}];
  const at=hour=>new Date(2026,1,5,hour);
  const p={start:'22:00',end:'07:00'};
  assert.equal(noticeBadge(list,p,at(22)),'');
  assert.equal(noticeBadge(list,{...p,urgent:true},at(1)),'1');
  assert.equal(noticeBadge(list,p,at(7)),'3');
  assert.equal(noticeBadge(list,{density:{one:'decisions'}},at(12)),'2');
  assert.equal(noticeBadge(list,{density:{two:'all'},limit:3},at(12)),'3+');
  assert.equal(list.length,5);
});

test('D15.01 D15.02 D15.03 以裝置日期、授權投影、兩字及正規化條件搜尋，其他動作僅產生建議',()=>{
  const now=new Date(2026,11,18);
  const rows=['甲','乙'].map((project,i)=>({project,worker:'w',kind:'artifacts',time:new Date(2026,11,10),
    fields:{標題:'臺灣Ａ報價',助理:'小禾',交件:'表格'},content:'臺灣Ａ報價 小禾 表格',item:i}));
  const find=query=>searchOwnerRows(rows,query,{type:'all',project:'甲',worker:'w'},now).matches.map(m=>m.item);
  assert.deepEqual(find('報價'),[0]);
  assert.deepEqual(find('上星期 台灣A 那份表格'),[0]);
  assert.deepEqual(find('小禾上次整理的報價'),[0]);
  assert.deepEqual(find('昨天報價'),[]);
  const work=(id,time,extra={})=>({taskId:id,title:'研究',project:'甲',status:'in_progress',
    currentAttemptId:id,attempts:[{attemptId:id,stopState:'none',bindingId:'b',worker:'w',updatedAt:time}],...extra});
  const yesterday=new Date(2026,11,17,23,59);
  const tasks=[work('early',new Date(2026,11,17)),work('late',yesterday),work('new',now),
    ...[{project:'乙'},{redacted:true},{ownerMemberId:'friend'},{teamRoot:'root'},{grantId:'g'},
      {status:'done'},{status:'stopped'},{currentAttemptId:'other'}].map(x=>work('excluded',yesterday,x))];
  const resume=suggestedAction('請幫我繼續昨天那個。');
  assert.equal(resume.kind,'resume');
  const matches=(binding)=>continuationRows(tasks,resume.value,'甲',()=>binding,now).map(r=>r.task.taskId);
  assert.deepEqual(matches('b'),['late','early']);
  assert.deepEqual(matches('rebound'),[]);
  tasks[1].attempts[0].stopState='stop_requested';
  assert.deepEqual(matches('b'),['early']);
  assert.equal(suggestedAction('繼續撰寫一份新的報告'),null);
  assert.equal(suggestedAction('繼續修改上次的報告').value,'報告');
  assert.equal(suggestedAction('以後請用繁體中文').field,'語言');
  assert.equal(suggestedAction('明天提醒我核對').kind,'reminder');
  assert.equal(suggestedAction('每週比價').kind,'routine');
  assert.equal(suggestedAction('幫我找出報價').kind,'find');
  assert.equal(suggestedAction('以後直接幫我付款'),null);
});

test('D14.07 核准綁定內容與段落，新版未核准，改選保留舊紀錄且舊請求無效',()=>{
  const lib=new OwnerLibrary(temp()), task=root();
  const view=()=>lib.view([task],[]).versions;
  const old=view().first;
  const adopt=(version,adoptionKey,at)=>lib.change([task],[],{action:'adopt',version,adoptionKey,
    currentAttemptId:task.currentAttemptId,lines:[0]},at);
  adopt(old.id,null,100);
  task.attempts.push(output('new','第二版'));
  task.currentAttemptId='new';
  const next=view().new;
  assert.equal(next.adopted,null);
  assert.deepEqual(view().first.adopted,[0]);
  adopt(next.id,next.adoptionKey,200);
  assert.throws(()=>adopt(old.id,next.adoptionKey,300));
  assert.deepEqual(view().first.previousApprovals,[{at:100,lines:[0]}]);
  assert.equal(view().first.adopted,null);
  task.attempts[0].summary='已變更';
  assert.deepEqual(view().first.previousApprovals,[]);
});

test('D14.11 D07.08 原版與多層衍生關係、更新通知去重、換綁及失效隔離',()=>{
  let bindingId='first';
  const library=new OwnerLibrary(temp(),()=>({bindingId,ownerMemberId:'owner',status:'ready'}));
  const original=root();
  const derive=(parent,id)=>({...root(),taskId:id,title:id,currentAttemptId:id,allowSharing:false,
    sourceVersion:versionOf(parent.attempts.at(-1)),attempts:[output(id,'PRIVATE_BODY')]});
  const child=derive(original,'report'), leaf=derive(child,'slides');
  const tasks=[leaf,child,original,{...derive(original,'friend'),ownerMemberId:'friend'},
    {...derive(original,'hidden'),redacted:true},{...derive(original,'other'),grantId:'loan'}];
  const view=()=>library.view(tasks,[]);
  const alerts=()=>view().notices.filter(n=>n.sourceUpdate);
  assert.deepEqual(view().links.root.children.map(x=>x.taskId),['report']);
  assert.equal(view().links.slides.source.taskId,'report');
  assert.deepEqual(alerts(),[]);
  original.attempts.push({...output('second','修正金額'),status:'in_progress'});
  original.currentAttemptId='second';
  assert.deepEqual(alerts(),[]);
  original.attempts.at(-1).status='done';
  const before=structuredClone(tasks);
  assert.deepEqual(view().links.report.source,{taskId:'root',attemptId:'first',number:1,
    latestAttemptId:'second',latestNumber:2});
  assert.equal(view().links.slides.needsReview,true);
  assert.deepEqual(alerts().map(n=>n.taskId).sort(),['report','slides']);
  assert.doesNotMatch(JSON.stringify(view().links),/PRIVATE_BODY|friend|hidden|other/);
  for (const n of alerts()) library.change(tasks,[],{action:'dismiss',notice:n.id});
  assert.deepEqual(alerts(),[]);
  assert.deepEqual(tasks,before);
  tasks.push(derive(original,'current'));
  assert.equal(view().links.current.needsReview,undefined);
  original.attempts.push(output('third','再次修正'));
  original.currentAttemptId='third';
  assert.equal(alerts().length,3);
  bindingId='rebound';
  assert.equal(view().links.root,undefined);
  assert.equal(view().links.report.unavailable,true);
  assert.deepEqual(alerts(),[]);
  bindingId='first';
  original.attempts[0].summary='被替換';
  assert.equal(view().links.report.source,undefined);
  assert.deepEqual(alerts().map(n=>n.taskId),['current']);
});

test('D07.08 D14.11 原件變更段落定位與受影響衍生段落計算，換綁與無變更時歸零',()=>{
  let bindingId='first';
  const library=new OwnerLibrary(temp(),()=>({bindingId,ownerMemberId:'owner',status:'ready'}));
  const original={...root(),attempts:[output('v1','方案說明\n月費 USD 50\n未含稅')]};
  const derived={...root(),taskId:'summary',title:'管理層摘要',currentAttemptId:'d1',allowSharing:false,
    sourceVersion:versionOf(original.attempts[0]),
    attempts:[output('d1','摘要開頭\n目前估算 USD 50 每月\n結論不變')]};
  const tasks=[derived,original];
  assert.equal(library.view(tasks,[]).impact.summary,undefined);
  original.attempts.push(output('v2','方案說明\n月費 USD 65\n未含稅'));
  original.currentAttemptId='v2';
  const res=library.view(tasks,[]);
  assert.deepEqual(res.impact.summary,{sourceLines:[2],attemptId:'d1',derivedLines:[1]});
  assert.doesNotMatch(JSON.stringify(res.impact),/USD|方案說明|摘要開頭/);
  bindingId='rebound';
  assert.equal(library.view(tasks,[]).impact.summary,undefined);
});

test('D09.04 D13.02 到期重開兩端同一提醒，處理後不再出現',()=>{
 const dir=temp(), t=root(), now=Date.now();
 t.attempts[0].status=t.status='waiting_input';
 t.pendingQuestion={requestId:'a',question:'年繳？'};
 const question=JSON.stringify([t.taskId,t.currentAttemptId,'a']);
 const change=(body,at)=>new OwnerLibrary(dir).change([t],[],body,at);
 const view=at=>new OwnerLibrary(dir).view([t],[],undefined,at).notices;
 change({action:'defer',question,later:true},now);
 assert.equal(view(now+3599999).length,0);
 const end=now+3600000, row=view(end);
 assert.equal(row.length,1);
 for(const ms of [0,1,30000])assert.deepEqual(view(end+ms).map(n=>n.id),[row[0].id]);
 change({action:'dismiss',notice:row[0].id},end+30001);
 assert.deepEqual(view(end+86400000),[]);
});
test('D12.03 D01.03 歧義無自動生效，付款寄送不變成偏好',()=>{
 for(const s of ['就那樣','換回去','下次付款給他','以後寄給大家','請記住我的密碼'])assert.equal(suggestedAction(s),null);
 assert.equal(suggestedAction('以後用繁中').field,'語言');
});
