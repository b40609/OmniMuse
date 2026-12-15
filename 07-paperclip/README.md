# Paperclip × Muse 常駐服務

Windows 負責兩個回送代理、Tailscale Serve 和 Cloudflare Tunnel。WSL 負責 Paperclip、PostgreSQL 和非主力試跑。上游固定在 `89c6e38ad182962d6deb99f58580b822131316f2`。本目錄不包含上游、帳號、部署授權或資料庫。

## 本機驗收

在本目錄使用 Windows PowerShell、Node 26、Python 3 與 Playwright 的 Chromium、WebKit。先備妥 WSL Linux x64 套件。套件根目錄需有 `node/bin/node`（Node 24）、`repo/`（上游含 pnpm 相依、server/omni-tsconfig.json、ui/dist、embedded-postgres 18.1.0-beta.16）及 `artifact/package/dist/vendor/paperclip-runner/bin/linux-x64/paperclip-runnerd`。執行帳號必須有讀取權限。

~~~powershell
$env:OMNIMUSE_UPSTREAM='D:/Projects/paperclip-lab/upstream'
$env:OMNIMUSE_BUNDLE='/var/tmp/omnimuse-p0.CvoEkc' # 這台測試機的 WSL 路徑
$env:OMNIMUSE_TEST_PYTHON='python'
$env:OMNIMUSE_TEST_SLOW='1'
node --test service/*.test.mjs trial/*.test.mjs trial/contract.mjs wake/*.test.mjs "$env:OMNIMUSE_UPSTREAM/scripts/smoke/muse-qualification-report.test.mjs"
node runtime/smoke.mjs --browser
~~~

## 跨喚醒派工橋接（實用模式）

個人 Muse 雲端 VM 採按需喚醒、閒置停機模式，直接使用 Paperclip `todo` 派單會在未接單約 20 分鐘後鎖成 `blocked`。改採 [跨喚醒派工橋接](wake/README.md) 將任務置於 `backlog`，於監測到 `traffic.jsonl` 喚醒訊號時以原生 CAS API 逐件晉升為 `todo`，零改上游並維持單一併發。

## Windows 開機自啟（P0.5）

提供 [Windows 開機自啟與健康巡檢](autostart/README.md)（`autostart/manage-task.ps1` + `autostart/ensure-resident.ps1`），以登入互動式工作排程（無明文密碼）與每 5 分鐘自我修復巡檢，獨立拉起 Paperclip 守護與單一 WSL `resident-wake.sh watch`。

整合測試需空出 18543、18544、18546、18549。它以 WSL nobody 在新的 `/var/tmp/omnimuse-local-*` 初始化資料庫，以臨時 HTTPS 模擬本人入口。通過條件含壓縮內容逐位比對、預設 Python UA、公司登入、停機冷備份與重啟。測試保留隔離資料，未啟動對外服務。請勿拿測試帳號、目錄或短期套件上線。

## 正式環境順序

1. 核准後以 WSL 非特權帳號 `omnimuse` 準備專用套件和全新資料目錄。設定 `OMNIMUSE_BUNDLE`、`OMNIMUSE_DATA` 為不同的 Linux 原生絕對路徑，資料目錄須為本人所有、0700。設定 Windows 本人獨用的 `OMNIMUSE_HOME`、固定 `OMNIMUSE_PRIVATE_ORIGIN` 和 [入口設定](service/README.md)。勿設定測試模式。首次單獨執行 `node runtime/start.mjs`，只對這次程序安全注入 `OMNIMUSE_OPERATOR_PASSWORD`（至少 16 字元）。等待 ready，關閉 stdin，確認正常退出。後續守護程序環境不帶該值。
2. 只讓已核准的固定 Tunnel 將 `muse.omnikit.dpdns.org` 導向 127.0.0.1:18546，其他主機拒絕。從 Windows 執行 `node service/cli.mjs start --serve --tunnel`，依試跑撤權契約在開機前確認是否需要 `--allow-cleanup`。此指令啟動背景守護，沒有安裝開機排程。
3. **配對前**執行 `python runtime/check-edge.py`，不可帶 `--local`。須有 Cloudflare 回應、正確 issuer、S256、metadata 200、管理與 UI 皆拒絕且全程 no-store。任何一項失敗都先停止配對。
4. 手機以本人 Tailscale 連線開啟私網來源的 `/operator`，登入後只配對核准的非主力 Muse。完成獨立背景挑戰，確認 5 秒訊號與零待辦。依 [試跑手冊](trial/README.md) 登入原生 CLI、核對身分與核准清單，再依序跑 preflight 和 start。滿 24 小時且逐項通過才評估主力。
5. 先保留雙入口完成試跑 stop、report 與偵測器移除查證，再用 `node service/cli.mjs stop` 停服務。停機後 `node runtime/start.mjs backup` 會在資料目錄 backups 下建立含敏感設定的冷備份並回報 SHA-256。另保管試跑目錄。雲端資源與原生登入須分開管理。
