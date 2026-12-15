# Wake-Triggered Dispatcher（跨喚醒派工橋接）

針對 Meta Muse 雲端 VM「排程／事件喚醒執行、閒置關機」特性所設計的本機橋接器。**零改上游 Paperclip 核心與 `asset9/client.py`**，沿用既有 `service/` 的匿名 `traffic.jsonl` 與 WSL `omnimuse` 原生 `stored_board` 登入。

## 解決什麼問題

Paperclip 直接建立並指派 `todo` 任務給 Muse 時，上游強制鎖定 10 分鐘 `acceptByUnixMs`（`muse.ts:219`），連逾時 2 次（約 20 分鐘）後會將任務轉為 `blocked`（`status-arbiter.ts:450-460`）。若 Muse VM 當時正處於停機休眠，任務會被鎖死而無法自動接單。

本工具改採上游原生支援的 `backlog` 佇列與 CAS 原子晉升機制（`issues.ts:729-742,15107-15138`）：

1. 平常把交給 Muse 的任務建在 **`backlog`**（指派給目標 Muse），不會觸發空轉與逾時鎖死。
2. 本機常駐監聽 `OMNIMUSE_HOME/traffic.jsonl`：一旦偵測到 Muse VM 醒來送出 `signal 200`，即刻檢核目標 worker 的 `muse-binding` 狀態（`ready`、`active`、零在途作業、零待答輸入、零不確定操作、零 stop hold、無其他 `todo`/`in_progress` 任務）。
3. 確認安全空閒後，每次只以原生 CAS API `PATCH /api/issues/:id`（精確 payload `{"status":"todo","expectedStatusVersion":N}`）晉升 **1 件** `backlog` 任務（優先級 `critical > high > medium > low`，同級按建立時間先進先出），讓醒著的 Muse 在 5 秒內透過原裝 detector 接單交付。
4. 遇到 `409 Conflict` 安全跳過不覆蓋；遇到 `402`/`429` 自動寫入 `pause.json` 停派；長時間無訊號視為正常 VM 休眠而非故障。

## 私有設定（WSL `omnimuse`）

在 `$OMNIMUSE_DATA/wake/`（`0700`）放置 `workers.json`（`0600`，勿放入 Git）：

```json
{
  "workers": [
    {
      "name": "muse-trial",
      "companyId": "<公司 UUID>",
      "agentId": "<代理 UUID>",
      "bindingId": "<綁定 UUID>",
      "generation": 1,
      "doorbellEmail": "omnimuse-mochi@muse.ai"
    }
  ]
}
```

### 自動門鈴喚醒（選用）

若在 worker 中設定 `doorbellEmail`（嚴格限定 `@muse.ai`）並在 `$OMNIMUSE_DATA/wake/doorbell.env`（`0600`，勿入 Git）提供寄信憑證，當全站休眠（`online=false`）或在多 worker 模式下個別 worker 休眠（`worker-sleeping`）且偵測到可晉升之 `backlog` 任務時，`watch` 會自動寄出 1 封無敏感內容的門鈴信獨立喚醒該 VM（預設每 worker 冷卻 15 分鐘、每日上限 24 封、同單最多 2 次）：

- **SMTPS 465（如 Gmail App Password）**：`OMNIMUSE_DOORBELL_MODE=smtp`、`OMNIMUSE_SMTP_HOST=smtp.gmail.com`、`OMNIMUSE_SMTP_PORT=465`、`OMNIMUSE_SMTP_USER`、`OMNIMUSE_SMTP_PASS`、`OMNIMUSE_SMTP_FROM`
- **Resend API**：`OMNIMUSE_DOORBELL_MODE=resend`、`OMNIMUSE_RESEND_API_KEY`、`OMNIMUSE_DOORBELL_FROM`

> **Meta Muse 喚醒前置條件（實測確認）**：每一隻要使用自動門鈴喚醒的 Muse 帳號，都必須由使用者本人先在該帳號的 **`Settings > Connectors > Muse Mail`** 將寄件信箱（`OMNIMUSE_SMTP_USER` / `OMNIMUSE_DOORBELL_FROM`）驗證為 **`ACTIVE` owner**（`muse-mail owners list` 可查）。未驗證寄件人的來信即使 SMTP 送達且無退信，Meta Muse 仍會將其歸類為外部未信任內容而不啟動 mail worker 喚醒 VM。

## 指令

```sh
node cli.mjs doctor
node cli.mjs status
node cli.mjs once --approved-wake
node cli.mjs watch --approved-wake
node cli.mjs pause maintenance
node cli.mjs resume
```

## 離線測試

```powershell
node --test wake.test.mjs
```
