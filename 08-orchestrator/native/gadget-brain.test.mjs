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

test('D06.02 D03.03 D10.02 D12.07 exact native name and memory edits keep backups and reject stale or ambiguous lines',async()=>{
  const {createHash}=await import('node:crypto');
  const hash=s=>createHash('sha256').update(s).digest('hex');
  const brainStore=new BrainSnapshotStore(join(mkdtempSync(join(tmpdir(),'om-identity-')),'brain.json'));
  const file=content=>({exists:true,content,bytes:Buffer.byteLength(content),sha256:hash(content)});
  const name=file('# 身分\r\n- **Name:** Old\r\n');
  const memory=file('保留\n私人偏好\n其他\n');
  const bindingId='b';
  brainStore.saveSync(bindingId,{vmId:'one',files:{'IDENTITY.md':name,'MEMORY.md':memory}});
  const prepare=(kind,expectedHash,extra={})=>buildMuseUpdateInstruction({
    brainStore,bindingId,kind,expectedHash,line:2,value:'小禾',...extra});
  const rename=prepare('identity-name',name.sha256);
  assert.equal(rename.afterHash,hash(name.content.replace('Old','小禾')));
  assert.equal(brainStore.readFile('b','IDENTITY.md',rename.backupId).content,name.content);
  const forget=prepare('forget-line',memory.sha256);
  assert.equal(forget.afterHash,hash('保留\n其他\n'));
  assert.doesNotMatch(forget.instruction,/私人偏好/);
  assert.throws(()=>prepare('identity-name',name.sha256,{value:'a\nb'}));
  assert.throws(()=>prepare('identity-name','stale'));
  // Simulate a sync after applying only the selected memory change.
  const changed=file('保留\n其他\n');
  brainStore.saveSync(bindingId,{vmId:'one',files:{'IDENTITY.md':name,'MEMORY.md':changed}});
  assert.equal(brainStore.readFile(bindingId,'MEMORY.md').content,changed.content);
  const restore=prepare('restore-file',changed.sha256,{path:'MEMORY.md',backupId:forget.backupId});
  assert.equal(restore.afterHash,memory.sha256);
  assert.equal(restore.targetPath,'MEMORY.md');
  assert.throws(()=>prepare('restore-file',memory.sha256,{path:'MEMORY.md',backupId:forget.backupId}));
  const recovered=brainStore.readFile(bindingId,'MEMORY.md',restore.sourceBackupId);
  brainStore.saveSync(bindingId,{vmId:'one',files:{'IDENTITY.md':name,'MEMORY.md':file(recovered.content)}});
  assert.equal(brainStore.readFile(bindingId,'MEMORY.md').content,memory.content);
  assert.equal(brainStore.readFile(bindingId,'IDENTITY.md').content,name.content);
  const duplicate=file('同一行\n同一行');
  brainStore.saveSync('b',{files:{'MEMORY.md':duplicate}});
  assert.throws(()=>prepare('forget-line',duplicate.sha256));
  assert.throws(()=>prepare('forget-line',memory.sha256));
});

test('D06.05 the bound owner identity must match the actual VM before reading any brain file',async()=>{
  const {ownerVmMatches,GADGET_ISSUER}=await import('./gadget-identity.mjs');
  const {createHash}=await import('node:crypto');
  const identityKey=createHash('sha256').update(JSON.stringify(['owner',GADGET_ISSUER,'one'])).digest('hex');
  assert.equal(ownerVmMatches({identityKey},'one'),true);
  let opened=false;
  const opts={nativeStore:{getActiveBindingForWorker:()=>({identityKey,status:'ready',ownerMemberId:'owner',bindingId:'b'})},
    credentialStore:{getWorker:()=>({access_token:'fixture'})},workerId:'omi',bindingId:'b',
    fetchImpl:async()=>({status:200,json:async()=>({vm_list:[{vm_id:'other',vm_auth_token:'fixture'}]})}),
    openWs:async()=>{ opened=true; }};
  assert.equal((await syncBrainFromGadget(opts)).code,'identity-changed');
  assert.equal(opened,false);
});

