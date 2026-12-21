"""Isolated review of one selected paragraph by an invited member and a Muse."""

import json
import os
import runpy
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
base = runpy.run_path(str(HERE / "verify-mobile-ui.py"))
HARNESS = (
    base["HARNESS"]
    .replace(
        "    routineTickMs: 0,",
        """
    routineTickMs: 0,
    sideChatSender:async()=>{throw new Error("synthetic only")},
    doorbellSender:async()=>{throw new Error('external notifications disabled')},
    dispatchLive:async()=>{throw new Error('external dispatch disabled')},
""",
    )
    .replace(
        "  const fn =",
        r"""
  if (path === '/fixture/helper-offline' || path === '/fixture/helper-ready') {
    const store=handler.nativeStore;
    const b=store.getActiveBindingForWorker('fixture-second');
    store.mutate(s=>{s.bindings[b.bindingId].lastSignalAt=path.endsWith('ready')?new Date().toISOString():null});
    res.end('ok');
    return;
  }
  if (path.startsWith('/fixture/guest-')) {
    const store=handler.nativeStore;
    const member=handler.memberStore.listMembers().find(m=>m.role==='member' && m.status==='active');
    const assistants=Object.values(handler.ledger.load().workers).filter(w=>w.ownerMemberId===member?.memberId);
    if (!member || assistants.length!==2) { res.writeHead(400);res.end();return; }
    for (const w of assistants) {
      if (w.label!=='原指定' && path!=='/fixture/guest-start') continue;
      const binding=path==='/fixture/guest-start'||path==='/fixture/guest-replace'
        ? store.createPairing({ownerMemberId:member.memberId,workerId:w.id}).binding
        : store.getActiveBindingForWorker(w.id);
      store.mutate(s=>Object.assign(s.bindings[binding.bindingId],{status:'ready',paired:true,
        backgroundReplyVerified:true,lastSignalAt:path==='/fixture/guest-sleep'?null:new Date().toISOString()}));
    }
    res.end('ok');
    return;
  }
  if (path === '/fixture/delivery') {
    const ledger = handler.ledger;
    const { task, attempt } = ledger.submitTask({
      requestedTarget:'omi',title:'核對報價',prompt:'不公開的委託',kind:'background',
    });
    ledger.recordAttemptUpdate(task.taskId,attempt.attemptId,{
      status:'done', summary:'不公開的第一段\n月費 600 元，稅額待查。'
    });
    res.end('ok');
    return;
  }
  if (path === '/fixture/reply') {
    const ledger = handler.ledger;
    const task = ledger.listTasks().find(t=>t.roomReview);
    ledger.recordAttemptUpdate(task.taskId,task.currentAttemptId,{
      status:'done',summary:'審查：同意\n有標示稅額待查。'
    });
    res.end('ok');
    return;
  }
  const fn =""",
    )
)


