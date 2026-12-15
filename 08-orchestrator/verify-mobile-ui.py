#!/usr/bin/env python3
"""Real Playwright WebKit (iPhone 15) mobile verification for /operator/orchestrator.

Verifies:
1. Horizontal overflow == 0
2. Vertical scroll works without lock
3. All visible inputs/textareas/selects have computed font-size >= 16px
4. All visible primary interactive buttons/links have height >= 44px
5. End-to-end mobile interaction (route preview, submit, stop-request, stop-confirm, handoff, pause/resume)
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


def main():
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
                context = browser.new_context(**device)
                page = context.new_page()
                page.on("console", lambda m: console_errors.append({"phase": phase[0], "loc": m.location, "text": m.text}) if m.type == "error" else None)
                page.on("pageerror", lambda e: page_errors.append(str(e)))

                phase[0] = "goto"
                resp = page.goto(url, wait_until="networkidle")
                assert resp and resp.status == 200, f"Unexpected HTTP {resp.status if resp else None}"
                page.wait_for_selector("#workers .card")

                phase[0] = "metrics"
                metrics = page.evaluate("""() => {
                  const overflow = document.documentElement.scrollWidth - window.innerWidth;
                  const inputs = [...document.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]), textarea, select')];
                  const minInputFont = Math.min(...inputs.map(el => parseFloat(getComputedStyle(el).fontSize)));
                  const buttons = [...document.querySelectorAll('button, a.nav-link, .seg-opt span')].filter(el => el.offsetParent !== null);
                  const minTouchHeight = Math.min(...buttons.map(el => el.getBoundingClientRect().height));
                  window.scrollTo(0, 400);
                  const scrolledY = window.scrollY;
                  window.scrollTo(0, 0);
                  return {
                    innerWidth: window.innerWidth,
                    scrollWidth: document.documentElement.scrollWidth,
                    overflow,
                    minInputFont,
                    minTouchHeight,
                    scrolledY,
                    buttonCount: buttons.length,
                  };
                }""")

                assert metrics["overflow"] <= 0, f"Horizontal overflow detected: {metrics}"
                assert metrics["minInputFont"] >= 16.0, f"Input font < 16px: {metrics}"
                assert metrics["minTouchHeight"] >= 44.0, f"Touch target < 44px: {metrics}"
                assert metrics["scrolledY"] > 0, f"Vertical scroll locked: {metrics}"

                # End-to-end mobile interaction
                phase[0] = "fill-and-preview"
                page.fill('input[name="title"]', "行動端 WebKit 實測任務")
                page.fill('textarea[name="prompt"]', "背景整理每週摘要")
                page.click("#preview-btn")
                page.wait_for_selector("#route-preview:not(.hidden)")
                preview_text = page.text_content("#route-preview")
                assert '"target": "muse-trial"' in preview_text, f"Unexpected preview: {preview_text}"

                phase[0] = "submit"
                page.click("#submit-btn")
                page.wait_for_selector("#tasks .task-item")

                # Stop-request -> stop-confirm -> handoff to omi
                phase[0] = "handoff"
                page.click('#tasks .task-item button:has-text("要求原執行停止")')
                page.wait_for_timeout(200)
                page.click('#tasks .task-item button:has-text("確認已停止")')
                page.wait_for_timeout(200)
                page.click('#tasks .task-item .seg-opt:has-text("目標：omi")')
                page.click('#tasks .task-item button:has-text("核准交接")')
                page.wait_for_function("() => document.querySelector('#tasks .task-item')?.textContent.includes('#a2')")

                # Sync button check
                phase[0] = "sync"
                page.click("#sync-btn")
                page.wait_for_function("() => document.querySelector('#toast')?.textContent.includes('已同步遠端')")

                # Global pause & alert dismiss & resume
                phase[0] = "pause-resume"
                page.click("#toggle-pause")
                page.wait_for_selector("#alerts .alert")
                page.click('#alerts .alert button:has-text("關閉")')
                page.click("#toggle-pause")
                page.wait_for_function("() => document.querySelector('#summary-line')?.textContent.includes('運作中')")

                # Re-check horizontal overflow after task cards rendered
                post_overflow = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
                assert post_overflow <= 0, f"Post-interaction overflow: {post_overflow}"

                browser.close()

            assert not console_errors, f"Console errors: {console_errors}"
            assert not page_errors, f"Page errors: {page_errors}"
            print(json.dumps({
                "ok": True,
                "browser": "webkit",
                "device": "iPhone 15",
                "metrics": metrics,
                "postInteractionOverflow": post_overflow,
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
