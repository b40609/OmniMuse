# 免費停車驗證紀錄

2026-12-13，Windows PowerShell 入口、WSL Ubuntu 24.04 本機轉接器、OSRM 雙路網與市府公開資料。未連上 Muse，未使用會員 TDX，無現場查核。這組為可重跑回歸案例，沒有做盲測，不能推估全台準確率。

## 實跑結果

Windows 和 Ubuntu 各跑 `python -B -m unittest -q`，皆為 14 tests OK。PowerShell 入口帶測試定位與不同終點，結束碼 0。輸出首條依序經過以下三處，第二條只含最後目的地，沒有殘留原始定位與停車點。

- 停 4 停車場 23.098677,120.280100，步行約 10 分。
- 廣停 3 停車場 23.112047,120.280970，步行約 19 分。
- 迎曦湖北側停車場 23.089256,120.286029，步行約 20 分。

部署目錄執行 `python3 -B smoke.py /mnt/c/osrm-tw/omi-parking-1213`。路網已啟動、快取可用，每處一次，時間不含啟動 WSL、遠端 SSH 或會員查詢。輸出依序為目的地、動作、可列數、路側取樣數、秒數。

```text
南科考古館 replace 3 1888 1.77
劍湖山 replace 0 1201 1.54
北港朝天宮 replace 0 3024 0.43
安平古堡 replace 3 2671 0.49
赤崁樓 replace 0 5255 0.77
奇美博物館 replace 0 2213 0.51
臺北101 replace 0 3618 0.83
高雄市立美術館 replace 0 2093 0.75
雲212 317191853/25/1/-1 (23.614575064387108, 120.57722070539008) unverified 3.48 m
complete 2 / 8
```

劍湖山的回歸座標只用於測試比對。3.48 公尺是最近樣點到指定路肩座標的平面估距。取樣不代表看過影像、判定有空間或證實合法。未核足三處時仍輸出限制說明，絕不轉推付費場。臺北的「臺／台」異體已納入，缺高雄整體行政界時由行政區補足。

## 資料選擇與失敗模式

- [臺南市公有免費停車場](https://data.gov.tw/dataset/102775)年更、免費、政府資料開放授權條款第 1 版。實取 96 筆，另取[公有收費](https://data.gov.tw/dataset/102773) 312 筆、[民營](https://data.gov.tw/dataset/102774) 344 筆、[即時車位](https://data.gov.tw/dataset/102772) 272 筆。快取分別為靜態一小時、動態三分鐘。更新快取不會讓舊公告變新。首輪僅看免費清單，誤納同址與管理機關有條件收費場，已修正。
- [交通部 TDX](https://data.gov.tw/dataset/161174)縣市基本資料標示每四小時、開放授權第 1 版、免費。API 仍有[會員、用量與服務方案](https://tdx.transportdata.tw/data-service/basic)限制。匿名查詢回覆 Valid API Key Required。TDX 不涵蓋所有未劃路肩。[雲林縣 CSV](https://data.gov.tw/dataset/160687)實取 93 筆，當地汽車收費和大型車免費混在同欄，且許多費率以橫線表示，未作免費依據。[停車地圖](https://parking.autoit.studio/about)自述雲林路外為舊快照，僅作搜尋線索。
- [Geofabrik 台灣圖資](https://download.geofabrik.de/asia/taiwan.html)採 [OpenStreetMap ODbL](https://www.openstreetmap.org/copyright)，須標示出處，散布衍生資料庫應遵守相同授權要求。測試 PBF 時戳 2026-12-11T21:21:20Z。縣市索引 22 個代碼。用 [PyOsmium](https://osmcode.org/pyosmium/) 4.4.0 和 [OSRM](https://github.com/Project-OSRM/osrm-backend/releases) v26.11.0 實跑，均有 [BSD 2-Clause 授權](https://github.com/Project-OSRM/osrm-backend/blob/master/LICENSE.TXT)。本機計算不按查詢付費，會占用主機儲存空間、CPU、記憶體及維護時間。缺漏地圖、地點重名、封路、入口隔牆均可造成誤差。
- 純街景可看標誌、路幅和出入口，漏掃對面或街景過期就可能誤判。這套流程自動列出雙側樣點、檢查費率衝突與導航，對缺少官方資料的路肩會保守漏報。尚無同場人工秒數或實地對照，不宣稱速度倍數、準確率或零違規。沒有批次下載 Google 影像。[街景 API](https://developers.google.com/maps/documentation/streetview/usage-and-billing)需開通計費，使用須遵守[服務條款](https://cloud.google.com/maps-platform/terms)。GLike LINE 和停車大聲公的自動化取用及再利用授權待驗證，未接入。

## 上線驗收

先以 Muse 真實收訊管線隔離重播「目的地＋開車」、附定位、分兩則補交通方式、無定位、騎車、逾時和來源矛盾。檢查第一則是否由程式生成、一般模型呼叫次數、回覆次數和連結順序。手機要實際點開兩條連結。斷線不能轉交模型補位。

另選 24 個未用於開發的地點，市區、郊區、景點、車站各 6 處，平假日各查一次。先封存兩組答案與耗時，再由獨立查核者以同時段公告及現場紀錄核對。分別報告已核實免費合法筆數／總推薦筆數、未能查核筆數、已知可停路段召回率、足三率、步行時間絕對誤差、首則延遲中位數與 P95。收費、私人地、妨礙通行、違規推薦或訊息繞過攔截任一例即暫停上線。空位另計，不與合法性混算。

## 2026-12-13 執行機更新

- 4998 增量索引時間 2026-12-12T21:21:21Z，SQLite quick_check ok，542106 筆道路，22 縣市。步行及汽車路網同版。以獨立目錄回放後才切換正式執行機。
- 執行機 zipapp --verify 和 stdin 都退出 0。南科考古館附定位，停4、廣停3、迎曦湖北側，步行 10、19、20 分。檢查三個依序中途點及停留後直達北港朝天宮。劍湖山實停路肩列入待查，未導入導航。無會員快照。
- 8 處回歸 2 處足三，雲212最近取樣距實停點 3.48 公尺。另在切換前封存 24 個週日樣本，14 個 replace，10 個 hold，僅億載金城與安平樹屋足三。未取得平日與獨立真值，無法據此估計正確率。
- Windows、Ubuntu 各 15 項單元測試通過。未驗證 Muse 真實收訊、手機開啟結果、街景時效或現場管制。
