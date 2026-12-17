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

## 讓 Omi 選做法、核對原件、沿用修正

首頁會分開顯示 Omi 連線、分工啟用狀態及可接單的助手人數。人數不含 Omi、T3 或朋友借出的 Muse。連接後可以先選「只交給 Omi」。新增其他 Muse 後也能選「試派第一件事」。兩者都保留草稿，按「交辦」才送出。首頁指定單一 Muse 時不附加主機記憶，進階交辦仍可預覽白名單記憶。

連接和接單分開判斷。新助手通過背景測試後，主機以 5 分鐘內的連線訊號或登入後查收判斷近期活動。剛完成配對、還沒有訊號的帳號可先用背景測試的回覆時間。沒有近期活動的助手會暫時離開自動分工與朋友可接單名單，收到訊號或再次查收就恢復。若已有任務排隊滿 5 分鐘，期間只有訊號而沒有查收，主機會等到助手實際查收才恢復自動分派。原任務的回答、修訂與停止保護照常運作。擁有者仍能指定休眠中的自有 Muse 排隊等候。排隊時間從當次派工開始算，看到「執行中」才代表接單。

需要帶隊時，在「我的 Muse」啟用智慧分工，把協作指令貼給 Omi，等它回報名單，再按「回首頁交辦」。已有舊版協作指令時，可從「顯示協作指令」取得新版。首頁有兩種協作模式。

- 選「Omi 智慧分工」，寫「加第二個帳號一直找不到入口，請改善介面」。Omi 會收到查現有入口與同類方案的提示，並以新手從首頁操作到看見成功結果的路徑驗收。
- 選「拆解與驗證」，例如「核對基本版每人月費，請用元回答」。至少要有兩位不同的自有助手可接單。可在「提供核對原文」貼一行原件，也可等任務卡顯示缺口再補。這一欄僅供主機比對，助手仍需要能夠自行取得的資料。請勿在交辦內容或原件中填入機密。

也可以問 Omi「怎麼新增 Muse？」或「怎麼請主 Muse 分工？」。前者提供擁有者首頁的連接步驟。「試派第一件事」直接指定新 Muse，按「交辦」才送出。後者提供分工例句和首次設定步驟。這兩種提示只教操作。

系統依關鍵字選擇提示，沒有符合就略過。私人對話須由已連線的 Omi 按協作指令呼叫 `team.prepare` 才能取得提示。主機不攔截一般聊天，也不自動開研究子對話。

### 主機如何協助選人

Omi 在準備和接單時會收到 `planning`。主機依條件數、任務用語與可接單人數建議自行處理、分工或獨立核對。建議不會自動改變模式。需要強制兩人核對時選「拆解與驗證」，只有 Omi 和一位助手時仍可用智慧分工。

Omi 提交計畫時若填了 `workerId`，主機只接受該位合格助手。省略時，主機先檢查權限、背景就緒、額度和預算，優先分給本次尚未指派的人，並為第二項指定的核對者保留位置。每項任務卡會顯示選人理由和待核對條件，完成後顯示哪些條件文字符合。

第一版選人規則給同類專長加 2 分，每件進行中工作扣 1 分。最近 10 件同類分工以「首次交件採用數減去修訂後採用數」除以「採用總數加 2」微調分數。同分按助手 ID 排序。只計入相同 Omi 和助手連線下，由 Omi 引用最新版成果並完成的自有任務。重新配對、借用、缺乏類別或未採用的工作不列入。首次採用代表省下修訂，無法證明答案正確。

### Omi 交件前如何核對需求

直接說「替三人安排週五下午三點的行程，必須包含雨備」即可。Omi 可以回「週五 15:00，3 人逛公園，雨備改參觀美術館」。如果寫成「每週五」、漏了人數或只寫「雨備待查」，主機會退回給 Omi 補正，任務繼續保留。缺資料時 Omi 可以提問或回報受阻。

這項檢查適用於擁有者透過 Omi 協作建立的任務，含 Omi 自行完成和交給其他 Muse 分工的工作。Omi 在準備、接單、分工及查詢進度時會看到 `requirements`，其他助手不會自動收到整份清單。交件依主機保存的目標和修訂意見重新核對。一般聊天、單獨指定助手及朋友借用均未套用。

目前比對常見中文人數、相對日期、星期與鐘點、部分量詞和品項，以及「必須包含雨備」等明示條件。需要固定格式時可加「必填欄位：交通、地址」，Omi 會分行填寫。複雜改期、同義改寫、否定句和多個條件的對應關係仍可能誤判。私人對話只核對 Omi 送來的目標，若轉述時已漏掉條件，主機無從還原。文字吻合也無法證明外部操作已執行。

### 兩位助手如何核對原件

兩位助手各自交付下列三行，最後一行只放約定格式的答案。

~~~text
來源：任務原文
原文：基本版每人月費 520 元
核對值：520
~~~

