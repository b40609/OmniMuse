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

export function buildTaskPromptBody(task, attempt) {
  const lines = [
    `[OmniMuse Orchestrator]`,
    `taskId: ${task.taskId}`,
    `attemptId: ${attempt.attemptId}`,
    `kind: ${task.kind} | priority: ${task.priority}`,
  ];
  if (task.project) lines.push(`project: ${task.project}`);
  if (task.projectPath) lines.push(`projectPath: ${task.projectPath}`);
  lines.push('', '## 任務指示', task.prompt);
  if (task.contextSlice?.slices?.length) {
    lines.push('', '## 按需記憶切片（白名單）');
    for (const s of task.contextSlice.slices) {
      lines.push(`### ${s.sourceId} (${s.path}:${s.startLine}-${s.endLine})`);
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

export function readDefaultMemorySources(dataDir) {
  const cfgPath = join(dataDir, 'memory-sources.json');
  if (!existsSync(cfgPath)) return [];
  try {
    return JSON.parse(readFileSync(cfgPath, 'utf8'));
  } catch {
    return [];
  }
}
