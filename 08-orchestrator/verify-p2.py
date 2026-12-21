"""Two isolated WebKit sessions, a synthetic yesterday and a lost POST response."""

import os
import runpy
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
base = runpy.run_path(str(HERE / "verify-p1.py"))
metrics = base["metrics"]
HARNESS = (
    base["HARNESS"]
    .replace(
        "  console.log(origin);",
        "  handler.nativeStore.createPairing({workerId:'omi'});console.log(origin);",
    )
    .replace(
        "case 'sleep':",
        """
    case 'yesterday': ledger.recordAttemptUpdate(t.taskId,t.currentAttemptId,{
      attachments:[{id:'txt',name:'note.txt',mime:'text/plain',contentBase64:'YWJj'},{id:'img',name:'chart.png',mime:'image/png',dataUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAIAAAD/gAIDAAAAt0lEQVR4nO3QQQkAIADAQKMYySj2f1nBjwzhYAHGjbm2Lhv5wUfBggUrDxYsWHmwYMHKgwULVh4sWLDyYMGClQcLFqw8WLBg5cGCBSsPFixYebBgwcqDBQtWHixYsPJgwYKVBwsWrDxYsGDlwYIFKw8WLFh5sGDByoMFC1YeLFiw8mDBgpUHCxasPFiwYOXBggUrDxYsWHmwYMHKgwULVh4sWLDyYMGClQcLFqw8WLBg5cGCtZ5gHU+mL//2CtfYAAAAAElFTkSuQmCC'}],
      status:'done',summary:'Ａ案每月 USD 50，Ｂ案每年 JPY 72000。\\n稅額未列，保留原幣。'
    },Date.now()-86400000);break;
    case 'sleep':""",
    )
)


