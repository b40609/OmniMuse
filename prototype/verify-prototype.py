import pathlib
import sys
from playwright.sync_api import sync_playwright

PROTO_PATH = pathlib.Path(__file__).resolve().parent / "index.html"
PROTO_URI = PROTO_PATH.as_uri()
WIDTHS = [320, 393, 728, 1280]
SCHEMES = ["light", "dark"]
SCENARIOS = [
    "j1-onboarding",
    "j2-quiet",
    "j2-offline",
    "j3-decision",
    "j4-artifact",
    "j5-nextday",
    "j6-friend",
]


def check_layout_metrics(page, width, scheme, label):
    metrics = page.evaluate(
        """(isMobile) => {
        const doc = document.documentElement;
        const overflowPx = doc.scrollWidth - window.innerWidth;
        const bodyOverflowY = getComputedStyle(document.body).overflowY;
        const htmlOverflowY = getComputedStyle(doc).overflowY;

        const smallInputs = [];
        for (const el of document.querySelectorAll('input, textarea, select')) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          if (el.type === 'checkbox' || el.type === 'radio') continue;
          const fs = parseFloat(getComputedStyle(el).fontSize);
          if (fs < 16) {
            smallInputs.push({ tag: el.tagName, id: el.id, fontSize: fs });
          }
        }

        const smallTargets = [];
        if (isMobile) {
          for (const el of document.querySelectorAll('button, select, summary, input:not([type="checkbox"])')) {
            const st = getComputedStyle(el);
            if (st.display === 'none' || st.visibility === 'hidden') continue;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            if (r.height < 43.5 || r.width < 43.5) {
              smallTargets.push({
                tag: el.tagName,
                text: (el.textContent || el.id || '').trim().slice(0, 24),
                w: Math.round(r.width * 10) / 10,
                h: Math.round(r.height * 10) / 10
              });
            }
          }
        }
        return {
          overflowPx,
          scrollBlocked: bodyOverflowY === 'hidden' || htmlOverflowY === 'hidden',
          smallInputs,
          smallTargets
        };
      }""",
        width < 700,
    )
    assert metrics["overflowPx"] <= 0, f"[{width}px {scheme} {label}] Horizontal overflow: {metrics['overflowPx']}px"
    assert not metrics["scrollBlocked"], f"[{width}px {scheme} {label}] Vertical scroll locked"
    assert not metrics["smallInputs"], f"[{width}px {scheme} {label}] Input font-size < 16px: {metrics['smallInputs']}"
    assert not metrics["smallTargets"], f"[{width}px {scheme} {label}] Touch target < 44px: {metrics['smallTargets']}"


