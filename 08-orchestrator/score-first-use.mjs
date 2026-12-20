import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const limits = { 'human.find': 5, 'human.first': 60, 'human.pending': 5 };

export function scoreFirstUse(rows) {
  if (!Array.isArray(rows)) throw new Error('需要 JSON 陣列');
  const participants = new Map();
  const blocked = new Map();
  const passes = Object.fromEntries(Object.keys(limits).map(k => [k, 0]));
  for (const [i, row] of rows.entries()) {
    const fail = msg => { throw new Error(`第 ${i+1} 筆：${msg}`); };
    const { session_id, task_id, elapsed_sec, verdict, target_component } = row ?? {};
    if (typeof session_id !== 'string' || !/^U\d+-\d{8}$/.test(session_id)) fail('受測編號格式須為 U01-YYYYMMDD');
    const id = session_id.split('-')[0].slice(1).replace(/^0+(?=\d)/, '');
    if (!Object.hasOwn(limits, task_id) || typeof task_id !== 'string') fail('題號錯誤');
    if (!Number.isFinite(elapsed_sec) || elapsed_sec < 0) fail('秒數錯誤');
    const session = participants.get(id) ?? { session_id, tasks: new Set() };
    if (session.session_id !== session_id || session.tasks.has(task_id)) fail('同一受測者跨場或重複填題');
    session.tasks.add(task_id);
    participants.set(id, session);
    const first = task_id === 'human.first';
    if (verdict === 'PASS') {
      if (elapsed_sec > limits[task_id]) fail('超過通過時限');
      passes[task_id]++;
    } else if (verdict === 'FAIL_SLOW') {
      if (first || elapsed_sec <= 5 || elapsed_sec > 30) fail('僅找入口與今日待決超過 5 秒至 30 秒可記慢速');
    } else if (verdict === 'FAIL_TIMEOUT' || (first && verdict === 'FAIL_ASSISTED')) {
      const component = typeof target_component === 'string' && target_component.trim();
      if (!component) fail('卡關時需填 target_component');
      if (!blocked.has(component)) blocked.set(component, new Set());
      blocked.get(component).add(id);
    } else fail('判定與題號不符');
  }
  const total = participants.size;
  if (total < 3 || total > 5 || [...participants.values()].some(s => s.tasks.size !== 3))
    throw new Error('需要 3–5 位受測者且每人三題齊全');
  const repeated = [...blocked].filter(([,ids]) => ids.size >= 2).map(([name]) => name);
  return { total, passes, repeated, passed: !repeated.length && Object.values(passes).every(n => n*5 >= total*4) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const report = scoreFirstUse(JSON.parse(readFileSync(process.argv[2], 'utf8').replace(/^\uFEFF/, '')));
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.passed ? 0 : 1;
  } catch (err) {
    console.error(err.message);
    process.exitCode = 2;
  }
}
