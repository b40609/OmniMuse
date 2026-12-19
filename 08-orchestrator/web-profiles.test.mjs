import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readWebProfiles } from './web-profiles.mjs';

test('網頁顯示資料只屬於當次自有連線，不能帶入驗證身分或跨換綁沿用', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omni-web-test-'));
  const b = { workerId: 'a', bindingId: 'one', generation: 2, ownerMemberId: 'owner',
    status: 'ready', backgroundReplyVerified: true };
  const display = { name: '範例', alias: '助理', importedAt: new Date().toISOString(),
    avatar: 'data:image/jpeg;base64,/9j/AA==' };
  const read = patch => readWebProfiles(dir, [{ ...b, ...patch }]);
  const save = patch => writeFileSync(join(dir, 'web-profiles.json'), JSON.stringify({
    one: { ...b, ...display, identityKey: 'untrusted', ...patch },
  }));
  assert.deepEqual(read(), {});
  save();
  assert.deepEqual(read(), { one: display });
  for (const patch of [{ bindingId:'two' }, { workerId:'other' }, { generation:3 },
    { ownerMemberId:'friend' }, { status:'revoked' }, { profileDisabled:true },
    { backgroundReplyVerified:false }, { identityKey:'real' }]) assert.deepEqual(read(patch), {});
  save({ avatar:'https://example.invalid/avatar' });
  assert.deepEqual(read(), {});
});
