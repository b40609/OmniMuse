import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Display only. Never supply these records to identity, routing or archive APIs.
export function readWebProfiles(dataDir, bindings) {
  const profiles = {};
  let records;
  try {
    records = JSON.parse(readFileSync(join(dataDir, 'web-profiles.json'), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('無法讀取網頁顯示資料');
    return profiles;
  }
  for (const b of bindings) {
    if (b.ownerMemberId !== 'owner' || b.status !== 'ready' || !b.backgroundReplyVerified ||
        b.identityKey || b.profileDisabled) continue;
    const p = records?.[b.bindingId];
    if (!p || p.workerId !== b.workerId || p.generation !== b.generation ||
        ![p.name, p.alias].every(v => typeof v === 'string' && v.trim() && v.length <= 80) ||
        typeof p.avatar !== 'string' || p.avatar.length > 256000 ||
        !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(p.avatar) ||
        typeof p.importedAt !== 'string' || !Number.isFinite(Date.parse(p.importedAt))) continue;
    profiles[b.bindingId] = { name: p.name, alias: p.alias, avatar: p.avatar, importedAt: p.importedAt };
  }
  return profiles;
}
