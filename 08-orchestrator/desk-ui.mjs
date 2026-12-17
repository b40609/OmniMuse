// Runs in the operator browser. Only the authenticated ciphertext leaves as a download.
export async function portableFile(secret, data, decrypt=false) {
  if (!crypto.subtle || secret.length<12) throw new Error('請在安全連線使用至少 12 字的備份密語。');
  const enc=new TextEncoder();
  const header=enc.encode('OMD1');
  const bytes=decrypt ? new Uint8Array(data) : null;
  if (decrypt && (bytes.length<48 || bytes.length>8*1024*1024 || header.some((n,i)=>bytes[i]!==n)))
    throw new Error('無效的備份檔。');
  const salt=decrypt ? bytes.slice(4,20) : crypto.getRandomValues(new Uint8Array(16));
  const iv=decrypt ? bytes.slice(20,32) : crypto.getRandomValues(new Uint8Array(12));
  const material=await crypto.subtle.importKey('raw',enc.encode(secret),'PBKDF2',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},
    material,{name:'AES-GCM',length:256},false,[decrypt?'decrypt':'encrypt']);
  const params={name:'AES-GCM',iv,additionalData:header};
  if (decrypt) {
    try { return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(params,key,bytes.slice(32)))); }
    catch { throw new Error('密語不符或檔案已損壞，未還原。'); }
  }
  const payload=await crypto.subtle.encrypt(params,key,enc.encode(JSON.stringify(data)));
  return new Blob([header,salt,iv,payload],{type:'application/octet-stream'});
}

export const deskCss=`
  .desk, .desk-stack, .desk-entry { display:grid; gap:12px; min-width:0; overflow-wrap:anywhere; }
  .desk-entry { border-top:1px solid var(--border); padding-block:14px; }
  .desk-entry p,.desk-entry h3,.desk p { margin:0; white-space:pre-wrap; }
  .desk :is(button, summary), .desk-stack button, .desk-entry button, #desk-link, #desk-updates {
    min-height:44px; white-space:normal; overflow-wrap:anywhere; height:auto;
  }
  .desk summary { cursor:pointer; padding:10px 0; font-weight:650; }
  .desk .picker summary { padding-inline:10px; font-weight:500; }
  .desk input:not([type=checkbox]), .desk textarea, .desk-entry input, .desk-entry textarea {
    min-width:0; width:100%; max-width:100%; box-sizing:border-box; font-size:16px;
  }
  .desk-stack:empty,.desk[hidden],.desk-stack[hidden],#desk-updates[hidden] { display:none; }
  .desk .excerpt { padding:12px; border-radius:8px; background:var(--surface-2); white-space:pre-wrap; }
  .desk .caution { color:var(--warn); }
  .desk small { color:var(--ink-2); }
  .desk details { min-width:0; scroll-margin-top:115px; }
  .desk .actions-row { flex-wrap:wrap; }
  #desk-updates { width:100%; text-align:start; justify-content:start; }
  #desk-quick { margin-top:4px; }
  .desk-entry .field { min-width:0; }
`;

export const deskQuick=`
  <details class="desk" id="desk-quick" hidden>
    <summary>專案、工作偏好與參考</summary>
    <div class="desk-stack">
      <p class="hint">只給指定助理，禁止轉交。預覽後才會附上資料，專案留空不讀取專案內容。</p>
      <label class="field">專案名稱<input id="desk-project" type="text" maxlength="80"></label>
      <details id="once-field"></details>
      <label class="field">只用這一次（選填）<input type="text" id="desk-once" maxlength="200"></label>
      <div class="actions-row"><button type="button" id="preview-work">預覽套用內容</button><button type="button" id="clear-work">清除</button></div>
      <div id="work-preview" class="desk-stack" aria-live="polite"></div>
    </div>
  </details>
`;

