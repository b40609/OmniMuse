// Execution adapters bridging Orchestrator ledger to:
// 1. Paperclip backlog (omi / muse-trial) -> auto-woken by resident-wake.sh watch
// 2. Local T3 single-gate dispatch (t3) -> aligned with 04-t3-dispatch contract
// Zero modification to upstream Paperclip client.py; live writes strictly opt-in.

import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const paperclipBridgePath = fileURLToPath(new URL('./paperclip-create.mjs', import.meta.url));
const paperclipSyncPath = fileURLToPath(new URL('./paperclip-sync.mjs', import.meta.url));

export function buildTaskPromptBody(task, attempt) {
  const lines = [
    `[OmniMuse Orchestrator]`,
    `taskId: ${task.taskId}`,
    `attemptId: ${attempt.attemptId}`,
    `kind: ${task.kind} | priority: ${task.priority}`,
  ];
  const privateScope = !task.grantId && task.ownerMemberId === task.executorMemberId;
  if (privateScope && task.project) lines.push(`project: ${task.project}`);
  lines.push('', '## 任務指示', task.prompt);
  if (attempt.revisionFeedback) {
    const revNo = attempt.revisionNo || (Array.isArray(task.revisions) ? task.revisions.length : 1);
    const revRec = Array.isArray(task.revisions)
      ? task.revisions.find(r => r.toAttemptId === attempt.attemptId) || task.revisions[task.revisions.length - 1]
      : null;
    lines.push('', `## 退回修訂要求（修訂 #${revNo}）`);
    const chain = [];
    for (let entry = revRec; entry; entry = task.revisions.find(r => r.toAttemptId === entry.fromAttemptId)) {
      const previous = task.attempts.find(a => a.attemptId === entry.fromAttemptId);
      if (!previous || previous.worker !== attempt.worker || previous.grantId !== attempt.grantId ||
          previous.bindingId !== attempt.bindingId || chain.includes(entry)) break;
      chain.unshift(entry);
    }
    for (const prior of chain.slice(0, -1)) lines.push(prior.previousSummary || '', prior.feedback);
    if (chain.length && revRec?.previousSummary) {
      lines.push('### 前版交付摘要', revRec.previousSummary, '');
    }
    lines.push('### 操作者修改意見（請以此為準重新交付）', attempt.revisionFeedback);
  }
  if (privateScope && task.contextSlice?.slices?.length) {
    lines.push('', '## 按需記憶切片（白名單）');
    for (const s of task.contextSlice.slices) {
      lines.push(`### ${s.sourceId}`);
      lines.push(s.text, '');
    }
  }
  return lines.join('\n');
}

export async function probeResidentInfrastructure({
  wslUser = 'omnimuse',
  wakeScript = '/var/lib/omnimuse/resident-wake.sh',
  timeoutMs = 10_000,
} = {}) {
  const result = { wake: null, error: null };
  if (process.platform !== 'win32') return result;
  try {
    const { stdout } = await execFileAsync(
      'wsl.exe',
      ['-e', '/sbin/runuser', '-u', wslUser, '--', wakeScript, 'status'],
      { timeout: timeoutMs, maxBuffer: 512_000, windowsHide: true },
    );
    result.wake = JSON.parse(stdout.trim());
  } catch (err) {
    result.error = err?.code || 'wake-probe-unavailable';
  }
  return result;
}

export async function dispatchAttemptLive(task, attempt, options = {}) {
  const body = buildTaskPromptBody(task, attempt);
  if (attempt.channel === 'paperclip') {
    if (options.paperclipAdapter) {
      return options.paperclipAdapter(task, attempt, body);
    }
    return dispatchToPaperclipBacklog(task, attempt, body, options);
  }
  if (attempt.channel === 't3') {
    if (options.t3Adapter) {
      return options.t3Adapter(task, attempt, body);
    }
    return dispatchToLocalT3(task, attempt, body, options);
  }
  throw new Error(`Unsupported channel: ${attempt.channel}`);
}

