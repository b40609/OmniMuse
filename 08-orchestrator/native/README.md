# OmniMuse Native Muse 協定（階段 N1：零 Paperclip、零 PostgreSQL、零 WSL）

以純 Node.js 26 內建模組實作完整的 Meta Muse 雙向連線協定，繼承 Paperclip `v9` 經實機驗證的 8 大安全與可靠性設計，同時徹底移除 PostgreSQL 18、WSL 跳板與 130+ 支企業 SaaS 雜項路由。

## 繼承的 8 項核心防線

1. **雙層分離**：無憑證公開 `GET /api/omnimuse/v1/signal`（只帶 `X-OmniMuse-Binding`，回傳不透明 `sha256:...`）vs 受 OAuth2 Bearer 保護的 `POST /poll` 與 `POST /commands`。
2. **標準 OAuth2 PKCE (S256) ＋ 即時撤權**：`metadata` / `register` / `authorize` / `token`（15 分鐘 Access ＋ 30 天輪換 Refresh ＋ 重放自動吊銷整筆 Grant）/ `revoke`；撤權瞬間受保護端點回 `401`、公開 `signal` 回 `410 Gone` 觸發 `detector.sh` 自動 `disable_after_run`。
3. **強冪等鍵 ＋ 世代隔離（`generation` Fencing）**：所有指令強制 `--key`；同 key 同內容回傳快取結果、同 key 異內容回 `409 Conflict`；重配對自動 `generation + 1` 封鎖舊世代。
4. **獨立背景就緒挑戰**：配對完成後必須由下一次 5 秒 hook 獨立喚醒完成 `challenge.confirm`，才轉為 `ready`。
5. **結構化提問與原任務接續**：工作者可發 `task.ask`（出現在調度台「待你拍板收件匣」），未回答前拒接提前完成；本人答覆後以原 `taskId` / `attemptId` 接續完成。
6. **精確停止邊界與整樹凍結**：支援父子任務樹一鍵凍結（`freeze-tree`）與精確 `stopNonce` 之 `worker.quiescent` 確認，保留 `nativeEffectsUnknown` 交由操作員核對。
7. **用戶端安全底線**：[omnimuse_client.py](client/omnimuse_client.py) 與 [detector.sh](client/detector.sh) 強制 `NoRedirect`、2 MiB 上限、120 秒逾時、白名單路徑、Secure Vault（`dynamic_credentials.py`）託管憑證與 `0600` + `fsync` + `fcntl`。
8. **不可變 SHA-256 校驗**：`GET /api/omnimuse/v1/assets/1/manifest.json` 提供所有用戶端檔案精確 SHA-256。

## 獨立啟動（零 Paperclip / 零 PostgreSQL）

~~~powershell
node 08-orchestrator/native/server.mjs
~~~

或在雙軌過渡期間自動掛載於既有 `07-paperclip/service/proxy.mjs`（公網前綴 `/api/omnimuse/v1/*`，與原 `/api/muse/v1/*` 零衝突並存）。

## 契約自動化測試

~~~powershell
node --test 08-orchestrator/native/native.test.mjs
~~~
