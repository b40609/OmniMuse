"""Single-owner, synthetic WebKit walkthrough. No live Muse or doorbell."""

import os
import runpy
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
metrics = runpy.run_path(str(HERE / "verify-mobile-ui.py"))["check_viewport_metrics"]
HARNESS = r"""
import http from 'node:http';
import { createOrchestratorHandler } from './http.mjs';
let handler;
const server = http.createServer(async (req,res) => {
  if (req.url==='/operator/api/native/pair' && req.method==='POST') {
    const {binding}=handler.nativeStore.createPairing({workerId:'omi'});
    res.setHeader('content-type','application/json');
    return res.end(JSON.stringify({binding,setupInstruction:'合成接入測試'}));
  }
  if (!req.url.startsWith('/fixture/')) return handler(req,res);
  const { ledger, nativeStore } = handler;
  const b = nativeStore.getActiveBindingForWorker('omi');
  const [t] = ledger.listTasks();
  const patch = fields => nativeStore.mutate(s => Object.assign(s.bindings[b.bindingId],fields));
  const update = fields => ledger.recordAttemptUpdate(t.taskId,t.currentAttemptId,fields);
  switch(req.url.slice(9)) {
    case 'rebind': {
      const next = nativeStore.createPairing({workerId:'omi'}).binding;
      nativeStore.mutate(s => Object.assign(s.bindings[next.bindingId], {
        paired:true,status:'ready',backgroundReplyVerified:true,lastSignalAt:new Date().toISOString(),
      }));
      break;
    }
    case 'paired': patch({paired:true,backgroundReplyVerified:false}); break;
    case 'ready': patch({paired:true,status:'ready',backgroundReplyVerified:true,lastSignalAt:new Date().toISOString()}); break;
    case 'pause': patch({intakePaused:true}); break;
    case 'resume': patch({intakePaused:false}); break;
    case 'sleep': patch({lastSignalAt:null}); break;
    case 'claim': update({status:'in_progress',externalRef:{bindingId:b.bindingId,claimedAt:new Date().toISOString()}}); break;
    case 'progress': update({status:'in_progress',summary:'已整理兩種計費週期'}); break;
    case 'ask': ledger.askQuestion(t.taskId,t.currentAttemptId,{requestId:'period',question:'兩份報價要按哪個週期比較？',options:['按月','按年']}); break;
    case 'done': update({status:'done',summary:'甲每月 USD 50，年費 USD 600。乙年費 JPY 72000。\n兩份報價均未列稅額，未換匯。'}); break;
    default: res.writeHead(404);
  }
  res.end();
});
server.listen(0,'127.0.0.1',()=>{
  const origin = 'http://127.0.0.1:' + server.address().port;
  handler = createOrchestratorHandler({dataDir:process.env.OMNIMUSE_TEST_DIR,publicOrigin:origin,routineTickMs:0,
    dispatchLive:async()=>{throw new Error('dispatch disabled')},
    doorbellSender:async()=>{throw new Error('doorbells disabled')}});
  console.log(origin);
});
"""


