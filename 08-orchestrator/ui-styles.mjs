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

.template-panel, fieldset { min-width:0; max-width:100%; overflow-wrap:anywhere; }
.template-panel summary, .action-cluster label:has(input[type="radio"]) { display:flex; align-items:center; min-height:44px; cursor:pointer; }
.template-panel { margin-block:8px; }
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
  .home-columns { grid-template-columns: minmax(0, 1.32fr) minmax(210px, 0.92fr); gap: 14px; }
  .split-columns { grid-template-columns: minmax(210px, 0.82fr) minmax(0, 1.42fr); gap: 14px; }
}

/* Mobile (< 700px): Bottom floating 4-tab dock + full touch targets */
@media (max-width: 699px) {
  #omnimuse-root { padding: 0 10px; }
  .home-columns, .split-columns, .brain-grid { grid-template-columns: 1fr; gap: var(--layout-gap); }

  .icon-btn, .assistant-chip, .pill-btn { min-height: 44px; min-width: 44px; }
  .icon-btn { padding: 0 8px; }

  .verb-pills { border-radius: var(--r-md); width: 100%; }
  .pill-btn { flex: 1 1 auto; border-radius: var(--r-btn); }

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
.image-selection { display:inline-block; position:relative; max-width:100%; line-height:0; }
.image-selection .att-preview-img { margin:0; }
.image-selection svg { position:absolute; inset:0; width:100%; height:100%; touch-action:none; cursor:crosshair; }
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

.monogram { display: inline-grid; place-items: center; background: var(--glass-track); color: var(--sea-bright); font-weight: 600; }
.monogram.avatar-lg { font-size: 20px; }
.intro, .composer-box, .decision-spotlight { margin-inline: auto; width: 100%; }
.intro { overflow-wrap: anywhere; }
.composer-foot > div { min-width: 0; }
#composer-submit-btn { flex: none; }
.composer-box .chip-row { margin-top: 8px; }
.composer-box .template-panel, fieldset { min-width:0; max-width:100%; overflow-wrap:anywhere; }
.template-panel summary, .action-cluster label:has(input[type="radio"]) { display:flex; align-items:center; min-height:44px; cursor:pointer; }
.template-panel { margin-block:8px; }
.inline-details { margin-top: 10px; }
.composer-box .inline-details > summary { min-height: 44px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }

@media (max-width: 767px) {
  .decision-spotlight { padding: var(--card-pad) 12px; }
  .decision-spotlight .decision-facts { margin-block: 8px; padding-block: 6px; }
  .decision-spotlight .decision-facts > div + div { margin-top: 3px; }
  .decision-spotlight .mt-md { margin-top: 8px; }
  .composer-box { padding: var(--card-pad) 12px; }
  .composer-box .verb-row { gap: 6px; margin-bottom: 8px; }
  .composer-box .verb-pills { flex-wrap: nowrap; }
  .composer-box .composer-textarea { display: block; min-height: 70px; }
  .composer-box .composer-foot { margin-top: 8px; padding-top: 8px; gap: 6px; }
  .composer-box .picker-summary, .insert-chip { min-height: 44px; }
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

/* {"theme":"glass","surfaceAlpha":8,"subAlpha":19,"frameAlpha":0,"blurPx":15,"saturatePct":170,"ink2Alpha":75,"borderAlpha":10,"specularAlpha":16,"shadowAlpha":40,"shadowBlur":20,"glow1Alpha":18,"glow2Alpha":4,"ribbonAlpha":5,"hueShift":-16,"radiusCard":10,"radiusSub":10,"radiusBtn":24,"cardPad":10,"layoutGap":10,"fontScale":92} */
:root[data-theme="glass"] {
  --bg-base: #0b111c;
  --ink: #f3f6fb;
  --ink-2: rgba(185, 198, 220, 0.75);
  --ink-3: rgba(145, 160, 186, 0.72);
  --surface: rgba(12, 16, 24, 0.08);
  --surface-strong: rgba(12, 16, 24, 0.42);
  --surface-sub: rgba(10, 14, 22, 0.19);
  --frame-bg: rgba(10, 14, 22, 0.00);
  --drawer-bg: rgba(12, 16, 24, 0.46);
  --diff-bg: rgba(9, 13, 20, 0.56);
  --card-border: rgba(255, 255, 255, 0.10);
  --shell-border: rgba(255, 255, 255, 0.15);
  --card-ring: rgba(255, 255, 255, 0.035);
  --card-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16), inset 1px 0 0 rgba(255, 255, 255, 0.06), 0 14px 20px -14px rgba(0, 0, 0, 0.40);
  --frame-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18), 0 18px 26px -16px rgba(0, 0, 0, 0.40);
  --blur: blur(15px) saturate(170%);
  --frame-blur: blur(11px);
  --glow1: rgba(72, 132, 198, 0.18);
  --glow2: rgba(196, 134, 82, 0.04);
  --glow3: rgba(86, 178, 172, 0.10);
  --ribbon-op: 0.05;
  --hue-shift: -16deg;
  --radius-card: 10px;
  --radius-sub: 10px;
  --radius-btn: 999px;
  --card-pad: 10px;
  --layout-gap: 10px;
  --fs-scale: 0.92;
  --divider: rgba(255, 255, 255, 0.09);
  --nav-hover: rgba(255, 255, 255, 0.07);
  --nav-active-bg: rgba(255, 255, 255, 0.13);
  --nav-active-shadow: inset 0 1px 0 rgba(255,255,255,0.16), 0 4px 14px rgba(0,0,0,0.28);
  --btn-bg: rgba(255, 255, 255, 0.08);
  --btn-border: rgba(255, 255, 255, 0.16);
  --btn-primary-bg: rgba(243, 246, 251, 0.92);
  --btn-primary-fg: #0e131c;
  --pill-ok-bg: rgba(56, 204, 152, 0.15);
  --pill-ok-fg: #6ee7bf;
  --pill-warn-bg: rgba(244, 168, 72, 0.17);
  --pill-warn-fg: #f8be6e;
  --pill-info-bg: rgba(112, 168, 255, 0.16);
  --pill-info-fg: #9cc4ff;
  --meter-track: rgba(255, 255, 255, 0.11);
  --meter-fill: linear-gradient(90deg, #f0a848, #e0764a);
  --diff-add-bg: rgba(56, 204, 152, 0.15);
  --diff-add-fg: #84f0cb;
  --avatar-bg: radial-gradient(circle at 32% 28%, rgba(124, 174, 245, 0.45), rgba(24, 38, 66, 0.72));
  --avatar-fg: #e2eeff;
}

/* {"theme":"light","surfaceAlpha":82,"subAlpha":72,"frameAlpha":0,"blurPx":0,"saturatePct":110,"ink2Alpha":90,"borderAlpha":90,"specularAlpha":0,"shadowAlpha":14,"shadowBlur":28,"glow1Alpha":80,"glow2Alpha":72,"ribbonAlpha":0,"hueShift":0,"radiusCard":20,"radiusSub":14,"radiusBtn":24,"cardPad":14,"layoutGap":12,"fontScale":100} */
:root[data-theme="light"] {
  --bg-base: #f6f3ec;
  --ink: #1a1814;
  --ink-2: rgba(92, 87, 79, 0.90);
  --ink-3: #847e74;
  --surface: rgba(255, 255, 255, 0.82);
  --surface-strong: rgba(255, 255, 255, 0.94);
  --surface-sub: rgba(244, 240, 232, 0.72);
  --frame-bg: rgba(255, 255, 255, 0.00);
  --drawer-bg: #fcfaf6;
  --diff-bg: #f3efe6;
  --card-border: rgba(255, 255, 255, 0.90);
  --shell-border: rgba(26, 24, 20, 0.09);
  --card-ring: rgba(26, 24, 20, 0.055);
  --card-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.00), inset 1px 0 0 rgba(255, 255, 255, 0.00), 0 14px 28px -14px rgba(26, 24, 20, 0.14);
  --frame-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.00), 0 18px 34px -16px rgba(26, 24, 20, 0.14);
  --blur: none;
  --frame-blur: none;
  --glow1: rgba(255, 255, 255, 0.80);
  --glow2: rgba(232, 218, 196, 0.72);
  --glow3: rgba(214, 228, 246, 0.44);
  --ribbon-op: 0.00;
  --hue-shift: 0deg;
  --radius-card: 20px;
  --radius-sub: 14px;
  --radius-btn: 999px;
  --card-pad: 14px;
  --layout-gap: 12px;
  --fs-scale: 1.00;
  --divider: rgba(26, 24, 20, 0.07);
  --nav-hover: rgba(26, 24, 20, 0.045);
  --nav-active-bg: #ffffff;
  --nav-active-shadow: 0 1px 4px rgba(26,24,20,0.08), 0 0 0 1px rgba(26,24,20,0.04);
  --btn-bg: rgba(255, 255, 255, 0.88);
  --btn-border: rgba(26, 24, 20, 0.11);
  --btn-primary-bg: #1a1814;
  --btn-primary-fg: #f7f4ee;
  --pill-ok-bg: rgba(54, 136, 99, 0.13);
  --pill-ok-fg: #266549;
  --pill-warn-bg: rgba(201, 134, 24, 0.15);
  --pill-warn-fg: #85540c;
  --pill-info-bg: rgba(46, 99, 230, 0.11);
  --pill-info-fg: #1d4ec7;
  --meter-track: rgba(26, 24, 20, 0.08);
  --meter-fill: linear-gradient(90deg, #d89b2b, #c76b2a);
  --diff-add-bg: rgba(54, 136, 99, 0.14);
  --diff-add-fg: #1f543c;
  --avatar-bg: radial-gradient(circle at 35% 30%, #ffffff, #e6eef9 65%, #cedef5);
  --avatar-fg: #264578;
}

/* {"theme":"dark","surfaceAlpha":82,"subAlpha":72,"frameAlpha":0,"blurPx":14,"saturatePct":120,"ink2Alpha":88,"borderAlpha":9,"specularAlpha":8,"shadowAlpha":58,"shadowBlur":34,"glow1Alpha":26,"glow2Alpha":18,"ribbonAlpha":0,"hueShift":0,"radiusCard":20,"radiusSub":14,"radiusBtn":24,"cardPad":14,"layoutGap":12,"fontScale":100} */
:root[data-theme="dark"] {
  --bg-base: #10131a;
  --ink: #f3f5f8;
  --ink-2: rgba(169, 177, 193, 0.88);
  --ink-3: #7c8496;
  --surface: rgba(26, 30, 40, 0.82);
  --surface-strong: rgba(26, 30, 40, 0.96);
  --surface-sub: rgba(18, 21, 29, 0.72);
  --frame-bg: rgba(20, 24, 34, 0.00);
  --drawer-bg: rgba(26, 30, 40, 0.96);
  --diff-bg: #131720;
  --card-border: rgba(255, 255, 255, 0.09);
  --shell-border: rgba(255, 255, 255, 0.14);
  --card-ring: rgba(255, 255, 255, 0.035);
  --card-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), inset 1px 0 0 rgba(255, 255, 255, 0.03), 0 14px 34px -14px rgba(0, 0, 0, 0.58);
  --frame-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.09), 0 18px 40px -16px rgba(0, 0, 0, 0.58);
  --blur: blur(14px) saturate(120%);
  --frame-blur: blur(10px);
  --glow1: rgba(56, 82, 132, 0.26);
  --glow2: rgba(92, 68, 128, 0.18);
  --glow3: rgba(44, 96, 92, 0.14);
  --ribbon-op: 0.00;
  --hue-shift: 0deg;
  --radius-card: 20px;
  --radius-sub: 14px;
  --radius-btn: 999px;
  --card-pad: 14px;
  --layout-gap: 12px;
  --fs-scale: 1.00;
  --divider: rgba(255, 255, 255, 0.08);
  --nav-hover: rgba(255, 255, 255, 0.06);
  --nav-active-bg: rgba(255, 255, 255, 0.11);
  --nav-active-shadow: inset 0 1px 0 rgba(255,255,255,0.08), 0 4px 14px rgba(0,0,0,0.28);
  --btn-bg: rgba(255, 255, 255, 0.07);
  --btn-border: rgba(255, 255, 255, 0.13);
  --btn-primary-bg: #f3f5f8;
  --btn-primary-fg: #11141b;
  --pill-ok-bg: rgba(62, 196, 143, 0.15);
  --pill-ok-fg: #6ee7b7;
  --pill-warn-bg: rgba(240, 178, 66, 0.16);
  --pill-warn-fg: #fbcf75;
  --pill-info-bg: rgba(114, 162, 255, 0.16);
  --pill-info-fg: #9cc0ff;
  --meter-track: rgba(255, 255, 255, 0.10);
  --meter-fill: linear-gradient(90deg, #f0b242, #e58347);
  --diff-add-bg: rgba(62, 196, 143, 0.14);
  --diff-add-fg: #86efac;
  --avatar-bg: radial-gradient(circle at 35% 30%, #3a4f7c, #243354 70%, #1b253d);
  --avatar-fg: #dce8ff;
}
  /* 獨立環境光影層（hue-rotate 只影響光影色相，不會污染文字與狀態色） */
  .ambient-bg {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
    filter: hue-rotate(var(--hue-shift));
    background:
      radial-gradient(62% 48% at 18% 12%, var(--glow1), transparent 64%),
      radial-gradient(48% 58% at 88% 82%, var(--glow2), transparent 64%),
      radial-gradient(40% 42% at 74% 18%, var(--glow3), transparent 62%);
  }
  .ribbon-arc {
    position: absolute;
    width: 540px;
    height: 190px;
    left: -80px;
    top: 36%;
    transform: rotate(-22deg);
    background: linear-gradient(90deg, transparent 0%, rgba(124, 182, 248, 0.30) 32%, rgba(232, 166, 108, 0.26) 68%, transparent 100%);
    filter: blur(26px);
    opacity: var(--ribbon-op);
  }
  .ribbon-glow {
    position: absolute;
    width: 340px;
    height: 340px;
    right: -60px;
    bottom: -90px;
    border-radius: 999px;
    background: radial-gradient(circle, rgba(212, 146, 92, 0.34), rgba(74, 136, 208, 0.20) 52%, transparent 72%);
    filter: blur(18px);
    opacity: var(--ribbon-op);
  }

  .glass-window-frame {
    position: relative;
    z-index: 1;
    border-radius: calc(var(--radius-card) + 2px);
    margin: 10px;
    background: var(--frame-bg);

    border: 1px solid var(--card-border);
    box-shadow: var(--frame-shadow);
  }
  .app-shell[data-theme="light"] .glass-window-frame,
  .app-shell[data-theme="dark"] .glass-window-frame {
    margin: 0;
    border: 0;
    box-shadow: none;
    background: transparent;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }

  /* Layout */
  .layout {
    position: relative;
    z-index: 1;
    display: grid;
    grid-template-columns: 158px minmax(0, 1fr);
    gap: var(--layout-gap);
    padding: var(--layout-gap);
    min-height: 540px;
  }
  /* Sidebar */
  .sidebar {
    background: var(--surface);
    backdrop-filter: var(--blur);
    -webkit-backdrop-filter: var(--blur);
    border: 1px solid var(--card-border);
    box-shadow: 0 0 0 1px var(--card-ring), var(--card-shadow);
    border-radius: var(--radius-card);
    padding: var(--card-pad) 10px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 2px 8px 14px 8px;
    font-size: calc(14px * var(--fs-scale));
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--ink);
  }
  .nav-list { display:flex; flex-direction:column; gap:4px; }
  .nav-btn {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    border: 0;
    background: transparent;
    color: var(--ink-2);
    font: inherit;
    font-size: calc(12.5px * var(--fs-scale));
    font-weight: 500;
    padding: 8px 10px;
    border-radius: calc(var(--radius-sub) - 2px);
    cursor: pointer;
    text-align: left;
    transition: all 0.14s ease;
  }
  .nav-btn:hover { background: var(--nav-hover); color: var(--ink); }
  .nav-btn.active {
    background: var(--nav-active-bg);
    color: var(--ink);
    font-weight: 600;
    box-shadow: var(--nav-active-shadow);
  }
  .nav-count {
    font-size: calc(10.5px * var(--fs-scale));
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--pill-warn-bg);
    color: var(--pill-warn-fg);
  }

  .sidebar-foot {
    border-top: 1px solid var(--divider);
    padding-top: 10px;
    margin-top: 10px;
  }
  .mini-label {
    font-size: calc(10.5px * var(--fs-scale));
    font-weight: 600;
    color: var(--ink-3);
    padding: 0 8px 6px 8px;
  }
  .agent-chip {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 8px;
    border-radius: calc(var(--radius-sub) - 2px);
    background: var(--surface-sub);
  }
  .agent-name { font-size: calc(12px * var(--fs-scale)); font-weight: 600; color: var(--ink); line-height: 1.2; }
  .agent-sub { font-size: calc(10.5px * var(--fs-scale)); color: var(--pill-ok-fg); line-height: 1.25; }

