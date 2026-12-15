#!/usr/bin/env node
// OmniMuse Orchestrator CLI (P1 MVP)

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PolicyError, decideRoute } from './policy.mjs';
import { loadMemorySources, sliceMemory } from './memory.mjs';
import { OrchestratorLedger } from './ledger.mjs';
import { dispatchAttemptLive, probeResidentInfrastructure, syncPaperclipTasks } from './adapters.mjs';
import { NativeProtocolStore } from './native/store.mjs';
import { buildNativeSetupInstruction } from './native/assets.mjs';

const HELP = [
  'OmniMuse Orchestrator CLI (P1 MVP)',
  '  node cli.mjs status [--probe-live]',
  '  node cli.mjs route --title "..." --prompt "..." [--project X] [--project-path P] [--kind auto|code|background|personal] [--target auto|omi|muse-trial|t3]',
  '  node cli.mjs submit --title "..." --prompt "..." [--project X] [--project-path P] [--kind ...] [--target ...] [--priority medium] [--idempotency-key K] [--live]',
  '  node cli.mjs list [--status queued|dispatched|in_progress|blocked|done|cancelled] [--worker omi|muse-trial|t3]',
  '  node cli.mjs show <taskId>',
  '  node cli.mjs report <taskId> <attemptId> --status <status> [--summary "..."] [--error "..."] [--uncertain-external]',
  '  node cli.mjs stop-request <taskId> <attemptId> [--reason "..."]',
  '  node cli.mjs stop-confirm <taskId> <attemptId> [--unknown] [--uncertain-external] [--not-shareable] [--note "..."]',
  '  node cli.mjs handoff <taskId> --to <omi|muse-trial|t3> [--reason "..."] [--live]',
  '  node cli.mjs quota <omi|muse-trial|t3> <available|exhausted|unknown> [--reason "..."] [--daily-cap N] [--disable|--enable] [--revoke|--grant]',
  '  node cli.mjs pause [reason] | resume',
  '  node cli.mjs slice --project <name> --query "..." [--max-chars 2400]',
  '  node cli.mjs sync [--task-id <taskId>]',
  '  node cli.mjs attention',
  '  node cli.mjs answer <taskId> <requestId> --text "..."',
  '  node cli.mjs freeze-tree <taskId> [--reason "..."]',
  '  node cli.mjs native-pair <workerId> [--label "..."] [--doorbell xxx@muse.ai] [--public-origin https://...]',
  '  node cli.mjs native-bindings | native-revoke <bindingId>',
  '  node cli.mjs events [--limit 30]',
];

function resolveDataDir(env = process.env) {
  if (env.OMNIMUSE_ORCHESTRATOR_DIR) return env.OMNIMUSE_ORCHESTRATOR_DIR;
  if (env.OMNIMUSE_HOME) return join(env.OMNIMUSE_HOME, 'orchestrator');
  if (env.LOCALAPPDATA) {
    const residentDir = join(env.LOCALAPPDATA, 'OmniMuse', 'resident');
    if (existsSync(residentDir)) return join(residentDir, 'orchestrator');
    return join(env.LOCALAPPDATA, 'OmniMuse', 'orchestrator');
  }
  return join(env.HOME || '.', '.omnimuse-orchestrator');
}

function parseFlags(args) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(a);
    }
  }
  return { positionals, flags };
}

const emit = obj => console.log(JSON.stringify(obj, null, 2));

