import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const ensureScript = join(here, 'ensure-resident.ps1')
const manageScript = join(here, 'manage-task.ps1')
const shell = process.platform === 'win32' ? 'pwsh.exe' : 'pwsh'

function runPwsh(args) {
  try {
    const stdout = execFileSync(shell, ['-NoProfile', '-NonInteractive', ...args], {
      encoding: 'utf8',
      timeout: 30_000,
    })
    return { code: 0, stdout: stdout.trim() }
  } catch (err) {
    return {
      code: err.status ?? 1,
      stdout: (err.stdout || '').toString().trim(),
      stderr: (err.stderr || '').toString().trim(),
    }
  }
}

test('manage-task.ps1 -Action plan outputs safe interactive plan without modifying system', { skip: process.platform !== 'win32' }, () => {
  const res = runPwsh(['-File', manageScript, '-Action', 'plan', '-Json'])
  assert.equal(res.code, 0, res.stderr)
  const plan = JSON.parse(res.stdout)
  assert.equal(plan.action, 'plan')
  assert.equal(plan.taskName, 'OmniMuseAutostart')
  assert.match(plan.logonType, /InteractiveToken/)
  assert.equal(plan.settings.disallowStartIfOnBatteries, false)
  assert.equal(plan.settings.stopIfGoingOnBatteries, false)
  assert.equal(plan.settings.multipleInstancesPolicy, 'IgnoreNew')
  assert.equal(plan.settings.executionTimeLimit, 'PT3M')
  assert.ok(plan.triggers.some(t => /AtLogOn/.test(t)))
  assert.ok(plan.triggers.some(t => /PT5M/.test(t)))
  assert.match(plan.uninstallCommand, /-Action uninstall/)
})

test('manage-task.ps1 rejects non-OmniMuse task names to protect other tasks', { skip: process.platform !== 'win32' }, () => {
  const res = runPwsh(['-File', manageScript, '-Action', 'plan', '-TaskName', 'OmiT3Autostart'])
  assert.notEqual(res.code, 0)
})

test('ensure-resident.ps1 rejects missing env file with structured JSON error', { skip: process.platform !== 'win32' }, () => {
  const missing = join(tmpdir(), `omnimuse-missing-${Date.now()}.ps1`)
  const res = runPwsh(['-File', ensureScript, '-EnvFile', missing, '-DryRun', '-Json'])
  assert.equal(res.code, 2)
  const payload = JSON.parse(res.stdout)
  assert.equal(payload.ok, false)
  assert.equal(payload.error, 'env-file-not-found')
})

