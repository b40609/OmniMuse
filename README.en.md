# OmniMuse

[繁體中文](README.md) · The workspace interface is in Traditional Chinese.

Hand a task to your Muse assistant, answer a follow-up on your phone, and compare revisions on your desktop. You can adopt individual paragraphs and come back to the same task later.

![OmniMuse desktop showing a pending decision and a recent result](docs/beta/workspace.png)

[Watch the mobile walkthrough](docs/beta/mobile.gif) · [Beta preview notes](docs/beta/preview.md)

## Try a local demo

The demo runs on your computer with sample data. It requires no Muse account or API key.

Open the quote comparison under Tasks (任務). Expand each assistant under 本次分工 to inspect the figures cited in the final report, then choose 查看彙整成果. The team overview (我的團隊) shows specialties, connection status and active work. The demo uses seeded examples and sends no live assignments.

**Windows:** Install [Node.js 26](https://nodejs.org/en/download), [download the ZIP](https://github.com/b40609/OmniMuse/archive/refs/heads/main.zip), and extract it completely. Double-click **Start-OmniMuse.cmd**. Keep the console open. If your browser doesn't open, copy the printed URL. Press Enter in the console to stop.

**Terminal:** With Git and Node.js 26 installed, run the following commands.

~~~sh
git clone https://github.com/b40609/OmniMuse.git
cd OmniMuse
node 08-orchestrator/serve-isolated-preview.mjs
~~~

Open the URL printed in the terminal on the same computer. If port 55240 is busy, the demo picks an available port. For a ZIP download, extract it and run just the last command from the folder containing README.md.

Imagine you have two cloud service quotes. One discount expires soon, and the other quote is missing tax details.

1. **今日待決 (Decisions)** — Find the question about holding a quote for 14 days. Select an option to draft your reply. You can edit it before submitting.
2. **成果室 (Results)** — Open **兩家雲端方案報價比較** to compare the USD and TWD prices and see which costs still need confirmation.
3. **新增 (New task)** — Tap the center plus on mobile or the upper-right button on desktop. Ask which costs still need confirmation before signing. Check who would receive the request before you submit it.

The demo does not dispatch work or wake an assistant. New tasks will not receive live replies. Use sample text only. Press Ctrl+C to stop. Restarting creates a fresh temporary workspace.

## Connect your own Muse

Live use requires a self-hosted service, private operator access, and an authorized Muse assistant. Follow the [service setup](07-paperclip/service/README.md) and [pairing guide](08-orchestrator/README.md) in Traditional Chinese. Keep pairing files and workspace data private.

Check the assistant’s recent activity after pairing. A completed workspace task alone does not confirm that a message reached a Muse conversation. See [validation notes](08-orchestrator/ACCEPTANCE.md) for tested workflows and remaining limitations.
