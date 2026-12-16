import { OWNER_MEMBER_ID as OWNER, PolicyError } from '../policy.mjs';
import { readFileSync } from 'node:fs';

// Only trusted, bundled instructions can enter a worker prompt. Keep simple jobs short.
const explore = JSON.parse(readFileSync(new URL('../shared/explore.json', import.meta.url), 'utf8'));
const skip = new RegExp(explore.skip, 'iu');
const catalog = [
  { ...explore, intent: new RegExp(explore.trigger, 'iu') },
  {
    id: 'trip', title: '安排行程',
    intent: /行程|一日遊|出去玩|出遊|景點|停車|騎車去|旅遊|旅行|路線|走走/u,
    guide: '先核對出發地、日期與交通方式，查當天營業時間、天氣、路程和停車限制。標出需預約之處，附雨天備案及來源。',
  },
  {
    id: 'price', title: '比較費用',
    intent: /比價|月費|年費|售價|價格|費率|訂閱|報價|運費|哪[個家]便宜|總成本|價目表|划算/u,
    guide: '先統一方案、期間、幣別與人數。回查適用日期和官方價目，列稅、運費、優惠到期條件、續約費，寫出總額算式，缺資料就標示。',
  },
  {
    id: 'notes', title: '整理重點',
    intent: /會議[記紀]錄|逐字稿|摘要|整理.{0,10}(?:筆記|重點|會議|紀要)/u,
    guide: '依原文區分決定、待確認與行動項。保留負責人和期限，缺少的欄位寫未指定，勿把提案寫成已決定。',
  },
  {
    id: 'research', title: '查證資料',
    intent: /查證|查詢|調研|研究|查一下|找出|比較|核實|求證|來源/u,
    guide: '確認問題範圍，優先找原始文件，核對日期、定義與反例。每個關鍵主張附可回查的原文，分清事實、推論與缺口。',
  },
];

export function skillFor(goal, parentGoal = '') {
  if (skip.test(goal) || skip.test(parentGoal)) return null;
  const skill = catalog.find(s => s.intent.test(goal)) || catalog.find(s => s.intent.test(parentGoal));
  return skill ? { id: skill.id, title: skill.title, guide: skill.guide } : null;
}

const lifetime = 30 * 86400000;
const current = task => task.attempts.find(a => a.attemptId === task.currentAttemptId);
const privateRoot = (task, bindingId) => task?.ownerMemberId === OWNER && task.executorMemberId === OWNER &&
  !task.grantId && !task.parentTaskId && bindingId && task.team?.bindingId === bindingId && current(task)?.worker === 'omi';

function history(state, bindingId, skillId) {
  return state.tasks.filter(t => privateRoot(t, bindingId)).flatMap(t =>
    (t.team.lessons || []).filter(l => l.skillId === skillId).map(l => ({ task: t, lesson: l })))
    .sort((a, b) => b.lesson.version - a.lesson.version);
}

function active(entries, nowMs) {
  return entries.find(({ task, lesson }) => !lesson.revokedAt && lesson.expiresAt > nowMs &&
    task.status === 'done' && task.attempts.some(a => a.attemptId === lesson.attemptId && a.status === 'done'))?.lesson;
}

// Never persist a merged prompt. Re-evaluate scope, expiry and rollback at delivery.
export function guidance(state, task, binding, nowMs) {
  if (!privateRoot(task, binding?.bindingId)) return null;
  return prepareGoal(state, task.prompt, binding, nowMs);
}

export function prepareGoal(state, goal, binding, nowMs) {
  if (binding?.workerId !== 'omi' || binding.ownerMemberId !== OWNER || !binding.teamEnabled ||
      !binding.teamConnected || binding.status !== 'ready' || !binding.backgroundReplyVerified || state.paused.active) return null;
  const skill = skillFor(goal);
  if (!skill) return null;
  const lesson = active(history(state, binding.bindingId, skill.id), nowMs);
  return lesson ? { ...skill, ownerNote: { text: lesson.text, version: lesson.version } } : skill;
}

export function lessonView(state, task, nowMs) {
  if (!privateRoot(task, task.team?.bindingId)) return null;
  const skill = skillFor(task.prompt);
  if (!skill) return null;
  const revised = task.status === 'done' && !!current(task).revisionFeedback && !current(task).referenceRetry;
  if (!revised && !task.team.lessons?.length) return { title: skill.title, versions: [], eligible: false };
  const entries = history(state, task.team.bindingId, skill.id);
  const applied = active(entries, nowMs);
  const versions = entries.filter(e => e.task.taskId === task.taskId).map(({ lesson }) => ({
    ...lesson, active: applied === lesson,
  }));
  const eligible = revised && !versions.some(l => l.attemptId === task.currentAttemptId);
  return { title: skill.title, versions, eligible, latest: entries[0]?.lesson.version ?? 0 };
}

export function changeLesson(ledger, taskId, body, binding, nowMs = Date.now()) {
  const state = ledger.load();
  const task = state.tasks.find(t => t.taskId === taskId);
  const view = task && lessonView(state, task, nowMs);
  if (!view) throw new PolicyError('task-forbidden', '只能管理自己的 Omi 協作任務');
  const at = new Date(nowMs).toISOString();
  let version;
  if (body.action === 'revoke') {
    const previous = task.team.lessons?.find(l => l.version === body.version && l.attemptId === body.attemptId);
    if (!previous || previous.revokedAt) throw new PolicyError('revision-refused', '請更新修正紀錄');
    previous.revokedAt = at;
    version = previous.version;
  } else {
    if (body.action !== 'approve' || !view.eligible || body.attemptId !== task.currentAttemptId ||
        body.latest !== view.latest || !guidance(state, task, binding, nowMs)) {
      throw new PolicyError('revision-refused', '請確認 Omi 已連線，並重新檢查最新一次交件與修正紀錄');
    }
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text || text.length > 200 || /[\u0000-\u001f]/u.test(text)) {
      throw new PolicyError('invalid-lesson', '請用一句話寫下想保留的做法，最多 200 字');
    }
    version = view.latest + 1;
    (task.team.lessons ??= []).push({
      skillId: skillFor(task.prompt).id, attemptId: task.currentAttemptId,
      text, version, approvedAt: at, expiresAt: nowMs + lifetime,
    });
  }
  ledger.save(state);
  ledger.appendEvent('owner-lesson-' + body.action, { taskId, attemptId: body.attemptId, version }, nowMs);
  return { version };
}
