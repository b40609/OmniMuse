"""Exercise the synthetic demo only. Optional captures contain no real workspace data."""
from contextlib import contextmanager
import os
import runpy
import subprocess
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parent
check_mobile = runpy.run_path(str(root / "verify-mobile-ui.py"))["check_studio_mobile"]
demo_root = Path(os.environ.get("OMNI_VERIFY_DEMO_ROOT", root.parent)) / "08-orchestrator"
out = Path(sys.argv[1]) if len(sys.argv) > 1 else None
if out:
    out.mkdir(parents=True, exist_ok=True)


@contextmanager
def preview():
    server = subprocess.Popen(["node", "serve-isolated-preview.mjs"], cwd=demo_root, stdout=subprocess.PIPE,
                              env={**os.environ, "OMNI_PREVIEW_PORT": "0", "OMNIMUSE_ORIGINALS_DIR": "invalid-relative-path"})
    try:
        url = server.stdout.readline().decode().strip()
        assert url.endswith("/operator/orchestrator")
        origin = url.removesuffix("/operator/orchestrator")
        assert origin.startswith("http://127.0.0.1:") and int(origin.split(":")[-1]) > 0
        yield url, origin
    finally:
        server.terminate()
        server.wait(timeout=5)


def check_isolation(request, origin):
    api = origin + "/operator/api/"
    for endpoint in ("sync", "native/gadget-pairing", "native/sync-profile", "native/brain-sync",
                     "native/add", "native/pair"):
        blocked = request.post(api + endpoint, data={})
        assert blocked.status == 403 and blocked.json()["error"] == "preview-only", endpoint
    assert request.get(api + "status?probe=1").status == 403
    assert request.get(origin + "/app").status == 404
    assert request.get(api + "status", headers={"Origin": "https://fixture.invalid"}).status == 403
    usage = request.post(api + "originals", data={"action": "usage"}).json()
    assert not usage["external"] and usage["count"] == 0
    print("preview isolated: local originals, no pairing, live sync or probe")


def check_assistants(page, capture):
    def project_team(route):
        response = route.fetch()
        data = response.json()
        # Exercise the display only. No real pairing, profile or task changes.
        for i, name in enumerate(("小禾", "青葉", "海鹽", "栗子", "小夏", "小北", "安安", "小春", "阿晴")):
            key = f"demo-extra-{i}"
            data["workers"][key] = dict(id=key, label=name, ownerMemberId="owner")
            data["nativeBindings"].append(dict(workerId=key, bindingId=key, ownerMemberId="owner", status="ready",
                                               backgroundReplyVerified=True, recentContact=True))
        data["workers"]["omitted"] = dict(id="omitted", label="已撤銷", revoked=True)
        data["nativeBindings"].append(dict(workerId="omitted", status="revoked"))
        data["workers"]["visitor"] = dict(id="visitor", label="外部人員", ownerMemberId="guest")
        data["nativeBindings"].append(dict(workerId="visitor", status="ready"))
        # Primary must stay first even if the server returns workers in reverse order.
        data["workers"] = dict(reversed(data["workers"].items()))
        route.fulfill(response=response, json=data)

    buttons = page.locator(".today-avatar-btn")
    expect(buttons).to_have_count(1)
    expect(buttons.locator(".avatar-dot")).to_have_count(3)
    assert buttons.evaluate("""button => {
        const faces = [...button.querySelectorAll('.today-face')].map(el => el.getBoundingClientRect());
        return button.offsetWidth === 108 && button.offsetHeight >= 44 &&
            faces.every((r,i) => r.width === 40 && r.height === 40 && (!i || faces[i-1].right-r.left === 6)) &&
            [...button.querySelectorAll('.avatar-dot')].every(dot => {
                const r = dot.getBoundingClientRect();
                return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2) === dot;
            });
    }""")
    buttons.locator(".today-face").nth(1).tap()
    expect(page.locator(".team-roster[open] summary")).to_be_focused()
    page.route("**/operator/api/status", project_team)
    page.reload(wait_until="networkidle")
    page.tap('.nav-btn:visible[data-tab="home"]')
    expect(buttons).to_have_count(1)
    expect(buttons.locator(".avatar-more")).to_have_text("+10")
    label = buttons.get_attribute("aria-label")
    assert label.startswith("Omi · 在線，") and label.endswith("另有 10 位助理，查看我的團隊")
    assert page.locator(".today-hero-bar").evaluate("""bar => {
        const box = selector => bar.querySelector(selector).getBoundingClientRect();
        const name = box('.today-brand'), heads = box('.today-avatars');
        return name.right <= heads.left && Math.abs(box('.brand-logo').bottom - box('.avatar-svg').bottom) <= 1 &&
            [...bar.querySelectorAll('button')].every(el => el.offsetWidth >= 44 && el.offsetHeight >= 44);
    }""")
    capture("assistants")
    buttons.locator(".avatar-more").tap()
    roster = page.locator(".team-roster[open]")
    expect(roster.locator("summary")).to_be_focused()
    expect(roster.locator("summary")).to_be_in_viewport()
    expect(roster.locator("summary")).to_have_text("我的團隊 · 12 位")
    expect(roster.locator(".flat-row")).to_have_count(12)
    expect(roster).to_contain_text("小禾")
    expect(roster).not_to_contain_text("外部人員")
    expect(roster).not_to_contain_text("已撤銷")
    capture("assistants-list")
    page.unroute("**/operator/api/status", project_team)
    page.reload(wait_until="networkidle")
    page.tap('.nav-btn:visible[data-tab="home"]')
    expect(buttons.locator(".avatar-dot")).to_have_count(3)


