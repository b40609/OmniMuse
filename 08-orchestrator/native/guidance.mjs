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

const addMuse = {
  id: 'muse-add', title: '新增 Muse',
  guide: '直接回答步驟，不重述題目。首次從首頁連接正在使用的 Muse，單人可直接交辦。要加第二位，「助理與連線」→ 「＋ 新增 Muse」→ 取名 →「取得連接指令」→ 貼到新帳號私人對話，點 Connect → 等背景測試顯示「已連接」。想試用就按「試派第一件事」指定它，再按「交辦」送出。',
};
const teamHelp = {
  id: 'muse-team', title: '請主助理分工',
  guide: '只教操作，不派工。先給能照說的例句「在主助理私人對話說『比較兩份報價，請另一位查漏項，再給我結論』」。再補首次設定才需的步驟「助理與連線 → 連接並通過背景測試 → 啟用智慧分工 → 貼協作指令到主助理私人對話 → 等可用名單」。',
};
const uxGuide = '先查現有入口和同類成熟方案，評估重用或整合，附一手依據或標待查。驗收摘要只用一行短語。前段寫要查的現有入口、對照產品及取捨（約30字）。後段寫新手驗收「首頁→按鈕→具體填選→執行→成功後看見的結果」（約45字），保留原目標、數量、時間。';
const redesign = /改善|改進|優化|重做|重構|設計|開發|競品|業界|調研|比較同類/u;
const friction = /反直覺|不人性化|找不到入口|不知道按哪|(?:介面|流程|操作).{0,6}不好懂/u;
const howTo = /怎[麼樣]|如何|哪[裡裏邊]|從哪|找不到|不知道|教我|第一句|哪個按鈕|在哪|怎用/u;
const adding = /(?:新增|加入?|連接|接入|綁定)\s*(?:更多|另|再|第)?[一二三兩\d]*[個位台]?\s*Muse(?:\s*的?帳[號戶])?(?=\s*(?:$|[，。？、,?!！]|進來|要|呢|怎|在哪|的?(?:入口|按鈕)))/iu;
const connect = /\bMuse\b\s*(?:帳[號戶])?[，, ]*(?:另一個|第二個)?(?:怎麼|如何)?(?:加進來|加進去|綁定|接上?|連接)(?=\s*(?:$|[，。？、,?!！]))/iu;
const account = /\b(?:Omni)?Muse\b.{0,12}(?:新增|加入?|連接)\s*(?:更多|另|再|第)?[一二三兩\d]*個?帳[號戶]/iu;
const coordinator = /\bOmi\b|主\s*Muse|主助手|主助理|OmniMuse/iu;
const delegation = /派[工任單]|派發|指派|分工|交辦|下指令|交給|(?:找|請)其[他它](?:助手|人|Muse)一起/iu;

function matchGoal(goal) {
  if (!redesign.test(goal) && howTo.test(goal) && !/(?:不要|別|不用|禁止).{0,6}(?:新增|加|連接|綁定|派|分工|交辦)/u.test(goal)) {
    if (adding.test(goal) || connect.test(goal) || account.test(goal)) return addMuse;
    const action = goal.search(delegation);
    if (coordinator.test(goal) && action >= 0 &&
        (goal.search(howTo) < action || /第一句|入口|按鈕|怎麼用|如何用|怎麼下|怎麼說/u.test(goal))) return teamHelp;
  }
  if (friction.test(goal) || (redesign.test(goal) && /介面|操作流程|首頁|入口|UI|UX/iu.test(goal)))
    return { ...explore, guide: uxGuide };
  return catalog.find(s => s.intent.test(goal));
}

export const assignmentSkills = catalog.map(({id,title})=>({id,title}));

export function skillTitle(id) {
  return catalog.find(skill => skill.id === id)?.title || '其他專長';
}

export function skillFor(goal, parentGoal = '') {
  if (skip.test(goal) || skip.test(parentGoal)) return null;
  const skill = matchGoal(goal) || matchGoal(parentGoal);
  return skill ? { id: skill.id, title: skill.title, guide: skill.guide } : null;
}

const lifetime = 30 * 86400000;
const current = task => task.attempts.find(a => a.attemptId === task.currentAttemptId);
// A display label and a worker slot are never proof of identity. Without a
// trusted subject, the scope ends with the pairing.
const scope = record => record?.identityKey ? 'id:' + record.identityKey : 'binding:' + record?.bindingId;
const fieldOf = lesson => lesson.field || 'default';
const privateRoot = (task, binding) => task?.ownerMemberId === OWNER && task.executorMemberId === OWNER &&
  !task.grantId && !task.parentTaskId && binding?.bindingId && task.team?.bindingId &&
  scope(task.team) === scope(binding) && current(task)?.worker === binding.workerId;

function history(state, binding, skillId, project) {
  return state.tasks.filter(t => privateRoot(t, binding) && (!t.project || t.project === project)).flatMap(t =>
    (t.team.lessons || []).filter(l => l.skillId === skillId).map(l => ({ task: t, lesson: l })))
    .sort((a, b) => b.lesson.version - a.lesson.version);
}

function active(entries, nowMs, project) {
  const selected = [];
  for (const field of new Set(entries.map(e => fieldOf(e.lesson)))) {
    for (const level of project ? [project, null] : [null]) {
      const match = entries.find(({ task, lesson }) => (task.project || null) === level &&
        fieldOf(lesson) === field && !lesson.revokedAt && (lesson.action ||
          (lesson.expiresAt > nowMs && task.status === 'done' &&
           task.attempts.some(a => a.attemptId === lesson.attemptId && a.status === 'done'))));
      if (!match || match.lesson.action === 'reset') continue;
      if (match.lesson.action !== 'disable') selected.push(match.lesson);
      break;
    }
  }
  return selected;
}

