// The host explicitly maps one trusted Muse binding to its paired SDK service.
// No owner text, source data, or access material is sent on this channel.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {fetchMuseVms,refreshMuseDeviceToken,ownerVmMatches,buildNoiseUrl,DEFAULT_MUSE_API_BASE} from './gadget-identity.mjs';
import {openBinaryWebSocket,openGadgetNoiseSession,ServiceType} from './gadget-noise.mjs';
import {openHistorySocket} from './source-readers.mjs';

// A gateway that refuses the upgrade has not seen the message, so trying again
// cannot deliver it twice. The budget ends before the 12 s interactive send
// limit, which leaves the queue its own share of the 60 s ceiling.
const CONNECT_BUDGET_MS=9000;
const CONNECT_DELAYS_MS=[1000,2000,4000];
// One wake mail covers this long. Earlier mails were followed by a claim within
// 35 to 49 s. The limit leaves margin for a slow start, ends before the 15 min
// mail cooldown and leaves T3 most of its 30 min wait for the work itself.
export const WAKE_WAIT_MS=5*60_000;
const SUSPENDED_SUMMARY='Muse 正在休眠，請先打開 Muse App 再重派。';

// The daemon acknowledges with a 2xx naming the stored user message, at the top
// level or under result (muse-gadget-sdk mgch_core.c on_ack). It has no ok field.
function acknowledged({status,body}) {
  if (!(status>=200 && status<300)) return false;
  let reply;
  try { reply=JSON.parse(body.toString()); } catch { return false; }
  if (!reply || typeof reply!=='object' || reply.ok===false || reply.error) return false;
  const result=reply.result && typeof reply.result==='object' ? reply.result : reply;
  return reply.ok===true || (typeof result.message_id==='string' && result.message_id!=='');
}

// Refresh tokens rotate, so parallel chats share one renewal per worker and a
// renewed pair is stored even when the attempt that asked for it has expired.
// It is dropped only when the device was paired again or renewed elsewhere.
const renewals=new WeakMap();
const sameDevice=(a,b)=>a?.device_id===b.device_id && a.preferred_vm_id===b.preferred_vm_id;
function renewToken(store,workerId,device,{refresh,apiBase,onRefresh}) {
  if (!renewals.has(store)) renewals.set(store,new Map());
  const running=renewals.get(store);
  if (!running.has(workerId)) running.set(workerId,(async()=>{
    let outcome;
    try {
      const renewed=await refresh({refreshToken:device.refresh_token,deviceId:device.device_id,apiBase,
        sdkToken:device.sdk_token,timeoutMs:8000});
      const current=store.getWorker(workerId);
      if (!renewed.ok) outcome=[400,401,403].includes(renewed.status) ? 'rejected' : 'unreachable';
      else if (!sameDevice(current,device) || current.refresh_token!==device.refresh_token) outcome='superseded';
      else {
        store.updateCacheMeta(workerId,{access_token:renewed.access_token,refresh_token:renewed.refresh_token});
        outcome='renewed';
      }
    } catch { outcome='unreachable'; }
    try { onRefresh?.({worker:workerId,outcome}); } catch { /* Diagnostics must not change delivery. */ }
    return outcome;
  })().finally(()=>running.delete(workerId)));
  return running.get(workerId);
}

