import { OWNER_MEMBER_ID, sharingAllowed } from '../policy.mjs';
import { skillFor, skillTitle } from './guidance.mjs';
import { requirementsFor } from './requirements.mjs';

// Advice for Omi only. Never create tasks, weaken a requested check or transmit the goal.
export function planningAdvice(task, available) {
  const goal = task.prompt;
  if (!sharingAllowed(task)) return { action: 'solo', reason: '此任務不可轉交。' };
  if (task.team?.mode === 'project') {
    return { action: available >= 2 ? 'verify' : 'wait', reason: '需兩位自有助手各自核對同一項事實，缺人時請先告知。' };
  }
  if (/不要分工|不用分工|別分工|不必分工|自己處理|只給你|不要轉交/.test(goal) ||
      skillFor(goal)?.id.startsWith('muse-')) {
    return { action: 'solo', reason: '由主助理直接回答，不轉交。' };
  }
  if (/(?:獨立|交叉|兩人|雙人)(?:查證|複核|核對|驗證)/.test(goal) && !/(?:不用|不要|不需|不必|免).{0,4}(?:獨立|交叉|兩人|雙人)/.test(goal)) {
    return { action: available >= 2 ? 'suggest-project' : 'wait',
      reason: available >= 2 ? '建議使用拆解與驗證。已建立的智慧分工請先詢問是否改用該模式。' : '缺少兩位可接單的助手，請說明缺口，勿宣稱已獨立核對。' };
  }
  const complex = /分工|另一位|分別|找反例|查漏|風險|多方案|調研/.test(goal) || requirementsFor(task).length >= 3;
  return complex && available
    ? { action: 'delegate', reason: '可把能獨立完成的部分交給助手，保留原始限制並由主助理驗收。' }
    : { action: 'solo', reason: available ? '簡單工作由主助理直接完成。' : '目前只有主助理可處理，需要分工請先告知缺口。' };
}

const current = task => task.attempts.find(a => a.attemptId === task.currentAttemptId);
const privateDone = task => task.ownerMemberId === OWNER_MEMBER_ID && task.executorMemberId === OWNER_MEMBER_ID &&
  !task.grantId && task.status === 'done';

// Count only reviewed work from this Omi and assistant connection. A revision is
// a signal of effort, not a correctness label. Never return historical content.
function history(tasks, bindingId, skillId, primaryWorkerId, resets) {
  const roots = new Map(tasks.filter(t => privateDone(t) && t.team?.bindingId === bindingId &&
    current(t)?.worker === primaryWorkerId).map(t => [t.taskId, t]));
  const stats = new Map();
  for (let i = tasks.length - 1; i >= 0; i--) {
    const child = tasks[i];
    if (!child.teamRoot || child.assignmentSkill !== skillId || !privateDone(child)) continue;
    const root = roots.get(child.teamRoot);
    const attempt = current(child);
    const id = attempt?.externalRef?.bindingId;
    if (!id || !root || !current(root).review?.some(r => r.attemptId === child.currentAttemptId)) continue;
    const reset = resets?.[bindingId]?.[id];
    if (reset && !(Date.parse(child.createdAt) > reset)) continue;
    const record = stats.get(id) || { first: 0, total: 0, elapsed: 0, timed: 0 };
    if (record.total >= 10) continue;
    record.total++;
    const stamp = Date.parse(current(root).reviewedAt);
    if (Number.isFinite(stamp) && stamp > (record.lastReview ?? -Infinity)) record.lastReview = stamp;
    const ms = Date.parse(attempt.updatedAt) - Date.parse(child.createdAt);
    if (ms >= 0) { record.elapsed += ms; record.timed++; }
    if (child.attempts.length === 1) record.first++;
    stats.set(id, record);
  }
  return stats;
}

