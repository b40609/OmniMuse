"""Single-owner, synthetic WebKit walkthrough. No live Muse or doorbell."""
import json
import os
import runpy
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
metrics = runpy.run_path(str(HERE / 'verify-mobile-ui.py'))['check_viewport_metrics']
HARNESS = r"""
import http from 'node:http';
import { createOrchestratorHandler } from './http.mjs';
let handler;
const server = http.createServer(async (req,res) => {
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
    case 'ready': patch({paired:true,status:'ready',backgroundReplyVerified:true,lastSignalAt:new Date().toISOString()}); break;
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
  handler = createOrchestratorHandler({dataDir:process.env.OMNIMUSE_TEST_DIR,publicOrigin:origin,routineTickMs:0});
  console.log(origin);
});
"""


def walk(browser, device, origin):
    errors = []
    ctx = browser.new_context(**device, color_scheme='dark')
    ctx.add_init_script('''Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async text => { window.testClip = text; } }
    });''')
    page = ctx.new_page()
    page.set_default_timeout(5000)
    page.on('response', lambda r: errors.append(r.status) if r.status >= 400 else None)
    page.on('requestfailed', lambda r: errors.append((r.url, r.failure)))
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    url = origin + '/operator/orchestrator'

    def refresh():
        page.evaluate('window.beforeRefresh = document.querySelector("#workers-list").firstElementChild')
        with page.expect_response('**/operator/api/events?*'):
            page.click('#refresh-btn')
        page.wait_for_function('() => !window.beforeRefresh.isConnected')

    def fixture(name):
        assert page.request.post(origin + '/fixture/' + name).ok
        refresh()

    def check(name):
        for width in (320, 393, 728, 1280):
            page.set_viewport_size({'width': width, 'height': 852})
            for theme in ('dark', 'light'):
                page.emulate_media(color_scheme=theme)
                page.wait_for_timeout(200)
                m = metrics(page)
                assert m['overflow'] <= 0 and m['minInputFont'] >= 16 and m['minTouchHeight'] >= 44, (name, width, theme, m)
                style = page.evaluate("""() => {
                    const style = getComputedStyle(document.documentElement);
                    const el = document.querySelector('.panel:not([hidden]) .section:not([hidden]), .panel:not([hidden]) .composer');
                    const card = getComputedStyle(el);
                    const maxY = document.documentElement.scrollHeight - innerHeight;
                    scrollTo(0, 200);
                    const scroll = maxY <= 0 || scrollY > 0;
                    scrollTo(0, 0);
                    return [style.backgroundColor,style.getPropertyValue('--accent').trim(),
                      card.borderRadius,card.boxShadow,style.fontFamily,style.fontSize,
                      getComputedStyle(document.querySelector('main')).gap, scroll];
                }""")
                assert style[0] == ('rgb(5, 6, 8)' if theme == 'dark' else 'rgb(255, 255, 250)'), style
                assert style[1:3] == ['#d4b272', '8px'] and ('0.11' if theme == 'dark' else '0.12') in style[3], style
                assert 'IBM Plex Sans' in style[4] and style[5:] == ['14.5px', '16px', True], style
        page.emulate_media(color_scheme='dark')
        page.set_viewport_size(device['viewport'])

    page.goto(url, wait_until='networkidle')
    page.wait_for_selector('#connect-own')
    assert [x.strip() for x in page.locator('.mob-nav button').all_inner_texts()] == ['首頁','任務','成果','我的 Muse']
    assert all(x not in page.inner_text('body') for x in ('Omi', '麻糬'))
    check('start')
    page.click('#connect-own')
    page.wait_for_selector('#copy-pair-btn')
    page.wait_for_selector('#connection-facts:not([hidden])')
    page.wait_for_load_state('networkidle')
    page.reload(wait_until='networkidle')
    page.wait_for_selector('#renew-pair')
    assert not page.input_value('#pair-textarea')
    page.click('#renew-pair')
    page.wait_for_selector('#copy-pair-btn')
    fixture('ready')
    page.click('#first-task')
    assert page.locator('#goal').evaluate('el => el === document.activeElement')
    assert '指定 主助理' in page.inner_text('#mode-name')
    check('home')
    page.click('#sample')
    prompt = page.input_value('#goal')
    page.check('#goal-private')
    fixture('sleep')
    refresh()
    assert page.is_disabled('#quick-submit') and page.input_value('#goal') == prompt
    assert not page.request.get(origin + '/operator/api/tasks').json()['tasks']
    check('offline')
    fixture('ready')
    page.click('#quick-submit')
    page.wait_for_selector('#tasks :text("排隊中")')
    tasks = page.request.get(origin + '/operator/api/tasks').json()['tasks']
    assert len(tasks) == 1 and tasks[0]['prompt'] == prompt and not tasks[0]['allowSharing']
    assert tasks[0]['attempts'][0]['worker'] == 'omi' and not tasks[0].get('team')
    fixture('claim')
    assert '已接單' in page.inner_text('#tasks'), page.inner_text('#tasks')
    fixture('progress')
    assert '執行中' in page.inner_text('#tasks')
    check('working')
    fixture('ask')
    page.click('.mob-nav [data-tab="inbox"]')
    page.click('#attention-list button:has-text("按年")')
    assert page.input_value('#attention-list input') == '按年'
    page.click('#attention-list button:has-text("晚一小時")')
    refresh()
    assert page.is_hidden('#attention-list input')
    page.click('#attention-list button:has-text("現在回覆")')
    assert page.input_value('#attention-list input') == '按年'
    check('decision')
    other = browser.new_page(viewport={'width':1280,'height':900})
    other.goto(url, wait_until='networkidle')
    other.fill('#attention-list input', '按月，先核對稅額')
    page.click('#attention-list button:has-text("送出回覆")')
    page.wait_for_selector('#attention-list input', state='detached')
    with other.expect_response('**/answer') as rejected:
        other.click('#attention-list button:has-text("送出回覆")')
    assert rejected.value.json()['error'] == 'question-not-found'
    other.wait_for_selector('#reply-conflicts:not([hidden])')
    assert all(x in other.inner_text('#reply-conflicts') for x in ('按年','按月，先核對稅額'))
    other.close()
    fixture('done')
    page.click('.mob-nav [data-tab="results"]')
    page.wait_for_selector('.delivery')
    assert all(x in page.inner_text('.delivery') for x in ('USD 600','JPY 72000','未列稅額','原對話未連接'))
    check('result')
    page.click('.delivery button:has-text("複製交件")')
    assert page.evaluate('window.testClip') == page.inner_text('.delivery .reading')
    page.click('.delivery button:has-text("回到任務討論")')
    assert '你的回覆 · 按年' in page.inner_text('#tasks .discussion')
    page.click('.mob-nav [data-tab="inbox"]')
    page.fill('#goal', '限原本的帳號')
    fixture('rebind')
    refresh()
    assert page.is_disabled('#quick-submit') and page.input_value('#goal') == '限原本的帳號'
    page.click('#mode-name')
    page.click('#choices button[value="to:omi"]')
    assert page.input_value('#goal') == '' and page.is_visible('#prior-draft')
    page.click('#prior-draft summary')
    assert '限原本的帳號' in page.inner_text('#prior-draft')
    assert len(page.request.get(origin + '/operator/api/tasks').json()['tasks']) == 1
    assert not errors, errors
    print('P1 OK · WebKit', browser.version, '· 6 states × 4 widths × 2 themes · stale reply, discussion, delivery')
    ctx.close()


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='omnimuse-solo-') as tmp:
        proc = subprocess.Popen(['node', '--input-type=module', '-e', HARNESS], cwd=HERE,
                                env={**os.environ, 'OMNIMUSE_TEST_DIR':tmp}, stdout=subprocess.PIPE, text=True)
        try:
            endpoint = proc.stdout.readline().strip()
            assert endpoint.startswith('http://127.0.0.1:')
            with sync_playwright() as p:
                walk(p.webkit.launch(headless=True), p.devices['iPhone 15'], endpoint)
        finally:
            proc.terminate()
            proc.wait()
