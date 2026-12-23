#!/usr/bin/env python3
"""Mobile checks for the current studio and member portal.

Historical console coverage retained in legacy_main():
Real Playwright WebKit (iPhone 15) mobile verification for BOTH:
1. Owner console — four tabs, account setup, collaboration, advanced tasks, routines and permissions
2. Invited friend public portal (/app) — invite redemption + all 5 tabs (inbox, dispatch, tasks, notes, access)

Verifies:
- Horizontal overflow == 0 across every tab on both apps
- Vertical scroll works without lock
- All visible text inputs & textareas have computed font-size >= 16px
- All visible interactive buttons, selects & tabs have height >= 44px
- End-to-end cross-member flows:
  owner invite -> friend redeem -> friend notes & custom Muse -> mutual lending ->
  privacy-by-default redaction -> consented break-glass inspection & hash-chain audit
- 0 console errors and 0 page errors under strict SHA-256 CSP.
"""

import json
import os
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urljoin

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
HARNESS = r"""
import http from 'node:http';
import { createOrchestratorHandler } from './http.mjs';

const dataDir = process.env.OMNIMUSE_TEST_DIR;
let server;
let handler;
server = http.createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (path === '/fixture/question') {
    const ledger = handler.ledger;
    const task = ledger.listTasks().find(t => !t.team && t.title === '行動端整合實測任務');
    ledger.askQuestion(task.taskId, task.currentAttemptId, { requestId: 'which', question: '哪一週？' });
    res.end('ok');
    return;
  }
  if (path === '/fixture/revised') {
    const ledger = handler.ledger;
    const root = ledger.listTasks().find(t => t.team);
    ledger.recordAttemptUpdate(root.taskId, root.currentAttemptId, { status: 'done', summary: '甲比較便宜' });
    const revised = ledger.requestRevision(root.taskId, { feedback: '加上設定費', actorMemberId: 'owner' });
    ledger.recordAttemptUpdate(root.taskId, revised.attempt.attemptId, { status: 'done', summary: '甲第一年 6000 元' });
    res.end('ok');
    return;
  }
  const fn = (path === '/app' || path.startsWith('/api/member/v1/'))
    ? () => handler.member.handlePublicMemberRequest(req, res)
    : () => handler(req, res);
  Promise.resolve(fn()).then(handled => {
    if (!handled && !res.headersSent) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not-found');
    }
  }).catch(() => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});
server.listen(0, '127.0.0.1', () => {
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;
  handler = createOrchestratorHandler({
    dataDir,
    publicOrigin: origin,
    secureMemberCookie: false,
    memberAllowedOrigins: [origin],
    routineTickMs: 0,
  });
  handler.memberStore.verifyIsolation = () => true; // Synthetic isolated runtime.
  const legacy = handler.ledger.load();
  legacy.workers['muse-trial'].label = '非主力麻糬';
  handler.ledger.save(legacy);
  handler.ledger.registerWorker({ id: 'fixture-second', label: '松子', lendable: false });
  for (const workerId of ['muse-trial', 'omi', 'fixture-second']) {
    const { binding } = handler.nativeStore.createPairing({ workerId });
    handler.nativeStore.mutate(s => Object.assign(s.bindings[binding.bindingId], {
      status: 'ready', automatic: workerId !== 'omi', backgroundReplyVerified: true, lastSignalAt: new Date().toISOString(), teamEnabled: workerId === 'omi', teamConnected: workerId === 'omi',
    }));
  }
  console.log(JSON.stringify({ port, origin }));
});
process.on('SIGTERM', () => {
  handler?.stopTimers?.();
  server.close(() => process.exit(0));
});
"""


def check_viewport_metrics(page):
    return page.evaluate("""() => {
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      const inputs = [...document.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]), textarea, select')]
        .filter(el => el.offsetParent !== null);
      const minInputFont = inputs.length ? Math.min(...inputs.map(el => parseFloat(getComputedStyle(el).fontSize))) : 16;
      const buttons = [...document.querySelectorAll('button, a.btn, .seg-opt span')]
        .filter(el => el.offsetParent !== null);
      const minTouchHeight = buttons.length ? Math.min(...buttons.map(el => el.getBoundingClientRect().height)) : 44;
      return {
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        overflow,
        minInputFont,
        minTouchHeight,
        buttonCount: buttons.length,
      };
    }""")


def check_studio_mobile(page, stage):
    metrics = check_viewport_metrics(page)
    assert metrics["overflow"] <= 0, (stage, metrics)
    assert metrics["minInputFont"] >= 16, (stage, metrics)
    assert metrics["minTouchHeight"] >= 44, (stage, metrics)
    # A small checkbox is usable when its enclosing label is the tap target.
    small = page.evaluate("""() => {
      const controls = document.querySelectorAll('summary, select, textarea, input');
      return [...controls].filter(el => el.getClientRects().length).flatMap(el => {
        const target = el.matches('[type=checkbox],[type=radio]') ? el.closest('label') || el : el;
        const height = target.getBoundingClientRect().height;
        return height < 44 ? [[el.id || el.className || el.tagName, height]] : [];
      });
    }""")
    assert not small, (stage, small)


