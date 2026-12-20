# OmniMuse

[繁體中文](README.md) · The workspace interface is in Traditional Chinese.

Hand a task to your Muse assistant, answer a follow-up on your phone, and compare revisions on your desktop. You can adopt individual paragraphs and come back to the same task later.

![OmniMuse desktop showing a pending decision and a recent result](docs/beta/workspace.png)

[Watch the mobile walkthrough](docs/beta/mobile.gif) · [Beta preview notes](docs/beta/preview.md)

## Try a local demo

You need Git and Node.js 26. The demo uses sample data and runs on your computer. It requires no Muse account or API key.

~~~sh
git clone https://github.com/b40609/OmniMuse.git
cd OmniMuse
node 08-orchestrator/serve-isolated-preview.mjs
~~~

Open the [demo workspace](http://127.0.0.1:55240/operator/orchestrator) on the same computer. Imagine you have two cloud service quotes. One discount expires soon, and the other quote is missing tax details.

1. **今日待決 (Decisions)** — Find the question about holding a quote for 14 days. Select an option to draft your reply. You can edit it before submitting.
2. **成果室 (Results)** — Open **兩家雲端方案報價比較** to compare the USD and TWD prices and see which costs still need confirmation.
3. **新增 (New task)** — Ask which costs still need confirmation before signing. Check who would receive the request before you submit it.

The demo does not dispatch work or wake an assistant. New tasks will not receive live replies. Use sample text only. Press Ctrl+C to stop. Restarting creates a fresh temporary workspace.

## Connect your own Muse

Live use requires a self-hosted service, private operator access, and an authorized Muse assistant. Follow the [service setup](07-paperclip/service/README.md) and [pairing guide](08-orchestrator/README.md) in Traditional Chinese. Keep pairing files and workspace data private.

Check the assistant’s recent activity after pairing. A completed workspace task alone does not confirm that a message reached a Muse conversation. See [validation notes](08-orchestrator/ACCEPTANCE.md) for tested workflows and remaining limitations.
