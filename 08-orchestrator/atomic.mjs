import { renameSync } from 'node:fs';

export function replaceFile(tmp, filePath) {
  // A Windows file scanner can briefly hold the destination open. Keep the
  // atomic rename and surface persistent failures without unlinking the original.
  for (let attempt=0; ; attempt++) {
    try { return renameSync(tmp, filePath); }
    catch (error) {
      if (process.platform!=='win32' || !['EBUSY','EPERM'].includes(error.code) || attempt>=4) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 * 2 ** attempt);
    }
  }
}
