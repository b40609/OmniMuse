# 08-orchestrator：OmniMuse Orchestrator 核心調度層（P1 MVP）

零改上游 Paperclip `client.py`、零付費、零新增對外連接埠。將 `04-t3-dispatch` 與 `07-paperclip/wake/` 收束在同一套可稽核的任務台帳、路由規則、安全交接守衛與白名單記憶切片之下。

## 核心設計（對齊 P0-A／P0-B 藍圖）

1. **獨立雙入口（主 Muse 離線仍可控）**：
   - **CLI**：`node 08-orchestrator/cli.mjs ...`
   - **私網 Web 調度台**：掛載於既有 Tailscale Serve `:18545` 之 `GET /operator/orchestrator` 與 `/operator/api/*`（嚴格受 `Tailscale-User-Login` + `X-Forwarded-For` + 寫入 `Origin` 檢查保護；公網 `18546` 一律 `404 no-store`）。即使 Paperclip 上游暫時未就緒，仍可查詢台帳、一鍵緊急暫停、確認停止與審核交接。
2. **確定性路由與防額度撞車**：
   - 程式碼／測試／repo 類任務 → `t3`（單一派 T3 出口並發閘門）
   - 背景查證／非敏感雜務 → 預設分派 `muse-trial`（非主力麻糬，走 Paperclip `backlog` ＋ 自動門鈴喚醒）
   - 個人脈絡／決策確認／跨工具協調 → 留給 `omi`（主力 Omi，且絕不自動降級外洩至非主力）
3. **Attempt 隔離與安全交接三態守衛**：
   - 同一任務沿用單一 `taskId`，每次指派建立獨立 `attemptId`（`#a1`、`#a2`…）；遲到的舊回報只更新原 attempt，絕不覆寫新 attempt。
   - 供應商額度狀態嚴分 `unknown` / `available` / `exhausted`（未知不猜百分比），與自訂每日上限分開紀錄。
   - 停止狀態三態：`stop_requested`、`stop_confirmed`、`stop_unknown`。僅當原嘗試尚未開工（`queued`），或明確 `stop_confirmed` 且無不確定外部副作用且進度可分享、目標授權有效與預算充足時，才核准交接。
4. **白名單中央記憶切片**：
   - 僅讀取顯式登記在 `memory-sources.json` 之 `.md`/`.txt` 路徑，自動拒絕 `..` 與 `.env`/`.auth`/密碼／憑證／門鈴檔名。
   - 按 Markdown 段落與關鍵字切出最小必要片段附帶 `path:startLine-endLine`；預留 `withSingleInferenceSlot` 單槽互斥鎖，不搶 OmniKeep 本機模型槽。

## 常用指令

~~~powershell
# 查詢總覽（含選用 --probe-live 探測 WSL wake）
node 08-orchestrator/cli.mjs status

# 唯讀試算路由與白名單記憶切片
node 08-orchestrator/cli.mjs route --title "修復單測" --prompt "修正 wake.test.mjs 斷言" --project OmniMuse --project-path C:/Users/user/Desktop/OmniMuse

# 建立任務（預設安全入台帳；加 --live 才真實寫入 Paperclip backlog 或 T3）
node 08-orchestrator/cli.mjs submit --title "背景資料整理" --prompt "彙整本週重點" --project OmniMuse

# 安全交接流程：要求停止 -> 確認停止 -> 核准交接
node 08-orchestrator/cli.mjs stop-request <taskId> <attemptId> --reason quota-429
node 08-orchestrator/cli.mjs stop-confirm <taskId> <attemptId>
node 08-orchestrator/cli.mjs handoff <taskId> --to omi --reason mochi-exhausted

# 同步 Paperclip 遠端進行中／已完成狀態與結果文件摘要回台帳
node 08-orchestrator/cli.mjs sync

# 緊急全域暫停 / 恢復
node 08-orchestrator/cli.mjs pause maintenance
node 08-orchestrator/cli.mjs resume
~~~

## 離線與整合測試

~~~powershell
node --test 08-orchestrator/orchestrator.test.mjs 08-orchestrator/native/native.test.mjs
~~~

## 去 Paperclip 原生協定（階段 N1）

詳見 [OmniMuse Native Muse 協定](native/README.md)（零 Paperclip、零 PostgreSQL、零 WSL，完整繼承 OAuth2 PKCE、無憑證 `signal`、`410` 撤權拆鉤、獨立背景挑戰、提問接續與 SHA-256 校驗）。
