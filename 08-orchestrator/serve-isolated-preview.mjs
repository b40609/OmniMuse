// Isolated synthetic preview server for Scheme A human acceptance (ROADMAP human.* tests).
// - Fresh temp data dir on every start; no live Muse, no dispatch, no doorbells.
// - Seeds: 1 completed team task with 2 branches, 1 pending askQuestion (今日待決),
//   brain snapshots + 1 learned practice (大腦與學習), connected assistant (助理與連線).
// - Reset between testers: restart this process (state lives in the temp dir only).
//
// Usage: node 08-orchestrator/serve-isolated-preview.mjs   (port 55240, override with OMNI_PREVIEW_PORT)
import http from 'node:http';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createOrchestratorHandler } from './http.mjs';
import { BrainSnapshotStore } from './native/gadget-brain.mjs';

const PORT = Number(process.env.OMNI_PREVIEW_PORT || 55240);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-preview-'));

let handler;
const connectedOnly = new Set([
  '/operator/api/sync', '/operator/api/native/gadget-pairing', '/operator/api/native/sync-profile',
  '/operator/api/native/brain-sync', '/operator/api/native/add', '/operator/api/native/pair',
]);
const server = http.createServer(async (req, res) => {
  const host = '127.0.0.1:' + server.address().port;
  const origin = 'http://' + host;
  const url = URL.parse(req.url, origin);
  if (!url || req.headers.host !== host || url.origin !== origin ||
      (req.headers.origin && req.headers.origin !== origin) ||
      connectedOnly.has(url.pathname) || url.searchParams.get('probe') === '1') {
    res.writeHead(403, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ ok: false, error: 'preview-only', message: '本機示範不開放外部連線或配對。' }));
    return;
  }
  try {
    if (!await handler(req, res)) res.writeHead(404).end();
  } catch {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});
