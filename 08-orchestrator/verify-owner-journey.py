"""Isolated owner UI measurements. Intercept every WebKit request and call the in-process handler."""

import base64
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

HARNESS = r"""
import { createOrchestratorHandler } from './http.mjs';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
const refuse = () => { throw new Error('external operations disabled'); };
const h = createOrchestratorHandler({dataDir:process.argv[1],publicOrigin:'https://fixture.invalid',
  routineTickMs:0, dispatchLive:refuse, probeLive:refuse, syncLive:refuse, doorbellSender:refuse});
const store=h.nativeStore;
const {bindingId}=store.createPairing({workerId:'omi',workerLabel:'合成主助理'}).binding;
store.mutate(s=>Object.assign(s.bindings[bindingId],{paired:true,status:'ready',
  backgroundReplyVerified:true,lastSignalAt:new Date().toISOString()}));
store.confirmIdentity(bindingId,'fixture','test-owner',{name:'小禾',description:'整理報價',
  avatar:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='});
for await(const line of createInterface({input:process.stdin})) {
  const {url,method,body} = JSON.parse(line);
  if (url === 'profile') {
    store.confirmIdentity(bindingId,'fixture','test-owner',{name:body.name ?? '小禾',avatar:body.avatar,description:'整理報價',introduction:'我是小禾，擅長整理合約。'});
    console.log('{}');
    continue;
  }
  if (url === 'rebind') {
    const next=store.createPairing({workerId:'omi'}).binding;
    store.mutate(s=>Object.assign(s.bindings[next.bindingId],{paired:true,status:'ready',
      backgroundReplyVerified:true,lastSignalAt:new Date().toISOString()}));
    if (Object.keys(store.ownerProfiles()).length || store.getBinding(bindingId).ownerProfile)
      throw new Error('profile leaked across bindings');
    store.confirmIdentity(next.bindingId,'fixture','other',{name:'另一位',avatar:'https://outside.invalid/pixel'});
    if (store.ownerProfiles()[next.bindingId].avatar) throw new Error('external avatar URL accepted');
    console.log('{}');
    continue;
  }
  if (url === 'measure') {
    const tasks=h.ledger.listTasks();
    console.log(JSON.stringify({count:tasks.length,pinned:tasks[0]?.workspace?.once?.value || ''}));
    continue;
  }
  if (url === 'sleep' || url === 'wake') {
    store.mutate(s=>{s.bindings[bindingId].lastSignalAt=url==='sleep'?null:new Date().toISOString()});
    console.log('{}');
    continue;
  }
  if (url === 'public-result') {
    const {task,attempt}=h.ledger.submitTask({title:'私人標題',prompt:'原始委託',kind:'background',
      requestedTarget:'omi',expectedBindingId:bindingId,includeMemory:false,allowSharing:true});
    h.ledger.recordAttemptUpdate(task.taskId,attempt.attemptId,{status:'done',summary:'可分享的段落\n不分享這段'});
    console.log('{}');
    continue;
  }
  if (url === 'done') {
    const t=h.ledger.listTasks()[0];
    const summary=t.attempts.length===1?'甲 USD 50/月，乙 JPY 72000/年\n未列稅額':'甲 USD 50/月，乙 JPY 6000/月\n未列稅額';
    h.ledger.recordAttemptUpdate(t.taskId,t.currentAttemptId,{status:'done',summary});
    console.log('{}');
    continue;
  }
  if (url.endsWith('/answer')) {
    const t=h.ledger.listTasks()[0];
    const {answered}=h.ledger.answerQuestion(t.taskId,body.requestId,body.answer);
    console.log(JSON.stringify({status:200,headers:{'content-type':'application/json'},data:JSON.stringify({answered})}));
    continue;
  }
  if (url === 'ask') {
    const t=h.ledger.listTasks()[0];
    h.ledger.recordAttemptUpdate(t.taskId,t.currentAttemptId,{status:'in_progress',externalRef:{bindingId,claimedAt:new Date().toISOString()}});
    h.ledger.askQuestion(t.taskId,t.currentAttemptId,{requestId:'period',question:'按月或按年比較？',
      options:['按月','按年'],reason:'原始週期不同',recommendation:'按月',impact:'換成相同月數',delayCost:'比較表會晚交'});
    console.log('{}');
    continue;
  }
  if(method==='POST' && url==='/operator/api/tasks') {
    if (body.teamMode || body.requestedTarget !== 'omi' || body.includeMemory !== false) refuse();
    body.live=false;
  } else if(url.endsWith('/revise')) body.live=false;
  else if(method!=='GET' && !['/operator/api/drafts','/operator/api/library','/operator/api/pause','/operator/api/resume',
      '/operator/api/native/alias','/operator/api/native/profile-sync','/operator/api/routines'].includes(url) &&
      !/^\/operator\/api\/routines\/[a-z0-9_-]+\/plan$/.test(url) &&
      !(url==='/operator/api/transfer' && body.action==='export') &&
      !(url==='/operator/api/desk' && ['preview','rule','pause','resume','mode','reference','track','toggleTrack','plan','decision','step','sleep'].includes(body.action))) refuse();
  const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{url,method,headers:{}});
  const res={writeHead(status,headers){this.status=status;this.headers=headers},end(data){
    this.binary=Buffer.isBuffer(data);
    this.data=this.binary?data.toString('base64'):data;
  }};
  await h(req,res);
  console.log(JSON.stringify(res));
}
"""


