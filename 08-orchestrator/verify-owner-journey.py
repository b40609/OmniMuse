"""Isolated owner UI measurements. Intercept every WebKit request and call the in-process handler."""

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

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
    store.confirmIdentity(bindingId,'fixture','test-owner',{name:'小禾',avatar:body.avatar,description:'整理報價'});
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
  else if(method!=='GET' && !['/operator/api/library','/operator/api/pause','/operator/api/resume'].includes(url) && !(url==='/operator/api/desk' && body.action==='preview')) refuse();
  const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{url,method,headers:{}});
  const res={writeHead(status,headers){this.status=status;this.headers=headers},end(data){this.data=data}};
  await h(req,res);
  console.log(JSON.stringify(res));
}
"""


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
            result = call(path, req.method, body)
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
            page.click('[data-act="finish-onboarding"]')
            page.wait_for_selector("#main-composer-input")
            out = {}

            def record(key, kind, **values):
                out[key] = {"kind": kind, "observed": values}

            add = page.locator('[data-sheet="add-muse"]')
            record(
                "tabs",
                "journey",
                tabs=page.locator(".nav-item > span:first-of-type").all_text_contents(),
            )
            record(
                "recognize",
                "visual",
                name="小禾" in page.locator("main").inner_text(),
                portrait=page.locator('main img[alt*="小禾"]').evaluate_all(
                    "els=>els.some(e=>e.naturalWidth>0)"
                ),
            )
            metrics = []
            for width in (320, 393, 728, 1280):
                page.set_viewport_size({"width": width, "height": 659})
                for theme in ("dark", "light"):
                    if page.locator("html").get_attribute("data-theme") != theme:
                        page.click('[data-act="toggle-theme"]')
                    page.wait_for_timeout(100)
                    metrics.append(
                        page.evaluate("""() => {
                      const s=document.querySelector('#composer-submit-btn'), b=s.getBoundingClientRect();
                      const a=document.querySelector('[data-sheet="add-muse"]');
                      const fields=[...document.querySelectorAll('input,textarea')].filter(e=>e.offsetWidth);
                      const hit=e=>{if(!e)return false;const r=e.getBoundingClientRect();
                        return r.top>=0 && r.bottom<=innerHeight && e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
                      const scroll=document.scrollingElement;
                      scroll.scrollTop=100;
                      const movable=scroll.scrollHeight<=innerHeight || scroll.scrollTop>0;
                      scroll.scrollTop=0;
                      return {width:innerWidth,theme:document.documentElement.dataset.theme,y:Math.round(b.top),
                        send:hit(s),add:hit(a),overflow:scroll.scrollWidth-innerWidth,scroll:movable,
                        font:Math.min(...fields.map(e=>parseFloat(getComputedStyle(e).fontSize)))}
                    }""")
                    )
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
            home = add.count()
            opened = False
            if home:
                add.first.click()
                opened = page.locator('[data-act="submit-add-muse"]').is_visible()
                page.reload()
            page.click('.nav-item[data-tab="muse"]')
            record("add", "journey", home=home, manage=add.count(), opens=opened)
            page.click('.nav-item[data-tab="home"]')
            page.fill("#main-composer-input", "比較兩份報價")
            page.click('[data-act="set-verb"][data-val="ask"]')
            assert page.input_value("#main-composer-input") == ""
            page.fill("#main-composer-input", "原幣是哪一種？")
            page.click("#composer-submit-btn")
            assert page.evaluate("window.fixtureCopy") == "原幣是哪一種？"
            assert not posted
            page.click('[data-act="set-verb"][data-val="dispatch"]')
            page.click('.nav-item[data-tab="tasks"]')
            page.click('[data-act="pause-all"]')
            page.wait_for_selector('[data-act="resume-all"]')
            page.click('.nav-item[data-tab="home"]')
            assert page.locator("#composer-submit-btn").is_disabled()
            page.click('[data-act="resume-all"]')
            page.wait_for_selector("#composer-submit-btn:enabled")
            call("sleep")
            page.locator('[data-act="refresh"]').first.evaluate("e=>e.click()")
            page.wait_for_selector("#composer-submit-btn:disabled")
            assert page.input_value("#main-composer-input") == "比較兩份報價"
            assert not posted
            call("wake")
            page.locator('[data-act="refresh"]').first.evaluate("e=>e.click()")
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
                page.locator('[data-act="pick-q-opt"]').first.click()
                assert page.input_value(".reply-input") == "按月"
                with page.expect_response("**/answer"):
                    page.click('[data-act="answer-q"]')
                page.wait_for_selector(".decision-spotlight", state="detached")
                call("done")
                page.reload()
                page.locator('[data-act="open-artifact"]').first.click()
                page.wait_for_selector(".rev-input")
                page.wait_for_timeout(350)
                page.fill(".rev-input", "全部按月，保留原幣")
                with page.expect_response("**/revise"):
                    page.click('[data-act="submit-revise"]')
                page.wait_for_timeout(250)
                call("done")
                page.reload()
                page.click('[data-act="toggle-search"]')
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
                page.click('[data-act="artifact-sub"][data-val="read"]')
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
                call("public-result")
                page.reload()
                page.locator('[data-act="open-artifact"]').first.click()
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
                page.click('.nav-item[data-tab="home"]')
                page.fill("#main-composer-input", "僅交給小禾的私人草稿")
                call("rebind")
                page.locator('[data-act="refresh"]').first.evaluate("e=>e.click()")
                page.get_by_role("heading", name="另一位").wait_for()
                for _ in range(2):
                    previous = page.locator("#main-composer-input").element_handle()
                    page.evaluate(
                        """document.querySelector('[data-act="refresh"]').click()"""
                    )
                    previous.wait_for_element_state("hidden")
                    assert page.input_value("#main-composer-input") == ""
                    assert page.locator("#composer-submit-btn").is_disabled()
                    assert not page.locator("main img").count()
                    assert (
                        "僅交給小禾的私人草稿"
                        in page.locator(
                            "main details.inline-details"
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
    assert data["tabs"]["observed"]["tabs"] == ["首頁", "任務", "成果", "我的 Muse"]
    assert data["add"]["observed"] == {"home": 1, "manage": 1, "opens": True}
    assert data["layout"]["observed"] == {
        "checks": 8,
        "fits": True,
        "submit": True,
        "add": True,
    }
    assert data["retry"]["observed"]["count"] == 1
    assert data["preview"]["observed"]["pinned"] == "保留原幣"
    for key in ("recognize", "post", "question"):
        assert all(data[key]["observed"].values())
    assert data["runtime"]["observed"]["errors"] == 0
