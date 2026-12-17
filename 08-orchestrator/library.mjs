// Private operator metadata only. Never put reading history into native prompts or member views.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OWNER_MEMBER_ID, PolicyError } from './policy.mjs';

const key = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const own = task => task.ownerMemberId === OWNER_MEMBER_ID && !task.teamRoot && !task.roomReview && !task.redacted;
const conflict = message => { throw new PolicyError('revision-refused', message); };
const published = a => a.status === 'done' && a.summary?.trim();

export function versionOf(a) {
  return key(a.attemptId, a.worker, a.bindingId, a.summary);
}

export function requireVersion(tasks, id) {
  for (const task of tasks.filter(own)) {
    const a = task.attempts.find(a => published(a) && versionOf(a) === id);
    if (a) return { task, a };
  }
  conflict('原交件已變更或無法存取，請重新整理後核對版本。');
}

export class OwnerLibrary {
  constructor(dataDir) {
    this.path = join(dataDir, 'owner-library.json');
  }

  load() {
    return existsSync(this.path) ? JSON.parse(readFileSync(this.path, 'utf8'))
      : { marks: {}, adopted: {}, dismissed: {}, last: null };
  }

  // Build links and alerts from current, authorized records, never a cached copy of the text.
  view(tasks, routines, data = this.load(), now = Date.now()) {
    const versions = {};
    const notices = [];
    const deferred = {};
    const add = (level, link, event, label, time) => {
      const id = key(level, link, event);
      if (!data.dismissed[id]) notices.push({ id, level, ...link, label, time });
    };
    const stale = [];
    for (const t of tasks.filter(own)) {
      const adopted = data.adopted[t.taskId];
      let number = 0;
      for (const a of t.attempts.filter(published)) {
        const id = versionOf(a);
        const mark = data.marks[id];
        versions[a.attemptId] = {
          id, number: ++number, pinned: !!mark?.pinned, hidden: !!mark?.hidden, read: !!mark?.readAt,
          position: mark?.position ?? 0, adopted: adopted?.id === id ? adopted.lines : null,
          adoptionKey: adopted?.key ?? null,
        };
        if (!mark?.readAt) add(2, { taskId: t.taskId, version: id }, id, t.title, a.updatedAt);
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
        if (until > now) deferred[questionKey] = until;
        else add(1, link, [current.attemptId, q.requestId], q.question, q.askedAt);
      } else if (['in_progress','dispatched'].includes(t.status)) {
        add(3, link, [current.attemptId, t.status], t.title, t.updatedAt);
      }
    }
    for (const r of routines.filter(r => r.ownerMemberId === OWNER_MEMBER_ID)) {
      if (/^failed:/.test(r.lastOutcome)) {
        add(0, { routineId: r.routineId }, [r.runCount, r.lastOutcome], r.name + ' · 排程未送達，請檢查連線與授權', r.updatedAt);
      }
    }
    const last = data.last && versions[data.last.attemptId]?.id === data.last.id
      ? data.last : data.last ? { unavailable: true } : null;
    return { versions, last, stale, deferred, notices: notices.sort((a,b) => a.level - b.level || Date.parse(b.time) - Date.parse(a.time)) };
  }

  change(tasks, routines, body, now = Date.now()) {
    const data = this.load();
    if (body.action === 'defer') {
      const t = tasks.find(t => own(t) && t.status === 'waiting_input' && t.pendingQuestion &&
        JSON.stringify([t.taskId, t.currentAttemptId, t.pendingQuestion.requestId]) === body.question);
      if (!t || typeof body.later !== 'boolean') conflict('問題已變更，請核對最新決定。');
      data.deferred = this.view(tasks, routines, data, now).deferred;
      if (body.later) data.deferred[body.question] = now + 3600000;
      else delete data.deferred[body.question];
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
        data.adopted[task.taskId] = { id, lines, key: key(before, id, lines) };
        mark.readAt = now;
      } else conflict('請確認操作與閱讀位置。');
    }
    const temp = this.path + '.' + process.pid + '.tmp';
    writeFileSync(temp, JSON.stringify(data), { mode: 0o600 });
    renameSync(temp, this.path);
  }
}
