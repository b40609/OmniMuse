export const roomPanel = `
  <section class="section sec-body" id="discussions">
    <div class="row-top">
      <h2 class="sec-title">專案討論與審稿</h2>
      <button type="button" class="sm" id="new-room">發起討論</button>
    </div>
    <form id="room-form" hidden>
      <label class="field">專案名稱<input type="text" name="project" required maxlength="80"></label>
      <button type="button" id="room-reuse" hidden>沿用上次主持、發言人和執行上限</button>
      <label class="field">給參與者的議題<textarea name="topic" required rows="2" maxlength="600" placeholder="想請大家各自核對什麼？"></textarea></label>
      <fieldset><legend>專案主持 · 負責最後整合</legend><div id="chair-options"></div></fieldset>
      <fieldset><legend>邀請自有 Muse 發言</legend><div id="speaker-options"></div></fieldset>
      <fieldset id="guest-options" hidden><legend>邀請朋友審稿</legend><div id="guest-list"></div></fieldset>
      <div class="actions-row" id="room-budgets" aria-label="快速設定執行上限">
        <button type="button" class="sm" value="2">節省 · 2 次</button>
        <button type="button" class="sm" value="5">平衡 · 5 次</button>
        <button type="button" class="sm" value="11">深入 · 11 次</button>
      </div>
      <label class="field">執行上限（含主持整合）<input type="number" name="budget" min="1" max="11" value="5" required></label>
      <div id="room-preview" class="reading" aria-live="polite"></div>
      <label class="check-row"><input name="confirmed" type="checkbox" required>確認對象及分享範圍</label>
      <div class="actions-row"><button type="submit" class="primary">建立並開放審稿</button><button type="button" id="cancel-room">取消</button></div>
    </form>
    <div id="room-list"></div>
  </section>
`;

export const roomCss = `
  #discussions, #room-form, #room-list, #member-reviews { min-width:0; overflow-wrap:anywhere; }
  #room-form, #room-list, .room-body, .room-item, #member-reviews .row-item { display:grid; gap:12px; }
  #room-form[hidden], #room-list:empty, #member-reviews:empty { display:none; }
  #room-form fieldset { min-width:0; margin:0; padding:8px 12px; border:1px solid var(--border); border-radius:8px; }
  #room-form legend { padding:0 6px; }
  #room-form label, #room-list summary, #room-list button, #member-reviews button { min-height:44px; white-space:normal; }
  #room-list summary { cursor:pointer; padding:10px 0; font-weight:650; }
  #room-list details { min-width:0; border-top:1px solid var(--border); }
  #room-preview, .room-item, .review-quote { white-space:pre-wrap; background:var(--surface-2); padding:12px; border-radius:8px; }
  .room-item.objection { border-inline-start:3px solid var(--warn); }
  #room-list .actions-row, #member-reviews .actions-row { flex-wrap:wrap; }
  .room-body input, .room-body textarea, #member-reviews textarea { width:100%; min-width:0; font-size:16px; }
  #room-list p, #member-reviews p { margin:0; }
  #discussions { scroll-margin-top:130px; }
`;

