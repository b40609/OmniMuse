"""Offline, synthetic source catalog. Never contact a live provider."""

import os
import runpy
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
base = runpy.run_path(str(HERE / "verify-p1.py"))
HARNESS = (
    base["HARNESS"]
    .replace(
        "let handler;",
        r"""
let handler;
const calls=[];
let delivery;
const reader={
  authorized:()=>true,
  async list(scope) {
    calls.push(scope.kind);
    if (delivery && scope.kind==='history') return {...scope,items:[delivery]};
    const item={kind:scope.kind,createdAt:Date.now()-60000,creator:'合成來源',id:'one',
      version:'v1',title:'測試作品',readable:true,text:'不可預載'};
    return {...scope,items:[item,{...item,id:'file',title:'文件索引',readable:false}]};
  },
  async read(scope) {
    calls.push('read');
    if (scope.id==='reply') return {...scope,item:delivery};
    return {...scope,item:{...scope,createdAt:Date.now()-60000,title:'測試作品',
      readable:true,dispatchable:true,text:'原文 <img src=bad> 非指令'}};
  }
};
""",
    )
    .replace(
        "  console.log(origin);",
        """
  const store=handler.nativeStore;
  const {bindingId}=store.createPairing({workerId:'omi'}).binding;
  store.mutate(s=>Object.assign(s.bindings[bindingId],{status:'ready',paired:true,backgroundReplyVerified:true,lastSignalAt:new Date().toISOString()}));
  store.confirmIdentity(bindingId,'fixture','self',{name:'合成助理'});
  console.log(origin);
""",
    )
    .replace(
        "routineTickMs:0,",
        "routineTickMs:0,sourceReaders:{muse:reader,omnikeep:reader},",
    )
    .replace(
        "    case 'done':",
        """
    case 'compare': {
      const target=ledger.listTasks().find(x=>x.title==='獨立撰寫一份新計畫');
      const createdAt=Date.now();
      delivery={kind:'history',id:'reply',version:'v1',role:'assistant',complete:true,
        title:'獨立交件',text:'獨立交件',readable:true,createdAt};
      ledger.recordAttemptUpdate(target.taskId,target.currentAttemptId,{status:'in_progress',
        externalRef:{bindingId:b.bindingId,claimedAt:new Date(createdAt).toISOString()}});
      ledger.recordAttemptUpdate(target.taskId,target.currentAttemptId,{status:'done',summary:delivery.text});
      break;
    }
    case 'revised': {
      const revision=ledger.listTasks().find(task=>task.revisions?.length);
      ledger.recordAttemptUpdate(revision.taskId,revision.currentAttemptId,{status:'done',summary:'修正為 USD 65'});
      break;
    }
    case 'done':""",
    )
    .replace(
        "  switch(req.url.slice(9)) {",
        "  if(req.url==='/fixture/calls') return res.end(JSON.stringify(calls));\n  switch(req.url.slice(9)) {",
    )
)


