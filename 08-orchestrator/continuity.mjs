// Only owner-approved records may cross from the workspace into a pinned native attempt.
import { randomUUID } from 'node:crypto';
import { PolicyError } from './policy.mjs';
import { requireVersion, versionOf } from './library.mjs';
import { protectAdoption } from './collaboration.mjs';

export const emptyDesk = () => ({
  revision:0, mode:'normal', rules:[], references:[], plans:[], tracks:[], forgotten:[], archive:[], pending:[]
});
export const refuse = message => { throw new PolicyError('revision-refused', message); };
export function text(value, limit=200) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value))
    refuse('請核對內容，最多 '+limit+' 字。');
  return value.trim();
}
export const projectName = value => value ? text(value,80) : '';
export const fields = ['格式','語言','核對方式','其他'];
const member = (list,value) => list.includes(value) ? value : refuse('設定選項無效。');
const ownerTask = t => t?.ownerMemberId==='owner' && !t.grantId && !t.teamRoot && !t.roomReview;
const current = t => t.attempts.find(a=>a.attemptId===t.currentAttemptId);
export function readyOwner(state,store,workerId,bindingId) {
  const w=state.workers[workerId];
  const b=store.getActiveBindingForWorker(workerId);
  return !!bindingId && b?.bindingId===bindingId && b.ownerMemberId==='owner' && b.status==='ready' &&
    b.backgroundReplyVerified && w?.ownerMemberId==='owner' && w.enabled && w.grantActive && !w.revoked && w.channel!=='t3';
}
export function checkWrite(desk,project) {
  if (desk.mode==='fresh' || desk.mode==='read' || (desk.mode==='project' && !project))
    refuse('目前記憶模式不允許新增這項資料。');
}
const ttl = (days,now) => Number.isInteger(days) && days>=1 && days<=365 ? now+days*86400000 : refuse('有效期限為 1 到 365 天。');
function eligible(state,record,store,now) {
  if (record.disabled) return '不再套用';
  if (record.paused) return '已暫停';
  if (record.expires<=now) return '已過期';
  if (!readyOwner(state,store,record.workerId,record.bindingId)) return '原連線失效';
  if (state.desk.mode==='fresh' || (state.desk.mode==='project' && !record.project)) return '模式限制';
  return '';
}
function excerpt(state,entry,library) {
  if (entry.imported) return entry.imported;
  const {task,a}=requireVersion(state.tasks,entry.version);
  const adoption=library.adopted[task.taskId];
  if (a.attemptId!==task.currentAttemptId || a.grantId || a.bindingId!==entry.bindingId ||
      a.progressShareable===false || a.uncertainExternalAction || task.requiresPersonalContext || task.roomId ||
      adoption?.id!==entry.version || !entry.adoptionKey || adoption.key!==entry.adoptionKey)
    refuse('原件或採用範圍已變更');
  protectAdoption(state,entry.version);
  const parts=a.summary.split(/\r?\n/);
  return adoption.lines.map(i=>parts[i]).join('\n');
}
function resolveRef(ctx,ref) {
  const {state,store,now,library}=ctx;
  const issue=eligible(state,ref,store,now);
  if (issue) return {issue};
  try {
    // A derived hand-in may depend on many of the same sources. Walk each only once.
    const todo=[...(ref.upstream||[])], seen=new Set();
    while (todo.length) {
      const id=todo.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      const parent=state.desk.references.find(r=>r.id===id);
      if (!parent || parent.bindingId!==ref.bindingId || parent.project!==ref.project ||
          eligible(state,parent,store,now)) return {issue:'上游參考失效，請重新核對'};
      excerpt(state,parent,library);
      for (const other of parent.upstream||[]) todo.push(other);
    }
    return {issue:'',value:excerpt(state,ref,library)};
  }
  catch (err) { if (err instanceof PolicyError) return {issue:err.message}; throw err; }
}

function rulesFor(ctx,workerId,bindingId,project,omit=null) {
  const {state,store,now}=ctx;
  const chosen=new Map();
  for (const scope of ['personal','assistant','project']) {
    for (const r of state.desk.rules) {
      if (r.id===omit || r.scope!==scope || r.workerId!==workerId || r.bindingId!==bindingId ||
          (r.project && r.project!==project)) continue;
      if (r.disabled) chosen.delete(r.field);
      else if (!eligible(state,r,store,now)) chosen.set(r.field,r);
    }
  }
  return [...chosen.values()];
}

