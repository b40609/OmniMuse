// Shared, self-contained artwork. No remote assets or account data in SVG.
export const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="105 100 330 320">
    <linearGradient id="muse-blue" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#1d3eaa"/><stop offset="1" stop-color="#557ff0"/></linearGradient>
    <path fill="url(#muse-blue)" d="M114 377Q148 327 163 278C185 199 212 136 250 148Q290 158 281 241C277 282 280 310 291 309Q315 308 340 228C362 158 382 119 410 118Q388 196 388 269Q388 339 426 345Q416 384 386 378Q337 372 341 304Q318 369 273 369Q229 368 235 307L244 236Q227 219 211 282Q173 387 119 402Z"/>
  </svg>`;

export const coast = `<svg class="art" aria-hidden="true" viewBox="0 0 540 220" preserveAspectRatio="xMaxYMid slice">
  <defs>
    <linearGradient id="sky" x2="0" y2="1">
      <stop stop-color="#80c7c9"/><stop offset=".62" stop-color="#ffe1af"/><stop offset="1" stop-color="#fff6cd"/>
    </linearGradient>
    <linearGradient id="sun" x2="0" y2="1">
      <stop stop-color="#ff9268"/><stop offset="1" stop-color="#fb7158"/>
    </linearGradient>
    <pattern id="dots" width="4" height="4" patternUnits="userSpaceOnUse">
      <circle cx="1" cy="2" r=".6" fill="#244852" opacity=".16"/>
    </pattern>
  </defs>
  <path fill="url(#sky)" d="M0 0h540v220H0z"/>
  <circle cx="392" cy="94" r="62" fill="url(#sun)"/>
  <path fill="#fff6dc" d="M68 72h175q-12-8-34-9-22-28-49-9-30-6-44 9zM416 59h140V24q-27-7-51 18-31-7-46 10z"/>
  <path fill="#b2d7cc" d="M0 122q53-28 104-18 28-18 67-5c54 22 63 5 96 12s52 28 133 30v79H0z"/>
  <path fill="#fdf0d4" d="m288 125 120-3-31 6-55 1zm113-15 104-3-23 5-87 1z"/>
  <path fill="#6aafae" d="M0 117q95-25 200 10c123 49 142-7 228 10 58 12 94-22 112-35v118H0z"/>
  <path fill="#31838a" d="M0 168c140-54 233-15 300-3s142-42 240-39v94H0z"/>
  <path fill="#145660" d="M248 220c20-35 120-62 195-63 55-3 72-20 97-24v87z"/>
  <path fill="#0a3b48" d="M387 220q30-27 100-37l53-24v61z"/>
  <path d="M67 157c62 28 154 19 154-16 0-25-50-20-38 3 14 25 83 5 137-35" fill="none" stroke="#fff9ea" stroke-dasharray="4 6" stroke-linecap="round" stroke-width="2"/>
  <g transform="translate(309 49) rotate(-5 57 42)">
    <path d="M0 39 122 4 76 92 54 55Z" fill="#fffdf4"/>
    <path d="M54 55 122 4 64 65 48 81Z" fill="#176476"/>
    <path d="m48 81 16-16 10 6Z" fill="#10384a"/>
    <path d="M64 65 122 4 76 92Z" fill="#ffc891"/>
  </g>
  <path d="m224 51 21-7-11 15-2-6zM452 90l24-7-10 15-4-7z" fill="#186978"/>
  <path fill="url(#dots)" d="M0 0h540v220H0z"/>
</svg>`;

export const portraits = `<template id="portraits">
  <svg class="avatar" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="23" fill="#bde8df"/>
    <path d="M24 5q1 18 18 19-17 1-18 19-2-18-19-19Q22 22 24 5" fill="#087467"/>
    <circle cx="36" cy="12" r="5" fill="#f28052"/></svg>
  <svg class="avatar" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="23" fill="#ffdfba"/>
    <path d="M10 26a14 14 0 0 1 28 0z" fill="#ee785a"/>
    <path d="M9 28h30l-6 4H15zm7 7h16l-8 4z" fill="#975242"/></svg>
  <svg class="avatar" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="23" fill="#dcd9f6"/>
    <path d="M23 39C3 26 10 12 22 21 15 3 39 7 29 22c18-8 12 13-6 17" fill="#6454a6"/></svg>
  <svg class="avatar" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="23" fill="#f9d3dc"/>
    <path d="M11 31 24 8l13 23-7 8H18Z" fill="#a64566"/><path d="m24 8 6 23H18z" fill="#ff9295"/></svg>
  <svg class="avatar" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="23" fill="#c8e2f8"/>
    <path d="M30 8C1 19 17 48 38 32 20 33 22 16 30 8Z" fill="#275a8f"/>
    <path d="m33 12 2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#fff"/></svg>
  <svg class="avatar" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="23" fill="#d9eac7"/>
    <path d="M10 31Q10 11 37 10 35 36 15 34L29 19Z" fill="#41764d"/></svg>