test('ensure-resident.ps1 detects already-ready paperclip via stub release and logs cleanly', { skip: process.platform !== 'win32' }, () => {
  const root = mkdtempSync(join(tmpdir(), 'omnimuse-autostart-test-'))
  try {
    const home = join(root, 'home')
    const rel = join(root, 'release')
    const svcDir = join(rel, '07-paperclip', 'service')
    mkdirSync(home, { recursive: true })
    mkdirSync(svcDir, { recursive: true })
    writeFileSync(
      join(svcDir, 'cli.mjs'),
      "console.log(JSON.stringify({ running: true, ready: true, pid: 42424 }));\n",
      'utf8',
    )
    const envFile = join(root, 'env.ps1')
    writeFileSync(
      envFile,
      `$env:OMNIMUSE_HOME = '${home.replace(/'/g, "''")}'\n$release = '${rel.replace(/'/g, "''")}'\n`,
      'utf8',
    )
    const logFile = join(root, 'autostart.jsonl')
    const res = runPwsh(['-File', ensureScript, '-EnvFile', envFile, '-LogFile', logFile, '-DryRun', '-SkipWake', '-Json'])
    assert.equal(res.code, 0, res.stderr || res.stdout)
    const payload = JSON.parse(res.stdout)
    assert.equal(payload.ok, true)
    assert.equal(payload.paperclip.action, 'already-ready')
    assert.equal(payload.paperclip.pid, 42424)
    assert.equal(payload.wake.action, 'skipped-by-flag')
    const logLine = JSON.parse(readFileSync(logFile, 'utf8').trim())
    assert.equal(logLine.ok, true)
    assert.equal(logLine.paperclip.pid, 42424)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('ensure-resident.ps1 reports would-start in DryRun when paperclip is stopped', { skip: process.platform !== 'win32' }, () => {
  const root = mkdtempSync(join(tmpdir(), 'omnimuse-autostart-stopped-'))
  try {
    const home = join(root, 'home')
    const rel = join(root, 'release')
    const svcDir = join(rel, '07-paperclip', 'service')
    mkdirSync(home, { recursive: true })
    mkdirSync(svcDir, { recursive: true })
    writeFileSync(
      join(svcDir, 'cli.mjs'),
      "console.log(JSON.stringify({ running: false }));\n",
      'utf8',
    )
    const envFile = join(root, 'env.ps1')
    writeFileSync(
      envFile,
      `$env:OMNIMUSE_HOME = '${home.replace(/'/g, "''")}'\n$release = '${rel.replace(/'/g, "''")}'\n`,
      'utf8',
    )
    const res = runPwsh(['-File', ensureScript, '-EnvFile', envFile, '-DryRun', '-SkipWake', '-Json'])
    assert.equal(res.code, 0, res.stderr || res.stdout)
    const payload = JSON.parse(res.stdout)
    assert.equal(payload.ok, true)
    assert.equal(payload.paperclip.action, 'would-start')
    assert.equal(payload.wake.action, 'skipped-by-flag')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('ensure-resident.ps1 never starts a second paperclip when status is access-denied', { skip: process.platform !== 'win32' }, () => {
  for (const ready of [true, false]) {
    const root = mkdtempSync(join(tmpdir(), 'omnimuse-autostart-denied-'))
    try {
      const home = join(root, 'home')
      const rel = join(root, 'release')
      const svcDir = join(rel, '07-paperclip', 'service')
      const startedFile = join(root, 'started')
      mkdirSync(home, { recursive: true })
      mkdirSync(svcDir, { recursive: true })
      writeFileSync(
        join(svcDir, 'cli.mjs'),
        `import { writeFileSync } from 'node:fs';
if (process.argv[2] === 'start') writeFileSync(${JSON.stringify(startedFile)}, '1');
console.log(JSON.stringify({ running: true, ready: ${ready}, pid: null, accessDenied: true, unverified: ['serve', 'logs', 'mode'] }));
`,
        'utf8',
      )
      const envFile = join(root, 'env.ps1')
      writeFileSync(
        envFile,
        `$env:OMNIMUSE_HOME = '${home.replace(/'/g, "''")}'\n$release = '${rel.replace(/'/g, "''")}'\n`,
        'utf8',
      )
      // Not a dry run: a regression would really launch the stub.
      const res = runPwsh(['-File', ensureScript, '-EnvFile', envFile, '-LogFile', join(root, 'log.jsonl'), '-WaitTimeoutSec', '15', '-SkipWake', '-Json'])
      const payload = JSON.parse(res.stdout)
      assert.equal(res.code, ready ? 0 : 1, res.stderr || res.stdout)
      assert.equal(payload.paperclip.action, ready ? 'already-ready' : 'running-not-ready')
      assert.equal(payload.paperclip.accessDenied, true)
      assert.deepEqual(payload.paperclip.unverified, ['serve', 'logs', 'mode'])
      const logged = JSON.parse(readFileSync(join(root, 'log.jsonl'), 'utf8').trim())
      assert.deepEqual(logged.paperclip.unverified, ['serve', 'logs', 'mode'])
      assert.equal(payload.paperclip.pid, null)
      assert.equal(existsSync(startedFile), false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }
})

test('ensure-resident.ps1 prevents concurrent re-entrancy with named Mutex', { skip: process.platform !== 'win32' }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'omnimuse-autostart-mutex-'))
  try {
    const home = join(root, 'home')
    const rel = join(root, 'release')
    const svcDir = join(rel, '07-paperclip', 'service')
    mkdirSync(home, { recursive: true })
    mkdirSync(svcDir, { recursive: true })
    writeFileSync(
      join(svcDir, 'cli.mjs'),
      "setTimeout(() => console.log(JSON.stringify({ running: true, ready: true, pid: 7777 })), 1500);\n",
      'utf8',
    )
    const envFile = join(root, 'env.ps1')
    writeFileSync(
      envFile,
      `$env:OMNIMUSE_HOME = '${home.replace(/'/g, "''")}'\n$release = '${rel.replace(/'/g, "''")}'\n`,
      'utf8',
    )
    const args = ['-NoProfile', '-NonInteractive', '-File', ensureScript, '-EnvFile', envFile, '-DryRun', '-SkipWake', '-Json']
    const runAsync = () => new Promise((resolve, reject) => {
      const child = spawn(shell, args, { stdio: ['ignore', 'pipe', 'pipe'] })
      let out = '', err = ''
      child.stdout.on('data', d => { out += d })
      child.stderr.on('data', d => { err += d })
      child.on('error', reject)
      child.on('close', code => resolve({ code, stdout: out.trim(), stderr: err.trim() }))
    })
    const [r1, r2] = await Promise.all([runAsync(), new Promise(r => setTimeout(() => r(runAsync()), 250))])
    assert.equal(r1.code, 0, r1.stderr || r1.stdout)
    assert.equal(r2.code, 0, r2.stderr || r2.stdout)
    const p1 = JSON.parse(r1.stdout)
    const p2 = JSON.parse(r2.stdout)
    const actions = [p1.action || p1.paperclip?.action, p2.action || p2.paperclip?.action]
    assert.ok(actions.includes('skipped-mutex'), `expected one skipped-mutex, got ${JSON.stringify(actions)}`)
    assert.ok(actions.includes('already-ready'), `expected one already-ready, got ${JSON.stringify(actions)}`)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('ensure-resident.ps1 real Win32_Process.Create detached start-paperclip passes parsed flags cleanly', { skip: process.platform !== 'win32' }, () => {
  const root = mkdtempSync(join(tmpdir(), 'omnimuse-autostart-detached-'))
  try {
    const home = join(root, 'home')
    const rel = join(root, 'release')
    const svcDir = join(rel, '07-paperclip', 'service')
    const stateFile = join(root, 'stub-state.json')
    mkdirSync(home, { recursive: true })
    mkdirSync(svcDir, { recursive: true })
    writeFileSync(
      join(svcDir, 'cli.mjs'),
      `import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const stateFile = ${JSON.stringify(stateFile)};
const [action, ...flags] = process.argv.slice(2);
if (action === 'start') {
  writeFileSync(stateFile, JSON.stringify({ running: true, ready: true, pid: process.pid, flags }), 'utf8');
  console.log(JSON.stringify({ running: true, ready: true, pid: process.pid }));
} else if (action === 'status') {
  if (existsSync(stateFile)) console.log(readFileSync(stateFile, 'utf8'));
  else console.log(JSON.stringify({ running: false }));
}
`,
      'utf8',
    )
    const envFile = join(root, 'env.ps1')
    writeFileSync(
      envFile,
      `$env:OMNIMUSE_HOME = '${home.replace(/'/g, "''")}'\n$release = '${rel.replace(/'/g, "''")}'\n`,
      'utf8',
    )
    const logFile = join(root, 'autostart.jsonl')
    const res = runPwsh([
      '-File', ensureScript,
      '-EnvFile', envFile,
      '-LogFile', logFile,
      '-ServiceFlags', '--serve,--tunnel,--allow-cleanup',
      '-WaitTimeoutSec', '20',
      '-SkipWake',
      '-Json',
    ])
    assert.equal(res.code, 0, res.stderr || res.stdout)
    const payload = JSON.parse(res.stdout)
    assert.equal(payload.ok, true)
    assert.equal(payload.paperclip.action, 'started')
    assert.equal(payload.paperclip.ready, true)
    assert.ok(payload.paperclip.launcherPid > 0)
    const recorded = JSON.parse(readFileSync(stateFile, 'utf8'))
    assert.deepEqual(recorded.flags, ['--serve', '--tunnel', '--allow-cleanup'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
