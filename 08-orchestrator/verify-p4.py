"""Private workspace, revocable context and a browser-to-browser encrypted transfer."""
import os
import runpy
import subprocess
import tempfile
import secrets
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
base = runpy.run_path(str(HERE / 'verify-p1.py'))


@contextmanager
def workspace():
    with tempfile.TemporaryDirectory(prefix='omnimuse-p4-') as tmp:
        proc = subprocess.Popen(['node', '--input-type=module', '-e', base['HARNESS']], cwd=HERE,
                                env={**os.environ, 'OMNIMUSE_TEST_DIR': tmp}, stdout=subprocess.PIPE, text=True)
        try:
            yield proc.stdout.readline().strip()
        finally:
            proc.terminate()
            proc.wait()


def walk(browser, device, origin, new):
    errors = []
    first = browser.new_page(**device, color_scheme='dark')
    second = browser.new_page(**device, color_scheme='light')
    secret = secrets.token_urlsafe(24)
    for page in (first, second):
        page.set_default_timeout(6500)
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('response', lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
        page.on('requestfailed', lambda r: errors.append(r.failure))
        page.on('request', lambda r: errors.append('secret sent') if secret in (r.post_data or '') else None)

    def layout(page):
        for width in [320, 393, 728, 1280]:
            page.set_viewport_size({'width': width, 'height': 800})
            m = base['metrics'](page)
            assert m['overflow'] <= 0 and m['minInputFont'] >= 16 and m['minTouchHeight'] >= 44, m
        page.set_viewport_size(device['viewport'])

    def desk(page):
        page.click('.mob-nav [data-tab=workers]')
        page.click('#desk-link')
        page.wait_for_selector('#desk-overview')

    def accept(page, selector):
        page.once('dialog', lambda d: d.accept())
        page.click(selector)

    def fixture(name):
        assert first.request.post(origin+'/fixture/'+name).ok
        first.click('#refresh-btn')

    first.goto(origin+'/operator/orchestrator', wait_until='networkidle')
    first.click('#connect-own')
    first.wait_for_selector('#connection-facts:not([hidden])')
    fixture('ready')
    first.click('#first-task')
    first.fill('#goal','核對合成報價')
    first.click('#quick-submit')
    first.wait_for_selector('#tasks :text("排隊中")')
    fixture('done')
    first.click('.mob-nav [data-tab=inbox]')
    first.click('#resume-list button:has-text("核對合成報價")')
    first.click('.delivery summary:has-text("選段採用")')
    first.check('.segments input >> nth=0')
    accept(first,'.delivery button:has-text("採用這份")')
    first.click('.delivery summary:has-text("列為正式參考")')
    first.fill('.delivery .desk input[type=text]','甲案')
    accept(first,'.delivery button:has-text("確認採用範圍")')
    first.wait_for_selector('#desk-ref-list .desk-entry')
    assert 'USD 50' in first.inner_text('#desk-ref-list') and '未列稅額' not in first.inner_text('#desk-ref-list')
    first.click('#desk-ref-list button:has-text("追蹤變化")')
    first.wait_for_selector('#desk-track-list article',state='attached')
    first.click('#desk-rules > summary')
    first.click('#rule-person summary')
    first.click('#rule-person button:has-text("主助理")')
    first.fill('#rule-value','先列結論')
    accept(first,'#rule-form button[type=submit]')
    first.wait_for_selector('#desk-rule-list :text("先列結論")')
    first.click('#desk-plans > summary')
    first.fill('#plan-project','甲案')
    first.fill('#plan-title','年度預算')
    first.fill('#plan-steps','核價\n決定採購')
    first.click('#plan-form button')
    first.fill('#desk-plan-list textarea','已核對')
    first.click('#desk-plan-list summary')
    first.click('#desk-plan-list button:has-text("核對合成報價")')
    first.click('#desk-plan-list button:has-text("完成這個")')
    first.wait_for_selector('#desk-plan-list :text("下一步 2")')
    layout(first)
    first.click('.mob-nav [data-tab=inbox]')
    first.click('#desk-quick > summary')
    first.fill('#desk-project','甲案')
    first.click('#preview-work')
    first.wait_for_selector('#work-preview :text("先列結論")')
    assert 'USD 50' in first.inner_text('#work-preview') and '未列稅額' not in first.inner_text('#work-preview')
    first.fill('#goal','檢查第二項')
    layout(first)
    first.click('#quick-submit')
    first.wait_for_selector('#tasks :text("檢查第二項")')
    desk(first)
    first.click('#desk-ref-list button:text-is("暫停")')
    first.wait_for_selector('#desk-ref-list :text("已暫停")')
    assert '影響 1 件工作、1 個計畫' in first.inner_text('#desk-ref-list')
    first.click('.mob-nav [data-tab=inbox]')
    first.click('#desk-updates')
    first.click('#desk-track-list button:has-text("標為已看")')
    first.wait_for_selector('#desk-track-list :text("追蹤中")')
    assert first.request.post(origin+'/operator/api/routines', data={
        'name':'合成例行檢查','prompt':'核對預算','requestedTarget':'omi',
        'schedule':{'type':'interval','intervalMinutes':30}}).ok
    first.click('#desk-backup > summary')
    accept(first,'#desk-freeze')
    first.wait_for_selector('#desk-unfreeze')
    old = first.request.get(origin+'/operator/api/routines').json()['routines']
    assert old[0]['transferLocked'] and not old[0]['enabled']
    first.fill('#vault-secret',secret)
    with first.expect_download(timeout=12000) as dl:
        first.click('#desk-export')
    path = dl.value.path()
    assert b'USD 50' not in path.read_bytes()
    second.goto(new+'/operator/orchestrator',wait_until='networkidle')
    desk(second)
    second.click('#desk-backup > summary')
    second.set_input_files('#vault-file',path)
    second.fill('#vault-secret',secret)
    accept(second,'#desk-import')
    second.wait_for_selector('#vault-status:has-text("已還原")',timeout=12000)
    assert '只讀' in second.inner_text('#desk-overview')
    assert '先列結論' in second.inner_text('#desk-pending')
    assert '核對合成報價' in second.inner_text('#desk-archive')
    assert '休眠中' in second.text_content('#desk-plan-list')
    assert not second.request.get(new+'/operator/api/tasks').json()['tasks']
    assert not second.request.get(new+'/operator/api/routines').json()['routines']
    layout(second)
    assert second.request.post(new+'/fixture/rebind').ok
    second.click('#desk-sync')
    second.click('#restore-person summary')
    second.click('#restore-person button:has-text("主助理")')
    accept(second,'#desk-pending button:has-text("確認唯一執行端")')
    second.wait_for_selector('#desk-pending button:has-text("確認唯一執行端")',state='detached')
    copied = second.request.get(new+'/operator/api/routines').json()['routines']
    assert len(copied)==1 and not copied[0]['enabled']
    assert copied[0]['expectedBindingId'] != old[0]['expectedBindingId']
    assert not second.request.get(new+'/operator/api/tasks').json()['tasks']
    assert not errors, errors
    print('P4 OK · WebKit', browser.version, '· 2 isolated workspaces, 4 widths, rule, adoption, impact, milestone, tracking, encrypted restore, 0 errors')


if __name__ == '__main__':
    with workspace() as origin, workspace() as new, sync_playwright() as p:
        browser = p.webkit.launch(headless=True)
        walk(browser, p.devices['iPhone 15'], origin, new)
        browser.close()
