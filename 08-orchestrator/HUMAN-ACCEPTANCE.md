# 真人首用驗收（human.find / human.first / human.pending）

智慧工作室 Beta · 主持人用。測試採合成資料，不接實帳、不派工、不發送通知。受測者開始前請隱藏本文件、終端機、首頁與示範說明。

## 每位受測者開始前

1. 找 3–5 位沒看過介面的人，每人只測一種版面，每題只做一次。事先決定人數，每人分配不同 U 編號。記下裝置、瀏覽器與視窗寬度。手機尺寸模擬請明記，不能當成實體手機測試。
2. 先取得受測者同意再錄影或收音。以碼錶分段計時，受測者不看錶。可依錄影校準至 0.1 秒，錄影檔名用 session_id 加時間，例如 U01-20261221-1430。原始資料只存專案外，不公開。
3. 在專案根目錄執行 `node 08-orchestrator/serve-isolated-preview.mjs`，在同一台電腦用全新無痕視窗、100% 縮放開啟終端機實際印出的網址。預設連接埠 55240，已占用時會換埠。切到成果列表才交給受測者。
4. 確認有「兩家雲端方案報價比較」彙整成果和兩筆分工。另有一筆等候決定的報價問題。若不是新工作區就停止重開。每人結束後關閉所有該次無痕視窗並按 Ctrl+C 停止示範，下一位重新啟動。

## 三題操作與計時

主持人只讀引號內的話。先說「請照平常的方式操作，可以把心裡想的說出來。每題聽到開始再動手。」每題從說「開始」計時。

| 代號 | 主持人預置畫面（不可提示） | 口播 | 停錶條件 |
|---|---|---|---|
| T1 human.find | 手機「成果」或桌機「成果室」列表 | 「你想請助理做一件新工作。請找到可以輸入需求的地方。開始。」 | 點開新增交辦，輸入框可用 |
| T2 human.first | 接續空白表單。T1 未找到時由主持人代開，記錄 T1 失敗 | 「請讓助理幫你整理下週專案會議要確認的三個重點，完成後告訴我。開始。」 | 送出並看到「已送出交辦」，不用等待接單或交件 |
| T3 human.pending | 手機切到「助理」，桌機切到「大腦與學習」，移開游標 | 「有件事正在等你決定。請找出來，告訴我有哪些選擇。開始。」 | 手機回「今天」或桌機回「今日待決」，指出或點開 14 天報價選項。無須送出答案 |

- T1／T3 在 5.0 秒內完成填 PASS，超過 5.0 秒至 30.0 秒自行完成填 FAIL_SLOW，30 秒仍未完成或放棄填 FAIL_TIMEOUT。
- T2 在 60.0 秒內零提示完成填 PASS。求助即記 FAIL_ASSISTED 和原話，若提供提示只為觀察後續，不改成通過。60 秒未完成或放棄填 FAIL_TIMEOUT。
- 遇到 10 秒無動作或連續 3 次誤點只記錄卡點，不提示操作。三題後再問「哪一步最猶豫？哪個詞看不懂？明天會先開哪一頁？」不得重測覆蓋結果。

## 結果填寫（每「受測者 × 題」一行）

| 欄位 | 格式／枚舉 | 用途 |
|---|---|---|
| session_id | `U01-20261221`（錄影檔名前綴） | 對應錄影 |
| device | 裝置、瀏覽器、視窗寬度及是否模擬 | 區分受測環境 |
| tester_note | 角色／是否常用 AI 或任務工具 | 受測背景 |
| task_id | human.find / human.first / human.pending | ROADMAP 指標 |
| start_page | 成果或成果室 / 新增表單 / 助理或大腦與學習 | 起始狀態一致 |
| elapsed_sec | 一位小數（例 3.4） | 核對 5s／60s 門檻 |
| verdict | PASS / FAIL_SLOW / FAIL_ASSISTED / FAIL_TIMEOUT | 通過率 |
| wrong_clicks | 誤點路徑序列（例 導覽:助理與連線 → 頂欄:篩選） | 錯誤視覺引導 |
| stuck_element | 停頓／發問的區塊或欄位 | 定位元件 |
| user_quote | 受測者原話（尤其看不懂的文案） | 修正文案 |
| cause_tag | DISCOVERABILITY / COPY / FORM_FRICTION / HIERARCHY / FEEDBACK | 問題分類 |
| target_component | 頁面與元件（例 TopNav/NewBtn、PendingCard） | 開前端待辦 |
| backlog_action | 具體改動（例「新增鈕改全域右上角主色」） | 貼進待辦 |
| priority | P0_BLOCKER / P1_OVER_5S / P2_POLISH | 排程 |

**批次門檻**：3–5 位未見過介面者，三項各自通過率 ≥80%，且同一元件不得有 2 人以上同時卡死。

## 本機計分

以下 PowerShell 範例在使用者家目錄建立空白 UTF-8 JSON，依實際人數調整 5。已存在的檔案不會被覆寫。跨日場次請將同一人的三筆日期一起改成實測日。

~~~powershell
$day = Get-Date -Format yyyyMMdd
$file = Join-Path $HOME "OmniMuse-first-use-$day.json"
node 08-orchestrator/score-first-use.mjs --template 5 $day $file
~~~

每人三題均須填 elapsed_sec 和 verdict。FAIL_ASSISTED、FAIL_TIMEOUT 必填 target_component，同一元件跨題請使用同名，例如 NewBtn、ComposerSubmit、DecisionCard。單純超過 5 秒但自行完成不算卡死。記錄完成後執行下列指令。

~~~powershell
node 08-orchestrator/score-first-use.mjs $file
~~~

輸出每題通過人數及重複卡關元件。退出碼 0 表示達標，1 表示未達標，2 表示不完整或格式錯誤。3 或 4 人時每題要全數通過，5 人時每題至少 4 人通過。首次使用、無提示及未重測由主持人確認。空白範本和自動化演練均不算真人證據。
