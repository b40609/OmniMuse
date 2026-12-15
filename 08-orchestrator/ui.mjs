// Mobile-first private Tailscale operator UI for OmniMuse Orchestrator (P1 MVP).
// Strict SHA-256 CSP, 100dvh, >=16px inputs, >=44px touch targets, 0 horizontal overflow.

import { createHash } from 'node:crypto';

const css = `
  *, *::before, *::after { box-sizing: border-box; }
  html {
    background: #edf3f6;
    color: #112932;
    font: 16px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif;
    overscroll-behavior: contain;
    touch-action: pan-y;
    -webkit-overflow-scrolling: touch;
  }
  body {
    margin: 0;
    min-height: 100dvh;
    background: #edf3f6;
    color: #112932;
    overflow-x: clip;
    padding-bottom: max(24px, env(safe-area-inset-bottom));
  }
  .shell {
    width: min(100%, 960px);
    margin: 0 auto;
    padding: clamp(12px, 3vw, 24px);
    display: grid;
    gap: 16px;
  }
  .topbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 12px;
    border-bottom: 1px solid #c5d5db;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 20px;
    font-weight: 700;
    letter-spacing: -.4px;
  }
  .brand svg { color: #00605e; flex-shrink: 0; }
  .top-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  a.nav-link, button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 44px;
    padding: 10px 14px;
    border-radius: 8px;
    font: inherit;
    font-size: 15px;
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;
    border: 1px solid transparent;
    transition: opacity .15s ease;
  }
  a.nav-link {
    background: #ffffff;
    color: #112932;
    border-color: #c5d5db;
  }
  button.primary { background: #00605e; color: #ffffff; }
  button.secondary { background: #ffffff; color: #112932; border-color: #9fb6be; }
  button.danger { background: #a32221; color: #ffffff; }
  button.warn { background: #9a5b00; color: #ffffff; }
  button:disabled { opacity: .6; cursor: not-allowed; }
  :focus-visible { outline: 3px solid #0675b2; outline-offset: 2px; }

  #alerts { display: grid; gap: 8px; }
  .alert {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border-radius: 10px;
    border: 1px solid #d9a0a0;
    background: #fdf2f2;
    color: #7d1919;
    font-size: 15px;
  }
  .alert.warn-banner {
    border-color: #e0bf8a;
    background: #fff8eb;
    color: #704200;
  }
  .alert button {
    min-height: 36px;
    padding: 4px 10px;
    font-size: 14px;
    background: transparent;
    color: inherit;
    border-color: currentColor;
    flex-shrink: 0;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: 16px;
  }
  .card {
    background: #ffffff;
    border: 1px solid #c5d5db;
    border-radius: 10px;
    padding: 16px;
    box-shadow: 0 1px 2px rgba(17, 41, 50, .06);
    min-width: 0;
  }
  .card h2 {
    margin: 0 0 12px;
    font-size: 18px;
    line-height: 1.3;
  }
  .worker-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
  }
  .worker-name { font-weight: 700; font-size: 16px; }
  .meta { color: #455d66; font-size: 14px; margin: 4px 0; word-break: break-word; }
  .pill {
    display: inline-flex;
    align-items: center;
    padding: 2px 10px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 650;
    background: #e5eff3;
    color: #112932;
  }
  .pill.ok { background: #e3f5ec; color: #146c43; }
  .pill.warn { background: #fff1d6; color: #9a5b00; }
  .pill.err { background: #fde6e6; color: #a32221; }

  .btn-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 10px;
  }
  .btn-row button { flex: 1 1 auto; }

  form.task-form { display: grid; gap: 12px; }
  .field-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 12px;
  }
  label { display: grid; gap: 6px; font-weight: 600; font-size: 15px; }
  input, textarea, select {
    width: 100%;
    min-height: 44px;
    padding: 10px 12px;
    border: 1px solid #708890;
    border-radius: 8px;
    background: #ffffff;
    color: #112932;
    font: inherit;
    font-size: 16px;
  }
  textarea { min-height: 92px; resize: vertical; }
  .check-line {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    font-weight: 500;
  }
  .check-line input[type="checkbox"] {
    width: 20px;
    height: 20px;
    min-height: 20px;
    margin: 0;
  }

  .preview-box {
    background: #f5f9fb;
    border: 1px solid #c5d5db;
    border-radius: 8px;
    padding: 12px;
    font-size: 14px;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .task-list { display: grid; gap: 12px; }
  .task-item {
    border: 1px solid #c5d5db;
    border-radius: 10px;
    padding: 14px;
    background: #fafcfd;
    display: grid;
    gap: 8px;
  }
  .task-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-start;
    gap: 8px;
  }
  .task-title { font-weight: 700; font-size: 16px; word-break: break-word; }
  .attempt-list {
    display: grid;
    gap: 6px;
    padding-left: 10px;
    border-left: 3px solid #c5d5db;
    font-size: 14px;
  }
  .summary-box {
    background: #eef6f6;
    border: 1px solid #b5d2d1;
    border-radius: 8px;
    padding: 10px 12px;
    font-size: 14px;
    white-space: pre-wrap;
    word-break: break-word;
    margin: 0;
  }
  .handoff-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    margin-top: 4px;
  }
  fieldset.seg-group {
    border: 0;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  fieldset.seg-group legend {
    padding: 0;
    font-weight: 600;
    font-size: 15px;
    margin-bottom: 2px;
  }
  .seg-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .seg-opt {
    position: relative;
    display: inline-flex;
    flex: 1 1 auto;
  }
  .seg-opt input[type="radio"] {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
    min-height: 1px;
    pointer-events: none;
  }
  .seg-opt span {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    min-height: 44px;
    padding: 8px 12px;
    border-radius: 8px;
    border: 1px solid #9fb6be;
    background: #ffffff;
    color: #112932;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    text-align: center;
  }
  .seg-opt input[type="radio"]:checked + span {
    background: #00605e;
    border-color: #00605e;
    color: #ffffff;
  }
  .seg-opt input[type="radio"]:focus-visible + span {
    outline: 3px solid #0675b2;
    outline-offset: 2px;
  }

  #toast {
    position: fixed;
    left: 50%;
    bottom: max(18px, env(safe-area-inset-bottom));
    transform: translateX(-50%);
    background: #112932;
    color: #ffffff;
    padding: 10px 18px;
    border-radius: 999px;
    font-size: 15px;
    font-weight: 600;
    opacity: 0;
    pointer-events: none;
    transition: opacity .2s ease;
    z-index: 20;
    max-width: calc(100vw - 32px);
    text-align: center;
  }
  #toast.show { opacity: 1; }
  .hidden { display: none; }
`;