export const roomScript = String.raw`
  const roomForm = $('room-form');
  const roomDrafts = new Map();
  let reviewSource;
  const roleValue = b => JSON.stringify({ workerId:b.workerId, bindingId:b.bindingId });
  function roomOption(box, name, value, label, type='checkbox') {
    const wrap = line('label','','check-row');
    const el = document.createElement('input');
    el.type = type;
    el.name = name;
    el.value = value;
    el.required = type === 'radio';
    wrap.append(el,line('span',label));
    box.append(wrap);
  }
  function beginRoom(source=null) {
    if (!roomForm.hidden && !confirm('目前有未送出的討論設定，確定換成新討論？')) return;
    reviewSource = source;
    switchTab('tasks');
    roomForm.reset();
    roomForm.hidden=false;
    roomForm.elements.project.value=source?.project || '';
    for (const id of ['chair-options','speaker-options','guest-list']) $(id).replaceChildren();
    for (const b of state.summary.nativeBindings.filter(b=>ready(b) && b.ownerMemberId==='owner')) {
      const w=state.summary.workers[b.workerId];
      if (!w?.enabled || w.revoked || !w.grantActive) continue;
      const name=displayName(b.workerId)+' · '+b.workerId+' · 今日 '+w.dailyUsed+'/'+w.selfBudget.dailyTaskCap;
      roomOption($('chair-options'),'host',roleValue(b),name,'radio');
      roomOption($('speaker-options'),'speaker',roleValue(b),name);
    }
    $('guest-options').hidden=!source;
    if (source) for (const m of state.membersData.members.filter(m=>m.memberId!=='owner' && m.status==='active'))
      roomOption($('guest-list'),'guest',m.memberId,m.displayName+' · '+m.memberId.slice(-8));
    if (!$('guest-list').childElementCount) $('guest-list').append(line('p','目前沒有可邀請的朋友。','hint'));
    if (!$('chair-options').childElementCount) $('chair-options').append(line('p','請先到「我的 Muse」連接自有助理。','hint'));
    previewRoom();
    go('discussions');
    roomForm.elements.project.focus({preventScroll:true});
  }
  const previousRoom=()=>state.summary.rooms?.find(r=>r.project===roomForm.elements.project.value.trim());
  $('room-reuse').onclick=()=>{
    const prev=previousRoom();
    if (!prev) return;
    const roles=[prev.host,...prev.speakers].map(roleValue);
    const options=[...roomForm.querySelectorAll('input[name=host],input[name=speaker]')];
    if (roles.some(id=>!options.some(el=>el.value===id))) return pushAlert('原連線已變更，請重新選擇參與者。');
    for (const el of options) el.checked=el.name==='host' ? el.value===roles[0] : roles.slice(1).includes(el.value);
    roomForm.elements.budget.value=prev.budget;
    roomForm.elements.confirmed.checked=false;
    previewRoom();
  };
  for (const btn of $('room-budgets').querySelectorAll('button')) btn.onclick=()=>{
    roomForm.elements.budget.value=btn.value;
    roomForm.elements.confirmed.checked=false;
    previewRoom();
  };
  function previewRoom() {
    $('room-reuse').hidden=!previousRoom();
    const host=roomForm.querySelector('[name=host]:checked')?.value;
    for (const el of $('speaker-options').querySelectorAll('input')) {
      el.disabled=el.value===host;
      if (el.disabled) el.checked=false;
    }
    const recipients=[...roomForm.querySelectorAll('input:checked:not([name=confirmed])')].map(el=>el.nextElementSibling.textContent);
    $('room-preview').textContent=[
      '參與者　'+(recipients.join('、') || '尚未選擇'),
      '分享議題　'+roomForm.elements.topic.value,
      reviewSource ? '固定交件 v'+reviewSource.number+'\n'+reviewSource.excerpt : '未附交件。可在「成果」勾選段落邀請朋友。',
      '朋友只看議題與選段，意見提供給你及主持。自有 Muse 另收到你的補充。主持整合時會收到所有回覆和處理理由。',
      '最多兩輪，合計上限 '+roomForm.elements.budget.value+' 次，含主持整合一次。建立後朋友可立即查看，按發言或整合才交辦給 Muse。'
    ].join('\n');
  }
  roomForm.oninput=e=>{
    if (e.target.name!=='confirmed') roomForm.elements.confirmed.checked=false;
    previewRoom();
  };
  $('new-room').onclick=()=>beginRoom();
  $('cancel-room').onclick=()=>{roomForm.hidden=true;reviewSource=null;};
  roomForm.onsubmit=async e=>{
    e.preventDefault();
    const fd=new FormData(roomForm);
    if (!fd.has('host')) return pushAlert('請選擇主持。');
    if (!fd.has('speaker') && !fd.has('guest')) return pushAlert('請選擇一位發言人，或從成果勾選段落邀請朋友。');
    e.submitter.disabled=true;
    try {
      const res=await api('/rooms','POST',{action:'create',project:fd.get('project'),topic:fd.get('topic'),
        host:JSON.parse(fd.get('host')),speakers:fd.getAll('speaker').map(x=>JSON.parse(x)),guests:fd.getAll('guest'),
        budget:Number(fd.get('budget')),version:reviewSource?.id,lines:reviewSource?.lines,confirmShare:fd.has('confirmed')});
      roomForm.hidden=true;
      reviewSource=null;
      state.openDisclosures.add('room:'+res.id);
      await refresh();
      go('discussions');
    } catch(err) { pushAlert(err.message); }
    finally { e.submitter.disabled=false; }
  };

  function roomInput(key,label) {
    const field=document.createElement('textarea');
    field.rows=2;
    field.placeholder=label;
    field.setAttribute('aria-label',label);
    field.value=roomDrafts.get(key) || '';
    field.oninput=()=>roomDrafts.set(key,field.value);
    return field;
  }
  function renderRooms() {
    const box=$('room-list');
    box.replaceChildren();
    const friend=id=>state.membersData.members.find(m=>m.memberId===id)?.displayName || '已停用成員';
    for (const r of state.summary.rooms || []) {
      const card=document.createElement('details');
      bindDisclosure(card,'room:'+r.id);
      const label=r.objections.length?'有異議待處理':r.closed?'已結束':r.result?'已轉成任務':r.round?'第 '+r.round+' / 2 輪':'已邀請';
      card.append(line('summary',r.project+' · '+label));
      const body=line('div','','room-body');
      const change=(title,actionName,fields=()=>({}),draftKey=null)=>action(title,async e=>{
        const btn=e.currentTarget;
        if (actionName==='close' && !confirm('結束後朋友不能再讀取，未完成發言將要求停止。已讀取的副本無法收回。')) return;
        btn.disabled=true;
        try {
          const res=await api('/rooms','POST',{id:r.id,revision:r.revision,action:actionName,...fields()});
          if (draftKey) roomDrafts.delete(draftKey);
          await refresh();
          if (actionName==='integrate' && res.result) openTask(res.result);
        } catch(err) { pushAlert(err.message); }
        finally { btn.disabled=false; }
      });
      const spent=r.jobs.length+Number(!!r.result);
      body.append(line('strong',r.topic),line('p','主持　'+displayName(r.host.workerId)+' · 執行 '+spent+' / '+r.budget+' 次 · 原生用量未知','hint'));
      if (r.version) {
        const selected=state.tasks.flatMap(t=>t.attempts || []).find(a=>version(a)?.id===r.version);
        if (selected) body.append(line('p','分享範圍 · v'+version(selected).number+'\n'+
          r.lines.map(i=>'第 '+(i+1)+' 段　'+parts(selected)[i]).join('\n'),'review-quote'));
      }
      if (r.unavailable && !r.closed) body.append(line('p','主持連線或原交件已失效，請結束後重新核對。','hint'));
      const active=!r.closed && !r.result;
      for (const id of r.guests) {
        const row=line('div','','actions-row');
        row.append(line('span',friend(id)+(r.reviews.some(v=>v.memberId===id)?' 已回覆':' 尚未回覆')));
        if (active) row.append(change('撤銷邀請','revoke',()=>({memberId:id})));
        body.append(row);
      }
      for (const note of r.notes) body.append(line('p','我的補充　'+note,'reading'));
      for (const reply of r.responses) {
        const item=line('div','','room-item');
        const name=reply.memberId?friend(reply.memberId):displayName(reply.workerId)+' · 第 '+reply.round+' 輪';
        const objection=r.objections.includes(reply.id);
        item.classList.toggle('objection',objection);
        item.append(line('strong',name+' · '+(reply.vote==='agree'?'同意':reply.vote?'異議或待核對':statusLabel(reply.status))));
        if (reply.comment) item.append(line('p',reply.comment,'reading'));
        if (reply.taskId) item.append(action('查看發言任務',()=>openTask(reply.taskId)));
        const decision=r.decisions.find(d=>d.id===reply.id);
        if (decision) item.append(line('p',(decision.decision==='accept'?'採納':'不採納')+' · '+decision.reason));
        if (objection && !r.result) {
          const reason=roomInput(reply.id,'記下處理異議的理由');
          reason.maxLength=300;
          item.append(reason);
          for (const [value,title] of [['accept','採納意見'],['reject','不採納並記錄理由']])
            item.append(change(title,'resolve',()=>({decision:value,responseId:reply.id,reason:reason.value}),reply.id));
        }
        body.append(item);
      }
      if (r.result) {
        body.append(action('查看主持整合任務',()=>openTask(r.result)));
        if (!r.closed && r.resultStatus!=='done') body.append(change('結束討論並停止整合','close'));
      }
      if (active) {
        if (!r.unavailable) {
          const note=roomInput(r.id,'補充給下一輪發言人與主持');
          note.maxLength=400;
          body.append(note,change('加入補充','note',()=>({note:note.value}),r.id));
          const row=line('div','','actions-row');
          const pending=r.responses.some(v=>!v.comment);
          const capacity=r.budget-spent-1;
          if (r.round<2 && !pending && r.speakers.length && capacity>0) {
            if (r.speakers.length>1 && capacity>=r.speakers.length) row.append(change('全員獨立發言','round'));
            for (const p of r.speakers) row.append(change('請'+displayName(p.workerId)+'發言','round',()=>({speaker:p.workerId})));
          }
          const end=change('收斂並交給主持整合','integrate');
          end.disabled=!!r.objections.length || pending || !r.responses.length || r.guests.some(id=>!r.reviews.some(x=>x.memberId===id));
          const hint=pending?'請先查看未交件的發言任務。若無法繼續，可結束討論。':
            r.objections.length?'記錄每一項異議的處理理由後才能整合。':
            r.guests.some(id=>!r.reviews.some(x=>x.memberId===id))?'請等候朋友回覆，或撤銷尚未回覆的邀請。':
            !r.responses.length?'請選一位發言人開始。':
            capacity<1?'剩餘一次執行已保留給主持整合。':'';
          if (hint) body.append(line('p',hint,'hint'));
          row.append(end);
          body.append(row);
        }
        body.append(change('結束討論並撤回存取','close'));
      }
      card.append(body);
      box.append(card);
    }
  }
`;