def legacy_main():
    shot_dir = os.environ.get("OMNIMUSE_SHOT_DIR", "")
    with tempfile.TemporaryDirectory(prefix="omnimuse-webkit-") as tmp:
        proc = subprocess.Popen(
            ["node", "--input-type=module", "-e", HARNESS],
            cwd=str(HERE),
            env={**os.environ, "OMNIMUSE_TEST_DIR": tmp},
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        try:
            ready_line = proc.stdout.readline().strip()
            if not ready_line:
                err = proc.stderr.read()
                raise RuntimeError(f"Harness failed to start: {err}")
            info = json.loads(ready_line)
            origin = info["origin"]
            owner_url = f"{origin}/operator/orchestrator"

            console_errors = []
            network_errors = []
            def observe(context):
                context.on('response', lambda r: network_errors.append((phase[0], r.status)) if r.status >= 400 else None)
                context.on('requestfailed', lambda r: network_errors.append((phase[0], r.failure)))
            page_errors = []
            phase = ["init"]

            with sync_playwright() as p:
                device = p.devices["iPhone 15"]
                browser = p.webkit.launch(headless=True)

                # --- Context 1: Owner Private Console (4 tabs) ---
                owner_ctx = browser.new_context(**device, color_scheme="dark")
                observe(owner_ctx)
                page = owner_ctx.new_page()
                page.on("console", lambda m: console_errors.append({"app": "owner", "phase": phase[0], "text": m.text}) if m.type == "error" else None)
                page.on("pageerror", lambda e: page_errors.append(f"owner:{e}"))

                phase[0] = "owner-inbox"
                resp = page.goto(owner_url, wait_until="networkidle")
                assert resp and resp.status == 200
                page.wait_for_selector("#kpi-native")
                m_inbox = check_viewport_metrics(page)
                assert m_inbox["overflow"] <= 0, m_inbox
                assert m_inbox["minTouchHeight"] >= 44.0, m_inbox
                page.wait_for_selector('#quick-submit:enabled')
                page.set_viewport_size({"width": min(360, device['viewport']['width']), "height": 760})
                assert check_viewport_metrics(page)["overflow"] <= 0
                assert '新增 Muse' in page.inner_text('#home-add')
                assert '2 位助手可接單' in page.inner_text('#path-helpers')
                assert page.locator('#home-add').bounding_box()['y'] < 400
                assert page.locator('.coast svg.art').is_visible()
                assert page.locator('#people .person').count() == 3
                assert page.locator('#people .avatar').count() == 3
                assert page.locator('#people').get_by_text('松子').is_visible()
                page.fill('#goal', '保留原本寫的內容')
                page.click('#people [data-person="fixture-second"]')
                assert '松子' in page.inner_text('#profile')
                assert check_viewport_metrics(page)['overflow'] <= 0
                page.click('#pick-person')
                assert '指定 松子' in page.inner_text('#mode-name')
                assert page.input_value('#goal') == ''
                page.fill('#goal', '只給松子')
                assert not page.request.get(origin + '/operator/api/tasks').json()['tasks']
                page.click('#use-team')
                page.click('#people [data-person="omi"]')
                page.click('#view-person')
                assert page.is_visible('#worker-omi')
                page.click('.mob-nav [data-tab="inbox"]')
                assert page.is_hidden('#profile')
                assert page.input_value('#goal') == '保留原本寫的內容'
                page.fill('#goal', '')
                page.click('#chat-example summary')
                assert '請另一位助手' in page.inner_text('#chat-example')
                page.click('#chat-example summary')
                def sleeping_fixture(route):
                    data = route.fetch().json()
                    binding = next(b for b in data["nativeBindings"] if b["workerId"] == "fixture-second")
                    binding["recentContact"] = False
                    data["teamHelperIds"].remove("fixture-second")
                    route.fulfill(json=data)
                page.route("**/operator/api/status", sleeping_fixture)
                page.click('#refresh-btn')
                page.wait_for_selector('#quiet-workers:has-text("松子")')
                assert '等待查收' in page.inner_text('#people [data-person="fixture-second"]')
                assert "1 位助手可接單" in page.inner_text('#path-helpers')
                assert check_viewport_metrics(page)["overflow"] <= 0
                page.unroute("**/operator/api/status", sleeping_fixture)
                def solo_fixture(route):
                    data = route.fetch().json()
                    data["teamHelperIds"] = []
                    for binding in data["nativeBindings"]:
                        binding["teamEnabled"] = binding["teamConnected"] = False
                        if binding["workerId"] != "omi":
                            binding["status"] = "revoked"
                    route.fulfill(json=data)
                page.route("**/operator/api/status", solo_fixture)
                page.click('#refresh-btn')
                page.wait_for_selector('#direct-omi')
                assert page.is_disabled('#quick-submit')
                assert '已連接' in page.inner_text('#primary-status')
                assert '0 位助手可接單' in page.inner_text('#path-helpers')
                assert page.locator('#people .person').count() == 1
                assert check_viewport_metrics(page)["overflow"] <= 0
                page.fill('#goal', '保留我正在寫的目標')
                page.click('#direct-omi')
                assert page.input_value('#goal') == ''
                assert page.is_enabled('#quick-submit')
                page.unroute("**/operator/api/status", solo_fixture)
                page.click('#refresh-btn')
                page.click('#use-team')
                assert page.input_value('#goal') == '保留我正在寫的目標'
                assert '主助理 智慧分工' in page.inner_text('#mode-name')
                page.fill('#goal', '')
                page.fill('#goal', '試派不可夾帶的原草稿')
                page.click('#home-add')
                page.fill('#new-name', '小禾')
                page.fill('#new-skill', '查價格')
                assert check_viewport_metrics(page)["minInputFont"] >= 16
                assert '取得連接指令' in page.inner_text('#create-muse')
                page.click('#create-muse')
                page.wait_for_selector('#pair-wizard:not(.hidden)')
                assert '新帳號的私人對話' in page.inner_text('#pair-help')
                assert 'Connect' in page.inner_text('#pair-help')
                assert page.is_hidden('#try-muse')
                page.wait_for_selector('#workers-list :text("小禾")')
                assert '查價格' in page.inner_text('#workers-list')
                assert check_viewport_metrics(page)["overflow"] <= 0
                def ready_fixture(route):
                    data = route.fetch().json()
                    new = next(b for b in data["nativeBindings"] if b["workerLabel"] == "小禾")
                    new.update(status="ready", paired=True, backgroundReplyVerified=True, recentContact=True)
                    data["teamHelperIds"].append(new["workerId"])
                    route.fulfill(json=data)
                page.route("**/operator/api/status", ready_fixture)
                page.click('#refresh-btn')
                page.wait_for_selector('#try-muse')
                assert '已連接' in page.inner_text('#pair-title')
                assert page.is_visible('#pair-team')
                assert check_viewport_metrics(page)["overflow"] <= 0
                page.click('#try-muse')
                assert '小禾' in page.inner_text('#mode-name')
                assert page.is_enabled('#quick-submit')
                assert '自我介紹' in page.input_value('#goal')
                assert '原草稿' not in page.input_value('#goal')
                assert not page.request.get(origin + "/operator/api/tasks").json()["tasks"]
                page.unroute("**/operator/api/status", ready_fixture)
                page.click('#refresh-btn')
                page.wait_for_selector('#quick-submit:disabled')
                page.click('#use-team')
                assert page.input_value('#goal') == '試派不可夾帶的原草稿'
                page.fill('#goal', '')
                page.click('.mob-nav [data-tab="workers"]')
                worker = page.locator('#workers-list article').filter(has_text='小禾')
                worker.locator('details summary').first.click()
                worker.locator('.skill-form input').fill('比較年費')
                assert check_viewport_metrics(page)["overflow"] <= 0
                assert check_viewport_metrics(page)["minInputFont"] >= 16
                worker.locator('.skill-form button').click()
                page.wait_for_selector('#workers-list :text("比較年費")')
                page.click('#enable-team:has-text("顯示協作指令")')
                page.wait_for_selector('#enable-team:has-text("收起協作指令")')
                assert 'team.prepare' in page.input_value('#team-instruction')
                assert '操作問題只說明' in page.input_value('#team-instruction')
                assert check_viewport_metrics(page)["overflow"] <= 0
                page.click('#enable-team')
                assert page.is_hidden('#setup-text')
                page.click('#start-team')
                page.click('#mode-name')
                assert '小禾' not in page.inner_text('#choices')
                assert page.locator('#choices button[value="to:muse-trial"]').count() == 1
                page.click('#choices button[value="project"]')
                page.click('#sample')
                page.click('#source-option summary')
                page.fill('#reference', '甲每月 500 元')
                page.check('#goal-private')
                assert page.is_disabled('#quick-submit') and page.is_hidden('#copy-goal')
                page.uncheck('#goal-private')
                assert check_viewport_metrics(page)["overflow"] <= 0
                page.click('#quick-submit')
                page.wait_for_selector('#tasks .step-track')
                assert '等待 主助理' in page.inner_text('#tasks .step-track')
                assert '還沒接單' in page.inner_text('#tasks .queue-note')
                def compare_fixture(route):
                    data = route.fetch().json()
                    team = data["tasks"][0]["team"]
                    assert team["reference"] == "甲每月 500 元"
                    team["steps"] = [
                        {"workerId": "muse-trial", "taskId": "example-a", "criterion": "月費", "reason": "專長符合「比較費用」"},
                        {"workerId": "muse-trial", "taskId": "example-b", "criterion": "限制"},
                    ]
                    team["requirements"] = [{"text": "週五下午三點", "met": None}]
                    team["comparison"] = {"question": "月費", "status": "conflict",
                                          "values": ["500", "520"], "distinctWorkers": False}
                    route.fulfill(json=data)
                page.route("**/operator/api/tasks", compare_fixture)
                page.click("#refresh-btn")
                page.wait_for_selector('#tasks .step-track :text("核對結果不一致")')
                comparison = page.inner_text('#tasks .step-track')
                assert '500 ／ 520' in comparison and '同一位 Muse' in comparison
                assert '專長符合「比較費用」' in comparison and '待核對 · 週五下午三點' in comparison
                assert check_viewport_metrics(page)["overflow"] <= 0
                page.unroute("**/operator/api/tasks", compare_fixture)
                assert page.request.post(origin + "/fixture/revised").ok
                page.click("#refresh-btn")
                page.click('#tasks summary:has-text("下次也這樣做")')
                lesson = page.get_by_label("下次沿用的做法")
                assert lesson.input_value() == "加上設定費"
                lesson.fill("先列出一次性費用")
                assert check_viewport_metrics(page)["overflow"] <= 0
                page.click('#tasks button:has-text("讓 主助理 記住")')
                page.click('#tasks summary:has-text("主助理 已記住")')
                assert '先列出一次性費用' in page.inner_text('#tasks')
                assert check_viewport_metrics(page)["overflow"] <= 0
                page.click('#tasks button:has-text("撤回並回到")')
                page.click('#tasks summary:has-text("查看修正紀錄")')
                assert '已撤回' in page.inner_text('#tasks')
                page.set_viewport_size({"width": 1280, "height": 900})
                assert check_viewport_metrics(page)["overflow"] <= 0
                page.click('#tasks summary:has-text("查看修正紀錄")')
                page.set_viewport_size(device['viewport'])

                # Dispatch
                phase[0] = "owner-dispatch"
                page.click('.mob-nav [data-tab="workers"]')
                page.click('#more-tools')
                page.click('#open-dispatch')
                page.wait_for_selector('#panel-dispatch:not([hidden])')
                m_dispatch = check_viewport_metrics(page)
                assert m_dispatch["overflow"] <= 0, m_dispatch
                assert m_dispatch["minInputFont"] >= 16.0, m_dispatch
                assert m_dispatch["minTouchHeight"] >= 44.0, m_dispatch
                scrolled_y = page.evaluate("() => { window.scrollTo(0, 320); const y = window.scrollY; window.scrollTo(0, 0); return y; }")
                assert scrolled_y > 0, f"Vertical scroll locked: {scrolled_y}"
                page.fill('input[name="title"]', "行動端整合實測任務")
                page.fill('textarea[name="prompt"]', "背景整理本週摘要")
                page.click("#preview-btn")
                page.wait_for_selector("#route-preview:not(.hidden)")
                page.click("#submit-btn")

                # Tasks
                phase[0] = "owner-tasks"
                page.wait_for_selector('#panel-tasks:not([hidden]) #tasks .row-item')
                m_tasks = check_viewport_metrics(page)
                assert m_tasks["overflow"] <= 0, m_tasks
                assert m_tasks["minTouchHeight"] >= 44.0, m_tasks
                # Narrow 320px & desktop 1280px check on tasks + disclosure persistence across refresh
                page.locator('#tasks details.task-disclosure.tech summary').first.click()
                assert page.locator('#tasks details.task-disclosure.tech').first.evaluate('el => el.open')
                page.click('#refresh-btn')
                page.wait_for_timeout(120)
                assert page.locator('#tasks details.task-disclosure.tech').first.evaluate('el => el.open')
                page.click('#panel-tasks [data-filter="done"]')
                assert page.locator('#panel-tasks [data-filter="done"]').get_attribute('aria-pressed') == 'true'
                page.click('#panel-tasks [data-filter="all"]')
                page.set_viewport_size({"width": 320, "height": 760})
                assert check_viewport_metrics(page)["overflow"] <= 0
                page.set_viewport_size({"width": 1280, "height": 900})
                assert check_viewport_metrics(page)["overflow"] <= 0
                page.set_viewport_size(device['viewport'])
                assert page.request.post(origin + "/fixture/question").ok
                page.click('#refresh-btn')
                page.wait_for_selector('#panel-tasks [data-filter="waiting"].has-waiting')
                page.click('#panel-tasks [data-filter="waiting"]')
                assert page.locator('#tasks .question-cta').count() >= 1
                page.click('#panel-tasks [data-filter="all"]')
                page.click('#tasks button:has-text("哪一週")')
                assert page.locator('#attention-list input').evaluate('(el) => el === document.activeElement')
                assert '1 件事' in page.inner_text('#attention-jump')
                page.fill('#attention-list input', '下週一')
                draft = page.query_selector('#attention-list input')
                with page.expect_response("**/operator/api/status"):
                    page.click('#refresh-btn')
                draft.wait_for_element_state("hidden")
                assert page.input_value('#attention-list input') == '下週一'
                page.set_viewport_size({"width": 1280, "height": 900})
                assert check_viewport_metrics(page)["overflow"] <= 0
                assert page.locator('#quick-form').bounding_box()['x'] < page.locator('#attention-list').bounding_box()['x']
                page.set_viewport_size(device['viewport'])
                page.click('#attention-jump')
                page.click('#attention-list button:has-text("送出回覆")')
                page.wait_for_selector('#attention-jump', state='hidden')

                # Routines
                phase[0] = "owner-routines"
                page.click('.mob-nav [data-tab="workers"]')
                page.click('#more-tools')
                page.click('#open-routines')
                page.wait_for_selector('#panel-routines:not([hidden])')
                m_routines = check_viewport_metrics(page)
                assert m_routines["overflow"] <= 0, m_routines
                assert m_routines["minInputFont"] >= 16.0, m_routines
                assert m_routines["minTouchHeight"] >= 44.0, m_routines

                # Members: create one-time invite link
                phase[0] = "owner-members"
                page.click('.mob-nav [data-tab="workers"]')
                page.click('#more-tools')
                page.click('#open-members')
                page.wait_for_selector('#panel-members:not([hidden])')
                m_members = check_viewport_metrics(page)
                assert m_members["overflow"] <= 0, m_members
                assert m_members["minInputFont"] >= 16.0, m_members
                assert m_members["minTouchHeight"] >= 44.0, m_members
                page.fill('#invite-form input[name="label"]', "小明")
                page.click('#invite-submit-btn')
                page.wait_for_selector('#latest-invite-box:not(.hidden)')
                invite_url = page.input_value('#latest-invite-url')
                assert "/app?invite=om_inv_" in invite_url, invite_url
                page.click('#copy-invite-btn')

                # Workers
                phase[0] = "owner-workers"
                page.click('.mob-nav [data-tab="workers"]')
                page.wait_for_selector('#panel-workers:not([hidden]) #workers-list .row-item')
                m_workers = check_viewport_metrics(page)
                assert m_workers["overflow"] <= 0, m_workers
                assert m_workers["minInputFont"] >= 16, m_workers
                assert m_workers["minTouchHeight"] >= 44.0, m_workers
                # Verify disclosure & draft preservation + inline confirm + 320px/1280px layout
                w_target = page.locator('#workers-list article').filter(has_text='小禾')
                if not w_target.locator('details.worker-settings').evaluate('el => el.open'):
                    w_target.locator('details.worker-settings summary').click()
                w_target.locator('.skill-form input').fill('草稿測試保留')
                page.click('#refresh-btn')
                page.wait_for_timeout(120)
                assert w_target.locator('details.worker-settings').evaluate('el => el.open')
                assert w_target.locator('.skill-form input').input_value() == '草稿測試保留'
                page.click('#disable-team')
                assert page.is_visible('#disable-team-confirm')
                page.click('#cancel-disable-team')
                assert page.is_hidden('#disable-team-confirm')
                page.set_viewport_size({"width": 320, "height": 760})
                assert check_viewport_metrics(page)["overflow"] <= 0
                page.set_viewport_size({"width": 1280, "height": 900})
                assert check_viewport_metrics(page)["overflow"] <= 0
                assert page.locator('#workers-list').bounding_box()['x'] < page.locator('#team-setup').bounding_box()['x']
                page.set_viewport_size(device['viewport'])

                # --- Context 2: Friend Public Portal (/app, 5 tabs) ---
                friend_ctx = browser.new_context(**device, color_scheme="dark")
                observe(friend_ctx)
                fpage = friend_ctx.new_page()
                fpage.on("console", lambda m: console_errors.append({"app": "friend", "phase": phase[0], "text": m.text}) if m.type == "error" else None)
                fpage.on("pageerror", lambda e: page_errors.append(f"friend:{e}"))

                phase[0] = "friend-auth"
                fresp = fpage.goto(invite_url, wait_until="networkidle")
                assert fresp and fresp.status == 200
                fpage.wait_for_selector('#redeem-form input[name="code"]')
                assert fpage.input_value('#redeem-form input[name="code"]').startswith("om_inv_")
                m_f_auth = check_viewport_metrics(fpage)
                assert m_f_auth["overflow"] <= 0, m_f_auth
                assert m_f_auth["minInputFont"] >= 16.0, m_f_auth
                assert m_f_auth["minTouchHeight"] >= 44.0, m_f_auth
                assert fpage.is_hidden('#welcome')

                fpage.fill('#redeem-form input[name="displayName"]', "小明")
                fpage.click('#redeem-btn')
                fpage.wait_for_selector('#app-shell:not(.hidden)')

                phase[0] = "friend-inbox"
                m_f_inbox = check_viewport_metrics(fpage)
                assert m_f_inbox["overflow"] <= 0, m_f_inbox
                assert m_f_inbox["minTouchHeight"] >= 44.0, m_f_inbox
                assert fpage.is_visible('#welcome .coast svg.art')
                fpage.set_viewport_size({"width": 960, "height": 800})
                assert check_viewport_metrics(fpage)['overflow'] <= 0
                assert fpage.locator('#desk-tabs').bounding_box()['x'] >= fpage.locator('.brand').bounding_box()['width']
                fpage.set_viewport_size(device['viewport'])
                fpage.click('#welcome-choices button:has-text("連接自己的 Muse")')
                assert fpage.is_visible('#worker-create-form')
                assert not fpage.is_checked('#worker-create-form input[name="lendable"]')
                fpage.click('.mob-nav [data-tab="inbox"]')
                fpage.click('#welcome-choices button:has-text("申請借用")')
                assert fpage.is_visible('#borrow-form')
                assert fpage.input_value('#borrow-worker-track input:checked') == 'muse-trial'

                # Friend notes
                phase[0] = "friend-notes"
                fpage.click('.mob-nav [data-tab="notes"]')
                fpage.wait_for_selector('#panel-notes:not([hidden])')
                m_f_notes = check_viewport_metrics(fpage)
                assert m_f_notes["overflow"] <= 0, m_f_notes
                assert m_f_notes["minInputFont"] >= 16.0, m_f_notes
                fpage.fill('#note-form input[name="name"]', "my-trip.md")
                fpage.fill('#note-form textarea[name="content"]', "# 行程\n東京賞櫻筆記")
                fpage.click('#note-form button[type="submit"]')
                fpage.wait_for_selector('#notes-list .row-item')

                # Friend access tab: register own Muse & request pairing
                phase[0] = "friend-access"
                fpage.click('.mob-nav [data-tab="access"]')
                fpage.wait_for_selector('#panel-access:not([hidden])')
                m_f_access = check_viewport_metrics(fpage)
                assert m_f_access["overflow"] <= 0, m_f_access
                assert m_f_access["minInputFont"] >= 16.0, m_f_access
                fpage.fill('#worker-create-form input[name="slug"]', "muse1")
                fpage.fill('#worker-create-form input[name="label"]', "小明的 Muse")
                fpage.click('#worker-create-form button[type="submit"]')
                fpage.wait_for_selector('#own-workers-list .row-item')
                fpage.click('#own-workers-list button:has-text("取得連接指令")')
                fpage.wait_for_selector('#pair-help:has-text("Connect")')
                assert fpage.is_visible('#m-step-1.active')
                assert fpage.is_hidden('#pair-next')
                assert check_viewport_metrics(fpage)["overflow"] <= 0
                fpage.set_viewport_size({"width": 320, "height": 760})
                assert check_viewport_metrics(fpage)["overflow"] <= 0
                fpage.set_viewport_size({"width": 1280, "height": 900})
                assert check_viewport_metrics(fpage)["overflow"] <= 0
                assert fpage.locator('#own-workers-list').bounding_box()['x'] < fpage.locator('#audit-list').bounding_box()['x']
                fpage.set_viewport_size(device['viewport'])
                def member_ready(route):
                    data = route.fetch().json()
                    worker = next(w for w in data["accessibleWorkers"] if w["ownership"] == "own")
                    worker.update(ready=True, nativeBindingStatus="ready")
                    route.fulfill(json=data)
                fpage.route("**/api/member/v1/me", member_ready)
                fpage.click('#refresh-btn')
                fpage.wait_for_selector('#pair-next')
                assert fpage.is_visible('#m-step-3.done')
                assert fpage.input_value('#pair-textarea') == ''
                fpage.click('#pair-next')
                assert fpage.input_value('#dispatch-target-track input:checked') != 'auto'
                assert not fpage.request.get(origin + '/api/member/v1/tasks').json()['tasks']
                fpage.unroute("**/api/member/v1/me", member_ready)
                fpage.click('#refresh-btn')
                fpage.wait_for_selector('#dispatch-btn:disabled')
                fpage.click('#refresh-btn')
                fpage.wait_for_load_state('networkidle')
                assert not fpage.locator('#dispatch-target-track input:checked').count()
                assert fpage.is_disabled('#dispatch-target-track input[value="auto"]')
                fpage.click('.mob-nav [data-tab="dispatch"]')
                assert fpage.is_disabled('#dispatch-btn')

                # Owner proposes lending muse-trial to 小明
                phase[0] = "owner-lend"
                page.click('.mob-nav [data-tab="workers"]')
                page.click('#more-tools')
                page.click('#open-members')
                page.click('#refresh-btn')
                page.wait_for_selector('#owner-lend-form:not(.hidden)')
                page.click('#owner-lend-form button[type="submit"]')
                page.wait_for_selector('#owner-grants-list .row-item')

                # Friend approves mutual grant in Inbox & submits a task
                phase[0] = "friend-approve-and-dispatch"
                fpage.click('.mob-nav [data-tab="inbox"]')
                fpage.click('#refresh-btn')
                fpage.wait_for_selector('#inbox-list button:has-text("同意雙向授權")')
                fpage.click('#inbox-list button:has-text("同意雙向授權")')
                fpage.click('#welcome-choices button:has-text("借用中")')
                fpage.wait_for_selector('#panel-dispatch:not([hidden])')
                assert fpage.input_value('#dispatch-target-track input:checked') == 'muse-trial'
                assert '非主力麻糬' not in fpage.inner_text('#dispatch-target-track')
                assert '麻糬（獲借）' in fpage.inner_text('#dispatch-target-track')
                m_f_dispatch = check_viewport_metrics(fpage)
                assert m_f_dispatch["overflow"] <= 0, m_f_dispatch
                assert m_f_dispatch["minInputFont"] >= 16.0, m_f_dispatch
                fpage.fill('#dispatch-form input[name="title"]', "小明的私密京都行程")
                fpage.fill('#dispatch-form textarea[name="prompt"]', "幫我規劃三天行程")
                assert '幫我規劃三天行程' in fpage.inner_text('#loan-preview')
                fpage.check('#member-private')
                assert fpage.is_disabled('#dispatch-btn') and fpage.is_visible('#member-private-hint')
                fpage.uncheck('#member-private')
                fpage.click('#dispatch-btn')
                fpage.wait_for_selector('#panel-tasks:not([hidden]) #tasks-list .row-item')
                m_f_tasks = check_viewport_metrics(fpage)
                assert m_f_tasks["overflow"] <= 0, m_f_tasks
                assert m_f_tasks["minTouchHeight"] >= 44.0, m_f_tasks
                fpage.locator('#tasks-list details.task-disclosure summary').first.click()
                assert fpage.locator('#tasks-list details.task-disclosure').first.evaluate('el => el.open')
                fpage.click('#refresh-btn')
                fpage.wait_for_timeout(120)
                assert fpage.locator('#tasks-list details.task-disclosure').first.evaluate('el => el.open')
                fpage.click('#panel-tasks [data-filter="active"]')
                assert fpage.locator('#tasks-list .row-item').count() >= 1
                fpage.click('#panel-tasks [data-filter="all"]')
                fpage.set_viewport_size({"width": 320, "height": 760})
                assert check_viewport_metrics(fpage)["overflow"] <= 0
                fpage.set_viewport_size({"width": 1280, "height": 900})
                assert check_viewport_metrics(fpage)["overflow"] <= 0
                fpage.set_viewport_size(device['viewport'])
                member_tasks = fpage.request.get(origin + '/api/member/v1/tasks')
                assert member_tasks.ok
                assert '先列出一次性費用' not in member_tasks.text() and '加上設定費' not in member_tasks.text()

                # Owner verifies privacy redaction & consented break-glass workflow
                phase[0] = "owner-redaction-and-breakglass"
                page.click('.mob-nav [data-tab="tasks"]')
                page.click('#refresh-btn')
                page.wait_for_function("() => document.querySelector('#tasks')?.textContent.includes('[受隱私隔離保護]')")
                page.click('#tasks button:has-text("申請例外查閱（事前告知）")')
                page.fill('#tasks .revise-box textarea', "排查借用任務執行異常原因")
                page.click('#tasks .revise-box button:has-text("送出例外查閱申請")')
                page.wait_for_selector('#panel-members:not([hidden]) #owner-inspections-list .row-item')

                # Friend sees prior notice and consents
                fpage.click('.mob-nav [data-tab="inbox"]')
                fpage.click('#refresh-btn')
                fpage.wait_for_selector('#inbox-list button:has-text("同意限時查閱")')
                fpage.click('#inbox-list button:has-text("同意限時查閱")')
                fpage.wait_for_timeout(250)

                # Owner reads unlocked task & sees original title + valid hash chain
                page.click('#refresh-btn')
                page.wait_for_selector('#owner-inspections-list button:has-text("讀取解鎖內容（記入稽核）")')
                page.click('#owner-inspections-list button:has-text("讀取解鎖內容（記入稽核）")')
                page.wait_for_function("() => document.querySelector('#owner-inspections-list')?.textContent.includes('小明的私密京都行程')")

                # Strict CSP zero console/page errors BEFORE screenshots
                assert not network_errors, network_errors
                assert not console_errors, f"Console errors: {console_errors}"
                assert not page_errors, f"Page errors: {page_errors}"

                if shot_dir:
                    Path(shot_dir).mkdir(parents=True, exist_ok=True)
                    page.screenshot(path=str(Path(shot_dir) / "owner-members-dark.png"))
                    page.click('.mob-nav [data-tab="tasks"]')
                    page.wait_for_selector('#panel-tasks:not([hidden])')
                    page.screenshot(path=str(Path(shot_dir) / "owner-tasks-dark.png"), scale="css")
                    page.click('.mob-nav [data-tab="workers"]')
                    page.wait_for_selector('#panel-workers:not([hidden])')
                    page.screenshot(path=str(Path(shot_dir) / "owner-workers-dark.png"), scale="css")
                    page.set_viewport_size({"width": 1280, "height": 900})
                    page.click('#theme-btn')
                    page.wait_for_timeout(120)
                    page.screenshot(path=str(Path(shot_dir) / "owner-workers-desktop-light.png"), scale="css")
                    page.click('.desk-tabs [data-tab="tasks"]')
                    page.wait_for_selector('#panel-tasks:not([hidden])')
                    page.screenshot(path=str(Path(shot_dir) / "owner-tasks-desktop-light.png"), scale="css")
                    page.click('#theme-btn')
                    page.set_viewport_size(device['viewport'])
                    page.click('.mob-nav [data-tab="inbox"]')
                    page.wait_for_selector('#toast.show', state='hidden')
                    page.screenshot(path=str(Path(shot_dir) / "home.png"), scale="css")
                    page.set_viewport_size({"width": 1280, "height": 900})
                    page.screenshot(path=str(Path(shot_dir) / "desktop.png"), scale="css")
                    fpage.click('.mob-nav [data-tab="tasks"]')
                    fpage.wait_for_selector('#panel-tasks:not([hidden])')
                    fpage.screenshot(path=str(Path(shot_dir) / "friend-tasks-dark.png"), scale="css")
                    fpage.click('.mob-nav [data-tab="access"]')
                    fpage.wait_for_selector('#panel-access:not([hidden])')
                    fpage.screenshot(path=str(Path(shot_dir) / "friend-access-dark.png"), scale="css")
                    fpage.click("#theme-btn")
                    fpage.wait_for_timeout(120)
                    fpage.screenshot(path=str(Path(shot_dir) / "friend-access-light.png"), scale="css")
                    fpage.set_viewport_size({"width": 1280, "height": 900})
                    fpage.screenshot(path=str(Path(shot_dir) / "friend-access-desktop-light.png"), scale="css")
                    fpage.set_viewport_size(device['viewport'])
                    fpage.click('.mob-nav [data-tab="inbox"]')
                    fpage.screenshot(path=str(Path(shot_dir) / "friend-home.png"), scale="css")

                browser.close()
            print(json.dumps({
                "ok": True,
                "browser": "webkit",
                "device": "iPhone 15",
                "scrolledY": scrolled_y,
                "ownerTabs": {
                    "inbox": m_inbox, "dispatch": m_dispatch, "tasks": m_tasks,
                    "routines": m_routines, "members": m_members, "workers": m_workers,
                },
                "friendTabs": {
                    "auth": m_f_auth, "inbox": m_f_inbox, "dispatch": m_f_dispatch,
                    "tasks": m_f_tasks, "notes": m_f_notes, "access": m_f_access,
                },
                "networkErrors": 0,
                "consoleErrors": 0,
                "pageErrors": 0,
            }, ensure_ascii=False))
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()


def check_tabs(owner, friend):
    positions = []
    for tab in ("home", "tasks", "artifacts", "muse"):
        owner.tap(f'.nav-btn:visible[data-tab="{tab}"]')
        check_studio_mobile(owner, tab)
        nav = owner.locator(".mobile-nav")
        assert nav.locator('button').all_inner_texts() == ["今天", "任務", "新增", "成果", "助理"]
        assert nav.locator(".nav-count").count() == 0
        assert nav.locator('[aria-current="page"]').get_attribute("data-tab") == tab
        metrics = nav.evaluate("""nav => {
            const rect = nav.getBoundingClientRect();
            const controls = [...nav.querySelectorAll('button')].map(button => {
                const r = button.getBoundingClientRect(), x = r.left + r.width / 2;
                return [x, r.width, r.height, button.contains(document.elementFromPoint(x, r.top + r.height / 2))];
            });
            const icons = [...nav.querySelectorAll('.nav-ico')].map(el => {
                const r = el.getBoundingClientRect();
                return [r.top - rect.top, r.width, r.height];
            });
            return [controls, icons, innerWidth];
        }""")
        controls, icons, viewport = metrics
        assert abs(controls[2][0] - viewport / 2) <= 1, metrics
        assert len(icons) == 5 and all(top > 0 and w == h == 24 for top, w, h in icons), metrics
        assert max(i[0] for i in icons) - min(i[0] for i in icons) <= 1, metrics
        assert all(width >= 44 and height >= 44 and hit for _, width, height, hit in controls), metrics
        positions.append([x for x, *_ in controls])
        owner.tap(".mobile-create")
        owner.wait_for_selector("#main-composer-input:visible")
        assert nav.get_attribute("inert") is not None
        owner.tap('[data-act="close-composer"]')
        assert nav.locator('[aria-current="page"]').get_attribute("data-tab") == tab
    assert all(row == positions[0] for row in positions), positions
    print("four stable tabs, no badges, flat centered new task", icons)
    for tab in ("inbox", "dispatch", "tasks", "notes", "access"):
        friend.tap(f'.mob-nav [data-tab="{tab}"]')
        friend.wait_for_selector(f"#panel-{tab}:visible")
        check_studio_mobile(friend, tab)
        if tab == "dispatch":
            assert friend.is_disabled("#dispatch-btn")
        if tab == "notes":
            friend.fill('#note-form input[name="name"]', "my-trip.md")
            friend.fill('#note-form textarea[name="content"]', "東京賞櫻筆記")
            friend.tap('#note-form button[type="submit"]')
            friend.wait_for_selector('#notes-list .row-item')
    friend.fill('#worker-create-form input[name="slug"]', "muse1")
    friend.fill('#worker-create-form input[name="label"]', "小明的 Muse")
    friend.tap('#worker-create-form button[type="submit"]')
    friend.tap('#own-workers-list button:has-text("取得連接指令")')
    friend.wait_for_selector('#pair-help:has-text("Connect")')
    check_studio_mobile(friend, "pair")
    friend.reload(wait_until="networkidle")
    friend.tap('.mob-nav [data-tab="inbox"]')
    note_url = urljoin(friend.url, "/api/member/v1/notes/my-trip.md")
    saved = friend.request.get(note_url)
    assert saved.ok and saved.json()["note"]["content"] == "東京賞櫻筆記"
    denied = owner.request.get(note_url)
    assert denied.status in (401, 403) and "東京賞櫻筆記" not in denied.text()


def main():
    import runpy
    run = runpy.run_path(str(HERE / "verify-friend.py"))["run"]
    with sync_playwright() as pw:
        browser = pw.webkit.launch(headless=True)
        for width in (320, 390):
            device = {**pw.devices["iPhone 15"], "viewport": {"width": width, "height": 790}}
            run(browser, device, synthetic=False, check_tabs=check_tabs)
            print("mobile", width, "owner 4 tabs, friend 5 tabs, notes, pairing, default denial")
        browser.close()


if __name__ == "__main__":
    main()
