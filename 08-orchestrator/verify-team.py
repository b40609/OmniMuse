"""Replay synthetic native protocol checkpoints in the owner UI, without live dispatch."""
import sys
import os
from pathlib import Path
import subprocess

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent
STAGES = {
    'conflict': '核對結果不一致',
    'revision': '等待核對交件',
    'unverified': '數值一致，尚缺原件佐證',
    'contradicted': '原件與核對值不符',
    'final': '核對通過',
}


def exercise(browser, url, phase, width):
    page = browser.new_page(viewport={'width': width, 'height': 800}, is_mobile=width < 700,
                            has_touch=True, reduced_motion='reduce')
    page.set_default_timeout(6000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
    page.on('response', lambda res: errors.append(res.status) if res.status >= 400 else None)
    if width == 390:
        page.add_init_script("localStorage.setItem('omnimuse_owner_theme','dark')")
    label = STAGES[phase]
    tasks = page.request.get(url.replace('/orchestrator', '/api/tasks')).json()['tasks']
    parent = next(t for t in tasks if t.get('team'))
    page.goto(url, wait_until='networkidle')
    page.click('.nav-btn:visible[data-tab=home]')
    page.click('[data-act=go-tab][data-tab=tasks]:visible')
    page.locator('[data-act=select-task]').filter(has_text=parent['title']).first.click()
    flow = page.locator('.team-progress')
    expect(flow.locator('.team-check')).to_contain_text(label)
    expect(flow.locator('.team-branches summary')).to_have_count(2)
    expect(flow.locator('.team-branches summary').nth(1)).to_contain_text('核對值 · 520')
    if phase == 'conflict':
        expect(flow.locator('.team-branches summary').first).to_contain_text('核對值 · 500')
    else:
        expect(flow.locator('.team-branches summary').first).to_contain_text('第 2 版')
        expect(flow.locator('.team-branches')).not_to_contain_text('500')
    if phase == 'revision':
        expect(flow).to_contain_text('已交件 1 / 2')
    elif phase not in ('conflict', 'revision'):
        expect(flow.locator('.team-branches summary').first).to_contain_text('核對值 · 520')
    if phase != 'final':
        expect(flow.locator('[data-act=open-artifact]')).to_have_count(0)
        expect(flow).not_to_contain_text('等待主助理彙整')
        if phase == 'unverified':
            flow.locator('.team-reference summary').tap()
            field = flow.locator('textarea')
            send = flow.locator('[data-act=supply-reference]')
            field.fill('基本版\n每月 550 元')
            send.tap()
            expect(flow.locator('[role=alert]')).to_contain_text('一行原文')
            if width == 1280:
                field.fill('私人文件，基本版每月 550 元')
                with page.expect_response('**/reference') as saved:
                    send.tap()
                assert saved.value.ok
                expect(flow.locator('.team-check')).to_contain_text(STAGES['contradicted'])
                expect(flow.locator('textarea')).to_have_value('')
        elif phase != 'contradicted':
            expect(flow.locator('.team-reference')).to_have_count(0)
    else:
        flow.locator('.team-branches summary').first.tap()
        expect(flow.get_by_text('彙整引用 · 月費 520 元')).to_be_visible()
        flow.locator('[data-act=open-artifact]').tap()
        expect(page.locator('.document')).to_contain_text('基本版限一人，月費 520 元。')
        expect(page.locator('.document')).not_to_contain_text('500')
        if width == 320:
            page.locator('.segment-choice').first.tap()
            page.tap('[data-act=adopt-lines]')
            expect(page.locator('[data-act=copy-adopted]')).to_be_visible()
            page.reload(wait_until='networkidle')
            page.click('.nav-btn:visible[data-tab=artifacts]')
            page.locator('[data-act=select-artifact]').filter(has_text=parent['title']).first.click()
            expect(page.locator('[data-act=copy-adopted]')).to_be_visible()
            expect(page.locator('.document')).to_contain_text('月費 520 元')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert not errors, errors
    print(width, phase, label, flush=True)
    page.close()


if __name__ == '__main__':
    if len(sys.argv) == 1:
        run = subprocess.run(['node', '--test', '--test-name-pattern=Omi chat and web', 'members.test.mjs'],
                             cwd=ROOT, env={**os.environ, 'OMNI_VERIFY_TEAM_UI': '1'},
                             stdout=subprocess.PIPE, encoding='utf-8', timeout=320)
        print(run.stdout)
        run.check_returncode()
        for stage in STAGES:
            for width in (320, 390, 1280):
                assert f'{width} {stage} ' in run.stdout, (width, stage)
    else:
        phase, port = sys.argv[1:]
        assert phase in STAGES and os.environ.get('OMNI_VERIFY_TEAM_UI') == '1'
        url = f'http://127.0.0.1:{int(port)}/operator/orchestrator'
        with sync_playwright() as pw:
            browser = pw.webkit.launch(headless=True)
            for width in (320, 390, 1280):
                exercise(browser, url, phase, width)
            browser.close()