test('restore-file, skill-dedupe, practice usage count, and honest skill installation verification', async () => {
  const { createHash } = await import('node:crypto');
  const hash = s => createHash('sha256').update(s).digest('hex');
  const file = content => ({ exists: true, content, bytes: Buffer.byteLength(content), sha256: hash(content) });
  const dir = mkdtempSync(join(tmpdir(), 'om-brain-loop-'));
  try {
    const store = new BrainSnapshotStore(join(dir, 'brain.json'));
    const v1Soul = '用繁體中文回答，先講結論。';
    const v2Soul = '用繁體中文回答，先講結論。\n補充規則：附檔名寫清楚。';
    const dupSkills = 'skills:\n  - name: web-search-a\n    enabled: true\n  - name: web-search-b\n    enabled: true\n';

    store.saveSync('bind-x', { vmId: 'vm-1', files: { 'SOUL.md': file(v1Soul), 'config/skills.yaml': file(dupSkills) } });
    const firstBackupId = store.listBackups('bind-x')[0].backupId;
    store.saveSync('bind-x', { vmId: 'vm-1', files: { 'SOUL.md': file(v2Soul), 'config/skills.yaml': file(dupSkills) } });

    // restore-file succeeds with current hash and produces exact afterHash
    const restored = buildMuseUpdateInstruction({
      bindingId: 'bind-x',
      brainStore: store,
      kind: 'restore-file',
      path: 'SOUL.md',
      backupId: firstBackupId,
      expectedHash: hash(v2Soul),
    });
    assert.equal(restored.targetPath, 'SOUL.md');
    assert.equal(restored.afterHash, hash(v1Soul));
    assert.ok(restored.backupId);
    assert.equal(store.readFile('bind-x', 'SOUL.md', restored.backupId).content, v2Soul);

    // stale hash, unchanged backup, or disallowed path are rejected
    assert.throws(() => buildMuseUpdateInstruction({
      bindingId: 'bind-x', brainStore: store, kind: 'restore-file',
      path: 'SOUL.md', backupId: firstBackupId, expectedHash: 'stale',
    }));
    assert.throws(() => buildMuseUpdateInstruction({
      bindingId: 'bind-x', brainStore: store, kind: 'restore-file',
      path: 'SOUL.md', backupId: restored.backupId, expectedHash: hash(v2Soul),
    }));
    assert.throws(() => buildMuseUpdateInstruction({
      bindingId: 'bind-x', brainStore: store, kind: 'restore-file',
      path: '../secrets.env', backupId: firstBackupId, expectedHash: hash(v2Soul),
    }));

    // skill-dedupe detects overlapping skills and generates non-destructive instruction
    const dedupe = buildMuseUpdateInstruction({ bindingId: 'bind-x', brainStore: store, kind: 'skill-dedupe' });
    assert.equal(dedupe.targetPath, 'config/skills.yaml');
    assert.match(dedupe.instruction, /web-search-a/);
    assert.match(dedupe.instruction, /絕不刪除/);

    // practice usage tracking and honest installed status
    const pr = store.addPractice('bind-x', { title: '報價核對流程', detail: '先核對原幣與計費期' });
    assert.equal(pr.usedCount, 0);
    store.recordPracticeUse('bind-x', pr.id);
    store.recordPracticeUse('bind-x', pr.id);
    const promoted = buildMuseUpdateInstruction({
      bindingId: 'bind-x', brainStore: store, kind: 'promote-skill', practiceId: pr.id,
    });
    let summary = store.summaryFor('bind-x');
    assert.equal(summary.practices[0].usedCount, 2);
    assert.equal(summary.practices[0].installed, false);

    // After reading back config/skills.yaml with the skill enabled and duplicates resolved
    const cleanSkills = `skills:\n  - name: web-search-a\n    enabled: true\n  - name: ${promoted.skillSlug}\n    enabled: true\n`;
    store.saveSync('bind-x', { vmId: 'vm-1', files: { 'SOUL.md': file(v2Soul), 'config/skills.yaml': file(cleanSkills) } });
    summary = store.summaryFor('bind-x');
    assert.equal(summary.practices[0].installed, true);
    assert.equal(summary.analysis.skillDuplicates.length, 0);
    assert.throws(() => buildMuseUpdateInstruction({ bindingId: 'bind-x', brainStore: store, kind: 'skill-dedupe' }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
