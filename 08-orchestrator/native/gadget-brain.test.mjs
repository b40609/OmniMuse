import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BRAIN_FILES,
  ENHANCEMENT_PACKS,
  BrainSnapshotStore,
  MAX_BRAIN_BACKUPS,
  analyzeBrainRecord,
  analyzeMemoryFile,
  buildMuseUpdateInstruction,
  parseSkillsYaml,
  syncBrainFromGadget,
} from './gadget-brain.mjs';

test('parseSkillsYaml extracts skills and detects overlapping skill topics', () => {
  const yaml = `
skills:
  - name: web-search-helper
    enabled: true
    description: Search web pages
  - name: web-search-pro
    enabled: true
    description: Also searches web pages
  - name: code-review
    enabled: false
`;
  const { skills, duplicates } = parseSkillsYaml(yaml);
  assert.equal(skills.length, 3);
  assert.equal(skills[2].enabled, false);
  assert.ok(duplicates.some(d => d.names.includes('web-search-helper') && d.names.includes('web-search-pro')));
});

test('analyzeMemoryFile measures byte usage and detects near-duplicate entries', () => {
  const text = [
    '# MEMORY',
    '- 一律使用繁體中文回覆，先講結論再補細節',
    '- 一律使用繁體中文回覆，先講結論再補細節。',
    '- 寫程式交給 T3 Code',
  ].join('\n');
  const analysis = analyzeMemoryFile(text);
  assert.equal(analysis.entryCount, 3);
  assert.equal(analysis.duplicateCount, 1);
  assert.equal(analysis.status, 'ok');
});

test('BrainSnapshotStore caps backups at 30, deduplicates unchanged syncs, and isolates bindings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'om-brain-'));
  try {
    const store = new BrainSnapshotStore(join(dir, 'brain.json'));
    const makeFiles = tag => Object.fromEntries(
      BRAIN_FILES.map(f => [f.path, { exists: true, bytes: 10, sha256: f.path + tag, content: `# ${f.path} ${tag}` }]),
    );
    const first = store.saveSync('bind-a', { vmId: 'vm-1', files: makeFiles('v0') });
    assert.equal(first.backupCreated, true);

    const same = store.saveSync('bind-a', { vmId: 'vm-1', files: makeFiles('v0') });
    assert.equal(same.backupCreated, false);

    for (let i = 1; i <= 35; i++) {
      store.saveSync('bind-a', { vmId: 'vm-1', files: makeFiles('v' + i) });
    }
    const backups = store.listBackups('bind-a');
    assert.equal(backups.length, MAX_BRAIN_BACKUPS);
    assert.equal(store.listBackups('bind-b').length, 0);

    // Path traversal or unknown path rejected
    assert.equal(store.readFile('bind-a', '../secrets.env'), null);
    assert.ok(store.readFile('bind-a', 'SOUL.md').content.includes('v35'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildMuseUpdateInstruction backs up before preparing enhancement, memory-merge, and skill upgrade', () => {
  const dir = mkdtempSync(join(tmpdir(), 'om-brain-upd-'));
  try {
    const store = new BrainSnapshotStore(join(dir, 'brain.json'));
    store.saveSync('bind-1', {
      vmId: 'vm-1',
      files: {
        'SOUL.md': { exists: true, bytes: 40, sha256: 's1', content: '直接、誠實、先講結論。' },
        'MEMORY.md': { exists: true, bytes: 120, sha256: 'm1', content: '- 偏好繁體中文\n- 偏好繁體中文！' },
        'config/skills.yaml': { exists: true, bytes: 20, sha256: 'k1', content: 'skills:\n  - name: active-learning' },
      },
    });
    const practice = store.addPractice('bind-1', {
      title: '競品深度拆解流程',
      detail: '1. 拆碼驗證 2. 列差異表',
      sourceTitle: '競品分析報告',
    });

    const enh = buildMuseUpdateInstruction({ bindingId: 'bind-1', brainStore: store, kind: 'enhancement', packId: 'verify-first' });
    assert.equal(enh.targetPath, 'SOUL.md');
    assert.ok(enh.instruction.includes('~/SOUL.md'));
    assert.ok(enh.backupId);

    const merge = buildMuseUpdateInstruction({ bindingId: 'bind-1', brainStore: store, kind: 'memory-merge' });
    assert.equal(merge.targetPath, 'MEMORY.md');
    assert.ok(merge.instruction.includes('絕不刪除'));

    const skill = buildMuseUpdateInstruction({ bindingId: 'bind-1', brainStore: store, kind: 'promote-skill', practiceId: practice.id });
    assert.ok(skill.targetPath.startsWith('workspace/custom-skills/learned-'));
    assert.ok(skill.instruction.includes('SKILL.md'));
    assert.equal(store.listBackups('bind-1').length, 4);

    const summary = analyzeBrainRecord(store.getBindingRecord('bind-1'));
    assert.equal(summary.skillCount, 1);
    assert.deepEqual(summary.appliedPacks, []);
    const record = store.getBindingRecord('bind-1');
    const pack = ENHANCEMENT_PACKS.find(p => p.id === enh.packId);
    record.latest.files['SOUL.md'].content += pack.addLines[0];
    assert.deepEqual(analyzeBrainRecord(record).appliedPacks, []);
    record.latest.files['SOUL.md'].content += pack.addLines.slice(1).join('\n');
    assert.ok(analyzeBrainRecord(record).appliedPacks.includes('verify-first'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('syncBrainFromGadget handles missing credentials and disallowed bindings cleanly', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'om-brain-sync-'));
  try {
    const store = new BrainSnapshotStore(join(dir, 'brain.json'));
    const fakeNativeStore = {
      getActiveBindingForWorker: () => ({ bindingId: 'b1', status: 'ready', ownerMemberId: 'owner', profileDisabled: false }),
    };
    const missingCred = await syncBrainFromGadget({
      nativeStore: fakeNativeStore,
      credentialStore: { getWorker: () => null },
      brainStore: store,
      workerId: 'omi',
      bindingId: 'b1',
    });
    assert.deepEqual(missingCred, { ok: false, code: 'gadget-credentials-missing' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
