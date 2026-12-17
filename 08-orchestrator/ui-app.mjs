// Owner workspace client application (strict SHA-256 CSP: zero inline handlers, zero native <select>)
import { portableFile } from './desk-ui.mjs';

export function buildUiClientScript(labelsJson) {
  return `(function() {
  'use strict';
  const LABELS = ${labelsJson};
  ${portableFile.toString()}

  const ICONS = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z"/></svg>',
    tasks: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M8.5 9h7M8.5 13h7M8.5 17h4"/></svg>',
    artifacts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5h8.5L19.5 8.5v11a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 6 3.5z"/><path d="M14 3.5V9h5.5M8.5 13h7M8.5 16.5h5"/></svg>',
    muse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8.5" r="3.5"/><path d="M3.5 19.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><circle cx="17.5" cy="9.5" r="2.5"/><path d="M15.5 14.8c2.4.3 4.5 1.9 4.5 4.7"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9"/><path d="M10 19a2 2 0 0 0 4 0"/></svg>',
    sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
    theme: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-7"/><path d="m16 6-4-4-4 4M12 2v13"/></svg>'
  };

  const BRAND_MARK = '<svg class="brand-inline-svg" width="22" height="22" viewBox="0 0 40 40" aria-hidden="true"><path d="M3 17.5 36.5 5 24.5 35.5l-8.5-11.5Z" fill="#d4b272"/><path d="m16 24 20.5-19-15.5 22-5.5 6.5Z" fill="#8f723c"/><path d="m20.5 26.5 16-21.5-12 30.5Z" fill="#df9452"/></svg>';

  function profileFor(id) {
    const b = activeBinding(id);
    return isReadyBinding(b) && b.identityKey ? state.summary.ownerProfiles?.[b.bindingId] : null;
  }

  function portrait(id, large) {
    const profile = profileFor(id);
    const name = workerLabel(id);
    const cls = large ? 'avatar-svg avatar-lg' : 'avatar-svg';
    const image = profile?.avatar;
    if (image && /^data:image\\/(png|jpeg|webp);base64,/.test(image)) {
      return '<img class="' + cls + '" src="' + esc(image) + '" alt="' + esc(name) + ' 的原生頭像">';
    }
    return '<span class="' + cls + ' monogram" aria-label="名稱縮寫，未取得原生頭像">' +
      esc(Array.from(name.trim())[0] || '？') + '</span>';
  }

  function profileDetails(id) {
    const p = profileFor(id);
    if (!p) return '<p class="muted">顯示工作區名稱，尚未取得原生身分與形象資料。</p>';
    const fields = [['名稱',p.name],['形象',p.appearance],['簡介',p.description],
      ['語言',p.language],['語氣',p.tone],['個性',p.personality],['自我介紹',p.introduction]];
    return '<details class="inline-details"><summary>原生資料 · ' + fmtTime(p.syncedAt) + '</summary>' +
      fields.map(([label,value]) => '<p>' + label + '　' + esc(value || '未取得') + '</p>').join('') +
      '<p>頭像　' + (p.avatar ? '來源提供' : '未取得') + '</p></details>';
  }

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmtTime(val) {
    if (val == null || val === '') return '—';
    const raw = (typeof val === 'object') ? (val.due ?? val.at ?? '') : val;
    if (raw == null || raw === '') return '—';
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return String(raw);
    return d.toLocaleString('zh-TW', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  function normSearch(s) {
    return String(s || '')
      .replace(/[！-～]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
      .replace(/臺/g, '台').replace(/　/g, ' ').toLowerCase().trim();
  }

  const PAIR_KEY = 'omnimuse_owner_pair_id';
  const THEME_KEY = 'omnimuse_owner_theme';
  const REQ_KEY = 'omnimuse_owner_pending_req';

  const state = {
    loading: true,
    error: '',
    toast: '',
    toastTimer: null,
    theme: (function() {
      try { return localStorage.getItem(THEME_KEY) || 'dark'; } catch { return 'dark'; }
    })(),
    tab: 'home', // home | tasks | artifacts | muse
    sheet: null, // null | notif | desk | add-muse | pair-wizard | new-room | new-routine
    mobileDetail: null, // null | task | artifact | room
    searchOpen: false,
    searchQuery: '',
    searchFilters: { type: 'all', recent7d: false, worker: 'all' },
    alerts: [],

    // Live backend snapshots
    summary: null,
    tasks: [],
    library: { versions: {}, last: null, stale: [], deferred: {}, notices: [] },
    routines: [],
    membersData: null,
    events: [],

    // Onboarding
    onboardingDismissed: false,
    onboardChoice: 'own',
    onboardStep: 1,
    choosingConnection: false,

    // Active pairing wizard (never stores one-time instruction in storage)
    activePair: null, // { workerId, workerLabel, bindingId, setupInstruction, expiresAt, doorbellEmail }
    teamInstruction: '',

    // Composer state (drafts strictly isolated per [targetKey, bindingId])
    composer: {
      verb: 'dispatch', // dispatch | ask | search
      target: '', // '' means auto-select primary
      drafts: {}, // key -> { text, project, once, onceField, privateOnly, reference, requestId }
      priorDrafts: {}, // workerId -> { bindingId, text } when rebound
      deskPreview: null,
      deskPreviewKey: '',
      lastNote: '',
      submitting: false
    },

    // Decision reply drafts & conflict preservation
    replyDrafts: {}, // task + attempt + request -> { option, text, conflict }

    // Selections for Tasks / Artifacts / Rooms
    taskFilter: 'all', // all | attention | active | done
    selectedTaskId: null,
    selectedRoomId: null,
    selectedAttemptId: null,
    artifactSubView: 'read', // read | diff | share
    selectedSegments: {}, // attemptId -> Set<number>
    revisionDrafts: {}, // attemptId -> string
    stopConfirmDrafts: {}, // taskId -> { confirmed: false, uncertain: true, shareable: false }
    roomDraft: { project: '', topic: '', host: '', speakers: [], guests: [], budget: 5, version: null, lines: [], confirmShare: false },
    roomNoteDraft: '',
    roomDecisionDrafts: {}, // responseId -> { decision, reason }
    routineDraft: { name: '', prompt: '', target: '', time: '09:00', timeZone: 'Asia/Taipei' },
    deskForm: {
      mode: 'normal',
      ruleWorker: '', ruleScope: 'personal', ruleProject: '', ruleField: '格式', ruleValue: '', ruleDays: 30,
      planProject: '', planTitle: '', planSteps: '',
      backupSecret: '', restoreSecret: '', restoreFile: null
    }
  };

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme === 'light' ? 'light' : 'dark');
  }

  function showToast(msg) {
    state.toast = msg;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    renderToastOnly();
    state.toastTimer = setTimeout(() => { state.toast = ''; renderToastOnly(); }, 2400);
  }

  function pushAlert(title, detail, kind) {
    state.alerts = [{ id: String(Date.now()) + Math.random(), title, detail: detail || '', kind: kind || 'warn' }, ...state.alerts].slice(0, 2);
    render();
  }

  async function api(path, opts) {
    const init = Object.assign({ headers: {} }, opts || {});
    if (init.body && typeof init.body !== 'string') {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(init.body);
    }
    const res = await fetch('/operator/api' + path, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || ('HTTP ' + res.status));
      err.status = res.status;
      err.code = data.error || 'request-failed';
      err.data = data;
      throw err;
    }
    return data;
  }

  // Helpers over real backend data
  function primaryId() {
    return state.summary?.primaryWorkerId || 'omi';
  }
  function bindings() {
    return state.summary?.nativeBindings || [];
  }
  function activeBinding(workerId) {
    return bindings().find(b => b.workerId === workerId && b.status !== 'revoked') || null;
  }
  function isReadyBinding(b) {
    return !!(b && b.ownerMemberId === 'owner' && b.status === 'ready' && b.backgroundReplyVerified === true);
  }
  function isLiveBinding(b) {
    return !!(isReadyBinding(b) && b.recentContact && !b.waitingForPoll);
  }
  function ownWorkers() {
    const map = state.summary?.workers || {};
    return Object.values(map).filter(w => (w.ownerMemberId || 'owner') === 'owner' && w.channel !== 't3' && !w.revoked);
  }
  function lentWorkers() {
    const map = state.summary?.workers || {};
    const accessible = new Set(state.summary?.accessibleWorkerIds || []);
    return Object.values(map).filter(w => (w.ownerMemberId || 'owner') !== 'owner' && accessible.has(w.id));
  }
  function workerLabel(id) {
    if (!id) return '未指定';
    const w = state.summary?.workers?.[id];
    const profile = profileFor(id);
    if (profile?.name) return profile.name;
    if (w?.label) return w.label;
    return id === primaryId() ? '主助理' : id;
  }
  function ownRootTasks() {
    return (state.tasks || []).filter(t => !t.redacted && (t.ownerMemberId || 'owner') === 'owner' && !t.teamRoot && !t.roomReview);
  }
  function allDeliveries() {
    const out = [];
    for (const task of ownRootTasks()) {
      const doneAttempts = (task.attempts || []).filter(a => a.status === 'done' && a.summary && a.summary.trim());
      doneAttempts.forEach((a, idx) => {
        const meta = state.library?.versions?.[a.attemptId] || null;
        out.push({ task, attempt: a, versionNum: meta?.number || (idx + 1), meta, isCurrent: a.attemptId === task.currentAttemptId });
      });
    }
    return out.sort((x, y) => Date.parse(y.attempt.updatedAt) - Date.parse(x.attempt.updatedAt));
  }
  function pendingQuestions() {
    const qs = state.summary?.attention?.questions || [];
    const deferred = state.library?.deferred || {};
    return qs.map(q => {
      const qKey = JSON.stringify([q.taskId, q.attemptId, q.requestId]);
      return { ...q, qKey, deferredUntil: deferred[qKey] || null };
    });
  }
  function roomRecipients() {
    const rd = state.roomDraft;
    return JSON.stringify([[rd.host, ...rd.speakers].map(id => activeBinding(id)?.bindingId),
      rd.guests.map(id => state.membersData?.members?.find(m => m.memberId === id && m.status === 'active')?.memberId)]);
  }

  function activeDecisions() {
    return pendingQuestions().filter(q => !q.deferredUntil)
      .sort((a,b) => Number(b.taskId === state.focusQuestion) - Number(a.taskId === state.focusQuestion));
  }
  function deferredDecisions() {
    return pendingQuestions().filter(q => !!q.deferredUntil);
  }
  function needsOnboarding() {
    if (state.onboardingDismissed || !state.summary) return false;
    if (state.onboardStep === 3 && state.activePair?.workerId === primaryId()) return true;
    const hasReady = bindings().some(b => isReadyBinding(b));
    const hasTasks = ownRootTasks().length > 0;
    return !hasReady && !hasTasks;
  }

  function resolveComposerTarget() {
    const pid = primaryId();
    if (!state.composer.target) {
      state.composer.target = 'to:' + pid;
    }
    const t = state.composer.target;
    if (t === 'team:smart' || t === 'team:project') {
      const pb = activeBinding(pid);
      return {
        key: t,
        mode: t === 'team:project' ? 'project' : 'smart',
        workerId: pid,
        bindingId: pb?.bindingId || null,
        label: t === 'team:project' ? '拆解與驗證（雙助理核對）' : workerLabel(pid) + ' 智慧分工',
        isLent: false,
        binding: pb
      };
    }
    const wid = t.startsWith('to:') ? t.slice(3) : pid;
    const w = state.summary?.workers?.[wid] || { id: wid, label: workerLabel(wid), ownerMemberId: 'owner' };
    const isLent = (w.ownerMemberId || 'owner') !== 'owner';
    const b = activeBinding(w.id);
    const wName = workerLabel(w.id);
    const directLabel = w.id === pid
      ? (wName === '主助理' ? '主助理統整' : ('主助理：' + wName))
      : (isLent ? '借用：' : '指定：') + wName;
    return {
      key: 'to:' + w.id,
      mode: 'direct',
      workerId: w.id,
      bindingId: b?.bindingId || null,
      label: directLabel,
      isLent,
      binding: b
    };
  }

  function currentDraftKey() {
    const info = resolveComposerTarget();
    return JSON.stringify([info.key, info.bindingId || 'none', state.composer.verb]);
  }

  function previewKeyFor(draft) {
    return JSON.stringify([currentDraftKey(), draft.project, draft.onceField, draft.once]);
  }

  function getDraft(key) {
    const k = key || currentDraftKey();
    if (!state.composer.drafts[k]) {
      state.composer.drafts[k] = {
        text: '', project: '', once: '', onceField: '格式',
        privateOnly: false, reference: '', requestId: ''
      };
    }
    return state.composer.drafts[k];
  }

  function detectReboundDrafts() {
    for (const w of ownWorkers()) {
      const b = activeBinding(w.id);
      const curBid = b?.bindingId || 'none';
      const targetKey = 'to:' + w.id;
      for (const [k, d] of Object.entries(state.composer.drafts)) {
        if (!d.text || !d.text.trim()) continue;
        try {
          const [tk, bid] = JSON.parse(k);
          if (tk === targetKey && bid !== curBid && bid !== 'none') {
            state.composer.priorDrafts[w.id] = { bindingId: bid, text: d.text };
          }
        } catch {}
      }
    }
  }

  async function refreshAll(silent) {
    try {
      const [status, tasksRes, routinesRes, membersRes, eventsRes] = await Promise.all([
        api('/status'),
        api('/tasks'),
        api('/routines'),
        api('/members'),
        api('/events?limit=40')
      ]);
      const priorKey = state.summary ? currentDraftKey() : null;
      const priorLive = state.summary && isLiveBinding(resolveComposerTarget().binding);
      const priorRecipients = state.sheet === 'new-room' ? roomRecipients() : '';
      state.summary = status;
      state.tasks = tasksRes.tasks || [];
      state.library = tasksRes.library || state.library;
      state.routines = routinesRes.routines || [];
      state.membersData = membersRes;
      if (state.sheet === 'pair-wizard' || state.sheet === 'new-room' && state.roomDraft.version &&
          !allDeliveries().some(d => d.meta?.id === state.roomDraft.version && d.isCurrent)) silent = false;
      if (state.sheet === 'new-room' && priorRecipients !== roomRecipients()) {
        state.roomDraft.confirmShare = false;
        silent = false;
      }
      if (priorKey && priorKey !== currentDraftKey()) {
        state.composer.deskPreview = null;
        silent = false;
      }
      state.events = eventsRes.events || [];
      state.loading = false;
      state.error = '';

      if (status.desk?.mode) state.deskForm.mode = status.desk.mode;
      detectReboundDrafts();

      // Restore unfinished pairing from sessionStorage (only bindingId, never secret instruction)
      if (!state.activePair) {
        try {
          const savedPairId = sessionStorage.getItem(PAIR_KEY);
          if (savedPairId) {
            const b = bindings().find(x => x.bindingId === savedPairId && x.status !== 'revoked' && x.ownerMemberId === 'owner');
            if (b && !isReadyBinding(b)) {
              state.activePair = {
                workerId: b.workerId, workerLabel: workerLabel(b.workerId),
                bindingId: b.bindingId, setupInstruction: '', expiresAt: b.ticketExpiresAt,
                doorbellEmail: b.doorbellEmail || ''
              };
              state.onboardStep = 2;
            } else {
              sessionStorage.removeItem(PAIR_KEY);
            }
          }
        } catch {}
      } else {
        const livePair = bindings().find(x => x.bindingId === state.activePair.bindingId);
        if (livePair && isReadyBinding(livePair)) {
          try { sessionStorage.removeItem(PAIR_KEY); } catch {}
          if (needsOnboarding() || state.onboardStep === 2) state.onboardStep = 3;
        }
      }

      if (!state.selectedTaskId && ownRootTasks().length) state.selectedTaskId = ownRootTasks()[0].taskId;
      const dels = allDeliveries();
      if (!state.selectedAttemptId && dels.length) state.selectedAttemptId = dels[0].attempt.attemptId;

      if (!state.sheet && priorLive !== isLiveBinding(resolveComposerTarget().binding)) silent = false;
      if (!silent) render();
      else {
        const ae = document.activeElement;
        const typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA');
        if (!typing && !state.sheet && !document.querySelector('details[open]')) render();
      }
    } catch (err) {
      state.loading = false;
      state.error = err.message || '無法連線工作區主機';
      render();
    }
  }

  function isPhone() {
    return window.innerWidth < 700;
  }

  function taskStatusLabel(t) {
    const cur = (t.attempts || []).find(a => a.attemptId === t.currentAttemptId);
    if (cur?.stopState === 'stop_requested' || cur?.stopState === 'stop_unknown') return '停止確認中';
    if (t.status === 'waiting_input') return '等你回覆';
    if (t.status === 'in_progress') return cur?.externalRef?.claimedAt && !cur.summary ? '已接單' : '執行中';
    if (t.status === 'queued' || t.status === 'dispatched') return '排隊中';
    if (t.status === 'done') return '已交件';
    if (t.status === 'blocked') return '受阻待處理';
    if (t.status === 'stopped' || t.status === 'cancelled') return '已停止';
    if (t.status === 'failed') return '失敗';
    return t.status || '處理中';
  }

  function stageIndexOf(t) {
    const cur = (t.attempts || []).find(a => a.attemptId === t.currentAttemptId);
    if (t.status === 'done') return 4;
    if (t.status === 'waiting_input') return 3;
    if (t.status === 'in_progress') return cur?.summary ? 2 : 1;
    return 0;
  }

  // ==================== VIEW: ONBOARDING ====================
  function renderOnboarding() {
    const pid = primaryId();
    const b = activeBinding(pid);
    const pair = state.activePair;
    const isPairedReady = isReadyBinding(b);
    const step = isPairedReady ? 3 : state.choosingConnection ? 1 : (pair || b) ? 2 : state.onboardStep;

    let body = '';
    if (step === 1) {
      body = '<h1 class="mt-md">接上你原本熟悉的 Muse</h1>' +
        '<p class="muted my-md">連接後就能交辦第一件事。需要你決定時，問題和成果都會回到這裡。</p>' +
        '<div role="group" aria-label="選擇開始方式">' +
          '<button type="button" class="choice-option" data-act="onboard-choice" data-val="own" aria-pressed="' + (state.onboardChoice === 'own') + '">' +
            '<strong>連接我正在使用的 Muse（建議）</strong>' +
            '<span>成為工作區主助理。只建立必要連線，不匯入歷史對話、作品庫或附件。</span>' +
          '</button>' +
          '<button type="button" class="choice-option" data-act="onboard-choice" data-val="friend" aria-pressed="' + (state.onboardChoice === 'friend') + '">' +
            '<strong>使用朋友提供的 Muse</strong>' +
            '<span>從邀請連結進入朋友分享的工作區。</span>' +
          '</button>' +
          '<button type="button" class="choice-option" data-act="onboard-choice" data-val="explore" aria-pressed="' + (state.onboardChoice === 'explore') + '">' +
            '<strong>先看看 OmniMuse 工作區</strong>' +
            '<span>直接檢視空白工作區介面，不連線、不建單，隨時可從右上角開始連接。</span>' +
          '</button>' +
        '</div>';

      if (state.onboardChoice === 'own') {
        body += '<div class="decision-facts mt-md">' +
          '<div><strong>首次讀取範圍（尚未連線 · 未讀取任何帳號資料）：</strong></div>' +
          '<div>· 不匯入過往聊天歷史、不預載原生作品與舊附件。</div>' +
          '<div>· 有來源提供時，顯示原生名稱、頭像與簡介。未取得時使用工作區稱呼。</div>' +
        '</div>' +
        '<div class="action-cluster mt-lg">' +
          '<button type="button" class="btn-primary" data-act="start-primary-pair">取得連接指令</button>' +
        '</div>';
      } else if (state.onboardChoice === 'explore') {
        body += '<div class="action-cluster mt-lg">' +
          '<button type="button" class="btn-primary" data-act="dismiss-onboarding">進入空白工作區</button>' +
        '</div>';
      } else {
        body += '<div class="decision-facts mt-md">朋友入口位於 <code>' + esc(state.membersData?.memberPortalUrl || '/app') + '</code>。借用預設關閉且須雙方同意。</div>' +
          '<div class="action-cluster mt-lg"><button type="button" class="btn-secondary" data-act="onboard-choice" data-val="own">改為連接我自己的 Muse</button></div>';
      }
    } else if (step === 2) {
      const curB = b || bindings().find(x => x.bindingId === pair?.bindingId);
      const hasInstr = !!(pair && pair.setupInstruction && pair.bindingId === curB?.bindingId);
      const expired = pair?.expiresAt && Date.parse(pair.expiresAt) <= Date.now();
      body = '<div class="action-cluster my-sm"><button type="button" class="btn-ghost" data-act="onboard-back">' + ICONS.back + '返回選擇方式</button></div>' +
        '<h1>等待原 Muse 回應配對指引</h1>' +
        '<p class="muted my-md">將下方一次性指令貼到你本人的 Muse 私人對話，點擊 Connect 完成授權並等待背景回應驗證。切頁或重整會記住進度，但不會在瀏覽器保存密鑰。</p>' +
        '<div class="decision-facts">' +
          '<div><strong>身分授權：</strong><span class="status-tag ' + (curB?.paired ? 'ok' : 'neutral') + '">' + (curB?.paired ? '已完成' : '等待確認') + '</span></div>' +
          '<div><strong>背景回應測試：</strong><span class="status-tag ' + (isReadyBinding(curB) ? 'ok' : 'neutral') + '">' + (isReadyBinding(curB) ? '已驗證' : '等待驗證') + '</span></div>' +
          '<div><strong>目前來源資料：</strong>尚未取得原生名稱或作品（收到回應前不顯示假資料）</div>' +
        '</div>' +
        (hasInstr && !expired
          ? '<label class="field-label mt-md">一次性連接指令（僅此頁面顯示）<textarea class="composer-textarea" readonly rows="5" id="onboard-instr">' + esc(pair.setupInstruction) + '</textarea></label>' +
            '<div class="action-cluster mt-md">' +
              '<button type="button" class="btn-primary" data-act="copy-pair-instr">複製連接指令</button>' +
              '<button type="button" class="btn-secondary" data-act="refresh">檢查連線進度</button>' +
            '</div>'
          : '<div class="alert-banner"><div class="alert-body"><strong>' + (expired ? '一次性指令已過期' : '已恢復配對進度，一次性指令未存於瀏覽器') + '</strong><p>若尚未在原對話貼上，請重新產生指令（舊指令將自動失效）。</p></div></div>' +
            '<div class="action-cluster mt-md">' +
              '<button type="button" class="btn-primary" data-act="renew-pair-instr">重新產生連接指令</button>' +
              '<button type="button" class="btn-secondary" data-act="refresh">檢查連線進度</button>' +
            '</div>');
    } else {
      body = '<div class="inline-row my-md">' +
          portrait(pid, true) +
          '<div><h1>主助理已連線：' + esc(workerLabel(pid)) + '</h1><p class="muted">配對第 ' + esc(b?.generation || 1) + ' 代 · 已確認背景回應，接單另驗</p>' + profileDetails(pid) + '</div>' +
        '</div>' +
        '<div class="capability-grid">' +
          '<div class="cap-cell"><span class="status-tag ok">已驗證可用</span><h3 class="mt-sm">1. 配對與背景回應</h3><p class="muted">接單、追問與成果以每次工作回執為準。</p></div>' +
          '<div class="cap-cell"><span class="status-tag">按需範圍</span><h3 class="mt-sm">2. 資料同步邊界</h3><p class="muted">未匯入過往歷史與附件，僅傳送你確認的任務內容。</p></div>' +
          '<div class="cap-cell"><span class="status-tag warm">待驗證 · 替代路徑</span><h3 class="mt-sm">3. 原對話自動定位</h3><p class="muted">無穩定映射時標明「任務討論」，支援一鍵複製文字貼回原對話。</p></div>' +
        '</div>' +
        '<div class="action-cluster mt-lg">' +
          '<button type="button" class="btn-primary" data-act="finish-onboarding">進入首頁開始使用</button>' +
          '<button type="button" class="btn-secondary" data-act="finish-onboarding-sample">帶入範例草稿前往交辦</button>' +
        '</div>';
    }

    return '<div class="onboarding-stage">' +
      '<div class="head-bar">' +
        '<div class="head-brand">' + BRAND_MARK + '<span>OmniMuse 首次接入</span></div>' +
        '<div class="action-cluster"><span class="status-tag neutral">步驟 ' + step + ' / 3</span><button type="button" class="icon-btn" data-act="toggle-theme" aria-label="切換深淺色">' + ICONS.theme + '</button></div>' +
      '</div>' +
      body +
    '</div>';
  }

  // ==================== VIEW: GLOBAL SEARCH PANEL ====================
  function renderSearchPanel() {
    if (!state.searchOpen) return '';
    const q = state.searchQuery;
    const norm = normSearch(q);
    const f = state.searchFilters;
    const cutoff = Date.now() - 7 * 86_400_000;

    const dels = allDeliveries().filter(d => {
      if (f.type === 'tasks') return false;
      if (f.recent7d && Date.parse(d.attempt.updatedAt) < cutoff) return false;
      if (f.worker !== 'all' && d.attempt.worker !== f.worker) return false;
      if (!norm) return true;
      return normSearch(d.task.title + ' ' + d.attempt.summary + ' ' + workerLabel(d.attempt.worker) + ' ' + (d.task.project || '')).includes(norm);
    });

    const matchedTasks = ownRootTasks().filter(t => {
      if (f.type === 'artifacts') return false;
      if (f.recent7d && Date.parse(t.updatedAt) < cutoff) return false;
      const cur = (t.attempts || []).find(a => a.attemptId === t.currentAttemptId);
      if (f.worker !== 'all' && cur?.worker !== f.worker) return false;
      if (!norm) return true;
      return normSearch(t.title + ' ' + t.prompt + ' ' + (t.project || '') + ' ' + workerLabel(cur?.worker)).includes(norm);
    });

    const matchedRoutines = (state.routines || []).filter(r => {
      if (f.type !== 'all') return false;
      if (!norm) return false;
      return normSearch(r.name + ' ' + r.prompt + ' ' + (r.project || '')).includes(norm);
    });

    let resultsHtml = '';
    if (!dels.length && !matchedTasks.length && !matchedRoutines.length) {
      resultsHtml = '<div class="decision-facts mt-md"><strong>找不到符合「' + esc(q) + '」的本機紀錄</strong><div>已保留你的輸入。可移除條件再試，或切到首頁「交辦追蹤」建立新工作（搜尋不會建單）。</div></div>';
    } else {
      resultsHtml = '<div class="flat-list mt-md">';
      for (const d of dels.slice(0, 6)) {
        const adopted = d.meta?.adopted ? '已採用' : (d.isCurrent ? '最新版' : '先前版本');
        const snippet = d.attempt.summary.split(/\\r?\\n/)[0].slice(0, 88);
        resultsHtml += '<div class="flat-row row-start">' +
          '<div class="row-main">' +
            '<strong>' + esc(d.task.title) + ' <span class="status-tag">成果 v' + d.versionNum + ' · ' + adopted + '</span></strong>' +
            '<small>' + esc(workerLabel(d.attempt.worker)) + ' · ' + fmtTime(d.attempt.updatedAt) + ' · ' + esc(snippet) + '</small>' +
          '</div>' +
          '<div class="action-cluster">' +
            '<button type="button" class="btn-primary" data-act="open-artifact" data-attempt="' + esc(d.attempt.attemptId) + '">繼續閱讀</button>' +
            '<button type="button" class="btn-secondary" data-act="artifact-modify" data-attempt="' + esc(d.attempt.attemptId) + '">修改（產新版）</button>' +
            '<button type="button" class="btn-secondary" data-act="artifact-branch" data-attempt="' + esc(d.attempt.attemptId) + '">另開（引用原件）</button>' +
            '<button type="button" class="btn-secondary" data-act="artifact-copy" data-attempt="' + esc(d.attempt.attemptId) + '">複製（僅帶設定）</button>' +
          '</div>' +
        '</div>';
      }
      for (const t of matchedTasks.slice(0, 5)) {
        resultsHtml += '<div class="flat-row row-wrap">' +
          '<div class="row-main">' +
            '<strong>' + esc(t.title) + ' <span class="status-tag neutral">主任務 · ' + esc(taskStatusLabel(t)) + '</span></strong>' +
            '<small>' + esc(t.project ? '專案：' + t.project + ' · ' : '') + fmtTime(t.updatedAt) + '</small>' +
          '</div>' +
          '<button type="button" class="btn-secondary" data-act="open-task" data-task="' + esc(t.taskId) + '">開啟任務時間軸</button>' +
        '</div>';
      }
      for (const r of matchedRoutines.slice(0, 3)) {
        resultsHtml += '<div class="flat-row row-wrap">' +
          '<div class="row-main">' +
            '<strong>' + esc(r.name) + ' <span class="status-tag neutral">排程</span></strong>' +
            '<small>' + esc(r.scheduleLabel || '') + '</small>' +
          '</div>' +
          '<button type="button" class="btn-secondary" data-act="go-tab" data-tab="tasks">前往排程</button>' +
        '</div>';
      }
      resultsHtml += '</div>';
    }

    return '<section class="search-panel" aria-label="全域工作區搜尋">' +
      '<div class="search-input-bar">' +
        '<input id="global-search-input" class="search-input" type="search" placeholder="搜尋本人任務、成果與排程（支援繁中短詞、台／臺、全半形）…" value="' + esc(q) + '" aria-label="搜尋任務與成果">' +
        '<button type="button" class="btn-ghost" data-act="close-search">收起搜尋</button>' +
      '</div>' +
      '<div class="chip-row">' +
        '<span class="muted">搜尋不建單、不耗助理額度 · 條件：</span>' +
        '<button type="button" class="pill-btn" data-act="search-filter-type" data-val="all" aria-pressed="' + (f.type === 'all') + '">全部</button>' +
        '<button type="button" class="pill-btn" data-act="search-filter-type" data-val="artifacts" aria-pressed="' + (f.type === 'artifacts') + '">只看成果</button>' +
        '<button type="button" class="pill-btn" data-act="search-filter-type" data-val="tasks" aria-pressed="' + (f.type === 'tasks') + '">只看任務</button>' +
        '<button type="button" class="pill-btn" data-act="search-filter-7d" aria-pressed="' + f.recent7d + '">' + (f.recent7d ? '時間：近 7 天 ×' : '＋近 7 天') + '</button>' +
      '</div>' +
      resultsHtml +
    '</section>';
  }

  // ==================== VIEW: HOME (TAB 1) ====================
  function renderHome() {
    const pid = primaryId();
    const pName = workerLabel(pid);
    const pBind = activeBinding(pid);
    const pLive = isLiveBinding(pBind);
    const paused = state.summary?.paused?.active;
    const decisions = activeDecisions();
    const deferred = deferredDecisions();
    const blockers = state.summary?.attention?.blockers || [];
    const grantApprovals = state.summary?.attention?.pendingGrantApprovals || [];
    const targetInfo = resolveComposerTarget();
    const draft = getDraft();
    const prior = state.composer.priorDrafts[targetInfo.workerId] || null;
    const isDirect = targetInfo.mode === 'direct';
    const targetOffline = isDirect && !targetInfo.isLent && !isLiveBinding(targetInfo.binding);
    const targetNotReady = isDirect && !targetInfo.isLent && !isReadyBinding(targetInfo.binding);
    const lendBlocked = targetInfo.isLent; // P3: formal lending dispatch stays closed until native isolation verified
    const noShareConflict = draft.privateOnly && (targetInfo.isLent || targetInfo.mode === 'project');

    const unreadDels = allDeliveries().filter(d => !d.meta?.read);
    const activeTasks = ownRootTasks().filter(t => !['done', 'cancelled', 'stopped'].includes(t.status));

    const profile = profileFor(pid);
    const connection = !isReadyBinding(pBind) ? '尚未連接' : pLive ? '在線' : '等待查收';
    const statusLine = paused ? '已暫停派工' : decisions.length ? '有問題等你回覆' :
      blockers.length ? '有工作受阻 · ' + blockers[0].reason :
      grantApprovals.length ? '有借用申請等你確認' :
      unreadDels.length ? unreadDels.length + ' 份新成果' : activeTasks.length ? activeTasks.length + ' 件工作進行中' :
      '今天想做什麼？';
    const heroHtml = '<section class="welcome">' +
      portrait(pid, true) +
      '<div class="welcome-copy"><div class="muted">主助理 · ' + connection + '</div>' +
        '<h1>' + esc(pName) + '</h1></div>' +
      '<button type="button" class="btn-secondary welcome-add" data-act="open-sheet" data-sheet="add-muse">' +
        esc(LABELS.addMuse) + '</button></section>' +
      (pBind && !profile ? '<p class="muted intro">顯示工作區名稱，還沒取得原生資料。</p>' : '') +
      '<p class="welcome-line">' + esc(statusLine) + '</p>' +
      (profile?.introduction && !decisions.length ? '<p class="muted intro">' + esc(profile.introduction) + '</p>' : '') +
      (paused ? '<div class="alert-banner danger"><div class="alert-body">' + esc(state.summary.paused.reason || '派工暫停') +
        '</div><button type="button" class="btn-secondary" data-act="resume-all">恢復全域派工</button></div>' : '');

    // 2. Multi-Verb Natural Composer
    const verbMeta = {
      dispatch: { impact: '送出後可在任務追蹤', cta: '送出交辦' },
      ask: { impact: '尚未連通原對話。複製後貼回 Muse，不建單。', cta: '複製問題' },
      search: { impact: '只查本機，不會送出', cta: '搜尋工作區' }
    }[state.composer.verb];

    // Build custom CSP-safe target picker options
    const targetOptions = [];
    for (const w of ownWorkers()) {
      const b = activeBinding(w.id);
      const st = isLiveBinding(b) ? '在線就緒' : isReadyBinding(b) ? '等待查收（逾 5 分無訊號）' : '尚未配對';
      const wName = workerLabel(w.id);
      if (!b && w.id !== pid && targetInfo.workerId !== w.id) continue;
      targetOptions.push({
        key: 'to:' + w.id,
        title: w.id === pid ? (wName === '主助理' ? '主助理統整' : ('主助理：' + wName)) : ('指定：' + wName),
        desc: st + (w.specialty ? ' · 專長：' + w.specialty : '')
      });
    }
    if (pBind?.teamEnabled) {
      targetOptions.push({ key: 'team:smart', title: workerLabel(pid) + ' 智慧分工', desc: '由主助理評估自行處理或分派已開放自動分工的自有助手' });
      targetOptions.push({ key: 'team:project', title: '拆解與驗證（雙助理核對）', desc: '需要至少兩位在線自有助手，各自獨立核對原件' });
    }
    for (const lw of lentWorkers()) {
      targetOptions.push({ key: 'to:' + lw.id, title: '借用：' + workerLabel(lw.id), desc: '外部借用預設關閉（待驗證原生雙向記憶隔離）' });
    }

    const sendBlocked = state.composer.verb === 'dispatch' && (
      state.composer.submitting || !draft.text.trim() || paused || targetOffline || targetNotReady || lendBlocked || noShareConflict
    );

    let composerAlertHtml = '';
    if (state.composer.verb === 'dispatch') {
      if (lendBlocked) {
        composerAlertHtml = '<div class="alert-banner danger mt-md" role="alert"><div class="alert-body"><strong>借用接單目前刻意維持關閉</strong><p>因原生 Muse 雙向記憶隔離與服務條款尚未實測驗證，為保護隱私已封鎖透過借用帳號接單。請改選自有 Muse。</p></div><button type="button" class="btn-secondary" data-act="set-target" data-val="to:' + esc(pid) + '">改選主助理 ' + esc(pName) + '</button></div>';
      } else if (noShareConflict) {
        composerAlertHtml = '<div class="alert-banner danger mt-md" role="alert"><div class="alert-body"><strong>不分享限制與目前模式衝突</strong><p>已勾選「禁止轉交」，請改為直接指定單一自有 Muse。</p></div><button type="button" class="btn-secondary" data-act="set-target" data-val="to:' + esc(pid) + '">只交給 ' + esc(pName) + '</button></div>';
      } else if (targetNotReady) {
        composerAlertHtml = '<div class="alert-banner mt-md" role="alert"><div class="alert-body"><strong>' + esc(workerLabel(targetInfo.workerId)) + ' 尚未完成連線配對</strong><p>草稿已保留於本機，完成配對前不會送出、也不會無聲改派給他人。</p></div><button type="button" class="btn-secondary" data-act="go-tab" data-tab="muse">前往我的 Muse 配對</button></div>';
      } else if (targetOffline) {
        composerAlertHtml = '<div class="alert-banner mt-md" role="alert"><div class="alert-body"><strong>指定對象「' + esc(workerLabel(targetInfo.workerId)) + '」目前沒有近期回應</strong><p>草稿已安全保留，絕不會自動改派給其他助理。可等待對方恢復，或由你明確切換對象。</p></div><button type="button" class="btn-secondary" data-act="refresh">重新檢查狀態</button></div>';
      }
    }

    const previewData = state.composer.deskPreviewKey === previewKeyFor(draft)
      ? state.composer.deskPreview : null;

    const composerHtml = '<section class="composer-box" aria-label="開始工作">' +
      (draft.contextBanner
        ? '<div class="alert-banner ok"><div class="alert-body"><strong>' + esc(draft.contextBanner) + '</strong><p>已為你帶入新工作上下文，請確認接收對象與需求後再送出。</p></div><button type="button" class="btn-ghost" data-act="clear-context-banner">清除</button></div>'
        : '') +
      '<div class="verb-row">' +
        '<div class="verb-pills" role="group" aria-label="操作動詞">' +
          '<button type="button" class="pill-btn" data-act="set-verb" data-val="dispatch" aria-pressed="' + (state.composer.verb === 'dispatch') + '">交辦</button>' +
          '<button type="button" class="pill-btn" data-act="set-verb" data-val="ask" aria-pressed="' + (state.composer.verb === 'ask') + '">詢問</button>' +
          '<button type="button" class="pill-btn" data-act="set-verb" data-val="search" aria-pressed="' + (state.composer.verb === 'search') + '">搜尋</button>' +
        '</div>' +
        (state.composer.verb === 'dispatch' && (targetOptions.length > 1 || targetInfo.workerId !== pid)
          ? '<div class="picker-wrap">' +
          '<span class="muted">交給：</span>' +
          '<details class="picker-details" id="target-picker-details">' +
            '<summary class="picker-summary">' + esc(targetInfo.label) + ' ▾</summary>' +
            '<div class="picker-menu" role="group" aria-label="選擇交辦對象">' +
              targetOptions.map(opt =>
                '<button type="button" class="picker-opt" data-act="set-target" data-val="' + esc(opt.key) + '" aria-pressed="' + (targetInfo.key === opt.key) + '">' +
                  '<strong>' + esc(opt.title) + '</strong><small>' + esc(opt.desc) + '</small>' +
                '</button>'
              ).join('') +
            '</div>' +
          '</details>' +
        '</div>' : '') +
      '</div>' +
      '<textarea id="main-composer-input" class="composer-textarea" aria-label="' + esc(verbMeta.cta) +
        '" maxlength="4000" placeholder="' + (state.composer.verb === 'dispatch' ? '例如，幫我比較兩份報價，列出差異…' :
          state.composer.verb === 'ask' ? '想在原對話問什麼？' : '搜尋任務、成果或排程') + '">' + esc(draft.text) + '</textarea>' +
      composerAlertHtml +
      '<div class="composer-foot">' +
        '<div class="flex-grow">' +
          '<div class="txt-strong-sm">' + esc(verbMeta.impact) + '</div>' +
          '<div class="muted" id="composer-status-note">' + esc(state.composer.lastNote) + '</div>' +
        '</div>' +
        '<button type="button" class="btn-primary" id="composer-submit-btn" data-act="execute-composer"' + (sendBlocked ? ' disabled' : '') + '>' + esc(verbMeta.cta) + '</button>' +
      '</div>' +
      (prior ? '<details class="inline-details"><summary>查看換綁前的舊草稿（不自動帶入新連線）</summary><div class="decision-facts"><p class="reading">' + esc(prior.text) + '</p></div></details>' : '') +
      (state.composer.verb === 'dispatch'
        ? '<details class="inline-details" id="composer-preview-details">' +
            '<summary>隱私、專案與附加資料</summary>' +
            '<div class="decision-facts">' +
              '<label class="check-inline"><input type="checkbox" id="composer-private-only" ' + (draft.privateOnly ? 'checked' : '') + '> <span>不分享，僅限此自有助理處理，禁止轉交</span></label>' +
              '<div class="field-grid grid-2">' +
                '<label class="field-label">專案名稱（留空不載入專案偏好與參考）<input type="text" id="composer-project" class="text-input" maxlength="80" value="' + esc(draft.project) + '" placeholder="例如：甲案"></label>' +
                '<label class="field-label">本次限定做法（只用這一次）<input type="text" id="composer-once" class="text-input" maxlength="200" value="' + esc(draft.once) + '" placeholder="例如：金額附台幣參考"></label>' +
              '</div>' +
              (targetInfo.mode === 'project'
                ? '<label class="field-label mt-sm">核對原文（僅供主機比對）<input type="text" id="composer-reference" class="text-input" maxlength="500" value="' + esc(draft.reference) + '" placeholder="貼上含關鍵事實的原句"></label>'
                : '') +
              '<div class="action-cluster mt-md">' +
                '<button type="button" class="btn-secondary" data-act="preview-desk">預覽並限定本人助理接收</button>' +
                (previewData ? '<button type="button" class="btn-ghost" data-act="clear-desk-preview">取消附加</button>' : '') +
              '</div>' +
              (previewData
                ? '<div class="alert-banner ok mt-md"><div class="alert-body"><strong>已預覽本次附加範圍（記憶模式：' + esc(previewData.mode || state.summary?.desk?.mode || 'normal') + '）</strong>' +
                    (previewData.preview.length ? previewData.preview.map(r => '<p>' + esc(r.field) + ' · ' + esc(r.value) + '</p>').join('') : '<p>沒有附加資料</p>') +
                    '<p>僅供指定的自有助理，禁止轉交。</p>' +
                  '</div></div>'
                : '<p class="muted mt-sm">目前不會自動附加任何工作偏好或正式參考；按上方按鈕預覽確認後才會帶入。</p>') +
            '</div>' +
          '</details>'
        : '') +
      (state.composer.verb === 'dispatch' ? '<div class="chip-row">' +
        '<span class="muted">填入草稿</span>' +
        '<button type="button" class="insert-chip" data-act="insert-phrase" data-val="保留原幣並標出計費週期差異，">＋保留原幣</button>' +
        '<button type="button" class="insert-chip" data-act="insert-phrase" data-val="列出未載明或證據不足的缺漏條款，">＋標出缺漏</button>' +
        '<button type="button" class="insert-chip" data-act="insert-phrase" data-val="先列結論，明天再看。">＋先列結論</button>' +
      '</div>' : '') +
    '</section>';

    // 3. Left Column: Decision Spotlight + 接著做
    let leftCol = '';

    if (decisions.length) {
      leftCol += '<h2 class="sr-only">現在需要你決定</h2>';
      for (const q of decisions.slice(0, 1)) {
        const rd = state.replyDrafts[q.qKey] || { text: '', conflict: '' };
        leftCol += '<section class="decision-spotlight" aria-label="待決追問">' +
          '<div class="decision-head">' +
            '<span class="status-tag warm">等你決定 · ' + esc(workerLabel(q.worker)) + '</span>' +
            '<span class="muted tabular">' + fmtTime(q.askedAt) + '</span>' +
          '</div>' +
          '<h3>' + esc(q.question) + '</h3>' +
          '<div class="decision-facts">' +
            '<div>' + esc(q.title) + '</div>' +
            [['原因', q.context?.reason], ['建議', q.context?.recommendation], ['採用影響', q.context?.impact],
              ['延後代價', q.context?.delayCost]].map(([label,value]) =>
                '<div><strong>' + label + '</strong>　' + esc(value || '助理尚未提供') + '</div>').join('') +
          '</div>' +
          (rd.conflict ? '<div class="alert-banner danger" role="alert"><div class="alert-body"><strong>偵測到回覆衝突（他端可能已先處理）</strong><p>' + esc(rd.conflict) + '。你剛才輸入的草稿已保留在下方。</p></div></div>' : '') +
          (q.options && q.options.length
            ? '<div class="action-cluster" role="group" aria-label="建議選項，點選只填入草稿">' +
                q.options.map(opt =>
                  '<button type="button" class="btn-secondary" data-act="pick-q-opt" data-task="' + esc(q.qKey) + '" data-val="' + esc(opt) + '" aria-pressed="' + (rd.text === opt) + '">' +
                    '<strong>' + esc(opt) + '</strong>' +
                  '</button>'
                ).join('') +
              '</div>'
            : '') +
          '<label class="field-label mt-sm">選項只會填入草稿，送出前可修改' +
            '<input type="text" class="text-input reply-input" data-task="' + esc(q.qKey) + '" value="' + esc(rd.text) + '" placeholder="輸入回覆內容或點選上方建議…">' +
          '</label>' +
          '<div class="action-cluster mt-md">' +
            '<button type="button" class="btn-primary" data-act="answer-q" data-qkey="' + esc(q.qKey) + '" data-task="' + esc(q.taskId) + '" data-req="' + esc(q.requestId) + '">送出決定</button>' +
            '<button type="button" class="btn-secondary" data-act="defer-q" data-qkey="' + esc(q.qKey) + '" data-later="1">延後 1 小時</button>' +
            '<button type="button" class="btn-ghost" data-act="open-task" data-task="' + esc(q.taskId) + '">看任務討論</button>' +
          '</div>' +
        '</section>';
      }
    }

    const spotlight = leftCol;
    leftCol = decisions.slice(1).map(q => '<button type="button" class="flat-row" data-act="focus-question" data-task="' +
      esc(q.taskId) + '">' + esc(q.question) + '</button>').join('');
    if (blockers.length) {
      leftCol += '<h2>受阻或逾時待處置</h2><div class="flat-list">' +
        blockers.map(b =>
          '<div class="flat-row row-wrap">' +
            '<div class="row-main"><strong><span class="status-tag danger">受阻</span> ' + esc(b.title) + '</strong><small>' + esc(b.reason) + ' · 下一步：' + esc(b.nextStep) + '</small></div>' +
            '<button type="button" class="btn-secondary" data-act="open-task" data-task="' + esc(b.taskId) + '">前往處置</button>' +
          '</div>'
        ).join('') + '</div>';
    }

    if (grantApprovals.length) {
      leftCol += '<h2>待核准借用申請</h2><div class="flat-list">' +
        grantApprovals.map(g =>
          '<div class="flat-row row-wrap">' +
            '<div class="row-main"><strong>' + esc(workerLabel(g.workerId)) + ' 借用申請</strong><small>每日上限 ' + esc(g.dailyTaskCap) + ' 次 · ' + esc(g.note || '須雙方同意') + '</small></div>' +
            '<div class="action-cluster">' +
              '<button type="button" class="btn-primary" data-act="grant-approve" data-id="' + esc(g.grantId) + '">核准</button>' +
              '<button type="button" class="btn-danger" data-act="grant-revoke" data-id="' + esc(g.grantId) + '">拒絕</button>' +
            '</div>' +
          '</div>'
        ).join('') + '</div>';
    }

    if (deferred.length) {
      leftCol += '<h2>已延後的決定</h2><div class="flat-list">' +
        deferred.map(q =>
          '<div class="flat-row row-wrap">' +
            '<div class="row-main"><strong>' + esc(q.title) + '</strong><small>' + esc(q.question) + ' · 延至 ' + fmtTime(q.deferredUntil) + '</small></div>' +
            '<button type="button" class="btn-secondary" data-act="defer-q" data-qkey="' + esc(q.qKey) + '" data-later="0">現在回來決定</button>' +
          '</div>'
        ).join('') + '</div>';
    }

    // 接著做 (Resume list: unread / pinned / last read, hide & restore)
    const allDels = allDeliveries();
    const visibleResume = allDels.filter(d => !d.meta?.hidden && (!d.meta?.read || d.meta?.pinned || state.library?.last?.attemptId === d.attempt.attemptId));
    const fallbackResume = visibleResume.length ? visibleResume : allDels.filter(d => !d.meta?.hidden).slice(0, 3);
    const hiddenCount = allDels.filter(d => d.meta?.hidden).length;

    leftCol += '<div class="section-bar"><h2>接著做</h2>' +
      (hiddenCount ? '<button type="button" class="btn-ghost" data-act="restore-hidden">復原已隱藏（' + hiddenCount + '）</button>' : '<span class="muted">保留未讀、釘選與上次閱讀位置</span>') +
    '</div><div class="flat-list">';
    if (!fallbackResume.length) {
      leftCol += '<div class="flat-row"><div class="row-main"><small>交件後就能從這裡接著讀。</small></div></div>';
    } else {
      for (const d of fallbackResume.slice(0, 5)) {
        const pos = (d.meta?.position || 0) + 1;
        leftCol += '<div class="flat-row row-wrap">' +
          '<div class="row-main">' +
            '<strong>' + esc(d.task.title) + ' ' +
              (!d.meta?.read ? '<span class="status-tag warm">未讀</span> ' : '') +
              (d.meta?.pinned ? '<span class="status-tag">已釘選</span> ' : '') +
              (d.meta?.adopted ? '<span class="status-tag ok">已採用</span>' : '') +
            '</strong>' +
            '<small>v' + d.versionNum + ' · 第 ' + pos + ' 段 · ' + esc(workerLabel(d.attempt.worker)) + ' · ' + fmtTime(d.attempt.updatedAt) + '</small>' +
          '</div>' +
          '<div class="action-cluster">' +
            '<button type="button" class="btn-secondary" data-act="open-artifact" data-attempt="' + esc(d.attempt.attemptId) + '">繼續閱讀</button>' +
            (d.meta?.id ? '<button type="button" class="btn-ghost" data-act="hide-artifact" data-ver="' + esc(d.meta.id) + '">隱藏</button>' : '') +
          '</div>' +
        '</div>';
      }
    }
    leftCol += '</div>';

    // 4. Right Column: Active & recent tasks + 接下來 (routines & tracks)
    const rootList = ownRootTasks().slice(0, 6);
    let rightCol = '<div class="section-bar mt-0"><h2>進行中與最近工作</h2><button type="button" class="btn-ghost" data-act="go-tab" data-tab="tasks">全部任務 ›</button></div><div class="flat-list">';
    if (!rootList.length) {
      rightCol += '<div class="flat-row"><div class="row-main"><small>尚無任務。在上方寫下需求按「送出交辦」即可開始追蹤。</small></div></div>';
    } else {
      for (const t of rootList) {
        const cur = (t.attempts || []).find(a => a.attemptId === t.currentAttemptId);
        const tagCls = t.status === 'waiting_input' ? 'warm' : t.status === 'blocked' ? 'danger' : t.status === 'done' ? 'ok' : 'neutral';
        rightCol += '<button type="button" class="flat-row" data-act="open-task" data-task="' + esc(t.taskId) + '">' +
          '<div class="row-main"><strong>' + esc(t.title) + '</strong><small>' + esc(workerLabel(cur?.worker)) + ' · ' + fmtTime(t.updatedAt) + '</small></div>' +
          '<span class="status-tag ' + tagCls + '">' + esc(taskStatusLabel(t)) + '</span>' +
        '</button>';
      }
    }
    rightCol += '</div>';

    const tracks = state.summary?.desk?.tracks || [];
    rightCol += '<div class="section-bar"><h2>接下來（排程與追蹤）</h2><button type="button" class="btn-ghost" data-act="go-tab" data-tab="tasks">管理排程 ›</button></div><div class="flat-list">';
    if (!state.routines.length && !tracks.length) {
      rightCol += '<div class="flat-row"><div class="row-main"><small>尚無排程或變更追蹤。</small></div></div>';
    } else {
      for (const r of state.routines.slice(0, 4)) {
        const nextStr = r.next ? fmtTime(r.next) : '未排定';
        rightCol += '<div class="flat-row">' +
          '<div class="row-main"><strong>' + esc(r.name) + '</strong><small>本機 · ' + esc(r.schedule?.timeZone || 'Asia/Taipei') + ' · 下次 ' + esc(nextStr) + '</small></div>' +
          '<span class="status-tag ' + (r.enabled ? 'ok' : 'neutral') + '">' + (r.enabled ? '待命' : '已暫停') + '</span>' +
        '</div>';
      }
      for (const tr of tracks.slice(0, 3)) {
        rightCol += '<div class="flat-row">' +
          '<div class="row-main"><strong>變更追蹤：' + esc(tr.title || tr.refTitle || '正式參考') + '</strong><small>' + (tr.changed ? '偵測到原件或狀態變化' : '追蹤中（零背景額度消耗）') + '</small></div>' +
          '<span class="status-tag ' + (tr.changed ? 'warm' : 'neutral') + '">' + (tr.changed ? '有變動' : '追蹤中') + '</span>' +
        '</div>';
      }
    }
    rightCol += '</div>';

    return heroHtml + spotlight + composerHtml + '<div class="home-columns"><div>' + leftCol + '</div><div>' + rightCol + '</div></div>';
  }

  // ==================== VIEW: TASKS (TAB 2) ====================
  function renderTasks() {
    const phone = isPhone();
    const roots = ownRootTasks().filter(t => {
      if (state.taskFilter === 'attention') return t.status === 'waiting_input' || t.status === 'blocked';
      if (state.taskFilter === 'active') return ['queued', 'dispatched', 'in_progress', 'waiting_input'].includes(t.status);
      if (state.taskFilter === 'done') return t.status === 'done';
      return true;
    });
    const rooms = state.summary?.rooms || [];

    const listPane = '<div>' +
      '<div class="section-bar mt-0"><h1>任務與排程</h1>' +
        (state.summary?.paused?.active
          ? '<button type="button" class="btn-secondary" data-act="resume-all">恢復派工</button>'
          : '<button type="button" class="btn-danger" data-act="pause-all">暫停派工</button>') + '</div>' +
      '<p class="muted my-sm">一件事只有一筆主任務，子步驟與歷史決定集中在同一時間軸。</p>' +
      '<div class="verb-pills mb-md">' +
        [['all', '全部'], ['attention', '待處理'], ['active', '進行中'], ['done', '已完成']].map(([k, l]) =>
          '<button type="button" class="pill-btn" data-act="task-filter" data-val="' + k + '" aria-pressed="' + (state.taskFilter === k) + '">' + l + '</button>'
        ).join('') +
      '</div>' +
      '<div class="flat-list">' +
        (roots.length ? roots.map(t => {
          const cur = (t.attempts || []).find(a => a.attemptId === t.currentAttemptId);
          const sel = state.mobileDetail !== 'room' && state.selectedTaskId === t.taskId;
          return '<button type="button" class="flat-row" data-act="select-task" data-task="' + esc(t.taskId) + '" aria-current="' + sel + '">' +
            '<div class="row-main"><strong>' + esc(t.title) + '</strong><small>' + esc(workerLabel(cur?.worker)) + ' · ' + esc(taskStatusLabel(t)) + ' · ' + fmtTime(t.updatedAt) + '</small></div>' +
            '<span class="status-tag">' + (phone ? '詳情 ›' : sel ? '檢視中' : '查看') + '</span>' +
          '</button>';
        }).join('') : '<div class="flat-row"><div class="row-main"><small>此篩選下尚無任務。</small></div></div>') +
      '</div>' +
      '<div class="section-bar"><h2>專案共同討論</h2><button type="button" class="btn-ghost" data-act="open-sheet" data-sheet="new-room">＋ 發起</button></div>' +
      '<div class="flat-list">' +
        (rooms.length ? rooms.map(r =>
          '<button type="button" class="flat-row" data-act="select-room" data-room="' + esc(r.id) + '" aria-current="' + (state.mobileDetail === 'room' && state.selectedRoomId === r.id) + '">' +
            '<div class="row-main"><strong>' + esc(r.project) + ' · ' + esc(r.topic.slice(0, 40)) + '</strong><small>主持：' + esc(workerLabel(r.host?.workerId)) + ' · 第 ' + r.round + ' 輪' + (r.objections?.length ? ' · 未處理異議 ' + r.objections.length : '') + '</small></div>' +
            '<span class="status-tag ' + (r.closed ? 'neutral' : r.objections?.length ? 'warm' : 'ok') + '">' + (r.closed ? '已結束' : r.result ? '已整合' : '進行中') + '</span>' +
          '</button>'
        ).join('') : '<div class="flat-row"><div class="row-main"><small>尚未發起專案共同討論。</small></div></div>') +
      '</div>' +
      '<div class="section-bar"><h2>例行排程</h2><button type="button" class="btn-ghost" data-act="open-sheet" data-sheet="new-routine">＋ 新增排程</button></div>' +
      '<div class="flat-list">' +
        (state.routines.length ? state.routines.map(r =>
          '<div class="flat-row row-wrap">' +
            '<div class="row-main"><strong>' + esc(r.name) + '</strong><small>' + esc(r.scheduleLabel || '') + ' · ' + esc(workerLabel(r.requestedTarget)) + ' · 下次 ' + (r.next ? fmtTime(r.next) : '—') + '</small></div>' +
            '<div class="action-cluster">' +
              '<button type="button" class="btn-secondary" data-act="routine-toggle" data-id="' + esc(r.routineId) + '" data-next="' + (!r.enabled ? '1' : '0') + '">' + (r.enabled ? '暫停' : '啟用') + '</button>' +
              '<button type="button" class="btn-ghost" data-act="routine-skip" data-id="' + esc(r.routineId) + '">略過一次</button>' +
              '<button type="button" class="btn-ghost" data-act="routine-run" data-id="' + esc(r.routineId) + '">手動執行</button>' +
              '<button type="button" class="btn-danger" data-act="routine-del" data-id="' + esc(r.routineId) + '">刪除</button>' +
            '</div>' +
          '</div>'
        ).join('') : '<div class="flat-row"><div class="row-main"><small>尚未設定本機排程。</small></div></div>') +
      '</div>' +
    '</div>';

    // Detail pane: either Room or Task
    let detailPane = '';
    if (state.mobileDetail === 'room' && state.selectedRoomId) {
      const room = rooms.find(r => r.id === state.selectedRoomId);
      if (room) {
        const unresolvedIds = new Set(room.objections || []);
        detailPane = '<div class="artifact-workspace">' +
          (phone ? '<button type="button" class="btn-ghost mb-sm" data-act="close-detail">' + ICONS.back + '返回清單</button>' : '') +
          '<div class="decision-head"><span class="status-tag">專案共同討論 · ' + esc(room.project) + '</span><span class="muted">第 ' + room.round + ' / 2 輪 · 預算上限 ' + room.budget + ' 次</span></div>' +
          '<h2 class="mt-sm">' + esc(room.topic) + '</h2>' +
          '<div class="decision-facts">' +
            '<div><strong>主持：</strong>' + esc(workerLabel(room.host?.workerId)) + '</div>' +
            '<div><strong>發言人：</strong>' + (room.speakers?.length ? room.speakers.map(s => esc(workerLabel(s.workerId))).join('、') : '無（僅朋友審稿）') + '</div>' +
            '<div><strong>受邀朋友：</strong>' + (room.guests?.length ? room.guests.length + ' 位' : '無') + '</div>' +
          '</div>' +
          (!room.closed && !room.result
            ? '<div class="action-cluster mb-md">' +
                (room.speakers?.length && room.round < 2 ? '<button type="button" class="btn-secondary" data-act="room-round" data-id="' + esc(room.id) + '" data-rev="' + room.revision + '">請全員獨立發言</button>' : '') +
                '<button type="button" class="btn-primary" data-act="room-integrate" data-id="' + esc(room.id) + '" data-rev="' + room.revision + '"' + (unresolvedIds.size ? ' disabled' : '') + '>交給主持整合</button>' +
                '<button type="button" class="btn-danger" data-act="room-close" data-id="' + esc(room.id) + '" data-rev="' + room.revision + '">結束討論</button>' +
              '</div>'
            : '') +
          '<h3>發言與審稿意見</h3>' +
          '<div class="flat-list">' +
            (room.responses?.length ? room.responses.map(resp => {
              const isObj = unresolvedIds.has(resp.id);
              const rd = state.roomDecisionDrafts[resp.id] || { reason: '' };
              return '<div class="flat-row row-col">' +
                '<div class="decision-head"><strong>' + esc(resp.workerId ? workerLabel(resp.workerId) : ('朋友 ' + resp.memberId)) + '</strong><span class="status-tag ' + (resp.vote === 'object' ? 'warm' : resp.vote === 'agree' ? 'ok' : 'neutral') + '">' + (resp.vote === 'agree' ? '同意' : resp.vote === 'object' ? '異議' : resp.status || '等待中') + '</span></div>' +
                '<p class="reading">' + esc(resp.comment || '尚未送回意見') + '</p>' +
                (isObj
                  ? '<div class="mt-sm"><input type="text" class="text-input room-dec-input" data-resp="' + esc(resp.id) + '" value="' + esc(rd.reason) + '" placeholder="請寫明採納或不採納這項異議的理由…">' +
                    '<div class="action-cluster mt-sm">' +
                      '<button type="button" class="btn-primary" data-act="room-resolve" data-id="' + esc(room.id) + '" data-rev="' + room.revision + '" data-resp="' + esc(resp.id) + '" data-dec="accept">採納異議</button>' +
                      '<button type="button" class="btn-secondary" data-act="room-resolve" data-id="' + esc(room.id) + '" data-rev="' + room.revision + '" data-resp="' + esc(resp.id) + '" data-dec="reject">不採納並留紀錄</button>' +
                    '</div></div>'
                  : '') +
              '</div>';
            }).join('') : '<div class="flat-row"><small class="muted">尚無發言回覆。</small></div>') +
          '</div>' +
        '</div>';
      }
    }

    if (!detailPane) {
      const task = ownRootTasks().find(t => t.taskId === state.selectedTaskId) || roots[0] || null;
      if (!task) {
        detailPane = '<div class="artifact-workspace"><h2>尚無選取的主任務</h2><p class="muted mt-sm">從首頁交辦新工作，或從左側清單點選一筆任務查看完整時間軸。</p></div>';
      } else {
        const cur = (task.attempts || []).find(a => a.attemptId === task.currentAttemptId);
        const sIdx = stageIndexOf(task);
        const stages = ['1. 排隊中', '2. 已接單', '3. 執行中', '4. 等你回覆', '5. 已交件'];
        const doneVer = (task.attempts || []).filter(a => a.status === 'done' && a.summary?.trim());
        const isActive = ['queued', 'dispatched', 'in_progress', 'waiting_input'].includes(task.status);
        const needsStopConfirm = cur && (cur.stopState === 'stop_requested' || cur.stopState === 'stop_unknown');
        const scd = state.stopConfirmDrafts[task.taskId] || { confirmed: false, uncertain: true, shareable: false };

        detailPane = '<div class="artifact-workspace">' +
          (phone ? '<button type="button" class="btn-ghost mb-sm" data-act="close-detail">' + ICONS.back + '返回任務清單</button>' : '') +
          '<div class="decision-head">' +
            '<span class="status-tag">任務討論 · 原對話未連接（不假裝已回傳原對話）</span>' +
            '<span class="muted tabular">' + esc(task.taskId) + '</span>' +
          '</div>' +
          '<h2 class="mt-sm">' + esc(task.title) + '</h2>' +
          '<div class="lifecycle-track" role="list">' +
            stages.map((lbl, i) => {
              let c = 'step-pill';
              if (i === sIdx) c += (task.status === 'waiting_input' ? ' blocked' : ' active');
              else if (i < sIdx) c += ' done';
              return '<span role="listitem" class="' + c + '">' + lbl + '</span>';
            }).join('') +
            (needsStopConfirm ? '<span class="step-pill blocked">停止確認中</span>' : '') +
            (task.status === 'blocked' ? '<span class="step-pill blocked">受阻</span>' : '') +
          '</div>' +
          '<div class="decision-facts">' +
            '<div><strong>負責助理：</strong>' + esc(workerLabel(cur?.worker)) + '（第 ' + (task.attempts?.length || 1) + ' 輪 · 連線 ' + esc(cur?.bindingId ? cur.bindingId.slice(0, 8) : '未綁定') + '）</div>' +
            '<div><strong>專案與分享邊界：</strong>' + esc(task.project || '未指定專案（預設不讀專案記憶）') + ' · ' + (task.allowSharing === false ? '僅限此自有助理，禁止轉交' : '依工作區授權') + '</div>' +
            '<div><strong>最近更新：</strong>' + fmtTime(task.updatedAt) + '</div>' +
          '</div>' +
          '<div class="action-cluster mb-md">' +
            (doneVer.length ? '<button type="button" class="btn-primary" data-act="open-artifact" data-attempt="' + esc(doneVer[doneVer.length - 1].attemptId) + '">前往成果查看交件（' + doneVer.length + ' 版）</button>' : '') +
            '<button type="button" class="btn-secondary" data-act="copy-text" data-val="' + esc(task.prompt) + '">複製委託內容</button>' +
            (isActive && cur?.stopState === 'none' ? '<button type="button" class="btn-danger" data-act="stop-request" data-task="' + esc(task.taskId) + '" data-attempt="' + esc(cur.attemptId) + '">請求停止</button>' : '') +
          '</div>' +
          (needsStopConfirm
            ? '<div class="alert-banner danger row-col">' +
                '<strong>確認停止（預設不假設安全，請核對後勾選）</strong>' +
                '<label class="check-inline"><input type="checkbox" class="stop-chk" data-task="' + esc(task.taskId) + '" data-field="confirmed" ' + (scd.confirmed ? 'checked' : '') + '> <span>已確認原執行端停止</span></label>' +
                '<label class="check-inline"><input type="checkbox" class="stop-chk" data-task="' + esc(task.taskId) + '" data-field="uncertain" ' + (scd.uncertain ? 'checked' : '') + '> <span>可能有未確認的外部動作（勾選時禁止不安全重做或換手）</span></label>' +
                '<label class="check-inline"><input type="checkbox" class="stop-chk" data-task="' + esc(task.taskId) + '" data-field="shareable" ' + (scd.shareable ? 'checked' : '') + '> <span>目前進度可安全分享給接手者</span></label>' +
                '<div class="action-cluster mt-sm"><button type="button" class="btn-primary" data-act="stop-confirm" data-task="' + esc(task.taskId) + '" data-attempt="' + esc(cur.attemptId) + '">記錄停止確認結果</button></div>' +
              '</div>'
            : '') +
          '<h3>原始委託與任務討論</h3>' +
          '<div class="decision-facts"><p class="reading">' + esc(task.prompt) + '</p></div>' +
          '<ul class="timeline-list">' +
            (task.answeredQuestions || []).map(aq =>
              '<li><span class="timeline-time">' + fmtTime(aq.answeredAt) + '</span><strong>追問：</strong>' + esc(aq.question) + '<br><strong>你的決定：</strong>' + esc(aq.answer) + '</li>'
            ).join('') +
            (task.attempts || []).map((a, idx) =>
              '<li><span class="timeline-time">' + fmtTime(a.updatedAt) + '</span><strong>第 ' + (idx + 1) + ' 輪（' + esc(workerLabel(a.worker)) + ' · ' + esc(a.status) + '）：</strong>' + esc(a.summary || a.error || '進行中') + '</li>'
            ).join('') +
          '</ul>' +
        '</div>';
      }
    }

    if (phone) return (state.mobileDetail === 'task' || state.mobileDetail === 'room') ? detailPane : listPane;
    return '<div class="split-columns">' + listPane + detailPane + '</div>';
  }

  // ==================== VIEW: ARTIFACTS / RESULTS (TAB 3) ====================
  function renderArtifacts() {
    const phone = isPhone();
    const dels = allDeliveries();
    const sel = dels.find(d => d.attempt.attemptId === state.selectedAttemptId) || dels[0] || null;

    const listPane = '<div>' +
      '<div class="section-bar mt-0"><h1>成果庫</h1><button type="button" class="btn-ghost" data-act="open-sheet" data-sheet="desk">正式參考與影響 ›</button></div>' +
      '<p class="muted my-sm">依交件時間排列。只有經你明確採用的段落才能列為正式參考。</p>' +
      '<div class="flat-list">' +
        (dels.length ? dels.map(d => {
          const active = sel && sel.attempt.attemptId === d.attempt.attemptId;
          return '<button type="button" class="flat-row" data-act="select-artifact" data-attempt="' + esc(d.attempt.attemptId) + '" aria-current="' + active + '">' +
            '<div class="row-main">' +
              '<strong>' + esc(d.task.title) + ' <span class="status-tag ' + (d.meta?.adopted ? 'ok' : !d.meta?.read ? 'warm' : 'neutral') + '">v' + d.versionNum + (d.meta?.adopted ? ' · 已採用' : !d.meta?.read ? ' · 未讀' : '') + '</span></strong>' +
              '<small>' + esc(workerLabel(d.attempt.worker)) + ' · ' + fmtTime(d.attempt.updatedAt) + (d.meta?.pinned ? ' · 已釘選' : '') + '</small>' +
            '</div>' +
            '<span class="status-tag">' + (phone ? '開啟 ›' : active ? '檢視中' : '查看') + '</span>' +
          '</button>';
        }).join('') : '<div class="flat-row"><div class="row-main"><small>還沒有文字交件。助理送回成果後會在這裡列出。</small></div></div>') +
      '</div>' +
    '</div>';

    let detailPane = '<div class="artifact-workspace"><h2>尚無可檢視的交件</h2><p class="muted mt-sm">交辦並完成任務後，所有文字交件與版本差異都會集中在這裡。</p></div>';
    if (sel) {
      const lines = sel.attempt.summary.split(/\\r?\\n/);
      const sameTaskVersions = dels.filter(d => d.task.taskId === sel.task.taskId).sort((a, b) => a.versionNum - b.versionNum);
      const segSet = state.selectedSegments[sel.attempt.attemptId] || new Set();
      state.selectedSegments[sel.attempt.attemptId] = segSet;
      const revDraft = state.revisionDrafts[sel.attempt.attemptId] || '';

      let subBody = '';
      if (state.artifactSubView === 'read') {
        subBody = '<div class="mb-md">' +
          lines.map((ln, idx) =>
            '<label class="diff-item">' +
              '<input type="checkbox" class="seg-chk" data-attempt="' + esc(sel.attempt.attemptId) + '" data-idx="' + idx + '" ' + (segSet.has(idx) ? 'checked' : '') + '>' +
              '<div class="flex-grow-0"><span class="muted tabular">第 ' + (idx + 1) + ' 段' + (sel.meta?.adopted?.includes(idx) ? ' · 已採用' : '') + '</span><div class="reading">' + esc(ln) + '</div></div>' +
              (sel.meta?.id ? '<button type="button" class="btn-ghost" data-act="mark-read-pos" data-ver="' + esc(sel.meta.id) + '" data-pos="' + idx + '">記住位置</button>' : '') +
            '</label>'
          ).join('') +
        '</div>' +
        '<div class="action-cluster mb-md">' +
          (sel.meta?.id ? '<button type="button" class="btn-primary" data-act="adopt-lines" data-attempt="' + esc(sel.attempt.attemptId) + '">採用勾選段落</button>' : '') +
          (sel.meta?.id ? '<button type="button" class="btn-secondary" data-act="pin-artifact" data-ver="' + esc(sel.meta.id) + '" data-next="' + (!sel.meta.pinned ? '1' : '0') + '">' + (sel.meta.pinned ? '取消釘選' : '釘選') + '</button>' : '') +
          '<button type="button" class="btn-secondary" data-act="copy-text" data-val="' + esc(sel.attempt.summary) + '">複製全文</button>' +
          '<button type="button" class="btn-ghost" data-act="open-task" data-task="' + esc(sel.task.taskId) + '">回到任務討論</button>' +
        '</div>' +
        '<div class="decision-facts">' +
          '<strong>針對此版本（v' + sel.versionNum + '）要求修訂（保留原件並產生新版）</strong>' +
          '<div class="search-input-bar mt-sm">' +
            '<input type="text" class="text-input rev-input flex-grow-sm" data-attempt="' + esc(sel.attempt.attemptId) + '" value="' + esc(revDraft) + '" placeholder="例如：加台幣參考換算，保留原幣…">' +
            '<button type="button" class="btn-primary" data-act="submit-revise" data-attempt="' + esc(sel.attempt.attemptId) + '">送出修訂要求</button>' +
          '</div>' +
          '<div class="action-cluster mt-md">' +
            '<span class="muted">接續方式：</span>' +
            '<button type="button" class="btn-secondary" data-act="artifact-branch" data-attempt="' + esc(sel.attempt.attemptId) + '">另開新工作（引用此版）</button>' +
            '<button type="button" class="btn-secondary" data-act="artifact-copy" data-attempt="' + esc(sel.attempt.attemptId) + '">複製設定（不帶原文）</button>' +
          '</div>' +
        '</div>';
      } else if (state.artifactSubView === 'diff') {
        if (sameTaskVersions.length < 2) {
          subBody = '<div class="decision-facts">此任務目前只有 1 個交件版本。送出修訂並收到新版後，可在這裡逐段比對差異。</div>';
        } else {
          const index = sameTaskVersions.indexOf(sel);
          const prev = sameTaskVersions[index > 0 ? index - 1 : 1];
          const prevLines = prev.attempt.summary.split(/\\r?\\n/);
          const maxL = Math.max(prevLines.length, lines.length);
          subBody = '<p class="muted mb-sm">對照 v' + (prev.versionNum) + ' 與 v' + sel.versionNum + '（依換行逐段比對，原件保留不覆蓋）：</p>';
          for (let i = 0; i < maxL; i++) {
            const a = prevLines[i] ?? '';
            const b = lines[i] ?? '';
            const same = a === b;
            subBody += '<div class="diff-item row-col-start">' +
              '<span class="muted tabular">第 ' + (i + 1) + ' 段 ' + (same ? '· 無變動' : '· 有修訂') + '</span>' +
              (same ? '<div class="reading">' + esc(b) + '</div>'
                : (a ? '<div class="diff-del">' + esc(a) + '</div>' : '') + (b ? '<div class="diff-add">' + esc(b) + '</div>' : '')) +
            '</div>';
          }
        }
      } else {
        subBody = '<div class="decision-facts">' +
          '<div><strong>1. 列為正式參考（僅納入已採用段落）</strong></div>' +
          '<p class="muted my-sm">原件變更、過期或連線失效時，系統會自動停止引用並標示受影響的工作與計畫。</p>' +
          (sel.meta?.adopted
            ? '<div class="search-input-bar">' +
                '<input type="text" id="ref-project-input" class="text-input max-220" value="' + esc(sel.task.project || '') + '" placeholder="適用專案名稱（必填）">' +
                '<button type="button" class="btn-primary" data-act="promote-ref" data-attempt="' + esc(sel.attempt.attemptId) + '">確認列為正式參考</button>' +
              '</div>'
            : '<p class="muted">請先在「閱讀與選段採用」勾選段落並按「採用勾選段落」，才能升格為正式參考。</p>') +
        '</div>' +
        '<div class="decision-facts">' +
          '<div><strong>2. 邀請共同審稿（選段分享，預設排除原始委託與未選段落）</strong></div>' +
          '<p class="muted my-sm">將以目前勾選的 ' + segSet.size + ' 個段落建立專案審稿討論室，進入發起頁會先顯示收件者可見範圍預覽。</p>' +
          '<button type="button" class="btn-secondary" data-act="start-review-from-artifact" data-attempt="' + esc(sel.attempt.attemptId) + '">' + ICONS.share + '以目前勾選段落發起共同審稿</button>' +
        '</div>';
      }

      detailPane = '<div class="artifact-workspace">' +
        (phone ? '<button type="button" class="btn-ghost mb-sm" data-act="close-detail">' + ICONS.back + '返回成果庫</button>' : '') +
        '<div class="decision-head">' +
          '<div class="action-cluster">' +
            '<span class="status-tag">v' + sel.versionNum + (sel.isCurrent ? ' · 最新交件' : ' · 先前交件') + '</span>' +
            (sel.meta?.adopted ? '<span class="status-tag ok">已採用（' + sel.meta.adopted.length + ' 段）</span>' : '<span class="status-tag warm">助理回報 · 待核對</span>') +
          '</div>' +
          '<span class="muted">' + esc(workerLabel(sel.attempt.worker)) + ' · ' + fmtTime(sel.attempt.updatedAt) + '</span>' +
        '</div>' +
        '<h2 class="mt-sm">' + esc(sel.task.title) + '</h2>' +
        '<div class="verb-pills my-md">' +
          '<button type="button" class="pill-btn" data-act="artifact-sub" data-val="read" aria-pressed="' + (state.artifactSubView === 'read') + '">閱讀與選段採用</button>' +
          '<button type="button" class="pill-btn" data-act="artifact-sub" data-val="diff" aria-pressed="' + (state.artifactSubView === 'diff') + '">版本差異（' + sameTaskVersions.length + '）</button>' +
          '<button type="button" class="pill-btn" data-act="artifact-sub" data-val="share" aria-pressed="' + (state.artifactSubView === 'share') + '">正式參考與共同審稿</button>' +
        '</div>' +
        subBody +
      '</div>';
    }

    if (phone) return state.mobileDetail === 'artifact' ? detailPane : listPane;
    return '<div class="split-columns">' + listPane + detailPane + '</div>';
  }

  // ==================== VIEW: MY MUSE (TAB 4) ====================
  function renderMyMuse() {
    const pid = primaryId();
    const pName = workerLabel(pid);
    const pBind = activeBinding(pid);
    const pReady = isReadyBinding(pBind);
    const pLive = isLiveBinding(pBind);
    const others = ownWorkers().filter(w => w.id !== pid);
    const lents = lentWorkers();
    const helpers = state.summary?.teamHelperIds || [];

    return '<div class="section-bar mt-0">' +
      '<div><h1>我的 Muse 與協作權限</h1><p class="muted">產品、主助理角色、來源帳號身分與本機稱呼各自獨立。新助手預設僅供指定。</p></div>' +
      '<div class="action-cluster">' +
        '<button type="button" class="btn-secondary" data-act="open-sheet" data-sheet="desk">工作資料與備份</button>' +
        '<button type="button" class="btn-primary" data-act="open-sheet" data-sheet="add-muse">' + esc(LABELS.addMuse) + '</button>' +
      '</div>' +
    '</div>' +
    '<div class="artifact-workspace my-lg">' +
      '<div class="inline-row">' +
        portrait(pid, true) +
        '<div class="flex-grow-sm">' +
          '<div class="action-cluster">' +
            '<strong class="txt-lg">' + esc(pName) + '</strong>' +
            '<span class="status-tag">工作區主助理</span>' +
            '<span class="status-tag ' + (pLive ? 'ok' : pReady ? 'warm' : 'neutral') + '">' + (pLive ? '已連接 · 在線就緒' : pReady ? '已連接 · 等待查收' : '尚未連接') + '</span>' +
          '</div>' +
          '<p class="muted mt-xs">配對代次：' + esc(pBind?.generation || '—') + ' · 最近訊號：' + fmtTime(pBind?.lastSignalAt || pBind?.lastPollAt) + '</p>' +
        '</div>' +
        '<div class="action-cluster">' +
          '<button type="button" class="btn-secondary" data-act="pair-worker" data-worker="' + esc(pid) + '">' + (pReady ? '重新配對' : esc(LABELS.getPair)) + '</button>' +
          (pReady ? '<button type="button" class="btn-secondary" data-act="toggle-team" data-next="' + (!pBind.teamEnabled ? '1' : '0') + '">' + (pBind.teamEnabled ? '停用智慧分工' : esc(LABELS.enableTeam)) + '</button>' : '') +
          (pReady && pBind.teamEnabled ? '<button type="button" class="btn-ghost" data-act="show-team-instr">顯示' + esc(LABELS.teamInstr) + '</button>' : '') +
        '</div>' +
      '</div>' +
      profileDetails(pid) +
      (state.teamInstruction
        ? '<div class="decision-facts mt-md"><strong>主助理' + esc(LABELS.teamInstr) + '（貼給主助理並等它回報' + esc(LABELS.roster) + '）：</strong><textarea class="composer-textarea mt-sm" readonly rows="4">' + esc(state.teamInstruction) + '</textarea><div class="action-cluster mt-sm"><button type="button" class="btn-secondary" data-act="copy-text" data-val="' + esc(state.teamInstruction) + '">複製協作指令</button></div></div>'
        : '') +
      '<div class="capability-grid">' +
        '<div class="cap-cell"><small class="muted">配對與背景回應</small><div><strong>' + (pReady ? '已驗證可用' : '待配對') + '</strong></div></div>' +
        '<div class="cap-cell"><small class="muted">原對話自動送達</small><div><strong class="txt-amber">待驗證</strong>（預設用任務討論）</div></div>' +
        '<div class="cap-cell"><small class="muted">自動分工' + esc(LABELS.roster) + '</small><div><strong>' + helpers.length + ' 位可自動分派</strong></div></div>' +
        '<div class="cap-cell"><small class="muted">原生額度與記憶回寫</small><div><strong>未知／未開放</strong>（不猜值）</div></div>' +
      '</div>' +
    '</div>' +
    '<h2>其他自有與借用助手</h2>' +
    '<div class="flat-list">' +
      (others.length ? others.map(w => {
        const b = activeBinding(w.id);
        const rdy = isReadyBinding(b);
        const live = isLiveBinding(b);
        return '<div class="flat-row row-wrap">' +
          '<div class="inline-row-sm">' +
            portrait(w.id, false) +
            '<div class="row-main">' +
              profileDetails(w.id) +
              '<strong>' + esc(workerLabel(w.id)) + ' <span class="status-tag ' + (live ? 'ok' : rdy ? 'warm' : 'neutral') + '">' + (live ? '在線' : rdy ? '等待查收' : '未配對') + '</span> ' +
                (b?.automatic ? '<span class="status-tag">已開放自動分工</span>' : '<span class="status-tag neutral">僅供指定</span>') +
              '</strong>' +
              '<small>' + esc(w.specialty ? '專長：' + w.specialty + ' · ' : '') + '每日上限 ' + esc(w.selfBudget?.dailyTaskCap || 40) + ' 次</small>' +
            '</div>' +
          '</div>' +
          '<div class="action-cluster">' +
            (rdy ? '<button type="button" class="btn-secondary" data-act="pin-and-home" data-worker="' + esc(w.id) + '">' + esc(LABELS.trialTask) + '</button>' : '') +
            (rdy ? '<button type="button" class="btn-secondary" data-act="toggle-auto" data-worker="' + esc(w.id) + '" data-bid="' + esc(b.bindingId) + '" data-next="' + (!b.automatic ? '1' : '0') + '">' + (b.automatic ? '退出自動分工' : '允許自動分工') + '</button>' : '') +
            (rdy ? '<button type="button" class="btn-ghost" data-act="set-primary" data-worker="' + esc(w.id) + '" data-bid="' + esc(b.bindingId) + '">設為主助理</button>' : '') +
            '<button type="button" class="btn-ghost" data-act="pair-worker" data-worker="' + esc(w.id) + '">' + (rdy ? '重配' : '連接') + '</button>' +
            (b ? '<button type="button" class="btn-danger" data-act="revoke-binding" data-bid="' + esc(b.bindingId) + '">撤銷</button>' : '') +
          '</div>' +
        '</div>';
      }).join('') : '<div class="flat-row"><div class="row-main"><small>目前沒有其他自有 Muse。點右上角「' + esc(LABELS.addMuse) + '」即可新增第二位自有助手。</small></div></div>') +
      lents.map(w =>
        '<div class="flat-row row-wrap">' +
          '<div class="inline-row-sm">' +
            portrait(w.id, false) +
            '<div class="row-main"><strong>' + esc(workerLabel(w.id)) + ' <span class="status-tag neutral">朋友借用 · 正式接單關閉</span></strong><small>待驗證原生雙向記憶隔離後才開放</small></div>' +
          '</div>' +
        '</div>'
      ).join('') +
    '</div>' +
    '<div class="section-bar"><h2>朋友邀請與成員（/app）</h2><button type="button" class="btn-secondary" data-act="create-invite">產生朋友邀請碼</button></div>' +
    '<div class="flat-list">' +
      ((state.membersData?.invites || []).filter(i => i.usable).slice(0, 5).map(inv =>
        '<div class="flat-row row-wrap">' +
          '<div class="row-main"><strong>邀請：' + esc(inv.label || '朋友邀請') + '</strong><small>有效至 ' + fmtTime(inv.expiresAt) + ' · 入口 ' + esc(state.membersData?.memberPortalUrl || '/app') + '</small></div>' +
          '<button type="button" class="btn-danger" data-act="revoke-invite" data-id="' + esc(inv.inviteId) + '">撤銷邀請</button>' +
        '</div>'
      ).join('') || '<div class="flat-row"><div class="row-main"><small>尚無使用中的朋友邀請碼。朋友擁有獨立空間，讀不到你的私人任務與記憶。</small></div></div>') +
    '</div>';
  }

  // ==================== SHEETS (NOTIF / DESK / ADD-MUSE / PAIR / NEW-ROOM / NEW-ROUTINE) ====================
  function renderSheet() {
    if (!state.sheet) return null;

    if (state.sheet === 'notif') {
      const notices = state.library?.notices || [];
      const levelMeta = ['必須處理', '等你決定', '成果送達', '一般動態'];
      const levelCls = ['danger', 'warm', 'ok', 'neutral'];
      return '<div class="artifact-workspace">' +
        '<div class="section-bar mt-0"><h2>分級通知中心</h2><button type="button" class="btn-ghost" data-act="close-sheet">關閉</button></div>' +
        '<p class="muted mb-md">僅工作區內通知（無裝置推播）。依必須處理、等你決定、成果送達、一般動態排序。</p>' +
        '<div class="flat-list">' +
          (notices.length ? notices.map(n =>
            '<div class="flat-row row-wrap">' +
              '<div class="row-main"><strong><span class="status-tag ' + (levelCls[n.level] || 'neutral') + '">' + (levelMeta[n.level] || '通知') + '</span> ' + esc(n.label) + '</strong><small>' + fmtTime(n.time) + '</small></div>' +
              '<div class="action-cluster">' +
                (n.version ? '<button type="button" class="btn-secondary" data-act="open-notice-ver" data-ver="' + esc(n.version) + '" data-nid="' + esc(n.id) + '">前往查看</button>'
                  : n.taskId ? '<button type="button" class="btn-secondary" data-act="open-notice-task" data-task="' + esc(n.taskId) + '" data-nid="' + esc(n.id) + '">前往處理</button>' : '') +
                '<button type="button" class="btn-ghost" data-act="dismiss-notice" data-nid="' + esc(n.id) + '">已知悉</button>' +
              '</div>' +
            '</div>'
          ).join('') : '<div class="flat-row"><small class="muted">目前沒有未處理的通知。</small></div>') +
        '</div>' +
      '</div>';
    }

    if (state.sheet === 'add-muse') {
      return '<div class="artifact-workspace">' +
        '<div class="section-bar mt-0"><h2>' + esc(LABELS.addMuse) + '</h2><button type="button" class="btn-ghost" data-act="close-sheet">關閉</button></div>' +
        '<p class="muted mb-md">新增的自有助手預設僅供點名指定，不會自動分派或借給朋友。</p>' +
        '<div class="field-grid">' +
          '<label class="field-label">助理稱呼（必填，不可重複）<input type="text" id="new-muse-name" class="text-input" maxlength="40" placeholder="例如：研究助手"></label>' +
          '<label class="field-label">專長描述（選填）<input type="text" id="new-muse-spec" class="text-input" maxlength="120" placeholder="例如：報價核對、文件整理"></label>' +
          '<label class="field-label">門鈴信箱（選填，限 @muse.ai）<input type="text" id="new-muse-mail" class="text-input" placeholder="留白即可"></label>' +
        '</div>' +
        '<div class="action-cluster mt-md">' +
          '<button type="button" class="btn-primary" data-act="submit-add-muse">' + esc(LABELS.getPair) + '</button>' +
        '</div>' +
      '</div>';
    }

    if (state.sheet === 'pair-wizard' && state.activePair) {
      const p = state.activePair;
      const b = bindings().find(x => x.bindingId === p.bindingId);
      const rdy = isReadyBinding(b);
      return '<div class="artifact-workspace">' +
        '<div class="section-bar mt-0"><h2>連接 ' + esc(p.workerLabel) + '</h2><button type="button" class="btn-ghost" data-act="close-sheet">關閉</button></div>' +
        '<div class="decision-facts">' +
          '<div><strong>連線狀態：</strong><span class="status-tag ' + (rdy ? 'ok' : 'warm') + '">' + (rdy ? esc(LABELS.connected) + ' · 背景回應通過' : b?.paired ? '已授權，等待背景測試' : '等待貼上指令並點 Connect') + '</span></div>' +
        '</div>' +
        (!rdy && p.setupInstruction
          ? '<label class="field-label">一次性連接指令（貼到私人對話按 Connect）<textarea class="composer-textarea" readonly rows="5">' + esc(p.setupInstruction) + '</textarea></label>' +
            '<div class="action-cluster mt-md"><button type="button" class="btn-primary" data-act="copy-pair-instr">複製指令</button><button type="button" class="btn-secondary" data-act="refresh">檢查連線進度</button></div>'
          : rdy
            ? '<div class="action-cluster mt-md"><button type="button" class="btn-primary" data-act="pin-and-home" data-worker="' + esc(p.workerId) + '">' + esc(LABELS.trialTask) + '</button></div>'
            : '<div class="action-cluster mt-md"><button type="button" class="btn-primary" data-act="renew-pair-instr">重新產生指令</button><button type="button" class="btn-secondary" data-act="refresh">檢查連線進度</button></div>') +
      '</div>';
    }

    if (state.sheet === 'new-routine') {
      const pid = primaryId();
      const target = state.routineDraft.target || pid;
      return '<div class="artifact-workspace">' +
        '<div class="section-bar mt-0"><h2>新增本機排程</h2><button type="button" class="btn-ghost" data-act="close-sheet">關閉</button></div>' +
        '<div class="field-grid">' +
          '<label class="field-label">排程名稱<input type="text" id="rt-name" class="text-input" value="' + esc(state.routineDraft.name) + '" placeholder="例如：每日晨間報價追蹤"></label>' +
          '<label class="field-label">執行指示<textarea id="rt-prompt" class="composer-textarea" rows="2" placeholder="輸入每次要執行的工作…">' + esc(state.routineDraft.prompt) + '</textarea></label>' +
          '<div class="grid-2">' +
            '<label class="field-label">每日時間（HH:MM）<input type="text" id="rt-time" class="text-input" value="' + esc(state.routineDraft.time) + '"></label>' +
            '<label class="field-label">具名時區<input type="text" id="rt-tz" class="text-input" value="' + esc(state.routineDraft.timeZone) + '"></label>' +
          '</div>' +
          '<div><span class="muted">執行助理：</span><div class="action-cluster mt-sm">' +
            ownWorkers().map(w =>
              '<button type="button" class="pill-btn" data-act="rt-target" data-val="' + esc(w.id) + '" aria-pressed="' + (target === w.id) + '">' + esc(workerLabel(w.id)) + '</button>'
            ).join('') +
          '</div></div>' +
        '</div>' +
        '<div class="action-cluster mt-md"><button type="button" class="btn-primary" data-act="submit-routine">建立排程</button></div>' +
      '</div>';
    }

    if (state.sheet === 'new-room') {
      const rd = state.roomDraft;
      const readyOwn = ownWorkers().filter(w => isReadyBinding(activeBinding(w.id)));
      const activeMembers = (state.membersData?.members || []).filter(m => m.role === 'member' && m.status === 'active');
      if (!rd.host && readyOwn.length) rd.host = readyOwn[0].id;
      const delivery = rd.version && allDeliveries().find(d => d.meta?.id === rd.version);
      const parts = delivery ? delivery.attempt.summary.split(/\\r?\\n/) : [];
      const invalid = !!rd.version && (!delivery?.isCurrent || delivery.task.allowSharing === false ||
        delivery.task.requiresPersonalContext || delivery.attempt.progressShareable === false ||
        delivery.attempt.uncertainExternalAction || delivery.attempt.grantId ||
        delivery.attempt.bindingId !== activeBinding(delivery.attempt.worker)?.bindingId);
      const preview = invalid ? '<p role="alert">原件已變更或禁止分享。請回到成果核對。</p>' :
        '<div class="decision-facts" id="room-preview"><strong>收件者會看到</strong>' +
        '<p id="preview-topic">' + esc(rd.topic) + '</p>' +
        (delivery ? '<small>選定成果 v' + delivery.versionNum + '</small>' +
          rd.lines.map(i => '<p>第 ' + (i+1) + ' 段　' + esc(parts[i]) + '</p>').join('') : '') +
        '</div>';
      return '<div class="artifact-workspace">' +
        '<div class="section-bar mt-0"><h2>發起專案討論與共同審稿</h2><button type="button" class="btn-ghost" data-act="close-sheet">關閉</button></div>' +
        '<div class="field-grid">' +
          '<label class="field-label">專案名稱<input type="text" id="rm-project" class="text-input" value="' + esc(rd.project) + '" placeholder="例如：甲案"></label>' +
          '<label class="field-label">討論議題<textarea id="rm-topic" class="composer-textarea" rows="2" placeholder="說明要請助理與朋友核對的重點…">' + esc(rd.topic) + '</textarea></label>' +
          '<div><span class="muted">主持助理（須已連線自有 Muse）：</span><div class="action-cluster mt-sm">' +
            readyOwn.map(w => '<button type="button" class="pill-btn" data-act="rm-host" data-val="' + esc(w.id) + '" aria-pressed="' + (rd.host === w.id) + '">' + esc(workerLabel(w.id)) + '</button>').join('') +
          '</div></div>' +
          '<div><span class="muted">發言人（可多選，不可與主持重複）：</span><div class="action-cluster mt-sm">' +
            readyOwn.filter(w => w.id !== rd.host).map(w =>
              '<button type="button" class="pill-btn" data-act="rm-speaker" data-val="' + esc(w.id) + '" aria-pressed="' + rd.speakers.includes(w.id) + '">' + esc(workerLabel(w.id)) + '</button>'
            ).join('') +
          '</div></div>' +
          (rd.version && activeMembers.length
            ? '<div><span class="muted">受邀審稿朋友（僅見選定段落）：</span><div class="action-cluster mt-sm">' +
                activeMembers.map(m => '<button type="button" class="pill-btn" data-act="rm-guest" data-val="' + esc(m.memberId) + '" aria-pressed="' + rd.guests.includes(m.memberId) + '">' + esc(m.displayName || m.memberId) + '</button>').join('') +
              '</div></div>'
            : '') +
          '<div><span class="muted">執行預算模式：</span><div class="action-cluster mt-sm">' +
            [[2, '節省（2 次）'], [5, '平衡（5 次）'], [11, '深入（11 次）']].map(([b, l]) =>
              '<button type="button" class="pill-btn" data-act="rm-budget" data-val="' + b + '" aria-pressed="' + (rd.budget === b) + '">' + l + '</button>'
            ).join('') +
          '</div></div>' +
          preview +
          '<label class="check-inline"><input type="checkbox" id="rm-confirm" ' + (invalid ? 'disabled ' : '') +  + (rd.confirmShare ? 'checked' : '') + '> <span>已核對分享預覽，確認只送出議題與選定段落</span></label>' +
        '</div>' +
        '<div class="action-cluster mt-md"><button type="button" class="btn-primary" data-act="submit-room"' + (invalid ? ' disabled' : '') + '>建立討論室</button></div>' +
      '</div>';
    }

    if (state.sheet === 'desk') {
      const desk = state.summary?.desk || { mode: 'normal', rules: [], references: [], plans: [], tracks: [], forgotten: [], pending: [] };
      const df = state.deskForm;
      const readyOwn = ownWorkers().filter(w => isReadyBinding(activeBinding(w.id)));
      if (!df.ruleWorker && readyOwn.length) df.ruleWorker = readyOwn[0].id;
      const modes = [['normal', '一般模式'], ['read', '只讀（不新增）'], ['project', '專案限定'], ['fresh', '全新開始（停用記憶）']];

      return '<div class="artifact-workspace">' +
        '<div class="section-bar mt-0"><h2>個人化、記憶模式與工作資料</h2><button type="button" class="btn-ghost" data-act="close-sheet">關閉</button></div>' +
        '<p class="muted mb-md">偏好優先順序：本次 ＞ 專案 ＞ 助理 ＞ 個人 ＞ 開源中性預設。僅控制 OmniMuse 工作區，不動原生記憶。</p>' +

        '<h3>1. 記憶與隱私模式</h3>' +
        '<div class="action-cluster my-sm">' +
          modes.map(([m, l]) => '<button type="button" class="pill-btn" data-act="desk-mode-pick" data-val="' + m + '" aria-pressed="' + (df.mode === m) + '">' + l + '</button>').join('') +
          '<button type="button" class="btn-primary" data-act="desk-save-mode">套用記憶模式</button>' +
        '</div>' +

        '<h3>2. 工作偏好與專案設定（' + (desk.rules?.length || 0) + '）</h3>' +
        '<div class="decision-facts">' +
          '<div class="action-cluster mb-sm">' +
            readyOwn.map(w => '<button type="button" class="pill-btn" data-act="desk-rule-worker" data-val="' + esc(w.id) + '" aria-pressed="' + (df.ruleWorker === w.id) + '">' + esc(workerLabel(w.id)) + '</button>').join('') +
            [['personal', '個人'], ['assistant', '助理'], ['project', '專案']].map(([s, l]) => '<button type="button" class="pill-btn" data-act="desk-rule-scope" data-val="' + s + '" aria-pressed="' + (df.ruleScope === s) + '">' + l + '</button>').join('') +
            ['格式', '語言', '核對方式', '其他'].map(fld => '<button type="button" class="pill-btn" data-act="desk-rule-field" data-val="' + fld + '" aria-pressed="' + (df.ruleField === fld) + '">' + fld + '</button>').join('') +
          '</div>' +
          '<div class="field-grid grid-2">' +
            (df.ruleScope === 'project' ? '<input type="text" id="desk-rule-proj" class="text-input" value="' + esc(df.ruleProject) + '" placeholder="適用專案名稱">' : '') +
            '<input type="text" id="desk-rule-val" class="text-input" value="' + esc(df.ruleValue) + '" placeholder="要記住的做法，例如：先列結論">' +
          '</div>' +
          '<div class="action-cluster mt-sm"><button type="button" class="btn-primary" data-act="desk-add-rule">核對並記住偏好</button></div>' +
        '</div>' +
        '<div class="flat-list">' +
          ((desk.rules || []).map(r =>
            '<div class="flat-row row-wrap">' +
              '<div class="row-main"><strong>[' + esc(r.field) + '] ' + esc(r.value) + '</strong><small>' + esc(workerLabel(r.workerId)) + ' · ' + esc(r.scope) + (r.project ? '（' + esc(r.project) + '）' : '') + (r.issue ? ' · ' + esc(r.issue) : '') + '</small></div>' +
              '<div class="action-cluster">' +
                '<button type="button" class="btn-ghost" data-act="desk-pause-rule" data-id="' + esc(r.id) + '" data-next="' + (!r.paused ? '1' : '0') + '">' + (r.paused ? '恢復' : '暫停') + '</button>' +
                '<button type="button" class="btn-danger" data-act="desk-forget" data-id="' + esc(r.id) + '">忘記</button>' +
              '</div>' +
            '</div>'
          ).join('') || '<div class="flat-row"><small class="muted">尚無工作偏好（乾淨開源預設）。</small></div>') +
        '</div>' +

        '<h3>3. 正式參考與影響範圍（' + (desk.references?.length || 0) + '）</h3>' +
        '<div class="flat-list">' +
          ((desk.references || []).map(ref =>
            '<div class="flat-row row-wrap">' +
              '<div class="row-main"><strong>' + esc(ref.title) + (ref.issue ? ' <span class="status-tag warm">' + esc(ref.issue) + '</span>' : ' <span class="status-tag ok">有效</span>') + '</strong><small>專案：' + esc(ref.project) + ' · ' + esc((ref.value || '').slice(0, 80)) + '</small></div>' +
              '<div class="action-cluster">' +
                '<button type="button" class="btn-secondary" data-act="desk-track-ref" data-id="' + esc(ref.id) + '">追蹤變化</button>' +
                '<button type="button" class="btn-ghost" data-act="desk-pause-ref" data-id="' + esc(ref.id) + '" data-next="' + (!ref.paused ? '1' : '0') + '">' + (ref.paused ? '恢復' : '暫停') + '</button>' +
                '<button type="button" class="btn-danger" data-act="desk-forget" data-id="' + esc(ref.id) + '">忘記</button>' +
              '</div>' +
            '</div>'
          ).join('') || '<div class="flat-row"><small class="muted">尚無正式參考。可到「成果」採用段落後升格。</small></div>') +
        '</div>' +

        '<h3>4. 長期計畫（' + (desk.plans?.length || 0) + '）</h3>' +
        '<div class="decision-facts">' +
          '<div class="field-grid grid-2">' +
            '<input type="text" id="desk-plan-proj" class="text-input" value="' + esc(df.planProject) + '" placeholder="專案名">' +
            '<input type="text" id="desk-plan-title" class="text-input" value="' + esc(df.planTitle) + '" placeholder="計畫標題">' +
          '</div>' +
          '<textarea id="desk-plan-steps" class="composer-textarea mt-sm" rows="2" placeholder="每行一個里程碑步驟…">' + esc(df.planSteps) + '</textarea>' +
          '<div class="action-cluster mt-sm"><button type="button" class="btn-primary" data-act="desk-add-plan">建立長期計畫</button></div>' +
        '</div>' +
        '<div class="flat-list">' +
          ((desk.plans || []).map(pl =>
            '<div class="flat-row row-wrap">' +
              '<div class="row-main"><strong>' + esc(pl.title) + ' <span class="status-tag ' + (pl.sleeping ? 'neutral' : 'ok') + '">' + (pl.sleeping ? '休眠中' : '進行中') + '</span></strong><small>專案：' + esc(pl.project) + ' · 步驟完成 ' + (pl.steps || []).filter(s => s.done).length + ' / ' + (pl.steps || []).length + '</small></div>' +
              '<button type="button" class="btn-secondary" data-act="desk-sleep-plan" data-id="' + esc(pl.id) + '" data-next="' + (!pl.sleeping ? '1' : '0') + '">' + (pl.sleeping ? '喚醒' : '休眠') + '</button>' +
            '</div>'
          ).join('') || '<div class="flat-row"><small class="muted">尚無長期計畫。</small></div>') +
        '</div>' +

        '<h3>5. 瀏覽器端加密備份與換機還原（PBKDF2 + AES-GCM）</h3>' +
        '<div class="decision-facts">' +
          '<p class="muted">密語至少 12 字且不送往主機；匯出排除授權憑證與待執行佇列。匯入僅限空白工作區，預設只讀、計畫休眠。</p>' +
          '<div class="search-input-bar mt-sm">' +
            '<input type="password" id="desk-backup-secret" class="text-input flex-grow-sm" placeholder="設定至少 12 字加密密語">' +
            '<button type="button" class="btn-primary" data-act="desk-export-backup">下載加密備份檔</button>' +
          '</div>' +
          '<div class="search-input-bar mt-md">' +
            '<input type="file" id="desk-restore-file" class="max-240">' +
            '<input type="password" id="desk-restore-secret" class="text-input flex-grow-sm" placeholder="輸入還原密語">' +
            '<button type="button" class="btn-secondary" data-act="desk-import-backup">解密並還原</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    }
    return null;
  }

  // ==================== MAIN SHELL RENDER ====================
  function renderToastOnly() {
    const slot = document.getElementById('toast-slot');
    if (slot) slot.innerHTML = state.toast ? '<div class="toast-live" role="status">' + esc(state.toast) + '</div>' : '';
  }

  function render() {
    applyTheme();
    const root = document.getElementById('omnimuse-root');
    if (!root) return;

    if (state.loading && !state.summary) {
      root.innerHTML = '<div class="onboarding-stage"><p class="muted">正在載入 OmniMuse 工作區…</p></div>';
      return;
    }

    if (state.error && !state.summary) {
      root.innerHTML = '<div class="onboarding-stage"><div class="alert-banner danger"><div class="alert-body"><strong>無法載入工作區</strong><p>' + esc(state.error) + '</p></div><button type="button" class="btn-primary" data-act="refresh">重試</button></div></div>';
      return;
    }

    if (needsOnboarding()) {
      root.innerHTML = state.alerts.map(a => '<div role="alert" class="alert-banner">' +
        esc(a.title) + ' ' + esc(a.detail) + '<button class="btn-ghost" data-act="dismiss-alert" data-id="' +
        esc(a.id) + '">關閉</button></div>').join('') + renderOnboarding();
      return;
    }

    const pid = primaryId();
    const pName = workerLabel(pid);
    const pBind = activeBinding(pid);
    const pReady = isReadyBinding(pBind);
    const attnCount = activeDecisions().length + (state.summary?.attention?.blockers?.length || 0) + (state.summary?.attention?.pendingGrantApprovals?.length || 0);
    const unreadCount = allDeliveries().filter(d => !d.meta?.read).length;
    const noticesCount = (state.library?.notices || []).length;
    const anyOfflineOwn = ownWorkers().some(w => { const b = activeBinding(w.id); return isReadyBinding(b) && !isLiveBinding(b); });

    const navItems = [
      { id: 'home', label: '首頁', icon: ICONS.home, badge: attnCount ? String(attnCount) : '' },
      { id: 'tasks', label: '任務', icon: ICONS.tasks, badge: '' },
      { id: 'artifacts', label: '成果', icon: ICONS.artifacts, badge: unreadCount ? String(unreadCount) : '' },
      { id: 'muse', label: LABELS.myMuse, icon: ICONS.muse, badge: anyOfflineOwn ? '!' : '' }
    ];

    const topbarHtml = '<header class="topbar">' +
      '<div class="topbar-left' + (state.tab === 'home' && !state.sheet ? ' on-home' : '') + '">' +
        '<span class="brand-mini">' + BRAND_MARK + '<span>OmniMuse</span></span>' +
        '<button type="button" class="assistant-chip" data-act="go-tab" data-tab="muse" aria-label="主助理：' + esc(pName) + '">' +
          portrait(pid, false) +
          '<span>' + esc(pName) + ' · ' + (isLiveBinding(pBind) ? '在線' : pReady ? '待查收' : '未連') + '</span>' +
        '</button>' +
      '</div>' +
      '<div class="topbar-right">' +
        '<button type="button" class="icon-btn" data-act="toggle-search" aria-expanded="' + state.searchOpen + '" aria-label="全域搜尋">' + ICONS.search + '<span class="btn-label">搜尋</span></button>' +
        '<button type="button" class="icon-btn" data-act="open-sheet" data-sheet="notif" aria-pressed="' + (state.sheet === 'notif') + '" aria-label="分級通知">' + ICONS.bell + (noticesCount ? '<span class="tabular txt-amber">' + noticesCount + '</span>' : '') + '</button>' +
        '<button type="button" class="icon-btn" data-act="open-sheet" data-sheet="desk" aria-pressed="' + (state.sheet === 'desk') + '" aria-label="工作資料與設定">' + ICONS.sliders + '</button>' +
        '<button type="button" class="icon-btn" data-act="toggle-theme" aria-label="切換深淺色">' + ICONS.theme + '</button>' +
        '<button type="button" class="icon-btn desk-only" data-act="refresh" aria-label="重新整理">' + ICONS.refresh + '</button>' +
      '</div>' +
    '</header>';

    const navHtml = '<nav class="app-nav" aria-label="主要導覽">' +
      navItems.map(item =>
        '<button type="button" class="nav-item" data-act="go-tab" data-tab="' + item.id + '"' + (state.tab === item.id && !state.sheet ? ' aria-current="page"' : '') + '>' +
          item.icon + '<span>' + esc(item.label) + '</span>' +
          (item.badge ? '<span class="nav-pill">' + esc(item.badge) + '</span>' : '') +
        '</button>'
      ).join('') +
    '</nav>';

    const alertsHtml = state.alerts.map(a =>
      '<div class="alert-banner ' + esc(a.kind) + '" role="alert"><div class="alert-body"><strong>' + esc(a.title) + '</strong>' + (a.detail ? '<p>' + esc(a.detail) + '</p>' : '') + '</div><button type="button" class="btn-ghost" data-act="dismiss-alert" data-id="' + esc(a.id) + '">關閉</button></div>'
    ).join('');

    const sheetContent = renderSheet();
    let stageContent = sheetContent;
    if (!stageContent) {
      if (state.tab === 'home') stageContent = renderHome();
      else if (state.tab === 'tasks') stageContent = renderTasks();
      else if (state.tab === 'artifacts') stageContent = renderArtifacts();
      else stageContent = renderMyMuse();
    }

    root.innerHTML = '<div class="app-shell">' +
      topbarHtml +
      navHtml +
      renderSearchPanel() +
      '<div id="toast-slot" class="toast-slot">' + (state.toast ? '<div class="toast-live" role="status">' + esc(state.toast) + '</div>' : '') + '</div>' +
      '<main class="stage-body">' + alertsHtml + stageContent + '</main>' +
    '</div>';
  }

  // ==================== ACTIONS ====================
  async function copyText(str) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(str);
        return true;
      }
    } catch {}
    return false;
  }

  async function startPairingFor(workerId, previousPairing) {
    try {
      const payload = { workerId };
      if (previousPairing !== undefined) payload.previousPairing = previousPairing;
      const res = await api('/native/pair', { method: 'POST', body: payload });
      state.activePair = {
        workerId, workerLabel: workerLabel(workerId), bindingId: res.binding.bindingId,
        setupInstruction: res.setupInstruction, expiresAt: res.expiresAt, doorbellEmail: res.binding.doorbellEmail || ''
      };
      try { sessionStorage.setItem(PAIR_KEY, res.binding.bindingId); } catch {}
      if (needsOnboarding()) state.onboardStep = 2;
      else state.sheet = 'pair-wizard';
      await refreshAll();
    } catch (err) {
      pushAlert('無法產生連接指令', err.message, 'danger');
    }
  }

  async function executeComposer() {
    const info = resolveComposerTarget();
    const draft = getDraft();
    if (state.composer.verb === 'search') {
      state.searchOpen = true;
      state.searchQuery = draft.text.trim();
      render();
      const inp = document.getElementById('global-search-input');
      if (inp) inp.focus();
      return;
    }
    if (state.composer.verb === 'ask') {
      if (!draft.text.trim()) return pushAlert('請先寫下問題', '', 'warn');
      const copied = await copyText(draft.text.trim());
      if (!copied) {
        document.getElementById('main-composer-input')?.select();
        return pushAlert('請複製選取的問題', '貼回原對話後再送出。', 'warn');
      }
      state.composer.lastNote = '問題已複製，請貼回原對話送出。尚未傳送給 Muse。';
      render();
      return;
    }
    if (state.composer.submitting || document.getElementById('composer-submit-btn')?.disabled) return;
    if (!draft.text.trim()) return;
    if (!draft.requestId) draft.requestId = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    state.composer.submitting = true;
    render();
    try {
      const body = {
        title: draft.text.trim().split(/\\r?\\n/)[0].slice(0, 64),
        prompt: draft.text.trim(),
        project: draft.project.trim() || undefined,
        requestedTarget: info.mode === 'direct' ? info.workerId : primaryId(),
        expectedBindingId: info.bindingId || undefined,
        allowSharing: !draft.privateOnly,
        includeMemory: false,
        requireReady: true,
        requireContact: info.mode === 'direct',
        live: true,
        kind: 'background',
        idempotencyKey: draft.requestId
      };
      if (draft.once.trim() && (!state.composer.deskPreview || state.composer.deskPreviewKey !== previewKeyFor(draft))) {
        return pushAlert('請先預覽本次限定做法', '確認後再送出，或清空本次做法。', 'warn');
      }
      if (info.mode !== 'direct') body.teamMode = info.mode;
      if (draft.reference.trim()) body.reference = draft.reference.trim();
      if (draft.sourceVersion) {
        body.sourceVersion = draft.sourceVersion;
        body.allowSharing = false;
      }
      const pKey = previewKeyFor(draft);
      if (state.composer.deskPreview && state.composer.deskPreviewKey === pKey) {
        const preview = state.composer.deskPreview;
        body.allowSharing = false;
        body.workspace = {
          revision: preview.revision, sources: preview.sources,
          field: draft.onceField, once: draft.once.trim() || null
        };
      }
      const res = await api('/tasks', { method: 'POST', body });
      if (!res?.task?.taskId) throw new Error('未收到可核對的工作編號，請先查看任務。');
      if (draft.text.trim() === body.prompt) draft.text = '';
      if (pKey === previewKeyFor(draft)) {
        draft.once = '';
        state.composer.deskPreview = null;
      }
      if (draft.reference.trim() === (body.reference || '')) draft.reference = '';
      draft.requestId = '';
      draft.outcomeUnknown = false;
      draft.sourceVersion = null;
      draft.contextBanner = '';
      state.composer.lastNote = res.deduplicated ? '已找到同一請求回執，未重複建立任務。' : '已建立追蹤任務，可到「任務」查看即時進度。';
      state.selectedTaskId = res.task?.taskId || state.selectedTaskId;
      showToast(res.deduplicated ? '已確認既有任務（未重複建單）' : '已送出交辦');
      await refreshAll();
    } catch (err) {
      const refused = err.status >= 400 && err.status < 500;
      if (refused && !draft.outcomeUnknown) draft.requestId = '';
      if (!refused) draft.outcomeUnknown = true;
      pushAlert(refused ? '交辦未受理，草稿已保留' : '送出結果待確認，請先查看任務',
        err.message + (refused ? '' : '。重試會沿用原請求編號。'), 'danger');
    } finally {
      state.composer.submitting = false;
      render();
    }
  }

  function updateComposerButtonState() {
    const btn = document.getElementById('composer-submit-btn');
    if (!btn || state.composer.verb !== 'dispatch') return;
    const draft = getDraft();
    const info = resolveComposerTarget();
    const paused = state.summary?.paused?.active;
    const isDirect = info.mode === 'direct';
    const targetOffline = isDirect && !info.isLent && !isLiveBinding(info.binding);
    const targetNotReady = isDirect && !info.isLent && !isReadyBinding(info.binding);
    btn.disabled = state.composer.submitting || !draft.text.trim() || paused || targetOffline || targetNotReady || info.isLent || (draft.privateOnly && (info.isLent || info.mode === 'project'));
  }

  // Global delegated click handler (strict CSP, zero inline onclick)
  document.addEventListener('click', async function(e) {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.getAttribute('data-act');

    if (act === 'toggle-theme') {
      state.theme = state.theme === 'light' ? 'dark' : 'light';
      try { localStorage.setItem(THEME_KEY, state.theme); } catch {}
      render();
    } else if (act === 'refresh') {
      await refreshAll();
      showToast('已更新工作區狀態');
    } else if (act === 'dismiss-alert') {
      const id = el.getAttribute('data-id');
      state.alerts = state.alerts.filter(a => a.id !== id);
      render();
    } else if (act === 'go-tab') {
      state.tab = el.getAttribute('data-tab');
      state.searchOpen = false;
      state.sheet = null;
      state.mobileDetail = null;
      render();
      window.scrollTo(0, 0);
    } else if (act === 'open-sheet') {
      const next = el.getAttribute('data-sheet');
      state.sheet = state.sheet === next ? null : next;
      state.roomDraft.confirmShare = false;
      render();
      window.scrollTo(0, 0);
    } else if (act === 'close-sheet') {
      state.sheet = null;
      render();
    } else if (act === 'close-detail') {
      state.mobileDetail = null;
      render();
    } else if (act === 'toggle-search') {
      state.searchOpen = !state.searchOpen;
      render();
      if (state.searchOpen) {
        const inp = document.getElementById('global-search-input');
        if (inp) inp.focus();
      }
    } else if (act === 'close-search') {
      state.searchOpen = false;
      render();
    } else if (act === 'search-filter-type') {
      state.searchFilters.type = el.getAttribute('data-val');
      render();
    } else if (act === 'search-filter-7d') {
      state.searchFilters.recent7d = !state.searchFilters.recent7d;
      render();
    } else if (act === 'onboard-choice') {
      state.onboardChoice = el.getAttribute('data-val');
      render();
    } else if (act === 'onboard-back') {
      state.onboardStep = 1;
      state.choosingConnection = true;
      state.activePair = null;
      try { sessionStorage.removeItem(PAIR_KEY); } catch {}
      render();
    } else if (act === 'dismiss-onboarding' || act === 'finish-onboarding') {
      state.onboardingDismissed = true;
      state.activePair = null;
      state.tab = 'home';
      render();
    } else if (act === 'finish-onboarding-sample') {
      state.onboardingDismissed = true;
      state.activePair = null;
      state.tab = 'home';
      getDraft().text = '幫我比較兩份方案報價，保留原幣並標出缺漏條款，明天再看。';
      state.composer.lastNote = '已帶入範例草稿（尚未送出），確認後按送出交辦。';
      render();
    } else if (act === 'start-primary-pair') {
      state.choosingConnection = false;
      await startPairingFor(primaryId(), activeBinding(primaryId())?.bindingId);
    } else if (act === 'pair-worker') {
      await startPairingFor(el.getAttribute('data-worker'));
    } else if (act === 'renew-pair-instr') {
      const pair = state.activePair || activeBinding(primaryId());
      if (pair) await startPairingFor(pair.workerId, pair.bindingId);
    } else if (act === 'copy-pair-instr' && state.activePair?.setupInstruction) {
      if (await copyText(state.activePair.setupInstruction)) showToast('已複製一次性連接指令');
      else showToast('請手動全選文字框複製');
    } else if (act === 'copy-text') {
      if (await copyText(el.getAttribute('data-val') || '')) showToast('已複製到剪貼簿');
      else showToast('瀏覽器限制剪貼簿，請手動選取複製');
    } else if (act === 'set-verb') {
      state.composer.verb = el.getAttribute('data-val');
      state.composer.deskPreview = null;
      state.composer.lastNote = state.composer.verb === 'search' ? '搜尋模式零外發、不耗額度。'
        : state.composer.verb === 'ask' ? '在原對話詢問，不建立背景任務。'
        : '交辦模式會建立可追蹤任務；切換對象保留各自草稿。';
      render();
    } else if (act === 'set-target') {
      state.composer.target = el.getAttribute('data-val');
      state.composer.deskPreview = null;
      state.composer.lastNote = '已切換對象，各自草稿已獨立保留且未送出。';
      render();
    } else if (act === 'insert-phrase') {
      const d = getDraft();
      const phrase = el.getAttribute('data-val') || '';
      d.text = (d.text ? d.text.trimEnd() + ' ' : '') + phrase;
      state.composer.lastNote = '已填入草稿，尚未送出。';
      render();
    } else if (act === 'clear-context-banner') {
      getDraft().contextBanner = '';
      getDraft().sourceVersion = null;
      render();
    } else if (act === 'preview-desk') {
      const info = resolveComposerTarget();
      const d = getDraft();
      const previewKey = previewKeyFor(d);
      if (info.mode !== 'direct' || info.isLent || d.sourceVersion) return pushAlert('請先指定單一自有助理', '引用舊版或共同工作不能附加私人資料。', 'warn');
      if (!info.bindingId) return pushAlert('尚未配對連線', '請先確認該助理已完成連線再預覽工作偏好。', 'warn');
      try {
        const res = await api('/desk', {
          method: 'POST',
          body: {
            action: 'preview',
            workerId: info.workerId,
            bindingId: info.bindingId,
            project: d.project.trim(),
            field: d.onceField, once: d.once.trim() || null
          }
        });
        if (previewKeyFor(getDraft()) !== previewKey) return;
        d.privateOnly = true;
        state.composer.deskPreview = res;
        state.composer.deskPreviewKey = previewKeyFor(d);
        render();
        const det = document.getElementById('composer-preview-details');
        if (det) det.open = true;
      } catch (err) {
        pushAlert('無法預覽工作偏好', err.message, 'danger');
      }
    } else if (act === 'clear-desk-preview') {
      state.composer.deskPreview = null;
      render();
    } else if (act === 'execute-composer') {
      await executeComposer();
    } else if (act === 'pause-all') {
      try {
        await api('/pause', { method: 'POST', body: { reason: '已手動暫停新派工' } });
        await refreshAll();
        showToast('已暫停新派工，執行中的工作請另行停止');
      } catch (err) { pushAlert('暫停失敗', err.message, 'danger'); }
    } else if (act === 'resume-all') {
      try { await api('/resume', { method: 'POST', body: {} }); showToast('已恢復全域派工'); await refreshAll(); }
      catch (err) { pushAlert('恢復失敗', err.message, 'danger'); }
    } else if (act === 'focus-question') {
      state.focusQuestion = el.getAttribute('data-task');
      render();
      document.querySelector('.decision-spotlight')?.scrollIntoView({ block: 'start' });
    } else if (act === 'pick-q-opt') {
      const tid = el.getAttribute('data-task');
      const val = el.getAttribute('data-val');
      state.replyDrafts[tid] = { ...(state.replyDrafts[tid] || {}), option: val, text: val };
      render();
    } else if (act === 'answer-q') {
      const tid = el.getAttribute('data-task');
      const reqId = el.getAttribute('data-req');
      const qKey = el.getAttribute('data-qkey');
      const rd = state.replyDrafts[qKey] || { text: '' };
      if (!rd.text.trim()) return pushAlert('請先輸入或點選決定內容', '', 'warn');
      try {
        await api('/tasks/' + encodeURIComponent(tid) + '/answer', { method: 'POST', body: { requestId: reqId, answer: rd.text.trim() } });
        delete state.replyDrafts[qKey];
        showToast('已送出決定並接續原任務');
        await refreshAll();
      } catch (err) {
        state.replyDrafts[qKey] = { ...rd, conflict: err.message };
        render();
      }
    } else if (act === 'defer-q') {
      const qKey = el.getAttribute('data-qkey');
      const later = el.getAttribute('data-later') === '1';
      try {
        await api('/library', { method: 'POST', body: { action: 'defer', question: qKey, later } });
        showToast(later ? '已延後 1 小時（原限制不變）' : '已移回待決焦點');
        await refreshAll();
      } catch (err) { pushAlert('操作失敗', err.message, 'danger'); }
    } else if (act === 'open-task' || act === 'select-task') {
      state.selectedTaskId = el.getAttribute('data-task');
      state.tab = 'tasks';
      state.sheet = null;
      state.searchOpen = false;
      state.mobileDetail = 'task';
      render();
    } else if (act === 'select-room') {
      state.selectedRoomId = el.getAttribute('data-room');
      state.tab = 'tasks';
      state.sheet = null;
      state.mobileDetail = 'room';
      render();
    } else if (act === 'task-filter') {
      state.taskFilter = el.getAttribute('data-val');
      render();
    } else if (act === 'open-artifact' || act === 'select-artifact') {
      const aid = el.getAttribute('data-attempt');
      state.selectedAttemptId = aid;
      state.artifactSubView = 'read';
      state.tab = 'artifacts';
      state.sheet = null;
      state.searchOpen = false;
      state.mobileDetail = 'artifact';
      const del = allDeliveries().find(d => d.attempt.attemptId === aid);
      if (del?.meta?.id && !del.meta.read) {
        api('/library', { method: 'POST', body: { action: 'read', version: del.meta.id, position: del.meta.position || 0 } }).then(() => refreshAll(true)).catch(() => {});
      }
      render();
    } else if (act === 'artifact-sub') {
      state.artifactSubView = el.getAttribute('data-val');
      render();
    } else if (act === 'mark-read-pos') {
      try {
        await api('/library', { method: 'POST', body: { action: 'read', version: el.getAttribute('data-ver'), position: Number(el.getAttribute('data-pos')) } });
        showToast('已記住閱讀位置（跨裝置同步）');
        await refreshAll();
      } catch (err) { pushAlert('記錄位置失敗', err.message, 'danger'); }
    } else if (act === 'pin-artifact') {
      try {
        await api('/library', { method: 'POST', body: { action: 'pin', version: el.getAttribute('data-ver'), pinned: el.getAttribute('data-next') === '1' } });
        await refreshAll();
      } catch (err) { pushAlert('釘選失敗', err.message, 'danger'); }
    } else if (act === 'hide-artifact') {
      try {
        await api('/library', { method: 'POST', body: { action: 'hide', version: el.getAttribute('data-ver'), hidden: true } });
        showToast('已從首頁隱藏，可隨時復原');
        await refreshAll();
      } catch (err) { pushAlert('隱藏失敗', err.message, 'danger'); }
    } else if (act === 'restore-hidden') {
      const hidden = allDeliveries().filter(d => d.meta?.hidden && d.meta?.id);
      for (const d of hidden) {
        await api('/library', { method: 'POST', body: { action: 'hide', version: d.meta.id, hidden: false } }).catch(() => {});
      }
      showToast('已復原首頁顯示');
      await refreshAll();
    } else if (act === 'adopt-lines') {
      const aid = el.getAttribute('data-attempt');
      const del = allDeliveries().find(d => d.attempt.attemptId === aid);
      const set = state.selectedSegments[aid] || new Set();
      if (!del?.meta?.id || !set.size) return pushAlert('請先勾選至少一個段落', '', 'warn');
      try {
        await api('/library', {
          method: 'POST',
          body: {
            action: 'adopt',
            version: del.meta.id,
            lines: [...set].sort((a, b) => a - b),
            adoptionKey: del.meta.adoptionKey,
            currentAttemptId: del.task.currentAttemptId
          }
        });
        showToast('已採用選定段落');
        await refreshAll();
      } catch (err) { pushAlert('採用失敗', err.message, 'danger'); }
    } else if (act === 'submit-revise') {
      const aid = el.getAttribute('data-attempt');
      const del = allDeliveries().find(d => d.attempt.attemptId === aid);
      const fb = (state.revisionDrafts[aid] || '').trim();
      if (!del || !fb) return pushAlert('請輸入修訂要求', '', 'warn');
      try {
        await api('/tasks/' + encodeURIComponent(del.task.taskId) + '/revise', {
          method: 'POST',
          body: {
            feedback: fb,
            baseAttemptId: del.attempt.attemptId,
            version: del.meta?.id,
            target: del.attempt.worker,
            expectedBindingId: del.attempt.bindingId
          }
        });
        state.revisionDrafts[aid] = '';
        showToast('已送出修訂要求（沿用原主任務）');
        await refreshAll();
      } catch (err) { pushAlert('修訂遭拒（草稿已保留）', err.message, 'danger'); }
    } else if (act === 'artifact-modify') {
      state.selectedAttemptId = el.getAttribute('data-attempt');
      state.tab = 'artifacts';
      state.artifactSubView = 'read';
      state.searchOpen = false;
      state.mobileDetail = 'artifact';
      render();
    } else if (act === 'artifact-branch' || act === 'artifact-copy') {
      const aid = el.getAttribute('data-attempt');
      const del = allDeliveries().find(d => d.attempt.attemptId === aid);
      if (!del) return;
      state.tab = 'home';
      state.sheet = null;
      state.searchOpen = false;
      state.composer.verb = 'dispatch';
      state.composer.target = 'to:' + del.attempt.worker;
      const d = getDraft();
      d.project = del.task.project || '';
      d.privateOnly = true;
      if (act === 'artifact-branch') {
        getDraft().sourceVersion = del.meta?.id || null;
        getDraft().contextBanner = '另開新工作：將僅引用「' + del.task.title + '」v' + del.versionNum + ' 全文（不帶原私人委託）';
      } else {
        getDraft().sourceVersion = null;
        getDraft().contextBanner = '複製設定：僅帶入指定對象與專案，不帶入原交件內容';
      }
      render();
    } else if (act === 'promote-ref') {
      const aid = el.getAttribute('data-attempt');
      const del = allDeliveries().find(d => d.attempt.attemptId === aid);
      const proj = (document.getElementById('ref-project-input')?.value || '').trim();
      if (!del?.meta?.id || !proj) return pushAlert('請填寫適用專案名稱', '', 'warn');
      try {
        await api('/desk', {
          method: 'POST',
          body: {
            action: 'add-ref',
            version: del.meta.id,
            adoptionKey: del.meta.adoptionKey,
            project: proj,
            title: del.task.title,
            days: 30
          }
        });
        showToast('已列為正式參考（30 天有效）');
        await refreshAll();
      } catch (err) { pushAlert('無法列為正式參考', err.message, 'danger'); }
    } else if (act === 'start-review-from-artifact') {
      const aid = el.getAttribute('data-attempt');
      const del = allDeliveries().find(d => d.attempt.attemptId === aid);
      const set = state.selectedSegments[aid] || new Set();
      if (!del?.meta?.id || !set.size) return pushAlert('請先勾選至少一個可分享段落', '', 'warn');
      state.roomDraft = {
        project: del.task.project || '共同審稿',
        topic: '請審閱以下選定段落。',
        host: primaryId(),
        speakers: [],
        guests: [],
        budget: 5,
        version: del.meta.id,
        lines: [...set].sort((a, b) => a - b),
        confirmShare: false
      };
      state.sheet = 'new-room';
      render();
      window.scrollTo(0, 0);
    } else if (act === 'stop-request') {
      try {
        await api('/tasks/' + encodeURIComponent(el.getAttribute('data-task')) + '/stop-request', {
          method: 'POST', body: { attemptId: el.getAttribute('data-attempt'), reason: 'operator-stop' }
        });
        showToast('已送出停止請求，請核對後確認停止');
        await refreshAll();
      } catch (err) { pushAlert('停止請求失敗', err.message, 'danger'); }
    } else if (act === 'stop-confirm') {
      const tid = el.getAttribute('data-task');
      const scd = state.stopConfirmDrafts[tid] || { confirmed: false, uncertain: true, shareable: false };
      try {
        await api('/tasks/' + encodeURIComponent(tid) + '/stop-confirm', {
          method: 'POST',
          body: { attemptId: el.getAttribute('data-attempt'), confirmed: scd.confirmed, uncertainExternalAction: scd.uncertain, progressShareable: scd.shareable }
        });
        showToast('已記錄停止確認狀態');
        await refreshAll();
      } catch (err) { pushAlert('確認停止失敗', err.message, 'danger'); }
    } else if (act === 'submit-add-muse') {
      const label = (document.getElementById('new-muse-name')?.value || '').trim();
      const specialty = (document.getElementById('new-muse-spec')?.value || '').trim();
      const doorbellEmail = (document.getElementById('new-muse-mail')?.value || '').trim();
      if (!label) return pushAlert('請輸入助理稱呼', '', 'warn');
      try {
        const res = await api('/native/add', { method: 'POST', body: { workerLabel: label, specialty, doorbellEmail: doorbellEmail || undefined } });
        state.activePair = {
          workerId: res.binding.workerId, workerLabel: label, bindingId: res.binding.bindingId,
          setupInstruction: res.setupInstruction, expiresAt: res.expiresAt, doorbellEmail
        };
        try { sessionStorage.setItem(PAIR_KEY, res.binding.bindingId); } catch {}
        state.sheet = 'pair-wizard';
        await refreshAll();
      } catch (err) { pushAlert('新增失敗', err.message, 'danger'); }
    } else if (act === 'pin-and-home') {
      const wid = el.getAttribute('data-worker');
      state.composer.target = 'to:' + wid;
      state.composer.verb = 'dispatch';
      state.tab = 'home';
      state.sheet = null;
      state.composer.lastNote = '已指定交給 ' + workerLabel(wid) + '，填寫需求後按「送出交辦」才會送出。';
      render();
    } else if (act === 'toggle-team') {
      const pb = activeBinding(primaryId());
      if (!pb) return;
      try {
        const res = await api('/native/team', { method: 'POST', body: { bindingId: pb.bindingId, enabled: el.getAttribute('data-next') === '1' } });
        state.teamInstruction = res.instruction || '';
        showToast(res.instruction ? '已啟用智慧分工，請複製協作指令' : '已停用智慧分工');
        await refreshAll();
      } catch (err) { pushAlert('無法變更智慧分工', err.message, 'danger'); }
    } else if (act === 'show-team-instr') {
      try {
        const res = await api('/native/team');
        state.teamInstruction = res.instruction || '';
        render();
      } catch (err) { pushAlert('無法取得協作指令', err.message, 'danger'); }
    } else if (act === 'toggle-auto') {
      try {
        await api('/native/automatic', {
          method: 'POST',
          body: { workerId: el.getAttribute('data-worker'), bindingId: el.getAttribute('data-bid'), enabled: el.getAttribute('data-next') === '1' }
        });
        showToast('已更新自動分工權限');
        await refreshAll();
      } catch (err) { pushAlert('變更失敗', err.message, 'danger'); }
    } else if (act === 'set-primary') {
      try {
        await api('/native/primary', { method: 'POST', body: { workerId: el.getAttribute('data-worker'), bindingId: el.getAttribute('data-bid') } });
        showToast('已更換主助理（僅影響往後新工作）');
        await refreshAll();
      } catch (err) { pushAlert('無法更換主助理', err.message, 'danger'); }
    } else if (act === 'revoke-binding') {
      try {
        await api('/native/bindings/' + encodeURIComponent(el.getAttribute('data-bid')) + '/revoke', { method: 'POST', body: { reason: 'operator-revoked' } });
        showToast('已撤銷該連線');
        await refreshAll();
      } catch (err) { pushAlert('撤銷失敗', err.message, 'danger'); }
    } else if (act === 'create-invite') {
      try {
        const res = await api('/members/invites', { method: 'POST', body: { label: '朋友邀請' } });
        await copyText(res.inviteUrl || res.code);
        pushAlert('已建立朋友邀請碼', '邀請碼：' + res.code + '（入口：' + (res.inviteUrl || '/app') + '）', 'ok');
        await refreshAll();
      } catch (err) { pushAlert('建立邀請失敗', err.message, 'danger'); }
    } else if (act === 'revoke-invite') {
      try {
        await api('/members/invites/' + encodeURIComponent(el.getAttribute('data-id')) + '/revoke', { method: 'POST', body: {} });
        showToast('已撤銷邀請碼');
        await refreshAll();
      } catch (err) { pushAlert('撤銷失敗', err.message, 'danger'); }
    } else if (act === 'grant-approve' || act === 'grant-revoke') {
      const id = el.getAttribute('data-id');
      const sub = act === 'grant-approve' ? 'approve' : 'revoke';
      try {
        await api('/grants/' + encodeURIComponent(id) + '/' + sub, { method: 'POST', body: {} });
        showToast(sub === 'approve' ? '已核准授權' : '已撤銷授權');
        await refreshAll();
      } catch (err) { pushAlert('授權操作失敗', err.message, 'danger'); }
    } else if (act === 'open-notice-ver') {
      const ver = el.getAttribute('data-ver');
      const nid = el.getAttribute('data-nid');
      const del = allDeliveries().find(d => d.meta?.id === ver);
      await api('/library', { method: 'POST', body: { action: 'dismiss', notice: nid } }).catch(() => {});
      state.sheet = null;
      if (del) { state.selectedAttemptId = del.attempt.attemptId; state.tab = 'artifacts'; state.mobileDetail = 'artifact'; }
      await refreshAll();
    } else if (act === 'open-notice-task') {
      const tid = el.getAttribute('data-task');
      const nid = el.getAttribute('data-nid');
      await api('/library', { method: 'POST', body: { action: 'dismiss', notice: nid } }).catch(() => {});
      state.sheet = null;
      state.selectedTaskId = tid;
      state.tab = 'tasks';
      state.mobileDetail = 'task';
      await refreshAll();
    } else if (act === 'dismiss-notice') {
      await api('/library', { method: 'POST', body: { action: 'dismiss', notice: el.getAttribute('data-nid') } }).catch(() => {});
      await refreshAll();
    } else if (act === 'rt-target') {
      state.routineDraft.target = el.getAttribute('data-val');
      render();
    } else if (act === 'submit-routine') {
      const name = (document.getElementById('rt-name')?.value || '').trim();
      const prompt = (document.getElementById('rt-prompt')?.value || '').trim();
      const time = (document.getElementById('rt-time')?.value || '09:00').trim();
      const timeZone = (document.getElementById('rt-tz')?.value || 'Asia/Taipei').trim();
      if (!name || !prompt) return pushAlert('請填寫排程名稱與指示', '', 'warn');
      try {
        await api('/routines', {
          method: 'POST',
          body: { name, prompt, requestedTarget: state.routineDraft.target || primaryId(), schedule: { type: 'daily', time, timeZone } }
        });
        state.routineDraft = { name: '', prompt: '', target: '', time: '09:00', timeZone: 'Asia/Taipei' };
        state.sheet = null;
        showToast('已建立排程');
        await refreshAll();
      } catch (err) { pushAlert('建立排程失敗', err.message, 'danger'); }
    } else if (act === 'routine-toggle') {
      try {
        await api('/routines/' + encodeURIComponent(el.getAttribute('data-id')) + '/toggle', { method: 'POST', body: { enabled: el.getAttribute('data-next') === '1' } });
        await refreshAll();
      } catch (err) { pushAlert('切換失敗', err.message, 'danger'); }
    } else if (act === 'routine-skip') {
      try {
        await api('/routines/' + encodeURIComponent(el.getAttribute('data-id')) + '/plan', { method: 'POST', body: { skipNext: true } });
        showToast('已設定略過下一次執行');
        await refreshAll();
      } catch (err) { pushAlert('略過失敗', err.message, 'danger'); }
    } else if (act === 'routine-run') {
      try {
        const res = await api('/routines/' + encodeURIComponent(el.getAttribute('data-id')) + '/run', { method: 'POST', body: {} });
        showToast(res.triggered ? '已手動觸發排程' : ('未觸發：' + (res.reason || '受保護規則阻擋')));
        await refreshAll();
      } catch (err) { pushAlert('執行失敗', err.message, 'danger'); }
    } else if (act === 'routine-del') {
      try {
        await api('/routines/' + encodeURIComponent(el.getAttribute('data-id')) + '/delete', { method: 'POST', body: {} });
        showToast('已刪除排程');
        await refreshAll();
      } catch (err) { pushAlert('刪除失敗', err.message, 'danger'); }
    } else if (act === 'rm-host') {
      const v = el.getAttribute('data-val');
      state.roomDraft.confirmShare = false;
      state.roomDraft.host = v;
      state.roomDraft.speakers = state.roomDraft.speakers.filter(s => s !== v);
      render();
    } else if (act === 'rm-speaker') {
      const v = el.getAttribute('data-val');
      state.roomDraft.confirmShare = false;
      state.roomDraft.speakers = state.roomDraft.speakers.includes(v)
        ? state.roomDraft.speakers.filter(s => s !== v) : [...state.roomDraft.speakers, v];
      render();
    } else if (act === 'rm-guest') {
      const v = el.getAttribute('data-val');
      state.roomDraft.confirmShare = false;
      state.roomDraft.guests = state.roomDraft.guests.includes(v)
        ? state.roomDraft.guests.filter(s => s !== v) : [...state.roomDraft.guests, v];
      render();
    } else if (act === 'rm-budget') {
      state.roomDraft.budget = Number(el.getAttribute('data-val'));
      state.roomDraft.confirmShare = false;
      render();
    } else if (act === 'submit-room') {
      const project = (document.getElementById('rm-project')?.value || '').trim();
      const topic = (document.getElementById('rm-topic')?.value || '').trim();
      const confirmShare = !!document.getElementById('rm-confirm')?.checked;
      if (!confirmShare || !state.roomDraft.confirmShare || !document.getElementById('room-preview')) {
        return pushAlert('請核對收件者與選定內容', '勾選確認後才能建立。', 'warn');
      }
      const hostBind = activeBinding(state.roomDraft.host);
      try {
        const res = await api('/rooms', {
          method: 'POST',
          body: {
            action: 'create', project, topic,
            host: { workerId: state.roomDraft.host, bindingId: hostBind?.bindingId },
            speakers: state.roomDraft.speakers.map(id => ({ workerId: id, bindingId: activeBinding(id)?.bindingId })),
            guests: state.roomDraft.guests,
            budget: state.roomDraft.budget,
            version: state.roomDraft.version,
            lines: state.roomDraft.lines,
            confirmShare
          }
        });
        state.roomDraft.confirmShare = false;
        state.selectedRoomId = res.id;
        state.sheet = null;
        state.tab = 'tasks';
        state.mobileDetail = 'room';
        showToast('已建立專案討論室');
        await refreshAll();
      } catch (err) { pushAlert('建立討論失敗', err.message, 'danger'); }
    } else if (act === 'room-round' || act === 'room-integrate' || act === 'room-close') {
      const sub = act === 'room-round' ? 'round' : act === 'room-integrate' ? 'integrate' : 'close';
      try {
        await api('/rooms', { method: 'POST', body: { action: sub, id: el.getAttribute('data-id'), revision: Number(el.getAttribute('data-rev')) } });
        showToast('已更新討論室狀態');
        await refreshAll();
      } catch (err) { pushAlert('討論室操作失敗', err.message, 'danger'); }
    } else if (act === 'room-resolve') {
      const respId = el.getAttribute('data-resp');
      const reason = (state.roomDecisionDrafts[respId]?.reason || '').trim();
      if (!reason) return pushAlert('請填寫異議處理理由', '', 'warn');
      try {
        await api('/rooms', {
          method: 'POST',
          body: { action: 'resolve', id: el.getAttribute('data-id'), revision: Number(el.getAttribute('data-rev')), responseId: respId, decision: el.getAttribute('data-dec'), reason }
        });
        showToast('已記錄異議處理決定');
        await refreshAll();
      } catch (err) { pushAlert('記錄決定失敗', err.message, 'danger'); }
    } else if (act === 'desk-mode-pick') {
      state.deskForm.mode = el.getAttribute('data-val');
      render();
    } else if (act === 'desk-save-mode') {
      try {
        await api('/desk', { method: 'POST', body: { action: 'mode', mode: state.deskForm.mode } });
        showToast('已儲存記憶模式');
        await refreshAll();
      } catch (err) { pushAlert('儲存失敗', err.message, 'danger'); }
    } else if (act === 'desk-rule-worker') {
      state.deskForm.ruleWorker = el.getAttribute('data-val');
      render();
    } else if (act === 'desk-rule-scope') {
      state.deskForm.ruleScope = el.getAttribute('data-val');
      render();
    } else if (act === 'desk-rule-field') {
      state.deskForm.ruleField = el.getAttribute('data-val');
      render();
    } else if (act === 'desk-add-rule') {
      const wid = state.deskForm.ruleWorker;
      const b = activeBinding(wid);
      const val = (document.getElementById('desk-rule-val')?.value || '').trim();
      const proj = (document.getElementById('desk-rule-proj')?.value || '').trim();
      if (!b || !val) return pushAlert('請選好已連線助理並輸入偏好內容', '', 'warn');
      try {
        await api('/desk', {
          method: 'POST',
          body: { action: 'add-rule', workerId: wid, bindingId: b.bindingId, scope: state.deskForm.ruleScope, project: proj, field: state.deskForm.ruleField, value: val, days: 30 }
        });
        state.deskForm.ruleValue = '';
        showToast('已記住工作偏好');
        await refreshAll();
      } catch (err) { pushAlert('新增偏好失敗', err.message, 'danger'); }
    } else if (act === 'desk-pause-rule' || act === 'desk-pause-ref' || act === 'desk-forget' || act === 'desk-track-ref' || act === 'desk-sleep-plan') {
      const map = {
        'desk-pause-rule': { action: 'pause', id: el.getAttribute('data-id'), paused: el.getAttribute('data-next') === '1' },
        'desk-pause-ref': { action: 'pause', id: el.getAttribute('data-id'), paused: el.getAttribute('data-next') === '1' },
        'desk-forget': { action: 'forget', id: el.getAttribute('data-id') },
        'desk-track-ref': { action: 'track', id: el.getAttribute('data-id') },
        'desk-sleep-plan': { action: 'sleep', id: el.getAttribute('data-id'), sleeping: el.getAttribute('data-next') === '1' }
      };
      try {
        await api('/desk', { method: 'POST', body: map[act] });
        showToast('已更新工作資料');
        await refreshAll();
      } catch (err) { pushAlert('更新失敗', err.message, 'danger'); }
    } else if (act === 'desk-add-plan') {
      const project = (document.getElementById('desk-plan-proj')?.value || '').trim();
      const title = (document.getElementById('desk-plan-title')?.value || '').trim();
      const steps = (document.getElementById('desk-plan-steps')?.value || '').split(/\\r?\\n/).map(s => s.trim()).filter(Boolean);
      if (!project || !title || !steps.length) return pushAlert('請填寫專案、標題與至少一個步驟', '', 'warn');
      try {
        await api('/desk', { method: 'POST', body: { action: 'add-plan', project, title, steps } });
        state.deskForm.planTitle = '';
        state.deskForm.planSteps = '';
        showToast('已建立長期計畫');
        await refreshAll();
      } catch (err) { pushAlert('建立計畫失敗', err.message, 'danger'); }
    } else if (act === 'desk-export-backup') {
      const secret = (document.getElementById('desk-backup-secret')?.value || '');
      try {
        const res = await api('/transfer', { method: 'POST', body: { action: 'export' } });
        const blob = await portableFile(secret, res.bundle, false);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'omnimuse-backup-' + new Date().toISOString().slice(0, 10) + '.omnimuse';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast('已下載加密備份檔（密語未離開瀏覽器）');
      } catch (err) { pushAlert('匯出備份失敗', err.message, 'danger'); }
    } else if (act === 'desk-import-backup') {
      const fileInp = document.getElementById('desk-restore-file');
      const secret = (document.getElementById('desk-restore-secret')?.value || '');
      const file = fileInp?.files?.[0];
      if (!file) return pushAlert('請先選擇備份檔', '', 'warn');
      try {
        const buf = await file.arrayBuffer();
        const bundle = await portableFile(secret, buf, true);
        await api('/transfer', { method: 'POST', body: { action: 'import', bundle } });
        showToast('已解密還原（預設只讀、計畫休眠、排程待確認）');
        await refreshAll();
      } catch (err) { pushAlert('還原失敗', err.message, 'danger'); }
    }
  });

  // Delegated input/change handlers (never re-render full DOM while typing!)
  document.addEventListener('input', function(e) {
    const t = e.target;
    if (t.id === 'rm-project' || t.id === 'rm-topic') {
      state.roomDraft[t.id === 'rm-topic' ? 'topic' : 'project'] = t.value;
      state.roomDraft.confirmShare = false;
      document.getElementById('rm-confirm').checked = false;
      const topic = document.getElementById('preview-topic');
      if (topic) topic.textContent = state.roomDraft.topic;
    } else if (t.id === 'main-composer-input') {
      getDraft().text = t.value;
      const note = document.getElementById('composer-status-note');
      if (note) note.textContent = '草稿已保存於本頁，尚未送出。';
      updateComposerButtonState();
    } else if (t.id === 'composer-project') {
      getDraft().project = t.value;
      state.composer.deskPreview = null;
    } else if (t.id === 'composer-once') {
      getDraft().once = t.value;
      state.composer.deskPreview = null;
    } else if (t.id === 'composer-reference') {
      getDraft().reference = t.value;
    } else if (t.id === 'global-search-input') {
      state.searchQuery = t.value;
      const pos = t.selectionStart;
      render();
      const inp = document.getElementById('global-search-input');
      if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch {} }
    } else if (t.classList.contains('reply-input')) {
      const tid = t.getAttribute('data-task');
      state.replyDrafts[tid] = { ...(state.replyDrafts[tid] || {}), text: t.value };
    } else if (t.classList.contains('rev-input')) {
      state.revisionDrafts[t.getAttribute('data-attempt')] = t.value;
    } else if (t.classList.contains('room-dec-input')) {
      const rid = t.getAttribute('data-resp');
      state.roomDecisionDrafts[rid] = { ...(state.roomDecisionDrafts[rid] || {}), reason: t.value };
    }
  });

  document.addEventListener('change', function(e) {
    const t = e.target;
    if (t.id === 'composer-private-only') {
      getDraft().privateOnly = t.checked;
      if (!t.checked) state.composer.deskPreview = null;
      render();
    } else if (t.classList.contains('seg-chk')) {
      const aid = t.getAttribute('data-attempt');
      const idx = Number(t.getAttribute('data-idx'));
      const set = state.selectedSegments[aid] || new Set();
      if (t.checked) set.add(idx); else set.delete(idx);
      state.selectedSegments[aid] = set;
    } else if (t.classList.contains('stop-chk')) {
      const tid = t.getAttribute('data-task');
      const fld = t.getAttribute('data-field');
      state.stopConfirmDrafts[tid] = { ...(state.stopConfirmDrafts[tid] || { confirmed: false, uncertain: true, shareable: false }), [fld]: t.checked };
    } else if (t.id === 'rm-confirm') {
      state.roomDraft.confirmShare = t.checked;
    }
  });

  // Keyboard shortcuts: Ctrl/Cmd+K or / opens global search, Escape closes overlays
  window.addEventListener('keydown', function(e) {
    const tag = e.target && e.target.tagName;
    const inInput = tag === 'INPUT' || tag === 'TEXTAREA';
    if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !inInput)) {
      e.preventDefault();
      state.searchOpen = true;
      render();
      const inp = document.getElementById('global-search-input');
      if (inp) inp.focus();
    } else if (e.key === 'Escape') {
      if (state.searchOpen) { state.searchOpen = false; render(); }
      else if (state.sheet) { state.sheet = null; render(); }
      else if (state.mobileDetail) { state.mobileDetail = null; render(); }
    }
  });

  window.addEventListener('resize', function() {
    const ae = document.activeElement;
    if (!ae || (ae.tagName !== 'INPUT' && ae.tagName !== 'TEXTAREA')) render();
  });

  applyTheme();
  render();
  refreshAll();
  setInterval(() => { refreshAll(true); }, 15000);
})();`;
}