export const deskPanel=`
<section id="panel-desk" class="panel" role="tabpanel" hidden>
  <button class="back-link sm" type="button" data-go="workers">‹ 我的 Muse</button>
  <div class="page-head"><h1 class="page-title">工作資料</h1><button type="button" class="sm" id="desk-sync">更新</button></div>
  <div class="desk section sec-body">
    <p class="hint" id="desk-overview"></p>
    <details id="desk-privacy">
      <summary>記憶與隱私</summary>
      <div class="desk-stack">
        <p>一般模式需確認才記住。只讀不新增偏好或參考。專案限定只讀寫指定專案。全新開始停用工作偏好、正式參考與記憶切片。</p>
        <p class="hint">僅控制 OmniMuse。原生記憶未連接，既有任務、已交付副本與先前備份仍會保留。</p>
        <details id="desk-mode"></details><button type="button" id="save-mode">儲存記憶模式</button>
        <div id="desk-forgotten" class="desk-stack"></div>
      </div>
    </details>
    <details id="desk-rules">
      <summary>工作習慣與專案設定</summary>
      <form class="desk-stack" id="rule-form">
        <p class="hint">逐欄優先套用本次、專案、助理、個人、產品預設。每條只授權給選定連線。請在首頁指定助理並預覽。</p>
        <details id="rule-person"></details><details id="rule-scope"></details>
        <label class="field" id="rule-project-label" hidden>適用專案<input type="text" id="rule-project" maxlength="80"></label>
        <details id="rule-field"></details>
        <label class="field">記住的做法<textarea id="rule-value" rows="2" required maxlength="200" placeholder="例如，先列結論，再列查核依據"></textarea></label>
        <label class="field">有效天數<input type="number" id="rule-days" min="1" max="365" value="30" required></label>
        <button type="submit" class="primary">核對並記住</button>
      </form>
      <div class="desk-stack" id="desk-rule-list"></div>
    </details>
    <details id="desk-knowledge">
      <summary>正式參考與影響範圍</summary>
      <p class="hint">請到「成果」採用段落，再將採用內容列為正式參考。原件變更、過期或失去授權時會停止引用。</p>
      <div class="desk-stack" id="desk-ref-list"></div>
    </details>
    <details id="desk-tracks">
      <summary>變更追蹤</summary>
      <p class="hint">開啟工作區或更新時比對最新狀態，僅在工作區提醒，不建單或外發。每項追蹤 30 天。</p>
      <div class="desk-stack" id="desk-track-list"></div>
    </details>
    <details id="desk-plans">
      <summary>長期計畫</summary>
      <form class="desk-stack" id="plan-form">
        <label class="field">專案<input id="plan-project" required maxlength="80" type="text"></label>
        <label class="field">計畫名稱<input id="plan-title" required maxlength="100" type="text"></label>
        <label class="field">里程碑，每行一項，依序完成<textarea rows="3" maxlength="2000" id="plan-steps" required></textarea></label>
        <button type="submit" class="primary">建立計畫</button>
      </form>
      <div class="desk-stack" id="desk-plan-list"></div>
    </details>
    <details id="desk-backup">
      <summary>資料與備份</summary>
      <div class="desk-stack">
        <p>備份本人的交件文字與採用位置、有效偏好與參考、計畫及排程設定。排除連線授權、成員、即時工作、原始委託、討論及附件。排程指示會保留。</p>
        <p class="hint">換機前先鎖定舊端排程，再下載備份。還原限空白工作區。匯入後為只讀，計畫休眠，排程和資料來源需逐一確認。</p>
        <button type="button" id="desk-freeze">換機前鎖定本機排程</button>
        <button type="button" id="desk-unfreeze" hidden>取消換機，保留暫停</button>
        <label class="field">備份密語（至少 12 字，只在此瀏覽器使用）<input type="password" id="vault-secret" autocomplete="new-password" minlength="12"></label>
        <button type="button" class="primary" id="desk-export">下載加密備份</button>
        <label class="field">選取加密備份<input id="vault-file" type="file" accept=".omd"></label>
        <button type="button" id="desk-import">解密並核對</button>
        <button type="button" id="desk-template">下載空白計畫範本</button>
        <p id="vault-status" role="status"></p>
        <details id="restore-person"></details>
        <div class="desk-stack" id="desk-pending"></div>
        <div class="desk-stack" id="desk-archive"></div>
      </div>
    </details>
  </div>
</section>
`;

