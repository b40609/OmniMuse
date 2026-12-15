# Muse 非主力 24 小時試跑

只在已核可的一或兩個非主力 Muse 上執行。每個工作者各有一輪試跑和至多 21 件合成工作。雙工作者最多合計 42 件。核准人先核實帳號、費用、背景權限與工作區隔離。腳本只能比對核准名單、目錄和 Paperclip 回傳的身分，無法辨識供應商帳號是否為主力，也看不到私有 Muse 工具活動。停用其他派工來源，不以聊天補救樣本。

## 離線檢查

從本目錄執行。Windows 實測 Node 26.4.0。使用 Node 內建測試與 TypeScript 載入能力，無須 npm 安裝。

```powershell
$env:OMNIMUSE_UPSTREAM='D:/Projects/paperclip-lab/upstream'
node cli.mjs doctor
node --test *.test.mjs contract.mjs "$env:OMNIMUSE_UPSTREAM/scripts/smoke/muse-qualification-report.test.mjs"
```

`doctor` 核對核心版號 `89c6e38ad182962d6deb99f58580b822131316f2` 所對應的 5 個入口檔 SHA-256（換行統一為 LF），另列出 Linux 與 tsx 可用性。它沒有驗證整棵相依樹或遠端部署。僅跑 `node --test *.test.mjs` 不需要上游。獨立的 `contract.mjs` 在記憶體替換檔案、時鐘、登入和網路，載入釘版原生腳本與評分器。為涵蓋成功分支，測試資料模擬 live 欄位，沒有實帳效力，也不產生可提交的資格報告。

## WSL 執行契約

沿用已備妥的 [runtime](../runtime/run.sh) 和 [代理](../service/README.md)。在同一 WSL 發行版以專用非 root 使用者執行，使用 Windows 代理可見的同一份流量檔。以下均為範例路徑，現場要換成已核准值。

```sh
export OMNIMUSE_HOME=/mnt/c/private/omnimuse
export OMNIMUSE_DATA=/srv/omnimuse-data
export OMNIMUSE_UPSTREAM=/srv/omnimuse-bundle/repo
export OMNIMUSE_PRIVATE_ORIGIN=https://machine.tailnet.ts.net:18545
export PATH=/srv/omnimuse-bundle/node/bin:/usr/bin:/bin
node cli.mjs doctor
node cli.mjs health
```

- 全部路徑須為絕對路徑。`OMNIMUSE_HOME/traffic.jsonl` 由代理維護，Windows 端權限由服務負責。Linux 私有狀態根目錄為 `$OMNIMUSE_DATA/trial`，未指定 DATA 時用 `$OMNIMUSE_HOME/trial`。須在 Git 與上游之外，目錄 0700、檔案 0600、本人所有。建議用 WSL 原生磁碟保存狀態。試跑目錄不在 runtime 的資料庫備份清單，須獨立保留。
- 上游須具備完整 CLI 相依套件和 `cli/node_modules/tsx/dist/loader.mjs` 或 server 對應檔案，`doctor` 的 `linux`、`tsxLoader` 都應為 true。健康端點只讀 `http://127.0.0.1:18543/api/health`，要求 authenticated、ok，若有 commit 必須吻合。公網來源固定 `https://muse.omnikit.dpdns.org`。私網僅接受本人 Tailscale Serve HTTPS 來源，埠號 18545，無尾斜線。
- 只沿用同一執行身分、同一私網來源的原生 board 登入。保持 HOME 等於 OMNIMUSE_DATA，PAPERCLIP_HOME 及登入儲存路徑前後一致。監測器不接受憑證參數、不取用 Muse 或 Vault 憑證、不輸出原生子程序文字。缺少登入就停止。
- `node board-login.mjs probe` 離線驗證釘版 CLI 的挑戰請求。僅對該私網來源的 POST /api/cli-auth/challenges 補缺少的 Origin。正式首次登入需已核准開啟瀏覽器、本人可用的 xdg-open、有效私網 HTTPS 及 live 資料目錄，才執行 `node board-login.mjs --approved-browser-login`。本人在私網核准該公司 board 權限。未驗過的瀏覽器交接不可視為已登入。勿把核准連結貼到終端或聊天。
- 先保留已安裝 detector 的精確 hook ID 和腳本供事後核對。工作者需完成配對與獨立背景驗證，近期有 5 秒輪詢、沒有待答或未結工作。

在上述私有根目錄準備 `approved.json`。替換所有占位文字，單工作者只留 a。runnerRevision 要填真正受測執行器的 40 位小寫十六進位 Git SHA。

