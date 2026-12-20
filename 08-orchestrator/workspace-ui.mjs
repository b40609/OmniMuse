// Owner workspace only. Render data from the operator API as text, never markup.
export const welcome = `
  <section id="welcome" class="section sec-body" hidden>
    <p class="eyebrow">OmniMuse　／　開始使用</p>
    <h1>接上你原本熟悉的 Muse</h1>
    <p>一位 Muse 就能接單、追問和交件。先在原本的私人對話完成授權，再回來確認背景回應。</p>
    <p class="hint">首次只建立連線，不匯入歷史、作品或附件。原生名稱與能力未同步，使用工作區的稱呼。</p>
    <button class="primary full" type="button" id="connect-own">連接我正在使用的 Muse</button>
    <details><summary>使用朋友提供的 Muse</summary>
      請從朋友給你的邀請連結進入成員工作區。本版僅開放借用授權，無法借用接單，無法存取主機工具。
    </details>
    <details><summary>先看看 OmniMuse</summary>
      <p>流程示例 · 不連線、不建單</p>
      <p>交辦「比較兩份報價」 → 首頁追問「要按月或按年？」 → 回覆「按年」 → 到成果查看年費與缺漏。</p>
    </details>
  </section>
  <div id="reply-conflicts" aria-live="polite" hidden></div>
`;