def check_workspace(page, call, writes):
    def click(act):
        page.locator(f'[data-act="{act}"]').first.click()

    def status():
        return json.loads(call("/operator/api/status")["data"])["desk"]

    def changed(act):
        before = status()["revision"]
        node = page.locator(f'[data-act="{act}"]').first.element_handle()
        with page.expect_response("**/api/desk") as req:
            node.click()
        assert req.value.ok, req.value.text()
        node.wait_for_element_state("hidden")
        assert status()["revision"] == before + 1

    if not page.locator("#main-composer-input").count():
        page.click('[data-act="open-composer"]:visible')
    original = page.input_value("#main-composer-input")
    count = len(writes)
    page.fill("#main-composer-input", "以後用繁體中文")
    click("use-suggestion")
    assert page.input_value("#desk-rule-val") == "以後用繁體中文"
    assert (
        page.locator('[data-act="desk-rule-field"][aria-pressed="true"]').inner_text()
        == "語言"
    )
    click("rule-once")
    assert page.input_value("#composer-once") == "以後用繁體中文"
    page.fill("#composer-once", "")
    page.fill("#main-composer-input", "找出報價")
    click("use-suggestion")
    assert page.input_value("#global-search-input") == "報價"
    click("close-search")
    if not page.locator("#main-composer-input").count():
        page.click('[data-act="open-composer"]:visible')
    page.fill("#main-composer-input", original)
    if page.locator('[data-act="close-composer"]').count():
        page.click('[data-act="close-composer"]')
    def open_sheet_menu(sheet):
        if page.viewport_size["width"] < 700:
            page.click('.nav-btn:visible[data-tab="muse"]')
            page.locator(".asst-head-menu > summary").evaluate("e => { if (!e.parentElement.open) e.click(); }")
            page.locator(f'.asst-head-menu [data-sheet="{sheet}"]').click()
        else:
            page.click(f'header [data-sheet="{sheet}"]')

    open_sheet_menu("notif")
    page.locator("summary").filter(has_text="此裝置的提醒").click()
    page.fill("#quiet-from", "22:00")
    page.fill("#quiet-to", "07:00")
    page.fill("#notice-limit", "4")
    click("save-notifications")
    assert page.input_value("#notice-limit") == "4"
    assert len(writes) == count
    click("close-sheet")
    page.click('.nav-btn:visible[data-tab="muse"]')
    if page.viewport_size["width"] < 700:
        page.locator(".main-muse .asst-more > summary").evaluate("e => { if (!e.parentElement.open) e.click(); }")
    page.locator("summary").filter(has_text="工作區暱稱").first.click()
    page.locator(".alias-input").first.fill("報價助理")
    click("save-alias")
    page.locator("main strong").filter(has_text="報價助理").first.wait_for()
    assert page.title().startswith("OmniMuse ")
    primary = page.locator(".sidebar-foot .agent-chip").filter(has_text="主助理 ·")
    assert primary.count() == 1 and "報價助理" in primary.text_content()
    open_sheet_menu("desk")
    page.locator("summary").filter(has_text="外觀與每日摘要").click()
    page.click('[data-field="accent"][data-val="mint"]')
    page.click('[data-field="art"][data-val="hills"]')
    page.click('[data-field="digest"]')
    assert page.locator("html").get_attribute("data-accent") == "mint"
    page.fill("#desk-rule-val", "先列結論")
    page.click('[data-act="desk-rule-field"][data-val="格式"]')
    assert page.input_value("#desk-rule-val") == "先列結論"
    changed("desk-add-rule")
    assert status()["rules"][0]["value"] == "先列結論"
    changed("desk-pause-rule")
    assert status()["rules"][0]["paused"]
    changed("desk-pause-rule")
    assert not status()["rules"][0]["paused"]
    for mode in ("read", "project", "fresh", "normal"):
        page.click(f'[data-act="desk-mode-pick"][data-val="{mode}"]')
        changed("desk-save-mode")
        assert status()["mode"] == mode
    page.fill("#desk-plan-proj", "測試案")
    page.fill("#desk-plan-title", "議價")
    page.fill("#desk-plan-steps", "確認週期\n核對來源")
    changed("desk-add-plan")
    page.fill(".plan-note", "採用按月")
    changed("desk-note")
    page.fill(".plan-note", "改用季費")
    page.once("dialog", lambda dialog: dialog.accept())
    changed("desk-note")
    assert status()["plans"][0]["notes"][1]["supersedes"] == 0
    assert page.locator(".decision-facts s").inner_text() == "採用按月"
    click("close-sheet")
    page.click('.nav-btn:visible[data-tab="home"]')
    page.click('[data-act="open-composer"]:visible')
    page.click("#composer-preview-details summary")
    page.fill("#composer-project", "測試案")
    page.check("#composer-decisions")
    click("preview-desk")
    page.wait_for_selector("#workspace-preview")
    preview = page.locator("#workspace-preview").inner_text()
    assert "改用季費" in preview and "採用按月" not in preview
    assert "已確認事項" in preview
    page.uncheck("#composer-decisions")
    assert "請重新預覽" in page.locator("#workspace-preview").inner_text()
    page.fill("#composer-project", "")
    page.click('[data-act="close-composer"]')
    open_sheet_menu("desk")
    page.fill(".plan-note", "已確認月數")
    changed("desk-step")
    assert status()["plans"][0]["steps"][0]["decision"] == "已確認月數"
    changed("desk-sleep-plan")
    assert status()["plans"][0]["sleeping"]
    click("close-sheet")
    page.click('[data-act="go-tab"][data-tab="tasks"]:visible')
    page.click('[data-sheet="new-routine"]')
    page.fill("#rt-name", "只測下一時段")
    page.fill("#rt-prompt", "整理測試案")
    page.click('[data-act="rt-cycle"][data-val="weekly"]')
    page.click('[data-act="rt-day"][data-val="2"]')
    assert page.input_value("#rt-prompt") == "整理測試案"
    page.locator("summary").filter(has_text="交付時間、資料時效").click()
    page.fill("#rt-prepareMinutes", "30")
    page.fill("#rt-graceMinutes", "10")
    page.fill("#rt-freshMinutes", "60")
    page.once("dialog", lambda dialog: dialog.accept())
    click("submit-routine")
    page.wait_for_selector('[data-act="routine-skip"]')

    def routine():
        return json.loads(call("/operator/api/routines")["data"])["routines"][0]

    timing = routine()
    assert timing["next"]["deliverBy"] - timing["next"]["due"] == 1800000
    assert timing["schedule"]["graceMinutes"] == 10
    assert timing["schedule"]["freshMinutes"] == 60
    slot = timing["next"]["key"]
    click("routine-skip")
    page.get_by_text("取消略過", exact=True).wait_for()
    assert routine()["skipSlot"] == slot and routine()["next"]["key"] != slot
    click("routine-skip")
    page.get_by_text("略過一次", exact=True).wait_for()
    assert routine()["next"]["key"] == slot and routine()["runCount"] == 0
    assert not any(path.endswith("/run") for path, _ in writes)
    page.click('.nav-btn:visible[data-tab="home"]')
    if page.viewport_size["width"] < 700:
        page.wait_for_selector(".today-hero-bar")
        if page.locator(".today-more-section > summary").count():
            page.locator(".today-more-section > summary").evaluate("e => { if (!e.parentElement.open) e.click(); }")
    else:
        page.wait_for_selector(".home-landscape")
    assert any(
        s in page.inner_text("main") for s in ("晨間簡報", "晚間回顧", "本日工作摘要")
    )
    page.locator("summary").filter(has_text="新增一次性提醒").click()
    page.fill("#rem-label", "查看議價結果")
    page.fill("#rem-due", "2099-02-01T12:34")
    with page.expect_response("**/library"):
        click("remind")
    page.wait_for_function(
        "() => [...document.querySelectorAll('strong')].some(e => e.textContent.trim() === '查看議價結果')"
    )
    if page.viewport_size["width"] < 700 and page.locator(".today-more-section > summary").count():
        page.locator(".today-more-section > summary").evaluate("e => { if (!e.parentElement.open) e.click(); }")
    page.get_by_text("查看議價結果", exact=True).wait_for()
    click("finish-reminder")
    page.get_by_text("查看議價結果", exact=True).wait_for(state="detached")
    assert not json.loads(call("/operator/api/tasks")["data"])["library"]["reminders"]