```json
{
  "runnerRevision": "<實際受測執行器 SHA>",
  "workers": [
    {"name":"a","approvedNonPrimary":true,"companyId":"<公司 UUID>","agentId":"<A 代理 UUID>","bindingId":"<A 綁定 UUID>","generation":1},
    {"name":"b","approvedNonPrimary":true,"companyId":"<公司 UUID>","agentId":"<B 代理 UUID>","bindingId":"<B 綁定 UUID>","generation":1}
  ]
}
```

## 操作

```sh
node cli.mjs preflight --approved-non-primary
node cli.mjs start --approved-non-primary
```

`preflight` 建立並鎖定本輪核准摘要及工作目錄，只讀健康、流量與兩邊原生 binding，不派工。`start` 會再次檢查，啟動原生資格試跑、派送樣本並持續前景監測。保持該程序執行。每輪只開一個監測程序，原生資格工具另有逐工作者檔案鎖。其他命令在相同環境使用，依狀況選用。

| 命令 | 效果 |
|---|---|
| `node cli.mjs watch --approved-non-primary` | 程序中斷後接回同輪，從開始時間重讀代理紀錄，不建立新試跑 |
| `node cli.mjs halt quota` | 已知額度告警，立即寫入整組停派標記。另接受 `blocked`、`intervention`。不撤權 |
| `node cli.mjs stop --approved-non-primary` | 一鍵停止新派工，逐一併行呼叫原生 stop 撤銷本輪 binding，另查原生狀態和資格收據。可重跑 |
| `node cli.mjs report --approved-non-primary` | 重新讀取伺服器與保留的收據，不建立任務或撤權。偵測器觀察登錄後再執行 |

`stop` 只作用於本輪已確認的 binding 與 qualification，不停止共用服務、不動 Serve、不刪任何既有資料或手動解除原生鎖。先留私網管理通道供撤權及查證。若啟動回覆遺失、鎖未釋放或只建立了其中一輪，保留原狀態並核對伺服器。已確認的一輪仍可執行 stop，缺證者列未驗。新試跑使用新的私有狀態位置，勿移除舊標記重派。

## 判讀

- 每 5 秒查本機健康與代理追加的 `{at,route,status}`。每分鐘保留摘要，狀態改變立即輸出至標準輸出與私有 `events.jsonl`。本機失敗、代理 5xx 或最近成功 signal 超過 15 秒就暫停。短斷線復線記錄 `lastOutageMs`。超過 60 秒、4xx、流量倒退、受阻、用量錯誤、待答、異常派送或干預會持續停派，保留到期撤權。402/429 表示額度或限流訊號，餘額不可得時一律標示 unavailable。
- 線上時約每分鐘調用原生 check，核對工作者與試跑、未結議題和已知 run。待處理工作阻擋後續採樣。送出前再檢查健康時效、停派標記、受派者、原生時段鍵與新增樣本。回覆遺失就停派保留原單，不自動重送。狀態在 `a/qualification.json` 和 `b/qualification.json`，拒絕共用 inode、連結、跨 binding 或 generation。隔離範圍限本機試跑目錄及伺服器所報身分。
- 伺服器固定 24 小時，第 6 小時起至第 9 小時前保留閒置。21 個合格時段，至少 20 件，已建樣本全數單次、無人提示、原生成功且有文件雜湊。逐件比對伺服器 assignment、run、issue 與時間序列。原生評分要求至少 2 小時健康閒置、至少 12,342 個觀測間隔、至少 90% 間隔不超過 7 秒、首尾或中途缺口不超過 60 秒。代理匿名流量不參與個別合格評分。
- 到期會自動停止並查證。提前 stop 也會撤權，缺完整觀測通常無法通過資格。到期及撤權後，依上游文件核對 `hooks.list({ include_disabled: true })`，確認原 ID 和腳本都不存在，再於原生設定登錄實際 UTC 觀察時間與不含秘密的證據雜湊。操作員觀察與工作者自報分開呈現，均無法代替獨立供應商證明。
- `serverZero` 只代表伺服器撤權、沒有在途工作或未解副作用、到期清理與偵測器證據齊全。`passed` 另要求原生合格、收據一致、未停派。`releaseQualified` 固定 false。遠端靜止未回報就列 unverified。撤權後的 signal 410、queries/commands 401、oauth/token 400 僅統計匿名觀測，不足以驗證特定舊授權，永遠不重播或主動測試舊憑證。
- 結束碼 1 表示前置條件或執行錯誤，2 表示健康、停止查證或資格未通過。0 按命令表示操作成功，不能當成全域歸零。原生 deadline 獨立於監測程序，應保留啟停輸出與狀態供主控驗收。

上游依據為 `doc/muse-personal-agent.md:89-111`、`scripts/smoke/muse-qualification.ts:77-213`、`scripts/smoke/muse-qualification-report.mjs:21-76`，以及 `server/src/modules/external-agents/muse.ts:333-349`。
