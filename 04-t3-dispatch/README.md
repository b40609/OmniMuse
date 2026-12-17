# 04-t3-dispatch：T3 主控協作（詳細版）

## 架構
Muse（VM）= 主控層：記憶、工具、查證、派工、追 open loop、驗收。
T3 Code（你的電腦）= 執行層：Claude/Gemini/GPT 等模型跑重推理與寫程式。
連線：Tailscale + SSH 金鑰。派工是表層，進階用法見 ADVANCED.md（對話索引/digest/steer/額度管理）。

## 檔案
- `dispatch.py`：派工入口。provider 輪替、quota 冷卻、實際 model 驗證、Fast 期限守衛
- `t3_ssh.py`：經 SSH 讀 thread list/show（VM 端解析，避免 PowerShell UTF-8 問題）
- `sync_t3_index.py` + `export_t3.py`：全對話同步成本地 SQLite index
- `poll_itri.py`：執行機狀態輪詢（在線/網路模式/repo 狀態）
- `ssh_proxy.py`：Tailscale proxy 連線輔助
- `T3-COLLAB.md`：協作規則；`ADVANCED.md`：進階用法

## 安裝
1. 檔案放 `~/workspace/pc-link/`，placeholder IP/帳號換成你的
2. VM 加入 Tailscale tailnet；SSH 公鑰加到執行機 authorized_keys
3. 執行機 T3 Code 設登入自啟（排程任務，互動式），重開機自動回來
4. 派工一律走 dispatch.py，project 用路徑不用名字；指定廠商用 --provider/--model
5. 首次接線先跑全對話 digest，了解用戶專案與 open loops 再開始派工

## 派工交接與補收

自動輪替時，同一帳號回報額度不足或停用後，本次不再用另一個模型重試該帳號。額度紀錄採較晚的恢復時間，支援天、時、分、秒。所有候選都在冷卻時，直接回報 `all_providers_cooling_down`，不建立新對話。手動指定帳號不參與自動輪替。

升級時將 `dispatch.py` 和 `poll_itri.py` 放在 VM 同一目錄，保留現場主機、路徑和供應商設定。沿用 VM 的定期輪詢。離線或暫停期間不連執行端，下次恢復輪詢再查。只更新派工入口、沒有執行輪詢時，台帳會留存，但不會自動補收。

- 前景仍輸出 JSON，成功回傳 0，其他回傳 1。每次派工有獨立的 `dispatchId`。只有同一 `threadId`、`runId` 的明確完成狀態、非空回覆與相符的 provider 和 model 才能成功。等待、缺識別碼或 1,800 秒到期都不得當作完成，主控收到 `pending: true` 時勿重派。
- `poll_itri.py` 的 `dispatchJobs` 或 `dispatch.py --reconcile` 列出未結案項目。依事件的 `path` 讀取 `dispatch-state.json` 旁的 `dispatch-jobs/<dispatchId>.json`。回覆只存台帳和執行端檢查點，不寫入輪詢紀錄。主控按派工和輪次識別碼去重。
- `pending` 持續追蹤。逾時後收回的結果進入 `ready`。主控讀取 `result.reply` 和 `result.followups`、驗收並記錄後，才用 `dispatch.py --ack <dispatchId>` 關閉。一般前景直接交付的結果記為 `closed`。確認前保留兩端檔案，補收不會再次啟動 T3。
- `runStatus` 表示 T3 執行狀態。回覆以「【卡住】」「【等你決定】」「【進行中】」開頭時，主控需追蹤到處理完畢才確認。後續背景命令的回報各自保留 `runId`，遇到新使用者輪次即停止歸入原任務。歷史查詢使用本機 T3 投影的唯讀連線，無法核對時保留待查。
- 新版只會為新派工建立台帳。啟動回應若未提供識別碼，會標記待查，不能由對話最後一則訊息推測結果。

## 警告
多隻 Muse 同時派工會撞同一批模型額度、冷卻紀錄不互通。指定一隻主派工者。