export const workspaceScript = `
  const firstConnection = () => state.summary && !state.mode && !state.summary.nativeBindings.some(
    b => b.ownerMemberId === 'owner' && ready(b)) && !state.tasks.some(t => t.ownerMemberId === 'owner');
  const pairKey = 'omnimuse-owner-pair';
  function rememberPair(id) {
    try {
      if (id) sessionStorage.setItem(pairKey, id);
      else sessionStorage.removeItem(pairKey);
    } catch {}
  }

  function resumePair(b) {
    if (state.activePair?.bindingId !== b.bindingId) {
      state.activePair = { workerId: b.workerId, workerLabel: displayName(b.workerId),
        bindingId: b.bindingId, doorbellEmail: b.doorbellEmail, expiresAt: b.ticketExpiresAt };
      rememberPair(b.bindingId);
      clearInterval(state.countdownTimer);
      state.countdownTimer = setInterval(updateCountdown, 1000);
    }
    switchTab('workers');
    renderPairingWizard(state.summary.nativeBindings);
    updateCountdown();
    go('pair-wizard');
  }

  function restorePair() {
    if (state.checkedPair) return;
    state.checkedPair = true;
    let id;
    try { id = sessionStorage.getItem(pairKey); } catch {}
    const b = state.summary.nativeBindings.find(b => b.bindingId === id &&
      b.status !== 'revoked' && b.ownerMemberId === 'owner');
    if (b) resumePair(b);
    else rememberPair(null);
  }

  async function openPrimary() {
    if (!state.summary || state.connecting) return;
    const id = primaryId();
    const b = active(id);
    if (b) return resumePair(b);
    switchTab('workers');
    state.connecting = true;
    try { await startPairing(id, displayName(id), '', '', null); }
    finally { state.connecting = false; }
  }
  $('connect-own').onclick = openPrimary;
  $('renew-pair').onclick = async () => {
    const pair = state.activePair;
    $('renew-pair').disabled = true;
    try { await startPairing(pair.workerId, pair.workerLabel, pair.doorbellEmail, '', pair.bindingId); }
    finally { $('renew-pair').disabled = false; }
  };
  $('first-task').onclick = () => {
    const id = state.activePair.workerId;
    $('close-pair-btn').click();
    composeFor('to:' + id);
  };
  function updatePairControls(b) {
    const pair = state.activePair;
    const stale = b?.status === 'revoked';
    const expired = Date.parse(pair.expiresAt) <= Date.now();
    const pending = !stale && !b?.paired && !ready(b);
    const copyable = pending && !expired && !!pair.setupInstruction;
    $('renew-pair').hidden = !pending || copyable;
    $('copy-pair-btn').hidden = $('pair-textarea').hidden = !copyable;
    $('pair-textarea').value = copyable ? pair.setupInstruction : '';
    if (!copyable) pair.setupInstruction = '';
    if (stale) $('pair-help').textContent = '這次連線已失效。請收起面板，重新確認帳號。';
    else if (pending && !copyable) $('pair-help').textContent = expired
      ? '指令已過期，請重新產生後貼回原本的私人對話。'
      : '已恢復配對進度。若已貼上，請繼續授權。重新產生會使舊指令失效。';
  }

  function renderConnection() {
    const first = firstConnection();
    const b = active(primaryId());
    $('welcome').hidden = !first;
    $('connect-own').textContent = b ? '繼續連接我的 Muse' : '連接我正在使用的 Muse';
    $('panel-inbox').classList.toggle('onboarding', first);
    const box = $('connection-facts');
    box.hidden = !b;
    if (!b) return;
    const claimed = state.tasks.some(t => !t.redacted && t.ownerMemberId === 'owner' &&
      t.attempts.some(a => a.externalRef?.bindingId === b.bindingId && a.externalRef.claimedAt));
    box.replaceChildren(line('strong', displayName(b.workerId) + ' · 主助理'),
      line('p', '身分授權' + (b.paired ? '已完成' : '待確認') + '　背景回應' +
        (ready(b) ? '已驗證' : '待驗證') + '　接單' + (claimed ? '已有紀錄' : '待驗證')),
      line('p', '工作區稱呼 · 原生資料未同步。原對話定位與回傳未驗證，請使用任務討論或複製交件。', 'hint'));
    if (!ready(b)) box.append(action('繼續配對', () => resumePair(b)));
  }

  // A draft belongs to this owner page, selection, binding generation and operation.
  const draftsByTarget = new Map();
  function switchDraft(mode, pin, example) {
    if (state.draftKey && !state.trial) draftsByTarget.set(state.draftKey, {
      text: $('goal').value, private: $('goal-private').checked, reference: $('reference').value,
      pending: $('quick-form').pendingTask, project:$('desk-project').value,once:$('desk-once').value,field:choice('once-field'),
    });
    state.draftKey = JSON.stringify([mode, pin]);
    state.trial = !!example;
    const draft = !example && draftsByTarget.get(state.draftKey);
    resetWork();
    $('desk-project').value=draft?.project||'';
    $('desk-once').value=draft?.once||'';
    if (draft?.field) $('once-field').selectChoice(draft.field);
    $('goal').value = example || draft?.text || '';
    $('goal-private').checked = !!draft?.private;
    $('reference').value = draft?.reference || '';
    $('quick-form').pendingTask = draft?.pending;
  }

  function line(tag, text, className = '') {
    const el = document.createElement(tag);
    el.textContent = text;
    el.className = className;
    return el;
  }
  function action(text, handler) {
    const button = line('button', text, 'sm');
    button.type = 'button';
    button.onclick = handler;
    return button;
  }
  function progressLabel(t, a) {
    if (t.status === 'in_progress' && a?.externalRef?.claimedAt && !a.summary && !t.answeredQuestions?.length) return '已接單';
    if (t.status === 'done' && a?.summary && !t.redacted) return '已交件';
    return statusLabel(t.status);
  }
  function ownRoot(t) {
    return !t.redacted && t.ownerMemberId === 'owner' && !t.teamRoot && !t.roomReview;
  }
  function appendDiscussion(item, task, cur) {
    if (!ownRoot(task)) return;
    const box = document.createElement('details');
    box.className = 'discussion';
    bindDisclosure(box, 'discussion:' + task.taskId);
    box.append(line('summary', '任務討論 · 原對話未連接'),
      line('p', '無法定位原對話。可在這裡核對追問與決定，或複製文字貼回私人對話。', 'hint'),
      line('p', task.prompt, 'reading'));
    for (const q of task.answeredQuestions || []) {
      box.append(line('p', q.question), line('p', '你的回覆 · ' + q.answer, 'reading'));
    }
    if (cur?.externalRef?.claimedAt) box.append(line('p', '本輪接單 · ' +
      new Date(cur.externalRef.claimedAt).toLocaleString('zh-TW'), 'hint'));
    item.append(box);
    if (task.status === 'done' && cur?.summary) item.append(action('查看交件', () => {
      openVersion(cur);
    }));
  }
  function renderDeliveries() {
    const list = $('deliveries');
    const deliveries = state.tasks.filter(ownRoot).flatMap(task => task.attempts
      .filter(a => a.status === 'done' && a.summary?.trim())
      .map(a => ({ task, a }))).sort((x,y) => Date.parse(y.a.updatedAt) - Date.parse(x.a.updatedAt));
    list.replaceChildren();
    if (!deliveries.length) {
      list.append(line('p', '還沒有文字交件。助理送回成果後，會在這裡列出。'),
        action('查看任務', () => switchTab('tasks')));
    }
    for (const { task, a } of deliveries) {
      const card = document.createElement('article');
      card.className = 'section sec-body delivery';
      card.tabIndex = -1;
      card.id = 'delivery-' + a.attemptId;
      const index = task.attempts.indexOf(a) + 1;
      const label = a.attemptId === task.currentAttemptId ? '本輪交件' : '先前交件';
      const content = line('p', a.summary, 'reading');
      const controls = line('div', '', 'actions-row');
      controls.append(action('複製交件', async () => {
        if (await copyText(a.summary)) showToast('已複製本輪文字');
        else {
          window.getSelection().selectAllChildren(content);
          pushAlert('已選取交件，請長按複製。', true);
        }
      }), action('回到任務討論', () => {
        state.taskFilter = 'all';
        renderTasks();
        switchTab('tasks');
        focusTask(task.taskId);
        const discussion = $('job-' + task.taskId).querySelector('.discussion');
        discussion.open = true;
        discussion.querySelector('summary').focus();
      }));
      card.append(line('div', label + '　／　第 ' + index + ' 輪', 'eyebrow'),
        line('h2', task.title), content, line('p', displayName(a.worker) + ' · ' +
          new Date(a.updatedAt).toLocaleString('zh-TW') + ' · 助理回報，內容待核對', 'hint'),
        line('p', '原對話未連接，可複製文字自行貼回。', 'hint'), controls);
      versionTools(card, task, a, content);
      list.append(card);
    }
  }
`;

