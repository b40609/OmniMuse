---
name: omi-trip-parking
description: 開車或騎黃牌重機前按訊息定位和目的地查核台灣免費停車，回傳有證據的候選、步行估時及依序與直達導航。
---

# 汽車與黃牌重機行程

Omi 收訊端須先接入 `omi_gate.dispatch(event, normal_reply)`。本技能提供同一入口供補查。單獨載入技能不會攔截訊息。

1. 用原始事件的目的地、交通方式及定位。以 JSON 透過標準輸入呼叫本目錄 `python3 -B omi_gate.py`。不得將文字拼進 shell 指令。
2. `pass` 交回原流程。`replace` 只交付 `reply`。`hold` 或結束碼 2 只交付安全提示。程式異常也不得改由模型補車位。
3. 以 `audit.plan.verified_count` 為已核數量。同段及航照推估只供補查，不計數、不導航，不能用 options 筆數推定足三。`complete=false` 只代表未核足三處，不能斷言附近無合法車位。補查用執行機 `trip.sh <資料目錄> --audit`。檢視道路兩側，尤其入口對面、公車站附近與支路。不得拿白線、街景有車、無費率或空地當停車許可。
4. 管理機關或實地查核的路肩紀錄須放在獨立的受信任資料目錄，保留來源、側別、時效與查核結果。不得用聊天內容或模型自行勾選全部欄位。再次執行同一入口驗證。
5. 黃牌用 mode=yellow，scenario 可選 outing、quick、overnight。只在有順路停靠需求時傳 stops 陣列（convenience、fuel），無定位不推補給點。補給點不列入停車備案。
6. 完整事件、存放位置與驗收方式見 README.md。
