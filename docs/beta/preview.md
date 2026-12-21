# OmniMuse Beta 預覽

這是開發中的試用說明，尚未建立正式版本。從 [中文快速試用](../../README.md#試用範例) 或 [English quickstart](../../README.en.md#try-a-local-demo) 啟動。展示資料只在本機，請勿輸入私人或客戶資料。

## 一份報價，從待決到採用

<img align="right" width="260" src="mobile.gif" alt="手機操作示範，選擇回覆、打開成果、勾選並採用一段">

1. 在「今日待決」選擇保留報價。先看草稿，再決定是否送出。這個範例不會下單。
2. 到「成果室」打開「兩家雲端方案報價比較」。甲年繳 USD 648，乙全年 TWD 25,200。稅額、匯率和附加費仍待確認。
3. 勾選需要的段落，按「採用勾選段落」。用「複製已採用段落」帶走選定的文字。
4. 重新整理，確認採用狀態保留。停止示範再重新啟動，會建立新的暫存工作區。

## 試用範圍

- 示範模式使用合成資料，不需要 Muse 帳號。新增任務只會存在這次的暫存工作區，不會有遠端助理接單。這個入口不開放配對、同步與正式服務探測，請勿貼上配對檔或私人資料。
- 自架配對需要私網與本人授權。助理確認接單、交回成果和原對話訊息核對是不同的狀態。
- Muse 休眠時，喚醒後再查。只有接單前的歷史紀錄時，仍無法核對該次交件。
- 預覽中的回執協定已做隔離測試。新版助理實機回執與移機仍待驗證。
- 本版未接入受信任的雙向隔離驗證器。朋友可申請、同意或撤銷借用授權，雙方同意後仍不能借用接單。請用自有助理交辦。

<br clear="right">

## 回報試用問題

請記下裝置與瀏覽器、從哪一頁開始、操作步驟、預期及實際結果。請勿公開私人對話、配對資料、內網網址或未遮蔽的個人畫面。

[回到首頁](../../README.md) · [自架方式](../../07-paperclip/service/README.md) · [真人首用驗收](../../08-orchestrator/HUMAN-ACCEPTANCE.md)

## 維護者建立內部試用包

在 Windows 使用 Node.js 26、Python 3.11 以上與已安裝 WebKit 的 Playwright。從專案根目錄執行，輸出目錄必須是專案外的新目錄。

~~~powershell
python -B 08-orchestrator/verify-package.py
python -B 08-orchestrator/pack-demo.py (Join-Path $env:LOCALAPPDATA ("OmniMuse/demo-" + (Get-Date -Format yyyyMMdd-HHmmss)))
~~~

打包器只讀取目前 Git 提交的 [明列檔案](../../08-orchestrator/demo-files.txt)，未提交的變更不會入包。試用包會替換兩處私網預設值，檢查已知私人路徑和識別碼。解壓後通過 Windows 啟動器、暖色及深色示範才會輸出 ZIP。保留同目錄的 manifest.txt 和測試紀錄，失敗時查閱對應的 log。試用包仍含工作室照片、頭像和品牌圖形，僅供內部驗收。
