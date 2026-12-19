"""Read-only private deployment check. Never inject a profile or print personal data."""
import json
import re
import sys
from urllib.parse import urlsplit

from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import sync_playwright


def measure(origin):
    if not re.fullmatch(r"https://[a-z0-9.-]+\.ts\.net:18545", origin):
        raise ValueError("private origin required")
    failures = []
    with sync_playwright() as pw:
        browser = pw.webkit.launch(headless=True)
        page = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True,
                                has_touch=True, service_workers="block")
        page.set_default_timeout(12000)

        def guard(route):
            req = route.request
            url = urlsplit(req.url)
            if (req.method == "GET" and req.url.startswith(origin + "/operator/")
                    and "probe" not in url.query):
                route.continue_()
            else:
                failures.append("blocked")
                route.abort()

        page.route("**/*", guard)
        page.on("pageerror", lambda _: failures.append("script"))
        page.on("requestfailed", lambda _: failures.append("network"))
        page.on("response", lambda r: failures.append("http") if r.status >= 400 else None)
        response = page.goto(origin + "/operator/orchestrator", wait_until="networkidle")
        if not response or response.status != 200:
            return {"error": "owner_page_unavailable", "http": response.status if response else None}
        if b'open-composer' not in response.body():
            return {"error": "owner_ui_missing_composer", "http": response.status}
        page.locator('.nav-btn:visible[data-tab="muse"]').click()
        page.locator(".main-muse").wait_for()
        result = page.evaluate("""async () => {
          const response = await fetch('/operator/api/status', {cache:'no-store', redirect:'error'});
          if (!response.ok) throw Error('status failed');
          const s = await response.json();
          const own = s.nativeBindings.filter(b => b.ownerMemberId === 'owner' && b.status === 'ready');
          const checked = own.filter(b => !b.profileDisabled);
          const result = {ready:own.length, disabled:own.length-checked.length, eligible:checked.length,
            identified:0, synced:0, nativeName:0, nativeImage:0, labelMatches:0, decodedImageMatches:0};
          const buttons = [...document.querySelectorAll('[data-act="pin-and-home"]')];
          for (const b of checked) {
            const p = s.ownerProfiles[b.bindingId];
            if (b.identityKey) result.identified++;
            if (Number.isFinite(Date.parse(p?.syncedAt))) result.synced++;
            const row = b.workerId===s.primaryWorkerId ? document.querySelector('.main-muse') : buttons.find(x => x.dataset.bid === b.bindingId &&
              x.dataset.worker === b.workerId)?.closest('.main-muse,.other-muse');
            const label = row?.querySelector('strong');
            if (p?.name?.trim()) {
              result.nativeName++;
              if (label?.getClientRects().length && label.firstChild?.textContent.trim() ===
                  (p.alias || p.name).trim()) result.labelMatches++;
            }
            if (!p?.avatar?.startsWith('data:image/')) continue;
            result.nativeImage++;
            const img = row?.querySelector('img.avatar-svg');
            if (!img || img.getAttribute('src') !== p.avatar) continue;
            try { await img.decode(); } catch { continue; }
            if (img.naturalWidth && img.naturalHeight && img.clientWidth && img.clientHeight)
              result.decodedImageMatches++;
          }
          return result;
        }""")
        browser.close()
    result["errors"] = len(failures)
    return result


def complete(result):
    count = result["eligible"]
    return count > 0 and not result["errors"] and all(
        result[key] == count for key in ("identified", "synced", "nativeName", "nativeImage",
                                         "labelMatches", "decodedImageMatches"))


if __name__ == "__main__":
    try:
        counts = measure(sys.argv[1])
    except (IndexError, ValueError, OSError, PlaywrightError) as error:
        print(json.dumps({"error": type(error).__name__}))
        sys.exit(2)
    print(json.dumps(counts))
    if "error" in counts:
        sys.exit(2)
    sys.exit(0 if complete(counts) else 1)