export const deskScript=portableFile.toString()+String.raw`
  const deskData=()=>state.summary.desk;
  const scopeTitle={once:'本次',project:'專案',assistant:'助理',personal:'個人',reference:'正式參考'};
  const modes={normal:'一般',read:'只讀',fresh:'全新開始',project:'專案限定'};
  const ruleFields=['格式','語言','核對方式','其他'].map(v=>[v,v]);
  const deskDrafts=new Map();
  const deskDay=ms=>new Date(ms).toLocaleDateString('zh-TW');
  const deskPicker=(id,label,options,initial)=>choices($(id),label,options,initial);
  deskPicker('rule-field','欄位',ruleFields,'格式');
  deskPicker('once-field','本次覆寫欄位',ruleFields,'格式');
  deskPicker('rule-scope','適用範圍',[['personal','個人'],['assistant','助理'],['project','專案']],'assistant');
  $('rule-scope').onchange=()=>{
    $('rule-project-label').hidden=choice('rule-scope')!=='project';
    $('rule-project').required=!$('rule-project-label').hidden;
  };
  function deskOpen(part) {
    switchTab('desk');
    const el=$('desk-'+part);
    el.open=true;
    el.scrollIntoView({block:'start'});
  }
  $('desk-sync').onclick=()=>refresh();
  $('desk-updates').onclick=()=>deskOpen('tracks');
  $('desk-link').onclick=()=>switchTab('desk');
  $('plans-link').onclick=()=>deskOpen('plans');
  $('knowledge-link').onclick=()=>deskOpen('knowledge');
  function deskPerson(id) {
    const b=state.summary.nativeBindings.find(x=>x.bindingId===choice(id));
    if (!b) throw new Error('請選擇已連線的自有助理。');
    return {workerId:b.workerId,bindingId:b.bindingId};
  }
  async function deskChange(actionName,payload={},endpoint='/desk') {
    try {
      await api(endpoint,'POST',{revision:deskData().revision,action:actionName,...payload});
      await refresh();
      showToast('工作資料已更新');
      return true;
    } catch(e) { pushAlert(e.message); return false; }
  }
  const trackButton=payload=>action('追蹤變化 30 天',()=>deskChange('track',{...payload,days:30}));
  $('save-mode').onclick=()=>deskChange('mode',{mode:choice('desk-mode')});
  $('rule-form').onsubmit=async e=>{
    e.preventDefault();
    try {
      const who=deskPerson('rule-person');
      const scope=choice('rule-scope'),field=choice('rule-field');
      const project=scope==='project'?$('rule-project').value.trim():'';
      const value=$('rule-value').value.trim(),days=Number($('rule-days').value);
      if (!confirm([displayName(who.workerId),scopeTitle[scope]+' '+project,field+' · '+value,
          days+' 天，取代同一範圍的舊設定。確認記住？'].join('\n'))) return;
      if (await deskChange('rule',{...who,scope,field,project,value,days,confirm:true})) $('rule-value').value='';
    } catch(err) { pushAlert(err.message); }
  };
  $('plan-form').onsubmit=async e=>{
    e.preventDefault();
    if (await deskChange('plan',{project:$('plan-project').value,title:$('plan-title').value,steps:$('plan-steps').value}))
      $('plan-form').reset();
  };

  let workReceipt=null;
  function clearWork() {
    workReceipt=null;
    $('work-preview').replaceChildren();
  }
  function resetWork() {
    clearWork();
    $('desk-project').value=$('desk-once').value='';
    $('desk-quick').open=false;
    $('once-field').resetChoice();
  }
  $('clear-work').onclick=resetWork;
  $('desk-quick').oninput=clearWork;
  $('once-field').onchange=clearWork;
  $('preview-work').onclick=async()=>{
    const workerId=state.mode.slice(3), bindingId=state.goalBinding;
    const args={workerId,bindingId,project:$('desk-project').value.trim(),once:$('desk-once').value.trim(),field:choice('once-field')};
    try {
      const res=await api('/desk','POST',{action:'preview',...args});
      if (bindingId!==state.goalBinding || args.project!==$('desk-project').value.trim() ||
          args.once!==$('desk-once').value.trim() || args.field!==choice('once-field')) return;
      workReceipt={...args,revision:res.revision,sources:res.sources};
      $('work-preview').replaceChildren(line('strong','只交給 '+displayName(workerId)+' · '+(args.project||'不指定專案')),
        ...res.preview.map(r=>line('p',scopeTitle[r.scope]+' · '+r.field+'\n'+r.value,'excerpt')),
        line('p',res.preview.length?'送出時會附上以上資料。':'沒有符合範圍的資料。','hint'));
    } catch(err) { clearWork();pushAlert(err.message); }
  };
  function registerReference(form,task,a,v) {
    const box=document.createElement('details');
    bindDisclosure(box,'register:'+v.id);
    const draft=deskDrafts.get(v.id)||{project:task.project||'',days:30};
    const project=document.createElement('input'),days=document.createElement('input');
    project.type='text';project.maxLength=80;project.value=draft.project;project.readOnly=!!task.project;
    days.type='number';days.min=1;days.max=365;days.value=draft.days;
    box.className='desk';
    const p=line('label','適用專案','field'),d=line('label','有效天數','field');
    p.append(project);d.append(days);
    box.oninput=()=>deskDrafts.set(v.id,{project:project.value,days:days.value});
    box.append(line('summary','列為正式參考'),p,d,action('確認採用範圍並加入',async()=>{
      const value=v.adopted.map(i=>parts(a)[i]).join('\n');
      if (!confirm('僅限 '+displayName(a.worker)+' · '+project.value+' · '+days.value+' 天\n'+value)) return;
      if (await deskChange('reference',{workerId:a.worker,bindingId:a.bindingId,version:v.id,
        adoptionKey:v.adoptionKey,project:project.value,days:Number(days.value),confirm:true})) deskOpen('knowledge');
    }));
    form.append(box);
  }
  function deskEntry(id,title,sub) {
    const box=line('article','','desk-entry');
    box.append(line('strong',title),line('small',sub));
    $(id).append(box);
    return box;
  }
  function renderRecord(r) {
    const rule=!!r.scope;
    const box=deskEntry(rule?'desk-rule-list':'desk-ref-list',rule?scopeTitle[r.scope]+' · '+r.field:r.title,
      (r.project||'所有專案')+' · '+displayName(r.workerId)+' · '+deskDay(r.expires)+' 到期');
    if (r.issue) box.append(line('p',r.issue,'caution'));
    if (r.value) box.append(line('p',r.value,'excerpt'));
    if (r.taskId) box.append(action('查看原任務',()=>openTask(r.taskId)));
    if (r.tasks.length || r.plans.length) box.append(line('p','影響 '+r.tasks.length+' 件工作、'+r.plans.length+' 個計畫 '+r.plans.join('、')));
    for (const t of r.tasks) box.append(action('引用 · '+t.title,()=>openTask(t.id)));
    const row=line('div','','actions-row');
    const change=(act,extra={})=>deskChange(act,{id:r.id,...extra});
    if (!r.disabled) row.append(action(r.paused?'恢復':'暫停',()=>change(r.paused?'resume':'pause')));
    if (rule) {
      if (!r.disabled) row.append(action('不再套用',()=>change('disable')));
      row.append(action('恢復預設',()=>{
        if (confirm('恢復後改用「'+r.inherited+'」。確認移除本層設定？')) change('reset',{inherited:r.inherited});
      }));
    } else row.append(trackButton({ref:r.id}));
    row.append(action('忘記此來源',()=>{
      if (confirm('移除這筆本機設定或參考，停止後續引用。原交件、已送出的內容、原生記憶和先前備份仍會保留。')) change('forget',{confirm:true});
    }));
    box.append(row);
  }
  function renderPlan(p) {
    const i=p.steps.findIndex(s=>!s.done);
    const box=deskEntry('desk-plan-list',p.title,p.project+' · '+(p.sleeping?'休眠中':i<0?'已完成':'下一步 '+(i+1)+' / '+p.steps.length));
    p.steps.forEach((s,j)=>{
      const ref=deskData().references.find(r=>r.id===s.ref);
      box.append(line('p',(s.done?'✓ ':j===i?'→ ':'等待 ')+s.title+(s.decision?'\n'+s.decision:'')+
        (ref?' · '+ref.title:'')+(s.issue?' · '+s.issue:''),s.issue?'caution':''));
    });
    for (const n of p.notes) box.append(line('p',deskDay(n.at)+' · '+n.value));
    box.append(action(p.sleeping?'喚醒計畫':'休眠',()=>deskChange('sleep',{id:p.id})));
    if (p.sleeping || i<0) return;
    const note=document.createElement('textarea');
    note.placeholder='記下決定與接續位置';note.rows=2;note.maxLength=400;
    note.setAttribute('aria-label',note.placeholder);
    note.value=deskDrafts.get(p.id)||'';
    note.oninput=()=>deskDrafts.set(p.id,note.value);
    const refs=deskData().references.filter(r=>!r.issue && r.project===p.project);
    const pick=choices(document.createElement('details'),'完成依據',[['','不附參考'],...refs.map(r=>[r.id,r.title])]);
    const save=async act=>{
      if (await deskChange(act,{id:p.id,index:i,value:note.value,ref:pick.dataset.value})) {
        deskDrafts.delete(p.id);
        if (act==='decision') await refresh();
      }
    };
    box.append(note,pick,action('只記錄決定',()=>save('decision')),action('完成這個里程碑',()=>save('step')));
  }

  function renderDesk() {
    const d=deskData();
    if (workReceipt && workReceipt.revision!==d.revision) {
      $('work-preview').replaceChildren(line('p','資料已變更，請重新預覽或清除。','caution'));
    }
    $('desk-unfreeze').hidden=!state.routines?.some(r=>r.transferLocked);
    const count=d.tracks.filter(t=>t.changed).length;
    $('desk-updates').hidden=!count;
    $('desk-updates').textContent='追蹤有 '+count+' 項變化 · 查看';
    $('desk-overview').textContent=modes[d.mode]+'模式　'+d.rules.length+' 項偏好 · '+d.references.length+' 份參考 · '+d.plans.length+' 個計畫';
    deskPicker('desk-mode','記憶模式',Object.entries(modes),d.mode);
    const people=state.summary.nativeBindings.filter(b=>ready(b) && b.ownerMemberId==='owner')
      .map(b=>[b.bindingId,displayName(b.workerId)+' · '+b.workerId]);
    for (const id of ['rule-person','restore-person']) {
      const old=choice(id);
      deskPicker(id,'指定助理',[['','請選擇'],...people],people.some(([k])=>k===old)?old:'');
    }
    $('restore-person').hidden=!d.pending.length;
    for (const key of ['rule-list','ref-list','track-list','plan-list','pending','archive','forgotten']) $('desk-'+key).replaceChildren();
    for (const r of [...d.rules,...d.references]) renderRecord(r);
    for (const w of d.tracks) {
      const box=deskEntry('desk-track-list',w.title,(w.expired?'已到期':w.paused?'已暫停':w.changed?'有變化':'追蹤中')+' · '+deskDay(w.until));
      box.append(line('p',w.ref?w.status:statusLabel(w.status)));
      if (w.taskId) box.append(action('查看工作',()=>openTask(w.taskId)));
      if (w.changed) box.append(action('標為已看',()=>deskChange('ack',{id:w.id,key:w.key})));
      if (!w.expired) box.append(action(w.paused?'恢復追蹤':'暫停追蹤',()=>deskChange('toggleTrack',{id:w.id})));
      box.append(action('停止追蹤',()=>deskChange('stopTrack',{id:w.id})));
    }
    for (const p of d.plans) renderPlan(p);
    for (const f of d.forgotten) deskEntry('desk-forgotten',[f.kind,f.field,f.taskId].filter(Boolean).join(' · ')+' · '+f.id.slice(-8)+' · '+deskDay(f.at),
      '本機已移除，停止後續引用。'+(f.taskCount==null?'':('影響 '+f.taskCount+' 件工作、'+f.planCount+' 個計畫。'))+
      '歷史任務仍保留，原生記憶與舊備份未變更。');
    for (const r of d.pending) {
      const routine=r.kind==='routine';
      const box=deskEntry('desk-pending',r.name||r.title||r.field,(r.project||'個人')+' · 待重新授權');
      box.append(line('p',r.prompt||r.value,'excerpt'));
      if (routine) box.append(line('p',JSON.stringify(r.schedule)+(r.stopped?'':' · 舊端未鎖定，不能啟用。')));
      else box.append(line('p',deskDay(r.expires)+' 到期'));
      if (!routine || r.stopped) box.append(action(routine?'確認唯一執行端並建立暫停排程':'確認新連線並套用',()=>{
        try {
          const who=deskPerson('restore-person');
          if (!confirm('確認由 '+displayName(who.workerId)+' 接手？'+(routine?'已核對舊端停止、沒有待處理的舊工作，僅此裝置執行。啟用後從下一時段開始。':'請核對內容、期限與授權。'))) return;
          deskChange('accept',{id:r.id,...who,sole:routine,confirm:true},'/transfer');
        } catch(err) { pushAlert(err.message); }
      }));
      box.append(action('略過此項',()=>{
        if (confirm('從本機待確認清單移除？原備份不變。')) deskChange('discard',{id:r.id,confirm:true},'/transfer');
      }));
    }
    for (const a of d.archive) {
      const card=document.createElement('details');
      card.append(line('summary','備份交件 · '+a.title),line('p',a.value,'excerpt'),
        line('small',a.project+' · '+a.date+' · 已採用段落 '+(a.adopted.map(i=>i+1).join('、')||'無')));
      $('desk-archive').append(card);
    }
  }

  function downloadDesk(blob,name) {
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);a.download=name;
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  }
  $('desk-template').onclick=()=>downloadDesk(new Blob([JSON.stringify({project:'',title:'',steps:['','','']},null,2)],
    {type:'application/json'}),'OmniMuse-plan.json');
  $('desk-unfreeze').onclick=()=>{
    if (confirm('確認其他裝置都沒有啟用移轉排程，僅由本機執行？解除鎖定後，排程仍須逐項啟用。'))
      deskChange('cancelFreeze',{confirm:true,sole:true},'/transfer');
  };
  $('desk-freeze').onclick=()=>{
    if (confirm('鎖定本機所有本人排程，連手動補做也會停用。舊端不會自動解鎖，進行中的任務仍須核對。確定準備換機？'))
      deskChange('freeze',{confirm:true},'/transfer');
  };
  for (const id of ['desk-export','desk-import']) $(id).onclick=async()=>{
    const secret=$('vault-secret').value;
    $('vault-secret').value='';
    const msg=$('vault-status');
    msg.textContent='處理中…';
    const revision=deskData().revision;
    $(id).disabled=true;
    try {
      if (id==='desk-export') {
        const data=await api('/transfer','POST',{action:'export',revision});
        const file=await portableFile(secret,data);
        downloadDesk(file,'OmniMuse-'+new Date().toISOString().slice(0,10)+'.omd');
        msg.textContent='已產生加密檔，請妥善保管密語。';
      } else {
        const file=$('vault-file').files[0];
        if (!file || file.size>8*1024*1024) throw new Error('請選擇 8 MiB 以內的加密檔。');
        const data=await portableFile(secret,await file.arrayBuffer(),true);
        if (!confirm('還原 '+data.archive.length+' 份交件、'+data.plans.length+' 個休眠計畫與 '+data.pending.length+' 筆待核對資料？不啟動任何任務。')) {
          msg.textContent='未還原。';return;
        }
        await api('/transfer','POST',{action:'restore',confirm:true,revision,data});
        await refresh();
        msg.textContent='已還原為只讀。請重新連接助理並逐一核對。';
      }
    } catch(err) { msg.textContent=err.message; }
    finally { $(id).disabled=false; }
  };
`;
