# 流程手冊：已走完的路，不要重走（2026-12-13）

目的：新帳號接手時直接用結論，不要重新調研、重新踩坑。細節在 MEMORY.md、memory/方法.md、每日筆記。

## 已定案的方法（直接用）
- 遇到問題：先深度搜索工具/解決方案，比較成本/可靠度/風險/維護，列排名跟 KAI 討論，確認才安裝，採用後記 memory/方法.md。
- X 貼文讀取：FxEmbed 預設（api.fxtwitter.com/2/status/{id}），備援 vxTwitter→syndication→oEmbed；OpenCLI 登入自動化絕不用主帳號。
- 行程/停車：免費停車硬要求，街景掃空地、TDX 即時車位、黃牌重機合法路權（方法.md 全文），第一則回覆給備案＋地圖連結。
- ITRI 內網：手機 F5 + flow 完整路徑已通；模擬器/LINUX F5/Tailscale 連 itri-pc 內網三條路都已證實不通，不要重試。
- T3 派工：dispatch.py、project 用路徑、輪替與冷卻規則見 T3-COLLAB.md；itri-pc 已設 T3 登入自啟。
- 社群資料：Monid+YouTube 官方 API+SQLite 快照，ava 帳號；Monid SKILL.md 絕不原樣安裝。
- 工具決策已核准清單與安裝狀態見 MEMORY.md，不要重新提案已否決項（B2/T5 跳過）。

## 已踩過的坑（不要重踩）
- 密碼註冊先驗規則（長度/四類字元/兩欄一致）再送驗證碼；TDX 兩次註冊失敗都是密碼不到 12 字。
- 安全卡帳號欄要填對（eu.org 用 handle KZ746-FREE 不是 email；NIC.UA 要 email+密碼一起存）。
- afraid.org 共享網域禁止 MX；catch-all 改 Dynu+ImprovMX 已通（omimail.ooguy.com）。
- 免費網域三條線狀態見 MEMORY.md，不要重新申請已送出的 eu.org/pp.ua/DigitalPlat。
- Gemini API已暫停待預付，已決定先不儲，不要重提儲值。
- chrome-devtools-mcp KAI 已決定不裝。
- OKX AI Builder 已申請通過，不要再申請；CatOS tag 已查證（只連模擬盤、分潤目前 0）。

