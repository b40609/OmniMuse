// Private operator metadata only. Never put reading history into native prompts or member views.
import { replaceFile } from './atomic.mjs';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OWNER_MEMBER_ID, PolicyError } from './policy.mjs';

const key = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const own = task => task.ownerMemberId === OWNER_MEMBER_ID && !task.teamRoot && !task.roomReview && !task.redacted;
const conflict = message => { throw new PolicyError('revision-refused', message); };
const published = a => a.status === 'done' && a.summary?.trim();

export function versionOf(a) {
  const parts=[a.attemptId,a.worker,a.bindingId,a.summary];
  // Keep historical adoption and reading references valid for pre-versioned attachments.
  if (a.attachmentVersion===1 && a.attachments?.length) parts.push(a.attachments);
  return key(...parts);
}

export function requireVersion(tasks, id) {
  for (const task of tasks.filter(own)) {
    const a = task.attempts.find(a => published(a) && versionOf(a) === id);
    if (a) return { task, a };
  }
  conflict('原交件已變更或無法存取，請重新整理後核對版本。');
}

function diffLines(oldText, newText) {
  const before = String(oldText || '').split(/\r?\n/);
  const after = String(newText || '').split(/\r?\n/);
  const max = Math.max(before.length, after.length);
  const changed = [];
  for (let i = 0; i < max && changed.length < 20; i++) {
    const a = (before[i] ?? '').trim();
    const b = (after[i] ?? '').trim();
    if (a !== b) {
      changed.push({ line: i + 1, before: a.slice(0, 200), after: b.slice(0, 200) });
    }
  }
  return changed;
}

function findAffectedDerivedLines(changedLines, derivedText) {
  if (!changedLines?.length || !derivedText) return [];
  const tokens = new Set();
  for (const item of changedLines) {
    const src = item.before || '';
    for (const m of src.matchAll(/(?:USD|TWD|NTD|JPY|EUR|NT\$|\$)\s*\d[\d,.]*|\d[\d,.]+%?/gi)) {
      tokens.add(m[0].trim().toLowerCase());
    }
    for (const part of src.split(/[\s,，。、；;：:()（）「」『』/]+/)) {
      const clean = part.trim();
      if (clean.length >= 2 && clean.length <= 24 && !/^(?:以及|但是|如果|因為|所以|我們|目前|以下|以上|這個|那個|可以|需要)$/.test(clean)) {
        tokens.add(clean.toLowerCase());
      }
    }
  }
  if (!tokens.size) return [];
  const derivedLines = String(derivedText).split(/\r?\n/);
  const hits = [];
  for (let i = 0; i < derivedLines.length; i++) {
    const low = derivedLines[i].toLowerCase();
    for (const tok of tokens) {
      if (low.includes(tok)) {
        hits.push(i);
        break;
      }
    }
  }
  return hits;
}

