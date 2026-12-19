// Private Owner Console HTML — Scheme A
// Zero external dependencies, strict SHA-256 CSP, zero inline event handlers, zero native <select>
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UI_CSS } from './ui-styles.mjs';
import { buildUiClientScript } from './ui-app.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
function loadLocalAvatarDataUrl(filename) {
  try {
    return 'data:image/jpeg;base64,' + readFileSync(join(HERE, 'assets', filename)).toString('base64');
  } catch {
    return '';
  }
}

// Canonical owner UI labels kept in sync with native/guidance.mjs product help
const OWNER_UI_LABELS = Object.freeze({
  addMuse: '＋ 新增 Muse',
  getPair: '取得連接指令',
  connectVerb: 'Connect',
  connected: '已連接',
  trialTask: '試派第一件事',
  dispatchVerb: '交辦',
  logo: 'data:image/svg+xml;base64,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="105 100 330 320">
    <linearGradient id="silver" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#696969"/><stop offset="1" stop-color="#d4d4d4"/></linearGradient>
    <path fill="url(#silver)" d="M114 377Q148 327 163 278C185 199 212 136 250 148Q290 158 281 241C277 282 280 310 291 309Q315 308 340 228C362 158 382 119 410 118Q388 196 388 269Q388 339 426 345Q416 384 386 378Q337 372 341 304Q318 369 273 369Q229 368 235 307L244 236Q227 219 211 282Q173 387 119 402Z"/>
  </svg>`).toString('base64'),
  avatars: Object.freeze({
    omi: loadLocalAvatarDataUrl('avatar-omi.jpg'),
    mochi: loadLocalAvatarDataUrl('avatar-mochi.jpg'),
  }),
  myMuse: '助理與連線',
  enableTeam: '啟用智慧分工',
  teamInstr: '協作指令',
  roster: '可用名單',
});

// Function.toString() and mixed CRLF/LF can mismatch HTML parser LF normalization before CSP checks.
const NORMALIZED_CSS = UI_CSS.replace(/\r\n?/g, '\n');
const CLIENT_SCRIPT = buildUiClientScript(JSON.stringify(OWNER_UI_LABELS)).replace(/\r\n?/g, '\n');
const sha256Hash = value => "'sha256-" + createHash('sha256').update(value).digest('base64') + "'";

export const ORCHESTRATOR_UI_HEADERS = Object.freeze({
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy': [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    `style-src ${sha256Hash(NORMALIZED_CSS)}`,
    `script-src ${sha256Hash(CLIENT_SCRIPT)}`,
    "img-src 'self' data:",
    "connect-src 'self'",
  ].join('; '),
});

export const ORCHESTRATOR_UI_HTML = `<!doctype html>
<html lang="zh-Hant" data-theme="warm">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<link rel="icon" type="image/svg+xml" href="${OWNER_UI_LABELS.logo}">
<title>OmniMuse Orchestrator｜日常助理與協作工作空間</title>
<style>${NORMALIZED_CSS}</style>
</head>
<body>
<div id="omnimuse-root" role="application" aria-label="OmniMuse 工作區"></div>
<script>${CLIENT_SCRIPT}</script>
</body>
</html>
`;

export function renderOrchestratorPage(res) {
  res.writeHead(200, ORCHESTRATOR_UI_HEADERS);
  res.end(ORCHESTRATOR_UI_HTML);
}
