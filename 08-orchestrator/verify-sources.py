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
const reader={
  authorized:()=>true,
  async list(scope) {
    calls.push(scope.kind);
    const item={kind:scope.kind,createdAt:Date.now()-60000,creator:'合成來源',id:'one',
      version:'v1',title:'測試作品',readable:true,text:'不可預載'};
    return {...scope,items:[item,{...item,id:'file',title:'文件索引',readable:false}]};
  },
  async read(scope) {
    calls.push('read');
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
    page.click('.nav-item[data-tab="artifacts"]')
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
    page.click('.nav-item[data-tab="home"]')
    page.fill("#main-composer-input", "原先私人草稿")
    page.click('.nav-item[data-tab="artifacts"]')
    panel.locator("summary").click()
    panel.locator('[data-kind="unfinished"]').click()
    panel.locator('[data-act="source-read"]').click()
    panel.locator('[data-act="source-draft"]').first.click()
    assert "接續未完成" in page.input_value("#main-composer-input")
    assert "原文" not in page.input_value("#main-composer-input")
    page.click('[data-act="clear-context-banner"]')
    assert page.input_value("#main-composer-input") == "原先私人草稿"
    page.click('.nav-item[data-tab="artifacts"]')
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
    created = req.value.json()["task"]
    assert created["sourcePin"]["source"] == "omnikeep" and not created["allowSharing"]
    assert "原文" not in req.value.text()
    assert not errors, errors
    print(
        "WebKit",
        browser.version,
        "4 widths, no preload, scoped list, text only, clear, draft isolation, cancel, explicit submission, 0 errors",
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