// Recompute from immutable version references. A missing edge must not reveal a title or count.
function sourceLinks(tasks, routines, versions, bindingFor, add) {
  const links=Object.create(null);
  const impact=Object.create(null);
  const routineUpdates=Object.create(null);
  const outputs=new Map(), eligible=new Map(), bindings=new Map();
  const owned=tasks.filter(t=>own(t) && !t.team && !t.grantId && !t.attempts.some(a=>a.grantId));
  const ownedRoutines=(Array.isArray(routines) ? routines : []).filter(r => r && (r.ownerMemberId || OWNER_MEMBER_ID) === OWNER_MEMBER_ID && r.sourceVersion);
  if (!owned.some(t=>t.sourceVersion) && !ownedRoutines.length) return { links, impact, routineUpdates };
  for (const task of owned) {
    const current=task.attempts.find(a=>a.attemptId===task.currentAttemptId);
    if (!current?.bindingId ||
        current.uncertainExternalAction || current.progressShareable===false) continue;
    if (!bindings.has(current.worker)) bindings.set(current.worker,bindingFor?.(current.worker));
    const b=bindings.get(current.worker);
    if (b?.ownerMemberId!==OWNER_MEMBER_ID || b.status!=='ready' || b.bindingId!==current.bindingId) continue;
    const publishedAttempts=task.attempts.filter(published);
    const latest=publishedAttempts.at(-1);
    const valid=a=>a.bindingId===current.bindingId && a.worker===current.worker &&
      !a.grantId && !a.uncertainExternalAction && a.progressShareable!==false;
    if (latest && !valid(latest)) continue;
    eligible.set(task.taskId,{task,current,latest:latest || null});
    for (const a of publishedAttempts.filter(valid))
      outputs.set(versions[a.attemptId].id,{task,a,latest});
  }
  const entry=id=>links[id] ??= {children:[]};
  for (const task of owned) {
    if (!task.sourceVersion) continue;
    const parent=outputs.get(task.sourceVersion);
    const child=eligible.get(task.taskId);
    if (!parent || !child || parent.task===task || task.allowSharing!==false ||
        child.current.bindingId!==parent.a.bindingId || child.current.worker!==parent.a.worker) {
      entry(task.taskId).unavailable=true;
      continue;
    }
    const {a,latest}=parent;
    const source={taskId:parent.task.taskId,attemptId:a.attemptId,number:versions[a.attemptId].number};
    entry(task.taskId).source=source;
    entry(parent.task.taskId).children.push({taskId:task.taskId,attemptId:a.attemptId,number:source.number});
    if (a!==latest) {
      source.latestAttemptId=latest.attemptId;
      source.latestNumber=versions[latest.attemptId].number;
      const changed=diffLines(a.summary, latest.summary);
      if (changed.length) {
        impact[task.taskId]={
          sourceLines:changed.map(c=>c.line),
          ...(child.latest ? {
            attemptId:child.latest.attemptId,
            derivedLines:findAffectedDerivedLines(changed, child.latest.summary),
          } : {}),
        };
      }
    }
  }
  // Propagate one digest per path, parent first. No recursion or unbounded ancestry lists.
  const queue=Object.keys(links).filter(id=>!links[id].source);
  const updates=new Map();
  for (const id of queue) {
    const node=links[id];
    for (const child of node.children) queue.push(child.taskId);
    const source=node.source;
    if (!source) continue;
    const upstream=updates.get(source.taskId);
    if (!source.latestAttemptId && !upstream) continue;
    const latest=versions[source.latestAttemptId]?.id;
    const change={digest:key(upstream?.digest,latest),time:latest?outputs.get(latest).a.updatedAt:upstream.time};
    updates.set(id,change);
    node.needsReview=true;
    const {task,current}=eligible.get(id);
    add(2,{taskId:id,sourceUpdate:true},change.digest,'來源已有新版，請核對「'+task.title+'」',
      change.time,current.bindingId);
  }
  for (const r of ownedRoutines) {
    const parent = outputs.get(r.sourceVersion);
    if (!parent) continue;
    const { a, latest } = parent;
    const parentEntry = entry(parent.task.taskId);
    parentEntry.routines ??= [];
    parentEntry.routines.push({ routineId: r.routineId, name: r.name, attemptId: a.attemptId, number: versions[a.attemptId].number });
    if (a !== latest) {
      const changed = diffLines(a.summary, latest.summary);
      routineUpdates[r.routineId] = {
        taskId: parent.task.taskId,
        attemptId: a.attemptId,
        number: versions[a.attemptId].number,
        latestAttemptId: latest.attemptId,
        latestNumber: versions[latest.attemptId].number,
        sourceLines: changed.map(c => c.line),
      };
      add(2, { routineId: r.routineId, taskId: parent.task.taskId, sourceUpdate: true },
        key('routine-source', r.routineId, versions[latest.attemptId]?.id),
        '來源已有新版，請核對排程「' + r.name + '」', latest.updatedAt, latest.bindingId);
    }
  }
  return { links, impact, routineUpdates };
}

export class OwnerLibrary {
  constructor(dataDir,bindingFor) {
    this.bindingFor=bindingFor;
    this.path = join(dataDir, 'owner-library.json');
  }

  load() {
    return existsSync(this.path) ? JSON.parse(readFileSync(this.path, 'utf8'))
      : { marks: {}, adopted: {}, dismissed: {}, sourceAccess: {}, last: null };
  }

  getSourceAccess() {
    const raw = this.load().sourceAccess;
    return {
      omnikeep: raw?.omnikeep === true,
    };
  }

  setSourceAccess(source, enabled) {
    if (source !== 'omnikeep' || typeof enabled !== 'boolean') {
      conflict('僅支援設定 OmniKeep 唯讀來源授權。');
    }
    const data = this.load();
    data.sourceAccess = { ...(data.sourceAccess || {}), [source]: enabled };
    const temp = this.path + '.' + process.pid + '.tmp';
    writeFileSync(temp, JSON.stringify(data), { mode: 0o600 });
    replaceFile(temp, this.path);
    return this.getSourceAccess();
  }

  // Called only after server-side verification of the original conversation.
  acknowledgeDelivery(version) {
    const data=this.load();
    (data.delivered ??= {})[version]=true;
    const temp=this.path+'.'+process.pid+'.tmp';
    writeFileSync(temp,JSON.stringify(data),{mode:0o600});
    replaceFile(temp,this.path);
  }