:root[data-theme] {
  --glass-leaf:var(--surface); --glass-track:var(--surface-sub); --hair:var(--card-border);
  --glass-shadow:0 0 0 1px var(--card-ring),var(--card-shadow);
  --r-lg:var(--radius-card); --r-md:var(--radius-sub); --r-btn:var(--radius-btn);
}
#omnimuse-root { max-width:none; padding:0; }
.app-shell { position:relative; min-height:100dvh; background:var(--bg-base); display:flow-root; }
.ambient-bg { position:fixed; }
.glass-window-frame { min-height:calc(100dvh - 20px); }
.layout { min-height:calc(100dvh - 22px); padding-top:calc(var(--layout-gap) + var(--safe-top)); }
.sidebar { position:sticky; top:var(--layout-gap); height:calc(100dvh - 44px); overflow:auto; }
.brand-logo { width:28px; height:28px; vertical-align:middle; }
.nav-btn,.agent-chip { min-height:44px; }
.agent-chip { border:0; text-align:left; width:100%; overflow-wrap:anywhere; }
.workspace { min-width:0; overflow-wrap:anywhere; }
.toolbar,.tools { display:flex; align-items:center; flex-wrap:wrap; gap:5px; }
.toolbar { justify-content:space-between; margin-bottom:var(--layout-gap); }
.tools { margin-left:auto; }
.mobile-nav,.mobile-mark { display:none; }
.home-columns > section { min-width:0; }
.decision-spotlight h3 { font-size:17px; margin-block:6px; }
.decision-status { color:var(--ink-2); }
.detail-drawer { animation:slide-in .18s ease-out; }
.drawer-panel .section-bar { flex-wrap:nowrap; }
.drawer-panel .section-bar > button { flex:none; }
.drawer-panel .section-bar > div { min-width:0; overflow-wrap:anywhere; }
.drawer-panel .alert-banner { flex-wrap:wrap; }
@media(min-width:960px) {
  .workspace:has(.page-heading) .toolbar { float:right; position:relative; z-index:1; }
  .page-heading { min-height:44px; display:flex; align-items:center; margin-bottom:var(--layout-gap); gap:10px; }
  .page-heading + * { clear:both; }
}
.home-columns { margin-top:var(--layout-gap); }
.home-columns h2 { margin-top:0; }
.btn-primary { background:var(--btn-primary-bg); color:var(--btn-primary-fg); }
.drawer-panel { background:color-mix(in srgb,var(--drawer-bg) 6%,var(--paper)); overscroll-behavior:contain; }
.drawer-panel > * { flex-shrink:0; }
@media (prefers-reduced-motion:no-preference) {
  .drawer-panel { animation:slide-in .18s ease-out; }
  @keyframes slide-in { from { opacity:.5; } }
}
@media(max-width:960px) {
  .home-columns,.brain-grid { grid-template-columns:minmax(0,1fr); }
}
@media(max-width:699px) {
  .sidebar,.desk-only { display:none; }
  .mobile-mark { display:block; }
  .layout { display:block; padding-bottom:calc(80px + var(--safe-bottom)); }
  .app-shell[data-theme="glass"] .glass-window-frame { margin:6px; }
  .mobile-nav { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); position:fixed; z-index:30;
    inset:auto 0 0; background:color-mix(in srgb,var(--paper) 90%,transparent);
    backdrop-filter:var(--blur); -webkit-backdrop-filter:var(--blur); border-top:1px solid var(--card-border);
    padding:5px 4px calc(5px + var(--safe-bottom)); }
  .mobile-nav .nav-btn { padding:4px 0; justify-content:center; gap:2px; font-size:12px; }
  .tools { gap:2px; }
  .tools .icon-btn { padding:0 5px; }
  .home-columns > .glass-card { padding-inline:5px; }
  .home-columns .resume-row { padding-inline:0; border-inline:0; }
}