def walk(browser, device, origin):
    errors = []
    owner = browser.new_page(**device, color_scheme="light")
    guest = browser.new_page(**device, color_scheme="dark")
    for page in (owner, guest):
        page.set_default_timeout(5000)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on(
            "response", lambda r: errors.append(r.status) if r.status >= 400 else None
        )
        page.on("requestfailed", lambda r: errors.append(r.failure))
        page.on(
            "console", lambda m: errors.append(m.text) if m.type == "error" else None
        )

    def layout(page):
        for width in [320, 393, 728, 1280]:
            page.set_viewport_size({"width": width, "height": 760})
            m = base["check_viewport_metrics"](page)
            assert (
                m["overflow"] <= 0
                and m["minInputFont"] >= 16
                and m["minTouchHeight"] >= 44
            ), m
        page.set_viewport_size(device["viewport"])

    api = origin + "/operator/api/"
    invite = owner.request.post(
        api + "members/invites", data={"label": "合成審稿人"}
    ).json()
    guest.goto(origin + "/app", wait_until="networkidle")
    guest.fill("#redeem-form input[name=code]", invite["code"])
    guest.fill("#redeem-form input[name=displayName]", "小周")
    guest.click("#redeem-btn")
    guest.wait_for_selector("#app-shell:not(.hidden)")
    assert owner.request.post(origin + "/fixture/delivery").ok
    owner.goto(origin + "/operator/orchestrator", wait_until="networkidle")

    def choose(worker):
        owner.click("#target-picker-details summary")
        owner.click(f'[data-act="set-target"][data-val="to:{worker}"]')

    def refresh_owner():
        old = owner.locator("#main-composer-input").element_handle()
        owner.locator("header [data-act=refresh]").evaluate("b=>b.click()")
        old.wait_for_element_state("hidden")

    owner.click('[data-act="open-composer"]:visible')
    owner.fill("#main-composer-input", "原助理委託")
    choose("fixture-second")
    assert not owner.input_value("#main-composer-input")
    owner.fill("#main-composer-input", "僅給第二位助理")
    owner.click("#composer-preview-details summary")
    owner.check("#composer-private-only")
    choose("omi")
    assert owner.input_value("#main-composer-input") == "原助理委託"
    assert not owner.is_checked("#composer-private-only")
    assert owner.request.post(origin + "/fixture/helper-offline").ok
    refresh_owner()
    choose("fixture-second")
    for _ in range(2):
        refresh_owner()
        assert owner.input_value("#main-composer-input") == "僅給第二位助理"
        assert owner.is_checked("#composer-private-only")
        assert owner.is_disabled("#composer-submit-btn")
    assert owner.request.post(origin + "/fixture/helper-ready").ok
    refresh_owner()
    assert owner.is_disabled("#composer-submit-btn")
    owner.click('[data-act="reconfirm-target"]')
    assert owner.is_enabled("#composer-submit-btn")
    assert owner.is_checked("#composer-private-only")
    assert len(owner.request.get(api + "tasks").json()["tasks"]) == 1
    choose("omi")
    owner.click('[data-act="close-composer"]')
    owner.locator(".today-resume-item").filter(has_text="核對報價").locator(
        '[data-act="open-artifact"]'
    ).first.click()
    owner.wait_for_selector(".seg-chk")
    owner.locator(".seg-chk").nth(1).check()
    owner.click('[data-act="artifact-sub"][data-val="share"]')
    owner.click('[data-act="start-review-from-artifact"]')
    owner.fill("#rm-project", "內部專案")
    owner.fill("#rm-topic", "請檢查計費期")
    owner.click('[data-act="rm-host"][data-val="omi"]')
    owner.click('[data-act="rm-speaker"][data-val="muse-trial"]')
    owner.click('[data-act="rm-guest"]')
    preview = owner.inner_text("#room-preview")
    assert "月費 600" in preview and "小周" in preview and "不公開" not in preview
    layout(owner)
    owner.check("#rm-confirm")
    owner.click('[data-act="rm-budget"][data-val="2"]')
    assert not owner.is_checked("#rm-confirm")
    owner.check("#rm-confirm")
    with owner.expect_response("**/api/rooms") as req:
        owner.click('[data-act="submit-room"]')
    assert req.value.ok, req.value.text()
    owner.click('[data-act="room-round"][data-speaker="muse-trial"]')
    owner.wait_for_selector("text=尚未送回意見")
    assert owner.is_disabled('[data-act="room-integrate"]')
    assert owner.request.post(origin + "/fixture/reply").ok
    guest.click("#refresh-btn")
    guest.wait_for_selector("#member-reviews textarea")
    assert "月費 600" in guest.inner_text("#member-reviews")
    me = guest.request.get(origin + "/api/member/v1/me").text()
    assert all(x not in me for x in ["不公開", "內部專案", "審查：同意"])
    layout(guest)
    guest.fill("#member-reviews textarea", "缺少幣別")
    guest.click('#member-reviews button:has-text("提出異議")')
    guest.wait_for_selector('#member-reviews :text("已回覆")')
    owner.get_by_text("更新討論進度", exact=True).click()
    owner.wait_for_selector(".room-dec-input")
    end = '[data-act="room-integrate"]'
    assert owner.is_disabled(end)
    owner.fill(".room-dec-input", "請主持註記幣別待查")
    owner.click('[data-act="room-resolve"][data-dec="accept"]')
    owner.wait_for_selector(end + ":enabled")
    layout(owner)
    owner.click(end)
    owner.wait_for_selector('button:has-text("查看主持整合")')
    guest.click("#refresh-btn")
    guest.wait_for_selector("#member-reviews article", state="detached")
    assert not guest.request.get(origin + "/api/member/v1/me").json()["reviews"]
    owner.click('.nav-btn:visible[data-tab="home"]')
    owner.click('[data-act="go-tab"][data-tab="tasks"]:visible')
    owner.click('[data-sheet="new-room"]')
    assert owner.input_value("#rm-topic") == ""
    owner.fill("#rm-project", "內部專案")
    owner.click('[data-act="rm-reuse"]')
    for act, value in [("host", "omi"), ("speaker", "muse-trial"), ("budget", "2")]:
        assert (
            owner.locator(f'[data-act="rm-{act}"][data-val="{value}"]').get_attribute(
                "aria-pressed"
            )
            == "true"
        )
    assert not owner.locator('[data-act="rm-guest"]').count()
    assert "月費 600" not in owner.inner_text("#room-preview")
    assert not owner.is_checked("#rm-confirm")
    owner.click('[data-act="close-sheet"]')
    owner.click('.nav-btn:visible[data-tab="muse"]')
    for width, enable in [(390, True), (1280, False)]:
        owner.set_viewport_size({"width":width,"height":844})
        if width < 700:
            owner.click(".main-muse .asst-more > summary")
        choice = owner.locator('[data-act="side-chat"]').first
        choice.locator("xpath=../summary").click()
        assert choice.is_visible()
        assert owner.evaluate("document.documentElement.scrollWidth<=innerWidth")
        if enable:
            owner.once("dialog",lambda d:d.accept())
        with owner.expect_response("**/api/native/side-chat") as changed:
            choice.click()
        assert changed.value.ok and changed.value.json()["enabled"] == enable
        owner.wait_for_selector('[data-act="side-chat"][data-next="'+('0' if enable else '1')+'"]',state="attached")
    owner.set_viewport_size(device["viewport"])
    impact = []

    def accept_promotion(dialog):
        impact.append(dialog.message)
        dialog.accept()

    skills = owner.locator("details").filter(
        has=owner.locator('[data-act="save-skills"][data-worker="fixture-second"]')
    ).filter(has_text="分工能力與排除條件").last
    skills.locator("summary").first.click()
    assert "尚未設定" in skills.inner_text()
    exclude = skills.locator('[data-skill="explore"][value="exclude"]')
    exclude.check()
    with owner.expect_response("**/api/native/skills") as saved:
        skills.locator('[data-act="save-skills"]').click()
    assert saved.value.ok
    skills.locator('[data-revision="1"]').wait_for(state="attached")
    assert exclude.is_checked()
    assert "主助理最近核對交件時間 · 未知" in skills.text_content()
    assert "本人設定" in skills.text_content() and "尚未設定" not in skills.text_content()
    owner.locator(".other-muse").filter(
        has=owner.locator('[data-act="set-primary"][data-worker="fixture-second"]')
    ).locator(".asst-more > summary").click()
    owner.once("dialog", accept_promotion)
    with owner.expect_response("**/api/native/primary") as promotion:
        owner.click('[data-act="set-primary"][data-worker="fixture-second"]')
    assert promotion.value.ok, promotion.value.text()
    assert "指定排程" in impact[0] and "不移轉" in impact[0]
    owner.locator(".other-muse").filter(
        has=owner.locator('[data-act="set-primary"][data-worker="omi"]')
    ).locator(".asst-more > summary").click()
    owner.wait_for_selector('[data-act="set-primary"][data-worker="omi"]')
    owner.click('.nav-btn:visible[data-tab="home"]')
    owner.click('[data-act="open-composer"]:visible')
    assert owner.input_value("#main-composer-input") == "原助理委託"
    choose("fixture-second")
    assert owner.input_value("#main-composer-input") == "僅給第二位助理"
    assert owner.is_checked("#composer-private-only")
    owner.reload(wait_until="networkidle")
    primary = owner.locator(".sidebar-foot .agent-chip").filter(has_text="主助理 ·")
    assert primary.count() == 1 and "松子" in primary.text_content()
    assert primary.locator(".monogram").text_content() == "松"
    owner.click('[data-act="open-composer"]:visible')
    assert not owner.input_value("#main-composer-input")
    guest.click('.mob-nav [data-tab="access"]')
    for slug, label in [("mine1", "原指定"), ("mine2", "另一位")]:
        guest.fill('#worker-create-form input[name="slug"]', slug)
        guest.fill('#worker-create-form input[name="label"]', label)
        guest.click('#worker-create-form button[type="submit"]')
        guest.locator("#own-workers-list .row-item").filter(
            has_text=label
        ).first.wait_for()

    def update_guest(stage):
        assert guest.request.post(origin + "/fixture/guest-" + stage).ok
        previous = guest.locator("#dispatch-target-track input").first.element_handle()
        guest.click("#refresh-btn")
        previous.wait_for_element_state("hidden")
        guest.locator("#dispatch-target-track input").first.wait_for(state="attached")

    guest.click('.mob-nav [data-tab="dispatch"]')
    update_guest("start")
    original = guest.locator("#dispatch-target-track .seg-opt").filter(
        has_text="原指定"
    )
    guest.fill("#dispatch-form textarea[name=prompt]", "成員私人草稿")
    for width in [360, 1280]:
        guest.set_viewport_size({"width": width, "height": 800})
        original.locator("span").click()
        assert guest.is_enabled("#dispatch-btn")
        for stage in ["sleep", "sleep", "ready", "replace"]:
            update_guest(stage)
            assert guest.is_disabled("#dispatch-btn"), stage
            assert not guest.locator("#dispatch-target-track input:checked").count()
            assert (
                guest.input_value("#dispatch-form textarea[name=prompt]")
                == "成員私人草稿"
            )
            assert "請重新選擇" in guest.inner_text("#dispatch-target-track")
            assert "另一位" in guest.inner_text("#dispatch-target-track")
        original.locator("span").click()
        assert guest.is_enabled("#dispatch-btn")
    assert not guest.request.get(origin + "/api/member/v1/me").json()["tasks"]
    assert not errors, errors
    print(
        "P3 OK · WebKit",
        browser.version,
        "· two sessions, four widths, excerpt, dissent, decision, integration, access withdrawn, owner and member target confirmation",
    )


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="omnimuse-p3-") as tmp:
        proc = subprocess.Popen(
            ["node", "--input-type=module", "-e", HARNESS],
            cwd=HERE,
            env={**os.environ, "OMNIMUSE_TEST_DIR": tmp},
            stdout=subprocess.PIPE,
            text=True,
        )
        try:
            origin = json.loads(proc.stdout.readline())["origin"]
            with sync_playwright() as p:
                browser = p.webkit.launch(headless=True)
                walk(browser, p.devices["iPhone 15"], origin)
                browser.close()
        finally:
            proc.terminate()
            proc.wait()
