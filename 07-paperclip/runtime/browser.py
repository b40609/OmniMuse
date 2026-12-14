"""Headless UI smoke. A loopback fixture supplies the private ingress identity."""
import os
import sys
import time
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


def check(browser, width, height, base):
    page = browser.new_page(viewport={"width": width, "height": height}, service_workers="block",
                            ignore_https_errors=True, is_mobile=width < 768, has_touch=width < 768)
    errors, failures, blocked = [], [], []
    page.on("pageerror", lambda _: errors.append("runtime"))
    page.on("console", lambda msg: errors.append("console") if msg.type == "error" else None)
    page.on("response", lambda r: failures.append((r.status, urlsplit(r.url).path)) if r.status >= 400 else None)

    def guard(route):
        if route.request.url.startswith(base + "/"):
            route.continue_()
        else:
            blocked.append("external")
            route.abort()

    page.route("**/*", guard)
    page.goto(base + "/operator", wait_until="domcontentloaded", timeout=60000)
    email = page.locator('input[type=email]')
    email.wait_for(timeout=30000)
    size = email.evaluate("e => parseFloat(getComputedStyle(e).fontSize)")
    measure = "() => document.documentElement.scrollWidth - window.innerWidth"
    overflow = page.evaluate(measure)
    scroll = page.evaluate("""() => {
      const root = document.scrollingElement;
      window.scrollTo(0, root.scrollHeight);
      const ok = root.scrollHeight <= innerHeight || root.scrollTop > 0;
      window.scrollTo(0, 0);
      return ok;
    }""")
    email.fill("operator@example.test")
    page.locator('input[type=password]').fill(os.environ["OMNIMUSE_OPERATOR_PASSWORD"])
    with page.expect_response(lambda r: urlsplit(r.url).path == "/api/auth/sign-in/email") as login:
        page.locator('button[type=submit]').click()
    if login.value.status != 200:
        print("sign-in HTTP", login.value.status, flush=True)
        raise RuntimeError("login")
    email.wait_for(state="hidden")
    page.get_by_text("OmniMuse Trial", exact=True).first.wait_for(timeout=25000)
    page.wait_for_timeout(1200)
    overflow = max(overflow, page.evaluate(measure))
    print(browser.browser_type.name, width, "login=200", "overflow=", overflow, "font=", size, "scroll=", scroll, "errors=", len(errors),
          "http=", failures, "external=", len(blocked), flush=True)
    page.close()
    return scroll and size >= 16 and not (overflow or errors or failures or blocked)


if __name__ == "__main__":
    if os.getenv("OMNIMUSE_LOCAL_TEST") != "1":
        sys.exit(2)
    try:
        with sync_playwright() as playwright:
            chromium = playwright.chromium.launch(headless=True)
            results = [check(chromium, w, h, "https://127.0.0.1:" + str(int(sys.argv[1])))
                       for w, h in [(1440, 900), (390, 844)]]
            chromium.close()
            # Keep successive sign-ins outside Better Auth's short rate window.
            time.sleep(12)
            webkit = playwright.webkit.launch(headless=True)
            results.append(check(webkit, 390, 844, "https://127.0.0.1:" + str(int(sys.argv[1]))))
            webkit.close()
        sys.exit(0 if all(results) else 1)
    except Exception as exc:
        import traceback
        print("browser check failed", type(exc).__name__,
              [(frame.name, frame.lineno) for frame in traceback.extract_tb(exc.__traceback__)][-8:], flush=True)
        sys.exit(1)
