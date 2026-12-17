"""Isolated review of one selected paragraph by an invited member and a Muse."""
import json
import os
import runpy
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
base = runpy.run_path(str(HERE / 'verify-mobile-ui.py'))
HARNESS = base['HARNESS'].replace("  const fn =", r"""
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
  const fn =""")


def walk(browser, device, origin):
    errors = []
    owner = browser.new_page(**device, color_scheme='light')
    guest = browser.new_page(**device, color_scheme='dark')
    for page in (owner, guest):
        page.set_default_timeout(5000)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('response', lambda r: errors.append(r.status) if r.status >= 400 else None)
        page.on('requestfailed', lambda r: errors.append(r.failure))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)

    def layout(page):
        for width in [320, 393, 728, 1280]:
            page.set_viewport_size({'width': width, 'height': 760})
            m = base['check_viewport_metrics'](page)
            assert m['overflow'] <= 0 and m['minInputFont'] >= 16 and m['minTouchHeight'] >= 44, m
        page.set_viewport_size(device['viewport'])

    api = origin + '/operator/api/'
    invite = owner.request.post(api+'members/invites', data={'label': '合成審稿人'}).json()
    guest.goto(origin+'/app', wait_until='networkidle')
    guest.fill('#redeem-form input[name=code]', invite['code'])
    guest.fill('#redeem-form input[name=displayName]', '小周')
    guest.click('#redeem-btn')
    guest.wait_for_selector('#app-shell:not(.hidden)')
    assert owner.request.post(origin+'/fixture/delivery').ok
    owner.goto(origin+'/operator/orchestrator', wait_until='networkidle')
    owner.click('#resume-list button:has-text("核對報價")')
    owner.click('.delivery summary:has-text("選段採用")')
    owner.check('.segments input >> nth=1')
    owner.click('button:text-is("邀請共同審稿")')
    owner.fill('#room-form [name=project]', '內部專案')
    owner.fill('#room-form [name=topic]', '請檢查計費期')
    owner.check('#chair-options input[value*="omi"]')
    owner.check('#speaker-options input[value*="muse-trial"]')
    owner.check('#guest-list input')
    assert '月費 600' in owner.inner_text('#room-preview')
    assert '不公開' not in owner.inner_text('#room-preview')
    layout(owner)
    owner.check('#room-form [name=confirmed]')
    owner.click('#room-budgets button[value="2"]')
    assert not owner.is_checked('#room-form [name=confirmed]')
    owner.check('#room-form [name=confirmed]')
    owner.click('#room-form button[type=submit]')
    owner.wait_for_selector('#room-list details[open]')
    owner.click('#room-list button:text-is("請麻糬發言")')
    owner.wait_for_selector('#room-list button:has-text("查看發言")')
    assert owner.request.post(origin+'/fixture/reply').ok
    guest.click('#refresh-btn')
    guest.wait_for_selector('#member-reviews textarea')
    assert '月費 600' in guest.inner_text('#member-reviews')
    me = guest.request.get(origin+'/api/member/v1/me').text()
    assert all(x not in me for x in ['不公開', '內部專案', '審查：同意'])
    layout(guest)
    guest.fill('#member-reviews textarea', '缺少幣別')
    guest.click('#member-reviews button:has-text("提出異議")')
    guest.wait_for_selector('#member-reviews :text("已回覆")')
    owner.click('#refresh-btn')
    owner.wait_for_selector('.objection')
    end = '#room-list button:has-text("收斂")'
    assert owner.is_disabled(end)
    owner.fill('.objection textarea', '請主持註記幣別待查')
    owner.click('.objection button:text-is("採納意見")')
    owner.wait_for_selector(end+':enabled')
    layout(owner)
    owner.click(end)
    owner.wait_for_selector('#tasks :text("主持整合")')
    guest.click('#refresh-btn')
    guest.wait_for_selector('#member-reviews article', state='detached')
    owner.click('#new-room')
    owner.fill('#room-form [name=project]', '內部專案')
    owner.click('#room-reuse')
    assert owner.is_checked('#chair-options input[value*="omi"]')
    assert owner.is_checked('#speaker-options input[value*="muse-trial"]')
    assert owner.input_value('#room-form [name=budget]') == '2'
    assert not owner.locator('#guest-list input').count()
    assert not owner.is_checked('#room-form [name=confirmed]')
    assert not errors, errors
    print('P3 OK · WebKit', browser.version, '· two sessions, four widths, excerpt, dissent, decision, integration, access withdrawn')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='omnimuse-p3-') as tmp:
        proc = subprocess.Popen(['node', '--input-type=module', '-e', HARNESS], cwd=HERE,
                                env={**os.environ, 'OMNIMUSE_TEST_DIR': tmp}, stdout=subprocess.PIPE, text=True)
        try:
            origin = json.loads(proc.stdout.readline())['origin']
            with sync_playwright() as p:
                browser = p.webkit.launch(headless=True)
                walk(browser, p.devices['iPhone 15'], origin)
                browser.close()
        finally:
            proc.terminate()
            proc.wait()
