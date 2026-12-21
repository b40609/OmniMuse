// OmniMuse Design System — iOS HIG Materials + Vaul Sheet + Cupertino Grouped UI
// Strict 4-Tier Elevation:
//   L0 Canvas (calm system backdrop)
//   L1 Navigation Chrome (translucent frosted sidebar / mobile iOS tab bar, 90%+ opacity)
//   L2 Content Cards (high-contrast grouped inset surfaces, zero glass-on-glass mud)
//   L3 Elevated Sheets & Modals (100% opaque solid surface, zero nested backdrop-filter, Vaul-style mobile bottom sheet)
//
// Zero external dependencies, strict SHA-256 CSP, >=44px touch targets, >=16px inputs.

export const UI_CSS = `
:root {
  color-scheme: dark;
  --font-ui: -apple-system, BlinkMacSystemFont, "SF Pro Text", "IBM Plex Sans", "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif;
  --font-code: "SF Mono", "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace;
  --safe-top: env(safe-area-inset-top, 0px);
  --safe-bottom: env(safe-area-inset-bottom, 0px);
  --ios-spring: cubic-bezier(0.32, 0.72, 0, 1);

  /* Unified iOS Cupertino Geometry */
  --r-lg: 16px;
  --r-md: 12px;
  --r-sm: 10px;
  --r-btn: 999px;
  --card-pad: 14px;
  --layout-gap: 12px;
  --fs-scale: 1;

  /* Theme 1 (Default): 靜謐玻璃 — iOS Dark Frosted Material (high readability, zero bleed) */
  --paper: #0b111c;
  --bg-base: #0b111c;
  --ink: #f5f7fb;
  --ink-2: rgba(203, 213, 229, 0.82);
  --ink-3: rgba(154, 168, 192, 0.78);

  /* L1 Chrome & L2 Content Surfaces */
  --sidebar: rgba(17, 23, 35, 0.90);
  --tabbar-bg: rgba(15, 20, 32, 0.94);
  --glass-leaf: rgba(22, 29, 44, 0.92);
  --glass-leaf-hover: rgba(32, 41, 61, 0.96);
  --glass-track: #131a29;
  --glass-pill-on: #263149;
  --glass-btn-bg: rgba(34, 43, 62, 0.92);
  --glass-btn-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.10), 0 2px 8px rgba(0, 0, 0, 0.24);
  --glass-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 8px 24px -10px rgba(0, 0, 0, 0.45);
  --blur: blur(20px) saturate(160%);
  --input-bg: #101624;
  --surface-raised: #222b3f;
  --surface-sub: #1b2335;

  /* L3 Elevated Sheet / Modal — 100% Opaque Solid (prevents WebKit nested backdrop bleed) */
  --drawer-bg: #151c2b;
  --drawer-sub: #1e2638;
  --scrim-bg: rgba(4, 7, 14, 0.68);
  --sheet-shadow: 0 28px 64px -12px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(255, 255, 255, 0.12);
  --grabber: rgba(255, 255, 255, 0.28);

  /* Semantic Palette — iOS Dark System Colors */
  --sea: #4da3ff;
  --sea-bright: #8cc4ff;
  --sea-solid: #0a84ff;
  --sea-solid-fg: #ffffff;
  --sea-hover: #2c94ff;
  --amber: #ffd066;
  --ok: #32d74b;
  --danger: #ff6961;
  --info: #64d2ff;

  --wash: rgba(255, 255, 255, 0.07);
  --wash-gold: rgba(10, 132, 255, 0.18);
  --wash-warm: rgba(255, 159, 10, 0.16);
  --wash-danger: rgba(255, 69, 58, 0.16);
  --wash-ok: rgba(48, 209, 88, 0.16);

  --hair: rgba(255, 255, 255, 0.10);
  --hair-strong: rgba(255, 255, 255, 0.17);
  --divider: rgba(255, 255, 255, 0.09);
  --nav-hover: rgba(255, 255, 255, 0.07);
  --nav-active-bg: rgba(10, 132, 255, 0.20);
  --nav-active-fg: #8cc4ff;
  --nav-active-shadow: inset 0 0 0 1px rgba(10, 132, 255, 0.34);

  --meter-track: rgba(255, 255, 255, 0.12);
  --meter-fill: linear-gradient(90deg, #ff9f0a, #ff6b4a);
  --diff-bg: #111724;
  --diff-add-bg: rgba(48, 209, 88, 0.15);
  --diff-add-fg: #7ce895;

  /* Restrained Ambient Backdrop */
  --glow1: rgba(48, 118, 210, 0.14);
  --glow2: rgba(168, 116, 76, 0.05);
  --glow3: rgba(54, 158, 156, 0.08);
  --ribbon-op: 0.03;
  --hue-shift: -12deg;
}

/* Theme 2: 晨光紙感 — iOS Light Cupertino Grouped System */
:root[data-theme="light"] {
  color-scheme: light;
  --paper: #f2f2f7;
  --bg-base: #f2f2f7;
  --ink: #1c1c1e;
  --ink-2: #52525b;
  --ink-3: #71717a;

  --sidebar: rgba(249, 249, 251, 0.92);
  --tabbar-bg: rgba(249, 249, 251, 0.95);
  --glass-leaf: #ffffff;
  --glass-leaf-hover: #f7f7fa;
  --glass-track: #e5e5ea;
  --glass-pill-on: #ffffff;
  --glass-btn-bg: #ffffff;
  --glass-btn-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
  --glass-shadow: 0 2px 10px -2px rgba(0, 0, 0, 0.06), 0 0 0 1px rgba(60, 60, 67, 0.08);
  --blur: blur(20px) saturate(180%);
  --input-bg: #ffffff;
  --surface-raised: #f4f4f8;
  --surface-sub: #f2f2f7;

  /* 100% Opaque Solid Light Sheet */
  --drawer-bg: #ffffff;
  --drawer-sub: #f2f2f7;
  --scrim-bg: rgba(18, 20, 28, 0.44);
  --sheet-shadow: 0 24px 56px -12px rgba(0, 0, 0, 0.24), 0 0 0 1px rgba(60, 60, 67, 0.12);
  --grabber: rgba(60, 60, 67, 0.28);

  /* iOS Light System Colors */
  --sea: #007aff;
  --sea-bright: #005ecb;
  --sea-solid: #007aff;
  --sea-solid-fg: #ffffff;
  --sea-hover: #0066d6;
  --amber: #a85d00;
  --ok: #1d7a37;
  --danger: #d70015;
  --info: #0066cc;

  --wash: rgba(60, 60, 67, 0.06);
  --wash-gold: rgba(0, 122, 255, 0.12);
  --wash-warm: rgba(255, 149, 0, 0.14);
  --wash-danger: rgba(255, 59, 48, 0.12);
  --wash-ok: rgba(52, 199, 89, 0.14);

  --hair: rgba(60, 60, 67, 0.12);
  --hair-strong: rgba(60, 60, 67, 0.22);
  --divider: rgba(60, 60, 67, 0.12);
  --nav-hover: rgba(60, 60, 67, 0.06);
  --nav-active-bg: rgba(0, 122, 255, 0.12);
  --nav-active-fg: #007aff;
  --nav-active-shadow: none;

  --meter-track: rgba(60, 60, 67, 0.12);
  --meter-fill: linear-gradient(90deg, #ff9500, #e06a2b);
  --diff-bg: #f2f2f7;
  --diff-add-bg: rgba(52, 199, 89, 0.14);
  --diff-add-fg: #18632d;

  --glow1: rgba(0, 122, 255, 0.04);
  --glow2: rgba(255, 255, 255, 0.0);
  --glow3: rgba(0, 0, 0, 0.0);
  --ribbon-op: 0;
  --hue-shift: 0deg;
}

/* Theme 3: 深邃夜幕 — Midnight studio */
:root[data-theme="dark"] {
  color-scheme: dark;
  --paper: #000000;
  --bg-base: #10141e;
  --ink: #f0f2fa;
  --ink-2: #c5ccdc;
  --ink-3: #a4aec4;

  --sidebar: #161c29;
  --tabbar-bg: #171d2b;
  --glass-leaf: #1b2231;
  --glass-leaf-hover: #242e42;
  --glass-track: #121825;
  --glass-pill-on: #313d56;
  --glass-btn-bg: #283249;
  --glass-btn-shadow: none;
  --glass-shadow: 0 8px 26px #05091226;
  --blur: blur(18px) saturate(140%);
  --input-bg: #131a28;
  --surface-raised: #2a354b;
  --surface-sub: #222c40;

  /* Opaque elevated sheet */
  --drawer-bg: #1b2231;
  --drawer-sub: #242e42;
  --scrim-bg: rgba(0, 0, 0, 0.74);
  --sheet-shadow: 0 28px 64px rgba(0, 0, 0, 0.85), 0 0 0 1px rgba(255, 255, 255, 0.12);
  --grabber: rgba(235, 235, 245, 0.30);

  --sea: #a1bbff;
  --sea-bright: #bdd0ff;
  --sea-solid: #9cb8ff;
  --sea-solid-fg: #0e2046;
  --sea-hover: #b6cbff;
  --amber: #f4c88f;
  --ok: #81dbba;
  --danger: #ff9eaa;
  --info: #99cff9;

  --wash: rgba(255, 255, 255, 0.08);
  --wash-gold: #2a3958;
  --wash-warm: #403329;
  --wash-danger: #452837;
  --wash-ok: #1c3a38;

  --hair: #a2b9ed24;
  --hair-strong: #a2b9ed47;
  --divider: #a2b9ed24;
  --nav-hover: #ffffff0a;
  --nav-active-bg: #293958;
  --nav-active-fg: #c3d4ff;
  --nav-active-shadow: none;

  --meter-track: rgba(255, 255, 255, 0.12);
  --meter-fill: linear-gradient(90deg, #ff9f0a, #ff6b4a);
  --diff-bg: #131a28;
  --diff-add-bg: rgba(48, 209, 88, 0.16);
  --diff-add-fg: #7ce895;

  --glow1: #3e579321;
  --glow2: #8360450e;
  --glow3: rgba(0, 0, 0, 0);
  --ribbon-op: 0;
  --hue-shift: 0deg;
}

/* Optional User Accent Overrides */
:root[data-accent="mint"] { --sea: #30d158; --sea-bright: #7ce895; --sea-solid: #28b84c; --wash-gold: rgba(48, 209, 88, 0.16); --nav-active-bg: rgba(48, 209, 88, 0.18); --nav-active-fg: #7ce895; }
:root[data-accent="iris"] { --sea: #bf5af2; --sea-bright: #da8fff; --sea-solid: #af52de; --wash-gold: rgba(191, 90, 242, 0.16); --nav-active-bg: rgba(191, 90, 242, 0.18); --nav-active-fg: #da8fff; }
:root[data-theme="light"][data-accent="mint"] { --sea: #1d7a37; --sea-bright: #145a28; --sea-solid: #248a3d; --nav-active-fg: #1d7a37; }
:root[data-theme="light"][data-accent="iris"] { --sea: #8944ab; --sea-bright: #6e318c; --sea-solid: #8944ab; --nav-active-fg: #8944ab; }
:root[data-surface="dotted"] .app-shell { background-image: radial-gradient(var(--hair) 0.75px, transparent 0.8px); background-size: 18px 18px; }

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
  caret-color: var(--sea);
}

/* Lock background scroll when modal/sheet is active */
body.modal-open {
  overflow: hidden;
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
  -webkit-tap-highlight-color: transparent;
}

code {
  font-family: var(--font-code);
  font-size: 12px;
  padding: 2px 6px;
  border-radius: 6px;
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

/* Subtle themed scrollbars */
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--hair-strong); border-radius: 999px; }

/* ==================== L0 CANVAS & SHELL ==================== */
#omnimuse-root {
  position: relative;
  z-index: 1;
  min-height: 100dvh;
  background: transparent;
  color: var(--ink);
}

.app-shell {
  position: relative;
  min-height: 100dvh;
  background: var(--bg-base);
  display: flow-root;
}

.ambient-bg {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  overflow: hidden;
  filter: hue-rotate(var(--hue-shift));
  background:
    radial-gradient(60% 45% at 15% 8%, var(--glow1), transparent 65%),
    radial-gradient(45% 50% at 88% 85%, var(--glow2), transparent 65%),
    radial-gradient(38% 38% at 75% 15%, var(--glow3), transparent 60%);
}
.ribbon-arc {
  position: absolute;
  width: 540px;
  height: 190px;
  left: -80px;
  top: 34%;
  transform: rotate(-20deg);
  background: linear-gradient(90deg, transparent 0%, rgba(100, 168, 255, 0.24) 35%, rgba(212, 152, 98, 0.18) 68%, transparent 100%);
  filter: blur(32px);
  opacity: var(--ribbon-op);
}
.ribbon-glow {
  position: absolute;
  width: 340px;
  height: 340px;
  right: -60px;
  bottom: -90px;
  border-radius: 999px;
  background: radial-gradient(circle, rgba(196, 138, 92, 0.26), rgba(64, 128, 210, 0.16) 52%, transparent 72%);
  filter: blur(24px);
  opacity: var(--ribbon-op);
}

.glass-window-frame {
  position: relative;
  z-index: 1;
  max-width: 1360px;
  margin: 0 auto;
  min-height: 100dvh;
}

/* ==================== L1 NAVIGATION CHROME ==================== */
.layout {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: 204px minmax(0, 1fr);
  gap: 16px;
  padding: calc(14px + var(--safe-top)) 16px 20px;
  min-height: 100dvh;
  align-items: start;
}

.sidebar {
  position: sticky;
  top: calc(14px + var(--safe-top));
  height: calc(100dvh - 34px - var(--safe-top));
  overflow-y: auto;
  overscroll-behavior: contain;
  background: var(--sidebar);
  backdrop-filter: var(--blur);
  -webkit-backdrop-filter: var(--blur);
  border: 1px solid var(--hair);
  box-shadow: var(--glass-shadow);
  border-radius: var(--r-lg);
  padding: 14px 10px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.brand {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 4px 10px 16px;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--ink);
}
.brand-logo { width: 28px; height: 28px; flex: none; display: block; }

.nav-list { display: flex; flex-direction: column; gap: 4px; }
.nav-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  border: 0;
  background: transparent;
  color: var(--ink-2);
  font: inherit;
  font-size: 13.5px;
  font-weight: 550;
  padding: 8px 10px;
  border-radius: 10px;
  text-align: left;
  transition: background 0.15s ease, color 0.15s ease;
}
.nav-btn-label {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.nav-ico { width: 18px; height: 18px; flex: none; opacity: 0.85; }
.nav-btn:hover { background: var(--nav-hover); color: var(--ink); }
.nav-btn.active {
  background: var(--nav-active-bg);
  color: var(--nav-active-fg);
  font-weight: 650;
  box-shadow: var(--nav-active-shadow);
}
.nav-btn.active .nav-ico { opacity: 1; }

.nav-count {
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--wash-warm);
  color: var(--amber);
  flex: none;
}

.sidebar-foot {
  border-top: 1px solid var(--divider);
  padding-top: 12px;
  margin-top: 12px;
}
.mini-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-3);
  padding: 0 8px 6px;
}
.agent-chip {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 48px;
  padding: 8px 9px;
  border: 1px solid var(--hair);
  border-radius: 12px;
  background: var(--surface-sub);
  text-align: left;
  overflow-wrap: anywhere;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.agent-chip:hover { border-color: var(--hair-strong); background: var(--surface-raised); }
.agent-name { font-size: 13px; font-weight: 650; color: var(--ink); line-height: 1.25; }
.agent-sub { font-size: 11px; color: var(--ok); font-weight: 550; line-height: 1.25; }

/* Workspace & Top Toolbar */
.workspace { min-width: 0; overflow-wrap: anywhere; }
.workspace-bar, .toolbar, .create-options {
  display: flex;
  align-items: center;
  gap: 8px;
}
.workspace-bar { justify-content: space-between; margin-bottom: var(--layout-gap); }
.workspace-bar .icon-btn { width: 44px; padding: 0; position: relative; }
.workspace-bar .create-work { flex: none; white-space: nowrap; border-radius: 12px; }
.create-options { flex-wrap: wrap; padding-block: 8px; }
.mobile-nav, .mobile-agent { display: none; }
.page-heading { min-height: 44px; gap: 10px; }
@media (min-width: 700px) {
  html { scrollbar-gutter: stable; }
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  min-width: 44px;
  padding: 0 12px;
  border-radius: var(--r-btn);
  border: 1px solid var(--hair);
  background: var(--glass-btn-bg);
  box-shadow: var(--glass-btn-shadow);
  color: var(--ink);
  font-size: 13px;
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
  color: var(--sea-bright);
}
.icon-btn svg { width: 16px; height: 16px; flex: none; }

.avatar-svg { width: 32px; height: 32px; border-radius: 999px; flex: none; display: block; object-fit: cover; }
.avatar-lg { width: 46px; height: 46px; border-radius: 999px; }

/* ==================== TYPOGRAPHY ==================== */
h1, h2, h3, p { margin: 0; }
h1 { font-size: 22px; line-height: 1.28; font-weight: 700; letter-spacing: -0.02em; text-wrap: balance; }
h2 { font-size: 16.5px; line-height: 1.35; font-weight: 700; letter-spacing: -0.015em; margin: 20px 0 8px; }
h2:first-child { margin-top: 0; }
h3 { font-size: 14.5px; line-height: 1.4; font-weight: 650; }
.muted { color: var(--ink-2); font-size: 13px; }
.tabular { font-variant-numeric: tabular-nums; }
.reading { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.72; max-width: 72ch; }

/* ==================== ALERTS & TOAST ==================== */
.alert-banner {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 12px 14px;
  border-radius: var(--r-md);
  border: 1px solid rgba(255, 159, 10, 0.34);
  background: var(--wash-warm);
  color: var(--ink);
  margin-bottom: var(--layout-gap);
}
.alert-banner.danger { border-color: rgba(255, 69, 58, 0.38); background: var(--wash-danger); }
.alert-banner.ok { border-color: rgba(10, 132, 255, 0.34); background: var(--wash-gold); }
.alert-body { flex: 1; min-width: 180px; }
.alert-body strong { display: block; font-size: 13.5px; }
.alert-body p { margin: 4px 0 0; font-size: 13px; color: var(--ink-2); }

.toast-slot {
  position: fixed;
  bottom: calc(84px + var(--safe-bottom));
  left: 50%;
  transform: translateX(-50%);
  z-index: 120;
  pointer-events: none;
  max-width: calc(100vw - 24px);
}
.toast-live {
  pointer-events: none;
  padding: 10px 18px;
  border-radius: 999px;
  background: var(--ink);
  color: var(--paper);
  font-size: 13px;
  font-weight: 650;
  width: fit-content;
  max-width: 100%;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.36);
}

/* ==================== L2 GROUPED INSET CARDS ==================== */
.glass-card,
.composer-box,
.decision-spotlight,
.artifact-workspace {
  padding: var(--card-pad) 16px;
  border-radius: var(--r-lg);
  background: var(--glass-leaf);
  border: 1px solid var(--hair);
  box-shadow: var(--glass-shadow);
  min-width: 0;
}
.composer-box { margin-top: var(--layout-gap); }

/* Inside solid drawers, sub-cards sit cleanly on --drawer-sub without redundant heavy shadows */
.drawer-panel .glass-card,
.drawer-panel .composer-box,
.drawer-panel .artifact-workspace {
  background: var(--drawer-sub);
  box-shadow: none;
  border: 1px solid var(--hair);
}
.drawer-panel .flat-row,
.drawer-panel .diff-card,
.drawer-panel .decision-facts {
  background: var(--drawer-sub);
  border: 1px solid var(--hair);
  border-radius: var(--r-md);
}
.drawer-panel .decision-facts { padding: 10px 12px; }

.decision-spotlight {
  border-color: rgba(255, 159, 10, 0.42);
  margin-bottom: var(--layout-gap);
}
.decision-spotlight h3 { font-size: 17px; margin-block: 6px; }
.decision-spotlight .decision-facts { line-height: 1.55; }
.decision-spotlight .btn-secondary[aria-pressed="true"] { color: var(--sea-bright); border-color: var(--sea); background: var(--wash-gold); }
.decision-status { color: var(--ink-2); }
.decision-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 6px;
}

/* Segmented Controls (iOS UISegmentedControl style) */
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
  border-radius: 12px;
  background: var(--glass-track);
  border: 1px solid var(--hair);
}
.pill-btn {
  min-height: 44px;
  min-width: 44px;
  padding: 0 13px;
  border-radius: 9px;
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
  border-color: var(--hair);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.14);
}

.composer-box .verb-pills { flex: 1; }
.composer-box .pill-btn { flex: 1; }
.composer-box .picker-menu { max-width: calc(100vw - 46px); }
.composer-box .picker-summary { overflow-wrap: anywhere; }

/* Custom CSP-safe Picker */
.picker-wrap { position: relative; display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.picker-details { position: relative; }
.picker-summary {
  list-style: none;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 44px;
  padding: 0 14px;
  border-radius: 12px;
  border: 1px solid var(--hair-strong);
  background: var(--surface-sub);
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
  background: var(--drawer-bg);
  box-shadow: var(--sheet-shadow);
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: min(320px, 88vw);
  z-index: 25;
}
.picker-opt {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: 100%;
  min-height: 44px;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: transparent;
  text-align: left;
}
.picker-opt:hover { background: var(--wash); }
.picker-opt[aria-pressed="true"] { background: var(--wash-gold); border-color: var(--sea); }
.picker-opt strong { font-size: 13.5px; }
.picker-opt small { font-size: 12px; color: var(--ink-2); }

/* Form Inputs */
.composer-textarea, .text-input {
  width: 100%;
  padding: 10px 13px;
  border-radius: 11px;
  border: 1px solid var(--hair-strong);
  background: var(--input-bg);
  color: var(--ink);
  display: block;
  transition: border-color 0.15s ease;
}
.composer-textarea:focus, .text-input:focus { border-color: var(--sea); }
.composer-textarea { min-height: 84px; resize: vertical; }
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
  padding: 0 12px;
  border-radius: var(--r-btn);
  border: 1px dashed var(--hair-strong);
  background: transparent;
  color: var(--ink-2);
  font-size: 12.5px;
  font-weight: 600;
}
.insert-chip:hover { border-color: var(--sea); color: var(--sea); }

.composer-foot {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--divider);
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

/* ==================== CUPERTINO BUTTONS (>= 44px) ==================== */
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
  font-size: 13.5px;
  border: 1px solid transparent;
  transition: background 0.15s ease, opacity 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
}
.btn-primary:active:not(:disabled),
.btn-secondary:active:not(:disabled),
[data-act].is-pressed { transform: scale(0.97); opacity: 0.75; }
[data-act][aria-busy="true"] { opacity: 0.6; pointer-events: none; }
.action-cluster .btn-ghost, .action-cluster .btn-secondary { flex: 1 1 auto; white-space: nowrap; }
.asst-more-panel .btn-ghost { width: 100%; white-space: nowrap; justify-content: flex-start; }

.btn-primary {
  background: var(--sea-solid);
  color: var(--sea-solid-fg);
  box-shadow: 0 2px 10px -2px rgba(10, 132, 255, 0.35);
}
.btn-primary:hover:not(:disabled) { background: var(--sea-hover); }

.btn-secondary {
  background: var(--glass-btn-bg);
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
  border-color: rgba(255, 69, 58, 0.34);
}
.btn-danger:hover:not(:disabled) { border-color: var(--danger); }

button:disabled { opacity: 0.42; cursor: not-allowed; }

/* ==================== GRIDS & BRAIN CARDS ==================== */
.home-columns {
  display: grid;
  grid-template-columns: minmax(0, 1.38fr) minmax(0, 1fr);
  gap: 14px;
  margin-top: var(--layout-gap);
  align-items: start;
}
.home-columns > section { min-width: 0; }
.home-columns h2 { margin-top: 0; }

.split-columns {
  display: grid;
  grid-template-columns: minmax(250px, 0.90fr) minmax(0, 1.48fr);
  gap: 14px;
  align-items: start;
}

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
  gap: 10px;
  padding: var(--card-pad) 15px;
  border-radius: var(--r-lg);
  background: var(--glass-leaf);
  border: 1px solid var(--hair);
  box-shadow: var(--glass-shadow);
  text-align: left;
  transition: transform 0.14s ease, border-color 0.14s ease, background 0.14s ease;
}
.brain-card:hover { transform: translateY(-1px); border-color: var(--hair-strong); background: var(--glass-leaf-hover); }
.bc-top { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; width: 100%; }
.bc-title { font-size: 14.5px; font-weight: 700; color: var(--ink); }
.bc-file { font-family: var(--font-code); font-size: 11px; color: var(--ink-3); }
.bc-body { font-size: 12.5px; line-height: 1.55; color: var(--ink-2); }
.bc-foot { display: flex; align-items: center; justify-content: space-between; width: 100%; padding-top: 6px; border-top: 1px solid var(--divider); font-size: 12px; font-weight: 650; color: var(--sea); }

.meter-progress { display: block; width: 100%; height: 6px; margin-top: 8px; border: 0; border-radius: 999px; background: var(--meter-track); overflow: hidden; appearance: none; -webkit-appearance: none; }
.meter-progress::-webkit-progress-bar { background: var(--meter-track); border-radius: 999px; }
.meter-progress::-webkit-progress-value { background: var(--meter-fill); border-radius: 999px; }
.meter-progress::-moz-progress-bar { background: var(--meter-fill); border-radius: 999px; }

/* Status Badges */
.status-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 11.5px;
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
  margin: 10px 0 12px;
  padding: 10px 0;
  border-top: 1px solid var(--divider);
  border-bottom: 1px solid var(--divider);
  font-size: 13px;
}
.decision-facts > div + div { margin-top: 5px; }

.choice-option {
  display: block;
  width: 100%;
  text-align: left;
  padding: 11px 14px;
  margin-bottom: 8px;
  border-radius: var(--r-md);
  border: 1px solid var(--hair);
  background: var(--surface-sub);
  min-height: 48px;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.choice-option:hover { border-color: var(--hair-strong); background: var(--surface-raised); }
.choice-option[aria-pressed="true"] { border-color: var(--sea); background: var(--wash-gold); }
.choice-option strong { display: block; font-size: 14px; }
.choice-option span { display: block; font-size: 12.5px; color: var(--ink-2); margin-top: 2px; }

/* Grouped Inset Lists */
.flat-list { display: flex; flex-direction: column; gap: 8px; }
.flat-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  min-height: 54px;
  padding: 11px 14px;
  border: 1px solid var(--hair);
  border-radius: var(--r-md);
  background: var(--surface-sub);
  text-align: left;
  transition: background 0.15s ease, border-color 0.15s ease;
}
button.flat-row:hover { background: var(--surface-raised); border-color: var(--hair-strong); }
.flat-row[aria-current="true"] { background: var(--wash-gold); border-color: var(--sea); }

.row-main { flex: 1; min-width: 0; }
.row-main strong { display: block; font-size: 14px; overflow-wrap: anywhere; }
.row-main small { display: block; font-size: 12.5px; color: var(--ink-2); margin-top: 2px; overflow-wrap: anywhere; }
.action-cluster { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }

/* ==================== L3 ELEVATED SHEET / DRAWER (100% OPAQUE, ZERO BLEED) ==================== */
.drawer-scrim {
  position: fixed;
  inset: 0;
  z-index: 100;
  background: var(--scrim-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  display: flex;
  justify-content: flex-end;
  align-items: stretch;
  padding: 12px;
}

.drawer-panel {
  width: min(500px, 100%);
  max-height: 100%;
  background: var(--drawer-bg);
  /* Intentionally NO backdrop-filter on .drawer-panel: prevents WebKit double-backdrop transparency bleed */
  border: 1px solid var(--hair-strong);
  border-radius: 20px;
  box-shadow: var(--sheet-shadow);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  overscroll-behavior: contain;
}

.sheet-grabber {
  display: none;
  width: 36px;
  height: 5px;
  border-radius: 999px;
  background: var(--grabber);
  margin: 9px auto 2px;
  flex: none;
}

.drawer-header {
  flex: none;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px 12px;
  background: var(--drawer-bg);
  border-bottom: 1px solid var(--divider);
}
.drawer-header-text { min-width: 0; flex: 1; }
.drawer-header-text h2 { margin: 0; font-size: 17px; line-height: 1.3; }
.drawer-header-text p { margin: 3px 0 0; }

.sheet-close-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid var(--hair);
  background: var(--drawer-sub);
  color: var(--ink);
  font-size: 16px;
  font-weight: 600;
}
.sheet-close-btn:hover { background: var(--surface-raised); border-color: var(--hair-strong); }

.drawer-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: 14px 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.drawer-body > * { flex-shrink: 0; }
.drawer-panel .section-bar { flex-wrap: nowrap; }
.drawer-panel .section-bar > button { flex: none; }
.drawer-panel .section-bar > div { min-width: 0; overflow-wrap: anywhere; }
.drawer-panel .alert-banner { flex-wrap: wrap; }

@media (prefers-reduced-motion: no-preference) {
  .drawer-panel {
    animation: ios-drawer-in 0.28s var(--ios-spring);
  }
  @keyframes ios-drawer-in {
    from { transform: translateX(28px); }
    to { transform: translateX(0); }
  }
}

/* Diff & Code Preview inside Sheets */
.diff-card {
  background: var(--diff-bg);
  border: 1px solid var(--hair);
  border-radius: var(--r-md);
  padding: 12px 14px;
  font-size: 13px;
  line-height: 1.65;
}
.diff-keep { color: var(--ink-2); margin-bottom: 10px; white-space: pre-wrap; }
.diff-add-box {
  background: var(--diff-add-bg);
  color: var(--diff-add-fg);
  padding: 10px 12px;
  border-radius: var(--r-sm);
  font-weight: 550;
  white-space: pre-wrap;
}

/* Lifecycle & Timeline */
.lifecycle-track { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 14px; }
.step-pill {
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 650;
  border: 1px solid var(--hair);
  color: var(--ink-2);
}
.step-pill.done { color: var(--sea); border-color: var(--sea); background: var(--wash-gold); }
.step-pill.active { color: var(--sea-solid-fg); background: var(--sea-solid); border-color: var(--sea-solid); }
.step-pill.blocked { color: var(--amber); background: var(--wash-warm); border-color: var(--amber); }

.timeline-list { list-style: none; margin: 10px 0 0; padding: 0; border-top: 1px solid var(--divider); }
.timeline-list li { padding: 10px 0; border-bottom: 1px solid var(--divider); font-size: 13px; overflow-wrap: anywhere; }
.timeline-time { font-size: 11.5px; font-family: var(--font-code); color: var(--ink-2); margin-right: 8px; }

/* Segments & Diff */
.diff-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--r-md);
  border: 1px solid var(--hair);
  background: var(--surface-sub);
  margin-bottom: 8px;
}
.diff-item input[type="checkbox"] { width: 20px; height: 20px; margin-top: 2px; accent-color: var(--sea); flex: none; }
.home-landscape { display: block; width: 100%; max-height: 60px; color: var(--sea); }
.diff-pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; padding: 10px 0; border-bottom: 1px solid var(--divider); }
.paragraph.located { outline: 2px solid var(--sea); background: var(--wash-gold); }
.paragraph.saved-position { border-color: var(--sea); background: var(--wash-gold); }
.paragraph .flex-grow-0 { min-width: 0; flex: 1; }
.paragraph .btn-ghost { flex: none; }
.inline-details input, .decision-facts input, .flat-row input { min-width: 0; max-width: 100%; }
.diff-del { text-decoration: line-through; color: var(--ink-3); }
.diff-add { color: var(--ok); font-weight: 600; }

.task-summary { margin: 8px 0; color: var(--ink-2); }
.task-warning { padding: 10px 12px; border-radius: var(--r-sm); border: 1px solid rgba(255, 159, 10, 0.36); background: var(--wash-warm); }
.native-intro { padding: 10px 14px; margin: 14px 0; border-radius: var(--r-md); border: 1px solid var(--hair-strong); background: var(--wash-gold); }

.diff-item.paragraph { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 8px; padding: 8px 12px 12px; }
.segment-choice { grid-column: 1; grid-row: 1; display: flex; align-items: center; gap: 8px; min-height: 44px; cursor: pointer; }
.paragraph .btn-ghost { grid-column: 2; grid-row: 1; padding-inline: 6px; }
.paragraph .reading { grid-column: 1 / -1; font-size: 15px; line-height: 1.8; }
.paragraph:has(input:checked) { background: var(--wash-gold); border-color: var(--sea); }

.focus-reader { width: min(100%, 680px); margin: auto; padding: 0 8px 24px; }
.focus-reader .reading { font-size: 16px; line-height: 1.9; margin: 1.1em 0; }
.focus-reader h1 { overflow-wrap: anywhere; }
.focus-tools { position: sticky; top: 0; z-index: 5; background: var(--paper); padding: 8px 0; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--divider); }

/* Search Panel */
.search-panel {
  padding: 12px 14px;
  margin-bottom: var(--layout-gap);
  border-radius: var(--r-lg);
  background: var(--glass-leaf);
  border: 1px solid var(--hair-strong);
  box-shadow: var(--glass-shadow);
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
.onboarding-stage { max-width: 720px; margin: 0 auto; padding: 20px 6px 36px; }
.capability-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: var(--layout-gap);
  margin: 12px 0;
}
.cap-cell {
  padding: 12px 14px;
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
  font-size: 13.5px;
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

.template-panel, fieldset { min-width: 0; max-width: 100%; overflow-wrap: anywhere; }
.template-panel summary, .action-cluster label:has(input[type="radio"]) { display: flex; align-items: center; min-height: 44px; cursor: pointer; }
.template-panel { margin-block: 8px; }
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

.field-grid { display: grid; gap: 10px; margin-top: 8px; }
.field-label { display: flex; flex-direction: column; gap: 5px; font-size: 13px; color: var(--ink-2); }

/* ==================== DETAIL DRAWER (L2 — BELOW L3 MODAL) ==================== */
.workspace:has(.search-panel) .detail-layout, .detail-list { display: none; }
.detail-drawer {
  position: fixed;
  inset: 76px 16px 20px auto;
  width: min(820px, calc(100% - 236px));
  overflow-y: auto;
  overscroll-behavior: contain;
  z-index: 10;
  border-radius: var(--r-lg);
  padding: var(--card-pad) 16px;
  background: var(--drawer-bg);
  border: 1px solid var(--hair-strong);
  box-shadow: var(--sheet-shadow);
}
:root[data-columns="wide"] .detail-drawer { max-width: 660px; }
:root[data-columns="narrow"] .detail-drawer { max-width: 1060px; width: calc(100% - 236px); }
@media (min-width: 1050px) {
  .detail-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2.2fr); gap: 14px; }
  :root[data-columns="wide"] .detail-layout { grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr); }
  :root[data-columns="narrow"] .detail-layout { grid-template-columns: minmax(240px, 25%) minmax(0, 1fr); }
  .detail-list { display: block; min-width: 0; }
  :root[data-columns] .detail-drawer {
    position: sticky;
    top: 14px;
    width: 100%;
    max-width: none;
    height: calc(100dvh - 104px);
    background: var(--glass-leaf);
    box-shadow: var(--glass-shadow);
  }
}

/* ==================== LAYOUT HELPERS ==================== */
.flex-grow { flex: 1; min-width: 200px; }
.flex-grow-sm { flex: 1; min-width: 180px; }
.flex-grow-0 { flex: 1; min-width: 0; }
.row-wrap { flex-wrap: wrap; }
.row-start { flex-wrap: wrap; align-items: flex-start; }
.row-col { flex-direction: column; align-items: stretch; }
.row-col-start { flex-direction: column; }
.inline-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.inline-row-sm { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 200px; }
.head-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-bottom: 12px; border-bottom: 1px solid var(--divider); }
.head-brand { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 16px; }
.grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: var(--layout-gap); }
.mt-0 { margin-top: 0; }
.mt-xs { margin-top: 4px; }
.mt-sm { margin-top: 8px; }
.mt-md { margin-top: 12px; }
.mt-lg { margin-top: 16px; }
.mb-sm { margin-bottom: 8px; }
.mb-md { margin-bottom: 14px; }
.my-sm { margin: 8px 0; }
.my-md { margin: 12px 0; }
.my-lg { margin: 14px 0 18px; }
.block-label { display: block; margin-bottom: 5px; }
.txt-strong-sm { font-size: 13px; font-weight: 600; }
.txt-lg { font-size: 16px; }
.txt-amber { color: var(--amber); font-weight: 700; }
.max-220 { max-width: 220px; }
.max-240 { max-width: 240px; }
.team-progress { margin: 16px 0; overflow-wrap: anywhere; }
.team-check { margin-top: 12px; padding: 12px 14px 2px; border-radius: 12px; background: var(--surface-sub,var(--glass-track)); }
.team-check p { margin-top: 4px; }
.team-progress .team-reference { padding-bottom: 10px; margin-top: 8px; }
.team-reference textarea { display: block; width: 100%; resize: vertical; font: inherit; font-size: 16px; color: inherit; background: var(--input-bg); border: 1px solid var(--sea-solid); padding: 10px; border-radius: 10px; margin: 8px 0; }
.team-lead, .team-outcome { text-align: center; margin-top: 12px; font-weight: 600; }
.team-branches { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,195px),1fr)); gap: 10px; position: relative; margin: 18px 0; }
.team-branches::before, .team-branches::after { content: ""; position: absolute; left: 50%; height: 18px; border-left: 1px solid var(--sea-solid); }
.team-branches::before { bottom: 100%; }
.team-branches::after { top: 100%; }
.team-progress details { min-width: 0; padding: 0 14px; border-radius: 14px; background: var(--surface-sub,var(--glass-track)); }
.team-progress details[open] { box-shadow: inset 0 0 0 1px var(--sea-solid); }
.team-progress summary b, .team-progress small { display: block; font-size: 13px; margin-top: 6px; font-weight: 500; }
.team-progress small { padding-bottom: 10px; }
.team-roster { margin: 16px 0; }
.team-roster summary { min-height: 44px; padding: 12px 0; cursor: pointer; }
.team-progress summary { min-height: 44px; padding: 12px 0; cursor: pointer; }
.team-progress summary span { margin-left: 10px; font-size: 13px; }
.team-progress p { margin: 0; padding-bottom: 10px; }
.friend-panel .glass-card { padding: 18px; margin-bottom: 16px; overflow-wrap: anywhere; }
.friend-panel label, #inspection-view:not([hidden]) { display: grid; gap: 8px; margin: 16px 0; }
.friend-panel fieldset { border: 0; padding: 0; margin: 16px 0; min-width: 0; }
.friend-panel .friend-choice {
  display: flex; align-items: center; min-height: 44px; padding: 8px 12px;
  margin: 6px 0; border-radius: 10px; cursor: pointer; background: var(--surface-sub, var(--glass-track));
}
.friend-choice:has(:checked) { box-shadow: inset 0 0 0 2px var(--sea-solid); }
.friend-choice input { flex: 0 0 18px; height: 18px; width: 18px; }
.friend-panel textarea {
  width: 100%; min-width: 0; min-height: 44px; font: inherit; font-size: 16px;
  color: inherit; background: transparent; border: 1px solid currentColor;
  border-radius: 10px; padding: 10px;
}
.friend-panel textarea { min-height: 88px; resize: vertical; }
.friend-panel p { white-space: pre-wrap; line-height: 1.65; }
.friend-panel .section-bar { flex-wrap: wrap; }
.image-selection { display: inline-block; position: relative; max-width: 100%; line-height: 0; }
.image-selection .att-preview-img { margin: 0; }
.image-selection svg { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; cursor: crosshair; }
.att-preview-img { max-width: 100%; max-height: 240px; border-radius: var(--r-md); display: block; margin: 8px 0; }

.decision-facts, .artifact-workspace { min-width: 0; overflow-wrap: anywhere; }
.desktop-layout, .open-version { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.desktop-layout { margin-bottom: 10px; }
.desktop-layout details { margin: 0; }
.open-version { min-width: 0; flex-wrap: nowrap; }
.open-version .pill-btn { max-width: 24ch; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.open-version .btn-ghost { min-width: 44px; }
.monogram { display: inline-grid; place-items: center; background: var(--wash-gold); color: var(--sea-bright); font-weight: 700; }
.monogram.avatar-lg { font-size: 20px; }
.intro, .composer-box, .decision-spotlight { margin-inline: auto; width: 100%; }
.intro { overflow-wrap: anywhere; }
.composer-foot > div { min-width: 0; }
#composer-submit-btn { flex: none; }
.composer-box .chip-row { margin-top: 8px; }
.composer-box .template-panel, fieldset { min-width: 0; max-width: 100%; overflow-wrap: anywhere; }
.composer-box .inline-details > summary { min-height: 44px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }

.row-wrap > .row-main { flex: 1 1 15rem; }
.row-wrap > .action-cluster { max-width: 100%; }
.row-main .status-tag { white-space: nowrap; }
.issue-row { text-align: left; color: var(--ink); }
.issue-link { flex: none; color: var(--sea); font-weight: 600; }
.resume-row { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 12px 14px; }
.resume-row .row-main strong, .issue-row strong { font-size: 14.5px; line-height: 1.45; }
.resume-row .row-main small { margin-top: 4px; }
.resume-actions { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; }
.resume-actions > button { justify-self: start; }
.resume-more { display: contents; }
.resume-more summary, .add-options summary { min-height: 44px; padding: 10px 12px; cursor: pointer; color: var(--sea); }
.resume-more > div { grid-column: 1 / -1; display: flex; flex-wrap: wrap; background: var(--wash); border-radius: var(--r-sm); }
.resume-more > div button { flex: 1 0 auto; padding-inline: 6px; }
.add-muse-form { width: min(100%, 490px); margin: 4px auto; padding: 18px; }
.add-muse-form .field-grid { margin: 16px 0; gap: 10px; }
.add-muse-form .btn-primary { width: 100%; min-height: 48px; }
.add-muse-form > p { margin: 10px 0 0; }
.add-options { border-block: 1px solid var(--divider); }
.add-options summary { padding-inline: 0; }
.add-options label { margin: 8px 0 12px; }

.work-jump { display: block; min-height: 44px; padding: 0; border: none; text-align: left; color: var(--ink); background: none; }
.work-jump:hover { color: var(--sea); }
.list-tools { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; margin-bottom: 8px; }
.list-tools .btn-ghost:first-child { padding-left: 0; }
.list-chevron { font-size: 20px; color: var(--ink-2); }
.flat-row > .status-tag { flex: none; white-space: nowrap; }
.result-filters { margin: 8px 0; }
#discussion-section, #schedule-section, #attention-section { scroll-margin-top: 12px; }
.main-muse .muse-dispatch { margin-top: 12px; width: 100%; overflow-wrap: anywhere; }
.other-muse .inline-row-sm { align-items: flex-start; min-width: 0; }
.notice-tabs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; margin: 10px 0; }
.notice-tabs button { display: flex; flex-direction: column; gap: 2px; min-height: 52px; padding: 6px 0; font-size: 12.5px; }
.notice-tabs span { font-size: 14px; font-variant-numeric: tabular-nums; }

/* ==================== TABLET (700px - 960px) ==================== */
@media (min-width: 700px) {
  :root[data-columns="narrow"] .split-columns { grid-template-columns: minmax(210px, 28%) minmax(0, 1fr); }
  :root[data-columns="wide"] .split-columns { grid-template-columns: minmax(210px, 48%) minmax(0, 1fr); }
}
@media (max-width: 960px) {
  .home-columns, .brain-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (min-width: 700px) and (max-width: 920px) {
  .layout { grid-template-columns: 176px minmax(0, 1fr); gap: 12px; padding: 12px; }
  .split-columns { grid-template-columns: minmax(210px, 0.82fr) minmax(0, 1.42fr); gap: 12px; }
}

/* ==================== MOBILE (< 700px): iOS TAB BAR + VAUL BOTTOM SHEET ==================== */
@media (max-width: 699px) {
  html { scroll-padding-bottom: calc(72px + var(--safe-bottom)); }
  .sidebar, .desk-only { display: none; }

  .mobile-agent { display: flex; align-items: center; gap: 6px; color: var(--ink-2); margin-bottom: 8px; }

  .layout {
    display: block;
    padding: calc(16px + var(--safe-top)) 16px calc(76px + var(--safe-bottom));
    min-height: 100dvh;
  }
  .home-columns > .glass-card { padding-inline: 10px; }
  .home-columns .resume-row { padding-inline: 0; border-inline: 0; border-radius: 0; background: transparent; }

  .workspace-bar { margin-bottom: 10px; }
  .workspace-bar .desk-only { display: none; }

  /* Native Vaul / iOS Bottom Sheet (L3, z-index 100 — 100% opaque, covers tab bar cleanly) */
  .drawer-scrim {
    align-items: flex-end;
    justify-content: center;
    padding: 0;
  }
  .drawer-panel {
    width: 100%;
    max-width: 100%;
    max-height: 90dvh;
    border-radius: 24px 24px 0 0;
    border-left: 0;
    border-right: 0;
    border-bottom: 0;
  }
  .sheet-grabber { display: block; }
  .drawer-header { padding: 8px 16px 12px; }
  .drawer-body { padding: 14px 16px calc(22px + var(--safe-bottom)); }

  @media (prefers-reduced-motion: no-preference) {
    .drawer-panel {
      animation: ios-sheet-up 0.32s var(--ios-spring);
    }
    @keyframes ios-sheet-up {
      from { transform: translateY(48px); }
      to { transform: translateY(0); }
    }
  }

  /* Mobile Detail View */
  :root[data-columns] .detail-drawer {
    position: fixed;
    inset: calc(64px + var(--safe-top)) 8px calc(70px + var(--safe-bottom)) 8px;
    width: auto;
    max-width: none;
    border-radius: 18px;
    z-index: 15;
  }

  /* Mobile Component Refinements */
  .home-columns, .split-columns, .brain-grid { grid-template-columns: 1fr; gap: var(--layout-gap); }
  .verb-pills { width: 100%; }
  .pill-btn { flex: 1 1 auto; }
  .decision-spotlight { padding: 14px 14px; }
  .composer-box { padding: 12px; }
  .composer-box .verb-pills { flex-basis: 100%; flex-wrap: nowrap; }
  .composer-box .verb-pills .pill-btn { padding-inline: 4px; white-space: nowrap; }
  .composer-box .picker-wrap { width: 100%; display: grid; grid-template-columns: auto minmax(0, 1fr); }
  .composer-box .picker-details { min-width: 0; }
  .composer-box .picker-details[open] { grid-column: 1 / -1; }
  .composer-box .picker-wrap:has(details[open]) > span { display: none; }
  .composer-box .picker-summary { display: flex; justify-content: space-between; width: 100%; align-items: center; }
  .composer-box .picker-menu { left: auto; right: 0; min-width: 0; width: 100%; }
  .composer-box .picker-opt { overflow-wrap: anywhere; }
  .composer-box .composer-textarea { min-height: 76px; }
  .composer-foot > button { flex: none; }
  .quick-phrases { margin-top: 0; }
  .task-filters, .result-filters { display: grid; width: 100%; gap: 2px; }
  .task-filters { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .result-filters { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .task-filters .pill-btn, .result-filters .pill-btn { padding-inline: 2px; font-size: 12px; }
  .flat-row[data-act="select-task"], .flat-row[data-act="select-artifact"] { padding: 12px; gap: 8px; }
  .flat-row[data-act^="select-"] .row-main strong { font-size: 15px; line-height: 1.45; }
  .artifact-workspace { padding: 14px 12px; }
  .artifact-workspace > [data-act="close-detail"] { margin-left: -6px; }
  .artifact-workspace .verb-pills:has([data-act="artifact-sub"]) { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 2px; }
  [data-act="artifact-sub"].pill-btn { padding-inline: 2px; font-size: 12.5px; white-space: normal; }
  .other-muse > .inline-row-sm, .other-muse > .action-cluster, .other-muse > .action-cluster > details { flex-basis: 100%; width: 100%; }
  .other-muse .inline-row-sm .row-main { width: 0; }
  .main-muse .inline-row { align-items: flex-start; }
  .main-muse .inline-row .flex-grow-sm { min-width: 0; }
  .main-muse .inline-row strong { width: 100%; overflow-wrap: anywhere; }
  .timeline-time { display: block; margin-bottom: 4px; }
  .notice-density { min-width: 0; }
  .add-muse-form { padding: 6px; border: none; background: transparent; box-shadow: none; }
  .resume-actions > button { justify-self: stretch; }
  .row-wrap > .row-main { flex-basis: 100%; }
  .section-bar { flex-wrap: wrap; }
  .work-jump { margin-top: 6px; font-size: 16px; }
}

/* ==================== ACCESSIBILITY: REDUCED TRANSPARENCY & MOTION ==================== */
@media (prefers-reduced-transparency: reduce) {
  .sidebar, .mobile-nav, .drawer-scrim {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }
  :root, :root[data-theme="glass"] {
    --sidebar: #111723;
    --tabbar-bg: #101622;
    --glass-leaf: #182032;
  }
  :root[data-theme="light"] {
    --sidebar: #f9f9fb;
    --tabbar-bg: #f9f9fb;
    --glass-leaf: #ffffff;
  }
  :root[data-theme="dark"] {
    --sidebar: #161c29;
    --tabbar-bg: #171d2b;
    --glass-leaf: #1b2231;
  }
}

@supports not (backdrop-filter: blur(10px)) {
  .sidebar { background: var(--drawer-bg); }
  .mobile-nav { background: var(--drawer-bg); }
}

/* iOS Standalone PWA Top Safe-Area Buffer */
@supports (-webkit-touch-callout: none) {
  @media (display-mode: standalone) {
    .app-shell::before {
      content: "";
      position: fixed;
      inset: 0 0 auto 0;
      height: var(--safe-top);
      background: var(--paper);
      z-index: 40;
      pointer-events: none;
    }
  }
}

/* Theme 0 (Default): 暖光毛絨 — unslop warm paper & ink ramp, single navy accent, zero colored glows */
:root[data-theme="warm"] {
  color-scheme: light;
  --font-display: "Noto Serif TC", "Source Han Serif TC", "PMingLiU", "Songti TC", Georgia, serif;
  --ease-unslop: cubic-bezier(0.22, 1, 0.36, 1);

  --paper: #f7f4ee;
  --bg-base: #f7f4ee;
  --ink: #1f1b16;
  --ink-2: #5e554a;
  --ink-3: #7b7266;

  --sidebar: #f7f4ee;
  --tabbar-bg: #f7f4ee;
  --glass-leaf: #fdfbf7;
  --glass-leaf-hover: #f5f0e7;
  --glass-track: #efe9df;
  --glass-pill-on: #fdfbf7;
  --glass-btn-bg: #fdfbf7;
  --glass-btn-shadow: 0 1px 2px rgba(31, 27, 22, 0.05);
  --glass-shadow: 0 1px 2px rgba(31, 27, 22, 0.04), 0 0 0 1px rgba(31, 27, 22, 0.08);
  --input-bg: #fdfbf7;
  --surface-raised: #efe9df;
  --surface-sub: #f1ece3;

  --drawer-bg: #fdfbf7;
  --drawer-sub: #efe9df;
  --scrim-bg: rgba(31, 27, 22, 0.38);
  --sheet-shadow: 0 8px 32px rgba(31, 27, 22, 0.14), 0 0 0 1px rgba(31, 27, 22, 0.08);
  --grabber: rgba(31, 27, 22, 0.22);

  --sea: #1e47b8;
  --sea-bright: #163a99;
  --sea-solid: #1e47b8;
  --sea-solid-fg: #fdfbf7;
  --sea-hover: #183b9c;
  --amber: #a15207;
  --ok: #15803d;
  --danger: #b91c1c;
  --info: #1e47b8;

  --wash: rgba(31, 27, 22, 0.05);
  --wash-gold: rgba(30, 71, 184, 0.08);
  --wash-warm: rgba(161, 82, 7, 0.10);
  --wash-danger: rgba(185, 28, 28, 0.08);
  --wash-ok: rgba(21, 128, 61, 0.10);

  --hair: rgba(31, 27, 22, 0.08);
  --hair-strong: rgba(31, 27, 22, 0.14);
  --divider: rgba(31, 27, 22, 0.08);
  --nav-hover: rgba(31, 27, 22, 0.05);
  --nav-active-bg: #eae3d7;
  --nav-active-fg: #1f1b16;
  --nav-active-shadow: none;

  --meter-track: rgba(31, 27, 22, 0.09);
  --meter-fill: #1e47b8;
  --diff-bg: #efe9df;
  --diff-add-bg: rgba(21, 128, 61, 0.10);
  --diff-add-fg: #15803d;

  --glow1: rgba(0, 0, 0, 0);
  --glow2: rgba(0, 0, 0, 0);
  --glow3: rgba(0, 0, 0, 0);
  --ribbon-op: 0;
  --hue-shift: 0deg;

  /* Nested radius system: panel 16, card 16, control 10-12, tag 6 */
  --r-lg: 16px;
  --r-md: 12px;
  --r-sm: 8px;
  --r-btn: 10px;
}

:root[data-theme="warm"] {
  line-break: strict;
}
:root[data-theme="warm"] h1,
:root[data-theme="warm"] h2 {
  font-family: var(--font-display);
  font-weight: 700;
  letter-spacing: -0.01em;
  text-wrap: balance;
}
:root[data-theme="warm"] .btn-primary,
:root[data-theme="warm"] .btn-secondary,
:root[data-theme="warm"] .btn-ghost,
:root[data-theme="warm"] .btn-danger {
  border-radius: 10px;
  box-shadow: none;
  transition: color 140ms var(--ease-unslop), background-color 140ms var(--ease-unslop), border-color 140ms var(--ease-unslop), opacity 140ms var(--ease-unslop), transform 140ms var(--ease-unslop);
}
:root[data-theme="warm"] .btn-primary {
  background: var(--sea-solid);
  color: var(--sea-solid-fg);
  border: 1px solid transparent;
}
:root[data-theme="warm"] .btn-secondary {
  background: var(--glass-leaf);
  color: var(--ink);
  border: 1px solid var(--hair-strong);
}
:root[data-theme="warm"] .btn-primary:active,
:root[data-theme="warm"] .btn-secondary:active,
:root[data-theme="warm"] .today-resume-card:active {
  transform: scale(0.98);
}
:root[data-theme="warm"] .status-tag {
  border-radius: 6px;
  font-weight: 500;
  letter-spacing: 0;
}
:root[data-theme="warm"] .nav-count {
  background: var(--surface-raised);
  color: var(--ink-2);
  border-radius: 6px;
  font-weight: 500;
}
:root[data-theme="warm"] .ambient-bg {
  display: none;
}
@media (prefers-reduced-transparency: reduce) {
  :root[data-theme="warm"] { --sidebar: #f7f4ee; --tabbar-bg: #f7f4ee; --glass-leaf: #fdfbf7; }
}

/* ==================== UNSLOP MOBILE A1-A3: QUIET CHROME, 4PX GRID, ZERO EMOJI ==================== */

.today-hero-bar { display: none; }

@media (max-width: 699px) {
  /* Hide the noisy 5-button desktop toolbar on ALL mobile tabs; each tab has one clean header row */
  .workspace-bar { display: none; }

  /* Full-height mobile detail drawer cleanly filling the viewport */
  :root[data-columns] .app-shell[data-detail="1"] .detail-drawer {
    inset: calc(12px + var(--safe-top)) 12px calc(72px + var(--safe-bottom)) 12px;
  }
  .artifact-workspace [data-act="close-detail"] svg {
    width: 18px;
    height: 18px;
    flex: none;
    display: inline-block;
  }

  /* Today Header (calm context, zero greeting slop, zero extra buttons) */
  .today-hero-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin: 0 0 12px;
  }
  .today-brand {
    display: flex;
    align-items: center;
    gap: 8px;
    font-family: var(--font-ui);
    font-size: clamp(18px, 5.4vw, 22px);
    letter-spacing: -0.03em;
    font-weight: 700;
    line-height: 1;
    margin: 0;
    white-space: nowrap;
    color: var(--ink);
  }
  .today-brand .brand-logo { width: 1.15em; height: 1.15em; object-fit: contain; }
  .today-avatar-btn {
    flex: none;
    isolation: isolate;
    min-width: 44px;
    min-height: 44px;
    padding: 2px 0;
    border: 0;
    background: transparent;
    border-radius: 999px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }
  .today-face {
    display: grid;
    position: relative;
    border-radius: 50%;
    box-shadow: 0 0 0 2px var(--paper);
  }
  .today-face + .today-face { margin-left: 6px; }
  .today-face:first-child { z-index: 2; }
  .today-face:nth-child(2) { z-index: 1; }
  .today-avatar-btn .avatar-svg {
    width: 40px;
    height: 40px;
    border-radius: 999px;
    border: 1px solid var(--hair-strong);
    object-fit: cover;
    background: var(--surface-raised);
  }
  .today-avatar-btn img.avatar-svg {
    display: block;
  }
  .today-avatar-btn .monogram {
    display: inline-grid;
    place-items: center;
    font-size: 15px;
    font-weight: 600;
  }
  .today-avatar-btn .avatar-more {
    display: grid;
    place-items: center;
    color: var(--ink-2);
    background: var(--surface-sub);
    font: 600 14px/1 var(--font-ui);
    font-variant-numeric: tabular-nums;
  }
  .asst-card[data-assistant], .team-roster { scroll-margin-top: 12px; }
  .avatar-dot {
    position: absolute;
    right: 0;
    bottom: 0;
    z-index: 3;
    width: 10px;
    height: 10px;
    border-radius: 999px;
    border: 2px solid var(--paper);
    background: var(--ink-3);
  }
  .avatar-dot.live { background: #16a34a; }
  .avatar-dot.idle { background: #d97706; }

  /* Focus Decision Card — single quiet white sheet, 20px padding, 16px radius */
  .today-focus-card {
    padding: 20px;
    border-radius: 16px;
    background: var(--glass-leaf);
    border: 1px solid var(--hair);
    box-shadow: var(--glass-btn-shadow);
    margin-bottom: 24px;
  }
  .today-focus-card .decision-head {
    margin-bottom: 12px;
    align-items: center;
  }
  .today-focus-card .decision-head .muted {
    font-size: 12px;
    color: var(--ink-3);
  }
  .focus-title {
    font-family: var(--font-display, var(--font-ui));
    font-size: 20px;
    font-weight: 700;
    line-height: 1.4;
    margin: 0 0 8px;
    color: var(--ink);
    text-wrap: balance;
  }
  .focus-sub {
    font-size: 14px;
    line-height: 1.55;
    color: var(--ink-2);
    margin: 0 0 20px;
  }
  .focus-cta-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    margin-bottom: 4px;
  }
  .focus-cta-row.stacked {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }
  .focus-pill {
    min-height: 44px;
    padding: 10px 16px;
    font-size: 14px;
    font-weight: 500;
    border-radius: 10px;
    justify-content: center;
    text-align: center;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }
  .focus-cta-row.stacked .focus-pill {
    width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .focus-more {
    margin-top: 12px;
    border-top: 1px solid var(--divider);
    padding-top: 4px;
  }
  .focus-more > summary {
    min-height: 44px;
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-2);
    display: flex;
    align-items: center;
  }
  .focus-more .decision-facts {
    margin-top: 8px;
    margin-bottom: 12px;
  }

  /* Resume List — crisp single-line cards */
  .today-resume-wrap .section-bar {
    margin: 0 0 12px;
  }
  .today-resume-wrap .section-bar h2 {
    font-size: 16px;
    font-weight: 600;
    font-family: var(--font-ui);
    color: var(--ink-2);
    letter-spacing: 0;
    margin: 0;
  }
  .today-resume-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .today-resume-item { position: relative; }
  .today-resume-item .resume-more > summary {
    position: absolute;
    top: 4px;
    right: 4px;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    list-style: none;
  }
  .today-resume-item .resume-more > summary::-webkit-details-marker { display: none; }
  .today-resume-item .resume-more > summary svg { width: 20px; height: 20px; }
  .today-resume-item .resume-more > div { margin-top: 4px; }
  .today-resume-card {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
    width: 100%;
    min-height: 56px;
    padding: 12px 16px;
    border-radius: 12px;
    border: 1px solid var(--hair);
    background: var(--glass-leaf);
    box-shadow: var(--glass-btn-shadow);
    color: var(--ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color 140ms var(--ease-unslop), transform 140ms var(--ease-unslop);
  }
  .today-resume-card:active {
    background: var(--glass-leaf-hover);
  }
  .today-resume-item:has(.resume-more) .resume-title { padding-right: 36px; }
  .today-resume-item .resume-meta { min-width: 0; flex-wrap: wrap; }
  .resume-title {
    flex: 1 1 auto;
    min-width: 0;
    font-size: 14.5px;
    font-weight: 500;
    line-height: 1.4;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .resume-title .status-tag {
    vertical-align: middle;
    margin-left: 6px;
    font-size: 11px;
    padding: 1px 6px;
  }
  .resume-meta {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex: none;
    font-size: 13px;
    color: var(--ink-2);
    white-space: nowrap;
  }
  .resume-meta .avatar-svg {
    width: 24px;
    height: 24px;
    border-radius: 999px;
    border: 1px solid var(--hair);
    object-fit: cover;
    display: block;
  }
  .resume-worker {
    max-width: 6em;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .resume-time {
    color: var(--ink-3);
    font-size: 12px;
  }

  .today-more-section {
    margin-top: 16px;
    border: 1px solid var(--hair);
    border-radius: 12px;
    background: var(--glass-leaf);
    padding: 0 16px;
  }
  .today-more-section > summary {
    min-height: 48px;
    display: flex;
    align-items: center;
    font-size: 14px;
    font-weight: 500;
    color: var(--ink-2);
  }
  .today-more-section > .glass-card {
    box-shadow: none;
    border: 0;
    padding: 4px 0 12px;
    background: transparent;
  }

  /* The middle control opens the composer. Only the four destinations have a current state. */
  .mobile-nav {
    --nav-highlight: var(--sea-bright);
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    position: fixed;
    z-index: 30;
    inset: auto 0 0;
    padding: 0 4px var(--safe-bottom);
    background: var(--tabbar-bg);
    border-top: 1px solid var(--divider);
  }
  :root[data-theme="warm"] .mobile-nav {
    --nav-highlight: var(--sea);
    background: var(--glass-leaf);
  }
  .mobile-nav .nav-btn, .mobile-create {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    min-width: 0;
    min-height: 59px;
    background: transparent;
    box-shadow: none;
    border: 0;
    border-radius: 8px;
    padding: 4px 0;
    font-size: 12px;
    line-height: 16px;
    font-weight: 550;
    color: var(--ink-2);
  }
  .mobile-nav .nav-btn-label, .mobile-create { flex-direction: column; gap: 4px; }
  .mobile-nav .nav-ico { width: 24px; height: 24px; opacity: 1; }
  .mobile-nav .nav-ico svg { display: block; width: 100%; height: 100%; }
  .mobile-nav .nav-btn.active, .mobile-create {
    color: var(--nav-highlight);
    font-weight: 700;
  }
  .mobile-nav .nav-btn.active svg { fill: color-mix(in srgb, currentColor 12%, transparent); }
  .mobile-create .nav-plus {
    border-radius: 7px;
    background: var(--sea-solid);
    color: var(--sea-solid-fg);
  }
  .mobile-create .nav-plus svg { stroke-width: 2.2; }
  .mobile-nav button:active { background: var(--nav-hover); }

  /* A2 Mobile Task Chat & Result Card */
  .detail-mobile-chat .chat-top-row {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 16px;
  }
  .detail-mobile-chat .chat-top-row .avatar-svg {
    width: 40px;
    height: 40px;
    border-radius: 999px;
    border: 1px solid var(--hair-strong);
    flex: none;
    object-fit: cover;
  }
  .detail-mobile-chat .chat-top-meta {
    min-width: 0;
    flex: 1;
  }
  .detail-mobile-chat .chat-top-meta h2 {
    font-size: 17px;
    font-family: var(--font-ui);
    margin: 0 0 4px;
    line-height: 1.3;
  }
  .chat-stream {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin: 12px 0 16px;
  }
  .chat-bubble {
    max-width: 86%;
    padding: 12px 14px;
    border-radius: 14px;
    font-size: 14px;
    line-height: 1.55;
    overflow-wrap: anywhere;
  }
  .chat-bubble.user {
    align-self: flex-end;
    background: var(--sea-solid);
    color: var(--sea-solid-fg);
    border-bottom-right-radius: 4px;
  }
  .chat-bubble.assistant {
    align-self: flex-start;
    background: var(--glass-leaf);
    color: var(--ink);
    border: 1px solid var(--hair);
    border-bottom-left-radius: 4px;
  }
  .chat-bubble .reading { margin: 0; }
  .chat-bubble-meta {
    font-size: 12px;
    color: var(--ink-3);
    margin-bottom: 4px;
  }
  .result-card-preview {
    background: var(--glass-leaf);
    border: 1px solid var(--hair);
    border-radius: 14px;
    padding: 16px;
    box-shadow: var(--glass-btn-shadow);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .result-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .result-card-preview .reading {
    margin: 0;
    font-size: 13.5px;
  }

  /* A3 Assistants Page — single quiet header with ONE overflow menu button */
  .asst-page-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin: 0 0 20px;
  }
  .asst-page-head h1 {
    margin: 0;
    font-size: 32px;
    line-height: 1.15;
  }
  .asst-head-btn {
    width: 44px;
    height: 44px;
    border-radius: 10px;
    border: 1px solid var(--hair-strong);
    background: var(--glass-leaf);
    color: var(--ink-2);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    box-shadow: none;
  }
  .asst-head-btn svg,
  .asst-more-btn svg {
    width: 18px;
    height: 18px;
    display: block;
  }
  .asst-subhead {
    font-size: 14px;
    font-family: var(--font-ui);
    font-weight: 600;
    color: var(--ink-2);
    margin: 20px 0 8px;
  }
  .asst-card {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 20px;
    margin-bottom: 12px;
    border-radius: 16px;
    background: var(--glass-leaf);
    border: 1px solid var(--hair);
    box-shadow: var(--glass-btn-shadow);
  }
  .asst-head {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .asst-head .avatar-lg {
    width: 56px;
    height: 56px;
    border-radius: 12px;
    flex: none;
    object-fit: cover;
    border: 1px solid var(--hair);
    background: var(--surface-raised);
  }
  .asst-head img.avatar-lg {
    display: block;
  }
  .asst-head .monogram {
    display: inline-grid;
    place-items: center;
    font-size: 20px;
    font-weight: 600;
  }
  .asst-title-wrap {
    min-width: 0;
    flex: 1;
  }
  .asst-name-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 18px;
    font-weight: 600;
    line-height: 1.3;
    color: var(--ink);
  }
  .asst-title-wrap p {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--ink-2);
  }
  .asst-status-lines {
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: 13.5px;
    line-height: 1.4;
    padding-top: 12px;
    border-top: 1px solid var(--divider);
  }
  .asst-line {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--ink-2);
  }
  .asst-line.ok { color: var(--ok); }
  .asst-line.warn { color: var(--amber); }
  .asst-line.ink { color: var(--ink); }
  .asst-dot-box {
    width: 16px;
    height: 16px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
  }
  .asst-dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: var(--ink-3);
  }
  .asst-dot.live { background: #16a34a; }
  .asst-dot.idle { background: #d97706; }
  .asst-ico {
    width: 16px;
    height: 16px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
  }
  .asst-ico svg {
    width: 15px;
    height: 15px;
    stroke-width: 1.6;
  }
  .asst-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .asst-main-btn {
    flex: 1 1 auto;
    min-height: 44px;
    border-radius: 10px;
    font-size: 14px;
    font-weight: 500;
    justify-content: center;
  }
  .asst-more {
    position: relative;
    flex: none;
  }
  .asst-more > summary {
    list-style: none;
    cursor: pointer;
  }
  .asst-more > summary::-webkit-details-marker { display: none; }
  .asst-more-btn {
    width: 44px;
    height: 44px;
    border-radius: 10px;
    border: 1px solid var(--hair-strong);
    background: var(--glass-leaf);
    color: var(--ink-2);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    box-shadow: none;
  }
  .asst-more[open] .asst-more-panel {
    position: fixed;
    left: 16px;
    right: 16px;
    bottom: calc(76px + var(--safe-bottom));
    z-index: 60;
    background: var(--drawer-bg);
    border: 1px solid var(--hair-strong);
    border-radius: 16px;
    box-shadow: var(--sheet-shadow);
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 60dvh;
    overflow-y: auto;
  }
  .asst-more-panel > button {
    width: 100%;
    min-height: 44px;
    justify-content: flex-start;
    gap: 10px;
    padding: 0 12px;
    border-radius: 10px;
    color: var(--ink);
  }
  .asst-more-panel > button svg {
    width: 16px;
    height: 16px;
    color: var(--ink-2);
    flex: none;
  }

  /* 24-hour Signal Timeline Card — pure CSS grid (strict CSP safe) */
  .asst-timeline-card {
    padding: 16px 20px;
    border-radius: 16px;
    background: var(--glass-leaf);
    border: 1px solid var(--hair);
    box-shadow: var(--glass-btn-shadow);
    margin-bottom: 12px;
  }
  .asst-tl-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 12px;
    font-size: 14px;
    font-weight: 500;
  }
  .asst-tl-head .muted {
    font-size: 12px;
    font-weight: 400;
    color: var(--ink-3);
  }
  .asst-tl-row {
    display: grid;
    grid-template-columns: 56px minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    margin-bottom: 8px;
  }
  .asst-tl-name {
    font-size: 13px;
    color: var(--ink-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .asst-tl-track {
    display: grid;
    grid-template-columns: repeat(24, minmax(0, 1fr));
    gap: 2px;
    height: 8px;
    border-radius: 4px;
    background: var(--glass-track);
    padding: 1px;
    overflow: hidden;
  }
  .asst-tl-cell {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: transparent;
  }
  .asst-tl-cell.hit.idle { background: #d97706; }
  .asst-tl-cell.hit.live { background: #16a34a; }
  .asst-tl-axis {
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    color: var(--ink-3);
    margin: 4px 0 0 68px;
  }
  .asst-tl-note {
    font-size: 12px;
    margin: 8px 0 0;
    color: var(--ink-3);
  }

  /* Prevent iOS auto-zoom on text inputs (< 700px) */
  input[type="text"],
  input[type="search"],
  input[type="datetime-local"],
  textarea {
    font-size: 16px;
  }
}

/* Shared workspace and the Today reading pane */
:root[data-theme="warm"] {
  --ink: #151c32;
  --ink-2: #434c61;
  --ink-3: #64697a;
  --sidebar: #fffdf9;
  --glass-leaf: #fff;
  --surface-sub: #faf8f4;
  --glass-shadow: 0 3px 12px #61442309, 0 1px 3px #61442308;
}
.studio-scene { width: 100%; aspect-ratio: 3 / 1; object-fit: cover; display: block; border-radius: 12px; margin-bottom: 18px; }
.studio-search { display: none; }
.studio-welcome, .studio-detail, .studio-list {
  min-width: 0; padding: 20px; background: var(--glass-leaf); border: 1px solid var(--hair);
  border-radius: 20px; box-shadow: var(--glass-shadow);
}
.studio-welcome h2 { margin: 0 0 12px; font-size: 23px; }
.studio-welcome p { margin: 0 0 18px; color: var(--ink-2); }
.studio-layout { display: grid; gap: 18px; }
.studio-list .flat-list, .studio-detail .flat-list { gap: 0; }
.studio-layout .flat-row:not([aria-current="true"]) {
  background: transparent; border: 0; border-bottom: 1px solid var(--hair); border-radius: 0;
}
.studio-layout button.flat-row:hover { background: var(--surface-sub); }
.studio-list .resume-row { flex-direction: column; align-items: stretch; padding: 14px 2px; }
.studio-list .resume-actions { justify-content: flex-start; flex-wrap: wrap; }
.studio-list .section-bar { flex-wrap: wrap; }
.studio-list .section-bar h1 { font-size: 23px; }
.studio-list .queue-row { padding: 16px 12px; font-size: 16px; }
.studio-list .queue-row small { display: flex; align-items: center; gap: 7px; margin-top: 9px; }
.queue-row .avatar-svg { width: 24px; height: 24px; }
.studio-list .queue-row[aria-current="true"] {
  background: var(--nav-active); border: 0; box-shadow: inset 3px 0 var(--sea);
}
:root[data-theme="warm"] .queue-row[aria-current="true"] { background: #edf1fc; }
.studio-detail > .studio-welcome, .studio-detail > .decision-spotlight {
  background: transparent; padding: 0; box-shadow: none; border: 0; margin: 0 0 24px;
}
.studio-detail .decision-spotlight h3 { font-size: 22px; line-height: 1.45; margin: 12px 0; }
.studio-detail .decision-facts { padding: 12px 16px; line-height: 1.8; }
.studio-detail .section-bar { margin-top: 26px; }
@media (min-width: 700px) {
  .sidebar { border-radius: 22px; padding: 20px 12px; justify-content: flex-start; gap: 24px; }
  .sidebar-foot { padding: 18px 4px; }
  .sidebar .agent-chip { background: transparent; border: none; padding: 8px; text-align: left; }
  .sidebar .agent-chip:hover { background: var(--surface-sub); }
  .sidebar .agent-sub { color: var(--ink-3); font-size: 12px; }
  .sidebar .agent-sub.connected { color: var(--ok); }
  .sidebar .agent-name { white-space: normal; overflow-wrap: anywhere; }
  .brand { font-size: 19px; padding-bottom: 24px; }
  .sidebar .nav-btn { min-height: 48px; font-size: 15px; }
  :root[data-theme="warm"] .sidebar .nav-btn.active { background: #e8edfa; color: #193e9a; }
  .workspace-bar .toolbar { gap: 2px; }
  .workspace-bar .toolbar .icon-btn {
    border: 1px solid transparent; border-radius: 12px; background: transparent;
    color: var(--ink-2); box-shadow: none;
  }
  .workspace-bar .toolbar .icon-btn:hover:not(:disabled),
  .workspace-bar .toolbar .icon-btn[aria-expanded="true"] {
    color: var(--sea); background: var(--surface-raised); border-color: var(--hair);
  }
  .workspace-bar .icon-btn svg { width: 19px; height: 19px; }
  .workspace-bar .notice-count {
    position: absolute; top: 1px; right: 0; min-width: 17px; padding: 0 3px;
    font-size: 11px; line-height: 17px; font-weight: 700; border-radius: 10px;
    color: white; background: #2146b5;
  }
  .workspace-bar .create-work { margin-left: 12px; padding-inline: 16px; gap: 6px; }
  .workspace-bar [data-act="toggle-search"] {
    border-radius: 13px; box-shadow: none; background: var(--glass-leaf);
    color: var(--ink-3); border-color: var(--hair-strong); font-weight: 400;
  }
  .workspace-bar kbd { display: none; }
  .brand-logo { width: 32px; height: 32px; }
  .workspace-bar { margin: 2px 0 18px; }
}
@media (min-width: 1040px) {
  .layout { grid-template-columns: clamp(210px, 17vw, 244px) minmax(0,1fr); gap: 22px; }
  .studio-search { display: inline; font-size: 14px; }
  .workspace-bar [data-act="toggle-search"] {
    width: clamp(300px, 29vw, 430px); padding: 0 12px 0 16px; gap: 10px; justify-content: start;
  }
  .workspace-bar kbd {
    display: grid; place-items: center; margin-left: auto; width: 23px; height: 23px;
    border: 1px solid var(--hair-strong); border-radius: 6px; font: 13px system-ui;
  }
  .studio-layout { grid-template-columns: minmax(290px, 0.83fr) minmax(0, 1.5fr); align-items: start; }
  .studio-list, .studio-detail { min-height: calc(100dvh - 102px); }
  .studio-detail { padding: 24px; }
  .studio-list .decision-status { margin: 0 0 14px; }
}
@media (min-width: 700px) and (max-width: 1039px) {
  .studio-detail { grid-row: 1; }
}
@media (max-width: 699px) {
  .studio-scene { aspect-ratio: 2.55; margin-bottom: 14px; }
  .studio-welcome, .today-focus-card { padding: 15px; border-radius: 16px; margin-bottom: 24px; }
  .studio-welcome h2, .today-focus-card .focus-title { font-size: 20px; line-height: 1.45; }
  .studio-welcome .btn-primary, :root[data-theme="warm"] .focus-cta-row .focus-pill { border-radius: 32px; }
  .studio-welcome .btn-primary { width: 100%; }
  :root[data-theme="warm"] .today-focus-card, :root[data-theme="warm"] .studio-welcome {
    box-shadow: 0 7px 20px #5e412113, 0 2px 4px #5e41210a;
  }
}

/* Shared surfaces for the library, work queue and management views */
main:not([data-view="home"]) h1 { font-size: clamp(23px, 2vw, 28px); line-height: 1.35; }
main:not([data-view="home"]) .page-heading { margin-bottom: 20px; }
main:not([data-view="home"]) .section-bar { flex-wrap: wrap; gap: 8px; }
main:not([data-view="home"]) .section-bar > h2 { margin: 0; }
.collection, .settings-block, .assistant-roster .other-muse,
main > .artifact-workspace, .search-panel, main[data-view="brain"] .glass-card,
.brain-card, .focus-reader, .detail-drawer {
  background: var(--glass-leaf);
  border: 1px solid var(--hair);
  border-radius: 20px;
  box-shadow: var(--glass-shadow);
  padding: clamp(18px, 1.8vw, 28px);
  min-width: 0;
}
.collection .list-tools { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.collection .list-tools > :first-child { margin-right: auto; }
.collection .list-tools .btn-ghost { padding-inline: 6px; }
.collection .flat-list { gap: 0; }
.collection .flat-row {
  padding: 16px 10px; border-radius: 0; border: none; border-bottom: 1px solid var(--hair);
  background: transparent; gap: 8px;
}
.collection .flat-row[aria-current="true"] {
  background: var(--wash-gold); border-radius: 12px; border-color: transparent;
  box-shadow: inset 3px 0 var(--sea);
}
.collection .flat-row:hover { background: var(--surface-sub); }
.collection .row-main strong { font-size: 16px; line-height: 1.55; }
.collection .row-main small, .studio-detail .row-main small:has(img) {
  display: flex; align-items: center; gap: 7px; margin-top: 7px; font-size: 13px;
}
.row-main small .avatar-svg { width: 24px; height: 24px; flex: none; }
.collection .task-filters, .collection .result-filters {
  display: flex; flex-wrap: wrap; width: 100%; gap: 3px; padding: 3px; margin: 10px 0;
  background: var(--surface-sub); border: 1px solid var(--hair); border-radius: 14px;
}
.collection .pill-btn { flex: 1 0 auto; padding-inline: 7px; min-height: 44px; }
.collection .pill-btn[aria-pressed="true"], .document .pill-btn[aria-pressed="true"] {
  color: var(--sea); background: var(--glass-leaf); box-shadow: var(--glass-shadow);
}
.source-library { margin-top: 26px; }
.source-library h2, .collection .section-bar h2 { font-size: 18px; }
.source-library p { line-height: 1.7; }
.detail-list .collection { padding: 16px; }
.detail-list .collection h1 { font-size: 21px; }
.detail-layout { align-items: start; }
.detail-drawer .artifact-workspace, .drawer-body .composer-box {
  border: 0; background: transparent; box-shadow: none; padding: 0; border-radius: 0;
}
.detail-drawer .desktop-layout { border-bottom: 1px solid var(--hair); padding-bottom: 10px; }
.detail-drawer .desktop-layout summary { font-size: 13px; color: var(--ink-2); }
.detail-drawer .artifact-workspace > [data-act="close-detail"] { padding-inline: 0; color: var(--ink-2); }
.document-heading, .artifact-workspace .chat-top-row, .sync-overview .inline-row {
  display: flex; gap: 14px; align-items: center; margin-bottom: 14px;
}
.document-heading > div, .chat-top-meta, .sync-overview .flex-grow-sm { min-width: 0; flex: 1; }
.document-heading .avatar-svg, .chat-top-row .avatar-svg { width: 46px; height: 46px; flex: none; }
.document-heading h2, .chat-top-meta h2 { font-size: 21px; line-height: 1.45; margin: 0 0 4px; }
.document .verb-pills { margin: 12px 0; }
.document .reading-actions { gap: 4px; justify-content: flex-start; }
.document .reading-actions button { padding: 4px 8px; font-size: 13px; }
.document .search-input-bar { margin: 4px 0 14px; }
.document #find-paragraph { flex: 1; min-width: 0; }
.document .diff-item.paragraph {
  border: 0; border-top: 1px solid var(--hair); background: transparent;
  border-radius: 0; margin: 0; padding: 8px 12px 18px;
}
.document .paragraph.saved-position, .document .paragraph:has(input:checked) {
  box-shadow: inset 3px 0 var(--sea); background: var(--wash-gold); border-radius: 10px;
}
.document .paragraph .reading, .focus-reader .reading { font-size: 17px; line-height: 1.9; }
.document .paragraph .btn-ghost { font-size: 13px; }
.brief, .task-question, .sync-overview {
  padding: 16px 20px; border-radius: 14px; background: var(--surface-sub); margin-block: 18px;
}
.brief small { color: var(--ink-3); font-weight: 600; }
.brief .reading, .task-question p { margin: 6px 0; font-size: 16px; }
.task-question { background: var(--wash-gold); border: 0; }
.task-question button { margin-top: 8px; }
main[data-view="muse"] .main-muse { margin: 0 0 26px; }
.profile-heading { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; margin-bottom: 18px; }
.profile-heading .inline-row { flex: 1 1 320px; min-width: 0; }
.profile-heading .avatar-svg { width: 76px; height: 76px; border-radius: 22px; }
.profile-heading strong { font-size: 22px; }
.main-muse .profile-heading .muse-dispatch { width: auto; margin: 0; min-width: 132px; }
.profile-heading ~ details, .settings-block details { border-top: 1px solid var(--hair); }
.profile-heading ~ details > summary, .settings-block details > summary {
  min-height: 48px; font-size: 15px; color: var(--ink); font-weight: 600;
}
.profile-heading ~ details > summary::before, .settings-block details > summary::before {
  content: '›'; color: var(--ink-3); display: inline-block; margin-right: 10px;
}
.profile-heading ~ details[open] > summary::before, .settings-block details[open] > summary::before { transform: rotate(90deg); }
.assistant-roster { gap: 14px; margin-block: 14px 28px; }
.assistant-roster .other-muse { align-items: flex-start; }
.assistant-roster .avatar-svg { width: 48px; height: 48px; border-radius: 14px; }
.sync-overview .inline-row { margin: 0; flex-wrap: wrap; }
.sync-overview .flex-grow-sm { flex-basis: 50%; }
.sync-overview .avatar-svg { width: 58px; height: 58px; }
.brain-card { gap: 12px; }
.brain-card .bc-title { font-size: 18px; }
.brain-card .bc-body { font-size: 14px; line-height: 1.75; }
.category-icon {
  display: grid; place-items: center; width: 44px; height: 44px; border-radius: 14px;
  background: var(--wash-gold); color: var(--sea);
}
.category-icon svg { width: 24px; height: 24px; }
:root[data-theme="warm"] .brain-card[data-kind="memory"] .category-icon { background: #f9edd7; color: #905522; }
:root[data-theme="warm"] .brain-card[data-kind="agents"] .category-icon { background: #e3f2eb; color: #267358; }
main .preferences-page { padding: 0; background: none; border: 0; box-shadow: none; }
.preferences-page .section-bar h2, main > .artifact-workspace > .section-bar h2 { font-size: 23px; }
.settings-index { display: flex; flex-wrap: wrap; gap: 4px; margin: 10px 0 16px; }
.settings-index button { background: var(--glass-leaf); border: 1px solid var(--hair); }
.settings-block { margin: 0 0 16px; scroll-margin-top: 12px; }
.settings-block h3 { font-size: 18px; margin: 0 0 16px; }
.settings-block h3:not(:first-child) { margin-top: 20px; }
.settings-block > details:first-child { border: 0; }
.settings-block:has(> details:only-child) { padding-block: 8px; }
.settings-block .action-cluster { gap: 8px; margin-block: 10px; }
.settings-block fieldset { min-width: 0; border: 1px solid var(--hair); border-radius: 12px; padding: 16px; }
.settings-block .text-input, .drawer-panel .text-input, main > .artifact-workspace .text-input { background: var(--surface-sub); }
.drawer-panel .drawer-header { background: var(--glass-leaf); border-bottom: 1px solid var(--hair); }
.drawer-panel .drawer-header-text h2 { font-size: 21px; }
.drawer-panel .composer-textarea { border-radius: 16px; line-height: 1.7; min-height: 112px; padding: 14px; }
.drawer-panel .create-options { padding-top: 16px; border-top: 1px solid var(--hair); }
.onboarding-stage { padding-inline: 16px; }
.onboarding-stage h1 { line-height: 1.35; }
.search-panel .flat-row, main[data-view="notif"] .flat-row { background: transparent; border-width: 0 0 1px; border-radius: 0; }
@media (min-width: 1050px) {
  .detail-layout { grid-template-columns: minmax(300px, 0.85fr) minmax(0, 1.55fr); gap: 18px; }
  .assistant-roster { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); }
  .assistant-roster .other-muse { flex-direction: column; justify-content: start; }
  .assistant-roster .other-muse > * { max-width: 100%; }
  .collection:not(.detail-list .collection) > .flat-list > button { padding: 18px 20px; }
}
@media (max-width: 699px) {
  main > .collection { padding: 0; background: none; box-shadow: none; border: 0; }
  .collection .flat-list { gap: 10px; }
  .collection .flat-row { padding: 14px; background: var(--glass-leaf); border-radius: 14px; border: 1px solid var(--hair); }
  .collection .pill-btn { padding-inline: 5px; font-size: 12px; }
  :root[data-columns] .app-shell[data-detail="1"] .detail-drawer {
    inset: var(--safe-top) 0 calc(60px + var(--safe-bottom)); padding: 10px 18px 26px;
    background: var(--glass-leaf); border: 0; border-radius: 0; box-shadow: none;
  }
  .document-heading h2, .chat-top-meta h2 { font-size: 19px; }
  .document .reading-actions { justify-content: space-between; gap: 0; }
  .document .reading-actions button { padding-inline: 3px; font-size: 12px; }
  .document .paragraph .reading { font-size: 16px; }
  .settings-block, main > .artifact-workspace:not(.preferences-page), .brain-card { padding: 16px; }
  .settings-index { gap: 6px; }
  .settings-index button { padding-inline: 9px; font-size: 13px; }
  .task-question { padding: 14px; }
  .sync-overview .inline-row { gap: 10px; }
}

.onboarding-stage .head-bar { flex-wrap: wrap; }
.onboarding-stage .studio-scene { margin-top: 20px; aspect-ratio: 3.8; object-position: center 65%; }
.onboarding-stage .choice-option { padding: 16px; border-radius: 16px; background: var(--glass-leaf); }
.onboarding-stage .choice-option[aria-pressed="true"] { background: var(--wash-gold); box-shadow: inset 3px 0 var(--sea); }
.onboarding-stage .choice-option strong { font-size: 16px; }
.onboarding-stage .choice-option span { margin-top: 6px; line-height: 1.6; font-size: 14px; }
.search-symbol { color: var(--ink-3); display: flex; }
.search-symbol svg { width: 21px; height: 21px; }
.search-panel .search-input { flex: 1; min-width: 0; border-radius: 14px; background: var(--surface-sub); }
.search-panel .row-main small .avatar-svg { display: inline-block; vertical-align: middle; margin-right: 6px; }
main[data-view="notif"] .notice-tabs { background: var(--surface-sub); padding: 4px; border-radius: 15px; gap: 2px; }
main[data-view="notif"] .notice-tabs button[aria-pressed="true"] { color: var(--sea); background: var(--glass-leaf); }
main:is([data-view="add-muse"],[data-view="pair-wizard"],[data-view="new-routine"],[data-view="new-room"]) > .artifact-workspace {
  max-width: 760px; margin-inline: auto;
}
main > .artifact-workspace > .section-bar:first-child { align-items: flex-start; }
main > .artifact-workspace > .section-bar:first-child > h2 { flex: 1; min-width: 0; padding-block: 6px; }
main > .artifact-workspace .field-grid { gap: 18px; margin-top: 20px; }
main > .artifact-workspace .field-label { font-size: 15px; gap: 8px; }
main > .artifact-workspace .composer-textarea { min-height: 104px; line-height: 1.65; }
@media (min-width: 1050px) {
  .preferences-page { display: grid; grid-template-columns: 172px minmax(0,1fr); gap: 16px; align-items: start; }
  .preferences-page > :is(.section-bar,p) { grid-column: 1 / -1; margin: 0; }
  .settings-index { grid-column: 1; grid-row: 3 / span 6; display: grid; position: sticky; top: 18px; margin: 0; }
  .settings-index button { justify-content: start; padding-inline: 16px; background: transparent; border: 0; color: var(--ink-2); }
  .settings-index button:hover, .settings-index button:focus-visible { background: var(--glass-leaf); color: var(--sea); }
  .settings-block { grid-column: 2; margin: 0; }
}

/* Midnight studio. Keep the dark canvas behind the safe area and sheets. */
:root[data-theme="dark"] {
  --nav-active: var(--nav-active-bg);
  --r-btn: 12px;
}
:root[data-theme="dark"][data-accent="mint"] {
  --sea: #86dfc8; --sea-bright: #a7f1dc; --sea-solid: #86dfc8; --sea-solid-fg: #10332c;
  --sea-hover: #a7f1dc; --nav-active-bg: #203e40; --nav-active-fg: #a7f1dc; --wash-gold: #203e40;
}
:root[data-theme="dark"][data-accent="iris"] {
  --sea: #c6b2ff; --sea-bright: #e1d3ff; --sea-solid: #c6b2ff; --sea-solid-fg: #291951;
  --sea-hover: #dbccff; --nav-active-bg: #393253; --nav-active-fg: #e1d3ff; --wash-gold: #393253;
}
:root[data-theme="dark"] .studio-scene { filter: brightness(.76) saturate(.87); }
:root[data-theme="dark"] .brand-logo { filter: brightness(1.55) saturate(.78); }
:root[data-theme="dark"] .workspace-bar .notice-count,
:root[data-theme="dark"] .btn-primary {
  background: var(--sea-solid); color: var(--sea-solid-fg); box-shadow: none;
}
:root[data-theme="dark"] .btn-primary:hover:not(:disabled) { background: var(--sea-hover); }
:root[data-theme="dark"] :is(.btn-primary,.btn-secondary) { border-radius: 12px; }
:root[data-theme="dark"] .studio-detail .decision-facts {
  background: var(--surface-sub); border: 0; border-radius: 12px;
  font-size: 14px; color: var(--ink-2);
}
:root[data-theme="dark"] .studio-detail .decision-facts strong { color: var(--ink); }
:root[data-theme="dark"] .sidebar .nav-count { background: var(--glass-btn-bg); color: var(--ink-2); }
:root[data-theme="dark"] .sidebar .active .nav-count { background: #405781; color: #eff4ff; }
:root[data-theme="dark"] .studio-list .queue-row[aria-current="true"] {
  background: var(--nav-active-bg); box-shadow: none;
}
:root[data-theme="dark"] .studio-list .queue-row small { color: var(--ink-2); }
:root[data-theme="dark"] :is(input,textarea)::placeholder { color: var(--ink-3); opacity: 1; }

/* Preference dimensions are independent choices, including on a narrow screen. */
.preference-groups { display: grid; gap: 12px; margin: 8px 0 20px; }
.preference-group { display: grid; grid-template-columns: 76px minmax(0,1fr); align-items: start; gap: 6px; }
.preference-group > span { color: var(--ink-2); font-size: 14px; padding-block: 11px; }
.preference-group .action-cluster { margin: 0; gap: 4px; }
@media (max-width: 699px) {
  .preference-group { grid-template-columns: minmax(0,1fr); }
  .preference-group > span { padding-block: 0; }
  .preference-group .pill-btn { padding-inline: 10px; }
}
:root[data-theme="dark"] .settings-block :is(.text-input,textarea) { background: var(--input-bg); }
:root[data-theme="dark"] .settings-block .pill-btn[aria-pressed="true"] {
  color: var(--nav-active-fg); background: var(--nav-active-bg);
  box-shadow: inset 0 0 0 1px var(--sea);
}
:root[data-theme="dark"] .settings-block .field-grid { gap: 12px; }
:root[data-theme="dark"] .settings-block .decision-facts { border-top-color: var(--hair); }
:root[data-theme="dark"] .document .paragraph.saved-position:not(:has(input:checked)) {
  background: var(--surface-sub); box-shadow: inset 3px 0 var(--amber);
}
:root[data-theme="dark"] .document .paragraph.saved-position .segment-choice span { color: var(--amber); }
:root[data-theme="dark"] .document .paragraph:has(input:checked) {
  background: var(--nav-active-bg); box-shadow: inset 3px 0 var(--sea);
}
:root[data-theme="dark"] .document .paragraph:has(input:checked) .segment-choice span { color: var(--nav-active-fg); }
:root[data-theme="dark"] .seg-chk { accent-color: var(--sea-solid); }
:root[data-theme="dark"] .document .reading-actions { border-bottom: 1px solid var(--hair); padding-bottom: 6px; }
:root[data-theme="dark"] .document .reading-actions button { color: var(--ink-2); }
:root[data-theme="dark"] .document .reading-actions button:hover { color: var(--sea); }
:root[data-theme="dark"] .chat-bubble.user {
  background: var(--nav-active-bg); color: var(--ink); border: 1px solid var(--hair);
}
:root[data-theme="dark"] .chat-bubble.assistant { background: var(--surface-sub); }
:root[data-theme="dark"] .task-question {
  background: var(--input-bg); border: 1px solid var(--hair-strong);
  border-radius: 16px; padding: 18px;
}
:root[data-theme="dark"] .task-question > strong { color: var(--amber); font-size: 14px; }
:root[data-theme="dark"] .task-question p { line-height: 1.65; margin: 8px 0; }
@media (max-width: 699px) {
  :root[data-theme="dark"] .settings-index { display: grid; grid-template-columns: 1fr 1fr; }
  :root[data-theme="dark"] .settings-index button:last-child:nth-child(odd) { grid-column: 1 / -1; }
  :root[data-theme="dark"] .task-question button { width: 100%; }
}

#omnimuse-root:has(> .onboarding-stage) { background: var(--bg-base); }
.onboarding-stage { max-width: 800px; padding-block: clamp(18px, 5vh, 56px); }
.onboarding-stage h1 { font-size: clamp(23px, 3vw, 30px); margin: 8px 0 18px; }
.start-choices { display: grid; gap: 12px; grid-template-columns: repeat(3,minmax(0,1fr)); }
.start-choices .choice-option { margin: 0; display: flex; flex-direction: column; justify-content: center; }
.connection-details { border-top: 1px solid var(--hair); margin-top: 28px; padding-top: 18px; }
.connection-details h2 { font-size: 16px; margin: 0 0 6px; }
.onboarding-stage .inline-row h1 { margin: 0 0 4px; overflow-wrap: anywhere; }
.onboarding-stage .inline-row > div { min-width: 0; flex: 1; }
.start-note { max-width: 56ch; color: var(--ink-2); line-height: 1.8; margin: 18px 0; }
.pair-progress, .empty-results { display: flex; flex-wrap: wrap; gap: 12px; }
.pair-progress span { flex: 1 1 180px; border-top: 3px solid var(--hair-strong); padding: 12px 0; color: var(--ink-2); }
.pair-progress span:first-child { border-color: var(--sea); color: var(--sea); }
.empty-results { margin: 12px 0; align-items: flex-start; flex-direction: column; padding: 18px; border-radius: 14px; background: var(--surface-sub); }
.onboarding-stage code { overflow-wrap: anywhere; }
@media (max-width: 699px) {
  .start-choices { grid-template-columns: 1fr; gap: 8px; }
  .start-choices .choice-option { padding: 12px 14px; }
  .onboarding-stage .start-choices span { margin-top: 2px; }
  .onboarding-stage > .btn-primary { width: 100%; }
  .onboarding-stage .head-brand { font-size: 15px; }
  .onboarding-stage .studio-scene { margin: 12px 0; }
  .pair-progress span { flex: 1; font-size: 13px; }
}
@media (max-width: 699px) {
  label:has(> #personal-weekdays), label:has(> #backup-attachments) {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
  }
  #personal-weekdays, #backup-attachments { flex-shrink: 0; }
  #desk-restore-file { min-height: 44px; max-width: min(100%, 240px); }
  #desk-restore-file::file-selector-button { min-height: 44px; }
}

/* 效能/體感：消除點擊延遲與即時按壓回饋 */
button, [data-act] { touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
button:active, [data-act]:active { opacity: .72; transform: scale(.985); }

@media (max-width: 720px) {
  .drawer-scrim, .sheet-scrim, .mobile-tabbar, .glass-nav { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }
}
/* Assistant more-panel polish (2026-12-21): compact sheet, info rows not link-like */
@media (max-width: 720px) {
  .asst-more[open] .asst-more-panel {
    left: 12px; right: 12px;
    bottom: calc(84px + var(--safe-bottom));
    border-radius: 20px;
    padding: 10px 12px 14px;
    gap: 2px;
    max-height: 68dvh;
    box-shadow: 0 18px 48px rgba(0,0,0,.22), 0 2px 10px rgba(0,0,0,.10);
  }
  .asst-more-panel > button { min-height: 42px; padding: 0 10px; border-radius: 10px; }
  .asst-more-panel > .btn-danger { margin: 10px 0 6px; justify-content: flex-start; }
  .asst-more-panel .inline-details { margin-top: 0; border-top: 1px solid var(--hair); }
  .asst-more-panel .inline-details > summary {
    width: 100%; min-height: 40px; justify-content: flex-start;
    color: var(--ink-2); font-size: 13.5px; font-weight: 550; padding: 0 2px;
    list-style: none;
  }
  .asst-more-panel .inline-details > summary::-webkit-details-marker { display: none; }
  .asst-more-panel .inline-details > summary::after {
    content: "›"; color: var(--ink-3, var(--ink-2)); font-size: 18px; line-height: 1;
    transition: transform .15s ease; flex: none; margin-left: auto; padding-left: 8px;
  }
  .asst-more-panel .inline-details[open] > summary::after { transform: rotate(90deg); }
  .asst-more-panel .inline-details > p,
  .asst-more-panel > p { margin: 4px 2px 8px; font-size: 13px; line-height: 1.45; }
  .asst-more-panel .action-cluster { margin-top: 8px; gap: 8px; }
  .asst-more-panel .action-cluster .btn-secondary { min-height: 42px; }
}

  .asst-sheet-handle {
    width: 44px; height: 20px; margin: -2px auto 4px; flex: none;
    display: flex; align-items: center; justify-content: center;
    cursor: ns-resize; touch-action: none;
  }
  .asst-sheet-handle::before {
    content: ""; width: 40px; height: 5px; border-radius: 999px;
    background: var(--hair-strong);
  }
`;
