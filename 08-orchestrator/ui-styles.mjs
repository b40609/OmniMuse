// Owner workspace visual system — Scheme A Tri-Theme (清透玻璃 default / 晨光紙感 / 深邃夜幕)
// Locked user-tuned glass parameters:
//   surfaceAlpha: 8%, subAlpha: 19%, frameAlpha: 0%, blur: 15px, saturate: 170%,
//   ink2Alpha: 75%, borderAlpha: 10%, specularAlpha: 16%, shadowAlpha: 40%, shadowBlur: 20px,
//   glow1: 18%, glow2: 4%, ribbon: 5%, hueShift: -16deg,
//   radiusCard: 10px, radiusSub: 10px, radiusBtn: 999px (capsule), cardPad: 10px, gap: 10px, fontScale: 92%

export const UI_CSS = `
:root {
  color-scheme: dark;
  --font-ui: "IBM Plex Sans", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif;
  --font-code: "JetBrains Mono", "SF Mono", "SFMono-Regular", ui-monospace, Menlo, Consolas, monospace;
  --safe-top: env(safe-area-inset-top, 0px);
  --safe-bottom: env(safe-area-inset-bottom, 0px);

  /* User-tuned Geometry & Spacing */
  --r-lg: 10px;
  --r-md: 10px;
  --r-sm: 8px;
  --r-btn: 999px;
  --card-pad: 10px;
  --layout-gap: 10px;
  --fs-scale: 0.92;

  /* Default Theme: 清透玻璃 (glass) */
  --paper: #0b111c;
  --ink: #f3f6fb;
  --ink-2: rgba(185, 198, 220, 0.75);
  --ink-3: rgba(145, 160, 186, 0.72);
  --glass-shell: transparent;
  --glass-leaf: rgba(12, 16, 24, 0.08);
  --glass-leaf-hover: rgba(255, 255, 255, 0.07);
  --glass-track: rgba(10, 14, 22, 0.19);
  --glass-pill-on: rgba(255, 255, 255, 0.13);
  --glass-btn-bg: rgba(255, 255, 255, 0.08);
  --glass-btn-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 4px 12px -6px rgba(0, 0, 0, 0.35);
  --glass-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16), inset 1px 0 0 rgba(255, 255, 255, 0.06), 0 14px 20px -14px rgba(0, 0, 0, 0.40);
  --blur: blur(15px) saturate(170%);
  --input-bg: rgba(10, 14, 22, 0.38);
  --surface-raised: rgba(12, 16, 24, 0.42);
  --surface-sub: rgba(10, 14, 22, 0.19);
  --drawer-bg: rgba(12, 16, 24, 0.88);
  --sidebar: rgba(12, 16, 24, 0.86);
  --wash: rgba(255, 255, 255, 0.065);
  --wash-gold: rgba(112, 168, 255, 0.16);
  --wash-warm: rgba(244, 168, 72, 0.17);
  --wash-danger: rgba(240, 90, 103, 0.16);
  --wash-ok: rgba(56, 204, 152, 0.15);
  --sea: #9cc4ff;
  --sea-bright: #dce8ff;
  --sea-solid: rgba(243, 246, 251, 0.92);
  --sea-solid-fg: #0e131c;
  --sea-hover: #ffffff;
  --amber: #f8be6e;
  --ok: #6ee7bf;
  --danger: #f57a85;
  --info: #9cc4ff;
  --hair: rgba(255, 255, 255, 0.10);
  --hair-strong: rgba(255, 255, 255, 0.16);
  --meter-track: rgba(255, 255, 255, 0.11);
  --meter-fill: linear-gradient(90deg, #f0a848, #e0764a);
  --diff-bg: rgba(9, 13, 20, 0.56);
  --diff-add-bg: rgba(56, 204, 152, 0.15);
  --diff-add-fg: #84f0cb;
}

/* Theme 2: 晨光紙感 (light) */
:root[data-theme="light"] {
  color-scheme: light;
  --paper: #f6f3ec;
  --ink: #1a1814;
  --ink-2: rgba(92, 87, 79, 0.90);
  --ink-3: #847e74;
  --glass-shell: transparent;
  --glass-leaf: rgba(255, 255, 255, 0.82);
  --glass-leaf-hover: rgba(26, 24, 20, 0.045);
  --glass-track: rgba(244, 240, 232, 0.78);
  --glass-pill-on: #ffffff;
  --glass-btn-bg: rgba(255, 255, 255, 0.88);
  --glass-btn-shadow: 0 2px 6px rgba(26, 24, 20, 0.06);
  --glass-shadow: 0 10px 24px -12px rgba(26, 24, 20, 0.14);
  --blur: none;
  --input-bg: rgba(255, 255, 255, 0.92);
  --surface-raised: #ffffff;
  --surface-sub: rgba(244, 240, 232, 0.72);
  --drawer-bg: #fcfaf6;
  --sidebar: #faf8f2;
  --wash: rgba(26, 24, 20, 0.045);
  --wash-gold: rgba(46, 99, 230, 0.11);
  --wash-warm: rgba(201, 134, 24, 0.15);
  --wash-danger: rgba(201, 42, 58, 0.10);
  --wash-ok: rgba(54, 136, 99, 0.13);
  --sea: #1d4ec7;
  --sea-bright: #163d9e;
  --sea-solid: #1a1814;
  --sea-solid-fg: #f7f4ee;
  --sea-hover: #2d2a24;
  --amber: #85540c;
  --ok: #266549;
  --danger: #b82433;
  --info: #1d4ec7;
  --hair: rgba(26, 24, 20, 0.085);
  --hair-strong: rgba(26, 24, 20, 0.14);
  --meter-track: rgba(26, 24, 20, 0.08);
  --meter-fill: linear-gradient(90deg, #d89b2b, #c76b2a);
  --diff-bg: #f3efe6;
  --diff-add-bg: rgba(54, 136, 99, 0.14);
  --diff-add-fg: #1f543c;
}

/* Theme 3: 深邃夜幕 (dark) */
:root[data-theme="dark"] {
  color-scheme: dark;
  --paper: #10131a;
  --ink: #f3f5f8;
  --ink-2: rgba(169, 177, 193, 0.88);
  --ink-3: #7c8496;
  --glass-shell: transparent;
  --glass-leaf: rgba(26, 30, 40, 0.84);
  --glass-leaf-hover: rgba(255, 255, 255, 0.06);
  --glass-track: rgba(18, 21, 29, 0.72);
  --glass-pill-on: rgba(255, 255, 255, 0.11);
  --glass-btn-bg: rgba(255, 255, 255, 0.07);
  --glass-btn-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 4px 12px -6px rgba(0, 0, 0, 0.45);
  --glass-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 14px 28px -14px rgba(0, 0, 0, 0.58);
  --blur: blur(14px) saturate(120%);
  --input-bg: rgba(14, 17, 24, 0.85);
  --surface-raised: rgba(34, 39, 52, 0.94);
  --surface-sub: rgba(18, 21, 29, 0.72);
  --drawer-bg: rgba(24, 28, 38, 0.96);
  --sidebar: #161a24;
  --wash: rgba(255, 255, 255, 0.06);
  --wash-gold: rgba(114, 162, 255, 0.16);
  --wash-warm: rgba(240, 178, 66, 0.16);
  --wash-danger: rgba(240, 90, 103, 0.15);
  --wash-ok: rgba(62, 196, 143, 0.15);
  --sea: #9cc0ff;
  --sea-bright: #dce8ff;
  --sea-solid: #f3f5f8;
  --sea-solid-fg: #11141b;
  --sea-hover: #ffffff;
  --amber: #fbcf75;
  --ok: #6ee7b7;
  --danger: #f57a85;
  --info: #9cc0ff;
  --hair: rgba(255, 255, 255, 0.09);
  --hair-strong: rgba(255, 255, 255, 0.14);
  --meter-track: rgba(255, 255, 255, 0.10);
  --meter-fill: linear-gradient(90deg, #f0b242, #e58347);
  --diff-bg: #131720;
  --diff-add-bg: rgba(62, 196, 143, 0.14);
  --diff-add-fg: #86efac;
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
  font-size: calc(14.5px * var(--fs-scale));
  line-height: 1.55;
  color: var(--ink);
  background-color: var(--paper);
  overscroll-behavior: contain;
  touch-action: pan-y;
  -webkit-overflow-scrolling: touch;
  -webkit-font-smoothing: antialiased;
  caret-color: var(--sea);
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
  font-size: 13.5px;
  line-height: 1.4;
  color: inherit;
  cursor: pointer;
  touch-action: manipulation;
}

code {
  font-family: var(--font-code);
  font-size: 12px;
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--wash);
}

::selection {
  background: var(--wash-gold);
  color: var(--ink);
}

:focus-visible {
  outline: 2px solid var(--sea) !important;
  outline-offset: 2px !important;
}

[hidden] { display: none !important; }

/* Ambient backdrop for 清透玻璃 (isolated from text so hue-rotate only affects glow) */
.ambient-backdrop {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 0;
  overflow: hidden;
  display: none;
  filter: hue-rotate(-16deg);
  background:
    radial-gradient(62% 48% at 18% 12%, rgba(72, 132, 198, 0.18), transparent 64%),
    radial-gradient(48% 58% at 88% 82%, rgba(196, 134, 82, 0.04), transparent 64%),
    radial-gradient(40% 42% at 74% 18%, rgba(86, 178, 172, 0.10), transparent 62%);
}
:root[data-theme="glass"] .ambient-backdrop { display: block; }
:root[data-theme="light"] body {
  background-image:
    radial-gradient(45% 55% at 10% 8%, rgba(255,255,255,0.88), transparent 68%),
    radial-gradient(45% 55% at 92% 14%, rgba(226,236,248,0.58), transparent 68%),
    radial-gradient(50% 60% at 75% 94%, rgba(239,229,212,0.68), transparent 68%);
}
:root[data-theme="dark"] body {
  background-image:
    radial-gradient(50% 60% at 14% 10%, rgba(56,82,132,0.22), transparent 65%),
    radial-gradient(48% 58% at 88% 18%, rgba(92,68,128,0.14), transparent 65%);
}
.ambient-ribbon {
  position: absolute;
  width: 680px;
  height: 220px;
  left: -120px;
  top: 32%;
  transform: rotate(-22deg);
  background: linear-gradient(90deg, transparent 0%, rgba(124, 182, 248, 0.30) 32%, rgba(232, 166, 108, 0.24) 68%, transparent 100%);
  filter: blur(28px);
  opacity: 0.05;
}

#omnimuse-root {
  position: relative;
  z-index: 1;
  max-width: 1200px;
  margin: 0 auto;
  min-height: 100dvh;
  padding: 0 12px;
  background: transparent;
  color: var(--ink);
}

/* App Shell */
.app-shell {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  grid-template-rows: auto auto auto 1fr;
  align-items: center;
  min-height: 100dvh;
  background: transparent;
}

.topbar { display: contents; }

.topbar-left {
  grid-column: 1;
  grid-row: 1;
  justify-self: start;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 0;
  min-width: 0;
}

.brand-mini {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  font-size: 14.5px;
  letter-spacing: -0.02em;
  color: var(--ink);
  flex: none;
}

.brand-inline-svg { width: 22px; height: 22px; flex: none; display: block; }

.app-nav {
  grid-column: 2;
  grid-row: 1;
  justify-self: center;
  margin: 8px 0;
  padding: 3px;
  border-radius: var(--r-btn);
  background: var(--glass-track);
  backdrop-filter: var(--blur);
  -webkit-backdrop-filter: var(--blur);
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
  padding: 0 13px;
  border: 1px solid transparent;
  border-radius: var(--r-btn);
  background: transparent;
  color: var(--ink-2);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.nav-item:hover { background: var(--glass-leaf-hover); color: var(--ink); }

.nav-item[aria-current="page"] {
  background: var(--glass-pill-on);
  border-color: var(--hair-strong);
  color: var(--ink);
  font-weight: 650;
  box-shadow: var(--glass-btn-shadow);
}

.nav-item[aria-current="page"] svg { color: var(--sea); }
.nav-item svg { width: 15px; height: 15px; flex: none; }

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
  padding: 10px 0;
}

.search-panel { grid-column: 1 / -1; grid-row: 2; }
.toast-slot { grid-column: 1 / -1; grid-row: 3; }
.stage-body {
  grid-column: 1 / -1;
  grid-row: 4;
  align-self: stretch;
  padding: 10px 0 36px;
  min-width: 0;
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 44px;
  min-width: 40px;
  padding: 0 11px;
  border-radius: var(--r-btn);
  border: 1px solid var(--hair);
  background: var(--glass-btn-bg);
  backdrop-filter: var(--blur);
  -webkit-backdrop-filter: var(--blur);
  box-shadow: var(--glass-btn-shadow);
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 600;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.icon-btn:hover:not(:disabled) {
  border-color: var(--hair-strong);
  background: var(--surface-raised);
}

.icon-btn[aria-expanded="true"],
.icon-btn[aria-pressed="true"] {
  border-color: var(--sea);
  background: var(--wash-gold);
}

.icon-btn svg { width: 15px; height: 15px; flex: none; }

.assistant-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 44px;
  padding: 3px 11px 3px 4px;
  border-radius: 999px;
  border: 1px solid var(--hair);
  background: var(--glass-btn-bg);
  backdrop-filter: var(--blur);
  -webkit-backdrop-filter: var(--blur);
  box-shadow: var(--glass-btn-shadow);
  font-weight: 600;
  font-size: 12.5px;
  white-space: nowrap;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.assistant-chip:hover {
  border-color: var(--hair-strong);
  background: var(--surface-raised);
}

.avatar-svg { width: 30px; height: 30px; border-radius: 999px; flex: none; display: block; object-fit: cover; }
.avatar-lg { width: 44px; height: 44px; border-radius: 999px; }

/* Typography */
h1, h2, h3, p { margin: 0; }
h1 { font-size: clamp(19px, 2.3vw, 23px); line-height: 1.32; letter-spacing: -0.02em; text-wrap: balance; }
h2 { font-size: 16px; line-height: 1.38; letter-spacing: -0.015em; margin: 18px 0 8px; }
h2:first-child { margin-top: 0; }
h3 { font-size: 14px; line-height: 1.42; font-weight: 700; }
.muted { color: var(--ink-2); font-size: 12.5px; }
.tabular { font-variant-numeric: tabular-nums; }
.reading { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.72; }

/* Semantic alerts & toast */
.alert-banner {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: var(--card-pad) 12px;
  border-radius: var(--r-md);
  border: 1px solid rgba(244, 168, 72, 0.36);
  background: var(--wash-warm);
  backdrop-filter: var(--blur);
  -webkit-backdrop-filter: var(--blur);
  color: var(--ink);
  margin-bottom: var(--layout-gap);
}

.alert-banner.danger { border-color: rgba(240, 90, 103, 0.40); background: var(--wash-danger); }
.alert-banner.ok { border-color: var(--hair-strong); background: var(--wash-gold); }
.alert-body { flex: 1; min-width: 180px; }
.alert-body strong { display: block; font-size: 13.5px; }
.alert-body p { margin: 3px 0 0; font-size: 12.5px; color: var(--ink-2); }

.toast-live {
  margin: 6px 0 0;
  padding: 8px 14px;
  border-radius: var(--r-btn);
  background: var(--sea-solid);
  color: var(--sea-solid-fg);
  font-size: 12.5px;
  font-weight: 600;
  width: fit-content;
  max-width: 100%;
  box-shadow: var(--glass-shadow);
}

.topbar-left.on-home .assistant-chip { display: none; }
.topbar-left.on-home .brand-mini span { display: inline; }
@media (max-width: 350px) {
  .topbar-left.on-home .brand-mini span { display: none; }
}
.welcome .avatar-lg { outline: 1px solid var(--hair-strong); }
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

/* Glass Cards */
.glass-card,
.composer-box,
.decision-spotlight,
.artifact-workspace {
  padding: var(--card-pad) 14px;
  border-radius: var(--r-lg);
  background: var(--glass-leaf);
  backdrop-filter: var(--blur);
  -webkit-backdrop-filter: var(--blur);
  border: 1px solid var(--hair);
  box-shadow: var(--glass-shadow);
  min-width: 0;
}
.composer-box { margin-top: var(--layout-gap); }

.verb-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}

.verb-pills {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px;
  padding: 3px;
  border-radius: var(--r-btn);
  background: var(--glass-track);
  border: 1px solid var(--hair);
}

.pill-btn {
  min-height: 44px;
  min-width: 44px;
  padding: 0 13px;
  border-radius: var(--r-btn);
  border: 1px solid transparent;
  background: transparent;
  color: var(--ink-2);
  font-size: 12.5px;
  font-weight: 600;
  transition: background 0.15s ease, color 0.15s ease;
}

.pill-btn:hover { color: var(--ink); }
.pill-btn[aria-pressed="true"] {
  background: var(--glass-pill-on);
  color: var(--ink);
  border-color: var(--hair-strong);
  box-shadow: var(--glass-btn-shadow);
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
  border-radius: var(--r-btn);
  border: 1px solid var(--hair-strong);
  background: var(--glass-btn-bg);
  color: var(--ink);
  font-weight: 600;
  font-size: 13px;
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
  backdrop-filter: var(--blur);
  -webkit-backdrop-filter: var(--blur);
  box-shadow: 0 14px 32px rgba(0, 0, 0, 0.42);
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: min(320px, 88vw);
  z-index: 20;
}
:root[data-theme="light"] .picker-menu { box-shadow: 0 12px 32px rgba(26, 24, 20, 0.14); }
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
.picker-opt[aria-pressed="true"] { background: var(--wash-gold); border-color: var(--hair-strong); }
.picker-opt strong { font-size: 13px; }
.picker-opt small { font-size: 11.5px; color: var(--ink-2); }

.composer-textarea, .text-input {
  width: 100%;
  padding: 9px 12px;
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
  margin-top: 8px;
}

.insert-chip {
  min-height: 44px;
  padding: 0 11px;
  border-radius: var(--r-btn);
  border: 1px dashed var(--hair-strong);
  background: transparent;
  color: var(--ink-2);
  font-size: 12.5px;
  font-weight: 600;
}
.insert-chip:hover { border-color: var(--sea); color: var(--sea); }

.composer-foot {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--hair);
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

/* Unified Capsule Buttons (>= 44px touch targets) */
.btn-primary, .btn-secondary, .btn-ghost, .btn-danger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  min-width: 44px;
  padding: 0 16px;
  border-radius: var(--r-btn);
  font-weight: 650;
  font-size: 13px;
  border: 1px solid transparent;
  transition: background 0.15s ease, opacity 0.15s ease, border-color 0.15s ease;
}

.btn-primary {
  background: var(--sea-solid);
  color: var(--sea-solid-fg);
  border-color: transparent;
  box-shadow: var(--glass-btn-shadow);
}
.btn-primary:hover:not(:disabled) { background: var(--sea-hover); }

.btn-secondary {
  background: var(--glass-btn-bg);
  backdrop-filter: var(--blur);
  -webkit-backdrop-filter: var(--blur);
  color: var(--ink);
  border-color: var(--hair-strong);
  box-shadow: var(--glass-btn-shadow);
}
.btn-secondary:hover:not(:disabled) {
  border-color: var(--sea);
  background: var(--surface-raised);
}

.btn-ghost { background: transparent; color: var(--sea); padding: 0 10px; }
.btn-ghost:hover:not(:disabled) { background: var(--wash); }

.btn-danger {
  background: var(--wash-danger);
  color: var(--danger);
  border-color: rgba(240, 90, 103, 0.34);
}

button:disabled { opacity: 0.45; cursor: not-allowed; }

/* Asymmetric Desktop Columns */
.home-columns {
  display: grid;
  grid-template-columns: minmax(0, 1.38fr) minmax(0, 1fr);
  gap: calc(var(--layout-gap) + 8px);
  margin-top: calc(var(--layout-gap) + 4px);
  align-items: start;
}

.split-columns {
  display: grid;
  grid-template-columns: minmax(250px, 0.90fr) minmax(0, 1.48fr);
  gap: calc(var(--layout-gap) + 8px);
  align-items: start;
}

/* Brain 3-col Grid */
.brain-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--layout-gap);
  margin: var(--layout-gap) 0;
}
.brain-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 8px;
  padding: var(--card-pad) 12px;
  border-radius: var(--r-lg);
  background: var(--glass-leaf);
  backdrop-filter: var(--blur);
  -webkit-backdrop-filter: var(--blur);
  border: 1px solid var(--hair);
  box-shadow: var(--glass-shadow);
  text-align: left;
  transition: transform 0.14s ease, border-color 0.14s ease;
}
.brain-card:hover { transform: translateY(-1px); border-color: var(--hair-strong); }
.bc-top { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; width: 100%; }
.bc-title { font-size: 13.5px; font-weight: 700; color: var(--ink); }
.bc-file { font-family: var(--font-code); font-size: 10.5px; color: var(--ink-3); }
.bc-body { font-size: 12px; line-height: 1.5; color: var(--ink-2); }
.bc-foot { display: flex; align-items: center; justify-content: space-between; width: 100%; padding-top: 4px; font-size: 11.5px; font-weight: 600; color: var(--ink); }
.meter { width: 100%; height: 5px; border-radius: 999px; background: var(--meter-track); overflow: hidden; margin-top: 4px; }
.meter > span { display: block; height: 100%; border-radius: 999px; background: var(--meter-fill); }
.meter-progress { display: block; width: 100%; height: 5px; margin-top: 4px; border: 0; border-radius: 999px; background: var(--meter-track); overflow: hidden; appearance: none; -webkit-appearance: none; }
.meter-progress::-webkit-progress-bar { background: var(--meter-track); border-radius: 999px; }
.meter-progress::-webkit-progress-value { background: var(--meter-fill); border-radius: 999px; }
.meter-progress::-moz-progress-bar { background: var(--meter-fill); border-radius: 999px; }

/* Decision Spotlight */
.decision-spotlight {
  border-color: rgba(244, 168, 72, 0.36);
  margin-bottom: var(--layout-gap);
}

.decision-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 6px;
}

.status-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 650;
  background: var(--wash-gold);
  color: var(--sea);
  border: 1px solid transparent;
}
.status-tag.warm { background: var(--wash-warm); color: var(--amber); }
.status-tag.danger { background: var(--wash-danger); color: var(--danger); }
.status-tag.ok { background: var(--wash-ok); color: var(--ok); }
.status-tag.neutral { background: var(--wash); color: var(--ink-2); }

.decision-facts {
  margin: 8px 0 12px;
  padding: 8px 0;
  border-top: 1px solid var(--hair);
  border-bottom: 1px solid var(--hair);
  font-size: 12.5px;
}
.decision-facts > div + div { margin-top: 5px; }

.choice-option {
  display: block;
  width: 100%;
  text-align: left;
  padding: 10px 12px;
  margin-bottom: 8px;
  border-radius: var(--r-md);
  border: 1px solid var(--hair);
  background: var(--surface-sub);
  min-height: 48px;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.choice-option:hover { border-color: var(--hair-strong); background: var(--surface-raised); }
.choice-option[aria-pressed="true"] {
  border-color: var(--sea);
  background: var(--wash-gold);
}
.choice-option strong { display: block; font-size: 13.5px; }
.choice-option span { display: block; font-size: 12px; color: var(--ink-2); margin-top: 2px; }

/* Sub-surface Flat Lists */
.flat-list { display: flex; flex-direction: column; gap: 6px; }
.flat-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  min-height: 52px;
  padding: var(--card-pad) 12px;
  border: 1px solid var(--hair);
  border-radius: var(--r-md);
  background: var(--surface-sub);
  backdrop-filter: var(--blur);
  -webkit-backdrop-filter: var(--blur);
  text-align: left;
}
button.flat-row:hover { background: var(--glass-leaf-hover); border-color: var(--hair-strong); }
.flat-row[aria-current="true"] { background: var(--wash-gold); border-color: var(--sea); }

.row-main { flex: 1; min-width: 0; }
.row-main strong { display: block; font-size: 13.5px; overflow-wrap: anywhere; }
.row-main small { display: block; font-size: 12px; color: var(--ink-2); margin-top: 2px; overflow-wrap: anywhere; }

.action-cluster { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }

/* Right Slide-over Drawer */
.drawer-scrim {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgba(8, 11, 18, 0.44);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  display: flex;
  justify-content: flex-end;
  padding: 10px;
}
.drawer-panel {
  width: min(440px, 100%);
  max-height: 100%;
  overflow-y: auto;
  background: var(--drawer-bg);
  backdrop-filter: blur(24px) saturate(170%);
  -webkit-backdrop-filter: blur(24px) saturate(170%);
  border: 1px solid var(--hair-strong);
  border-radius: var(--r-lg);
  box-shadow: 0 24px 60px -16px rgba(0, 0, 0, 0.55);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.diff-card {
  background: var(--diff-bg);
  border: 1px solid var(--hair);
  border-radius: var(--r-md);
  padding: 10px 12px;
  font-size: 12.5px;
  line-height: 1.6;
}
.diff-keep { color: var(--ink-2); margin-bottom: 8px; white-space: pre-wrap; }
.diff-add-box {
  background: var(--diff-add-bg);
  color: var(--diff-add-fg);
  padding: 8px 10px;
  border-radius: var(--r-sm);
  font-weight: 500;
  white-space: pre-wrap;
}

.lifecycle-track { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 14px; }
.step-pill {
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 650;
  border: 1px solid var(--hair);
  color: var(--ink-2);
}
.step-pill.done { color: var(--sea); border-color: var(--hair-strong); background: var(--wash-gold); }
.step-pill.active { color: var(--sea-solid-fg); background: var(--sea-solid); border-color: var(--sea-solid); }
.step-pill.blocked { color: var(--amber); background: var(--wash-warm); border-color: var(--amber); }

.timeline-list { list-style: none; margin: 10px 0 0; padding: 0; border-top: 1px solid var(--hair); }
.timeline-list li { padding: 9px 0; border-bottom: 1px solid var(--hair); font-size: 13px; overflow-wrap: anywhere; }
.timeline-time { font-size: 11.5px; font-family: var(--font-code); color: var(--ink-2); margin-right: 8px; }

/* Diff & segments */
.diff-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: var(--card-pad) 12px;
  border-radius: var(--r-md);
  border: 1px solid var(--hair);
  background: var(--surface-sub);
  margin-bottom: 8px;
}
.diff-item input[type="checkbox"] { width: 20px; height: 20px; margin-top: 2px; accent-color: var(--sea); flex: none; }
:root[data-accent="mint"] { --sea:#7bdab8; --sea-bright:#a9efd8; --wash-gold:#68dcb426; }
:root[data-accent="iris"] { --sea:#c2b7ff; --sea-bright:#dcd6ff; --wash-gold:#ada0ff29; }
:root[data-theme="light"][data-accent="mint"] { --sea:#16674e; --sea-bright:#10523d; }
:root[data-theme="light"][data-accent="iris"] { --sea:#5f488e; --sea-bright:#493879; }
:root[data-surface="dotted"] .app-shell { background-image:radial-gradient(var(--hair) .75px,transparent .8px); background-size:18px 18px; }
.home-landscape { display:block; width:100%; max-height:60px; color:var(--sea); }
.diff-pair { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; padding:10px 0; border-bottom:1px solid var(--hair-strong); }
.paragraph.located { outline:2px solid var(--sea); background:var(--wash-gold); }
.paragraph.saved-position { border-inline-start:3px solid var(--sea); }
.paragraph .flex-grow-0 { min-width:0; flex:1; }
.paragraph .btn-ghost { flex:none; }
.inline-details input, .decision-facts input, .flat-row input { min-width:0; max-width:100%; }
.diff-del { text-decoration: line-through; color: var(--ink-3); }
.diff-add { color: var(--ok); font-weight: 600; }

/* Search Panel */
.search-panel {
  padding: 12px 0;
  border-bottom: 1px solid var(--hair-strong);
}
.search-input-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.search-input {
  flex: 1;
  min-width: 160px;
  min-height: 44px;
  padding: 0 14px;
  border-radius: var(--r-btn);
  border: 1px solid var(--hair-strong);
  background: var(--input-bg);
}

/* Onboarding & Capabilities */
.onboarding-stage { max-width: 700px; margin: 0 auto; padding: 20px 6px 36px; }
.capability-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: var(--layout-gap);
  margin: 12px 0;
}
.cap-cell {
  padding: var(--card-pad) 12px;
  border-radius: var(--r-md);
  border: 1px solid var(--hair);
  background: var(--surface-sub);
}

.check-inline {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  cursor: pointer;
  font-size: 13px;
}
.check-inline input[type="checkbox"] { width: 20px; height: 20px; accent-color: var(--sea); flex: none; }

.section-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin: 16px 0 8px;
}
.section-bar h2 { margin: 0; }

.inline-details { margin-top: 8px; }
.inline-details > summary {
  cursor: pointer;
  color: var(--sea);
  font-weight: 650;
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.field-grid { display: grid; gap: 8px; margin-top: 8px; }
.field-label { display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; color: var(--ink-2); }

/* Compact Tablet (700px-920px) */
@media (min-width: 700px) and (max-width: 920px) {
  .brand-mini span, .icon-btn .btn-label { display: none; }
  .nav-item { padding: 0 10px; font-size: 12.5px; }
  .home-columns { grid-template-columns: minmax(0, 1.32fr) minmax(210px, 0.92fr); gap: 14px; }
  .split-columns { grid-template-columns: minmax(210px, 0.82fr) minmax(0, 1.42fr); gap: 14px; }
}

/* Mobile (< 700px): Bottom floating 4-tab dock + full touch targets */
@media (max-width: 699px) {
  #omnimuse-root { padding: 0 10px; }
  .home-columns, .split-columns, .brain-grid { grid-template-columns: 1fr; gap: var(--layout-gap); }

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
  .assistant-chip { max-width: 140px; padding: 3px 9px 3px 4px; gap: 6px; font-size: 12px; }

  .search-panel { order: 2; }
  .toast-slot { order: 3; }
  .stage-body { order: 4; flex: 1; padding: 10px 0 calc(84px + var(--safe-bottom)); }

  .verb-pills { border-radius: var(--r-md); width: 100%; }
  .pill-btn { flex: 1 1 auto; border-radius: var(--r-btn); }

  .app-nav {
    position: fixed;
    left: 0;
    right: 0;
    width: 100%;
    bottom: 0;
    z-index: 40;
    margin: 0;
    padding: 5px 8px calc(5px + var(--safe-bottom));
    border-radius: 0;
    background: var(--sidebar);
    backdrop-filter: var(--blur);
    -webkit-backdrop-filter: var(--blur);
    border: 0;
    border-top: 1px solid var(--hair-strong);
    display: flex;
    justify-content: space-between;
    gap: 2px;
  }

  .nav-item {
    flex: 1 1 0;
    min-width: 44px;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    min-height: 48px;
    padding: 4px 2px;
    border-radius: var(--r-sm);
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
.inline-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.inline-row-sm { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 200px; }
.head-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-bottom: 12px; border-bottom: 1px solid var(--hair); }
.head-brand { display: flex; align-items: center; gap: 8px; font-weight: 750; font-size: 16px; }
.grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: var(--layout-gap); }
.mt-0 { margin-top: 0; }
.mt-xs { margin-top: 4px; }
.mt-sm { margin-top: 8px; }
.mt-md { margin-top: 10px; }
.mt-lg { margin-top: 14px; }
.mb-sm { margin-bottom: 8px; }
.mb-md { margin-bottom: 12px; }
.my-sm { margin: 8px 0; }
.my-md { margin: 12px 0; }
.my-lg { margin: 12px 0 16px; }
.block-label { display: block; margin-bottom: 5px; }
.txt-strong-sm { font-size: 12.5px; font-weight: 600; }
.txt-lg { font-size: 16px; }
.txt-amber { color: var(--amber); font-weight: 700; }
.max-220 { max-width: 220px; }
.max-240 { max-width: 240px; }
.pct-18 { width: 18%; }
.pct-38 { width: 38%; }
.pct-72 { width: 72%; }
.pct-92 { width: 92%; }
.pct-100 { width: 100%; }
.att-preview-img { max-width: 100%; max-height: 240px; border-radius: var(--r-md); display: block; margin: 8px 0; }

.decision-facts, .artifact-workspace { min-width:0; overflow-wrap:anywhere; }
.desktop-layout, .open-version { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.desktop-layout { margin-bottom:10px; }
.desktop-layout details { margin:0; }
.open-version { min-width:0; flex-wrap:nowrap; }
.open-version .pill-btn { max-width:24ch; white-space:nowrap; text-overflow:ellipsis; overflow:hidden; }
.open-version .btn-ghost { min-width:44px; }
.native-intro { border-left:3px solid var(--sea); padding:4px 14px; margin:14px 0; }
@media (min-width:700px) {
  :root[data-columns="narrow"] .split-columns { grid-template-columns:minmax(210px,28%) minmax(0,1fr); }
  :root[data-columns="wide"] .split-columns { grid-template-columns:minmax(210px,48%) minmax(0,1fr); }
}

.welcome { display: flex; align-items: center; gap: 12px; margin-top: 4px; }
.welcome-copy { flex: 1; min-width: 0; }
.welcome h1 { margin: 2px 0 0; font-size: clamp(19px, 2.5vw, 24px); overflow-wrap: anywhere; }
.welcome-add { flex: none; }
.welcome-line { margin: 14px 0 0; font-size: clamp(17px, 2.5vw, 21px); font-weight: 600; }
.welcome .avatar-lg { width: 52px; height: 52px; border-radius: 50%; }
.monogram { display: inline-grid; place-items: center; background: var(--glass-track); color: var(--sea-bright); font-weight: 600; }
.monogram.avatar-lg { font-size: 20px; }
.welcome, .welcome-line, .intro, .composer-box, .decision-spotlight { max-width: 880px; margin-inline: auto; width: 100%; }
.intro { overflow-wrap: anywhere; }
.composer-foot > div { min-width: 0; }
#composer-submit-btn { flex: none; }
.composer-box .chip-row { margin-top: 8px; }
.composer-box .inline-details { margin-top: 10px; }
.composer-box .inline-details > summary { min-height: 44px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }

@media (max-width: 767px) {
  .welcome { gap: 9px; margin-top: 0; }
  .decision-spotlight { padding: var(--card-pad) 12px; }
  .decision-spotlight .decision-facts { margin-block: 8px; padding-block: 6px; }
  .decision-spotlight .decision-facts > div + div { margin-top: 3px; }
  .decision-spotlight .mt-md { margin-top: 8px; }
  .welcome .avatar-lg { width: 46px; height: 46px; }
  .welcome-line { margin-top: 10px; }
  .welcome-add { padding-inline: 10px; }
  .composer-box { padding: var(--card-pad) 12px; }
  .composer-box .verb-row { gap: 6px; margin-bottom: 8px; }
  .composer-box .verb-pills { flex-wrap: nowrap; }
  .composer-box .composer-textarea { display: block; min-height: 70px; }
  .composer-box .composer-foot { margin-top: 8px; padding-top: 8px; gap: 6px; }
  .composer-box .picker-summary, .insert-chip { min-height: 44px; }
  .assistant-chip span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  input, textarea { font-size: 16px; }
}

.row-wrap > .row-main { flex: 1 1 15rem; }
.row-wrap > .action-cluster { max-width: 100%; }
.row-main .status-tag { white-space: nowrap; }
.issue-row { text-align: left; color: var(--ink); }
.issue-link { flex: none; color: var(--sea); font-weight: 600; }
.resume-row { display: grid; grid-template-columns: minmax(0,1fr); gap: 8px; padding: var(--card-pad) 12px; }
.resume-row .row-main strong, .issue-row strong { font-size: 14.5px; line-height: 1.45; }
.resume-row .row-main small { margin-top: 4px; }
.resume-actions { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 8px; }
.resume-actions > button { justify-self: start; }
.resume-more { display: contents; }
.resume-more summary, .add-options summary { min-height: 44px; padding: 10px 12px; cursor: pointer; color: var(--sea); }
.resume-more > div { grid-column: 1/-1; display: flex; flex-wrap: wrap; background: var(--wash); border-radius: var(--r-sm); }
.resume-more > div button { flex: 1 0 auto; padding-inline: 6px; }
.add-muse-form { width: min(100%, 490px); margin: 4px auto; padding: 18px; }
.add-muse-form .field-grid { margin: 16px 0; gap: 10px; }
.add-muse-form .btn-primary { width: 100%; min-height: 48px; }
.add-muse-form > p { margin: 10px 0 0; }
.add-options { border-block: 1px solid var(--hair); }
.add-options summary { padding-inline: 0; }
.add-options label { margin: 8px 0 12px; }
@media (max-width:699px) {
  html { scroll-padding-bottom: calc(82px + var(--safe-bottom)); }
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
.list-chevron { font-size: 20px; color: var(--ink-2); }
.flat-row > .status-tag { flex: none; white-space: nowrap; }
.result-filters { margin: 8px 0; }
#discussion-section, #schedule-section, #attention-section { scroll-margin-top: 12px; }
@media (max-width: 699px) {
  .work-jump { margin-top: 6px; font-size: 16px; }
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
  .task-filters .pill-btn, .result-filters .pill-btn { padding-inline: 1px; font-size: 12.5px; }
  .flat-row[data-act="select-task"], .flat-row[data-act="select-artifact"] { padding: 12px; gap: 8px; }
  .flat-row[data-act^="select-"] .row-main strong { font-size: 15px; line-height: 1.45; }
  .flat-row[data-act^="select-"] small { margin-top: 4px; }
  .artifact-workspace > [data-act="close-detail"] { margin-left: -8px; }
}

.main-muse .muse-dispatch { margin-top: 12px; width: 100%; overflow-wrap: anywhere; }
.other-muse .inline-row-sm { align-items: flex-start; min-width: 0; }
.notice-tabs { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 4px; margin: 10px 0; }
.notice-tabs button { display:flex; flex-direction:column; gap:2px; min-height:52px; padding: 6px 0; font-size:12.5px; }
.notice-tabs span { font-size: 14px; font-variant-numeric: tabular-nums; }
.task-summary { margin:8px 0; color:var(--ink-2); }
.task-warning { border-left:3px solid var(--amber); padding:6px 12px; }
.diff-item.paragraph { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:4px 8px; padding:6px 12px 12px; }
.segment-choice { grid-column:1; grid-row:1; display:flex; align-items:center; gap:8px; min-height:44px; cursor:pointer; }
.paragraph .btn-ghost { grid-column:2; grid-row:1; padding-inline:4px; }
.paragraph .reading { grid-column:1/-1; font-size:15px; line-height:1.8; }
.paragraph:has(input:checked) { background:var(--wash-gold); border-color:var(--sea); }
.focus-reader { width:min(100%, 680px); margin:auto; padding:0 8px 20px; }
.focus-reader .reading { font-size:16px; line-height:1.9; margin:1.1em 0; }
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
  .artifact-workspace { padding: var(--card-pad) 12px; }
  .artifact-workspace .verb-pills:has([data-act="artifact-sub"]) { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:2px; }
  [data-act="artifact-sub"].pill-btn { padding-inline:2px; font-size:12.5px; white-space:normal; }
  .timeline-time { display:block; margin-bottom:4px; }
  .notice-density { min-width:0; }
}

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
