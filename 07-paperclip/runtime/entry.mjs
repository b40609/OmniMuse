import { createHash } from 'node:crypto';

// Private, same-origin sign-in. The browser talks to Paperclip directly.
const css = `
  * { box-sizing:border-box }
  body { margin:0; background:#edf3f6; color:#112932; font:16px/1.55 system-ui,sans-serif;
    overscroll-behavior:contain; touch-action:pan-y; -webkit-overflow-scrolling:touch }
  main { width:min(100%, 440px); margin:auto; padding:clamp(40px,12dvh,120px) 26px 32px }
  header { display:flex; align-items:center; gap:10px; padding-bottom:18px; border-bottom:1px solid #9fb6be;
    font-size:21px; font-weight:700; letter-spacing:-.6px }
  svg { color:#00605e }
  h1 { margin:36px 0 24px; font-size:28px; line-height:1.35 }
  label { display:block; margin-top:18px; font-weight:550 }
  input, button { display:block; width:100%; border-radius:6px; font:inherit; padding:12px 14px }
  input { margin-top:6px; background:white; border:1px solid #708890; color:inherit; font-size:16px }
  button { margin-top:26px; color:white; background:#00605e; border:0; cursor:pointer; font-weight:650 }
  :focus-visible { outline:3px solid #0675b2; outline-offset:3px }
  button:disabled { opacity:.7 }
  p { color:#a32221 }
  .orch-link { display:block; margin-top:16px; padding:12px 14px; text-align:center; border-radius:6px;
    border:1px solid #708890; background:white; color:#112932; text-decoration:none; font-weight:600 }
`;
const js = `
  const form = document.querySelector('form');
  const button = form.querySelector('button');
  const error = form.querySelector('p');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    error.textContent = '';
    try {
      const response = await fetch('/api/auth/sign-in/email', {
        method:'POST', credentials:'same-origin', redirect:'error', cache:'no-store',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify(Object.fromEntries(new FormData(form)))
      });
      if (response.ok) return location.replace('/');
      error.textContent = response.status === 401 ? '請確認操作員信箱和密碼。' : '登入失敗，請稍後重試。';
    } catch {
      error.textContent = '無法連線，請確認私網連線後再試。';
    } finally {
      form.elements.password.value = '';
      button.disabled = false;
    }
  });
`;
const hash = value => "'sha256-" + createHash('sha256').update(value).digest('base64') + "'";
const headers = {
  'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; connect-src 'self'; frame-ancestors 'none'; " +
    "base-uri 'none'; form-action 'none'; img-src data:; style-src " + hash(css) + "; script-src " + hash(js),
};
const html = `<!doctype html><html lang="zh-Hant-TW"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>登入 Paperclip · OmniMuse</title><link rel="icon" href="data:,"><style>${css}</style>
<main><header><svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
<path d="M24 14 13 25a6 6 0 0 1-8-9L17 4a8 8 0 0 1 11 11L15 28M11 18l9-9a2 2 0 0 1 3 3L13 22"
fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>OmniMuse</header>
<h1>登入 Paperclip</h1>
<form method="post">
<label>操作員信箱<input type="email" name="email" value="operator@example.test" autocomplete="username" required></label>
<label>密碼<input type="password" name="password" autocomplete="current-password" required></label>
<button type="submit">登入管理頁</button><p role="alert"></p>
</form><a class="orch-link" href="/operator/orchestrator">前往 OmniMuse Orchestrator 調度台</a></main><script>${js}</script></html>`;

export function entry(res) {
  res.writeHead(200, headers);
  res.end(html);
}