.glass-window-frame::before { content:""; position:absolute; inset:0; border-radius:inherit;
  backdrop-filter:var(--frame-blur); -webkit-backdrop-filter:var(--frame-blur); pointer-events:none; }
.mobile-agent { display:none; }
.workspace:has(.search-panel) .detail-layout,.detail-list { display:none; }
.detail-drawer { position:fixed; inset:76px 20px 22px auto; width:min(820px,calc(100% - 210px)); overflow:auto;
  z-index:5; border-radius:var(--radius-card); padding:var(--card-pad); background:var(--paper);
  border:1px solid var(--card-border); box-shadow:var(--card-shadow); }
:root[data-columns="wide"] .detail-drawer { max-width:660px; }
:root[data-columns="narrow"] .detail-drawer { max-width:1060px; width:calc(100% - 210px); }
@media(min-width:1050px) {
  .detail-layout { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,2.2fr); gap:var(--layout-gap); }
  :root[data-columns="wide"] .detail-layout { grid-template-columns:minmax(0,1fr) minmax(0,1.5fr); }
  :root[data-columns="narrow"] .detail-layout { grid-template-columns:minmax(240px,25%) minmax(0,1fr); }
  .detail-list { display:block; min-width:0; }
  :root[data-columns] .detail-drawer { position:sticky; top:12px; width:100%; max-width:none; height:calc(100dvh - 100px); }
}
@media(max-width:699px) {
  .mobile-agent { display:flex; align-items:center; gap:6px; color:var(--ink-2); margin-bottom:6px; }
  :root[data-columns] .detail-drawer { inset:68px 6px calc(62px + var(--safe-bottom)); width:auto; }
}
`;
