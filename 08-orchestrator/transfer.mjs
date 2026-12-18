// Portable data is a whitelist, never a copy of the ledger, identity store or task queue.
import { decodeOriginal } from './originals.mjs';
import { randomUUID } from 'node:crypto';
import { deskView, emptyDesk, fields, readyOwner, projectName, checkWrite, refuse, text } from './continuity.mjs';
import { normalizeSchedule } from './routines.mjs';
import { versionOf } from './library.mjs';

const array = a => Array.isArray(a) && a.length<=10000 ? a : refuse('備份清單無效。');
const record = x => x && typeof x==='object' && !Array.isArray(x) ? x : refuse('備份項目無效。');
const stamp = n => Number.isSafeInteger(n) && n>0 && n<8640000000000000 ? n : refuse('日期無效。');
const format = 'omnimuse-personal-1';
// Restore as inert downloadable data, never as an execution or sharing request.
function portableAttachments(items=[],store=null) {
  if (!Array.isArray(items) || items.length>8) refuse('附件清單無效。');
  return items.map(item=>{
    record(item);
    const name=text(item.name,120).replace(/[\\/\x00-\x1f]/g,'_');
    const {dataUrl,previewText}=item;
    if (dataUrl!=null && (typeof dataUrl!=='string' || dataUrl.length>190000 ||
        !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl))) refuse('備份圖片無效。');
    if (previewText!=null && (typeof previewText!=='string' || previewText.length>4000)) refuse('備份文字預覽無效。');
    if (item.original) {
      const content=store?store.read(item.sha256,true).toString('base64'):item.contentBase64;
      const {sha256,ext}=decodeOriginal(item.mime,content);
      if (sha256!==item.sha256 || ext!==item.original) refuse('備份原件內容不符。');
      return {name,mime:item.mime,original:ext,sha256,contentBase64:content,
        dataUrl:dataUrl||null,previewText:previewText||null};
    }
    return {name,dataUrl:dataUrl||null,previewText:previewText||null};
  });
}

function snapshot(ctx,includeAttachments,store) {
  const {state,library,routines,now}=ctx;
  const d=deskView(ctx);
  const archive=d.archive.map(({attachments,...a})=>includeAttachments?{...a,attachments:portableAttachments(attachments)}:a);
  for (const t of state.tasks) {
    if (t.ownerMemberId!=='owner' || t.executorMemberId!=='owner' || t.teamRoot || t.grantId || t.roomId) continue;
    const selection=library.adopted[t.taskId];
    for (const a of t.attempts) {
      if (a.status!=='done' || !a.summary || a.grantId || a.progressShareable===false || a.uncertainExternalAction) continue;
      const adopted=selection?.id===versionOf(a);
      archive.push({title:t.title,project:t.project||'',value:a.summary,
        ...(includeAttachments ? {attachments:portableAttachments(a.attachments,store)} : {}),
        adopted:adopted ? selection.lines : [],date:a.updatedAt});
    }
  }
  const pending=[
    ...d.pending,
    ...d.rules.filter(r=>!r.issue).map(r=>({kind:'rule',id:r.id,project:r.project,scope:r.scope,
      field:r.field,value:r.value,expires:r.expires})),
    ...d.references.filter(r=>!r.issue).map(r=>({kind:'reference',id:r.id,project:r.project,
      title:r.title,value:r.value,expires:r.expires,upstream:r.upstream||[]})),
    ...routines.list({ownerMemberId:'owner'}).map(r=>({kind:'routine',id:r.routineId,
      name:r.name,prompt:r.prompt,project:r.project||'',schedule:r.schedule,stopped:!!r.transferLocked})),
  ];
  const known=new Map((state.desk.recognized||[]).map(h=>[h.key,h]));
  for (const b of ctx.store.listBindings({ownerMemberId:'owner'})) {
    if (b.status==='ready' && b.identityKey && !b.profileDisabled) {
      const label=state.workers[b.workerId]?.label;
      if (label) known.set(b.identityKey,{key:b.identityKey,label});
    }
  }
  return {format,at:now,archive,pending,plans:state.desk.plans,recognized:[...known.values()]};
}