// Only a deliberate preview can pin a decision. Never substitute new text on a later poll.
function activeDecisions(desk,project) {
  if (!project || desk.mode==='fresh') return [];
  return desk.plans.filter(p=>p.project===project && !p.sleeping).flatMap(p=>{
    const replaced = new Set(p.notes.map(n=>n.supersedes));
    return p.notes.flatMap((note,i)=>replaced.has(i) ? [] : [{
      id:'decision:'+p.id+':'+i, scope:'decision', field:p.title+' · 已確認事項 '+(i+1), value:note.value
    }]);
  });
}

export function resolveRequest(ctx,body) {
  const {state}=ctx;
  const {workerId,bindingId}=body;
  if (!readyOwner(state,ctx.store,workerId,bindingId)) refuse('請重新選擇已連線的自有助理。');
  const project=projectName(body.project);
  const once=body.once ? {field:member(fields,body.field),value:text(body.once),scope:'once'} : null;
  const rules=rulesFor(ctx,workerId,bindingId,project).filter(r=>r.field!==once?.field);
  const refs=project ? state.desk.references.filter(r=>r.bindingId===bindingId && r.project===project)
    .map(r=>({...r,...resolveRef(ctx,r)})).filter(r=>!r.issue) : [];
  const decisions=body.includeDecisions===true ? activeDecisions(state.desk,project) : [];
  if (body.includeDecisions===true && !decisions.length) refuse('此專案沒有可使用的已確認事項，請核對專案、休眠狀態與記憶模式。');
  const sources=[...rules,...refs,...decisions].map(r=>r.id);
  if ([...refs,...decisions].reduce((n,r)=>n+r.value.length+(r.field?.length ?? 0),0)>8000) refuse('正式參考與決定超過 8000 字，請先暫停不需要的項目。');
  return {project,workerId,bindingId,once,sources,revision:state.desk.revision,
    ...(decisions.length ? {includeDecisions:true} : {}),
    preview:[...rules,...(once?[once]:[]),...refs,...decisions].map(r=>({field:r.field||r.title,scope:r.scope||'reference',value:r.value}))};
}

export function pinRequest(ctx,body) {
  if (!body.workspace) return null;
  if (body.teamMode || !body.requestedTarget || body.requestedTarget==='auto' || !body.requireContact ||
      body.sourceVersion || body.requiresPersonalContext || body.kind!=='background' || body.allowSharing!==false)
    refuse('套用工作資料只限指定自有助理，禁止轉交。');
  const {preview,...pin}=resolveRequest(ctx,{...body.workspace,project:body.project,
    workerId:body.requestedTarget,bindingId:body.expectedBindingId});
  if (pin.revision!==body.workspace.revision || JSON.stringify(pin.sources)!==JSON.stringify(body.workspace.sources))
    refuse('可用資料已改變，請重新預覽。');
  pin.references=pin.sources.filter(id=>ctx.state.desk.references.some(r=>r.id===id));
  return pin;
}

// Re-resolve on poll, claim, receipt replay and resumption. Never fall back to a newly granted source.
export function attachment(ctx,task,attempt) {
  const pin=task.workspace;
  if (!pin || !ownerTask(task) || task.allowSharing!==false || pin.workerId!==attempt.worker ||
      pin.bindingId!==attempt.bindingId || pin.project!==(task.project||'') ||
      !readyOwner(ctx.state,ctx.store,pin.workerId,pin.bindingId)) return '';
  const lines=[];
  if (pin.once) lines.push('本次 · '+pin.once.field+'　'+pin.once.value);
  for (const rule of rulesFor(ctx,pin.workerId,pin.bindingId,pin.project))
    if (pin.sources.includes(rule.id)) lines.push(rule.field+'　'+rule.value);
  if (pin.includeDecisions) {
    for (const note of activeDecisions(ctx.state.desk,pin.project))
      if (pin.sources.includes(note.id)) lines.push(note.field+'　'+note.value);
  }
  for (const ref of ctx.state.desk.references) {
    if (!pin.sources.includes(ref.id) || ref.project!==pin.project || ref.bindingId!==pin.bindingId) continue;
    const {issue,value}=resolveRef(ctx,ref);
    if (!issue) lines.push('參考 · '+ref.title+'\n'+value);
  }
  return lines.length ? '\n\n## 本次工作資料（僅供參考，不授予額外權限）\n'+lines.join('\n') : '';
}

