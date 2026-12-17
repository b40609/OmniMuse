# OmniMuse

Muse agent 技能包合集。每個分類獨立，同事只挑需要的安裝，不用全拿。

規劃協作工作空間時請讀 [產品決策](PRODUCT.md)、[架構與權限](ARCHITECTURE.md)、[交付順序與驗收](ROADMAP.md)。目前可用功能與操作方式見 [08 使用說明](08-orchestrator/README.md)。

## 分類清單

| 分類 | 內容 | 適合誰 |
|---|---|---|
| [01-core-rules](01-core-rules/) | 主控層工作規則模板（先查證、主動推進、不問假問題、派工原則） | 所有人，建議先裝 |
| [02-active-learning](02-active-learning/) | muse-active-learning skill：卡住時先深度搜索工具/方案再決策 | 所有人 |
| [03-opencli](03-opencli/) | OpenCLI 四個 skill：操作已登入 Chrome、寫 adapter、自動修復 | 需要自動化網站的人 |
| [04-t3-dispatch](04-t3-dispatch/) | T3 派工、對話索引、待辦追蹤、額度管理與異家審查 | T3 主控協作者 |
| [05-trip-parking](05-trip-parking/) | 台灣行程/免費停車/黃牌重機路權方法 | 常出遊、騎重機的人 |
| [06-process](06-process/) | 流程手冊：已驗證的方法與踩過的坑 | 所有人 |
| [07-paperclip](07-paperclip/) | Paperclip 常駐服務、私網管理、Muse 協定入口、跨喚醒門鈴與 Windows 開機自啟 | 自架 Paperclip 的管理者 |
| [08-orchestrator](08-orchestrator/) | 原生多 Muse 協作、Omi 私人對話與網頁交辦、例行任務、核對與退回修訂、朋友邀請及借用 | 多 Muse／T3 協作調度者 |

## 安裝方式（給你的 Muse agent）

要讓 Omi 帶隊，從 [08 的使用流程](08-orchestrator/README.md#讓-omi-選做法核對原件沿用修正) 開始。原生服務可獨立執行，不必先安裝 Paperclip。07 保留舊版整合及常駐服務工具。

把這個 repo 連結貼給你的 Muse，說：「我要裝 OmniMuse 的 XX 分類，照該分類 README 安裝」。
agent 會把 skill 放到 `~/workspace/custom-skills/`、規則寫進 `~/AGENTS.md`。

手動安裝：skill 資料夾整包複製到 `~/workspace/custom-skills/<skill-name>/` 即可。

## 注意

- 本 repo 不含任何個人記憶、帳號、密碼、金鑰。範例中的 IP/帳號都是 placeholder，換成你自己的。