</template>`;
export const personScript = `
  function museName(id, name) {
    if (id === 'omi' && name === '主力 Omi') return 'Omi';
    if (id === 'muse-trial' && name === '非主力麻糬') return '麻糬';
    return name || id || '尚未指派';
  }
  function portrait(id) {
    const count = $('portraits').content.childElementCount;
    const hash = Array.from(id).reduce((n, c) => (31 * n + c.codePointAt(0)) >>> 0, 0);
    const index = id === 'omi' ? 0 : id === 'muse-trial' ? 1 : 2 + hash % (count - 2);
    return $('portraits').content.children[index].cloneNode(true);
  }
  function person(id, label, status, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'person';
    const text = document.createElement('span');
    const name = document.createElement('b');
    name.textContent = museName(id, label);
    const description = document.createElement('small');
    description.textContent = status;
    text.append(name, description);
    button.append(portrait(id), text);
    button.onclick = action;
    return button;
  }
`;

export const coastCss = `
  .app-header { border-bottom: 1px solid var(--border); box-shadow: none; }
  .header-tools .icon-btn { border: none; background: none; }
  .desk-tabs { border: 0; }
  .header-inner, .desk-tabs, .main { max-width: 1120px; }
  .main { min-width: 0; }
  .main > #alerts:empty { display: none; }
  .panel .section { box-shadow: none; border-radius: 16px; }
  .panel .row-list + .sec-body { border-top: 1px solid var(--border); }
  .panel .sec-head { background: transparent; }
  .panel .sec-title { letter-spacing: .01em; font-weight: 680; }
  .panel .row-title { line-height: 1.55; }
  .panel .stat-strip { background: none; box-shadow: none; border: none; }
  .stat-strip .stat-cell { background: none; border: 0; padding: 4px 8px; gap: 2px; }
  .stat-strip .stat-val { font-size: 16px; font-weight: 600; }
  .panel button { line-height: 1.4; }
  .panel button:not(:disabled) { transition: background-color .15s ease, border-color .15s ease; }
  button.person[aria-expanded=true] { background: var(--accent-soft); }
  @media (prefers-reduced-motion: reduce) { .panel button:not(:disabled) { transition: none; } }
  @media (min-width: 960px) {
    .app-header { display: grid; grid-template-columns: 1fr; }
    .app-header .header-inner, .app-header .desk-tabs { grid-area: 1/1; align-self: center; }
    .app-header .header-inner { width: 100%; }
    .app-header .desk-tabs { z-index: 1; width: fit-content; margin: auto; gap: 2px; }
    .desk-tab { padding-inline: 12px; }
    .main { padding-top: 24px; gap: 20px; }
  }
  .brand-mark { background: transparent; width: 35px; height: 35px; }
  .brand-mark svg { width: 100%; height: 100%; }
  .brand-title { font: 750 20px/1.2 "Segoe UI", sans-serif; letter-spacing: -.7px; }
  .coast { position: relative; isolation: isolate; overflow: hidden; border-radius: 20px;
    background: #e0f2eb; color: #133c40; padding: 22px 24px; overflow-wrap: anywhere; }
  .coast .art { position: absolute; inset: 0 0 0 auto; height: 100%; width: 54%; z-index: -1;
    mask-image: linear-gradient(90deg, transparent, black 36%); }

  @media (min-width: 960px) { .coast { min-height: 184px; display: grid; align-content: center; } }
  .coast h1 { font-size: clamp(20px, 2.6vw, 25px); line-height: 1.3; margin: 10px 0 6px; }
  .coast p { max-width: 54%; font-size: 15px; margin: 0; line-height: 1.65; text-wrap: pretty; }
  .coast small { display: block; font-size: 13px; font-weight: 650; }
  .people { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 16px; min-width: 0; }
  .avatar { width: 44px; height: 44px; flex-shrink: 0; }
  button.person { display: flex; align-items: center; justify-content: flex-start; gap: 9px;
    padding: 5px; max-width: 100%; text-align: left; background: transparent;
    line-height: 1.45; border-color: transparent; white-space: normal; overflow-wrap: anywhere; }
  .row-title > .avatar { width: 32px; height: 32px; margin-right: 8px; vertical-align: middle; }
  .people button.person[aria-expanded=true] { border-color: var(--accent); }
  .people button.person:hover:not(:disabled) { background: var(--accent-soft); }
  .brand-sub { min-width: 0; }
  .panel .stat-strip { border-radius: 0; }
  input::placeholder, textarea::placeholder { color: var(--ink-2); opacity: .86; }
  @media (prefers-reduced-motion: no-preference) {
    .person .avatar { transition: transform .2s ease; }
    .person:is(:hover,:focus-visible) .avatar { transform: translateY(-2px) rotate(-6deg); }
  }
  .people .person { border-radius: 14px; }
  .person small { display: block; color: var(--ink-2); font-size: 13px; font-weight: 450; }
  .person[aria-pressed=true] { background: var(--accent-soft); border-color: var(--accent); }
  .people .manage { margin-left: auto; color: var(--accent-ink); background: none; border: 0; }
  .people button:focus-visible, .coast + button:focus-visible { outline: 2px solid var(--accent); }

  /* Inner pages: editorial hierarchy, restrained surfaces, crisp feedback */
  .page-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 10px 16px;
    padding: 4px 2px 2px;
  }
  .page-head-main { display: grid; gap: 4px; min-width: 0; }
  .page-title {
    margin: 0;
    font-size: clamp(20px, 3vw, 24px);
    font-weight: 750;
    letter-spacing: -.025em;
    line-height: 1.25;
  }
  .page-sub {
    margin: 0;
    font-size: 13.5px;
    color: var(--ink-2);
    line-height: 1.5;
  }
  .filter-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--border);
    background: transparent;
  }
  .filter-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
  }
  .filter-tab {
    min-height: 44px;
    padding: 0 12px;
    border-radius: 999px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink-2);
    font-size: 13.5px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .filter-tab:hover:not(:disabled) {
    background: var(--surface-2);
    color: var(--ink);
  }
  .filter-tab[aria-pressed="true"] {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent-ink);
  }
  .filter-count {
    font-size: 12px;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
    opacity: .85;
  }
  .filter-tab.has-waiting:not([aria-pressed="true"]) {
    color: var(--warn);
  }
  .filter-tab.has-waiting .filter-count {
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--warn-soft);
    color: var(--warn);
    opacity: 1;
  }
  .filter-tab[aria-pressed="true"].has-waiting .filter-count {
    background: var(--warn);
    color: #fff;
  }
  .error-box {
    display: grid;
    gap: 4px;
    padding: 11px 14px;
    border-radius: 12px;
    background: var(--err-soft);
    border-inline-start: 3px solid var(--err);
    color: var(--err);
    font-size: 13.5px;
    line-height: 1.55;
    overflow-wrap: anywhere;
  }
  .error-box strong { font-size: 12px; letter-spacing: .02em; }
  .revise-box {
    display: grid;
    gap: 10px;
    padding: 12px 14px;
    border-radius: 12px;
    background: var(--surface-2);
    border: 1px solid var(--border);
  }
  .queue-note {
    padding: 10px 13px;
    border-radius: 10px;
    background: var(--surface-2);
    color: var(--ink-2);
    font-size: 13px;
    line-height: 1.5;
  }
  .queue-note.delayed {
    background: var(--warn-soft);
    color: var(--warn);
  }
  .step-chip {
    padding: 8px 10px;
    border-radius: 10px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--ink-2);
    font-size: 12.5px;
    font-weight: 600;
    text-align: center;
  }
  .step-chip.active {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent-ink);
  }
  .step-chip.done {
    border-color: var(--ok);
    background: var(--ok-soft);
    color: var(--ok);
  }
  .dot.live { background: var(--ok); }
  .dot.warn { background: var(--warn); }
  .dot.paused { background: var(--err); }
  .hint { margin: 0; font-size: 13.5px; color: var(--ink-2); line-height: 1.55; }
  .filter-tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .sync-meta {
    font-size: 12px;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }

  /* Task & worker editorial rows with subtle status rail */
  .task-item {
    position: relative;
    padding: 16px 18px;
    gap: 10px;
    border-inline-start: 3px solid transparent;
    transition: background-color .18s ease, border-color .18s ease;
  }
  .task-item.st-waiting { border-inline-start-color: var(--warn); }
  .task-item.st-active { border-inline-start-color: var(--accent); }
  .task-item.st-done { border-inline-start-color: var(--ok); }
  .task-item.st-err { border-inline-start-color: var(--err); }
  .task-item.st-private { border-inline-start-color: var(--border-strong); }
  .task-item.focus-flash {
    background: var(--accent-soft);
  }
  .task-head-left {
    display: grid;
    gap: 4px;
    min-width: 0;
    flex: 1 1 220px;
  }
  .task-title {
    font-size: 16px;
    font-weight: 680;
    line-height: 1.45;
    letter-spacing: -.01em;
    overflow-wrap: anywhere;
  }
  .meta-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
    font-size: 13px;
    color: var(--ink-2);
    line-height: 1.45;
  }
  .meta-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12.5px;
    color: var(--ink-2);
  }
  .meta-tag {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: 6px;
    background: var(--surface-2);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 600;
  }
  .question-cta {
    width: 100%;
    justify-content: space-between;
    text-align: left;
    padding: 10px 14px;
    border-radius: 12px;
    background: var(--warn-soft);
    border-color: var(--warn);
    color: var(--warn);
    white-space: normal;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
  .question-cta::after {
    content: '›';
    font-size: 18px;
    font-weight: 700;
    flex: none;
    margin-left: 8px;
  }
  .deliverable-wrap {
    display: grid;
    gap: 6px;
    padding: 12px 14px;
    border-radius: 12px;
    background: var(--surface-2);
    border-inline-start: 3px solid var(--accent);
    max-width: 74ch;
  }
  .deliverable-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .deliverable-label {
    font-size: 12px;
    font-weight: 700;
    color: var(--accent-ink);
    letter-spacing: .02em;
  }
  .deliverable-body {
    font-size: 14.5px;
    line-height: 1.65;
    color: var(--ink);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .copy-mini {
    min-height: 44px;
    padding: 0 11px;
    font-size: 12.5px;
    border-radius: 8px;
    border-color: var(--border);
    background: var(--surface);
    color: var(--ink-2);
  }
  .copy-mini:hover:not(:disabled) { color: var(--ink); border-color: var(--border-strong); }
  .copy-mini.copied { background: var(--ok); border-color: var(--ok); color: #fff; }

  /* Subtle collapsible disclosures (task details, advanced controls, worker settings) */
  details.task-disclosure, details.worker-settings {
    border-top: 1px solid var(--border);
    padding-top: 4px;
    font-size: 13.5px;
    color: var(--ink-2);
  }
  details.task-disclosure summary, details.worker-settings summary {
    cursor: pointer;
    min-height: 44px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-weight: 600;
    color: var(--ink-2);
    list-style: none;
  }
  details.task-disclosure summary::-webkit-details-marker,
  details.worker-settings summary::-webkit-details-marker { display: none; }
  details.task-disclosure summary::after,
  details.worker-settings summary::after {
    content: '展開 ⌄';
    font-size: 12px;
    font-weight: 600;
    color: var(--accent-ink);
    flex: none;
  }
  details.task-disclosure[open] summary::after,
  details.worker-settings[open] summary::after { content: '收起 ⌃'; }
  .disclosure-body {
    display: grid;
    gap: 12px;
    padding: 8px 0 6px;
  }
  .detail-block { display: grid; gap: 5px; }
  .detail-kicker {
    font-size: 12px;
    font-weight: 700;
    color: var(--ink-3);
    letter-spacing: .02em;
  }
  .attempt-list { display: grid; gap: 8px; }
  .attempt-row {
    padding-inline-start: 12px;
    border-inline-start: 2px solid var(--border-strong);
    display: grid;
    gap: 4px;
  }
  .attempt-row.current { border-inline-start-color: var(--accent); }
  .attempt-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    font-size: 13px;
    color: var(--ink);
    font-weight: 600;
  }

  /* Worker management hierarchy */
  .worker-item {
    padding: 16px 18px;
    gap: 10px;
    border-inline-start: 3px solid transparent;
    transition: background-color .18s ease, border-color .18s ease;
  }
  .worker-item.st-done { border-inline-start-color: var(--ok); }
  .worker-item.st-waiting { border-inline-start-color: var(--warn); }
  .worker-item.st-active { border-inline-start-color: var(--accent); }
  .worker-item.st-private { border-inline-start-color: var(--border-strong); }
  .worker-item.focus-flash { background: var(--accent-soft); }
  .worker-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .worker-identity {
    display: flex;
    align-items: center;
    gap: 11px;
    min-width: 0;
  }
  .worker-identity .avatar { width: 42px; height: 42px; }
  .worker-identity .muse-icon { width: 42px; height: 42px; border-radius: 50%; margin-right: 0; font-weight: 700; }
  .worker-name-col { display: grid; gap: 2px; min-width: 0; }
  .worker-name-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 16px;
    font-weight: 700;
    color: var(--ink);
    line-height: 1.3;
  }
  .worker-role {
    font-size: 12px;
    font-weight: 600;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--accent-soft);
    color: var(--accent-ink);
  }
  .worker-skill-line {
    font-size: 13px;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }
  .worker-metrics {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 14px;
    font-size: 13px;
    color: var(--ink-2);
    font-variant-numeric: tabular-nums;
  }
  .setting-group {
    display: grid;
    gap: 8px;
    padding-top: 10px;
    border-top: 1px dashed var(--border);
  }
  .setting-group:first-child { padding-top: 0; border-top: 0; }
  .setting-title {
    font-size: 12.5px;
    font-weight: 700;
    color: var(--ink-2);
  }
  .team-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 16px 18px;
    display: grid;
    gap: 10px;
  }
  .team-card.online {
    border-inline-start: 4px solid var(--accent);
  }
  .team-card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .pair-steps-trail {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .summary-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  @media (max-width: 540px) {
    .task-item, .worker-item { padding: 14px; }
    .filter-bar { padding: 10px 12px; }
    .filter-tab { padding: 0 10px; font-size: 13px; }
    .pair-steps-trail { grid-template-columns: 1fr; }
    .team-card { padding: 14px; }
  }
  @media (min-width: 960px) {
    #panel-workers .workers-layout,
    #panel-access .access-layout {
      display: grid;
      grid-template-columns: minmax(0, 1.45fr) minmax(300px, 1fr);
      gap: 18px;
      align-items: start;
    }
    #panel-workers .workers-side,
    #panel-access .access-side {
      display: grid;
      gap: 14px;
      position: sticky;
      top: 84px;
    }
    #panel-access .access-main {
      display: grid;
      gap: 16px;
      min-width: 0;
    }
  }
  @media (max-width: 959px) {
    #panel-access .access-layout,
    #panel-access .access-main,
    #panel-access .access-side {
      display: grid;
      gap: 16px;
      min-width: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .task-item, .worker-item { transition: none; }
  }
  @media (max-width: 540px) {
    .coast { padding: 16px 14px; border-radius: 16px; }
    .coast .art { width: 50%; opacity: .96; transform: translateX(7%); mask-image: linear-gradient(90deg, transparent, black 40%); }
    .coast .art g { transform: translate(353px, 56px) scale(.8) rotate(-5deg); }
    .coast p { max-width: 59%; font-size: 14px; }
    .coast h1 { max-width: 80%; }
    .people { gap: 4px; }
    .brand-sub { display: none; }
    .app-header .header-tools { gap: 0; }
    .app-header .brand { gap: 4px; }
    .app-header .brand-title { font-size: 17px; }
    .app-header .brand-mark { width: 26px; }
    .header-inner { padding: 7px 10px; gap: 3px; }
    #home-add { padding: 0 9px; font-size: 13px; }
    .people .avatar { width: 37px; height: 37px; }
    button.person { gap: 6px; padding: 3px; }
    .person small { font-size: 12px; }
    .people .manage { padding: 4px; font-size: 13px; }
  }
`;