  // Build links and alerts from current, authorized records, never a cached copy of the text.
  view(tasks, routines, data = this.load(), now = Date.now()) {
    const versions = {};
    const notices = [];
    const reminders = data.reminders || [];
    const deferred = {};
    const wake = {};
    const deliveries = new Set(tasks.filter(own).flatMap(t => t.attempts.filter(published).map(versionOf)));
    const add = (level, link, event, label, time, bindingId) => {
      const id = key(level, link, event);
      if (!data.dismissed[id]) notices.push({ id, level, ...link, label, time, bindingId });
    };
    for (const item of reminders) {
      if (item.due <= now && !item.completed)
        add(1,{reminderId:item.id},item.due,item.label,new Date(item.due).toISOString());
    }
    const stale = [];
    for (const t of tasks.filter(own)) {
      const adopted = data.adopted[t.taskId];
      let number = 0;
      for (const a of t.attempts.filter(published)) {
        const id = versionOf(a);
        const mark = data.marks[id];
        versions[a.attemptId] = {
          id, number: ++number, pinned: !!mark?.pinned, hidden: !!mark?.hidden, read: !!mark?.readAt,
          laterUntil: mark?.laterUntil > now ? mark.laterUntil : null, completed: !!mark?.completed,
          position: mark?.position ?? 0, adopted: adopted?.id === id ? adopted.lines : null,
          adoptionKey: adopted?.key ?? null,
          previousApprovals: (data.approvals?.[t.taskId] || []).filter(item=>item.id===id)
            .map(item=>({at:item.at,lines:item.lines})),
        };
        if (!data.delivered?.[id] && !mark?.readAt && !mark?.completed && !(mark?.laterUntil > now)) add(2, { taskId: t.taskId, version: id }, id, t.title, a.updatedAt, a.bindingId);
      }
      if (adopted && !t.attempts.some(a => versions[a.attemptId]?.id === adopted.id)) stale.push(t.taskId);
      const current = t.attempts.find(a => a.attemptId === t.currentAttemptId);
      if (!current) continue;
      const link = { taskId: t.taskId };
      const q = t.pendingQuestion;
      const overdue = t.status === 'queued' && now - Date.parse(current.createdAt) >= 300000;
      if (['stop_requested','stop_unknown'].includes(current.stopState) || t.status === 'blocked' || overdue) {
        add(0, link, [current.attemptId, current.stopState, t.status], t.title, t.updatedAt);
      } else if (q && t.status === 'waiting_input') {
        const questionKey = JSON.stringify([t.taskId, current.attemptId, q.requestId]);
        const until = data.deferred?.[questionKey];
        const condition = data.wake?.[questionKey];
        if (until > now && (!condition || [...deliveries].every(id => condition.includes(id)))) {
          deferred[questionKey] = until;
          if (condition) wake[questionKey] = condition;
        }
        else add(1, link, [current.attemptId, q.requestId], q.question, q.askedAt);
      } else if (['in_progress','dispatched'].includes(t.status)) {
        add(3, link, [current.attemptId, t.status], t.title, t.updatedAt, current.bindingId);
      }
    }
    for (const r of routines.filter(r => r.ownerMemberId === OWNER_MEMBER_ID)) {
      if (/^failed:/.test(r.lastOutcome)) {
        add(0, { routineId: r.routineId }, [r.runCount, r.lastOutcome], r.name + ' · 排程未送達，請檢查連線與授權', r.updatedAt);
      }
    }
    const last = data.last && versions[data.last.attemptId]?.id === data.last.id
      ? data.last : data.last ? { unavailable: true } : null;
    const { links, impact, routineUpdates } = sourceLinks(tasks,routines,versions,this.bindingFor,add);
    return { noticeDevice:data.noticeDevice ?? null, versions, links, impact, routineUpdates, last, stale, deferred, wake,
      reminders: reminders.filter(r=>!r.completed).sort((a,b)=>a.due-b.due), notices: notices.sort((a,b) => a.level - b.level || Date.parse(b.time) - Date.parse(a.time)) };
  }

  // Append immutable snapshots. A stale device cannot overwrite another device's edits.
  drafts(workerId,bindingId,project,now=Date.now()) {
    return (this.load().drafts || []).filter(d=>d.workerId===workerId && d.bindingId===bindingId &&
      d.project===project && d.until>now).reverse();
  }

