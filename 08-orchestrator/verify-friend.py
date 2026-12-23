"""Two isolated WebKit sessions. Use API probes for negative access checks."""
import json
import os
import runpy
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent
base = runpy.run_path(str(ROOT / 'verify-mobile-ui.py'))
fixture = base['HARNESS'].replace('routineTickMs: 0,', '''
    routineTickMs: 0,
    dispatchLive: async () => { throw Error('live dispatch disabled') },
    doorbellSender: async () => { throw Error('notifications disabled') },
''')


def exercise(browser, device, origin, synthetic, check_tabs):
    desktop = device['viewport']['width'] == 1280
    owner = browser.new_page(viewport=device['viewport'], has_touch=True) if desktop else browser.new_page(**device)
    if desktop:
        device = {**device, 'viewport': {'width': 390, 'height': 844}}
    if desktop or device['viewport']['width'] == 390:
        owner.add_init_script("localStorage.setItem('omnimuse_owner_theme','dark')")
    friend = browser.new_page(**device)
    errors = []
    for page in (owner, friend):
        page.set_default_timeout(6000)
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.on('console', lambda m: errors.append(m.type) if m.type == 'error' else None)
        page.on('response', lambda r: errors.append(r.status) if r.status >= 400 else None)
    api = origin + '/operator/api'
    public = origin + '/api/member/v1'
    headers = {'Origin': origin}

    def mobile(stage):
        metrics = base['check_viewport_metrics'](friend)
        assert metrics['overflow'] <= 0 and metrics['minInputFont'] >= 16, (stage, metrics)
        assert metrics['minTouchHeight'] >= 44, (stage, metrics)

    owner.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{}}})")
    owner.goto(origin + '/operator/orchestrator', wait_until='networkidle')
    owner.tap('.nav-btn:visible[data-tab=muse]')
    if not owner.is_visible('[data-act=create-invite]'):
        owner.locator('summary').filter(has_text='朋友邀請').tap()
    with owner.expect_response(api + '/members/invites') as invitation:
        owner.tap('[data-act=create-invite]')
    invite = invitation.value.json()
    assert invite['inviteUrl'].startswith(origin + '/app?invite=')
    friend.goto(invite['inviteUrl'], wait_until='networkidle')
    assert friend.input_value('#redeem-form input[name=code]') == invite['code']
    friend.fill('#redeem-form input[name=displayName]', '小明')
    mobile('invite')
    friend.tap('#redeem-btn')
    friend.wait_for_selector('#app-shell:not(.hidden)')
    member = friend.request.get(public + '/me').json()['member']['memberId']
    print('invitation redeemed')
    if check_tabs:
        check_tabs(owner, friend)

    def update():
        with owner.expect_response(api + '/members') as response:
            owner.tap('.friend-panel [data-act=refresh]')
        assert response.value.ok

    owner.reload(wait_until='networkidle')
    owner.tap('.nav-btn:visible[data-tab=muse]')
    if not owner.is_visible('[data-sheet=friends]'):
        owner.locator('summary').filter(has_text='朋友邀請').tap()
    owner.tap('[data-sheet=friends]')
    owner.locator('input[name=loan-member][value="' + member + '"]').tap()
    owner.locator('input[name=loan-worker][value="muse-trial"]').tap()
    expect(owner.locator('input[name=loan-worker][value=omi]')).to_have_count(0)
    def check_owner(stage):
        if desktop:
            assert base['check_viewport_metrics'](owner)['overflow'] <= 0, stage
        else:
            base['check_studio_mobile'](owner, stage)

    check_owner('lend')
    owner.once('dialog', lambda dialog: dialog.accept())
    with owner.expect_response(api + '/grants/propose') as proposal:
        owner.tap('[data-act=offer-loan]')
    grant = proposal.value
    assert grant.status == 201, grant.status
    gid = grant.json()['grant']['grantId']
    title = '小明的私密京都行程'
    prompt = '幫我規劃三天行程'
    blocked = friend.request.post(public + '/tasks', headers=headers, data={
        'title': title, 'prompt': prompt, 'requestedTarget': 'muse-trial',
        'expectedGrantId': gid, 'live': False})
    assert blocked.status == 409, blocked.status
    friend.tap('#refresh-btn')
    with friend.expect_response(public + '/grants/' + gid + '/approve') as approval:
        friend.locator('#inbox-list button').filter(has_text='同意雙向授權').tap()
    assert approval.value.json()['grant']['status'] == 'active'
    if not synthetic:
        assert approval.value.json()['grant']['usable'] is False
        update()
        expect(owner.locator('.friend-panel')).to_contain_text('已同意，借用接單關閉')
        friend.locator('[data-tab=access]:visible').first.tap()
        expect(friend.locator('#grants-list')).to_contain_text('已同意，借用接單關閉')
        expect(friend.locator('#welcome-choices button:has-text("借用中")')).to_have_count(0)
        denied = friend.request.post(public + '/tasks', headers=headers, data={
            'title': title, 'prompt': prompt, 'requestedTarget': 'muse-trial',
            'expectedGrantId': gid, 'live': False})
        assert denied.status == 409, denied.status
        assert not errors, errors
        print('default isolation: both views closed, dispatch rejected')
        return
    friend.tap('#welcome-choices button:has-text("借用中")')
    assert friend.input_value('#dispatch-target-track input:checked') == 'muse-trial'
    friend.fill('#dispatch-form input[name=title]', title)
    friend.fill('#dispatch-form textarea[name=prompt]', prompt)
    expect(friend.locator('#loan-preview')).to_contain_text(prompt)
    mobile('dispatch')
    friend.check('#member-private')
    expect(friend.locator('#dispatch-btn')).to_be_disabled()
    friend.uncheck('#member-private')
    with friend.expect_response(lambda r: r.url == public + '/tasks' and r.request.method == 'POST') as sent:
        friend.tap('#dispatch-btn')
    assert sent.value.status == 201, sent.value.status
    tid = sent.value.json()['task']['taskId']
    expect(friend.locator('#tasks-list')).to_contain_text(title)
    mobile('tasks')
    print('pre-approval blocked, mutual grant and private guard verified')

    def masked():
        for path in ('/tasks', '/tasks/' + tid + '?inspect=1'):
            response = owner.request.get(api + path)
            assert response.ok and title not in response.text() and prompt not in response.text()
        assert response.json()['task']['redacted'] is True

    masked()
    reason = '排查借用任務執行異常原因'
    update()
    owner.locator('input[name=inspect-task][value="' + tid + '"]').tap()
    owner.fill('#inspect-reason', reason)
    check_owner('request')
    with owner.expect_response(api + '/inspections/request') as requested:
        owner.tap('[data-act=ask-inspection]')
    request = requested.value
    assert request.status == 201, request.status
    inspection = request.json()['inspection']
    assert inspection['status'] == 'pending_consent'
    path = '/inspections/' + inspection['inspectionId']
    assert owner.request.post(api + path + '/read', data={}).status == 409
    masked()
    expect(owner.locator('.friend-panel')).to_contain_text('等待朋友同意')
    expect(owner.locator('[data-act=read-inspection]')).to_have_count(0)
    friend.tap('.mob-nav [data-tab=inbox]')
    friend.tap('#refresh-btn')
    expect(friend.locator('#inbox-list')).to_contain_text(reason)
    mobile('notice')
    with friend.expect_response(public + path + '/respond') as consent:
        friend.locator('#inbox-list button').filter(has_text='同意限時查閱').tap()
    assert consent.value.json()['inspection']['status'] == 'active'
    update()
    with owner.expect_response(api + path + '/read') as read:
        owner.tap('[data-act=read-inspection]')
    opened = read.value.json()
    expect(owner.locator('#inspection-view')).to_contain_text(title)
    expect(owner.locator('#inspection-view')).to_contain_text(prompt)
    check_owner('read')
    assert opened['task']['title'] == title and opened['inspection']['readCount'] == 1
    reads = 1
    if desktop:
        # Simulate losing the authorization check without interrupting the friend session.
        owner.evaluate("""() => {
          window.realFetch = window.fetch;
          window.fetch = (url, opts) => {
            if (url === '/operator/api/members' && opts?.cache === 'no-store') {
              window.lostCheck = true;
              return Promise.reject(new TypeError('offline'));
            }
            return window.realFetch(url, opts);
          };
        }""")
        expect(owner.locator('#inspection-view')).to_be_hidden()
        assert owner.evaluate('window.lostCheck === true')
        expect(owner.locator('body')).not_to_contain_text(prompt)
        owner.evaluate('() => { window.fetch = window.realFetch; }')
        owner.tap('[data-act=read-inspection]')
        expect(owner.locator('#inspection-view')).to_contain_text(title)
        reads += 1
        print('lost authorization check clears content, explicit reopen required')
    friend.tap('.mob-nav [data-tab=access]')
    friend.tap('#refresh-btn')
    expect(friend.locator('#audit-list')).to_contain_text(f'已讀 {reads} 次')
    mobile('audit')
    with friend.expect_response(public + path + '/respond') as revoke:
        friend.locator('#audit-list button').filter(has_text='提前中止查閱').tap()
    assert revoke.value.ok
    expect(friend.locator('#audit-list button')).to_have_count(0)
    expect(owner.locator('#inspection-view')).to_be_hidden()
    expect(owner.locator('body')).not_to_contain_text(title)
    expect(owner.locator('[data-act=read-inspection]')).to_have_count(0)
    masked()
    assert owner.request.post(api + path + '/read', data={}).status == 409
    audit = friend.request.get(public + '/me').json()['audit']
    assert audit['chainValid'] and any(e.get('taskId') == tid for e in audit['entries'])
    owner.once('dialog', lambda dialog: dialog.accept())
    with owner.expect_response(api + '/grants/' + gid + '/revoke') as ended:
        owner.tap('[data-act=end-loan]')
    assert ended.value.ok
    expect(owner.locator('[data-act=end-loan]')).to_have_count(0)
    assert not errors, errors
    print('consent required, audited reads:', reads, 'revoked access blocked')


def run(browser, device, synthetic=True, check_tabs=None):
    script = fixture if synthetic else fixture.replace('handler.memberStore.verifyIsolation = () => true;', '')
    if not synthetic:
        assert 'verifyIsolation' not in script
    with tempfile.TemporaryDirectory() as tmp:
        proc = subprocess.Popen(['node', '--input-type=module', '-e', script], cwd=ROOT,
                                env={**os.environ, 'OMNIMUSE_TEST_DIR': tmp}, stdout=subprocess.PIPE)
        try:
            origin = json.loads(proc.stdout.readline())['origin']
            exercise(browser, device, origin, synthetic, check_tabs)
        finally:
            for context in browser.contexts:
                context.close()
            proc.terminate()
            proc.wait(timeout=5)


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.webkit.launch(headless=True)
        run(browser, pw.devices['iPhone 15'], synthetic=False)
        for width in (320, 390, 1280):
            print('width', width)
            run(browser, {**pw.devices['iPhone 15'], 'viewport': {'width': width, 'height': 790}})
        browser.close()
