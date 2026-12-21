"""Private workspace, revocable context and a browser-to-browser encrypted transfer."""

import os
import runpy
import secrets
import subprocess
import tempfile
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
base = runpy.run_path(str(HERE / "verify-p1.py"))
HARNESS = base["HARNESS"].replace(
    "  console.log(origin);",
    """  if(process.env.P4_FIXTURE==='first') {
      const {binding}=handler.nativeStore.createPairing({workerId:'omi'});
      const store = new BrainSnapshotStore(process.env.OMNIMUSE_TEST_DIR+'/brain-snapshots.json');
      const demoFile=content=>({exists:true,content,bytes:Buffer.byteLength(content),sha256:hashFile('sha256').update(content).digest('hex')});
      store.saveSync(binding.bindingId,{vmId:'fixture',files:{
        'SOUL.md':demoFile('舊版個性：只給重點'),
        'IDENTITY.md':demoFile('Name: Demo'),
        'MEMORY.md':demoFile('保留資料\\n待移除偏好'),
        'config/skills.yaml':demoFile('skills:\\n  - name: quote-check-v1\\n    enabled: true\\n  - name: quote-check-v2\\n    enabled: true\\n')
      }});
      store.saveSync(binding.bindingId,{vmId:'fixture',files:{
        'SOUL.md':demoFile('用繁體中文回答'),
        'IDENTITY.md':demoFile('Name: Demo'),
        'MEMORY.md':demoFile('保留資料\\n待移除偏好'),
        'config/skills.yaml':demoFile('skills:\\n  - name: quote-check-v1\\n    enabled: true\\n  - name: quote-check-v2\\n    enabled: true\\n')
      }});
    }
    console.log(origin);""",
)


HARNESS = "import {createHash as hashFile} from 'node:crypto';import {BrainSnapshotStore} from './native/gadget-brain.mjs';\n" + HARNESS


@contextmanager
def workspace(label):
    with tempfile.TemporaryDirectory(prefix="omnimuse-p4-") as tmp:
        proc = subprocess.Popen(
            ["node", "--input-type=module", "-e", HARNESS],
            cwd=HERE,
            env={**os.environ, "OMNIMUSE_TEST_DIR": tmp, "P4_FIXTURE": label},
            stdout=subprocess.PIPE,
            text=True,
        )
        try:
            yield proc.stdout.readline().strip()
        finally:
            proc.terminate()
            proc.wait()


