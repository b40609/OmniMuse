// OmniMuse Orchestrator Operator Console (Operate-grade mobile + desktop UI).
// Zero external dependencies, strict SHA-256 CSP, 100dvh, >=16px inputs, >=44px touch targets,
// tabbed navigation, one-tap clipboard copy with iOS fallback, live 3-step pairing tracker, light/dark themes.

import { createHash } from 'node:crypto';

const css = `
  :root {
    --bg: #f5f7f9;
    --surface: #ffffff;
    --surface-2: #edf2f5;
    --border: #d7e1e8;
    --border-strong: #b6c6d2;
    --ink: #0f1b24;
    --ink-2: #4a5e6d;
    --ink-3: #6c8090;
    --accent: #0d746d;
    --accent-hover: #0a5e58;
    --accent-soft: #e4f4f2;
    --accent-ink: #08544f;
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
  ::selection { background: var(--accent-soft); color: var(--ink); }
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

  /* Header */
  .app-header {
    position: sticky;
    top: 0;
    z-index: 20;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
  }
  .header-inner {
    max-width: 960px;
    margin: 0 auto;
    padding: 10px 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .brand-mark {
    width: 32px;
    height: 32px;
    border-radius: 9px;
    background: var(--accent);
    color: #ffffff;
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }
  .brand-title {
    font-size: 16px;
    font-weight: 700;
    letter-spacing: -.02em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .brand-sub {
    font-size: 12px;
    color: var(--ink-2);
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: var(--ink-3);
    display: inline-block;
    flex-shrink: 0;
  }
  .dot.live { background: var(--ok); }
  .dot.paused { background: var(--err); }
  .dot.warn { background: var(--warn); }

  .header-tools {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  /* Desktop top tabs */
  .desk-tabs {
    display: none;
    max-width: 960px;
    margin: 0 auto;
    padding: 0 16px;
    gap: 4px;
    border-top: 1px solid var(--border);
  }
  .desk-tab {
    position: relative;
    background: transparent;
    color: var(--ink-2);
    border: 0;
    border-radius: 0;
    padding: 12px 14px;
    min-height: 44px;
    font-size: 14px;
    font-weight: 600;
    border-bottom: 2px solid transparent;
  }
  .desk-tab[aria-selected="true"] {
    color: var(--accent-ink);
    border-bottom-color: var(--accent);
  }

  /* Mobile bottom bar */
  .mob-nav {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 30;
    background: var(--surface);
    border-top: 1px solid var(--border);
    padding: 6px 6px max(6px, env(safe-area-inset-bottom));
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 2px;
  }
  .mob-tab {
    background: transparent;
    color: var(--ink-2);
    border: 0;
    border-radius: var(--radius-sm);
    min-height: 48px;
    padding: 4px 2px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    font-size: 11px;
    font-weight: 600;
    position: relative;
  }
  .mob-tab[aria-selected="true"] {
    color: var(--accent-ink);
    background: var(--accent-soft);
  }
  .badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 18px;
    height: 18px;
    padding: 0 5px;
    border-radius: 999px;
    background: var(--err);
    color: #ffffff;
    font-size: 11px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .mob-tab .badge {
    position: absolute;
    top: 4px;
    right: 16%;
  }

  @media (min-width: 760px) {
    body { padding-bottom: 40px; }
    .mob-nav { display: none; }
    .desk-tabs { display: flex; }
  }

  /* Main layout */
  .main {
    max-width: 960px;
    margin: 0 auto;
    padding: 16px;
    display: grid;
    gap: 16px;
  }
  .panel {
    display: grid;
    gap: 16px;
  }
  .panel[hidden] { display: none; }
  .sr-copy {
    position: fixed;
    left: -9999px;
    top: 0;
    opacity: 0;
    pointer-events: none;
  }
  .legacy-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 12px 14px;
    border-radius: var(--radius-md);
    border: 1px dashed var(--border-strong);
    color: var(--ink-2);
    font-size: 13px;
  }

  /* Buttons & controls */
  button, a.btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-height: 44px;
    padding: 0 14px;
    border-radius: var(--radius-sm);
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    line-height: 1;
    cursor: pointer;
    text-decoration: none;
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--ink);
    transition: background-color .16s ease, border-color .16s ease, opacity .16s ease;
    white-space: nowrap;
  }
  button:hover:not(:disabled), a.btn:hover { background: var(--surface-2); }
  button:active:not(:disabled) { opacity: .88; }
  button:disabled { opacity: .55; cursor: not-allowed; }
  button.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: #ffffff;
  }
  button.primary:hover:not(:disabled) {
    background: var(--accent-hover);
    border-color: var(--accent-hover);
  }
  button.copied {
    background: var(--ok);
    border-color: var(--ok);
    color: #ffffff;
  }
  button.danger {
    background: var(--err);
    border-color: var(--err);
    color: #ffffff;
  }
  button.danger-ghost {
    background: transparent;
    border-color: var(--err);
    color: var(--err);
  }
  button.danger-ghost:hover:not(:disabled) { background: var(--err-soft); }
  button.icon-btn {
    min-width: 44px;
    padding: 0 10px;
  }
  button.sm {
    min-height: 44px;
    padding: 0 12px;
    font-size: 13px;
  }
  button.full { width: 100%; }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

  /* Banners & Alerts */
  #alerts { display: grid; gap: 8px; }
  .banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border);
    background: var(--err-soft);
    color: var(--err);
    font-size: 14px;
    font-weight: 550;
  }
  .banner.warn { background: var(--warn-soft); color: var(--warn); }
  .banner-actions { display: flex; gap: 8px; flex-shrink: 0; }

  /* Surface sections (no nested cards) */
  .section {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-sm);
    overflow: hidden;
  }
  .sec-head {
    padding: 14px 16px;
    border-bottom: 1px solid var(--border);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .sec-title {
    margin: 0;
    font-size: 15px;
    font-weight: 700;
    letter-spacing: -.01em;
  }
  .sec-sub {
    font-size: 13px;
    color: var(--ink-2);
  }
  .sec-body { padding: 16px; display: grid; gap: 14px; }

  /* Flat metric strip (1px hairline grid, zero double borders) */
  .stat-strip {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 1px;
    background: var(--border);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    overflow: hidden;
  }
  @media (min-width: 640px) {
    .stat-strip { grid-template-columns: repeat(4, 1fr); }
  }
  .stat-cell {
    padding: 12px 14px;
    background: var(--surface);
    display: grid;
    gap: 2px;
  }
  .stat-label { font-size: 12px; color: var(--ink-2); }
  .stat-val { font-size: 20px; font-weight: 700; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }

  /* List rows separated by hairlines (clean, zero nested boxes) */
  .row-list { display: grid; }
  .row-item {
    padding: 14px 16px;
    border-bottom: 1px solid var(--border);
    display: grid;
    gap: 10px;
  }
  .row-item:last-child { border-bottom: 0; }
  .row-top {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }
  .row-title {
    font-size: 15px;
    font-weight: 650;
    word-break: break-word;
  }
  .row-meta {
    font-size: 13px;
    color: var(--ink-2);
    word-break: break-word;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 650;
    background: var(--surface-2);
    color: var(--ink-2);
    white-space: nowrap;
  }
  .pill.ok { background: var(--ok-soft); color: var(--ok); }
  .pill.warn { background: var(--warn-soft); color: var(--warn); }
  .pill.err { background: var(--err-soft); color: var(--err); }
  .pill.accent { background: var(--accent-soft); color: var(--accent-ink); }

  /* Form controls (>=16px font to prevent iOS Safari zoom) */
  form.form-stack { display: grid; gap: 14px; }
  .field-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 12px;
  }
  @media (min-width: 640px) {
    .field-grid { grid-template-columns: 1fr 1fr; }
  }
  label.field {
    display: grid;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
  }
  input[type="text"], input[type="number"], textarea {
    width: 100%;
    min-height: 44px;
    padding: 10px 12px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--ink);
    caret-color: var(--accent);
    font: inherit;
    font-size: 16px;
    line-height: 1.45;
  }
  input[type="text"]:focus, input[type="number"]:focus, textarea:focus {
    border-color: var(--accent);
    outline: none;
    box-shadow: 0 0 0 3px var(--accent-soft);
  }
  .revise-box {
    padding: 12px 14px;
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    border: 1px solid var(--border);
    display: grid;
    gap: 10px;
  }
  .day-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .day-pill {
    position: relative;
    display: inline-flex;
  }
  .day-pill input[type="checkbox"] {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
    pointer-events: none;
  }
  .day-pill span {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    min-height: 44px;
    padding: 0 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--ink-2);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }
  .day-pill input[type="checkbox"]:checked + span {
    background: var(--accent);
    border-color: var(--accent);
    color: #ffffff;
  }
  textarea { min-height: 96px; resize: vertical; }
  .check-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    font-size: 14px;
    font-weight: 550;
    color: var(--ink);
    cursor: pointer;
  }
  .check-row input[type="checkbox"] {
    width: 20px;
    height: 20px;
    accent-color: var(--accent);
    margin: 0;
  }

  /* Segmented radio groups (touch-friendly, zero WebKit select CSP issue) */
  fieldset.seg {
    border: 0;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  fieldset.seg legend {
    padding: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
  }
  .seg-track {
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
    pointer-events: none;
  }
  .seg-opt span {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    min-height: 44px;
    padding: 0 12px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--ink-2);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color .15s ease, color .15s ease, border-color .15s ease;
  }
  .seg-opt input[type="radio"]:checked + span {
    background: var(--accent);
    border-color: var(--accent);
    color: #ffffff;
  }
  .seg-opt input[type="radio"]:focus-visible + span {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .actions-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }

  /* Route preview summary */
  .route-summary {
    padding: 12px 14px;
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    border: 1px solid var(--border);
    display: grid;
    gap: 6px;
    font-size: 14px;
  }

  /* Result prose block */
  .deliverable {
    padding: 12px 14px;
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    font-size: 14px;
    line-height: 1.6;
    max-width: 72ch;
    white-space: pre-wrap;
    word-break: break-word;
  }

  /* Pairing guide wizard */
  .pair-box {
    padding: 16px;
    background: var(--surface-2);
    border-top: 1px solid var(--border);
    display: grid;
    gap: 12px;
  }
  .steps-bar {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
  }
  .step-chip {
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-2);
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .step-chip.active {
    border-color: var(--accent);
    color: var(--accent-ink);
    background: var(--accent-soft);
  }
  .step-chip.done {
    border-color: var(--ok);
    color: var(--ok);
    background: var(--ok-soft);
  }
  .copy-area {
    width: 100%;
    min-height: 130px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 16px;
    line-height: 1.45;
    background: var(--surface);
    color: var(--ink);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    padding: 10px 12px;
  }

  /* Inline popconfirm */
  .confirm-inline {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    border-radius: var(--radius-sm);
    background: var(--err-soft);
    color: var(--err);
    font-size: 13px;
    font-weight: 600;
  }

  details.tech {
    font-size: 13px;
    color: var(--ink-2);
  }
  details.tech summary {
    cursor: pointer;
    min-height: 36px;
    display: inline-flex;
    align-items: center;
    font-weight: 600;
  }
  .audit-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 6px;
    padding: 8px 0;
    border-bottom: 1px solid var(--border);
    font-size: 13px;
  }
  .audit-row:last-child { border-bottom: 0; }
  .empty-state {
    padding: 28px 16px;
    text-align: center;
    display: grid;
    justify-items: center;
    gap: 10px;
    color: var(--ink-2);
  }
  .empty-state p { margin: 0; max-width: 44ch; font-size: 14px; }

  #toast {
    position: fixed;
    left: 50%;
    bottom: calc(var(--nav-h) + max(14px, env(safe-area-inset-bottom)));
    transform: translateX(-50%);
    background: var(--ink);
    color: var(--surface);
    padding: 8px 16px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 600;
    box-shadow: var(--shadow-md);
    opacity: 0;
    pointer-events: none;
    transition: opacity .18s ease;
    z-index: 50;
    max-width: calc(100vw - 32px);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    text-align: center;
  }
  #toast.show { opacity: 1; }
  @media (min-width: 760px) {
    #toast { bottom: 24px; }
  }
  .hidden { display: none !important; }
`;