  change(tasks, routines, body, now = Date.now()) {
    const data = this.load();
    if (body.action==='notice-device') {
      if (body.previous !== (data.noticeDevice ?? null) ||
          !(body.device===null || (typeof body.device==='string' && /^[a-f0-9-]{36}$/i.test(body.device))))
        conflict('主要提醒裝置已變更，請重新整理後核對。');
      data.noticeDevice=body.device;
    } else if (body.action==='save-draft') {
      const {workerId,bindingId,project,text,privateOnly}=body;
      if (!workerId || !bindingId || typeof text!=='string' || !text.trim() || text.length>4000 ||
          typeof project!=='string' || project.length>80 || typeof privateOnly!=='boolean')
        conflict('請核對草稿、專案與分享範圍。');
      const id=key('draft',workerId,bindingId,project,text,privateOnly);
      data.drafts=(data.drafts || []).filter(d=>d.until>now);
      if (data.drafts.some(d=>d.id===id)) return;
      if (data.drafts.length>=100) conflict('工作區已保留 100 份草稿，請先整理。');
      data.drafts.push({id,workerId,bindingId,project,text,privateOnly,at:now,until:now+7*86400000});
    } else if (body.action==='remove-draft') {
      if (body.confirm!==true || !data.drafts?.some(d=>d.id===body.id && d.bindingId===body.bindingId &&
          d.workerId===body.workerId && d.project===body.project)) conflict('草稿已變更，請重新整理。');
      data.drafts=data.drafts.filter(d=>d.id!==body.id);
    } else if (body.action === 'remind') {
      const {due, label} = body;
      if (typeof label !== 'string' || !label.trim() || label.length>160 || !Number.isSafeInteger(due) ||
          due<=now || due>8640000000000000) conflict('請填寫提醒內容與未來時間。');
      const id=key('reminder',label.trim(),due);
      data.reminders ??= [];
      if (!data.reminders.some(r=>r.id===id)) data.reminders.push({id,label:label.trim(),due});
    } else if (body.action === 'finish-reminder') {
      const r=data.reminders?.find(r=>r.id===body.id);
      if (!r) conflict('找不到這則提醒。');
      r.completed=true;
    } else if (body.action === 'defer') {
      const t = tasks.find(t => own(t) && t.status === 'waiting_input' && t.pendingQuestion &&
        JSON.stringify([t.taskId, t.currentAttemptId, t.pendingQuestion.requestId]) === body.question);
      if (!t || typeof body.later !== 'boolean') conflict('問題已變更，請核對最新決定。');
      const {deferred, wake} = this.view(tasks, routines, data, now);
      data.deferred = deferred;
      data.wake = wake;
      delete wake[body.question];
      if (body.later) {
        const until = body.until === undefined ? now + 3600000 : body.until;
        if (!Number.isSafeInteger(until) || until <= now || until > 8640000000000000 ||
            (body.condition && body.condition !== 'delivery')) conflict('請選擇未來的提醒時間或有效條件。');
        deferred[body.question] = until;
        if (body.condition === 'delivery')
          wake[body.question] = tasks.filter(own).flatMap(item => item.attempts.filter(published).map(versionOf));
      } else delete deferred[body.question];
    } else if (body.action === 'dismiss') {
      const notice = this.view(tasks, routines, data, now).notices.find(n => n.id === body.notice);
      if (!notice) return;
      data.dismissed[notice.id] = now;
    } else {
      const { task, a } = requireVersion(tasks, body.version);
      const id = versionOf(a);
      const mark = data.marks[id] ??= {};
      const size = a.summary.split(/\r?\n/).length;
      const valid = n => Number.isInteger(n) && n >= 0 && n < size;
      if (body.action === 'pin' && typeof body.pinned === 'boolean') mark.pinned = body.pinned;
      else if (body.action === 'hide' && typeof body.hidden === 'boolean') mark.hidden = body.hidden;
      else if (body.action === 'later' && (body.until === null ||
        (Number.isSafeInteger(body.until) && body.until > now && body.until <= 8640000000000000))) mark.laterUntil = body.until;
      else if (body.action === 'complete' && typeof body.completed === 'boolean') mark.completed = body.completed;
      else if (body.action === 'read' && valid(body.position)) {
        mark.readAt = now;
        mark.position = body.position;
        data.last = { id, attemptId: a.attemptId, position: body.position };
      } else if (body.action === 'adopt') {
        const before = data.adopted[task.taskId]?.key ?? null;
        if (before !== body.adoptionKey || task.currentAttemptId !== body.currentAttemptId)
          conflict('已有新版本或採用決定，請重新整理後再選。');
        if (!Array.isArray(body.lines) || !body.lines.length || !body.lines.every(valid))
          conflict('請勾選要採用的段落。');
        const lines = [...new Set(body.lines)].sort((x,y) => x-y);
        const earlier=data.adopted[task.taskId];
        if (earlier) {
          data.approvals ??= {};
          (data.approvals[task.taskId] ??= []).push({id:earlier.id,lines:earlier.lines,at:earlier.at ?? null});
        }
        data.adopted[task.taskId] = { id, lines, at:now, key: key(before, id, lines) };
        mark.readAt = now;
      } else conflict('請確認操作與閱讀位置。');
    }
    const temp = this.path + '.' + process.pid + '.tmp';
    writeFileSync(temp, JSON.stringify(data), { mode: 0o600 });
    replaceFile(temp, this.path);
  }
}
