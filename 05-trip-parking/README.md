# 汽車與黃牌重機出發前的免費停車查核

建議由 Omi 收訊端先判定開車或騎黃牌的意圖，使用官方費率、道路兩側清單及汽車、黃牌與步行路網產生第一則回覆。街景只用於補查。現有倉庫是技能包，沒有 Muse 收訊服務原始碼。**這一版已實跑執行機和本機轉接器，尚未驗證 Muse 收訊端。**

## 接入 Omi

- 將本目錄部署到 Muse 的 `~/workspace/custom-skills/omi-trip-parking/`，使用 Python 3.11 以上。沿用 `~/workspace/pc-link/t3_ssh.py` 的 SSH 設定，由 Muse 連到 Windows。目的地、位置和公開資料只走 stdin。不要把帳密或使用者輸入放進命令。
- 在**原始訊息進來、模型或串流開始前**同步執行 `omi_gate.dispatch(event, normal_reply)`，直接交付其回傳文字。非 Python 主控可用 `python3 -B omi_gate.py` 接單一 JSON，只有 `action=pass` 可啟動原模型。遇到 `replace`、`hold`、逾時、非 JSON 或程式失敗，禁止一般回覆覆蓋結果。若平台只接受技能，必須另接可控制送出的上游，僅放 SKILL.md 或改 AGENTS.md 無強制力。
- 事件範例 `{"mode":"car","destination":"南科考古館","location":{"latitude":23.11,"longitude":120.28},"finish":"北港朝天宮"}`。支援 `text` 的常見說法，跨訊息的行程由主控保留結構化 mode、destination。黃牌用 mode=yellow。未傳定位時讓 Maps 用裝置現位。finish 是停留後的下一站，缺省沿用目的地。until 為含時區的預計離開時間，省略時依下列情境決定查核區間，超過 24 小時的行程要在出發前重查。
- 回覆產生器從結構化資料重建文字，檢查名稱、來源、順序、距離和重複。已核三處才標 `complete=true`。不足三處明列可核實數量，零處不提供找位連結。無法辨識目的地或服務中斷只回安全提示。沒有持續追蹤使用者、發送定位給地理編碼服務或自動發訊息。
- [TDX 認證](https://github.com/tdxmotc/SampleCode)由 Muse 行程程序透過環境變數 `TDX_CLIENT_ID`、`TDX_CLIENT_SECRET` 取得，未配置時可用 `~/workspace/parking-data/tdx-*.json` 中縣市 CarPark 快照及 `stops-*.json` 的 StopPosition 陣列。自動查詢按目的地所在縣市選擇，無縣界才採事件 city。只傳公開欄位。實際會員帳號及回應格式仍需在 Muse 驗證，不將 TDX 基本資料當成即時空位。

## 三種免費停車組合

沿用單筆 stdin JSON，未指定時選久停。首則回覆列出所選組合，audit.plan 含 vehicle、scenario、until、依序排列的 options（位置、步行分鐘、來源、類型、費用證據、時限、風險）及補給路線 detour。每組至多三筆。以 `audit.plan.verified_count` 表示已核數量，收訊端會依來源重新計數，只有已核三處才接受 `complete=true`。已核依據為公有免費場、查核車格與路側、曾實停免費紀錄或明列免費開放的 OSM 場，均不保證當日可停。補給、待查、過期及同段或航照推估都不計數。推估僅補列於 options 供現場查核，不能擠掉已核位置。依序導航及補給終點只採已核位置，已核零處不產生導航。價格不明、付費、折抵、限時、僅供臨停、無管理依據的空地均排除。現場限制優先。

| scenario | 預設時段（台灣時間） | 取捨 |
|---|---|---|
| outing 久停出遊 | 4 小時 | 公有場、查核車格、查核路肩或無標線路側、曾實停路肩或 OSM 明列免費的開放場、同段推估、獨立航照推估，依序優先。同級看步行時間。 |
| quick 短停採買 | 20 分鐘 | 先看步行分鐘，同分鐘按久停順序。離車購物仍算停車。明列超過 30 分鐘時採久停。 |
| overnight 過夜 | 到接下來的 08:00 | 只採 TDX 明列全天開放的免費公有場，依步行時間排序。until 明列跨日也用過夜。僅有免費清單、全天計費時段或過往路肩紀錄均不足。 |

低風險指公有場或有效車格查核，中指查核路側、曾實停路肩或 OSM 免費場，較高指附近實停與航照推估，高指僅有航照佐證的路肩。這是現場還需核對多少事項的分級。車種、距離與法源見 [PARKING_LAW.md](PARKING_LAW.md)。可信路側資料可用 allowed_modes 限定 car、yellow，fee、maxstay、temporary_only 明示衝突就排除。黃牌的 Google Maps URL 沿用 driving 加 avoid=highways，這是[規劃偏好](https://developers.google.com/maps/documentation/urls/get-started#directions-action)，無法鎖定本機路線。

事件可傳 `{"text":"騎黃牌重機去南科考古館，沿途超商和加油","location":"22.997,120.212"}`，或用 mode=yellow、stops=["convenience","fuel"]。Windows 入口另支援 -Mode yellow -Scenario quick -Convenience -Fuel。

順路以出發地到第一處已核停車備案為基準。從同版地圖路線頂點 60 公尺內選每類最多六個店點，實際繞行按先後順序一起重算，每點貼路 35 公尺內，合計增加不超過原里程 10%、500 公尺及 120 秒，含店點與路網接點估距，不含停留。無法兩者兼顧就取符合條件的一處。沒有起點或合格路線即略過。補給時拆成到第一處、續找剩餘車位和直達終點三段，避免遺漏中途點。營業、進出與現場停放另依店規。

以 `python3 -B scenario_check.py <資料目錄> <起點緯度,經度> <閘門路徑>` 查驗首則回覆、順序及補給分段。會輸出私人位置資料，請勿提交。這組回放針對目前版本地圖、實停日期和無 TDX 快照的環境。

## 哪些位置可列入

臺南或臺中的市府對照資料失效時，當次查詢回傳 `hold`，避免其他來源把收費場補回。OSM 明列的車種禁用或條件限制也會排除 35 公尺內的其他候選。TDX 逐筆查核，單筆座標無效會提示缺欄並略過該筆，其他場站的收費紀錄仍生效。座標有效但名稱缺漏時保留排除範圍。明列停留上限、住戶資格、否定全天開放等限制時，即使另寫有全天開放也不列入。臺南免費清單拒絕的有效座標、OSM 另列的費率、條件或專用說明同樣排除 35 公尺內的其他候選。

1. 公有場以一般小客車格為基礎。黃牌須再確認場規、車種與費用。臺南市需列為公有免費、有一般小型車位、無收費時段或費率、無專用限制，排除共用座標與已知零位。另查收費、民營、即時與 OSM 衝突。TDX 限 24 小時內快照，明列免費、公有、全天、小客車適用，條件不明不採用。免費前幾小時、折抵、空白價格、到處有人停均不算。南科二路立體場因[管理局收費管理要點](https://www.stsp.gov.tw/STSIPA_UPLOAD/Regulation/1748835136963.pdf)與[園區說明](https://w3.stsp.gov.tw/web/WEB/Jsp/Page/cindex.jsp?PageNbr=4&frontTarget=DEFAULT&thisRootID=94)有條件收費，明確排除該座標周邊 35 公尺。
2. 以目的地 600 公尺內可取得的道路幾何，每段每側最多相隔 20 公尺取樣，向中心線外移約 5 公尺。這是補查清單，不能代替目視、測寬或公告。執行機以 `sh trip.sh <資料目錄> --audit` 從 stdin 讀事件並輸出 review。路肩不要求有格線。詳見[台灣法規、現場檢核與圖資限制](PARKING_LAW.md)。路肩可依下列逐點查核，或依末段的實停與航照條件列為候選。
3. 受信任目錄的 `curbs.json` 是紀錄陣列。每筆含 sample_id、point、road、side、source（authority 或 field_audit）、reference、checked、expires。須在取樣點 5 公尺內，來源可追溯，檢核時間 24 小時內且有效期涵蓋停留。所有布林檢查見 `parking.py` 的 verified_curbs。包括公共道路、路面邊線、寬度、方向、出入口、行人動線、消防、無禁停、無阻礙、無特殊與臨時管制、全日免費。資料夾必須由可信查核者維護，程式不驗證照片真偽。
4. 依[道路交通安全規則第 111、112 條](https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=K0040013)，排除禁止臨停處、交岔路口與公車招呼站 10 公尺內、消防栓與消防車出入口 5 公尺內、公共場所出入口、妨礙通行等。程式對已知站點及消防栓或出入口另採 15、10 公尺保守範圍。這是定位誤差緩衝。路口等缺圖條件仍須獨立查核。
5. 篩選 1.8 公里半徑、步行估計 25 分鐘內，依情境排序，排除同名或相距未滿 60 公尺的重複點。依車種逐段檢查路網，步行路網估至地圖定位點。具名場館若在 map_notes.json 有主要入口對照，且本機圖資同時命中場館和唯一入口，就用入口估時與導航，audit.center 保留原中心，停車點貼路上限 60 公尺、目的地 100 公尺，間隙以每秒 1.2 公尺計。未核實實際出入口、跨越障礙或即時空位。依 [Google Maps URLs](https://developers.google.com/maps/documentation/urls/get-started)產生最多三個依序中途點與無中途點的直達連結。部分客戶端可能忽略中途點。

## 執行機與驗收

Windows 入口為 `pwsh -File C:/osrm-tw/omi-parking-1213/trip.ps1 南科考古館`。WSL Ubuntu 24.04 的資料目錄為 `/mnt/c/osrm-tw/omi-parking-1213`。將 trip.sh、parking.py、plans.py、omi_gate.py、smoke.py、field_check.py、map_notes.json、trip.ps1 放入同一目錄。trip.sh 啟動既有 Docker 容器並檢查就緒，僅綁定 loopback。重建時使用同一份台灣 PBF 和新目錄。

- 以 `uv run --no-project --with osmium==4.4.0 python build_index.py <PBF> <新目錄>/tw.db` 建索引，並以 `uv run --no-project --with osmium==4.4.0 python road_rules.py <PBF> <新目錄>/road_rules.json` 建立同版路側限制。舊版索引可將相同時間戳的限制檔放在執行機資料目錄。改用 build_counties.py 與 counties.json 建縣市界。缺整縣市多邊形時以行政區界補足，未保證所有離島與區界。索引超過 30 天停止推薦。尚未安裝排程自動重建。
- [OSRM](https://github.com/Project-OSRM/osrm-backend/releases) v26.11.0 各自在獨立目錄使用 foot.lua、car.lua 跑 osrm-extract、osrm-partition、osrm-customize，最後 osrm-routed --algorithm mld。容器 omi-parking-foot 對應 5127、omi-parking-car 對應 5128，皆轉至容器 5000。黃牌只用獨立的既有本機 OSRM 5001（OMI_YELLOW_PORT），須預先啟動。缺路徑不回退汽車。
- `python -B -m unittest -q` 驗證攔截與拒絕條件。在 WSL 執行 `python3 -B smoke.py /mnt/c/osrm-tw/omi-parking-1213` 走完整本機查詢。詳見 [驗證與資料來源](VALIDATION.md)。上線還要以 Muse 實際訊息重播、確認沒有先送模型串流，並在手機點開兩條連結。
- 其餘出遊、沿路停靠與重機規則見 [方法](方法.md)。

## 既有 pc-link 接入與回復

1. 在 Muse 端先備份現行收訊處理器和設定，記錄雜湊及回復路徑。隔離送出端，保留原本的事件解析、定位與行程狀態。不要修改規則檔。
2. 在執行機本目錄用 `python -B bundle.py parking-plans.pyz` 建立新檔，記錄 SHA-256。Muse 可透過既有 SSH 執行固定命令 `wsl.exe -d Ubuntu-24.04 --exec cat /mnt/c/osrm-tw/omi-parking-1213/parking-plans.pyz`，以 binary stdout 存到新檔，核對部署端公布的雜湊。不要從範本複製連線設定。
3. 在 Muse 的收訊服務環境先跑 `python3 -B parking-plans.pyz --verify`。正式處理事件時移除 --verify，輸入單一 JSON，依上面接入契約處理 stdout。退出碼 2 仍要讀 hold。只有 pass 放行。會員查詢沿用服務既有的 TDX 環境變數。若僅在 Windows 回放，可透過 SSH 執行下面命令，不帶會員資料。
4. 在真實收訊入口注入同一事件，截留送出，核對只回一則、一般模型零呼叫、順序與定位。另驗反例與斷線。若驗收不符，停止發送停車結果並回復處理器備份。

```text
wsl.exe -d Ubuntu-24.04 --exec env OMI_PARKING_LOCAL=/mnt/c/osrm-tw/omi-parking-1213 python3 -B /mnt/c/osrm-tw/omi-parking-1213/parking-plans.pyz --verify
```

受信任資料目錄的 observations.json 接受實停回報陣列。type=white_edge、source=observed_free、reported 為日期，另需 name、road、point。實停紀錄需距同路名最近取樣 8 公尺內，日期不得在未來，至離開時須未滿 30 天。未註日期或過期的紀錄只供補查。

## 跨縣市候選

- 全台底圖的汽車停車場須同時明列 fee=no 和 access=yes 或 public。排除條件費率、繳費資訊、車種或時段限制、顧客專用及已知反證。無名場以方位與直線距離辨識，步行時間另走步行路網。場站圖資不代表即時狀況。
- 路肩可以沒有正式車格或附近實停紀錄。map_notes.json 的 aerial_edges 保存逐點人工檢視資料。檢視未滿 30 天、白線外可辨認整車或估寬至少 2.3 公尺、國土測繪中心 PHOTO2 圖磚包含座標，才進入同版道路、同側 8 公尺樣點、禁停及路徑檢查。檢視日不等於拍攝日。航照無法確定產權、告示與現況，若整車無法停在白線外、出入口受阻，或有紅黃線、私人、禁停、繳費告示就跳過。兩種新來源均不供過夜。
- 六福村以園區與入口的 OSM 識別碼配對，步行時間估到入口。福源路三點依人工判讀建立，未自動辨識全台航照。資料過期或不再對應路網時須重新查核，不補入未查核樣點。
- 以 `python3 -B cross_check.py <資料目錄> <閘門套件>` 實跑兩處指定地點及八處跨縣市樣本。stdout 依序保留閘門原始 JSON，stderr 列出命中與估時。檢查座標、步行時間、依序導航、直達連結與現場免責說明，在 4998 版資料與未過期紀錄下，六福村已核 0/3，三處航照推估不導航。劍湖山已核 1/3，只導向雲 212 曾實停點，兩處同段推估不導航。兩處皆須回 `complete=false`，另驗加測地點過半已核三處。輸出留在私人目錄。

## 增量圖資

在有 osmium 的環境依序執行 `python refresh.py <前一期PBF> <新目錄> <下一期序號>` 與 WSL 內的 `sh stage_routes.sh <序號> <新目錄>`。使用 [Geofabrik 台灣差異檔](https://download.geofabrik.de/asia/taiwan-updates/)，僅允許前一期時間戳吻合的底圖。重編碼後不應以整包下載的 MD5 驗證增量產物。先在隔離副本建立純數字 map-release 檔並驗證，再切換正式目錄的同名檔。回復時還原前一版指標，原本無指標時移開該檔。舊路網與索引保留。尚未設定自動排程。

同段推估另需 map_notes.json 逐點航照紀錄。最近樣點須同一路段、同側且在 8 公尺內，離有效實停點 60 至 350 公尺，航照檢視未滿 30 天，能辨認整車停在邊線外或估寬至少 2.3 公尺。檢視日期不代表拍攝日期。雲 212 的航照來源和人工判讀見該檔，跨年 12/30 至 1/1 保守停用。若實停點有站牌、費率、有效查核反證等衝突，連帶停用該筆推估。原始道路樣點一律維持 unverified。出發前要重查，不能從航照確認告示、臨時管制或即時空位。現場須整車停於白線外，無紅黃線、禁停牌、私人告示、收費或通行妨礙，以現場標誌為準。

臺中以市府[收費資訊](https://data.gov.tw/dataset/83754)和[位置資料](https://data.gov.tw/dataset/84195)的唯一公有場編號比對。僅採明列免費、全時段適用、有車格且未發現限制的場站。資料來源失效或費率不明不推薦。

升級須同步執行機的 parking.py、plans.py、map_notes.json、road_rules.json 和收訊端閘門套件，舊閘門不接受新增來源。實停資料留在執行機。以 python3 -B field_check.py <資料目錄> <緯度,經度> <套件路徑> 對本機正式資料回放。輸出含起點，只留在私人目錄。