const dark = `
  color-scheme: dark;
  --bg: #050608;
  --surface: #101115;
  --surface-2: #191a1e;
  --border: #292a2e;
  --border-strong: #47484a;
  --ink: #f3f4f7;
  --ink-2: #b6bac3;
  --ink-3: #a1a6b2;
  --accent-ink: #ebd29d;
  --solid: var(--accent);
  --on-solid: #090806;
  --glass-shadow: inset 0 1px 0 rgba(255,255,255,.11), inset 1px 0 0 rgba(255,255,255,.05);
`;

export const workspaceCss = `
  :root, :root:not([data-theme]), :root[data-theme] {
    --safe-top: env(safe-area-inset-top, 0px);
    --bg: #fffffa;
    --surface: var(--bg);
    --surface-2: #f7f6f0;
    --ink: #12141a;
    --ink-2: #535965;
    --ink-3: #606674;
    --accent: #d4b272;
    --accent-soft: rgba(212,178,114,.14);
    --accent-ink: #74511a;
    --solid: #12141a;
    --on-solid: #ebd29d;
    --glass-shadow: 0 12px 32px rgba(15,23,42,.12);
    --radius-md: 8px;
    --radius-sm: 6px;
    color-scheme: light;
    font-family: "IBM Plex Sans", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif;
    font-size: 14.5px;
  }
  @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ${dark} } }
  :root[data-theme="dark"] { ${dark} }
  body .main { gap: 16px; }
  .app-header { padding-top: var(--safe-top); }
  @supports (-webkit-touch-callout: none) {
    @media (display-mode: standalone) { .app-header { padding-top: calc(var(--safe-top) + 8px); } }
  }
  .app-header, .mob-nav { background: var(--bg); backdrop-filter: none; }
  button.primary, button.primary:hover:not(:disabled) {
    color: var(--on-solid); background: var(--solid); border-color: transparent;
  }
  button.primary:hover:not(:disabled) { text-decoration: underline; }
  :focus-visible { outline: 2px solid var(--accent-ink); outline-offset: 2px; }
  .panel .section, .goal-box, .composer, .team-card, .team-intro .coast {
    background: transparent; border: none; border-radius: 8px;
    box-shadow: var(--glass-shadow); backdrop-filter: none;
  }
  .composer { background: var(--surface-2); }
  .team-intro .coast, .team-intro .coast h1 { color: var(--ink); }
  .team-intro .coast p { color: var(--ink-2); }
  .team-intro .coast small, .eyebrow { color: var(--accent-ink); font-weight: 650; }
  .team-intro .coast .art { opacity: .62; mask-image: linear-gradient(90deg, transparent 5%, black 88%); }
  .people button.person, #goal, #choices, button { border-radius: 8px; }
  #welcome { grid-column: 1 / -1; width: min(100%, 600px); margin: 4dvh auto 0; padding: clamp(18px, 5vw, 40px); }
  #welcome h1, .delivery h2 { line-height: 1.35; margin: 8px 0; text-wrap: balance; }
  #welcome p, .delivery p { margin: 8px 0; }
  #welcome button { margin-block: 16px; }
  .onboarding > :is(.team-intro, #quick-form, .stat-strip) { display: none; }
  .solo .team-path { display: none; }
  #reply-conflicts { grid-column: 1 / -1; }
  #decisions { border-inline-start: 3px solid var(--accent); }
  #decisions .row-item { gap: 12px; }
  #welcome summary, #prior-draft summary, .discussion summary { cursor: pointer; min-height: 44px; padding-block: 11px; color: var(--accent-ink); }
  .reading { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.8; }
  .delivery { scroll-margin-block: 145px 96px; padding: 20px; }
  .delivery .reading { margin-block: 16px; font-size: 16px; }
  .panel-list { display: grid; gap: 20px; min-width: 0; }
  .discussion, #connection-facts, #reply-conflicts { overflow-wrap: anywhere; min-width: 0; }
  @media (max-width: 959px) {
    #decisions { order: -1; }
    #paused-banner, #attention-jump, #reply-conflicts { order: -2; }
    #recent-section { order: 1; }
    #panel-inbox .stat-strip { order: 2; }
  }
  @media (max-width: 767px) { input, textarea, select { font-size: 16px !important; } }
`;
