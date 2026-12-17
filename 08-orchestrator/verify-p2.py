"""Two isolated WebKit sessions, a synthetic yesterday and a lost POST response."""
import os
import runpy
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
base = runpy.run_path(str(HERE / 'verify-p1.py'))
metrics = base['metrics']
HARNESS = base['HARNESS'].replace("case 'sleep':", """
    case 'yesterday': ledger.recordAttemptUpdate(t.taskId,t.currentAttemptId,{
      status:'done',summary:'Ａ案每月 USD 50，Ｂ案每年 JPY 72000。\\n稅額未列，保留原幣。'
    },Date.now()-86400000);break;
    case 'sleep':""")


def walk(browser, device, origin):
    errors = []
    phone = browser.new_page(**device, color_scheme='dark', timezone_id='Asia/Taipei')
    desk = browser.new_page(viewport={'width':1280,'height':900}, color_scheme='light', timezone_id='Asia/Taipei')
    url = origin + '/operator/orchestrator'
    for page in (phone, desk):
        page.set_default_timeout(6000)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('response', lambda r: errors.append((r.url, r.status)) if r.status >= 400 else None)
        page.on('requestfailed', lambda r: errors.append((r.url, r.failure)))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)

    def fixture(name):
        assert phone.request.post(origin + '/fixture/' + name).ok

    def data():
        return phone.request.get(origin + '/operator/api/tasks').json()

    def layout(page):
        for width in [320,393,728,1280]:
            page.set_viewport_size({'width':width,'height':850})
            m = metrics(page)
            assert m['overflow'] <= 0 and m['minInputFont'] >= 16 and m['minTouchHeight'] >= 44, m
        page.set_viewport_size(device['viewport'] if page == phone else {'width':1280,'height':900})

    phone.goto(url,wait_until='networkidle')
    phone.click('#connect-own')
    phone.wait_for_selector('#connection-facts:not([hidden])')
    fixture('ready')
    phone.click('#refresh-btn')
    phone.click('#first-task')
    phone.fill('#goal','臺灣雲端報價，保留原幣')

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
    phone.click('#quick-submit')
    phone.wait_for_selector('#alerts :text("尚未收到回執")')
    assert len(data()['tasks']) == 1
    assert '臺灣雲端報價' not in phone.evaluate("JSON.stringify(sessionStorage)")
    phone.reload(wait_until='networkidle')
    phone.fill('#goal','臺灣雲端報價，保留原幣')
    phone.click('#quick-submit')
    phone.wait_for_selector('#tasks :text("排隊中")')
    assert len(data()['tasks']) == 1
    fixture('yesterday')
    phone.click('#refresh-btn')
    phone.click('.mob-nav [data-tab="inbox"]')
    phone.wait_for_selector('#resume-list :text("未讀")')
    phone.click('#notice-toggle')
    phone.click('#notices button:has-text("成果送達")')
    phone.wait_for_selector('.version-state:has-text("已讀")')
    phone.click('.delivery button:text-is("釘選")')
    phone.wait_for_selector('.delivery button:text-is("取消釘選")')
    phone.fill('.delivery input[type=number]','2')
    phone.click('.delivery button:has-text("繼續閱讀")')
    phone.wait_for_selector('.version-state:has-text("第 2 段")')
    assert not data()['library']['notices']
    phone.click('.delivery button:has-text("從首頁隱藏")')
    phone.wait_for_selector('.delivery button:has-text("恢復首頁顯示")')
    assert not phone.locator('#resume-list button').count()
    phone.click('.delivery button:has-text("恢復首頁顯示")')
    phone.wait_for_selector('.delivery button:has-text("從首頁隱藏")')

    desk.goto(url,wait_until='networkidle')
    assert '釘選' in desk.inner_text('#resume-list') and '第 2 段' in desk.inner_text('#resume-list')
    desk.fill('#find-work','台灣報價')
    assert '查無結果' in desk.inner_text('#hits')
    desk.fill('#find-work','找昨天的報價')
    desk.press('#find-work','Enter')
    assert desk.input_value('#find-work') == '報價' and '昨天' in desk.inner_text('#find-time summary')
    assert desk.locator('#matches .entry').count() == 2
    desk.click('#find-kind summary')
    desk.click('#find-kind button:text-is("成果")')
    assert desk.locator('#matches .entry').count() == 1
    desk.fill('#find-work','a案')
    assert '命中交件' in desk.inner_text('#matches')
    layout(desk)
    desk.click('#matches .entry')
    desk.wait_for_selector('.delivery .current-line:has-text("稅額未列")')
    desk.click('.delivery summary:has-text("選段採用")')
    desk.check('.segments input >> nth=0')
    desk.once('dialog',lambda d:d.accept())
    desk.click('.delivery button:has-text("採用這份")')
    desk.wait_for_selector('.delivery :text("局部採用")')
    layout(desk)
    desk.fill('.version-form textarea','保留原幣並加上年度總價')
    desk.click('.version-form button:has-text("送出修訂")')
    desk.wait_for_selector('#tasks :text("排隊中")')
    t = data()['tasks'][0]
    assert len(t['attempts']) == 2 and '第 1 段' in t['revisions'][0]['feedback']
    fixture('done')
    phone.reload(wait_until='networkidle')
    assert '未讀' in phone.inner_text('#resume-list')
    phone.click('#resume-list button:has-text("v2")')
    phone.wait_for_selector('.delivery .version-state:has-text("已讀")')
    phone.click('summary:has-text("比較 v1")')
    assert 'USD 600' in phone.inner_text('.delivery >> nth=0')
    layout(phone)
    phone.click('#result-filter summary')
    phone.click('#result-filter button:text-is("已採用")')
    assert phone.locator('.delivery:visible').count() == 1
    assert '局部採用' in phone.inner_text('.delivery:visible')
    phone.click('.mob-nav [data-tab="workers"]')
    phone.click('#more-tools')
    phone.click('#open-routines')
    phone.fill('#routine-form input[name=name]','每週合成摘要')
    phone.fill('#routine-form textarea','列出本週摘要')
    phone.click('#routine-submit-btn')
    phone.wait_for_selector('#routines-list :text("Asia/Taipei")')
    phone.click('#routines-list button:has-text("略過下一次")')
    phone.wait_for_selector('#routines-list button:has-text("取消略過")')
    layout(phone)
    phone.click('.mob-nav [data-tab="inbox"]')
    assert '每週合成摘要' in phone.inner_text('#upcoming')
    # Copy brings no text. A separate referenced task uses exactly the selected historical version.
    for index, mode in enumerate(['複製 ·','另開 ·']):
        phone.click('.mob-nav [data-tab="results"]')
        card = phone.locator('.delivery:visible').first
        if not card.locator('.version-form').is_visible():
            card.locator('summary:has-text("選段採用")').click()
        card.locator('.picker summary').click()
        card.locator('.picker button').filter(has_text=mode).click()
        assert not card.locator('textarea').input_value()
        card.locator('textarea').fill('新工作'+str(index))
        card.locator('.version-form button:has-text("建立新任務")').click()
        phone.wait_for_selector('#tasks :text("新工作'+str(index)+'")')
        child = data()['tasks'][0]
        assert not child['allowSharing'] and child['contextSlice'] is None
        if index == 0:
            assert child['prompt'] == '新工作0' and 'sourceVersion' not in child
        else:
            assert '稅額未列' in child['prompt'] and 'USD 600' not in child['prompt']
            assert child['sourceVersion'] and child['sourceVersion'] == data()['library']['versions'][t['attempts'][0]['attemptId']]['id']
    fixture('rebind')
    desk.reload(wait_until='networkidle')
    desk.click('.desk-tabs [data-tab=results]')
    assert '原連線已更換' in desk.inner_text('#deliveries')
    assert len(data()['tasks']) == 3 and not errors, errors
    print('P2 OK · WebKit',browser.version,'· two sessions, lost receipt, yesterday, v1/v2, notifications, schedule, rebind')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='omnimuse-return-') as tmp:
        proc = subprocess.Popen(['node','--input-type=module','-e',HARNESS],cwd=HERE,
                                env={**os.environ,'OMNIMUSE_TEST_DIR':tmp},stdout=subprocess.PIPE,text=True)
        try:
            endpoint = proc.stdout.readline().strip()
            assert endpoint.startswith('http://127.0.0.1:')
            with sync_playwright() as p:
                walk(p.webkit.launch(headless=True),p.devices['iPhone 15'],endpoint)
        finally:
            proc.terminate()
            proc.wait()
