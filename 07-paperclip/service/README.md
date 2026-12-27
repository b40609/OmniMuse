# OmniMuse 常駐入口

Node.js 26，僅用內建模組。下列指令從 `07-paperclip/service` 執行。守護程序以繼承環境啟動 `node ../runtime/start.mjs`。請沿用 [runtime 的啟動契約](../runtime/start.mjs)，包括 WSL 的 `OMNIMUSE_DATA`、`OMNIMUSE_BUNDLE`，以及首次建立帳號時需要的環境設定。

| 設定 | 用途 |
|---|---|
| `OMNIMUSE_HOME` | 本機目前帳號獨用、有寫入權限的絕對目錄，供控制通道及匿名流量紀錄使用。Windows 目錄權限由帳號管理。 |
| `OMNIMUSE_PRIVATE_ORIGIN` | 本人裝置的完整 HTTPS 來源，固定 `:18545`，結尾不加斜線。正式 Serve 要求與 Tailscale Self 的 DNS 名稱相符。 |
| `OMNIMUSE_TUNNEL_FILE` | 僅在 `--tunnel` 使用。指向已授權、由遠端管理的固定 Tunnel 的現有授權檔絕對路徑。Node 只查檔案類型，內容由 cloudflared 自行讀取。 |
| `OMNIMUSE_LOCAL_TEST=1` | 與 runtime 一致的隔離測試模式，拒絕 `--serve` 和 `--tunnel`。 |

## 啟停與健康狀態

~~~powershell
node cli.mjs start
node cli.mjs status
node cli.mjs stop
~~~

預設只啟動上游及兩個回送代理。私網在沒有身份來源時一律 403。前景運行用 `run` 取代 `start`。啟動既有的同一模式會回傳原程序狀態。依 `OMNIMUSE_HOME` 建立本機控制通道，Windows 使用具名管道。跨終端查詢或停止時仍須指定同一目錄。要切換模式或修改環境，先停止再啟動。

正式模式須先完成授權、固定入口與 runtime 配置，可分開啟用。

~~~powershell
node cli.mjs start --serve
# 或從停止狀態同時啟用兩個入口
node cli.mjs start --serve --tunnel
~~~

- `--serve` 僅啟動 `tailscale serve --https=18545 http://127.0.0.1:18544` 前景子程序。啟動前檢查埠號衝突、其他前景 Serve、Funnel，並保存記憶體快照。執行中核對原設定與新增目標。停止只結束自己的子程序，核對設定回復，從不使用全域 reset、off 或寫回舊快照。若原快照未還原，回報 `restore-failed`。停止時，若自己的前景程序已退出且目前轉送沒有衝突，其他埠的變更不算停止失敗。
- 原生模式下，連續兩次取得相同且無衝突的設定、工作帳本可讀且沒有待處理或進行中工作時，只重建一次 Serve 前景程序。啟動前再核對擁有者、設定和工作，條件改變就回到等待。實際啟動才消耗一次機會，連續七次健康檢查成功（預設跨度 30 秒）才解除限制。啟動失敗或穩定前退出會停止自動重試，`status.serveAlert` 回報 `serve-recovery-failed`。保活巡檢將告警寫入 `autostart.jsonl` 的 `paperclip.alert`，互動式 Windows 工作階段會嘗試顯示 15 秒提示。可用 `manage-task.ps1 -Action status` 查看。非原生模式仍須等原快照還原。
- `--tunnel` 啟動 `cloudflared tunnel ... run --token-file <既有檔案路徑>`。遠端規則必須先固定為 `muse.omnikit.dpdns.org` → `http://127.0.0.1:18546`，Host 保留同一主機名，其餘回 `http_status:404`。本機不建立 Tunnel、DNS 或變更規則。以 `127.0.0.1:18547/ready` 觀察連線，正式公網仍須另驗 `../runtime/check-edge.py`。
- `start` 等待就緒，狀態為 JSON。若初次啟動重試、逾時或既有模式不同，結束碼為 1，`running:true` 代表背景仍在運行。以 `status` 的 `ready`、`components`、`restarts`、`errors`、`logErrors` 判讀。程式內可 `await supervise()`，再呼叫 `status()` 和 `await close()`。
- 守護程序若由較高權限的工作階段啟動，一般權限無法連上控制通道。`status` 會回報 `running:true, accessDenied:true`，`ready` 改由本機 `18544`、`18546`、`18547/ready` 判讀，`unverified` 列出無法確認的項目，巡檢紀錄也會寫入。Serve 單獨故障時仍會顯示就緒。`start` 不另起第二份並以 1 結束，`stop` 不會生效並以 1 結束，須由原權限操作。
- Windows 上游僅在連線回報 `ECONNREFUSED` 時啟動。子程序逐行回報 `OmniMuse ready` 後才檢查 `127.0.0.1:18543/api/health` 的 HTTP 200 與 `status=ok`。就緒後每 5 秒檢查，未就緒期間代理拒絕轉送。啟動超過 120 秒、連續三次健康檢查未通過，或程序退出時，自動重啟有問題的元件，連續失敗退避 1 至 30 秒。
- `stop` 對 runtime 先關閉 stdin，最多等 15 秒才發終止訊號。重複停止可安全執行。確認 `shutdownFailed=false`、`logErrors=0` 與啟用元件為 `stopped`。此操作不會撤銷 Muse 綁定、停止遠端配對、移除 DNS 或安裝 Windows 開機排程。

