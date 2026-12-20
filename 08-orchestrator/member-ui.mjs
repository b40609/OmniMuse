// OmniMuse Member Portal (/app) — Operate-grade mobile + desktop WebApp for invited friends.
// Zero external dependencies, strict SHA-256 CSP, 100dvh, >=16px inputs, >=44px touch targets,
// isolated workspace (tasks, private notes, own native Muse pairing, mutual lending grants, break-glass consent & audit).

import { reviewScript, roomCss } from './collaboration-ui.mjs';
import { dispatchScript } from './dispatch-ui.mjs';
import { coast, coastCss, mark, personScript, portraits } from './coast.mjs';
import { createHash } from 'node:crypto';

const css = `
  :root {
    --bg: #f7f4ee;
    --surface: #ffffff;
    --surface-2: #faf8f4;
    --border: #e9e5dc;
    --border-strong: #cdc7bf;
    --ink: #151c32;
    --ink-2: #434c61;
    --ink-3: #64697a;
    --accent: #1e47b8;
    --accent-hover: #193e9a;
    --accent-soft: #e8edfa;
    --accent-ink: #193e9a;
    --ok: #15803d;
    --ok-soft: #e6f6ec;
    --warn: #b45309;
    --warn-soft: #fef3dc;
    --err: #c81e1e;
    --err-soft: #fde8e8;
    --shadow-sm: 0 1px 2px rgba(15, 27, 36, .05);
    --shadow-md: 0 6px 20px rgba(15, 27, 36, .08);
    --radius-sm: 8px;
    --radius-md: 12px;
    --nav-h: 64px;
    color-scheme: light dark;
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --bg: #0b1015;
      --surface: #121922;
      --surface-2: #18222e;
      --border: #243242;
      --border-strong: #35475c;
      --ink: #eef4f8;
      --ink-2: #9db0c2;
      --ink-3: #74889c;
      --accent: #14b8a6;
      --accent-hover: #2dd4bf;
      --accent-soft: rgba(20, 184, 166, .14);
      --accent-ink: #5eead4;
      --ok: #22c55e;
      --ok-soft: rgba(34, 197, 94, .15);
      --warn: #f59e0b;
      --warn-soft: rgba(245, 158, 11, .16);
      --err: #f87171;
      --err-soft: rgba(248, 113, 113, .16);
      --shadow-sm: 0 1px 2px rgba(0, 0, 0, .25);
      --shadow-md: 0 10px 28px rgba(0, 0, 0, .4);
    }
  }
  :root[data-theme="dark"] {
    --bg: #0b1015;
    --surface: #121922;
    --surface-2: #18222e;
    --border: #243242;
    --border-strong: #35475c;
    --ink: #eef4f8;
    --ink-2: #9db0c2;
    --ink-3: #74889c;
    --accent: #14b8a6;
    --accent-hover: #2dd4bf;
    --accent-soft: rgba(20, 184, 166, .14);
    --accent-ink: #5eead4;
    --ok: #22c55e;
    --ok-soft: rgba(34, 197, 94, .15);
    --warn: #f59e0b;
    --warn-soft: rgba(245, 158, 11, .16);
    --err: #f87171;
    --err-soft: rgba(248, 113, 113, .16);
    --shadow-sm: 0 1px 2px rgba(0, 0, 0, .25);
    --shadow-md: 0 10px 28px rgba(0, 0, 0, .4);
  }
  *, *::before, *::after { box-sizing: border-box; }
  html {
    background: var(--bg);
    color: var(--ink);
    font: 15px/1.55 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;
    overscroll-behavior: contain;
    touch-action: pan-y;
    -webkit-overflow-scrolling: touch;
    -webkit-font-smoothing: antialiased;
  }
  body {
    margin: 0;
    min-height: 100dvh;
    background: var(--bg);
    color: var(--ink);
    overflow-x: clip;
    padding-bottom: calc(var(--nav-h) + max(20px, env(safe-area-inset-bottom)));
  }
  .num { font-variant-numeric: tabular-nums; }
  [hidden], .hidden { display: none !important; }
  .app-header {
    position: sticky;
    top: 0;
    z-index: 20;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
  }
  .header-inner {
    max-width: 920px;
    margin: 0 auto;
    padding: 10px 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .brand-mark {
    width: 32px; height: 32px; border-radius: var(--radius-sm);
    background: var(--accent-soft); color: var(--accent-ink);
    display: grid; place-items: center; flex-shrink: 0;
  }
  .brand-title { font-size: 15px; font-weight: 700; letter-spacing: -.01em; line-height: 1.2; }
  .brand-sub { font-size: 12px; color: var(--ink-2); display: flex; align-items: center; gap: 6px; margin-top: 2px; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--ok); display: inline-block; flex-shrink: 0; }
  .header-tools { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .desk-tabs { display: none; max-width: 920px; margin: 0 auto; padding: 0 14px; gap: 4px; border-top: 1px solid var(--border); }
  .desk-tab {
    background: transparent; border: 0; border-bottom: 2px solid transparent; border-radius: 0;
    padding: 10px 14px; min-height: 44px; color: var(--ink-2); font-size: 14px; font-weight: 600;
    display: inline-flex; align-items: center; gap: 6px; cursor: pointer;
  }
  .desk-tab[aria-selected="true"] { color: var(--accent-ink); border-bottom-color: var(--accent); }
  .mob-nav {
    position: fixed; left: 0; right: 0; bottom: 0; z-index: 30;
    background: var(--surface); border-top: 1px solid var(--border);
    padding: 6px 6px max(6px, env(safe-area-inset-bottom));
    display: grid; grid-template-columns: repeat(5, 1fr); gap: 2px;
  }
  .mob-tab {
    background: transparent; color: var(--ink-2); border: 0; border-radius: var(--radius-sm);
    min-height: 48px; padding: 4px 2px; display: flex; flex-direction: column;
    align-items: center; justify-content: center; gap: 3px; font-size: 11px; font-weight: 600; position: relative;
  }
  .mob-tab[aria-selected="true"] { color: var(--accent-ink); background: var(--accent-soft); }
  .badge {
    display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px;
    padding: 0 5px; border-radius: 999px; background: var(--err); color: #fff; font-size: 11px; font-weight: 700;
  }
  .mob-tab .badge { position: absolute; top: 4px; right: 14%; }
  @media (min-width: 760px) {
    body { padding-bottom: 40px; }
    .mob-nav { display: none; }
    .desk-tabs { display: flex; }
  }
  .main { max-width: 920px; margin: 0 auto; padding: 16px; display: grid; gap: 16px; }
  .panel { display: grid; gap: 16px; }
  .panel[hidden] { display: none; }
  .auth-wrap { max-width: 480px; margin: 24px auto; width: 100%; display: grid; gap: 14px; }
  .section {
    background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md);
    box-shadow: var(--shadow-sm); overflow: hidden;
  }
  .sec-head {
    padding: 14px 16px; border-bottom: 1px solid var(--border);
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  }
  .sec-title { margin: 0; font-size: 15px; font-weight: 700; }
  .sec-sub { font-size: 12px; color: var(--ink-2); }
  .sec-body { padding: 16px; display: grid; gap: 12px; }
  .stat-strip {
    display: grid; grid-template-columns: repeat(2, 1fr); gap: 1px;
    background: var(--border); border: 1px solid var(--border); border-radius: var(--radius-md); overflow: hidden;
  }
  @media (min-width: 600px) { .stat-strip { grid-template-columns: repeat(4, 1fr); } }
  .stat-cell { background: var(--surface); padding: 12px 14px; display: grid; gap: 2px; }
  .stat-label { font-size: 12px; color: var(--ink-2); font-weight: 600; }
  .stat-val { font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .row-list { display: grid; }
  .row-item { padding: 14px 16px; border-bottom: 1px solid var(--border); display: grid; gap: 8px; }
  .row-item:last-child { border-bottom: 0; }
  .row-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
  .row-title { font-size: 15px; font-weight: 650; word-break: break-word; }
  .row-meta { font-size: 12.5px; color: var(--ink-2); word-break: break-word; }
  .pill {
    display: inline-flex; align-items: center; padding: 3px 9px; border-radius: 999px;
    font-size: 12px; font-weight: 650; background: var(--surface-2); color: var(--ink-2); white-space: nowrap;
  }
  .pill.ok { background: var(--ok-soft); color: var(--ok); }
  .pill.warn { background: var(--warn-soft); color: var(--warn); }
  .pill.err { background: var(--err-soft); color: var(--err); }
  .pill.accent { background: var(--accent-soft); color: var(--accent-ink); }
  button {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    min-height: 44px; padding: 0 14px; border-radius: var(--radius-sm);
    font: inherit; font-size: 14px; font-weight: 600; line-height: 1; cursor: pointer;
    border: 1px solid var(--border-strong); background: var(--surface); color: var(--ink); white-space: nowrap;
  }
  button:hover:not(:disabled) { background: var(--surface-2); }
  button:disabled { opacity: .55; cursor: not-allowed; }
  button.primary { background: var(--accent); border-color: var(--accent); color: var(--surface); }
  button.primary:hover:not(:disabled) { background: var(--accent-hover); border-color: var(--accent-hover); }
  button.copied { background: var(--ok); border-color: var(--ok); color: #fff; }
  button.danger { background: var(--err); border-color: var(--err); color: #fff; }
  button.danger-ghost { background: transparent; border-color: var(--err); color: var(--err); }
  button.sm { min-height: 44px; padding: 0 12px; font-size: 13px; }
  button.icon-btn { min-width: 44px; padding: 0 10px; }
  button.full { width: 100%; }
  .form-stack { display: grid; gap: 14px; }
  .field { display: grid; gap: 6px; font-size: 13px; font-weight: 600; color: var(--ink-2); }
  input[type="text"], input[type="number"], input[type="email"], textarea {
    width: 100%; min-height: 44px; padding: 10px 12px; border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong); background: var(--surface); color: var(--ink);
    font: inherit; font-size: 16px; line-height: 1.45;
  }
  textarea { min-height: 96px; resize: vertical; }
  fieldset.seg { border: 0; padding: 0; margin: 0; display: grid; gap: 6px; }
  fieldset.seg legend { font-size: 13px; font-weight: 600; color: var(--ink-2); padding: 0; }
  .seg-track { display: flex; flex-wrap: wrap; gap: 6px; }
  .seg-opt { position: relative; }
  .seg-opt input[type="radio"] { position: absolute; opacity: 0; pointer-events: none; }
  .seg-opt span {
    display: inline-flex; align-items: center; justify-content: center;
    min-height: 44px; padding: 0 14px; border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong); background: var(--surface); color: var(--ink-2);
    font-size: 14px; font-weight: 600; cursor: pointer;
  }
  .seg-opt input[type="radio"]:checked + span { background: var(--accent); border-color: var(--accent); color: #fff; }
  .check-row {
    display: flex; align-items: center; gap: 10px; min-height: 44px; cursor: pointer; font-size: 14px; color: var(--ink);
  }
  .check-row input { width: 20px; height: 20px; accent-color: var(--accent); flex-shrink: 0; }
  .actions-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .deliverable {
    padding: 12px 14px; border-radius: var(--radius-sm); background: var(--surface-2);
    font-size: 14px; line-height: 1.6; white-space: pre-wrap; word-break: break-word;
  }
  .confirm-inline {
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 12px;
    border-radius: var(--radius-sm); background: var(--err-soft); color: var(--err); font-size: 13px; font-weight: 600;
  }
  .banner {
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    padding: 12px 14px; border-radius: var(--radius-md); border: 1px solid var(--border);
    background: var(--err-soft); color: var(--err); font-size: 14px; font-weight: 550;
  }
  .banner.warn { background: var(--warn-soft); color: var(--warn); }
  .banner.info { background: var(--accent-soft); color: var(--accent-ink); }
  .pair-box { padding: 16px; background: var(--surface-2); border-top: 1px solid var(--border); display: grid; gap: 12px; }
  .copy-area {
    width: 100%; min-height: 120px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 16px; line-height: 1.45; background: var(--surface); color: var(--ink);
    border: 1px solid var(--border-strong); border-radius: var(--radius-sm); padding: 10px 12px;
  }
  .empty-state { padding: 24px 16px; text-align: center; color: var(--ink-2); font-size: 14px; }
  .audit-row {
    display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px;
    padding: 8px 0; border-bottom: 1px solid var(--border); font-size: 13px;
  }
  .audit-row:last-child { border-bottom: 0; }
  .sr-copy { position: fixed; left: -9999px; top: 0; opacity: 0; pointer-events: none; }
  #toast {
    position: fixed; left: 50%; bottom: calc(var(--nav-h) + max(14px, env(safe-area-inset-bottom)));
    transform: translateX(-50%); background: var(--ink); color: var(--surface);
    padding: 8px 16px; border-radius: 999px; font-size: 13px; font-weight: 600;
    box-shadow: var(--shadow-md); opacity: 0; pointer-events: none; transition: opacity .18s ease; z-index: 50;
    max-width: calc(100vw - 32px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  #toast.show { opacity: 1; }
  @media (min-width: 760px) { #toast { bottom: 24px; } }
  ${coastCss}
  ${roomCss}
  #logout-btn { border: none; color: var(--ink-2); background: transparent; }
  #header-sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 195px; }
  .auth-wrap { margin: clamp(0px, 5vh, 52px) auto 0; max-width: 460px; min-width: 0; }
  .auth-wrap .section { border-radius: 20px; box-shadow: none; min-width: 0; }
  .auth-wrap .sec-body { padding: clamp(16px, 4vw, 28px); }
  .invite-top { display: flex; gap: 8px; align-items: center; justify-content: space-between;
    background: #e0f2eb; color: #133c40; padding: 22px clamp(16px, 4vw, 28px); }
  .invite-top h1 { font-size: clamp(21px, 5vw, 26px); margin: 6px 0 0; line-height: 1.3; }
  .invite-top svg { flex: none; width: 22%; }
  .invite-privacy { font-size: 14px; line-height: 1.65; color: var(--ink-2); margin: 0; }
  #redeem-btn { border-radius: 12px; min-height: 48px; }
  #welcome { display: grid; gap: 12px; min-width: 0; }
  #welcome-choices { display: grid; gap: 4px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 246px), 1fr)); }
  #welcome-choices button { width: 100%; padding: 10px; border-bottom: 1px solid var(--border); }
  #welcome-choices button::after { content: '›'; margin-left: auto; font-size: 22px; color: var(--accent-ink); }
  #welcome-note { margin: 0; line-height: 1.6; font-size: 14px; color: var(--ink-2); }
  #panel-inbox .stat-strip { order: 4; }
  #panel-inbox, #app-shell, .main { min-width: 0; overflow-wrap: anywhere; }
  #borrow-form, #worker-create-form, #grants-list { scroll-margin-top: 120px; }
  @media (min-width: 960px) and (max-width: 1080px) {
    .app-header .desk-tab { padding-inline: 7px; font-size: 13px; }
  }
  @media (max-width: 520px) {
    .app-header .brand-sub { display: none; }
    .app-header .header-tools { gap: 0; }
    .app-header .brand { gap: 5px; }
    .app-header .brand-title { font-size: 17px; }
    .app-header .brand-mark { width: 26px; }
  }

  .auth-wrap .section, .panel .section {
    border-radius: 20px; box-shadow: var(--shadow-sm); background: var(--surface);
  }
  .panel .sec-head { padding: 18px 20px; }
  .panel .sec-title { font-size: 17px; }
  .panel .row-title { font-size: 15px; }
  .invite-top, .coast { color: var(--ink); background: var(--surface-2); }
  .invite-top h1, .coast h1, .page-title { font-family: "Noto Serif TC", "Songti TC", PMingLiU, serif; }
  .desk-tab { border: none; border-radius: 12px; }
  .desk-tab[aria-selected="true"] { background: var(--accent-soft); color: var(--accent-ink); }
  .mob-tab { border-radius: 12px; }
  #welcome-choices { gap: 10px; }
  #welcome-choices button { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 14px; }
  .panel .row-list > :last-child { border-bottom: 0; }
  .panel :is(input:not([type=checkbox],[type=radio]),textarea) { background: var(--surface-2); }
`;

