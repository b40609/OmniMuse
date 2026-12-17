export const libraryTools = `
  <div class="find-bar">
    <input type="search" id="find-work" aria-label="搜尋工作區" placeholder="搜尋任務、成果與排程">
    <button class="sm" type="button" id="filters" aria-expanded="false" aria-controls="search-box">篩選</button>
    <button class="sm" type="button" id="notice-toggle" aria-expanded="false" aria-controls="notifications">通知 <span id="notice-count"></span></button>
  </div>
  <section class="section sec-body" id="search-box" hidden>
    <div class="library-grid">
      <details id="find-kind"></details>
      <details id="find-time"></details>
      <details id="find-worker"></details>
      <details id="find-project"></details>
    </div>
    <div class="row-top"><span id="hits" role="status"></span><button type="button" class="sm" id="clear-find">清除搜尋</button></div>
    <div id="matches" class="library-list"></div>
  </section>
  <section id="notifications" class="section sec-body" hidden>
    <div class="row-top"><h2 class="sec-title">工作區通知</h2><span class="hint">僅在此顯示 · 不外發</span></div>
    <div id="notices" class="library-list"></div>
  </section>
`;

export const libraryCss = `
  .find-bar { display: grid; grid-template-columns: minmax(0,1fr) auto auto; gap: 8px; align-items: center; }
  .find-bar button { padding-inline: 10px; }
  .picker { border-radius: 8px; background: var(--surface-2); min-width: 0; }
  .picker summary { cursor: pointer; min-height: 44px; padding: 10px; overflow-wrap: anywhere; }
  .picker button { width:100%; text-align:left; white-space:normal; overflow-wrap:anywhere; height:auto; }
  .picker [aria-pressed=true] { color:var(--accent-ink); }
  #find-work, .version-tools input[type=number], #routines-list input[type="datetime-local"] {
    display: block; min-height: 44px; font: inherit; font-size: 16px; min-width: 0; max-width: 100%;
    color: var(--ink); background: var(--surface-2); padding: 8px; border-radius: 8px; border: 1px solid var(--border);
  }
  #find-work { width: 100%; }
  .find-bar { min-width: 0; }
  .main { grid-template-columns: minmax(0, 1fr); }
  .library-grid { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(142px,100%),1fr)); gap: 12px; }
  .library-grid label { display: grid; gap: 4px; min-width: 0; }

  .library-list, .version-tools, .version-form, .segments { display: grid; gap: 10px; min-width: 0; }
  .library-list:empty { display: none; }
  .library-list .entry, .version-tools button, .delivery button, #routines-list button { white-space: normal; overflow-wrap: anywhere; height: auto; min-height: 44px; }
  .library-list .entry { display: grid; text-align: start; gap: 4px; justify-content: stretch; width: 100%; padding: 10px 12px; }
  .entry small, .delivery .note { color: var(--ink-2); font-size: 13px; font-weight: 400; }
  .entry strong { font-size: 15px; }
  .library-list .row-top .entry { flex: 1 1 180px; min-width: 0; }
  #matches,#notices { max-height: 54dvh; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; -webkit-overflow-scrolling: touch; }
  #returning { padding: 16px; }
  .version-tools summary { min-height: 44px; padding-block: 10px; cursor: pointer; color: var(--accent-ink); }
  .version-form { padding-block: 10px; }
  .version-form textarea { min-width: 0; width: 100%; }
  .segments label { display: flex; align-items: center; gap: 12px; min-height: 44px; white-space: pre-wrap; }
  .segments input { flex: none; }
  .segments label:has(:checked) { background: var(--accent-soft); }
  .version-tools .comparison { padding: 12px; border-inline-start: 2px solid var(--accent); background: var(--surface-2); white-space: pre-wrap; }
  .resume-mark, .library-list .entry[aria-current=true] { border-color: var(--accent); background: var(--accent-soft); }
  .delivery .reading span { scroll-margin-top: 150px; }
  .delivery .reading span:target, .delivery .reading .current-line { background: var(--accent-soft); }
  .delivery:focus { outline: 2px solid var(--accent); }
  #upcoming { padding: 0 16px 16px; }
  .library-list button, #upcoming button { min-width: 0; }
  .panel .delivery, .version-tools details, .version-tools .actions-row, .library-list .row-top { min-width: 0; }
  .version-tools .actions-row { flex-wrap: wrap; }
  @media(max-width: 420px) { .find-bar { gap: 4px; } .find-bar button { padding-inline: 7px; } }
`;