def walk(browser, device, origin):
    errors = []
    ctx = browser.new_context(**device, color_scheme="dark")
    ctx.add_init_script("""Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async text => { window.testClip = text; } }
    });""")
    page = ctx.new_page()
    page.set_default_timeout(5000)
    page.on("response", lambda r: errors.append(r.status) if r.status >= 400 else None)
    page.on("requestfailed", lambda r: errors.append((r.url, r.failure)))
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    url = origin + "/operator/orchestrator"

    def refresh():
        previous = page.locator("#omnimuse-root > *").first.element_handle()
        page.locator('[data-act="refresh"]').first.evaluate("button=>button.click()")
        previous.wait_for_element_state("hidden")

    def fixture(name):
        assert page.request.post(origin + "/fixture/" + name).ok
        refresh()

    def check(name):
        for width in (320, 393, 728, 1280):
            page.set_viewport_size({"width": width, "height": 852})
            for theme in ("glass", "light", "dark"):
                while page.locator("html").get_attribute("data-theme") != theme:
                    page.locator('[data-act="toggle-theme"]').evaluate("el => el.click()")
                page.wait_for_function("""() => !document.querySelector('.drawer-panel')
                    ?.getAnimations().some(a => a.playState === 'running')""", timeout=3000)
                m = metrics(page)
                assert (
                    m["overflow"] <= 0
                    and m["minInputFont"] >= 16
                    and m["minTouchHeight"] >= 44
                ), (name, width, theme, m)
                style = page.evaluate("""() => {
                    scrollTo(0,0);
                    const coveredSel = document.querySelector('.drawer-scrim')
                      ? '.drawer-panel button'
                      : '.toolbar button, .nav-btn';
                    const panel = document.querySelector('.drawer-panel');
                    const panelRect = panel ? panel.getBoundingClientRect() : null;
                    for (const button of document.querySelectorAll(coveredSel)) {
                        if (button.closest('details:not([open])')) continue;
                        const r = button.getBoundingClientRect();
                        if (!r.width || !r.height) continue;
                        const cx = r.left + r.width/2, cy = r.top + r.height/2;
                        if (cy <= 0 || cy >= innerHeight || cx <= 0 || cx >= innerWidth) continue;
                        if (panelRect && (cy <= panelRect.top || cy >= panelRect.bottom)) continue;
                        const hit = document.elementFromPoint(cx, cy);
                        if (!button.contains(hit)) throw new Error("covered control: "+button.dataset.act);
                    }
                    const root = getComputedStyle(document.documentElement);
                    const body = getComputedStyle(document.body);
                    const el = document.querySelector('.glass-card, .composer-box, .artifact-workspace, .onboarding-stage');
                    const maxY = document.documentElement.scrollHeight - innerHeight;
                    scrollTo(0, 200);
                    const scroll = maxY <= 0 || scrollY > 0;
                    scrollTo(0,0);
                    return [body.backgroundColor,root.getPropertyValue('--r-lg').trim(),
                      body.fontFamily,body.fontSize,
                      getComputedStyle(document.querySelector('.btn-primary,.btn-secondary')).paddingLeft,
                      scroll,el!==null];
                }""")
                expected_bg = {
                    "glass": "rgb(11, 17, 28)",
                    "light": "rgb(242, 242, 247)",
                    "dark": "rgb(0, 0, 0)",
                }[theme]
                assert style[0] == expected_bg, (theme, style)
                assert style[1] == "16px", style
                assert "IBM Plex Sans" in style[2] and style[3:] == [
                    "14.5px",
                    "16px",
                    True,
                    True,
                ], style
        page.set_viewport_size(device["viewport"])

    page.goto(url, wait_until="networkidle")
    page.wait_for_selector('[data-act="start-primary-pair"]')
    assert all(x not in page.inner_text("body") for x in ("Omi", "麻糬"))
    assert not errors, errors
    page.click('[data-act="onboard-choice"][data-val="friend"]')
    assert not page.locator('[data-act="start-primary-pair"]').count()
    page.click('[data-act="onboard-choice"][data-val="explore"]')
    page.click('[data-act="dismiss-onboarding"]')
    page.click('.nav-btn:visible[data-tab="artifacts"]')
    page.click('.empty-results [data-tab="muse"]')
    page.reload(wait_until="networkidle")
    page.wait_for_selector('[data-act="start-primary-pair"]')
    check("start")
    page.click('[data-act="start-primary-pair"]')
    page.wait_for_selector("#onboard-instr")
    page.click('[data-act="onboard-back"]')
    page.click('[data-act="resume-connection"]')
    assert page.input_value("#onboard-instr") == "合成接入測試"
    page.reload(wait_until="networkidle")
    page.wait_for_selector('[data-act="renew-pair-instr"]')
    assert not page.locator("#onboard-instr").count()
    page.click('[data-act="renew-pair-instr"]')
    page.wait_for_selector("#onboard-instr")
    fixture("paired")
    page.wait_for_selector(".pair-progress")
    assert "已授權" in page.inner_text(".pair-progress")
    assert not page.locator('#onboard-instr,[data-act="renew-pair-instr"]').count()
    fixture("ready")
    assert not errors, errors
    page.click('[data-act="finish-onboarding-sample"]')
    page.wait_for_selector("#main-composer-input")
    assert page.locator("#main-composer-input").evaluate(
        "el=>el===document.activeElement"
    )
    expected_tabs = (
        ["今天", "任務", "成果", "助理"]
        if page.viewport_size["width"] < 700
        else ["今日待決", "成果室", "大腦與學習", "助理與連線"]
    )
    assert page.locator(".nav-btn:visible > span:first-of-type").all_inner_texts() == expected_tabs
    assert "主助理" in page.text_content(".sidebar-foot")
    page.click('[data-act="close-composer"]')
    page.wait_for_function("() => document.querySelector('.studio-scene')?.naturalWidth > 0")
    fixture("pause")
    assert "接單已暫停" in page.text_content(".sidebar-foot")
    fixture("resume")
    check("home")
    page.click('[data-act="open-composer"]:visible')
    prompt = page.input_value("#main-composer-input")
    assert prompt
    page.click("#composer-preview-details > summary")
    page.check("#composer-private-only")
    assert page.is_visible("#composer-project")
    assert page.evaluate("document.activeElement.id") == "composer-private-only"
    page.uncheck("#composer-private-only")
    assert page.is_visible("#composer-project") and not page.is_checked("#composer-private-only")
    page.check("#composer-private-only")
    assert page.input_value("#main-composer-input") == prompt
    fixture("sleep")
    assert "近期無回報" in page.text_content(".sidebar-foot")
    refresh()
    assert (
        page.is_disabled("#composer-submit-btn")
        and page.input_value("#main-composer-input") == prompt
    )
    assert not page.request.get(origin + "/operator/api/tasks").json()["tasks"]
    check("offline")
    fixture("ready")
    refresh()
    assert page.is_disabled("#composer-submit-btn"), "恢復後未重選，不得直接送出"
    assert page.input_value("#main-composer-input") == prompt
    page.click('[data-act="reconfirm-target"]')
    page.click("#composer-submit-btn")
    page.wait_for_selector(".drawer-scrim", state="detached")
    tasks = page.request.get(origin + "/operator/api/tasks").json()["tasks"]
    assert (
        len(tasks) == 1
        and tasks[0]["prompt"] == prompt
        and not tasks[0]["allowSharing"]
    )
    assert tasks[0]["attempts"][0]["worker"] == "omi" and not tasks[0].get("team")
    def open_more():
        if page.viewport_size["width"] < 700 and page.locator(".today-more-section > summary").count():
            page.locator(".today-more-section > summary").evaluate("e => { if (!e.parentElement.open) e.click(); }")
    open_more()
    assert "排隊" in page.inner_text("main")
    fixture("claim")
    open_more()
    assert "已接單" in page.inner_text("main")
    fixture("progress")
    open_more()
    assert "執行中" in page.inner_text("main")
    check("working")
    fixture("ask")
    page.click('.nav-btn:visible[data-tab="home"]')
    page.click('[data-act="go-tab"][data-tab="tasks"]:visible')
    page.locator('[data-act="select-task"]').first.click()
    page.locator('[data-act="focus-question"]').first.click()
    page.wait_for_selector(".reply-input")
    page.click('[data-act="pick-q-opt"]:has-text("按年")')
    assert page.input_value(".reply-input") == "按年"
    page.click('[data-act="defer-q"]:has-text("延後 1 小時")')
    page.wait_for_selector('[data-later="0"]')
    refresh()
    assert page.is_hidden(".reply-input")
    page.click('[data-later="0"]')
    assert page.input_value(".reply-input") == "按年"
    check("decision")
    other = browser.new_page(viewport={"width": 1280, "height": 900})
    other.goto(url, wait_until="networkidle")
    other.fill(".reply-input", "按月，先核對稅額")
    page.click('[data-act="answer-q"]')
    page.wait_for_selector(".reply-input", state="detached")
    with other.expect_response("**/answer") as rejected:
        other.click('[data-act="answer-q"]')
    assert rejected.value.json()["error"] == "question-not-found"
    other.wait_for_selector(".stale-reply")
    assert all(
        x in other.inner_text(".stale-reply") for x in ("按年", "按月，先核對稅額")
    )
    other.close()
    fixture("done")
    page.locator('[data-act="open-artifact"]').first.click()
    page.wait_for_selector(".paragraph")
    assert all(
        x in page.inner_text("main")
        for x in ("USD 600", "JPY 72000", "未列稅額", "原對話未連接")
    )
    check("result")
    page.locator(".paragraph .reading").first.click()
    assert not page.locator(".seg-chk:checked").count()
    marker = page.locator('[data-act="mark-read-pos"]').last
    position = marker.get_attribute("data-pos")
    assert int(position) > 0
    marker.click()
    page.wait_for_selector(f'.paragraph.saved-position[data-pos="{position}"]')
    page.fill(".rev-input", "保留原幣與計費期")
    page.locator(".seg-chk").first.check()
    page.click('[data-act="reading-focus"]')
    assert "USD 600" in page.inner_text(".focus-reader")
    assert not page.locator(".seg-chk").count()
    page.click('[data-act="reading-focus"]')
    assert page.locator(".seg-chk").first.is_checked()
    assert page.input_value(".rev-input") == "保留原幣與計費期"
    assert page.locator(".paragraph.saved-position").get_attribute("data-pos") == position
    page.locator(".seg-chk").first.uncheck()
    page.get_by_text("複製全文", exact=True).click()
    assert page.evaluate("window.testClip") == chr(10).join(
        page.locator(".paragraph .reading").all_inner_texts()
    )
    page.get_by_text("回到任務討論", exact=True).click()
    if page.viewport_size["width"] < 700:
        tl_sum = page.locator("summary").filter(has_text="原始委託與完整時間軸")
        if tl_sum.count():
            tl_sum.evaluate("e => { if (!e.parentElement.open) e.click(); }")
    assert "你的決定：按年" in page.inner_text(".timeline-list")
    page.click('.nav-btn:visible[data-tab="home"]')
    page.click('[data-act="open-composer"]:visible')
    page.fill("#main-composer-input", "限原本的帳號")
    fixture("rebind")
    refresh()
    assert page.is_disabled("#composer-submit-btn") and not page.input_value(
        "#main-composer-input"
    )
    page.get_by_text("查看換綁前的舊草稿", exact=False).click()
    assert "限原本的帳號" in page.inner_text(".drawer-panel")
    assert len(page.request.get(origin + "/operator/api/tasks").json()["tasks"]) == 1
    assert not errors, errors
    print(
        "P1 OK · WebKit",
        browser.version,
        "· 6 states × 4 widths × 3 themes · stale reply, discussion, delivery",
    )
    ctx.close()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="omnimuse-solo-") as tmp:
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