const js = `
  const $ = id => document.getElementById(id);
  const alertsEl = $('alerts');
  const workersEl = $('workers');
  const attentionEl = $('attention-list');
  const nativeBindingsEl = $('native-bindings');
  const pairOutputEl = $('pair-output');
  const tasksEl = $('tasks');
  const eventsEl = $('events');
  const previewEl = $('route-preview');
  const pauseBtn = $('toggle-pause');
  const toastEl = $('toast');

  let currentSummary = null;
  let toastTimer = null;

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2000);
  }

  function pushAlert(message, warn = false) {
    while (alertsEl.children.length >= 2) alertsEl.firstElementChild.remove();
    const div = document.createElement('div');
    div.className = warn ? 'alert warn-banner' : 'alert';
    div.setAttribute('role', 'alert');
    const span = document.createElement('span');
    span.textContent = message;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '關閉';
    btn.addEventListener('click', () => div.remove());
    div.append(span, btn);
    alertsEl.append(div);
  }

  async function api(path, method = 'GET', body = null) {
    const opts = {
      method,
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      headers: {},
    };
    if (body !== null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch('/operator/api' + path, opts);
    const data = await res.json().catch(() => ({ ok: false, message: '回應格式錯誤' }));
    if (!res.ok) {
      const detail = data?.details?.reasons?.join(', ') || data?.details?.blockedReasons?.join(', ');
      throw new Error(detail ? data.message + '（' + detail + '）' : (data.message || 'HTTP ' + res.status));
    }
    return data;
  }

  function pillClass(status) {
    if (['available', 'done', 'ok'].includes(status)) return 'pill ok';
    if (['exhausted', 'failed', 'blocked', 'stop_unknown'].includes(status)) return 'pill err';
    if (['stop_requested', 'timed_out', 'queued', 'dispatched', 'in_progress'].includes(status)) return 'pill warn';
    return 'pill';
  }

  function renderAttention(attention) {
    attentionEl.textContent = '';
    if (!attention || attention.totalItems === 0) {
      const ok = document.createElement('div');
      ok.className = 'meta';
      ok.textContent = '目前沒有需要你拍板的待決事項。';
      attentionEl.append(ok);
      return;
    }

    for (const q of attention.questions || []) {
      const box = document.createElement('div');
      box.className = 'task-item';
      const head = document.createElement('div');
      head.className = 'task-head';
      const title = document.createElement('div');
      title.className = 'task-title';
      title.textContent = '【工作者提問】' + q.title + ' (' + q.worker + ')';
      const pill = document.createElement('span');
      pill.className = 'pill warn';
      pill.textContent = 'waiting_input';
      head.append(title, pill);

      const qText = document.createElement('div');
      qText.textContent = q.question;

      const ansInput = document.createElement('input');
      ansInput.type = 'text';
      ansInput.placeholder = '輸入回覆讓原任務接續執行…';

      const row = document.createElement('div');
      row.className = 'btn-row';
      for (const opt of q.options || []) {
        const ob = document.createElement('button');
        ob.type = 'button';
        ob.className = 'secondary';
        ob.textContent = '選：' + opt;
        ob.addEventListener('click', () => { ansInput.value = opt; });
        row.append(ob);
      }
      const sendBtn = document.createElement('button');
      sendBtn.type = 'button';
      sendBtn.className = 'primary';
      sendBtn.textContent = '送出回覆並接續原任務';
      sendBtn.addEventListener('click', async () => {
        const val = ansInput.value.trim();
        if (!val) return pushAlert('請先輸入回覆內容');
        try {
          await api('/tasks/' + encodeURIComponent(q.taskId) + '/answer', 'POST', {
            requestId: q.requestId, answer: val,
          });
          showToast('已送出答覆，原任務將接續執行');
          await refresh();
        } catch (err) { pushAlert(err.message); }
      });
      row.append(sendBtn);
      box.append(head, qText, ansInput, row);
      attentionEl.append(box);
    }

    for (const s of attention.stopConfirmations || []) {
      const box = document.createElement('div');
      box.className = 'task-item';
      const head = document.createElement('div');
      head.className = 'task-head';
      const title = document.createElement('div');
      title.className = 'task-title';
      title.textContent = '【待確認停止】' + s.title + ' (' + s.worker + ')';
      const pill = document.createElement('span');
      pill.className = 'pill err';
      pill.textContent = s.stopState;
      head.append(title, pill);
      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.textContent = '任務 ' + s.taskId + ' · 原因：' + (s.stopReason || 'operator-stop');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'primary';
      btn.textContent = '確認已安全停止';
      btn.addEventListener('click', async () => {
        try {
          await api('/tasks/' + encodeURIComponent(s.taskId) + '/stop-confirm', 'POST', {
            attemptId: s.attemptId, confirmed: true, uncertainExternalAction: false, progressShareable: true,
          });
          showToast('已確認停止');
          await refresh();
        } catch (err) { pushAlert(err.message); }
      });
      box.append(head, meta, btn);
      attentionEl.append(box);
    }

    for (const lim of attention.providerLimits || []) {
      const box = document.createElement('div');
      box.className = 'task-item';
      const head = document.createElement('div');
      head.className = 'task-head';
      const title = document.createElement('div');
      title.className = 'task-title';
      title.textContent = '【額度限流歸併】' + lim.label + ' (' + lim.worker + ')';
      const pill = document.createElement('span');
      pill.className = 'pill err';
      pill.textContent = '影響 ' + lim.affectedCount + ' 筆';
      head.append(title, pill);
      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.textContent = '原因：' + lim.reason + (lim.affectedTaskIds.length ? ' · 任務：' + lim.affectedTaskIds.join(', ') : '');
      box.append(head, meta);
      attentionEl.append(box);
    }
  }

  function renderNativeBindings(bindings) {
    nativeBindingsEl.textContent = '';
    if (!bindings || !bindings.length) {
      const empty = document.createElement('div');
      empty.className = 'meta';
      empty.textContent = '尚未建立原生 Muse 綁定（現有 Paperclip 通道仍照常運作）。';
      nativeBindingsEl.append(empty);
      return;
    }
    for (const b of bindings.slice(0, 6)) {
      const row = document.createElement('div');
      row.className = 'task-item';
      const head = document.createElement('div');
      head.className = 'task-head';
      const title = document.createElement('div');
      title.className = 'task-title';
      title.textContent = b.workerLabel + ' (' + b.workerId + ') · gen ' + b.generation;
      const pill = document.createElement('span');
      pill.className = pillClass(b.status === 'ready' ? 'available' : b.status === 'revoked' ? 'exhausted' : 'queued');
      pill.textContent = b.status + (b.backgroundReplyVerified ? ' · 背景已驗' : '');
      head.append(title, pill);
      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.textContent = 'bindingId: ' + b.bindingId + (b.doorbellEmail ? ' · 門鈴: ' + b.doorbellEmail : '') +
        (b.lastSignalAt ? ' · 最後訊號: ' + b.lastSignalAt : '');
      row.append(head, meta);
      if (b.status !== 'revoked') {
        const revBtn = document.createElement('button');
        revBtn.type = 'button';
        revBtn.className = 'danger';
        revBtn.textContent = '撤權並發出 410 停鉤';
        revBtn.addEventListener('click', async () => {
          try {
            await api('/native/bindings/' + encodeURIComponent(b.bindingId) + '/revoke', 'POST', { reason: 'operator-ui-revoke' });
            showToast('已撤銷 ' + b.workerId + ' gen ' + b.generation);
            await refresh();
          } catch (err) { pushAlert(err.message); }
        });
        row.append(revBtn);
      }
      nativeBindingsEl.append(row);
    }
  }

  function renderWorkers(summary) {
    workersEl.textContent = '';
    const order = ['omi', 'muse-trial', 't3'];
    for (const id of order) {
      const w = summary.workers[id];
      if (!w) continue;
      const card = document.createElement('article');
      card.className = 'card';

      const head = document.createElement('div');
      head.className = 'worker-head';
      const name = document.createElement('span');
      name.className = 'worker-name';
      name.textContent = w.label + ' (' + w.id + ')';
      const badge = document.createElement('span');
      badge.className = pillClass(w.providerQuota.status);
      badge.textContent = '額度：' + w.providerQuota.status;
      head.append(name, badge);

      const m1 = document.createElement('div');
      m1.className = 'meta';
      m1.textContent = '今日已派 ' + w.dailyUsed + ' / 上限 ' + w.selfBudget.dailyTaskCap + ' · 進行中 ' + w.activeAttempts;

      const m2 = document.createElement('div');
      m2.className = 'meta';
      m2.textContent = '授權：' + (w.grantActive && !w.revoked ? '有效' : '已撤回') + ' · 通道：' + w.channel;

      const row = document.createElement('div');
      row.className = 'btn-row';
      for (const [label, q] of [['標記可用', 'available'], ['標記耗盡', 'exhausted'], ['恢復未知', 'unknown']]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = q === 'exhausted' ? 'warn' : 'secondary';
        b.textContent = label;
        b.addEventListener('click', async () => {
          try {
            await api('/workers/' + encodeURIComponent(id) + '/quota', 'POST', { status: q, reason: 'operator-ui' });
            showToast(id + ' 額度已設為 ' + q);
            await refresh();
          } catch (err) { pushAlert(err.message); }
        });
        row.append(b);
      }

      card.append(head, m1, m2, row);
      workersEl.append(card);
    }
  }

  function renderTasks(tasks) {
    tasksEl.textContent = '';
    if (!tasks.length) {
      const empty = document.createElement('div');
      empty.className = 'meta';
      empty.textContent = '目前台帳尚無任務。';
      tasksEl.append(empty);
      return;
    }
    for (const task of tasks) {
      const cur = task.attempts.find(a => a.attemptId === task.currentAttemptId) || task.attempts[task.attempts.length - 1];
      const item = document.createElement('article');
      item.className = 'task-item';

      const head = document.createElement('div');
      head.className = 'task-head';
      const title = document.createElement('div');
      title.className = 'task-title';
      title.textContent = task.title + ' [' + task.taskId + ']';
      const badge = document.createElement('span');
      badge.className = pillClass(task.status);
      badge.textContent = task.status + ' · ' + (cur?.worker || '-');
      head.append(title, badge);

      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.textContent = '分類：' + task.kind + ' · 優先：' + task.priority +
        ' · 信任：' + (task.sourceTrust || 'owner') +
        ' · 嘗試：' + task.attempts.length + ' · 停止狀態：' + (cur?.stopState || 'none') +
        (task.parentTaskId ? ' · 父單：' + task.parentTaskId : '') +
        (task.contextSlice?.sliceCount ? ' · 記憶切片 ' + task.contextSlice.sliceCount + ' 段' : '');

      const attemptsDiv = document.createElement('div');
      attemptsDiv.className = 'attempt-list';
      for (const a of task.attempts) {
        const line = document.createElement('div');
        line.textContent = a.attemptId + ' → ' + a.worker + ' [' + a.status + ' / stop=' + a.stopState + ']' +
          (a.externalRef?.identifier ? ' (' + a.externalRef.identifier + ':' + (a.externalRef.status || '') + ')' : '');
        attemptsDiv.append(line);
      }

      item.append(head, meta, attemptsDiv);

      if (cur?.summary) {
        const sumBox = document.createElement('pre');
        sumBox.className = 'summary-box';
        sumBox.textContent = cur.summary;
        item.append(sumBox);
      }

      if (cur && task.status !== 'done' && task.status !== 'cancelled') {
        const actions = document.createElement('div');
        actions.className = 'handoff-bar';

        const stopReqBtn = document.createElement('button');
        stopReqBtn.type = 'button';
        stopReqBtn.className = 'secondary';
        stopReqBtn.textContent = '要求原執行停止';
        stopReqBtn.addEventListener('click', async () => {
          try {
            await api('/tasks/' + encodeURIComponent(task.taskId) + '/stop-request', 'POST', { attemptId: cur.attemptId, reason: 'operator-ui' });
            showToast('已送出停止要求');
            await refresh();
          } catch (err) { pushAlert(err.message); }
        });

        const stopOkBtn = document.createElement('button');
        stopOkBtn.type = 'button';
        stopOkBtn.className = 'secondary';
        stopOkBtn.textContent = '確認已停止';
        stopOkBtn.addEventListener('click', async () => {
          try {
            await api('/tasks/' + encodeURIComponent(task.taskId) + '/stop-confirm', 'POST', {
              attemptId: cur.attemptId, confirmed: true, uncertainExternalAction: false, progressShareable: true,
            });
            showToast('已確認原執行安全停止');
            await refresh();
          } catch (err) { pushAlert(err.message); }
        });

        let selectedTarget = cur.worker === 'omi' ? 'muse-trial' : 'omi';
        const targetGroup = document.createElement('div');
        targetGroup.className = 'seg-row';
        targetGroup.setAttribute('role', 'radiogroup');
        targetGroup.setAttribute('aria-label', '選擇交接目標');
        for (const w of ['omi', 'muse-trial', 't3']) {
          const lbl = document.createElement('label');
          lbl.className = 'seg-opt';
          const radio = document.createElement('input');
          radio.type = 'radio';
          radio.name = 'handoff-target-' + task.taskId;
          radio.value = w;
          if (w === selectedTarget) radio.checked = true;
          radio.addEventListener('change', () => { if (radio.checked) selectedTarget = w; });
          const span = document.createElement('span');
          span.textContent = '目標：' + w;
          lbl.append(radio, span);
          targetGroup.append(lbl);
        }

        const handoffBtn = document.createElement('button');
        handoffBtn.type = 'button';
        handoffBtn.className = 'primary';
        handoffBtn.textContent = '核准交接';
        handoffBtn.addEventListener('click', async () => {
          try {
            await api('/tasks/' + encodeURIComponent(task.taskId) + '/handoff', 'POST', {
              to: selectedTarget, reason: 'operator-ui-handoff',
            });
            showToast('已交接至 ' + selectedTarget);
            await refresh();
          } catch (err) { pushAlert('交接被守衛攔截：' + err.message); }
        });

        const freezeBtn = document.createElement('button');
        freezeBtn.type = 'button';
        freezeBtn.className = 'warn';
        freezeBtn.textContent = '凍結任務樹';
        freezeBtn.addEventListener('click', async () => {
          try {
            const res = await api('/tasks/' + encodeURIComponent(task.taskId) + '/freeze-tree', 'POST', { reason: 'operator-ui-freeze-tree' });
            showToast('已凍結整樹 ' + res.frozen.length + ' 筆任務');
            await refresh();
          } catch (err) { pushAlert(err.message); }
        });

        actions.append(stopReqBtn, stopOkBtn, freezeBtn, targetGroup, handoffBtn);
        item.append(actions);
      }

      tasksEl.append(item);
    }
  }

  function renderEvents(events) {
    eventsEl.textContent = events.slice().reverse().slice(0, 12)
      .map(e => e.at + ' | ' + e.type + ' | ' + JSON.stringify(e))
      .join('\\n') || '尚無稽核事件。';
  }

  async function refresh() {
    try {
      const [statusData, tasksData, eventsData] = await Promise.all([
        api('/status'),
        api('/tasks'),
        api('/events?limit=20'),
      ]);
      currentSummary = statusData;
      $('summary-line').textContent =
        '狀態：' + (statusData.paused.active ? '已全面暫停（' + statusData.paused.reason + '）' : '運作中') +
        ' · 總任務 ' + statusData.counts.total +
        ' · 排隊 ' + statusData.counts.queued +
        ' · 進行中 ' + statusData.counts.in_progress +
        ' · 待決停止 ' + statusData.pendingStopConfirm;
      pauseBtn.textContent = statusData.paused.active ? '恢復派工' : '暫停全部派工';
      pauseBtn.className = statusData.paused.active ? 'primary' : 'danger';
      renderAttention(statusData.attention);
      renderNativeBindings(statusData.nativeBindings || []);
      renderWorkers(statusData);
      renderTasks(tasksData.tasks || []);
      renderEvents(eventsData.events || []);
    } catch (err) {
      pushAlert('無法載入台帳：' + err.message);
    }
  }

  function formPayload() {
    const f = $('task-form');
    return {
      title: f.elements.title.value.trim(),
      prompt: f.elements.prompt.value.trim(),
      project: f.elements.project.value.trim() || null,
      projectPath: f.elements.projectPath.value.trim() || null,
      kind: f.elements.kind.value,
      requestedTarget: f.elements.target.value,
      priority: f.elements.priority.value,
      live: f.elements.live.checked,
    };
  }

  $('preview-btn').addEventListener('click', async () => {
    try {
      const data = await api('/route', 'POST', formPayload());
      previewEl.classList.remove('hidden');
      previewEl.textContent = JSON.stringify({
        allowed: data.decision.allowed,
        target: data.decision.target,
        kind: data.decision.kind,
        routeReason: data.decision.routeReason,
        fallbackFrom: data.decision.fallbackFrom,
        blockedReasons: data.decision.blockedReasons,
        memorySlices: data.contextSlice.sliceCount,
        memoryChars: data.contextSlice.totalChars,
      }, null, 2);
      showToast('已完成路由試算');
    } catch (err) { pushAlert(err.message); }
  });

  $('task-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const btn = $('submit-btn');
    btn.disabled = true;
    try {
      const res = await api('/tasks', 'POST', formPayload());
      $('task-form').reset();
      previewEl.classList.add('hidden');
      showToast('已建立 ' + res.task.taskId + ' → ' + res.attempt.worker);
      await refresh();
    } catch (err) {
      pushAlert('派單失敗：' + err.message);
    } finally {
      btn.disabled = false;
    }
  });

  pauseBtn.addEventListener('click', async () => {
    try {
      if (currentSummary?.paused?.active) {
        await api('/resume', 'POST', {});
        showToast('已恢復派工');
      } else {
        await api('/pause', 'POST', { reason: 'operator-emergency-pause' });
        pushAlert('已啟動全域暫停，所有新派工與交接均已鎖止。', true);
      }
      await refresh();
    } catch (err) { pushAlert(err.message); }
  });

  async function createNativePairing(workerId, workerLabel, doorbellEmail) {
    try {
      const res = await api('/native/pair', 'POST', { workerId, workerLabel, doorbellEmail });
      pairOutputEl.classList.remove('hidden');
      pairOutputEl.textContent = res.setupInstruction;
      showToast('已產生 ' + workerId + ' 原生配對指令（10 分鐘內有效）');
      await refresh();
    } catch (err) { pushAlert('配對產生失敗：' + err.message); }
  }

  $('pair-mochi-btn').addEventListener('click', () => createNativePairing('muse-trial', '非主力麻糬', 'omnimuse-mochi@muse.ai'));
  $('pair-omi-btn').addEventListener('click', () => createNativePairing('omi', '主力 Omi', 'ibd@muse.ai'));

  $('sync-btn').addEventListener('click', async () => {
    const btn = $('sync-btn');
    btn.disabled = true;
    try {
      const res = await api('/sync', 'POST', {});
      showToast('已同步遠端：檢查 ' + res.checked + ' 筆，更新 ' + res.updated + ' 筆');
      await refresh();
    } catch (err) {
      pushAlert('遠端同步失敗：' + err.message);
    } finally {
      btn.disabled = false;
    }
  });

  $('refresh-btn').addEventListener('click', () => refresh().then(() => showToast('已刷新台帳')));
  refresh();
`;

