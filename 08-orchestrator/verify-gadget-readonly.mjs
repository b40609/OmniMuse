// Explicit, manual check only. Use the existing provider adapter, no refresh,
// no persisted content, and no operator/worker commands. Never log provider data.
import { createHash } from 'node:crypto';
import { GadgetCredentialStore, syncBindingFromGadget } from './native/gadget-identity.mjs';
import { syncBrainFromGadget, BRAIN_FILES } from './native/gadget-brain.mjs';
import { createMuseGadgetSourceReader } from './native/source-readers.mjs';

async function check() {
  const path=process.env.OMNIMUSE_GADGET_CREDENTIALS_FILE;
  if (!path) return {status:'missing-configuration'};
  const source=new GadgetCredentialStore(path);
  const names=Object.keys(source.summaryAll());
  const workerId=process.env.OMNIMUSE_CHECK_WORKER || (names.length===1?names[0]:'omi');
  if (!names.includes(workerId)) return {status:'select-worker'};
  const bindingId='readonly';
  const binding={workerId,bindingId,status:'ready',ownerMemberId:'owner'};
  const nativeStore={
    ownerProfiles:()=>({}),
    getActiveBindingForWorker:id=>id===workerId?binding:null,
    confirmIdentity(id,issuer,subject) {
      if (id!==bindingId) throw Error();
      binding.identityKey=createHash('sha256').update(JSON.stringify(['owner',issuer,subject])).digest('hex');
      return binding;
    }
  };
  let vmId;
  const credentialStore={
    getWorker(id) {
      if (id!==workerId) throw Error();
      const record=source.getWorker(id);
      return {...record,...(process.env.OMNIMUSE_CHECK_ROUTE==='vm'?{noise_host:null}:{}),preferred_vm_id:vmId || record.preferred_vm_id,refresh_token:null,sdk_token:null};
    },
    updateCacheMeta() {}
  };
  const fetchImpl=(url,opts={})=>{
    if ((opts.method||'GET')!=='GET') throw Error();
    return fetch(url,{...opts,redirect:'error'});
  };
  const opts={nativeStore,credentialStore,workerId,bindingId,fetchImpl};
  const result={status:'connecting'};
  try {
    const id=await syncBindingFromGadget(opts);
    if (!id.ok) return {status:['gadget-vm-unavailable','gadget-auth-rejected','gadget-credentials-missing','gadget-noise-failed'].includes(id.code)?id.code:'identity-unavailable',
      httpStatus:Number(id.httpStatus)||null};
    vmId=id.vmId;
    Object.assign(result,{status:'connected',name:id.nameSynced,avatar:id.avatarSynced,identityScope:!id.scopeMissing});
  } catch (error) {
    const code=String(error.message).match(/\b(?:ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN)\b/)?.[0] || error.cause?.code||error.code;
    const safeCodes=['ETIMEDOUT','ECONNRESET','ECONNREFUSED','ENOTFOUND','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY'];
    const trace=String(error.stack||'').split('\n').slice(1).map(l=>l.match(/(gadget-(?:identity|noise)\.mjs:\d+)/)?.[1]).filter(Boolean);
    return {status:'connection-failed',httpStatus:Number(error.httpStatus)||null,code:safeCodes.includes(code)?code:'other',trace};
  }
  try {
    const brainStore={saveSync(_id,{files}) {
      result.completeFiles=Object.values(files).filter(f=>f.exists && !f.incomplete).length;
      return {backupCreated:false};
    },summaryFor:()=>null};
    const read=await syncBrainFromGadget({...opts,brainStore});
    result.files=read.okCount||0;
    result.expected=BRAIN_FILES.length;
  } catch {result.files='unavailable';}
  const reader=createMuseGadgetSourceReader({...opts,historyLimit:10});
  try {
    const history=await reader.list({...binding,source:'muse',kind:'history',project:''},AbortSignal.timeout(15000));
    result.history=Array.isArray(history.items);
  } catch {result.history=false;}
  return result;
}

const result=await check().catch(()=>({status:'check-failed'}));
console.log(JSON.stringify(result));
if (result.status!=='connected' || !result.expected || result.completeFiles!==result.expected || !result.history || !result.name || !result.avatar) process.exitCode=1;