def measure():
    with (
        tempfile.TemporaryDirectory() as tmp,
        sync_playwright() as pw,
        subprocess.Popen(
            ["node", "--input-type=module", "-e", HARNESS, tmp],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            cwd=Path(__file__).resolve().parent,
        ) as proc,
    ):

        def call(url, method="GET", body=None):
            print(
                json.dumps({"url": url, "method": method, "body": body}),
                file=proc.stdin,
                flush=True,
            )
            return json.loads(proc.stdout.readline())

        posted = []
        writes = []
        stage = "new"
        errors = []
        browser = pw.webkit.launch(headless=True)
        page = browser.new_page(
            viewport={"width": 393, "height": 659}, is_mobile=True, has_touch=True
        )
        page.set_default_timeout(4500)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on(
            "console", lambda m: errors.append(m.text) if m.type == "error" else None
        )

        def route(r):
            nonlocal stage
            req = r.request
            url = urlsplit(req.url)
            if url.hostname != "fixture.invalid":
                errors.append("unexpected origin")
                r.abort()
                return
            path = url.path + ("?" + url.query if url.query else "")
            body = req.post_data_json
            if path == "/operator/api/native/pair":
                assert stage == "new" and body["workerId"] == "omi"
                stage = "pairing"
                status = json.loads(call("/operator/api/status")["data"])
                r.fulfill(
                    json={
                        "binding": {
                            "bindingId": status["nativeBindings"][0]["bindingId"]
                        },
                        "setupInstruction": "合成測試，不對外連線",
                    }
                )
                return
            if body:
                writes.append((path, body))
            result = call(path, req.method, body)
            if result.get("binary"):
                result["data"] = base64.b64decode(result["data"], validate=True)
            if path == "/operator/api/status" and stage != "ready":
                status = json.loads(result["data"])
                status["ownerProfiles"] = {}
                if stage == "new":
                    status["nativeBindings"] = []
                else:
                    status["nativeBindings"][0].update(
                        status="pairing", backgroundReplyVerified=False, paired=False
                    )
                result["data"] = json.dumps(status)
            if result["status"] >= 400:
                errors.append([path, result["status"], result["data"][:160]])
            if path == "/operator/api/tasks" and body:
                posted.append((body, result["status"]))
            r.fulfill(
                status=result["status"], headers=result["headers"], body=result["data"]
            )

        try:
            # Synthetic source image supplied to the trusted test adapter only.
            avatar = page.evaluate("""() => {
              const c=document.createElement('canvas'); c.width=c.height=128;
              const g=c.getContext('2d');
              g.fillStyle='#f4dbab';g.fillRect(0,0,128,128);
              g.translate(64,64);
              for(let i=0;i<7;i++){
                g.fillStyle=i%2?'#436d56':'#2c5141';
                g.beginPath();g.ellipse(0,-28,12,24,0,0,2*Math.PI);g.fill();g.rotate(2*Math.PI/7)
              }
              g.fillStyle='#ec9a48';g.beginPath();g.arc(0,0,13,0,2*Math.PI);g.fill();
              return c.toDataURL();
            }""")
            call("profile", body={"avatar": avatar})
            page.route("**/*", route)
            page.add_init_script("""Object.defineProperty(navigator, "clipboard", {
              value:{writeText:async t=>{window.fixtureCopy=t;}}
            })""")
            page.goto("https://fixture.invalid/operator/orchestrator")
            page.click('[data-act="start-primary-pair"]')
            page.wait_for_selector("#onboard-instr")
            page.reload()
            page.wait_for_selector('[data-act="renew-pair-instr"]')
            assert not page.locator("#onboard-instr").count()
            assert "小禾" not in page.locator("body").inner_text()
            stage = "ready"
            page.click('[data-act="refresh"]')
            page.wait_for_selector('[data-act="finish-onboarding"]')
            assert "小禾" in page.locator("h1").inner_text()
            assert page.inner_text(".native-intro") == "我是小禾，擅長整理合約。"
            page.locator(".profile-check summary").click()
            profile_state = page.locator(".profile-state")
            profile_state.get_by_text("已取得名稱，頭像可顯示").wait_for()
            original = int(page.inner_text(".profile-check summary span"))
            page.click('[data-act="finish-onboarding"]')
            page.wait_for_selector(".glass-window-frame")
            for fields, expected in [
                ({"name": "", "avatar": avatar}, "未取得原生名稱"),
                ({}, "未取得原生頭像"),
                ({"avatar": "data:image/png;base64,AAAA"}, "頭像無法顯示"),
                ({"avatar": avatar}, "已取得名稱，頭像可顯示"),
            ]:
                call("profile", body=fields)
                page.reload()
                page.click('.nav-btn:visible[data-tab="muse"]')
                if page.viewport_size["width"] < 700:
                    page.locator(".main-muse .asst-more > summary").evaluate("e => { if (!e.parentElement.open) e.click(); }")
                panel = page.locator(".main-muse .profile-check")
                panel.locator("summary").click()
                panel.get_by_text(expected, exact=True).wait_for()
                assert int(panel.locator("summary span").inner_text()) == original - (fields != {"avatar": avatar})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                print("profile", expected, panel.locator("summary").inner_text())
            page.click('.nav-btn:visible[data-tab="home"]')
            page.wait_for_selector(".glass-window-frame")
            out = {}

            def record(key, kind, **values):
                out[key] = {"kind": kind, "observed": values}

            add = page.locator('[data-sheet="add-muse"]')
            record(
                "tabs",
                "journey",
                tabs=page.locator(".nav-btn:visible > span:first-of-type").all_text_contents(),
            )
            record(
                "recognize",
                "visual",
                name="小禾" in page.locator(".app-shell").inner_text(),
                portrait=page.locator('.app-shell img:visible[alt*="小禾"]').evaluate_all(
                    "els=>els.some(e=>e.naturalWidth>0)"
                ),
            )
            metrics = []
            for width in (320, 393, 728, 1280):
                page.set_viewport_size({"width": width, "height": 659})
                positions = []
                tabs = (
                    ("home", "tasks", "artifacts", "muse")
                    if width < 700
                    else ("home", "artifacts", "brain", "muse")
                )
                for tab in tabs:
                    page.click(f'.nav-btn:visible[data-tab="{tab}"]')
                    if width >= 700:
                        controls = page.locator(".workspace-bar button:visible").evaluate_all("""buttons =>
                          buttons.map(b => {
                            const r = b.getBoundingClientRect();
                            return [r.x, r.y, r.width, r.height, b.getAttribute('aria-label'),
                                    b.scrollWidth <= b.clientWidth, r.right <= innerWidth];
                          })""")
                        assert [c[4] for c in controls[-3:]] == ["分級通知", "切換主題", "新增交辦"]
                        assert all(c[2] >= 44 and c[3] >= 44 and all(c[4:]) for c in controls), controls
                        assert len({c[1] for c in controls}) == 1, controls
                        positions.append([c[0] for c in controls])
                    else:
                        nav_controls = page.locator(".mobile-nav .nav-btn:visible").evaluate_all("""buttons =>
                          buttons.map(b => {
                            const r = b.getBoundingClientRect();
                            return [r.width, r.height, r.right <= innerWidth];
                          })""")
                        assert len(nav_controls) == 4 and all(w >= 44 and h >= 44 and ok for w, h, ok in nav_controls), nav_controls
                if width >= 700:
                    assert all(row == positions[0] for row in positions), (width, positions)
                for theme in ("warm", "glass", "light", "dark"):
                    while page.locator("html").get_attribute("data-theme") != theme:
                        btn = page.locator('[data-act="toggle-theme"]').first
                        btn.evaluate("e=>e.click()")
                    page.wait_for_timeout(100)
                    page.click('.nav-btn:visible[data-tab="muse"]')
                    if width < 700:
                        # Mobile puts add-muse inside the single quiet overflow menu (unslop A3)
                        page.locator(".asst-head-menu > summary").evaluate("e => { if (!e.parentElement.open) e.click(); }")
                    a_ok = page.evaluate("""() => {
                      const a=document.querySelector('[data-sheet="add-muse"]');
                      if(!a)return false;const r=a.getBoundingClientRect();
                      return r.top>=0 && r.bottom<=innerHeight && a.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
                    }""")
                    if width < 700:
                        page.locator(".asst-head-menu > summary").evaluate("e => { if (e.parentElement.open) e.click(); }")
                        page.click('.nav-btn:visible[data-tab="home"]')
                    page.click('[data-act="open-composer"]:visible')
                    page.wait_for_timeout(220)
                    m_obj = page.evaluate("""() => {
                      const s=document.querySelector('#composer-submit-btn'), b=s.getBoundingClientRect();
                      const fields=[...document.querySelectorAll('input,textarea')].filter(e=>e.offsetWidth);
                      const hit=e=>{if(!e)return false;const r=e.getBoundingClientRect();
                        return r.top>=0 && r.bottom<=innerHeight && e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
                      const scroll=document.scrollingElement;
                      scroll.scrollTop=100;
                      const movable=scroll.scrollHeight<=innerHeight || scroll.scrollTop>0;
                      scroll.scrollTop=0;
                      return {width:innerWidth,theme:document.documentElement.dataset.theme,y:Math.round(b.top),
                        send:hit(s),overflow:scroll.scrollWidth-innerWidth,scroll:movable,
                        font:Math.min(...fields.map(e=>parseFloat(getComputedStyle(e).fontSize)))}
                    }""")
                    m_obj["add"] = a_ok
                    metrics.append(m_obj)
                    page.click('[data-act="close-composer"]')
            if os.environ.get("MEASURE_DETAIL"):
                print(metrics, file=sys.stderr)
            record(
                "layout",
                "visual",
                checks=len(metrics),
                fits=all(
                    m["overflow"] <= 0 and m["font"] >= 16 and m["scroll"]
                    for m in metrics
                ),
                submit=all(m["send"] for m in metrics),
                add=all(m["add"] for m in metrics),
            )
            page.set_viewport_size({"width": 393, "height": 659})
            page.click('.nav-btn:visible[data-tab="home"]')
            page.click('[data-act="open-composer"]:visible')
            page.fill("#main-composer-input", "保留未送出的草稿")
            page.mouse.click(2, 2)
            assert page.locator("#main-composer-input").is_visible()
            assert page.input_value("#main-composer-input") == "保留未送出的草稿"
            page.fill("#main-composer-input", "")
            home = add.count()
            assert home == 1 and add.first.is_visible()
            add.first.click()
            assert page.locator('[data-act="submit-add-muse"]').is_visible()
            page.click('[data-act="close-sheet"]:visible')
            page.click('.nav-btn:visible[data-tab="muse"]')
            opened = False
            if add.count():
                if page.viewport_size["width"] < 700:
                    page.locator(".asst-head-menu > summary").evaluate("e => { if (!e.parentElement.open) e.click(); }")
                add.first.click()
                opened = page.locator('[data-act="submit-add-muse"]').is_visible()
                page.reload()
            page.click('.nav-btn:visible[data-tab="muse"]')
            record("add", "journey", home=home, manage=add.count(), opens=opened)
            page.click('.nav-btn:visible[data-tab="home"]')
            page.click('[data-act="open-composer"]:visible')
            page.fill("#main-composer-input", "比較兩份報價")
            page.click('[data-act="set-verb"][data-val="ask"]')
            assert page.input_value("#main-composer-input") == ""
            page.fill("#main-composer-input", "原幣是哪一種？")
            page.click("#composer-submit-btn")
            assert page.evaluate("window.fixtureCopy") == "原幣是哪一種？"
            assert not posted
            page.click('[data-act="set-verb"][data-val="dispatch"]')
            page.click('[data-act="close-composer"]')
            page.click('[data-act="go-tab"][data-tab="tasks"]:visible')
            page.click('[data-act="pause-all"]')
            page.wait_for_selector('[data-act="resume-all"]')
            page.click('.nav-btn:visible[data-tab="home"]')
            page.click('[data-act="open-composer"]:visible')
            assert page.locator("#composer-submit-btn").is_disabled()
            page.click('[data-act="close-composer"]')
            page.click('[data-act="resume-all"]')
            page.click('[data-act="open-composer"]:visible')
            page.wait_for_selector("#composer-submit-btn:enabled")
            call("sleep")
            page.locator('[data-act="refresh"]').first.evaluate("e=>e.click()")
            page.wait_for_selector("#composer-submit-btn:disabled")
            assert page.input_value("#main-composer-input") == "比較兩份報價"
            assert not posted
            call("wake")
            page.locator('[data-act="refresh"]').first.evaluate("e=>e.click()")
            page.wait_for_selector('[data-act="reconfirm-target"]')
            assert page.is_disabled("#composer-submit-btn")
            page.click('[data-act="reconfirm-target"]')
            page.wait_for_selector("#composer-submit-btn:enabled")
            page.click("#composer-preview-details summary")
            page.fill("#composer-once", "保留原幣")
            with page.expect_response("**/api/desk"):
                page.click('[data-act="preview-desk"]')
            page.wait_for_timeout(180)
            with page.expect_response("**/api/tasks"):
                page.click("#composer-submit-btn")
            page.wait_for_timeout(180)
            body, status = posted[0]
            repeat = call("/operator/api/tasks", "POST", body)
            state = call("measure")
            record(
                "post",
                "api",
                created=status == 201,
                replay=json.loads(repeat["data"]).get("deduplicated", False),
            )
            record("retry", "state", count=state["count"])
            record("preview", "state", pinned=state["pinned"])
            if state["count"]:
                call("ask")
                page.reload()
                page.wait_for_selector("main")
                if page.viewport_size["width"] < 700 and page.locator(".focus-more > summary").count():
                    page.locator(".focus-more > summary").evaluate("e => { if (!e.parentElement.open) e.click(); }")
                text = page.locator("main").inner_text()
                record(
                    "question",
                    "journey",
                    context=all(
                        x in text
                        for x in ["原始週期不同", "換成相同月數", "比較表會晚交"]
                    ),
                    visible=page.locator(".decision-spotlight").evaluate_all(
                        "es=>es.some(e=>e.getBoundingClientRect().top<innerHeight-140)"
                    ),
                )
                page.locator(".decision-spotlight details summary").last.click()
                page.click('[data-when="delivery"]')
                page.wait_for_selector('[data-later="0"]')
                assert "新交件時" in page.locator("main").inner_text()
                assert (
                    json.loads(call("/operator/api/tasks")["data"])["tasks"][0][
                        "status"
                    ]
                    == "waiting_input"
                )
                page.click('[data-later="0"]')
                desk = browser.new_page(viewport={"width": 1280, "height": 850})
                desk.on("pageerror", lambda e: errors.append(str(e)))
                desk.on(
                    "console",
                    lambda msg: (
                        errors.append(msg.text) if msg.type == "error" else None
                    ),
                )
                desk.route("**/*", route)
                desk.set_default_timeout(6500)
                desk.goto("https://fixture.invalid/operator/orchestrator")
                desk.fill(".reply-input", "保留桌面草稿")
                page.locator('[data-act="pick-q-opt"]').first.click()
                assert page.input_value(".reply-input") == "按月"
                with page.expect_response("**/answer"):
                    page.click('[data-act="answer-q"]')
                page.wait_for_selector(".decision-spotlight", state="detached")
                desk.locator('[data-act="refresh"]').first.click()
                desk.wait_for_selector(".stale-reply")
                assert "按月" in desk.locator(".stale-reply").inner_text()
                assert "保留桌面草稿" in desk.locator(".stale-reply").inner_text()
                assert not desk.locator('[data-act="answer-q"]').count()
                assert sum(path.endswith("/answer") for path, _ in writes) == 1
                page.click('[data-act="open-composer"]:visible')
                desk.click('[data-act="open-composer"]:visible')
                page.fill("#main-composer-input", "手機草稿")
                for tab in (page, desk):
                    tab.locator("#composer-preview-details summary").first.click()
                    tab.click("#draft-shelf summary")
                page.click('[data-act="save-draft"]')
                page.wait_for_selector("#draft-list button")
                desk.fill("#main-composer-input", "桌面獨立草稿")
                desk.click('[data-act="save-draft"]')
                desk.wait_for_selector('#draft-list .reading:has-text("手機草稿")')
                assert desk.input_value("#main-composer-input") == "桌面獨立草稿"
                page.click('[data-act="list-drafts"]')
                page.wait_for_selector('#draft-list .reading:has-text("桌面獨立草稿")')
                assert page.input_value("#main-composer-input") == "手機草稿"
                page.fill("#main-composer-input", "")
                page.locator("#draft-list .decision-facts").filter(
                    has_text="桌面獨立草稿"
                ).locator('[data-act="load-draft"]').click()
                expect(page.locator("#main-composer-input")).to_have_value(
                    "桌面獨立草稿"
                )
                assert len(posted) == 1
                page.click('[data-act="close-composer"]')
                desk.close()
                call("done")
                page.reload()
                page.locator('[data-act="open-artifact"]').first.click()
                page.wait_for_selector(".rev-input")
                page.wait_for_timeout(350)
                page.locator(".seg-chk").first.check()
                page.fill(".rev-input", "全部按月，保留原幣")
                with page.expect_response("**/revise"):
                    page.click('[data-act="submit-revise"]')
                assert "僅修改 v1 第 1 段" in next(
                    body["feedback"]
                    for path, body in writes
                    if path.endswith("/revise")
                )
                page.wait_for_selector('[data-act="submit-revise"]:disabled')
                call("done")
                page.reload()
                if page.viewport_size["width"] < 700:
                    page.click('.nav-btn:visible[data-tab="muse"]')
                    page.locator(".asst-head-menu > summary").evaluate("e => { if (!e.parentElement.open) e.click(); }")
                    page.locator('.asst-head-menu [data-act="toggle-search"]').click()
                else:
                    page.click('[data-act="toggle-search"]')
                page.fill("#global-search-input", "找今天的報價")
                assert (
                    page.locator('.search-panel [data-act="open-artifact"]').count()
                    == 2
                )
                page.fill("#global-search-input", "找上週的報價")
                assert (
                    page.locator('.search-panel [data-act="open-artifact"]').count()
                    == 0
                )
                page.click('.search-panel [data-val="上週"]')
                assert (
                    page.locator('.search-panel [data-act="open-artifact"]').count()
                    == 2
                )
                page.fill("#global-search-input", "報價")
                assert (
                    page.locator('.search-panel [data-act="open-artifact"]').count()
                    == 2
                )
                page.locator('.search-panel [data-act="open-artifact"]').first.click()
                page.wait_for_selector(".seg-chk")
                page.wait_for_timeout(350)
                page.click('[data-act="artifact-sub"][data-val="diff"]')
                assert "72000" in page.locator(".diff-del").inner_text()
                assert "6000" in page.locator(".diff-add").inner_text()
                page.click('[data-act="diff-mode"][data-val="side"]')
                assert page.locator(".diff-pair").count() == 2
                page.click('[data-act="diff-mode"][data-val="summary"]')
                assert page.locator(".diff-item").count() == 1
                page.click('[data-act="artifact-sub"][data-val="read"]')
                page.fill("#find-paragraph", "稅額")
                page.click('[data-act="find-next"]')
                assert page.locator(".located").get_attribute("data-pos") == "1"
                page.locator('[data-act="mark-read-pos"]').last.click()
                page.wait_for_selector('.saved-position[data-pos="1"]')
                page.click('[data-act="pin-artifact"]')
                page.wait_for_selector('[data-act="pin-artifact"][data-next="0"]')
                tomorrow = browser.new_page(viewport={"width": 1280, "height": 850})
                tomorrow.on("pageerror", lambda e: errors.append(str(e)))
                tomorrow.on(
                    "console",
                    lambda m: errors.append(m.text) if m.type == "error" else None,
                )
                tomorrow.set_default_timeout(6500)
                tomorrow.route("**/*", route)
                next_day_ms = page.evaluate("Date.now()+86400000")
                tomorrow.clock.set_fixed_time(next_day_ms / 1000)
                tomorrow.goto("https://fixture.invalid/operator/orchestrator")
                assert tomorrow.evaluate("Date.now()") == next_day_ms
                badge = (
                    tomorrow.locator(".flat-row")
                    .filter(has_text="已釘選")
                    .filter(has_text="v2 · 第 2 段")
                )
                badge.locator('[data-act="open-artifact"]').click()
                tomorrow.wait_for_selector('.saved-position[data-pos="1"]')
                tomorrow.keyboard.press("Control+k")
                tomorrow.fill("#global-search-input", "昨天報價")
                expect(
                    tomorrow.locator('.search-panel [data-act="open-artifact"]')
                ).to_have_count(2)
                tomorrow.locator(
                    '.search-panel [data-act="open-artifact"]'
                ).last.click()
                expect(tomorrow.locator(".open-version")).to_have_count(2)
                tomorrow.locator(".desktop-layout summary").click()
                tomorrow.click('[data-field="columns"][data-val="wide"]')
                assert tomorrow.locator("html").get_attribute("data-columns") == "wide"
                tomorrow.locator(
                    '.open-version [data-act="close-version"]'
                ).last.click()
                expect(tomorrow.locator(".open-version")).to_have_count(1)
                tomorrow.close()
                assert page.locator(".seg-chk:checked").count() == 0
                page.locator(".seg-chk").first.check()
                with page.expect_response("**/library"):
                    page.click('[data-act="adopt-lines"]')
                view = json.loads(call("/operator/api/tasks")["data"])
                assert [
                    v["adopted"]
                    for v in view["library"]["versions"].values()
                    if v["adopted"]
                ] == [[0]]
                assert len(view["tasks"]) == 1
                assert len(view["tasks"][0]["attempts"]) == 2
                assert view["tasks"][0]["answeredQuestions"][0]["answer"] == "按月"
                page.click('[data-act="artifact-sub"][data-val="share"]')
                page.click('[data-act="start-review-from-artifact"]')
                assert page.locator('[data-act="submit-room"]').is_disabled()
                assert not page.locator("#room-preview").count()
                page.click('[data-act="close-sheet"]')
                page.click('.nav-btn:visible[data-tab="home"]')
                page.click('[data-act="open-composer"]:visible')
                page.fill("#main-composer-input", "完全獨立的私人草稿")
                page.click('[data-act="close-composer"]')
                if page.viewport_size["width"] < 700:
                    page.click('.nav-btn:visible[data-tab="muse"]')
                    page.locator(".asst-head-menu > summary").evaluate("e => { if (!e.parentElement.open) e.click(); }")
                    page.locator('.asst-head-menu [data-act="toggle-search"]').click()
                else:
                    page.click('[data-act="toggle-search"]')
                page.fill("#global-search-input", "報價")
                page.locator('.search-panel [data-act="artifact-copy"]').first.click()
                assert page.input_value("#main-composer-input") == ""
                assert "不帶入內容" in page.locator(".drawer-panel").inner_text()
                page.click('[data-act="clear-context-banner"]')
                assert page.input_value("#main-composer-input") == "完全獨立的私人草稿"
                page.click('[data-act="close-composer"]')
                assert len(posted) == 1
                call("public-result")
                page.reload()
                page.locator('.today-resume-card[data-act="open-artifact"]').filter(has_text="私人標題").or_(
                    page.locator(".flat-row").filter(has_text="私人標題").locator('[data-act="open-artifact"]')
                ).first.click()
                page.wait_for_selector(".seg-chk")
                page.wait_for_timeout(300)
                page.locator(".seg-chk").first.check()
                page.click('[data-act="artifact-sub"][data-val="share"]')
                page.click('[data-act="start-review-from-artifact"]')
                preview = page.locator("#room-preview").inner_text()
                assert "可分享的段落" in preview
                assert all(
                    x not in preview for x in ("不分享這段", "原始委託", "私人標題")
                )
                page.check("#rm-confirm")
                page.fill("#rm-topic", "請重新核對")
                assert not page.is_checked("#rm-confirm")
                assert "請重新核對" in page.locator("#room-preview").inner_text()
                page.click('[data-act="close-sheet"]')
                page.click('.nav-btn:visible[data-tab="home"]')
                check_workspace(page, call, writes)
                page.click('.nav-btn:visible[data-tab="muse"]')
                if page.viewport_size["width"] < 700:
                    page.locator(".main-muse .asst-more > summary").evaluate("e => { if (!e.parentElement.open) e.click(); }")
                page.locator("summary").filter(has_text="原生資料 ·").first.click()
                page.once("dialog", lambda d: d.accept())
                page.click('[data-act="profile-sync"][data-enabled="0"]')
                page.wait_for_selector('[data-act="profile-sync"][data-enabled="1"]', state="attached")
                if page.viewport_size["width"] < 700:
                    page.locator(".main-muse .asst-more > summary").evaluate("e => { if (!e.parentElement.open) e.click(); }")
                assert "已停止同步此連線" in page.inner_text("main")
                assert page.locator(".main-muse .profile-state").text_content() == "已停止同步"
                print("profile 已停止同步")
                assert "報價助理" in page.inner_text("main")
                assert not page.locator("main img").count()
                page.click('.nav-btn:visible[data-tab="home"]')
                page.click('[data-act="open-composer"]:visible')
                page.fill("#main-composer-input", "僅交給小禾的私人草稿")
                call("rebind")
                page.locator('[data-act="refresh"]').first.evaluate("e=>e.click()")
                page.locator('.mobile-agent:visible, .agent-chip:visible, .today-avatar-btn:visible[aria-label*="另一位"]').filter(has_text="另一位").or_(page.locator('.today-avatar-btn:visible[aria-label*="另一位"]')).first.wait_for()
                for _ in range(2):
                    previous = page.locator("#main-composer-input").element_handle()
                    page.evaluate(
                        """document.querySelector('[data-act="refresh"]').click()"""
                    )
                    previous.wait_for_element_state("hidden")
                    assert page.input_value("#main-composer-input") == ""
                    assert page.locator("#composer-submit-btn").is_disabled()
                    # The re-bound fixture shows only the app mark and bundled fallback illustration.
                    images = page.locator("main img:not(.avatar-illust)")
                    assert images.count() == 1 and images.evaluate("""img =>
                        img.matches('.today-brand > img.brand-logo') &&
                        img.src === document.querySelector('link[rel="icon"]').href &&
                        img.src.startsWith('data:image/svg+xml;base64,') && img.alt === ''
                    """)
                    # Task rows repeat the same illustration. Check every copy, including the header.
                    assert page.locator(".today-avatar-btn img.avatar-illust").count() == 1
                    bundled = (Path(__file__).parent / "assets" / "avatar-omi.jpg").read_bytes()
                    expected = "data:image/jpeg;base64," + base64.b64encode(bundled).decode()
                    assert page.locator("main img.avatar-illust").evaluate_all(
                        "(images, src) => images.every(img => img.src === src && img.alt.includes('另一位'))", expected
                    )
                    assert (
                        "僅交給小禾的私人草稿"
                        in page.locator(
                            ".drawer-panel details.inline-details"
                        ).first.text_content()
                    )
                assert len(posted) == 1
            record("runtime", "journey", errors=len(errors))
            return out
        finally:
            if errors:
                print(errors, file=sys.stderr)
            browser.close()
            proc.stdin.close()
            proc.wait(timeout=8)


if __name__ == "__main__":
    data = measure()
    for key, item in data.items():
        print(key, item["observed"])
    assert data["tabs"]["observed"]["tabs"] == ["今天", "任務", "成果", "助理"]
    assert data["add"]["observed"] == {"home": 1, "manage": 1, "opens": True}
    assert data["layout"]["observed"] == {
        "checks": 16,
        "fits": True,
        "submit": True,
        "add": True,
    }
    assert data["retry"]["observed"]["count"] == 1
    assert data["preview"]["observed"]["pinned"] == "保留原幣"
    for key in ("recognize", "post", "question"):
        assert all(data[key]["observed"].values())
    assert data["runtime"]["observed"]["errors"] == 0