def walk(browser, device, origin, new):
    errors = []
    first = browser.new_page(**device, color_scheme="dark")
    second = browser.new_page(**device, color_scheme="light")
    secret = secrets.token_urlsafe(24)
    for page in (first, second):
        page.set_default_timeout(6500)
        page.on(
            "console", lambda m: errors.append(m.text) if m.type == "error" else None
        )
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on(
            "response",
            lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None,
        )
        page.on("requestfailed", lambda r: errors.append(r.failure))
        page.on(
            "request",
            lambda r: (
                errors.append("secret sent") if secret in (r.post_data or "") else None
            ),
        )

    def assistant_tool(page, selector):
        page.click('.nav-btn:visible[data-tab="muse"]')
        page.click(".asst-head-menu > summary")
        page.click(".asst-head-menu " + selector)

    def layout(page):
        for width in [320, 393, 728, 1280]:
            page.set_viewport_size({"width": width, "height": 800})
            m = base["metrics"](page)
            assert (
                m["overflow"] <= 0
                and m["minInputFont"] >= 16
                and m["minTouchHeight"] >= 44
            ), m
        page.set_viewport_size(device["viewport"])

    def click(page, act):
        page.locator(f'[data-act="{act}"]').first.click()

    def change(act, selector=None):
        button = first.locator(selector or f'[data-act="{act}"]').first.element_handle()
        with first.expect_response("**/api/desk") as req:
            button.click()
        assert req.value.ok, req.value.text()
        button.wait_for_element_state("hidden")

    def submit(text):
        if not first.locator("#main-composer-input").count():
            first.click('[data-act="open-composer"]:visible')
        first.fill("#main-composer-input", text)
        with first.expect_response(
            lambda r: r.url.endswith("/api/tasks") and r.request.method == "POST"
        ) as req:
            first.click("#composer-submit-btn")
        assert req.value.ok, req.value.text()
        first.wait_for_selector(".drawer-scrim", state="detached")

    api = origin + "/operator/api/"
    assert first.request.post(origin + "/fixture/ready").ok
    first.goto(origin + "/operator/orchestrator", wait_until="networkidle")
    first.click('.nav-btn:visible[data-tab="muse"]')
    first.click(".main-muse .asst-more > summary")
    limits=first.locator('.main-muse .inline-details').filter(has=first.locator('[data-act="save-limit"]'))
    limits.locator('summary').click()
    limits.locator('input[type="number"]').fill("35")
    with first.expect_response("**/api/native/limit") as quota:
        click(first, "save-limit")
    assert quota.value.ok
    first.locator('.main-muse summary:has-text("/ 35 件")').wait_for(state="attached")
    if not first.locator(".main-muse .asst-more").evaluate("el => el.open"):
        first.click(".main-muse .asst-more > summary")
    first.wait_for_selector('.main-muse summary:has-text("/ 35 件")')
    first.click('.nav-btn:visible[data-tab="home"]')
    submit("核對合成報價")
    assert first.request.get(api + "tasks").json()["tasks"][0]["status"] == "queued"
    assert first.request.post(origin + "/fixture/done").ok
    first.reload()
    click(first, "open-artifact")
    first.locator(".seg-chk").first.check()
    click(first, "learn-from-artifact")
    picked = first.input_value("#brain-learn-detail")
    assert "USD 50" in picked and "未列稅額" not in picked
    click(first, "brain-save-practice")
    first.wait_for_selector("#brain-learn-detail", state="detached")
    click(first, "adopt-lines")
    first.wait_for_selector("text=已採用（1 段）")
    first.evaluate("""Object.defineProperty(navigator, 'clipboard',
      {value:{writeText:async text=>{window.selectedCopy=text}}, configurable:true})""")
    click(first, "copy-adopted")
    assert first.evaluate("window.selectedCopy") == first.locator(".paragraph .reading").first.text_content()
    first.click('[data-act="artifact-sub"][data-val="share"]')
    first.fill("#ref-project-input", "甲案")
    change("promote-ref")
    assistant_tool(first, "[data-sheet=desk]")
    for key in ("transfer", "plans", "references", "rules", "privacy"):
        first.click(f'.settings-index [data-section="settings-{key}"]')
        assert first.locator(f"#settings-{key}-section").evaluate(
            "e => e.getBoundingClientRect().top < innerHeight - 70 && e.getBoundingClientRect().bottom > 0"
        ), key
    ref = first.locator(".flat-row").filter(
        has=first.locator('[data-act="desk-track-ref"]')
    )
    assert "USD 50" in ref.inner_text() and "未列稅額" not in ref.inner_text()
    change("desk-track-ref")
    first.wait_for_selector('[data-act="desk-toggle-track"]')
    first.fill("#desk-rule-val", "先列結論")
    change("desk-add-rule")
    first.wait_for_selector("text=先列結論")
    first.fill("#desk-plan-proj", "甲案")
    first.fill("#desk-plan-title", "年度預算")
    first.fill("#desk-plan-steps", "核價\n決定採購")
    change("desk-add-plan")
    first.fill(".plan-note", "已核對")
    change("desk-step", '[data-act="desk-step"]:not([data-ref=""])')
    first.wait_for_selector('[data-act="desk-step"][data-index="1"]')
    layout(first)
    click(first, "close-sheet")
    first.click(".nav-btn:visible[data-tab=home]")
    if not first.locator("#main-composer-input").count():
        first.click('[data-act="open-composer"]:visible')
    first.click("#composer-preview-details > summary")
    first.fill("#composer-project", "甲案")
    click(first, "preview-desk")
    first.wait_for_selector("#workspace-preview")
    preview = first.inner_text("#workspace-preview")
    assert "先列結論" in preview and "USD 50" in preview and "未列稅額" not in preview
    assert "個人偏好 · 格式 · 先列結論" in preview and "正式參考" in preview
    first.fill("#composer-once", "只列差異")
    click(first, "preview-desk")
    first.wait_for_selector('#workspace-preview:has-text("僅限本次")')
    override = first.inner_text("#workspace-preview")
    assert "先列結論" not in override and "只列差異" in override and "USD 50" in override
    first.fill("#composer-once", "")
    click(first, "preview-desk")
    first.wait_for_selector('#workspace-preview:has-text("先列結論")')
    assert "只列差異" not in first.inner_text("#workspace-preview")
    layout(first)
    submit("檢查第二項")
    assistant_tool(first, "[data-sheet=desk]")
    change("desk-pause-ref")
    assert "已暫停" in ref.inner_text()
    assert "影響 1 件工作、1 個計畫" in ref.inner_text()
    change("desk-ack")
    first.wait_for_selector("text=追蹤中")
    assert first.request.post(
        api + "routines",
        data={
            "name": "合成例行檢查",
            "prompt": "核對預算",
            "requestedTarget": "omi",
            "schedule": {"type": "interval", "intervalMinutes": 30},
        },
    ).ok
    first.get_by_text("移機前管理執行端", exact=True).click()
    first.once("dialog", lambda d: d.accept())
    lock_button = first.locator('[data-act="desk-freeze"]').element_handle()
    with first.expect_response("**/api/transfer") as freeze:
        click(first, "desk-freeze")
    assert freeze.value.ok
    lock_button.wait_for_element_state("hidden")
    old = first.request.get(api + "routines").json()["routines"]
    assert old[0]["transferLocked"] and not old[0]["enabled"]
    first.fill("#desk-backup-secret", secret)
    with first.expect_download(timeout=12000) as dl:
        with first.expect_response("**/api/transfer") as download:
            click(first, "desk-export-backup")
        assert download.value.ok, download.value.text()[:100]
        first.wait_for_selector(".alert-banner.danger, .toast-live:has-text('已下載')")
        if first.locator(".alert-banner.danger").count():
            raise AssertionError(first.inner_text(".alert-banner.danger"))
    path = dl.value.path()
    assert b"USD 50" not in path.read_bytes()
    second.goto(new + "/operator/orchestrator", wait_until="networkidle")
    second.click('[data-act="onboard-choice"][data-val="explore"]')
    click(second, "dismiss-onboarding")
    assistant_tool(second, "[data-sheet=desk]")
    transfers = []
    second.on("request", lambda r: transfers.append(r.method)
              if r.url == new + "/operator/api/transfer" and r.method == "POST" else None)
    second.set_input_files("#desk-restore-file", path)
    second.fill("#desk-restore-secret", secrets.token_urlsafe(24))
    second.once("dialog", lambda d: d.accept())
    click(second, "desk-import-backup")
    second.wait_for_selector('.alert-banner.danger:has-text("還原失敗")')
    assert not transfers
    assert "先列結論" not in second.inner_text("main")
    second.set_input_files("#desk-restore-file", path)
    second.fill("#desk-restore-secret", secret)
    second.once("dialog", lambda d: d.accept())
    with second.expect_response("**/api/transfer", timeout=12000) as restored:
        click(second, "desk-import-backup")
    assert restored.value.ok, restored.value.text()
    assert transfers == ["POST"]
    second.wait_for_selector('#desk-mode-current:has-text("只讀")')
    assert "先列結論" in second.inner_text("main")
    assert "還原的成果 · 核對合成報價" in second.inner_text("main")
    assert "休眠中" in second.inner_text("main")
    assert not second.request.get(new + "/operator/api/tasks").json()["tasks"]
    assert not second.request.get(new + "/operator/api/routines").json()["routines"]
    layout(second)
    assert second.request.post(new + "/fixture/rebind").ok
    second.reload(wait_until="networkidle")
    assistant_tool(second, "[data-sheet=desk]")
    restore = '[data-act="desk-accept"][data-sole="1"]'
    second.once("dialog", lambda d: d.accept())
    with second.expect_response("**/api/transfer") as req:
        second.click(restore)
    assert req.value.ok, req.value.text()
    second.wait_for_selector(restore, state="detached")
    copied = second.request.get(new + "/operator/api/routines").json()["routines"]
    assert len(copied) == 1 and not copied[0]["enabled"]
    assert copied[0]["expectedBindingId"] != old[0]["expectedBindingId"]
    assert not second.request.get(new + "/operator/api/tasks").json()["tasks"]
    assistant_tool(first, "[data-tab=brain]")
    assert picked in first.inner_text("main")
    first.click('[data-kind="identity"]')
    first.fill("#identity-name", "小禾")
    first.click('[data-kind="identity-name"]')
    first.wait_for_selector('.diff-keep:has-text("Name: Demo")')
    first.wait_for_selector('.diff-add-box:has-text("Name: 小禾")')
    click(first, "close-brain-drawer")
    first.click('[data-kind="memory"]')
    first.get_by_text("忘記指定的一行原生記憶",exact=True).click()
    first.click('[data-kind="forget-line"][data-line="2"]')
    first.wait_for_selector('.diff-keep:has-text("待移除偏好")')
    assert "待移除偏好" not in first.locator(".drawer-panel textarea").input_value()
    click(first, "close-brain-drawer")
    first.click('[data-kind="promote-skill"]')
    first.wait_for_selector('.diff-add-box:has-text("SKILL.md")')
    click(first, "close-brain-drawer")
    assert "已產生指令 · 待確認" in first.inner_text("main")
    assert "已安裝生效" not in first.inner_text("main")
    click(first, "practice-draft")
    first.wait_for_selector("#composer-submit-btn")
    with first.expect_response(
        lambda r: r.url.endswith("/api/tasks") and r.request.method == "POST"
    ) as practice_task:
        first.click("#composer-submit-btn")
    assert practice_task.value.ok, practice_task.value.text()
    first.wait_for_selector(".drawer-scrim", state="detached")
    assistant_tool(first, "[data-tab=brain]")
    first.wait_for_selector("text=已使用 1 次")
    first.click('[data-kind="agents"]')
    first.wait_for_selector('[data-kind="skill-dedupe"]')
    first.click('[data-kind="skill-dedupe"]')
    first.wait_for_selector('.diff-keep:has-text("quote-check-v1")')
    click(first, "close-brain-drawer")
    first.click('[data-kind="backups"]')
    backup_details = first.locator('.drawer-panel details')
    backup_details.last.locator('summary').click()
    backup_details.last.locator('[data-act="brain-read-file"][data-path="SOUL.md"]').click()
    first.wait_for_selector('[data-kind="restore-file"]')
    first.click('[data-kind="restore-file"]')
    first.wait_for_selector('.diff-keep:has-text("用繁體中文回答")')
    first.wait_for_selector('.diff-add-box:has-text("舊版個性：只給重點")')
    first.once("dialog", lambda d: d.accept())
    with first.expect_response(
        lambda r: r.url.endswith("/api/tasks") and r.request.method == "POST"
    ) as restore_req:
        click(first, "brain-send")
    assert restore_req.value.ok, restore_req.value.text()
    restore_body = restore_req.value.request.post_data_json
    assert restore_body["brainChange"]["path"] == "SOUL.md"
    click(first, "close-brain-drawer")
    first.click('[data-kind="soul"]')
    first.click('[data-pack="verify-first"]')
    first.wait_for_selector('.diff-keep:has-text("用繁體中文回答")')
    assert "已套用" not in first.inner_text("main")
    with first.expect_response(
        lambda r: r.url.endswith("/api/tasks") and r.request.method == "POST"
    ) as update:
        click(first, "brain-send")
    assert update.value.ok, update.value.text()
    body = update.value.request.post_data_json
    assert body["expectedBindingId"] and not body["allowSharing"] and not body["includeMemory"]
    assert "SOUL.md" in body["prompt"]
    first.wait_for_selector('[data-act="brain-send"]:disabled')
    assert not errors, errors
    print(
        "P4 OK · WebKit",
        browser.version,
        "· 2 isolated workspaces, 4 widths, rule, adoption, learning, native name and forget previews, private update, impact, milestone, tracking, encrypted restore, 0 errors",
    )


if __name__ == "__main__":
    with workspace("first") as origin, workspace("new") as new, sync_playwright() as p:
        browser = p.webkit.launch(headless=True)
        walk(browser, p.devices["iPhone 15"], origin, new)
        browser.close()
