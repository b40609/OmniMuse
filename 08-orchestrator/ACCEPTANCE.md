# OmniMuse 15 批決策對帳

2026-12-19 · 以 review-1218.json 為基準，四頁名稱與位置依後續方案 A。
來源 SHA-256 為 31b17acf9ccc9ed2c9a6195aa70b50a47cb82a506658a7468e9de618e80be95f。

114 項產品決策中，86 項有本機對應，25 項涉及待驗能力，3 項部分支援或受限。另列 9 項測試、6 條流程、3 項真人驗收、6 項延後、3 項退役。
「待驗」包含已有隔離實作需真機確認，以及尚未接通原生能力兩種情況。連結指向實作或測試切入點。單一連結只支持該列所述範圍，沒有涵蓋原決策所有例子。隔離測試未使用正式帳號、實體裝置或正式資料。

| 編號 | 本機範圍及缺口 | 查核位置或狀態 |
|---|---|---|
| D01.01 | 日常入口與待決工作 | [ui-app.mjs:1060](ui-app.mjs#L1060) |
| D01.02 | 借用預設封鎖，雙向記憶隔離待驗 | [ui-app.mjs:1369](ui-app.mjs#L1369) |
| D01.03 | 自主分工受額度限制，外部操作授權待驗 | [policy.mjs:220](policy.mjs#L220) |
| D02.01 | 主助理是角色，首位合格自有助理承接 | [members.test.mjs:1938](members.test.mjs#L1938) |
| D02.02 | 產品、暱稱、原生身分分開 | [ui-app.mjs:319](ui-app.mjs#L319) |
| D03.01 | 任務討論與複製問題，原對話映射未接通，待驗 | [ui-app.mjs:1337](ui-app.mjs#L1337) |
| D03.02 | 按需讀取歷史、作品和未完成項目 | [native/source-readers.test.mjs:98](native/source-readers.test.mjs#L98) |
| D03.03 | 本機暱稱，原生回寫未開啟，待驗 | [ui-app.mjs:322](ui-app.mjs#L322) |
| D03.04 | 成員配對與授權，真人朋友主助理流程待驗 | [members.test.mjs:1106](members.test.mjs#L1106) |
| D03.05 | Muse 優先，其他平台全面接入延後 | [native/native.test.mjs:143](native/native.test.mjs#L143) |
| D04.01 | 同一工作歷程，原生對話狀態尚未接通，待驗 | [ui-app.mjs:1580](ui-app.mjs#L1580) |
| D04.02 | 找資料、提問、交辦分流 | [ui-app.mjs:1320](ui-app.mjs#L1320) |
| D04.03 | 途中追加與回執去重 | [members.test.mjs:1851](members.test.mjs#L1851) |
| D04.04 | 工作區通知及跨裝置去重 | [p2.test.mjs:47](p2.test.mjs#L47) |
| D04.05 | 收藏、版本與閱讀進度 | [p2.test.mjs:16](p2.test.mjs#L16) |
| D04.06 | 獨立討論室與指定主持 | [members.test.mjs:1632](members.test.mjs#L1632) |
| D05.01 | 按整體工作選人，保留稀缺能力 | [native/assignment.mjs:93](native/assignment.mjs#L93) |
| D05.02 | 兩輪討論、預算與決議 | [members.test.mjs:1666](members.test.mjs#L1666) |
| D05.03 | 核對原件、證據與異議 | [native/evidence.mjs:77](native/evidence.mjs#L77) |
| D05.04 | 本機額度與供應商狀態，實際帳單待驗 | [policy.mjs:220](policy.mjs#L220) |
| D05.05 | 最小分享及撤權，真人隔離待驗 | [members.test.mjs:862](members.test.mjs#L862) |
| D05.06 | 私人能力統計和重設 | [native/assignment.test.mjs:71](native/assignment.test.mjs#L71) |
| D06.01 | 原生頭像與名稱同步，真機待驗 | [native/gadget-identity.mjs:409](native/gadget-identity.mjs#L409) |
| D06.02 | 分層偏好與大腦快照，原生變更待驗 | [native/gadget-brain.mjs:281](native/gadget-brain.mjs#L281) |
| D06.03 | 授權歷史索引，原對話連續同步待驗 | [native/source-readers.test.mjs:98](native/source-readers.test.mjs#L98) |
| D06.04 | 技能清單、可用狀態與指令，安裝待驗 | [native/gadget-brain.mjs:105](native/gadget-brain.mjs#L105) |
| D06.05 | 換綁後隔離舊資料，真機重連待驗 | [members.test.mjs:1910](members.test.mjs#L1910) |
| D06.06 | 原生協定、授權與撤銷，外部服務待驗 | [native/native.test.mjs:143](native/native.test.mjs#L143) |
| D06.07 | 首用接入與身分展示，真人待驗 | [ui-app.mjs:847](ui-app.mjs#L847) |
| D07.01 | 長文、文字與圖片附件，其他原始格式部分支援 | [members.test.mjs:2009](members.test.mjs#L2009) |
| D07.02 | 採用版本、段落、局部修訂 | [p2.test.mjs:214](p2.test.mjs#L214) |
| D07.03 | 條件追蹤與失效 | [p4.test.mjs:84](p4.test.mjs#L84) |
| D07.04 | OmniKeep 依最新限制只讀，雙向寫入未開放 | [native/source-readers.test.mjs:170](native/source-readers.test.mjs#L170) |
| D07.05 | 單一執行來源與補跑 | [native/native.test.mjs:668](native/native.test.mjs#L668) |
| D07.06 | 里程碑、計畫和決議 | [ui-app.mjs:2265](ui-app.mjs#L2265) |
| D07.07 | 去重、密度與安靜時段 | [p2.test.mjs:169](p2.test.mjs#L169) |
| D07.08 | 衍生工作影響分析 | [p2.test.mjs:276](p2.test.mjs#L276) |
| D08.01 | 首頁待決、助理和接續 | [ui-app.mjs:1060](ui-app.mjs#L1060) |
| D08.03 | 任務歷程與決議，完整聊天延後 | [ui-app.mjs:1580](ui-app.mjs#L1580) |
| D08.04 | 狀態、類型與執行進度 | [ui-app.mjs:1631](ui-app.mjs#L1631) |
| D08.05 | 多欄、開啟成果分頁、版本並排與搜尋快捷鍵 | [ui-app.mjs:2059](ui-app.mjs#L2059) |
| D08.06 | 搜尋與意圖辨識，全量語意索引延後 | [p2.test.mjs:183](p2.test.mjs#L183) |
| D08.07 | 依連線與人數逐步展開 | [ui-app.mjs:2084](ui-app.mjs#L2084) |
| D08.08 | 方案 A 三主題與裝置偏好 | [verify-owner-journey.py:404](verify-owner-journey.py#L404) |
| D09.01 | 情境首頁、進行中與未讀 | [ui-app.mjs:1075](ui-app.mjs#L1075) |
| D09.02 | 助理頭像、問候和主題 | [ui-app.mjs:2493](ui-app.mjs#L2493) |
| D09.03 | 待決原因與影響，缺資料明示 | [verify-owner-journey.py:77](verify-owner-journey.py#L77) |
| D09.04 | 延後及指定回來時間 | [ui-app.mjs:1139](ui-app.mjs#L1139) |
| D09.05 | 段落選取與局部採用 | [p2.test.mjs:214](p2.test.mjs#L214) |
| D09.06 | 雙端草稿、閱讀位置與衝突 | [members.test.mjs:1889](members.test.mjs#L1889) |
| D09.07 | 分工理由及依據 | [native/assignment.mjs:84](native/assignment.mjs#L84) |
| D09.08 | 專注閱讀與工作欄寬 | [ui-app.mjs:459](ui-app.mjs#L459) |
| D10.01 | 獨立連線與助理識別 | [native/store.mjs:244](native/store.mjs#L244) |
| D10.02 | 跟隨原名或暱稱，原生改名待驗 | [ui-app.mjs:319](ui-app.mjs#L319) |
| D10.03 | 個人化資料核對與停止同步 | [members.test.mjs:1910](members.test.mjs#L1910) |
| D10.04 | 原生大腦同步及備份，真機待驗 | [native/gadget-brain.mjs:456](native/gadget-brain.mjs#L456) |
| D10.05 | 按身分分開換綁，跨安裝自動辨識尚待驗 | [native/store.mjs:281](native/store.mjs#L281) |
| D10.06 | 六項接入驗收，原對話待驗 | [ui-app.mjs:309](ui-app.mjs#L309) |
| D10.07 | 首位合格助理自動擔任主助理 | [members.test.mjs:1938](members.test.mjs#L1938) |
| D10.08 | 配對流程與恢復，真機中斷待驗 | [ui-app.mjs:413](ui-app.mjs#L413) |
| D10.09 | 暫停接單、解除連線、保留成果與移除同步資料 | [members.test.mjs:2009](members.test.mjs#L2009) |
| D11.01 | 主助理、協作者、專長與工作區暱稱 | [ui-app.mjs:305](ui-app.mjs#L305) |
| D11.02 | 結構化分工條件與私人實績 | [native/assignment.test.mjs:91](native/assignment.test.mjs#L91) |
| D11.03 | 預設僅點名，可暫停接單 | [ui-app.mjs:327](ui-app.mjs#L327) |
| D11.04 | 全案配置與指定保留 | [native/assignment.mjs:93](native/assignment.mjs#L93) |
| D11.05 | 指定失聯不靜默改派 | [members.test.mjs:160](members.test.mjs#L160) |
| D11.06 | 新舊工作分流及交接保護 | [members.test.mjs:1910](members.test.mjs#L1910) |
| D11.07 | 選人理由和交辦內容 | [native/assignment.mjs:84](native/assignment.mjs#L84) |
| D11.08 | 專案主持、成員與預算 | [members.test.mjs:1666](members.test.mjs#L1666) |
| D11.09 | 缺少能力時拒絕並提示 | [native/team.mjs:122](native/team.mjs#L122) |
| D12.01 | 原生身分和個性，真機待驗 | [native/gadget-identity.mjs:409](native/gadget-identity.mjs#L409) |
| D12.02 | 本裝置稱呼、時區、偏好與隱私 | [ui-app.mjs:2492](ui-app.mjs#L2492) |
| D12.03 | 自然語言先產生設定草稿 | [ui-app.mjs:81](ui-app.mjs#L81) |
| D12.04 | 偏好解析與權限分開 | [continuity.mjs:99](continuity.mjs#L99) |
| D12.05 | 四種模式與寫入限制 | [continuity.mjs:27](continuity.mjs#L27) |
| D12.06 | 主動開啟、重複修訂建議與忽略 | [p4.test.mjs:269](p4.test.mjs#L269) |
| D12.07 | 忘記與相依資料失效，原生端待驗 | [p4.test.mjs:43](p4.test.mjs#L43) |
| D12.08 | 送出前核對資料和綁定 | [continuity.mjs:117](continuity.mjs#L117) |
| D12.09 | 說明繼承、來源與排除條件 | [ui-app.mjs:1427](ui-app.mjs#L1427) |
| D12.10 | 中性預設、分享範本、加密移機，實機待驗 | [p4.test.mjs:123](p4.test.mjs#L123) |
| D13.01 | 提醒、追蹤和排程 | [p2.test.mjs:130](p2.test.mjs#L130) |
| D13.02 | 自願關懷、略過與工作日 | [p4.test.mjs:341](p4.test.mjs#L341) |
| D13.03 | 交付時間、準備和資料時效 | [p2.test.mjs:147](p2.test.mjs#L147) |
| D13.04 | 補跑窗口與跳過 | [p2.test.mjs:86](p2.test.mjs#L86) |
| D13.05 | 執行回執與重送 | [p2.test.mjs:110](p2.test.mjs#L110) |
| D13.06 | 安靜時段與例外 | [p2.test.mjs:169](p2.test.mjs#L169) |
| D13.07 | 合併和通知預算 | [ui-app.mjs:50](ui-app.mjs#L50) |
| D13.08 | 跨裝置讀取與處理 | [p2.test.mjs:47](p2.test.mjs#L47) |
| D13.09 | 晨間與晚間摘要，自願開啟 | [ui-app.mjs:1290](ui-app.mjs#L1290) |
| D13.10 | 預覽對象、時間、授權限制 | [ui-app.mjs:4369](ui-app.mjs#L4369) |
| D13.11 | 待決、未讀、隔日接續 | [ui-app.mjs:1201](ui-app.mjs#L1201) |
| D14.01 | 成果庫與查找 | [ui-app.mjs:1854](ui-app.mjs#L1854) |
| D14.02 | 任務、版本、附件和知識引用分開 | [ui-app.mjs:2007](ui-app.mjs#L2007) |
| D14.03 | 按需原生作品索引，真機待驗 | [native/source-readers.test.mjs:98](native/source-readers.test.mjs#L98) |
| D14.04 | 成果詳情和專注閱讀 | [ui-app.mjs:460](ui-app.mjs#L460) |
| D14.05 | 反白文字、圖片框選及手填頁碼、時間、儲存格 | [verify-p2.py:180](verify-p2.py#L180) |
| D14.06 | 依時序比較、標記金額與限制 | [ui-app.mjs:1974](ui-app.mjs#L1974) |
| D14.07 | 交件、核准與舊版紀錄 | [p2.test.mjs:214](p2.test.mjs#L214) |
| D14.08 | 摘錄分享及撤回，真人待驗 | [members.test.mjs:1632](members.test.mjs#L1632) |
| D14.09 | 主持、異議與整合 | [collaboration.mjs:98](collaboration.mjs#L98) |
| D14.10 | 明示收錄與失效 | [p4.test.mjs:84](p4.test.mjs#L84) |
| D14.11 | 摘要等範本、另開與衍生排程 | [native/source-readers.test.mjs:262](native/source-readers.test.mjs#L262) |
| D14.12 | 可選加密備份附圖和文字預覽，外部儲存及容量清理未開放 | [p4.test.mjs:352](p4.test.mjs#L352) |
| D15.01 | 本機搜尋及按需來源篩選 | [ui-app.mjs:244](ui-app.mjs#L244) |
| D15.02 | 自然語言辨識、預填並確認 | [p4.test.mjs:323](p4.test.mjs#L323) |
| D15.03 | 上下文提示與綁定 | [ui-app.mjs:1388](ui-app.mjs#L1388) |
| D15.04 | 繼續、修訂、另開及複製 | [ui-app.mjs:993](ui-app.mjs#L993) |
| D15.05 | 未讀、釘選與復原 | [ui-app.mjs:1201](ui-app.mjs#L1201) |
| D15.06 | 單人優先、進階設定收合 | [ui-app.mjs:1320](ui-app.mjs#L1320) |
| D15.07 | 已決事項明示附加，不自動復活 | [p4.test.mjs:237](p4.test.mjs#L237) |
| D15.08 | 缺件、拒絕與待決提示 | [ui-app.mjs:1366](ui-app.mjs#L1366) |
| D15.09 | 日常交辦及驗收入口 | [ui-app.mjs:1060](ui-app.mjs#L1060) |
| D15.10 | 依方案 A 採最新四頁，任務另有入口 | [verify-owner-journey.py:777](verify-owner-journey.py#L777) |
| D15.11 | 依定案逐項對帳與隔離驗收 | [verify-owner-journey.py:778](verify-owner-journey.py#L778) |
| test.tabs | 手機四分頁 | [verify-owner-journey.py:389](verify-owner-journey.py#L389) |
| test.recognize | 合成可信來源名稱與可解碼頭像同時出現在首頁 | [verify-owner-journey.py:394](verify-owner-journey.py#L394) |
| test.layout | 四寬雙主題首屏可直接新增與送出，無溢位，捲動與字級達標 | [verify-owner-journey.py:435](verify-owner-journey.py#L435) |
| test.add | 首頁及管理各一個可發現入口，點開接入表單 | [verify-owner-journey.py:778](verify-owner-journey.py#L778) |
| test.post | 重送取回原回執 | [verify-owner-journey.py:504](verify-owner-journey.py#L504) |
| test.retry | 相同請求只存一次 | [verify-owner-journey.py:509](verify-owner-journey.py#L509) |
| test.preview | 明確附加的本次偏好寫入指定工作 | [verify-owner-journey.py:510](verify-owner-journey.py#L510) |
| test.question | 真實原因、影響與延後代價在首屏待決 | [verify-owner-journey.py:517](verify-owner-journey.py#L517) |
| test.runtime | 隔離首派無未預期錯誤 | [verify-owner-journey.py:763](verify-owner-journey.py#L763) |
| flow.1 | 接入與第一位主助理 | [members.test.mjs:1938](members.test.mjs#L1938) |
| flow.2 | 指定與失聯保留草稿 | [members.test.mjs:160](members.test.mjs#L160) |
| flow.3 | 交辦、等待與回覆 | [verify-p1.py:219](verify-p1.py#L219) |
| flow.4 | 成果與修訂 | [verify-p2.py:214](verify-p2.py#L214) |
| flow.5 | 隔日接續 | [verify-p2.py:164](verify-p2.py#L164) |
| flow.6 | 朋友分享預覽與撤權，真人待驗 | [verify-p3.py:280](verify-p3.py#L280) |
| later.1 | 完整聊天系統 | 明訂延後 |
| later.2 | 即時共編 | 明訂延後 |
| later.3 | 完整文件編輯器 | 明訂延後 |
| later.4 | 複雜影音工具 | 明訂延後 |
| later.5 | 全面語意索引 | 明訂延後 |
| later.6 | 其他平台全面接入 | 明訂延後 |
| human.find | 5 秒找到新增 | 真人待驗 |
| human.first | 免提示完成首派 | 真人待驗 |
| human.pending | 5 秒找到待決 | 真人待驗 |
| D03.chat | 沿用最新對話及分頁定案 | 已退役 |
| D08.02 | 沿用最新對話及分頁定案 | 已退役 |
| D04.chat | 沿用最新對話及分頁定案 | 已退役 |
