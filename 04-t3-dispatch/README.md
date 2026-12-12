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

## 警告
多隻 Muse 同時派工會撞同一批模型額度、冷卻紀錄不互通。指定一隻主派工者。
