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


### 私人交件與原對話核對

具備私人接單權限時，`task.claim` 會提供 `deliveryOptions`。若已有完全相同的原生助理訊息，可在 `task.complete` 帶入 `nativeMessage: {id, version}`。使用歷史索引回傳的訊息編號與版本。沒有可靠對應就省略，禁止為了驗收自行發訊息。使用者點開時重新核對同一連線、授權、角色、全文及版本。

每件私人交件最多八份附件。`attachments` 各項包含 `id, name, mime, contentBase64`，使用標準 Base64 編碼，不加 data URL 前綴。每份原件上限 180,000 位元組，整個命令上限 256 KiB。可傳 PDF、Office Open XML、文字、CSV、JSON、Markdown、PNG、JPEG、WebP、部分 MP3、WAV 和 MP4。只提供預覽時請明示，勿包含無關檔案、其他專案或憑證。

原件預設放在工作區資料目錄的 `omnimuse-originals`。部署前可指定獨立掛載目錄 `OMNIMUSE_ORIGINALS_DIR`、容量 `OMNIMUSE_ORIGINALS_BYTES`（預設 128 MiB）與檢查天數 `OMNIMUSE_ORIGINALS_REVIEW_DAYS`（預設 90 天）。每個工作區使用獨立目錄。更換位置須保留既有檔案及其雜湊名稱。請先匯出含原件的加密備份，不會自動搬移或清除。下載只提供二進位檔案，格式檢查無法判斷內容是否可信。

手動唯讀檢查使用 `OMNIMUSE_GADGET_CREDENTIALS_FILE` 指向已授權的應用程式配對儲存檔，必要時以 `OMNIMUSE_CHECK_WORKER` 指定助理。在 08-orchestrator 執行 `node verify-gadget-readonly.mjs`。程式不更新授權、不寫入工作區、不派單，僅輸出狀態。失敗時先核對裝置連線，不能據此認定同步成功。

## 一般佇列與暫停取件

偵測器上線只代表能讀取訊號。收到輪詢回應後，先處理停止要求，再以回應內的 `claimRequest` 和同一個 `commandKey` 接單。僅在取得成功回執後執行。伺服器寫完回應與原生端讀取是兩個不同事件。

ACP 回退單從首次顯示訊號起算，在第 10、25 秒及其後每 15 秒更新提醒。一般工作在第 2、5 分鐘及其後每 5 分鐘更新。排隊中只改提醒，不換執行編號。一般工作等滿 6 分鐘後讓下一筆先取件，輪完一圈重新提醒。接單後停止提醒。暫停、撤權及終止優先。

直送時若握手回 502 且主機狀態為 SUSPENDED，不重試連線，改寄一封 Muse Mail 門鈴信，同一件工作留在佇列等候。`attempt.wake` 記錄 `state`（mailing、mailed 或 unsent）、`mailedAt` 與 `deadline`。等候上限從寄出起算 5 分鐘。沿用 15 分鐘冷卻與每日上限，冷卻中的工作共用上一封信的剩餘等候時間。寄信能否叫醒主機尚未受控實測。

等候期間只有原執行編號可接單。寄信前與寄信後都重驗，若已暫停、停止接單、撤權、換綁或要求停止，不寄信，也不改工作狀態。寄信結果仍會記在 `wake.state`。暫停或停止接單恢復後，若信沒寄出或已過期限，直接結束，不再執行。信有寄出且未過期限，才繼續等候。撤權或換綁後，舊工作留在佇列但無法接單。到期仍無訊號記為 timed_out、error 為 muse-wake-timeout，已有訊號但沒接單則為 unclaimed-timeout。寄信途中服務中斷，到期記為 muse-wake-unconfirmed，表示無法確認信是否寄出。沒有門鈴信箱或寄件設定、寄信失敗、已達每日上限，或上一封信已過等候時間，立即記為 failed、error 為 muse-suspended。結束後不再提供取件，須由本人重新交辦。寄件信箱是否已在 Muse 端驗證無法從這裡得知，未驗證時會等到上限。其他 502 與逾時照原路徑處理，不寄信。

ACP 建單滿 60 秒仍未接單，或接單後連續 30 分鐘沒有進度，會在下一次維護或原生請求時記錄 timed_out 與 native-dead-letter。已接單逾時的外部執行結果標為未知，不會自動重派。只在原綁定、同一世代且仍排隊的工作上，接單衝突才提示重新輪詢。不得對已完成或執行中的工作重新排隊。

主機可在資料目錄放置 queue-holds.json，內容為暫停取件的完整 attemptId 字串陣列。啟動時載入，格式錯誤會停止啟動。列入的排隊工作不提供取件、不發喚醒、不從獨立對話自動回退，遲來的接單要求會被拒絕。主助理查進度時，heldCount 是 queuedCount 中暫停取件的筆數。經本人確認後才調整清單並重新啟動。

## 獨立工作對話

在主助理設定開啟「獨立工作對話」後，新送出的本人直接交辦各自使用一個 Muse 對話。已啟用智慧分工的主助理也能以 `team.open` 傳入 `goal` 和固定 `commandKey` 建立獨立工作，透過 `team.brief` 核對進度。開啟設定不會重送既有工作。舊隊列、團隊分工、借用、排程和有父項的工作保留原路徑。

每個工作對話只收到取件通知。接單、追問、回覆和交件以 `taskId`、`attemptId`、`sessionId` 三者及原綁定核對。補充或答覆使用 `task.resume`，同助理修訂沿用對話並更換執行識別。通知成功不等於已接單。通知結果未知時查台帳，不自動重送或改派。

預設停用。Windows 使用已驗證的 Gadget 配對，傳送前再核對 VM 身分。另可由主機管理者用 `OMNIMUSE_SIDE_CHAT_BINDING` 指定唯一綁定，選配 `OMNIMUSE_GADGET_CLI` 指向同帳號 [Meta SDK](https://github.com/meta/muse-gadget-sdk/blob/main/linux/README.md) 的絕對執行檔路徑。主機固定綁定時不開放網頁改選。不同對話可獨立接單，實際並行度仍由原生服務及帳號額度決定。
