"""Exercise the synthetic demo only. Optional captures contain no real workspace data."""
import os
import subprocess
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parent
out = Path(sys.argv[1]) if len(sys.argv) > 1 else None
if out:
    out.mkdir(parents=True, exist_ok=True)
server = subprocess.Popen(["node", "serve-isolated-preview.mjs"], cwd=root, stdout=subprocess.PIPE,
                          env={**os.environ, "OMNI_PREVIEW_PORT": "0"})
try:
    origin = server.stdout.readline().decode().split(" ")[0]
    assert origin.startswith("http://127.0.0.1:") and int(origin.split(":")[-1]) > 0
    with sync_playwright() as pw:
        browser = pw.webkit.launch(headless=True)
        for width, height in [(1280, 800), (390, 844)]:
            page = browser.new_page(viewport={"width": width, "height": height}, reduced_motion="reduce")
            page.set_default_timeout(6000)
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("response", lambda r: errors.append(r.status) if r.status >= 400 else None)
            page.goto(origin + "/operator/orchestrator", wait_until="networkidle")

            def capture(name):
                page.evaluate("document.fonts.ready")
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                assert not errors, errors
                if out:
                    page.screenshot(path=out / f"{name}-{width}.png", animations="disabled")
                print(width, name, flush=True)

            expect(page.get_by_text("是否先為方案甲鎖定 14 天報價有效期限？", exact=False).first).to_be_visible()
            capture("home")
            page.locator('[data-act="pick-q-opt"]:visible').first.click()
            expect(page.locator(".reply-input:visible").first).to_have_value("同意鎖定報價（不下單）")
            capture("decision")
            page.click('.nav-btn:visible[data-tab="artifacts"]')
            capture("library")
            page.locator('[data-act="select-artifact"]').filter(has_text="兩家雲端方案報價比較").first.click()
            for amount in ("USD 54", "USD 648", "TWD 25,200"):
                expect(page.locator(".document")).to_contain_text(amount)
            capture("result")
            if width == 390:
                page.locator(".seg-chk").first.check()
                capture("selection")
                page.click('[data-act="adopt-lines"]')
                expect(page.locator('[data-act="copy-adopted"]')).to_be_visible()
                page.locator('[data-act="copy-adopted"]').scroll_into_view_if_needed()
                capture("adopted")
                page.reload(wait_until="networkidle")
                page.click('.nav-btn:visible[data-tab="artifacts"]')
                page.locator('[data-act="select-artifact"]').filter(has_text="兩家雲端方案報價比較").first.click()
                expect(page.locator('[data-act="copy-adopted"]')).to_be_visible()
                assert not errors, errors
                print("adoption persisted after reload")
            page.close()
        browser.close()
finally:
    server.terminate()
    server.wait(timeout=5)
