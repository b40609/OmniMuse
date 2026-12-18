// Owner workspace visual system aligned with approved prototype/index.html:2098-2127
// Dark locked:  #050608, backdrop:none, shellOp:0, leafOp:0, blur:0, borderOp:0, specOp:11, shadowOp:0, radius:8, accent:#d4b272
// Light locked: #fffffa, backdrop:none, shellOp:0, leafOp:0, blur:0, borderOp:0, specOp:0, shadowOp:12, radius:8, accent:#d4b272

export const UI_CSS = `
:root {
  color-scheme: dark;
  --font-ui: "IBM Plex Sans", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif;
  --font-code: "JetBrains Mono", "SF Mono", "SFMono-Regular", ui-monospace, Menlo, Consolas, monospace;
  --safe-top: env(safe-area-inset-top, 0px);
  --safe-bottom: env(safe-area-inset-bottom, 0px);

  /* Locked Dark Theme (Swiss Noir #050608 + Champagne Gold #d4b272) */
  --paper: #050608;
  --ink: #f6f7fa;
  --ink-2: #a0a7b6;
  --ink-3: #757d8e;
  --glass-shell: rgba(255, 255, 255, 0);
  --glass-leaf: rgba(255, 255, 255, 0);
  --glass-leaf-hover: rgba(255, 255, 255, 0.055);
  --glass-track: rgba(255, 255, 255, 0.045);
  --glass-pill-on: rgba(255, 255, 255, 0.12);
  --glass-btn-bg: rgba(255, 255, 255, 0.058);
  --glass-btn-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14), inset 0 -1px 0 rgba(0, 0, 0, 0.35);
  --glass-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.11), inset 1px 0 0 rgba(255, 255, 255, 0.05);
  --input-bg: rgba(255, 255, 255, 0.035);
  --surface-raised: rgba(255, 255, 255, 0.085);
  --sidebar: #090b10;
  --wash: rgba(255, 255, 255, 0.065);
  --wash-gold: rgba(212, 178, 114, 0.13);
  --wash-warm: rgba(223, 148, 82, 0.13);
  --wash-danger: rgba(240, 90, 103, 0.14);
  --wash-ok: rgba(36, 201, 139, 0.13);
  --sea: #d4b272;
  --sea-bright: #ebd29d;
  --sea-solid: #d4b272;
  --sea-solid-fg: #090806;
  --sea-hover: #e7cb92;
  --amber: #df9452;
  --ok: #24c98b;
  --danger: #f05a67;
  --info: #6ea8e5;
  --hair: rgba(255, 255, 255, 0.10);
  --hair-strong: rgba(255, 255, 255, 0.22);
  --r-lg: 8px;
  --r-md: 6px;
  --r-sm: 5px;
}

:root[data-theme="light"] {
  color-scheme: light;
  /* Locked Light Theme (#fffffa + Champagne Gold #d4b272 + soft 12% shadow) */
  --paper: #fffffa;
  --ink: #111318;
  --ink-2: #4b5363;
  --ink-3: #687182;
  --glass-shell: rgba(255, 255, 255, 0);
  --glass-leaf: rgba(255, 255, 255, 0);
  --glass-leaf-hover: rgba(17, 19, 24, 0.035);
  --glass-track: rgba(17, 19, 24, 0.045);
  --glass-pill-on: #ffffff;
  --glass-btn-bg: rgba(255, 255, 255, 0.85);
  --glass-btn-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
  --glass-shadow: 0 12px 32px rgba(15, 23, 42, 0.12);
  --input-bg: #f8f7f2;
  --surface-raised: #f4f2ea;
  --sidebar: #faf9f3;
  --wash: rgba(17, 19, 24, 0.05);
  --wash-gold: rgba(212, 178, 114, 0.16);
  --wash-warm: rgba(181, 95, 25, 0.11);
  --wash-danger: rgba(201, 42, 58, 0.10);
  --wash-ok: rgba(15, 138, 95, 0.11);
  --sea: #8a6726;
  --sea-bright: #6e511b;
  --sea-solid: #12141a;
  --sea-solid-fg: #ebd29d;
  --sea-hover: #242834;
  --amber: #b55f19;
  --ok: #0f8a5f;
  --danger: #c92a3a;
  --info: #2b6cb0;
  --hair: rgba(15, 23, 42, 0.10);
  --hair-strong: rgba(15, 23, 42, 0.20);
  --r-lg: 8px;
  --r-md: 6px;
  --r-sm: 5px;
}

* { box-sizing: border-box; }

html {
  -webkit-text-size-adjust: 100%;
  text-underline-offset: 3px;
  background-color: var(--paper);
  min-height: 100dvh;
}

body {
  margin: 0;
  min-height: 100dvh;
  font-family: var(--font-ui);
  font-size: 14.5px;
  line-height: 1.55;
  color: var(--ink);
  background-color: var(--paper);
  overscroll-behavior: contain;
  touch-action: pan-y;
  -webkit-overflow-scrolling: touch;
  -webkit-font-smoothing: antialiased;
  caret-color: #d4b272;
}

/* Mobile WebKit bottom-line: inputs >= 16px outside @layer */
input, textarea, select {
  font-family: inherit;
  font-size: 16px !important;
  line-height: 1.5;
  color: inherit;
}

button {
  font-family: inherit;
  font-size: 14px;
  line-height: 1.4;
  color: inherit;
  cursor: pointer;
  touch-action: manipulation;
}

code {
  font-family: var(--font-code);
  font-size: 12.5px;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--wash);
}

::selection {
  background: rgba(212, 178, 114, 0.25);
  color: var(--ink);
}

:focus-visible {
  outline: 2px solid #d4b272 !important;
  outline-offset: 2px !important;
}

[hidden] { display: none !important; }

#omnimuse-root {
  max-width: 1240px;
  margin: 0 auto;
  min-height: 100dvh;
  padding: 0 14px;
  background-color: var(--paper);
  color: var(--ink);
}

/* Three-column centered shell matching prototype/index.html */
.app-shell {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  grid-template-rows: auto auto auto 1fr;
  align-items: center;
  min-height: 100dvh;
  background: var(--glass-shell);
}

.topbar { display: contents; }

.topbar-left {
  grid-column: 1;
  grid-row: 1;
  justify-self: start;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 0;
  min-width: 0;
}

.brand-mini {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  font-size: 15.5px;
  letter-spacing: -0.02em;
  color: var(--ink);
  flex: none;
}

.brand-inline-svg { width: 22px; height: 22px; flex: none; display: block; }

.app-nav {
  grid-column: 2;
  grid-row: 1;
  justify-self: center;
  margin: 10px 0;
  padding: 3px;
  border-radius: 999px;
  background: var(--glass-track);
  border: 1px solid var(--hair);
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.nav-item {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 14px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: var(--ink-2);
  font-size: 13.5px;
  font-weight: 600;
  white-space: nowrap;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.nav-item:hover { background: var(--glass-leaf-hover); color: var(--ink); }

.nav-item[aria-current="page"] {
  background: var(--glass-pill-on);
  border-color: rgba(212, 178, 114, 0.42);
  color: var(--ink);
  font-weight: 650;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12);
}

.nav-item[aria-current="page"] svg { color: var(--sea); }
.nav-item svg { width: 16px; height: 16px; flex: none; }

.nav-pill {
  padding: 0 6px;
  border-radius: 999px;
  font-size: 11px;
  font-family: var(--font-code);
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  background: var(--wash-warm);
  color: var(--amber);
}

.topbar-right {
  grid-column: 3;
  grid-row: 1;
  justify-self: end;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 14px 0;
}

.search-panel { grid-column: 1 / -1; grid-row: 2; }
.toast-slot { grid-column: 1 / -1; grid-row: 3; }
.stage-body {
  grid-column: 1 / -1;
  grid-row: 4;
  align-self: stretch;
  padding: 14px 0 36px;
  min-width: 0;
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  min-width: 40px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--hair);
  background: var(--glass-btn-bg);
  box-shadow: var(--glass-btn-shadow);
  color: var(--ink);
  font-size: 13px;
  font-weight: 600;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.icon-btn:hover:not(:disabled) {
  border-color: rgba(212, 178, 114, 0.48);
  background: var(--surface-raised);
}

.icon-btn[aria-expanded="true"],
.icon-btn[aria-pressed="true"] {
  border-color: rgba(212, 178, 114, 0.52);
  background: var(--wash-gold);
}

.icon-btn svg { width: 16px; height: 16px; flex: none; }

.assistant-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 3px 12px 3px 4px;
  border-radius: 999px;
  border: 1px solid var(--hair);
  background: var(--glass-btn-bg);
  box-shadow: var(--glass-btn-shadow);
  font-weight: 600;
  font-size: 13px;
  white-space: nowrap;
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.assistant-chip:hover {
  border-color: rgba(212, 178, 114, 0.45);
  background: var(--surface-raised);
}

.avatar-svg { width: 30px; height: 30px; border-radius: 7px; flex: none; display: block; }
.avatar-lg { width: 42px; height: 42px; border-radius: 8px; }

/* Typography */
h1, h2, h3, p { margin: 0; }
h1 { font-size: clamp(21px, 2.5vw, 25px); line-height: 1.35; letter-spacing: -0.02em; text-wrap: balance; }
h2 { font-size: 17.5px; line-height: 1.4; letter-spacing: -0.015em; margin: 24px 0 10px; }
h2:first-child { margin-top: 0; }
h3 { font-size: 15px; line-height: 1.45; font-weight: 700; }
.muted { color: var(--ink-2); font-size: 13px; }
.tabular { font-variant-numeric: tabular-nums; }
.reading { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.72; }

/* Semantic alerts & toast */
.alert-banner {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding: 12px 14px;
  border-radius: var(--r-md);
  border: 1px solid rgba(223, 148, 82, 0.36);
  background: var(--wash-warm);
  color: var(--ink);
  margin-bottom: 12px;
}

.alert-banner.danger { border-color: rgba(240, 90, 103, 0.40); background: var(--wash-danger); }
.alert-banner.ok { border-color: rgba(212, 178, 114, 0.38); background: var(--wash-gold); }
.alert-body { flex: 1; min-width: 180px; }
.alert-body strong { display: block; font-size: 14px; }
.alert-body p { margin: 3px 0 0; font-size: 13px; color: var(--ink-2); }

.toast-live {
  margin: 6px 0 0;
  padding: 9px 14px;
  border-radius: var(--r-sm);
  background: var(--ink);
  color: var(--paper);
  font-size: 13px;
  font-weight: 600;
  width: fit-content;
  max-width: 100%;
}

.topbar-left.on-home .assistant-chip { display: none; }
.topbar-left.on-home .brand-mini span { display: inline; }
@media (max-width: 350px) {
  .topbar-left.on-home .brand-mini span { display: none; }
}
.welcome .avatar-lg { outline: 1px solid var(--hair); }
.decision-spotlight .decision-facts { line-height: 1.5; }
.decision-spotlight .btn-secondary[aria-pressed="true"] { color: var(--sea-bright); border-color: var(--sea); }
.composer-box .verb-pills { flex: 1; }
.composer-box .pill-btn { flex: 1; }
.composer-box .picker-menu { max-width: calc(100vw - 46px); }
.composer-box .picker-summary { overflow-wrap: anywhere; }
@media (max-width: 767px) {
  .composer-box .verb-pills { flex-basis: 100%; }
  .composer-box .picker-wrap { width: 100%; }
  .composer-box .picker-details { min-width: 0; }
  .composer-box .picker-menu { left: auto; right: 0; }
}
/* Multi-verb Natural Composer */
.composer-box {
  margin-top: 14px;
  padding: 16px 18px;
  border-radius: var(--r-lg);
  background: var(--glass-leaf);
  border: 1px solid var(--hair);
  box-shadow: var(--glass-shadow);
}

.verb-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}

.verb-pills {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: var(--glass-track);
  border: 1px solid var(--hair);
}

.pill-btn {
  min-height: 44px;
  min-width: 44px;
  padding: 0 13px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ink-2);
  font-size: 13px;
  font-weight: 600;
  transition: background 0.15s ease, color 0.15s ease;
}

.pill-btn:hover { color: var(--ink); }
.pill-btn[aria-pressed="true"] {
  background: var(--glass-pill-on);
  color: var(--ink);
  border-color: rgba(212, 178, 114, 0.36);
}

/* Custom CSP-safe picker (replaces native <select>) */
.picker-wrap { position: relative; display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.picker-details { position: relative; }
.picker-summary {
  list-style: none;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 44px;
  padding: 0 13px;
  border-radius: var(--r-sm);
  border: 1px solid var(--hair-strong);
  background: var(--glass-btn-bg);
  color: var(--ink);
  font-weight: 600;
  font-size: 13.5px;
  cursor: pointer;
  user-select: none;
}
.picker-summary::-webkit-details-marker { display: none; }
.picker-menu {
  margin-top: 6px;
  padding: 6px;
  border-radius: var(--r-md);
  border: 1px solid var(--hair-strong);
  background: var(--sidebar);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.38);
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: min(320px, 88vw);
  z-index: 20;
}
:root[data-theme="light"] .picker-menu { box-shadow: 0 12px 32px rgba(15, 23, 42, 0.14); }
.picker-opt {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: 100%;
  min-height: 44px;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: var(--r-sm);
  background: transparent;
  text-align: left;
}
.picker-opt:hover { background: var(--wash); }
.picker-opt[aria-pressed="true"] { background: var(--wash-gold); border-color: rgba(212, 178, 114, 0.45); }
.picker-opt strong { font-size: 13.5px; }
.picker-opt small { font-size: 12px; color: var(--ink-2); }

.composer-textarea, .text-input {
  width: 100%;
  padding: 10px 12px;
  border-radius: var(--r-sm);
  border: 1px solid var(--hair-strong);
  background: var(--input-bg);
  color: var(--ink);
  display: block;
}
.composer-textarea { min-height: 80px; resize: vertical; }
.text-input { min-height: 44px; }

.chip-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
}

.insert-chip {
  min-height: 44px;
  padding: 0 11px;
  border-radius: var(--r-sm);
  border: 1px dashed var(--hair-strong);
  background: transparent;
  color: var(--ink-2);
  font-size: 13px;
  font-weight: 600;
}
.insert-chip:hover { border-color: var(--sea); color: var(--sea); }

.composer-foot {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--hair);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

/* Unified Buttons (>= 44px touch targets) */
.btn-primary, .btn-secondary, .btn-ghost, .btn-danger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  min-width: 44px;
  padding: 0 16px;
  border-radius: var(--r-sm);
  font-weight: 650;
  font-size: 14px;
  border: 1px solid transparent;
  transition: background 0.15s ease, opacity 0.15s ease, border-color 0.15s ease;
}

.btn-primary {
  background: var(--sea-solid);
  color: var(--sea-solid-fg);
  border-color: rgba(255, 244, 214, 0.32);
}
.btn-primary:hover:not(:disabled) { background: var(--sea-hover); }

.btn-secondary {
  background: var(--glass-btn-bg);
  color: var(--ink);
  border-color: var(--hair-strong);
  box-shadow: var(--glass-btn-shadow);
}
.btn-secondary:hover:not(:disabled) {
  border-color: rgba(212, 178, 114, 0.52);
  color: var(--sea-bright);
  background: var(--surface-raised);
}

.btn-ghost { background: transparent; color: var(--sea); padding: 0 10px; }
.btn-ghost:hover:not(:disabled) { background: var(--wash); }

.btn-danger {
  background: var(--wash-danger);
  color: var(--danger);
  border-color: rgba(240, 90, 103, 0.38);
}

button:disabled { opacity: 0.45; cursor: not-allowed; }

/* Asymmetric Desktop Columns */
.home-columns {
  display: grid;
  grid-template-columns: minmax(0, 1.42fr) minmax(0, 1fr);
  gap: 26px;
  margin-top: 22px;
  align-items: start;
}

.split-columns {
  display: grid;
  grid-template-columns: minmax(260px, 0.92fr) minmax(0, 1.48fr);
  gap: 22px;
  align-items: start;
}

/* Decision Spotlight */
.decision-spotlight {
  padding: 18px 20px;
  border-radius: var(--r-lg);
  background: var(--glass-leaf);
  border: 1px solid rgba(223, 148, 82, 0.38);
  box-shadow: var(--glass-shadow);
  margin-bottom: 16px;
}

.decision-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.status-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 5px;
  font-size: 11.5px;
  font-weight: 650;
  background: var(--wash-gold);
  color: var(--sea);
  border: 1px solid rgba(212, 178, 114, 0.28);
}
.status-tag.warm { background: var(--wash-warm); color: var(--amber); border-color: rgba(223, 148, 82, 0.30); }
.status-tag.danger { background: var(--wash-danger); color: var(--danger); border-color: rgba(240, 90, 103, 0.30); }
.status-tag.ok { background: var(--wash-ok); color: var(--ok); border-color: rgba(36, 201, 139, 0.30); }
.status-tag.neutral { background: var(--wash); color: var(--ink-2); border-color: transparent; }

.decision-facts {
  margin: 10px 0 14px;
  padding: 10px 0;
  border-top: 1px solid var(--hair);
  border-bottom: 1px solid var(--hair);
  font-size: 13px;
}
.decision-facts > div + div { margin-top: 6px; }

.choice-option {
  display: block;
  width: 100%;
  text-align: left;
  padding: 12px 14px;
  margin-bottom: 8px;
  border-radius: var(--r-md);
  border: 1px solid var(--hair);
  background: var(--glass-btn-bg);
  min-height: 48px;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.choice-option:hover { border-color: var(--hair-strong); background: var(--surface-raised); }
.choice-option[aria-pressed="true"] {
  border-color: rgba(212, 178, 114, 0.60);
  background: var(--wash-gold);
}
.choice-option strong { display: block; font-size: 14px; }
.choice-option span { display: block; font-size: 13px; color: var(--ink-2); margin-top: 2px; }

/* Hairline Flat Lists (No nested card boxes) */
.flat-list { border-top: 1px solid var(--hair); }
.flat-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-height: 56px;
  padding: 12px 6px;
  border: 0;
  border-bottom: 1px solid var(--hair);
  background: transparent;
  text-align: left;
}
button.flat-row:hover { background: var(--wash); }
.flat-row[aria-current="true"] { background: var(--wash-gold); }

.row-main { flex: 1; min-width: 0; }
.row-main strong { display: block; font-size: 14.5px; overflow-wrap: anywhere; }
.row-main small { display: block; font-size: 13px; color: var(--ink-2); margin-top: 2px; overflow-wrap: anywhere; }

.action-cluster { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }

/* Workspace card & lifecycle track */
.artifact-workspace {
  background: var(--glass-leaf);
  border: 1px solid var(--hair);
  box-shadow: var(--glass-shadow);
  border-radius: var(--r-lg);
  padding: 18px;
  min-width: 0;
}

.lifecycle-track { display: flex; flex-wrap: wrap; gap: 6px; margin: 12px 0 16px; }
.step-pill {
  padding: 5px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 650;
  border: 1px solid var(--hair);
  color: var(--ink-2);
}
.step-pill.done { color: var(--sea); border-color: rgba(212, 178, 114, 0.42); background: var(--wash-gold); }
.step-pill.active { color: var(--sea-solid-fg); background: var(--sea-solid); border-color: var(--sea-solid); }
.step-pill.blocked { color: var(--amber); background: var(--wash-warm); border-color: var(--amber); }

.timeline-list { list-style: none; margin: 12px 0 0; padding: 0; border-top: 1px solid var(--hair); }
.timeline-list li { padding: 10px 0; border-bottom: 1px solid var(--hair); font-size: 13.5px; overflow-wrap: anywhere; }
.timeline-time { font-size: 12px; font-family: var(--font-code); color: var(--ink-2); margin-right: 8px; }

/* Diff & segments */
.diff-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 11px 12px;
  border-radius: var(--r-md);
  border: 1px solid var(--hair);
  margin-bottom: 8px;
}
.diff-item input[type="checkbox"] { width: 20px; height: 20px; margin-top: 2px; accent-color: #d4b272; flex: none; }
:root[data-accent="mint"] { --sea:#7bdab8; --sea-bright:#a9efd8; --sea-solid:#7bdab8; --sea-hover:#a9efd8; --wash-gold:#68dcb426; }
:root[data-accent="iris"] { --sea:#c2b7ff; --sea-bright:#dcd6ff; --sea-solid:#c2b7ff; --sea-hover:#dcd6ff; --wash-gold:#ada0ff29; }
:root[data-theme="light"][data-accent="mint"] { --sea:#16674e; --sea-bright:#10523d; --sea-solid:#144936; --sea-hover:#103627; --sea-solid-fg:#edfff8; }
:root[data-theme="light"][data-accent="iris"] { --sea:#5f488e; --sea-bright:#493879; --sea-solid:#403368; --sea-hover:#372c59; --sea-solid-fg:#fcfaff; }
:root[data-surface="dotted"] .app-shell { background-image:radial-gradient(var(--hair) .75px,transparent .8px); background-size:18px 18px; }
.home-landscape { display:block; width:100%; max-height:68px; color:var(--sea); }
.diff-pair { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; padding:12px 0; border-bottom:1px solid var(--hair-strong); }
.paragraph.located { outline:2px solid var(--sea); background:var(--wash-gold); }
.paragraph.saved-position { border-inline-start:3px solid var(--sea); }
.paragraph .flex-grow-0 { min-width:0; flex:1; }
.paragraph .btn-ghost { flex:none; }
.inline-details input, .decision-facts input, .flat-row input { min-width:0; max-width:100%; }
.diff-del { text-decoration: line-through; color: var(--ink-3); }
.diff-add { color: var(--ok); font-weight: 600; }

/* Search Panel */
.search-panel {
  padding: 16px 0;
  border-bottom: 1px solid var(--hair-strong);
}
.search-input-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.search-input {
  flex: 1;
  min-width: 160px;
  min-height: 44px;
  padding: 0 14px;
  border-radius: var(--r-sm);
  border: 1px solid var(--hair-strong);
  background: var(--input-bg);
}

/* Onboarding & Capabilities */
.onboarding-stage { max-width: 700px; margin: 0 auto; padding: 24px 6px 40px; }
.capability-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 10px;
  margin: 14px 0;
}
.cap-cell {
  padding: 12px 14px;
  border-radius: var(--r-md);
  border: 1px solid var(--hair);
  background: var(--glass-btn-bg);
}

.check-inline {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  cursor: pointer;
  font-size: 13.5px;
}
.check-inline input[type="checkbox"] { width: 20px; height: 20px; accent-color: #d4b272; flex: none; }

.section-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin: 22px 0 8px;
}
.section-bar h2 { margin: 0; }

.inline-details { margin-top: 10px; }
.inline-details > summary {
  cursor: pointer;
  color: var(--sea);
  font-weight: 650;
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.field-grid { display: grid; gap: 10px; margin-top: 10px; }
.field-label { display: flex; flex-direction: column; gap: 5px; font-size: 13px; color: var(--ink-2); }

/* Compact Tablet (700px-920px) */
@media (min-width: 700px) and (max-width: 920px) {
  .brand-mini span, .icon-btn .btn-label { display: none; }
  .nav-item { padding: 0 10px; font-size: 12.5px; }
  .home-columns { grid-template-columns: minmax(0, 1.32fr) minmax(210px, 0.92fr); gap: 18px; }
  .split-columns { grid-template-columns: minmax(210px, 0.82fr) minmax(0, 1.42fr); gap: 18px; }
}

/* Mobile (< 700px): Bottom floating 4-tab dock + full touch targets */
@media (max-width: 699px) {
  #omnimuse-root { padding: 0 10px; }
  .home-columns, .split-columns { grid-template-columns: 1fr; gap: 18px; }

  .app-shell { display: flex; flex-direction: column; min-height: 100dvh; }
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: calc(10px + var(--safe-top)) 0 10px;
    border-bottom: 1px solid var(--hair);
    order: 1;
    flex-wrap: nowrap;
  }
  @media (max-width: 374px) {
    .topbar { flex-wrap: wrap; }
  }
  .topbar-left, .topbar-right { padding: 0; gap: 5px; }
  .brand-mini span, .icon-btn .btn-label, .desk-only { display: none; }
  .icon-btn, .assistant-chip, .pill-btn { min-height: 44px; min-width: 44px; }
  .icon-btn { padding: 0 8px; }
  .assistant-chip { max-width: 148px; padding: 3px 9px 3px 4px; gap: 6px; font-size: 12.5px; }

  .search-panel { order: 2; }
  .toast-slot { order: 3; }
  .stage-body { order: 4; flex: 1; padding: 14px 0 calc(84px + var(--safe-bottom)); }

  .verb-pills { border-radius: var(--r-md); width: 100%; }
  .pill-btn { flex: 1 1 auto; border-radius: var(--r-sm); }


  .app-nav {
    position: fixed;
    left: 10px;
    right: 10px;
    width: calc(100% - 20px);
    bottom: calc(10px + var(--safe-bottom));
    z-index: 40;
    margin: 0;
    padding: 4px;
    border-radius: 12px;
    background: var(--sidebar);
    border: 1px solid var(--hair-strong);
    display: flex;
    justify-content: space-between;
    gap: 2px;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
  }
  :root[data-theme="light"] .app-nav { box-shadow: 0 10px 28px rgba(15, 23, 42, 0.14); }

  .nav-item {
    flex: 1 1 0;
    min-width: 44px;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    min-height: 48px;
    padding: 4px 2px;
    border-radius: 8px;
    font-size: 11.5px;
    text-align: center;
    position: relative;
  }

  .nav-pill {
    position: absolute;
    top: 2px;
    right: 10%;
    padding: 0 5px;
    font-size: 10.5px;
  }
}

/* iOS standalone PWA safe-top solid buffer */
@supports (-webkit-touch-callout: none) {
  @media (display-mode: standalone) {
    .topbar {
      padding-top: calc(12px + var(--safe-top));
      background: var(--paper);
    }
  }
}

/* CSP-safe layout helpers (zero inline style attributes) */
.flex-grow { flex: 1; min-width: 200px; }
.flex-grow-sm { flex: 1; min-width: 180px; }
.flex-grow-0 { flex: 1; min-width: 0; }
.row-wrap { flex-wrap: wrap; }
.row-start { flex-wrap: wrap; align-items: flex-start; }
.row-col { flex-direction: column; align-items: stretch; }
.row-col-start { flex-direction: column; }
.inline-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.inline-row-sm { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 200px; }
.head-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-bottom: 14px; border-bottom: 1px solid var(--hair); }
.head-brand { display: flex; align-items: center; gap: 8px; font-weight: 750; font-size: 17px; }
.grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
.mt-0 { margin-top: 0; }
.mt-xs { margin-top: 4px; }
.mt-sm { margin-top: 8px; }
.mt-md { margin-top: 12px; }
.mt-lg { margin-top: 16px; }
.mb-sm { margin-bottom: 8px; }
.mb-md { margin-bottom: 14px; }
.my-sm { margin: 8px 0; }
.my-md { margin: 14px 0; }
.my-lg { margin: 14px 0 20px; }
.block-label { display: block; margin-bottom: 5px; }
.txt-strong-sm { font-size: 13px; font-weight: 600; }
.txt-lg { font-size: 17px; }
.txt-amber { color: var(--amber); font-weight: 700; }
.max-220 { max-width: 220px; }
.max-240 { max-width: 240px; }
.pct-18 { width: 18%; }
.pct-38 { width: 38%; }
.pct-72 { width: 72%; }
.pct-92 { width: 92%; }
.pct-100 { width: 100%; }
.att-preview-img { max-width: 100%; max-height: 240px; border-radius: 8px; display: block; margin: 8px 0; }

.decision-facts, .artifact-workspace { min-width:0; overflow-wrap:anywhere; }
.desktop-layout, .open-version { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.desktop-layout { margin-bottom:12px; }
.desktop-layout details { margin:0; }
.open-version { min-width:0; flex-wrap:nowrap; }
.open-version .pill-btn { max-width:24ch; white-space:nowrap; text-overflow:ellipsis; overflow:hidden; }
.open-version .btn-ghost { min-width:44px; }
.native-intro { border-left:3px solid var(--sea); padding:4px 16px; margin:18px 0; }
@media (min-width:700px) {
  :root[data-columns="narrow"] .split-columns { grid-template-columns:minmax(210px,28%) minmax(0,1fr); }
  :root[data-columns="wide"] .split-columns { grid-template-columns:minmax(210px,48%) minmax(0,1fr); }
}
/* Identity and first action share a single reading column. */
.welcome { display: flex; align-items: center; gap: 14px; margin-top: 12px; }
.welcome-copy { flex: 1; min-width: 0; }
.welcome h1 { margin: 2px 0 0; font-size: clamp(21px, 3vw, 28px); overflow-wrap: anywhere; }
.welcome-add { flex: none; }
.welcome-line { margin: 20px 0 0; font-size: clamp(20px, 3vw, 26px); font-weight: 600; }
.welcome .avatar-lg { width: 64px; height: 64px; border-radius: 50%; }
.avatar-svg { object-fit: cover; }
.monogram { display: inline-grid; place-items: center; background: var(--glass-track); color: var(--sea-bright); font-weight: 600; }
.monogram.avatar-lg { font-size: 24px; }
.welcome, .welcome-line, .intro, .composer-box, .decision-spotlight { max-width: 820px; margin-inline: auto; width: 100%; }
.intro { overflow-wrap: anywhere; }
.composer-foot { flex-wrap: nowrap; }
.composer-foot > div { min-width: 0; }
#composer-submit-btn { flex: none; }
.composer-box .chip-row { margin-top: 10px; }
.composer-box .inline-details { margin-top: 12px; }
.composer-box .inline-details > summary { min-height: 44px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
@media (max-width: 767px) {
  .welcome { gap: 9px; margin-top: 0; }
  .decision-spotlight { padding: 12px; }
  .decision-spotlight .decision-facts { margin-block: 8px; padding-block: 6px; }
  .decision-spotlight .decision-facts > div + div { margin-top: 3px; }
  .decision-spotlight .mt-md { margin-top: 8px; }
  .welcome .avatar-lg { width: 52px; height: 52px; }
  .welcome-line { margin-top: 14px; }
  .welcome-add { padding-inline: 10px; }
  .composer-box { padding: 12px; }
  .composer-box .verb-row { gap: 6px; margin-bottom: 8px; }
  .composer-box .verb-pills { flex-wrap: nowrap; }
  .composer-box .composer-textarea { display: block; min-height: 70px; }
  .composer-box .composer-foot { margin-top: 8px; padding-top: 8px; gap: 6px; }
  .composer-box .picker-summary, .insert-chip { min-height: 44px; }
  .assistant-chip span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  input, textarea { font-size: 16px; }
}

/* Keep text independent of the width of secondary controls. */
.row-wrap > .row-main { flex: 1 1 15rem; }
.row-wrap > .action-cluster { max-width: 100%; }
.row-main .status-tag { white-space: nowrap; }
.issue-row { text-align: left; color: var(--ink); }
.issue-link { flex: none; color: var(--sea); font-weight: 600; }
.resume-row { display: grid; grid-template-columns: minmax(0,1fr); gap: 10px; padding: 16px 2px; }
.resume-row .row-main strong, .issue-row strong { font-size: 16px; line-height: 1.45; }
.resume-row .row-main small { margin-top: 5px; }
.resume-actions { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 8px; }
.resume-actions > button { justify-self: start; }
.resume-more { display: contents; }
.resume-more summary, .add-options summary { min-height: 44px; padding: 10px 12px; cursor: pointer; color: var(--sea); }
.resume-more > div { grid-column: 1/-1; display: flex; flex-wrap: wrap; background: var(--wash); border-radius: var(--r-sm); }
.resume-more > div button { flex: 1 0 auto; padding-inline: 6px; }
.add-muse-form { width: min(100%, 490px); margin: 4px auto; padding: 22px; }
.add-muse-form .field-grid { margin: 20px 0; gap: 12px; }
.add-muse-form .btn-primary { width: 100%; min-height: 48px; }
.add-muse-form > p { margin: 12px 0 0; }
.add-options { border-block: 1px solid var(--hair); }
.add-options summary { padding-inline: 0; }
.add-options label { margin: 8px 0 14px; }
@media (max-width:699px) {
  html { scroll-padding-bottom: calc(82px + var(--safe-bottom)); }
  .app-shell .app-nav { inset: auto 0 0; width: 100%; border-width: 1px 0 0; border-radius: 0;
    background: var(--paper); padding: 5px 8px calc(5px + var(--safe-bottom)); box-shadow: none; }
  .adding-muse .app-nav, .adding-muse .topbar { display: none; }
  .adding-muse .stage-body { padding-top: calc(6px + var(--safe-top)); }
  .add-muse-form { padding: 6px; border: none; background: transparent; box-shadow: none; }
  .add-muse-form .section-bar { margin-bottom: 6px; }
  .resume-actions > button { justify-self: stretch; }
  .row-wrap > .row-main { flex-basis: 100%; }
  .section-bar { flex-wrap: wrap; }
}

.work-jump { display: block; min-height: 44px; padding: 0; border: none; text-align: left; color: var(--ink); background: none; }
.work-jump:hover { color: var(--sea); }
.list-tools { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; margin-bottom: 8px; }
.list-tools .btn-ghost:first-child { padding-left: 0; }
.list-chevron { font-size: 22px; color: var(--ink-2); }
.flat-row > .status-tag { flex: none; white-space: nowrap; }
.result-filters { margin: 8px 0; }
#discussion-section, #schedule-section, #attention-section { scroll-margin-top: 12px; }
@media (max-width: 699px) {
  .work-jump { margin-top: 6px; font-size: 17px; }
  .composer-box .picker-wrap { display: grid; grid-template-columns: auto minmax(0,1fr); }
  .composer-box .picker-details[open] { grid-column: 1/-1; }
  .composer-box .picker-wrap:has(details[open]) > span { display: none; }
  .composer-box .picker-summary { display: flex; justify-content: space-between; width: 100%; align-items: center; }
  .composer-box .picker-menu { min-width: 0; width: 100%; }
  .composer-box .picker-opt { overflow-wrap: anywhere; }
  .composer-box .verb-pills .pill-btn { padding-inline: 4px; white-space: nowrap; }
  .composer-foot > button { flex: none; }
  .quick-phrases { margin-top: 0; }
  .task-filters, .result-filters { display: grid; width: 100%; gap: 2px; }
  .task-filters { grid-template-columns: repeat(4, minmax(0,1fr)); }
  .result-filters { grid-template-columns: repeat(5, minmax(0,1fr)); }
  .task-filters .pill-btn, .result-filters .pill-btn { padding-inline: 1px; font-size: 13px; }
  .flat-row[data-act="select-task"], .flat-row[data-act="select-artifact"] { padding: 16px 2px; gap: 8px; }
  .flat-row[data-act^="select-"] .row-main strong { font-size: 16px; line-height: 1.45; }
  .flat-row[data-act^="select-"] small { margin-top: 6px; }
  .artifact-workspace > [data-act="close-detail"] { margin-left: -8px; }
}

.main-muse .muse-dispatch { margin-top: 14px; width: 100%; overflow-wrap: anywhere; }
.other-muse .inline-row-sm { align-items: flex-start; min-width: 0; }
.notice-tabs { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 4px; margin: 12px 0; }
.notice-tabs button { display:flex; flex-direction:column; gap:2px; min-height:56px; padding: 6px 0; font-size:13px; }
.notice-tabs span { font-size: 15px; font-variant-numeric: tabular-nums; }
.task-summary { margin:8px 0; color:var(--ink-2); }
.task-warning { border-left:3px solid var(--amber); padding:6px 12px; }
.diff-item.paragraph { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:4px 8px; padding:6px 12px 14px; }
.segment-choice { grid-column:1; grid-row:1; display:flex; align-items:center; gap:8px; min-height:44px; cursor:pointer; }
.paragraph .btn-ghost { grid-column:2; grid-row:1; padding-inline:4px; }
.paragraph .reading { grid-column:1/-1; font-size:16px; line-height:1.8; }
.paragraph:has(input:checked) { background:var(--wash-gold); border-color:var(--sea); }
.focus-reader { width:min(100%, 680px); margin:auto; padding:0 8px 20px; }
.focus-reader .reading { font-size:17px; line-height:1.9; margin:1.1em 0; }
.focus-reader h1 { overflow-wrap:anywhere; }
.focus-tools { position:sticky; top:0; background:var(--paper); padding:8px 0; display:flex; align-items:center; justify-content:space-between; border-bottom:1px solid var(--hair); }
@media(max-width:699px) {
  .other-muse > .inline-row-sm { flex-basis:100%; }
  .other-muse > .action-cluster { width:100%; }
  .other-muse > .action-cluster > details { width:100%; }
  .other-muse .inline-row-sm .row-main { width:0; }
  .main-muse .inline-row { align-items:flex-start; }
  .main-muse .inline-row .flex-grow-sm { min-width:0; }
  .main-muse .inline-row strong { width:100%; overflow-wrap:anywhere; }
  .artifact-workspace { padding:12px; }
  .artifact-workspace .verb-pills:has([data-act="artifact-sub"]) { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:2px; }
  [data-act="artifact-sub"].pill-btn { padding-inline:2px; font-size:13px; white-space:normal; }
  .timeline-time { display:block; margin-bottom:4px; }
  .notice-density { min-width:0; }
}

/* Keep navigation out of the hit area of the header controls. */
@media (min-width:700px) and (max-width:1199px) {
  .app-shell { grid-template-columns: minmax(0,1fr) auto; grid-template-rows:auto auto auto auto 1fr; }
  .topbar-right { grid-column:2; }
  .topbar-left, .topbar-right { padding-block:8px; }
  .app-nav { grid-column:1/-1; grid-row:2; margin:0 0 6px; width:min(100%,600px); }
  .nav-item { flex:1; }
  .search-panel { grid-row:3; }
  .toast-slot { grid-row:4; }
  .stage-body { grid-row:5; }
}
@media (min-width:700px) {
  .topbar-left { max-width:100%; }
  .assistant-chip span:last-child { overflow:hidden; text-overflow:ellipsis; }
}
`;