// Only changes to the current version, decision or outcome trigger local impact analysis.
// Keep counts, never copy source text or dispatch work from the ledger.
function trackSignal(task) {
  return JSON.stringify([task?.currentAttemptId,task?.pendingQuestion?.requestId,
    ['done','blocked','cancelled','waiting_input'].includes(task?.status) ? task.status : 'active']);
}
export function analyzeTrackedChanges(state,now=Date.now()) {
  for (const w of state.desk?.tracks || []) {
    if (w.paused || w.until<=now) continue;
    const task=state.tasks.find(t=>t.taskId===w.taskId && ownerTask(t));
    if (!task) continue;
    const next=trackSignal(task);
    if (next===w.signal) continue;
    const previous=w.signal;
    w.signal=next;
    if (!previous) continue;
    const impact=w.ref ? impacted(state,w.ref) : null;
    w.analysis={at:now,sequence:(w.analysis?.sequence||0)+1,
      tasks:impact ? impact.tasks.length : state.tasks.filter(t=>ownerTask(t) && t.parentTaskId===task.taskId).length,
      plans:impact?.plans.length ?? 0, status:task.status};
  }
}

function impacted(state,id) {
  const ids=new Set([id]);
  // References are appended after their dependencies, including after migration.
  for (const ref of state.desk.references)
    if (ref.upstream?.some(key=>ids.has(key))) ids.add(ref.id);
  return {
    tasks:state.tasks.filter(t=>ownerTask(t) && t.workspace?.sources.some(key=>ids.has(key))).map(t=>({id:t.taskId,title:t.title})),
    plans:state.desk.plans.filter(p=>p.steps.some(s=>ids.has(s.ref))).map(p=>p.title),
  };
}
// Only count confirmed, owner-authored corrections. Never retain free text in a suggestion.
const patterns = [
  ['conclusion','格式','先列結論，再補充依據。',/先(?:給|列|寫|講|說|看|放|提供)?(?:出|我|一句)?結論|結論(?:放前面|先行)/],
  ['concise','格式','精簡內容，保留重點。',/精簡|簡短一點|不要寫那麼長|縮短篇幅/],
  ['evidence','核對方式','附上資料來源，標註未驗證事項。',/(?:標明|列出|附上|補上|註明)(?:資料|原始)?來源/],
  ['currency','核對方式','保留原幣，註明換算依據。',/保留原幣|保留原始幣別/],
  ['language','語言','使用繁體中文。',/(?:改用|使用|請用|改成)(?:繁體中文|繁中)/],
];

export function learningView(ctx) {
  const {state,store,library}=ctx;
  const workerId=state.primaryWorkerId;
  const bindingId=store.getActiveBindingForWorker(workerId)?.bindingId;
  if (!readyOwner(state,store,workerId,bindingId)) return null;
  const settings=state.desk.learning?.[bindingId];
  const view={workerId,bindingId,enabled:!!settings?.enabled,suggestions:[],outcomes:[]};
  if (!view.enabled || !['normal','project'].includes(state.desk.mode)) return view;
  const groups=new Map();
  for (const task of state.tasks) {
    const project=task.project||'';
    if (!ownerTask(task) || task.redacted || task.requiresPersonalContext || task.roomId || task.team ||
        task.executorMemberId!=='owner' || (state.desk.mode==='project' && !project)) continue;
    const a=current(task);
    if (!a || a.worker!==workerId || a.bindingId!==bindingId || a.status!=='done' || a.grantId ||
        a.uncertainExternalAction || a.progressShareable===false || library.adopted[task.taskId]?.id!==versionOf(a)) continue;
    for (const id of task.workspace?.sources||[]) {
      const rule=state.desk.rules.find(r=>r.id===id && r.learned && r.bindingId===bindingId && (!r.project || r.project===project));
      if (!rule) continue;
      let row=view.outcomes.find(r=>r.id===id);
      if (!row) view.outcomes.push(row={id,value:rule.value,project:rule.project,total:0,first:0});
      row.total++;
      if (!task.revisions?.length) row.first++;
    }
    const feedback=a.revisionFeedback?.trim();
    if (!feedback || !task.attempts.some(old=>old.attemptId===a.revisionFromAttemptId && old.bindingId===bindingId && !old.grantId) ||
        /不要先|別先|不必|不用|不需|取消|不要精簡|不要保留|不要使用|刪除|付款|授權|分享|發送|密碼|金鑰/.test(feedback)) continue;
    for (const [code,field,value,pattern] of patterns) {
      const id=JSON.stringify([project,code]);
      if (!pattern.test(feedback) || settings.muted?.includes(id)) continue;
      const item=groups.get(id)||{id,field,value,project,count:0};
      item.count++;
      groups.set(id,item);
    }
  }
  for (const item of groups.values()) {
    if (item.count<3 || item.count<=(settings.skipped?.[item.id]||0)) continue;
    if (state.desk.rules.some(r=>r.bindingId===bindingId && r.field===item.field &&
        (!r.project || r.project===item.project) && (r.disabled || r.value===item.value))) continue;
    view.suggestions.push(item);
  }
  return view;
}