export const libraryScript = String.raw`
  const versionDrafts = new Map();
  const model = () => state.library || { versions: {}, notices: [], stale: [] };
  const version = a => model().versions[a.attemptId];
  const parts = a => a.summary.split(/\r?\n/);
  const localDate = t => new Date(t).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' });
  const activeLink = a => {
    const b = active(a.worker);
    return !!a.bindingId && b?.bindingId === a.bindingId && ready(b) && b.ownerMemberId === 'owner';
  };
  function sourceIssue(a) {
    if (!activeLink(a)) return '原連線已更換、授權失效或無法驗證。仍可讀取本機交件，請到「我的 Muse」確認。';
    const b = active(a.worker);
    if (!b.recentContact || b.waitingForPoll) return '原助理暫時未回應，請等待恢復後再送出。';
    return '';
  }
  async function mark(change) {
    const result = await api('/library','POST',change);
    // A different tab may have revised a task while this page was still open.
    if (Object.entries(result.library.versions).some(([id,v]) => model().versions[id]?.id !== v.id)) {
      await refresh();
      return;
    }
    state.library = result.library;
    renderLibrary();
  }
  function closeTools() {
    $('search-box').hidden = $('notifications').hidden = true;
    $('filters').setAttribute('aria-expanded', 'false');
    $('notice-toggle').setAttribute('aria-expanded', 'false');
  }
  function openTask(id) {
    closeTools();
    state.taskFilter = 'all';
    renderTasks();
    switchTab('tasks');
    focusTask(id);
  }
  function openRoutine(id) {
    closeTools();
    switchTab('routines');
    $('routine-' + id)?.scrollIntoView({block:'center'});
  }
  async function openVersion(a, position = version(a)?.position ?? 0) {
    const v = version(a);
    if (!v) return pushAlert('找不到這份交件，請重新整理。');
    closeTools();
    $('result-filter').resetChoice();
    switchTab('results');
    filterResults();
    const card = $('delivery-' + a.attemptId);
    if (!card) return pushAlert('版本已變更，請重新整理。');
    card.focus({preventScroll:true});
    const segment = card.querySelectorAll('.reading span')[position];
    card.querySelector('.current-line')?.classList.remove('current-line');
    segment?.classList.add('current-line');
    (position && segment || card).scrollIntoView({block:'start'});
    try {
      await mark({ action:'read', version:v.id, position });
      card.querySelector('.version-state').textContent = '已讀 · 第 ' + (position+1) + ' 段';
    } catch (err) { pushAlert(err.message); }
  }
  function entry(title, detail, handler) {
    const b = action('', handler);
    b.classList.add('entry');
    b.append(line('strong', title), line('small', detail));
    return b;
  }
  function records() {
    const rows = [];
    for (const task of state.tasks.filter(ownRoot)) {
      const cur = task.attempts.find(a => a.attemptId === task.currentAttemptId);
      const base = { task, title:task.title, project:task.project || '' };
      rows.push({ ...base, kind:'任務', worker:cur?.worker, time:task.updatedAt,
        fields:{ 需求:task.prompt, 決定:(task.answeredQuestions || []).map(q=>q.question+' '+q.answer).join(' '),
          追問:task.pendingQuestion?.question }, open:()=>openTask(task.taskId) });
      for (const a of task.attempts) {
        const v = version(a);
        if (!v) continue;
        rows.push({ ...base, kind:'成果', a, v, worker:a.worker, time:a.updatedAt,
          fields:{ 交件:a.summary, 修訂:a.revisionFeedback }, open:()=>openVersion(a) });
      }
    }
    for (const r of state.routines) rows.push({ kind:'排程', title:r.name, project:r.project || '',
      worker:r.requestedTarget, time:r.updatedAt, fields:{ 指示:r.prompt }, open:()=>openRoutine(r.routineId) });
    return rows.sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));
  }
  const normalizeText = value => String(value || '').normalize('NFKC').toLowerCase().replace(/臺/g,'台').replace(/\s+/g,'');
  function dateMatch(iso, range) {
    if (!range) return true;
    const day = d => Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()) / 86400000;
    const now = new Date();
    const age = day(now) - day(new Date(iso));
    const monday = (now.getDay() + 6) % 7;
    if (range === '上週') return age > monday && age <= monday + 7;
    return range === '近七天' ? age >= 0 && age < 7 : age === Number(range === '昨天');
  }
  // WebKit synthesizes an inline stylesheet for native selects under strict CSP.
  function choices(el, title, options, initial = '') {
    const summary = line('summary','');
    const buttons = [];
    el.className = 'picker';
    const select = value => {
      el.dataset.value = value;
      summary.textContent = title + ' · ' + options.find(([id]) => id === value)[1];
      buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(options[i][0] === value)));
    };
    for (const [value, name] of options) {
      buttons.push(action(name,()=>{
        select(value);
        el.open = false;
        summary.focus();
        el.dispatchEvent(new Event('change'));
      }));
    }
    el.selectChoice = select;
    el.resetChoice = () => { select(options[0][0]); el.open = false; };
    el.replaceChildren(summary,...buttons);
    select(initial);
    return el;
  }
  const choice = id => $(id).dataset.value;
  choices($('find-kind'),'類型',[['','全部'],...['任務','成果','排程'].map(x=>[x,x])]);
  choices($('find-time'),'時間',[['','不限'],...['今天','昨天','上週','近七天'].map(x=>[x,x])]);
  choices($('result-filter'),'成果',[['','所有版本'],['unread','未讀'],['pinned','已釘選'],['adopted','已採用']]);
  function filterOptions(id, values, label) {
    const el = $(id), prior = choice(id) || '';
    const options = [...new Set(values.filter(Boolean))];
    if (prior && !options.includes(prior)) options.push(prior);
    choices(el,id === 'find-worker' ? '助理' : '專案',[['','全部'],...options.map(v=>[v,label(v)])],prior);
  }
  function searchWork() {
    if ($('search-box').hidden) return;
    const q = normalizeText($('find-work').value);
    const results = $('matches');
    results.replaceChildren();
    const worker = choice('find-worker'), project = choice('find-project');
    const kind = choice('find-kind'), when = choice('find-time');
    for (const r of records()) {
      if (worker && worker !== r.worker || project && project !== r.project || kind && kind !== r.kind ||
          !dateMatch(r.time, when)) continue;
      const name = r.worker === 'auto' ? '自動選派' : displayName(r.worker);
      const fields = { 標題:r.title, ...r.fields, 專案:r.project,
        助理:[name, state.summary.workers[r.worker]?.label, r.worker === primaryId() ? '主助理' : ''].join(' ') };
      const hit = Object.keys(fields).find(k => normalizeText(fields[k]).includes(q));
      if (!hit) continue;
      const tag = r.v ? ' v' + r.v.number + (r.v.adopted ? ' 已採用' : '') : '';
      const info = [r.kind+tag, name, r.project, localDate(r.time), q && '命中'+hit,
        r.a && !activeLink(r.a) && '僅可讀取本機版本'].filter(Boolean).join(' · ');
      results.append(entry(r.title,info,r.open));
    }
    $('hits').textContent = results.children.length ? results.children.length + ' 筆 · 本人工作區' : '查無結果，請縮短關鍵字或移除條件。';
  }
  function showSearch() {
    closeTools();
    $('search-box').hidden = false;
    $('filters').setAttribute('aria-expanded','true');
    searchWork();
  }
  $('filters').onclick = () => $('search-box').hidden ? showSearch() : closeTools();
  $('find-work').oninput = showSearch;
  $('find-work').onkeydown = e => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    const match = /^(?:找|搜尋|繼續)?(昨天|今天|上週|近七天)(?:的|那份)?(.*)$/.exec(e.target.value.trim());
    if (match) {
      $('find-time').selectChoice(match[1]);
      if (e.target.value.startsWith('繼續')) $('find-kind').selectChoice('成果');
      e.target.value = match[2];
    }
    showSearch();
    $('matches').querySelector('button')?.focus();
  };
  $('find-work').onfocus = showSearch;
  $('clear-find').onclick = () => {
    $('find-work').value = '';
    for (const el of document.querySelectorAll('#search-box details')) el.resetChoice?.();
    closeTools();
  };
  for (const el of document.querySelectorAll('#search-box details')) el.onchange = searchWork;
  $('notice-toggle').onclick = () => {
    const open = $('notifications').hidden;
    closeTools();
    $('notifications').hidden = !open;
    $('notice-toggle').setAttribute('aria-expanded', String(open));
  };
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeTools();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault(); $('find-work').focus(); showSearch();
    }
  });

  function renderLibrary() {
    const rows = records();
    filterOptions('find-worker', rows.map(r=>r.worker), id=>id === 'auto' ? '自動選派' : displayName(id));
    filterOptions('find-project', rows.map(r=>r.project), p=>p);
    searchWork();
    const { notices, last } = model();
    const list = $('notices');
    list.replaceChildren();
    $('notice-count').textContent = notices.length ? String(notices.length) : '';
    const levels = ['必須處理','等你決定','成果送達','一般動態'];
    if (!notices.length) list.append(line('p','目前沒有新通知。','hint'));
    for (const n of notices) {
      const group = line('div','','row-top');
      const visit = () => {
        if (n.routineId) return openRoutine(n.routineId);
        if (n.version) return rows.find(r=>r.v?.id === n.version)?.open();
        if (n.level === 1) {
          closeTools(); switchTab('inbox');
          const input = $('reply-' + n.taskId);
          if (input) { input.resumeReply(); input.focus(); }
          return;
        }
        openTask(n.taskId);
      };
      group.append(entry(n.label,levels[n.level] + ' · ' + localDate(n.time),visit),
        action('標為已讀',()=>mark({action:'dismiss',notice:n.id}).catch(e=>pushAlert(e.message))));
      list.append(group);
    }
    const resume = $('resume-list');
    resume.replaceChildren();
    if (last?.unavailable || model().stale.length) resume.append(line('p','上次閱讀或採用的原件已變更，請重新核對成果。','hint'));
    const candidates = rows.filter(r=>r.v && !r.v.hidden && (last?.id === r.v.id || !r.v.read || r.v.pinned));
    const rank = r => last?.id === r.v.id ? 0 : r.v.pinned ? 1 : 2;
    for (const r of candidates.sort((a,b)=>rank(a)-rank(b)).slice(0,5)) {
      const label = [last?.id === r.v.id && '上次閱讀', r.v.pinned && '釘選', !r.v.read && '未讀',
        'v'+r.v.number, '第 '+(r.v.position+1)+' 段', displayName(r.worker)].filter(Boolean).join(' · ');
      resume.append(entry(r.title,label,r.open));
    }
    $('returning').hidden = !resume.children.length;
    const upcoming = $('upcoming');
    upcoming.replaceChildren();
    if (state.summary.paused?.active) upcoming.append(line('p','派工暫停中，不會自動執行。','hint'));
    for (const r of state.routines.filter(r=>r.next).sort((a,b)=>a.next.due-b.next.due).slice(0,3))
      upcoming.append(entry(r.name,scheduleText(r),()=>openRoutine(r.routineId)));
    $('next-section').hidden = !state.routines.length;
    filterResults();
  }
  function scheduleText(r) {
    const zone = r.schedule.timeZone || 'UTC' + (r.schedule.timezoneOffsetMinutes >= 0 ? '+' : '') + r.schedule.timezoneOffsetMinutes / 60;
    const waiting = Date.parse(r.pauseUntil) > Date.now() ? '暫停至 ' + localDate(r.pauseUntil) + ' · ' : '';
    return '本機 · ' + zone + ' · ' + waiting + (r.next ? '下次 ' + localDate(r.next.due) + '（裝置時間）' : '已暫停');
  }
  function scheduleTools(item,r,row) {
    item.id = 'routine-' + r.routineId;
    const plan = async body => {
      try { await api('/routines/'+r.routineId+'/plan','POST',{...body,previousPlan:r.planId ?? null}); await refresh(); }
      catch(e) { pushAlert(e.message); }
    };
    item.append(line('p',scheduleText(r),'hint'));
    if (r.lastTaskId) row.append(action('上次任務',()=>openTask(r.lastTaskId)));
    if (!r.next) return;
    if (r.skipSlot) row.append(action('取消略過 '+r.skipSlot,()=>plan({skip:null})));
    else row.append(action('略過下一次',()=>plan({skip:r.next.key})));
    if (Date.parse(r.pauseUntil)>Date.now()) row.append(action('結束定時暫停',()=>plan({pauseUntil:null})));
    else {
      const label = line('label','暫停至（裝置時間）','field');
      const input = document.createElement('input');
      input.type = 'datetime-local';
      label.append(input);
      item.append(label,action('設定恢復時間',()=>{
        if (!(Date.parse(input.value)>Date.now())) return pushAlert('請選擇未來的恢復時間。');
        plan({pauseUntil:new Date(input.value).toISOString()});
      }));
    }
  }

  function filterResults() {
    const filter = choice('result-filter');
    for (const card of $('deliveries').querySelectorAll('.delivery')) {
      const v = model().versions[card.dataset.attempt];
      card.hidden = !!filter && !(filter === 'unread' ? v && !v.read : v?.[filter]);
    }
    $('no-filter-results').hidden = !filter || !!$('deliveries').querySelector('.delivery:not([hidden])');
  }
  $('result-filter').onchange = filterResults;
  function versionTools(card, task, a, content) {
    const v = version(a);
    if (!v) return;
    card.dataset.attempt = a.attemptId;
    const lines = parts(a);
    const draft = versionDrafts.get(v.id) || { selected: new Set(), feedback:'', operation:'revise' };
    const keep = () => versionDrafts.set(v.id,draft);
    content.replaceChildren();
    lines.forEach((text,i)=>{
      if (i) content.append('\n');
      const span = line('span',text);
      if (model().last?.id === v.id && i === v.position) span.classList.add('current-line');
      content.append(span);
    });
    const label = card.querySelector('.eyebrow');
    label.textContent = 'v'+v.number+' · '+label.textContent + (v.adopted ?
      (v.adopted.length === lines.length ? ' · 已採用' : ' · 局部採用') : ' · 待驗收');
    const tools = line('div','','version-tools');
    const stateLabel = line('span', v.read ? '已讀 · 第 '+(v.position+1)+' 段' : '未讀','hint version-state');
    const row = line('div','','actions-row');
    const position = document.createElement('input');
    position.type = 'number';
    position.min = 1;
    position.max = lines.length;
    position.setAttribute('aria-label','閱讀位置');
    position.value = v.position + 1;
    const labelPosition = line('label','段落 ');
    labelPosition.append(position, ' / '+lines.length);
    const pin = action(v.pinned ? '取消釘選' : '釘選',async()=>{
      const pinned = !version(a)?.pinned;
      try {
        await mark({ action:'pin',version:v.id,pinned });
        pin.textContent = pinned ? '取消釘選' : '釘選';
      } catch(e) { pushAlert(e.message); }
    });
    row.append(labelPosition,action('繼續閱讀',()=>{
      if (!position.value || !position.checkValidity()) return pushAlert('請輸入有效段落編號。');
      openVersion(a,Number(position.value)-1);
    }),pin);
    const hide = action(v.hidden ? '恢復首頁顯示' : '從首頁隱藏', async()=>{
      const hidden = !version(a)?.hidden;
      try {
        await mark({action:'hide', version:v.id, hidden});
        hide.textContent = hidden ? '恢復首頁顯示' : '從首頁隱藏';
      } catch(e) { pushAlert(e.message); }
    });
    row.append(hide);
    tools.append(stateLabel,row);
    const issue = sourceIssue(a);
    if (issue) tools.append(line('p',issue,'hint'));
    if (task.sourceVersion) {
      const source = records().find(r=>r.v?.id === task.sourceVersion);
      tools.append(source ? action('查看引用原件 v'+source.v.number,source.open) : line('p','引用原件已變更或無法存取。','hint'));
    }
    if (v.adopted) tools.append(line('p','採用內容（第 '+v.adopted.map(n=>n+1).join('、')+' 段）\n'+
      v.adopted.map(n=>lines[n]).join('\n'),'comparison'));
    const prev = task.attempts.filter(x=>version(x)?.number < v.number).at(-1);
    if (prev) {
      const diff = document.createElement('details');
      bindDisclosure(diff,'diff:'+v.id);
      diff.append(line('summary','比較 v'+version(prev).number+' 與 v'+v.number));
      const old = parts(prev);
      let count = 0;
      for (let i=0;i<Math.max(old.length,lines.length);i++) if (old[i] !== lines[i]) {
        diff.append(line('div','第 '+(i+1)+' 段\n原文　'+(old[i] ?? '（無）')+'\n新版　'+(lines[i] ?? '（移除）'),'comparison'));
        count++;
      }
      if (!count) diff.append(line('p','兩版文字相同。'));
      tools.append(diff);
    }
    const panel = document.createElement('details');
    bindDisclosure(panel,'use:'+v.id);
    const form = line('div','','version-form');
    panel.append(line('summary','選段採用、修改、另開或複製'),form);
    const segments = line('div','','segments');
    lines.forEach((text,i)=>{
      const label = line('label','');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = draft.selected.has(i);
      check.onchange = () => {
        if (check.checked) draft.selected.add(i); else draft.selected.delete(i);
        keep();
      };
      label.append(check, line('span', (i+1)+'　'+text));
      segments.append(label);
    });
    const picked = () => draft.selected.size ? [...draft.selected].sort((x,y)=>x-y) : lines.map((_,i)=>i);
    const adopt = action('採用這份內容', async()=>{
      const selected = picked();
      if (selected.length < lines.length && !confirm('只採用勾選段落，會取代先前採用內容。已核對必要的單位、來源及限制？')) return;
      try {
        await mark({action:'adopt',version:v.id,currentAttemptId:task.currentAttemptId,
          adoptionKey:v.adoptionKey,lines:selected});
        await refresh();
        showToast('已記錄採用版本');
      } catch(e) { pushAlert(e.message); }
    });
    form.append(line('p','未勾選時採用或修改全文。採用會取代本任務先前的選擇，原件仍保留。','hint'),segments,adopt);
    if (activeLink(a) && !task.requiresPersonalContext && task.allowSharing !== false && !a.grantId && task.currentAttemptId === a.attemptId) {
      form.append(action('邀請共同審稿',()=>{
        if (!draft.selected.size) return pushAlert('請先勾選允許分享的段落。');
        beginRoom({id:v.id,number:v.number,project:task.project,lines:picked(),
          excerpt:picked().map(i=>'第 '+(i+1)+' 段　'+lines[i]).join('\n')});
      }));
    } else form.append(line('p','私人、借用、原連線失效或非目前版本的交件不開放共同審稿。','hint'));
    if (v.adopted && !task.roomId && !task.requiresPersonalContext && (task.allowSharing!==false || task.workspace) &&
        !a.grantId && activeLink(a) && task.currentAttemptId===a.attemptId) registerReference(form,task,a,v);
    composeFromVersion(form,task,a,v,draft,keep,picked,issue);
    tools.append(panel);
    card.append(tools);
  }

  function composeFromVersion(form,task,a,v,draft,keep,picked,issue) {
    const mode = choices(document.createElement('details'),'接續方式',[
      ['revise','修改 · 同一任務產生新版'],['reference','另開 · 引用這版全文'],
      ['copy','複製 · 只沿用指定對象及優先級']],draft.operation);
    const field = document.createElement('textarea');
    field.setAttribute('aria-label','接續需求');
    field.rows = 3;
    field.maxLength = 3000;
    field.value = draft.feedback;
    field.oninput = () => { draft.feedback = field.value; keep(); };
    const help = line('p','','hint');
    const send = action('送出',async()=>{
      const text = field.value.trim();
      if (!text) return field.focus();
      send.disabled = true;
      try {
        let id;
        if (mode.dataset.value === 'revise') {
          const prefix = draft.selected.size ? '僅修改第 '+picked().map(n=>n+1).join('、')+' 段，其餘限制保留。\n' : '';
          if (prefix.length + text.length > 4000) throw new Error('選段與修訂內容超過 4000 字，請縮短後重試。');
          await api('/tasks/'+task.taskId+'/revise','POST',{baseAttemptId:a.attemptId, version:v.id,
            expectedBindingId:a.bindingId, target:a.worker,feedback:prefix+text,live:true,t3Allowed:false});
          id = task.taskId;
        } else {
          const res = await sendOwnerTask(draft,{ title:text.slice(0,80), prompt:text,
            requestedTarget:a.worker, expectedBindingId:a.bindingId, kind:'background', priority:task.priority,
            ...(mode.dataset.value === 'reference' ? { sourceVersion:v.id } : {}),
            live:true, allowSharing:false, requireReady:true, requireContact:true, includeMemory:false });
          id = res.task.taskId;
        }
        versionDrafts.delete(v.id);
        await refresh();
        openTask(id);
      } catch(e) {
        keep();
        pushAlert(e.message);
      } finally { send.disabled = false; }
    });
    send.classList.add('primary');
    const explain = () => {
      const rev = mode.dataset.value === 'revise';
      const stale = rev && a.attemptId !== task.currentAttemptId;
      const blocked = issue || (rev && task.roomId ? '主持整合已結束。可選「另開」交給原主持接續。' : stale ? '已有更新輪次。請比較最新交件後再修改。' :
        task.team || a.grantId ? '協作與借用請回到任務確認原本的權限。' : '');
      help.textContent = blocked || (rev ? '原助理會取得原件、有效限制及本次修訂要求。' :
        mode.dataset.value === 'reference' ? '會把本版全文與新需求交給原助理，另建一筆私人任務。' :
        '只送出新需求，不附上原文、原任務或記憶。');
      field.placeholder = rev ? '這一版要改什麼？' : '輸入新任務內容';
      send.textContent = (rev ? '送出修訂給 ' : '建立新任務給 ') + displayName(a.worker);
      send.disabled = !!blocked || !!state.summary.paused?.active;
    };
    mode.onchange = () => {
      draft[draft.operation] = field.value;
      draft.operation = mode.dataset.value;
      draft.feedback = field.value = draft[mode.dataset.value] || '';
      keep(); explain();
    };
    explain();
    form.append(mode,help,field,send);
  }

  // Preserve only a digest and an opaque request ID across reloads, never task text.
  async function receiptSlot(signature) {
    if (!crypto.subtle) return null;
    const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(signature));
    return 'omnimuse-pending:' + Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  }
  async function sendOwnerTask(form, body) {
    const signature = JSON.stringify(body);
    const slot = await receiptSlot(signature);
    let pending = form.pendingTask;
    if (!pending && slot) {
      try {
        const id = sessionStorage.getItem(slot);
        if (id) pending = { id, signature, slot };
      } catch {}
    }
    const clear = p => {
      if (form.pendingTask?.id === p.id) form.pendingTask = null;
      try { if (p.slot && sessionStorage.getItem(p.slot) === p.id) sessionStorage.removeItem(p.slot); } catch {}
    };
    if (pending) {
      const { tasks } = await api('/tasks');
      const prior = tasks.find(t=>ownRoot(t) && t.idempotencyKey === pending.id);
      if (prior) {
        clear(pending);
        if (signature !== pending.signature) throw new Error('上次交辦已有回執。請先核對任務，新草稿尚未送出。');
        return { task: prior, attempt: prior.attempts[0], deduplicated:true };
      }
    }
    if (pending?.signature !== signature) pending = { signature, id:crypto.randomUUID(), slot };
    form.pendingTask = pending;
    try { if (slot) sessionStorage.setItem(slot,pending.id); } catch {}
    try {
      const result = await api('/tasks','POST',{...body,idempotencyKey:pending.id});
      if (!result.task || !result.attempt) throw new Error('回執不完整');
      clear(pending);
      return result;
    } catch(e) {
      if (e.status && e.status < 500) { clear(pending); throw e; }
      throw new Error('尚未收到回執，請保留草稿。再次送出時會先核對原任務。');
    }
  }
`;
