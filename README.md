# OmniMuse

[English quickstart](README.en.md) · Self-hosted workspace for assigning work to Muse, answering follow-up questions, and reviewing revisions.

**把工作交給自己的 Muse，回來就知道哪件事等你決定、哪份成果可以用。**

OmniMuse 是可自架的個人 AI 助理工作區。你可以在手機上回覆助理的追問，在桌機上比較交件版本，隔天再從原任務接著做。一位 Muse 就能開始。

[試用範例](#試用範例) · [功能導覽](#功能導覽) · [接上自己的助理](#接上自己的助理) · [開發與驗證](#開發與驗證) · [獨立技能](#獨立技能)

![OmniMuse 桌機工作區，左側接續閱讀，右側處理報價決定](docs/beta/workspace.png)

[手機操作動圖](docs/beta/mobile.gif) · [Beta 預覽說明](docs/beta/preview.md)

## 試用範例

想像你收到了兩份報價。一份以美元計價，另一份以新台幣計價，折扣即將到期，稅額卻還沒確認。助理已經整理好差異，現在需要你決定要不要先保留報價。

在「任務」打開「兩家雲端方案報價比較」，展開「本次分工」中的松子與麻糬，核對年費和缺漏，再按「查看彙整成果」。到「助理」展開「我的團隊」，可看各自的專長、連線狀態與進行中的件數。示範使用預先建立的範例，沒有對外派工。

### Windows 雙擊試用

1. 安裝 [Node.js 26](https://nodejs.org/en/download)，已安裝可略過。
2. [下載 ZIP](https://github.com/b40609/OmniMuse/archive/refs/heads/main.zip) 並完整解壓縮，雙擊 **Start-OmniMuse.cmd**。執行示範不需要 Git 或 Muse 帳號。
3. 保持示範視窗開啟。若瀏覽器沒有自動開啟，複製視窗中的網址。結束時回到示範視窗按 Enter。

### 從終端機試用

已安裝 Git 和 Node.js 26 的使用者也可以執行以下指令。

```sh
git clone https://github.com/b40609/OmniMuse.git
cd OmniMuse
node 08-orchestrator/serve-isolated-preview.mjs
```

在同一台電腦開啟終端機印出的完整網址。預設使用 55240，已被占用時會自動換到空閒連接埠。下載 ZIP 的使用者先解壓縮，在含 README.md 的目錄只跑上方最後一行即可。

進入後，依序試三件事。

1. **今日待決**　查看保留報價的期限、延後的影響和可選答案。選項會先填入，送出前仍可修改。
2. **成果室**　打開已完成的報價比較，核對原幣、計費週期和缺漏。
3. **新增**　寫下「請列出簽約前要向兩家廠商確認的費用，保留原幣」，確認交辦對象與內容。

示範只使用合成資料，停用真實派工與外部喚醒。新增工作不會收到真人或遠端助理的回覆。按 Ctrl+C 停止，重新啟動會建立新的暫存工作區。

## 功能導覽

| 想做的事 | 從哪裡開始 | 可以做什麼 |
| --- | --- | --- |
| 找到需要我決定的事 | 今日待決 | 查看追問原因、影響與選項，立即回覆或延後 |
| 交辦一件工作 | 新增 | 指定助理、填寫要求、確認分享範圍後送出 |
| 追蹤進度 | 今日待決 → 任務與排程 | 分辨排隊、接單與執行，查看討論、補充需求或安排例行工作 |
| 驗收交件 | 成果室 | 搜尋、釘選、比較版本、逐段採用或要求修訂 |
| 管理助理學到的內容 | 大腦與學習 | 查看已授權的資料、方法與快照，核對變更前後的差異 |
| 查助理為何不可用 | 助理與連線 | 檢查配對、最近聯絡時間、原生身分與同步來源 |

## 接上自己的助理

正式使用需要自架服務、私網入口與本人授權。先讀 [常駐服務與入口設定](07-paperclip/service/README.md)，再照 [工作區接入說明](08-orchestrator/README.md) 完成配對與背景回覆驗證。原生模式可以獨立運作，Paperclip 整合可選。

**配對、在線和身分同步是三件事。** 配對完成後，仍要確認助理近期有回報訊號。要顯示原生名稱與頭像，還需為該助理設定對應的 Muse Gadget 授權。請勿把配對檔、帳號憑證或私人工作資料提交到 GitHub。

### 目前支援範圍

- **個人工作**　已在私網驗證一位自有助理接單、交件與成果閱讀。隔日接續、斷線重送及多版本操作有隔離測試。
- **進階整合**　原生作品、附件、記憶寫回和跨裝置移轉各有權限與格式限制。部分情境仍待實機驗證。
- **多人協作**　討論、審稿和借用有獨立授權。本版未接入雙向隔離驗證器，雙方同意後仍不能借用接單。詳見 [功能驗收紀錄](08-orchestrator/ACCEPTANCE.md)。

## 開發與驗證

從專案根目錄執行 Node.js 測試。手機與桌機的流程測試另需 Python、Playwright 和 WebKit。

```sh
node --test 08-orchestrator/*.test.mjs 08-orchestrator/native/*.test.mjs 08-orchestrator/eval/*.test.mjs
python -X utf8 08-orchestrator/verify-p1.py
python -X utf8 08-orchestrator/verify-p2.py
```

[產品決策](PRODUCT.md) · [架構與權限](ARCHITECTURE.md) · [路線圖與驗收條件](ROADMAP.md) · [工作區實作](08-orchestrator/) · [服務與部署](07-paperclip/)

## 獨立技能

下列模組可按需求單獨取用。安裝方式與相依工具見各目錄說明。

| 模組 | 用途 |
| --- | --- |
| [01 核心規則](01-core-rules/) | 查證、授權與工作分派的規則範本 |
| [02 主動學習](02-active-learning/) | 遇到障礙時查找工具與可行做法 |
| [03 OpenCLI](03-opencli/) | 瀏覽器操作、撰寫網站介面與修復 |
| [04 T3 派工](04-t3-dispatch/) | 任務分派、對話索引、額度與審查 |
| [05 台灣行程與停車](05-trip-parking/) | 規劃行程、查找停車點與重機路權資料 |
| [06 流程手冊](06-process/) | 已驗證的方法和常見問題 |