## 流量邊界

**公網** 僅監聽 `127.0.0.1:18546`，固定 Host。依上游 `89c6e38a` 與實帳試跑核准清單，路徑前綴為 `/api/muse/v1/`。

| 方法 | 核准相對路徑 |
|---|---|
| GET | `assets/9/manifest.json`、`assets/9/client.py`、`assets/9/detector.sh`、`assets/9/instructions.md`、`oauth/metadata`、`oauth/authorize`、`signal` |
| POST | `oauth/register`、`oauth/token`、`oauth/revoke`、`queries`、`commands` |
| POST，須明示 `--allow-cleanup` | `cleanup`、`detector-cleanup` |

僅 authorize 接受查詢字串與匹配回呼的 303。公網回應強制 `no-store`，不轉送 Cookie。OAuth 本文上限 16 KiB，其餘 256 KiB。未核准的路徑及方法回 404。

**私網** 僅監聽 `127.0.0.1:18544`。正式身份由 Serve 注入，核對 Host、Tailscale 登入名與單一來源 IP。僅接受與 Self 相同使用者且未標記的裝置，包含本機。寫入及 WebSocket 另核對 Origin。此設計信任同機回送來源，兩個回送埠不可另行對外轉發。私網保留登入 Cookie，支援串流、SSE、WebSocket。回應依內容和用戶端協商 gzip 或 Brotli，僅成功的 `/assets/*` 靜態讀取可私有快取 300 秒，API 和其他頁面均為 `no-store`。上游閒置逾時為 90 秒。

本人通過私網身分檢查、上游就緒後，`GET /operator` 由 [runtime/entry.mjs](../runtime/entry.mjs) 回應，公網沒有這個入口。單獨匯入代理測試時也要保留該模組。

**匿名證據** 啟動時若缺少 `OMNIMUSE_HOME/traffic.jsonl` 會建立空檔，重啟保留舊行。僅為 `signal`、`queries`、`commands`、`oauth/token` 已送完的公網回應追加毫秒時間、固定路由名和狀態碼。範例如下。

~~~json
{"at":1797249600000,"route":"signal","status":200}
~~~

不記錄身分、IP、正文、查詢字串或憑證，無法單靠這份檔案區分兩位工作者。寫入錯誤會累加 `logErrors` 並令 `ready=false`。

## 主控整合測試

~~~js
import { startProxies, PUBLIC_HOST } from './proxy.mjs';
const gates = await startProxies({
  home: process.env.OMNIMUSE_HOME,
  privateOrigin: 'https://phone.example.test:18545',
  identity: { login: 'owner@example.test', allowedIps: ['100.64.0.2'] },
});
try {
  // 使用 node:http 指定 Host，私網另帶 Tailscale-User-Login 和 X-Forwarded-For。
  // 私網寫入與 WebSocket 需 Origin 等於 privateOrigin。
  console.log(PUBLIC_HOST, gates.publicServer.address().port, gates.privateServer.address().port);
} finally { await gates.close(); }
~~~

固定上游 127.0.0.1:18543。獨立測試可覆寫 upstreamPort、privatePort、publicPort，後兩者設 0 由系統配發。未傳 identity 時私網一律 403。未傳 home、privateOrigin 時使用同名 OMNIMUSE 環境變數。此函式不會啟動 runtime、Serve 或 Tunnel。

## 重跑本機驗收

已就緒的 Serve 在同一擁有者、同一主機與原本的前景轉送設定都能核對，且 Tailscale 明確回報離線時進入 `waiting-network`。此時 `ready=false`，私網存取暫停。保留原程序，每輪重驗，恢復後重新核對裝置清單。設定異動、身分變動、監聽消失或讀取錯誤沿用原有防護。`startFailures` 計算未取得工作階段的啟動失敗，`restarts` 計算原工作階段結束後的重啟嘗試。

一般測試直接執行 `node --test *.test.mjs`。完整驗收可額外以本機 Python 標準程式庫發送預設 UA，以及讓上游實際延遲 61 秒。

~~~powershell
$env:OMNIMUSE_TEST_PYTHON = 'python3.11.exe'
$env:OMNIMUSE_TEST_SLOW = '1'
node --test --test-reporter=spec *.test.mjs
~~~

測試只用本機動態埠和隔離的 `.test-output/`。HTTP、串流、CLI、子程序與 stdin EOF 為實跑，Paperclip、Serve 和 Tunnel 使用測試替身。真上游整合由 [runtime/smoke.mjs](../runtime/smoke.mjs) 執行。正式 DNS、雲端連線、手機與 24 小時試跑需分別驗收。
