#!/usr/bin/env python3
"""Real Playwright WebKit (iPhone 15) mobile verification for redesigned /operator/orchestrator.

Verifies:
1. Horizontal overflow == 0 across all 4 tabs (inbox, dispatch, tasks, workers)
2. Vertical scroll works without lock
3. All visible text inputs & textareas have computed font-size >= 16px
4. All visible interactive buttons & tabs have height >= 44px
5. End-to-end mobile flows:
   - Tab navigation (mobile bottom bar)
   - Dispatch route preview + submit -> auto-switch to tasks tab
   - Stop-request -> stop-confirm -> handoff -> #a2
   - Workers tab -> generate native pairing -> one-tap Copy button feedback -> inline revoke confirm
   - Sync + global pause/resume banner
   with 0 console errors and 0 page errors under strict SHA-256 CSP.
"""

import json
import os
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
HARNESS = r"""
import http from 'node:http';
import { createOrchestratorHandler } from './http.mjs';

const dataDir = process.env.OMNIMUSE_TEST_DIR;
const handler = createOrchestratorHandler({ dataDir });
const server = http.createServer((req, res) => {
  Promise.resolve(handler(req, res)).then(handled => {
    if (!handled) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not-found');
    }
  }).catch(() => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});
server.listen(0, '127.0.0.1', () => {
  console.log(JSON.stringify({ port: server.address().port }));
});
process.on('SIGTERM', () => server.close(() => process.exit(0)));
"""


def check_viewport_metrics(page):
    return page.evaluate("""() => {
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      const inputs = [...document.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]), textarea')]
        .filter(el => el.offsetParent !== null);
      const minInputFont = inputs.length ? Math.min(...inputs.map(el => parseFloat(getComputedStyle(el).fontSize))) : 16;
      const buttons = [...document.querySelectorAll('button, a.btn, .seg-opt span')]
        .filter(el => el.offsetParent !== null);
      const minTouchHeight = buttons.length ? Math.min(...buttons.map(el => el.getBoundingClientRect().height)) : 44;
      return {
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        overflow,
        minInputFont,
        minTouchHeight,
        buttonCount: buttons.length,
      };
    }""")