// Never stop or reuse another process on the default port.
if (!process.env.OMNI_PREVIEW_PORT) {
  server.once('error', function retry(err) {
    if (err.code !== 'EADDRINUSE') throw err;
    server.listen(0, '127.0.0.1');
  });
}
server.listen(PORT, '127.0.0.1', () => {
  const origin = `http://127.0.0.1:${server.address().port}`;
  const disabled = async () => { throw new Error('external operations disabled'); };
  handler = createOrchestratorHandler({
    dataDir,
    publicOrigin: origin,
    routineTickMs: 0,
    originalOptions: {},
    doorbellEnvFile: null,
    dispatchLive: disabled,
    probeLive: disabled,
    syncLive: disabled,
    doorbellSender: disabled,
  });

  const { binding } = handler.nativeStore.createPairing({ workerId: 'omi' });
  handler.nativeStore.mutate(s => Object.assign(s.bindings[binding.bindingId], {
    paired: true,
    status: 'ready',
    backgroundReplyVerified: true,
    lastSignalAt: new Date().toISOString(),
  }));

  // Seed second assistant (麻糬) and display-only web-profiles with real cropped mascot avatars
  const { binding: mochiBinding } = handler.nativeStore.createPairing({ workerId: 'mochi' });
  const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
  handler.nativeStore.mutate(s => {
    if (!s.workers) s.workers = {};
    Object.assign(s.bindings[mochiBinding.bindingId], {
      paired: true,
      status: 'ready',
      backgroundReplyVerified: true,
      lastSignalAt: twoHoursAgo,
    });
  });
  handler.ledger.registerWorker?.({ id: 'mochi', label: '麻糬', specialty: '會議與文書助理', ownerMemberId: 'owner' });
  const loadAvatar = name => {
    try {
      const buf = fs.readFileSync(path.join(import.meta.dirname, 'assets', name));
      return 'data:image/jpeg;base64,' + buf.toString('base64');
    } catch { return ''; }
  };
  const nowIso = new Date().toISOString();
  const webProfiles = {};
  const omiAvatar = loadAvatar('avatar-omi.jpg');
  const mochiAvatar = loadAvatar('avatar-mochi.jpg');
  if (omiAvatar) {
    webProfiles[binding.bindingId] = {
      workerId: 'omi',
      generation: binding.generation,
      name: 'Omi',
      alias: 'Omi',
      avatar: omiAvatar,
      importedAt: nowIso,
    };
  }
  if (mochiAvatar) {
    webProfiles[mochiBinding.bindingId] = {
      workerId: 'mochi',
      generation: mochiBinding.generation,
      name: '麻糬',
      alias: '麻糬',
      avatar: mochiAvatar,
      importedAt: nowIso,
    };
  }
  if (Object.keys(webProfiles).length) {
    fs.writeFileSync(path.join(dataDir, 'web-profiles.json'), JSON.stringify(webProfiles));
  }

  const store = new BrainSnapshotStore(path.join(dataDir, 'brain-snapshots.json'));
  const demoFile = content => ({
    exists: true,
    content,
    bytes: Buffer.byteLength(content),
    sha256: createHash('sha256').update(content).digest('hex'),
  });
  const baseFiles = {
    'MEMORY.md': demoFile('- 偏好繁體中文回覆，先講結論\n- 偏好繁體中文回覆，先講結論！\n- 報價比較一律標出原幣與稅額'),
    'AGENTS.md': demoFile('# 做事原則\n- 查證來源再回覆'),
    'IDENTITY.md': demoFile('# 身分\n- Name: 小禾'),
    'USER.md': demoFile('# 關於你\n- 稱呼：小晴'),
    'TOOLS.md': demoFile('# 工具\n- 本機唯讀分析'),
    'HEARTBEAT.md': demoFile('# 巡檢\n- 每日確認待決項目'),
    'PROACTIVE_PREFERENCES.md': demoFile('# 主動提醒\n- 22:00-08:00 安靜'),
    'config/skills.yaml': demoFile('skills:\n  - name: quote-compare-v1\n    enabled: true\n    description: 比較多份報價與稅額\n  - name: quote-compare-v2\n    enabled: true\n    description: 報價單差異核對\n  - name: research-brief\n    enabled: true\n    description: 整理研究摘要\n'),
    'config/home.yaml': demoFile('workspace: ~/workspace\n'),
  };
  store.saveSync(binding.bindingId, {
    vmId: 'preview-vm',
    files: { ...baseFiles, 'SOUL.md': demoFile('舊版個性：只給條列摘要。') },
  });
  store.saveSync(binding.bindingId, {
    vmId: 'preview-vm',
    files: { ...baseFiles, 'SOUL.md': demoFile('用繁體中文回答，先講結論再補細節，語氣直接友善。') },
  });
  store.addPractice(binding.bindingId, {
    title: '供應商報價核對流程',
    detail: '1. 標示原幣與計費期間\n2. 列出漏項與未列稅額\n3. 先給採用建議再附依據',
    sourceTitle: '兩家雲端方案報價比較',
  });

  const ctx = { actorMemberId: 'owner', allowedWorkerIds: ['omi'], grantsByWorker: {} };
  const t1 = handler.ledger.submitTask({
    title: '兩家雲端方案報價比較',
    prompt: '比較甲乙兩家方案的年繳費用、稅額與缺漏項目',
    requestedTarget: 'omi',
    expectedBindingId: binding.bindingId,
    allowSharing: false,
    includeMemory: false,
    requireReady: true,
    live: false,
    kind: 'background',
  }, ctx);
  handler.ledger.recordAttemptUpdate(t1.task.taskId, t1.attempt.attemptId, {
    status: 'done',
    summary: '結論：建議先保留甲的折扣，等乙補齊費用再決定。\n方案甲：年繳 USD 648（原價每月 USD 60，九折後每月 USD 54，含基礎支援）\n方案乙：每月 TWD 2,100，全年 TWD 25,200（未列稅額與備份費）\n缺漏提醒：匯率與超額流量費率尚未確認，暫時無法判斷哪個方案較省。',
  });

  // Seed completed work locally, without queuing any live commands.
  handler.ledger.registerWorker({ id: 'demo-cost', label: '松子', specialty: '費用試算', ownerMemberId: 'owner' });
  const cost = handler.nativeStore.createPairing({ workerId: 'demo-cost' }).binding;
  handler.nativeStore.mutate(s => Object.assign(s.bindings[cost.bindingId], {
    paired: true, status: 'ready', backgroundReplyVerified: true, lastSignalAt: new Date().toISOString(),
  }));
  const branches = [
    ['demo-cost', cost, '核算方案甲年費', '費用試算', '每月 USD 54，全年 USD 648。'],
    ['mochi', mochiBinding, '核對方案乙缺漏', '文件核對', '全年 TWD 25,200，未列稅額與備份費。'],
  ].map(([workerId, target, criterion, skill, quote]) => {
    const { task, attempt } = handler.ledger.submitTask({
      title: criterion, prompt: criterion, requestedTarget: workerId, expectedBindingId: target.bindingId,
      allowSharing: false, includeMemory: false, live: false, kind: 'background',
    }, { ...ctx, allowedWorkerIds: [workerId] });
    handler.ledger.recordAttemptUpdate(task.taskId, attempt.attemptId, { status: 'done', summary: quote });
    return { step: { taskId: task.taskId, workerId, criterion, skill },
      evidence: { criterion, attemptId: attempt.attemptId, quote } };
  });
  const snapshot = handler.ledger.load();
  const root = snapshot.tasks.find(t => t.taskId === t1.task.taskId);
  root.team = { mode: 'smart', bindingId: binding.bindingId, steps: branches.map(b => b.step) };
  root.attempts.find(a => a.attemptId === root.currentAttemptId).review = branches.map(b => b.evidence);
  for (const { step } of branches) {
    const child = snapshot.tasks.find(t => t.taskId === step.taskId);
    child.teamRoot = child.parentTaskId = root.taskId;
  }
  handler.ledger.save(snapshot);

  const t2 = handler.ledger.submitTask({
    title: '確認 Q1 採購授權範圍',
    prompt: '確認是否允許先保留方案甲年度折扣',
    requestedTarget: 'omi',
    expectedBindingId: binding.bindingId,
    allowSharing: false,
    includeMemory: false,
    requireReady: true,
    live: false,
    kind: 'background',
  }, ctx);
  handler.ledger.askQuestion(t2.task.taskId, t2.attempt.attemptId, {
    requestId: 'q-budget-1',
    question: '是否先為方案甲鎖定 14 天報價有效期限？',
    reason: '報價單折扣將於本週五到期',
    impact: '若未鎖定，下週將恢復原價 USD 60 / 月',
    delayCost: '延後超過 48 小時將失去早鳥九折',
    options: ['同意鎖定報價（不下單）', '先等方案乙補齊稅額'],
  });

  const url = origin + '/operator/orchestrator';
  console.log(url);
  if (!process.argv.includes('--launch')) {
    console.log('OmniMuse 本機示範 · Open the URL above · Ctrl+C to stop');
    return;
  }
  console.log('OmniMuse 本機示範 · Sample data only · No live dispatch');
  console.log('Keep this window open. Press Enter here to stop the demo.');
  process.stdin.once('data', () => {
    process.stdin.pause();
    server.close();
    server.closeAllConnections();
  });
  if (process.env.OMNI_PREVIEW_NO_OPEN === '1') return;
  const opener = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'explorer.exe')
    : process.platform === 'darwin' ? '/usr/bin/open' : 'xdg-open';
  execFile(opener, [url], { windowsHide: true }, error => {
    if (error) console.log('If no browser opened, copy the address above into your browser.');
  });
});