async function dispatchToPaperclipBacklog(task, attempt, description, {
  wslUser = 'omnimuse',
  upstream = '/opt/omnimuse/89c6e38a/repo',
  dataDir = '/var/lib/omnimuse',
  origin = process.env.OMNIMUSE_PRIVATE_ORIGIN || 'https://itri-pc.tailb1f9ce.ts.net:18545',
  timeoutMs = 25_000,
} = {}) {
  const payload = JSON.stringify({
    workerName: attempt.worker,
    title: `[${task.taskId}] ${task.title}`.slice(0, 140),
    description,
    priority: task.priority,
    origin,
    upstream,
    workersConfig: `${dataDir}/wake/workers.json`,
  });
  let scriptPath = paperclipBridgePath;
  if (process.platform === 'win32') {
    const { stdout: wslPath } = await execFileAsync('wsl.exe', ['-e', 'wslpath', '-u', scriptPath], {
      timeout: 5000, windowsHide: true,
    });
    scriptPath = wslPath.trim();
  }
  const args = process.platform === 'win32'
    ? ['-e', '/sbin/runuser', '-u', wslUser, '--', 'env',
      `HOME=${dataDir}`, `PAPERCLIP_HOME=${dataDir}/paperclip`, 'PAPERCLIP_TELEMETRY_DISABLED=1',
      'TSX_DISABLE_CACHE=1', '/opt/omnimuse/89c6e38a/node/bin/node', scriptPath, payload]
    : [scriptPath, payload];
  const exe = process.platform === 'win32' ? 'wsl.exe' : process.execPath;
  const { stdout } = await execFileAsync(exe, args, {
    timeout: timeoutMs, maxBuffer: 512_000, windowsHide: true,
  });
  const created = JSON.parse(stdout.trim());
  return {
    externalRef: {
      channel: 'paperclip',
      issueId: created.issueId,
      identifier: created.identifier || null,
      status: created.status || 'backlog',
    },
    status: 'dispatched',
  };
}