const js = `
  ${personScript}
  ${dispatchScript}
  ${reviewScript}
  const $ = id => document.getElementById(id);
  const state = {
    tab: 'inbox',
    taskFilter: 'all',
    me: null,
    activePair: null,
    confirmRevokeGrantId: null,
    confirmDeleteNote: null,
    confirmRevokeWorkerId: null,
    revisingTaskId: null,
    highlightedTaskId: null,
    openDisclosures: new Set(),
    reviseDrafts: new Map(),
  };

  function applyTheme(pref) {
    if (pref === 'light' || pref === 'dark') document.documentElement.setAttribute('data-theme', pref);
    else document.documentElement.removeAttribute('data-theme');
  }
  try { applyTheme(localStorage.getItem('omnimuse-member-theme')); } catch {}
  $('theme-btn').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    const isDark = cur === 'dark' || (!cur && matchMedia('(prefers-color-scheme: dark)').matches);
    const next = isDark ? 'light' : 'dark';
    try { localStorage.setItem('omnimuse-member-theme', next); } catch {}
    applyTheme(next);
  });

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  function pushAlert(message, warn = false) {
    const box = $('alerts');
    while (box.children.length >= 2) box.firstElementChild.remove();
    const div = document.createElement('div');
    div.className = warn ? 'banner warn' : 'banner';
    div.setAttribute('role', 'alert');
    const span = document.createElement('span');
    span.textContent = message;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sm';
    btn.textContent = '關閉';
    btn.addEventListener('click', () => div.remove());
    div.append(span, btn);
    box.append(div);
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try { await navigator.clipboard.writeText(text); return true; } catch {}
    }
    const tmp = document.createElement('textarea');
    tmp.value = text;
    tmp.setAttribute('readonly', '');
    tmp.className = 'sr-copy';
    document.body.append(tmp);
    tmp.focus(); tmp.select(); tmp.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    tmp.remove();
    return ok;
  }

  async function api(path, method = 'GET', body = null) {
    const opts = { method, credentials: 'same-origin', redirect: 'error', cache: 'no-store', headers: {} };
    if (body !== null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch('/api/member/v1' + path, opts);
    const data = await res.json().catch(() => ({ ok: false, message: '回應格式錯誤' }));
    if (!res.ok) {
      const err = new Error(data.message || 'HTTP ' + res.status);
      err.status = res.status;
      err.code = data.error;
      throw err;
    }
    return data;
  }

  function relTime(iso) {
    if (!iso) return '尚無紀錄';
    const s = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
    if (s < 15) return '剛剛';
    if (s < 60) return s + ' 秒前';
    if (s < 3600) return Math.floor(s / 60) + ' 分鐘前';
    if (s < 86400) return Math.floor(s / 3600) + ' 小時前';
    return Math.floor(s / 86400) + ' 天前';
  }

  function statusLabel(st) {
    const m = {
      queued: '排隊中', dispatched: '已派送', in_progress: '執行中', waiting_input: '等你回覆',
      blocked: '已阻斷', done: '已完成', failed: '失敗', cancelled: '已取消',
      active: '已生效', proposed_by_lender: '待借用方同意', proposed_by_borrower: '待出借方同意',
      revoked: '已撤銷', pending_consent: '待你決定', denied: '已拒絕', expired: '已到期',
      ready: '已連接', connected: '待背景確認', pairing: '等待配對',
    };
    return m[st] || st;
  }

  function pillClass(st) {
    if (['done', 'active', 'ready'].includes(st)) return 'pill ok';
    if (['in_progress', 'dispatched'].includes(st)) return 'pill accent';
    if (['waiting_input', 'queued', 'pending_consent', 'proposed_by_lender', 'proposed_by_borrower', 'connected', 'pairing'].includes(st)) return 'pill warn';
    if (['blocked', 'failed', 'revoked', 'denied'].includes(st)) return 'pill err';
    return 'pill';
  }

  function stopLabel(st) {
    const map = {
      none: '正常',
      stop_requested: '正在停止',
      stop_confirmed: '已停止',
      stop_unknown: '停止狀態未明',
      frozen: '已凍結',
    };
    return map[st] || st || '正常';
  }

  function taskRailClass(t) {
    if (t.pendingQuestion || t.status === 'waiting_input') return 'st-waiting';
    if (t.status === 'done') return 'st-done';
    if (['blocked', 'failed'].includes(t.status)) return 'st-err';
    if (['queued', 'dispatched', 'in_progress'].includes(t.status)) return 'st-active';
    return 'st-private';
  }

  function bindDisclosure(el, key) {
    if (state.openDisclosures.has(key)) el.open = true;
    el.addEventListener('toggle', () => {
      if (el.open) state.openDisclosures.add(key);
      else state.openDisclosures.delete(key);
    });
  }

  function focusTask(taskId) {
    state.highlightedTaskId = taskId;
    const el = $('mtask-' + taskId);
    if (!el) return;
    el.classList.add('focus-flash');
    el.scrollIntoView({ block: 'start' });
    setTimeout(() => {
      if (state.highlightedTaskId === taskId) state.highlightedTaskId = null;
      $('mtask-' + taskId)?.classList.remove('focus-flash');
    }, 2400);
  }

  function switchTab(name) {
    state.tab = name;
    window.scrollTo(0, 0);
    for (const b of document.querySelectorAll('[data-tab]')) {
      b.setAttribute('aria-selected', b.dataset.tab === name ? 'true' : 'false');
    }
    for (const p of document.querySelectorAll('.panel')) {
      p.hidden = p.id !== 'panel-' + name;
    }
  }
  for (const b of document.querySelectorAll('[data-tab]')) {
    b.addEventListener('click', () => switchTab(b.dataset.tab));
  }

  function setLoggedInView(loggedIn) {
    if (!loggedIn) {
      clearPair();
      commentDrafts.clear();
      $('member-reviews').replaceChildren();
      $('loan-preview').textContent = '';
      $('dispatch-form').reset();
      $('dispatch-form').pendingTask = null;
      state.chosenTarget = state.chosenGeneration = state.chosenGrant = undefined;
    }
    $('auth-screen').classList.toggle('hidden', loggedIn);
    $('app-shell').classList.toggle('hidden', !loggedIn);
    $('desk-tabs').classList.toggle('hidden', !loggedIn);
    $('mob-nav').classList.toggle('hidden', !loggedIn);
    $('logout-btn').classList.toggle('hidden', !loggedIn);
    $('refresh-btn').classList.toggle('hidden', !loggedIn);
  }

  function renderWelcome(me, ready) {
    const own = me.accessibleWorkers.filter(w => w.ownership === 'own');
    const pending = me.grants.filter(g => g.borrowerMemberId === me.member.memberId &&
      ['proposed_by_lender', 'proposed_by_borrower'].includes(g.status));
    const choices = $('welcome-choices');
    choices.replaceChildren();
    $('welcome-title').textContent = ready ? '今天想交給誰？' : '從第一位 Muse 開始';
    $('welcome-sub').textContent = ready ? '選一位 Muse，寫好任務再送出。'
      : pending.length ? '下方可以查看借用進度與邀請。'
      : me.lendableDirectory.length ? '連接自己的帳號，或向朋友借用助手。'
      : own.length ? '在「管理我的 Muse」完成連接與背景測試。' : '先連接自己的帳號，就能開始交辦。';
    const goTo = id => {
      switchTab('access');
      $(id).scrollIntoView({ block: 'start' });
    };
    for (const w of me.accessibleWorkers.filter(w => w.ready)) {
      choices.append(person(w.id, w.label, w.ownership === 'own' ? '我的 Muse · 可接單' : '借用中 · 可接單', () => {
        const target = [...$('dispatch-target-track').querySelectorAll('input')].find(r => r.value === w.id);
        if (!target) return;
        target.checked = true;
        target.dispatchEvent(new Event('change'));
        switchTab('dispatch');
        $('dispatch-form').elements.title.focus();
      }));
    }
    if (!ready) {
      for (const grant of pending) {
        const approve = grant.status === 'proposed_by_lender';
        choices.append(person(grant.workerId, grant.workerLabel, approve ? '朋友已邀請，查看授權' : '等待朋友同意，不必重送', () => {
          if (approve) $('inbox-list').scrollIntoView({ block: 'center' });
          else goTo('grants-list');
        }));
      }
      for (const w of me.lendableDirectory) {
        if (pending.some(g => g.workerId === w.workerId) || me.accessibleWorkers.some(a => a.id === w.workerId)) continue;
        choices.append(person(w.workerId, w.label, '向 ' + w.ownerName + ' 申請借用', () => {
          const option = [...$('borrow-worker-track').querySelectorAll('input')].find(r => r.value === w.workerId);
          if (!option) return;
          option.checked = true;
          goTo('borrow-form');
        }));
      }
      choices.append(person('personal', own.length ? '管理我的 Muse' : '連接自己的 Muse',
        own.length ? '查看連接與背景測試' : '預設只供自己使用', () => {
          goTo(own.length ? 'own-workers-list' : 'worker-create-form');
          if (!own.length) $('worker-create-form').elements.slug.focus();
        }));
    }
    $('welcome-note').textContent = me.paused?.active ? '主機已暫停派工。' : ready ?
      '進度、追問和成果都在「任務」。' : pending.length || me.lendableDirectory.length ?
      '本版僅開放借用授權，無法借用接單。你的任務與筆記預設只有你能看見。' : '連接後由你決定是否開放借用。';
  }

  function renderAll() {
    const me = state.me;
    if (!me) return;
    $('header-sub').textContent = me.member.displayName + ' 的私人空間';
    const badgeN = (me.attention?.totalItems || 0) + (me.reviews || []).filter(r=>!r.review).length;
    const ready = me.accessibleWorkers?.filter(w => w.ready).length || 0;
    renderWelcome(me, ready);
    for (const b of document.querySelectorAll('.inbox-badge')) {
      b.textContent = String(badgeN);
      b.classList.toggle('hidden', badgeN === 0);
    }
    $('kpi-attention').textContent = String(badgeN);
    $('kpi-workers').textContent = ready + ' 位';
    $('kpi-tasks').textContent = String(me.tasks?.length || 0);
    $('kpi-audit').textContent = me.audit?.chainValid ? '完整' : '異常';

    renderReviewInvites(me);
    renderInbox();
    renderDispatchForm();
    renderTasks();
    renderNotes();
    renderAccess();
  }

  function renderInbox() {
    const box = $('inbox-list');
    box.textContent = '';
    const attn = state.me.attention || {};
    const itemsCount = (attn.blockers?.length || 0) + (attn.pendingInspections?.length || 0) + (attn.pendingGrantApprovals?.length || 0) + (attn.questions?.length || 0);
    if (itemsCount === 0) {
      const e = document.createElement('div');
      e.className = 'empty-state';
      e.textContent = '目前沒有待處理通知、授權請求或任務提問。';
      box.append(e);
      return;
    }

    for (const ins of attn.pendingInspections || []) {
      const row = document.createElement('div');
      row.className = 'row-item';
      const top = document.createElement('div');
      top.className = 'row-top';
      const t = document.createElement('div');
      t.className = 'row-title';
      t.textContent = '擁有者申請例外查閱（事前告知）';
      const p = document.createElement('span');
      p.className = 'pill warn';
      p.textContent = '需你同意';
      top.append(t, p);

      const meta = document.createElement('div');
      meta.className = 'row-meta';
      meta.textContent = '範圍：任務 ' + ins.scope.taskId + ' · 時限 ' + ins.ttlMinutes + ' 分鐘 · 告知時間：' + relTime(ins.notifiedAt);
      const reason = document.createElement('div');
      reason.className = 'deliverable';
      reason.textContent = '申請理由：' + ins.reason;

      const actions = document.createElement('div');
      actions.className = 'actions-row';
      const okBtn = document.createElement('button');
      okBtn.type = 'button'; okBtn.className = 'primary sm'; okBtn.textContent = '同意限時查閱';
      okBtn.addEventListener('click', async () => {
        try {
          await api('/inspections/' + encodeURIComponent(ins.inspectionId) + '/respond', 'POST', { decision: 'consent' });
          showToast('已同意限時查閱並記入稽核');
          await refresh();
        } catch (err) { pushAlert(err.message); }
      });
      const denyBtn = document.createElement('button');
      denyBtn.type = 'button'; denyBtn.className = 'danger-ghost sm'; denyBtn.textContent = '拒絕查閱';
      denyBtn.addEventListener('click', async () => {
        try {
          await api('/inspections/' + encodeURIComponent(ins.inspectionId) + '/respond', 'POST', { decision: 'deny' });
          showToast('已拒絕本次例外查閱');
          await refresh();
        } catch (err) { pushAlert(err.message); }
      });
      actions.append(okBtn, denyBtn);
      row.append(top, meta, reason, actions);
      box.append(row);
    }

    appendBlockers(box, attn);
    for (const g of attn.pendingGrantApprovals || []) {
      const row = document.createElement('div');
      row.className = 'row-item';
      const top = document.createElement('div');
      top.className = 'row-top';
      const t = document.createElement('div');
      t.className = 'row-title';
      t.textContent = '本版無法借用接單。確認雙向授權：' + museName(g.workerId, g.workerLabel) + '（' + g.lenderName + ' → ' + g.borrowerName + '）';
      const p = document.createElement('span');
      p.className = 'pill accent';
      p.textContent = '待你同意';
      top.append(t, p);

      const meta = document.createElement('div');
      meta.className = 'row-meta';
      meta.textContent = '每日上限 ' + g.dailyTaskCap + ' 次 · 代理間協作：' + (g.capabilities?.agent_to_agent ? '允許' : '關閉') + (g.note ? ' · 備註：' + g.note : '');

      const actions = document.createElement('div');
      actions.className = 'actions-row';
      const appBtn = document.createElement('button');
      appBtn.type = 'button'; appBtn.className = 'primary sm'; appBtn.textContent = '同意雙向授權';
      appBtn.addEventListener('click', async () => {
        try {
          await api('/grants/' + encodeURIComponent(g.grantId) + '/approve', 'POST', {});
          showToast('已同意借用，授權不代表可接單');
          await refresh();
        } catch (err) { pushAlert(err.message); }
      });
      const rejBtn = document.createElement('button');
      rejBtn.type = 'button'; rejBtn.className = 'danger-ghost sm'; rejBtn.textContent = '婉拒提案';
      rejBtn.addEventListener('click', async () => {
        try {
          await api('/grants/' + encodeURIComponent(g.grantId) + '/revoke', 'POST', { reason: 'declined' });
          showToast('已婉拒借用提案');
          await refresh();
        } catch (err) { pushAlert(err.message); }
      });
      actions.append(appBtn, rejBtn);
      row.append(top, meta, actions);
      box.append(row);
    }

    for (const q of attn.questions || []) {
      const row = document.createElement('div');
      row.className = 'row-item';
      const top = document.createElement('div');
      top.className = 'row-top';
      const t = document.createElement('div');
      t.className = 'row-title';
      t.textContent = q.title + '（' + (state.me.accessibleWorkers.find(w => w.id === q.worker)?.label || 'Muse') + ' 提問）';
      const p = document.createElement('span');
      p.className = 'pill warn'; p.textContent = '等你回覆';
      top.append(t, p);
      const body = document.createElement('div');
      body.textContent = q.question;
      const inp = document.createElement('input');
      inp.type = 'text'; inp.placeholder = '輸入你的回覆讓任務接續…';
      inp.id = 'answer-' + q.taskId;
      const actions = document.createElement('div');
      actions.className = 'actions-row';
      for (const opt of q.options || []) {
        const ob = document.createElement('button');
        ob.type = 'button'; ob.className = 'sm'; ob.textContent = opt;
        ob.addEventListener('click', () => { inp.value = opt; });
        actions.append(ob);
      }
      const send = document.createElement('button');
      send.type = 'button'; send.className = 'primary sm'; send.textContent = '送出回覆';
      send.addEventListener('click', async () => {
        const ans = inp.value.trim();
        if (!ans) return pushAlert('請先輸入回覆');
        try {
          await api('/tasks/' + encodeURIComponent(q.taskId) + '/answer', 'POST', { requestId: q.requestId, answer: ans });
          showToast('已回覆，任務將接續');
          await refresh();
        } catch (err) { pushAlert(err.message); }
      });
      actions.append(send);
      row.append(top, body, inp, actions);
      box.append(row);
    }
  }

  function updateDispatchAccess() {
    const selected = $('dispatch-target-track').querySelector('input:checked:not(:disabled)')?.value;
    const borrowed = state.me.accessibleWorkers.some(w => w.id === selected && w.ownership !== 'own');
    const blocked = $('member-private').checked && borrowed;
    $('member-private-hint').hidden = !blocked;
    $('loan-preview').hidden = !borrowed;
    const f = $('dispatch-form');
    $('loan-preview').textContent = borrowed ? '只交付標題、任務指示與必要執行資訊。不附雙方筆記、其他專案或原對話。\\n' +
      f.elements.title.value + '\\n' + f.elements.prompt.value : '';
    $('dispatch-btn').disabled = !selected || blocked || !!state.me.paused?.active;
  }
  $('member-private').onchange = updateDispatchAccess;
  $('dispatch-form').oninput = updateDispatchAccess;

  function renderDispatchForm() {
    const track = $('dispatch-target-track');
    const prev = state.chosenTarget === undefined ? 'auto' : state.chosenTarget;
    const ownReady = state.me.accessibleWorkers.some(w => w.ready && w.ownership === 'own');
    track.textContent = '';
    const options = [
      { value: 'auto', label: '自動選擇（僅限自有 Muse）' },
      ...(state.me.accessibleWorkers || []).filter(w => w.ready).map(w => ({
        value: w.id, generation: w.bindingGeneration, grant: w.grantId || undefined,
        label: museName(w.id, w.label) + '（' + (w.ownership === 'own' ? '自有' : '獲借') + '）',
      })),
    ];
    for (const opt of options) {
      const lbl = document.createElement('label');
      lbl.className = 'seg-opt';
      const r = document.createElement('input');
      r.type = 'radio'; r.name = 'target'; r.value = opt.value;
      r.disabled = opt.value === 'auto' && !ownReady;
      r.checked = !r.disabled && opt.value === prev && opt.generation === state.chosenGeneration && opt.grant === state.chosenGrant;
      r.onchange = () => {
        state.chosenTarget = r.value;
        state.chosenGeneration = opt.generation;
        state.chosenGrant = opt.grant;
        updateDispatchAccess();
      };
      const sp = document.createElement('span');
      sp.textContent = opt.label;
      lbl.append(r, sp);
      track.append(lbl);
    }
    if (!track.querySelector(':checked')) {
      state.chosenTarget = null;
      const msg = document.createElement('span');
      msg.textContent = '原本指定的 Muse 目前無法接單，請重新選擇。';
      track.append(msg);
    }
    const available = state.me.accessibleWorkers.some(w => w.ready);
    $('no-worker-hint').classList.toggle('hidden', available);
    updateDispatchAccess();
    $('find-muse').onclick = () => switchTab('access');
  }

  function renderTasks() {
    const box = $('tasks-list');
    box.textContent = '';
    const tasks = state.me.tasks || [];

    const counts = {
      all: tasks.length,
      waiting: tasks.filter(t => t.status === 'waiting_input' || Boolean(t.pendingQuestion)).length,
      active: tasks.filter(t => !['done', 'cancelled'].includes(t.status)).length,
      done: tasks.filter(t => t.status === 'done').length,
    };
    for (const btn of document.querySelectorAll('#panel-tasks [data-filter]')) {
      const key = btn.dataset.filter;
      const badge = btn.querySelector('.filter-count');
      if (badge && key in counts) badge.textContent = String(counts[key]);
      btn.setAttribute('aria-pressed', String(state.taskFilter === key));
      if (key === 'waiting') btn.classList.toggle('has-waiting', counts.waiting > 0);
    }
    const sub = $('member-tasks-sub');
    if (sub) {
      const parts = [];
      if (counts.waiting) parts.push(counts.waiting + ' 件等你回覆');
      parts.push(counts.active + ' 件進行中');
      parts.push(counts.done + ' 件已完成');
      sub.textContent = counts.all ? parts.join(' · ') : '僅本人可見 · 進度、成果與退回修訂都在這裡';
    }

    const filtered = tasks.filter(t => {
      if (state.taskFilter === 'waiting') return t.status === 'waiting_input' || Boolean(t.pendingQuestion);
      if (state.taskFilter === 'active') return !['done', 'cancelled'].includes(t.status);
      if (state.taskFilter === 'done') return t.status === 'done';
      return true;
    });

    if (!filtered.length) {
      const e = document.createElement('div');
      e.className = 'empty-state';
      const p = document.createElement('p');
      p.textContent = state.taskFilter === 'all'
        ? '尚無任務紀錄。去「派單」建立你的第一筆任務吧。'
        : state.taskFilter === 'waiting'
          ? '目前沒有需要你回覆的任務。'
          : '此分類目前沒有任務。';
      e.append(p);
      if (state.taskFilter === 'all') {
        const goDisp = document.createElement('button');
        goDisp.type = 'button';
        goDisp.className = 'primary sm';
        goDisp.textContent = '去派單';
        goDisp.addEventListener('click', () => { switchTab('dispatch'); $('dispatch-form').elements.title.focus(); });
        e.append(goDisp);
      } else {
        const showAll = document.createElement('button');
        showAll.type = 'button';
        showAll.className = 'sm';
        showAll.textContent = '查看全部任務';
        showAll.addEventListener('click', () => document.querySelector('#panel-tasks [data-filter="all"]')?.click());
        e.append(showAll);
      }
      box.append(e);
      return;
    }

    for (const t of filtered) {
      const cur = t.attempts.find(a => a.attemptId === t.currentAttemptId) || t.attempts[t.attempts.length - 1];
      const worker = state.me.accessibleWorkers.find(w => w.id === cur?.worker);
      const workerName = worker ? museName(worker.id, worker.label) : 'Muse';
      const item = document.createElement('article');
      item.className = 'row-item task-item ' + taskRailClass(t) + (state.highlightedTaskId === t.taskId ? ' focus-flash' : '');
      item.id = 'mtask-' + t.taskId;

      const top = document.createElement('div');
      top.className = 'row-top';
      const headLeft = document.createElement('div');
      headLeft.className = 'task-head-left';
      const title = document.createElement('div');
      title.className = 'row-title task-title';
      title.textContent = t.title;

      const meta = document.createElement('div');
      meta.className = 'meta-line num';
      const srcTag = document.createElement('span');
      srcTag.className = 'meta-tag';
      srcTag.textContent = t.grantId ? '借用的 Muse' : '我的 Muse';
      const upd = document.createElement('span');
      upd.textContent = '更新於 ' + relTime(t.updatedAt);
      meta.append(srcTag, upd);
      const revCount = Array.isArray(t.revisions) ? t.revisions.length : 0;
      if (t.attempts.length > 1 || revCount > 0) {
        const hist = document.createElement('span');
        hist.textContent = '第 ' + t.attempts.length + ' 輪' + (revCount ? ' · 修訂 ' + revCount + ' 次' : '');
        meta.append(hist);
      }
      if (cur?.stopState && cur.stopState !== 'none') {
        const stopTag = document.createElement('span');
        stopTag.className = 'meta-tag';
        stopTag.textContent = stopLabel(cur.stopState);
        meta.append(stopTag);
      }
      headLeft.append(title, meta);

      const pill = document.createElement('span');
      pill.className = pillClass(t.status);
      pill.textContent = (cur?.stopState === 'stop_requested' ? '正在停止' : statusLabel(t.status)) + ' · ' + workerName;
      top.append(headLeft, pill);
      item.append(top);

      if (t.status === 'queued' && cur?.stopState === 'none') {
        const message = document.createElement('div');
        message.className = 'queue-note';
        message.textContent = '已排隊，等待 ' + workerName + ' 接單。可以離開這一頁，不必重送。';
        item.append(message);
      }
      if (t.pendingQuestion) {
        const reply = document.createElement('button');
        reply.type = 'button';
        reply.className = 'question-cta';
        reply.textContent = '等你回覆 · ' + t.pendingQuestion.question;
        reply.onclick = () => {
          switchTab('inbox');
          const inp = $('answer-' + t.taskId);
          if (inp) { inp.focus(); inp.scrollIntoView({ block: 'center' }); }
        };
        item.append(reply);
      }
      if (cur?.summary) {
        const wrap = document.createElement('div');
        wrap.className = 'deliverable-wrap';
        const dHead = document.createElement('div');
        dHead.className = 'deliverable-head';
        const dLbl = document.createElement('span');
        dLbl.className = 'deliverable-label';
        dLbl.textContent = t.status === 'done' ? '交件成果' : '最新回報';
        const copyResBtn = document.createElement('button');
        copyResBtn.type = 'button';
        copyResBtn.className = 'copy-mini';
        copyResBtn.textContent = '複製結果';
        copyResBtn.addEventListener('click', async () => {
          const ok = await copyText(cur.summary);
          if (ok) {
            copyResBtn.classList.add('copied');
            copyResBtn.textContent = '已複製';
            showToast('已複製結果到剪貼簿');
            setTimeout(() => {
              copyResBtn.classList.remove('copied');
              copyResBtn.textContent = '複製結果';
            }, 1800);
          } else {
            pushAlert('系統不允許自動複製，請手動選取內容複製。', true);
          }
        });
        dHead.append(dLbl, copyResBtn);
        const d = document.createElement('div');
        d.className = 'deliverable-body';
        d.textContent = cur.summary;
        wrap.append(dHead, d);
        item.append(wrap);
      }
      if (cur?.error) {
        const errBox = document.createElement('div');
        errBox.className = 'error-box';
        const errTitle = document.createElement('strong');
        errTitle.textContent = '執行異常原因';
        const errMsg = document.createElement('div');
        errMsg.textContent = cur.error;
        errBox.append(errTitle, errMsg);
        item.append(errBox);
      }

      const actions = document.createElement('div');
      actions.className = 'actions-row';
      if (cur && cur.stopState !== 'stop_requested' && ['queued', 'dispatched', 'in_progress', 'waiting_input'].includes(cur.status)) {
        const stopBtn = document.createElement('button');
        stopBtn.type = 'button'; stopBtn.className = 'danger-ghost sm';
        const defaultTxt = cur.status === 'queued' ? '取消排隊' : '要求停止';
        stopBtn.textContent = defaultTxt;
        stopBtn.addEventListener('click', async () => {
          stopBtn.disabled = true;
          stopBtn.textContent = '處理中…';
          try {
            const result = await api('/tasks/' + encodeURIComponent(t.taskId) + '/stop-request', 'POST', { attemptId: cur.attemptId });
            showToast(result.task.status === 'cancelled' ? '已取消排隊' : '已送出停止請求');
            await refresh();
          } catch (err) {
            pushAlert(err.message);
            stopBtn.disabled = false;
            stopBtn.textContent = defaultTxt;
          }
        });
        actions.append(stopBtn);
      }
      if (cur && ['done', 'failed', 'timed_out', 'stopped'].includes(cur.status)) {
        const revBtn = document.createElement('button');
        revBtn.type = 'button'; revBtn.className = 'sm';
        revBtn.textContent = state.revisingTaskId === t.taskId ? '收起修訂' : '退回修訂';
        revBtn.addEventListener('click', () => {
          const opening = state.revisingTaskId !== t.taskId;
          state.revisingTaskId = opening ? t.taskId : null;
          renderTasks();
          if (opening) $('mrevise-' + t.taskId)?.focus();
        });
        actions.append(revBtn);
      }
      if (actions.children.length) item.append(actions);

      if (state.revisingTaskId === t.taskId) {
        const rWrap = document.createElement('div');
        rWrap.className = 'revise-box';
        const rTitle = document.createElement('div');
        rTitle.className = 'setting-title';
        rTitle.textContent = '說明需要補充或修改的地方';
        const ta = document.createElement('textarea');
        ta.id = 'mrevise-' + t.taskId;
        ta.placeholder = '輸入修改意見…';
        ta.value = state.reviseDrafts.get(t.taskId) || '';
        ta.addEventListener('input', () => state.reviseDrafts.set(t.taskId, ta.value));
        const rActs = document.createElement('div');
        rActs.className = 'actions-row';
        const send = document.createElement('button');
        send.type = 'button'; send.className = 'primary sm'; send.textContent = '送出退回修訂';
        send.addEventListener('click', async () => {
          const fb = ta.value.trim();
          if (!fb) return pushAlert('請填寫修改意見');
          send.disabled = true;
          send.textContent = '送出中…';
          try {
            await api('/tasks/' + encodeURIComponent(t.taskId) + '/revise', 'POST', { feedback: fb, baseAttemptId: t.currentAttemptId });
            state.revisingTaskId = null;
            state.reviseDrafts.delete(t.taskId);
            showToast('已送出退回修訂');
            await refresh();
          } catch (err) {
            pushAlert(err.message);
            send.disabled = false;
            send.textContent = '送出退回修訂';
          }
        });
        const cancel = document.createElement('button');
        cancel.type = 'button'; cancel.className = 'sm'; cancel.textContent = '取消';
        cancel.addEventListener('click', () => {
          state.revisingTaskId = null;
          state.reviseDrafts.delete(t.taskId);
          renderTasks();
        });
        rActs.append(send, cancel);
        rWrap.append(rTitle, ta, rActs);
        item.append(rWrap);
      }

      const details = document.createElement('details');
      details.className = 'task-disclosure';
      bindDisclosure(details, 'mtask-detail:' + t.taskId);
      const sum = document.createElement('summary');
      sum.textContent = '任務內容與執行歷程（' + t.attempts.length + ' 次嘗試' + (revCount ? ' · 修訂 ' + revCount + ' 次' : '') + '）';
      details.append(sum);
      const dBody = document.createElement('div');
      dBody.className = 'disclosure-body';
      if (t.prompt) {
        const pb = document.createElement('div');
        pb.className = 'detail-block';
        const pk = document.createElement('div');
        pk.className = 'detail-kicker';
        pk.textContent = '原始任務指示';
        const orig = document.createElement('div');
        orig.className = 'deliverable';
        orig.textContent = t.prompt;
        pb.append(pk, orig);
        dBody.append(pb);
      }
      const hb = document.createElement('div');
      hb.className = 'detail-block';
      const hk = document.createElement('div');
      hk.className = 'detail-kicker';
      hk.textContent = '執行歷程';
      const aList = document.createElement('div');
      aList.className = 'attempt-list';
      for (const a of t.attempts) {
        const aw = state.me.accessibleWorkers.find(w => w.id === a.worker);
        const awName = aw ? museName(aw.id, aw.label) : (a.worker || 'Muse');
        const aRow = document.createElement('div');
        aRow.className = 'attempt-row' + (a === cur ? ' current' : '');
        const aHead = document.createElement('div');
        aHead.className = 'attempt-head num';
        aHead.textContent = awName + ' · ' + statusLabel(a.status) + (a.stopState && a.stopState !== 'none' ? ' · ' + stopLabel(a.stopState) : '');
        const aSub = document.createElement('div');
        aSub.className = 'row-meta num';
        const ts = a.updatedAt || a.createdAt;
        aSub.textContent = (ts ? relTime(ts) : '尚無時間') + (a.revisionFeedback ? ' · 修訂意見：' + a.revisionFeedback : '');
        aRow.append(aHead, aSub);
        if (a.error || (a !== cur && a.summary)) {
          const prev = document.createElement('div');
          prev.className = 'deliverable';
          prev.textContent = a.error || a.summary;
          aRow.append(prev);
        }
        aList.append(aRow);
      }
      hb.append(hk, aList);
      dBody.append(hb);
      details.append(dBody);
      item.append(details);

      box.append(item);
    }
  }

  function renderNotes() {
    const box = $('notes-list');
    box.textContent = '';
    const notes = state.me.notes || [];
    if (!notes.length) {
      const e = document.createElement('div');
      e.className = 'empty-state';
      e.textContent = '尚無個人筆記。存成 .md 後，派單時會自動為你的任務提供按需記憶切片（完全與其他人隔離）。';
      box.append(e);
      return;
    }
    for (const n of notes) {
      const row = document.createElement('div');
      row.className = 'row-item';
      const top = document.createElement('div');
      top.className = 'row-top';
      const title = document.createElement('div');
      title.className = 'row-title';
      title.textContent = n.name;
      const meta = document.createElement('span');
      meta.className = 'row-meta num';
      meta.textContent = n.bytes + ' B · ' + relTime(n.updatedAt);
      top.append(title, meta);

      const actions = document.createElement('div');
      actions.className = 'actions-row';
      const loadBtn = document.createElement('button');
      loadBtn.type = 'button'; loadBtn.className = 'sm'; loadBtn.textContent = '載入編輯';
      loadBtn.addEventListener('click', async () => {
        try {
          const res = await api('/notes/' + encodeURIComponent(n.name));
          $('note-form').elements.name.value = res.note.name;
          $('note-form').elements.content.value = res.note.content;
          showToast('已載入 ' + res.note.name);
        } catch (err) { pushAlert(err.message); }
      });
      const delBtn = document.createElement('button');
      delBtn.type = 'button'; delBtn.className = 'danger-ghost sm'; delBtn.textContent = '刪除筆記';
      delBtn.addEventListener('click', () => { state.confirmDeleteNote = n.name; renderNotes(); });
      actions.append(loadBtn, delBtn);
      row.append(top, actions);

      if (state.confirmDeleteNote === n.name) {
        const pop = document.createElement('div');
        pop.className = 'confirm-inline';
        const txt = document.createElement('span');
        txt.textContent = '確定刪除「' + n.name + '」？此操作無法復原。';
        const yes = document.createElement('button');
        yes.type = 'button'; yes.className = 'danger sm'; yes.textContent = '確認刪除筆記';
        yes.addEventListener('click', async () => {
          try {
            await api('/notes/' + encodeURIComponent(n.name) + '/delete', 'POST', {});
            state.confirmDeleteNote = null;
            showToast('已刪除筆記');
            await refresh();
          } catch (err) { pushAlert(err.message); }
        });
        const no = document.createElement('button');
        no.type = 'button'; no.className = 'sm'; no.textContent = '取消';
        no.addEventListener('click', () => { state.confirmDeleteNote = null; renderNotes(); });
        pop.append(txt, yes, no);
        row.append(pop);
      }
      box.append(row);
    }
  }

  function clearPair() {
    state.activePair = null;
    $('pair-textarea').value = '';
    $('pair-title').textContent = '';
    $('pair-box').classList.add('hidden');
  }

  function renderAccess() {
    // 1. Member's own workers
    const wBox = $('own-workers-list');
    wBox.textContent = '';
    const ownWorkers = (state.me.accessibleWorkers || []).filter(w => w.ownership === 'own');
    const grants = state.me.grants || [];
    const ownReadyCount = ownWorkers.filter(w => w.ready).length;
    const activeGrantsCount = grants.filter(g => g.usable).length;
    const accessSub = $('member-access-sub');
    if (accessSub) {
      const parts = [ownReadyCount + ' / ' + ownWorkers.length + ' 位自有 Muse 可接單'];
      if (activeGrantsCount) parts.push(activeGrantsCount + ' 筆雙向借用生效中');
      accessSub.textContent = parts.join(' · ');
    }

    if (state.activePair) {
      const pair = state.activePair;
      const target = ownWorkers.find(w => w.nativeBindingId === pair.bindingId);
      if (!target || target.nativeBindingStatus === 'revoked') clearPair();
      else {
        const connected = target.nativeBindingStatus === 'ready';
        const pairedStep = connected || target.nativeBindingStatus === 'connected';
        $('pair-title').textContent = target.label + (connected ? ' 已連接' : pairedStep ? ' · 正在確認能否接單' : ' · 等待連接');
        const pPill = $('pair-status-pill');
        if (pPill) {
          pPill.className = target.ready ? 'pill ok' : pairedStep ? 'pill warn' : 'pill accent';
          pPill.textContent = target.ready ? '背景就緒已確認' : connected ? '已連接 · 待就緒' : pairedStep ? '等待背景確認' : '等待連接';
        }
        const ms1 = $('m-step-1'), ms2 = $('m-step-2'), ms3 = $('m-step-3');
        if (ms1 && ms2 && ms3) {
          ms1.className = pairedStep ? 'step-chip done' : 'step-chip active';
          ms2.className = pairedStep ? 'step-chip done' : 'step-chip';
          ms3.className = target.ready ? 'step-chip done' : pairedStep ? 'step-chip active' : 'step-chip';
        }
        $('copy-pair-btn').hidden = $('pair-textarea').hidden = connected;
        $('pair-next').hidden = !target.ready;
        $('pair-help').textContent = target.ready ? '背景測試通過，可以指定這位 Muse 了。'
          : connected ? '目前無法接單，請檢查額度或喚醒 Muse 後重新整理。'
          : '把指令貼到這個 Muse 的私人對話，點 Connect 授權。回來後會自動檢查背景測試。';
        if (connected) { $('pair-textarea').value = ''; pair.setupInstruction = ''; }
        $('pair-next').onclick = () => {
          const radio = [...$('dispatch-target-track').querySelectorAll('input')].find(r => r.value === target.id);
          if (!radio) return;
          radio.checked = true;
          radio.dispatchEvent(new Event('change'));
          clearPair();
          switchTab('dispatch');
          $('dispatch-form').elements.title.focus();
        };
      }
    }
    if (!ownWorkers.length) {
      const e = document.createElement('div');
      e.className = 'empty-state';
      e.textContent = '還沒連接自己的 Muse。先填寫下方的代號和名稱。';
      wBox.append(e);
    } else {
      for (const w of ownWorkers) {
        const row = document.createElement('article');
        const rail = w.ready ? 'st-done' : (w.nativeBindingStatus && w.nativeBindingStatus !== 'revoked') ? 'st-waiting' : 'st-private';
        row.className = 'row-item worker-item ' + rail;

        const top = document.createElement('div');
        top.className = 'worker-head';
        const ident = document.createElement('div');
        ident.className = 'worker-identity';
        const nameCol = document.createElement('div');
        nameCol.className = 'worker-name-col';
        const nameRow = document.createElement('div');
        nameRow.className = 'worker-name-row';
        const dot = document.createElement('span');
        dot.className = w.ready ? 'dot live' : (w.nativeBindingStatus && w.nativeBindingStatus !== 'revoked') ? 'dot warn' : 'dot';
        nameRow.append(document.createTextNode(w.label), dot);
        const subLine = document.createElement('div');
        subLine.className = 'worker-skill-line';
        subLine.textContent = w.lendable ? '已開放朋友申請借用（仍須你親手同意）' : '僅自己使用，不開放出借';
        nameCol.append(nameRow, subLine);
        ident.append(portrait(w.id), nameCol);

        const pill = document.createElement('span');
        pill.className = w.ready ? 'pill ok' : pillClass(w.nativeBindingStatus || 'pairing');
        pill.textContent = w.ready ? '可接單' : w.nativeBindingStatus === 'ready' ? '已連接 · 暫不可接單' : w.nativeBindingStatus ? statusLabel(w.nativeBindingStatus) : '尚未配對';
        top.append(ident, pill);

        const metrics = document.createElement('div');
        metrics.className = 'worker-metrics';
        const m1 = document.createElement('span');
        m1.textContent = '每日上限 ' + w.dailyTaskCap + ' 次';
        const m2 = document.createElement('span');
        m2.textContent = w.lendable ? '出借：已開放申請' : '出借：僅自己使用';
        metrics.append(m1, m2);

        const actions = document.createElement('div');
        actions.className = 'actions-row';
        const pairBtn = document.createElement('button');
        pairBtn.type = 'button'; pairBtn.className = 'primary sm'; pairBtn.textContent = '取得連接指令';
        pairBtn.hidden = ['connected', 'ready'].includes(w.nativeBindingStatus);
        pairBtn.dataset.worker = w.id;
        pairBtn.addEventListener('click', async () => {
          pairBtn.disabled = true;
          pairBtn.textContent = '產生指令中…';
          try {
            const res = await api('/workers/' + encodeURIComponent(w.id) + '/pair', 'POST', {});
            state.activePair = { bindingId: res.binding.bindingId, setupInstruction: res.setupInstruction };
            $('pair-textarea').hidden = $('copy-pair-btn').hidden = false;
            $('pair-next').hidden = true;
            $('pair-box').classList.remove('hidden');
            $('pair-title').textContent = '配對 ' + w.label;
            $('pair-textarea').value = res.setupInstruction;
            $('pair-box').scrollIntoView({ block: 'center' });
            $('copy-pair-btn').focus();
            await refresh();
          } catch (err) {
            pushAlert(err.message);
          } finally {
            pairBtn.disabled = false;
            pairBtn.textContent = '取得連接指令';
          }
        });
        const lendBtn = document.createElement('button');
        lendBtn.type = 'button'; lendBtn.className = 'sm';
        lendBtn.textContent = w.lendable ? '關閉對外出借' : '開放對外出借';
        lendBtn.addEventListener('click', async () => {
          lendBtn.disabled = true;
          try {
            await api('/workers/' + encodeURIComponent(w.id) + '/config', 'POST', { lendable: !w.lendable });
            showToast(w.lendable ? '已設為僅自己使用' : '已開放雙向出借申請');
            await refresh();
          } catch (err) { pushAlert(err.message); }
          finally { lendBtn.disabled = false; }
        });
        actions.append(pairBtn, lendBtn);
        if (w.nativeBindingStatus && w.nativeBindingStatus !== 'revoked') {
          const revBtn = document.createElement('button');
          revBtn.type = 'button'; revBtn.className = 'danger-ghost sm'; revBtn.textContent = '解除連接';
          revBtn.addEventListener('click', () => { state.confirmRevokeWorkerId = w.id; renderAccess(); });
          actions.append(revBtn);
        }
        row.append(top, metrics, actions);

        if (state.confirmRevokeWorkerId === w.id) {
          const pop = document.createElement('div');
          pop.className = 'confirm-inline';
          const txt = document.createElement('span');
          txt.textContent = '確定撤銷 ' + w.label + ' 的連接？這個帳號將無法再用目前的授權接單。';
          const yes = document.createElement('button');
          yes.type = 'button'; yes.className = 'danger sm'; yes.textContent = '確認撤銷連線';
          yes.addEventListener('click', async () => {
            yes.disabled = true;
            yes.textContent = '撤銷中…';
            try {
              await api('/workers/' + encodeURIComponent(w.id) + '/revoke', 'POST', {});
              state.confirmRevokeWorkerId = null;
              showToast('已撤銷連線');
              await refresh();
            } catch (err) {
              pushAlert(err.message);
              yes.disabled = false;
              yes.textContent = '確認撤銷連線';
            }
          });
          const no = document.createElement('button');
          no.type = 'button'; no.className = 'sm'; no.textContent = '取消';
          no.addEventListener('click', () => { state.confirmRevokeWorkerId = null; renderAccess(); });
          pop.append(txt, yes, no);
          row.append(pop);
        }
        wBox.append(row);
      }
    }

    // 2. Borrowable workers selector (segmented radios, zero <select> for strict WebKit CSP)
    const dirTrack = $('borrow-worker-track');
    const prevDir = $('borrow-form').querySelector('input[name="workerId"]:checked')?.value || null;
    dirTrack.textContent = '';
    (state.me.lendableDirectory || []).forEach((d, idx) => {
      const lbl = document.createElement('label');
      lbl.className = 'seg-opt';
      const r = document.createElement('input');
      r.type = 'radio'; r.name = 'workerId'; r.value = d.workerId;
      if (prevDir ? prevDir === d.workerId : idx === 0) r.checked = true;
      const sp = document.createElement('span');
      sp.textContent = museName(d.workerId, d.label) + '（' + d.ownerName + '）';
      lbl.append(r, sp);
      dirTrack.append(lbl);
    });
    $('borrow-empty').classList.toggle('hidden', (state.me.lendableDirectory || []).length > 0);
    $('borrow-form').classList.toggle('hidden', (state.me.lendableDirectory || []).length === 0);

    // 3. Grants list
    const gBox = $('grants-list');
    gBox.textContent = '';
    if (!grants.length) {
      const e = document.createElement('div');
      e.className = 'empty-state';
      e.textContent = '尚無跨成員雙向借用紀錄。';
      gBox.append(e);
    } else {
      for (const g of grants) {
        const row = document.createElement('article');
        const gRail = g.status === 'active' ? 'st-done' : g.status === 'revoked' ? 'st-private' : 'st-waiting';
        row.className = 'row-item task-item ' + gRail;
        const top = document.createElement('div');
        top.className = 'row-top';
        const title = document.createElement('div');
        title.className = 'row-title';
        title.textContent = museName(g.workerId, g.workerLabel) + '（' + g.lenderName + ' → ' + g.borrowerName + '）';
        const pill = document.createElement('span');
        pill.className = pillClass(g.status);
        pill.textContent = g.status === 'active' && !g.usable
          ? (g.effectiveActive ? '已同意，借用接單關閉' : '已到期') : statusLabel(g.status);
        if (!g.usable && g.status === 'active') pill.className = 'pill warn';
        top.append(title, pill);

        const meta = document.createElement('div');
        meta.className = 'worker-metrics';
        const gm1 = document.createElement('span');
        gm1.textContent = '每日上限 ' + g.dailyTaskCap + ' 次';
        const gm2 = document.createElement('span');
        gm2.textContent = '代理間協作：' + (g.capabilities?.agent_to_agent ? '開（深度<= ' + g.capabilities.maxAgentDepth + '）' : '關');
        const gm3 = document.createElement('span');
        gm3.textContent = '到期：' + (g.expiresAt || '').slice(0, 10);
        meta.append(gm1, gm2, gm3);

        const actions = document.createElement('div');
        actions.className = 'actions-row';
        const canApprove = (g.status === 'proposed_by_lender' && g.borrowerMemberId === state.me.member.memberId) ||
          (g.status === 'proposed_by_borrower' && g.lenderMemberId === state.me.member.memberId);
        if (canApprove) {
          const ab = document.createElement('button');
          ab.type = 'button'; ab.className = 'primary sm'; ab.textContent = '同意雙向授權';
          ab.addEventListener('click', async () => {
            ab.disabled = true;
            ab.textContent = '處理中…';
            try {
              await api('/grants/' + encodeURIComponent(g.grantId) + '/approve', 'POST', {});
              showToast('已同意授權，授權不代表可接單');
              await refresh();
            } catch (err) {
              pushAlert(err.message);
              ab.disabled = false;
              ab.textContent = '同意雙向授權';
            }
          });
          actions.append(ab);
        }
        if (g.status !== 'revoked') {
          const rb = document.createElement('button');
          rb.type = 'button'; rb.className = 'danger-ghost sm'; rb.textContent = '撤銷授權';
          rb.addEventListener('click', () => { state.confirmRevokeGrantId = g.grantId; renderAccess(); });
          actions.append(rb);
        }
        row.append(top, meta);
        if (actions.children.length) row.append(actions);

        if (state.confirmRevokeGrantId === g.grantId) {
          const pop = document.createElement('div');
          pop.className = 'confirm-inline';
          const txt = document.createElement('span');
          txt.textContent = '確定撤銷此雙向借用？進行中的借用任務會立即收到停止訊號。';
          const yes = document.createElement('button');
          yes.type = 'button'; yes.className = 'danger sm'; yes.textContent = '確認撤銷借用';
          yes.addEventListener('click', async () => {
            yes.disabled = true;
            yes.textContent = '撤銷中…';
            try {
              await api('/grants/' + encodeURIComponent(g.grantId) + '/revoke', 'POST', { reason: 'member-revoked' });
              state.confirmRevokeGrantId = null;
              showToast('已撤銷雙向授權');
              await refresh();
            } catch (err) {
              pushAlert(err.message);
              yes.disabled = false;
              yes.textContent = '確認撤銷借用';
            }
          });
          const no = document.createElement('button');
          no.type = 'button'; no.className = 'sm'; no.textContent = '取消';
          no.addEventListener('click', () => { state.confirmRevokeGrantId = null; renderAccess(); });
          pop.append(txt, yes, no);
          row.append(pop);
        }
        gBox.append(row);
      }
    }

    // 4. Break-glass inspection & tamper-evident audit trail
    const aBox = $('audit-list');
    aBox.textContent = '';
    const insList = state.me.inspections || [];
    for (const ins of insList) {
      if (ins.effectiveActive) {
        const activeRow = document.createElement('div');
        activeRow.className = 'banner warn';
        const txt = document.createElement('span');
        txt.textContent = '例外查閱進行中（任務 ' + ins.scope.taskId + ' · ' + (ins.mode === 'emergency' ? '緊急單方解鎖' : '你已同意') + ' · 已讀 ' + ins.readCount + ' 次）';
        const stopBtn = document.createElement('button');
        stopBtn.type = 'button'; stopBtn.className = 'danger sm'; stopBtn.textContent = '提前中止查閱';
        stopBtn.addEventListener('click', async () => {
          try {
            await api('/inspections/' + encodeURIComponent(ins.inspectionId) + '/respond', 'POST', { decision: 'revoke' });
            showToast('已立即重新上鎖');
            await refresh();
          } catch (err) { pushAlert(err.message); }
        });
        activeRow.append(txt, stopBtn);
        aBox.append(activeRow);
      }
    }
    const entries = state.me.audit?.entries || [];
    if (!entries.length) {
      const e = document.createElement('div');
      e.className = 'row-meta';
      e.textContent = '尚無任何擁有者例外查閱紀錄（平時擁有者無法讀取你的任務內容）。';
      aBox.append(e);
    } else {
      for (const e of entries.slice(0, 20)) {
        const r = document.createElement('div');
        r.className = 'audit-row num';
        const left = document.createElement('span');
        left.textContent = '#' + e.seq + ' · ' + e.type + (e.taskId ? ' · ' + e.taskId : '') + (e.mode ? '（' + e.mode + '）' : '') + (e.reason ? ' · ' + e.reason : '');
        const right = document.createElement('span');
        right.className = 'row-meta';
        right.textContent = relTime(e.at);
        r.append(left, right);
        aBox.append(r);
      }
    }
  }

  let refreshSerial = 0;
  const safeToRefresh = () => state.me && !document.hidden && (['tasks', 'inbox'].includes(state.tab) ||
    (state.tab === 'access' && !!state.activePair && !state.confirmRevokeWorkerId && !state.confirmRevokeGrantId)) &&
    !state.revisingTaskId && !document.activeElement?.matches('input,textarea,select') &&
    !Array.from(document.querySelectorAll('#inbox-list input')).some(input => input.value) &&
    !document.querySelector('#dispatch-form input[name="target"]:checked:not([value="auto"])');
  async function refresh(background = false) {
    const serial = ++refreshSerial;
    try {
      const sess = background ? { authenticated: true } : await api('/session');
      if (serial !== refreshSerial) return;
      if (!sess.authenticated) {
        state.me = null;
        setLoggedInView(false);
        return;
      }
      const me = await api('/me');
      if (serial !== refreshSerial || (background && !safeToRefresh())) return;
      state.me = me;
      setLoggedInView(true);
      renderAll();
    } catch (err) {
      if (serial !== refreshSerial) return;
      if (err.status === 401) {
        state.me = null;
        setLoggedInView(false);
      } else {
        pushAlert('無法同步資料：' + err.message);
      }
    }
  }

  // Prefill ?invite= query param
  const urlInvite = new URLSearchParams(location.search).get('invite');
  if (urlInvite) $('redeem-form').elements.code.value = urlInvite;

  $('redeem-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = $('redeem-form');
    const btn = $('redeem-btn');
    btn.disabled = true;
    try {
      await api('/redeem', 'POST', {
        code: f.elements.code.value.trim(),
        displayName: f.elements.displayName.value.trim(),
      });
      if (history.replaceState) history.replaceState({}, '', '/app');
      showToast('已啟用你的隔離空間');
      await refresh();
    } catch (err) {
      pushAlert('啟用失敗：' + err.message);
    } finally { btn.disabled = false; }
  });

  $('logout-btn').addEventListener('click', async () => {
    try { await api('/logout', 'POST', {}); } catch {}
    refreshSerial++;
    state.me = null;
    setLoggedInView(false);
    showToast('已安全登出');
  });

  $('refresh-btn').addEventListener('click', () => refresh().then(() => showToast('已更新')));

  for (const fbtn of document.querySelectorAll('#panel-tasks [data-filter]')) {
    fbtn.addEventListener('click', () => {
      state.taskFilter = fbtn.dataset.filter;
      renderTasks();
    });
  }
  $('member-go-dispatch')?.addEventListener('click', () => {
    switchTab('dispatch');
    $('dispatch-form').elements.title.focus();
  });

  $('dispatch-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = $('dispatch-form');
    const btn = $('dispatch-btn');
    const targetVal = f.querySelector('input[name="target"]:checked:not(:disabled)')?.value;
    if (!targetVal) return pushAlert('請重新選擇可接單的 Muse');
    const prioVal = f.querySelector('input[name="priority"]:checked')?.value || 'medium';
    btn.disabled = true;
    btn.textContent = '送出中…';
    try {
      const res = await sendTask(f, {
        title: f.elements.title.value.trim(),
        prompt: f.elements.prompt.value.trim(),
        requestedTarget: targetVal,
        expectedGeneration: state.chosenGeneration,
        expectedGrantId: state.chosenGrant,
        allowSharing: !f.elements.noSharing.checked,
        priority: prioVal,
        live: true,
      });
      f.reset();
      state.chosenTarget = state.chosenGeneration = state.chosenGrant = undefined;
      showToast('已排隊，等待 Muse 接單');
      await refresh();
      state.taskFilter = 'all';
      renderTasks();
      switchTab('tasks');
      if (res.task?.taskId) focusTask(res.task.taskId);
    } catch (err) {
      pushAlert('派單失敗：' + err.message);
    } finally {
      btn.textContent = '送出任務';
      updateDispatchAccess();
    }
  });

  $('note-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = $('note-form');
    const btn = f.querySelector('button[type="submit"]');
    if (btn) { btn.disabled = true; btn.textContent = '儲存中…'; }
    try {
      await api('/notes', 'POST', { name: f.elements.name.value.trim(), content: f.elements.content.value });
      f.reset();
      showToast('已儲存隔離筆記');
      await refresh();
    } catch (err) { pushAlert('儲存筆記失敗：' + err.message); }
    finally { if (btn) { btn.disabled = false; btn.textContent = '儲存筆記'; } }
  });

  $('worker-create-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = $('worker-create-form');
    const btn = f.querySelector('button[type="submit"]');
    if (btn) { btn.disabled = true; btn.textContent = '新增中…'; }
    try {
      const result = await api('/workers', 'POST', {
        slug: f.elements.slug.value.trim(),
        label: f.elements.label.value.trim(),
        lendable: f.elements.lendable.checked,
      });
      f.reset();
      await refresh();
      const next = [...$('own-workers-list').querySelectorAll('[data-worker]')].find(b => b.dataset.worker === result.worker.id);
      next?.focus();
      next?.scrollIntoView({ block: 'center' });
      showToast('已新增，請取得連接指令');
    } catch (err) { pushAlert('新增失敗：' + err.message); }
    finally { if (btn) { btn.disabled = false; btn.textContent = '新增 Muse 帳號'; } }
  });

  $('copy-pair-btn').addEventListener('click', async () => {
    if (!state.activePair) return;
    const btn = $('copy-pair-btn');
    const ok = await copyText(state.activePair.setupInstruction);
    if (ok) {
      btn.className = 'copied full';
      btn.textContent = '已複製配對指令到剪貼簿';
      showToast('已複製！直接貼給你的 Muse 即可');
      setTimeout(() => {
        if (state.activePair && !btn.hidden) {
          btn.className = 'primary full';
          btn.textContent = '再次複製配對指令';
        }
      }, 2200);
    } else {
      $('pair-textarea').select();
      pushAlert('請長按下方文字框全選複製', true);
    }
  });
  $('close-pair-btn').addEventListener('click', clearPair);

  $('borrow-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = $('borrow-form');
    const workerId = f.querySelector('input[name="workerId"]:checked')?.value || '';
    if (!workerId) return pushAlert('請選擇欲借用的工作者');
    const btn = f.querySelector('button[type="submit"]');
    if (btn) { btn.disabled = true; btn.textContent = '送出中…'; }
    try {
      await api('/grants/propose', 'POST', {
        workerId,
        dailyTaskCap: Number(f.elements.dailyTaskCap.value || 15),
        capabilities: { submit_task: true, ask_borrower: true, agent_to_agent: f.elements.a2a.checked },
        note: f.elements.note.value.trim(),
      });
      f.reset();
      await refresh();
      switchTab('inbox');
      showToast('已送出借用申請，等待對方確認授權');
    } catch (err) { pushAlert('送出失敗：' + err.message); }
    finally { if (btn) { btn.disabled = false; btn.textContent = '送出借用申請'; } }
  });

  setInterval(() => { if (safeToRefresh()) refresh(true); }, 8000);
  refresh();
`;