def walk(browser, device, origin):
    errors = []
    phone = browser.new_page(**device, color_scheme="dark", timezone_id="Asia/Taipei")
    desk = browser.new_page(
        viewport={"width": 1280, "height": 900},
        color_scheme="light",
        timezone_id="Asia/Taipei",
    )
    url = origin + "/operator/orchestrator"
    for page in (phone, desk):
        page.set_default_timeout(6000)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on(
            "response",
            lambda r: errors.append((r.url, r.status)) if r.status >= 400 else None,
        )
        page.on("requestfailed", lambda r: errors.append((r.url, r.failure)))
        page.on(
            "console", lambda m: errors.append(m.text) if m.type == "error" else None
        )

    def fixture(name):
        assert phone.request.post(origin + "/fixture/" + name).ok

    def data():
        return phone.request.get(origin + "/operator/api/tasks").json()

    def layout(page):
        for width in [320, 393, 728, 1280]:
            page.set_viewport_size({"width": width, "height": 850})
            m = metrics(page)
            assert (
                m["overflow"] <= 0
                and m["minInputFont"] >= 16
                and m["minTouchHeight"] >= 44
            ), m
        page.set_viewport_size(
            device["viewport"] if page == phone else {"width": 1280, "height": 900}
        )

    def action(page, name):
        page.locator(f'[data-act="{name}"]').first.click()

    def ensure_composer(page):
        if not page.locator("#main-composer-input").count():
            page.click('[data-act="open-composer"]:visible')

    def post(page):
        ensure_composer(page)
        with page.expect_response(
            lambda r: r.request.method == "POST" and r.url.endswith("/api/tasks")
        ) as req:
            page.click("#composer-submit-btn")
        assert req.value.ok, req.value.text()
        page.wait_for_selector(".drawer-scrim", state="detached")
        return req.value.json()

    fixture("ready")
    phone.goto(url, wait_until="networkidle")
    ensure_composer(phone)
    phone.fill("#main-composer-input", "臺灣雲端報價，保留原幣")

    # Drop the response after the host has committed. No real connection is interrupted.
    phone.evaluate("""() => {
      const original = window.fetch;
      window.fetch = async (path, opts) => {
        const response = await original(path,opts);
        if (path === '/operator/api/tasks' && opts.method === 'POST') {
          window.fetch = original;
          throw new TypeError('synthetic response lost');
        }
        return response;
      };
    }""")
    phone.click("#composer-submit-btn")
    phone.wait_for_selector("text=送出結果待確認")
    assert len(data()["tasks"]) == 1
    assert "臺灣雲端報價" not in phone.evaluate("JSON.stringify(sessionStorage)")
    phone.reload(wait_until="networkidle")
    ensure_composer(phone)
    phone.fill("#main-composer-input", "臺灣雲端報價，保留原幣")
    receipt = post(phone)
    assert len(data()["tasks"]) == 1 and receipt["deduplicated"]
    fixture("yesterday")
    phone.reload(wait_until="networkidle")
    phone.locator(".today-resume-card").filter(has_text="未讀").first.wait_for()
    def open_phone_sheet(name):
        phone.click('.nav-btn:visible[data-tab="muse"]')
        phone.click(".asst-head-menu > summary")
        phone.click(f'.asst-head-menu [data-sheet="{name}"]')

    open_phone_sheet("notif")
    phone.click(".notice-settings > summary")
    with phone.expect_response("**/api/library") as selected:
        action(phone, "notice-device")
    assert selected.value.ok
    phone.locator('[data-act="notice-device"]').filter(has_text="取消此裝置優先").wait_for(state="attached")
    desk.goto(url,wait_until="networkidle")
    assert desk.locator("#notice-count").count()==0
    desk.click('[data-sheet="notif"]:visible')
    desk.click(".notice-settings > summary")
    with desk.expect_response("**/api/library") as switched:
        action(desk, "notice-device")
    assert switched.value.ok
    desk.wait_for_selector("#notice-count",state="attached")
    desk.wait_for_load_state("networkidle")
    desk.reload(wait_until="networkidle")
    assert desk.locator("#notice-count").count()==1
    phone.locator('[data-act="refresh"]').first.evaluate("button=>button.click()")
    phone.wait_for_selector("#notice-count",state="detached")
    phone.wait_for_load_state("networkidle")
    assert phone.locator("#notice-count").count()==0
    phone.click('[data-act="notice-filter"][data-key="action"]')
    assert not phone.locator('[data-act="open-notice-ver"]').count()
    assert data()["library"]["notices"]
    phone.click('[data-act="notice-filter"][data-key="results"]')
    action(phone, "open-notice-ver")
    action(phone, "pin-artifact")
    phone.wait_for_selector('[data-act="pin-artifact"][data-next="0"]')
    phone.locator('[data-act="mark-read-pos"]').last.click()
    phone.wait_for_selector('.saved-position[data-pos="1"]')
    assert not data()["library"]["notices"]
    phone.click('.nav-btn:visible[data-tab="home"]')
    row = phone.locator(".today-resume-item").first
    for width in (320, 393, 430):
        phone.set_viewport_size({"width": width, "height": 740})
        # Resizing replaces the entire client tree. Measure the currently attached row.
        measured = phone.wait_for_function(
            """w=>innerWidth===w && document.querySelector('.today-resume-card')?.clientWidth""",
            arg=width,
        ).json_value()
        assert measured >= width - 48, (width, measured)
        assert "第 2 段" in row.inner_text() and "釘選" in row.inner_text()
        assert not row.locator('[data-act="hide-artifact"]').is_visible()
        open_phone_sheet("add-muse")
        assert not phone.locator("#new-muse-mail").is_visible()
        phone.fill("#new-muse-name", "保留名稱")
        phone.locator(".add-options summary").click()
        phone.fill("#new-muse-spec", "報價核對")
        phone.click(".add-muse-form [data-act=close-sheet]")
        open_phone_sheet("add-muse")
        assert phone.input_value("#new-muse-name") == "保留名稱"
        assert phone.input_value("#new-muse-spec") == "報價核對"
        phone.fill("#new-muse-spec", "")
        phone.click(".add-muse-form [data-act=close-sheet]")
        phone.click('.nav-btn:visible[data-tab="home"]')
    phone.locator(".resume-more summary").first.click()
    action(phone, "hide-artifact")
    phone.wait_for_selector('[data-act="restore-hidden"]')
    assert not phone.locator('[data-act="open-artifact"]').count()
    action(phone, "restore-hidden")
    phone.wait_for_selector('[data-act="open-artifact"]')
    desk.goto(url, wait_until="networkidle")
    assert "已釘選" in desk.inner_text("main") and "第 2 段" in desk.inner_text("main")
    action(desk, "toggle-search")
    desk.fill("#global-search-input", "台灣報價")
    assert "找不到符合" in desk.inner_text(".search-panel")
    desk.fill("#global-search-input", "找昨天的報價")
    assert desk.input_value("#global-search-input") == "找昨天的報價"
    assert desk.locator('.search-panel [data-val="昨天"]').is_visible()
    assert desk.locator(".search-panel .flat-row").count() == 2
    desk.click('[data-act="search-filter-type"][data-val="artifacts"]')
    assert desk.locator(".search-panel .flat-row").count() == 1
    desk.fill("#global-search-input", "a案")
    assert "交件" in desk.inner_text(".search-panel .flat-row")
    layout(desk)
    desk.click('.search-panel [data-act="open-artifact"]')
    desk.wait_for_selector('.saved-position:has-text("稅額未列")')
    desk.locator(".seg-chk").first.check()
    action(desk, "adopt-lines")
    desk.wait_for_selector("text=已採用（1 段）")
    layout(desk)
    desk.evaluate("() => new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))")
    with desk.expect_download() as original:
        action(desk, "download-original")
    assert original.value.path().read_bytes() == b"abc"
    region=desk.locator("svg[data-area]")
    region.evaluate('el=>el.scrollIntoView({block:"center",behavior:"instant"})')
    bounds=region.bounding_box()
    assert bounds and bounds["width"]>=90
    desk.mouse.move(round(bounds["x"])+10,round(bounds["y"])+10)
    desk.mouse.down()
    desk.mouse.move(round(bounds["x"])+60,round(bounds["y"])+50)
    desk.mouse.up()
    actual = desk.input_value("#revision-location")
    assert actual=="10,10,50,40", (actual,bounds,region.bounding_box())
    desk.locator(".paragraph .reading").first.evaluate('''el=>{
      const r=document.createRange();
      r.selectNodeContents(el);
      const s=window.getSelection();
      s.removeAllRanges();
      s.addRange(r);
    }''')
    action(desk, "use-selection")
    assert "USD 50" in desk.input_value("#revision-location")
    desk.fill(".rev-input", "保留原幣並加上年度總價")
    with desk.expect_response("**/revise") as revision:
        action(desk, "submit-revise")
    assert revision.value.ok, revision.value.text()
    t = data()["tasks"][0]
    assert len(t["attempts"]) == 2 and "第 1 段" in t["revisions"][0]["feedback"]
    assert "USD 50" in t["revisions"][0]["feedback"]
    fixture("done")
    phone.reload(wait_until="networkidle")
    row = phone.locator(".today-resume-item").filter(has_text="v2")
    assert "未讀" in row.inner_text()
    phone.click('.nav-btn:visible[data-tab="artifacts"]')
    phone.click('[data-act="artifact-filter"][data-val="unread"]')
    with phone.expect_response("**/library"):
        phone.locator('[data-act="select-artifact"]').filter(has_text="v2").click()
    phone.click('[data-act="artifact-sub"][data-val="diff"]')
    assert "USD 600" in phone.inner_text("main")
    action(phone, "close-detail")
    assert phone.locator('[data-act="artifact-filter"][data-val="unread"]').get_attribute("aria-pressed") == "true"
    assert phone.locator('[data-act="select-artifact"]').filter(has_text="v2").count() == 0
    phone.click('.nav-btn:visible[data-tab="home"]')
    row.locator('[data-act="open-artifact"]').click()
    assert "返回今日待決" in phone.inner_text("main")
    phone.click('[data-act="artifact-sub"][data-val="diff"]')
    assert "USD 600" in phone.inner_text("main")
    layout(phone)
    phone.click('.nav-btn:visible[data-tab="artifacts"]')
    phone.click('[data-act="artifact-filter"][data-val="adopted"]')
    assert phone.locator('[data-act="select-artifact"]').count() == 1
    assert "已採用" in phone.inner_text('[data-act="select-artifact"]')
    phone.click('.nav-btn:visible[data-tab="home"]')
    phone.click('[data-act="go-tab"][data-tab="tasks"]:visible')
    phone.click('[data-sheet="new-routine"]')
    phone.fill("#rt-name", "每週合成摘要")
    phone.fill("#rt-prompt", "列出本週摘要")
    phone.click('[data-act="rt-cycle"][data-val="weekly"]')
    phone.click('[data-act="rt-day"][data-val="2"]')
    preview = []
    def approve_routine(dialog):
        preview.append(dialog.message)
        dialog.accept()
    phone.once("dialog", approve_routine)
    action(phone, "submit-routine")
    assert all(label in preview[0] for label in (
        "每週二", "列出本週摘要", "可讀取", "建立任務", "記錄交件", "付款", "另行授權"
    ))
    action(phone, "routine-skip")
    phone.wait_for_selector("text=取消略過")
    layout(phone)
    phone.click('.nav-btn:visible[data-tab="home"]')
    phone.click(".today-more-section > summary")
    assert "未讀取 Muse 原生排程" in phone.inner_text("main")
    assert "每週合成摘要" in phone.inner_text(
        "main"
    ) and "Asia/Taipei" in phone.inner_text("main")
    phone.click('[data-act="go-tab"][data-tab="tasks"]:visible')
    action(phone, "routine-toggle")
    phone.wait_for_selector('[data-act="routine-toggle"][data-next="1"]')
    phone.click('.nav-btn:visible[data-tab="home"]')
    assert "每週合成摘要" not in phone.text_content("main")
    phone.click('[data-act="go-tab"][data-tab="tasks"]:visible')
    assert phone.is_visible('[data-act="routine-toggle"][data-next="1"]')
    for index, mode in enumerate(["artifact-copy", "artifact-branch"]):
        phone.click('.nav-btn:visible[data-tab="artifacts"]')
        phone.locator('[data-act="select-artifact"]').filter(
            has_text="v1"
        ).first.click()
        action(phone, mode)
        ensure_composer(phone)
        assert not phone.input_value("#main-composer-input")
        phone.fill("#main-composer-input", "新工作" + str(index))
        child = post(phone)["task"]
        assert not child["allowSharing"] and child["contextSlice"] is None
        if index == 0:
            assert child["prompt"] == "新工作0" and "sourceVersion" not in child
        else:
            assert "稅額未列" in child["prompt"] and "USD 600" not in child["prompt"]
            assert (
                child["sourceVersion"]
                == data()["library"]["versions"][t["attempts"][0]["attemptId"]]["id"]
            )
    fixture("rebind")
    desk.reload(wait_until="networkidle")
    action(desk, "open-artifact")
    action(desk, "artifact-branch")
    assert "原連線已變更" in desk.inner_text("main")
    assert len(data()["tasks"]) == 3 and not errors, errors
    print(
        "P2 OK · WebKit",
        browser.version,
        "· two sessions, lost receipt, yesterday, v1/v2, notifications, schedule, rebind",
    )


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="omnimuse-return-") as tmp:
        proc = subprocess.Popen(
            ["node", "--input-type=module", "-e", HARNESS],
            cwd=HERE,
            env={**os.environ, "OMNIMUSE_TEST_DIR": tmp},
            stdout=subprocess.PIPE,
            text=True,
        )
        try:
            endpoint = proc.stdout.readline().strip()
            assert endpoint.startswith("http://127.0.0.1:")
            with sync_playwright() as p:
                walk(p.webkit.launch(headless=True), p.devices["iPhone 15"], endpoint)
        finally:
            proc.terminate()
            proc.wait()