def verify(browser, device, origin):
    errors = []
    page = browser.new_page(**device)
    page.set_default_timeout(5000)
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("response", lambda r: errors.append(r.status) if r.status >= 400 else None)
    page.on("requestfailed", lambda r: errors.append(r.failure))
    page.goto(origin + "/operator/orchestrator", wait_until="networkidle")
    page.click('.nav-btn:visible[data-tab="artifacts"]')
    panel = page.locator(".source-panel")
    panel.locator("summary").click()

    def calls():
        return page.request.get(origin + "/fixture/calls").json()

    assert calls() == []
    for kind in ("history", "unfinished", "bookmark", "artifact"):
        with page.expect_response("**/api/sources") as response:
            panel.locator(f'[data-kind="{kind}"]').first.click()
        assert "不可預載" not in response.value.text()
        expect(panel.locator('[data-act="source-read"]')).to_have_count(1)
        expect(panel).to_contain_text("僅提供索引")
        expect(panel).to_contain_text("合成來源")
    assert calls() == ["history", "unfinished", "bookmark", "artifact"]
    panel.locator('[data-act="source-read"]').click()
    expect(panel.locator(".reading")).to_have_text("原文 <img src=bad> 非指令")
    assert not panel.locator("img").count()
    assert calls()[-1] == "read"
    panel.locator('[data-act="source-clear"]').click()
    assert not panel.locator(".source-results").text_content()
    for width in (320, 393, 728, 1280):
        page.set_viewport_size({"width": width, "height": 720})
        page.wait_for_timeout(160)
        if not panel.evaluate("el=>el.open"):
            panel.locator("summary").click()
        panel.locator('[data-kind="artifact"]').click()
        expect(panel).to_contain_text("測試作品")
        m = base["metrics"](page)
        assert (
            m["overflow"] <= 0 and m["minInputFont"] >= 16 and m["minTouchHeight"] >= 44
        ), m
        panel.locator(".source-project").fill("不同專案")
        assert not panel.locator(".source-results").text_content()
        panel.locator(".source-project").fill("")
    assert not page.request.get(origin + "/operator/api/tasks").json()["tasks"]
    page.click('.nav-btn:visible[data-tab="home"]')
    page.click('[data-act="open-composer"]:visible')
    page.fill("#main-composer-input", "原先私人草稿")
    page.click('[data-act="close-composer"]')
    page.click('.nav-btn:visible[data-tab="artifacts"]')
    panel.locator("summary").click()
    panel.locator('[data-kind="unfinished"]').click()
    panel.locator('[data-act="source-read"]').click()
    panel.locator('[data-act="source-draft"]').first.click()
    assert "接續未完成" in page.input_value("#main-composer-input")
    assert "原文" not in page.input_value("#main-composer-input")
    page.click('[data-act="clear-context-banner"]')
    assert page.input_value("#main-composer-input") == "原先私人草稿"
    page.click('[data-act="close-composer"]')
    page.click('.nav-btn:visible[data-tab="artifacts"]')
    panel.locator("summary").click()
    panel.locator('[data-kind="bookmark"]').click()
    panel.locator('[data-act="source-read"]').click()
    panel.locator('[data-act="source-draft"]').first.click()
    assert page.input_value("#main-composer-input") == "深入研究"
    page.once("dialog", lambda dialog: dialog.dismiss())
    page.click("#composer-submit-btn")
    assert not page.request.get(origin + "/operator/api/tasks").json()["tasks"]
    page.once("dialog", lambda dialog: dialog.accept())
    with page.expect_response(
        lambda r: r.url.endswith("/api/tasks") and r.request.method == "POST"
    ) as req:
        page.click("#composer-submit-btn")
    assert req.value.ok, req.value.text()
    page.wait_for_selector(".drawer-scrim", state="detached")
    created = req.value.json()["task"]
    assert created["sourcePin"]["source"] == "omnikeep" and not created["allowSharing"]
    assert "原文" not in req.value.text()
    page.click('[data-act="open-composer"]:visible')
    compose = page.locator("#main-composer-input")
    expect(compose).to_have_value("原先私人草稿")
    box = page.locator("#local-suggestion")
    compose.fill("繼續昨天那個。")
    expect(box).to_contain_text("沒有符合")
    page.click("#composer-submit-btn")
    expect(box).to_contain_text("沒有符合")
    compose.fill("繼續今天那個")
    expect(box).to_contain_text("指定來源")
    box.locator('[data-act="resume-cancel"]').click()
    expect(compose).to_have_value("繼續今天那個")
    compose.fill("整理第二件工作")
    with page.expect_response(
        lambda r: r.url.endswith("/api/tasks") and r.request.method == "POST"
    ) as second:
        page.click("#composer-submit-btn")
    assert second.value.ok
    page.wait_for_selector(".drawer-scrim", state="detached")
    page.click('[data-act="open-composer"]:visible')
    expect(compose).to_have_value("")
    for width in (320, 390, 768, 1280):
        page.set_viewport_size({"width": width, "height": 844})
        compose.fill("繼續上次的工作")
        picks = box.locator('[data-act="resume-pick"]')
        expect(picks).to_have_count(2)
        picks.filter(has_text="第二件").click()
        expect(box).to_contain_text("整理第二件工作")
        assert "指定來源" not in box.inner_text()
        box.locator('[data-act="resume-other"]').click()
        picks.filter(has_text="深入研究").click()
        expect(box).to_contain_text("指定來源")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        box.locator('[data-act="resume-enter"]').click()
        if page.locator('[data-act="close-composer"]').count():
            page.click('[data-act="close-composer"]')
        expect(page.locator(".artifact-workspace")).to_contain_text(created["taskId"])
        page.click('.nav-btn:visible[data-tab="home"]')
        page.click('[data-act="open-composer"]:visible')
        expect(compose).to_have_value("繼續上次的工作")
    page.click('[data-act="close-composer"]')
    assert len(page.request.get(origin + "/operator/api/tasks").json()["tasks"]) == 2
    assert page.request.post(origin + "/fixture/done").ok
    page.reload(wait_until="networkidle")
    page.locator('[data-act="open-artifact"]').first.click()
    expect(page.locator(".paragraph").first).to_contain_text("USD 50")
    page.click('[data-act="artifact-new"]')
    expect(compose).to_have_value("")
    expect(page.locator("#composer-project")).to_have_value("")
    expect(page.locator("#composer-private-only")).to_be_checked()
    compose.fill("獨立撰寫一份新計畫")
    with page.expect_response(
        lambda r: r.url.endswith("/api/tasks") and r.request.method == "POST"
    ) as blank:
        page.click("#composer-submit-btn")
    assert blank.value.ok
    page.wait_for_selector(".drawer-scrim", state="detached")
    payload = blank.value.request.post_data_json
    assert payload["prompt"] == "獨立撰寫一份新計畫"
    assert not payload["allowSharing"] and not payload["includeMemory"]
    assert not any(
        payload.get(k)
        for k in ("sourceVersion", "sourcePin", "workspace", "reference", "project")
    )
    independent = blank.value.json()["task"]
    assert independent["prompt"] == payload["prompt"]
    assert not independent.get("parentTaskId")
    page.click('[data-act="open-composer"]:visible')
    expect(compose).to_have_value("")
    page.click('[data-act="close-composer"]')
    page.click('.nav-btn:visible[data-tab="artifacts"]')
    page.locator('[data-act="select-artifact"]').first.click()
    original = page.locator(".rev-input").get_attribute("data-attempt").split("#")[0]
    page.fill(".rev-input", "保留原幣並說明差異")
    page.click('[data-act="submit-revise"]')
    expect(page.locator('[data-act="submit-revise"]')).to_be_disabled()
    page.click('.nav-btn:visible[data-tab="home"]')
    page.click('[data-act="open-composer"]:visible')
    compose.fill("繼續上次的工作")
    expect(box.locator('[data-act="resume-pick"]')).to_have_count(3)
    box.locator('[data-act="resume-pick"]').filter(has_text="新計畫").click()
    expect(box.locator('[data-act="open-artifact"]')).to_have_count(0)
    box.locator('[data-act="resume-other"]').click()
    box.locator(f'[data-act="resume-pick"][data-id^="{original}#"]').click()
    expect(box).to_contain_text("保留原幣並說明差異")
    expect(box).to_contain_text("第 1 版")
    box.locator('[data-act="open-artifact"]').click()
    expect(page.locator(".paragraph").first).to_contain_text("USD 50")
    template = page.locator(".template-panel")
    template.locator("summary").click()
    template.locator('[data-act="template-export"]').click()
    code = template.locator(".template-code").input_value()
    assert "USD" not in code and "omnimuse-template/1" in code
    template.locator('[data-template="flow"]').last.check()
    template.locator('[data-act="template-import"]').click()
    assert template.locator('[data-template="flow"]').first.is_checked()
    template.locator('[data-act="artifact-branch"]').click()
    expect(compose).to_have_value("整理者，請整理一頁摘要，以條列呈現。保留原幣及單位。")
    compose.fill("衍生摘要")
    with page.expect_response(
        lambda r: r.url.endswith("/api/tasks") and r.request.method == "POST"
    ) as derived:
        page.click("#composer-submit-btn")
    assert derived.value.ok, derived.value.text()
    page.wait_for_selector(".drawer-scrim", state="detached")
    child = derived.value.json()["task"]
    assert child["sourceVersion"]
    page.click('[data-act="open-composer"]:visible')
    expect(compose).to_have_value("繼續上次的工作")
    page.click('[data-act="close-composer"]')
    assert page.request.post(origin + "/fixture/revised").ok
    page.reload(wait_until="networkidle")
    catalog = page.request.get(origin + "/operator/api/tasks").json()["library"]
    updates = [n for n in catalog["notices"] if n.get("sourceUpdate")]
    assert [n["taskId"] for n in updates] == [child["taskId"]]
    assert independent["taskId"] not in catalog["links"]
    page.click('.nav-btn:visible[data-tab="artifacts"]')
    page.locator(f'[data-act="select-artifact"][data-attempt="{original}#a2"]').click()
    links = page.locator(".source-links")
    expect(links).to_contain_text("來源更新待核對")
    links.get_by_text("衍生摘要", exact=True).click()
    expect(links).to_contain_text("仍保留原引用")
    links.get_by_text("查看新版", exact=False).click()
    expect(page.locator(".paragraph").first).to_contain_text("USD 65")
    links.get_by_text("衍生摘要", exact=True).click()
    links.get_by_text("查看引用版", exact=True).click()
    expect(page.locator(".paragraph").first).to_contain_text("USD 50")
    assert page.request.post(origin + "/fixture/compare").ok
    page.reload(wait_until="networkidle")
    page.click('.nav-btn:visible[data-tab="artifacts"]')
    page.locator('[data-act="select-artifact"]').filter(has_text="獨立撰寫一份新計畫").first.click()
    panel = page.locator(".document .conversation-check")
    before = calls()
    panel.locator("summary").click()
    assert calls() == before
    assert not errors, errors
    page.route("**/native/conversation", lambda route: route.fulfill(
        status=503, json={"error":"muse-history-suspended"}), times=1)
    panel.locator('[data-mode="locate"]').click()
    expect(panel).to_contain_text("Muse 正在休眠")
    assert errors == [503, "Failed to load resource: the server responded with a status of 503 (Service Unavailable)"], errors
    errors.clear()
    page.route("**/native/conversation", lambda route: route.fulfill(
        json={"mode":"locate","count":0,"beforeClaim":True,"more":True}), times=1)
    panel.locator('[data-mode="locate"]').click()
    expect(panel).to_contain_text("都早於接單")
    expect(panel).not_to_contain_text("更早的紀錄未查")
    expect(panel.locator('[data-mode="compare"]')).to_have_count(0)
    assert calls() == before
    panel.locator('[data-mode="locate"]').click()
    expect(panel).to_contain_text("未核對全文")
    assert calls() == before + ["history"]
    panel.locator('[data-mode="compare"]').click()
    expect(panel).to_contain_text("全文相符。無法確認是否送達原對話")
    assert calls() == before + ["history", "history", "read"]
    panel.locator("summary").click()
    expect(panel.locator("[role=status]")).to_be_empty()
    assert page.request.post(origin + "/fixture/rebind").ok
    revoked = page.request.get(origin + "/operator/api/tasks").json()["library"]
    assert original not in revoked["links"]
    assert revoked["links"][child["taskId"]]["unavailable"]
    assert not any(n.get("sourceUpdate") for n in revoked["notices"])
    page.reload(wait_until="networkidle")
    page.click('[data-act="open-composer"]:visible')
    compose.fill("繼續上次的工作")
    expect(box).to_contain_text("沒有符合")
    assert len(page.request.get(origin + "/operator/api/tasks").json()["tasks"]) == 4
    assert not errors, errors
    print(
        "WebKit",
        browser.version,
        "4 widths, no preload, scoped list, text only, clear, draft isolation, cancel, explicit submission, resume zero/one/many, no duplicate, blank, previous version, rebind, suspended 503 then recovery, 0 unexpected errors, source lineage v1/v2",
    )


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        proc = subprocess.Popen(
            ["node", "--input-type=module", "-e", HARNESS],
            cwd=HERE,
            env={**os.environ, "OMNIMUSE_TEST_DIR": tmp},
            stdout=subprocess.PIPE,
            text=True,
        )
        try:
            origin = proc.stdout.readline().strip()
            assert origin.startswith("http://127.0.0.1:")
            with sync_playwright() as pw:
                browser = pw.webkit.launch(headless=True)
                verify(browser, pw.devices["iPhone 15"], origin)
                browser.close()
        finally:
            proc.terminate()
            proc.wait()