export async function main(argv = process.argv.slice(2), env = process.env) {
  const { positionals, flags } = parseFlags(argv);
  const [cmd, ...rest] = positionals;
  if (!cmd || cmd === 'help' || flags.help) {
    console.log(HELP.join('\n'));
    return;
  }
  const dataDir = typeof flags['data-dir'] === 'string' ? flags['data-dir'] : resolveDataDir(env);
  const ledger = new OrchestratorLedger(dataDir);
  const memorySources = loadMemorySources(ledger.memoryConfigPath);

  if (cmd === 'status') {
    const summary = ledger.getSummary();
    if (flags['probe-live']) {
      summary.liveProbe = await probeResidentInfrastructure();
    }
    return emit(summary);
  }
  if (cmd === 'pause') {
    return emit({ ok: true, paused: ledger.pause(rest[0] || flags.reason || 'operator-paused') });
  }
  if (cmd === 'resume') {
    return emit({ ok: true, paused: ledger.resume() });
  }
  if (cmd === 'events') {
    return emit({ events: ledger.readEvents(Number(flags.limit) || 30) });
  }
  if (cmd === 'sync') {
    const synced = await syncPaperclipTasks(ledger, { taskId: flags['task-id'] || rest[0] || null });
    return emit(synced);
  }
  if (cmd === 'attention') {
    return emit(ledger.getAttentionInbox());
  }
  if (cmd === 'answer') {
    const [taskId, requestId] = rest;
    return emit({ ok: true, ...ledger.answerQuestion(taskId, requestId, flags.text || rest[2]) });
  }
  if (cmd === 'freeze-tree') {
    return emit({ ok: true, ...ledger.freezeTaskTree(rest[0], flags.reason) });
  }
  if (cmd === 'native-bindings') {
    const store = new NativeProtocolStore(dataDir);
    return emit({ bindings: store.listBindings() });
  }
  if (cmd === 'native-pair') {
    const store = new NativeProtocolStore(dataDir);
    const publicOrigin = flags['public-origin'] || env.OMNIMUSE_PUBLIC_ORIGIN || 'https://muse.omnikit.dpdns.org';
    const { binding, ticket } = store.createPairing({
      workerId: rest[0],
      workerLabel: flags.label || rest[0],
      doorbellEmail: flags.doorbell || null,
    });
    const setupInstruction = buildNativeSetupInstruction({
      publicOrigin,
      bindingId: binding.bindingId,
      workerId: binding.workerId,
      workerLabel: binding.workerLabel,
      ticket,
    });
    return emit({ ok: true, binding, setupInstruction });
  }
  if (cmd === 'native-revoke') {
    const store = new NativeProtocolStore(dataDir);
    return emit({ ok: true, binding: store.revokeBinding(rest[0], { reason: flags.reason }) });
  }
  if (cmd === 'slice') {
    return emit(sliceMemory({
      project: flags.project || '',
      query: flags.query || '',
      maxChars: Number(flags['max-chars']) || 2400,
      includePersonal: Boolean(flags['include-personal']),
      sources: memorySources,
    }));
  }
  if (cmd === 'route') {
    const state = ledger.load();
    const input = {
      title: flags.title || '',
      prompt: flags.prompt || '',
      project: flags.project || null,
      projectPath: flags['project-path'] || null,
      kind: flags.kind || 'auto',
      requestedTarget: flags.target || 'auto',
      requiresPersonalContext: Boolean(flags.personal),
      allowFallback: !flags['no-fallback'],
    };
    const decision = decideRoute(input, state);
    const contextSlice = sliceMemory({
      project: input.project || '',
      query: `${input.title} ${input.prompt}`,
      maxChars: Number(flags['max-chars']) || 2400,
      includePersonal: decision.target === 'omi',
      sources: memorySources,
    });
    return emit({ decision, contextSlice });
  }
  if (cmd === 'submit') {
    const input = {
      title: flags.title || '',
      prompt: flags.prompt || '',
      project: flags.project || null,
      projectPath: flags['project-path'] || null,
      kind: flags.kind || 'auto',
      requestedTarget: flags.target || 'auto',
      priority: flags.priority || 'medium',
      idempotencyKey: flags['idempotency-key'] || null,
      requiresPersonalContext: Boolean(flags.personal),
      allowFallback: !flags['no-fallback'],
    };
    const preview = decideRoute(input, ledger.load());
    const contextSlice = sliceMemory({
      project: input.project || '',
      query: `${input.title} ${input.prompt}`,
      maxChars: Number(flags['max-chars']) || 2400,
      includePersonal: preview.target === 'omi',
      sources: memorySources,
    });
    const submitted = ledger.submitTask(input, { contextSlice });
    if (flags.live && !submitted.deduplicated) {
      try {
        const live = await dispatchAttemptLive(submitted.task, submitted.attempt);
        const updated = ledger.recordAttemptUpdate(submitted.task.taskId, submitted.attempt.attemptId, live);
        return emit({ ok: true, live: true, ...updated, decision: submitted.decision });
      } catch (err) {
        ledger.recordAttemptUpdate(submitted.task.taskId, submitted.attempt.attemptId, {
          status: 'failed',
          error: err?.message || 'live-dispatch-failed',
        });
        throw err;
      }
    }
    return emit({ ok: true, live: false, ...submitted });
  }
  if (cmd === 'list') {
    return emit({ tasks: ledger.listTasks({ status: flags.status || null, worker: flags.worker || null }) });
  }
  if (cmd === 'show') {
    const task = ledger.getTask(rest[0]);
    if (!task) throw new PolicyError('task-not-found', `Task not found: ${rest[0]}`);
    return emit(task);
  }
  if (cmd === 'report') {
    const [taskId, attemptId] = rest;
    const result = ledger.recordAttemptUpdate(taskId, attemptId, {
      status: flags.status,
      summary: flags.summary,
      error: flags.error,
      uncertainExternalAction: flags['uncertain-external'] ? true : undefined,
      progressShareable: flags['not-shareable'] ? false : undefined,
    });
    return emit({ ok: true, ...result });
  }
  if (cmd === 'stop-request') {
    const [taskId, attemptId] = rest;
    return emit({ ok: true, ...ledger.requestStop(taskId, attemptId, flags.reason) });
  }
  if (cmd === 'stop-confirm') {
    const [taskId, attemptId] = rest;
    return emit({
      ok: true,
      ...ledger.confirmStop(taskId, attemptId, {
        confirmed: !flags.unknown,
        uncertainExternalAction: Boolean(flags['uncertain-external']),
        progressShareable: !flags['not-shareable'],
        note: flags.note || null,
      }),
    });
  }
  if (cmd === 'handoff') {
    const [taskId] = rest;
    const handed = ledger.handoffTask(taskId, flags.to, { reason: flags.reason });
    if (flags.live) {
      const live = await dispatchAttemptLive(handed.task, handed.attempt);
      const updated = ledger.recordAttemptUpdate(handed.task.taskId, handed.attempt.attemptId, live);
      return emit({ ok: true, live: true, ...updated });
    }
    return emit({ ok: true, live: false, ...handed });
  }
  if (cmd === 'quota') {
    const [workerId, quotaState] = rest;
    const worker = ledger.setWorkerQuota(workerId, quotaState, {
      reason: flags.reason,
      dailyTaskCap: flags['daily-cap'] !== undefined ? Number(flags['daily-cap']) : undefined,
      enabled: flags.disable ? false : flags.enable ? true : undefined,
      grantActive: flags.revoke ? false : flags.grant ? true : undefined,
      revoked: flags.revoke ? true : flags.grant ? false : undefined,
    });
    return emit({ ok: true, worker });
  }
  throw new PolicyError('unknown-command', `Unknown command: ${cmd}`);
}

if (import.meta.main) {
  main().catch(err => {
    const payload = err instanceof PolicyError
      ? { ok: false, error: err.code, message: err.message, details: err.details }
      : { ok: false, error: 'orchestrator-error', message: err?.message || String(err) };
    console.error(JSON.stringify(payload));
    process.exitCode = 1;
  });
}