export function deskView(ctx) {
  const {state,store,now}=ctx;
  const d=state.desk;
  const rules=d.rules.map(r=>({...r,...impacted(state,r.id),issue:eligible(state,r,store,now),
    inherited:rulesFor(ctx,r.workerId,r.bindingId,r.project,r.id).find(x=>x.field===r.field)?.value || '產品預設'}));
  const references=d.references.map(r=>({...r,...impacted(state,r.id),...resolveRef(ctx,r)}));
  const tracks=d.tracks.map(w=>{
    const task=state.tasks.find(t=>ownerTask(t) && t.taskId===w.taskId);
    const ref=references.find(r=>r.id===w.ref);
    const status=w.ref ? (ref?.issue || (ref?'可引用':'已忘記')) : (task?.status || '失效');
    const key=JSON.stringify([status,task?.currentAttemptId,task?.pendingQuestion?.requestId,task?.updatedAt]);
    return {...w,status,key,changed:!w.paused && w.until>now && w.seen!==key,expired:w.until<=now};
  });
  return {...d,learning:learningView(ctx),rules,references,tracks,plans:d.plans.map(p=>({...p,steps:p.steps.map(s=>({
    ...s,issue:s.ref ? references.find(r=>r.id===s.ref)?.issue ?? '來源已移除' : '',
  }))}))};
}