with sync_playwright() as pw:
    # Chromium captures the page without injecting styles that would violate CSP.
    browser = (pw.chromium if out else pw.webkit).launch(headless=True)
    for width, height in [(1280, 800), (768, 1024), (320, 740), (390, 844)]:
        # A prior device's adoption must not make persistence checks pass.
        with preview() as (url, origin):
            mobile = width < 700
            page = browser.new_page(viewport={"width": width, "height": height},
                                    is_mobile=mobile, has_touch=mobile, reduced_motion="reduce")
            page.set_default_timeout(6000)
            errors = []
            page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("response", lambda r: errors.append(r.status) if r.status >= 400 else None)
            theme = os.environ.get("OMNI_DEMO_THEME", "warm")
            assert theme in ("warm", "dark", "glass", "light")
            page.add_init_script(f"localStorage.setItem('omnimuse_owner_theme', '{theme}')")
            page.goto(url, wait_until="networkidle")

            expect(page.locator("html")).to_have_attribute("data-theme", theme)

            def capture(name):
                page.evaluate("document.fonts.ready")
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                if mobile:
                    check_mobile(page, (width, name))
                assert not errors, errors
                if out:
                    page.screenshot(path=out / f"{name}-{width}.png", caret="initial")
                print(width, name, flush=True)

            expect(page.get_by_text("是否先為方案甲鎖定 14 天報價有效期限？", exact=False).first).to_be_visible()
            capture("home")
            if mobile:
                brand = page.locator(".today-brand")
                expect(brand).to_have_text("OmniMuse")
                expect(page.locator(".today-hero-bar")).not_to_contain_text("在線")
                expect(page.locator(".today-date")).to_have_count(0)
                assert page.locator(".today-avatar-btn").get_attribute("aria-label").startswith("Omi · 在線，麻糬 · ")
                assert brand.locator("img").evaluate("img => img.complete && img.naturalWidth > 0")
                assert brand.evaluate("el => el.getBoundingClientRect().right <= document.querySelector('.today-avatars').getBoundingClientRect().left")
                page.evaluate("window.scrollTo({top:document.body.scrollHeight,behavior:'instant'})")
                assert page.evaluate("""() => {
                    const nav = document.querySelector('.mobile-nav').getBoundingClientRect();
                    const last = [...document.querySelectorAll('main button,main summary')].filter(el =>
                        el.offsetWidth && !el.closest('details:not([open]) > :not(summary)')).at(-1);
                    const r = last.getBoundingClientRect();
                    return r.bottom <= nav.top && last.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2));
                }"""), (width, "last control hidden under navigation")
                page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
                check_assistants(page, capture)
            if theme == "dark":
                # Verify the actual foreground and fill of each accent on the primary action.
                contrast = page.evaluate("""() => {
                    const root = document.documentElement, prior = root.getAttribute('data-accent');
                    const action = [...document.querySelectorAll('button.btn-primary')].find(b => b.offsetWidth);
                    const lum = rgb => rgb.match(/[0-9]+/g).slice(0,3).map(n => n/255)
                        .map(v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4)
                        .reduce((sum,v,i) => sum+v*[.2126,.7152,.0722][i],0);
                    const ratios = [];
                    for (const accent of ['blue','mint','iris']) {
                        root.dataset.accent = accent;
                        const css = getComputedStyle(action);
                        const a = lum(css.color), b = lum(css.backgroundColor);
                        ratios.push((Math.max(a,b)+.05)/(Math.min(a,b)+.05));
                    }
                    if (prior === null) root.removeAttribute('data-accent');
                    else root.dataset.accent = prior;
                    return ratios;
                }""")
                assert min(contrast) >= 4.5, contrast
                print("primary contrast", contrast)
            page.locator('[data-act="pick-q-opt"]:visible').first.click()
            expect(page.locator(".reply-input:visible").first).to_have_value("同意鎖定報價（不下單）")
            capture("decision")
            page.click('.nav-btn:visible[data-tab="artifacts"]')
            capture("library")
            page.locator('[data-act="select-artifact"]').filter(has_text="兩家雲端方案報價比較").first.click()
            for amount in ("USD 54", "USD 648", "TWD 25,200"):
                expect(page.locator(".document")).to_contain_text(amount)
            expect(page.locator(".paragraph.saved-position")).to_contain_text("讀到這裡")
            capture("result")
            if width < 700:
                expect(page.locator('[data-act="copy-adopted"]')).to_have_count(0)
                page.locator(".segment-choice").first.tap()
                expect(page.locator(".seg-chk").first).to_be_checked()
                capture("selection")
                page.tap('[data-act="adopt-lines"]')
                expect(page.locator('[data-act="copy-adopted"]')).to_be_visible()
                page.locator('[data-act="copy-adopted"]').scroll_into_view_if_needed()
                capture("adopted")
                page.reload(wait_until="networkidle")
                page.click('.nav-btn:visible[data-tab="artifacts"]')
                page.locator('[data-act="select-artifact"]').filter(has_text="兩家雲端方案報價比較").first.click()
                expect(page.locator('[data-act="copy-adopted"]')).to_be_visible()
                assert not errors, errors
                print("adoption persisted after reload")
            page.click('.nav-btn:visible[data-tab="home"]')
            page.click('[data-act="go-tab"][data-tab="tasks"]:visible')
            page.locator('[data-act="select-task"]').filter(has_text="兩家雲端方案報價比較").first.click()
            flow = page.locator('.team-progress')
            expect(flow).to_contain_text("已交件 2 / 2")
            expect(flow.locator("summary")).to_have_count(2)
            for action in ("open-artifact", "desk-track-task"):
                expect(page.locator(f'.detail-drawer [data-act="{action}"]')).to_have_count(1)
            flow.locator("summary").first.click()
            flow.evaluate("el => el.scrollIntoView({block:'center', behavior:'instant'})")
            expect(flow.get_by_text("彙整引用 · 每月 USD 54，全年 USD 648。")).to_be_visible()
            capture("branches")
            flow.get_by_text("查看彙整成果").click()
            expect(page.locator(".document")).to_contain_text("TWD 25,200")
            page.click('.nav-btn:visible[data-tab="muse"]')
            page.locator(".team-roster summary").click()
            page.locator(".team-roster").evaluate("el => el.scrollIntoView({block:'center', behavior:'instant'})")
            expect(page.locator(".team-roster")).to_contain_text("費用試算")
            capture("roster")
            page.click('.nav-btn:visible[data-tab="home"]')
            page.click('[data-act="go-tab"][data-tab="tasks"]:visible')
            page.locator('[data-act="select-task"]').filter(has_text="確認 Q1 採購授權範圍").first.click()
            expect(page.locator(".detail-drawer")).to_contain_text("確認 Q1 採購授權範圍")
            expect(page.locator(".task-question")).to_have_count(1)
            expect(page.locator(".chat-bubble.assistant")).to_have_count(0)
            capture("task")
            if width < 700:
                page.click('.nav-btn:visible[data-tab="muse"]')
                page.click('.asst-head-menu > summary')
            page.locator('[data-sheet="desk"]:visible').first.click()
            expect(page.locator("#desk-rule-val")).to_be_attached()
            capture("settings")
            page.locator('.settings-index [data-section="settings-rules"]').click()
            for label in ("助理", "適用範圍", "偏好類型"):
                group = page.locator(f'.preference-group[aria-label="{label}"]')
                expect(group.locator('[aria-pressed="true"]')).to_have_count(1)
                assert group.evaluate("el => el.scrollWidth <= el.clientWidth")
            page.locator("#settings-rules-section").evaluate("el=>el.scrollIntoView({behavior:'instant'})")
            capture("preferences")
            if width in (320, 1280):
                # A projected team response for UI checks only. Never dispatch a task.
                def team_response(route):
                    response = route.fetch()
                    data = response.json()
                    tasks = data["tasks"]
                    root_task = next(t for t in tasks if t["title"] == "確認 Q1 採購授權範圍")
                    steps = []
                    root_task["team"] = {"steps": steps}
                    for key in ("visible", "hidden", "foreign"):
                        steps.append(dict(taskId=key, workerId="omi", criterion="核對費用" if key == "visible" else "不可顯示"))
                        tasks.append(dict(taskId=key, teamRoot=root_task["taskId"], status="done",
                                          redacted=key == "hidden", ownerMemberId="guest" if key == "foreign" else "owner",
                                          currentAttemptId=key, attempts=[
                                              dict(attemptId="old", worker="omi", summary="過期交件"),
                                              dict(attemptId=key, worker="omi", summary="年費 <648>" if key == "visible" else "私人交件")]))
                    steps.append(dict(taskId="ask", workerId="mochi", criterion="釐清稅額"))
                    tasks.append(dict(taskId="ask", teamRoot=root_task["taskId"], status="waiting_input",
                                      ownerMemberId="owner", currentAttemptId="ask-1",
                                      attempts=[dict(attemptId="ask-1", worker="mochi")]))
                    route.fulfill(response=response, json=data)

                def question_response(route):
                    response = route.fetch()
                    data = response.json()
                    questions = data["attention"]["questions"]
                    questions.append({**questions[0], "taskId": "ask", "attemptId": "ask-1",
                                      "requestId": "tax", "question": "是否先以未稅金額比較？"})
                    route.fulfill(response=response, json=data)

                page.route("**/operator/api/status", question_response)
                page.route("**/operator/api/tasks", team_response)
                page.reload(wait_until="networkidle")
                page.click('.nav-btn:visible[data-tab="home"]')
                page.click('[data-act="go-tab"][data-tab="tasks"]:visible')
                page.locator('[data-act="select-task"]').filter(has_text="確認 Q1 採購授權範圍").first.click()
                team = page.locator(".team-progress")
                expect(team).to_contain_text("已交件 1 / 4")
                team.locator("summary").first.click()
                expect(team).to_contain_text("年費 <648>")
                for private in ("過期交件", "不可顯示", "私人交件"):
                    expect(team).not_to_contain_text(private)
                capture("team")
                team.locator("summary").filter(has_text="釐清稅額").click()
                team.get_by_text("前往回答").click()
                expect(page.locator(".decision-spotlight")).to_contain_text("是否先以未稅金額比較？")
                capture("team-question")
            page.close()
    # Restart the preview as well as the browser context between participants.
    for width in (320, 390, 1280):
        with preview() as (url, origin):
            mobile = width < 700
            page = browser.new_page(viewport={"width": width, "height": 844}, reduced_motion="reduce",
                                    is_mobile=mobile, has_touch=mobile)
            page.set_default_timeout(6000)
            if width == 320:
                check_isolation(page.request, origin)
            page.goto(url, wait_until="networkidle")
            tasks = origin + "/operator/api/tasks"
            initial = page.request.get(tasks).json()["tasks"]
            assert len(initial) == 4 and len([t for t in initial if t.get("teamRoot")]) == 2
            press = page.tap if mobile else page.click
            press('.nav-btn:visible[data-tab="artifacts"]')
            expect(page.locator('[data-act="select-artifact"]:visible').first).to_be_visible()
            entry = '[data-act="open-composer"]:visible'
            expect(page.locator(entry)).to_have_accessible_name("新增交辦")
            press(entry)
            expect(page.locator("#main-composer-input")).to_be_focused()
            prompt = "幫我整理下週專案會議要確認的三個重點"
            page.fill("#main-composer-input", prompt)
            with page.expect_response(lambda r: r.url == tasks and r.request.method == "POST") as created:
                press("#composer-submit-btn")
            assert created.value.status == 201, created.value.status
            expect(page.locator(".toast-live")).to_have_text("已送出交辦")
            expect(page.locator("#main-composer-input")).not_to_be_visible()
            saved = page.request.get(tasks).json()["tasks"]
            assert len(saved) == 5 and sum(t.get("prompt") == prompt for t in saved) == 1
            start = "muse" if mobile else "brain"
            press(f'.nav-btn:visible[data-tab="{start}"]')
            expect(page.locator('.nav-btn:visible[aria-current="page"]')).to_contain_text("助理" if mobile else "大腦與學習")
            press('.nav-btn:visible[data-tab="home"]')
            expect(page.locator(".decision-spotlight").first).to_contain_text("14 天報價有效期限")
            expect(page.locator('[data-act="pick-q-opt"]:visible')).to_have_count(2)
            page.locator('[data-act="pick-q-opt"]:visible').first.click()
            expect(page.locator(".reply-input:visible").first).to_have_value("同意鎖定報價（不下單）")
            print("first-use preflight", width, "fresh workspace, one new task, confirmation, two decision options")
            page.close()
    browser.close()
