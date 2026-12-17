// OmniMuse Orchestrator Operator Console (Operate-grade mobile + desktop UI).
// Zero external dependencies, strict SHA-256 CSP, 100dvh, >=16px inputs, >=44px touch targets,
// tabbed navigation, one-tap clipboard copy with iOS fallback, live 3-step pairing tracker, light/dark themes.

import { deskCss, deskPanel, deskQuick, deskScript } from './desk-ui.mjs';
import { roomPanel, roomCss, roomScript } from './collaboration-ui.mjs';
import { libraryTools, libraryCss, libraryScript } from './library-ui.mjs';
import { workspaceCss, workspaceScript, welcome } from './workspace-ui.mjs';
import { dispatchScript } from './dispatch-ui.mjs';
import { coast, coastCss, mark, personScript, portraits } from './coast.mjs';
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
    padding: 6px 4px max(6px, env(safe-area-inset-bottom));
    display: grid;
    grid-template-columns: repeat(4, 1fr);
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
    color: var(--surface);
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
  input[type="text"], input[type="number"], input[type="email"], textarea {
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
  input[type="text"]:focus, input[type="number"]:focus, input[type="email"]:focus, textarea:focus {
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
  select { display: none; }
  .invite-result {
    padding: 12px 14px;
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    border: 1px solid var(--accent);
    display: grid;
    gap: 10px;
  }
  .main, .panel, .section, .seg-opt, .goal-box { min-width: 0; overflow-wrap: anywhere; }
  .hidden, [hidden] { display: none !important; }
  .goal-box {
    padding: clamp(16px, 3vw, 32px);
    background: linear-gradient(135deg, var(--accent-soft), var(--surface) 76%);
    border: 1px solid var(--border);
    border-radius: 20px;
    display: grid;
    gap: 16px;
  }
  .goal-box h1 { font-size: clamp(23px, 4vw, 32px); line-height: 1.25; margin: 0; letter-spacing: -.04em; }
  .goal-box .row-top { gap: 10px; }
  .goal-box .identity { display: flex; gap: 9px; align-items: center; color: var(--accent-ink); font-weight: 700; }
  .composer { display: grid; border: 1px solid var(--border); border-radius: 15px; background: var(--surface); box-shadow: var(--shadow-sm); }
  .composer:focus-within { border-color: var(--accent); }
  #goal { background: transparent; border: none; border-radius: 15px; min-height: 100px; padding: 16px; line-height: 1.55; width: 100%; }
  .compose-bar { display: flex; align-items: center; gap: 8px; padding: 8px; }
  #mode { flex: 1; min-width: 0; position: relative; }
  #mode summary { display: flex; align-items: center; justify-content: space-between; gap: 6px; cursor: pointer; padding: 10px; min-height: 46px; border-radius: 10px; color: var(--accent-ink); font-weight: 650; }
  #mode summary::-webkit-details-marker { display: none; }
  #mode summary::after { content: '⌄'; }
  #choices { display: grid; position: absolute; inset: calc(100% + 4px) auto auto 0; z-index: 3; max-height: 35vh; overflow: auto; width: min(270px, 74vw); padding: 5px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface); box-shadow: var(--shadow-sm); }
  #choices button { text-align: left; border: none; justify-content: flex-start; white-space: normal; overflow-wrap: anywhere; }
  #choices [aria-pressed="true"] { background: var(--accent-soft); color: var(--accent-ink); }
  #quick-submit { flex: none; min-height: 46px; }
  .hint { margin: 0; font-size: 14px; line-height: 1.65; color: var(--ink-2); }
  .workspace-nav { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
  .workspace-nav button { justify-content: space-between; padding: 16px; }
  .progress-link { display: flex; width: 100%; align-items: center; justify-content: space-between; text-align: left; gap: 8px; padding: 14px; background: none; border-radius: 0; border-width: 0 0 1px; white-space: normal; }
  .progress-link span:first-child { overflow-wrap: anywhere; line-height: 1.55; }
  .progress-link .pill { flex: none; }
  .muse-icon { display: inline-grid; place-items: center; width: 32px; height: 32px; border-radius: 11px; background: var(--accent-soft); color: var(--accent-ink); margin-right: 8px; }
  .skill-form { display: flex; align-items: center; gap: 8px; margin: 12px 0; }
  .skill-form input { min-width: 0; flex: 1; }
  .step-track { display: grid; overflow-wrap: anywhere; gap: 8px; border-left: 3px solid var(--accent); padding-left: 12px; }
  .step-track blockquote { margin: 3px 0 8px; color: var(--ink-2); white-space: pre-wrap; }
  .team-path { display: flex; align-items: center; gap: 8px; color: var(--ink-2); font-size: 14px; }
  .team-path::before, .team-path::after { content: ''; height: 1px; flex: 1; background: var(--border); }
  .team-path span:first-child { order: -1; }
  .team-path span:last-child { order: 1; }
  .team-path .met { color: var(--accent-ink); font-weight: 650; }
  .team-path .met::before { content: '✓ '; }
  .step-track .row-meta { margin: 2px 0 0; }
  .team-note { overflow-wrap: anywhere; min-width: 0; }
  .team-note summary { cursor: pointer; padding: 11px 0; color: var(--accent); min-height: 44px; }
  .team-note .revise-box { min-width: 0; margin-block: 6px; }
  .team-note button { justify-self: start; white-space: normal; }
  #add-muse, #pair-wizard, #team-setup, #tasks article, #attention-list { scroll-margin-top: 140px; }
  .goal-box .actions-row { gap: 8px; }
  .team-path.connected-team span:not(:last-child), .team-path.connected-team::before, .team-path.connected-team::after { display: none; }
  .team-path.connected-team span:last-child { font-size: 13px; font-weight: 500; }
  .team-intro { display: grid; gap: 10px; min-width: 0; grid-column: 1 / -1; }
  .team-intro .coast small { color: #2a625e; }
  @media (max-width: 540px) { #team-count { display: none; } }
  @media (max-width: 380px) { .app-header .brand-title { font-size: 15px; } }
  #workers-list article { scroll-margin-top: 120px; }
  #home-add, #quick-submit { background: var(--solid); border: 0; color: var(--on-solid); flex-shrink: 0; border-radius: 8px; }
  #home-add:hover, #quick-submit:hover:not(:disabled) { background: var(--solid); text-decoration: underline; }
  .team-intro .coast h1 { max-width: 60%; font-size: clamp(22px, 3vw, 32px); line-height: 1.28; text-wrap: balance; letter-spacing: -.03em; }
  .team-intro .coast { padding: clamp(16px, 3vw, 32px); }
  .team-intro #people { padding-bottom: 4px; }
  #panel-inbox .stat-strip { border-bottom: 1px solid var(--border); padding-bottom: 10px; }
  @media (max-width: 420px) {
    .app-header #home-add { padding-inline: 8px; }
    .app-header .header-tools { gap: 0; }
  }
  #profile { display: grid; gap: 8px; border-radius: 0 12px 12px 0; }
  #profile .actions-row { flex-wrap: wrap; }
  .speak-title { font-size: 20px; font-weight: 700; }
  #quick-form { background: none; border: none; box-shadow: none; padding: 0; gap: 10px; }
  #goal { min-height: 76px; }
  .composer { border-radius: 18px; box-shadow: none; }
  .compose-bar { padding: 8px 12px 12px; }
  #mode summary { font-size: 14px; line-height: 1.45; }
  @media (max-width: 420px) {
    .compose-bar { flex-wrap: wrap; gap: 4px; }
    #mode { flex-basis: 100%; }
    #quick-submit { width: 100%; }
    .team-intro .coast p { max-width: 61%; line-height: 1.55; }
    .team-path { flex-wrap: wrap; gap: 5px; font-size: 12px; }
  }
  #attention-jump { width: 100%; justify-content: space-between; text-align: left;
    background: var(--warn-soft); color: var(--warn); border-color: currentColor;
    padding: 12px 16px; white-space: normal; line-height: 1.5; overflow-wrap: anywhere; }
  .queue-note { padding: 10px 12px; border-inline-start: 3px solid var(--accent);
    background: var(--surface-2); color: var(--ink); font-size: 14px; line-height: 1.55; }
  .queue-note.delayed { border-color: var(--warn); background: var(--warn-soft); }
  #chat-example { font-size: 14px; line-height: 1.6; color: var(--ink-2); }
  #chat-example summary { cursor: pointer; color: var(--accent-ink); min-height: 44px; padding-block: 10px; }
  @media (min-width: 960px) {
    #panel-inbox:not([hidden]) { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); align-items: start; }
    #paused-banner, #attention-jump { grid-column: 1 / -1; }
    #quick-form { grid-column: 1; grid-row: span 3; padding-right: 16px; }
    #panel-inbox > .section, #panel-inbox > .stat-strip { grid-column: 2; }
    #panel-inbox .stat-strip { grid-template-columns: repeat(4, 1fr); }
    #panel-inbox .stat-label { font-size: 12px; }
    #panel-inbox .stat-cell { text-align: left; }
  }
  .seg-opt span { overflow-wrap: anywhere; white-space: normal; }
  .panel > .back-link { justify-self: start; }
  @media (max-width: 440px) {
    .main { padding: 12px; }
    .goal-box { gap: 12px; padding: 14px; }
    .goal-box .actions-row button { flex-grow: 1; }
    #quick-submit { padding-inline: 12px; }
  }
  ${coastCss}
  ${workspaceCss}
  ${libraryCss}
  ${roomCss}
  ${deskCss}
`;

const js = `
  ${personScript}
  ${dispatchScript}
  const $ = id => document.getElementById(id);
  const state = {
    tab: 'inbox',
    taskFilter: 'all',
    summary: null,
    tasks: [],
    routines: [],
    membersData: null,
    events: [],
    activePair: null, // { workerId, bindingId, generation, setupInstruction, expiresAt }
    latestInvite: null, // { code, inviteUrl, label, expiresAt }
    pairPollTimer: null,
    countdownTimer: null,
    confirmingRevokeId: null,
    confirmingReconnectId: null,
    confirmingDisableTeam: false,
    revisingTaskId: null,
    inspectingTaskId: null,
    unlockedTaskPreview: null, // { inspectionId, task }
    confirmingDeleteRoutineId: null,
    confirmingRevokeMemberId: null,
    confirmingRevokeGrantId: null,
    lastSyncedAt: null,
    highlightedTaskId: null,
    highlightedWorkerId: null,
    openDisclosures: new Set(),
    reviseDrafts: new Map(),
    inspectDrafts: new Map(),
    skillDrafts: new Map(),
  };

  ${workspaceScript}
  ${libraryScript}
  ${roomScript}
  ${deskScript}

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
      const error = new Error(detail ? data.message + '（' + detail + '）' : (data.message || 'HTTP ' + res.status));
      error.status = res.status;
      throw error;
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

  function stopLabel(st) {
    const map = {
      none: '正常',
      stop_requested: '已要求停止',
      stop_confirmed: '已確認安全停止',
      stop_unknown: '停止狀態未明',
      frozen: '已凍結',
    };
    return map[st] || st || '正常';
  }

  function taskRailClass(task) {
    if (task.redacted) return 'st-private';
    if (task.pendingQuestion || task.status === 'waiting_input') return 'st-waiting';
    if (task.status === 'done') return 'st-done';
    if (['blocked', 'failed'].includes(task.status)) return 'st-err';
    if (['queued', 'dispatched', 'in_progress'].includes(task.status)) return 'st-active';
    return '';
  }

  function bindDisclosure(el, key) {
    if (state.openDisclosures.has(key)) el.open = true;
    el.addEventListener('toggle', () => {
      if (el.open) state.openDisclosures.add(key);
      else state.openDisclosures.delete(key);
    });
  }

  function stopDecision(attemptId) {
    if (!window.confirm('已確認這位助理停止執行？取消會保留原狀。')) return null;
    const uncertainExternalAction = !window.confirm('已查明所有外部操作結果，確定可以重做？取消代表仍有未知結果。');
    const progressShareable = window.confirm('目前進度可以分享給接手者？取消代表不可分享。');
    return { attemptId, confirmed: true, uncertainExternalAction, progressShareable };
  }

  function focusTask(taskId) {
    state.highlightedTaskId = taskId;
    const el = $('job-' + taskId);
    if (!el) return;
    el.classList.add('focus-flash');
    el.scrollIntoView({ block: 'start' });
    setTimeout(() => {
      if (state.highlightedTaskId === taskId) state.highlightedTaskId = null;
      $('job-' + taskId)?.classList.remove('focus-flash');
    }, 2400);
  }

  function focusWorker(workerId) {
    state.highlightedWorkerId = workerId;
    const el = $('worker-' + workerId);
    if (!el) return;
    el.classList.add('focus-flash');
    el.scrollIntoView({ block: 'start' });
    setTimeout(() => {
      if (state.highlightedWorkerId === workerId) state.highlightedWorkerId = null;
      $('worker-' + workerId)?.classList.remove('focus-flash');
    }, 2400);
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
    if (['dispatched', 'in_progress'].includes(st)) return 'pill accent';
    if (['waiting_input', 'queued', 'connected', 'pairing', 'stop_requested'].includes(st)) return 'pill warn';
    if (['blocked', 'failed', 'exhausted', 'revoked', 'stop_unknown'].includes(st)) return 'pill err';
    return 'pill';
  }

  // Tab switching
  function switchTab(name) {
    closeTools();
    state.tab = name;
    $('toast').classList.remove('show');
    $('home-add').hidden = name !== 'inbox';
    if (name !== 'inbox' && state.person) {
      state.person = null;
      renderPeople();
    }
    window.scrollTo(0, 0);
    const tab = ['more', 'dispatch', 'routines', 'members', 'desk'].includes(name) ? 'workers' : name;
    for (const btn of document.querySelectorAll('[data-tab]')) {
      btn.setAttribute('aria-selected', btn.dataset.tab === tab ? 'true' : 'false');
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
    $('home-add').disabled = $('new-muse').disabled = false;
    const paused = Boolean(summary?.paused?.active);
    const bindings = (summary?.nativeBindings || []).filter(b => b.ownerMemberId === 'owner' && ready(b));
    const awakeCount = bindings.filter(b => b.status === 'ready' && b.lastSignalAt && (Date.now() - Date.parse(b.lastSignalAt)) < 60000).length;
    const readyCount = bindings.filter(b => b.status === 'ready').length;

    $('status-dot').className = paused ? 'dot paused' : awakeCount ? 'dot live' : 'dot warn';
    $('header-status-text').textContent = paused
      ? '派工已暫停'
      : (readyCount > 0 ? '已連接 ' + readyCount + ' 位 · ' + awakeCount + ' 位最近在線' : '尚未連接 Muse');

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
    const n = summary?.attention?.totalItems || 0;
    for (const b of document.querySelectorAll('.inbox-badge')) {
      if (n > 0) {
        b.textContent = String(n);
        b.classList.remove('hidden');
      } else {
        b.classList.add('hidden');
      }
    }

    const attention = summary.attention;
    const first = attention.questions?.[0]?.title || attention.pendingGrantApprovals?.[0]?.workerLabel ||
      attention.stopConfirmations?.[0]?.title || '檢查額度與待辦';
    $('attention-jump').hidden = !attention.totalItems;
    $('attention-list').closest('.section').hidden = !attention.totalItems;
    $('attention-jump').textContent = '有 ' + attention.totalItems + ' 件事等你處理　' + first.slice(0, 35) + '　查看 ↓';
    $('attention-jump').onclick = () => go('attention-list');

    // KPI strip
    $('kpi-attention').textContent = String(summary?.attention?.totalItems || 0);
    $('kpi-active').textContent = String((summary?.counts?.queued || 0) + (summary?.counts?.dispatched || 0) + (summary?.counts?.in_progress || 0) + (summary?.counts?.waiting_input || 0));
    $('kpi-done').textContent = String(summary?.counts?.done || 0);
    $('kpi-native').textContent = readyCount + ' 位';
  }

  const deferredQuestions = new Map();
  function renderInbox(summary) {
    const list = $('attention-list');
    const drafts = new Map();
    for (const input of list.querySelectorAll('input[data-question]')) {
      if (!input.value) continue;
      const [taskId, attemptId, requestId] = JSON.parse(input.dataset.question);
      if (summary.attention.questions.some(q => q.taskId === taskId && q.attemptId === attemptId && q.requestId === requestId)) {
        drafts.set(input.dataset.question, input.value);
        continue;
      }
      const task = state.tasks.find(t => t.taskId === taskId && ownRoot(t));
      const answer = task?.answeredQuestions?.find(q => q.attemptId === attemptId && q.requestId === requestId);
      const conflict = line('div', '', 'section sec-body');
      const box = $('reply-conflicts');
      box.hidden = false;
      conflict.append(line('strong', answer ? '已採用的回覆 · ' + answer.answer : '原問題已失效'),
        line('p', '保留的草稿 · ' + input.value, 'reading'), action('收起草稿', () => {
          conflict.remove();
          box.hidden = !box.children.length;
        }));
      box.append(conflict);
    }
    list.textContent = '';
    const attn = summary?.attention || { totalItems: 0, questions: [], stopConfirmations: [], providerLimits: [] };

    if (attn.totalItems === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      const p = document.createElement('p');
      p.textContent = '目前沒有需要你回覆的事。';
      empty.append(p);
      list.append(empty);
      return;
    }

    appendBlockers(list, attn);
    for (const g of attn.pendingGrantApprovals || []) {
      const item = document.createElement('div');
      item.className = 'row-item';
      const top = document.createElement('div');
      top.className = 'row-top';
      const title = document.createElement('div');
      title.className = 'row-title';
      title.textContent = '雙向借用確認：' + g.workerLabel + '（' + g.lenderName + ' → ' + g.borrowerName + '）';
      const pill = document.createElement('span');
      pill.className = 'pill accent';
      pill.textContent = '待你同意';
      top.append(title, pill);
      const meta = document.createElement('div');
      meta.className = 'row-meta';
      meta.textContent = '每日上限 ' + g.dailyTaskCap + ' 次 · 代理間協作：' + (g.capabilities?.agent_to_agent ? '允許' : '關閉') + (g.note ? ' · ' + g.note : '');
      const row = document.createElement('div');
      row.className = 'actions-row';
      const okBtn = document.createElement('button');
      okBtn.type = 'button'; okBtn.className = 'primary sm'; okBtn.textContent = '同意雙向授權';
      okBtn.addEventListener('click', async () => {
        try {
          await api('/grants/' + encodeURIComponent(g.grantId) + '/approve', 'POST', {});
          showToast('已同意借用，接單前仍會核對隔離與連線');
          await refresh();
        } catch (err) { pushAlert(err.message); }
      });
      const rejBtn = document.createElement('button');
      rejBtn.type = 'button'; rejBtn.className = 'danger-ghost sm'; rejBtn.textContent = '婉拒提案';
      rejBtn.addEventListener('click', async () => {
        try {
          await api('/grants/' + encodeURIComponent(g.grantId) + '/revoke', 'POST', { reason: 'owner-declined' });
          showToast('已婉拒提案');
          await refresh();
        } catch (err) { pushAlert(err.message); }
      });
      row.append(okBtn, rejBtn);
      item.append(top, meta, row);
      list.append(item);
    }

    for (const q of [...(attn.questions || [])].reverse()) {
      const item = document.createElement('div');
      item.className = 'row-item';
      const top = document.createElement('div');
      top.className = 'row-top';
      const title = document.createElement('div');
      title.className = 'row-title';
      title.textContent = q.title + '（' + displayName(q.worker) + ' 提問）';
      const pill = document.createElement('span');
      pill.className = 'pill warn';
      pill.textContent = '等你回覆';
      top.append(title, pill);

      const qBody = document.createElement('div');
      qBody.textContent = q.question;

      const input = document.createElement('input');
      input.type = 'text';
      input.placeholder = '輸入你的決定讓原任務接續執行…';
      input.dataset.question = JSON.stringify([q.taskId, q.attemptId, q.requestId]);
      input.id = 'reply-' + q.taskId;
      input.setAttribute('aria-label', '回覆 ' + q.title);
      input.value = drafts.get(input.dataset.question) || '';

      const row = document.createElement('div');
      row.className = 'actions-row';
      for (const opt of q.options || []) {
        const ob = document.createElement('button');
        ob.type = 'button';
        ob.textContent = opt;
        ob.addEventListener('click', () => { input.value = opt; input.focus(); });
        row.append(ob);
      }
      const sendBtn = document.createElement('button');
      sendBtn.type = 'button';
      sendBtn.className = 'primary';
      sendBtn.textContent = '送出回覆並接續原任務';
      sendBtn.addEventListener('click', async () => {
        const ans = input.value.trim();
        if (!ans) return pushAlert('請先輸入回覆內容');
        sendBtn.disabled = true;
        try {
          await api('/tasks/' + encodeURIComponent(q.taskId) + '/answer', 'POST', { requestId: q.requestId, answer: ans });
          if (input.value.trim() === ans) input.value = '';
          showToast('已送出回覆，原任務將接續');
          await refresh();
        } catch (err) {
          await refresh();
          pushAlert('未能確認送出，請核對目前的決定。' + err.message);
        } finally { sendBtn.disabled = false; }
      });
      row.append(sendBtn);
      async function syncDelay(later) {
        try {
          await mark({action:'defer',question:key,later});
          setDelay(model().deferred[key]);
          if (!later) input.focus();
        } catch(e) { pushAlert(e.message); }
      }
      const delay = action('晚一小時再看', () => syncDelay(true));
      const controls = line('div', '', 'actions-row');
      const note = line('span', '', 'hint');
      const resume = action('現在回覆', () => syncDelay(false));
      const key = input.dataset.question;
      function setDelay(until) {
        const deferred = until > Date.now();
        if (deferred) deferredQuestions.set(key, until);
        else deferredQuestions.delete(key);
        input.hidden = row.hidden = delay.hidden = deferred;
        note.hidden = resume.hidden = !deferred;
        note.textContent = deferred ? '已延後至 ' + new Date(until).toLocaleTimeString('zh-TW', { hour:'2-digit', minute:'2-digit' }) +
          '。原任務仍在等待，不會自動回答。' : '';
      }
      setDelay(model().deferred?.[key]);
      input.resumeReply = () => { if (input.hidden) syncDelay(false); };
      controls.append(delay, note, resume);
      item.append(top, qBody, input, row, controls);
      list.prepend(item);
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
      okBtn.textContent = '確認停止與外部結果';
      okBtn.addEventListener('click', async () => {
        const decision = stopDecision(s.attemptId);
        if (!decision) return;
        try {
          await api('/tasks/' + encodeURIComponent(s.taskId) + '/stop-confirm', 'POST', decision);
          showToast('已記錄停止與分享狀態');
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

    const counts = {
      all: state.tasks.length,
      waiting: state.tasks.filter(t => t.status === 'waiting_input' || Boolean(t.pendingQuestion)).length,
      active: state.tasks.filter(t => !['done', 'cancelled'].includes(t.status)).length,
      done: state.tasks.filter(t => t.status === 'done').length,
    };
    for (const btn of document.querySelectorAll('#panel-tasks [data-filter]')) {
      const key = btn.dataset.filter;
      const badge = btn.querySelector('.filter-count');
      if (badge && key in counts) badge.textContent = String(counts[key]);
      btn.setAttribute('aria-pressed', String(state.taskFilter === key));
      if (key === 'waiting') btn.classList.toggle('has-waiting', counts.waiting > 0);
    }
    const taskSub = $('tasks-page-sub');
    if (taskSub) {
      const parts = [];
      if (counts.waiting) parts.push(counts.waiting + ' 件等你回覆');
      parts.push(counts.active + ' 件進行中');
      parts.push(counts.done + ' 件已完成');
      taskSub.textContent = counts.all ? parts.join(' · ') : '進度、核對依據與交件成果都會留在這裡';
    }
    const syncMeta = $('sync-meta');
    if (syncMeta) {
      syncMeta.textContent = state.lastSyncedAt ? '上次同步 ' + relTime(state.lastSyncedAt) : '';
    }

    const filtered = state.tasks.filter(t => {
      if (state.taskFilter === 'waiting') return t.status === 'waiting_input' || Boolean(t.pendingQuestion);
      if (state.taskFilter === 'active') return !['done', 'cancelled'].includes(t.status);
      if (state.taskFilter === 'done') return t.status === 'done';
      return true;
    });

    if (!filtered.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      const p = document.createElement('p');
      p.textContent = state.taskFilter === 'all'
        ? '還沒有任務，從首頁說說你想完成什麼。'
        : state.taskFilter === 'waiting'
          ? '目前沒有需要你回覆的任務。'
          : '此分類目前沒有任務。';
      empty.append(p);
      if (state.taskFilter === 'all') {
        const goHome = document.createElement('button');
        goHome.type = 'button';
        goHome.className = 'primary sm';
        goHome.textContent = '去首頁交辦任務';
        goHome.addEventListener('click', () => { switchTab('inbox'); $('goal')?.focus(); });
        empty.append(goHome);
      } else {
        const showAll = document.createElement('button');
        showAll.type = 'button';
        showAll.className = 'sm';
        showAll.textContent = '查看全部任務';
        showAll.addEventListener('click', () => document.querySelector('#panel-tasks [data-filter="all"]')?.click());
        empty.append(showAll);
      }
      list.append(empty);
      return;
    }

    for (const task of filtered) {
      const cur = task.attempts.find(a => a.attemptId === task.currentAttemptId) || task.attempts[task.attempts.length - 1];
      const item = document.createElement('article');
      item.className = 'row-item task-item ' + taskRailClass(task) + (state.highlightedTaskId === task.taskId ? ' focus-flash' : '');
      item.id = 'job-' + task.taskId;

      const top = document.createElement('div');
      top.className = 'row-top';
      const headLeft = document.createElement('div');
      headLeft.className = 'task-head-left';
      const title = document.createElement('div');
      title.className = 'row-title task-title';
      title.textContent = task.title;

      const meta = document.createElement('div');
      meta.className = 'meta-line num';
      const upd = document.createElement('span');
      upd.textContent = '更新於 ' + relTime(task.updatedAt);
      meta.append(upd);
      if (task.teamRoot) {
        const tag = document.createElement('span');
        tag.className = 'meta-tag';
        tag.textContent = '分工項目';
        meta.append(tag);
      } else if (task.team) {
        const tag = document.createElement('span');
        tag.className = 'meta-tag';
        tag.textContent = '主助理帶隊';
        meta.append(tag);
      }
      if (task.redacted) {
        const tag = document.createElement('span');
        tag.className = 'meta-tag';
        tag.textContent = '隱私隔離';
        meta.append(tag);
      }
      const revCount = Array.isArray(task.revisions) ? task.revisions.length : 0;
      if (task.attempts.length > 1 || revCount > 0) {
        const hist = document.createElement('span');
        hist.textContent = '第 ' + task.attempts.length + ' 輪' + (revCount ? ' · 修訂 ' + revCount + ' 次' : '');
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
      pill.className = pillClass(task.status);
      pill.textContent = progressLabel(task, cur) + ' · ' + displayName(cur?.worker);
      top.append(headLeft, pill);
      item.append(top);
      showTeamSteps(item, task, cur);
      appendDiscussion(item, task, cur);

      if (cur?.summary) {
        const wrap = document.createElement('div');
        wrap.className = 'deliverable-wrap';
        const dHead = document.createElement('div');
        dHead.className = 'deliverable-head';
        const dLbl = document.createElement('span');
        dLbl.className = 'deliverable-label';
        dLbl.textContent = task.status === 'done' ? '交件成果' : '最新回報';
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
        const deliv = document.createElement('div');
        deliv.className = 'deliverable-body';
        deliv.textContent = cur.summary;
        wrap.append(dHead, deliv);
        item.append(wrap);
      }
      if (!task.redacted && cur?.error) {
        const errBox = document.createElement('div');
        errBox.className = 'error-box';
        const errTitle = document.createElement('strong');
        errTitle.textContent = '執行異常原因';
        const errMsg = document.createElement('div');
        errMsg.textContent = cur.error;
        errBox.append(errTitle, errMsg);
        item.append(errBox);
      }
      showLearning(item, task, cur);

      if (task.redacted) {
        const privMeta = document.createElement('div');
        privMeta.className = 'row-meta';
        privMeta.textContent = '成員 ' + task.ownerMemberId + ' 的隔離任務（平時僅見中繼資料與資源使用，不讀內文）';
        item.append(privMeta);
        const inspRow = document.createElement('div');
        inspRow.className = 'actions-row';
        const inspBtn = document.createElement('button');
        inspBtn.type = 'button';
        inspBtn.className = 'sm';
        inspBtn.textContent = state.inspectingTaskId === task.taskId ? '收起例外查閱申請' : '申請例外查閱（事前告知）';
        inspBtn.addEventListener('click', () => {
          const opening = state.inspectingTaskId !== task.taskId;
          state.inspectingTaskId = opening ? task.taskId : null;
          renderTasks();
          if (opening) $('inspect-input-' + task.taskId)?.focus();
        });
        inspRow.append(inspBtn);
        item.append(inspRow);

        if (state.inspectingTaskId === task.taskId) {
          const ibox = document.createElement('div');
          ibox.className = 'revise-box';
          const rInput = document.createElement('textarea');
          rInput.id = 'inspect-input-' + task.taskId;
          rInput.placeholder = '填寫具體查閱理由（必填，將立刻事前告知該成員並寫入不可竄改稽核紀錄）…';
          rInput.value = state.inspectDrafts.get(task.taskId) || '';
          rInput.addEventListener('input', () => state.inspectDrafts.set(task.taskId, rInput.value));
          let inspMode = 'consented';
          const modeGroup = document.createElement('div');
          modeGroup.className = 'seg-track';
          modeGroup.setAttribute('role', 'radiogroup');
          modeGroup.setAttribute('aria-label', '例外查閱模式');
          for (const [val, txt] of [['consented', '標準：先告知等成員同意（30分）'], ['emergency', '緊急單方解鎖（事前告知＋永久稽核）']]) {
            const lbl = document.createElement('label');
            lbl.className = 'seg-opt';
            const rad = document.createElement('input');
            rad.type = 'radio';
            rad.name = 'insp-mode-' + task.taskId;
            rad.value = val;
            if (val === inspMode) rad.checked = true;
            rad.addEventListener('change', () => { if (rad.checked) inspMode = val; });
            const sp = document.createElement('span');
            sp.textContent = txt;
            lbl.append(rad, sp);
            modeGroup.append(lbl);
          }
          const iActs = document.createElement('div');
          iActs.className = 'actions-row';
          const sendI = document.createElement('button');
          sendI.type = 'button'; sendI.className = 'primary sm'; sendI.textContent = '送出例外查閱申請';
          sendI.addEventListener('click', async () => {
            const reason = rInput.value.trim();
            if (reason.length < 6) return pushAlert('請填寫至少 6 字的具體理由');
            sendI.disabled = true;
            sendI.textContent = '送出中…';
            try {
              const res = await api('/inspections/request', 'POST', { taskId: task.taskId, reason, mode: inspMode, ttlMinutes: 30 });
              state.inspectingTaskId = null;
              state.inspectDrafts.delete(task.taskId);
              showToast(res.inspection.mode === 'emergency' ? '已記入事前告知並緊急解鎖，請至「成員」頁檢視' : '已送出事前告知，等待成員同意');
              await refresh();
              switchTab('members');
            } catch (err) {
              pushAlert('申請失敗：' + err.message);
            } finally {
              sendI.disabled = false;
              sendI.textContent = '送出例外查閱申請';
            }
          });
          const cancelI = document.createElement('button');
          cancelI.type = 'button'; cancelI.className = 'sm'; cancelI.textContent = '取消';
          cancelI.addEventListener('click', () => {
            state.inspectingTaskId = null;
            state.inspectDrafts.delete(task.taskId);
            renderTasks();
          });
          iActs.append(sendI, cancelI);
          ibox.append(rInput, modeGroup, iActs);
          item.append(ibox);
        }
      }

      const parentOpen = !task.teamRoot || state.tasks.some(t => t.taskId === task.teamRoot && t.status === 'in_progress');
      if (ownRoot(task) && !task.grantId) item.append(trackButton({taskId:task.taskId}));
      if (parentOpen && !task.roomId && !task.redacted && cur && ['done', 'failed', 'timed_out', 'stopped'].includes(cur.status)) {
        const revRow = document.createElement('div');
        revRow.className = 'actions-row';
        const revToggleBtn = document.createElement('button');
        revToggleBtn.type = 'button';
        revToggleBtn.className = state.revisingTaskId === task.taskId ? 'sm' : 'sm';
        revToggleBtn.textContent = state.revisingTaskId === task.taskId ? '收起修訂表單' : '退回修訂';
        revToggleBtn.addEventListener('click', () => {
          const opening = state.revisingTaskId !== task.taskId;
          state.revisingTaskId = opening ? task.taskId : null;
          renderTasks();
          if (opening) $('revise-input-' + task.taskId)?.focus();
        });
        revRow.append(revToggleBtn);
        item.append(revRow);

        if (state.revisingTaskId === task.taskId) {
          const rbox = document.createElement('div');
          rbox.className = 'revise-box';
          const rTitle = document.createElement('div');
          rTitle.className = 'setting-title';
          rTitle.textContent = '說明需要補充或修改的地方';
          const rInput = document.createElement('textarea');
          rInput.id = 'revise-input-' + task.taskId;
          rInput.placeholder = '寫下要修改的地方（例如：縮成 3 點結論並補上時程）…';
          rInput.value = state.reviseDrafts.get(task.taskId) || '';
          rInput.addEventListener('input', () => state.reviseDrafts.set(task.taskId, rInput.value));

          let revTarget = cur.worker;
          const rTargetGroup = document.createElement('div');
          rTargetGroup.className = 'seg-track';
          rTargetGroup.setAttribute('role', 'radiogroup');
          rTargetGroup.setAttribute('aria-label', '修訂指派對象');
          for (const w of task.team || task.teamRoot || task.allowSharing === false ? [cur.worker] : new Set([cur.worker, ...eligibleIds()])) {
            const lbl = document.createElement('label');
            lbl.className = 'seg-opt';
            const radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = 'revise-target-' + task.taskId;
            radio.value = w;
            if (w === revTarget) radio.checked = true;
            radio.addEventListener('change', () => { if (radio.checked) revTarget = w; });
            const span = document.createElement('span');
            span.textContent = w === cur.worker ? ('原執行者：' + displayName(w)) : ('改派：' + displayName(w));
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
            sendRevBtn.textContent = '送出修訂中…';
            try {
              const res = await api('/tasks/' + encodeURIComponent(task.taskId) + '/revise', 'POST', {
                feedback: fb, baseAttemptId: task.currentAttemptId,
                target: revTarget, expectedBindingId: active(revTarget)?.bindingId,
                live: true,
              });
              state.revisingTaskId = null;
              state.reviseDrafts.delete(task.taskId);
              showToast('已退回修訂 #' + res.revision.revisionNo + ' → ' + displayName(res.attempt.worker));
              await refresh();
            } catch (err) {
              pushAlert('退回修訂失敗：' + err.message);
            } finally {
              sendRevBtn.disabled = false;
              sendRevBtn.textContent = '送出退回並喚醒執行者';
            }
          });
          const cancelRevBtn = document.createElement('button');
          cancelRevBtn.type = 'button';
          cancelRevBtn.className = 'sm';
          cancelRevBtn.textContent = '取消';
          cancelRevBtn.addEventListener('click', () => {
            state.revisingTaskId = null;
            state.reviseDrafts.delete(task.taskId);
            renderTasks();
          });
          rActions.append(sendRevBtn, cancelRevBtn);
          rbox.append(rTitle, rInput, rTargetGroup, rActions);
          item.append(rbox);
        }
      }

      if (!task.redacted && cur && task.status !== 'done' && task.status !== 'cancelled') {
        const ctrl = document.createElement('details');
        ctrl.className = 'task-disclosure';
        bindDisclosure(ctrl, 'task-ctrl:' + task.taskId);
        const cSum = document.createElement('summary');
        cSum.textContent = '進度控制與交接' + (cur.stopState && cur.stopState !== 'none' ? ' · ' + stopLabel(cur.stopState) : '');
        ctrl.append(cSum);

        const cBody = document.createElement('div');
        cBody.className = 'disclosure-body';

        const stopNote = document.createElement('div');
        stopNote.className = 'row-meta';
        stopNote.textContent = cur.stopState === 'stop_confirmed'
          ? '已確認停止。' + (cur.uncertainExternalAction ? '外部結果未知。' : '') + (cur.progressShareable === false ? '進度不可分享。' : '')
          : '需要改派其他 Muse 前，請先要求原執行者停止並確認安全停工。目前停止狀態：' + stopLabel(cur.stopState) + '。';
        cBody.append(stopNote);

        const actions = document.createElement('div');
        actions.className = 'actions-row';

        const stopReqBtn = document.createElement('button');
        stopReqBtn.type = 'button';
        stopReqBtn.className = 'sm';
        stopReqBtn.textContent = cur.stopState === 'stop_requested' ? '已要求停止（可重送）' : '要求原執行停止';
        stopReqBtn.disabled = cur.stopState === 'stop_confirmed';
        stopReqBtn.addEventListener('click', async () => {
          stopReqBtn.disabled = true;
          stopReqBtn.textContent = '送出中…';
          try {
            await api('/tasks/' + encodeURIComponent(task.taskId) + '/stop-request', 'POST', { attemptId: cur.attemptId, reason: 'operator-ui' });
            showToast('已送出停止要求');
            await refresh();
          } catch (err) {
            pushAlert(err.message);
            stopReqBtn.disabled = false;
            stopReqBtn.textContent = '要求原執行停止';
          }
        });

        const stopOkBtn = document.createElement('button');
        stopOkBtn.type = 'button';
        stopOkBtn.className = cur.stopState === 'stop_requested' ? 'primary sm' : 'sm';
        stopOkBtn.textContent = cur.stopState === 'stop_confirmed' ? '更新外部結果與分享狀態' : '確認已停止';
        stopOkBtn.disabled = cur.stopState === 'stop_confirmed' && !cur.uncertainExternalAction && cur.progressShareable;
        stopOkBtn.addEventListener('click', async () => {
          const decision = stopDecision(cur.attemptId);
          if (!decision) return;
          stopOkBtn.disabled = true;
          stopOkBtn.textContent = '確認中…';
          try {
            await api('/tasks/' + encodeURIComponent(task.taskId) + '/stop-confirm', 'POST', decision);
            showToast('已記錄停止與分享狀態');
            await refresh();
          } catch (err) {
            pushAlert(err.message);
            stopOkBtn.disabled = false;
            stopOkBtn.textContent = '確認已停止';
          }
        });

        const freezeBtn = document.createElement('button');
        freezeBtn.type = 'button';
        freezeBtn.className = 'danger-ghost sm';
        freezeBtn.textContent = '凍結任務樹';
        freezeBtn.addEventListener('click', async () => {
          freezeBtn.disabled = true;
          freezeBtn.textContent = '凍結中…';
          try {
            const res = await api('/tasks/' + encodeURIComponent(task.taskId) + '/freeze-tree', 'POST', { reason: 'operator-ui-freeze-tree' });
            showToast('已凍結整樹 ' + res.frozen.length + ' 筆');
            await refresh();
          } catch (err) {
            pushAlert(err.message);
            freezeBtn.disabled = false;
            freezeBtn.textContent = '凍結任務樹';
          }
        });

        actions.append(stopReqBtn, stopOkBtn, freezeBtn);
        cBody.append(actions);

        const alternatives = eligibleIds().filter(id => id !== cur.worker);
        if (!task.team && !task.teamRoot && alternatives.length && task.allowSharing !== false &&
            !cur.uncertainExternalAction && cur.progressShareable !== false &&
            (cur.status === 'queued' ? cur.stopState === 'none' : cur.stopState === 'stop_confirmed')) {
          const handoffBlock = document.createElement('div');
          handoffBlock.className = 'setting-group';
          const hTitle = document.createElement('div');
          hTitle.className = 'setting-title';
          hTitle.textContent = '安全交接給其他 Muse';
          let selectedTarget = alternatives[0];
          const targetGroup = document.createElement('div');
          targetGroup.className = 'seg-track';
          targetGroup.setAttribute('role', 'radiogroup');
          targetGroup.setAttribute('aria-label', '交接目標');
          for (const w of alternatives) {
            const lbl = document.createElement('label');
            lbl.className = 'seg-opt';
            const radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = 'handoff-target-' + task.taskId;
            radio.value = w;
            if (w === selectedTarget) radio.checked = true;
            radio.addEventListener('change', () => { if (radio.checked) selectedTarget = w; });
            const span = document.createElement('span');
            span.textContent = displayName(w);
            lbl.append(radio, span);
            targetGroup.append(lbl);
          }

          const handoffBtn = document.createElement('button');
          handoffBtn.type = 'button';
          handoffBtn.className = 'primary sm';
          handoffBtn.textContent = '核准交接';
          handoffBtn.addEventListener('click', async () => {
            handoffBtn.disabled = true;
            try {
              await api('/tasks/' + encodeURIComponent(task.taskId) + '/handoff', 'POST', {
                to: selectedTarget, baseAttemptId: cur.attemptId, expectedBindingId: active(selectedTarget)?.bindingId, reason: 'operator-ui-handoff',
              });
              showToast('已交接至 ' + displayName(selectedTarget));
              await refresh();
            } catch (err) { pushAlert('交接守衛攔截：' + err.message); }
            finally { handoffBtn.disabled = false; }
          });
          const hRow = document.createElement('div');
          hRow.className = 'actions-row';
          hRow.append(targetGroup, handoffBtn);
          handoffBlock.append(hTitle, hRow);
          cBody.append(handoffBlock);
        }

        ctrl.append(cBody);
        item.append(ctrl);
      }

      const details = document.createElement('details');
      details.className = 'task-disclosure tech';
      bindDisclosure(details, 'task-detail:' + task.taskId);
      const sum = document.createElement('summary');
      sum.textContent = '任務內容與執行歷程（' + task.attempts.length + ' 次嘗試' + (revCount ? ' · 修訂 ' + revCount + ' 次' : '') + '）';
      details.append(sum);

      const dBody = document.createElement('div');
      dBody.className = 'disclosure-body';
      if (!task.redacted && task.prompt) {
        const promptBlock = document.createElement('div');
        promptBlock.className = 'detail-block';
        const k = document.createElement('div');
        k.className = 'detail-kicker';
        k.textContent = '原始交辦內容';
        const original = document.createElement('div');
        original.className = 'deliverable';
        original.textContent = task.prompt;
        promptBlock.append(k, original);
        dBody.append(promptBlock);
      }

      const histBlock = document.createElement('div');
      histBlock.className = 'detail-block';
      const hk = document.createElement('div');
      hk.className = 'detail-kicker';
      hk.textContent = '執行歷程 · 信任來源：' + (task.sourceTrust || 'owner');
      const aList = document.createElement('div');
      aList.className = 'attempt-list';
      for (const a of task.attempts) {
        const aRow = document.createElement('div');
        aRow.className = 'attempt-row' + (a === cur ? ' current' : '');
        const aHead = document.createElement('div');
        aHead.className = 'attempt-head num';
        aHead.textContent = displayName(a.worker) + ' · ' + statusLabel(a.status) + (a.stopState && a.stopState !== 'none' ? ' · ' + stopLabel(a.stopState) : '');
        const aSub = document.createElement('div');
        aSub.className = 'row-meta num';
        const ts = a.updatedAt || a.createdAt;
        aSub.textContent = '編號 ' + a.attemptId + (ts ? ' · ' + relTime(ts) : '') + (a.revisionFeedback ? ' · 修訂意見：' + a.revisionFeedback : '');
        aRow.append(aHead, aSub);
        if (!task.redacted && (a.error || (a !== cur && a.summary))) {
          const previous = document.createElement('div');
          previous.className = 'deliverable';
          previous.textContent = a.error || a.summary;
          aRow.append(previous);
        }
        aList.append(aRow);
      }
      histBlock.append(hk, aList);
      dBody.append(histBlock);
      details.append(dBody);
      item.append(details);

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
    const isPaired = Boolean(live?.paired && live.status !== 'revoked');
    const isReady = Boolean(live?.status === 'ready' && live?.backgroundReplyVerified);

    $('pair-title').textContent = state.activePair.workerLabel + (live?.status === 'revoked' ? ' · 連線已失效' : isReady ? ' 已連接' : isPaired ? ' · 正在確認能否接單' : ' · 等待連接');
    $('pair-help').textContent = isPaired ? '已授權，等待背景回應。若一直沒回應，請在新帳號的私人對話確認安裝與背景測試，再按重新整理。'
      : '把指令貼到新帳號的私人對話，確認帳號後點 Connect 授權。等背景測試通過，再回來試派第一件事。';
    $('try-muse').hidden = !isReady;
    $('pair-team').hidden = !isReady || (live.isPrimary && !teamOnline());
    $('pair-team').textContent = teamOnline() ? '交給主助理帶隊' : '繼續設定主助理帶隊';
    $('pair-next').hidden = !isReady;
    $('copy-pair-btn').hidden = $('pair-help').hidden = $('pair-textarea').hidden = isReady;
    $('first-task').hidden = !isReady;
    $('pair-next').textContent = '可跳過試派，直接交辦。僅送給你指定的 Muse，按送出後才會建單。';
    updatePairControls(live);

    const s1 = $('step-1'), s2 = $('step-2'), s3 = $('step-3');
    s1.className = isPaired || isReady ? 'step-chip done' : 'step-chip active';
    s2.className = isPaired || isReady ? 'step-chip done' : 'step-chip';
    s3.className = isReady ? 'step-chip done' : isPaired ? 'step-chip active' : 'step-chip';

    if (isReady) {
      $('pair-countdown').className = 'pill ok num';
      $('pair-countdown').textContent = '背景就緒已確認';
      if (state.pairPollTimer) {
        clearInterval(state.pairPollTimer);
        state.pairPollTimer = null;
        showToast(state.activePair.workerLabel + ' 已通過背景就緒確認！');
      }
    } else {
      $('pair-countdown').className = isPaired ? 'pill warn num' : 'pill accent num';
    }
  }

  function updateCountdown() {
    if (!state.activePair) return;
    const live = (state.summary?.nativeBindings || []).find(b => b.bindingId === state.activePair.bindingId);
    updatePairControls(live);
    if (live?.status === 'revoked') {
      $('pair-countdown').className = 'pill err';
      $('pair-countdown').textContent = '連線已失效';
      return;
    }
    if (live?.status === 'ready' && live?.backgroundReplyVerified) {
      $('pair-countdown').className = 'pill ok num';
      $('pair-countdown').textContent = '背景就緒已確認';
      return;
    }
    if (live?.paired) {
      $('pair-countdown').className = 'pill warn num';
      $('pair-countdown').textContent = '等待背景測試';
      return;
    }
    const remSec = Math.max(0, Math.floor((Date.parse(state.activePair.expiresAt) - Date.now()) / 1000));
    const m = Math.floor(remSec / 60);
    const s = String(remSec % 60).padStart(2, '0');
    $('pair-countdown').className = remSec > 0 ? 'pill accent num' : 'pill err num';
    $('pair-countdown').textContent = remSec > 0 ? '票券剩餘 ' + m + ':' + s : '票券已過期，請重新產生';
  }

  function renderWorkers(summary) {
    const list = $('workers-list');
    list.textContent = '';
    const bindings = summary?.nativeBindings || [];
    const helpers = summary?.teamHelperIds || [];
    const order = Object.values(summary.workers).filter(w => w.ownerMemberId === 'owner')
      .map(w => ({ id: w.id, doorbell: active(w.id)?.doorbellEmail || null, supportsNative: w.channel !== 't3' }))
      .sort((a, b) => Number(b.id === primaryId()) - Number(a.id === primaryId()) || Number(b.supportsNative) - Number(a.supportsNative));

    const nativeWorkers = order.filter(o => o.supportsNative);
    const connectedCount = nativeWorkers.filter(o => ready(bindings.find(b => b.workerId === o.id && b.status !== 'revoked'))).length;
    const quietCount = nativeWorkers.filter(o => {
      const ab = bindings.find(b => b.workerId === o.id && b.status !== 'revoked');
      const w = summary.workers[o.id];
      return ready(ab) && !w?.primary && (!ab.recentContact || ab.waitingForPoll);
    }).length;
    const subEl = $('workers-page-sub');
    if (subEl) {
      const summaryParts = [connectedCount + ' / ' + nativeWorkers.length + ' 位已連接'];
      summaryParts.push(helpers.length + ' 位助手可接單');
      if (quietCount) summaryParts.push(quietCount + ' 位等待查收');
      subEl.textContent = summaryParts.join(' · ');
    }

    const teamCard = $('team-setup');
    if (teamCard) teamCard.classList.toggle('online', Boolean(teamOnline()));
    const teamPill = $('team-status-pill');
    if (teamPill) {
      const omiB = active(primaryId());
      if (teamOnline()) {
        teamPill.className = 'pill ok';
        teamPill.textContent = '已啟用';
      } else if (omiB?.teamEnabled) {
        teamPill.className = 'pill warn';
        teamPill.textContent = '等待確認';
      } else {
        teamPill.className = 'pill';
        teamPill.textContent = '未啟用';
      }
    }
    const disableConfirm = $('disable-team-confirm');
    if (disableConfirm) disableConfirm.hidden = !state.confirmingDisableTeam;

    for (const cfg of order) {
      const w = summary.workers[cfg.id];
      if (!w) continue;
      const activeBinding = bindings.find(b => b.workerId === cfg.id && b.status !== 'revoked');
      const isReady = ready(activeBinding);
      const isQuiet = Boolean(isReady && (!activeBinding.recentContact || activeBinding.waitingForPoll));
      const canAutoHelp = Boolean(!w.primary && helpers.includes(cfg.id));

      const item = document.createElement('article');
      const workerRail = !cfg.supportsNative ? 'st-active'
        : !activeBinding ? 'st-private'
        : !isReady || isQuiet ? 'st-waiting'
        : (w.primary || canAutoHelp) ? 'st-done' : 'st-waiting';
      item.className = 'row-item worker-item ' + workerRail + (state.highlightedWorkerId === cfg.id ? ' focus-flash' : '');
      item.id = 'worker-' + cfg.id;

      const top = document.createElement('div');
      top.className = 'worker-head';

      const ident = document.createElement('div');
      ident.className = 'worker-identity';
      const icon = document.createElement('span');
      icon.className = 'muse-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = cfg.id === 't3' ? 'T3' : Array.from(w.label)[0];
      const nameCol = document.createElement('div');
      nameCol.className = 'worker-name-col';

      const nameRow = document.createElement('div');
      nameRow.className = 'worker-name-row';
      const dot = document.createElement('span');
      dot.className = !cfg.supportsNative ? 'dot live'
        : isReady ? (isQuiet ? 'dot warn' : 'dot live')
        : activeBinding ? 'dot warn' : 'dot';
      nameRow.append(document.createTextNode(museName(cfg.id, w.label)), dot);
      if (w.primary) {
        const role = document.createElement('span');
        role.className = 'worker-role';
        role.textContent = '主 Muse';
        nameRow.append(role);
      } else if (!cfg.supportsNative) {
        const role = document.createElement('span');
        role.className = 'meta-tag';
        role.textContent = '本機通道';
        nameRow.append(role);
      }

      const skillLine = document.createElement('div');
      skillLine.className = 'worker-skill-line';
      if (w.specialty) {
        skillLine.textContent = '專長：' + w.specialty;
      } else if (cfg.supportsNative && !w.primary) {
        skillLine.textContent = '尚未設定專長（可於下方展開填寫，供主助理分工參考）';
      } else if (w.primary) {
        skillLine.textContent = '統籌分工與回覆的主對話入口';
      } else {
        skillLine.textContent = '僅供本機程式開發任務使用';
      }

      nameCol.append(nameRow, skillLine);
      ident.append(cfg.supportsNative ? portrait(cfg.id) : icon, nameCol);

      const pills = document.createElement('div');
      pills.className = 'summary-pills';
      if (cfg.supportsNative) {
        const bPill = document.createElement('span');
        if (!activeBinding) {
          bPill.className = 'pill';
          bPill.textContent = '尚未連接';
        } else if (!isReady) {
          bPill.className = pillClass(activeBinding.status);
          bPill.textContent = statusLabel(activeBinding.status);
        } else if (w.primary) {
          bPill.className = isQuiet ? 'pill warn' : 'pill ok';
          bPill.textContent = isQuiet ? '等待查收' : '在線就緒';
        } else if (canAutoHelp) {
          bPill.className = 'pill ok';
          bPill.textContent = '可接單';
        } else if (isQuiet) {
          bPill.className = 'pill warn';
          bPill.textContent = '等待查收';
        } else {
          bPill.className = 'pill warn';
          bPill.textContent = '暫不可接單';
        }
        pills.append(bPill);
      }
      const qPill = document.createElement('span');
      qPill.className = pillClass(w.providerQuota.status);
      qPill.textContent = '額度：' + statusLabel(w.providerQuota.status);
      pills.append(qPill);
      top.append(ident, pills);

      const metrics = document.createElement('div');
      metrics.className = 'worker-metrics';
      const metricParts = [
        '今日已派 ' + w.dailyUsed + ' / ' + w.selfBudget.dailyTaskCap,
        '進行中 ' + w.activeAttempts,
      ];
      if (activeBinding?.lastSignalAt) metricParts.push('最近訊號 ' + relTime(activeBinding.lastSignalAt));
      if (activeBinding?.lastPollAt) metricParts.push('最近查收 ' + relTime(activeBinding.lastPollAt));
      if (cfg.supportsNative) metricParts.push(w.lendable ? '出借：已開放申請' : '出借：僅自己使用');
      for (const mText of metricParts) {
        const sp = document.createElement('span');
        sp.textContent = mText;
        metrics.append(sp);
      }

      item.append(top, metrics);

      if (isReady && isQuiet && !w.primary) {
        const note = document.createElement('div');
        note.className = 'queue-note delayed';
        note.textContent = '暫停自動分派：近 5 分鐘未收到訊號或查收，請在這位 Muse 的私人對話請它檢查待辦。';
        item.append(note);
      }

      let pairBtn = null;
      if (cfg.supportsNative) {
        pairBtn = document.createElement('button');
        pairBtn.type = 'button';
        pairBtn.className = activeBinding ? 'sm' : 'primary sm';
        pairBtn.id = 'pair-' + cfg.id;
        pairBtn.textContent = activeBinding ? '重新連接' : '連接';
        pairBtn.addEventListener('click', async () => {
          if (activeBinding) {
            state.confirmingReconnectId = cfg.id;
            state.confirmingRevokeId = null;
            renderWorkers(state.summary);
            return;
          }
          pairBtn.disabled = true;
          pairBtn.textContent = '產生指令中…';
          try { await startPairing(cfg.id, w.label, cfg.doorbell); }
          finally {
            pairBtn.disabled = false;
            pairBtn.textContent = '連接';
          }
        });
      }

      if (cfg.supportsNative && !isReady && pairBtn) {
        const quickAct = document.createElement('div');
        quickAct.className = 'actions-row';
        quickAct.append(pairBtn);
        item.append(quickAct);
      }

      const settings = document.createElement('details');
      settings.className = 'worker-settings tech';
      bindDisclosure(settings, 'worker-settings:' + cfg.id);
      const sLabel = document.createElement('summary');
      const canHelp = cfg.supportsNative && !w.primary;
      sLabel.textContent = canHelp ? '專長、連線與借用設定' : '連線、借用與額度設定';
      settings.append(sLabel);

      const sBody = document.createElement('div');
      sBody.className = 'disclosure-body';

      if (canHelp && isReady) {
        const enabled = activeBinding.automatic === true;
        const consent = action(enabled ? '退出自動分工' : '允許自動分工', async () => {
          consent.disabled = true;
          try {
            await api('/native/automatic','POST',{workerId:cfg.id,bindingId:activeBinding.bindingId,enabled:!enabled});
            await refresh();
          } catch (err) { pushAlert(err.message); }
          finally { consent.disabled=false; }
        });
        sBody.append(line('p', enabled ? '已加入自動分工。退出時會取消排隊中的自動分工，並要求停止執行中的分工。' : '僅供指定。允許後，主助理可依專長與額度分派工作。','hint'),consent);
      }
      if (canHelp && isReady && !w.lendable) {
        const choose = document.createElement('button');
        choose.type = 'button';
        choose.textContent = '設為主助理';
        choose.onclick = async () => {
          if (!window.confirm('改由 ' + displayName(cfg.id) + ' 擔任主助理？歷史與私人偏好不會轉移。')) return;
          try {
            await api('/native/primary', 'POST', { workerId: cfg.id, bindingId: activeBinding.bindingId });
            await refresh();
          } catch (err) { pushAlert(err.message); }
        };
        sBody.append(choose);
      }
      if (canHelp) {
        const skillGroup = document.createElement('div');
        skillGroup.className = 'setting-group';
        const st = document.createElement('div');
        st.className = 'setting-title';
        st.textContent = '專長描述（主助理分工參考）';
        const form = document.createElement('form');
        form.className = 'skill-form';
        const skill = document.createElement('input');
        skill.type = 'text';
        skill.maxLength = 80;
        skill.value = state.skillDrafts.has(cfg.id) ? state.skillDrafts.get(cfg.id) : (w.specialty || '');
        skill.placeholder = '擅長什麼？例如比價、查證';
        skill.setAttribute('aria-label', w.label + ' 的專長');
        skill.addEventListener('input', () => state.skillDrafts.set(cfg.id, skill.value));
        const save = document.createElement('button');
        save.type = 'submit';
        save.textContent = '儲存專長';
        form.onsubmit = async ev => {
          ev.preventDefault();
          save.disabled = true;
          save.textContent = '儲存中…';
          try {
            await api('/workers/' + encodeURIComponent(cfg.id) + '/quota', 'POST', { specialty: skill.value });
            state.skillDrafts.delete(cfg.id);
            await refresh();
            showToast('已更新，主助理下次分工時會看到');
          } catch (err) { pushAlert(err.message); }
          finally {
            save.disabled = false;
            save.textContent = '儲存專長';
          }
        };
        form.append(skill, save);
        skillGroup.append(st, form);
        sBody.append(skillGroup);
      }

      const quotaGroup = document.createElement('div');
      quotaGroup.className = 'setting-group';
      const qt = document.createElement('div');
      qt.className = 'setting-title';
      qt.textContent = '額度與出借權限';
      const qRow = document.createElement('div');
      qRow.className = 'actions-row';
      for (const [labelText, q] of [['可用', 'available'], ['耗盡', 'exhausted'], ['未知', 'unknown']]) {
        const qb = document.createElement('button');
        qb.type = 'button';
        qb.className = w.providerQuota.status === q ? 'primary sm' : 'sm';
        qb.textContent = '額度：' + labelText;
        qb.addEventListener('click', async () => {
          qb.disabled = true;
          try {
            await api('/workers/' + encodeURIComponent(cfg.id) + '/quota', 'POST', { status: q, reason: 'operator-ui' });
            showToast(museName(cfg.id, w.label) + ' 額度設為' + labelText);
            await refresh();
          } catch (err) { pushAlert(err.message); }
          finally { qb.disabled = false; }
        });
        qRow.append(qb);
      }
      if (cfg.supportsNative) {
        const lendToggle = document.createElement('button');
        lendToggle.type = 'button';
        lendToggle.className = 'sm';
        lendToggle.textContent = w.lendable ? '出借：已開放申請' : '出借：已鎖定';
        lendToggle.addEventListener('click', async () => {
          lendToggle.disabled = true;
          try {
            await api('/workers/' + encodeURIComponent(cfg.id) + '/quota', 'POST', { lendable: !w.lendable });
            showToast(museName(cfg.id, w.label) + (w.lendable ? ' 已鎖定不出借' : ' 已開放雙向出借申請'));
            await refresh();
          } catch (err) { pushAlert(err.message); }
          finally { lendToggle.disabled = false; }
        });
        qRow.append(lendToggle);
      }
      quotaGroup.append(qt, qRow);
      if (cfg.supportsNative) {
        const lendHint = document.createElement('div');
        lendHint.className = 'row-meta';
        lendHint.textContent = '預設僅自己使用；開放出借申請後，還須雙方同意並通過隔離驗證才能接單。';
        quotaGroup.append(lendHint);
      }
      sBody.append(quotaGroup);

      if (cfg.supportsNative && (isReady || activeBinding)) {
        const connGroup = document.createElement('div');
        connGroup.className = 'setting-group';
        const ct = document.createElement('div');
        ct.className = 'setting-title';
        ct.textContent = '連線授權管理';
        const cRow = document.createElement('div');
        cRow.className = 'actions-row';
        if (isReady && pairBtn) cRow.append(pairBtn);
        if (activeBinding) {
          const revBtn = document.createElement('button');
          revBtn.type = 'button';
          revBtn.className = 'danger-ghost sm';
          revBtn.textContent = '中斷連接';
          revBtn.addEventListener('click', () => {
            state.confirmingRevokeId = activeBinding.bindingId;
            state.confirmingReconnectId = null;
            renderWorkers(state.summary);
          });
          cRow.append(revBtn);
        }
        connGroup.append(ct, cRow);
        sBody.append(connGroup);
      }

      settings.append(sBody);
      item.append(settings);

      if (activeBinding && state.confirmingReconnectId === cfg.id) {
        const pop = document.createElement('div');
        pop.className = 'confirm-inline';
        const msg = document.createElement('span');
        msg.textContent = '重新連接會讓 ' + museName(cfg.id, w.label) + ' 目前的授權失效，並產生新的配對指令。確定繼續？';
        const yes = document.createElement('button');
        yes.type = 'button';
        yes.className = 'primary sm';
        yes.textContent = '確認重新連接';
        yes.addEventListener('click', async () => {
          yes.disabled = true;
          yes.textContent = '產生指令中…';
          try {
            state.confirmingReconnectId = null;
            await startPairing(cfg.id, w.label, cfg.doorbell);
          } finally {
            yes.disabled = false;
            yes.textContent = '確認重新連接';
          }
        });
        const no = document.createElement('button');
        no.type = 'button';
        no.className = 'sm';
        no.textContent = '取消';
        no.addEventListener('click', () => {
          state.confirmingReconnectId = null;
          renderWorkers(state.summary);
        });
        pop.append(msg, yes, no);
        item.append(pop);
      }

      if (activeBinding && state.confirmingRevokeId === activeBinding.bindingId) {
        const pop = document.createElement('div');
        pop.className = 'confirm-inline';
        const msg = document.createElement('span');
        msg.textContent = '確定撤銷 ' + museName(cfg.id, w.label) + ' gen ' + activeBinding.generation + '？撤銷後立刻封鎖憑證並送出 410 自動停鉤。';
        const yes = document.createElement('button');
        yes.type = 'button';
        yes.className = 'danger sm';
        yes.textContent = '確認撤銷授權';
        yes.addEventListener('click', async () => {
          yes.disabled = true;
          yes.textContent = '撤銷中…';
          try {
            await api('/native/bindings/' + encodeURIComponent(activeBinding.bindingId) + '/revoke', 'POST', { reason: 'operator-ui-revoke' });
            state.confirmingRevokeId = null;
            showToast('已撤銷 ' + museName(cfg.id, w.label) + ' 原生連線');
            await refresh();
          } catch (err) {
            pushAlert(err.message);
            yes.disabled = false;
            yes.textContent = '確認撤銷授權';
          }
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
      p.textContent = '尚未建立任何主機端例行排程。在上方新增一個，例如每天早上 08:30 請 助理整理摘要。';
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
          const slot = 'omnimuse-run:' + r.routineId;
          let requestId = crypto.randomUUID();
          try {
            requestId = sessionStorage.getItem(slot) || requestId;
            sessionStorage.setItem(slot, requestId);
          } catch {}
          const res = await api('/routines/' + encodeURIComponent(r.routineId) + '/run', 'POST', {requestId});
          if (!res.ok) throw new Error('結果未知，請先核對上次任務');
          try { sessionStorage.removeItem(slot); } catch {}
          if (res.triggered) {
            showToast(res.deduplicated ? '已找回上次任務，沒有重複觸發' : '已觸發例行任務 ' + (res.task?.taskId || ''));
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
      toggleBtn.disabled = !!r.transferLocked;
      runBtn.disabled = !!r.transferLocked || (!!r.transferId && !r.enabled);
      toggleBtn.textContent = r.transferLocked ? '換機已鎖定' : r.enabled ? '暫停排程' : '恢復啟用';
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
      scheduleTools(item,r,row);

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

  async function startPairing(workerId, workerLabel, doorbellEmail, specialty, previousPairing) {
    try {
      const res = await api(workerId ? '/native/pair' : '/native/add', 'POST', { workerId, workerLabel, doorbellEmail, specialty, previousPairing });
      if (!workerId) {
        $('add-muse').hidden = true;
        $('add-muse').reset();
      }
      state.activePair = {
        workerId: res.binding.workerId,
        doorbellEmail,
        workerLabel,
        bindingId: res.binding.bindingId,
        generation: res.binding.generation,
        setupInstruction: res.setupInstruction,
        expiresAt: res.expiresAt,
      };
      rememberPair(res.binding.bindingId);
      const copyBtn = $('copy-pair-btn');
      copyBtn.className = 'primary full';
      copyBtn.textContent = '一鍵複製配對指令';
      renderPairingWizard(state.summary?.nativeBindings || []);
      updateCountdown();
      clearInterval(state.pairPollTimer);
      clearInterval(state.countdownTimer);
      state.pairPollTimer = setInterval(() => refresh(), 3000);
      state.countdownTimer = setInterval(updateCountdown, 1000);
      go('pair-wizard');
      showToast('請將指令貼給 ' + workerLabel);
      await refresh();
    } catch (err) {
      pushAlert('產生配對指令失敗：' + err.message);
    }
  }

  function renderMembers() {
    const md = state.membersData;
    if (!md) return;

    // 1. Invite box & existing invites
    const invBox = $('latest-invite-box');
    if (state.latestInvite) {
      invBox.classList.remove('hidden');
      $('latest-invite-url').value = state.latestInvite.inviteUrl;
      $('latest-invite-meta').textContent = '對象備註：' + state.latestInvite.label + ' · 有效至 ' + state.latestInvite.expiresAt.slice(0, 16).replace('T', ' ') + ' UTC（一次性使用）';
    } else {
      invBox.classList.add('hidden');
    }

    const invList = $('invites-list');
    invList.textContent = '';
    const openInvites = (md.invites || []).filter(i => i.usable);
    if (!openInvites.length) {
      const e = document.createElement('div');
      e.className = 'row-meta';
      e.textContent = '目前沒有尚未領取的邀請碼。';
      invList.append(e);
    } else {
      for (const inv of openInvites) {
        const row = document.createElement('div');
        row.className = 'row-item';
        const top = document.createElement('div');
        top.className = 'row-top';
        const t = document.createElement('div');
        t.className = 'row-title';
        t.textContent = inv.label + (inv.kind === 'relogin' ? '（重登碼）' : '（新成員邀請）');
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'danger-ghost sm'; btn.textContent = '作廢邀請碼';
        btn.addEventListener('click', async () => {
          try {
            await api('/members/invites/' + encodeURIComponent(inv.inviteId) + '/revoke', 'POST', {});
            showToast('已作廢邀請碼');
            await refresh();
          } catch (err) { pushAlert(err.message); }
        });
        top.append(t, btn);
        const meta = document.createElement('div');
        meta.className = 'row-meta num';
        meta.textContent = inv.inviteId + ' · 到期：' + inv.expiresAt.slice(0, 16).replace('T', ' ') + ' UTC';
        row.append(top, meta);
        invList.append(row);
      }
    }

    // 2. Members list (privacy-preserving resource summary)
    const mList = $('members-list');
    mList.textContent = '';
    const friends = (md.members || []).filter(m => m.role === 'member');
    if (!friends.length) {
      const e = document.createElement('div');
      e.className = 'empty-state';
      const p = document.createElement('p');
      p.textContent = '尚未邀請任何朋友。在上方產生一次性邀請連結傳給朋友即可加入（無須安裝 Tailscale）。';
      e.append(p);
      mList.append(e);
    } else {
      for (const m of friends) {
        const row = document.createElement('article');
        row.className = 'row-item';
        const top = document.createElement('div');
        top.className = 'row-top';
        const title = document.createElement('div');
        title.className = 'row-title';
        title.textContent = m.displayName + '（' + m.memberId + '）';
        const pill = document.createElement('span');
        pill.className = m.status === 'active' ? 'pill ok' : (m.status === 'suspended' ? 'pill warn' : 'pill err');
        pill.textContent = m.status === 'active' ? '使用中' : (m.status === 'suspended' ? '已暫停' : '已撤銷');
        top.append(title, pill);

        const meta = document.createElement('div');
        meta.className = 'row-meta num';
        meta.textContent = '任務總計 ' + m.taskCount + '（進行中 ' + m.activeTaskCount + '）· 自建 Muse ' + m.workerCount + ' 台 · 本機 T3：' + (m.t3Allowed ? '特例開放' : '禁止');

        const acts = document.createElement('div');
        acts.className = 'actions-row';
        if (m.status === 'active') {
          const reloginBtn = document.createElement('button');
          reloginBtn.type = 'button'; reloginBtn.className = 'sm'; reloginBtn.textContent = '發一次性重登連結';
          reloginBtn.addEventListener('click', async () => {
            try {
              const res = await api('/members/invites', 'POST', { label: m.displayName + ' 重登', ttlHours: 24, reloginMemberId: m.memberId });
              state.latestInvite = { code: res.code, inviteUrl: res.inviteUrl, label: res.invite.label, expiresAt: res.invite.expiresAt };
              showToast('已產生重登連結，可直接一鍵複製');
              await refresh();
            } catch (err) { pushAlert(err.message); }
          });
          const suspBtn = document.createElement('button');
          suspBtn.type = 'button'; suspBtn.className = 'sm'; suspBtn.textContent = '暫停帳號';
          suspBtn.addEventListener('click', async () => {
            try {
              await api('/members/' + encodeURIComponent(m.memberId) + '/status', 'POST', { status: 'suspended', reason: 'owner-ui' });
              showToast('已暫停 ' + m.displayName);
              await refresh();
            } catch (err) { pushAlert(err.message); }
          });
          const revBtn = document.createElement('button');
          revBtn.type = 'button'; revBtn.className = 'danger-ghost sm'; revBtn.textContent = '撤銷成員';
          revBtn.addEventListener('click', () => { state.confirmingRevokeMemberId = m.memberId; renderMembers(); });
          acts.append(reloginBtn, suspBtn, revBtn);
        } else if (m.status === 'suspended') {
          const resBtn = document.createElement('button');
          resBtn.type = 'button'; resBtn.className = 'primary sm'; resBtn.textContent = '恢復使用';
          resBtn.addEventListener('click', async () => {
            try {
              await api('/members/' + encodeURIComponent(m.memberId) + '/status', 'POST', { status: 'active' });
              showToast('已恢復 ' + m.displayName);
              await refresh();
            } catch (err) { pushAlert(err.message); }
          });
          acts.append(resBtn);
        }
        row.append(top, meta);
        if (acts.children.length) row.append(acts);

        if (state.confirmingRevokeMemberId === m.memberId) {
          const pop = document.createElement('div');
          pop.className = 'confirm-inline';
          const txt = document.createElement('span');
          txt.textContent = '確定撤銷「' + m.displayName + '」？將立刻登出 Session、撤銷所有雙向借用並送出 410 拆鉤。';
          const yes = document.createElement('button');
          yes.type = 'button'; yes.className = 'danger sm'; yes.textContent = '確認撤銷成員';
          yes.addEventListener('click', async () => {
            try {
              await api('/members/' + encodeURIComponent(m.memberId) + '/status', 'POST', { status: 'revoked', reason: 'owner-ui-revoke' });
              state.confirmingRevokeMemberId = null;
              showToast('已撤銷成員並終止相關借用');
              await refresh();
            } catch (err) { pushAlert(err.message); }
          });
          const no = document.createElement('button');
          no.type = 'button'; no.className = 'sm'; no.textContent = '取消';
          no.addEventListener('click', () => { state.confirmingRevokeMemberId = null; renderMembers(); });
          pop.append(txt, yes, no);
          row.append(pop);
        }
        mList.append(row);
      }
    }

    // 3. Populate lend-to-friend segmented radio selectors (zero <select> for strict WebKit CSP)
    const wTrack = $('lend-worker-track');
    const bTrack = $('lend-borrower-track');
    const lendableOwn = Object.values(state.summary?.workers || {}).filter(w => (w.ownerMemberId || 'owner') === 'owner' && w.lendable && w.id !== 't3');
    const activeFriends = friends.filter(m => m.status === 'active');
    const prevW = $('owner-lend-form').querySelector('input[name="workerId"]:checked')?.value || null;
    const prevB = $('owner-lend-form').querySelector('input[name="borrowerMemberId"]:checked')?.value || null;
    wTrack.textContent = '';
    lendableOwn.forEach((w, idx) => {
      const lbl = document.createElement('label');
      lbl.className = 'seg-opt';
      const r = document.createElement('input');
      r.type = 'radio'; r.name = 'workerId'; r.value = w.id;
      if (prevW ? prevW === w.id : idx === 0) r.checked = true;
      const sp = document.createElement('span');
      sp.textContent = w.label + '（' + w.id + '）';
      lbl.append(r, sp);
      wTrack.append(lbl);
    });
    bTrack.textContent = '';
    activeFriends.forEach((f, idx) => {
      const lbl = document.createElement('label');
      lbl.className = 'seg-opt';
      const r = document.createElement('input');
      r.type = 'radio'; r.name = 'borrowerMemberId'; r.value = f.memberId;
      if (prevB ? prevB === f.memberId : idx === 0) r.checked = true;
      const sp = document.createElement('span');
      sp.textContent = f.displayName;
      lbl.append(r, sp);
      bTrack.append(lbl);
    });
    const canProposeLend = lendableOwn.length > 0 && activeFriends.length > 0;
    $('owner-lend-form').classList.toggle('hidden', !canProposeLend);
    $('owner-lend-hint').classList.toggle('hidden', canProposeLend);

    // 4. Mutual grants list
    const gList = $('owner-grants-list');
    gList.textContent = '';
    const grants = md.grants || [];
    if (!grants.length) {
      const e = document.createElement('div');
      e.className = 'row-meta';
      e.textContent = '尚無跨成員雙向借用紀錄。';
      gList.append(e);
    } else {
      for (const g of grants) {
        const row = document.createElement('div');
        row.className = 'row-item';
        const top = document.createElement('div');
        top.className = 'row-top';
        const t = document.createElement('div');
        t.className = 'row-title';
        t.textContent = g.workerLabel + '（' + g.lenderName + ' → ' + g.borrowerName + '）';
        const p = document.createElement('span');
        p.className = g.usable ? 'pill ok' : (g.status === 'revoked' ? 'pill err' : 'pill warn');
        p.textContent = g.status === 'active' ? (g.usable ? '雙向生效中' : g.effectiveActive ? '已同意，隔離或連線待驗' : '已到期') : (g.status === 'revoked' ? '已撤銷' : '等待對方確認');
        top.append(t, p);
        const meta = document.createElement('div');
        meta.className = 'row-meta num';
        meta.textContent = '每日上限 ' + g.dailyTaskCap + ' · 代理協作：' + (g.capabilities?.agent_to_agent ? '開' : '關') + ' · 到期：' + (g.expiresAt || '').slice(0, 10);
        const acts = document.createElement('div');
        acts.className = 'actions-row';
        if ((g.status === 'proposed_by_lender' && g.borrowerMemberId === 'owner') || (g.status === 'proposed_by_borrower' && g.lenderMemberId === 'owner')) {
          const ab = document.createElement('button');
          ab.type = 'button'; ab.className = 'primary sm'; ab.textContent = '同意雙向授權';
          ab.addEventListener('click', async () => {
            try {
              await api('/grants/' + encodeURIComponent(g.grantId) + '/approve', 'POST', {});
              showToast('已同意借用，接單前仍會核對隔離與連線');
              await refresh();
            } catch (err) { pushAlert(err.message); }
          });
          acts.append(ab);
        }
        if (g.status !== 'revoked') {
          const rb = document.createElement('button');
          rb.type = 'button'; rb.className = 'danger-ghost sm'; rb.textContent = '撤銷授權';
          rb.addEventListener('click', () => { state.confirmingRevokeGrantId = g.grantId; renderMembers(); });
          acts.append(rb);
        }
        row.append(top, meta);
        if (acts.children.length) row.append(acts);
        if (state.confirmingRevokeGrantId === g.grantId) {
          const pop = document.createElement('div');
          pop.className = 'confirm-inline';
          const txt = document.createElement('span');
          txt.textContent = '確定撤銷此借用？進行中的任務會立即收到停止訊號。';
          const yes = document.createElement('button');
          yes.type = 'button'; yes.className = 'danger sm'; yes.textContent = '確認撤銷借用';
          yes.addEventListener('click', async () => {
            try {
              await api('/grants/' + encodeURIComponent(g.grantId) + '/revoke', 'POST', { reason: 'owner-ui-revoke' });
              state.confirmingRevokeGrantId = null;
              showToast('已撤銷授權並停工相關任務');
              await refresh();
            } catch (err) { pushAlert(err.message); }
          });
          const no = document.createElement('button');
          no.type = 'button'; no.className = 'sm'; no.textContent = '取消';
          no.addEventListener('click', () => { state.confirmingRevokeGrantId = null; renderMembers(); });
          pop.append(txt, yes, no);
          row.append(pop);
        }
        gList.append(row);
      }
    }

    // 5. Break-glass inspections & hash-chained audit
    const iList = $('owner-inspections-list');
    iList.textContent = '';
    const insps = md.inspections || [];
    if (!insps.length) {
      const e = document.createElement('div');
      e.className = 'row-meta';
      e.textContent = '尚無例外查閱紀錄（平時保持盲視隔離；若需排查朋友任務，請在「任務」頁點選「申請例外查閱」）。';
      iList.append(e);
    } else {
      for (const ins of insps) {
        const row = document.createElement('div');
        row.className = 'row-item';
        const top = document.createElement('div');
        top.className = 'row-top';
        const t = document.createElement('div');
        t.className = 'row-title';
        t.textContent = ins.targetMemberName + ' · 任務 ' + ins.scope.taskId + '（' + (ins.mode === 'emergency' ? '緊急單方' : '標準同意') + '）';
        const p = document.createElement('span');
        p.className = ins.effectiveActive ? 'pill warn' : (ins.status === 'pending_consent' ? 'pill accent' : 'pill');
        p.textContent = ins.effectiveActive ? '已解鎖（已讀 ' + ins.readCount + ' 次）' : ins.status;
        top.append(t, p);
        const meta = document.createElement('div');
        meta.className = 'row-meta';
        let expText = '';
        if (ins.expiresAt) {
          const remMin = Math.ceil((Date.parse(ins.expiresAt) - Date.now()) / 60000);
          expText = remMin > 0 ? (' · 剩餘約 ' + remMin + ' 分鐘') : ' · 已到期';
        }
        meta.textContent = '理由：' + ins.reason + expText;
        row.append(top, meta);
        if (ins.effectiveActive) {
          const acts = document.createElement('div');
          acts.className = 'actions-row';
          const readBtn = document.createElement('button');
          readBtn.type = 'button'; readBtn.className = 'primary sm'; readBtn.textContent = '讀取解鎖內容（記入稽核）';
          readBtn.addEventListener('click', async () => {
            try {
              const res = await api('/inspections/' + encodeURIComponent(ins.inspectionId) + '/read', 'POST', {});
              state.unlockedTaskPreview = { inspectionId: ins.inspectionId, task: res.task };
              showToast('已讀取並追加雜湊鏈稽核紀錄');
              await refresh();
            } catch (err) { pushAlert(err.message); }
          });
          const endBtn = document.createElement('button');
          endBtn.type = 'button'; endBtn.className = 'danger-ghost sm'; endBtn.textContent = '提前結束查閱';
          endBtn.addEventListener('click', async () => {
            try {
              await api('/inspections/' + encodeURIComponent(ins.inspectionId) + '/revoke', 'POST', {});
              state.unlockedTaskPreview = null;
              showToast('已提前關閉查閱並重新上鎖');
              await refresh();
            } catch (err) { pushAlert(err.message); }
          });
          acts.append(readBtn, endBtn);
          row.append(acts);
        }
        if (state.unlockedTaskPreview && state.unlockedTaskPreview.inspectionId === ins.inspectionId) {
          const prev = document.createElement('div');
          prev.className = 'deliverable';
          const tk = state.unlockedTaskPreview.task;
          prev.textContent = '【已解鎖原文】\\n標題：' + tk.title + '\\n指示：' + tk.prompt;
          row.append(prev);
        }
        iList.append(row);
      }
    }
    const chainEl = $('breakglass-chain-pill');
    chainEl.className = md.audit?.chainValid ? 'pill ok' : 'pill err';
    chainEl.textContent = md.audit?.chainValid ? ('雜湊鏈完整（' + (md.audit.totalEntries || 0) + ' 筆）') : '雜湊鏈檢核異常！';
  }

  const ready = b => b?.status === 'ready' && b.backgroundReplyVerified;
  const primaryId = () => state.summary?.primaryWorkerId || 'omi';
  const active = id => state.summary?.nativeBindings.find(b => b.workerId === id && b.status !== 'revoked');
  const displayName = id => museName(id, state.summary?.workers[id]?.label);
  const eligibleIds = () => (state.summary?.accessibleWorkerIds || []).filter(id => {
    const w = state.summary.workers[id];
    return w?.enabled && w.grantActive && !w.revoked && w.providerQuota.status !== 'exhausted' &&
      w.dailyUsed < w.selfBudget.dailyTaskCap && (id === 't3' || ready(active(id)));
  });
  const teamOnline = () => ready(active(primaryId())) && active(primaryId()).teamEnabled && active(primaryId()).teamConnected;
  const go = id => $(id).scrollIntoView({ block: 'start' });
  for (const button of document.querySelectorAll('[data-go]')) {
    button.addEventListener('click', () => switchTab(button.dataset.go));
  }
  for (const tab of ['dispatch', 'routines', 'members']) {
    const back = document.createElement('button');
    back.className = 'sm back-link';
    back.textContent = '‹ 更多功能';
    back.onclick = () => switchTab('more');
    $('panel-' + tab).prepend(back);
  }

  $('goal-private').onchange = () => renderGoal();
  function renderGoal() {
    const mode = state.mode || 'smart';
    const direct = mode.startsWith('to:');
    $('mode-name').textContent = direct ? '指定 ' + displayName(mode.slice(3)) : mode === 'project' ? '拆解與驗證' : displayName(primaryId()) + ' 智慧分工 · 換人';
    for (const btn of $('choices').children) btn.setAttribute('aria-pressed', String(btn.value === mode));
    renderPeople();
    const target = mode.slice(3);
    $('speak-title').textContent = direct ? '交給' + displayName(target) + '的任務'
      : mode === 'project' ? '想讓兩位助手核對什麼？' : '交辦新任務';
    $('goal').placeholder = mode === 'project' ? '比較兩份報價，分別核對第一年總費用。' : '例如，比較兩份報價，保留原幣並標出缺漏。';
    $('quick-submit').textContent = state.sending ? '送出中…' : '送出交辦 ↗';
    const connected = teamOnline();
    const ids = eligibleIds();
    const helpers = state.summary?.teamHelperIds || [];
    const needsHelp = mode === 'project' && helpers.length < 2;
    $('source-option').hidden = mode !== 'project';
    const pin = active(direct ? target : primaryId())?.bindingId;
    if (state.draftKey === undefined) {
      state.goalBinding = pin;
      state.draftKey = JSON.stringify([mode, pin]);
    }
    const changed = state.goalBinding !== pin;
    $('desk-quick').hidden=!direct || changed || !pin || active(target)?.ownerMemberId!=='owner';
    if (changed) clearWork();
    const oldDraft = [...draftsByTarget].reverse().find(([key, draft]) =>
      key !== state.draftKey && JSON.parse(key)[0] === mode && draft.text.trim());
    $('prior-draft').hidden = !oldDraft;
    $('prior-draft').querySelector('p').textContent = oldDraft?.[1].text || '';
    const noShareConflict = $('goal-private').checked && (mode === 'project' ||
      (direct && state.summary.workers[target]?.ownerMemberId !== 'owner'));
    const recipient = active(direct ? target : primaryId());
    const silent = direct && ready(recipient) && (!recipient.recentContact || recipient.waitingForPoll);
    const allowed = !silent && !noShareConflict && !changed && (direct ? ids.includes(target) : connected && ids.includes(primaryId()) && !needsHelp);
    const linked = ready(active(primaryId()));
    const lead = displayName(primaryId());
    $('primary-status').textContent = connected ? '分工已啟用' : lead + (linked ? ' 已連接' : ' 尚未連接');
    $('path-link').textContent = '連接 ' + lead;
    $('direct-omi').textContent = '只交給 ' + lead;
    $('use-team').textContent = '改由 ' + lead + ' 帶隊';
    $('copy-goal').textContent = '複製給 ' + lead;
    $('path-link').classList.toggle('met', !!linked);
    $('path-team').classList.toggle('met', !!connected);
    $('path-helpers').classList.toggle('met', !!helpers.length);
    $('path-helpers').textContent = helpers.length + ' 位助手可接單';
    const quiet = (state.summary?.nativeBindings || []).filter(b => b.ownerMemberId === 'owner' &&
      ready(b) && b.workerId !== primaryId() && b.recentContact === false);
    const stalled = (state.summary?.nativeBindings || []).filter(b => b.ownerMemberId === 'owner' &&
      ready(b) && b.workerId !== primaryId() && b.recentContact && b.waitingForPoll);
    $('quiet-workers').hidden = !quiet.length && !stalled.length;
    const names = group => group.map(b => displayName(b.workerId)).join('、');
    $('quiet-workers').textContent = [
      quiet.length && names(quiet) + ' 已連接，但近 5 分鐘沒有訊號或查收。',
      stalled.length && names(stalled) + ' 有連線訊號，但已等 5 分鐘仍未查收。',
      '暫不自動分派。可請助手檢查待辦，不必重送。',
    ].filter(Boolean).join(' ');
    $('setup-link').hidden = !!connected || (linked && direct);
    $('setup-link').textContent = linked ? '設定 ' + lead + ' 分工' : '連接 ' + lead;
    $('direct-omi').hidden = !!connected || !ids.includes(primaryId()) || mode === 'to:' + primaryId();
    $('use-team').hidden = !connected || (!direct && !needsHelp);
    $('copy-goal').hidden = silent || changed || $('goal-private').checked || !teamOnline() || (direct && !ids.includes(target));
    $('quick-submit').disabled = !allowed || state.summary?.paused?.active || !!state.sending;
    const selected = recipient;
    $('path-link').closest('.team-path').classList.toggle('connected-team', !!connected);
    if (changed || silent) {
      $('team-intro-text').textContent = changed ? '連線已變更，重選後才能交辦。' : '指定對象未回應，可等待或重選。';
    }
    $('home-title').textContent = changed || silent ? ($('goal').value ? '已保留草稿，等待你確認' : '請確認助理連線')
      : state.summary.attention.questions.length ? '有工作等你決定' : '今天想完成什麼？';
    $('goal-help').textContent = silent && !changed ? '指定的 Muse 沒有回應。請等待恢復或重選，不會自動改派。' : noShareConflict ? '不分享時請改選一位自有助理或使用智慧分工，由主助理獨立處理。' : changed ? '助理連線已變更，請重新選擇。舊草稿不會帶給新帳號。' : allowed && (selected?.recentContact === false || selected?.waitingForPoll)
      ? displayName(selected.workerId) + ' 最近沒有回應。交辦後會先排隊，等它醒來查收。'
      : direct
      ? (allowed ? '只交給 ' + displayName(target) + '，不附加主機記憶，不會自動改派。' : '這位 Muse 目前無法接單，請重新選擇。')
      : !connected ? (linked ? '主助理可以直接接單。想讓它拆解工作、核對需求，請先設定分工。' : '先連接主助理，或從選單指定已連接的 Muse。')
      : !ids.includes(primaryId()) ? '主助理目前無法接單，請到「我的 Muse」檢查額度或改成指定其他人。'
      : needsHelp ? '需要兩位可接單的助手。可先選「主助理智慧分工」，或到「我的 Muse」新增助手。'
      : mode === 'project' ? '兩位助手會分別查同一個關鍵事實。若缺少原文，主助理會等你補上再結案。'
      : !helpers.length ? '目前由主助理自己處理。送出後到「任務」查看進度。'
      : '送出後可在「任務」查看接單、追問和成果。';
  }

  function renderPeople() {
    const box = $('people');
    const ids = Object.values(state.summary.workers)
      .filter(w => w.ownerMemberId === 'owner' && w.channel !== 't3' && (w.id === primaryId() || active(w.id)))
      .map(w => w.id).sort((a,b) => Number(b === primaryId()) - Number(a === primaryId()));
    const helpers = state.summary.teamHelperIds || [];
    const connected = ids.filter(id => ready(active(id))).length;
    $('panel-inbox').classList.toggle('solo', connected === 1 && !teamOnline());
    $('team-count').textContent = connected + ' 位已連接　/　';
    $('team-intro-text').textContent = teamOnline() && !helpers.length ? '目前由主助理接單。要加入助手，請在「我的 Muse」展開助手設定並允許自動分工。' : teamOnline()
      ? '說出目標，或選一位助手。進度和成果都在「任務」。'
      : ready(active(primaryId())) ? '說出想完成的事，需要你決定時會在這裡追問。'
      : '先連接你的主 Muse，再加入其他帳號。已經有助手也能直接點名。';
    const canPick = eligibleIds();
    const buttons = ids.map(id => {
      const b = active(id);
      const label = !ready(b) ? (b ? '等候連接' : '尚未連接') :
        !b.recentContact || b.waitingForPoll ? '等待查收' : id === primaryId() ? '主 Muse' : helpers.includes(id) ? '可以接任務' : '可指定';
      const btn = person(id, displayName(id), label, () => {
        state.person = state.person === id ? null : id;
        renderPeople();
        if (state.person) {
          $('profile-name').focus({ preventScroll: true });
          $('profile').scrollIntoView({ block: 'nearest' });
        }
        else box.querySelector('[data-person="' + id + '"]')?.focus();
      });
      btn.dataset.person = id;
      btn.setAttribute('aria-expanded', String(state.person === id));
      btn.setAttribute('aria-controls', 'profile');
      btn.setAttribute('aria-pressed', String(state.mode === 'to:' + id));
      if (state.person === id) {
        const w = state.summary.workers[id];
        $('profile-name').textContent = displayName(id) + ' · ' + label;
        $('profile-name').tabIndex = -1;
        $('profile-info').textContent = [w.specialty, '今日已派 ' + w.dailyUsed + ' / ' + w.selfBudget.dailyTaskCap + ' 件',
          '處理中 ' + w.activeAttempts + ' 件', b?.lastPollAt && '上次查收 ' + relTime(b.lastPollAt),
          canPick.includes(id) && (!b.recentContact || b.waitingForPoll) && '等待恢復後才能送出。'].filter(Boolean).join('　');
        $('pick-person').hidden = !canPick.includes(id);
        $('pick-person').onclick = () => { state.person = null; composeFor('to:' + id); };
        $('view-person').onclick = () => { switchTab('workers'); focusWorker(id); };
      }
      return btn;
    });
    if (!ids.includes(state.person)) state.person = null;
    $('profile').hidden = !state.person;
    const manage = document.createElement('button');
    manage.type = 'button';
    manage.className = 'manage sm';
    manage.textContent = '管理帳號';
    manage.onclick = () => switchTab('workers');
    box.replaceChildren(...buttons, manage);
  }
  $('close-person').onclick = () => {
    const id = state.person;
    state.person = null;
    renderPeople();
    $('people').querySelector('[data-person="' + id + '"]')?.focus();
  };

  function renderWorkspace() {
    const b = active(primaryId());
    const linked = teamOnline();
    $('chat-example').hidden = !linked;
    $('chat-start').textContent = state.summary.teamHelperIds?.length ? '分工已啟用。直接在主助理私人對話說出目標即可，例如'
      : '目前只有主助理能處理。先新增助手並等背景測試通過，就能這樣交辦。';
    $('start-team').hidden = !linked;
    $('team-help').textContent = linked
      ? (state.summary.teamHelperIds?.length ? '可接單的助手有 ' + state.summary.teamHelperIds.map(displayName).join('、') + '。可直接回首頁交辦，也能在主助理私人對話說出目標。'
        : '協作已連接，目前由主助理自己處理。可在下方連接既有助手或新增 Muse。')
      : !ready(b) ? '連接你的主助理，完成背景測試，再啟用分工。'
      : b.teamEnabled ? '把協作指令貼到主助理私人對話。收到主助理回報可用名單後，這裡會自動更新。'
      : '允許主助理把工作交給你自己的 Muse，查看交件並要求補做。啟用後只需貼一次指令。';
    $('disable-team').hidden = !b?.teamEnabled;
    if (!ready(b) || !b.teamEnabled || $('setup-text').dataset.binding !== b.bindingId) {
      $('setup-text').hidden = true;
      $('team-instruction').value = '';
    }
    $('enable-team').textContent = !ready(b) ? (b ? '繼續連接 主助理' : '連接 主助理')
      : !b.teamEnabled ? '啟用智慧分工' : $('setup-text').hidden ? '顯示協作指令' : '收起協作指令';
    $('enable-team').className = linked ? 'sm' : 'primary sm';
    const ids = eligibleIds();
    if (!state.mode && !linked && ready(b) && !$('goal').value) selectMode('to:' + primaryId());
    const options = linked ? [['smart', displayName(primaryId()) + ' 智慧分工'], ['project', '拆解與驗證']] : [];
    for (const id of ids) {
      if (id !== 't3' && state.summary.workers[id].ownerMemberId === 'owner') options.push(['to:' + id, '指定 ' + displayName(id)]);
    }
    $('choices').replaceChildren(...options.map(([value, label]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.value = value;
      btn.textContent = label;
      btn.onclick = () => {
        selectMode(value);
        $('mode').open = false;
        renderGoal();
        $('mode-name').focus();
      };
      return btn;
    }));
    renderGoal();
    for (const name of ['target', 'requestedTarget']) {
      const auto = document.querySelector('input[name="' + name + '"][value="auto"]');
      const group = auto.closest('.seg-track');
      const previous = group.querySelector(':checked');
      const selected = previous?.value;
      group.replaceChildren(auto.parentElement);
      for (const id of ids) {
        const label = document.createElement('label');
        label.className = 'seg-opt';
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = name;
        radio.value = id;
        radio.dataset.binding = active(id)?.bindingId || '';
        radio.checked = id === selected && previous.dataset.binding === radio.dataset.binding;
        const span = document.createElement('span');
        span.textContent = displayName(id);
        label.append(radio, span);
        group.append(label);
      }
      if (selected !== 'auto' && !group.querySelector('input:checked:not([value="auto"])')) {
        auto.checked = false;
        auto.required = true;
      }
    }
    const list = $('recent-tasks');
    list.replaceChildren();
    const mine = state.tasks.filter(t => ownRoot(t) && t.status !== 'cancelled');
    const finished = t => t.status === 'waiting_input' ? -1 : Number(t.status === 'done');
    mine.sort((a, b) => finished(a) - finished(b) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    $('recent-section').hidden = !mine.length;
    for (const t of mine.slice(0, 5)) {
      const btn = document.createElement('button');
      btn.className = 'progress-link';
      const title = document.createElement('span');
      title.textContent = t.title;
      const pill = document.createElement('span');
      pill.className = pillClass(t.status);
      const attempt = t.attempts.find(a => a.attemptId === t.currentAttemptId);
      pill.textContent = t.status === 'queued' ? '等 ' + displayName(attempt?.worker) + ' 接單' : progressLabel(t, attempt);
      btn.append(title, pill);
      btn.onclick = () => {
        document.querySelector('#panel-tasks [data-filter="all"]')?.click();
        switchTab('tasks');
        focusTask(t.taskId);
      };
      list.append(btn);
    }
  }

  function teamAction(task, name, label, payload, message) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'sm';
    button.textContent = label;
    button.onclick = async () => {
      button.disabled = true;
      try {
        const data=payload();
        if (!data) return;
        await api('/tasks/' + task.taskId + '/' + name, 'POST', { attemptId: task.currentAttemptId, ...data });
        await refresh();
        showToast(message);
      } catch (err) { pushAlert(err.message); }
      finally { button.disabled = false; }
    };
    return button;
  }

  function teamPanel(parent, label) {
    const panel = document.createElement('details');
    panel.className = 'team-note';
    const summary = document.createElement('summary');
    summary.textContent = label;
    panel.append(summary);
    parent.append(panel);
    return panel;
  }

  function showLearning(item, task, cur) {
    const view = task.team?.learning;
    if (!view || task.redacted || (!view.eligible && !view.versions.length)) return;
    const active = view.versions.find(v => v.active);
    const title = view.eligible && !view.versions.some(v => v.attemptId === task.currentAttemptId) ? '下次也這樣做' : active ? displayName(primaryId()) + ' 已記住 · 第 ' + active.version + ' 版' : '查看修正紀錄';
    const panel = teamPanel(item, title + ' · ' + view.title);
    if (view.eligible) {
      const form = document.createElement('div');
      form.className = 'revise-box';
      const help = document.createElement('span');
      help.className = 'hint';
      help.textContent = '只保留下面這句，供你的主助理處理同類任務時參考 30 天。儲存前請移除個資與本次限定的內容。';
      const text = document.createElement('textarea');
      text.maxLength = 200;
      text.setAttribute('aria-label', '下次沿用的做法');
      text.value = cur.revisionFeedback.length <= 200 ? cur.revisionFeedback.replace(/\\s+/g, ' ') : '';
      text.placeholder = '用一句話寫下你想保留的做法';
      const field = document.createElement('div');
      field.className = 'seg-track';
      field.setAttribute('role', 'radiogroup');
      field.setAttribute('aria-label', '偏好欄位');
      for (const [value, label] of [['default', '一般做法'], ['格式', '格式'], ['語氣', '語氣']]) {
        if (view.versions.some(v => !v.action && v.attemptId === task.currentAttemptId && (v.field || 'default') === value)) continue;
        const option = document.createElement('label');
        option.className = 'seg-opt';
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = 'lesson-' + task.taskId;
        radio.value = value;
        radio.checked = !field.childElementCount;
        const name = document.createElement('span');
        name.textContent = label;
        option.append(radio, name);
        field.append(option);
      }
      form.append(help, field, text, teamAction(task, 'lesson', '讓 ' + displayName(primaryId()) + ' 記住 30 天',
        () => ({ action: 'approve', field: field.querySelector(':checked').value, text: text.value, latest: view.latest }), '已保留這項做法，可隨時撤回'));
      if (field.childElementCount) panel.append(form);
    }
    for (const field of new Set(view.versions.map(v => v.field || 'default'))) {
      const controls = document.createElement('div');
      controls.className = 'revise-box';
      const inherited = view.inherited?.[field] || '無預設做法';
      controls.textContent = (field === 'default' ? '一般做法' : field) + ' · 恢復後將套用「' + inherited + '」';
      for (const [action, label] of [['disable', '不再套用'], ['reset', '恢復預設']]) {
        controls.append(teamAction(task, 'lesson', label,
          () => ({ action, field, latest: view.latest }), action === 'disable' ? '已停用這項偏好' : '恢復為「' + inherited + '」'));
      }
      panel.append(controls);
    }
    for (const version of view.versions) {
      const row = document.createElement('div');
      row.className = 'revise-box';
      if (version.action) {
        row.textContent = '第 ' + version.version + ' 版 · ' + (version.field === 'default' ? '一般做法' : version.field) +
          (version.action === 'disable' ? '已停用' : '已恢復預設');
        panel.append(row);
        continue;
      }
      if (version.forgottenAt) {
        row.textContent='第 '+version.version+' 版 · 已忘記本機偏好，歷史修正仍保留';
        panel.append(row);
        continue;
      }
      row.append(teamAction(task,'lesson','忘記這版偏好',()=>confirm('移除這版偏好文字？其他有效版本仍可套用，原交件、歷史修正、原生記憶和備份不變。')
        ? {action:'forget',attemptId:version.attemptId,version:version.version,confirm:true} : null,'已忘記這版偏好'));
      const expired = version.expiresAt <= Date.now();
      const status = version.revokedAt ? '已撤回' : expired ? '已到期' : version.active
        ? '使用至 ' + new Date(version.expiresAt).toLocaleDateString('zh-TW') : '未套用';
      row.prepend('第 ' + version.version + ' 版 · ' + status + '　' + version.text);
      if (!version.revokedAt && !expired) row.append(teamAction(task, 'lesson', version.active ? '撤回並回到上一個有效版本' : '撤回這一版',
        () => ({ action: 'revoke', attemptId: version.attemptId, version: version.version }), '已撤回，若有上一個有效版本會自動沿用'));
      panel.append(row);
    }
  }

  function showTeamSteps(item, task, cur) {
    if (task.redacted) return;
    if (task.pendingQuestion) {
      const answer = document.createElement('button');
      answer.type = 'button';
      answer.className = 'question-cta';
      answer.textContent = '等你回覆 · ' + task.pendingQuestion.question;
      answer.onclick = () => {
        switchTab('inbox');
        const reply = $('reply-' + task.taskId);
        if (reply) {
          reply.resumeReply();
          reply.focus();
          reply.scrollIntoView({ block: 'center' });
        }
        else go('attention-list');
      };
      item.append(answer);
    }
    if (task.status === 'queued' && cur?.stopState === 'none' && active(cur.worker) && !task.grantId) {
      const note = document.createElement('div');
      const mins = Math.max(0, Math.floor((Date.now() - Date.parse(cur.createdAt)) / 60000));
      const quiet = !active(cur.worker).recentContact;
      note.className = 'queue-note' + (quiet || mins >= 5 ? ' delayed' : '');
      note.textContent = displayName(cur.worker) + ' 還沒接單，已等 ' + (mins ? mins + ' 分鐘。' : '不到 1 分鐘。') +
        (quiet ? '最近沒有收到訊號。可在這位 Muse 的私人對話請它檢查待辦，不必重送。'
          : mins >= 5 ? '有連線訊號，但還沒領取工作。可請它檢查待辦，不必重送。' : '接單後會顯示執行中。');
      item.append(note);
    }
    if (!task.team) return;
    const track = document.createElement('div');
    track.className = 'step-track hint';
    const steps = task.team.steps;
    const check = task.team.comparison;
    if (check) {
      const section = document.createElement('div');
      const flag = document.createElement('span');
      const basis = { reference: '你補的原文', page: '核准網頁', goal: '交辦原文' };
      const labels = { pending: '等待核對', conflict: '核對結果不一致', match: '核對值符合' + basis[check.basis],
        unknown: '仍有資料待查', unverified: '答案一致，還缺原件', contradicted: '和原件對不上',
        'same-worker': '需要不同助手複核', incomplete: '缺少可核對的引文' };
      flag.className = 'pill ' + (check.status === 'match' ? 'ok' : ['conflict', 'contradicted'].includes(check.status) ? 'err' : 'warn');
      flag.textContent = labels[check.status] || '尚未核實';
      const issue = document.createElement('div');
      issue.textContent = check.question + ' · ' + check.values.map(v => v || '待交件').join(' ／ ') +
        (check.distinctWorkers ? '' : '（由同一位 Muse 核對）');
      section.append(flag, issue);
      if (check.reason || check.gap) {
        const detail = document.createElement('p');
        detail.textContent = check.reason || check.gap;
        section.append(detail);
      }
      if (check.evidence?.some(Boolean) || task.team.reference) {
        const sources = teamPanel(section, '查看核對依據');
        for (const e of check.evidence || []) {
          if (!e) continue;
          const quote = document.createElement('blockquote');
          quote.textContent = e.source + '　「' + e.quote + '」';
          sources.append(quote);
        }
        if (task.team.reference) sources.append('你提供的原文　' + task.team.reference);
        const limit = document.createElement('p');
        limit.textContent = '程式只比對關鍵值與引文。日期、方案和適用對象仍需判讀。';
        sources.append(limit);
      }
      if (['in_progress', 'blocked'].includes(task.status) && !task.pendingQuestion &&
          ['unverified', 'contradicted', 'unknown'].includes(check.status)) {
        const panel = teamPanel(section, '補一行核對原文');
        const box = document.createElement('div');
        box.className = 'revise-box';
        const text = document.createElement('textarea');
        text.setAttribute('aria-label', '核對原件');
        text.maxLength = 500;
        text.value = task.team.reference || '';
        text.placeholder = '貼上含答案的原句，請勿包含個資';
        box.append('僅供系統比對，不會把這段文字傳給助手。', text,
          teamAction(task, 'reference', task.status === 'blocked' ? '補上並請主助理重查' : '補上原文',
            () => ({ reference: text.value }), '已更新核對依據'));
        panel.append(box);
      }
      track.append(section);
    }
    if (!steps?.length) track.append(steps ? '主助理自己處理' : '等待 ' + displayName(primaryId()) + ' 安排分工');
    for (const requirement of task.team.requirements || []) {
      const row = document.createElement('div');
      row.textContent = (requirement.met == null ? '待核對 · ' : requirement.met ? '✓ 文字符合 · ' : '請確認 · ') + requirement.text;
      track.append(row);
    }
    for (const step of steps || []) {
      const child = state.tasks.find(t => t.taskId === step.taskId);
      const line = document.createElement('div');
      line.textContent = displayName(step.workerId) + ' · ' + statusLabel(child?.status || 'unknown') + ' — ' + step.criterion;
      track.append(line);
      if (step.reason) {
        const why = document.createElement('div');
        why.className = 'row-meta';
        why.textContent = step.reason;
        line.append(why);
      }
      const evidence = cur?.review?.find(e => e.attemptId === child?.currentAttemptId);
      if (evidence) {
        const quote = document.createElement('blockquote');
        quote.textContent = '「' + evidence.quote + '」';
        track.append(quote);
      }
    }
    if (task.team.learning) track.prepend('做法 · ' + task.team.learning.title);
    item.append(track);
  }

  function showAdd() {
    if (firstConnection()) return openPrimary();
    switchTab('workers');
    $('add-muse').hidden = false;
    $('new-name').focus();
    go('add-muse');
  }
  $('home-add').onclick = $('new-muse').onclick = showAdd;
  $('cancel-add').onclick = () => { $('add-muse').hidden = true; $('new-muse').focus(); };
  $('add-muse').onsubmit = async ev => {
    ev.preventDefault();
    const btn = $('create-muse');
    btn.disabled = true;
    btn.textContent = '產生指令中…';
    try {
      await startPairing(null, $('new-name').value.trim(), $('new-email').value.trim(), $('new-skill').value.trim());
    } finally {
      btn.disabled = false;
      btn.textContent = '取得連接指令';
    }
  };
  $('setup-link').onclick = () => { switchTab('workers'); go('team-setup'); };
  async function setTeam(enabled) {
    const b = active(primaryId());
    if (!ready(b)) {
      if (b && state.activePair?.bindingId === b.bindingId) return go('pair-wizard');
      return $('pair-' + primaryId()).click();
    }
    try {
      const display = enabled && b.teamEnabled;
      if (display && !$('setup-text').hidden) {
        $('setup-text').hidden = true;
        $('team-instruction').value = '';
        $('enable-team').textContent = '顯示協作指令';
        return;
      }
      const result = display ? await api('/native/team') : await api('/native/team', 'POST', { bindingId: b.bindingId, enabled });
      if (display && result.bindingId !== b.bindingId) return refresh();
      $('team-instruction').value = result.instruction || '';
      $('setup-text').dataset.binding = b.bindingId;
      $('setup-text').hidden = !enabled;
      await refresh();
      go('team-setup');
    } catch (err) { pushAlert(err.message); }
  }
  $('enable-team').onclick = () => setTeam(true);
  $('disable-team').onclick = () => {
    state.confirmingDisableTeam = true;
    $('disable-team-confirm').hidden = false;
  };
  $('confirm-disable-team').onclick = async () => {
    const btn = $('confirm-disable-team');
    btn.disabled = true;
    try {
      state.confirmingDisableTeam = false;
      $('disable-team-confirm').hidden = true;
      await setTeam(false);
      showToast('已停用主助理帶隊分工');
    } finally { btn.disabled = false; }
  };
  $('cancel-disable-team').onclick = () => {
    state.confirmingDisableTeam = false;
    $('disable-team-confirm').hidden = true;
  };
  $('copy-team').onclick = async () => {
    const btn = $('copy-team');
    if (await copyText($('team-instruction').value)) {
      btn.className = 'copied full';
      btn.textContent = '已複製協作指令';
      showToast('已複製，請貼給 主助理');
      setTimeout(() => {
        btn.className = 'primary full';
        btn.textContent = '複製指令，貼給 主助理';
      }, 2200);
    } else {
      $('team-instruction').select();
      showToast('請複製選取的指令');
    }
  };
  function selectMode(mode, example = '') {
    const pin = active(mode.startsWith('to:') ? mode.slice(3) : primaryId())?.bindingId;
    switchDraft(mode, pin, example);
    state.mode = mode;
    state.goalBinding = pin;
  }
  function composeFor(mode, example = '') {
    switchTab('inbox');
    selectMode(mode, example);
    renderGoal();
    $('goal').focus();
    $('goal').scrollIntoView({ block: 'center' });
  }
  $('direct-omi').onclick = () => composeFor('to:' + primaryId());
  $('use-team').onclick = $('start-team').onclick = () => composeFor('smart');
  $('pair-team').onclick = () => {
    $('close-pair-btn').click();
    if (teamOnline()) composeFor('smart');
    else go('team-setup');
  };
  $('try-muse').onclick = () => {
    const id = state.activePair.workerId;
    $('close-pair-btn').click();
    composeFor('to:' + id, '簡短自我介紹，告訴我最適合交給你的三種工作。');
  };
  document.addEventListener('click', e => { if (!$('mode').contains(e.target)) $('mode').open = false; });
  $('mode').addEventListener('keydown', e => {
    if (e.key === 'Escape') { $('mode').open = false; $('mode-name').focus(); }
  });
  $('sample').onclick = () => {
    if ($('goal').value.trim() && !confirm('換成範例會取代目前的草稿，確定更換？')) return;
    $('goal').value = state.mode !== 'project' ? '幫我比較甲每月 USD 50 和乙每年 JPY 72000 的費用，保留原幣，列出缺漏。' : '幫我比較兩個報價。甲每月 500 元，乙每年 5,200 元但有 900 元設定費。請分別算第一年和兩年總價，找出哪種情況會改變推薦。';
    $('goal').focus();
  };
  $('copy-goal').onclick = async () => {
    const text = $('goal').value.trim();
    if (!text) { $('goal').focus(); showToast('先寫下目標，或試填例子'); return; }
    const request = (state.mode === 'to:' + primaryId() ? '請你親自處理這件事，不用分派。' : state.mode?.startsWith('to:') ? '請只交給「' + displayName(state.mode.slice(3)) + '」處理，無法接單時請告訴我，不要改派。' : state.mode === 'project' ? '請拆成多項工作交叉驗證，附上依據後給我結論。' : '請幫我安排這件事。') + text;
    if (await copyText(request)) showToast('已複製，貼到主助理私人對話即可');
    else { $('goal').select(); showToast('請複製選取的目標'); }
  };
  $('quick-form').onsubmit = async ev => {
    ev.preventDefault();
    const prompt = $('goal').value.trim();
    if (!prompt || $('quick-submit').disabled) return;
    const mode = state.mode || 'smart';
    const route = mode.startsWith('to:') ? { requestedTarget: mode.slice(3), kind: 'background', includeMemory: false } : { teamMode: mode };
    route.expectedBindingId = state.goalBinding;
    if (mode.startsWith('to:')) route.requireContact = true;
    route.allowSharing = !$('goal-private').checked;
    if (mode === 'project') route.reference = $('reference').value.trim();
    if (mode.startsWith('to:') && (workReceipt || $('desk-project').value || $('desk-once').value)) {
      if (!workReceipt || workReceipt.bindingId!==state.goalBinding || workReceipt.revision!==deskData().revision) return pushAlert('請先預覽這次套用的資料。');
      route.project=workReceipt.project;
      route.workspace=workReceipt;
      route.allowSharing=false;
    }
    const sentDraft = state.draftKey;
    state.sending = true;
    renderGoal();
    try {
      const res = await sendOwnerTask($('quick-form'), { ...route, title: prompt.slice(0, 80), prompt, live: true, requireReady: true });
      if (sentDraft === state.draftKey && $('goal').value.trim() === prompt) {
        $('goal').value = '';
        resetWork();
        $('reference').value = '';
        $('source-option').open = false;
        if (state.trial) selectMode(mode);
        else draftsByTarget.delete(sentDraft);
      } else if (draftsByTarget.get(sentDraft)?.text.trim() === prompt) {
        draftsByTarget.delete(sentDraft);
      }
      await refresh();
      document.querySelector('#panel-tasks [data-filter="all"]')?.click();
      switchTab('tasks');
      focusTask(res.task.taskId);
      showToast(res.deduplicated ? '已找回原任務，沒有重複送出' : '已排隊，等待 ' + displayName(res.attempt.worker) + ' 接單');
    } catch (err) { pushAlert(err.message); }
    finally { state.sending = false; renderGoal(); }
  };

  let refreshSerial = 0;
  async function refresh() {
    const serial = ++refreshSerial;
    try {
      const [summary, tasksData, routinesData, membersData, eventsData] = await Promise.all([
        api('/status'),
        api('/tasks'),
        api('/routines'),
        api('/members'),
        api('/events?limit=20'),
      ]);
      if (serial !== refreshSerial) return;
      state.summary = summary;
      state.tasks = tasksData.tasks || [];
      state.library = tasksData.library;
      state.routines = routinesData.routines || [];
      state.membersData = membersData;
      state.events = eventsData.events || [];
      restorePair();
      renderHeader(summary);
      renderInbox(summary);
      renderTasks();
      renderRoutines();
      renderMembers();
      renderWorkers(summary);
      renderWorkspace();
      renderConnection();
      renderEvents(state.events);
      renderDeliveries();
      renderLibrary();
      renderRooms();
      renderDesk();
    } catch (err) {
      pushAlert('無法載入台帳：' + err.message);
    }
  }

  // Wire buttons
  $('copy-pair-btn').addEventListener('click', async () => {
    if (!state.activePair?.setupInstruction) return;
    const ok = await copyText(state.activePair.setupInstruction);
    const btn = $('copy-pair-btn');
    if (ok) {
      btn.className = 'copied full';
      btn.textContent = '已複製配對指令到剪貼簿';
      showToast('已複製！直接貼到 Muse 對話即可');
      setTimeout(() => {
        if (state.activePair?.setupInstruction) {
          btn.className = 'primary full';
          btn.textContent = '再次複製配對指令';
        }
      }, 2500);
    } else {
      $('pair-textarea').select();
      pushAlert('系統不允許自動寫入剪貼簿，已為你全選下方文字框，長按複製即可。', true);
    }
  });

  $('close-pair-btn').addEventListener('click', () => {
    rememberPair(null);
    state.activePair = null;
    $('pair-textarea').value = '';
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
        if (!confirm('這會暫停所有人的新任務與接單，確定暫停？')) return;
        await api('/pause', 'POST', { reason: 'operator-emergency-pause' });
        showToast('已暫停全部派工');
      }
      await refresh();
    } catch (err) { pushAlert(err.message); }
  });

  $('sync-btn').addEventListener('click', async () => {
    const btn = $('sync-btn');
    btn.disabled = true;
    btn.textContent = '同步中…';
    try {
      const res = await api('/sync', 'POST', {});
      state.lastSyncedAt = new Date().toISOString();
      showToast('同步完成：檢查 ' + res.checked + ' 筆，更新 ' + res.updated + ' 筆');
      await refresh();
    } catch (err) {
      pushAlert('遠端同步失敗：' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '同步遠端';
    }
  });

  $('refresh-btn').addEventListener('click', () => refresh().then(() => showToast('已更新台帳')));

  // Task filter buttons
  for (const fbtn of document.querySelectorAll('#panel-tasks [data-filter]')) {
    fbtn.addEventListener('click', () => {
      state.taskFilter = fbtn.dataset.filter;
      renderTasks();
    });
  }

  // Dispatch form
  function selectedBinding(form, name) {
    const choice = form.querySelector('input[name="' + name + '"]:checked');
    if (!choice) throw new Error('請重新選擇可接單的 Muse');
    return choice.dataset.binding || undefined;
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
      expectedBindingId: selectedBinding(f, 'target'),
      allowSharing: !f.elements.noSharing.checked,
      priority: f.elements.priority.value,
      live: true, requireReady: true,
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
      const res = await sendOwnerTask($('task-form'), formPayload());
      $('task-form').reset();
      $('route-preview').classList.add('hidden');
      showToast(res.deduplicated ? '已找回原任務，沒有重複送出' : '已排隊，等待 ' + displayName(res.attempt.worker) + ' 接單');
      await refresh();
      document.querySelector('#panel-tasks [data-filter="all"]')?.click();
      switchTab('tasks');
      focusTask(res.task.taskId);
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
    const schedule = { type: stype, timeZone:f.elements.timeZone.value.trim() };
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
        expectedBindingId: selectedBinding(f, 'requestedTarget'),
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

  // Member invite & mutual lending forms
  $('invite-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = $('invite-form');
    const btn = $('invite-submit-btn');
    btn.disabled = true;
    try {
      const res = await api('/members/invites', 'POST', {
        label: f.elements.label.value.trim(),
        ttlHours: Number(f.elements.ttlHours.value || 72),
        allowCustomWorkers: f.elements.allowCustomWorkers.checked,
      });
      state.latestInvite = {
        code: res.code,
        inviteUrl: res.inviteUrl,
        label: res.invite.label,
        expiresAt: res.invite.expiresAt,
      };
      f.reset();
      showToast('已產生一次性邀請連結');
      await refresh();
    } catch (err) {
      pushAlert('產生邀請失敗：' + err.message);
    } finally { btn.disabled = false; }
  });

  $('copy-invite-btn').addEventListener('click', async () => {
    if (!state.latestInvite) return;
    const ok = await copyText(state.latestInvite.inviteUrl);
    if (ok) {
      $('copy-invite-btn').className = 'copied full';
      $('copy-invite-btn').textContent = '已複製專屬邀請連結';
      showToast('已複製連結，直接傳給朋友即可啟用');
    } else {
      pushAlert('請手動長按下方連結複製', true);
    }
  });

  $('owner-lend-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = $('owner-lend-form');
    const workerId = f.querySelector('input[name="workerId"]:checked')?.value || '';
    const borrowerMemberId = f.querySelector('input[name="borrowerMemberId"]:checked')?.value || '';
    if (!workerId || !borrowerMemberId) return pushAlert('請選擇出借工作者與對象');
    try {
      await api('/grants/propose', 'POST', {
        workerId,
        borrowerMemberId,
        dailyTaskCap: Number(f.elements.dailyTaskCap.value || 15),
        capabilities: { submit_task: true, ask_borrower: true, agent_to_agent: f.elements.a2a.checked },
        note: f.elements.note.value.trim(),
      });
      f.reset();
      showToast('已送出出借提案，待朋友同意及隔離驗證');
      await refresh();
    } catch (err) { pushAlert('送出提案失敗：' + err.message); }
  });

  // Remove legacy Paperclip PWA Service Worker on this origin so offline fallback never hijacks /operator/orchestrator
  if ('serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistrations === 'function') {
    navigator.serviceWorker.getRegistrations().then(regs => {
      for (const r of regs) r.unregister().catch(() => {});
    }).catch(() => {});
  }

  refresh();
  setInterval(() => {
    if (!document.hidden && [...$('attention-list').querySelectorAll('input[data-question][hidden]')]
        .some(input => deferredQuestions.get(input.dataset.question) <= Date.now())) return refresh();
    if (document.hidden || state.pairPollTimer || state.sending || (state.tab === 'inbox' && state.person) ||
        !['inbox', 'workers', 'tasks', 'results'].includes(state.tab) || state.confirmingRevokeId ||
        state.confirmingReconnectId || state.confirmingDisableTeam ||
        state.revisingTaskId || state.inspectingTaskId || document.querySelector('.panel:not([hidden]) details[open]') ||
        document.activeElement?.matches('input, textarea, select') ||
        !$('search-box').hidden || !$('notifications').hidden ||
        document.querySelector('#attention-list input:not(:placeholder-shown)')) return;
    refresh();
  }, 8000);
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
${portraits}
<header class="app-header">
  <div class="header-inner">
    <div class="brand">
      <div class="brand-mark" aria-hidden="true">${mark}</div>
      <div>
        <div class="brand-title">OmniMuse</div>
        <div class="brand-sub"><span id="status-dot" class="dot"></span><span id="header-status-text">連線中…</span></div>
      </div>
    </div>
    <div class="header-tools">
      <button type="button" class="sm" id="home-add" disabled>＋ 新增 Muse</button>
      <button id="refresh-btn" type="button" class="icon-btn sm" aria-label="重新整理" title="重新整理">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>
      </button>
      <button id="theme-btn" type="button" class="icon-btn sm" aria-label="切換深淺主題" title="切換主題">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
      </button>
    </div>
  </div>
  <nav class="desk-tabs" role="tablist" aria-label="控制台分頁">
    <button class="desk-tab" type="button" role="tab" data-tab="inbox" aria-selected="true">首頁 <span class="badge inbox-badge hidden">0</span></button>
    <button class="desk-tab" type="button" role="tab" data-tab="tasks" aria-selected="false">任務</button>
    <button class="desk-tab" type="button" role="tab" data-tab="results" aria-selected="false"><span>成果</span></button>
    <button class="desk-tab" type="button" role="tab" data-tab="workers" aria-selected="false">我的 Muse</button>
  </nav>
</header>

<main class="main">
  <div id="alerts" aria-live="polite"></div>
  ${libraryTools}

  <!-- TAB 1: INBOX -->
  <section id="panel-inbox" class="panel" role="tabpanel">
    <div id="paused-banner" class="banner warn hidden">
      <span id="paused-reason"></span>
      <div class="banner-actions">
        <button id="resume-banner-btn" type="button" class="primary sm">恢復派工</button>
      </div>
    </div>

    ${welcome}
    <button type="button" id="attention-jump" hidden></button>
    <div class="team-intro">
      <div class="coast">
        ${coast}
        <small><span id="team-count">我的 Muse</span><span id="primary-status"></span></small>
        <h1 id="home-title">今天想完成什麼？</h1>
        <p id="team-intro-text">說出目標，或選一位助手。進度和成果都在「任務」。</p>
      </div>
      <div class="people" id="people" aria-label="我的 Muse 帳號"></div>
      <div id="profile" class="queue-note" hidden>
        <strong id="profile-name"></strong>
        <p id="profile-info" class="hint"></p>
        <div class="actions-row">
          <button id="pick-person" class="primary sm" type="button">指定這位 Muse</button>
          <button id="view-person" type="button" class="sm">帳號設定</button>
          <button id="close-person" type="button" class="sm">收起</button>
        </div>
      </div>
    </div>
    <button type="button" id="desk-updates" hidden></button>
    <form class="goal-box" id="quick-form">
      <label class="speak-title" id="speak-title" for="goal">交辦新任務</label>
      <div class="composer">
        <textarea id="goal" rows="2" maxlength="4000" required placeholder="例如，整理這週還沒處理的事。"></textarea>
        <div class="compose-bar">
          <details id="mode">
            <summary id="mode-name" aria-describedby="goal-help">主助理智慧分工</summary>
            <div id="choices" role="group" aria-label="交給誰"></div>
          </details>
          <button class="primary" type="submit" id="quick-submit" disabled>送出交辦 ›</button>
        </div>
      </div>
      <label class="check-row"><input id="goal-private" type="checkbox"><span>不分享，僅限自有助理處理，禁止轉交</span></label>
      ${deskQuick}
      <details id="prior-draft" hidden><summary>查看換綁前的草稿</summary><p class="reading"></p></details>
      <p class="hint" id="goal-help" aria-live="polite"></p>
      <div class="team-path" aria-label="主助理分工準備狀態">
        <span id="path-link">連接 主助理</span><span id="path-team">啟用分工</span><span id="path-helpers">助手</span>
      </div>
      <div id="quiet-workers" class="queue-note delayed" hidden></div>
      <details class="team-note" id="source-option" hidden>
        <summary>提供核對原文（選填）</summary>
        <label class="hint" for="reference">貼上含關鍵事實的原句，僅供系統比對。兩位助手不會收到這段文字。</label>
        <textarea id="reference" maxlength="500" rows="2" placeholder="例如，基本版每人月費 520 元"></textarea>
      </details>
      <div class="actions-row">
        <button type="button" id="setup-link" class="primary sm">設定 主助理</button>
        <button type="button" id="direct-omi" class="sm" hidden>只交給 主助理</button>
        <button type="button" id="use-team" class="sm" hidden>改由主助理帶隊</button>
        <button type="button" id="sample" class="sm">填入範例</button>
        <button type="button" id="copy-goal" class="sm">複製給 主助理</button>
      </div>
      <details id="chat-example">
        <summary>想在主助理私人對話直接交辦？</summary>
        <p id="chat-start"></p>
        <p>「請另一位助手比較這兩份報價，你再核對設定費，告訴我第一年哪個便宜。缺資料先問我。」</p>
        <p>複製只會取得文字。無法確認原對話是否已建單時，請先查看「任務」，避免重複交辦。</p>
      </details>
    </form>
    <div class="stat-strip" aria-label="核心指標">
      <div class="stat-cell"><span class="stat-label">待你拍板</span><span id="kpi-attention" class="stat-val">0</span></div>
      <div class="stat-cell"><span class="stat-label">進行中任務</span><span id="kpi-active" class="stat-val">0</span></div>
      <div class="stat-cell"><span class="stat-label">已完成</span><span id="kpi-done" class="stat-val">0</span></div>
      <div class="stat-cell"><span class="stat-label">已連接</span><span id="kpi-native" class="stat-val">0 位</span></div>
    </div>

    <div class="section" id="decisions">
      <div class="sec-head">
        <h2 class="sec-title">需要你回覆</h2>
      </div>
      <div id="attention-list" class="row-list"></div>
    </div>
    <section class="section" id="returning" hidden>
      <h2 class="sec-title">接著讀</h2>
      <div id="resume-list" class="library-list"></div>
    </section>
    <section class="section" id="next-section" hidden>
      <div class="sec-head"><h2 class="sec-title">接下來</h2><button type="button" class="sm" data-go="routines">管理排程</button></div>
      <div id="upcoming" class="library-list"></div>
    </section>
    <div class="section" id="recent-section" hidden>
      <div class="sec-head"><h2 class="sec-title">接著做</h2><button type="button" class="sm" data-go="tasks">全部任務</button></div>
      <div id="recent-tasks"></div>
    </div>
  </section>
  <section id="panel-results" class="panel" role="tabpanel" hidden>
    <button type="button" id="knowledge-link" class="back-link">正式參考與影響範圍 ›</button>
    <div class="page-head"><div class="page-head-main">
      <h1 class="page-title">成果</h1>
      <p class="page-sub">按交件時間排列 · 只顯示你的任務</p>
    </div></div>
    <details id="result-filter"></details>
    <p id="no-filter-results" class="hint" hidden>沒有符合條件的交件，請改選所有版本。</p>
    <div id="deliveries" class="panel-list"></div>
  </section>
  <section id="panel-more" class="panel" role="tabpanel" hidden>
    <div class="section">
      <div class="sec-head"><h2 class="sec-title">更多功能</h2></div>
      <div class="sec-body">
        <div class="workspace-nav">
          <button type="button" data-go="dispatch" id="open-dispatch">進階交辦 <span>›</span></button>
          <button type="button" data-go="routines" id="open-routines">例行排程 <span>›</span></button>
          <button type="button" data-go="members" id="open-members">朋友與授權 <span>›</span></button>
        </div>
        <div class="row-top"><span>所有人的新任務</span>
          <button id="toggle-pause" type="button" class="danger-ghost sm">暫停派工</button>
        </div>
      </div>
    </div>
    <div class="section">
      <div class="sec-head">
        <h2 class="sec-title">最近稽核事件</h2>
      </div>
      <div class="sec-body">
        <div id="events-list"></div>
      </div>
    </div>
  </section>

  <!-- TAB 2: DISPATCH -->
  <section id="panel-dispatch" class="panel" role="tabpanel" hidden>
    <div class="section">
      <div class="sec-head">
        <h2 class="sec-title">進階交辦</h2>
        <span class="sec-sub">自訂路徑、優先順序與執行者</span>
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
          <label class="check-row"><input type="checkbox" name="noSharing"><span>不分享，僅限自有助理處理，禁止轉交</span></label>
          <p class="hint">送出後會立即排隊。若選本機 T3，請先填專案路徑。</p>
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
    <button type="button" id="plans-link" class="back-link">長期計畫與里程碑 ›</button>
    ${roomPanel}
    <div class="page-head">
      <div class="page-head-main">
        <h1 class="page-title">任務與進度</h1>
        <p id="tasks-page-sub" class="page-sub">進度、核對依據與交件成果都會留在這裡</p>
      </div>
      <div class="filter-tools">
        <span id="sync-meta" class="sync-meta"></span>
        <button id="sync-btn" type="button" class="sm" title="同步遠端進度">同步遠端</button>
      </div>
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
      <div id="tasks" class="row-list"></div>
    </div>
  </section>

  <!-- TAB 4: ROUTINES -->
  <section id="panel-routines" class="panel" role="tabpanel" hidden>
    <div class="section">
      <div class="sec-head">
        <h2 class="sec-title">新增主機端例行排程</h2>
        <span class="sec-sub">本機來源 · 尊重暫停鍵 · 自動防重疊</span>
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
          <label class="field">排程時區
            <input type="text" name="timeZone" value="Asia/Taipei" list="zones" required maxlength="64">
            <datalist id="zones"><option>Asia/Taipei</option><option>Asia/Tokyo</option><option>America/New_York</option><option>Europe/London</option><option>UTC</option></datalist>
          </label>
          <div id="routine-time-wrap">
            <label class="field">觸發時間（24 小時制 HH:MM，依排程時區）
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

  <!-- TAB 5: MEMBERS, MUTUAL LENDING & BREAK-GLASS AUDIT -->
  <section id="panel-members" class="panel" role="tabpanel" hidden>
    <div class="section">
      <div class="sec-head">
        <h2 class="sec-title">私人朋友邀請制</h2>
        <span class="sec-sub">一次性連結 · 免裝 Tailscale · 獨立隔離空間</span>
      </div>
      <div class="sec-body">
        <form id="invite-form" class="form-stack">
          <div class="field-grid">
            <label class="field">對象備註
              <input type="text" name="label" placeholder="例如：小明" required maxlength="80">
            </label>
            <label class="field">有效時數（1 ～ 168 小時）
              <input type="number" name="ttlHours" value="72" min="1" max="168">
            </label>
          </div>
          <label class="check-row">
            <input type="checkbox" name="allowCustomWorkers" checked>
            <span>允許朋友掛載自己的 Muse 工作者（最多 3 台；永不開放本機 T3）</span>
          </label>
          <div class="actions-row">
            <button id="invite-submit-btn" type="submit" class="primary">產生一次性邀請連結</button>
          </div>
        </form>
        <div id="latest-invite-box" class="invite-result hidden">
          <strong>專屬邀請連結已就緒（僅此顯示一次）</strong>
          <div id="latest-invite-meta" class="row-meta"></div>
          <input id="latest-invite-url" type="text" readonly aria-label="一次性邀請連結">
          <button id="copy-invite-btn" type="button" class="primary full">一鍵複製專屬邀請連結</button>
        </div>
      </div>
      <div id="invites-list" class="row-list"></div>
    </div>

    <div class="section">
      <div class="sec-head">
        <h2 class="sec-title">受邀朋友與盲視資源用量</h2>
        <span class="sec-sub">平時僅見任務數與狀態 · 絕不讀取他人內文</span>
      </div>
      <div id="members-list" class="row-list"></div>
    </div>

    <div class="section">
      <div class="sec-head">
        <h2 class="sec-title">跨成員雙向借用授權</h2>
        <span class="sec-sub">雙方同意後仍須驗證雙向隔離與連線</span>
      </div>
      <div class="sec-body">
        <div id="owner-lend-hint" class="row-meta">尚無活躍朋友或開放出借的工作者。請先邀請朋友，或在「連線」頁開啟非主力工作者出借。</div>
        <form id="owner-lend-form" class="form-stack hidden">
          <fieldset class="seg">
            <legend>出借工作者</legend>
            <div id="lend-worker-track" class="seg-track"></div>
          </fieldset>
          <fieldset class="seg">
            <legend>出借對象</legend>
            <div id="lend-borrower-track" class="seg-track"></div>
          </fieldset>
          <div class="field-grid">
            <label class="field">每日任務上限<input type="number" name="dailyTaskCap" value="15" min="1" max="200"></label>
            <label class="field">備註（選填）<input type="text" name="note" placeholder="例如：提供背景查證使用" maxlength="160"></label>
          </div>
          <label class="check-row"><input type="checkbox" name="a2a"><span>允許代理間協作（讓對方 Muse 呼叫此工作者，最大深度 2）</span></label>
          <button type="submit" class="primary">發起雙向出借提案</button>
        </form>
      </div>
      <div id="owner-grants-list" class="row-list"></div>
    </div>

    <div class="section">
      <div class="sec-head">
        <h2 class="sec-title">可稽核例外查閱（Break-Glass）</h2>
        <span id="breakglass-chain-pill" class="pill ok">雜湊鏈完整</span>
      </div>
      <div id="owner-inspections-list" class="row-list"></div>
    </div>
  </section>

  <!-- TAB 6: WORKERS & NATIVE PAIRING -->
  ${deskPanel}
  <section id="panel-workers" class="panel" role="tabpanel" hidden>
    <div class="page-head">
      <div class="page-head-main">
        <h1 class="page-title">我的 Muse</h1>
        <p id="workers-page-sub" class="page-sub">管理連接狀態、專長、額度與出借權限</p>
      </div>
      <button type="button" id="new-muse" disabled class="primary sm">＋ 新增 Muse</button>
    </div>

    <button type="button" id="desk-link" class="back-link">工作資料、隱私與備份 ›</button>
    <button type="button" class="back-link" data-go="more" id="more-tools">進階交辦、例行排程與朋友授權 ›</button>
    <div id="connection-facts" class="section sec-body" hidden></div>
    <form id="add-muse" class="section sec-body" hidden>
      <div class="row-top">
        <h2 class="sec-title">新增 Muse 帳號</h2>
        <button type="button" id="cancel-add" class="sm">取消</button>
      </div>
      <p class="hint">連接另一個你已經在用的帳號。主助理會繼續當主 Muse，其他帳號不受影響。</p>
      <div class="field-grid">
        <label class="field">怎麼稱呼這位 Muse？
          <input type="text" id="new-name" maxlength="40" required placeholder="例如，小禾">
        </label>
        <label class="field">擅長什麼？（選填，給主助理分工參考）
          <input type="text" id="new-skill" maxlength="80" placeholder="例如，查價格、核對資料來源">
        </label>
      </div>
      <label class="field">喚醒信箱（選填）
        <input id="new-email" type="email" placeholder="這個帳號的 @muse.ai 信箱">
      </label>
      <p class="hint">下一步會產生專屬連接指令，貼到該帳號的私人對話即可。預設只供你使用。</p>
      <div class="actions-row"><button class="primary" type="submit" id="create-muse">取得連接指令</button></div>
    </form>

    <div id="pair-wizard" class="section pair-box hidden">
      <div class="row-top">
        <strong id="pair-title">配對引導</strong>
        <span id="pair-countdown" class="pill accent num">票券有效 10:00</span>
      </div>
      <div class="pair-steps-trail">
        <div id="step-1" class="step-chip active">1. 貼給 Muse</div>
        <div id="step-2" class="step-chip">2. 點 Connect</div>
        <div id="step-3" class="step-chip">3. 背景就緒</div>
      </div>
      <p id="pair-help" class="hint">把指令貼到新帳號的私人對話，點 Connect 授權。等待背景測試完成後，回來試派第一件事。</p>
      <button id="renew-pair" type="button" class="primary full" hidden>重新產生一次性指令</button>
      <button id="first-task" type="button" class="primary full" hidden>直接交辦新任務</button>
      <button id="copy-pair-btn" type="button" class="primary full">複製連接指令</button>
      <p id="pair-next" class="hint" hidden></p>
      <div class="actions-row">
        <button id="try-muse" type="button" class="primary full" hidden>試派第一件事</button>
        <button id="pair-team" type="button" class="full" hidden>交給主助理帶隊</button>
      </div>
      <textarea id="pair-textarea" class="copy-area" readonly aria-label="原生配對指令"></textarea>
      <div class="actions-row">
        <button id="close-pair-btn" type="button" class="sm">收起配對面板</button>
      </div>
    </div>

    <div class="workers-layout">
      <div class="section">
        <div class="sec-head">
          <h2 class="sec-title">已登記的 Muse</h2>
          <span class="sec-sub">狀態與主頁即時同步</span>
        </div>
        <div id="workers-list" class="row-list"></div>
      </div>

      <aside class="workers-side">
        <div id="team-setup" class="team-card">
          <div class="team-card-head">
            <h2 class="sec-title">讓主助理在對話裡帶隊</h2>
            <span id="team-status-pill" class="pill">未啟用</span>
          </div>
          <p class="hint" id="team-help"></p>
          <div class="actions-row">
            <button id="start-team" type="button" class="primary sm" hidden>回首頁交辦</button>
            <button id="enable-team" type="button" class="primary sm">啟用智慧分工</button>
            <button id="disable-team" type="button" class="sm" hidden>停用分工</button>
          </div>
          <div id="disable-team-confirm" class="confirm-inline" hidden>
            <span>停用後，進行中的分工將無法彙整。確定停用？</span>
            <button id="confirm-disable-team" type="button" class="danger sm">確認停用分工</button>
            <button id="cancel-disable-team" type="button" class="sm">取消</button>
          </div>
          <div id="setup-text" hidden>
            <textarea class="copy-area" id="team-instruction" aria-label="主助理協作指令" readonly></textarea>
            <button id="copy-team" type="button" class="primary full">複製指令，貼給 主助理</button>
          </div>
        </div>
      </aside>
    </div>
  </section>
</main>

<nav class="mob-nav" role="tablist" aria-label="行動導覽">
  <button class="mob-tab" type="button" role="tab" data-tab="inbox" aria-selected="true">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10 12 3l9 7v11h-6v-7H9v7H3Z"/></svg>
    <span>首頁</span>
    <span class="badge inbox-badge hidden">0</span>
  </button>
  <button class="mob-tab" type="button" role="tab" data-tab="tasks" aria-selected="false">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
    <span>任務</span>
  </button>
  <button class="mob-tab" type="button" role="tab" data-tab="results" aria-selected="false">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 6h7l2 2h9v12H3zM3 11h18"/></svg>
    <span>成果</span></button>
  <button class="mob-tab" type="button" role="tab" data-tab="workers" aria-selected="false">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
    <span>我的 Muse</span>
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
