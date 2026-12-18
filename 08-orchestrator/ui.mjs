// Private Owner Console HTML — rebuilt from approved prototype/index.html design system
// Zero external dependencies, strict SHA-256 CSP, zero inline event handlers, zero native <select>
import { createHash } from 'node:crypto';
import { UI_CSS } from './ui-styles.mjs';
import { buildUiClientScript } from './ui-app.mjs';

// Canonical owner UI labels kept in sync with native/guidance.mjs product help
const OWNER_UI_LABELS = Object.freeze({
  addMuse: '＋ 新增 Muse',
  getPair: '取得連接指令',
  connectVerb: 'Connect',
  connected: '已連接',
  trialTask: '試派第一件事',
  dispatchVerb: '交辦',
  myMuse: '我的 Muse',
  enableTeam: '啟用智慧分工',
  teamInstr: '協作指令',
  roster: '可用名單',
});

// Function.toString() can preserve CRLF. HTML parsers normalize line endings before CSP checks.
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
    `style-src ${sha256Hash(UI_CSS)}`,
    `script-src ${sha256Hash(CLIENT_SCRIPT)}`,
    "img-src 'self' data:",
    "connect-src 'self'",
  ].join('; '),
});

export const ORCHESTRATOR_UI_HTML = `<!doctype html>
<html lang="zh-Hant" data-theme="glass">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<title>OmniMuse Orchestrator｜日常助理與協作工作空間</title>
<style>${UI_CSS}</style>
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