const hash = value => "'sha256-" + createHash('sha256').update(value).digest('base64') + "'";

export const ORCHESTRATOR_UI_HEADERS = Object.freeze({
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'none'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; img-src data:; style-src " +
    hash(css) + '; script-src ' + hash(js),
});

export const ORCHESTRATOR_UI_HTML = `<!doctype html>
<html lang="zh-Hant-TW">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>OmniMuse Orchestrator · 調度控制台</title>
<link rel="icon" href="data:,">
<style>${css}</style>
</head>
<body>
<main class="shell">
  <header class="topbar">
    <div class="brand">
      <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
        <path d="M24 14 13 25a6 6 0 0 1-8-9L17 4a8 8 0 0 1 11 11L15 28M11 18l9-9a2 2 0 0 1 3 3L13 22"
              fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
      </svg>
      <span>OmniMuse Orchestrator</span>
    </div>
    <div class="top-actions">
      <a class="nav-link" href="/operator">Paperclip 登入</a>
      <button id="sync-btn" type="button" class="secondary">同步遠端進度</button>
      <button id="refresh-btn" type="button" class="secondary">重新整理</button>
      <button id="toggle-pause" type="button" class="danger">暫停全部派工</button>
    </div>
  </header>

  <div id="alerts" aria-live="polite"></div>

  <section class="card">
    <h2>待你拍板（Attention Inbox）</h2>
    <div id="attention-list" class="task-list"></div>
  </section>

  <section class="card">
    <h2>系統狀態總覽</h2>
    <div id="summary-line" class="meta">讀取中…</div>
  </section>

  <section class="card">
    <h2>OmniMuse Native 原生連線（去 Paperclip 雙軌）</h2>
    <div class="btn-row">
      <button id="pair-mochi-btn" type="button" class="secondary">產生麻糬原生配對指令</button>
      <button id="pair-omi-btn" type="button" class="secondary">產生 Omi 原生配對指令</button>
    </div>
    <pre id="pair-output" class="preview-box hidden"></pre>
    <div id="native-bindings" class="task-list"></div>
  </section>

  <section id="workers" class="grid" aria-label="執行者狀態"></section>

  <section class="card">
    <h2>建立任務與自動分派</h2>
    <form id="task-form" class="task-form">
      <label>任務標題
        <input type="text" name="title" placeholder="例如：整理每日報告或修復單元測試" required maxlength="160">
      </label>
      <label>任務指示
        <textarea name="prompt" placeholder="寫明目標、限制與驗收條件" required></textarea>
      </label>
      <div class="field-row">
        <label>專案名稱（記憶切片匹配）
          <input type="text" name="project" placeholder="OmniMuse" maxlength="80">
        </label>
        <label>本機專案路徑（T3 程式任務必填）
          <input type="text" name="projectPath" placeholder="C:/Users/user/Desktop/OmniMuse" maxlength="260">
        </label>
      </div>
      <fieldset class="seg-group">
        <legend>任務類型</legend>
        <div class="seg-row">
          <label class="seg-opt"><input type="radio" name="kind" value="auto" checked><span>自動判斷</span></label>
          <label class="seg-opt"><input type="radio" name="kind" value="background"><span>背景雜務</span></label>
          <label class="seg-opt"><input type="radio" name="kind" value="code"><span>程式開發</span></label>
          <label class="seg-opt"><input type="radio" name="kind" value="personal"><span>個人決策</span></label>
        </div>
      </fieldset>
      <fieldset class="seg-group">
        <legend>目標執行者</legend>
        <div class="seg-row">
          <label class="seg-opt"><input type="radio" name="target" value="auto" checked><span>自動分流</span></label>
          <label class="seg-opt"><input type="radio" name="target" value="muse-trial"><span>非主力麻糬</span></label>
          <label class="seg-opt"><input type="radio" name="target" value="omi"><span>主力 Omi</span></label>
          <label class="seg-opt"><input type="radio" name="target" value="t3"><span>PC T3</span></label>
        </div>
      </fieldset>
      <fieldset class="seg-group">
        <legend>優先級</legend>
        <div class="seg-row">
          <label class="seg-opt"><input type="radio" name="priority" value="medium" checked><span>medium</span></label>
          <label class="seg-opt"><input type="radio" name="priority" value="high"><span>high</span></label>
          <label class="seg-opt"><input type="radio" name="priority" value="critical"><span>critical</span></label>
          <label class="seg-opt"><input type="radio" name="priority" value="low"><span>low</span></label>
        </div>
      </fieldset>
      <label class="check-line">
        <input type="checkbox" name="live">
        <span>立即真實派單（不勾選則僅寫入台帳安全預演）</span>
      </label>
      <div class="btn-row">
        <button id="preview-btn" type="button" class="secondary">試算路由與記憶切片</button>
        <button id="submit-btn" type="submit" class="primary">建立並自動分派</button>
      </div>
      <pre id="route-preview" class="preview-box hidden"></pre>
    </form>
  </section>

  <section class="card">
    <h2>統一任務台帳與安全交接</h2>
    <div id="tasks" class="task-list"></div>
  </section>

  <section class="card">
    <h2>最近稽核事件</h2>
    <pre id="events" class="preview-box"></pre>
  </section>
</main>
<div id="toast" role="status" aria-live="polite"></div>
<script>${js}</script>
</body>
</html>`;

export function renderOrchestratorPage(res) {
  res.writeHead(200, ORCHESTRATOR_UI_HEADERS);
  res.end(ORCHESTRATOR_UI_HTML);
}