const js = `
  const $ = id => document.getElementById(id);
  const state = {
    tab: 'inbox',
    taskFilter: 'all',
    summary: null,
    tasks: [],
    routines: [],
    events: [],
    activePair: null, // { workerId, bindingId, generation, setupInstruction, expiresAt }
    pairPollTimer: null,
    countdownTimer: null,
    confirmingRevokeId: null,
    revisingTaskId: null,
    confirmingDeleteRoutineId: null,
  };

  // Theme preference
  function applyTheme(pref) {
    if (pref === 'light' || pref === 'dark') {
      document.documentElement.setAttribute('data-theme', pref);
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    const isDark = pref === 'dark' || (!pref && matchMedia('(prefers-color-scheme: dark)').matches);
    $('theme-btn').setAttribute('aria-label', isDark ? '切換至淺色模式' : '切換至深色模式');
    $('theme-btn').title = isDark ? '切換淺色' : '切換深色';
  }
  try { applyTheme(localStorage.getItem('omnimuse-theme')); } catch {}
  $('theme-btn').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    const isDark = cur === 'dark' || (!cur && matchMedia('(prefers-color-scheme: dark)').matches);
    const next = isDark ? 'light' : 'dark';
    try { localStorage.setItem('omnimuse-theme', next); } catch {}
    applyTheme(next);
  });

  // Toast & Alerts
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
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'sm';
    closeBtn.textContent = '關閉';
    closeBtn.addEventListener('click', () => div.remove());
    div.append(span, closeBtn);
    box.append(div);
  }

  // Reliable clipboard copy (Clipboard API + iOS Safari execCommand fallback)
  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {}
    }
    const ta = $('pair-textarea');
    if (ta) {
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      try {
        if (document.execCommand('copy')) return true;
      } catch {}
    }
    const tmp = document.createElement('textarea');
    tmp.value = text;
    tmp.setAttribute('readonly', '');
    tmp.className = 'sr-copy';
    document.body.append(tmp);
    tmp.focus();
    tmp.select();
    tmp.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    tmp.remove();
    return ok;
  }

  // API client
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

  function relTime(iso) {
    if (!iso) return '尚無紀錄';
    const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
    if (diffSec < 10) return '剛剛';
    if (diffSec < 60) return diffSec + ' 秒前';
    if (diffSec < 3600) return Math.floor(diffSec / 60) + ' 分鐘前';
    if (diffSec < 86400) return Math.floor(diffSec / 3600) + ' 小時前';
    return Math.floor(diffSec / 86400) + ' 天前';
  }

  function statusLabel(st) {
    const map = {
      queued: '排隊中', dispatched: '已派送', in_progress: '執行中',
      waiting_input: '等你拍板', blocked: '已阻斷', done: '已完成',
      failed: '失敗', cancelled: '已取消', ready: '在線就緒',
      connected: '待背景確認', pairing: '等待核准', revoked: '已撤權',
      unknown: '未知', available: '可用', exhausted: '額度耗盡',
    };
    return map[st] || st;
  }

  function pillClass(st) {
    if (['done', 'ready', 'available'].includes(st)) return 'pill ok';
    if (['waiting_input', 'queued', 'dispatched', 'in_progress', 'connected', 'pairing', 'stop_requested'].includes(st)) return 'pill warn';
    if (['blocked', 'failed', 'exhausted', 'revoked', 'stop_unknown'].includes(st)) return 'pill err';
    return 'pill';
  }

  // Tab switching
  function switchTab(name) {
    state.tab = name;
    for (const btn of document.querySelectorAll('[data-tab]')) {
      btn.setAttribute('aria-selected', btn.dataset.tab === name ? 'true' : 'false');
    }
    for (const p of document.querySelectorAll('.panel')) {
      p.hidden = p.id !== 'panel-' + name;
    }
  }
  for (const btn of document.querySelectorAll('[data-tab]')) {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  }

  // Renderers
  function renderHeader(summary) {
    const paused = Boolean(summary?.paused?.active);
    const bindings = summary?.nativeBindings || [];
    const awakeCount = bindings.filter(b => b.status === 'ready' && b.lastSignalAt && (Date.now() - Date.parse(b.lastSignalAt)) < 60000).length;
    const readyCount = bindings.filter(b => b.status === 'ready').length;

    $('status-dot').className = paused ? 'dot paused' : 'dot live';
    $('header-status-text').textContent = paused
      ? '派工已暫停'
      : (readyCount > 0 ? '運作中 · ' + awakeCount + '/' + readyCount + ' 原生在線' : '運作中');

    const pauseBtn = $('toggle-pause');
    pauseBtn.textContent = paused ? '恢復派工' : '暫停派工';
    pauseBtn.className = paused ? 'primary sm' : 'danger-ghost sm';

    // Paused persistent banner inside inbox
    const pBanner = $('paused-banner');
    if (paused) {
      pBanner.classList.remove('hidden');
      $('paused-reason').textContent = '全域派工已暫停（原因：' + (summary.paused.reason || 'operator-paused') + '）。新任務與原生領單均已鎖止。';
    } else {
      pBanner.classList.add('hidden');
    }

    // Inbox badge count
    const n = (summary?.attention?.totalItems || 0) + (paused ? 1 : 0);
    for (const b of document.querySelectorAll('.inbox-badge')) {
      if (n > 0) {
        b.textContent = String(n);
        b.classList.remove('hidden');
      } else {
        b.classList.add('hidden');
      }
    }

    // KPI strip
    $('kpi-attention').textContent = String(summary?.attention?.totalItems || 0);
    $('kpi-active').textContent = String((summary?.counts?.queued || 0) + (summary?.counts?.dispatched || 0) + (summary?.counts?.in_progress || 0) + (summary?.counts?.waiting_input || 0));
    $('kpi-done').textContent = String(summary?.counts?.done || 0);
    $('kpi-native').textContent = readyCount + ' 台';
  }

  function renderInbox(summary) {
    const list = $('attention-list');
    list.textContent = '';
    const attn = summary?.attention || { totalItems: 0, questions: [], stopConfirmations: [], providerLimits: [] };

    if (attn.totalItems === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      const p = document.createElement('p');
      p.textContent = '目前沒有卡住或等你拍板的事項。所有執行者皆處於正常待命或已完成狀態。';
      const cta = document.createElement('button');
      cta.type = 'button';
      cta.className = 'primary';
      cta.textContent = '前往建立新任務';
      cta.addEventListener('click', () => switchTab('dispatch'));
      empty.append(p, cta);
      list.append(empty);
      return;
    }

    for (const q of attn.questions || []) {
      const item = document.createElement('div');
      item.className = 'row-item';
      const top = document.createElement('div');
      top.className = 'row-top';
      const title = document.createElement('div');
      title.className = 'row-title';
      title.textContent = q.title + '（' + q.worker + ' 提問）';
      const pill = document.createElement('span');
      pill.className = 'pill warn';
      pill.textContent = '等你回覆';
      top.append(title, pill);

      const qBody = document.createElement('div');
      qBody.textContent = q.question;

      const input = document.createElement('input');
      input.type = 'text';
      input.placeholder = '輸入你的決定讓原任務接續執行…';

      const row = document.createElement('div');
      row.className = 'actions-row';
      for (const opt of q.options || []) {
        const ob = document.createElement('button');
        ob.type = 'button';
        ob.textContent = opt;
        ob.addEventListener('click', () => { input.value = opt; });
        row.append(ob);
      }
      const sendBtn = document.createElement('button');
      sendBtn.type = 'button';
      sendBtn.className = 'primary';
      sendBtn.textContent = '送出回覆並接續原任務';
      sendBtn.addEventListener('click', async () => {
        const ans = input.value.trim();
        if (!ans) return pushAlert('請先輸入回覆內容');
        try {
          await api('/tasks/' + encodeURIComponent(q.taskId) + '/answer', 'POST', { requestId: q.requestId, answer: ans });
          showToast('已送出回覆，原任務將接續');
          await refresh();
        } catch (err) { pushAlert(err.message); }
      });
      row.append(sendBtn);
      item.append(top, qBody, input, row);
      list.append(item);
    }

    for (const s of attn.stopConfirmations || []) {
      const item = document.createElement('div');
      item.className = 'row-item';
      const top = document.createElement('div');
      top.className = 'row-top';
      const title = document.createElement('div');
      title.className = 'row-title';
      title.textContent = s.title + '（待確認停止）';
      const pill = document.createElement('span');
      pill.className = 'pill err';
      pill.textContent = s.stopState;
      top.append(title, pill);

      const meta = document.createElement('div');
      meta.className = 'row-meta';
      meta.textContent = '執行者：' + s.worker + ' · 任務 ' + s.taskId + (s.stopReason ? ' · ' + s.stopReason : '');

      const row = document.createElement('div');
      row.className = 'actions-row';
      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = 'primary';
      okBtn.textContent = '確認已安全停止';
      okBtn.addEventListener('click', async () => {
        try {
          await api('/tasks/' + encodeURIComponent(s.taskId) + '/stop-confirm', 'POST', {
            attemptId: s.attemptId, confirmed: true, uncertainExternalAction: false, progressShareable: true,
          });
          showToast('已確認停止，可安全交接');
          await refresh();
        } catch (err) { pushAlert(err.message); }
      });
      row.append(okBtn);
      item.append(top, meta, row);
      list.append(item);
    }

    for (const lim of attn.providerLimits || []) {
      const item = document.createElement('div');
      item.className = 'row-item';
      const top = document.createElement('div');
      top.className = 'row-top';
      const title = document.createElement('div');
      title.className = 'row-title';
      title.textContent = lim.label + ' 額度受限（歸併）';
      const pill = document.createElement('span');
      pill.className = 'pill err';
      pill.textContent = '影響 ' + lim.affectedCount + ' 筆';
      top.append(title, pill);
      const meta = document.createElement('div');
      meta.className = 'row-meta';
      meta.textContent = '原因：' + lim.reason + (lim.affectedTaskIds.length ? ' · 任務：' + lim.affectedTaskIds.join(', ') : '');
      item.append(top, meta);
      list.append(item);
    }
  }

  function renderTasks() {
    const list = $('tasks');
    list.textContent = '';
    const filtered = state.tasks.filter(t => {
      if (state.taskFilter === 'active') return !['done', 'cancelled'].includes(t.status);
      if (state.taskFilter === 'done') return t.status === 'done';
      return true;
    });

    if (!filtered.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      const p = document.createElement('p');
      p.textContent = state.taskFilter === 'all' ? '台帳目前尚無任務，去「派單」建立第一筆吧。' : '此分類目前沒有任務。';
      empty.append(p);
      list.append(empty);
      return;
    }

    for (const task of filtered) {
      const cur = task.attempts.find(a => a.attemptId === task.currentAttemptId) || task.attempts[task.attempts.length - 1];
      const item = document.createElement('article');
      item.className = 'row-item';

      const top = document.createElement('div');
      top.className = 'row-top';
      const title = document.createElement('div');
      title.className = 'row-title';
      title.textContent = task.title;
      const pill = document.createElement('span');
      pill.className = pillClass(task.status);
      pill.textContent = statusLabel(task.status) + ' · ' + (cur?.worker || '-');
      top.append(title, pill);

      const meta = document.createElement('div');
      meta.className = 'row-meta num';
      meta.textContent =
        task.taskId +
        ' · ' + task.kind +
        ' · ' + task.priority +
        (cur?.externalRef?.identifier ? ' · ' + cur.externalRef.identifier : '') +
        (task.contextSlice?.sliceCount ? ' · 記憶切片 ' + task.contextSlice.sliceCount + ' 段' : '') +
        ' · 更新於 ' + relTime(task.updatedAt);

      item.append(top, meta);

      if (cur?.summary) {
        const deliv = document.createElement('div');
        deliv.className = 'deliverable';
        deliv.textContent = cur.summary;
        item.append(deliv);
      }

      const details = document.createElement('details');
      details.className = 'tech';
      const revCount = Array.isArray(task.revisions) ? task.revisions.length : 0;
      const sum = document.createElement('summary');
      sum.textContent = '嘗試紀錄（' + task.attempts.length + ' 次' + (revCount ? ' · 修訂 ' + revCount + ' 次' : '') + '）· 信任來源：' + (task.sourceTrust || 'owner');
      details.append(sum);
      for (const a of task.attempts) {
        const line = document.createElement('div');
        line.className = 'row-meta num';
        line.textContent = a.attemptId + ' → ' + a.worker + ' · ' + statusLabel(a.status) + ' · stop=' + a.stopState + (a.revisionFeedback ? ' · 修訂意見：' + a.revisionFeedback : '');
        details.append(line);
      }
      item.append(details);

      if (cur && ['done', 'failed', 'timed_out', 'stopped'].includes(cur.status)) {
        const revRow = document.createElement('div');
        revRow.className = 'actions-row';
        const revToggleBtn = document.createElement('button');
        revToggleBtn.type = 'button';
        revToggleBtn.className = 'sm';
        revToggleBtn.textContent = state.revisingTaskId === task.taskId ? '收起修訂表單' : '退回修訂';
        revToggleBtn.addEventListener('click', () => {
          state.revisingTaskId = state.revisingTaskId === task.taskId ? null : task.taskId;
          renderTasks();
        });
        revRow.append(revToggleBtn);
        item.append(revRow);

        if (state.revisingTaskId === task.taskId) {
          const rbox = document.createElement('div');
          rbox.className = 'revise-box';
          const rInput = document.createElement('textarea');
          rInput.placeholder = '寫下要修改的地方（例如：縮成 3 點結論並補上時程）…';

          let revTarget = cur.worker;
          const rTargetGroup = document.createElement('div');
          rTargetGroup.className = 'seg-track';
          rTargetGroup.setAttribute('role', 'radiogroup');
          rTargetGroup.setAttribute('aria-label', '修訂指派對象');
          for (const w of ['omi', 'muse-trial', 't3']) {
            const lbl = document.createElement('label');
            lbl.className = 'seg-opt';
            const radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = 'revise-target-' + task.taskId;
            radio.value = w;
            if (w === revTarget) radio.checked = true;
            radio.addEventListener('change', () => { if (radio.checked) revTarget = w; });
            const span = document.createElement('span');
            span.textContent = w === cur.worker ? ('原執行者：' + w) : ('改派：' + w);
            lbl.append(radio, span);
            rTargetGroup.append(lbl);
          }

          const rActions = document.createElement('div');
          rActions.className = 'actions-row';
          const sendRevBtn = document.createElement('button');
          sendRevBtn.type = 'button';
          sendRevBtn.className = 'primary sm';
          sendRevBtn.textContent = '送出退回並喚醒執行者';
          sendRevBtn.addEventListener('click', async () => {
            const fb = rInput.value.trim();
            if (!fb) return pushAlert('請先填寫修訂意見');
            sendRevBtn.disabled = true;
            try {
              const res = await api('/tasks/' + encodeURIComponent(task.taskId) + '/revise', 'POST', {
                feedback: fb,
                target: revTarget,
                live: true,
              });
              state.revisingTaskId = null;
              showToast('已退回修訂 #' + res.revision.revisionNo + ' → ' + res.attempt.worker);
              await refresh();
            } catch (err) {
              pushAlert('退回修訂失敗：' + err.message);
            } finally {
              sendRevBtn.disabled = false;
            }
          });
          const cancelRevBtn = document.createElement('button');
          cancelRevBtn.type = 'button';
          cancelRevBtn.className = 'sm';
          cancelRevBtn.textContent = '取消';
          cancelRevBtn.addEventListener('click', () => {
            state.revisingTaskId = null;
            renderTasks();
          });
          rActions.append(sendRevBtn, cancelRevBtn);
          rbox.append(rInput, rTargetGroup, rActions);
          item.append(rbox);
        }
      }

      if (cur && task.status !== 'done' && task.status !== 'cancelled') {
        const actions = document.createElement('div');
        actions.className = 'actions-row';

        const stopReqBtn = document.createElement('button');
        stopReqBtn.type = 'button';
        stopReqBtn.className = 'sm';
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
        stopOkBtn.className = 'sm';
        stopOkBtn.textContent = '確認已停止';
        stopOkBtn.addEventListener('click', async () => {
          try {
            await api('/tasks/' + encodeURIComponent(task.taskId) + '/stop-confirm', 'POST', {
              attemptId: cur.attemptId, confirmed: true, uncertainExternalAction: false, progressShareable: true,
            });
            showToast('已確認安全停止');
            await refresh();
          } catch (err) { pushAlert(err.message); }
        });

        const freezeBtn = document.createElement('button');
        freezeBtn.type = 'button';
        freezeBtn.className = 'sm';
        freezeBtn.textContent = '凍結任務樹';
        freezeBtn.addEventListener('click', async () => {
          try {
            const res = await api('/tasks/' + encodeURIComponent(task.taskId) + '/freeze-tree', 'POST', { reason: 'operator-ui-freeze-tree' });
            showToast('已凍結整樹 ' + res.frozen.length + ' 筆');
            await refresh();
          } catch (err) { pushAlert(err.message); }
        });

        let selectedTarget = cur.worker === 'omi' ? 'muse-trial' : 'omi';
        const targetGroup = document.createElement('div');
        targetGroup.className = 'seg-track';
        targetGroup.setAttribute('role', 'radiogroup');
        targetGroup.setAttribute('aria-label', '交接目標');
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
        handoffBtn.className = 'primary sm';
        handoffBtn.textContent = '核准交接';
        handoffBtn.addEventListener('click', async () => {
          try {
            await api('/tasks/' + encodeURIComponent(task.taskId) + '/handoff', 'POST', {
              to: selectedTarget, reason: 'operator-ui-handoff',
            });
            showToast('已交接至 ' + selectedTarget);
            await refresh();
          } catch (err) { pushAlert('交接守衛攔截：' + err.message); }
        });

        actions.append(stopReqBtn, stopOkBtn, freezeBtn, targetGroup, handoffBtn);
        item.append(actions);
      }

      list.append(item);
    }
  }

  function renderPairingWizard(bindings) {
    const box = $('pair-wizard');
    if (!state.activePair) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');
    const live = (bindings || []).find(b => b.bindingId === state.activePair.bindingId);
    const isPaired = Boolean(live?.paired);
    const isReady = Boolean(live?.status === 'ready' && live?.backgroundReplyVerified);

    $('pair-title').textContent = '配對進行中：' + state.activePair.workerLabel + '（gen ' + state.activePair.generation + '）';
    $('pair-textarea').value = state.activePair.setupInstruction;

    const s1 = $('step-1'), s2 = $('step-2'), s3 = $('step-3');
    s1.className = isPaired ? 'step-chip done' : 'step-chip active';
    s2.className = isReady ? 'step-chip done' : (isPaired ? 'step-chip active' : 'step-chip');
    s3.className = isReady ? 'step-chip done' : 'step-chip';

    if (isReady) {
      $('pair-countdown').textContent = '背景就緒已確認 ✅';
      if (state.pairPollTimer) {
        clearInterval(state.pairPollTimer);
        state.pairPollTimer = null;
        showToast(state.activePair.workerLabel + ' 已通過背景就緒確認！');
      }
    }
  }

  function updateCountdown() {
    if (!state.activePair) return;
    const live = (state.summary?.nativeBindings || []).find(b => b.bindingId === state.activePair.bindingId);
    if (live?.status === 'ready' && live?.backgroundReplyVerified) {
      $('pair-countdown').textContent = '背景就緒已確認 ✅';
      return;
    }
    const remSec = Math.max(0, Math.floor((Date.parse(state.activePair.expiresAt) - Date.now()) / 1000));
    const m = Math.floor(remSec / 60);
    const s = String(remSec % 60).padStart(2, '0');
    $('pair-countdown').textContent = remSec > 0 ? '票券剩餘 ' + m + ':' + s : '票券已過期，請重新產生';
  }

  function renderWorkers(summary) {
    const list = $('workers-list');
    list.textContent = '';
    const bindings = summary?.nativeBindings || [];
    const order = [
      { id: 'muse-trial', doorbell: 'omnimuse-mochi@muse.ai', supportsNative: true },
      { id: 'omi', doorbell: 'ibd@muse.ai', supportsNative: true },
      { id: 't3', doorbell: null, supportsNative: false },
    ];

    for (const cfg of order) {
      const w = summary.workers[cfg.id];
      if (!w) continue;
      const activeBinding = bindings.find(b => b.workerId === cfg.id && b.status !== 'revoked');
      const awake = Boolean(activeBinding?.lastSignalAt && (Date.now() - Date.parse(activeBinding.lastSignalAt)) < 60000);

      const item = document.createElement('article');
      item.className = 'row-item';

      const top = document.createElement('div');
      top.className = 'row-top';
      const nameWrap = document.createElement('div');
      nameWrap.className = 'row-title';
      const dot = document.createElement('span');
      dot.className = activeBinding?.status === 'ready' ? (awake ? 'dot live' : 'dot warn') : 'dot';
      nameWrap.append(dot, document.createTextNode(' ' + w.label + '（' + w.id + '）'));

      const pills = document.createElement('div');
      pills.className = 'actions-row';
      if (activeBinding) {
        const bPill = document.createElement('span');
        bPill.className = pillClass(activeBinding.status);
        bPill.textContent = '原生 gen ' + activeBinding.generation + ' · ' + (awake ? '在線' : statusLabel(activeBinding.status));
        pills.append(bPill);
      } else if (cfg.supportsNative) {
        const bPill = document.createElement('span');
        bPill.className = 'pill';
        bPill.textContent = '原生未綁定';
        pills.append(bPill);
      }
      const qPill = document.createElement('span');
      qPill.className = pillClass(w.providerQuota.status);
      qPill.textContent = '額度：' + statusLabel(w.providerQuota.status);
      pills.append(qPill);
      top.append(nameWrap, pills);

      const meta = document.createElement('div');
      meta.className = 'row-meta num';
      const parts = ['今日已派 ' + w.dailyUsed + ' / ' + w.selfBudget.dailyTaskCap, '進行中 ' + w.activeAttempts];
      if (activeBinding) {
        parts.push('上次心跳：' + relTime(activeBinding.lastSignalAt));
        if (activeBinding.doorbellEmail) parts.push('門鈴：' + activeBinding.doorbellEmail);
      } else {
        parts.push('通道：' + w.channel);
      }
      meta.textContent = parts.join(' · ');

      const row = document.createElement('div');
      row.className = 'actions-row';

      if (cfg.supportsNative) {
        const pairBtn = document.createElement('button');
        pairBtn.type = 'button';
        pairBtn.className = activeBinding ? 'sm' : 'primary sm';
        pairBtn.textContent = activeBinding ? '重新配對原生連線' : '產生原生配對指令';
        pairBtn.addEventListener('click', () => startPairing(cfg.id, w.label, cfg.doorbell));
        row.append(pairBtn);

        if (activeBinding) {
          const revBtn = document.createElement('button');
          revBtn.type = 'button';
          revBtn.className = 'danger-ghost sm';
          revBtn.textContent = '撤權（410）';
          revBtn.addEventListener('click', () => {
            state.confirmingRevokeId = activeBinding.bindingId;
            renderWorkers(state.summary);
          });
          row.append(revBtn);
        }
      }

      for (const [label, q] of [['可用', 'available'], ['耗盡', 'exhausted'], ['未知', 'unknown']]) {
        const qb = document.createElement('button');
        qb.type = 'button';
        qb.className = w.providerQuota.status === q ? 'primary sm' : 'sm';
        qb.textContent = '額度：' + label;
        qb.addEventListener('click', async () => {
          try {
            await api('/workers/' + encodeURIComponent(cfg.id) + '/quota', 'POST', { status: q, reason: 'operator-ui' });
            showToast(w.label + ' 額度設為' + label);
            await refresh();
          } catch (err) { pushAlert(err.message); }
        });
        row.append(qb);
      }

      item.append(top, meta, row);

      if (activeBinding && state.confirmingRevokeId === activeBinding.bindingId) {
        const pop = document.createElement('div');
        pop.className = 'confirm-inline';
        const msg = document.createElement('span');
        msg.textContent = '確定撤銷 ' + w.label + ' gen ' + activeBinding.generation + '？撤銷後立刻封鎖憑證並送出 410 自動停鉤。';
        const yes = document.createElement('button');
        yes.type = 'button';
        yes.className = 'danger sm';
        yes.textContent = '確認撤銷授權';
        yes.addEventListener('click', async () => {
          try {
            await api('/native/bindings/' + encodeURIComponent(activeBinding.bindingId) + '/revoke', 'POST', { reason: 'operator-ui-revoke' });
            state.confirmingRevokeId = null;
            showToast('已撤銷 ' + w.label + ' 原生連線');
            await refresh();
          } catch (err) { pushAlert(err.message); }
        });
        const no = document.createElement('button');
        no.type = 'button';
        no.className = 'sm';
        no.textContent = '取消';
        no.addEventListener('click', () => {
          state.confirmingRevokeId = null;
          renderWorkers(state.summary);
        });
        pop.append(msg, yes, no);
        item.append(pop);
      }

      list.append(item);
    }

    renderPairingWizard(bindings);
  }

  function renderRoutines() {
    const list = $('routines-list');
    list.textContent = '';
    if (!state.routines.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      const p = document.createElement('p');
      p.textContent = '尚未建立任何主機端例行排程。在上方新增一個，例如每天早上 08:30 請 Omi 或麻糬整理摘要。';
      empty.append(p);
      list.append(empty);
      return;
    }

    for (const r of state.routines) {
      const item = document.createElement('article');
      item.className = 'row-item';

      const top = document.createElement('div');
      top.className = 'row-top';
      const title = document.createElement('div');
      title.className = 'row-title';
      title.textContent = r.name;
      const pills = document.createElement('div');
      pills.className = 'actions-row';
      const sPill = document.createElement('span');
      sPill.className = 'pill accent';
      sPill.textContent = r.scheduleLabel || r.schedule?.type || '-';
      const ePill = document.createElement('span');
      ePill.className = r.enabled ? 'pill ok' : 'pill';
      ePill.textContent = r.enabled ? '啟用中' : '已暫停';
      pills.append(sPill, ePill);
      top.append(title, pills);

      const meta = document.createElement('div');
      meta.className = 'row-meta num';
      meta.textContent =
        '目標：' + r.requestedTarget +
        ' · 已執行 ' + (r.runCount || 0) + ' 次' +
        (r.skipCount ? ' · 跳過 ' + r.skipCount + ' 次' : '') +
        (r.lastRunAt ? ' · 上次：' + relTime(r.lastRunAt) : ' · 尚未執行') +
        (r.lastOutcome ? '（' + r.lastOutcome + '）' : '');

      const promptPrev = document.createElement('div');
      promptPrev.className = 'row-meta';
      promptPrev.textContent = r.prompt.length > 120 ? r.prompt.slice(0, 120) + '…' : r.prompt;

      const row = document.createElement('div');
      row.className = 'actions-row';

      const runBtn = document.createElement('button');
      runBtn.type = 'button';
      runBtn.className = 'primary sm';
      runBtn.textContent = '立即執行';
      runBtn.addEventListener('click', async () => {
        runBtn.disabled = true;
        try {
          const res = await api('/routines/' + encodeURIComponent(r.routineId) + '/run', 'POST', {});
          if (res.triggered) {
            showToast('已觸發例行任務 ' + (res.task?.taskId || ''));
          } else {
            pushAlert('本次略過：' + (res.reason || 'skipped'), true);
          }
          await refresh();
        } catch (err) { pushAlert(err.message); }
        finally { runBtn.disabled = false; }
      });

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'sm';
      toggleBtn.textContent = r.enabled ? '暫停排程' : '恢復啟用';
      toggleBtn.addEventListener('click', async () => {
        try {
          await api('/routines/' + encodeURIComponent(r.routineId) + '/toggle', 'POST', { enabled: !r.enabled });
          showToast(r.enabled ? '已暫停排程' : '已啟用排程');
          await refresh();
        } catch (err) { pushAlert(err.message); }
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'danger-ghost sm';
      delBtn.textContent = '刪除';
      delBtn.addEventListener('click', () => {
        state.confirmingDeleteRoutineId = r.routineId;
        renderRoutines();
      });

      row.append(runBtn, toggleBtn, delBtn);
      item.append(top, meta, promptPrev, row);

      if (state.confirmingDeleteRoutineId === r.routineId) {
        const pop = document.createElement('div');
        pop.className = 'confirm-inline';
        const msg = document.createElement('span');
        msg.textContent = '確定刪除例行排程「' + r.name + '」？已產生的歷史任務會保留在台帳中。';
        const yes = document.createElement('button');
        yes.type = 'button';
        yes.className = 'danger sm';
        yes.textContent = '確認刪除排程';
        yes.addEventListener('click', async () => {
          try {
            await api('/routines/' + encodeURIComponent(r.routineId) + '/delete', 'POST', {});
            state.confirmingDeleteRoutineId = null;
            showToast('已刪除例行排程');
            await refresh();
          } catch (err) { pushAlert(err.message); }
        });
        const no = document.createElement('button');
        no.type = 'button';
        no.className = 'sm';
        no.textContent = '取消';
        no.addEventListener('click', () => {
          state.confirmingDeleteRoutineId = null;
          renderRoutines();
        });
        pop.append(msg, yes, no);
        item.append(pop);
      }

      list.append(item);
    }
  }

  function renderEvents(events) {
    const box = $('events-list');
    box.textContent = '';
    const recent = (events || []).slice().reverse().slice(0, 15);
    if (!recent.length) {
      box.textContent = '尚無稽核紀錄。';
      return;
    }
    for (const e of recent) {
      const row = document.createElement('div');
      row.className = 'audit-row num';
      const left = document.createElement('span');
      left.textContent = e.type + (e.worker ? ' · ' + e.worker : '') + (e.taskId ? ' · ' + e.taskId : '');
      const right = document.createElement('span');
      right.className = 'row-meta';
      right.textContent = relTime(e.at);
      row.append(left, right);
      box.append(row);
    }
  }

  async function startPairing(workerId, workerLabel, doorbellEmail) {
    try {
      const res = await api('/native/pair', 'POST', { workerId, workerLabel, doorbellEmail });
      state.activePair = {
        workerId,
        workerLabel,
        bindingId: res.binding.bindingId,
        generation: res.binding.generation,
        setupInstruction: res.setupInstruction,
        expiresAt: res.expiresAt,
      };
      const copyBtn = $('copy-pair-btn');
      copyBtn.className = 'primary full';
      copyBtn.textContent = '一鍵複製配對指令';
      renderPairingWizard(state.summary?.nativeBindings || []);
      updateCountdown();
      clearInterval(state.pairPollTimer);
      clearInterval(state.countdownTimer);
      state.pairPollTimer = setInterval(() => refresh(), 3000);
      state.countdownTimer = setInterval(updateCountdown, 1000);
      showToast('已產生配對指令');
      await refresh();
    } catch (err) {
      pushAlert('產生配對指令失敗：' + err.message);
    }
  }

  async function refresh() {
    try {
      const [summary, tasksData, routinesData, eventsData] = await Promise.all([
        api('/status'),
        api('/tasks'),
        api('/routines'),
        api('/events?limit=20'),
      ]);
      state.summary = summary;
      state.tasks = tasksData.tasks || [];
      state.routines = routinesData.routines || [];
      state.events = eventsData.events || [];
      renderHeader(summary);
      renderInbox(summary);
      renderTasks();
      renderRoutines();
      renderWorkers(summary);
      renderEvents(state.events);
    } catch (err) {
      pushAlert('無法載入台帳：' + err.message);
    }
  }

  // Wire buttons
  $('copy-pair-btn').addEventListener('click', async () => {
    if (!state.activePair) return;
    const ok = await copyText(state.activePair.setupInstruction);
    const btn = $('copy-pair-btn');
    if (ok) {
      btn.className = 'copied full';
      btn.textContent = '已複製配對指令到剪貼簿';
      showToast('已複製！直接貼到 Muse 對話即可');
      setTimeout(() => {
        if (state.activePair) {
          btn.className = 'primary full';
          btn.textContent = '再次複製配對指令';
        }
      }, 2500);
    } else {
      pushAlert('系統不允許自動寫入剪貼簿，已為你全選下方文字框，長按複製即可。', true);
    }
  });

  $('close-pair-btn').addEventListener('click', () => {
    state.activePair = null;
    clearInterval(state.pairPollTimer);
    clearInterval(state.countdownTimer);
    state.pairPollTimer = null;
    state.countdownTimer = null;
    $('pair-wizard').classList.add('hidden');
  });

  $('resume-banner-btn').addEventListener('click', async () => {
    try {
      await api('/resume', 'POST', {});
      showToast('已恢復全域派工');
      await refresh();
    } catch (err) { pushAlert(err.message); }
  });

  $('toggle-pause').addEventListener('click', async () => {
    try {
      if (state.summary?.paused?.active) {
        await api('/resume', 'POST', {});
        showToast('已恢復派工');
      } else {
        await api('/pause', 'POST', { reason: 'operator-emergency-pause' });
        showToast('已暫停全部派工');
      }
      await refresh();
    } catch (err) { pushAlert(err.message); }
  });

  $('sync-btn').addEventListener('click', async () => {
    const btn = $('sync-btn');
    btn.disabled = true;
    try {
      const res = await api('/sync', 'POST', {});
      showToast('同步完成：檢查 ' + res.checked + ' 筆，更新 ' + res.updated + ' 筆');
      await refresh();
    } catch (err) {
      pushAlert('遠端同步失敗：' + err.message);
    } finally {
      btn.disabled = false;
    }
  });

  $('refresh-btn').addEventListener('click', () => refresh().then(() => showToast('已更新台帳')));

  // Task filter buttons
  for (const fbtn of document.querySelectorAll('[data-filter]')) {
    fbtn.addEventListener('click', () => {
      state.taskFilter = fbtn.dataset.filter;
      for (const b of document.querySelectorAll('[data-filter]')) {
        b.className = b.dataset.filter === state.taskFilter ? 'primary sm' : 'sm';
      }
      renderTasks();
    });
  }

  // Dispatch form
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
      const box = $('route-preview');
      box.classList.remove('hidden');
      box.textContent = '';
      const d = data.decision;
      const top = document.createElement('div');
      top.className = 'row-top';
      const label = document.createElement('strong');
      label.textContent = d.allowed ? ('將自動分派給：' + d.target + '（' + d.kind + '）') : ('分派將被攔截：' + d.blockedReasons.join(', '));
      const pill = document.createElement('span');
      pill.className = d.allowed ? 'pill ok' : 'pill err';
      pill.textContent = d.allowed ? '放行' : '攔截';
      top.append(label, pill);

      const detail = document.createElement('div');
      detail.className = 'row-meta';
      detail.textContent = '路由規則：' + d.routeReason +
        (d.fallbackFrom ? '（由 ' + d.fallbackFrom + ' 安全降級）' : '') +
        ' · 記憶切片：' + data.contextSlice.sliceCount + ' 段（' + data.contextSlice.totalChars + ' / ' + data.contextSlice.maxChars + ' 字）';
      box.append(top, detail);
      showToast('已完成分派試算');
    } catch (err) { pushAlert(err.message); }
  });

  $('task-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const btn = $('submit-btn');
    btn.disabled = true;
    try {
      const res = await api('/tasks', 'POST', formPayload());
      $('task-form').reset();
      $('route-preview').classList.add('hidden');
      showToast('已建立 ' + res.task.taskId + ' → ' + res.attempt.worker);
      await refresh();
      switchTab('tasks');
    } catch (err) {
      pushAlert('派單失敗：' + err.message);
    } finally {
      btn.disabled = false;
    }
  });

  // Routine schedule form dynamic fields & submit
  function syncRoutineScheduleInputs() {
    const f = $('routine-form');
    const stype = f.elements.scheduleType.value;
    $('routine-time-wrap').classList.toggle('hidden', stype === 'interval');
    $('routine-interval-wrap').classList.toggle('hidden', stype !== 'interval');
    $('routine-days-wrap').classList.toggle('hidden', stype !== 'weekly');
  }
  for (const r of document.querySelectorAll('#routine-form input[name="scheduleType"]')) {
    r.addEventListener('change', syncRoutineScheduleInputs);
  }
  syncRoutineScheduleInputs();

  $('routine-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = $('routine-form');
    const btn = $('routine-submit-btn');
    const stype = f.elements.scheduleType.value;
    const schedule = { type: stype };
    if (stype === 'interval') {
      schedule.intervalMinutes = Number(f.elements.intervalMinutes.value || 60);
    } else {
      schedule.time = f.elements.time.value.trim();
      if (stype === 'weekly') {
        schedule.daysOfWeek = [...f.querySelectorAll('input[name="dow"]:checked')].map(el => Number(el.value));
      }
    }
    btn.disabled = true;
    try {
      await api('/routines', 'POST', {
        name: f.elements.name.value.trim(),
        prompt: f.elements.prompt.value.trim(),
        requestedTarget: f.elements.requestedTarget.value,
        kind: f.elements.kind.value,
        schedule,
        concurrencyPolicy: f.elements.skipIfActive.checked ? 'skip_if_active' : 'allow_overlap',
      });
      f.reset();
      syncRoutineScheduleInputs();
      showToast('已建立例行排程');
      await refresh();
    } catch (err) {
      pushAlert('建立排程失敗：' + err.message);
    } finally {
      btn.disabled = false;
    }
  });

  // Remove legacy Paperclip PWA Service Worker on this origin so offline fallback never hijacks /operator/orchestrator
  if ('serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistrations === 'function') {
    navigator.serviceWorker.getRegistrations().then(regs => {
      for (const r of regs) r.unregister().catch(() => {});
    }).catch(() => {});
  }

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
<title>OmniMuse Orchestrator</title>
<link rel="icon" href="data:,">
<style>${css}</style>
</head>
<body>
<header class="app-header">
  <div class="header-inner">
    <div class="brand">
      <div class="brand-mark" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>
        </svg>
      </div>
      <div>
        <div class="brand-title">OmniMuse</div>
        <div class="brand-sub"><span id="status-dot" class="dot"></span><span id="header-status-text">連線中…</span></div>
      </div>
    </div>
    <div class="header-tools">
      <button id="toggle-pause" type="button" class="danger-ghost sm">暫停派工</button>
      <button id="refresh-btn" type="button" class="icon-btn sm" aria-label="重新整理" title="重新整理">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>
      </button>
      <button id="theme-btn" type="button" class="icon-btn sm" aria-label="切換深淺主題" title="切換主題">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
      </button>
    </div>
  </div>
  <nav class="desk-tabs" role="tablist" aria-label="控制台分頁">
    <button class="desk-tab" type="button" role="tab" data-tab="inbox" aria-selected="true">待決 <span class="badge inbox-badge hidden">0</span></button>
    <button class="desk-tab" type="button" role="tab" data-tab="dispatch" aria-selected="false">派單</button>
    <button class="desk-tab" type="button" role="tab" data-tab="tasks" aria-selected="false">任務</button>
    <button class="desk-tab" type="button" role="tab" data-tab="routines" aria-selected="false">例行排程</button>
    <button class="desk-tab" type="button" role="tab" data-tab="workers" aria-selected="false">連線與執行者</button>
  </nav>
</header>

<main class="main">
  <div id="alerts" aria-live="polite"></div>

  <!-- TAB 1: INBOX -->
  <section id="panel-inbox" class="panel" role="tabpanel">
    <div id="paused-banner" class="banner warn hidden">
      <span id="paused-reason"></span>
      <div class="banner-actions">
        <button id="resume-banner-btn" type="button" class="primary sm">恢復派工</button>
      </div>
    </div>

    <div class="stat-strip" aria-label="核心指標">
      <div class="stat-cell"><span class="stat-label">待你拍板</span><span id="kpi-attention" class="stat-val">0</span></div>
      <div class="stat-cell"><span class="stat-label">進行中任務</span><span id="kpi-active" class="stat-val">0</span></div>
      <div class="stat-cell"><span class="stat-label">已完成</span><span id="kpi-done" class="stat-val">0</span></div>
      <div class="stat-cell"><span class="stat-label">原生就緒</span><span id="kpi-native" class="stat-val">0 台</span></div>
    </div>

    <div class="section">
      <div class="sec-head">
        <h2 class="sec-title">待決收件匣</h2>
        <span class="sec-sub">提問、停止確認與限流歸併</span>
      </div>
      <div id="attention-list" class="row-list"></div>
    </div>
  </section>

  <!-- TAB 2: DISPATCH -->
  <section id="panel-dispatch" class="panel" role="tabpanel" hidden>
    <div class="section">
      <div class="sec-head">
        <h2 class="sec-title">建立並自動分派任務</h2>
        <span class="sec-sub">程式走 T3、背景優先麻糬、個人留給 Omi</span>
      </div>
      <div class="sec-body">
        <form id="task-form" class="form-stack">
          <label class="field">任務標題
            <input type="text" name="title" placeholder="例如：整理每週進度或修復單元測試" required maxlength="160">
          </label>
          <label class="field">任務指示
            <textarea name="prompt" placeholder="描述目標、限制與驗收條件" required></textarea>
          </label>
          <div class="field-grid">
            <label class="field">專案名稱（匹配記憶切片）
              <input type="text" name="project" placeholder="OmniMuse" maxlength="80">
            </label>
            <label class="field">本機專案路徑（T3 任務必填）
              <input type="text" name="projectPath" placeholder="C:/Users/user/Desktop/OmniMuse" maxlength="260">
            </label>
          </div>
          <fieldset class="seg">
            <legend>任務類型</legend>
            <div class="seg-track">
              <label class="seg-opt"><input type="radio" name="kind" value="auto" checked><span>自動判斷</span></label>
              <label class="seg-opt"><input type="radio" name="kind" value="background"><span>背景雜務</span></label>
              <label class="seg-opt"><input type="radio" name="kind" value="code"><span>程式開發</span></label>
              <label class="seg-opt"><input type="radio" name="kind" value="personal"><span>個人決策</span></label>
            </div>
          </fieldset>
          <fieldset class="seg">
            <legend>目標執行者</legend>
            <div class="seg-track">
              <label class="seg-opt"><input type="radio" name="target" value="auto" checked><span>自動分流</span></label>
              <label class="seg-opt"><input type="radio" name="target" value="muse-trial"><span>非主力麻糬</span></label>
              <label class="seg-opt"><input type="radio" name="target" value="omi"><span>主力 Omi</span></label>
              <label class="seg-opt"><input type="radio" name="target" value="t3"><span>PC T3</span></label>
            </div>
          </fieldset>
          <fieldset class="seg">
            <legend>優先級</legend>
            <div class="seg-track">
              <label class="seg-opt"><input type="radio" name="priority" value="medium" checked><span>medium</span></label>
              <label class="seg-opt"><input type="radio" name="priority" value="high"><span>high</span></label>
              <label class="seg-opt"><input type="radio" name="priority" value="critical"><span>critical</span></label>
              <label class="seg-opt"><input type="radio" name="priority" value="low"><span>low</span></label>
            </div>
          </fieldset>
          <label class="check-row">
            <input type="checkbox" name="live">
            <span>立即真實派送（若目標已綁定原生 Muse 則直連並自動按門鈴）</span>
          </label>
          <div class="actions-row">
            <button id="preview-btn" type="button">試算分派與切片</button>
            <button id="submit-btn" type="submit" class="primary">建立並分派</button>
          </div>
          <div id="route-preview" class="route-summary hidden"></div>
        </form>
      </div>
    </div>
  </section>

  <!-- TAB 3: TASKS -->
  <section id="panel-tasks" class="panel" role="tabpanel" hidden>
    <div class="section">
      <div class="sec-head">
        <h2 class="sec-title">統一任務台帳</h2>
        <div class="actions-row">
          <button type="button" class="primary sm" data-filter="all">全部</button>
          <button type="button" class="sm" data-filter="active">進行中</button>
          <button type="button" class="sm" data-filter="done">已完成</button>
          <button id="sync-btn" type="button" class="sm" title="同步遠端進度">同步遠端</button>
        </div>
      </div>
      <div id="tasks" class="row-list"></div>
    </div>
  </section>

  <!-- TAB 4: ROUTINES -->
  <section id="panel-routines" class="panel" role="tabpanel" hidden>
    <div class="section">
      <div class="sec-head">
        <h2 class="sec-title">新增主機端例行排程</h2>
        <span class="sec-sub">台灣時間（UTC+8）· 尊重暫停鍵 · 自動防重疊</span>
      </div>
      <div class="sec-body">
        <form id="routine-form" class="form-stack">
          <label class="field">排程名稱
            <input type="text" name="name" placeholder="例如：每日晨間進度摘要" required maxlength="120">
          </label>
          <label class="field">例行任務指示
            <textarea name="prompt" placeholder="描述每次觸發時要執行的項目與交付格式" required></textarea>
          </label>
          <fieldset class="seg">
            <legend>排程頻率</legend>
            <div class="seg-track">
              <label class="seg-opt"><input type="radio" name="scheduleType" value="daily" checked><span>每日</span></label>
              <label class="seg-opt"><input type="radio" name="scheduleType" value="weekdays"><span>平日</span></label>
              <label class="seg-opt"><input type="radio" name="scheduleType" value="weekly"><span>每週</span></label>
              <label class="seg-opt"><input type="radio" name="scheduleType" value="interval"><span>定時間隔</span></label>
            </div>
          </fieldset>
          <div id="routine-time-wrap">
            <label class="field">觸發時間（24 小時制 HH:MM，台灣時間）
              <input type="text" name="time" value="08:30" placeholder="08:30" maxlength="5">
            </label>
          </div>
          <div id="routine-interval-wrap" class="hidden">
            <label class="field">間隔分鐘數（15 ～ 10080）
              <input type="number" name="intervalMinutes" value="60" min="15" max="10080">
            </label>
          </div>
          <div id="routine-days-wrap" class="hidden">
            <fieldset class="seg">
              <legend>每週觸發日</legend>
              <div class="day-pills">
                <label class="day-pill"><input type="checkbox" name="dow" value="1" checked><span>一</span></label>
                <label class="day-pill"><input type="checkbox" name="dow" value="2"><span>二</span></label>
                <label class="day-pill"><input type="checkbox" name="dow" value="3" checked><span>三</span></label>
                <label class="day-pill"><input type="checkbox" name="dow" value="4"><span>四</span></label>
                <label class="day-pill"><input type="checkbox" name="dow" value="5" checked><span>五</span></label>
                <label class="day-pill"><input type="checkbox" name="dow" value="6"><span>六</span></label>
                <label class="day-pill"><input type="checkbox" name="dow" value="0"><span>日</span></label>
              </div>
            </fieldset>
          </div>
          <fieldset class="seg">
            <legend>目標執行者</legend>
            <div class="seg-track">
              <label class="seg-opt"><input type="radio" name="requestedTarget" value="auto" checked><span>自動分流</span></label>
              <label class="seg-opt"><input type="radio" name="requestedTarget" value="omi"><span>主力 Omi</span></label>
              <label class="seg-opt"><input type="radio" name="requestedTarget" value="muse-trial"><span>非主力麻糬</span></label>
              <label class="seg-opt"><input type="radio" name="requestedTarget" value="t3"><span>PC T3</span></label>
            </div>
          </fieldset>
          <fieldset class="seg">
            <legend>任務類型</legend>
            <div class="seg-track">
              <label class="seg-opt"><input type="radio" name="kind" value="background" checked><span>背景雜務</span></label>
              <label class="seg-opt"><input type="radio" name="kind" value="personal"><span>個人決策</span></label>
              <label class="seg-opt"><input type="radio" name="kind" value="code"><span>程式開發</span></label>
            </div>
          </fieldset>
          <label class="check-row">
            <input type="checkbox" name="skipIfActive" checked>
            <span>前一次排程尚未完成時自動跳過（防止任務堆積）</span>
          </label>
          <div class="actions-row">
            <button id="routine-submit-btn" type="submit" class="primary">建立例行排程</button>
          </div>
        </form>
      </div>
    </div>

    <div class="section">
      <div class="sec-head">
        <h2 class="sec-title">已設定的例行排程</h2>
        <span class="sec-sub">開機後由主機自動定時喚醒執行</span>
      </div>
      <div id="routines-list" class="row-list"></div>
    </div>
  </section>

  <!-- TAB 5: WORKERS & NATIVE PAIRING -->
  <section id="panel-workers" class="panel" role="tabpanel" hidden>
    <div class="section">
      <div class="sec-head">
        <h2 class="sec-title">執行者與 OmniMuse Native 原生連線</h2>
        <span class="sec-sub">一鍵複製配對 · 3 步驟即時追蹤 · 410 秒拆鉤</span>
      </div>

      <div id="pair-wizard" class="pair-box hidden">
        <div class="row-top">
          <strong id="pair-title">配對引導</strong>
          <span id="pair-countdown" class="pill accent num">票券有效 10:00</span>
        </div>
        <div class="steps-bar">
          <div id="step-1" class="step-chip active">1. 貼給 Muse</div>
          <div id="step-2" class="step-chip">2. 點 Connect</div>
          <div id="step-3" class="step-chip">3. 背景就緒</div>
        </div>
        <button id="copy-pair-btn" type="button" class="primary full">一鍵複製配對指令</button>
        <textarea id="pair-textarea" class="copy-area" readonly aria-label="原生配對指令"></textarea>
        <div class="actions-row">
          <button id="close-pair-btn" type="button" class="sm">收起配對面板</button>
        </div>
      </div>

      <div id="workers-list" class="row-list"></div>
    </div>

    <div class="section">
      <div class="sec-head">
        <h2 class="sec-title">最近稽核事件</h2>
      </div>
      <div class="sec-body">
        <div id="events-list"></div>
      </div>
    </div>

    <div class="legacy-foot">
      <span>OmniMuse Native 純原生模式（零 Paperclip · 零 WSL · 內建 OAuth2 PKCE 與門鈴喚醒）</span>
    </div>
  </section>
</main>

<nav class="mob-nav" role="tablist" aria-label="行動導覽">
  <button class="mob-tab" type="button" role="tab" data-tab="inbox" aria-selected="true">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>
    <span>待決</span>
    <span class="badge inbox-badge hidden">0</span>
  </button>
  <button class="mob-tab" type="button" role="tab" data-tab="dispatch" aria-selected="false">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
    <span>派單</span>
  </button>
  <button class="mob-tab" type="button" role="tab" data-tab="tasks" aria-selected="false">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
    <span>任務</span>
  </button>
  <button class="mob-tab" type="button" role="tab" data-tab="routines" aria-selected="false">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>
    <span>例行</span>
  </button>
  <button class="mob-tab" type="button" role="tab" data-tab="workers" aria-selected="false">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a4 4 0 0 0-8 0v2"/></svg>
    <span>連線</span>
  </button>
</nav>

<div id="toast" role="status" aria-live="polite"></div>
<script>${js}</script>
</body>
</html>`;

export function renderOrchestratorPage(res) {
  res.writeHead(200, ORCHESTRATOR_UI_HEADERS);
  res.end(ORCHESTRATOR_UI_HTML);
}