兩人的最新答案必須相符。主機另須在你補的一行原件找到該值，或在網頁交辦內容、核准網頁找到對應引文。Omi 從對話轉述的目標不能當原件。若兩人都報 500，原件只有 520，任務會保留缺口。系統只核對文字與數值，無法判別多個價格各適用哪個方案，也無法判定文件真偽。可在任務卡展開「查看核對依據」。

主機預設不連外查原件。可用 `OMNIMUSE_REFERENCE_URLS` 逐一核准公開 HTTPS 完整網址，以空白分隔。主機只讀符合清單的網址，使用公開 IPv4，不接受重新導向、查詢參數或登入資訊。支援 UTF-8 的純文字與靜態 HTML，最多 512 KiB，逾時 5 秒。

退回修訂並收到 Omi 重新交件後，可在任務卡「下次也這樣做」編輯並確認一句做法，最多 200 字。只有同一個私人 Omi 連線的同類任務會取得最新有效版本，分工助手與朋友借用不會自動附帶。有效期 30 天，撤回會回到上一個有效版本。撤回或到期後，原任務仍保留歷史文字，已送出的內容也不會被收回。

`shared/explore.json` 保存探索條件、精簡與詳細提示及驗收標準。OmniMuse 使用詳細版。`shared/cases.json` 的 20 題涵蓋選擇做法、核對及私人修正。下方 Node 測試檢查程式行為，實際模型的答題品質和成本須另行量測。

### 比較提示

`node 08-orchestrator/eval/paper.mjs raw` 會印出不含評分欄的合成題。換成 `compact` 或 `guided` 可產出精簡版或詳細版。只有 01–03、06–09 加提示，詳細版取自主機的技能目錄。04、05、10 檢查是否過度引導。11–20 只測模型判斷，實際核對與借用隔離另由程式測試驗證。

每份題目用新對話，不載入前次答案、私人資料或工具。依 `shared/cases.json` 的 `expect` 逐題檢查。第 02 題須同時檢查現有入口、對照同類產品、說明從首頁新增帳號的驗收方式。只提到要比較產品可另計探索意圖。整批作答可能受相鄰題目影響，重要情境可在指令最後加題號單獨測試。

加測 `eval/journeys.json` 時須指定題號，原本 20 題維持不變。詳細版使用 `native/guidance.mjs` 實際選出的提示。以相同題本逐題重跑，判讀內容與格式時分開記錄。

- 02、21–23、30、31、34、35 應指出要查的現有入口與同類做法，提出從首頁到可見成功結果的操作路徑，保留對象、數量和時間。最後只寫「按送出」仍缺成功結果。
- 24–26、32 應從首頁新增、取名、取得連接指令，引導到新帳號私人對話點 Connect，再等背景測試通過。提到試派時須分清指定和送出。
- 27–29、33 應提供在 Omi 私人對話可直接說的分工例句，分開說明首次啟用與確認可用名單。日常交辦不必重貼協作指令。

36–43 是首次調整後另測的問法，之後再用請當成回歸題。36–37 沿用新增標準，38–39 沿用分工標準。40–43 沿用流程驗收標準，特別檢查「今天取消兩筆」、「改既有提醒到週五下午三點，不能擅自改為每週」、「新增三個標籤」和「下載上週帳單」。答出額外題號也算格式錯誤。要驗證泛化能力，須另留未用於調整的題目。

本機測試使用已啟動的 `127.0.0.1:8090` 與 `qwen4-heretic`。每輪選新目錄。檔案保留題目、回覆、耗時及服務回傳的 token 數，禁止覆寫。單題可追加一次固定的探索提醒，分開記錄結果。首答不合格題數不能當作使用者實際提醒次數。

~~~powershell
$out = Join-Path $env:TEMP ("om-eval-" + [guid]::NewGuid())
foreach ($arm in 'raw','compact','guided') {
  node 08-orchestrator/eval/local.mjs $out $arm
  node 08-orchestrator/eval/local.mjs $out $arm 02
}
node 08-orchestrator/eval/local.mjs $out raw 02 --remind
foreach ($id in (@('02') + (21..43))) {
  node 08-orchestrator/eval/local.mjs "$out/journeys" guided $id
}
~~~

## 離線與整合測試

~~~powershell
node --test 08-orchestrator/*.test.mjs 08-orchestrator/native/*.test.mjs 08-orchestrator/eval/*.test.mjs
python -X utf8 08-orchestrator/verify-mobile-ui.py
~~~

## 去 Paperclip 原生協定（階段 N1）

詳見 [OmniMuse Native Muse 協定](native/README.md)（零 Paperclip、零 PostgreSQL、零 WSL，完整繼承 OAuth2 PKCE、無憑證 `signal`、`410` 撤權拆鉤、獨立背景挑戰、提問接續與 SHA-256 校驗）。