export function guidance(state, task, binding, nowMs) {
  if (!privateRoot(task, binding)) return null;
  return prepareGoal(state, task.prompt, binding, nowMs, task.project);
}

export function prepareGoal(state, goal, binding, nowMs, project = null) {
  if (binding?.workerId !== (state.primaryWorkerId || 'omi') || binding.ownerMemberId !== OWNER || !binding.teamEnabled ||
      !binding.teamConnected || binding.status !== 'ready' || !binding.backgroundReplyVerified || state.paused.active) return null;
  const skill = skillFor(goal);
  if (!skill) return null;
  if (state.desk?.mode==='fresh') return skill;
  const entries = history(state, binding, skill.id, project);
  const applied = active(state.desk?.mode==='project' ? entries.filter(e=>project && e.task.project===project) : entries, nowMs, project);
  return applied.length ? { ...skill, ownerNote: {
    text: applied.map(l => l.text).join('\n'), version: applied[0].version,
  } } : skill;
}

export function lessonView(state, task, nowMs) {
  const binding = { ...task.team, workerId: state.primaryWorkerId || 'omi' };
  if (!privateRoot(task, binding)) return null;
  const skill = skillFor(task.prompt);
  if (!skill) return null;
  const revised = task.status === 'done' && !!current(task).revisionFeedback && !current(task).referenceRetry;
  if (!revised && !task.team.lessons?.length) return { title: skill.title, versions: [], eligible: false };
  const entries = history(state, binding, skill.id, task.project);
  const mode=state.desk?.mode;
  const allowed=mode==='fresh' ? [] : mode==='project' ? entries.filter(e=>task.project && e.task.project===task.project) : entries;
  const applied = active(allowed, nowMs, task.project);
  const defaults = task.project ? active(allowed, nowMs, null) : [];
  const versions = entries.filter(e => e.task.taskId === task.taskId).map(({ lesson }) => ({
    ...lesson, active: applied.includes(lesson),
  }));
  const eligible = revised && !['read','fresh'].includes(mode) && (mode!=='project' || !!task.project);
  return { title: skill.title, versions, eligible, inherited: Object.fromEntries(defaults.map(l => [fieldOf(l), l.text])), latest: entries[0]?.lesson.version ?? 0 };
}

export function changeLesson(ledger, taskId, body, binding, nowMs = Date.now()) {
  const state = ledger.load();
  const task = state.tasks.find(t => t.taskId === taskId);
  if (body.action==='approve' && (['fresh','read'].includes(state.desk?.mode) ||
      (state.desk?.mode==='project' && !task?.project))) throw new PolicyError('revision-refused','目前記憶模式不允許記住這項偏好');
  const view = task && lessonView(state, task, nowMs);
  if (!view) throw new PolicyError('task-forbidden', '只能管理自己的主助理協作任務');
  const at = new Date(nowMs).toISOString();
  let version;
  const field = body.field ?? 'default';
  if (typeof field !== 'string' || !/^[a-zA-Z0-9_一-龥-]{1,40}$/u.test(field)) throw new PolicyError('invalid-lesson', '偏好欄位無效');
  const control = ['disable', 'reset'].includes(body.action);
  if (control) {
    if (body.latest !== view.latest || body.attemptId !== task.currentAttemptId || !guidance(state, task, binding, nowMs))
      throw new PolicyError('revision-refused', '請更新偏好紀錄');
    version = view.latest + 1;
    (task.team.lessons ??= []).push({ skillId: skillFor(task.prompt).id, attemptId: task.currentAttemptId,
      field, version, action: body.action, approvedAt: at });
  } else if (body.action === 'forget') {
    const previous=task.team.lessons?.find(l=>l.version===body.version && l.attemptId===body.attemptId);
    if (body.confirm!==true || !previous || previous.action || previous.forgottenAt)
      throw new PolicyError('revision-refused','請確認要忘記的偏好版本');
    previous.revokedAt ??= at;
    previous.forgottenAt=at;
    delete previous.text;
    version=previous.version;
    state.desk.forgotten.push({id:taskId+'-'+version,at:nowMs,kind:'修正偏好 v'+version,taskId,field:fieldOf(previous)});
    state.desk.revision++;
  } else if (body.action === 'revoke') {
    const previous = task.team.lessons?.find(l => l.version === body.version && l.attemptId === body.attemptId);
    if (!previous || previous.action || previous.revokedAt) throw new PolicyError('revision-refused', '請更新修正紀錄');
    previous.revokedAt = at;
    version = previous.version;
  } else {
    if (body.action !== 'approve' || task.status !== 'done' || !current(task).revisionFeedback || current(task).referenceRetry ||
        view.versions.some(l => !l.action && l.attemptId === task.currentAttemptId && fieldOf(l) === field) || body.attemptId !== task.currentAttemptId ||
        body.latest !== view.latest || !guidance(state, task, binding, nowMs)) {
      throw new PolicyError('revision-refused', '請確認主助理已連線，並重新檢查最新一次交件與修正紀錄');
    }
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text || text.length > 200 || /[\u0000-\u001f]/u.test(text)) {
      throw new PolicyError('invalid-lesson', '請用一句話寫下想保留的做法，最多 200 字');
    }
    version = view.latest + 1;
    (task.team.lessons ??= []).push({
      skillId: skillFor(task.prompt).id, attemptId: task.currentAttemptId,
      field, text, version, approvedAt: at, expiresAt: nowMs + lifetime,
    });
  }
  ledger.save(state);
  ledger.appendEvent('owner-lesson-' + body.action, { taskId, attemptId: body.attemptId, version }, nowMs);
  return { version, ...(body.action === 'reset' ? { inherited: view.inherited?.[field] ?? null } : {}) };
}