const hash = value => "'sha256-" + createHash('sha256').update(value).digest('base64') + "'";

export const MEMBER_UI_HEADERS = Object.freeze({
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'none'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; img-src data:; style-src " +
    hash(css) + '; script-src ' + hash(js),
});

export const MEMBER_UI_HTML = `<!doctype html>
<html lang="zh-Hant-TW">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>OmniMuse 朋友協作空間</title>
<link rel="icon" href="data:,">
<style>${css}</style>
</head>
<body>
${portraits}
<header class="app-header">
  <div class="header-inner">
    <div class="brand">
      <div class="brand-mark" aria-hidden="true">${mark}</div>
      <div>
        <div class="brand-title">OmniMuse</div>
        <div class="brand-sub"><span class="dot"></span><span id="header-sub">私人邀請制協作空間</span></div>
      </div>
    </div>
    <div class="header-tools">
      <button id="refresh-btn" type="button" class="icon-btn sm hidden" aria-label="重新整理" title="重新整理">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>
      </button>
      <button id="logout-btn" type="button" class="sm hidden">登出</button>
      <button id="theme-btn" type="button" class="icon-btn sm" aria-label="切換深淺主題" title="切換主題">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
      </button>
    </div>
  </div>
  <nav id="desk-tabs" class="desk-tabs hidden" role="tablist" aria-label="成員分頁">
    <button class="desk-tab" type="button" role="tab" data-tab="inbox" aria-selected="true">首頁 <span class="badge inbox-badge hidden">0</span></button>
    <button class="desk-tab" type="button" role="tab" data-tab="dispatch" aria-selected="false">派單</button>
    <button class="desk-tab" type="button" role="tab" data-tab="tasks" aria-selected="false">任務</button>
    <button class="desk-tab" type="button" role="tab" data-tab="notes" aria-selected="false">筆記</button>
    <button class="desk-tab" type="button" role="tab" data-tab="access" aria-selected="false">授權與 Muse</button>
  </nav>
</header>

<main class="main">
  <div id="alerts" aria-live="polite"></div>

  <!-- INVITE REDEMPTION SCREEN -->
  <section id="auth-screen" class="auth-wrap">
    <div class="section">
      <div class="invite-top">
        <div><small>OmniMuse　/　私人邀請</small><h1>歡迎來到你的空間</h1></div>
        <svg viewBox="0 0 88 76" aria-hidden="true">
          <path fill="#1e47b8" d="M8 32 42 7l34 25v35H8Z"/>
          <path fill="#fffdf4" d="M16 16h52v40H16Z"/>
          <circle cx="42" cy="32" r="9" fill="#f58b55"/>
          <path fill="#7295e5" d="M8 32 42 54l34-22v35H8Z"/>
          <path fill="#345bbf" d="m8 67 34-23 34 23Z"/>
          <path fill="#fa9664" d="m76 3 3 9 8 3-8 3-3 9-3-9-8-3 8-3Z"/>
        </svg>
      </div>
      <div class="sec-body">
        <p class="invite-privacy">你的任務、檔案和筆記會分開保存。管理者若需例外查閱，會先通知你，並留下查閱紀錄。</p>
        <form id="redeem-form" class="form-stack">
          <label class="field">一次性邀請碼（或重登碼）
            <input type="text" name="code" placeholder="om_inv_..." required autocomplete="off">
          </label>
          <label class="field">你的顯示名稱
            <input type="text" name="displayName" placeholder="例如：小明" required maxlength="40">
          </label>
          <button id="redeem-btn" type="submit" class="primary full">進入我的空間 →</button>
        </form>
      </div>
    </div>
  </section>

  <!-- LOGGED-IN APP SHELL -->
  <div id="app-shell" class="hidden">
    <section id="panel-inbox" class="panel" role="tabpanel">
      <div id="member-reviews"></div>
      <div class="stat-strip">
        <div class="stat-cell"><span class="stat-label">待處理</span><span id="kpi-attention" class="stat-val">0</span></div>
        <div class="stat-cell"><span class="stat-label">可接單的 Muse</span><span id="kpi-workers" class="stat-val">0 位</span></div>
        <div class="stat-cell"><span class="stat-label">我的任務</span><span id="kpi-tasks" class="stat-val">0</span></div>
        <div class="stat-cell"><span class="stat-label">查閱紀錄</span><span id="kpi-audit" class="stat-val">完整</span></div>
      </div>
      <div id="welcome">
        <div class="coast">
          ${coast}
          <small>我的私人空間</small>
          <h1 id="welcome-title">歡迎加入</h1>
          <p id="welcome-sub"></p>
        </div>
        <div id="welcome-choices" class="people"></div>
        <p id="welcome-note"></p>
      </div>
      <div class="section">
        <div class="sec-head"><h2 class="sec-title">需要你處理</h2><span class="sec-sub">例外查閱告知 · 雙向授權 · 任務提問</span></div>
        <div id="inbox-list" class="row-list"></div>
      </div>
    </section>

    <section id="panel-dispatch" class="panel" role="tabpanel" hidden>
      <div class="section">
        <div class="sec-head"><h2 class="sec-title">派發任務</h2><span class="sec-sub">請選擇可接單的自有 Muse。</span></div>
        <div class="sec-body">
          <div id="no-worker-hint" class="banner warn hidden"><span>目前沒有能接單的 Muse。若已連接，請確認背景測試、最近連線和額度。也可以向朋友申請借用。</span><button type="button" id="find-muse">連接或借用 Muse</button></div>
          <form id="dispatch-form" class="form-stack">
            <label class="field">任務標題<input type="text" name="title" placeholder="例如：整理這份主題重點" required maxlength="160"></label>
            <label class="field">任務指示<textarea name="prompt" placeholder="描述你想完成的目標與交付格式" required></textarea></label>
            <fieldset class="seg">
              <legend>交給哪位 Muse？</legend>
              <div id="dispatch-target-track" class="seg-track"></div>
            </fieldset>
            <fieldset class="seg">
              <legend>優先級</legend>
              <div class="seg-track">
                <label class="seg-opt"><input type="radio" name="priority" value="medium" checked><span>medium</span></label>
                <label class="seg-opt"><input type="radio" name="priority" value="high"><span>high</span></label>
                <label class="seg-opt"><input type="radio" name="priority" value="low"><span>low</span></label>
              </div>
            </fieldset>
            <label class="check-row"><input id="member-private" name="noSharing" type="checkbox"><span>不分享，僅限自有助理處理，禁止轉交</span></label>
            <div id="loan-preview" class="review-quote" hidden></div>
            <p id="member-private-hint" class="hint" hidden>目前選到借用的助理，請重新選擇自有助理。</p>
            <button id="dispatch-btn" type="submit" class="primary">送出任務</button>
          </form>
        </div>
      </div>
    </section>

    <section id="panel-tasks" class="panel" role="tabpanel" hidden>
      <div class="page-head">
        <div class="page-head-main">
          <h1 class="page-title">我的任務</h1>
          <p id="member-tasks-sub" class="page-sub">僅本人可見 · 進度、成果與退回修訂都在這裡</p>
        </div>
        <button id="member-go-dispatch" type="button" class="primary sm">＋ 新派單</button>
      </div>
      <div class="section">
        <div class="filter-bar">
          <div class="filter-tabs" role="group" aria-label="任務狀態篩選">
            <button type="button" class="filter-tab" data-filter="all" aria-pressed="true">全部 <span class="filter-count">0</span></button>
            <button type="button" class="filter-tab" data-filter="waiting" aria-pressed="false">等你回覆 <span class="filter-count">0</span></button>
            <button type="button" class="filter-tab" data-filter="active" aria-pressed="false">進行中 <span class="filter-count">0</span></button>
            <button type="button" class="filter-tab" data-filter="done" aria-pressed="false">已完成 <span class="filter-count">0</span></button>
          </div>
        </div>
        <div id="tasks-list" class="row-list"></div>
      </div>
    </section>

    <section id="panel-notes" class="panel" role="tabpanel" hidden>
      <div class="section">
        <div class="sec-head"><h2 class="sec-title">我的隔離記憶筆記</h2><span class="sec-sub">派單時自動按需切片 · 絕不與他人混用</span></div>
        <div class="sec-body">
          <form id="note-form" class="form-stack">
            <label class="field">檔名（須以 .md 或 .txt 結尾）<input type="text" name="name" placeholder="例如：project-notes.md" required maxlength="64"></label>
            <label class="field">內容<textarea name="content" placeholder="# 標題&#10;寫下任務背景與規則…" required></textarea></label>
            <button type="submit" class="primary">儲存筆記</button>
          </form>
        </div>
        <div id="notes-list" class="row-list"></div>
      </div>
    </section>

    <section id="panel-access" class="panel" role="tabpanel" hidden>
      <div class="page-head">
        <div class="page-head-main">
          <h1 class="page-title">我的 Muse 與借用</h1>
          <p id="member-access-sub" class="page-sub">管理自有 Muse 連接、雙向借用與隱私稽核</p>
        </div>
      </div>

      <div id="pair-box" class="section pair-box hidden">
        <div class="row-top">
          <strong id="pair-title">連接 Muse</strong>
          <span id="pair-status-pill" class="pill accent">等待連接</span>
        </div>
        <div class="pair-steps-trail">
          <div id="m-step-1" class="step-chip active">1. 貼給 Muse</div>
          <div id="m-step-2" class="step-chip">2. 點 Connect</div>
          <div id="m-step-3" class="step-chip">3. 背景就緒</div>
        </div>
        <p id="pair-help" class="hint" aria-live="polite"></p>
        <button type="button" id="pair-next" class="primary full" hidden>指定這位 Muse 交辦</button>
        <button id="copy-pair-btn" type="button" class="primary full">一鍵複製配對指令</button>
        <textarea id="pair-textarea" class="copy-area" readonly aria-label="配對指令"></textarea>
        <div class="actions-row">
          <button id="close-pair-btn" type="button" class="sm">收起配對面板</button>
        </div>
      </div>

      <div class="access-layout">
        <div class="access-main">
          <div class="section">
            <div class="sec-head"><h2 class="sec-title">我的 Muse 帳號</h2><span class="sec-sub">新增帳號後取得連接指令，再貼到 Muse 的私人對話。</span></div>
            <div id="own-workers-list" class="row-list"></div>
            <div class="sec-body">
              <div class="setting-title">登記新的自有 Muse</div>
              <form id="worker-create-form" class="form-stack">
                <label class="field">代號（小寫英文／數字）<input type="text" name="slug" placeholder="例如：muse1" required maxlength="20"></label>
                <label class="field">顯示名稱<input type="text" name="label" placeholder="例如：我的主力小助手" required maxlength="60"></label>
                <label class="check-row"><input type="checkbox" name="lendable"><span>允許其他成員申請雙向借用（仍須我親手點同意）</span></label>
                <button type="submit" class="primary">新增 Muse 帳號</button>
              </form>
            </div>
          </div>

          <div class="section">
            <div class="sec-head"><h2 class="sec-title">向朋友借用 Muse</h2><span class="sec-sub">本版未接入雙向隔離驗證器，雙方同意後仍不能借用接單。可隨時撤銷授權。</span></div>
            <div id="grants-list" class="row-list"></div>
            <div class="sec-body">
              <div id="borrow-empty" class="row-meta">目前沒有朋友開放借用。</div>
              <form id="borrow-form" class="form-stack hidden">
                <fieldset class="seg">
                  <legend>向其他成員申請借用</legend>
                  <div id="borrow-worker-track" class="seg-track"></div>
                </fieldset>
                <label class="field">希望每日任務上限<input type="number" name="dailyTaskCap" value="15" min="1" max="100"></label>
                <label class="check-row"><input type="checkbox" name="a2a"><span>申請允許「代理間協作」（讓我的 Muse 呼叫該工作者）</span></label>
                <label class="field">申請說明（選填）<input type="text" name="note" placeholder="例如：偶爾協助查詢資料" maxlength="160"></label>
                <button type="submit" class="primary">送出借用申請</button>
              </form>
            </div>
          </div>
        </div>

        <aside class="access-side">
          <div class="section">
            <div class="sec-head"><h2 class="sec-title">隱私保護與例外查閱稽核</h2><span class="sec-sub">可查看誰在什麼時候查閱過你的資料</span></div>
            <div class="sec-body"><div id="audit-list"></div></div>
          </div>
        </aside>
      </div>
    </section>
  </div>
</main>

<nav id="mob-nav" class="mob-nav hidden" role="tablist" aria-label="行動導覽">
  <button class="mob-tab" type="button" role="tab" data-tab="inbox" aria-selected="true">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>
    <span>首頁</span><span class="badge inbox-badge hidden">0</span>
  </button>
  <button class="mob-tab" type="button" role="tab" data-tab="dispatch" aria-selected="false">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
    <span>派單</span>
  </button>
  <button class="mob-tab" type="button" role="tab" data-tab="tasks" aria-selected="false">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
    <span>任務</span>
  </button>
  <button class="mob-tab" type="button" role="tab" data-tab="notes" aria-selected="false">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
    <span>筆記</span>
  </button>
  <button class="mob-tab" type="button" role="tab" data-tab="access" aria-selected="false">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
    <span>授權</span>
  </button>
</nav>

<div id="toast" role="status" aria-live="polite"></div>
<script>${js}</script>
</body>
</html>`;

export function renderMemberPortalPage(res) {
  res.writeHead(200, MEMBER_UI_HEADERS);
  res.end(MEMBER_UI_HTML);
}