// Windows pairing uses the node id defined by DeviceIdentity in win-gadget-pair.py.
// Recheck ownership and the exact live attempt after each asynchronous boundary.
export function pairedSender(store,{lookup=fetchMuseVms,refresh=refreshMuseDeviceToken,connect=openBinaryWebSocket,open=openGadgetNoiseSession,onRefresh,
  onRefused,retryDelays=CONNECT_DELAYS_MS}={}) {
  return async ({sessionId,message,binding,valid})=>{
    const device=store.getWorker(binding.workerId);
    const id=device?.device_id;
    const nodeId=typeof id!=='string' ? null : /^gadget-[a-f0-9]{6}$/i.test(id) ? id :
      /^hatch-link:(?:[a-f0-9]{2}:){5}[a-f0-9]{2}$/i.test(id) ? 'gadget-'+id.replaceAll(':','').slice(-6) : null;
    if (!nodeId ||
        !ownerVmMatches(binding,device.preferred_vm_id) || !valid()) throw Error('unverified-device');
    const apiBase=device.api_url_v2||DEFAULT_MUSE_API_BASE;
    const find=accessToken=>lookup({accessToken,apiBase,wantVmId:device.preferred_vm_id,timeoutMs:8000});
    let found=await find(device.access_token);
    // Without a renewal, an expired device token silently sends every later side
    // chat to the queue. Try once, like the identity and brain syncs.
    if (!found.ok && found.authFailed) {
      const unchanged=()=>{
        const current=store.getWorker(binding.workerId);
        if (!sameDevice(current,device) || !valid()) throw Error('binding-changed');
        return current;
      };
      let latest=unchanged(),outcome;
      if (latest.access_token===device.access_token && latest.refresh_token) {
        outcome=await renewToken(store,binding.workerId,latest,{refresh,apiBase,onRefresh});
        latest=unchanged();
      }
      if (latest.access_token!==device.access_token) found=await find(latest.access_token);
      else if (outcome==='unreachable') throw Error('lookup-unavailable');
    }
    if (!found.ok) throw Error(found.authFailed ? 'auth-rejected' : 'lookup-unavailable');
    const {vm}=found;
    if (!ownerVmMatches(binding,vm.vmId) || !valid()) throw Error('binding-changed');
    const ws=await openHistorySocket(async remaining=>{
      try {
        return await connect(buildNoiseUrl(vm,device.noise_host,false),
          {Authorization:'Bearer '+vm.vmAuthToken},{timeoutMs:Math.min(8000,remaining)});
      } catch (error) {
        try { onRefused?.({worker:binding.workerId,httpStatus:error?.httpStatus ?? null,suspended:vm.suspended===true}); }
        catch { /* Diagnostics must not change delivery. */ }
        // Reconnecting has not been seen to wake a suspended host. Dropping httpStatus ends the retries,
        // so the check that normally precedes the next attempt has to happen here.
        if (vm.suspended===true && error?.httpStatus===502)
          throw Error(valid() ? 'muse-suspended' : 'attempt-changed',{cause:error});
        throw error;
      }
    },()=>{ if (!valid()) throw Error('attempt-changed'); return true; },undefined,CONNECT_BUDGET_MS,retryDelays);
    try {
      const link=await open(ws,{timeoutMs:8000});
      if (!valid()) throw Error('attempt-changed');
      const response=await link.request({method:'POST',path:'/chat/stream',service:ServiceType.SERVICE_DAEMON,
        headers:[{key:'Content-Type',value:'application/json'},{key:'x-request-id',value:randomUUID()},{key:'x-app-id',value:'musegadget'}],
        body:Buffer.from(JSON.stringify({message,session_id:sessionId,output_modality:'text',device_id:nodeId})),
        timeoutMs:10000,maxBytes:1048576});
      if (!acknowledged(response)) throw Object.assign(Error('unconfirmed'),{httpStatus:response.status});
    } finally { ws.close(); }
  };
}

export function sdkSender(path, run=promisify(execFile)) {
  return async ({sessionId,message})=>{
    if (!isAbsolute(path)) throw Error('invalid-sdk-path');
    await run(path,['send-user-msg','--session-id',sessionId,message],
      {shell:false,windowsHide:true,timeout:30000,maxBuffer:65536});
  };
}

export function sideChatOptions(env=process.env) {
  const {OMNIMUSE_SIDE_CHAT_BINDING:pin, OMNIMUSE_GADGET_CLI:cli}=env;
  if (!pin && !cli) return {};
  if (!/^[0-9a-f-]{36}$/i.test(pin || '') || (cli && !isAbsolute(cli))) throw Error('invalid-side-chat-config');
  return {sideChatBinding:pin,sideChatSender:cli ? sdkSender(cli) : null};
}