def run_verification():
    console_errors = []
    page_errors = []
    external_requests = []

    with sync_playwright() as p:
        browser = p.webkit.launch(headless=True)
        print(f"Engine: WebKit {browser.version}")

        # Part 1: 4 widths x 2 color schemes x 7 key views (Quiet, Pending, Abnormal, Onboarding, Artifacts, NextDay, Friend)
        for scheme in SCHEMES:
            for w in WIDTHS:
                ctx = browser.new_context(
                    viewport={"width": w, "height": 844},
                    color_scheme=scheme,
                )
                page = ctx.new_page()
                page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
                page.on("pageerror", lambda e: page_errors.append(str(e)))
                page.on("request", lambda r: external_requests.append(r.url) if not r.url.startswith("file://") else None)

                page.goto(PROTO_URI)
                page.evaluate("localStorage.clear()")
                page.reload()
                if scheme == "light":
                    page.locator("#btn-theme-toggle").click()
                assert page.locator("html").get_attribute("data-theme") == scheme

                for sc in SCENARIOS:
                    page.select_option("#scenario-jump", sc)
                    check_layout_metrics(page, w, scheme, sc)

                # Test scroll responsiveness on content-rich view
                page.select_option("#scenario-jump", "j3-decision")
                scrollable = page.evaluate(
                    """() => {
                    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
                    if (maxScroll <= 0) return true;
                    window.scrollTo(0, Math.min(80, maxScroll));
                    return window.scrollY > 0;
                    }"""
                )
                assert scrollable, f"[{w}px {scheme}] Failed to scroll vertically"
                ctx.close()
        print("PASS: Multi-breakpoint (320, 393, 728, 1280 px) x Light/Dark layout, 0 overflow, >=16px inputs, >=44px mobile touch targets")

        # Part 2: End-to-End 6-Row ROADMAP Acceptance Journey + Keyboard Focus
        ctx = browser.new_context(viewport={"width": 393, "height": 852}, color_scheme="light")
        page = ctx.new_page()
        page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        page.on("request", lambda r: external_requests.append(r.url) if not r.url.startswith("file://") else None)

        page.goto(PROTO_URI)
        page.evaluate("localStorage.clear()")
        page.reload()

        # --- Row 1: 全新安裝 → 接入 (No fake name before connect, resume mid-way, single assistant ready) ---
        page.select_option("#scenario-jump", "j1-onboarding")
        step1_text = page.locator("#omnimuse-root").inner_text()
        assert "小禾" not in step1_text, "Row 1 FAIL: Fake assistant name shown before source connection"
        page.get_by_role("button", name="產生一次性配對指引").click()
        assert "尚未取得（等待來源回應）" in page.locator("#omnimuse-root").inner_text()

        # Timeout recovery & Leave + Reload resume
        page.get_by_role("button", name="模擬逾時未回應").click()
        assert "授權等待逾時" in page.locator("#omnimuse-root").inner_text()
        page.get_by_role("button", name="模擬切換 App／鎖屏後回來").click()
        page.reload()
        assert "回到第 2 步" in page.locator("#omnimuse-root").inner_text()
        page.get_by_role("button", name="繼續連接我的 Muse（回到第 2 步）").click()
        assert "已從上次離開處恢復進度（第 2 步）" in page.locator("#omnimuse-root").inner_text()

        page.get_by_role("button", name="模擬原 Muse 已回應並驗證").click()
        assert "已收到來源回應：小禾" in page.locator("#omnimuse-root").inner_text()
        page.get_by_role("button", name="帶入兩份報價草稿開始交辦").click()
        assert "小禾 · 主助理" in page.locator("#omnimuse-root").inner_text()
        assert not page.get_by_role("button", name="送出交辦").is_disabled()
        print("PASS Row 1: Clean install -> resumable onboarding -> no fake data -> single own Muse can dispatch")

        # --- Row 2: 首頁 → 指定 → 失聯 (Per-target drafts, insert chip no send, 2x refresh + rebind mismatch no silent reroute) ---
        page.get_by_role("button", name="我的 Muse").click()
        page.get_by_role("button", name="模擬連接自有「松子」").click()
        page.get_by_role("button", name="指定交辦給松子").click()

        page.locator("#main-composer-input").fill("給松子的專屬兩份報價草稿")
        page.select_option("#target-select", "auto-he")
        page.locator("#main-composer-input").fill("給小禾的另一份獨立草稿")
        page.select_option("#target-select", "pin-songzi")
        assert page.locator("#main-composer-input").input_value() == "給松子的專屬兩份報價草稿"

        # Phrase chip inserts without sending
        page.get_by_role("button", name="＋保留原幣").click()
        assert "保留原幣" in page.locator("#main-composer-input").input_value()
        assert "尚未送出" in page.locator("#omnimuse-root").inner_text()

        # Simulate Songzi offline -> 2 refreshes -> rebind mismatch
        page.get_by_role("button", name="模擬松子離線").click()
        send_btn = page.get_by_role("button", name="送出交辦")
        assert send_btn.is_disabled(), "Row 2 FAIL: Send button must be disabled when pinned target is offline"
        page.get_by_role("button", name="模擬背景更新狀態（驗證不改派）").click()
        page.get_by_role("button", name="模擬背景更新狀態（驗證不改派）").click()
        assert "已刷新 2 次仍不改派" in page.locator("#omnimuse-root").inner_text()
        assert page.locator("#target-select").input_value() == "pin-songzi"

        page.get_by_role("button", name="模擬同位置換綁異帳號").click()
        assert "同位置換綁不同帳號識別" in page.locator("#omnimuse-root").inner_text()
        assert send_btn.is_disabled(), "Row 2 FAIL: Send must stay blocked on account rebind mismatch"

        # Explicit user reassignment unlocks send without auto-sending
        page.get_by_role("button", name="改指定給主助理 小禾（保留草稿帶入）").click()
        assert page.locator("#target-select").input_value() == "auto-he"
        assert not page.get_by_role("button", name="送出交辦").is_disabled()
        print("PASS Row 2: Separate drafts, chip insert no-send, 2x refresh & rebind mismatch block silent reroute")

        # --- Row 3: 交辦 → 等待 → 提問 (Queued/Accepted/Running distinct, defer, phone answered first invalidates stale desktop & keeps input) ---
        page.get_by_role("button", name="送出交辦").click()
        task_text = page.locator("#omnimuse-root").inner_text()
        assert "1. 排隊中" in task_text and "2. 已接單" in task_text and "3. 執行中" in task_text
        page.get_by_role("button", name="等你回覆", exact=True).click()
        page.get_by_role("button", name="首頁").click()

        # Defer and resume
        page.get_by_role("button", name="延到明天 09:30").click()
        assert "已延至 明天 09:30" in page.locator("#omnimuse-root").inner_text()
        page.get_by_role("button", name="現在就回來決定").click()

        # Desktop user types draft, then phone answers first
        desktop_draft = "桌機正在輸入：順便確認教育版折扣與發票抬頭"
        page.locator("#decision-reply-input").fill(desktop_draft)
        page.get_by_role("button", name="模擬手機端已先回覆").click()
        assert "手機端已於剛才先回覆此題" in page.locator("#omnimuse-root").inner_text()
        assert page.locator("#decision-reply-input").input_value() == desktop_draft
        assert page.get_by_role("button", name="確認此基準並交件").count() == 0
        page.get_by_role("button", name="將保留輸入改作為途中補充送出").click()
        assert desktop_draft in page.locator("#omnimuse-root").inner_text()
        print("PASS Row 3: Queued/Accepted/Running separated, home defer works, phone-first invalidates stale choice & preserves input")

        # --- Row 4: 任務 → 成果 → 修訂 (Original currency, billing period, missing item, source, column revision, dependency check, stale v1 blocked) ---
        page.get_by_role("button", name="開啟《兩份報價比較表》").click()
        art_text = page.locator("#omnimuse-root").inner_text()
        for token in ["USD 48 / 月", "JPY 79,200 / 年", "缺漏 · 證據不足", "polaris p.2 / breeze p.1"]:
            assert token in art_text, f"Row 4 FAIL: Missing {token}"

        # Stale v1 comment blocked when v2 exists
        page.get_by_role("button", name="模擬從舊畫面送出針對 v1 的過期意見（驗證防誤套用）").click()
        assert "已攔截過期基版意見" in page.locator("#omnimuse-root").inner_text()

        # Select total12m column and generate v2 revision
        page.locator("tr.selectable-row").nth(1).click()
        page.get_by_role("button", name="產生 v2 修訂提案並看差異").click()

        # Uncheck dependent rate footnote -> verify dependency conflict block
        checkboxes = page.locator(".diff-item input[type='checkbox']")
        checkboxes.nth(1).uncheck()
        assert "偵測到局部採用相依衝突" in page.locator("#omnimuse-root").inner_text()
        page.get_by_role("button", name="一併勾選匯率基準註記").click()
        page.get_by_role("button", name="套用勾選變更為已採用版本").click()

        adopted_text = page.locator("#omnimuse-root").inner_text()
        assert "USD 576" in adopted_text and "約 NT$ 18,720" in adopted_text and "JPY 79,200" in adopted_text
        print("PASS Row 4: Original currency/cycle/missing/source shown, column revision, stale v1 blocked, partial adoption with dependency check")

        # --- Row 5: 隔日回來 → 找到報價 (Keyboard '/' shortcut, 2-char '報價' search, continue/modify/branch/copy) ---
        page.get_by_role("button", name="首頁").click()
        assert "接著做" in page.locator("#omnimuse-root").inner_text()
        page.keyboard.press("/")
        search_inp = page.locator("#global-search-input")
        assert search_inp.is_visible()
        search_inp.fill("報價")
        search_text = page.locator(".search-panel").inner_text()
        assert "兩份雲端方案報價比較表" in search_text
        for action_label in ["繼續", "修改（產新版）", "另開（引用原件）", "複製（僅帶設定）"]:
            assert action_label in search_text

        page.get_by_role("button", name="複製（僅帶設定）").click()
        assert "複製可重用工作設定" in page.locator("#omnimuse-root").inner_text()

        # Re-open search, test full-width/variant '臺幣' & 'ＵＳＤ' normalization, then '繼續' lands on exact adopted v2-partial version
        page.get_by_role("button", name="全域搜尋").click()
        page.locator("#global-search-input").fill("臺幣")
        assert "兩份雲端方案報價比較表" in page.locator(".search-panel").inner_text()
        page.locator("#global-search-input").fill("ＵＳＤ")
        assert "兩份雲端方案報價比較表" in page.locator(".search-panel").inner_text()
        page.locator("#global-search-input").fill("報價")
        page.get_by_role("button", name="繼續", exact=True).click()
        assert "v2（局部採用版" in page.locator("#omnimuse-root").inner_text()

        # Verify mobile back-navigation recovery on mobile drill-down
        page.get_by_role("button", name="返回成果庫").click()
        assert "報價比較表與研究摘要分開開啟" in page.locator("#omnimuse-root").inner_text()
        page.get_by_role("button", name="兩份雲端方案報價比較表").click()
        print("PASS Row 5: Next-day resume items, keyboard '/' shortcut, 2-char '報價' + variant search hit, 4 continuation verbs & mobile back nav verified")

        # --- Row 6: 朋友視角 → 分享預覽 (Strict isolation & instant revocation) ---
        page.get_by_role("button", name="分享與朋友視角預覽").click()
        page.get_by_role("button", name="以朋友收件者視角預覽").click()
        friend_text = page.locator("#omnimuse-root").inner_text()
        assert "固定版本分享 · v2（局部採用台幣換算固定版）" in friend_text
        assert "兩份雲端方案報價比較表" in friend_text
        # Verify private items, drafts, other schedules, nav tabs are absent
        assert "給松子的專屬兩份報價草稿" not in friend_text
        assert "明日 09:30 報價複查提醒" not in friend_text
        assert page.locator(".app-nav").count() == 0

        page.get_by_role("button", name="立即撤銷此分享連結").click()
        revoked_text = page.locator("#omnimuse-root").inner_text()
        assert "此分享連結已被擁有者撤銷，無法再讀取內容" in revoked_text
        assert "USD 576" not in revoked_text

        # Keyboard Escape exits friend preview back to workspace
        page.keyboard.press("Escape")
        assert page.locator(".app-nav").count() == 1
        print("PASS Row 6: Friend recipient preview isolates private data/tools, revocation blocks access & Escape recovers navigation")

        ctx.close()
        browser.close()

    assert not console_errors, f"Console errors detected: {console_errors}"
    assert not page_errors, f"Page errors detected: {page_errors}"
    assert not external_requests, f"Unexpected external network requests: {external_requests}"
    print("ALL VERIFICATION CHECKS PASSED: 0 console errors, 0 page errors, 0 external requests.")


if __name__ == "__main__":
    try:
        run_verification()
    except Exception as exc:
        print(f"VERIFICATION FAILED: {exc}", file=sys.stderr)
        sys.exit(1)