function restore(data) {
  if (data?.format!==format) refuse('不支援的備份版本。');
  const desk=emptyDesk();
  desk.mode='read';
  desk.recognized=array(data.recognized||[]).map(h=>{
    if (typeof h?.key!=='string' || !/^[a-f0-9]{64}$/.test(h.key)) refuse('舊助理辨識資料無效。');
    return {key:h.key,label:text(h.label,80)};
  });
  desk.importedAt=stamp(data.at);
  desk.archive=array(data.archive).map(a=>{
    record(a);
    text(a.value,64000);
    const value=a.value;
    const count=value.split('\n').length;
    const adopted=array(a.adopted);
    if (!adopted.every(i=>Number.isInteger(i) && i>=0 && i<count)) refuse('採用段落無效。');
    return {title:text(a.title,160),project:projectName(a.project),value,adopted,date:text(a.date,40),attachments:portableAttachments(a.attachments)};
  });
  const ids=new Map();
  for (const r of array(data.pending)) {
    const key=text(record(r).id,100);
    if (ids.has(key)) refuse('重複的備份項目。');
    ids.set(key,randomUUID());
  }
  desk.pending=data.pending.map(r=>{
    record(r);
    const item={id:ids.get(r.id.trim()),project:projectName(r.project),kind:r.kind};
    if (r.kind==='routine') return {...item,name:text(r.name,120),prompt:text(r.prompt,4000),
      schedule:normalizeSchedule(record(r.schedule)),stopped:r.stopped===true};
    item.expires=stamp(r.expires);
    if (r.kind==='rule' && fields.includes(r.field) && ['assistant','personal','project'].includes(r.scope)
        && !!item.project===(r.scope==='project'))
      return {...item,field:r.field,scope:r.scope,value:text(r.value)};
    if (r.kind==='reference' && item.project) return {...item,
      upstream:array(r.upstream||[]).map(key=>ids.get(key)||'missing'),title:text(r.title,160),value:text(r.value,4000)};
    refuse('無效的來源。');
  });
  desk.plans=array(data.plans).map(p=>{
    const steps=array(record(p).steps).map(s=>record(s).done ? {title:text(s.title,120),done:stamp(s.done),
      ref:s.ref ? ids.get(s.ref)||'missing' : null,decision:text(s.decision,400)} : {title:text(s.title,120)});
    if (!steps.length || steps.length>20) refuse('無效的里程碑。');
    const replaced = new Set();
    const notes = array(p.notes).map((n,i)=>{
      const note={at:stamp(record(n).at),value:text(n.value,400)};
      if (n.supersedes !== undefined) {
        const old=n.supersedes;
        if (!Number.isInteger(old) || old<0 || old>=i || replaced.has(old)) refuse('決策取代關係無效。');
        replaced.add(old);
        note.supersedes=old;
      }
      return note;
    });
    return {id:randomUUID(),project:text(p.project,80),title:text(p.title,100),sleeping:true,steps,
      notes};
  });
  return desk;
}

export function transfer(ctx,ledger,body) {
  const {state,store,routines,now}=ctx;
  const d=state.desk;
  if (body.revision!==d.revision) refuse('工作資料已更新，請重新核對。');
  if (body.action==='export') {
    const data=snapshot(ctx,body.includeAttachments===true,ledger.originals);
    if (Buffer.byteLength(JSON.stringify(data))>7*1024*1024) refuse('備份超過 7 MiB，未產生不完整的檔案。');
    restore(data); // Reject anything that could not round-trip before returning a file.
    return data;
  }
  if (body.confirm!==true) refuse('請先確認移轉範圍。');
  if (body.action==='freeze' || body.action==='cancelFreeze') {
    const cancel=body.action==='cancelFreeze';
    if (cancel && body.sole!==true) refuse('請確認僅由本機執行。');
    const rs=routines.load();
    for (const r of rs.routines) if ((r.ownerMemberId||'owner')==='owner') {
      if (cancel && !r.transferLocked) continue;
      r.enabled=false;
      r.transferLocked=!cancel;
      r.updatedAt=new Date(now).toISOString();
    }
    routines.save(rs);
  } else if (body.action==='restore') {
    if (d.revision || state.tasks.length || state.rooms?.length || routines.list().length ||
        store.listBindings().length || Object.keys(ctx.library.adopted).length)
      refuse('只能還原至未使用、尚未連接的新工作區。');
    state.desk=restore(body.data);
  } else if (body.action==='accept') {
    const entry=d.pending.find(p=>p.id===body.id);
    const {workerId,bindingId}=body;
    if (!entry || !readyOwner(state,store,workerId,bindingId)) refuse('請重新核對連線與接收者。');
    if (entry.kind==='routine') {
      if (!entry.stopped || body.sole!==true) refuse('須先從原機停用排程並確認唯一執行端。');
      // A crash after creating a paused copy must not create a second copy on retry.
      if (!routines.list().some(r=>r.transferId===entry.id))
        routines.create({name:entry.name,prompt:entry.prompt,project:entry.project,schedule:entry.schedule,
          enabled:false,requestedTarget:workerId,expectedBindingId:bindingId},now,entry.id);
    } else {
      checkWrite(d,entry.project);
      if (entry.expires<=now) refuse('已過期，不可重新啟用。');
      const common={id:entry.id,workerId,bindingId,project:entry.project,created:now,expires:entry.expires};
      if (entry.kind==='reference') {
        const refs=deskView(ctx).references;
        if (entry.upstream.some(id=>!refs.some(r=>r.id===id && !r.issue && r.bindingId===bindingId && r.project===entry.project)))
          refuse('請先核對並啟用相同助理與專案的上游參考。');
        d.references.push({...common,title:entry.title,imported:entry.value,upstream:entry.upstream});
      }
      else {
        if (d.rules.some(r=>r.bindingId===bindingId && r.field===entry.field && r.project===entry.project && r.scope===entry.scope))
          refuse('已有相同範圍的設定，請先核對。');
        d.rules.push({...common,field:entry.field,scope:entry.scope,value:entry.value});
      }
    }
    d.pending=d.pending.filter(p=>p!==entry);
  } else if (body.action==='discard') {
    d.pending=d.pending.filter(p=>p.id!==body.id);
  } else refuse('無效的移轉操作。');
  state.desk.revision++;
  ledger.save(state);
  ledger.appendEvent('transfer-'+body.action,{revision:state.desk.revision},now);
  return {ok:true};
}