// Only the private echo fixture has an extended observation window. Never
// infer permission from a substring, a caller-supplied timeout or a retry.
function isReceiptProbe(task,a) {
  return a.sequence===1 && a.worker==='omi' && task.kind==='background' &&
    task.sourceTrust==='owner' && !task.contextSlice && !task.team && !task.project &&
    !task.roomId && !task.sourcePin && !task.parentTaskId && !task.routineId &&
    task.title==='T3 ACP: 私人純回填驗收' &&
    /^\[T3 Code ACP\] 私人純回填驗收。僅在本件以 task\.complete 回覆「春山[0-9]{4}」。禁止其他操作。(?![\s\S])/u.test(task.prompt);
}

// A chat that received the message but claims after the fallback proves delivery
// with its own key. Valid only while nobody else has claimed the same attempt.
export function isLateSideClaim(task,attempt,body) {
  return Boolean(attempt?.lateSessionId && !attempt.sessionId && body.sessionId===attempt.lateSessionId &&
    task.currentAttemptId===attempt.attemptId && attempt.status==='queued' && !attempt.externalRef &&
    attempt.stopState==='none');
}

export function createSideChats({ledger,store,bindingId,send,wake,ring}) {
  // Unclaimed work may be moved, mailed for or ended only while the owner's own, unpaused
  // binding still holds it. Pause, revocation, a new pairing and a stop all win.
  function unclaimed(state,taskId,attemptId) {
    const task=state.tasks.find(t=>t.taskId===taskId);
    const a=task?.attempts.find(v=>v.attemptId===attemptId);
    if (store.queueHolds?.has(attemptId) || !a || a.externalRef ||
        task.currentAttemptId!==attemptId || task.status!=='queued' || a.status!=='queued' ||
        a.stopState!=='none' || state.paused.active || task.grantId || a.grantId ||
        task.ownerMemberId!=='owner' || task.executorMemberId!=='owner') return null;
    const b=store.getActiveBindingForWorker(a.worker);
    return enabled(b) && b.bindingId===a.bindingId && b.generation===a.generation ? a : null;
  }
  // Move the same unclaimed attempt, never submit another job. Clearing sessionId
  // lets the general poll offer the work. A slow side chat that may already hold
  // the message keeps its key in lateSessionId, so whichever route claims first wins.
  function fallback(taskId,attemptId,reason) {
    const state=ledger.load(),a=unclaimed(state,taskId,attemptId);
    if (!a?.interactive || !a.sessionId || !a.claimDeadline) return false;
    if (['unverified-device','binding-changed','attempt-changed'].includes(reason)) {
      ledger.recordAttemptUpdate(taskId,attemptId,{status:'failed',error:reason,
        summary:'未能核對原接收者或工作狀態，已停止傳送，未改派。'});
      return false;
    }
    if (['claim-timeout','send-timeout'].includes(reason)) a.lateSessionId=a.sessionId;
    delete a.sessionId;
    delete a.claimDeadline;
    a.fallbackReason=reason;
    ledger.save(state);
    ledger.appendEvent('interactive-queue-fallback',{taskId,attemptId,reason});
    return true;
  }
  // The upgrade was refused, so the message never left and its session key is void.
  // Queue the same attempt until the wake deadline. The deadline is stored before
  // any mail is sent, so a restart cannot leave the work waiting without a limit.
  function waitForWake(taskId,attemptId,sessionId) {
    const state=ledger.load(),a=unclaimed(state,taskId,attemptId);
    if (!a?.sessionId || a.sessionId!==sessionId) return false;
    const since=Date.now();
    delete a.sessionId;
    delete a.claimDeadline;
    a.fallbackReason='muse-suspended';
    a.wake={state:'mailing',since,deadline:since+WAKE_WAIT_MS};
    ledger.save(state);
    ledger.appendEvent('muse-wake-wait',{taskId,attemptId,worker:a.worker});
    return true;
  }
  // Without a mail that can still wake the host there is nothing to wait for, so the work
  // ends: a later poll must not run what the owner has already sent elsewhere. Pause and
  // the other fences stop the mail, but its outcome is stored either way. Otherwise work
  // whose mail failed would run on resuming, or later be reported as mailed.
  async function ringForWake(taskId,attemptId,worker) {
    const mailing=state=>{
      const task=state.tasks.find(t=>t.taskId===taskId);
      const a=task?.attempts.find(v=>v.attemptId===attemptId);
      return task?.currentAttemptId===attemptId && a?.status==='queued' && !a.externalRef &&
        a.wake?.state==='mailing' ? a : null;
    };
    let result;
    try {
      result=await ring?.(worker,taskId,()=>{
        const state=ledger.load();
        return Boolean(mailing(state) && unclaimed(state,taskId,attemptId));
      });
    } catch { /* The mail transport must not decide delivery. */ }
    const mailedAt=result?.sent || result?.reason==='cooldown-active' ? result.sentAt : null;
    // Claimed or ended while the mail was on its way: leave the record alone.
    const state=ledger.load(),a=mailing(state);
    if (!a) return;
    if (mailedAt && mailedAt+WAKE_WAIT_MS>Date.now()) {
      a.wake={...a.wake,state:'mailed',mailedAt,deadline:mailedAt+WAKE_WAIT_MS};
      ledger.save(state);
      return;
    }
    a.wake={...a.wake,state:'unsent'};
    ledger.save(state);
    ledger.appendEvent('muse-wake-unavailable',{taskId,attemptId,reason:result?.reason ?? 'doorbell-failed'});
    expire(Date.now());
  }
  function expire(now) {
    const state=ledger.load();
    if (state.paused.active) return;
    for (const task of state.tasks) {
      if (!['queued','in_progress'].includes(task.status)) continue;
      const a=task.attempts.find(v=>v.attemptId===task.currentAttemptId);
      if (a?.wake && a.status==='queued') {
        const {state:mail,since,deadline}=a.wake;
        if ((mail!=='unsent' && deadline>now) || a.stopState!=='none' || store.queueHolds?.has(a.attemptId)) continue;
        // A binding that no longer holds this attempt cannot claim it either. A paused
        // intake cannot claim it yet, and this runs again before it can.
        const b=store.getActiveBindingForWorker(a.worker);
        if (!b || b.bindingId!==a.bindingId || b.generation!==a.generation || b.status!=='ready' || b.intakePaused) continue;
        if (mail==='unsent') {
          ledger.recordAttemptUpdate(task.taskId,a.attemptId,{status:'failed',error:'muse-suspended',summary:SUSPENDED_SUMMARY},now);
          continue;
        }
        // A signal since the wait began means the host did wake and only the claim is missing.
        // Still mailing here means the process ended first, so nobody knows whether it went out.
        const awake=Date.parse(b.lastSignalAt)>since;
        const reason=awake?'unclaimed-timeout':mail==='mailed'?'muse-wake-timeout':'muse-wake-unconfirmed';
        ledger.recordAttemptUpdate(task.taskId,a.attemptId,{status:'timed_out',error:reason,
          summary:awake?'接單逾時，未執行。':SUSPENDED_SUMMARY,progressShareable:false},now);
        ledger.appendEvent('native-dead-letter',{taskId:task.taskId,attemptId:a.attemptId,
          reason,worker:a.worker,generation:a.generation},now);
        continue;
      }
      if (!a?.interactive || a.status!==task.status || store.queueHolds?.has(a.attemptId) ||
          a.stopState!=='none' || task.grantId || a.grantId || task.ownerMemberId!=='owner' ||
          task.executorMemberId!=='owner' || task.pendingQuestion) continue;
      const active=a.status==='in_progress';
      const ref=a.externalRef;
      if (active ? (!ref || ref.bindingId!==a.bindingId || ref.generation!==a.generation) : !!ref) continue;
      const b=store.getActiveBindingForWorker(a.worker);
      if (!b || b.bindingId!==a.bindingId || b.generation!==a.generation || b.status!=='ready') continue;
      // Preserve the existing ACP 30-minute idle ceiling after claim. A timeout
      // fences late writes; it never asserts the remote worker stopped.
      const age=now-Date.parse(active ? a.updatedAt : a.createdAt);
      const deadlineMs=active ? 1_800_000 : isReceiptProbe(task,a) ? 180_000 : 60_000;
      if (age >= deadlineMs) {
        const reason=active?'execution-idle-timeout':'unclaimed-timeout';
        ledger.recordAttemptUpdate(task.taskId,a.attemptId,{status:'timed_out',error:reason,
          summary:active?'工作逾時，原生執行結果未知，請核對後再處理。':'接單逾時，未執行。',
          uncertainExternalAction:active,progressShareable:false},now);
        ledger.appendEvent('native-dead-letter',{taskId:task.taskId,attemptId:a.attemptId,
          reason,worker:a.worker,generation:a.generation},now);
      } else if (!active && a.claimDeadline && a.claimDeadline<=now) {
        fallback(task.taskId,a.attemptId,'claim-timeout');
      }
    }
  }
  function enabled(b) {
    const pin=typeof bindingId==='function' ? bindingId() : bindingId;
    return Boolean(b && send && (pin ? b.bindingId===pin : b.sideChatOptIn===true) && b.isPrimary && b.ownerMemberId==='owner' &&
      b.status==='ready' && b.backgroundReplyVerified && !b.profileDisabled && !b.intakePaused);
  }
  async function notify(taskId,attemptId,event='claim') {
    const state=ledger.load(), task=state.tasks.find(t=>t.taskId===taskId);
    const a=task?.attempts.find(t=>t.attemptId===attemptId);
    if (store.queueHolds?.has(attemptId)) return {sent:false,reason:'attempt-on-hold'};
    if (!a?.sessionId) return null;
    const b=store.getActiveBindingForWorker(a.worker);
    if (!enabled(b) || state.paused.active || b.bindingId!==a.bindingId || b.generation!==a.generation ||
        task.ownerMemberId!=='owner' || task.executorMemberId!=='owner' || task.grantId || task.roomId ||
        a.attemptId!==task.currentAttemptId || a.stopState!=='none' ||
        a.status!==(event==='claim'?'queued':'in_progress')) return {sent:false,reason:'side-chat-inactive'};
    const command=event==='claim'?'task.claim':'task.resume';
    const request={command,taskId,attemptId,sessionId:a.sessionId};
    const message='OmniMuse 獨立工作對話。只處理此項，不輪詢其他工作。使用已安裝的 OmniMuse 技能與綁定 '+b.bindingId+
      '，以固定 commandKey '+command+':'+attemptId+' 呼叫 '+JSON.stringify(request)+
      '。收到成功回執後才執行。後續指令都必須帶上同一組 taskId、attemptId、sessionId。用 task.complete 交件。不得擴權或自行外發。'+
      '若接單後安全檢查未通過，立即停止，不重試。僅在允許回報時，用 task.complete 回報 disposition="blocked"、error="safety-review"、summary="安全檢查未通過，工作已停止"。不得複述被攔內容。';
    try {
      const valid=()=>{
        const snapshot=ledger.load();
        const fresh=snapshot.tasks.find(t=>t.taskId===taskId);
        const current=fresh?.attempts.find(t=>t.attemptId===fresh.currentAttemptId);
        const live=store.getActiveBindingForWorker(a.worker);
        return enabled(live) && live.identityKey===b.identityKey && live.generation===a.generation &&
          !snapshot.paused.active && current?.attemptId===attemptId && current.sessionId===a.sessionId &&
          current.status===a.status && current.stopState==='none';
      };
      const sending=send({sessionId:a.sessionId,message,binding:b,valid});
      if (a.interactive && event==='claim') {
        let timer;
        try {
          await Promise.race([sending,new Promise((_,reject)=>{
            timer=setTimeout(()=>reject(Error('send-timeout')),12000);
          })]);
        } finally { clearTimeout(timer); }
      } else await sending;
    } catch (error) {
      const reason=['unverified-device','binding-changed','attempt-changed','auth-rejected','lookup-unavailable','unconfirmed','send-timeout','muse-suspended'].includes(error?.message)
        ? error.message : 'transport-error';
      ledger.appendEvent('side-chat-unconfirmed',{taskId,attemptId,event,reason,
        ...(Number.isInteger(error?.httpStatus) ? {httpStatus:error.httpStatus} : {})});
      if (event==='claim' && reason==='muse-suspended') {
        if (!waitForWake(taskId,attemptId,a.sessionId)) return {sent:false,reason:'side-chat-inactive'};
        // SMTP can outlast the 16 s that T3 waits for this response. A refusal is
        // known at once and still reaches it, a slow mail finishes in the background.
        const ringing=ringForWake(taskId,attemptId,a.worker).catch(()=>{});
        await Promise.race([ringing,sleep(1000,undefined,{ref:false})]);
        return {sent:false,reason};
      }
      // A daemon response without an acknowledgement can still have delivered
      // the message. Keep the session claimable until its existing deadline.
      const queued=event==='claim' && a.interactive && reason!=='unconfirmed' && fallback(taskId,attemptId,reason);
      // The original session is fenced. This is a poll hint only, never a
      // second assignment. Do not wait on the native transport in the POST.
      if (queued && wake && reason==='transport-error' && b.sideChatOptIn) {
        const valid=()=>{
          const snapshot=ledger.load(), live=store.getActiveBindingForWorker(a.worker);
          const row=snapshot.tasks.find(t=>t.taskId===taskId);
          const cur=row?.attempts.find(v=>v.attemptId===attemptId);
          return enabled(live) && live.sideChatOptIn && live.bindingId===b.bindingId &&
            live.identityKey===b.identityKey && live.generation===a.generation &&
            !snapshot.paused.active && !store.queueHolds?.has(attemptId) &&
            row?.currentAttemptId===attemptId && row.status==='queued' && row.ownerMemberId==='owner' &&
            row.executorMemberId==='owner' && !row.grantId && !row.roomId && !row.team &&
            cur?.status==='queued' && cur.stopState==='none' && !cur.sessionId && !cur.externalRef &&
            cur.bindingId===b.bindingId && cur.generation===b.generation && cur.fallbackReason===reason;
        };
        const message='OMNIMUSE_WAKE：使用已安裝的 OmniMuse 技能，以綁定 '+b.bindingId+
          ' 做一次認證 poll。只在沒有停止要求且 queuedTasks[0] 完全符合 '+JSON.stringify({taskId,attemptId})+
          ' 時依 poll 的 claimRequest 接單。收到成功回執才依授權處理並用 task.complete 交件。否則停止，不重試。此提醒不授予任何權限。';
        void Promise.resolve().then(async()=>{
          if (!valid()) return;
          ledger.appendEvent('native-queue-poll-hint',{taskId,attemptId});
          await wake({sessionId:randomUUID(),message,binding:b,valid});
        }).catch(()=>{try { ledger.appendEvent('native-poll-hint-unconfirmed',{taskId,attemptId}); } catch {}});
      }
      return {sent:false,reason:'side-chat-unconfirmed',...(queued?{fallback:'queue'}:{})};
    }
    ledger.appendEvent('side-chat-notified',{taskId,attemptId,event});
    return {sent:true,channel:'side-chat'};
  }
  return {enabled,notify,expire};
}
