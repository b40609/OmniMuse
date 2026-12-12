# T3 協作方式（複製到新帳號）

## 架構
- Omi（Muse VM）= 主控層：記憶、工具、查證、派工、追 open loop、驗收證據。裸智力低於 T3 模型（Muse Spark 1.3，BenchLeader 67.6），智力任務派出去，不自己硬做、不給笨規劃。
- itri-pc（<你的Tailscale IP>，Tailscale）= 執行層：T3 Code 跑 Claude/Gemini/GPT。Wi-Fi=外網、乙太網路=工研院內網；內網模式 agent 自動暫停、絕不橋接內網資料出。已設登入自啟 OmiT3Autostart。
- 連線：VM 經 Tailscale proxy 以 SSH（金鑰 ~/.ssh/omi-pc-link）連 itri-pc；pc-link/ 內含 dispatch.py、t3_ssh.py、poll_itri.py、ssh_proxy.py、collector。

## 派工規則（AGENTS.md 有完整版）
- 一律走 dispatch.py，禁止直接 t3 thread start。project 用路徑（如 C:\dev\CatOS），不用名字。
- 預設輪替：Antigravity Opus 5.5 → Sonnet 5.5 → Codex gpt-6.3-astra high+Fast（Business 方案 2026-12-30 前 priority 免費，之後自動 default）。指定廠商用 --provider/--model，派後驗證實際 provider/model。
- 派工只給：目標、現況/證據、硬限制、交付與驗收。不寫步驟、不教模型做事。
- quota/limit 回覆=失敗並輪替；Third-party quota 重置 90–140 小時，記冷卻到期前不再派該帳號；一個帳號同時最多一條重任務；同一任務失敗先確認前一條死了再重派。
- 驗收只抓流程與證據，不用 Omi 判斷覆蓋更強模型；有疑慮派異家審查。
- 裸 UUID = T3 thread ID，直接 t3 thread send 溝通，先查 index 確認標題。

## 新帳號要重做的接線（複製包帶不走）
1. 新 VM 加入 Tailscale tailnet（KAI 授權）。
2. 新 VM 產生 SSH 金鑰，公鑰加到 itri-pc 的 authorized_keys（需 KAI 在 itri-pc 執行一次或由既有 Omi 代加）。
3. pc-link 腳本已在包內，還原到 ~/workspace/pc-link/ 即可；known_hosts 首次連線 accept-new。
4. T3 對話 index 在新 VM 重建（sync_t3_index.py），舊 index 不複製。
5. dispatch 冷卻狀態（dispatch-state）在各 VM 本地，不同步。

## 多隻 Muse 帳號共用 itri-pc 的警告
- 多個 Omi 同時派工會撞同一批 Agy/Codex 額度帳號，且各 VM 冷卻紀錄不互通，容易重複派工、quota 誤判。
- 建議：指定一隻主帳號當唯一派工者，其他帳號只查證/討論；或派工前先在主對話確認沒有同任務在跑。
