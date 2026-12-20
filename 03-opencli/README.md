# 03-opencli：網站自動化四件套（詳細版）

## 這是什麼
OpenCLI 是讓 agent 操作「已登入的真實 Chrome」的 CLI：170+ 網站 adapter，
能讀取需要登入的頁面、操作表單、抓 API 證據。跟雲端瀏覽器的差別：
session 在你自己的 Chrome profile 裡持久，登入一次之後 agent 直接用。

## 四個 skill 分工
- `opencli-usage`：發現與呼叫 OpenCLI 指令、查 schema、判讀結果（入口，先裝這個）
- `opencli-browser`：直接驅動 Chrome 分頁、看頁面、互動、截圖、抓網路請求
- `opencli-adapter-author`：把常用網站寫成可重用 adapter（含 references/ 偵察與欄位慣例文件）
- `opencli-autofix`：adapter 壞了自動修（抓 trace、打補丁、驗證後回報 upstream）

## 前置安裝（VM/電腦上）
1. 安裝 Node 與 OpenCLI，Chrome 裝 Browser Bridge extension 並連接
2. 持久 profile 目錄固定下來（session 不遺失）；無頭環境用 Xvfb
3. 每個要自動化的網站，用戶在該 Chrome profile 登入一次
4. 驗證：跑 doctor 檢查 + 一次真實資料抓取（如 Hacker News）確認通

## 安裝 skill
各資料夾複製到 `~/workspace/custom-skills/<name>/`。

## 安全紅線
- 登入 session 是用戶的，外部寫入/送出/刪除前先確認（動作、對象、影響）
- 社群平台自動化用小號、唯讀、低頻；主帳號自動化有封號風險（X 明文永久停權）
- 密碼/OTP 不進聊天、不進檔案；登入由用戶在瀏覽器完成

## 第三方來源

本目錄的 opencli-usage、opencli-browser、opencli-adapter-author、opencli-autofix 四組技能與參考文件共 22 份，內容與 [OpenCLI 上游快照](https://github.com/jackwener/OpenCLI/tree/249b403e4ba5f3fd899fa94f8571237e4b9afcbf/skills) 的同名檔案一致。比對版本為 249b403e4ba5f3fd899fa94f8571237e4b9afcbf。

上述 22 份檔案依 [Apache License 2.0](LICENSE) 散布，保留上游原有聲明。這份說明僅涵蓋列出的 OpenCLI 檔案。OmniMuse 其他內容的授權另行確認。