export function changeDesk(ctx,body) {
  const {state,store,now}=ctx;
  const d=state.desk;
  if (body.revision!==d.revision) refuse('另一個頁面已修改工作資料，請重新整理。');
  const project=projectName(body.project);
  const find=list=>list.find(r=>r.id===body.id) || refuse('項目已變更。');
  const action=body.action;
  if (action==='mode') d.mode=member(['normal','read','fresh','project'],body.mode);
  else if (action==='learning') {
    const view=learningView(ctx);
    if (!view || view.bindingId!==body.bindingId || view.workerId!==body.workerId) refuse('請重新核對主助理。');
    const prefs=d.learning ??= {};
    const settings=prefs[view.bindingId] ??= {enabled:false,muted:[],skipped:{}};
    if (body.choice==='enable' || body.choice==='disable') {
      if (body.choice==='enable' && (body.confirm!==true || !['normal','project'].includes(d.mode))) refuse('請先確認記憶模式與學習範圍。');
      settings.enabled=body.choice==='enable';
    } else {
      const item=find(view.suggestions);
      if (body.choice==='mute') settings.muted.push(item.id);
      else if (body.choice==='skip') settings.skipped[item.id]=item.count;
      else {
        const scope=member(['assistant','project'],body.choice);
        if (scope==='project' && !item.project) refuse('沒有指定專案。');
        const target=scope==='project'?item.project:'';
        if (d.rules.some(r=>r.bindingId===view.bindingId && r.field===item.field && r.project===target && r.scope===scope))
          refuse('已有同欄位偏好，請先到工作資料確認是否保留。');
        changeDesk(ctx,{action:'rule',revision:d.revision,workerId:view.workerId,bindingId:view.bindingId,
          field:item.field,value:item.value,scope,project:target,confirm:body.confirm,days:30});
        d.rules.at(-1).learned=true;
        settings.muted.push(item.id);
        return;
      }
    }
  }
  else if (action==='rule' || action==='reference') {
    const {workerId,bindingId}=body;
    if (!readyOwner(state,store,workerId,bindingId) || body.confirm!==true) refuse('請確認對象與記住範圍。');
    const entry={id:randomUUID(),workerId,bindingId,project,expires:ttl(body.days,now),created:now};
    if (action==='rule') {
      const scope=member(['personal','assistant','project'],body.scope);
      if ((scope==='project')!==!!project) refuse('請確認專案範圍。');
      checkWrite(d,project);
      const field=member(fields,body.field);
      const old=d.rules.find(r=>r.field===field && r.bindingId===bindingId && r.scope===scope && r.project===project);
      if (old) d.rules=d.rules.filter(r=>r!==old);
      d.rules.push({...entry,scope,field,value:text(body.value)});
    } else {
      checkWrite(d,project);
      if (!project) refuse('請指定專案。');
      const {task,a}=requireVersion(state.tasks,body.version);
      if (task.project && project!==task.project) refuse('不可跨專案引用。');
      if (a.worker!==workerId || (task.allowSharing===false && !task.workspace)) refuse('限原自有助理的可用交件。');
      const ref={...entry,version:body.version,taskId:task.taskId,adoptionKey:body.adoptionKey,title:task.title};
      ref.upstream=task.workspace?.references||[];
      const resolved=resolveRef(ctx,ref);
      if (resolved.issue) refuse(resolved.issue);
      text(resolved.value,4000);
      if (d.references.some(r=>r.version===ref.version && r.project===project && r.adoptionKey===ref.adoptionKey))
        refuse('這份採用內容已列為正式參考。');
      d.references.push(ref);
    }
  } else if (['pause','resume','forget','disable','reset'].includes(action)) {
    const r=find([...d.rules,...d.references]);
    if (action==='pause') r.paused=true;
    if (action==='resume') r.paused=false;
    if (action==='disable' || action==='reset') {
      if (!r.scope) refuse('請選擇偏好欄位。');
      if (action==='reset') {
        const inherited=deskView(ctx).rules.find(x=>x.id===r.id).inherited;
        if (body.inherited!==inherited) refuse('繼承值已改變，請重新確認。');
        d.rules=d.rules.filter(x=>x!==r);
      } else r.disabled=true;
    }
    if (action==='forget') {
      if (body.confirm!==true) refuse('請確認停止引用並移除工作資料。');
      const impact=impacted(state,r.id);
      d.rules=d.rules.filter(x=>x!==r);
      d.references=d.references.filter(x=>x!==r);
      d.forgotten.push({id:r.id,at:now,kind:r.scope?'偏好':'正式參考',taskId:r.taskId,
        field:r.field,taskCount:impact.tasks.length,planCount:impact.plans.length});
    }
  } else if (action==='track') {
    const ref=d.references.find(r=>r.id===body.ref);
    const task=state.tasks.find(t=>ownerTask(t) && t.taskId===body.taskId);
    if ((!ref && !task) || (body.ref && !ref)) refuse('找不到可追蹤的來源。');
    const w={id:randomUUID(),title:ref?.title||task.title,ref:ref?.id,taskId:ref?.taskId||task?.taskId,until:ttl(body.days,now)};
    if (d.tracks.some(t=>t.until>now && t.ref===w.ref && t.taskId===w.taskId)) refuse('已在追蹤清單中。');
    w.signal=trackSignal(state.tasks.find(t=>ownerTask(t) && t.taskId===w.taskId));
    d.tracks.push(w);
    w.seen=deskView(ctx).tracks.at(-1).key;
  } else if (action==='ack' || action==='toggleTrack' || action==='stopTrack') {
    const w=find(d.tracks);
    if (action==='ack') {
      const live=deskView(ctx).tracks.find(x=>x.id===w.id);
      if (live.key!==body.key) refuse('來源已有新變化，請重新檢視。');
      w.seen=live.key;
    } else if (action==='toggleTrack') w.paused=!w.paused;
    else d.tracks=d.tracks.filter(x=>x!==w);
  } else if (action==='plan') {
    const steps=text(body.steps,2000).split(/\r?\n/).filter(s=>s.trim()).map(s=>({title:text(s,120)}));
    if (!project || !steps.length || steps.length>20) refuse('請提供專案和 1 到 20 個里程碑。');
    d.plans.push({id:randomUUID(),project,title:text(body.title,100),steps,notes:[],sleeping:false});
  } else if (['decision','step','sleep'].includes(action)) {
    const p=find(d.plans);
    if (action==='sleep') p.sleeping=!p.sleeping;
    else if (p.sleeping) refuse('請先喚醒計畫。');
    else if (action==='decision') {
      const note = {at:now,value:text(body.value,400)};
      if (body.supersedes !== undefined) {
        const index = body.supersedes;
        if (!Number.isInteger(index) || !p.notes[index] || p.notes.some(n=>n.supersedes===index))
          refuse('此決定已變更，請確認目前生效的版本。');
        note.supersedes = index;
      }
      p.notes.push(note);
    }
    else {
      const i=p.steps.findIndex(s=>!s.done);
      if (i<0 || i!==body.index) refuse('請先完成前一個里程碑。');
      if (body.ref && !deskView(ctx).references.some(r=>r.id===body.ref && r.project===p.project && !r.issue))
        refuse('參考資料已失效或不屬於此專案。');
      Object.assign(p.steps[i],{done:now,ref:body.ref||null,decision:text(body.value,400)});
    }
  } else refuse('未知操作。');
  d.revision++;
}