// Local T3 single-gate dispatch (aligned with 04-t3-dispatch safe title & stdin delivery)
async function dispatchToLocalT3(task, attempt, messageBody, {
  t3Cmd = join(process.env.USERPROFILE || '', '.t3', 'bin', 't3.cmd'),
  timeoutMs = 30_000,
} = {}) {
  if (!task.projectPath) {
    throw new Error('t3-dispatch-requires-project-path');
  }
  if (!existsSync(t3Cmd)) {
    throw new Error('t3-cli-not-found');
  }
  const safeTitle = `[${task.taskId}] ${task.title}`
    .replace(/[\r\n"&|%<>^]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  const { stdout } = await execFileAsync(
    t3Cmd,
    ['thread', 'new', '--project', task.projectPath, '--title', safeTitle, '--message-file', '-', '--json'],
    { input: messageBody, timeout: timeoutMs, maxBuffer: 512_000, windowsHide: true },
  );
  let parsed = null;
  for (const line of stdout.trim().split(/\r?\n/).reverse()) {
    if (line.trim().startsWith('{')) {
      try { parsed = JSON.parse(line.trim()); break; } catch { }
    }
  }
  const threadId = parsed?.thread?.id || parsed?.threadId || parsed?.id || null;
  const runId = parsed?.runId || parsed?.run?.id || null;
  if (!threadId) {
    throw new Error('t3-missing-thread-id');
  }
  return {
    externalRef: { channel: 't3', threadId, runId },
    status: 'dispatched',
  };
}

export function mapPaperclipStatusToAttemptPatch(remote, currentAttempt) {
  if (!remote || remote.ok === false || !remote.remoteStatus) return null;
  const prevRef = currentAttempt?.externalRef || { channel: 'paperclip', issueId: remote.issueId };
  const nextRef = {
    ...prevRef,
    channel: 'paperclip',
    issueId: remote.issueId,
    identifier: remote.identifier || prevRef.identifier || null,
    status: remote.remoteStatus,
    ...(remote.resultDocumentId ? { resultDocumentId: remote.resultDocumentId } : {}),
  };

  let nextStatus = currentAttempt?.status || 'dispatched';
  let error = currentAttempt?.error ?? null;
  if (remote.remoteStatus === 'done') {
    nextStatus = 'done';
    error = null;
  } else if (remote.remoteStatus === 'in_progress' || remote.remoteStatus === 'in_review') {
    nextStatus = 'in_progress';
  } else if (remote.remoteStatus === 'blocked') {
    nextStatus = 'failed';
    error = 'paperclip-blocked';
  } else if (remote.remoteStatus === 'cancelled') {
    nextStatus = 'cancelled';
  } else if (remote.remoteStatus === 'backlog' || remote.remoteStatus === 'todo') {
    nextStatus = 'dispatched';
  }

  const nextSummary = remote.summary !== null && remote.summary !== undefined
    ? remote.summary
    : (currentAttempt?.summary ?? null);

  const changed = nextStatus !== currentAttempt?.status
    || nextSummary !== (currentAttempt?.summary ?? null)
    || error !== (currentAttempt?.error ?? null)
    || nextRef.status !== prevRef.status
    || nextRef.identifier !== (prevRef.identifier ?? null)
    || nextRef.resultDocumentId !== prevRef.resultDocumentId;

  if (!changed) return null;
  return {
    status: nextStatus,
    externalRef: nextRef,
    summary: nextSummary,
    error,
  };
}

export async function fetchPaperclipIssueStates(items, {
  wslUser = 'omnimuse',
  upstream = '/opt/omnimuse/89c6e38a/repo',
  dataDir = '/var/lib/omnimuse',
  origin = process.env.OMNIMUSE_PRIVATE_ORIGIN || 'https://itri-pc.tailb1f9ce.ts.net:18545',
  timeoutMs = 25_000,
  syncAdapter = null,
} = {}) {
  if (!items.length) return [];
  if (syncAdapter) return syncAdapter(items);
  const payload = JSON.stringify({
    items,
    origin,
    upstream,
    workersConfig: `${dataDir}/wake/workers.json`,
  });
  let scriptPath = paperclipSyncPath;
  if (process.platform === 'win32') {
    const { stdout: wslPath } = await execFileAsync('wsl.exe', ['-e', 'wslpath', '-u', scriptPath], {
      timeout: 5000, windowsHide: true,
    });
    scriptPath = wslPath.trim();
  }
  const args = process.platform === 'win32'
    ? ['-e', '/sbin/runuser', '-u', wslUser, '--', 'env',
      `HOME=${dataDir}`, `PAPERCLIP_HOME=${dataDir}/paperclip`, 'PAPERCLIP_TELEMETRY_DISABLED=1',
      'TSX_DISABLE_CACHE=1', '/opt/omnimuse/89c6e38a/node/bin/node', scriptPath, payload]
    : [scriptPath, payload];
  const exe = process.platform === 'win32' ? 'wsl.exe' : process.execPath;
  const { stdout } = await execFileAsync(exe, args, {
    timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024, windowsHide: true,
  });
  const parsed = JSON.parse(stdout.trim());
  return Array.isArray(parsed.results) ? parsed.results : [];
}

export async function syncPaperclipTasks(ledger, { taskId = null, ...options } = {}) {
  const tasks = taskId ? [ledger.getTask(taskId)].filter(Boolean) : ledger.listTasks();
  const targets = [];
  for (const task of tasks) {
    if (['done', 'cancelled'].includes(task.status)) continue;
    const cur = task.attempts.find(a => a.attemptId === task.currentAttemptId);
    if (!cur || cur.externalRef?.channel !== 'paperclip' || !cur.externalRef?.issueId) continue;
    targets.push({ task, attempt: cur, issueId: cur.externalRef.issueId });
  }
  if (!targets.length) {
    return { ok: true, checked: 0, updated: 0, results: [] };
  }
  const remoteList = await fetchPaperclipIssueStates(
    targets.map(t => ({ issueId: t.issueId, taskId: t.task.taskId, attemptId: t.attempt.attemptId })),
    options,
  );
  const byIssue = new Map(remoteList.map(r => [r.issueId, r]));
  let updatedCount = 0;
  const results = [];
  for (const target of targets) {
    const remote = byIssue.get(target.issueId);
    if (!remote || remote.ok === false) {
      results.push({
        taskId: target.task.taskId,
        attemptId: target.attempt.attemptId,
        issueId: target.issueId,
        updated: false,
        error: remote?.error || 'missing-remote-state',
      });
      continue;
    }
    const patch = mapPaperclipStatusToAttemptPatch(remote, target.attempt);
    if (!patch) {
      results.push({
        taskId: target.task.taskId,
        attemptId: target.attempt.attemptId,
        issueId: target.issueId,
        identifier: remote.identifier || target.attempt.externalRef?.identifier || null,
        remoteStatus: remote.remoteStatus,
        updated: false,
      });
      continue;
    }
    const applied = ledger.recordAttemptUpdate(target.task.taskId, target.attempt.attemptId, patch);
    ledger.appendEvent('remote-synced', {
      taskId: target.task.taskId,
      attemptId: target.attempt.attemptId,
      issueId: target.issueId,
      identifier: remote.identifier || null,
      remoteStatus: remote.remoteStatus,
      attemptStatus: applied.attempt.status,
      hasSummary: Boolean(applied.attempt.summary),
    });
    updatedCount++;
    results.push({
      taskId: target.task.taskId,
      attemptId: target.attempt.attemptId,
      issueId: target.issueId,
      identifier: remote.identifier || null,
      remoteStatus: remote.remoteStatus,
      status: applied.attempt.status,
      hasSummary: Boolean(applied.attempt.summary),
      updated: true,
    });
  }
  return { ok: true, checked: targets.length, updated: updatedCount, results };
}

export function readDefaultMemorySources(dataDir) {
  const cfgPath = join(dataDir, 'memory-sources.json');
  if (!existsSync(cfgPath)) return [];
  try {
    return JSON.parse(readFileSync(cfgPath, 'utf8'));
  } catch {
    return [];
  }
}