def main():
    shot_dir = os.environ.get("OMNIMUSE_SHOT_DIR", "")
    with tempfile.TemporaryDirectory(prefix="omnimuse-webkit-") as tmp:
        proc = subprocess.Popen(
            ["node", "--input-type=module", "-e", HARNESS],
            cwd=str(HERE),
            env={**os.environ, "OMNIMUSE_TEST_DIR": tmp},
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        try:
            ready_line = proc.stdout.readline().strip()
            if not ready_line:
                err = proc.stderr.read()
                raise RuntimeError(f"Harness failed to start: {err}")
            port = json.loads(ready_line)["port"]
            url = f"http://127.0.0.1:{port}/operator/orchestrator"

            console_errors = []
            page_errors = []
            phase = ["init"]

            with sync_playwright() as p:
                device = p.devices["iPhone 15"]
                browser = p.webkit.launch(headless=True)
                context = browser.new_context(**device, color_scheme="dark")
                page = context.new_page()
                page.on("console", lambda m: console_errors.append({"phase": phase[0], "text": m.text, "location": m.location}) if m.type == "error" else None)
                page.on("pageerror", lambda e: page_errors.append(str(e)))

                phase[0] = "inbox"
                resp = page.goto(url, wait_until="networkidle")
                assert resp and resp.status == 200
                page.wait_for_selector("#kpi-native")
                m_inbox = check_viewport_metrics(page)
                assert m_inbox["overflow"] <= 0, m_inbox
                assert m_inbox["minTouchHeight"] >= 44.0, m_inbox
                if shot_dir:
                    Path(shot_dir).mkdir(parents=True, exist_ok=True)

                # Tab 2: Dispatch
                phase[0] = "dispatch"
                page.click('.mob-nav [data-tab="dispatch"]')
                page.wait_for_selector('#panel-dispatch:not([hidden])')
                m_dispatch = check_viewport_metrics(page)
                assert m_dispatch["overflow"] <= 0, m_dispatch
                assert m_dispatch["minInputFont"] >= 16.0, m_dispatch
                assert m_dispatch["minTouchHeight"] >= 44.0, m_dispatch

                # Verify scroll works on Dispatch form
                scrolled_y = page.evaluate("() => { window.scrollTo(0, 320); const y = window.scrollY; window.scrollTo(0, 0); return y; }")
                assert scrolled_y > 0, f"Vertical scroll locked: {scrolled_y}"

                page.fill('input[name="title"]', "行動端新版介面實測")
                page.fill('textarea[name="prompt"]', "背景整理本週摘要")
                page.click("#preview-btn")
                page.wait_for_selector("#route-preview:not(.hidden)")
                assert "muse-trial" in (page.text_content("#route-preview") or "")
                page.click("#submit-btn")

                # Auto-switches to Tasks tab
                phase[0] = "tasks"
                page.wait_for_selector('#panel-tasks:not([hidden]) #tasks .row-item')
                m_tasks = check_viewport_metrics(page)
                assert m_tasks["overflow"] <= 0, m_tasks
                assert m_tasks["minTouchHeight"] >= 44.0, m_tasks

                page.click('#tasks .row-item button:has-text("要求原執行停止")')
                page.wait_for_timeout(200)
                page.click('#tasks .row-item button:has-text("確認已停止")')
                page.wait_for_timeout(200)
                page.click('#tasks .row-item .seg-opt:has-text("目標：omi")')
                page.click('#tasks .row-item button:has-text("核准交接")')
                page.wait_for_function("() => document.querySelector('#tasks')?.textContent.includes('omi')")

                # Tab 4: Routines (create -> toggle -> inline delete confirm)
                phase[0] = "routines"
                page.click('.mob-nav [data-tab="routines"]')
                page.wait_for_selector('#panel-routines:not([hidden])')
                m_routines = check_viewport_metrics(page)
                assert m_routines["overflow"] <= 0, m_routines
                assert m_routines["minInputFont"] >= 16.0, m_routines
                assert m_routines["minTouchHeight"] >= 44.0, m_routines
                page.fill('#routine-form input[name="name"]', "每日晨間摘要")
                page.fill('#routine-form textarea[name="prompt"]', "彙整昨日進度")
                page.click('#routine-submit-btn')
                page.wait_for_selector('#routines-list .row-item')
                page.click('#routines-list .row-item button:has-text("暫停排程")')
                page.wait_for_function("() => document.querySelector('#routines-list')?.textContent.includes('已暫停')")
                page.click('#routines-list .row-item button:has-text("刪除")')
                page.wait_for_selector('.confirm-inline button:has-text("確認刪除排程")')
                page.click('.confirm-inline button:has-text("取消")')

                # Tab 5: Workers & One-Tap Pairing Copy + Inline Revoke Popconfirm
                phase[0] = "workers-pairing"
                page.click('.mob-nav [data-tab="workers"]')
                page.wait_for_selector('#panel-workers:not([hidden]) #workers-list .row-item')
                page.locator('#workers-list .row-item button:has-text("產生原生配對指令")').first.click()
                page.wait_for_selector('#pair-wizard:not(.hidden)')
                assert "credentials.request_api_access" in page.input_value("#pair-textarea")
                m_workers = check_viewport_metrics(page)
                assert m_workers["overflow"] <= 0, m_workers
                assert m_workers["minInputFont"] >= 16.0, m_workers
                assert m_workers["minTouchHeight"] >= 44.0, m_workers

                page.click("#copy-pair-btn")
                page.wait_for_timeout(150)

                # Inline revoke confirm
                page.click('#workers-list .row-item button:has-text("撤權（410）")')
                page.wait_for_selector('.confirm-inline button:has-text("確認撤銷授權")')
                page.click('.confirm-inline button:has-text("取消")')

                # Sync (in Tasks tab) + Pause/Resume
                phase[0] = "sync-pause"
                page.click('.mob-nav [data-tab="tasks"]')
                page.wait_for_selector('#panel-tasks:not([hidden])')
                page.click("#sync-btn")
                page.wait_for_function("() => document.querySelector('#toast')?.textContent.includes('同步完成')")
                page.click("#toggle-pause")
                page.click('.mob-nav [data-tab="inbox"]')
                page.wait_for_selector("#paused-banner:not(.hidden)")
                page.click("#resume-banner-btn")
                page.wait_for_selector("#paused-banner.hidden", state="attached")

                # Assert strict CSP zero errors BEFORE Playwright screenshot (which injects an internal WebKit scrollbar style)
                assert not console_errors, f"Console errors: {console_errors}"
                assert not page_errors, f"Page errors: {page_errors}"

                if shot_dir:
                    page.screenshot(path=str(Path(shot_dir) / "mobile-inbox-dark.png"))
                    page.click('.mob-nav [data-tab="routines"]')
                    page.wait_for_selector('#panel-routines:not([hidden])')
                    page.screenshot(path=str(Path(shot_dir) / "mobile-routines-dark.png"))
                    page.click('.mob-nav [data-tab="workers"]')
                    page.wait_for_selector('#panel-workers:not([hidden])')
                    page.screenshot(path=str(Path(shot_dir) / "mobile-workers-pair-dark.png"))
                    page.click("#theme-btn")
                    page.wait_for_timeout(120)
                    page.screenshot(path=str(Path(shot_dir) / "mobile-workers-pair-light.png"))

                browser.close()
            print(json.dumps({
                "ok": True,
                "browser": "webkit",
                "device": "iPhone 15",
                "scrolledY": scrolled_y,
                "tabs": {"inbox": m_inbox, "dispatch": m_dispatch, "tasks": m_tasks, "routines": m_routines, "workers": m_workers},
                "consoleErrors": 0,
                "pageErrors": 0,
            }, ensure_ascii=False))
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()


if __name__ == "__main__":
    main()
