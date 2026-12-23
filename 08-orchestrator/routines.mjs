// Host-side Routine Scheduler for OmniMuse Native (zero external dependencies, Asia/Taipei UTC+8 default).
// Enforces: global pause respect, concurrencyPolicy (skip_if_active), slot idempotency, and audit logging.

import { replaceFile } from './atomic.mjs';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
  replaceFile(tmp, filePath);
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

const formatters = new Map();
function wallTime(ms, schedule) {
  if (!schedule.timeZone) return localParts(ms, schedule.timezoneOffsetMinutes);
  const formatter = formatters.get(schedule.timeZone);
  if (!formatter) {
    let next;
    try {
      next = new Intl.DateTimeFormat('en-GB', { timeZone: schedule.timeZone,
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    } catch { throw new PolicyError('invalid-time-zone', '請選擇有效時區'); }
    formatters.set(schedule.timeZone, next);
    return wallTime(ms, schedule);
  }
  const p = Object.fromEntries(formatter.formatToParts(ms).map(v => [v.type, v.value]));
  return localParts(Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute), 0);
}

// Use the first occurrence of an ambiguous wall time. A missing spring-forward time has no slot.
function calendarSlot(schedule, day) {
  const lp = localParts(day, 0);
  if (schedule.type === 'weekdays' && [0,6].includes(lp.dow)) return null;
  if (schedule.type === 'weekly' && !schedule.daysOfWeek.includes(lp.dow)) return null;
  const target = parseTimeHHMM(schedule.time);
  const wall = day + target.minuteOfDay * 60000;
  for (const probe of [wall - 86400000, wall + 86400000]) {
    const observed = wallTime(probe, schedule);
    const offset = Date.parse(observed.dateKey) + observed.minuteOfDay * 60000 - probe;
    const due = wall - offset;
    const check = wallTime(due, schedule);
    if (check.dateKey === lp.dateKey && check.minuteOfDay === target.minuteOfDay)
      return { key: lp.dateKey + '@' + target.text,
        due: due - (schedule.prepareMinutes || 0) * 60000,
        ...(schedule.prepareMinutes ? { deliverBy: due } : {}) };
  }
  return null;
}

export function nextSlot(r, nowMs = Date.now()) {
  const s = r.schedule;
  const start = Math.max(nowMs, Date.parse(r.pauseUntil) || 0);
  if (!r.enabled) return null;
  if (s.type === 'interval') {
    const base = Date.parse(r.createdAt);
    const step = s.intervalMinutes * 60000;
    let n = Math.max(1, Math.floor((start - base) / step) + 1);
    if ('interval:' + n === r.skipSlot) n++;
    return { key: 'interval:' + n, due: base + n * step };
  }
  const today = Date.parse(wallTime(start, s).dateKey);
  for (let d = 0; d <= 21; d++) {
    const slot = calendarSlot(s, today + d * 86400000);
    if (slot && slot.due > start && slot.key !== r.lastTriggeredSlot && slot.key !== r.skipSlot) return slot;
  }
  return null;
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

  const timing = {};
  for (const [name,max] of [['graceMinutes',120],['prepareMinutes',720],['freshMinutes',10080]]) {
    if (raw[name] === undefined) continue;
    if (!Number.isInteger(raw[name]) || raw[name] < (name==='graceMinutes' ? 1 : 0) || raw[name]>max)
      throw new PolicyError('invalid-time', '請確認準備、補跑與資料時效分鐘數。');
    timing[name]=raw[name];
  }
  if (type==='interval' && timing.prepareMinutes)
    throw new PolicyError('invalid-time','間隔排程不支援預定交付。');
  const zone = raw.timeZone ? { timeZone: String(raw.timeZone).trim() } : {};
  if (zone.timeZone) wallTime(Date.now(), zone);
  if (type === 'interval') {
    const intervalMinutes = Number(raw.intervalMinutes);
    if (!Number.isInteger(intervalMinutes) || intervalMinutes < 15 || intervalMinutes > 10_080) {
      throw new PolicyError('invalid-interval', 'intervalMinutes must be an integer between 15 and 10080');
    }
    return { type, intervalMinutes, timezoneOffsetMinutes: tzOffsetMinutes, ...zone, ...timing };
  }

  const parsedTime = parseTimeHHMM(raw.time || '08:30');
  if (type === 'weekly') {
    const days = Array.isArray(raw.daysOfWeek)
      ? [...new Set(raw.daysOfWeek.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort()
      : [];
    if (!days.length) {
      throw new PolicyError('invalid-days-of-week', 'Weekly schedule requires at least one day (0=Sun..6=Sat)');
    }
    return { type, time: parsedTime.text, daysOfWeek: days, timezoneOffsetMinutes: tzOffsetMinutes, ...zone, ...timing };
  }

  return { type, time: parsedTime.text, timezoneOffsetMinutes: tzOffsetMinutes, ...zone, ...timing };
}

// Skip missed slots on resume. A late wake has a bounded grace period.
export function computeDueSlot(routine, nowMs, globalResume = null) {
  const eligible = due => nowMs - due <= (sched.graceMinutes ?? 120) * 60_000 &&
    ![routine.resumedAt, routine.pauseUntil, globalResume].some(at => Date.parse(at) > due);
  const sched = routine.schedule;
  if (!sched) return null;

  if (sched.type === 'interval') {
    const baseMs = Date.parse(routine.createdAt) || 0;
    const stepMs = sched.intervalMinutes * 60_000;
    if (nowMs <= baseMs || stepMs <= 0) return null;
    const idx = Math.floor((nowMs - baseMs) / stepMs);
    if (idx < 1 || !eligible(baseMs + idx * stepMs)) return null;
    const key = `interval:${idx}`;
    return routine.lastTriggeredSlot === key || routine.skipSlot === key ? null : key;
  }

  const today = Date.parse(wallTime(nowMs, sched).dateKey);
  for (const day of [today + 86400000, today, today - 86400000]) {
    const slot = calendarSlot(sched, day);
    if (!slot || slot.due > nowMs || !eligible(slot.due)) continue;
    if (slot.key === routine.skipSlot || slot.key <= (routine.lastTriggeredSlot || '')) return null;
    return slot.key;
  }
  return null;
}

export function formatScheduleLabel(sched) {
  if (!sched) return '-';
  if (sched.type === 'interval') {
    return sched.intervalMinutes % 60 === 0
      ? `每 ${sched.intervalMinutes / 60} 小時`
      : `每 ${sched.intervalMinutes} 分鐘`;
  }
  const when = sched.prepareMinutes ? sched.time + ' 希望交付 · 提前 ' + sched.prepareMinutes + ' 分鐘開始' : sched.time;
  if (sched.type === 'daily') return `每日 ${when}`;
  if (sched.type === 'weekdays') return `平日（週一～五）${when}`;
  if (sched.type === 'weekly') {
    const names = ['日', '一', '二', '三', '四', '五', '六'];
    const label = (sched.daysOfWeek || []).map(d => '週' + names[d]).join('、');
    return `每週 ${label} ${when}`;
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

  create(input = {}, nowMs = Date.now(), transferId=null) {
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

    if ((schedule.prepareMinutes || schedule.freshMinutes) && prompt.length>3800)
      throw new PolicyError('invalid-schedule','設定時效的排程請將指示限制在 3800 字內。');
    const ts = nowIso(nowMs);
    const sourceVersion = typeof input.sourceVersion === 'string' && /^[a-f0-9]{64}$/.test(input.sourceVersion.trim())
      ? input.sourceVersion.trim()
      : null;
    const routine = {
      ...(transferId ? {transferId} : {}),
      ...(sourceVersion ? { sourceVersion } : {}),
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
      routine.resumedAt = ts;
      const lp = wallTime(nowMs, schedule);
      const target = parseTimeHHMM(schedule.time);
      if (!schedule.prepareMinutes && lp.minuteOfDay >= target.minuteOfDay) {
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

    if (r.transferLocked && patch.enabled) throw new PolicyError('route-refused','原機排程已因移轉鎖定。');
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
    if ((!r.enabled && patch.enabled === true) || patch.schedule) {
      r.resumedAt = nowIso(nowMs);
      r.planId = randomUUID();
      r.pauseUntil = r.skipSlot = null;
      if (patch.schedule) r.lastTriggeredSlot = null;
    }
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

  plan(routineId, { skip, pauseUntil, previousPlan }, nowMs = Date.now()) {
    const state = this.load();
    const r = state.routines.find(x => x.routineId === routineId);
    if (!r || !r.enabled) throw new PolicyError('route-refused', '排程不存在或已暫停');
    if (previousPlan !== undefined && previousPlan !== (r.planId ?? null))
      throw new PolicyError('route-refused', '已有新的排程設定，請重新整理。');
    r.planId = randomUUID();
    if (skip && skip === nextSlot(r, nowMs)?.key && !r.skipSlot) {
      r.skipSlot = skip;
    } else if (skip === null) {
      r.skipSlot = null;
    } else if (!skip && (pauseUntil === null || Date.parse(pauseUntil) > nowMs)) {
      r.pauseUntil = pauseUntil ? nowIso(Date.parse(pauseUntil)) : null;
      r.resumedAt = nowIso(nowMs);
      r.skipSlot = null;
    } else throw new PolicyError('route-refused', '排程時間已變更，請重新確認下一次執行時間');
    r.updatedAt = nowIso(nowMs);
    this.save(state);
    return r;
  }

  remove(routineId) {
    const state = this.load();
    const idx = state.routines.findIndex(x => x.routineId === routineId);
    if (idx === -1) throw new PolicyError('routine-not-found', `Routine not found: ${routineId}`);
    const [removed] = state.routines.splice(idx, 1);
    this.save(state);
    return removed;
  }

  async runRoutine(routineId, { ledger, submitAndWake, slotKey = null, manual = false, requestId = null, nowMs = Date.now() }) {
    const state = this.load();
    const r = state.routines.find(x => x.routineId === routineId);
    if (!r) throw new PolicyError('routine-not-found', `Routine not found: ${routineId}`);

    if (manual && r.transferId && !r.enabled) throw new PolicyError('route-refused','移轉排程需先確認啟用。');
    if (r.transferLocked) throw new PolicyError('route-refused','原機排程已因移轉鎖定。');
    const ledgerState = ledger.load();
    if (manual && requestId != null && !/^[a-f0-9-]{36}$/i.test(String(requestId)))
      throw new PolicyError('invalid-request-id', '手動執行識別無效');
    const effectiveSlot = slotKey || `manual:${requestId ?? nowMs}`;
    const idempotencyKey = `routine:${r.routineId}:${effectiveSlot}`;
    if (manual && requestId) {
      const prior = ledgerState.tasks.find(t => t.ownerMemberId === r.ownerMemberId &&
        t.routineId === routineId && t.idempotencyKey === idempotencyKey);
      if (prior) return { triggered:true, deduplicated:true, task:prior, attempt:prior.attempts[0] };
    }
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

    const instructions = [];
    if (!manual && r.schedule.prepareMinutes) {
      const slot = calendarSlot(r.schedule, Date.parse(slotKey.split('@')[0]));
      if (!slot || slot.key!==slotKey) throw new PolicyError('invalid-time','交付時段已變更');
      instructions.push('希望交付時間 '+nowIso(slot.deliverBy)+'。若延遲，請列明進度及缺漏。');
    }
    if (r.schedule.freshMinutes)
      instructions.push('請使用最近 '+r.schedule.freshMinutes+' 分鐘內的資料，標明來源時間，無法確認請列為缺漏。');
    const payload = {
      title: `[例行] ${r.name}`,
      prompt: [r.prompt,...instructions].join('\n'),
      kind: r.kind,
      requestedTarget: r.requestedTarget,
      expectedBindingId: r.expectedBindingId,
      ...(r.transferId ? {requireContact:true,allowSharing:false} : {}),
      priority: r.priority,
      project: r.project,
      projectPath: (r.ownerMemberId || OWNER_MEMBER_ID) === OWNER_MEMBER_ID ? r.projectPath : null,
      ownerMemberId: r.ownerMemberId || OWNER_MEMBER_ID,
      actorMemberId: r.ownerMemberId || OWNER_MEMBER_ID,
      ...(r.sourceVersion ? { sourceVersion: r.sourceVersion, allowSharing:false, requireContact:true } : {}),
      routineId: r.routineId,
      idempotencyKey,
      live: true,
    };

    // Reserve synchronously before yielding. Never write the pre-await snapshot back.
    if (slotKey) {
      r.lastTriggeredSlot = slotKey;
      r.skipSlot = null;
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
      ledger.appendEvent('routine-dispatch-started', { routineId, slotKey: effectiveSlot, manual }, nowMs);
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
      if (r.skipSlot && computeDueSlot({ ...r, skipSlot: null }, nowMs) === r.skipSlot) {
        const fresh = this.load();
        const current = fresh.routines.find(x => x.routineId === r.routineId);
        if (current?.skipSlot === r.skipSlot && current.enabled) {
          current.lastTriggeredSlot = current.skipSlot;
          current.skipSlot = null;
          current.planId = randomUUID();
          current.lastOutcome = 'skipped:operator';
          current.skipCount++;
          this.save(fresh);
          ledger.appendEvent('routine-skipped', { routineId: r.routineId, slotKey: r.skipSlot, reason: 'operator' }, nowMs);
        }
        continue;
      }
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