// Same sample and exclusions as selection. No titles, excerpts, or other people's work.
export function reviewedSkills(state,primary,helpers) {
  if (!primary || ['fresh','project'].includes(state.desk?.mode)) return {};
  const result = {};
  for (const skill of new Set(state.tasks.map(t=>t.assignmentSkill).filter(Boolean))) {
    const stats = history(state.tasks,primary.bindingId,skill,primary.workerId,state.desk?.skillResets);
    for (const id of helpers) {
      const stat = stats.get(id);
      if (!stat) continue;
      const {first,total,timed,elapsed}=stat;
      (result[id] ??= []).push({skill:skillTitle(skill),first,total,
        ...(stat.lastReview != null ? {reviewedAt:new Date(stat.lastReview).toISOString()} : {}),
        averageMinutes:timed ? Math.ceil(elapsed/timed/60000) : null});
    }
  }
  return result;
}

export function selectAssistant({ candidates, tasks, bindingId, primaryWorkerId = 'omi', skill, requested, assigned, reserved, statsBySkill, resets }) {
  if (skill) candidates=candidates.filter(w=>w.choices?.[skill.id]!=='exclude');
  if (requested) return { target: candidates.find(w => w.id === requested), reason: '依分工計畫指定' };
  const pool = candidates.filter(w => w.id !== reserved);
  const unused = pool.filter(w => !assigned.has(w.id));
  const stats = skill ? statsBySkill?.get(skill.id) ?? history(tasks, bindingId, skill.id, primaryWorkerId, resets) : new Map();
  if (skill) statsBySkill?.set(skill.id, stats);
  const ranked = (unused.length ? unused : pool).map(w => {
    const match = skill && (w.choices?.[skill.id]==='prefer' || w.specialty?.includes(skill.title) || skillFor(w.specialty || '')?.id === skill.id);
    const { first, total } = stats.get(w.bindingId) || { first: 0, total: 0 };
    // Shrink small samples towards neutral. Two extra active jobs offset a specialty.
    const score = (match ? 2 : 0) + (2 * first - total) / (total + 2) - w.active;
    const reason = [match && (w.choices?.[skill.id]==='prefer' ? '本人設定的專長符合「' : '助理資料所列專長符合「') + skill.title + '」',
      total && '同類首次交件獲採用 ' + first + '/' + total, '分派前進行中 ' + w.active + ' 件'].filter(Boolean).join(' · ');
    return { target: w, score, reason };
  });
  return ranked.sort((a, b) => b.score - a.score || a.target.id.localeCompare(b.target.id))[0] || {};
}

// At most five steps. Allocate a subset to each candidate, retaining the best
// whole plan per mask. This reserves both named reviewers and scarce skills.
export function allocateSteps({ steps, candidates, independent = false, ...context }) {
  const full = (1 << steps.length) - 1;
  const statsBySkill = new Map();
  let plans = new Map([[0, { picks: [], score: 0, used: 0 }]]);
  for (const worker of candidates) {
    const options = steps.map(s => selectAssistant({ ...context, skill: s.skill, requested:s.workerId,
      candidates:[worker], assigned:new Set(), statsBySkill }));
    const next = new Map(plans);
    for (const [mask, plan] of plans) {
      const free = full ^ mask;
      for (let set = free; set; set = (set-1) & free) {
        if (independent && (set & 3) === 3) continue;
        const indices = steps.map((_,i)=>i).filter(i => set & (1<<i));
        if (indices.length > worker.remaining || indices.some(i => !options[i].target)) continue;
        const score = plan.score + indices.reduce((sum,i)=>sum+(options[i].score ?? 0),0)
          - indices.length * (indices.length - 1) / 2;
        const used = plan.used+1;
        const prior = next.get(mask | set);
        if (prior && (prior.used > used || (prior.used === used && prior.score >= score))) continue;
        const picks = plan.picks.slice();
        for (const i of indices) picks[i] = options[i];
        next.set(mask | set, { picks, score, used });
      }
    }
    plans = next;
  }
  return plans.get(full)?.picks;
}
