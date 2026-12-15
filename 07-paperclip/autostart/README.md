# P0.5 Windows 開機自啟與健康巡檢（Autostart）

讓 `itri-pc` 重開機並登入後自動拉起：

1. Windows 側 Paperclip 守護（`service/cli.mjs start --serve --tunnel --allow-cleanup`）
2. 單一 WSL `omnimuse` 側 `resident-wake.sh watch`（以 `/usr/bin/flock` 鎖保護）

不改上游 Paperclip、不存明文密碼、不動既有排程（`OmiT3Autostart`、`OmniKeep Watchdog` 等）與既有 5 項 Tailscale Serve。

## 防重入與脫離 Job Object 設計

1. **Windows 具名 Mutex**：`ensure-resident.ps1` 依 `EnvFile` 路徑雜湊建立 `Local\OmniMuse-Autostart-<hash>` 鎖，並發呼叫直接安全跳過（`skipped-mutex`）。
2. **Paperclip 具名管道防重入**：先查 `service/cli.mjs status`；若 `running=true && ready=true` 直接跳過（`already-ready`）。僅在未啟動時以 `Win32_Process.Create`（`ShowWindow=0` 無黑窗）獨立拉起，完全脫離 Task Scheduler Job Object，避免排程 3 分鐘巡檢逾時連帶中止常駐服務。
3. **WSL `watch` 雙重單實例鎖**：先查 `pgrep -u omnimuse -f 'cli\.mjs watch --approved-wake'`，再驗 `flock -n /var/lib/omnimuse/wake/watch.lock`；僅在兩者皆未持有且 Paperclip 已就緒時，經 `Win32_Process.Create` 獨立拉起 `wsl.exe -e /sbin/runuser -u omnimuse -- /usr/bin/flock -n /var/lib/omnimuse/wake/watch.lock /var/lib/omnimuse/resident-wake.sh watch`。
4. **快照部署隔離**：`install` 時將 `ensure-resident.ps1` 複製到 `%LOCALAPPDATA%\OmniMuse\resident\autostart\`，避免 repo 切換分支影響排程執行。
5. **零敏感觀測日誌**：每次執行追加精簡 JSON 至 `%LOCALAPPDATA%\OmniMuse\resident\autostart.jsonl`（超過 1 MiB 自動輪替 `.1`），僅含時間、動作、PID 與就緒旗標，不印環境變數、憑證或密碼。

## 指令

~~~powershell
# 1. 唯讀預覽排程方案（零副作用）
pwsh -NoProfile -File 07-paperclip/autostart/manage-task.ps1 -Action plan

# 2. 無副作用乾跑（驗證偵測現有 Paperclip 與 WSL watch）
pwsh -NoProfile -File 07-paperclip/autostart/ensure-resident.ps1 -DryRun -Json

# 3. 安裝開機登入 + 每 5 分鐘自我修復巡檢排程（屬系統設定變更，須經確認）
pwsh -NoProfile -File 07-paperclip/autostart/manage-task.ps1 -Action install

# 4. 查詢排程與最近 5 筆巡檢紀錄
pwsh -NoProfile -File 07-paperclip/autostart/manage-task.ps1 -Action status

# 5. 安全一鍵撤除排程（僅移除 OmniMuseAutostart，不停現有服務）
pwsh -NoProfile -File 07-paperclip/autostart/manage-task.ps1 -Action uninstall
~~~

## 離線測試

~~~powershell
node --test 07-paperclip/autostart/autostart.test.mjs
~~~