export const reviewScript = String.raw`
  const commentDrafts=new Map();
  function renderReviewInvites(me) {
    const box=$('member-reviews');
    box.replaceChildren();
    function node(tag,text,cls='') {
      const el=document.createElement(tag);
      el.textContent=text;
      el.className=cls;
      return el;
    }
    for (const name of me.unavailableLoans || []) box.append(node('p',name+' · 借用隔離或連線尚未驗證，目前不能接單。','row-item'));
    for (const id of commentDrafts.keys()) {
      if (!me.reviews.some(r=>r.id===id && !r.review)) commentDrafts.delete(id);
    }
    for (const invite of me.reviews || []) {
      const card=node('article','','row-item');
      card.append(node('strong','共同審稿 · '+invite.topic),node('p',invite.excerpt,'review-quote'));
      if (invite.review) card.append(node('p','已回覆 · '+invite.review));
      else {
        const edit=document.createElement('textarea');
        edit.rows=3;
        edit.maxLength=800;
        edit.placeholder='意見與理由，只交給邀請人及主持';
        edit.setAttribute('aria-label','審稿意見與理由');
        edit.value=commentDrafts.get(invite.id) || '';
        edit.oninput=()=>commentDrafts.set(invite.id,edit.value);
        const row=node('div','','actions-row');
        for (const [vote,label] of [['agree','同意並送出'],['object','提出異議']]) {
          const btn=node('button',label,'sm');
          btn.type='button';
          btn.onclick=async()=>{
            if (!edit.value.trim()) return edit.focus();
            btn.disabled=true;
            try {
              await api('/reviews','POST',{id:invite.id,version:invite.version,vote,comment:edit.value});
              commentDrafts.delete(invite.id);
              await refresh();
            } catch(e) { pushAlert(e.message); await refresh(); }
            finally { btn.disabled=false; }
          };
          row.append(btn);
        }
        card.append(edit,row);
      }
      box.append(card);
    }
  }
`;
