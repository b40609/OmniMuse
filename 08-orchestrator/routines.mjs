// Host-side Routine Scheduler for OmniMuse Native (zero external dependencies, Asia/Taipei UTC+8 default).
// Enforces: global pause respect, concurrencyPolicy (skip_if_active), slot idempotency, and audit logging.

import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OWNER_MEMBER_ID, PRIORITIES, PolicyError, WORKERS, WORKER_ID_RE } from './policy.mjs';

const ROUTINE_SCHEMA_VERSION = 1;
const SCHEDULE_TYPES = Object.freeze(['daily', 'weekdays', 'weekly', 'interval']);
const CONCURRENCY_POLICIES = Object.freeze(['skip_if_active', 'allow_overlap']);
const ACTIVE_TASK_STATUSES = new Set(['queued', 'dispatched', 'in_progress', 'waiting_input']);
const DEFAULT_TZ_OFFSET_MIN = 480; // Asia/Taipei (UTC+8)

function nowIso(ms = Date.now()) {
  return new Date(ms).toISOString();
}

function atomicWriteJson(filePath, value) {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, filePath);
}

function localParts(nowMs, tzOffsetMinutes = DEFAULT_TZ_OFFSET_MIN) {
  const shifted = new Date(nowMs + tzOffsetMinutes * 60_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = shifted.getUTCHours();
  const mm = shifted.getUTCMinutes();
  const dow = shifted.getUTCDay(); // 0=Sun .. 6=Sat
  return {
    dateKey: `${y}-${m}-${d}`,
    hh,
    mm,
    minuteOfDay: hh * 60 + mm,
    dow,
  };
}

function parseTimeHHMM(raw) {
  const text = String(raw || '').trim();
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
  if (!match) {
    throw new PolicyError('invalid-routine-time', 'Schedule time must be in HH:MM 24-hour format (e.g. 08:30)');
  }
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  return { text: `${match[1]}:${match[2]}`, minuteOfDay: hh * 60 + mm };
}

export function normalizeSchedule(raw = {}) {
  const type = String(raw.type || 'daily').trim().toLowerCase();
  if (!SCHEDULE_TYPES.includes(type)) {
    throw new PolicyError('invalid-schedule-type', `Unsupported schedule type: ${type}`);
  }
  const tzOffsetMinutes = Number.isInteger(raw.timezoneOffsetMinutes)
    ? Math.max(-720, Math.min(840, raw.timezoneOffsetMinutes))
    : DEFAULT_TZ_OFFSET_MIN;

  if (type === 'interval') {
    const intervalMinutes = Number(raw.intervalMinutes);
    if (!Number.isInteger(intervalMinutes) || intervalMinutes < 15 || intervalMinutes > 10_080) {
      throw new PolicyError('invalid-interval', 'intervalMinutes must be an integer between 15 and 10080');
    }
    return { type, intervalMinutes, timezoneOffsetMinutes: tzOffsetMinutes };
  }

  const parsedTime = parseTimeHHMM(raw.time || '08:30');
  if (type === 'weekly') {
    const days = Array.isArray(raw.daysOfWeek)
      ? [...new Set(raw.daysOfWeek.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort()
      : [];
    if (!days.length) {
      throw new PolicyError('invalid-days-of-week', 'Weekly schedule requires at least one day (0=Sun..6=Sat)');
    }
    return { type, time: parsedTime.text, daysOfWeek: days, timezoneOffsetMinutes: tzOffsetMinutes };
  }

  return { type, time: parsedTime.text, timezoneOffsetMinutes: tzOffsetMinutes };
}

// Skip missed slots on resume. A late wake has a bounded grace period.
export function computeDueSlot(routine, nowMs, globalResume = null) {
  const eligible = due => nowMs - due <= 120 * 60_000 &&
    ![routine.resumedAt, globalResume].some(at => Date.parse(at) > due);
  const sched = routine.schedule;
  if (!sched) return null;

  if (sched.type === 'interval') {
    const baseMs = Date.parse(routine.createdAt) || 0;
    const stepMs = sched.intervalMinutes * 60_000;
    if (nowMs <= baseMs || stepMs <= 0) return null;
    const idx = Math.floor((nowMs - baseMs) / stepMs);
    if (idx < 1 || !eligible(baseMs + idx * stepMs)) return null;
    const key = `interval:${idx}`;
    return routine.lastTriggeredSlot === key ? null : key;
  }

  const lp = localParts(nowMs, sched.timezoneOffsetMinutes ?? DEFAULT_TZ_OFFSET_MIN);
  if (sched.type === 'weekdays' && (lp.dow === 0 || lp.dow === 6)) return null;
  if (sched.type === 'weekly' && !(sched.daysOfWeek || []).includes(lp.dow)) return null;

  const target = parseTimeHHMM(sched.time);
  if (lp.minuteOfDay < target.minuteOfDay) return null;
  const due = Math.floor(nowMs / 60000) * 60000 - (lp.minuteOfDay - target.minuteOfDay) * 60000;
  if (!eligible(due)) return null;

  const key = `${lp.dateKey}@${target.text}`;
  return routine.lastTriggeredSlot === key ? null : key;
}

export function formatScheduleLabel(sched) {
  if (!sched) return '-';
  if (sched.type === 'interval') {
    return sched.intervalMinutes % 60 === 0
      ? `每 ${sched.intervalMinutes / 60} 小時`
      : `每 ${sched.intervalMinutes} 分鐘`;
  }
  if (sched.type === 'daily') return `每日 ${sched.time}`;
  if (sched.type === 'weekdays') return `平日（週一～五）${sched.time}`;
  if (sched.type === 'weekly') {
    const names = ['日', '一', '二', '三', '四', '五', '六'];
    const label = (sched.daysOfWeek || []).map(d => '週' + names[d]).join('、');
    return `每週 ${label} ${sched.time}`;
  }
  return sched.type;
}

export class RoutineStore {
  constructor(dataDir) {
    if (!dataDir || typeof dataDir !== 'string') {
      throw new PolicyError('invalid-data-dir', 'RoutineStore dataDir is required');
    }
    this.dataDir = dataDir;
    this.filePath = join(dataDir, 'routines.json');
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  }

  load() {
    if (!existsSync(this.filePath)) {
      const init = { schemaVersion: ROUTINE_SCHEMA_VERSION, routines: [] };
      atomicWriteJson(this.filePath, init);
      return init;
    }
    const raw = JSON.parse(readFileSync(this.filePath, 'utf8'));
    return {
      schemaVersion: ROUTINE_SCHEMA_VERSION,
      routines: Array.isArray(raw.routines) ? raw.routines : [],
    };
  }

  save(state) {
    atomicWriteJson(this.filePath, state);
  }

  list({ ownerMemberId = null } = {}) {
    return this.load().routines
      .filter(r => !ownerMemberId || (r.ownerMemberId || OWNER_MEMBER_ID) === ownerMemberId)
      .map(r => ({
        ...r,
        ownerMemberId: r.ownerMemberId || OWNER_MEMBER_ID,
        scheduleLabel: formatScheduleLabel(r.schedule),
      }));
  }

  get(routineId) {
    const found = this.load().routines.find(r => r.routineId === routineId);
    return found ? { ...found, ownerMemberId: found.ownerMemberId || OWNER_MEMBER_ID, scheduleLabel: formatScheduleLabel(found.schedule) } : null;
  }

  create(input = {}, nowMs = Date.now()) {
    const name = String(input.name || '').trim();
    const prompt = String(input.prompt || '').trim();
    if (!name) throw new PolicyError('routine-name-required', 'Routine name is required');
    if (!prompt) throw new PolicyError('routine-prompt-required', 'Routine prompt is required');

    const ownerMemberId = String(input.ownerMemberId || OWNER_MEMBER_ID).trim() || OWNER_MEMBER_ID;
    const requestedTarget = String(input.requestedTarget || 'auto').trim();
    if (requestedTarget !== 'auto' && !WORKERS.includes(requestedTarget) && !WORKER_ID_RE.test(requestedTarget)) {
      throw new PolicyError('unknown-worker', `Unknown target worker: ${requestedTarget}`);
    }
    if (ownerMemberId !== OWNER_MEMBER_ID && requestedTarget === 't3') {
      throw new PolicyError('t3-permission-denied', 'Friends cannot schedule routines on owner T3');
    }
    const priority = String(input.priority || 'medium').trim();
    if (!PRIORITIES.includes(priority)) {
      throw new PolicyError('invalid-priority', `Invalid priority: ${priority}`);
    }
    const kind = String(input.kind || 'background').trim();
    if (!['auto', 'background', 'code', 'personal'].includes(kind)) {
      throw new PolicyError('invalid-kind', `Invalid task kind: ${kind}`);
    }
    const concurrencyPolicy = String(input.concurrencyPolicy || 'skip_if_active').trim();
    if (!CONCURRENCY_POLICIES.includes(concurrencyPolicy)) {
      throw new PolicyError('invalid-concurrency-policy', `Invalid concurrencyPolicy: ${concurrencyPolicy}`);
    }

    const schedule = normalizeSchedule(input.schedule || {
      type: input.scheduleType || 'daily',
      time: input.time || '08:30',
      daysOfWeek: input.daysOfWeek,
      intervalMinutes: input.intervalMinutes ? Number(input.intervalMinutes) : undefined,
    });

    const ts = nowIso(nowMs);
    const routine = {
      routineId: `rt-${nowMs.toString(36)}-${randomUUID().slice(0, 8)}`,
      ownerMemberId,
      name: name.slice(0, 120),
      prompt: prompt.slice(0, 4000),
      kind,
      requestedTarget,
      expectedBindingId: input.expectedBindingId,
      priority,
      project: input.project ? String(input.project).trim().slice(0, 80) : null,
      projectPath: input.projectPath ? String(input.projectPath).trim().slice(0, 260) : null,
      schedule,
      concurrencyPolicy,
      enabled: input.enabled !== false,
      lastTriggeredSlot: null,
      lastRunAt: null,
      lastTaskId: null,
      lastOutcome: null,
      runCount: 0,
      skipCount: 0,
      createdAt: ts,
      updatedAt: ts,
    };

    // Prevent immediate misfire when creating a daily/weekly routine after today's scheduled time.
    if (schedule.type !== 'interval' && input.triggerTodayIfPassed !== true) {
      const lp = localParts(nowMs, schedule.timezoneOffsetMinutes);
      const target = parseTimeHHMM(schedule.time);
      if (lp.minuteOfDay >= target.minuteOfDay) {
        routine.lastTriggeredSlot = `${lp.dateKey}@${target.text}`;
      }
    }

    const state = this.load();
    state.routines.push(routine);
    this.save(state);
    return { ...routine, scheduleLabel: formatScheduleLabel(routine.schedule) };
  }

  update(routineId, patch = {}, nowMs = Date.now()) {
    const state = this.load();
    const r = state.routines.find(x => x.routineId === routineId);
    if (!r) throw new PolicyError('routine-not-found', `Routine not found: ${routineId}`);

    if (patch.name !== undefined) {
      const name = String(patch.name || '').trim();
      if (!name) throw new PolicyError('routine-name-required', 'Routine name is required');
      r.name = name.slice(0, 120);
    }
    if (patch.prompt !== undefined) {
      const prompt = String(patch.prompt || '').trim();
      if (!prompt) throw new PolicyError('routine-prompt-required', 'Routine prompt is required');
      r.prompt = prompt.slice(0, 4000);
    }
    if ((!r.enabled && patch.enabled === true) || patch.schedule) r.resumedAt = nowIso(nowMs);
    if (typeof patch.enabled === 'boolean') r.enabled = patch.enabled;
    if (patch.schedule !== undefined) r.schedule = normalizeSchedule(patch.schedule);
    if (patch.concurrencyPolicy !== undefined) {
      if (!CONCURRENCY_POLICIES.includes(patch.concurrencyPolicy)) {
        throw new PolicyError('invalid-concurrency-policy', `Invalid concurrencyPolicy: ${patch.concurrencyPolicy}`);
      }
      r.concurrencyPolicy = patch.concurrencyPolicy;
    }
    if (patch.requestedTarget !== undefined) {
      if (patch.requestedTarget !== 'auto' && !WORKERS.includes(patch.requestedTarget) && !WORKER_ID_RE.test(patch.requestedTarget)) {
        throw new PolicyError('unknown-worker', `Unknown target worker: ${patch.requestedTarget}`);
      }
      r.requestedTarget = patch.requestedTarget;
    }
    if (patch.priority !== undefined) {
      if (!PRIORITIES.includes(patch.priority)) {
        throw new PolicyError('invalid-priority', `Invalid priority: ${patch.priority}`);
      }
      r.priority = patch.priority;
    }
    r.updatedAt = nowIso(nowMs);
    this.save(state);
    return { ...r, scheduleLabel: formatScheduleLabel(r.schedule) };
  }

  remove(routineId) {
    const state = this.load();
    const idx = state.routines.findIndex(x => x.routineId === routineId);
    if (idx === -1) throw new PolicyError('routine-not-found', `Routine not found: ${routineId}`);
    const [removed] = state.routines.splice(idx, 1);
    this.save(state);
    return removed;
  }

  async runRoutine(routineId, { ledger, submitAndWake, slotKey = null, manual = false, nowMs = Date.now() }) {
    const state = this.load();
    const r = state.routines.find(x => x.routineId === routineId);
    if (!r) throw new PolicyError('routine-not-found', `Routine not found: ${routineId}`);

    const ledgerState = ledger.load();
    if (!manual && (!r.enabled || !slotKey ||
        slotKey !== computeDueSlot(r, nowMs, ledgerState.paused?.active ? null : ledgerState.paused?.updatedAt))) {
      return { triggered: false, reason: 'not-due' };
    }
    if (ledgerState.paused?.active) {
      if (slotKey) r.lastTriggeredSlot = slotKey;
      r.skipCount = (r.skipCount || 0) + 1;
      r.lastOutcome = 'skipped:global-paused';
      r.updatedAt = nowIso(nowMs);
      this.save(state);
      ledger.appendEvent('routine-skipped', { routineId, reason: 'global-paused', slotKey, manual }, nowMs);
      return { triggered: false, reason: 'global-paused', routine: { ...r, scheduleLabel: formatScheduleLabel(r.schedule) } };
    }

    if (r.concurrencyPolicy === 'skip_if_active') {
      const hasActive = ledgerState.tasks.some(
        t => t.routineId === routineId && ACTIVE_TASK_STATUSES.has(t.status),
      );
      if (hasActive) {
        if (slotKey) r.lastTriggeredSlot = slotKey;
        r.skipCount = (r.skipCount || 0) + 1;
        r.lastOutcome = 'skipped:previous-still-active';
        r.updatedAt = nowIso(nowMs);
        this.save(state);
        ledger.appendEvent('routine-skipped', { routineId, reason: 'previous-still-active', slotKey, manual }, nowMs);
        return { triggered: false, reason: 'previous-still-active', routine: { ...r, scheduleLabel: formatScheduleLabel(r.schedule) } };
      }
    }

    const effectiveSlot = slotKey || `manual:${nowMs}`;
    const payload = {
      title: `[例行] ${r.name}`,
      prompt: r.prompt,
      kind: r.kind,
      requestedTarget: r.requestedTarget,
      expectedBindingId: r.expectedBindingId,
      priority: r.priority,
      project: r.project,
      projectPath: (r.ownerMemberId || OWNER_MEMBER_ID) === OWNER_MEMBER_ID ? r.projectPath : null,
      ownerMemberId: r.ownerMemberId || OWNER_MEMBER_ID,
      actorMemberId: r.ownerMemberId || OWNER_MEMBER_ID,
      routineId: r.routineId,
      idempotencyKey: `routine:${r.routineId}:${effectiveSlot}`,
      live: true,
    };

    // Reserve synchronously before yielding. Never write the pre-await snapshot back.
    if (slotKey) {
      r.lastTriggeredSlot = slotKey;
      this.save(state);
    }
    const record = outcome => {
      const fresh = this.load();
      const current = fresh.routines.find(item => item.routineId === routineId);
      if (!current) return r;
      const count = outcome.lastTaskId !== undefined ? 'runCount' : 'skipCount';
      current[count] = (current[count] || 0) + 1;
      if (!slotKey || current.lastTriggeredSlot === slotKey) Object.assign(current, outcome);
      this.save(fresh);
      return current;
    };
    try {
      const submitted = await submitAndWake(payload, nowMs);
      r.lastRunAt = nowIso(nowMs);
      r.lastTaskId = submitted?.task?.taskId || null;
      r.lastOutcome = submitted?.doorbell?.sent ? 'triggered:doorbell-sent' : 'triggered';
      Object.assign(r, record({ lastRunAt: r.lastRunAt, lastTaskId: r.lastTaskId, lastOutcome: r.lastOutcome }));
      ledger.appendEvent('routine-triggered', {
        routineId,
        taskId: r.lastTaskId,
        slotKey: effectiveSlot,
        manual,
      }, nowMs);
      return {
        triggered: true,
        routine: { ...r, scheduleLabel: formatScheduleLabel(r.schedule) },
        task: submitted?.task || null,
        attempt: submitted?.attempt || null,
        doorbell: submitted?.doorbell || null,
      };
    } catch (err) {
      Object.assign(r, record({ lastOutcome: `failed:${err?.code || err?.message || 'error'}` }));
      ledger.appendEvent('routine-failed', {
        routineId,
        slotKey: effectiveSlot,
        manual,
        error: err?.message || 'routine-dispatch-failed',
      }, nowMs);
      return {
        triggered: false,
        reason: err?.code || 'dispatch-failed',
        error: err?.message || 'routine-dispatch-failed',
        routine: { ...r, scheduleLabel: formatScheduleLabel(r.schedule) },
      };
    }
  }

  async tick({ ledger, submitAndWake, nowMs = Date.now() }) {
    const state = this.load();
    const results = [];
    for (const r of state.routines) {
      if (!r.enabled) continue;
      const slotKey = computeDueSlot(r, nowMs);
      if (!slotKey) continue;
      const res = await this.runRoutine(r.routineId, {
        ledger,
        submitAndWake,
        slotKey,
        manual: false,
        nowMs,
      });
      results.push({ routineId: r.routineId, slotKey, ...res });
    }
    return results;
  }
}
