// Owner workspace client application (strict SHA-256 CSP: zero inline handlers, zero native <select>)
import { portableFile } from './desk-ui.mjs';

// All rows must be selected from the operator's authorized projection before matching.
export function searchOwnerRows(rows, query, filters, now = new Date()) {
  const norm = value => String(value ?? '').normalize('NFKC').replace(/臺/g,'台').toLowerCase().trim();
  const day = (days, month = now.getMonth(), year = now.getFullYear()) => +new Date(year,month,days);
  const n = now.getDate();
  const monday = n - (now.getDay() + 6) % 7;
  const dates = {今天:[day(n),day(n+1)],昨天:[day(n-1),day(n)],前天:[day(n-2),day(n-1)],
    上週:[day(monday-7),day(monday)],本週:[day(monday),day(monday+7)],
    上個月:[day(1,now.getMonth()-1),day(1)],今年:[day(1,0),day(1,0,now.getFullYear()+1)],
    去年:[day(1,0,now.getFullYear()-1),day(1,0)],近七天:[day(n-6),day(n+1)]};
  const tags = [];
  let needle = norm(query).replace(/上星期/g,'上週').replace(/上禮拜/g,'上週');
  function take(pattern, condition) {
    needle = needle.replace(pattern, token => {
      tags.push({token, accept:condition(token)});
      return ' ';
    });
  }
  take(/今天|昨天|前天|上週|本週|上個月|今年|去年|近七天/g, token => row => {
    const stamp = +new Date(row.time);
    return stamp >= dates[token][0] && stamp < dates[token][1];
  });
  take(/還沒處理完的事情|未完成|待處理/g, () => row => row.kind === 'tasks' && row.active);
  take(/試算表|表格|簡報|成果|任務|排程|知識庫/g, token => row => {
    const kind = {成果:'artifacts',任務:'tasks',排程:'routines',知識庫:'references'}[token];
    return kind ? row.kind === kind : row.kind === 'artifacts' && (token === '簡報'
      ? /簡報|\.pptx?/i : /試算表|表格|比較表|\.xlsx?|\.csv|\t/i).test(row.content);
  });
  const terms = needle.replace(/^(?:幫我)?(?:找出|搜尋|找|繼續)(?:一下)?/,'')
    .replace(/上次整理的|那一份|那份|做過的|昨天的/g,' ').replace(/^\s*的|的\s*$/g,'').trim().split(/\s+/).filter(Boolean);
  const matches = [];
  for (const row of rows) {
    if (filters.type !== 'all' && filters.type !== row.kind ||
        filters.recent7d && !(+new Date(row.time) >= +now - 7*86400000) ||
        filters.worker && filters.worker !== 'all' && row.worker !== filters.worker ||
        filters.project && row.project !== filters.project || tags.some(tag => !tag.accept(row))) continue;
    const fields = Object.entries(row.fields);
    const hits = terms.map(term => fields.find(([,value]) => norm(value).includes(term)));
    if (hits.includes(undefined)) continue;
    const line = String(hits[0]?.[1] ?? row.content ?? '').split(/\r?\n/).find(s => !terms.length || norm(s).includes(terms[0]));
    matches.push({...row,where:[...new Set(hits.map(hit => hit[0]))].join('、'),snippet:(line || '').slice(0,100)});
  }
  return {matches,tags:tags.map(t=>t.token)};
}

// In-app badge only. The inbox always keeps each original event and its version link.
export function noticeBadge(notices, preferences, now=new Date()) {
  const {start,end,urgent,density={},limit=5}=preferences || {};
  const time=String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0');
  const quiet=!!(start && end && (start>end ? time>=start || time<end : time>=start && time<end));
  const keys=new Set();
  for (const n of notices) {
    if (quiet && !(urgent && n.level===0)) continue;
    const mode=density[n.bindingId] || 'normal';
    if (n.level===3 && mode!=='all' || n.level===2 && mode==='decisions') continue;
    keys.add(n.taskId || n.routineId || n.id);
  }
  return keys.size>limit ? limit+'+' : String(keys.size || '');
}

// Resolve references only against the owner's current, bound work. Never reroute.
export function continuationRows(tasks, query, project, bindingFor, now=new Date()) {
  const rows=[];
  for (const task of tasks) {
    if (task.redacted || task.teamRoot || task.roomReview || task.grantId ||
        (task.ownerMemberId || 'owner')!=='owner' || (project && task.project!==project) ||
        !['queued','dispatched','in_progress','waiting_input','blocked'].includes(task.status)) continue;
    const attempt=task.attempts?.find(a=>a.attemptId===task.currentAttemptId);
    if (!attempt?.bindingId || attempt.stopState!=='none' || attempt.uncertainExternalAction ||
        attempt.progressShareable===false || attempt.grantId || attempt.bindingId!==bindingFor(attempt.worker)) continue;
    const time=Math.max(Date.parse(attempt.updatedAt)||0,Date.parse(task.updatedAt)||0);
    rows.push({kind:'tasks',active:true,time,fields:{標題:task.title,專案:task.project},task,attempt});
  }
  return searchOwnerRows(rows,query,{type:'tasks'},now).matches.sort((a,b)=>b.time-a.time);
}

// Suggest local actions only. Opening a draft never authorizes a write or a dispatch.
export function suggestedAction(text) {
  const value=text.trim();
  if (/^(?:請)?(?:幫我)?(?:找出|搜尋|查找)/.test(value))
    return {kind:'find',label:'先查工作區',value:value.replace(/^(?:請)?(?:幫我)?(?:找出|搜尋|查找)/,'')};
  if (/^(?:請)?(?:幫我)?(?:繼續修改|修改上次|接著修改)/.test(value))
    return {kind:'edit',label:'先找要修改的版本',value:value.replace(/^(?:請)?(?:幫我)?(?:繼續修改|修改上次|接著修改)(?:上次)?的?/,'')};
  const resume=value.match(/^(?:請)?(?:幫我)?(?:繼續|接續|接著做)(今天|昨天|前天|上週|本週|上次)?的?(那個|那件|那份|之前的)?(?:工作|任務)?[。！!？?]?$/);
  if (resume) return {kind:'resume',label:'選擇原工作',value:resume[1]==='上次'?'':resume[1]||''};
  if (/^(?:今天|明天|後天|今晚|請|幫我|早上|下午|晚上|[0-9])*.{0,12}提醒我/.test(value))
    return {kind:'reminder',label:'填入提醒草稿',value};
  if (/^(?:請|幫我)*(?:每天|平日|每週|每星期)/.test(value))
    return {kind:'routine',label:'預覽例行工作',value};
  if (/^(?:以後|下次|幫我記住|請記住)/.test(value) && value.length<=200 &&
      !/刪除|付款|匯款|授權|分享|發送|寄給|傳給|交易|下單|公開|密碼|金鑰/.test(value))
    return {kind:'rule',label:'核對偏好與適用範圍',value,
      field:/中文|英文|語言|繁中/.test(value)?'語言':/查證|核對|來源/.test(value)?'核對方式':'格式'};
  return null;
}

export function workTemplate(input) {
  const flows=['整理一頁摘要','製作簡報大綱','整理圖表資料','翻譯成英文','擷取待辦事項','交叉核對'];
  const formats=['條列','表格','分段報告'];
  const roles=['整理者','審查者','研究員'];
  const rules=['保留原幣及單位','標記來源和缺漏','分開事實和推論'];
  if (!input) return {flows,formats,roles,rules};
  if (input.schema!=='omnimuse-template/1' || Object.keys(input).length!==5 ||
    !flows.includes(input.flow) || !formats.includes(input.format) ||
    !roles.includes(input.role) || !rules.includes(input.rule)) return null;
  return input.role+'，請'+input.flow+'，以'+input.format+'呈現。'+input.rule+'。';
}

export function dailyCheckIn(settings,now=new Date()) {
  if (!settings?.at) return '';
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:settings.zone,year:'numeric',month:'2-digit',
    day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',weekday:'short'}).formatToParts(now).map(p=>[p.type,p.value]));
  const day=parts.year+'-'+parts.month+'-'+parts.day;
  if (settings.dismissed===day || (settings.weekdays && ['Sat','Sun'].includes(parts.weekday)) ||
      parts.hour+':'+parts.minute<settings.at) return '';
  return day;
}

// Only prefill unambiguous local dates. The user still confirms the reminder.
export function reminderTime(text, now=new Date()) {
  const match=/^(?:請|幫我)?(今天|明天|後天|今晚)\s*(凌晨|早上|上午|中午|下午|晚上)?\s*(\d{1,2}|十[一二]?|[一二兩三四五六七八九])(?:(?:點|時)(半|\d{1,2}分?)?|[:：](\d{2}))\s*提醒我/.exec(text.trim());
  if (!match) return '';
  const [,day,period,h,m,mm]=match;
  let hour=Number(h)||({'兩':2,'十':10,'十一':11,'十二':12}[h]??'零一二三四五六七八九'.indexOf(h));
  if (h==='00'||h==='0') hour=0;
  const minute=m==='半'?30:parseInt(mm||m||'0',10);
  const part=period || (day==='今晚'?'晚上':'');
  if (hour<0 || hour>23 || minute>59 || (part && (hour<1 || hour>12)) ||
      (!part && !mm && hour>0 && hour<12) || (day==='今晚' && period)) return '';
  if (part==='中午' && hour!==12 || part==='晚上' && hour===12) return '';
  if (part) hour=hour%12+(/下午|晚上|中午/.test(part)?12:0);
  const d=new Date(now);
  d.setDate(d.getDate()+(day==='明天'?1:day==='後天'?2:0));
  d.setHours(hour,minute,0,0);
  if (d<=now || d.getHours()!==hour) return '';
  const two=n=>String(n).padStart(2,'0');
  return d.getFullYear()+'-'+two(d.getMonth()+1)+'-'+two(d.getDate())+'T'+two(hour)+':'+two(minute);
}

export function revisionLocation(kind, input, summary) {
  const v=input.trim();
  if (!v) return '';
  if (kind==='text') {
    const start=summary.indexOf(v);
    if (v.length>400 || start<0 || summary.indexOf(v,start+1)>=0) return null;
    return '第 '+(start+1)+' 至 '+(start+v.length)+' 字「'+v+'」';
  }
  if (kind==='cells' && /^[A-Z]{1,3}[1-9]\d{0,6}(?::[A-Z]{1,3}[1-9]\d{0,6})?$/i.test(v)) return '表格 '+v.toUpperCase();
  if (kind==='page' && /^[1-9]\d{0,4}$/.test(v)) return '第 '+v+' 頁';
  if (kind==='time' && /^\d{1,3}:[0-5]\d:[0-5]\d$/.test(v)) return '時間點 '+v;
  if (kind==='area' && /^\d{1,3},\d{1,3},\d{1,3},\d{1,3}$/.test(v)) {
    const [x,y,w,h]=v.split(',').map(Number);
    if (w && h && x+w<=100 && y+h<=100) return '圖片左上角起算，左 '+x+'%、上 '+y+'%、寬 '+w+'%、高 '+h+'%';
  }
  return null;
}

export function buildUiClientScript(labelsJson) {
  return `(function() {
  'use strict';
  const LABELS = ${labelsJson};
  ${portableFile.toString()}
  ${searchOwnerRows.toString()}
  ${continuationRows.toString()}
  ${noticeBadge.toString()}
  ${suggestedAction.toString()}

  ${dailyCheckIn.toString()}
  ${workTemplate.toString()}
  ${reminderTime.toString()}
  ${revisionLocation.toString()}
  const ICONS = {
    checklist: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3" width="17" height="18" rx="3"/><path d="m6.5 8.7 1.6 1.6L11 7.4M14 9h3m-10.5 5.7 1.6 1.6 2.9-2.9m3 1.6h3"/></svg>',
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z"/></svg>',
    tasks: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M8.5 9h7M8.5 13h7M8.5 17h4"/></svg>',
    artifacts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5h8.5L19.5 8.5v11a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 6 3.5z"/><path d="M14 3.5V9h5.5M8.5 13h7M8.5 16.5h5"/></svg>',
    brain: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 4.5a3 3 0 0 0-3 3c0 .4.1.8.2 1.1A3.2 3.2 0 0 0 4.5 11.7c0 1.2.6 2.2 1.6 2.8-.1.3-.1.6-.1 1a3 3 0 0 0 3 3h2.5V4.5H9.5z"/><path d="M14.5 4.5a3 3 0 0 1 3 3c0 .4-.1.8-.2 1.1a3.2 3.2 0 0 1 2.2 3.1c0 1.2-.6 2.2-1.6 2.8.1.3.1.6.1 1a3 3 0 0 1-3 3H12V4.5h2.5z"/></svg>',
    muse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8.5" r="3.5"/><path d="M3.5 19.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><circle cx="17.5" cy="9.5" r="2.5"/><path d="M15.5 14.8c2.4.3 4.5 1.9 4.5 4.7"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9"/><path d="M10 19a2 2 0 0 0 4 0"/></svg>',
    sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
    theme: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-7"/><path d="m16 6-4-4-4 4M12 2v13"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7z"/></svg>',
    globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
    circle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
  };

  const BRAND_MARK = '<img class="brand-logo" alt="OmniMuse" src="' + LABELS.logo + '">';

  function profileFor(id) {
    const b = activeBinding(id);
    return isReadyBinding(b) && b.identityKey ? state.summary.ownerProfiles?.[b.bindingId] : null;
  }

  function webProfile(id) {
    const b = activeBinding(id);
    return isReadyBinding(b) && !b.identityKey && !b.profileDisabled
      ? state.summary.webProfiles?.[b.bindingId] : null;
  }

  function portrait(id, large) {
    const web = webProfile(id);
    const profile = profileFor(id) || web;
    const name = workerLabel(id);
    const cls = large ? 'avatar-svg avatar-lg' : 'avatar-svg';
    const isMochi = String(id || '').toLowerCase() === 'mochi' || /麻糬/.test(name);
    const image = isMochi ? null : profile?.avatar;
    if (image && /^data:image\\/(png|jpeg|webp);base64,/.test(image)) {
      return '<img class="' + cls + '" src="' + esc(image) + '" alt="' + esc(name) +
        (web ? ' 的 Muse 網頁頭像' : ' 的原生頭像') + '">';
    }
    const key = String(id || '').toLowerCase();
    const disabled = activeBinding(id)?.profileDisabled;
    const fallbackImg = !disabled && LABELS.avatars && (key === 'omi' ? LABELS.avatars.omi : (key === 'mochi' || /麻糬/.test(name) ? LABELS.avatars.mochi : ''));
    if (fallbackImg && /^data:image\\/jpeg;base64,/.test(fallbackImg)) {
      return '<img class="' + cls + ' avatar-illust" src="' + esc(fallbackImg) + '" alt="' + esc(name) + ' 的角色插畫（未取得原生頭像）">';
    }
    return '<span class="' + cls + ' monogram" aria-label="名稱縮寫，未取得原生頭像">' +
      esc(Array.from(name.trim())[0] || '？') + '</span>';
  }

  function sourcePanel(id) {
    const b=activeBinding(id), readers=state.summary?.sourceReaders || [];
    const okAccess = state.summary?.sourceAccess;
    if (!b?.identityKey || !isReadyBinding(b) || b.profileDisabled || (!readers.length && !okAccess?.omnikeepAvailable) ||
        state.summary.desk?.mode==='fresh') return '';
    const list=(source,kind,days,label)=>'<button type="button" class="btn-ghost" data-act="source-list" data-provider="' +
      source + '" data-kind="' + kind + '" data-days="' + days + '">' + label + '</button>';
    const okToggle = okAccess?.omnikeepAvailable
      ? '<button type="button" class="btn-ghost" data-act="toggle-source-access" data-source="omnikeep" data-next="' +
        (okAccess.omnikeepEnabled ? '0' : '1') + '">' +
        (okAccess.omnikeepEnabled ? '撤銷 OmniKeep 唯讀授權' : '授權 OmniKeep 唯讀收藏') + '</button>'
      : '';
    return '<details class="inline-details source-panel" data-worker="' + esc(id) + '" data-bid="' + esc(b.bindingId) +
      '"><summary>按需查看 · ' + esc(workerLabel(id)) + '</summary>' +
      '<p class="muted">預設不匯入。只列出有權查看的項目，選取後才讀取文字。關閉即清除預覽，不建單或改變收藏進度。</p>' +
      '<label>指定專案（留白僅查無專案項目）<input class="text-input source-project" maxlength="80"></label>' +
      '<div class="action-cluster">' + (readers.includes('muse') ?
        list('muse','unfinished',0,'未完成工作') + list('muse','history',7,'近 7 天對話') +
        list('muse','history',30,'近 30 天對話') + list('muse','history',0,'選擇對話') +
        list('muse','artifact',0,'原生作品') : '') +
        (readers.includes('omnikeep') ? list('omnikeep','bookmark',0,'OmniKeep 收藏') : '') +
        okToggle +
        '<button class="btn-ghost" data-act="source-clear">不匯入並關閉</button></div>' +
        '<div class="source-results" aria-live="polite"></div></details>';
  }

  function clearSource(panel) {
    panel.selection=null;
    panel.request=null;
    panel.query=null;
    panel.querySelector('.source-results').replaceChildren();
  }
  document.addEventListener('toggle',e=>{
    if (e.target.matches('.conversation-check') && !e.target.open) clearConversation(e.target);
    if (e.target.matches('.source-panel') && !e.target.open) clearSource(e.target);
  },true);
  // Assistant sheet: tap outside closes; drag handle resizes panel height.
  document.addEventListener('pointerdown',e=>{
    for (const d of document.querySelectorAll('details.asst-more[open]'))
      if (!d.contains(e.target)) d.open=false;
    const handle=e.target.closest?.('.asst-sheet-handle');
    if (!handle || !e.isPrimary) return;
    const panel=handle.closest('.asst-more-panel');
    const startY=e.clientY, startH=panel.getBoundingClientRect().height;
    handle.setPointerCapture(e.pointerId);
    const move=ev=>{
      const h=Math.max(180,Math.min(innerHeight*0.88,startH+(startY-ev.clientY)));
      panel.style.height=h+'px'; panel.style.maxHeight=h+'px';
    };
    const up=()=>{handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',up);handle.removeEventListener('pointercancel',up);};
    handle.addEventListener('pointermove',move);
    handle.addEventListener('pointerup',up);
    handle.addEventListener('pointercancel',up);
    e.preventDefault();
  },true);
  document.addEventListener('input',e=>{
    if (e.target.matches('.source-filter')) {
      const q=e.target.value.trim().normalize('NFKC').toLowerCase();
      for (const row of e.target.closest('.source-results').querySelectorAll('.decision-facts'))
        row.hidden=!row.textContent.normalize('NFKC').toLowerCase().includes(q);
    }
    if (e.target.matches('.source-project')) clearSource(e.target.closest('.source-panel'));
  });
  window.addEventListener('pagehide',()=>document.querySelectorAll('.source-panel').forEach(clearSource));

  async function viewSource(el) {
    const panel=el.closest('.source-panel');
    if (el.dataset.act==='source-clear') { clearSource(panel); panel.open=false; return; }
    const listing=el.dataset.act==='source-list';
    const {worker,bid}=panel.dataset;
    const project=panel.querySelector('.source-project').value.trim();
    const query=listing ? {workerId:worker,bindingId:bid,source:el.dataset.provider,kind:el.dataset.kind,
      days:Number(el.dataset.days)||null,project} : panel.query;
    if (!query || query.project!==project) return;
    const result=panel.querySelector('.source-results');
    panel.selection=null;
    const request=panel.request={};
    panel.query=query;
    const provider=query.source==='muse'?'Muse 原生':'OmniKeep';
    const title=el.dataset.title;
    const current=()=>panel.isConnected && panel.open && panel.request===request;
    result.textContent='正在核對來源與授權…';
    try {
      const data=await api('/sources',{method:'POST',body:{...query,action:listing?'list':'read',
        ...(listing?{}:{id:el.dataset.id,version:el.dataset.version})}});
      if (!current()) return;
      if (listing) {
        result.innerHTML='<p>' + provider + (data.more?' · 僅列最近 50 項':'') + '</p>' +
          (data.items.length ? '<label>篩選這次結果<input class="text-input source-filter" type="search" placeholder="標題、建立者、版本"></label>'+data.items.map(item=>'<div class="decision-facts"><strong>' + esc(item.title) +
          '</strong><p>' + esc(item.creator||'建立者未提供') + ' · ' + esc(new Date(item.createdAt).toLocaleString('zh-TW')) +
          ' · 版本 ' + esc(item.version) + (item.editable?' · 來源可編輯':'') + '</p>' +
          (item.readable ? '<button class="btn-secondary" data-act="source-read" data-id="' + esc(item.id) +
            '" data-title="' + esc(item.title) + '" data-version="' + esc(item.version) + '">查看這一版</button>' :
            '<p>僅提供索引，請回原來源查看。</p>') + '</div>').join('') : '<p>這個範圍沒有可顯示的項目。</p>');
      } else {
        result.innerHTML='<h3>' + provider + ' · ' + esc(title) + ' · ' + esc(el.dataset.version) +
          '</h3><p class="reading"></p>';
        result.querySelector('.reading').textContent=data.text;
        if (data.fingerprint) {
          panel.selectionTitle=title;
          panel.selection={...query,id:el.dataset.id,version:el.dataset.version,fingerprint:data.fingerprint};
          const choices=query.kind==='unfinished' ? ['接續未完成的工作，先核對進度及限制','整理下一步'] :
            query.kind==='bookmark' ? ['深入研究','評估整合可行性','擷取待辦事項'] :
            ['整理成一頁摘要','製作簡報大綱','擷取待辦事項','翻譯'];
          result.insertAdjacentHTML('beforeend','<p>僅供 ' + esc(workerLabel(worker)) +
            ' 接單時讀取這一版全文，禁止轉交。選擇用途只會填入獨立草稿。</p><div class="action-cluster">' +
            choices.map(label=>'<button type="button" class="btn-secondary" data-act="source-draft">' + label +
              '</button>').join('') + '</div>');
        } else {
          result.insertAdjacentHTML('beforeend','<p>此來源僅開放預覽，或超過 8,000 字的交辦上限。</p>');
        }
      }
    } catch (err) {
      if (current()) result.textContent=err.code==='muse-history-suspended'?'Muse 正在休眠，請在 Muse App 喚醒後再試。':err.code==='gadget-vm-unavailable'?'Muse 歷史服務暫時無法連線，請稍後重試。':'無法取得這個版本。請重新選擇來源並核對連線、專案與授權。';
    }
  }

  function profileDetails(id) {
    const p = profileFor(id);
    const b = activeBinding(id);
    const attempts = b ? ownRootTasks().flatMap(t => t.attempts).filter(a => a.bindingId === b.bindingId) : [];
    const checks = [['身分驗證', !!b?.identityKey],['背景回應', !!b?.backgroundReplyVerified],
      ['實際接單',attempts.some(a => a.externalRef?.claimedAt)],['原生名稱與頭像',false],
      ['原生交件訊息核對',!b?.profileDisabled && !!state.verifiedMessages?.has(b?.bindingId)],['成果回傳',attempts.some(a => a.status === 'done' && a.externalRef?.claimedAt && a.summary)]];
    const profileState = b?.profileDisabled ? '已停止同步' : !b?.identityKey ? '尚未驗證原生身分'
      : !p?.syncedAt ? '尚未同步' : !p.name ? '未取得原生名稱' : !p.avatar ? '未取得原生頭像' : '';
    const restored=b?.identityKey && !b.profileDisabled && state.summary.desk.mode!=='fresh' &&
      state.summary.desk.recognized?.find(h=>h.key===b.identityKey);
    const usage=state.summary.workerUsage?.[id];
    const status = (restored?'<p>與加密備份中的「'+esc(restored.label)+'」身分相符。未自動授權或啟用排程。</p>':'')+
      (usage && isReadyBinding(b)?'<details class="inline-details"><summary>本日用量 · '+usage.used+' / '+usage.cap+' 件</summary>'+
      '<p>本機依工作件數計算。供應商額度 · '+({unknown:'未提供',available:'可用',exhausted:'已用盡'}[usage.provider]||'未提供')+
      (usage.updatedAt?' · '+fmtTime(usage.updatedAt):'')+'。不代表實際帳單。</p>'+
      '<label>每日上限<input type="number" class="text-input" min="0" max="10000" value="'+usage.cap+'"></label>'+
      '<button class="btn-secondary" data-act="save-limit" data-worker="'+esc(id)+'" data-binding="'+esc(b.bindingId)+'" data-cap="'+usage.cap+'">儲存每日上限</button></details>':'')+
      sourcePanel(id) + '<details class="inline-details profile-check"><summary>接入驗收 · <span>' +
      checks.filter(c=>c[1]).length + '</span> / 6</summary>' +
      checks.map(([label,ok],i)=>'<p>' + label + '　' + (i===3 ? '<span class="profile-state"' +
        (profileState ? '' : ' data-decode') + '>' + (profileState || '正在檢查頭像') +
        '</span>' : ok?'已取得紀錄':'待驗證') + '</p>').join('') + '</details>';
    const alias = b?.identityKey && isReadyBinding(b) ? '<details class="inline-details"><summary>工作區暱稱</summary>' +
      '<label>留白即跟隨原名，原生名稱不變<input class="text-input alias-input" maxlength="80" value="' + esc(p?.alias) + '"></label>' +
      '<button class="btn-secondary" data-act="save-alias" data-worker="' + esc(id) + '" data-binding="' + esc(b.bindingId) +
      '" data-previous="' + esc(p?.alias) + '">儲存暱稱</button></details>' : '';
    const gadget = state.summary.gadgetIdentity?.[id];
    const gadgetSync = isReadyBinding(b) ? (
      (b.isPrimary && (b.canChooseSideChat || b.sideChatOptIn) ?
        '<details class="inline-details"><summary>獨立工作對話 · '+(b.sideChatOptIn?'已開啟':'已關閉')+'</summary>'+
        '<p>新交辦各自開啟 Muse 對話，補充和修訂沿用該對話。既有排隊工作不重送。</p>'+
        '<button class="btn-secondary" data-act="side-chat" data-worker="'+esc(id)+'" data-binding="'+esc(b.bindingId)+
        '" data-next="'+(b.sideChatOptIn?'0':'1')+'">'+(b.sideChatOptIn?'停止新增獨立對話':'開啟獨立工作對話')+'</button></details>' : '')+
      '<div class="action-cluster">' +
      '<button class="btn-secondary" data-act="intake" data-worker="'+esc(id)+'" data-binding="'+esc(b.bindingId)+
        '" data-next="'+(b.intakePaused?'0':'1')+'">'+(b.intakePaused?'恢復接單':'暫停接單')+'</button>' +
      (b.intakePaused?'<span class="status-tag warm">接單已暫停，已接手工作可繼續回報</span>':'')+
      (gadget?.configured && !b.profileDisabled
        ? '<button class="btn-secondary" data-act="sync-native-profile" data-worker="' + esc(id) + '" data-bid="' + esc(b.bindingId) + '">立即同步名稱與頭像</button>'
        : '') +
      '</div>' +
      '<details class="inline-details"><summary>原生同步來源 · ' + (gadget?.configured ? '已設定官方 Gadget 憑證' : '尚未設定官方憑證') + '</summary>' +
      '<p class="muted">透過 Meta 官方 Muse Gadget API（需含 gadget.identity.read 權限的裝置配對）直接同步穩定身分、名稱與頭像。憑證僅儲存在主機本機，不會外洩至任務紀錄。</p>' +
      '<label>貼上官方 musegadget pairing.json 內容<textarea class="text-input gadget-pairing-input" rows="3" placeholder="{&quot;access_token&quot;:&quot;...&quot;,&quot;refresh_token&quot;:&quot;...&quot;,&quot;device_id&quot;:&quot;...&quot;,&quot;preferred_vm_id&quot;:&quot;...&quot;}"></textarea></label>' +
      '<div class="action-cluster"><button class="btn-secondary" data-act="save-gadget-pairing" data-worker="' + esc(id) + '">儲存憑證並同步</button>' +
      (gadget?.configured ? '<button class="btn-ghost" data-act="remove-gadget-pairing" data-worker="' + esc(id) + '">移除本機憑證</button>' : '') +
      '</div></details>'
    ) : '';
    const sync = b?.identityKey && isReadyBinding(b) ? '<button class="btn-ghost" data-act="profile-sync" data-id="' +
      esc(id) + '" data-bid="' + esc(b.bindingId) + '" data-previous="' + esc(p?.syncedAt) +
      '" data-enabled="' + (b.profileDisabled?'1':'0') + '">' +
      (b.profileDisabled?'允許下次同步原生資料':'移除此連線的同步資料並停止同步') + '</button>' : '';
    const web = webProfile(id);
    if (web) return '<p class="muted">Muse 網頁名稱 · ' + esc(web.name) +
      ' · ' + esc(fmtTime(web.importedAt)) + ' 匯入（僅供顯示）</p>' + status + gadgetSync;
    if (!p?.syncedAt) return status + gadgetSync + alias + '<p class="muted">' +
      (b?.profileDisabled?'已停止同步此連線的原生個人資料。':'尚未取得原生個人資料。') + '</p>' + sync;
    const fields = [['名稱',p.name],['形象',p.appearance],['簡介',p.description],
      ['語言',p.language],['語氣',p.tone],['個性',p.personality],['自我介紹',p.introduction]];
    return status + gadgetSync + alias + '<details class="inline-details"><summary>原生資料 · ' + fmtTime(p.syncedAt) + '</summary>' +
      fields.map(([label,value]) => '<p>' + label + '　' + esc(value || '未取得') + '</p>').join('') +
      '<p>頭像　' + (p.avatar ? '來源提供' : '未取得') + '</p>' + sync + '</details>';
  }

  const decodedProfileImages = new Set();
  function checkProfileImages(root) {
    for (const panel of root.querySelectorAll('.profile-check')) {
      const status = panel.querySelector('.profile-state[data-decode]');
      if (!status) continue;
      const image = panel.closest('.main-muse,.other-muse,.inline-row,.onboarding-stage')?.querySelector('img.avatar-svg:not(.avatar-illust)');
      const finish = ok => {
        if (!panel.isConnected) return;
        status.removeAttribute('data-decode');
        status.textContent = ok ? '已取得名稱，頭像可顯示' : '頭像無法顯示';
        if (ok) {
          const count = panel.querySelector('summary span');
          count.textContent = String(Number(count.textContent) + 1);
        }
      };
      if (!image) finish(false);
      else if (decodedProfileImages.has(image.src)) finish(true);
      else image.decode().then(() => { decodedProfileImages.add(image.src); finish(image.naturalWidth && image.naturalHeight); }, () => finish(false));
    }
  }

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmtTime(val) {
    if (val == null || val === '') return '—';
    const raw = (typeof val === 'object') ? (val.due ?? val.at ?? '') : val;
    if (raw == null || raw === '') return '—';
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return String(raw);
    return d.toLocaleString('zh-TW', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  function fmtTimeShort(val) {
    if (val == null || val === '') return '—';
    const raw = (typeof val === 'object') ? (val.due ?? val.at ?? '') : val;
    if (raw == null || raw === '') return '—';
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return String(raw);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function normSearch(s) {
    return String(s || '')
      .replace(/[！-～]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
      .replace(/臺/g, '台').replace(/　/g, ' ').toLowerCase().trim();
  }

  const PAIR_KEY = 'omnimuse_owner_pair_id';
  const THEME_KEY = 'omnimuse_owner_theme';
  const REQ_KEY = 'omnimuse_owner_pending_req';

  const state = {
    loading: true,
    error: '',
    toast: '',
    toastTimer: null,
    theme: (function() {
      try {
        const saved = localStorage.getItem(THEME_KEY);
        return ['warm', 'glass', 'light', 'dark'].includes(saved) ? saved : 'warm';
      } catch { return 'warm'; }
    })(),
    tab: 'home', // home | tasks | artifacts | muse
    composerOpen: false,
    brainDrawer: null, // null | { kind: 'soul'|'memory'|'agents'|'backups'|'learn', filePath, backupId, fileContent, updatePreview, learnTitle, learnDetail, learnSourceTaskId, learnSourceTitle }
    brainData: null,
    brainSyncing: false,
    noticeFilter: 'all',
    sheet: null, // null | notif | desk | add-muse | pair-wizard | new-room | new-routine
    mobileDetail: null, // null | task | artifact | room
    searchOpen: false,
    searchQuery: '',
    searchFilters: { type: 'all', recent7d: false, worker: 'all' },
    alerts: [],

    // Live backend snapshots
    summary: null,
    tasks: [],
    library: { versions: {}, last: null, stale: [], deferred: {}, notices: [] },
    routines: [],
    membersData: null,
    events: [],

    // Onboarding
    onboardingDismissed: false,
    onboardChoice: 'own',
    onboardStep: 1,
    choosingConnection: false,

    // Active pairing wizard (never stores one-time instruction in storage)
    activePair: null, // { workerId, workerLabel, bindingId, setupInstruction, expiresAt, doorbellEmail }
    teamInstruction: '',

    // Composer state (drafts strictly isolated per [targetKey, bindingId])
    composer: {
      verb: 'dispatch', // dispatch | ask | search
      target: '', // '' means auto-select primary
      drafts: {}, // key -> { text, project, once, onceField, privateOnly, reference, requestId }
      priorDrafts: {}, // workerId -> { bindingId, text } when rebound
      deskPreview: null,
      deskPreviewKey: '',
      lastNote: '',
      submitting: false
    },

    // Decision reply drafts & conflict preservation
    replyDrafts: {}, // task + attempt + request -> { option, text, conflict }

    // Selections for Tasks / Artifacts / Rooms
    taskFilter: 'all', // all | attention | active | done
    selectedTaskId: null,
    selectedRoomId: null,
    selectedAttemptId: null,
    openedResults: [],
    compareMode: 'lines', artifactFilter:'all', focusReading:false,
    artifactSubView: 'read', // read | diff | share
    selectedSegments: {}, // attemptId -> Set<number>
    addDraft: {},
    revisionTargets: {}, revisionDrafts: {}, // attemptId -> string
    stopConfirmDrafts: {}, // taskId -> { confirmed: false, uncertain: true, shareable: false }
    roomDrafts: new Map(),
    roomDraft: { project: '', topic: '', host: '', speakers: [], guests: [], budget: 5, version: null, lines: [], confirmShare: false },
    roomNoteDraft: '',
    roomDecisionDrafts: {}, // responseId -> { decision, reason }
    routineDraft: { name: '', prompt: '', target: '', time: '09:00', timeZone: 'Asia/Taipei' },
    reminderDraft: {label:'',due:''},
    preferences: (function(){
      try {return JSON.parse(localStorage.getItem('omnimuse-appearance')) || {};} catch {return {};}
    })(),
    syncedDrafts:null, planNotes: {}, runRequests: {}, supplements: {}, roomNotes: {},
    deskForm: {
      mode: 'normal',
      ruleWorker: '', ruleScope: 'personal', ruleProject: '', ruleField: '格式', ruleValue: '', ruleDays: 30,
      planProject: '', planTitle: '', planSteps: '',
      backupSecret: '', restoreSecret: '', restoreFile: null
    }
  };

  function applyTheme() {
    document.documentElement.dataset.columns = state.preferences.columns || 'balanced';
    document.documentElement.dataset.accent = state.preferences.accent || 'gold';
    document.documentElement.dataset.surface = state.preferences.surface || 'plain';
    const theme = ['warm', 'glass', 'light', 'dark'].includes(state.theme) ? state.theme : 'warm';
    document.documentElement.setAttribute('data-theme', theme);
  }

  function showToast(msg) {
    state.toast = msg;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    renderToastOnly();
    state.toastTimer = setTimeout(() => { state.toast = ''; renderToastOnly(); }, 2400);
  }

  function pushAlert(title, detail, kind, taskId, key) {
    state.alerts = [{ id: String(Date.now()) + Math.random(), title, detail: detail || '', kind: kind || 'warn', taskId: taskId || null, key: key || null }, ...state.alerts].slice(0, 2);
    render();
  }

  async function api(path, opts) {
    const init = Object.assign({ headers: {} }, opts || {});
    if (init.body && (path === '/desk' || path === '/transfer') && init.body.action !== 'preview') {
      init.body = { ...init.body, revision: state.renderedDeskRevision };
    }
    if (init.body && typeof init.body !== 'string') {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(init.body);
    }
    const res = await fetch('/operator/api' + path, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || ('HTTP ' + res.status));
      err.status = res.status;
      err.code = data.error || 'request-failed';
      err.data = data;
      throw err;
    }
    return data;
  }

  // Helpers over real backend data
  function primaryId() {
    return state.summary?.primaryWorkerId || 'omi';
  }
  function bindings() {
    return state.summary?.nativeBindings || [];
  }
  function activeBinding(workerId) {
    return bindings().find(b => b.workerId === workerId && b.status !== 'revoked') || null;
  }
  function isReadyBinding(b) {
    return !!(b && b.ownerMemberId === 'owner' && b.status === 'ready' && b.backgroundReplyVerified === true);
  }
  function contactAgeMin(b) {
    const t = Date.parse(b?.lastSignalAt || b?.lastPollAt || '');
    return Number.isNaN(t) ? Infinity : (Date.now() - t) / 60000;
  }
  function connectionLabel(b) {
    if (!isReadyBinding(b)) return '尚未連接';
    if (b.intakePaused) return '接單已暫停';
    const age = contactAgeMin(b);
    if (age > 120) return '近期無回報';
    if (age > 30) return '待回報';
    return b.sideChatEnabled ? '獨立對話' : b.waitingForPoll ? '等待查收' : '在線';
  }
  function isLiveBinding(b) {
    return !!(isReadyBinding(b) && !b.intakePaused && b.recentContact && (b.sideChatEnabled || !b.waitingForPoll));
  }
  function ownWorkers() {
    const map = state.summary?.workers || {};
    return Object.values(map).filter(w => (w.ownerMemberId || 'owner') === 'owner' && w.channel !== 't3' && !w.revoked);
  }
  function assistantIds() {
    const pid = primaryId();
    return [pid, ...ownWorkers().filter(w => w.id !== pid && activeBinding(w.id)).map(w => w.id)];
  }
  function lentWorkers() {
    const map = state.summary?.workers || {};
    const accessible = new Set(state.summary?.accessibleWorkerIds || []);
    return Object.values(map).filter(w => (w.ownerMemberId || 'owner') !== 'owner' && accessible.has(w.id));
  }
  function workerLabel(id) {
    if (!id) return '未指定';
    if (id === primaryId()) return 'Omi';
    const w = state.summary?.workers?.[id];
    const profile = profileFor(id);
    if (profile?.alias) return profile.alias;
    if (profile?.name) return profile.name;
    const web = webProfile(id);
    if (web) return web.alias;
    if (w?.label) return w.label;
    return id === primaryId() ? '主助理' : id;
  }
  function ownRootTasks() {
    return (state.tasks || []).filter(t => !t.redacted && (t.ownerMemberId || 'owner') === 'owner' && !t.teamRoot && !t.roomReview);
  }
  let deliveriesCache = null;
  function allDeliveries() {
    if (deliveriesCache && deliveriesCache.tasks === state.tasks && deliveriesCache.library === state.library) return deliveriesCache.value;
    const out = [];
    for (const task of ownRootTasks()) {
      const doneAttempts = (task.attempts || []).filter(a => a.status === 'done' && a.summary && a.summary.trim());
      doneAttempts.forEach((a, idx) => {
        const meta = state.library?.versions?.[a.attemptId] || null;
        out.push({ task, attempt: a, versionNum: meta?.number || (idx + 1), meta, isCurrent: a.attemptId === task.currentAttemptId });
      });
    }
    out.sort((x, y) => Date.parse(y.attempt.updatedAt) - Date.parse(x.attempt.updatedAt));
    deliveriesCache = { tasks: state.tasks, library: state.library, value: out };
    return out;
  }
  function pendingQuestions() {
    const qs = state.summary?.attention?.questions || [];
    const deferred = state.library?.deferred || {};
    return qs.map(q => {
      const qKey = JSON.stringify([q.taskId, q.attemptId, q.requestId]);
      return { ...q, qKey, deferredUntil: deferred[qKey] || null, wake: !!state.library?.wake?.[qKey] };
    });
  }
  function selectRoomDraft(version=null,lines=[],project='') {
    const previous=state.roomDraft;
    const key=JSON.stringify([version,lines]);
    const priorKey=JSON.stringify([previous.version,previous.lines]);
    state.roomDrafts.set(priorKey,previous);
    state.roomDraft = state.roomDrafts.get(key) || {
      version,lines,project,topic:version?'請審閱以下選定段落。':'',host:primaryId(),speakers:[],guests:[],budget:5
    };
    state.roomDraft.confirmShare=false;
  }

  function roomRecipients() {
    const rd = state.roomDraft;
    return JSON.stringify([[rd.host, ...rd.speakers].map(id => activeBinding(id)?.bindingId),
      rd.guests.map(id => state.membersData?.members?.find(m => m.memberId === id && m.status === 'active')?.memberId)]);
  }

  function activeDecisions() {
    return pendingQuestions().filter(q => !q.deferredUntil)
      .sort((a,b) => Number(b.taskId === state.focusQuestion) - Number(a.taskId === state.focusQuestion));
  }
  function deferredDecisions() {
    return pendingQuestions().filter(q => !!q.deferredUntil);
  }
  function needsOnboarding() {
    if (state.onboardingDismissed || !state.summary) return false;
    if (state.onboardStep === 3 && state.activePair?.workerId === primaryId()) return true;
    const hasReady = bindings().some(b => isReadyBinding(b));
    const hasTasks = ownRootTasks().length > 0;
    return !hasReady && !hasTasks;
  }

  function resolveComposerTarget() {
    const pid = primaryId();
    const t = state.composer.target || 'to:' + pid;
    if (t === 'team:smart' || t === 'team:project') {
      const pb = activeBinding(pid);
      return {
        key: t,
        mode: t === 'team:project' ? 'project' : 'smart',
        workerId: pid,
        bindingId: pb?.bindingId || null,
        label: t === 'team:project' ? '拆解與驗證（雙助理核對）' : workerLabel(pid) + ' 智慧分工',
        isLent: false,
        binding: pb
      };
    }
    const wid = t.startsWith('to:') ? t.slice(3) : pid;
    const w = state.summary?.workers?.[wid] || { id: wid, label: workerLabel(wid), ownerMemberId: 'owner' };
    const isLent = (w.ownerMemberId || 'owner') !== 'owner';
    const b = activeBinding(w.id);
    const wName = workerLabel(w.id);
    const directLabel = w.id === pid
      ? (wName === '主助理' ? '主助理統整' : ('主助理：' + wName))
      : (isLent ? '借用：' : '指定：') + wName;
    return {
      key: 'to:' + w.id,
      mode: 'direct',
      workerId: w.id,
      bindingId: b?.bindingId || null,
      label: directLabel,
      isLent,
      binding: b
    };
  }

  function currentDraftKey() {
    const info = resolveComposerTarget();
    const context = state.composer.verb === 'dispatch' && state.derivedDraft?.target === info.key &&
      state.derivedDraft.binding === info.bindingId ? state.derivedDraft.key : '';
    return JSON.stringify([info.key, info.bindingId || 'none', state.composer.verb,context]);
  }

  function previewKeyFor(draft) {
    return JSON.stringify([currentDraftKey(), draft.project, draft.onceField, draft.once, !!draft.includeDecisions]);
  }

  function getDraft(key) {
    const k = key || currentDraftKey();
    if (!state.composer.drafts[k]) {
      state.composer.drafts[k] = {
        text: '', project: '', once: '', onceField: '格式',
        privateOnly: false, reference: '', requestId: ''
      };
    }
    return state.composer.drafts[k];
  }

  function draftShelf(target,draft) {
    if (target.mode!=='direct' || target.isLent || !target.bindingId || draft.sourceVersion || state.derivedDraft) return '';
    const snapshots = state.syncedDrafts?.key===JSON.stringify([currentDraftKey(),draft.project.trim()]) ?
      state.syncedDrafts.items : [];
    return '<details class="inline-details" id="draft-shelf"><summary>跨裝置草稿</summary>' +
      '<p>只在主機保存交辦文字、指定助理、分享限制與專案，7 天內可取回。每次另存，不含附加資料，不會送出。</p>' +
      '<button class="btn-secondary" data-act="save-draft">另存到本人工作區</button>' +
      '<button class="btn-ghost" data-act="list-drafts">讀取同助理和專案的草稿</button>' +
      '<div id="draft-list">' + snapshots.map(d=>'<div class="decision-facts"><strong>' + fmtTime(d.at) +
        (d.privateOnly?' · 禁止轉交':' · 依原分享設定') + '</strong><p class="reading">' + esc(d.text) + '</p>' +
        '<button class="btn-secondary" data-act="load-draft" data-id="' + esc(d.id) + '">填入空白草稿</button>' +
        '<button class="btn-ghost" data-act="remove-draft" data-id="' + esc(d.id) + '">移除這份</button></div>').join('') +
      '</div></details>';
  }

  function detectReboundDrafts() {
    for (const w of ownWorkers()) {
      const b = activeBinding(w.id);
      const curBid = b?.bindingId || 'none';
      const targetKey = 'to:' + w.id;
      for (const [k, d] of Object.entries(state.composer.drafts)) {
        if (!d.text || !d.text.trim()) continue;
        try {
          const [tk, bid, verb] = JSON.parse(k);
          if (verb==='dispatch' && tk===targetKey && bid===curBid && !isLiveBinding(b))
            d.needsConfirmation=true;
          if (tk === targetKey && bid !== curBid && bid !== 'none') {
            state.composer.priorDrafts[w.id] = { bindingId: bid, text: d.text };
          }
        } catch {}
      }
    }
  }

  let lastRefresh=0;
  let lastApplied=0;
  async function refreshAll(silent) {
    const seq=++lastRefresh;
    try {
      const [status, tasksRes, routinesRes, membersRes, eventsRes] = await Promise.all([
        api('/status'),
        api('/tasks'),
        api('/routines'),
        api('/members'),
        api('/events?limit=40')
      ]);
      if (seq<lastApplied) return;
      lastApplied=seq;
      const sigSource = JSON.stringify([status, tasksRes, routinesRes, membersRes, eventsRes]);
      let sig = sigSource.length;
      for (let i = 0; i < sigSource.length; i++) sig = (sig * 31 + sigSource.charCodeAt(i)) | 0;
      const unchanged = silent && state.summary && sig === state.lastRefreshSig && Date.now() - (state.lastRenderAt || 0) < 60000;
      state.lastRefreshSig = sig;
      const priorQuestions = pendingQuestions().map(q => q.qKey);
      const priorKey = state.summary ? currentDraftKey() : null;
      const priorLive = state.summary && isLiveBinding(resolveComposerTarget().binding);
      const oldPrimary=primaryId();
      const oldBinding=activeBinding(oldPrimary)?.bindingId;
      const priorRecipients = state.sheet === 'new-room' ? roomRecipients() : '';
      if (document.querySelector('.source-panel[open], .conversation-check[open]') &&
          (state.summary?.desk?.mode!==status.desk?.mode || JSON.stringify(state.summary?.sourceReaders)!==JSON.stringify(status.sourceReaders)))
        silent=false;
      state.summary = status;
      state.brainData = status.brain;
      if (state.brainDrawer && (!status.brain || status.desk?.mode!==state.brainDrawer.mode)) {
        state.brainDrawer=null;
        silent=false;
      }
      for (const panel of document.querySelectorAll('.source-panel[open]')) {
        const b=activeBinding(panel.dataset.worker);
        if (!isReadyBinding(b) || b.bindingId!==panel.dataset.bid || b.profileDisabled) {
          clearSource(panel);
          silent=false;
        }
      }
      for (const panel of document.querySelectorAll('.conversation-check[open]')) {
        const b=activeBinding(panel.dataset.worker);
        if (!isReadyBinding(b) || b.bindingId!==panel.dataset.bid || b.profileDisabled || !b.identityKey) {
          clearConversation(panel);
          silent=false;
        }
      }
      if (oldPrimary!==primaryId() || oldBinding!==activeBinding(primaryId())?.bindingId) {
        state.teamInstruction='';
        state.brainDrawer=null;
        if (oldPrimary!==primaryId() && !state.composer.target && state.composer.drafts[priorKey]?.text)
          state.composer.target='to:'+oldPrimary;
        silent=false;
      }
      const priorStatus = new Map((state.tasks || []).map(t => [t.taskId, t.status]));
      state.tasks = tasksRes.tasks || [];
      const pb = activeBinding(primaryId());
      state.alerts = state.alerts.filter(a => !(a.key === 'pairing' && isReadyBinding(pb) && pb.identityKey));
      state.alerts = state.alerts.filter(a => !a.taskId ||
        !state.tasks.some(t => t.taskId === a.taskId && ['done','blocked','failed','stopped','cancelled'].includes(t.status)));
      const justDone = state.tasks.filter(t => t.status === 'done' && priorStatus.has(t.taskId) && priorStatus.get(t.taskId) !== 'done');
      if (justDone.length) showToast('已交件：' + justDone.map(t => t.title).join('、'));
      if (document.querySelector('.source-links') &&
          JSON.stringify(state.library?.links)!==JSON.stringify(tasksRes.library?.links)) silent=false;
      state.library = tasksRes.library || state.library;
      state.routines = routinesRes.routines || [];
      state.membersData = membersRes;
      if (priorQuestions.some(key => state.replyDrafts[key] && !pendingQuestions().some(q => q.qKey === key))) silent = false;
      if (state.sheet === 'pair-wizard' || state.sheet === 'new-room' && state.roomDraft.version &&
          !allDeliveries().some(d => d.meta?.id === state.roomDraft.version && d.isCurrent)) silent = false;
      if (state.sheet === 'new-room' && priorRecipients !== roomRecipients()) {
        state.roomDraft.confirmShare = false;
        silent = false;
      }
      if (state.syncedDrafts && (priorKey!==currentDraftKey() || ['project','fresh'].includes(status.desk?.mode) &&
          (status.desk.mode==='fresh' || !getDraft().project.trim()))) {
        state.syncedDrafts=null;
        silent=false;
      }
      if (priorKey && priorKey !== currentDraftKey()) {
        state.composer.deskPreview = null;
        silent = false;
      }
      state.events = eventsRes.events || [];
      state.loading = false;
      state.error = '';

      if (status.desk?.mode && state.sheet !== 'desk') state.deskForm.mode = status.desk.mode;
      detectReboundDrafts();

      // Restore unfinished pairing from sessionStorage (only bindingId, never secret instruction)
      if (!state.activePair) {
        try {
          const savedPairId = sessionStorage.getItem(PAIR_KEY);
          if (savedPairId) {
            const b = bindings().find(x => x.bindingId === savedPairId && x.status !== 'revoked' && x.ownerMemberId === 'owner');
            if (b && !isReadyBinding(b)) {
              state.activePair = {
                workerId: b.workerId, workerLabel: workerLabel(b.workerId),
                bindingId: b.bindingId, setupInstruction: '', expiresAt: b.ticketExpiresAt,
                doorbellEmail: b.doorbellEmail || ''
              };
              state.onboardStep = 2;
            } else {
              sessionStorage.removeItem(PAIR_KEY);
            }
          }
        } catch {}
      } else {
        const livePair = bindings().find(x => x.bindingId === state.activePair.bindingId);
        if (livePair && isReadyBinding(livePair)) {
          try { sessionStorage.removeItem(PAIR_KEY); } catch {}
          if (needsOnboarding() || state.onboardStep === 2) state.onboardStep = 3;
        }
      }

      if (!state.selectedTaskId && ownRootTasks().length) state.selectedTaskId = ownRootTasks()[0].taskId;
      const dels = allDeliveries();
      if (!state.selectedAttemptId && dels.length) state.selectedAttemptId = dels[0].attempt.attemptId;

      if (!state.sheet && priorLive !== isLiveBinding(resolveComposerTarget().binding)) silent = false;
      if (unchanged) { /* 資料未變更且 60 秒內已渲染：跳過全頁重渲染，時間標籤最多延遲 60 秒 */ }
      else if (!silent) render();
      else {
        const ae = document.activeElement;
        const typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA');
        if (!document.hidden && !typing && !state.sheet && !document.querySelector('details[open]')) render();
        else if (resumeIntent()) showLocalSuggestion();
      }
    } catch (err) {
      if (seq<lastApplied) return;
      lastApplied=seq;
      state.loading = false;
      state.error = err.message || '無法連線工作區主機';
      render();
    }
  }

  function isPhone() {
    return window.innerWidth < 700;
  }

  function taskStatusLabel(t) {
    const cur = (t.attempts || []).find(a => a.attemptId === t.currentAttemptId);
    if (cur?.stopState === 'stop_requested' || cur?.stopState === 'stop_unknown') return '停止確認中';
    if (t.status === 'waiting_input') return '等你回覆';
    if (t.status === 'in_progress') return cur?.externalRef?.claimedAt && !cur.summary ? '已接單' : '執行中';
    if (t.status === 'queued' || t.status === 'dispatched') return '排隊中';
    if (t.status === 'done') return '已交件';
    if (t.status === 'blocked') return '受阻待處理';
    if (t.status === 'stopped' || t.status === 'cancelled') return '已停止';
    if (t.status === 'failed') return '失敗';
    return t.status || '處理中';
  }

  function fmtElapsed(t) {
    const start = +new Date(t.createdAt || t.updatedAt);
    if (!start) return '';
    const active = ['queued','dispatched','in_progress','waiting_input'].includes(t.status);
    const end = active ? Date.now() : +new Date(t.updatedAt || t.createdAt);
    const sec = Math.max(0, Math.round((end - start) / 1000));
    const label = sec < 60 ? sec + ' 秒' : sec < 3600 ? Math.floor(sec/60) + ' 分 ' + (sec%60) + ' 秒'
      : Math.floor(sec/3600) + ' 小時 ' + Math.floor((sec%3600)/60) + ' 分';
    return (active ? '已等 ' : '耗時 ') + label;
  }

  function stageIndexOf(t) {
    const cur = (t.attempts || []).find(a => a.attemptId === t.currentAttemptId);
    if (t.status === 'done') return 4;
    if (t.status === 'waiting_input') return 3;
    if (t.status === 'in_progress') return cur?.summary ? 2 : 1;
    return 0;
  }

  // ==================== VIEW: ONBOARDING ====================
  function noticeDevice() {
    try {
      let id=localStorage.getItem('omnimuse-notice-device');
      if (!id) {
        id=crypto.randomUUID();
        localStorage.setItem('omnimuse-notice-device',id);
      }
      return id;
    } catch { return null; }
  }

  function localNoticeCount() {
    return state.library.noticeDevice && state.library.noticeDevice!==noticeDevice() ? 0 :
      noticeBadge(state.library.notices || [],state.preferences.notifications);
  }

  function renderOnboarding() {
    const pid = primaryId();
    const b = activeBinding(pid);
    const pair = state.activePair;
    const isPairedReady = isReadyBinding(b);
    const step = isPairedReady ? 3 : state.choosingConnection ? 1 : (pair || b) ? 2 : state.onboardStep;

    let body = '';
    if (step === 1) {
      const own = state.onboardChoice === 'own';
      const explore = state.onboardChoice === 'explore';
      body = '<h1>從哪裡開始？</h1>' +
        '<div class="start-choices" role="group" aria-label="選擇開始方式">' +
        [['own','連接自己的 Muse','把任務交給助理，在這裡看成果。'],
         ['friend','我有朋友的邀請','使用朋友分享的工作區。'],
         ['explore','先逛逛工作區','不配對、不建立任務。']].map(([key,label,note]) =>
          '<button type="button" class="choice-option" data-act="onboard-choice" data-val="'+key+
          '" aria-pressed="'+(state.onboardChoice===key)+'"><strong>'+label+'</strong><span>'+note+'</span></button>'
        ).join('') + '</div>';
      if (own) {
        body += '<p class="start-note">在自己的 Muse 私人對話貼上一次性指令，再按 Connect 授權。配對不會匯入舊對話、作品或附件。</p>' +
          (b || pair ? '<button class="btn-primary" data-act="resume-connection">繼續檢查連線</button>' :
            '<button class="btn-primary" data-act="start-primary-pair">取得連接指令</button>');
      } else if (explore) {
        body += '<p class="start-note">想開始交辦時，從首頁選「連接助理」。</p>' +
          '<button class="btn-primary" data-act="dismiss-onboarding">進入空白工作區</button>';
      } else {
        body += '<p class="start-note">請在這台裝置開啟朋友傳給你的邀請連結。若已有邀請碼，請前往朋友入口輸入。本版僅開放借用授權，無法借用接單。</p>' +
          '<div class="decision-facts">朋友入口 <code>'+esc(state.membersData?.memberPortalUrl || '/app')+'</code></div>';
      }
    } else if (step === 2) {
      const curB = b || bindings().find(x => x.bindingId === pair?.bindingId);
      const hasInstr = !!(pair && pair.setupInstruction && pair.bindingId === curB?.bindingId);
      const expired = pair?.expiresAt && Date.parse(pair.expiresAt) <= Date.now();
      body = '<div class="action-cluster my-sm"><button type="button" class="btn-ghost" data-act="onboard-back">' + ICONS.back + '返回選擇方式</button></div>' +
        '<h1>' + (curB?.paired ? '等待助理回應' : '連接自己的 Muse') + '</h1>' +
        '<div class="pair-progress" role="status"><span>'+(curB?.paired?'✓ 已授權':'1　等待授權')+
        '</span><span>'+(curB?.paired?'2　正在確認背景回應':'2　確認背景回應')+'</span></div>' +
        (curB?.paired
          ? '<p class="start-note">身分授權已完成，不用再貼指令。請確認 Muse 已開啟背景回應。收到訊號後，這裡會自動更新。</p>' +
            '<button class="btn-primary" data-act="refresh">檢查連線進度</button>'
          : '<p class="start-note">複製指令，貼到你本人的 Muse 私人對話，按 Connect 授權後回到這裡。請勿轉傳指令。</p>' +
          (hasInstr && !expired
          ? '<label class="field-label mt-md">一次性連接指令（僅此頁面顯示）<textarea class="composer-textarea" readonly rows="5" id="onboard-instr">' + esc(pair.setupInstruction) + '</textarea></label>' +
            '<div class="action-cluster mt-md">' +
              '<button type="button" class="btn-primary" data-act="copy-pair-instr">複製連接指令</button>' +
              '<button type="button" class="btn-secondary" data-act="refresh">檢查連線進度</button>' +
            '</div>'
          : '<div class="alert-banner"><div class="alert-body"><strong>' + (expired ? '一次性指令已過期' : '已恢復配對進度，一次性指令未存於瀏覽器') + '</strong><p>若尚未在原對話貼上，請重新產生指令（舊指令將自動失效）。</p></div></div>' +
            '<div class="action-cluster mt-md">' +
              '<button type="button" class="btn-primary" data-act="renew-pair-instr">重新產生連接指令</button>' +
              '<button type="button" class="btn-secondary" data-act="refresh">檢查連線進度</button>' +
            '</div>'));
    } else {
      body = '<div class="inline-row my-md">' + portrait(pid, true) +
          '<div><h1>' + esc(workerLabel(pid)) + '已連線</h1><p class="muted">已收到背景回應</p></div></div>' +
        (profileFor(pid)?.introduction ? '<blockquote class="reading native-intro">' +
          esc(profileFor(pid).introduction) + '</blockquote>' : '') +
        '<p class="start-note">先試寫一份交辦，確認內容後再送出。你可以在任務中查看接單與交件進度。</p>' +
        '<div class="action-cluster mt-lg">' +
          '<button type="button" class="btn-primary" data-act="finish-onboarding">進入工作區</button>' +
          '<button type="button" class="btn-secondary" data-act="finish-onboarding-sample">' + (getDraft().text.trim() ? '繼續編輯草稿' : '試寫第一份交辦') + '</button>' +
        '</div><div class="connection-details"><h2>連線與用量</h2>' + profileDetails(pid) + '</div>';
    }

    return '<div class="onboarding-stage">' +
      '<div class="head-bar">' +
        '<div class="head-brand">' + BRAND_MARK + '<span>OmniMuse 首次接入</span></div>' +
        '<div class="action-cluster"><span class="status-tag neutral">步驟 ' + step + ' / 3</span><button type="button" class="icon-btn" data-act="toggle-theme" aria-label="切換深淺色">' + ICONS.theme + '</button></div>' +
      '</div>' +
      (step === 1 && (!state.preferences.art || state.preferences.art === 'studio')
        ? '<img class="studio-scene" src="/operator/api/art/omi-studio.jpg" alt="">' : '') +
      body +
    '</div>';
  }

  // ==================== VIEW: GLOBAL SEARCH PANEL ====================
  function renderSearchPanel() {
    if (!state.searchOpen) return '';
    const q = state.searchQuery;
    const f = state.searchFilters;
    const rows = [];
    function insert(kind, item, title, worker, project, time, fields, active=false) {
      const names = worker ? [workerLabel(worker),profileFor(worker)?.name,webProfile(worker)?.name,
        state.summary.workers[worker]?.label].filter(Boolean) : [];
      const data = {標題:title, ...fields, 助理:names.join(' '),專案:project};
      rows.push({kind,item,title,worker,project,time,fields:data,content:Object.values(data).join(' '),active});
    }
    for (const d of allDeliveries()) insert('artifacts',d,d.task.title,d.attempt.worker,d.task.project,d.attempt.updatedAt,
      {交件:d.attempt.summary,修訂:d.attempt.revisionFeedback,
       附件:(d.attempt.attachments||[]).map(a=>[a.name,a.mime,a.previewText].join(' ')).join(' ')});
    for (const t of ownRootTasks()) {
      const a = t.attempts.find(a => a.attemptId === t.currentAttemptId);
      insert('tasks',t,t.title,a?.worker,t.project,t.updatedAt,{委託:t.prompt,
        修訂:t.revisions?.map(r=>r.feedback).join(' '),決定:t.answeredQuestions?.map(a=>a.answer).join(' ')},
        !['done','cancelled','stopped'].includes(t.status));
    }
    for (const r of state.routines) if (r.ownerMemberId === 'owner')
      insert('routines',r,r.name,r.requestedTarget,r.project,r.updatedAt,{指示:r.prompt});
    for (const ref of state.summary.desk?.references || []) if (!ref.issue)
      insert('references',ref,ref.title,ref.workerId,ref.project,ref.created,{正式參考:ref.value});
    for (const plan of state.summary.desk?.plans || [])
      insert('projects',plan,plan.title,null,plan.project,null,{里程碑:plan.steps.map(s=>s.title).join(' '),決定:plan.notes.map(n=>n.value).join(' ')});
    for (const w of ownWorkers()) insert('workers',w,workerLabel(w.id),w.id,'',profileFor(w.id)?.syncedAt,{專長:w.specialty});
    const {matches,tags} = searchOwnerRows(rows,q,f);
    const hits = new Map(matches.map(m=>[m.item,m]));
    const byKind = kind => matches.filter(m=>m.kind===kind).map(m=>m.item);
    const dels = byKind('artifacts'), matchedTasks = byKind('tasks'), matchedRoutines = byKind('routines');
    const extra = matches.filter(m=>['references','projects','workers'].includes(m.kind));
    const projects = [...new Set(rows.map(r=>r.project).filter(Boolean))];
    const condition = (field,value,label,selected) => '<button class="pill-btn" data-act="search-condition" data-field="' + field +
      '" data-val="' + esc(value) + '" aria-pressed="' + selected + '">' + esc(label) + (selected ? ' ×' : '') + '</button>';
    let resultsHtml = '';
    if (!matches.length) {
      resultsHtml = '<div class="decision-facts mt-md"><strong>找不到符合「' + esc(q) + '」的本機紀錄</strong><div>已保留你的輸入。可移除條件再試，或切到首頁「交辦追蹤」建立新工作（搜尋不會建單）。</div></div>';
    } else {
      resultsHtml = '<div class="flat-list mt-md">';
      for (const d of dels) {
        const adopted = d.meta?.adopted ? '已採用' : (d.isCurrent ? '最新版' : '先前版本');
        const snippet = '本機交件 · ' + (hits.get(d).where || '內容') + ' · ' +
          (hits.get(d).where === '標題' ? d.attempt.summary.slice(0,88) : hits.get(d).snippet);
        resultsHtml += '<div class="flat-row row-start">' +
          '<div class="row-main">' +
            '<strong>' + esc(d.task.title) + ' <span class="status-tag">成果 v' + d.versionNum + ' · ' + adopted + '</span></strong>' +
            '<small>' + portrait(d.attempt.worker,false) + esc(workerLabel(d.attempt.worker)) + ' · ' + fmtTime(d.attempt.updatedAt) + ' · ' + esc(snippet) + '</small>' +
          '</div>' +
          '<div class="action-cluster">' +
            '<button type="button" class="btn-primary" data-act="open-artifact" data-attempt="' + esc(d.attempt.attemptId) + '">繼續閱讀</button>' +
            '<button type="button" class="btn-secondary" data-act="artifact-modify" data-attempt="' + esc(d.attempt.attemptId) + '">修改（產新版）</button>' +
            '<button type="button" class="btn-secondary" data-act="artifact-branch" data-attempt="' + esc(d.attempt.attemptId) + '">另開（引用原件）</button>' +
            '<button type="button" class="btn-secondary" data-act="artifact-copy" data-attempt="' + esc(d.attempt.attemptId) + '">複製（僅帶設定）</button>' +
          '</div>' +
        '</div>';
      }
      for (const t of matchedTasks) {
        resultsHtml += '<div class="flat-row row-wrap">' +
          '<div class="row-main">' +
            '<strong>' + esc(t.title) + ' <span class="status-tag neutral">主任務 · ' + esc(taskStatusLabel(t)) + '</span></strong>' +
            '<small>' + esc(t.project ? '專案：' + t.project + ' · ' : '') + fmtTime(t.updatedAt) + ' · ' + esc(hits.get(t).where || '本機紀錄') + '</small>' +
          '</div>' +
          '<button type="button" class="btn-secondary" data-act="open-task" data-task="' + esc(t.taskId) + '">開啟任務時間軸</button>' +
        '</div>';
      }
      for (const r of matchedRoutines) {
        resultsHtml += '<div class="flat-row row-wrap">' +
          '<div class="row-main">' +
            '<strong>' + esc(r.name) + ' <span class="status-tag neutral">排程</span></strong>' +
            '<small>' + esc(r.scheduleLabel || '') + '</small>' +
          '</div>' +
          '<button type="button" class="btn-secondary" data-act="go-tab" data-tab="tasks">前往排程</button>' +
        '</div>';
      }
      for (const m of extra) {
        const worker = m.kind === 'workers';
        resultsHtml += '<div class="flat-row row-wrap"><div class="row-main"><strong>' + esc(m.title) +
          '</strong><small>' + (worker?'助理':m.kind==='projects'?'長期計畫':'正式參考') + ' · ' + esc(m.project || m.where) +
          '</small></div><button class="btn-secondary" data-act="search-open" data-kind="' + m.kind +
          '" data-id="' + esc(m.item.id) + '">開啟</button></div>';
      }
      resultsHtml += '</div>';
    }

    return '<section class="search-panel" aria-label="全域工作區搜尋">' +
      '<div class="search-input-bar">' +
        '<span class="search-symbol">' + ICONS.search + '</span><input id="global-search-input" class="search-input" type="search" placeholder="搜尋任務、成果或排程" value="' + esc(q) + '" aria-label="搜尋任務與成果">' +
        '<button type="button" class="btn-ghost" data-act="close-search">收起搜尋</button>' +
      '</div>' +
      '<div class="chip-row">' +
        '<span class="muted">搜尋不建單、不耗助理額度 · 條件：</span>' +
        '<button type="button" class="pill-btn" data-act="search-filter-type" data-val="all" aria-pressed="' + (f.type === 'all') + '">全部</button>' +
        '<button type="button" class="pill-btn" data-act="search-filter-type" data-val="artifacts" aria-pressed="' + (f.type === 'artifacts') + '">只看成果</button>' +
        '<button type="button" class="pill-btn" data-act="search-filter-type" data-val="tasks" aria-pressed="' + (f.type === 'tasks') + '">只看任務</button>' +
        '<button type="button" class="pill-btn" data-act="search-filter-7d" aria-pressed="' + f.recent7d + '">' + (f.recent7d ? '時間：近 7 天 ×' : '＋近 7 天') + '</button>' +
      '</div>' +
        '<div class="chip-row">' + tags.map(tag => condition('tag',tag,tag,true)).join('') +
      [['routines','排程'],['workers','助理'],['references','知識庫'],['projects','計畫']].map(([key,label]) =>
        condition('type',key,label,f.type===key)).join('') + '</div>' +
      '<details class="inline-details"><summary>專案與助理 · ' + esc(f.project || '所有專案') + ' · ' +
        esc(f.worker === 'all' ? '所有助理' : workerLabel(f.worker)) + '</summary><div class="chip-row">' +
        projects.map(p=>condition('project',p,p,f.project===p)).join('') +
        ownWorkers().map(w=>condition('worker',w.id,workerLabel(w.id),f.worker===w.id)).join('') + '</div></details>' +
      '<p class="muted">搜尋可存取的本機資料。原生對話及未匯入附件未納入。</p>' +
      resultsHtml +
    '</section>';
  }

  // ==================== VIEW: HOME (TAB 1) ====================
  function personalSettings() {
    const bid=activeBinding(primaryId())?.bindingId;
    if (!bid || state.summary.desk?.mode==='fresh') return {};
    try {
      const pref=JSON.parse(localStorage.getItem('omnimuse-local-'+bid))||{};
      dailyCheckIn(pref);
      return pref;
    } catch {return {};}
  }

  function resumeOptions(d, compact = false) {
    if (!d.meta?.id) return '';
    return '<details class="resume-more"><summary aria-label="更多閱讀選項">' + (compact ? ICONS.more : '更多') + '</summary><div>' +
      '<button class="btn-ghost" data-act="later-artifact" data-ver="' + esc(d.meta.id) + '">明早再看</button>' +
      '<button class="btn-ghost" data-act="complete-artifact" data-ver="' + esc(d.meta.id) + '">標記完成</button>' +
      '<button class="btn-ghost" data-act="hide-artifact" data-ver="' + esc(d.meta.id) + '">隱藏</button></div></details>';
  }

  function renderHome() {
    const phone = isPhone();
    const pid = primaryId();
    const pName = workerLabel(pid);
    const pBind = activeBinding(pid);
    const paused = state.summary?.paused?.active;
    const decisions = activeDecisions();
    const deferred = deferredDecisions();
    const blockers = state.summary?.attention?.blockers || [];
    const grantApprovals = state.summary?.attention?.pendingGrantApprovals || [];
    const unreadDels = allDeliveries().filter(d => !d.meta?.read);
    const activeTasks = ownRootTasks().filter(t => ['queued','dispatched','in_progress','waiting_input'].includes(t.status));

    const profile = profileFor(pid);
    const connection = connectionLabel(pBind);
    const statusLine = paused ? '已暫停派工' : decisions.length ? '有問題等你回覆' :
      blockers.length ? blockers.length + ' 件工作需要處理' :
      grantApprovals.length ? '有借用申請等你確認' :
      unreadDels.length ? unreadDels.length + ' 份新成果' : activeTasks.length ? activeTasks.length + ' 件工作進行中' :
      (state.preferences.greeting || (phone && isLiveBinding(pBind) && resolveComposerTarget().workerId===pid
        ? '今天想請' + pName + '做什麼？' : '目前沒有等你拍板的事。'));

    const now = new Date();
    const hour = now.getHours();
    const greetingWord = hour < 12 ? '早安' : hour < 18 ? '午安' : '晚上好';
    const settings = personalSettings();
    const userName = settings.name || '';
    const assistants = phone ? assistantIds() : [];
    const visible = assistants.length > 3 ? assistants.slice(0, 2) : assistants;
    const extra = assistants.length - visible.length;
    const avatarLabels = [];
    const avatarStrip = visible.map(id => {
      const b = activeBinding(id);
      const live = isLiveBinding(b);
      const ready = isReadyBinding(b);
      const dotCls = live ? 'live' : ready ? 'idle' : 'off';
      avatarLabels.push(workerLabel(id) + ' · ' + connectionLabel(b));
      return '<span class="today-face" aria-hidden="true">' + portrait(id, false) +
        '<span class="avatar-dot ' + dotCls + '"></span></span>';
    }).join('') + (extra ? '<span class="today-face avatar-svg avatar-more" aria-hidden="true">' +
      (extra > 99 ? '99+' : '+' + extra) + '</span>' : '');
    if (extra) avatarLabels.push('另有 ' + extra + ' 位助理');
    if (assistants.length > 1) avatarLabels.push('查看我的團隊');
    const avatarLabel = esc(avatarLabels.join('，'));

    const greeting = esc(greetingWord + (userName ? '，' + userName : ''));
    const art = state.preferences.art || 'studio';
    const scene = art === 'studio'
      ? '<img class="studio-scene" src="/operator/api/art/omi-studio.jpg" alt="">'
      : (state.preferences.art === 'hills' && !decisions.length ? '<svg class="home-landscape" viewBox="0 0 500 48" aria-hidden="true"><circle cx="375" cy="15" r="11" fill="currentColor"/><path d="M0 42 Q98 4 158 26 T325 23 Q405 46 500 9 V48 H0Z" opacity=".16" fill="currentColor"/><path d="M0 45 Q88 18 129 34 T268 31 Q386 6 500 40" fill="none" stroke="currentColor"/></svg>' : '');
    const mobileHero = '<header class="today-hero-bar">' +
      '<h1 class="today-brand"><img class="brand-logo" alt="" src="' + LABELS.logo + '">OmniMuse</h1>' +
      '<button type="button" class="today-avatars today-avatar-btn" data-act="go-tab" data-tab="muse" ' +
        (assistants.length > 1 ? 'data-section="roster"' : 'data-assistant="' + esc(pid) + '"') +
        ' title="' + avatarLabel + '" aria-label="' + avatarLabel + '">' + avatarStrip + '</button>' +
      '</header>' +
      (paused ? '<div class="alert-banner danger"><div class="alert-body">' + esc(state.summary.paused.reason || '派工暫停') +
        '</div><button type="button" class="btn-secondary" data-act="resume-all">恢復全域派工</button></div>' : '');

    const heading = phone ? mobileHero :
      '<div class="mobile-agent">' + portrait(pid,false) + esc(pName) + ' · ' + connection + '</div><div class="section-bar mt-0 page-heading"><h1>今日待決</h1>' +
      '<div class="action-cluster">' +
      '<button class="btn-ghost" data-act="go-tab" data-tab="tasks">任務與排程 ›</button></div></div>' +
      (pBind && !profile && !webProfile(pid) ? '<p class="muted intro">顯示工作區名稱，還沒取得原生資料。</p>' : '') +
      (profile?.introduction && !decisions.length ? '<p class="muted intro">' + esc(profile.introduction) + '</p>' : '') +
      (paused ? '<div class="alert-banner danger"><div class="alert-body">' + esc(state.summary.paused.reason || '派工暫停') +
        '</div><button type="button" class="btn-secondary" data-act="resume-all">恢復全域派工</button></div>' : '');

    // 3. Left Column: Decision Spotlight + 接著做
    let leftCol = '';
    for (const [key, draft] of Object.entries(state.replyDrafts)) {
      if (!draft.text || pendingQuestions().some(q => q.qKey === key)) continue;
      const [taskId, attemptId, requestId] = JSON.parse(key);
      const task = ownRootTasks().find(t => t.taskId === taskId);
      if (!task) continue;
      const decision = task.answeredQuestions?.find(a => a.attemptId === attemptId && a.requestId === requestId);
      leftCol += '<section class="decision-facts stale-reply" role="status"><strong>' + esc(task.title) +
        (decision ? ' · 已回覆「' + esc(decision.answer) + '」' : ' · 原問題已失效') +
        '</strong><p>已保留這台裝置的草稿，未再送出。</p><p class="reading">' + esc(draft.text) +
        '</p><button class="btn-ghost" data-act="copy-text" data-val="' + esc(draft.text) + '">複製草稿</button>' +
        '<button class="btn-ghost" data-act="dismiss-draft" data-key="' + esc(key) + '">收起這份草稿</button></section>';
    }

    if (decisions.length) {
      leftCol += '<h2 class="sr-only">現在需要你決定</h2>';
      for (const q of decisions.slice(0, 1)) {
        const rd = state.replyDrafts[q.qKey] || { text: '', conflict: '' };
        if (phone) {
          const subText = q.context?.delayCost || q.context?.impact || q.context?.recommendation || q.title;
          const opts = Array.isArray(q.options) ? q.options : [];
          const primaryOpt = opts[0] || '';
          const secondaryOpt = opts[1] || '';
          const stackCta = Math.max(primaryOpt.length, secondaryOpt.length) > 6;
          leftCol += '<section class="decision-spotlight today-focus-card" aria-label="待決追問">' + scene +
            '<div class="decision-head">' +
              '<span class="status-tag warm">' + esc(workerLabel(q.worker)) + ' 等你決定</span>' +
              '<span class="muted tabular">' + fmtTime(q.askedAt) + '</span>' +
            '</div>' +
            '<h2 class="focus-title">' + esc(q.question) + '</h2>' +
            '<p class="focus-sub">' + esc(subText) + '</p>' +
            (rd.conflict ? '<div class="alert-banner danger" role="alert"><div class="alert-body"><strong>偵測到回覆衝突（他端可能已先處理）</strong><p>' + esc(rd.conflict) + '。你剛才輸入的草稿已保留在下方。</p></div></div>' : '') +
            '<div class="focus-cta-row' + (stackCta ? ' stacked' : '') + '" role="group" aria-label="主要決定選項">' +
              (primaryOpt
                ? '<button type="button" class="btn-primary focus-pill" data-act="pick-q-opt" data-task="' + esc(q.qKey) + '" data-val="' + esc(primaryOpt) + '" aria-pressed="' + (rd.text === primaryOpt) + '">' + esc(primaryOpt) + '</button>'
                : '<button type="button" class="btn-primary focus-pill" data-act="open-task" data-task="' + esc(q.taskId) + '">立即決定</button>') +
              (secondaryOpt
                ? '<button type="button" class="btn-secondary focus-pill" data-act="pick-q-opt" data-task="' + esc(q.qKey) + '" data-val="' + esc(secondaryOpt) + '" aria-pressed="' + (rd.text === secondaryOpt) + '">' + esc(secondaryOpt) + '</button>'
                : '<button type="button" class="btn-secondary focus-pill" data-act="open-task" data-task="' + esc(q.taskId) + '">看任務討論</button>') +
            '</div>' +
            '<details class="inline-details focus-more"' + (rd.text || rd.conflict || state.focusQuestion === q.taskId ? ' open' : '') + '>' +
              '<summary>' + (rd.text ? '確認草稿並送出決定' : '自訂回覆、依據與延後提醒') + '</summary>' +
              '<div class="decision-facts">' +
                '<div>' + esc(q.title) + '</div>' +
                [['原因', q.context?.reason], ['建議', q.context?.recommendation], ['採用影響', q.context?.impact],
                  ['延後代價', q.context?.delayCost]].map(([label,value]) =>
                    '<div><strong>' + label + '</strong>　' + esc(value || '尚未提供') + '</div>').join('') +
              '</div>' +
              (opts.length > 2
                ? '<div class="action-cluster mb-sm">' + opts.slice(2).map(opt =>
                    '<button type="button" class="btn-secondary" data-act="pick-q-opt" data-task="' + esc(q.qKey) + '" data-val="' + esc(opt) + '" aria-pressed="' + (rd.text === opt) + '">' + esc(opt) + '</button>'
                  ).join('') + '</div>'
                : '') +
              '<label class="field-label mt-sm">選項只會填入草稿，送出前可修改' +
                '<input type="text" class="text-input reply-input" data-task="' + esc(q.qKey) + '" value="' + esc(rd.text) + '" placeholder="輸入回覆內容或點選上方建議…">' +
              '</label>' +
              '<div class="action-cluster mt-md">' +
                '<button type="button" class="btn-primary" data-act="answer-q" data-qkey="' + esc(q.qKey) + '" data-task="' + esc(q.taskId) + '" data-req="' + esc(q.requestId) + '">送出決定</button>' +
                '<button type="button" class="btn-secondary" data-act="defer-q" data-qkey="' + esc(q.qKey) + '" data-later="1">延後 1 小時</button>' +
                '<button type="button" class="btn-ghost" data-act="open-task" data-task="' + esc(q.taskId) + '">看任務討論</button>' +
              '</div>' +
              '<details class="inline-details"><summary>其他提醒時間與條件</summary><div class="action-cluster">' +
                [['tonight','今晚 20:00'],['tomorrow','明早 09:00'],['delivery','下一份新交件時，最晚明早']].map(([when,title]) =>
                  '<button class="btn-ghost" data-act="defer-q" data-later="1" data-when="' + when + '" data-qkey="' + esc(q.qKey) + '">' + title + '</button>').join('') +
                '<label>裝置時間<input id="defer-time" class="text-input" type="datetime-local"></label>' +
                '<button class="btn-secondary" data-act="defer-q" data-later="1" data-when="custom" data-qkey="' + esc(q.qKey) + '">指定時間</button></div>' +
                '<small>只延後提醒，不批准或解除限制。</small></details>' +
            '</details>' +
          '</section>';
        } else {
          leftCol += '<section class="decision-spotlight" aria-label="待決追問">' + scene +
            '<div class="decision-head">' +
              '<span class="status-tag warm">等你決定 · ' + esc(workerLabel(q.worker)) + '</span>' +
              '<span class="muted tabular">' + fmtTime(q.askedAt) + '</span>' +
            '</div>' +
            '<h3>' + esc(q.question) + '</h3>' +
            '<div class="decision-facts">' +
              [['原因', q.context?.reason], ['建議', q.context?.recommendation], ['採用影響', q.context?.impact],
                ['延後代價', q.context?.delayCost]].filter(([,value]) => value).map(([label,value]) =>
                  '<div><strong>' + label + '</strong>　' + esc(value || '尚未提供') + '</div>').join('') +
            '</div>' +
            (rd.conflict ? '<div class="alert-banner danger" role="alert"><div class="alert-body"><strong>偵測到回覆衝突（他端可能已先處理）</strong><p>' + esc(rd.conflict) + '。你剛才輸入的草稿已保留在下方。</p></div></div>' : '') +
            (q.options && q.options.length
              ? '<div class="action-cluster" role="group" aria-label="建議選項，點選只填入草稿">' +
                  q.options.map(opt =>
                    '<button type="button" class="btn-secondary" data-act="pick-q-opt" data-task="' + esc(q.qKey) + '" data-val="' + esc(opt) + '" aria-pressed="' + (rd.text === opt) + '">' +
                      '<strong>' + esc(opt) + '</strong>' +
                    '</button>'
                  ).join('') +
                '</div>'
              : '') +
            '<label class="field-label mt-sm">選項只會填入草稿，送出前可修改' +
              '<input type="text" class="text-input reply-input" data-task="' + esc(q.qKey) + '" value="' + esc(rd.text) + '" placeholder="輸入回覆內容或點選上方建議…">' +
            '</label>' +
            '<div class="action-cluster mt-md">' +
              '<button type="button" class="btn-primary" data-act="answer-q" data-qkey="' + esc(q.qKey) + '" data-task="' + esc(q.taskId) + '" data-req="' + esc(q.requestId) + '">送出決定</button>' +
              '<button type="button" class="btn-secondary" data-act="defer-q" data-qkey="' + esc(q.qKey) + '" data-later="1">延後 1 小時</button>' +
              '<button type="button" class="btn-ghost" data-act="open-task" data-task="' + esc(q.taskId) + '">看任務討論</button>' +
            '</div>' +
            '<details class="inline-details"><summary>其他提醒時間與條件</summary><div class="action-cluster">' +
              [['tonight','今晚 20:00'],['tomorrow','明早 09:00'],['delivery','下一份新交件時，最晚明早']].map(([when,title]) =>
                '<button class="btn-ghost" data-act="defer-q" data-later="1" data-when="' + when + '" data-qkey="' + esc(q.qKey) + '">' + title + '</button>').join('') +
              '<label>裝置時間<input id="defer-time" class="text-input" type="datetime-local"></label>' +
              '<button class="btn-secondary" data-act="defer-q" data-later="1" data-when="custom" data-qkey="' + esc(q.qKey) + '">指定時間</button></div>' +
              '<small>只延後提醒，不批准或解除限制。</small></details>' +
          '</section>';
        }
      }
    }

    const hasAttention = blockers.length || grantApprovals.length;
    const nextAction = hasAttention ? ['jump-work','attention','查看待處理事項']
      : unreadDels.length ? ['jump-work','unread','閱讀新成果']
      : activeTasks.length ? ['jump-work','current','查看進度']
      : !isReadyBinding(pBind) ? ['go-tab','muse','連接助理']
      : ['open-composer','','交辦新任務'];
    const welcome = !leftCol && !paused ? '<section class="studio-welcome">' + scene +
      '<h2>' + (phone ? esc(statusLine) : greeting) + '</h2>' +
      (phone ? '' : '<p>' + esc(statusLine) + '</p>') +
      '<button class="btn-primary" data-act="' + nextAction[0] + '" data-' +
      (nextAction[0] === 'go-tab' ? 'tab' : 'section') + '="' + nextAction[1] + '">' + nextAction[2] + '</button></section>' : '';
    const spotlight = leftCol || welcome;
    const queue = decisions.map((q,index) =>
      '<button class="flat-row queue-row" data-act="focus-question" data-task="' + esc(q.taskId) +
      '" aria-current="' + (index === 0) + '"><span class="row-main"><strong>' + esc(q.title || q.question) +
      '</strong><small>' + portrait(q.worker,false) + esc(workerLabel(q.worker)) + ' · ' + fmtTime(q.askedAt) +
      '</small></span></button>').join('');
    leftCol = phone ? decisions.slice(1).map(q => '<button type="button" class="flat-row" data-act="focus-question" data-task="' +
      esc(q.taskId) + '">' + esc(q.question) + '</button>').join('') : '';
    if (blockers.length || grantApprovals.length) leftCol += '<div id="attention-section">';
    if (blockers.length) {
      leftCol += '<div class="section-bar"><h2>需要你處理</h2><span class="status-tag danger">'+blockers.length+' 件</span></div><div class="flat-list">' +
        blockers.map(b =>
          '<button type="button" class="flat-row issue-row" data-act="open-task" data-task="'+esc(b.taskId)+'">'+
            '<span class="row-main"><strong>'+esc(b.title)+'</strong><small>'+
              esc(b.reason==='worker-blocked'?'助理遇到問題，工作已暫停':b.reason||'工作受阻')+'</small>'+
              (b.nextStep?'<small>'+esc(b.nextStep)+'</small>':'')+'</span>'+
            '<span class="issue-link">查看 ›</span></button>'
        ).join('') + '</div>';
    }

    if (grantApprovals.length) {
      leftCol += '<h2>待核准借用申請</h2><p>同意只會建立授權，本版無法借用接單。</p><div class="flat-list">' +
        grantApprovals.map(g =>
          '<div class="flat-row row-wrap">' +
            '<div class="row-main"><strong>' + esc(workerLabel(g.workerId)) + ' 借用申請</strong><small>每日上限 ' + esc(g.dailyTaskCap) + ' 次 · ' + esc(g.note || '須雙方同意') + '</small></div>' +
            '<div class="action-cluster">' +
              '<button type="button" class="btn-primary" data-act="grant-approve" data-id="' + esc(g.grantId) + '">核准</button>' +
              '<button type="button" class="btn-danger" data-act="grant-revoke" data-id="' + esc(g.grantId) + '">拒絕</button>' +
            '</div>' +
          '</div>'
        ).join('') + '</div>';
    }

    if (deferred.length) {
      leftCol += '<h2>已延後的決定</h2><div class="flat-list">' +
        deferred.map(q =>
          '<div class="flat-row row-wrap">' +
            '<div class="row-main"><strong>' + esc(q.title) + '</strong><small>' + esc(q.question) + (q.wake ? ' · 新交件時，最晚 ' : ' · 延至 ') + fmtTime(q.deferredUntil) + '</small></div>' +
            '<button type="button" class="btn-secondary" data-act="defer-q" data-qkey="' + esc(q.qKey) + '" data-later="0">現在回來決定</button>' +
          '</div>'
        ).join('') + '</div>';
    }

    if (blockers.length || grantApprovals.length) leftCol += '</div>';
    // 接著做 (Resume list: unread / pinned / last read, hide & restore)
    const allDels = allDeliveries();
    const available = allDels.filter(d => !d.meta?.hidden && !d.meta?.completed && !d.meta?.laterUntil);
    const last = available.find(d => d.attempt.attemptId === state.library?.last?.attemptId);
    const fallbackResume = [...new Set([last, ...available.filter(d => !d.meta?.read),
      ...available.filter(d => d.meta?.pinned)].filter(Boolean))];
    if (!fallbackResume.length) fallbackResume.push(...available.slice(0,3));
    const hiddenCount = allDels.filter(d => d.meta?.hidden).length;

    leftCol += '<div class="section-bar"><h2>接著做</h2>' +
      (hiddenCount ? '<button type="button" class="btn-ghost" data-act="restore-hidden">復原已隱藏（' + hiddenCount + '）</button>' : (phone ? '' : '<span class="muted">從上次讀到的地方繼續</span>')) +
    '</div><div class="' + (phone ? 'today-resume-list' : 'flat-list') + '">';
    if (!fallbackResume.length) {
      leftCol += '<div class="flat-row"><div class="row-main"><small>交件後就能從這裡接著讀。</small></div></div>';
    } else if (phone) {
      for (const d of fallbackResume.filter((item, index) => index < 5 || item.meta?.pinned)) {
        leftCol += '<div class="today-resume-item">' +
          '<button type="button" class="today-resume-card" data-act="open-artifact" data-attempt="' + esc(d.attempt.attemptId) + '">' +
            '<span class="resume-title">' + esc(d.task.title) +
              (!d.meta?.read ? ' <span class="status-tag warm">未讀</span>' : '') +
              (d.meta?.pinned ? ' <span class="status-tag">釘選</span>' : '') +
            '</span>' +
            '<span class="resume-meta">' +
              portrait(d.attempt.worker, false) +
              '<span class="resume-worker">' + esc(workerLabel(d.attempt.worker)) + '</span>' +
              '<span>v' + d.versionNum + ' · 第 ' + ((d.meta?.position || 0) + 1) + ' 段</span>' +
              '<span class="resume-time tabular">' + fmtTimeShort(d.attempt.updatedAt) + '</span>' +
            '</span>' +
          '</button>' + resumeOptions(d, true) +
        '</div>';
      }
    } else {
      for (const d of fallbackResume.filter((item, index) => index < 5 || item.meta?.pinned)) {
        const pos = (d.meta?.position || 0) + 1;
        leftCol += '<div class="flat-row resume-row">' +
          '<div class="row-main">' +
            '<strong>' + esc(d.task.title) + ' ' +
              (!d.meta?.read ? '<span class="status-tag warm">未讀</span> ' : '') +
              (d.meta?.pinned ? '<span class="status-tag">已釘選</span> ' : '') +
              (d.meta?.adopted ? '<span class="status-tag ok">已採用</span>' : '') +
            '</strong>' +
            '<small>v' + d.versionNum + ' · 第 ' + pos + ' 段 · ' + esc(workerLabel(d.attempt.worker)) + ' · ' + fmtTime(d.attempt.updatedAt) + '</small>' +
          '</div>' +
          '<div class="resume-actions">' +
            '<button type="button" class="btn-secondary" data-act="open-artifact" data-attempt="' + esc(d.attempt.attemptId) + '">' +
              (d.meta?.read?'繼續閱讀':'閱讀成果')+'</button>' +
            resumeOptions(d) +
          '</div>' +
        '</div>';
      }
    }
    leftCol += '</div>';

    // 4. Right Column: Active & recent tasks + 接下來 (routines & tracks)
    const rootList = ownRootTasks().slice(0, 6);
    let rightCol = '<div class="section-bar mt-0"><h2>進行中與最近工作</h2><button type="button" class="btn-ghost" data-act="go-tab" data-tab="tasks" data-section="all-tasks">全部任務 ›</button></div><div class="flat-list">';
    if (!rootList.length) {
      rightCol += '<div class="flat-row"><div class="row-main"><small>尚無任務。按右上角「＋」交辦，進度會顯示在這裡。</small></div></div>';
    } else {
      for (const t of rootList) {
        const cur = (t.attempts || []).find(a => a.attemptId === t.currentAttemptId);
        const tagCls = t.status === 'waiting_input' ? 'warm' : t.status === 'blocked' ? 'danger' : t.status === 'done' ? 'ok' : 'neutral';
        rightCol += '<button type="button" class="flat-row" data-act="open-task" data-task="' + esc(t.taskId) + '">' +
          '<div class="row-main"><strong>' + esc(t.title) + '</strong><small>' + portrait(cur?.worker,false) + esc(workerLabel(cur?.worker)) + ' · ' + fmtTime(t.updatedAt) + ' · ' + fmtElapsed(t) + '</small></div>' +
          '<span class="status-tag ' + tagCls + '">' + esc(taskStatusLabel(t)) + '</span>' +
        '</button>';
      }
    }
    rightCol += '</div>';

    const tracks = (state.summary?.desk?.tracks || []).filter(t => !t.paused && !t.expired);
    const activeRoutines = state.routines.filter(r => r.enabled);
    rightCol += '<div class="section-bar"><h2>接下來（排程與追蹤）</h2><button type="button" class="btn-ghost" data-act="go-tab" data-tab="tasks" data-section="schedule">管理排程 ›</button></div><small class="muted">僅列本機工作區，未讀取 Muse 原生排程。</small><div class="flat-list">';
    const reminders = state.library.reminders || [];
    for (const item of reminders) {
      rightCol += '<div class="flat-row row-wrap"><div class="row-main"><strong>' + esc(item.label) +
        '</strong><small>工作區提醒 · ' + fmtTime(item.due) + (item.due <= Date.now() ? ' · 已到時間' : '') +
        '</small></div><button class="btn-ghost" data-act="finish-reminder" data-id="' + esc(item.id) + '">標記完成</button></div>';
    }
    if (!activeRoutines.length && !tracks.length && !reminders.length) {
      rightCol += '<div class="flat-row"><div class="row-main"><small>目前沒有待執行的排程或追蹤。</small></div></div>';
    } else {
      for (const r of activeRoutines.slice().sort((a,b)=>(a.next?.due ?? Infinity)-(b.next?.due ?? Infinity))) {
        const nextStr = r.next ? fmtTime(r.next) : '未排定';
        rightCol += '<div class="flat-row">' +
          '<div class="row-main"><strong>' + esc(r.name) + '</strong><small>本機 · ' + esc(r.schedule?.timeZone || 'Asia/Taipei') + ' · 下次 ' + esc(nextStr) + '</small></div>' +
          '<span class="status-tag ok">待命</span>' +
        '</div>';
      }
      for (const tr of tracks) {
        rightCol += '<div class="flat-row">' +
          '<div class="row-main"><strong>變更追蹤：' + esc(tr.title || tr.refTitle || '正式參考') + '</strong><small>本機 · 追蹤至 ' + fmtTime(tr.until) + ' · ' + (tr.expired ? '已到期' : tr.paused ? '已暫停' : tr.changed ? '偵測到原件或狀態變化' : '追蹤中（零背景額度消耗）') + '</small></div>' +
          '<span class="status-tag ' + (tr.changed ? 'warm' : 'neutral') + '">' + (tr.expired ? '到期' : tr.paused ? '暫停' : tr.changed ? '有變動' : '追蹤中') + '</span>' +
        '</div>';
      }
    }
    rightCol += '</div><details class="inline-details"><summary>新增一次性提醒</summary>' +
      '<p class="muted">只在工作區開啟或重新整理時提醒，不主動外發或派工。</p>' +
      '<label>提醒內容<input class="text-input" id="rem-label" maxlength="160" value="' + esc(state.reminderDraft.label) + '"></label>' +
      '<label>裝置時間<input class="text-input" id="rem-due" type="datetime-local" value="' + esc(state.reminderDraft.due) + '"></label>' +
      '<button class="btn-secondary" data-act="remind">建立提醒</button></details>';
    const midnight = new Date(now.getFullYear(),now.getMonth(),now.getDate());
    const morning = now.getHours()<12;
    const evening = now.getHours()>=18;
    const since = new Date(midnight);
    if (morning) { since.setDate(since.getDate()-1); since.setHours(18); }
    const end = new Date(midnight);
    end.setDate(end.getDate()+(evening?2:1));
    const recent = allDels.filter(d=>Date.parse(d.attempt.updatedAt)>=+since && Date.parse(d.attempt.updatedAt)<=+now);
    const upcoming = [...reminders.map(r=>({at:r.due,title:r.label})),
      ...activeRoutines.filter(r=>r.next).map(r=>({at:r.next.due,title:r.name}))]
      .filter(r=>r.at<+end).sort((a,b)=>a.at-b.at);
    const digest = state.preferences.digest && (recent.length || unreadDels.length || decisions.length || activeTasks.length || upcoming.length || blockers.length)
      ? '<details class="inline-details"><summary>' + (morning?'晨間簡報':evening?'晚間回顧':'本日工作摘要') + ' · ' + decisions.length + ' 件待決 · ' + unreadDels.length +
        ' 份未讀</summary><p>進行中 ' + activeTasks.length + ' 件 · 受阻 ' + blockers.length + ' 件</p>' +
        (recent.length ? '<h3>' + (morning?'昨晚至今':'今日交件') + '</h3>' + recent.map(d=>
          '<button class="btn-ghost" data-act="open-artifact" data-attempt="' + esc(d.attempt.attemptId) + '">' +
          esc(d.task.title) + ' · v' + d.versionNum + '</button>').join('') : '') +
        (upcoming.length ? '<h3>' + (evening?'今天與明天':'今天與逾期提醒') + '</h3>' + upcoming.map(r=>
          '<p>' + fmtTime(r.at) + '　' + esc(r.title) + '</p>').join('') : '') + '</details>' : '';
    const today=dailyCheckIn(settings,now);
    const checkin=today && (activeTasks.length || decisions.length || blockers.length) ?
      '<div class="decision-facts">'+esc(settings.name?settings.name+'，':'')+'今天還有哪些事要收尾？'+
      '<button class="btn-secondary" data-act="go-tab" data-tab="tasks">看進行中工作</button>'+
      '<button class="btn-ghost" data-act="checkin-dismiss" data-day="'+today+'">今天略過</button></div>':'';
    if (phone) {
      return heading + spotlight + checkin +
        '<div class="today-resume-wrap">' + leftCol + '</div>' +
        '<details class="inline-details today-more-section"><summary>進行中工作、排程與摘要（' + activeTasks.length + ' 件進行中）</summary>' +
          digest + '<section class="glass-card">' + rightCol + '</section>' +
        '</details>';
    }
    return '<div class="studio-layout"><section class="studio-list glass-card">' + heading + queue + leftCol +
      '</section><section class="studio-detail glass-card">' + spotlight + checkin + digest + rightCol + '</section></div>';
  }

  function templatePanel(attempt='') {
    const {flows,formats,roles,rules}=workTemplate();
    return '<details class="template-panel"><summary>工作範本 · '+(attempt?'引用這版另開':'填入草稿')+'</summary>'+
      '<p>分享碼只含以下選項，不含成果、個資、助理、專案或權限。</p>'+
      [['flow','流程',flows],['format','格式',formats],['role','角色',roles],['rule','規則',rules]].map(([key,label,items])=>
        '<div class="action-cluster">'+label+items.map((v,i)=>'<label><input type="radio" name="tpl-'+esc(attempt)+'-'+key+
          '" data-template="'+key+'" value="'+v+'" '+(!i?'checked':'')+'>'+v+'</label>').join('')+'</div>').join('')+
      '<button class="btn-ghost" data-act="template-export">產生分享碼</button>'+
      '<label>分享碼<textarea maxlength="500" class="text-input template-code"></textarea></label>'+
      '<button class="btn-ghost" data-act="template-import">讀入選項</button>'+
      '<button class="btn-secondary" data-act="'+(attempt?'artifact-branch':'template-use')+'" data-attempt="'+esc(attempt)+'">建立草稿</button></details>';
  }

  function renderComposer() {
    const paused = state.summary?.paused?.active;
    const pid = primaryId();
    const pName = workerLabel(pid);
    const pBind = activeBinding(pid);
    const targetInfo = resolveComposerTarget();
    const draft = getDraft();
    const prior = state.composer.priorDrafts[targetInfo.workerId] || null;
    const isDirect = targetInfo.mode === 'direct';
    const targetOffline = isDirect && !targetInfo.isLent && !isLiveBinding(targetInfo.binding);
    const targetNotReady = isDirect && !targetInfo.isLent && !isReadyBinding(targetInfo.binding);
    const lendBlocked = targetInfo.isLent; // P3: formal lending dispatch stays closed until native isolation verified
    const noShareConflict = draft.privateOnly && (targetInfo.isLent || targetInfo.mode === 'project');

    // 2. Multi-Verb Natural Composer
    const verbMeta = {
      dispatch: { impact: '送出後可在任務追蹤', cta: '送出交辦' },
      ask: { impact: '尚未連通原對話。複製後貼回 Muse，不建單。', cta: '複製問題' },
      search: { impact: '只查本機，不會送出', cta: '搜尋工作區' }
    }[state.composer.verb];

    // Build custom CSP-safe target picker options
    const targetOptions = [];
    for (const w of ownWorkers()) {
      const b = activeBinding(w.id);
      const st = isLiveBinding(b) ? '在線就緒' : isReadyBinding(b) ? '等待查收（逾 5 分無訊號）' : '尚未配對';
      const wName = workerLabel(w.id);
      if (!b && w.id !== pid && targetInfo.workerId !== w.id) continue;
      targetOptions.push({
        key: 'to:' + w.id,
        title: w.id === pid ? (wName === '主助理' ? '主助理統整' : ('主助理：' + wName)) : ('指定：' + wName),
        desc: st + (w.specialty ? ' · 專長：' + w.specialty : '')
      });
    }
    if (pBind?.teamEnabled) {
      targetOptions.push({ key: 'team:smart', title: workerLabel(pid) + ' 智慧分工', desc: '由主助理評估自行處理或分派已開放自動分工的自有助手' });
      targetOptions.push({ key: 'team:project', title: '拆解與驗證（雙助理核對）', desc: '需要至少兩位在線自有助手，各自獨立核對原件' });
    }
    for (const lw of lentWorkers()) {
      targetOptions.push({ key: 'to:' + lw.id, title: '借用：' + workerLabel(lw.id), desc: '本版未接入雙向隔離驗證器，無法借用接單' });
    }

    const sendBlocked = state.composer.verb === 'dispatch' && (
      state.composer.submitting || draft.needsConfirmation || !draft.text.trim() || paused || targetOffline || targetNotReady || lendBlocked || noShareConflict
    );

    let composerAlertHtml = '';
    if (state.composer.verb === 'dispatch') {
      if (lendBlocked) {
        composerAlertHtml = '<div class="alert-banner danger mt-md" role="alert"><div class="alert-body"><strong>借用接單目前刻意維持關閉</strong><p>因原生 Muse 雙向記憶隔離與服務條款尚未實測驗證，為保護隱私已封鎖透過借用帳號接單。請改選自有 Muse。</p></div><button type="button" class="btn-secondary" data-act="set-target" data-val="to:' + esc(pid) + '">改選主助理 ' + esc(pName) + '</button></div>';
      } else if (noShareConflict) {
        composerAlertHtml = '<div class="alert-banner danger mt-md" role="alert"><div class="alert-body"><strong>不分享限制與目前模式衝突</strong><p>已勾選「禁止轉交」，請改為直接指定單一自有 Muse。</p></div><button type="button" class="btn-secondary" data-act="set-target" data-val="to:' + esc(pid) + '">只交給 ' + esc(pName) + '</button></div>';
      } else if (targetNotReady) {
        composerAlertHtml = '<div class="alert-banner mt-md" role="alert"><div class="alert-body"><strong>' + esc(workerLabel(targetInfo.workerId)) + ' 尚未完成連線配對</strong><p>草稿已保留於本機，完成配對前不會送出、也不會無聲改派給他人。</p></div><button type="button" class="btn-secondary" data-act="go-tab" data-tab="muse">前往助理與連線 配對</button></div>';
      } else if (targetOffline) {
        composerAlertHtml = '<div class="alert-banner mt-md" role="alert"><div class="alert-body"><strong>指定對象「' + esc(workerLabel(targetInfo.workerId)) + '」目前沒有近期回應</strong><p>草稿已安全保留，絕不會自動改派給其他助理。可等待對方恢復，或由你明確切換對象。</p></div><button type="button" class="btn-secondary" data-act="refresh">重新檢查狀態</button></div>';
      } else if (draft.needsConfirmation) {
        composerAlertHtml='<div class="alert-banner mt-md" role="status"><div class="alert-body"><strong>原助理已恢復連線</strong>' +
          '<p>已保留這份草稿與分享設定。請確認收件者，再自行送出。</p></div>' +
          '<button type="button" class="btn-secondary" data-act="reconfirm-target" data-binding="' +
          esc(targetInfo.bindingId) + '">重新指定 ' + esc(workerLabel(targetInfo.workerId)) + '</button></div>';
      }
    }

    const previewData = state.composer.deskPreviewKey === previewKeyFor(draft)
      ? state.composer.deskPreview : null;

    const composerHtml = '<section class="composer-box" aria-label="開始工作">' +
      (draft.contextBanner
        ? '<div class="alert-banner ok"><div class="alert-body"><strong>' + esc(draft.contextBanner) + '</strong><p>已為你帶入新工作上下文，請確認接收對象與需求後再送出。</p></div><button type="button" class="btn-ghost" data-act="clear-context-banner">清除</button></div>'
        : '') +
      '<div class="verb-row">' +
        '<div class="verb-pills" role="group" aria-label="操作動詞">' +
          '<button type="button" class="pill-btn" data-act="set-verb" data-val="dispatch" aria-pressed="' + (state.composer.verb === 'dispatch') + '">交辦</button>' +
          '<button type="button" class="pill-btn" data-act="set-verb" data-val="ask" aria-pressed="' + (state.composer.verb === 'ask') + '">複製提問</button>' +
          '<button type="button" class="pill-btn" data-act="set-verb" data-val="search" aria-pressed="' + (state.composer.verb === 'search') + '">搜尋</button>' +
        '</div>' +
        (state.composer.verb === 'dispatch' && (targetOptions.length > 1 || targetInfo.workerId !== pid)
          ? '<div class="picker-wrap">' +
          '<span class="muted">交給：</span>' +
          '<details class="picker-details" id="target-picker-details">' +
            '<summary class="picker-summary">' + esc(targetInfo.label) + ' ▾</summary>' +
            '<div class="picker-menu" role="group" aria-label="選擇交辦對象">' +
              targetOptions.map(opt =>
                '<button type="button" class="picker-opt" data-act="set-target" data-val="' + esc(opt.key) + '" aria-pressed="' + (targetInfo.key === opt.key) + '">' +
                  '<strong>' + esc(opt.title) + '</strong><small>' + esc(opt.desc) + '</small>' +
                '</button>'
              ).join('') +
            '</div>' +
          '</details>' +
        '</div>' : '') +
      '</div>' +
      '<textarea id="main-composer-input" class="composer-textarea" aria-label="' + esc(verbMeta.cta) +
        '" maxlength="4000" placeholder="' + (state.composer.verb === 'dispatch' ? '例如，幫我比較兩份報價，列出差異…' :
          state.composer.verb === 'ask' ? '想在原對話問什麼？' : '搜尋任務、成果或排程') + '">' + esc(draft.text) + '</textarea>' +
      '<div id="local-suggestion"></div>' +
      composerAlertHtml +
      '<div class="composer-foot">' +
        '<div class="flex-grow">' +
          '<div class="txt-strong-sm" id="composer-impact">' + esc(verbMeta.impact) + '</div>' +
          '<div class="muted" id="composer-status-note">' + esc(state.composer.lastNote) + '</div>' +
        '</div>' +
        '<button type="button" class="btn-primary" id="composer-submit-btn" data-act="execute-composer"' + (sendBlocked ? ' disabled' : '') + '>' + esc(verbMeta.cta) + '</button>' +
      '</div>' +
      (state.composer.verb==='dispatch' && !draft.sourcePin && !state.derivedDraft ? templatePanel():'')+
      (prior ? '<details class="inline-details"><summary>查看換綁前的舊草稿（不自動帶入新連線）</summary><div class="decision-facts"><p class="reading">' + esc(prior.text) + '</p></div></details>' : '') +
      (state.composer.verb === 'dispatch' && !draft.sourcePin
        ? '<details class="inline-details" id="composer-preview-details">' +
            '<summary>隱私、專案與附加資料</summary>' +
            '<div class="decision-facts">' +
              '<label class="check-inline"><input type="checkbox" id="composer-private-only" ' + (draft.privateOnly ? 'checked' : '') + '> <span>不分享，僅限此自有助理處理，禁止轉交</span></label>' +
              '<div class="field-grid grid-2">' +
                '<label class="field-label">專案名稱（留空不載入專案偏好與參考）<input type="text" id="composer-project" class="text-input" maxlength="80" value="' + esc(draft.project) + '" placeholder="例如：甲案"></label>' +
                '<label class="field-label">本次限定做法（只用這一次）<input type="text" id="composer-once" class="text-input" maxlength="200" value="' + esc(draft.once) + '" placeholder="例如：金額附台幣參考"></label>' +
              '</div>' +
              draftShelf(targetInfo,draft) +
              (isDirect && !draft.sourceVersion ? '<label class="inline-row-sm"><input type="checkbox" id="composer-decisions" ' +
                (draft.includeDecisions?'checked':'') + '>附加同專案目前有效的已確認事項（排除休眠計畫與舊決定）</label>' : '') +
              (targetInfo.mode === 'project'
                ? '<label class="field-label mt-sm">核對原文（僅供主機比對）<input type="text" id="composer-reference" class="text-input" maxlength="500" value="' + esc(draft.reference) + '" placeholder="貼上含關鍵事實的原句"></label>'
                : '') +
              '<div class="action-cluster mt-md">' +
                '<button type="button" class="btn-secondary" data-act="preview-desk">預覽並限定本人助理接收</button>' +
                (previewData ? '<button type="button" class="btn-ghost" data-act="clear-desk-preview">取消附加</button>' : '') +
              '</div>' +
              (previewData
                ? '<div class="alert-banner ok mt-md" id="workspace-preview"><div class="alert-body"><strong>已預覽本次附加範圍（記憶模式：' + esc(previewData.mode || state.summary?.desk?.mode || 'normal') + '）</strong>' +
                    (previewData.preview.length ? previewData.preview.map(r => {
                      const source = {personal:'個人偏好', assistant:'助理偏好', project:'專案偏好', once:'僅限本次', decision:'已確認事項', reference:'正式參考'}[r.scope];
                      return '<p>' + esc(source || '其他來源') + ' · ' + esc(r.field) + ' · ' + esc(r.value) + '</p>';
                    }).join('') : '<p>沒有附加資料</p>') +
                    (draft.once.trim() ? '<p>本次做法優先於同欄位的偏好，不會改寫原設定。</p>' : '') +
                    '<p>僅供指定的自有助理，禁止轉交。</p>' +
                  '</div></div>'
                : '<p class="muted mt-sm">目前不會自動附加任何工作偏好或正式參考；按上方按鈕預覽確認後才會帶入。</p>') +
            '</div>' +
          '</details>'
        : '') +
      (state.composer.verb === 'dispatch' ? '<details class="inline-details quick-phrases"><summary>常用指令</summary><div class="chip-row">' +
        '<button type="button" class="insert-chip" data-act="insert-phrase" data-val="保留原幣並標出計費週期差異，">＋保留原幣</button>' +
        '<button type="button" class="insert-chip" data-act="insert-phrase" data-val="列出未載明或證據不足的缺漏條款，">＋標出缺漏</button>' +
        '<button type="button" class="insert-chip" data-act="insert-phrase" data-val="先列結論，明天再看。">＋先列結論</button>' +
      '</div></details>' : '') +
    '</section>';

    return composerHtml;
  }

  function closeComposer() {
    state.composerOpen = false;
    render();
    const entry = document.querySelector('.mobile-create');
    if (entry?.offsetWidth) entry.focus({preventScroll:true});
  }

  function renderComposerDrawer() {
    if (!state.composerOpen) return '';
    return '<div class="drawer-scrim" role="dialog" aria-modal="true" aria-label="交辦任務">' +
      '<div class="drawer-panel">' +
        '<div class="sheet-grabber" aria-hidden="true"></div>' +
        '<div class="drawer-header"><div class="drawer-header-text"><h2>新增交辦</h2>' +
        '<p class="muted">寫下要做的事，確認助理後送出。</p></div>' +
        '<button type="button" class="sheet-close-btn" data-act="close-composer" aria-label="關閉交辦抽屜">✕</button></div>' +
        '<div class="drawer-body">' + renderComposer() +
          '<div class="create-options"><button type="button" class="btn-secondary" data-act="open-sheet" data-sheet="add-muse">新增助理</button>' +
          '<button type="button" class="btn-secondary" data-act="open-sheet" data-sheet="new-routine">新增排程</button></div></div>' +
      '</div>' +
    '</div>';
  }

  // ==================== VIEW: TASKS (TAB 2) ====================
  function renderSupplements(task,cur) {
    const visible = cur?.status === 'in_progress' && cur.stopState === 'none' && cur.externalRef?.claimedAt &&
      !task.grantId && !task.team && !task.teamRoot && !task.roomId && !cur.automatic &&
      activeBinding(cur.worker)?.bindingId === cur.bindingId;
    const attrs = visible ? ' data-task="' + esc(task.taskId) + '" data-attempt="' + esc(cur.attemptId) +
      '" data-binding="' + esc(cur.bindingId) + '"' : '';
    const records = task.attempts.flatMap(a => (a.supplements || []).map(s => {
      const live = a === cur && visible && s.status === 'pending';
      const status = {accepted:'已採用',declined:'無法採用',withdrawn:'已撤回',pending:live?'待接收':'尚未取得回覆'}[s.status];
      return '<div class="decision-facts"><strong>' + status + ' · ' + fmtTime(s.at) + '</strong><p class="reading">' + esc(s.text) + '</p>' +
        (s.reason ? '<p>影響與理由　' + esc(s.reason) + ' · ' + fmtTime(s.respondedAt) + '</p>' : '') +
        (live ? '<button class="btn-ghost" data-act="withdraw-supplement" data-id="' + esc(s.id) + '"' + attrs + '>撤回待處理要求</button>' : '') + '</div>';
    })).join('');
    const form = visible && !cur.supplements?.some(s=>s.status==='pending') ?
      '<details class="inline-details"><summary>補充這一輪的要求</summary><p>只交給原執行者，保留原目標、限制及授權。等候下一次查收。</p>' +
      '<textarea class="composer-textarea supplement-input" maxlength="1000" data-attempt="' + esc(cur.attemptId) + '">' +
      esc(state.supplements[cur.attemptId]?.text) + '</textarea><button class="btn-secondary" data-act="send-supplement"' +
      attrs + ' data-previous="' + esc(cur.supplements?.at(-1)?.id) + '">交給原助理</button></details>' : '';
    return records + form;
  }

  function detailView(list,detail,open,tabs='') {
    if (!open) return list;
    const controls = isPhone() ? '' : desktopControls(tabs);
    if (isPhone()) list = '';
    return '<div class="detail-layout"><div class="detail-list">' + list + '</div>' +
      '<div class="detail-drawer" role="region" aria-label="工作詳情">' + controls + detail + '</div></div>';
  }

  function desktopControls(tabs) {
    const width=state.preferences.columns || 'balanced';
    return '<div class="desktop-layout"><details class="inline-details"><summary>調整閱讀寬度</summary>' +
      [['narrow','加寬內容'],['balanced','標準'],['wide','縮窄內容']].map(([val,label])=>
        '<button class="pill-btn" data-act="appearance" data-field="columns" data-val="' + val +
        '" aria-pressed="' + (val===width) + '">' + label + '</button>').join('') + '</details>' +
      tabs + '</div>';
  }

  function sourceImpactChanges(parentTask, source, impact) {
    if (!parentTask || !source?.latestAttemptId || !impact?.sourceLines?.length) return [];
    const oldAttempt = (parentTask.attempts || []).find(a => a.attemptId === source.attemptId);
    const newAttempt = (parentTask.attempts || []).find(a => a.attemptId === source.latestAttemptId);
    const oldLines = String(oldAttempt?.summary || '').split(/\\r?\\n/);
    const newLines = String(newAttempt?.summary || '').split(/\\r?\\n/);
    return impact.sourceLines.map(line => ({
      line,
      before: (oldLines[line - 1] ?? '').trim().slice(0, 200),
      after: (newLines[line - 1] ?? '').trim().slice(0, 200),
    }));
  }

  function clearConversation(panel) {
    const box=panel.querySelector('[role=status]');
    box.request=null;
    box.replaceChildren();
  }
  window.addEventListener('pagehide',()=>document.querySelectorAll('.conversation-check').forEach(clearConversation));

  function conversationPanel(task,attempt) {
    const pin=task.sourcePin;
    const origin=pin?.source==='muse' && pin.kind==='history' && pin.bindingId===attempt?.bindingId;
    const receipt=attempt?.nativeMessage;
    const binding=activeBinding(attempt?.worker);
    const canCompare=!receipt && attempt?.status==='done' && attempt.summary && task.allowSharing===false &&
      !task.team && !task.teamRoot && !task.roomId && !task.grantId && !task.project && !attempt.grantId &&
      attempt.externalRef?.claimedAt && binding?.bindingId===attempt.bindingId && binding?.identityKey &&
      !binding.profileDisabled && state.summary.sourceReaders?.includes('muse') &&
      !['fresh','project'].includes(state.summary.desk?.mode);
    if (!origin && !receipt && !canCompare) return '<p class="muted">任務討論 · 原對話未連接，可複製全文回原對話。</p>';
    const button=(mode,label)=>'<button class="btn-ghost" data-act="check-message" data-task="'+esc(task.taskId)+
      '" data-attempt="'+esc(attempt.attemptId)+'" data-mode="'+mode+'">'+label+'</button>';
    return '<details class="inline-details conversation-check" data-worker="' + esc(attempt.worker) +
      '" data-bid="' + esc(attempt.bindingId) + '"><summary>' +
      (origin?'交辦來源與交件核對':receipt?'核對原生交件':'沒有回執 · 比對 Muse 訊息') + '</summary>' +
      '<p class="muted">只讀取原助理的資料，不會發送訊息。</p>' +
      (origin?button('origin','重讀交辦來源'):'')+(receipt?button('receipt','核對原生交件'):'')+
      (canCompare?'<p>先在近期索引找接單後首行相同的助理訊息。選定後才核對全文。</p>' +
        button('locate','尋找相同首行'):'') +
      '<div role="status" class="reading"></div></details>';
  }

  function renderSourceLinks(task) {
    const links=state.library?.links;
    const node=links?.[task.taskId];
    if (!node) return '';
    const impact=state.library?.impact?.[task.taskId];
    const byId=new Map(ownRootTasks().map(t=>[t.taskId,t]));
    const open=(id,label)=>'<button type="button" class="btn-secondary" data-act="open-artifact" data-attempt="'+
      esc(id)+'">'+esc(label)+'</button>';
    let html=node.unavailable?'<p>原引用版本或連線已失效，無法核對來源。</p>':'';
    const source=node.source;
    if (source && byId.has(source.taskId)) {
      const parentTask = byId.get(source.taskId);
      html+='<p>引用「'+esc(parentTask.title)+'」第 '+source.number+' 版</p>'+
        open(source.attemptId,'查看引用版');
      if (source.latestAttemptId) html+=open(source.latestAttemptId,'查看新版 · 第 '+source.latestNumber+' 版');
      if (node.needsReview) html+='<p class="status-tag warm">'+
        (source.latestAttemptId?'原件已有新版':'上游來源已有新版，請從引用版回溯')+'，請核對。仍保留原引用。</p>';
      const changed = sourceImpactChanges(parentTask, source, impact);
      if (changed.length) {
        html+='<details class="inline-details source-impact-diff" open><summary>原件變更段落定位（'+changed.length+' 段）</summary>'+
          changed.map(c=>'<p class="muted"><strong>第 '+c.line+' 段：</strong>'+
            (c.before?'原「'+esc(c.before)+'」':'（新增）')+' → '+
            (c.after?'新「'+esc(c.after)+'」':'（移除）')+'</p>').join('')+
          (impact?.derivedLines?.length
            ? '<p><strong>可能受影響的衍生段落：</strong>第 '+impact.derivedLines.map(i=>i+1).join('、')+' 段</p>'
            : '')+
          (impact?.attemptId
            ? '<div class="action-cluster mt-sm"><button type="button" class="btn-secondary" data-act="draft-source-revision" data-task="'+esc(task.taskId)+'" data-attempt="'+esc(impact.attemptId)+'">帶入修訂草稿（不自動送出）</button></div>'
            : '')+
          '</details>';
      }
    }
    if (node.children.length) {
      html+='<strong>衍生工作</strong>';
      for (const child of node.children) {
        const derived=byId.get(child.taskId);
        if (!derived) continue;
        html+='<button type="button" class="flat-row row-col" data-act="open-task" data-task="'+esc(child.taskId)+'">'+
          '<strong>'+esc(derived.title)+'</strong><span>引用第 '+child.number+' 版 · '+esc(taskStatusLabel(derived))+
          (links[child.taskId]?.needsReview?' · 來源更新待核對':'')+'</span></button>';
      }
    }
    if (node.routines?.length) {
      const rtUpdates = state.library?.routineUpdates || {};
      html+='<strong>衍生排程</strong>';
      for (const rt of node.routines) {
        html+='<div class="flat-row row-col"><strong>'+esc(rt.name)+'</strong><span>引用第 '+rt.number+' 版'+
          (rtUpdates[rt.routineId]?' · 來源更新待核對（最新第 '+rtUpdates[rt.routineId].latestNumber+' 版）':'')+'</span></div>';
      }
    }
    return html?'<section class="decision-facts source-links" aria-label="來源與衍生工作">'+html+'</section>':'';
  }

  function renderTaskHistory(task) {
    const halted = (task.attempts || []).map((a, idx) => ({ a, num: idx + 1 }))
      .filter(({ a }) => ['cancelled', 'stopped'].includes(a.status) || a.stopState !== 'none');
    const approvals = (task.attempts || []).flatMap(a => {
      const m = state.library?.versions?.[a.attemptId];
      return (m?.previousApprovals || []).map(item => ({ versionNum: m.number, at: item.at, lines: item.lines }));
    });
    const projDecisions = task.project ? (state.summary.desk?.decisions || []).filter(d => d.project === task.project) : [];
    const supersededDecisions = projDecisions.filter(d => d.supersededBy || d.status === 'superseded');
    if (!halted.length && !approvals.length && !supersededDecisions.length && !(task.revisions?.length)) return '';
    let body = '';
    if (halted.length) {
      body += '<p><strong>取消／停止紀錄</strong></p>' + halted.map(({ a, num }) =>
        '<p class="muted">第 ' + num + ' 輪 · ' + esc(taskStatusLabel({ status: a.status })) +
        ' · ' + fmtTime(a.updatedAt) +
        (a.stopReason || a.stopNote || a.summary ? ' · ' + esc(a.stopReason || a.stopNote || a.summary) : '') +
        (a.uncertainExternalAction ? '（可能有未確認外部動作）' : '') + '</p>'
      ).join('');
    }
    if (task.revisions?.length) {
      body += '<p><strong>修訂請求紀錄</strong></p>' + task.revisions.map((r, i) =>
        '<p class="muted">修訂 #' + (i + 1) + ' · ' + fmtTime(r.at || r.createdAt) + ' · ' + esc((r.feedback || '').slice(0, 140)) + '</p>'
      ).join('');
    }
    if (approvals.length) {
      body += '<p><strong>先前後續核准／改選紀錄</strong></p>' + approvals.map(ap =>
        '<p class="muted">v' + ap.versionNum + ' 曾於 ' + fmtTime(ap.at) + ' 核准第 ' + (ap.lines || []).map(i => i + 1).join('、') + ' 段（已被較新採用取代，舊核准僅屬原版）</p>'
      ).join('');
    }
    if (supersededDecisions.length) {
      body += '<p><strong>專案已取代決定</strong></p>' + supersededDecisions.map(d =>
        '<p class="muted">「' + esc(d.title || d.value) + '」已被較新決定取代' + (d.supersededAt ? ' · ' + fmtTime(d.supersededAt) : '') + '</p>'
      ).join('');
    }
    return '<details class="inline-details task-history"><summary>取消與取代歷程</summary>' + body + '</details>';
  }

  function rememberList() {
    if (!isPhone()) return;
    if (state.mobileDetail || state.sheet) {
      state.detailReturn=null;
      return;
    }
    state.detailReturn={tab:state.tab, y:window.scrollY, filter:state.artifactFilter, search:state.searchOpen};
  }

  function backLabel(fallback) {
    if (state.detailReturn?.search) return '返回搜尋結果';
    return state.detailReturn?.tab==='home'?'返回今日待決':fallback;
  }

  function renderTeamProgress(root) {
    const steps = root.team?.steps;
    if (!Array.isArray(steps) || !steps.length || root.redacted || root.grantId || root.roomId ||
        (root.ownerMemberId || 'owner') !== 'owner') return '';
    const rows = steps.map(step => {
      const child = state.tasks.find(t => t.taskId === step.taskId && t.teamRoot === root.taskId);
      if (!child || child.redacted || child.grantId || child.roomId || child.roomReview ||
          (child.ownerMemberId || 'owner') !== 'owner') return null;
      const attempt = child.attempts?.find(a => a.attemptId === child.currentAttemptId);
      if (!attempt || attempt.grantId || attempt.worker !== step.workerId) return null;
      return {step, child, attempt};
    });
    const done = rows.filter(r => r?.child.status === 'done').length;
    const lead = root.attempts?.find(a => a.attemptId === root.currentAttemptId);
    const comparison = rows.includes(null) ? null : root.team.comparison;
    const checks = {
      pending: '等待核對交件', conflict: '核對結果不一致，需釐清差異',
      contradicted: '原件與核對值不符，請核對方案與條件',
      unverified: '數值一致，尚缺原件佐證', incomplete: '缺少來源或引文',
      unknown: '尚未取得可核對的數值', 'same-worker': '需由不同助理獨立核對',
      match: '核對通過'
    };
    const verified = !root.team.check || comparison?.status === 'match';
    const retry = root.status === 'blocked' && lead?.stopState === 'stop_confirmed';
    const canSupply = comparison && ['unverified','contradicted'].includes(comparison.status) &&
      root.team.mode==='project' && !root.pendingQuestion && !state.summary?.paused?.active &&
      (retry || (root.status==='in_progress' && lead?.stopState==='none'));
    const complete = verified && done === rows.length && root.status === 'done' && lead?.status === 'done' && !!lead.summary?.trim();
    const outcome = complete ? '查看彙整成果' : root.status !== 'in_progress' ? taskStatusLabel(root) :
      !verified && done === rows.length ? '等待核對通過後再彙整' :
      done === rows.length ? '等待主助理彙整' : rows.includes(null) ? '分工資料不完整' : '等待分工交件';
    const html = '<section class="team-progress" aria-label="本次分工"><strong>本次分工</strong> · 已交件 '+done+' / '+rows.length+
      (comparison ? '<div class="team-check" role="status"><strong>'+esc(checks[comparison.status] || '核對中')+
        '</strong><p>'+esc(comparison.question)+'</p></div>' : '')+
      (canSupply ? '<details class="team-reference"><summary>補充核對原件</summary>'+
        '<label>貼上含方案、金額和適用條件的一行原文（4 至 500 字）'+
        '<textarea maxlength="500" rows="3" autocomplete="off" spellcheck="false"></textarea></label>'+
        '<p>原文會存入這件任務，用來核對交件。'+(retry?'送出會重新排入主助理的工作佇列。':'送出會通知主助理重新核對。')+'</p>'+
        '<p role="alert"></p><button class="btn-primary" data-act="supply-reference" data-task="'+esc(root.taskId)+
        '" data-attempt="'+esc(lead.attemptId)+'">'+(retry?'補充並重新排入':'補充並通知主助理')+'</button></details>' : '')+
      '<div class="team-lead">'+esc(workerLabel(lead?.worker || primaryId()))+' · 統籌</div><div class="team-branches">'+
      rows.map((row,index) => {
        if (!row) return '<p>暫無可顯示的分工資料</p>';
        const {step, child, attempt} = row;
        const summary = child.status === 'done' ? attempt.summary || '' : '';
        const version = child.attempts.indexOf(attempt)+1;
        const value = index<2 && summary && comparison?.values?.[index];
        const cited = complete && Array.isArray(lead.review) && lead.review.find(r =>
          r.attemptId === attempt.attemptId && typeof r.quote === 'string' && r.quote && summary.includes(r.quote));
        const question = child.status === 'waiting_input' && activeDecisions().some(q =>
          q.taskId === child.taskId && q.attemptId === attempt.attemptId);
        return '<details><summary><strong>'+esc(workerLabel(step.workerId))+'</strong><span>'+
          (version>1?'第 '+version+' 版 · ':'')+esc(taskStatusLabel(child))+'</span><b>'+esc(step.criterion)+'</b>'+
          (value ? '<small>核對值 · '+esc(value)+'</small>' : '')+'</summary>'+
          (step.skill ? '<small>使用能力 · '+esc(step.skill)+'</small>' : '')+
          (typeof step.reason === 'string' && step.reason ? '<p>分派原因 · '+esc(step.reason)+'</p>' +
            '<small>依派送當時的自有助理名單與排除條件選擇。僅此子項，未授權讀取其他工作或私人記憶。</small>' : '')+
          (question ? '<button class="btn-primary" data-act="focus-question" data-task="'+esc(child.taskId)+'">前往回答</button>' : '')+
          (cited ? '<small>彙整引用 · '+esc(cited.quote)+'</small>' : '')+
          (summary && summary !== cited?.quote ? '<p class="reading">'+esc(summary)+'</p>' : '')+'</details>';
      }).join('')+'</div><div class="team-outcome">'+
      (complete ? '<button class="btn-secondary" data-act="open-artifact" data-attempt="'+esc(lead.attemptId)+'">'+outcome+'</button>' : esc(outcome))+
      '</div></section>';
    return {html, complete};
  }

  function renderTasks() {
    const phone = isPhone();
    const roots = ownRootTasks().filter(t => {
      if (state.taskFilter === 'attention') return t.status === 'waiting_input' || t.status === 'blocked';
      if (state.taskFilter === 'active') return ['queued', 'dispatched', 'in_progress', 'waiting_input'].includes(t.status);
      if (state.taskFilter === 'done') return t.status === 'done';
      return true;
    });
    const rooms = state.summary?.rooms || [];

    const listPane = '<div class="collection task-collection">' +
      '<div class="section-bar mt-0"><h1>任務與排程</h1>' +
        (state.summary?.paused?.active
          ? '<button type="button" class="btn-secondary" data-act="resume-all">恢復派工</button>'
          : '<button type="button" class="btn-danger" data-act="pause-all">暫停派工</button>') + '</div>' +
      '<div class="list-tools"><button class="btn-ghost" data-act="find-in-list" data-kind="tasks">搜尋任務</button>' +
      '<button class="btn-ghost" data-act="jump-section" data-section="discussion">討論</button>'+
      '<button class="btn-ghost" data-act="jump-section" data-section="schedule">排程</button></div>'+
      '<div class="verb-pills mb-md task-filters">' +
        [['all', '全部'], ['attention', '待處理'], ['active', '進行中'], ['done', '已完成']].map(([k, l]) =>
          '<button type="button" class="pill-btn" data-act="task-filter" data-val="' + k + '" aria-pressed="' + (state.taskFilter === k) + '">' + l + '</button>'
        ).join('') +
      '</div>' +
      '<div class="flat-list">' +
        (roots.length ? roots.map(t => {
          const cur = (t.attempts || []).find(a => a.attemptId === t.currentAttemptId);
          const sel = !phone && state.mobileDetail !== 'room' && state.selectedTaskId === t.taskId;
          return '<button type="button" class="flat-row" data-act="select-task" data-task="' + esc(t.taskId) + '" aria-current="' + sel + '">' +
            '<div class="row-main"><strong>' + esc(t.title) + '</strong><small>' + portrait(cur?.worker,false) + esc(workerLabel(cur?.worker)) + ' · ' + fmtTime(t.updatedAt) + ' · ' + fmtElapsed(t) + '</small></div>' +
            '<span class="status-tag '+(t.status==='blocked'?'danger':t.status==='waiting_input'?'warm':t.status==='done'?'ok':'neutral')+'">' + esc(taskStatusLabel(t)) + '</span>' +
          '</button>';
        }).join('') : '<div class="flat-row"><div class="row-main"><small>此篩選下尚無任務。</small></div></div>') +
      '</div>' +
      '<div id="discussion-section" class="section-bar"><h2>專案共同討論</h2><button type="button" class="btn-ghost" data-act="open-sheet" data-sheet="new-room">＋ 發起</button></div>' +
      '<div class="flat-list">' +
        (rooms.length ? rooms.map(r =>
          '<button type="button" class="flat-row" data-act="select-room" data-room="' + esc(r.id) + '" aria-current="' + (state.mobileDetail === 'room' && state.selectedRoomId === r.id) + '">' +
            '<div class="row-main"><strong>' + esc(r.project) + ' · ' + esc(r.topic.slice(0, 40)) + '</strong><small>主持：' + esc(workerLabel(r.host?.workerId)) + ' · 第 ' + r.round + ' 輪' + (r.objections?.length ? ' · 未處理異議 ' + r.objections.length : '') + '</small></div>' +
            '<span class="status-tag ' + (r.closed ? 'neutral' : r.objections?.length ? 'warm' : 'ok') + '">' + (r.closed ? '已結束' : r.result ? '已整合' : '進行中') + '</span>' +
          '</button>'
        ).join('') : '<div class="flat-row"><div class="row-main"><small>尚未發起專案共同討論。</small></div></div>') +
      '</div>' +
      '<div id="schedule-section" class="section-bar"><h2>例行排程</h2><button type="button" class="btn-ghost" data-act="open-sheet" data-sheet="new-routine">＋ 新增排程</button></div>' +
      '<div class="flat-list">' +
        (state.routines.length ? state.routines.map(r => {
          const rtUpd = state.library?.routineUpdates?.[r.routineId];
          return '<div class="flat-row row-wrap">' +
            '<div class="row-main"><strong>' + esc(r.name) + (rtUpd ? ' <span class="status-tag warm">來源有新版 v' + rtUpd.number + '→v' + rtUpd.latestNumber + '</span>' : '') + '</strong><small>' + esc(r.scheduleLabel || '') + ' · ' + esc(workerLabel(r.requestedTarget)) + ' · 下次開始 ' + (r.next ? fmtTime(r.next) : '—') + '</small>' +
            '<small>本機 · ' + esc(r.schedule?.timeZone || '固定時差') + ' · 逾 ' + (r.schedule.graceMinutes ?? 120) + ' 分鐘略過' +
            (r.schedule.freshMinutes ? ' · 資料時效 ' + r.schedule.freshMinutes + ' 分鐘' : '') +
            ' · 已執行 ' + r.runCount + ' 次 · 略過或失敗 ' + r.skipCount + ' 次</small>' +
            routineHistory(r) + '</div>' +
            '<div class="action-cluster">' +
              '<button type="button" class="btn-secondary" data-act="routine-toggle" data-id="' + esc(r.routineId) + '" data-next="' + (!r.enabled ? '1' : '0') + '">' + (r.enabled ? '暫停' : '啟用') + '</button>' +
              (r.enabled && r.next ? '<button class="btn-ghost" data-act="routine-skip" data-id="' + esc(r.routineId) +
                '" data-slot="' + esc(r.skipSlot ? '' : r.next.key) + '" data-plan="' + esc(r.planId) + '">' + (r.skipSlot?'取消略過':'略過一次') + '</button>' +
                '<details><summary>暫停到指定時間</summary><label>裝置時間<input class="text-input" type="datetime-local"></label>' +
                '<button class="btn-secondary" data-act="routine-pause-until" data-id="' + esc(r.routineId) + '" data-plan="' + esc(r.planId) + '">暫停至指定時間</button>' +
                (r.pauseUntil ? '<button class="btn-ghost" data-act="routine-pause-until" data-reset="1" data-id="' + esc(r.routineId) +
                  '" data-plan="' + esc(r.planId) + '">取消暫停至 ' + fmtTime(r.pauseUntil) + '</button>' : '') + '</details>' : '') +
              '<button type="button" class="btn-ghost" data-act="routine-run" data-id="' + esc(r.routineId) + '">手動執行</button>' +
              '<button type="button" class="btn-danger" data-act="routine-del" data-id="' + esc(r.routineId) + '">刪除</button>' +
            '</div>' +
          '</div>';
        }).join('') : '<div class="flat-row"><div class="row-main"><small>尚未設定本機排程。</small></div></div>') +
      '</div>' +
    '</div>';

    function routineHistory(r) {
      const runs = ownRootTasks().filter(t=>t.routineId===r.routineId);
      const outcome = {'skipped:global-paused':'全域暫停','skipped:operator':'依設定略過',
        'skipped:previous-still-active':'前一件尚未完成',triggered:'已建單','triggered:doorbell-sent':'已建單並通知助理'};
      const result = outcome[r.lastOutcome] || (r.lastOutcome ? '未送達，請核對連線與授權' : '尚未執行');
      return '<details><summary>最近結果 · ' + result + '</summary>' + runs.map(t=>{
        const mark = state.library.versions?.[t.currentAttemptId];
        return '<button class="btn-ghost" data-act="open-task" data-task="' + esc(t.taskId) + '">' + fmtTime(t.createdAt) +
          ' · ' + esc(taskStatusLabel(t)) + (mark ? (mark.read?' · 已讀':' · 未讀') : '') + '</button>';
      }).join('') + '</details>';
    }

    // Detail pane: either Room or Task
    let detailPane = '';
    if (state.mobileDetail === 'room' && state.selectedRoomId) {
      const room = rooms.find(r => r.id === state.selectedRoomId);
      if (room) {
        const unresolvedIds = new Set(room.objections || []);
        const waiting = room.responses.some(r=>!r.comment);
        const pendingGuest = room.guests.some(id=>!room.reviews.some(r=>r.memberId===id));
        const blocked = room.unavailable || waiting || pendingGuest || !room.responses.length || unresolvedIds.size;
        detailPane = '<div class="artifact-workspace">' +
          ('<button type="button" class="btn-ghost mb-sm" data-act="close-detail">' + ICONS.back + backLabel('返回清單') + '</button>') +
          '<div class="decision-head"><span class="status-tag">專案共同討論 · ' + esc(room.project) + '</span><span class="muted">第 ' + room.round + ' / 2 輪 · 預算上限 ' + room.budget + ' 次</span></div>' +
          '<h2 class="mt-sm">' + esc(room.topic) + '</h2>' +
          '<button class="btn-ghost" data-act="refresh">更新討論進度</button>' +
          '<div class="decision-facts">' +
            '<div><strong>主持：</strong>' + esc(workerLabel(room.host?.workerId)) + '</div>' +
            '<div><strong>發言人：</strong>' + (room.speakers?.length ? room.speakers.map(s => esc(workerLabel(s.workerId))).join('、') : '無（僅朋友審稿）') + '</div>' +
            '<div><strong>受邀朋友：</strong>' + (room.guests?.length ? room.guests.length + ' 位' : '無') + '</div>' +
          '</div>' +
          (!room.closed && !room.result
            ? '<div class="action-cluster mb-md">' +
                (!waiting && !room.unavailable && room.round<2 && room.jobs.length+1<room.budget ?
                  room.speakers.map(s=>'<button class="btn-ghost" data-act="room-round" data-id="' + esc(room.id) + '" data-rev="' +
                    room.revision + '" data-speaker="' + esc(s.workerId) + '">只請 ' + esc(workerLabel(s.workerId)) + ' 發言</button>').join('') : '') +
                (room.speakers?.length && room.round < 2 && !room.unavailable && !waiting && room.jobs.length + room.speakers.length < room.budget ? '<button type="button" class="btn-secondary" data-act="room-round" data-id="' + esc(room.id) + '" data-rev="' + room.revision + '">請全員獨立發言</button>' : '') +
                '<button type="button" class="btn-primary" data-act="room-integrate" data-id="' + esc(room.id) + '" data-rev="' + room.revision + '"' + (blocked ? ' disabled' : '') + '>交給主持整合</button>' +
                '<button type="button" class="btn-danger" data-act="room-close" data-id="' + esc(room.id) + '" data-rev="' + room.revision + '">結束討論</button>' +
              '</div>'
            : '') +
          (room.result ? '<button class="btn-secondary" data-act="open-task" data-task="' + esc(room.result) + '">查看主持整合</button>' :
            !room.closed && blocked ? '<p role="status">' + (room.unavailable ? '來源或連線已變更，請重新核對。' :
              unresolvedIds.size ? '請先處理所有異議。' : pendingGuest ? '等待朋友回覆，或撤回尚未回覆的邀請。' :
              waiting ? '請等待助理交件。' : '請先邀請發言。') + '</p>' : '') +
          (room.notes || []).map(n=>'<p class="reading">主持補充 · ' + esc(n) + '</p>').join('') +
          (!room.closed && !room.result ? '<div class="decision-facts"><label>補充給後續發言與整合的助理（不得含私人資料）' +
            '<textarea maxlength="400" class="composer-textarea room-note" data-id="' + esc(room.id) + '">' +
            esc(state.roomNotes[room.id]) + '</textarea></label><button class="btn-secondary" data-act="room-note" data-id="' + esc(room.id) +
            '" data-rev="' + room.revision + '">確認加入討論</button>' + room.guests.map(id =>
              '<button class="btn-ghost" data-act="room-revoke" data-member="' + esc(id) + '" data-id="' + esc(room.id) + '" data-rev="' +
              room.revision + '">撤回 ' + esc(state.membersData?.members?.find(m=>m.memberId===id)?.displayName || id) + ' 的邀請</button>').join('') +
            '</div>' : '') +
          '<h3>發言與審稿意見</h3>' +
          '<div class="flat-list">' +
            (room.responses?.length ? room.responses.map(resp => {
              const isObj = unresolvedIds.has(resp.id);
              const decision = room.decisions.find(d=>d.id===resp.id && d.comment===resp.comment);
              const rd = state.roomDecisionDrafts[resp.id] || { reason: '' };
              return '<div class="flat-row row-col">' +
                '<div class="decision-head"><strong>' + esc(resp.workerId ? workerLabel(resp.workerId) : ('朋友 ' + resp.memberId)) + '</strong><span class="status-tag ' + (resp.vote === 'object' ? 'warm' : resp.vote === 'agree' ? 'ok' : 'neutral') + '">' + (resp.vote === 'agree' ? '同意' : resp.vote === 'object' ? '異議' : resp.status || '等待中') + '</span></div>' +
                '<p class="reading">' + esc(resp.comment || '尚未送回意見') + '</p>' +
                (decision ? '<p>已' + (decision.decision==='accept'?'採納':'決定不採納') + ' · ' + esc(decision.reason) + '</p>' : '') +
                (isObj
                  ? '<div class="mt-sm"><input type="text" class="text-input room-dec-input" data-resp="' + esc(resp.id) + '" value="' + esc(rd.reason) + '" placeholder="請寫明採納或不採納這項異議的理由…">' +
                    '<div class="action-cluster mt-sm">' +
                      '<button type="button" class="btn-primary" data-act="room-resolve" data-id="' + esc(room.id) + '" data-rev="' + room.revision + '" data-resp="' + esc(resp.id) + '" data-dec="accept">採納異議</button>' +
                      '<button type="button" class="btn-secondary" data-act="room-resolve" data-id="' + esc(room.id) + '" data-rev="' + room.revision + '" data-resp="' + esc(resp.id) + '" data-dec="reject">不採納並留紀錄</button>' +
                    '</div></div>'
                  : '') +
              '</div>';
            }).join('') : '<div class="flat-row"><small class="muted">尚無發言回覆。</small></div>') +
          '</div>' +
        '</div>';
      }
    }

    if (!detailPane) {
      const task = ownRootTasks().find(t => t.taskId === state.selectedTaskId) || roots[0] || null;
      if (!task) {
        detailPane = '<div class="artifact-workspace"><h2>尚無選取的主任務</h2><p class="muted mt-sm">從首頁交辦新工作，或從左側清單點選一筆任務查看完整時間軸。</p></div>';
      } else {
        const cur = (task.attempts || []).find(a => a.attemptId === task.currentAttemptId);
        const sIdx = stageIndexOf(task);
        const stages = ['1. 排隊中', '2. 已接單', '3. 執行中', '4. 等你回覆', '5. 已交件'];
        const showQuestion = task.pendingQuestion && activeDecisions().some(q=>q.taskId===task.taskId);
        const doneVer = (task.attempts || []).filter(a => a.status === 'done' && a.summary?.trim());
        const flow = renderTeamProgress(task);
        const isActive = ['queued', 'dispatched', 'in_progress', 'waiting_input'].includes(task.status);
        const needsStopConfirm = cur && (cur.stopState === 'stop_requested' || cur.stopState === 'stop_unknown');
        const scd = state.stopConfirmDrafts[task.taskId] || { confirmed: false, uncertain: true, shareable: false };

        detailPane = '<div class="artifact-workspace' + (isPhone() ? ' detail-mobile-chat' : '') + '">' +
          ('<button type="button" class="btn-ghost mb-sm" data-act="close-detail">' + ICONS.back + backLabel('返回任務清單') + '</button>') +
          '<div class="chat-top-row">' + portrait(cur?.worker, false) +
            '<div class="chat-top-meta"><h2 class="mt-0">' + esc(task.title) + '</h2>' +
            '<div class="decision-head"><span class="status-tag">' + esc(taskStatusLabel(task)) + '</span>' +
            '<span class="muted">' + esc(workerLabel(cur?.worker)) + ' · ' + fmtTime(task.updatedAt) + '</span></div></div></div>' +
          (isPhone()
            ? '<div class="chat-stream">' +
                '<div class="chat-bubble user">' + esc(task.prompt) + '</div>' +
                (task.answeredQuestions || []).map(aq =>
                  '<div class="chat-bubble assistant"><div class="chat-bubble-meta">追問 · ' + fmtTimeShort(aq.answeredAt) + '</div><p class="reading">' + esc(aq.question) + '</p></div>' +
                  '<div class="chat-bubble user">' + esc(aq.answer) + '</div>'
                ).join('') +
                (task.attempts || []).map((a, idx) =>
                  a.attemptId===cur?.attemptId && showQuestion && !a.summary && !a.error ? '' :
                  '<div class="chat-bubble assistant">' +
                    '<div class="chat-bubble-meta">' + esc(workerLabel(a.worker)) + ' · 第 ' + (idx + 1) + ' 輪 · ' + fmtTimeShort(a.updatedAt) + '</div>' +
                    '<p class="reading">' + esc(a.summary || (a.error==='worker-blocked'?'助理暫時無法繼續':a.error) || taskStatusLabel({status:a.status})) + '</p>' +
                  '</div>'
                ).join('') +
                (doneVer.length
                  ? '<div class="result-card-preview">' +
                      '<div class="result-card-head"><strong>' + esc(task.title) + '</strong><span class="status-tag ok">已交件 ' + doneVer.length + ' 版</span></div>' +
                      '<p class="reading muted">' + esc((doneVer[doneVer.length - 1].summary || '').slice(0, 120)) + '</p>' +
                      (flow ? '' : '<div class="action-cluster">' +
                        '<button type="button" class="btn-primary" data-act="open-artifact" data-attempt="' + esc(doneVer[doneVer.length - 1].attemptId) + '">查看成果</button>' +
                        '<button type="button" class="btn-secondary" data-act="desk-track-task" data-id="' + esc(task.taskId) + '">追蹤 30 天</button>' +
                      '</div>') +
                    '</div>'
                  : '') +
              '</div>'
            : '') +
          (doneVer.length
            ? '<section class="result-card-preview" aria-label="交件答案"><div class="result-card-head"><strong>答案</strong><span class="status-tag ok">已交件 · ' + fmtElapsed(task) + '</span></div>' +
              '<p class="reading">' + esc(doneVer[doneVer.length - 1].summary) + '</p>' +
              '<div class="action-cluster"><button type="button" class="btn-secondary" data-act="copy-text" data-val="' + esc(doneVer[doneVer.length - 1].summary) + '">複製結果</button></div></section>'
            : '') +
          (['blocked','failed','stopped','cancelled'].includes(task.status)
            ? '<div class="action-cluster mb-md"><button type="button" class="btn-primary" data-act="retry-task" data-task="' + esc(task.taskId) + '">重新交辦這件工作</button></div>'
            : '') +
          (flow?.html || '') +
          conversationPanel(task,cur) +
          (isPhone() ? '' : '<div class="brief"><small>原始委託</small><p class="reading">' + esc(task.prompt) + '</p></div>')+
          (showQuestion ? '<div class="decision-facts task-question"><strong>等你回覆</strong><p>'+esc(task.pendingQuestion.question)+
            '</p><button class="btn-primary" data-act="focus-question" data-task="'+esc(task.taskId)+'">前往回答</button></div>':'')+
          (task.status==='blocked'?'<p class="task-warning">工作受阻。請先核對最後回報與外部結果，再決定下一步。</p>':'')+
          renderSourceLinks(task) +
          renderTaskHistory(task) +
          (task.sourcePin ? '<p>指定來源 · ' + (task.sourcePin.source==='muse'?'Muse 原生':'OmniKeep') +
            ' · 版本 ' + esc(task.sourcePin.version) + ' · 僅原連線可讀。若來源失效，請停止後重新選擇。</p>' : '') +
          '<details class="inline-details task-progress"><summary>處理進度與連線資訊</summary>'+
          '<small class="muted tabular">' + esc(task.taskId) + '</small>' +
          '<div class="lifecycle-track" role="list">' +
            stages.map((lbl, i) => {
              let c = 'step-pill';
              if (i === sIdx) c += (task.status === 'waiting_input' ? ' blocked' : ' active');
              else if (i < sIdx) c += ' done';
              return '<span role="listitem" class="' + c + '">' + lbl + '</span>';
            }).join('') +
            (needsStopConfirm ? '<span class="step-pill blocked">停止確認中</span>' : '') +
            (task.status === 'blocked' ? '<span class="step-pill blocked">受阻</span>' : '') +
          '</div>' +
          '<div class="decision-facts">' +
            '<div><strong>負責助理：</strong>' + esc(workerLabel(cur?.worker)) + '（第 ' + (task.attempts?.length || 1) + ' 輪 · 連線 ' + esc(cur?.bindingId ? cur.bindingId.slice(0, 8) : '未綁定') + '）</div>' +
          '</div></details>'+
          '<div class="decision-facts">' +
            '<div><strong>專案與分享邊界：</strong>' + esc(task.project || '未指定專案（預設不讀專案記憶）') + ' · ' + (task.allowSharing === false ? '僅限此自有助理，禁止轉交' : '依工作區授權') + '</div>' +
          '</div>' +
          '<div class="action-cluster mb-md">' +
            (doneVer.length && !flow?.complete ? '<button type="button" class="btn-primary" data-act="open-artifact" data-attempt="' + esc(doneVer[doneVer.length - 1].attemptId) + '">前往成果查看交件（' + doneVer.length + ' 版）</button>' : '') +
            '<button class="btn-ghost" data-act="desk-track-task" data-id="' + esc(task.taskId) + '">追蹤 30 天</button>' +
            '<button type="button" class="btn-secondary" data-act="copy-text" data-val="' + esc(task.prompt) + '">複製委託內容</button>' +
            (isActive && cur?.stopState === 'none' ? '<button type="button" class="btn-danger" data-act="stop-request" data-task="' + esc(task.taskId) + '" data-attempt="' + esc(cur.attemptId) + '">請求停止</button>' : '') +
          '</div>' +
          (needsStopConfirm
            ? '<div class="alert-banner danger row-col">' +
                '<strong>確認停止（預設不假設安全，請核對後勾選）</strong>' +
                '<label class="check-inline"><input type="checkbox" class="stop-chk" data-task="' + esc(task.taskId) + '" data-field="confirmed" ' + (scd.confirmed ? 'checked' : '') + '> <span>已確認原執行端停止</span></label>' +
                '<label class="check-inline"><input type="checkbox" class="stop-chk" data-task="' + esc(task.taskId) + '" data-field="uncertain" ' + (scd.uncertain ? 'checked' : '') + '> <span>可能有未確認的外部動作（勾選時禁止不安全重做或換手）</span></label>' +
                '<label class="check-inline"><input type="checkbox" class="stop-chk" data-task="' + esc(task.taskId) + '" data-field="shareable" ' + (scd.shareable ? 'checked' : '') + '> <span>目前進度可安全分享給接手者</span></label>' +
                '<div class="action-cluster mt-sm"><button type="button" class="btn-primary" data-act="stop-confirm" data-task="' + esc(task.taskId) + '" data-attempt="' + esc(cur.attemptId) + '">記錄停止確認結果</button></div>' +
              '</div>'
            : '') +
          renderSupplements(task,cur) +
          (isPhone()
            ? '<details class="inline-details mt-sm"><summary>原始委託與完整時間軸</summary>'
            : '<h3>任務討論與歷程</h3>') +
          (isPhone() ? '<div class="decision-facts"><p class="reading">' + esc(task.prompt) + '</p></div>' : '') +
          '<ul class="timeline-list">' +
            (task.answeredQuestions || []).map(aq =>
              '<li><span class="timeline-time">' + fmtTime(aq.answeredAt) + '</span><strong>追問：</strong>' + esc(aq.question) + '<br><strong>你的決定：</strong>' + esc(aq.answer) + '</li>'
            ).join('') +
            (task.attempts || []).map((a, idx) =>
              '<li><span class="timeline-time">' + fmtTime(a.updatedAt) + '</span><strong>第 ' + (idx + 1) + ' 輪（' + esc(workerLabel(a.worker)) + ' · ' + esc(taskStatusLabel({status:a.status,attempts:[a],currentAttemptId:a.attemptId})) + '）：</strong>' + esc(a.summary || (a.error==='worker-blocked'?'助理暫時無法繼續':a.error) || taskStatusLabel({status:a.status})) + '</li>'
            ).join('') +
          '</ul>' +
          (isPhone() ? '</details>' : '') +
        '</div>';
      }
    }

    return detailView(listPane, detailPane, ['task','room'].includes(state.mobileDetail));
  }

  // ==================== VIEW: ARTIFACTS / RESULTS (TAB 3) ====================
  function renderArtifacts() {
    const phone = isPhone();
    const dels = allDeliveries();
    const visible = dels.filter(d => state.artifactFilter === 'all' ||
      (state.artifactFilter === 'pinned' && d.meta?.pinned) || (state.artifactFilter === 'unread' && !d.meta?.read) ||
      (state.artifactFilter === 'adopted' && d.meta?.adopted) || (state.artifactFilter === 'pending' && !d.meta?.adopted));
    // A read receipt can remove the open result from the unread list.
    const sel = (state.mobileDetail==='artifact' ? dels : visible).find(d => d.attempt.attemptId === state.selectedAttemptId) || (!state.selectedAttemptId ? visible[0] : null);

    const emptyResult = dels.length
      ? ['這個分類還沒有成果','查看全部成果','artifact-filter','data-val="all"']
      : ownRootTasks().length ? ['等待第一份交件','查看任務進度','go-tab','data-tab="tasks"']
      : isReadyBinding(activeBinding(primaryId())) ? ['還沒有交件','交辦第一件工作','open-composer','']
      : ['連上助理後就能交辦','連接助理','go-tab','data-tab="muse"'];
    const listPane = '<div class="collection result-collection">' +
      '<div class="section-bar mt-0"><h1>成果室</h1></div>' +
      '<div class="list-tools"><button class="btn-ghost" data-act="find-in-list" data-kind="artifacts">搜尋成果</button>' +
        '<span class="muted">'+visible.length+' 份 · 最新在前</span></div>' +
      '<div class="flat-list">' +
        '<div class="chip-row result-filters">' + [['all','全部'],['unread','未讀'],['pinned','已釘選'],['pending','待採用'],['adopted','已採用']].map(([key,label]) =>
          '<button class="pill-btn" data-act="artifact-filter" data-val="' + key + '" aria-pressed="' + (state.artifactFilter === key) + '">' + label + '</button>').join('') + '</div>' +
        (visible.length ? visible.map(d => {
          const active = !phone && sel && sel.attempt.attemptId === d.attempt.attemptId;
          return '<button type="button" class="flat-row" data-act="select-artifact" data-attempt="' + esc(d.attempt.attemptId) + '" aria-current="' + active + '">' +
            '<div class="row-main">' +
              '<strong>' + esc(d.task.title) + ' <span class="status-tag ' + (d.meta?.adopted ? 'ok' : !d.meta?.read ? 'warm' : 'neutral') + '">v' + d.versionNum + (d.meta?.adopted ? ' · 已採用' : !d.meta?.read ? ' · 未讀' : '') + '</span></strong>' +
              '<small>' + portrait(d.attempt.worker,false) + esc(workerLabel(d.attempt.worker)) + ' · ' + fmtTime(d.attempt.updatedAt) + (d.meta?.pinned ? ' · 已釘選' : '') + '</small>' +
            '</div>' +
            '<span class="list-chevron" aria-hidden="true">›</span>' +
          '</button>';
        }).join('') : '<div class="empty-results"><strong>'+emptyResult[0]+'</strong><button class="btn-secondary" data-act="'+emptyResult[2]+'" '+emptyResult[3]+'>'+emptyResult[1]+'</button></div>') +
      '</div>' +
      '<section class="source-library"><h2>參考與來源</h2>' +
        '<button type="button" class="btn-ghost" data-act="open-sheet" data-sheet="desk">正式參考與影響 ›</button>' +
      (ownWorkers().map(w=>sourcePanel(w.id)).join('') ||
        '<p class="muted">此處只列工作區交件。尚未取得原生作品讀取權限，原作品請回 Muse 查看。</p>') +
      '</section>' +
    '</div>';

    let detailPane = '<div class="artifact-workspace"><h2>尚無可檢視的交件</h2><p class="muted mt-sm">交辦並完成任務後，所有文字交件與版本差異都會集中在這裡。</p></div>';
    if (sel) {
      const lines = sel.attempt.summary.split(/\\r?\\n/);
      const sameTaskVersions = dels.filter(d => d.task.taskId === sel.task.taskId).sort((a, b) => a.versionNum - b.versionNum);
      const segSet = state.selectedSegments[sel.attempt.attemptId] || new Set();
      state.selectedSegments[sel.attempt.attemptId] = segSet;
      const revDraft = state.revisionDrafts[sel.attempt.attemptId] || '';
      const loc = state.revisionTargets[sel.attempt.attemptId] || {kind:'text',input:''};
      const area=loc.kind==='area' && loc.version===sel.meta?.id && revisionLocation('area',loc.input)
        ? loc.input.split(',').map(Number):null;

      let subBody = '';
      if (state.artifactSubView === 'read') {
        subBody = '<div class="mb-md reading-body">' +
          '<div class="action-cluster reading-actions"><button class="btn-ghost" data-act="reading-focus">' + (state.focusReading?'結束專注':'專注閱讀') + '</button>' +
          (sel.isCurrent?'<button class="btn-ghost" data-act="use-selection" data-version="'+esc(sel.meta?.id)+'" aria-label="用反白文字指定修訂">修訂選文</button>':'')+
          '<button class="btn-ghost" data-act="download-text" data-attempt="' + esc(sel.attempt.attemptId) + '" aria-label="下載這版文字">下載文字</button>' +
          '<button class="btn-ghost" data-act="resume-position">回到第 ' + ((sel.meta?.position || 0)+1) + ' 段</button></div>' +
          '<div class="search-input-bar"><input class="text-input" id="find-paragraph" type="search" aria-label="搜尋這一版" placeholder="搜尋這一版">' +
          '<button class="btn-secondary" data-act="find-next">下一處</button></div>' +
          lines.map((ln, idx) =>
            '<section class="diff-item paragraph' + (sel.meta?.position===idx ? ' saved-position' : '') + '" data-pos="' + idx + '">' +
              '<label class="segment-choice"><input type="checkbox" class="seg-chk" data-attempt="' + esc(sel.attempt.attemptId) + '" data-idx="' + idx + '" ' + (segSet.has(idx) ? 'checked' : '') + '>' +
              '<span class="muted tabular">第 ' + (idx + 1) + ' 段' + (sel.meta?.position===idx ? ' · 讀到這裡' : '') + (sel.meta?.adopted?.includes(idx) ? ' · 已採用' : '') + '</span></label>' +
              '<div class="reading">' + esc(ln) + '</div>' +
              (sel.meta?.id ? '<button type="button" class="btn-ghost" data-act="mark-read-pos" data-ver="' + esc(sel.meta.id) + '" data-pos="' + idx + '">記住位置</button>' : '') +
            '</section>'
          ).join('') +
          (sel.attempt.attachments?.length
            ? '<section class="decision-facts mt-sm" aria-label="隨附檔案"><strong>隨附檔案（' + sel.attempt.attachments.length + ' 件，已去重）</strong>' +
              sel.attempt.attachments.map(att =>
                '<div class="diff-item">' +
                  '<strong>' + esc(att.name) + '</strong>' +
                  '<p class="muted">' + esc(att.mime) + ' · ' + esc(String(att.size || 0)) + ' 位元組' + (att.sha256 ? ' · 檔案識別碼 ' + esc(att.sha256.slice(0, 12)) : '') + '</p>' +
                  (att.dataUrl ? '<div><div class="image-selection"><img class="att-preview-img" src="'+esc(att.dataUrl)+'" alt="'+esc(att.name)+'">'+
                    (sel.isCurrent?'<svg viewBox="0 0 100 100" preserveAspectRatio="none" data-area="'+esc(att.id)+'" data-version="'+esc(sel.meta?.id)+'" aria-label="拖曳指定修訂區域">'+
                      '<rect fill="rgba(30,120,190,.24)" stroke="currentColor" stroke-width="1" '+
                      (area && loc.file===att.id?'x="'+area[0]+'" y="'+area[1]+'" width="'+area[2]+'" height="'+area[3]+'"':'width="0" height="0"')+'/></svg>':'')+
                    '</div>'+(sel.isCurrent?'<p>在圖上拖曳指定修訂區域，或在下方填入百分比。</p>':'')+'</div>' : '') +
                  (att.previewText ? '<div class="reading">' + esc(att.previewText) + '</div>' : '') +
                  (att.original?'<button class="btn-secondary" data-act="download-original" data-version="'+esc(sel.meta?.id)+
                    '" data-id="'+esc(att.id)+'">下載原始檔 · '+esc(att.original)+'</button>':'')+
                  ((att.previewText || att.dataUrl)
                    ? '<div class="action-cluster mt-sm"><button type="button" class="btn-ghost" data-act="download-attachment" data-attempt="' + esc(sel.attempt.attemptId) + '" data-att="' + esc(att.id) + '">下載'+(att.dataUrl?'附圖':'文字預覽')+'</button></div>'
                    : '<p class="muted">僅提供安全索引，無可下載預覽內容。</p>') +
                '</div>'
              ).join('') + '</section>'
            : '') +
        '</div>' +
        '<div class="action-cluster mb-md">' +
          (sel.meta?.completed ? '<button class="btn-secondary" data-act="complete-artifact" data-undo="1" data-ver="' + esc(sel.meta.id) + '">復原標記完成</button>' : '') +
          (sel.meta?.laterUntil ? '<button class="btn-secondary" data-act="later-artifact" data-undo="1" data-ver="' + esc(sel.meta.id) + '">取消延後至 ' + fmtTime(sel.meta.laterUntil) + '</button>' : '') +
          (sel.meta?.id ? '<button type="button" class="btn-primary" data-act="adopt-lines" data-attempt="' + esc(sel.attempt.attemptId) +
            '" data-version="' + esc(sel.meta.id) + '" data-current="' + esc(sel.task.currentAttemptId) +
            '" data-approval="' + esc(sel.meta.adoptionKey) + '">採用勾選段落</button>' : '') +
          (sel.meta?.adopted?.length ? '<button type="button" class="btn-secondary" data-act="copy-adopted" data-attempt="' +
            esc(sel.attempt.attemptId) + '">複製已採用段落</button>' : '') +
          (sel.meta?.id ? '<button type="button" class="btn-secondary" data-act="pin-artifact" data-ver="' + esc(sel.meta.id) + '" data-next="' + (!sel.meta.pinned ? '1' : '0') + '">' + (sel.meta.pinned ? '取消釘選' : '釘選') + '</button>' : '') +
          '<button type="button" class="btn-secondary" data-act="learn-from-artifact" data-attempt="' + esc(sel.attempt.attemptId) + '">讓 Muse 學習（記成方法）</button>' +
          '<button type="button" class="btn-secondary" data-act="copy-text" data-val="' + esc(sel.attempt.summary) + '">複製全文</button>' +
          '<button type="button" class="btn-ghost" data-act="open-task" data-task="' + esc(sel.task.taskId) + '">回到任務討論</button>' +
        '</div>' +
        '<div class="decision-facts">' +
          '<strong>針對此版本（v' + sel.versionNum + '）要求修訂（保留原件並產生新版）</strong>' +
          '<p class="muted">' + (sel.isCurrent ? '可勾選要修改的段落，未勾選則針對整份。' : '原件已有後續工作。請核對新版後重新定位，草稿保留在此。') + '</p>' +
          '<details class="inline-details"'+(loc.input || loc.file || loc.kind!=='text'?' open':'')+'><summary>指定文字、表格、圖片、頁面或時間點</summary>'+
          '<div class="action-cluster">'+[['text','文字'],['cells','儲存格'],['area','圖片區域'],['page','頁碼'],['time','時間點']].map(([kind,label])=>
            '<button class="pill-btn" data-act="location-kind" data-val="'+kind+'" aria-pressed="'+(kind===loc.kind)+'">'+label+'</button>').join('')+'</div>'+
          '<label class="field-label">'+esc(({text:'貼上本版中只出現一次的文字',cells:'範圍，例如 B2:C6',area:'左、上、寬、高百分比，例如 10,20,40,30',page:'頁碼，例如 3',time:'時分秒，例如 00:02:15'})[loc.kind])+
          '<input class="text-input" id="revision-location" maxlength="400" value="'+esc(loc.input)+'"></label>'+
          (sel.attempt.attachments?.length?'<div class="action-cluster"><button class="pill-btn" data-act="location-file" data-val="">正文</button>'+
            sel.attempt.attachments.map(a=>'<button class="pill-btn" data-act="location-file" data-val="'+esc(a.id)+'" aria-pressed="'+(loc.file===a.id)+'">'+esc(a.name)+'</button>').join('')+'</div>':'')+
          '</details>'+
          '<div class="search-input-bar mt-sm">' +
            '<input type="text" class="text-input rev-input flex-grow-sm" data-attempt="' + esc(sel.attempt.attemptId) + '" value="' + esc(revDraft) + '" placeholder="例如：加台幣參考換算，保留原幣…">' +
            '<button type="button" class="btn-primary" data-act="submit-revise" ' + (sel.isCurrent ? '' : 'disabled') + ' data-version="' + esc(sel.meta?.id) + '" data-attempt="' + esc(sel.attempt.attemptId) + '">送出修訂要求</button>' +
          '</div>' +
          '<div class="action-cluster mt-md">' +
            '<span class="muted">接續方式：</span>' +
            '<button class="btn-secondary" data-act="artifact-new" data-attempt="' + esc(sel.attempt.attemptId) + '">另開空白工作</button>' +
            '<button type="button" class="btn-secondary" data-act="artifact-branch" data-attempt="' + esc(sel.attempt.attemptId) + '">另開新工作（引用此版）</button>' +
            templatePanel(sel.attempt.attemptId)+
            '<button class="btn-secondary" data-act="artifact-routine" data-attempt="'+esc(sel.attempt.attemptId)+'">衍生例行工作</button>'+
            '<button type="button" class="btn-secondary" data-act="artifact-copy" data-attempt="' + esc(sel.attempt.attemptId) + '">複製設定（不帶原文）</button>' +
          '</div>' +
        '</div>';
      } else if (state.artifactSubView === 'diff') {
        if (sameTaskVersions.length < 2) {
          subBody = '<div class="decision-facts">此任務目前只有 1 個交件版本。送出修訂並收到新版後，可在這裡逐段比對差異。</div>';
        } else {
          const index = sameTaskVersions.indexOf(sel);
          const prev = sameTaskVersions[Math.max(0,index-1)];
          const next = sameTaskVersions[Math.max(1,index)];
          const nextLines = next.attempt.summary.split(/\\r?\\n/);
          const prevLines = prev.attempt.summary.split(/\\r?\\n/);
          const maxL = Math.max(prevLines.length, nextLines.length);
          subBody = '<div class="chip-row">' + [['summary','重點變更'],['lines','逐段比較'],['side','並排預覽']].map(([key,label]) =>
            '<button class="pill-btn" data-act="diff-mode" data-val="' + key + '" aria-pressed="' + (state.compareMode === key) + '">' + label + '</button>').join('') +
            '</div><p class="muted mb-sm">對照 v' + (prev.versionNum) + ' 與 v' + next.versionNum + '（依換行逐段比對，原件保留不覆蓋）：</p>';
          for (let i = 0; i < maxL; i++) {
            const a = prevLines[i] ?? '';
            const b = nextLines[i] ?? '';
            const same = a === b;
            if (state.compareMode === 'summary' && same) continue;
            const tags = !same ? [['數字或日期',/[0-9]/],['金額或單位',/USD|TWD|JPY|NT[$]|元|月|年|幣|日圓/i],
              ['來源',/來源|https?:/],['限制',/限制|僅|未|不可|缺漏/]].filter(([,p])=>p.test(a+b)).map(([label])=>label) : [];
            if (state.compareMode === 'side') {
              subBody += '<div class="diff-pair"><div class="reading"><small>v' + prev.versionNum + ' · 第 ' + (i+1) + ' 段</small><br>' +
                esc(a) + '</div><div class="reading"><small>v' + next.versionNum + ' · ' + tags.join('、') + '</small><br>' + esc(b) + '</div></div>';
              continue;
            }
            subBody += '<div class="diff-item row-col-start">' +
              (tags.length ? '<span class="status-tag warm">請核對 ' + tags.join('、') + '</span>' : '') +
              '<span class="muted tabular">第 ' + (i + 1) + ' 段 ' + (same ? '· 無變動' : '· 有修訂') + '</span>' +
              (same ? '<div class="reading">' + esc(b) + '</div>'
                : (a ? '<div class="diff-del">' + esc(a) + '</div>' : '') + (b ? '<div class="diff-add">' + esc(b) + '</div>' : '')) +
            '</div>';
          }
        }
      } else {
        subBody = '<div class="decision-facts">' +
          '<div><strong>1. 列為正式參考（僅納入已採用段落）</strong></div>' +
          '<p class="muted my-sm">原件變更、過期或連線失效時，系統會自動停止引用並標示受影響的工作與計畫。</p>' +
          (sel.meta?.adopted
            ? '<div class="search-input-bar">' +
                '<input type="text" id="ref-project-input" class="text-input max-220" value="' + esc(sel.task.project || '') + '" placeholder="適用專案名稱（必填）">' +
                '<button type="button" class="btn-primary" data-act="promote-ref" data-attempt="' + esc(sel.attempt.attemptId) + '">確認列為正式參考</button>' +
              '</div>'
            : '<p class="muted">請先在「閱讀與選段採用」勾選段落並按「採用勾選段落」，才能升格為正式參考。</p>') +
        '</div>' +
        '<div class="decision-facts">' +
          '<div><strong>2. 邀請共同審稿（選段分享，預設排除原始委託與未選段落）</strong></div>' +
          '<p class="muted my-sm">將以目前勾選的 ' + segSet.size + ' 個段落建立專案審稿討論室，進入發起頁會先顯示收件者可見範圍預覽。</p>' +
          '<button type="button" class="btn-secondary" data-act="start-review-from-artifact" data-attempt="' + esc(sel.attempt.attemptId) + '">' + ICONS.share + '以目前勾選段落發起共同審稿</button>' +
        '</div>';
      }

      detailPane = '<div class="artifact-workspace document">' +
        '<button type="button" class="btn-ghost mb-sm" data-act="close-detail">' + ICONS.back + backLabel('返回成果室') + '</button>' +
        '<div class="document-heading">' + portrait(sel.attempt.worker,false) +
          '<div><h2>' + esc(sel.task.title) + '</h2><span class="muted">' + esc(workerLabel(sel.attempt.worker)) + ' · ' + fmtTime(sel.attempt.updatedAt) + '</span></div></div>' +
        '<div class="decision-head">' +
          '<div class="action-cluster">' +
            '<span class="status-tag">v' + sel.versionNum + (sel.isCurrent ? ' · 最新交件' : ' · 先前交件') + '</span>' +
            (sel.meta?.adopted ? '<span class="status-tag ok">已採用（' + sel.meta.adopted.length + ' 段）</span>' : '<span class="status-tag warm">助理回報 · 待核對</span>') +
          '</div>' +
        '</div>' +
        renderSourceLinks(sel.task) +
        conversationPanel(sel.task,sel.attempt) +
        '<details class="inline-details"><summary>交件與驗收紀錄 · ' + (sel.meta?.adopted ?
          (sel.meta.adopted.length===lines.length?'整份已定案':'部分採用') : '待驗收') + '</summary>' +
        '<p>執行助理 · ' + esc(workerLabel(sel.attempt.worker)) + '　版本 v' + sel.versionNum + '</p>' +
        '<p>原件核對 · ' + ({confirmed:'指定引文已核對',mismatch:'引文或條件不符',unavailable:'來源無法核對'}[sel.attempt.sourceCheck] ||
          '沒有可驗證的原件紀錄') + '</p>' +
        (sel.attempt.evidence?.source ? '<p class="reading">來源 · ' + esc(sel.attempt.evidence.source) +
          '　引文 · ' + esc(sel.attempt.evidence.quote) + '</p>' : '') +
        (sel.isCurrent && sel.task.team?.requirements || []).map(item=>'<p>' +
          (item.met?'文字比對符合':'請核對缺漏') + ' · ' + esc(item.text) + '</p>').join('') +
        (sel.meta?.previousApprovals || []).map(entry=>'<p>先前採用 · ' + fmtTime(entry.at) +
          ' · 第 ' + entry.lines.map(i=>i+1).join('、') + ' 段，已由後續決定取代</p>').join('') +
        '<p>採用只適用於勾選段落，不自動核准下一版或更新正式參考。</p></details>' +
        '<div class="verb-pills my-md">' +
          '<button type="button" class="pill-btn" data-act="artifact-sub" data-val="read" aria-pressed="' + (state.artifactSubView === 'read') + '">閱讀與採用</button>' +
          '<button type="button" class="pill-btn" data-act="artifact-sub" data-val="diff" aria-pressed="' + (state.artifactSubView === 'diff') + '">版本差異（' + sameTaskVersions.length + '）</button>' +
          '<button type="button" class="pill-btn" data-act="artifact-sub" data-val="share" aria-pressed="' + (state.artifactSubView === 'share') + '">參考與審稿</button>' +
        '</div>' +
        subBody +
      '</div>';
    }

    if (state.focusReading && (!phone || state.mobileDetail==='artifact') && sel && state.artifactSubView === 'read') {
      return '<article class="focus-reader"><div class="focus-tools"><strong>第 '+sel.versionNum+' 版</strong>'+
        '<button class="btn-secondary" data-act="reading-focus">結束專注</button></div>'+
        '<h1>'+esc(sel.task.title)+'</h1>'+sel.attempt.summary.split(/\\r?\\n/).map((line,index)=>
          '<p class="reading" data-pos="'+index+'">'+esc(line)+'</p>').join('')+'</article>';
    }

    const opened=state.openedResults.map(id=>dels.find(d=>d.meta?.id===id)).filter(Boolean);
    const tabs=opened.map(d=>'<div class="open-version"><button class="pill-btn" data-act="open-artifact" data-attempt="' +
      esc(d.attempt.attemptId) + '" aria-pressed="' + (d===sel) + '">' + esc(d.task.title) + ' · v' + d.versionNum +
      '</button><button class="btn-ghost" data-act="close-version" data-version="' + esc(d.meta.id) +
      '" aria-label="關閉 ' + esc(d.task.title) + ' 第 ' + d.versionNum + ' 版分頁">×</button></div>').join('');
    return detailView(listPane, detailPane, state.mobileDetail === 'artifact' && sel, tabs);
  }

  // ==================== VIEW: MY MUSE (TAB 4) ====================
  function renderLearning() {
    const learning=state.summary.desk?.learning;
    if (!learning) return '';
    const choice=(val,label,id='')=>'<button class="btn-secondary" data-act="learning" data-choice="'+val+
      '" data-id="'+esc(id)+'" data-binding="'+esc(learning.bindingId)+'">'+label+'</button>';
    return '<section class="glass-card mb-md"><div class="section-bar mt-0"><h3>從修訂中學習</h3>'+
      choice(learning.enabled?'disable':'enable',learning.enabled?'停止建議':'開啟建議')+'</div>'+
      '<p class="muted">只在本機比對同一位主助理、同一專案中已採用的修訂。三件工作出現相同偏好才建議，確認後保留 30 天。</p>'+
      learning.suggestions.map(item=>'<div class="decision-facts"><strong>'+esc(item.value)+'</strong><p>'+
        esc(item.project||'未指定專案')+' · '+item.count+' 件不同工作改過後採用</p><div class="action-cluster">'+
        (state.summary.desk.mode==='normal'?choice('assistant','記住給這位助理',item.id):'')+
        (state.summary.desk.mode==='normal'?'<button type="button" class="btn-secondary" data-act="learn-from-suggestion" data-title="'+esc((item.project?item.project+' · ':'')+item.value.slice(0,40))+'" data-detail="'+esc(item.value)+'">收進已學會的方法</button>':'')+
        (item.project?choice('project','僅此專案',item.id):'')+choice('skip','這次就好',item.id)+
        choice('mute','不要再建議',item.id)+'</div></div>').join('')+
      learning.outcomes.map(row=>'<p>'+esc(row.project||'這位助理')+' · '+esc(row.value)+'　帶入偏好的已採用工作中，'+
        row.first+' / '+row.total+' 件未要求修訂。</p>').join('')+'</section>';
  }

  function renderSkillPolicy(w, b, rdy) {
    if (!rdy || !state.summary.assignmentSkills?.length) return '';
    const reviewed = new Map((state.summary.reviewedSkills?.[b.bindingId] || []).map(item=>[item.skill,item.reviewedAt]));
    return ( '<details class="inline-details"><summary>分工能力與排除條件</summary>'+
      '<p>本人設定 · '+(b.skillPolicy?fmtTime(b.skillPolicy.updatedAt):'尚未設定')+'。適用於團隊分工，直接交辦另行指定。設定時間不代表驗證時間。未經核對的能力狀態未知。</p>'+
      state.summary.assignmentSkills.map(skill=>'<div class="action-cluster">'+esc(skill.title)+
        '<small>主助理最近核對交件時間 · '+(reviewed.get(skill.title) ? esc(fmtTime(reviewed.get(skill.title))) : '未知')+'</small>'+
        [['','一般'],['prefer','專長'],['exclude','排除']].map(([v,label])=>'<label><input type="radio" data-skill="'+esc(skill.id)+
          '" name="skill-'+esc(b.bindingId)+'-'+esc(skill.id)+'" value="'+v+'" '+
          ((b.skillPolicy?.choices[skill.id]||'')===v?'checked':'')+'>'+label+'</label>').join('')+'</div>').join('')+
      '<button class="btn-secondary" data-act="save-skills" data-worker="'+esc(w.id)+'" data-binding="'+esc(b.bindingId)+
      '" data-revision="'+(b.skillPolicy?.revision||0)+'">儲存分工條件</button></details>');
  }

  function renderAssistantPage() {
    const pid = primaryId();
    const pName = workerLabel(pid);
    const pBind = activeBinding(pid);
    const pReady = isReadyBinding(pBind);
    const pLive = isLiveBinding(pBind);
    const others = ownWorkers().filter(w => w.id !== pid);
    const lents = lentWorkers();
    const helpers = state.summary?.teamHelperIds || [];
    const rosterIds = isPhone() ? assistantIds() : [pid, ...others.map(w => w.id)];
    const roster = '<details class="inline-details team-roster"><summary>我的團隊 · '+rosterIds.length+' 位</summary>'+
      rosterIds.map(id=>{
        const binding=activeBinding(id);
        const count=state.tasks.filter(t=>!t.redacted && !t.grantId && !t.roomReview &&
          (t.ownerMemberId || 'owner')==='owner' && ['queued','dispatched','in_progress','waiting_input'].includes(t.status) &&
          t.attempts?.some(a=>a.attemptId===t.currentAttemptId && a.worker===id && !a.grantId)).length;
        const role=id===pid?'主助理':helpers.includes(id)?'可自動分工':'未列入自動分工';
        return '<div class="flat-row">'+portrait(id,false)+'<div class="row-main"><strong>'+esc(workerLabel(id))+
          '</strong><small>'+role+' · '+connectionLabel(binding)+' · 進行中 '+count+' 件</small><small>'+
          esc(state.summary?.workers?.[id]?.specialty || '')+'</small></div></div>';
      }).join('')+'</details>';

    const brain = state.brainData || state.summary?.brain || null;
    const analysis = brain?.analysis || null;
    const backups = brain?.backups || [];
    const practices = brain?.practices || [];
    const gadgetCfg = state.summary?.gadgetIdentity?.[pid];
    const mem = analysis?.memory || { pct: 0, status: 'ok', entryCount: 0, duplicateCount: 0 };
    const brainSection = '<div class="section-bar mt-0 page-heading"><h1>大腦與學習</h1><div class="action-cluster">' +
      (pReady && gadgetCfg?.configured && !pBind?.profileDisabled
        ? '<button type="button" class="btn-secondary" data-act="brain-sync"' + (state.brainSyncing ? ' disabled' : '') + '>' + (state.brainSyncing ? '同步中…' : '同步大腦') + '</button>'
        : '') +
      (analysis?.fileSummaries.some(f=>f.path==='IDENTITY.md' && f.exists) ? '<button class="btn-secondary" data-act="open-brain-drawer" data-kind="identity">原生身分檔改名</button>':'')+
      (analysis ? '<button type="button" class="btn-secondary" data-act="brain-backup">立即備份</button>' : '') +
      '<button type="button" class="btn-ghost" data-act="open-brain-drawer" data-kind="backups">備份紀錄（' + backups.length + ' / 30）</button>' +
    '</div></div>' +
    '<div class="glass-card mb-md sync-overview">' +
      '<div class="inline-row">' + portrait(pid,true) +
        '<div class="flex-grow-sm"><strong>' + esc(pName) + ' · ' + (analysis ? '已自動留存 ' + backups.length + ' 份備份' : '尚未同步大腦檔案') + '</strong>' +
        '<p class="muted mt-xs">' + (analysis
          ? '上次同步 ' + fmtTime(analysis.syncedAt) + ' · 目前有 ' + analysis.skillCount + ' 項啟用技能，隨時可檢視或產生更新指令'
          : (gadgetCfg?.configured ? '點上方「同步大腦」直接讀取你 Muse 的個性、記憶、原則與技能清單（唯讀不寫改）。' : '前往「助理與連線」，展開「原生同步來源」匯入官方配對檔後，即可同步檢視大腦設定與自動留存 30 份備份。')) + '</p></div>' +
        (analysis ? '<span class="pill status-tag ok">已同步 ' + analysis.fileSummaries.filter(f => f.exists).length + ' 檔</span>' : '<span class="pill status-tag neutral">待同步</span>') +
      '</div>' +
    '</div>' +
    '<div class="brain-grid">' +
      '<button type="button" class="brain-card" data-act="open-brain-drawer" data-kind="soul">' +
        '<span class="category-icon">' + ICONS.muse + '</span><div class="bc-top"><span class="bc-title">說話個性</span><span class="bc-file">SOUL.md</span></div>' +
        '<div><span class="status-tag ' + (analysis?.appliedPacks?.length ? 'ok' : 'neutral') + '">' +
          (analysis?.appliedPacks?.length ? '已套用 ' + analysis.appliedPacks.length + ' 項強化' : '保留原有人格') + '</span></div>' +
        '<div class="bc-body">先講結論、查證優先。選擇強化項目並預覽對照，保留原本性格不覆寫。</div>' +
        '<div class="bc-foot"><span class="muted">先備份再調整</span><span>調整強化 →</span></div>' +
      '</button>' +
      '<button type="button" class="brain-card" data-act="open-brain-drawer" data-kind="memory">' +
        '<span class="category-icon">' + ICONS.brain + '</span><div class="bc-top"><span class="bc-title">長期記憶</span><span class="bc-file">MEMORY.md</span></div>' +
        '<div><span class="status-tag ' + (mem.status === 'critical' ? 'danger' : mem.status === 'warn' ? 'warm' : 'ok') + '">' +
          (!analysis ? '待同步' : mem.status === 'ok' ? '空間充足' : '快滿了 · 建議合併') + '</span></div>' +
        '<div class="bc-body">' + (analysis
          ? '已記住 ' + mem.entryCount + ' 條偏好' + (mem.duplicateCount ? '，發現 ' + mem.duplicateCount + ' 條相似重複' : '') + '。只合併精簡、絕不刪除記憶。'
          : '同步後會自動檢查記憶空間與重複條目，防止越用越鈍。') +
          '<progress class="meter-progress" max="100" value="' + Math.max(0, Math.min(100, Number(mem.pct) || 0)) + '" aria-label="記憶使用空間"></progress></div>' +
        '<div class="bc-foot"><span class="muted">空間 ' + mem.pct + '%</span><span>整理記憶 →</span></div>' +
      '</button>' +
      '<button type="button" class="brain-card" data-act="open-brain-drawer" data-kind="agents">' +
        '<span class="category-icon">' + ICONS.tasks + '</span><div class="bc-top"><span class="bc-title">做事原則與技能</span><span class="bc-file">AGENTS.md</span></div>' +
        '<div><span class="status-tag ' + (analysis?.skillDuplicates?.length ? 'warm' : 'ok') + '">' +
          (analysis?.skillDuplicates?.length ? '發現 ' + analysis.skillDuplicates.length + ' 組重複技能' : (analysis ? analysis.skillCount + ' 項技能運作中' : '規則與技能中心')) + '</span></div>' +
        '<div class="bc-body">檢視做事原則、已裝自訂技能與其餘大腦檔案（含身分、工具、巡檢與主動偏好）。</div>' +
        '<div class="bc-foot"><span class="muted">全 10 檔唯讀檢視</span><span>查看內容 →</span></div>' +
      '</button>' +
    '</div>' +
    '<div class="glass-card mb-md">' +
      '<div class="section-bar mt-0"><h3>已學會的方法</h3><button type="button" class="btn-ghost" data-act="open-brain-drawer" data-kind="learn">＋ 記下新方法</button></div>' +
      '<p class="muted mb-sm">把好用的方法先存起來，不佔用常駐記憶；確認穩定後可一鍵升級成按需叫用的專屬技能。</p>' +
      '<div class="flat-list">' +
        (practices.length ? practices.map(pr =>
          '<div class="flat-row row-wrap">' +
            '<div class="row-main"><strong>' + esc(pr.title) +
              (pr.installed ? ' <span class="status-tag ok">已安裝生效</span>'
                : pr.promotedAt ? ' <span class="status-tag warm">已產生指令 · 待確認</span>' : '') + '</strong>' +
            '<small>' + (pr.usedCount ? '已使用 ' + pr.usedCount + ' 次 · ' : '') + esc(pr.detail.slice(0, 120)) + (pr.sourceTitle ? ' · 來自「' + esc(pr.sourceTitle) + '」' : '') + '</small></div>' +
            '<div class="action-cluster">' +
              '<button class="btn-secondary" data-act="practice-draft" data-binding="'+esc(pBind.bindingId)+'" data-practice="'+esc(pr.id)+'">用這個方法交辦</button>'+
              '<button type="button" class="btn-primary" data-act="brain-prepare-update" data-kind="promote-skill" data-practice="' + esc(pr.id) + '">' + (pr.installed ? '查看技能指令' : pr.promotedAt ? '再看技能指令' : '升級成技能') + '</button>' +
              '<button type="button" class="btn-ghost" data-act="brain-remove-practice" data-practice="' + esc(pr.id) + '">移除</button>' +
            '</div>' +
          '</div>'
        ).join('') : '<div class="flat-row"><div class="row-main"><small>尚未記下方法。在「成果室」勾選段落後按「讓 Muse 學習（記成方法）」，或點右上角新增。</small></div></div>') +
      '</div>' +
    '</div>';

    if (state.tab === 'brain') {
      if (pBind?.profileDisabled || ['fresh','project'].includes(state.summary.desk?.mode))
        return '<h1>大腦與學習</h1><p>已停止同步，或目前記憶模式不讀取全域大腦。請核對助理與連線及工作資料設定。</p>'+renderLearning();
      return brainSection + renderLearning();
    }
    if (isPhone()) {
      const renderPhoneAsstCard = (w, isPrimary) => {
        const b = activeBinding(w.id);
        const rdy = isReadyBinding(b);
        const live = isLiveBinding(b);
        const web = webProfile(w.id);
        const activeCount = ownRootTasks().filter(t =>
          ['queued', 'dispatched', 'in_progress', 'waiting_input'].includes(t.status) &&
          (t.attempts || []).some(a => a.attemptId === t.currentAttemptId && a.worker === w.id)
        ).length;
        const lastRaw = b?.lastSignalAt || b?.lastPollAt || null;
        const lastLabel = lastRaw ? (Date.now() - Date.parse(lastRaw) < 120000 ? '剛剛回報' : fmtTimeShort(lastRaw) + ' 回報') : '';
        const ageMin = contactAgeMin(b);
        const fresh = rdy && ageMin <= 30;
        const stale = rdy && ageMin > 120;
        const dotCls = (live || fresh) ? 'live' : rdy ? 'idle' : 'off';

        const line1 = '<div class="asst-line ' + ((live || fresh) ? 'ok' : stale ? 'warn' : 'muted') + '">' +
          '<span class="asst-dot-box" aria-hidden="true"><span class="asst-dot ' + dotCls + '"></span></span>' +
          '<span>' + ((live || fresh) ? '已連線 · ' + (lastLabel || '即時在線') : rdy ? connectionLabel(b) + ' · ' + (lastLabel ? '上次 ' + lastLabel : '尚無回報時間') : '尚未連接') + '</span></div>';

        const line2 = b?.identityKey
          ? '<div class="asst-line ok"><span class="asst-ico">' + ICONS.check + '</span><span>身分已驗證</span></div>'
          : (stale && !b.intakePaused
              ? '<div class="asst-line warn"><span class="asst-ico">' + ICONS.moon + '</span><span>請確認助理是否仍能接收任務</span></div>'
              : '<div class="asst-line muted"><span class="asst-ico">' + ICONS.circle + '</span><span>' + (rdy ? '僅任務配對 · 未綁官方 Gadget' : '尚未完成身分驗證') + '</span></div>');

        const line3 = activeCount > 0
          ? '<div class="asst-line ink"><span class="asst-ico">' + ICONS.tasks + '</span><span>正在處理 ' + activeCount + ' 項任務</span></div>'
          : '';

        const primaryBtn = rdy
          ? '<button type="button" class="btn-primary asst-main-btn" data-act="pin-and-home" data-worker="' + esc(w.id) + '" data-bid="' + esc(b.bindingId) + '">派工作</button>'
          : (!b || (!b.paired && b.status === 'pairing')
              ? '<button type="button" class="btn-primary asst-main-btn" data-act="pair-worker" data-worker="' + esc(w.id) + '">連接助理</button>'
              : '<button type="button" class="btn-secondary asst-main-btn" data-act="pair-worker" data-worker="' + esc(w.id) + '">重新連接</button>');

        const moreItems =
          (isPrimary ? '<button type="button" class="btn-ghost" data-act="go-tab" data-tab="brain">大腦與學習</button>' : '') +
          (isPrimary && rdy ? '<button type="button" class="btn-ghost" data-act="toggle-team" data-next="' + (!b.teamEnabled ? '1' : '0') + '">' + (b.teamEnabled ? '停用智慧分工' : esc(LABELS.enableTeam)) + '</button>' : '') +
          (isPrimary && rdy && b.teamEnabled ? '<button type="button" class="btn-ghost" data-act="show-team-instr">顯示' + esc(LABELS.teamInstr) + '</button>' : '') +
          (!isPrimary && rdy ? '<button type="button" class="btn-ghost" data-act="toggle-auto" data-worker="' + esc(w.id) + '" data-bid="' + esc(b.bindingId) + '" data-next="' + (!b.automatic ? '1' : '0') + '">' + (b.automatic ? '退出自動分工' : '允許自動分工') + '</button>' : '') +
          (!isPrimary && rdy ? '<button type="button" class="btn-ghost" data-act="set-primary" data-worker="' + esc(w.id) + '" data-bid="' + esc(b.bindingId) + '">設為主助理</button>' : '') +
          (b && (b.paired || b.status !== 'pairing') ? '<button type="button" class="btn-danger" data-act="revoke-binding" data-bid="' + esc(b.bindingId) + '">解除連接</button>' : '');

        return '<section class="glass-card asst-card ' + (isPrimary ? 'main-muse' : 'other-muse') +
          '" data-assistant="' + esc(w.id) + '" tabindex="-1">' +
          '<div class="asst-head">' +
            portrait(w.id, true) +
            '<div class="asst-title-wrap">' +
              '<div class="asst-name-row"><strong>' + esc(workerLabel(w.id)) + '</strong>' +
                (isPrimary ? '<span class="status-tag">主助理</span>' : (b?.automatic ? '<span class="status-tag">自動分工</span>' : '')) +
              '</div>' +
              '<p class="muted">' + esc(isPrimary ? '主控助理' : (w.specialty || '自有助理')) + '</p>' +
            '</div>' +
          '</div>' +
          '<div class="asst-status-lines">' + line1 + line2 + line3 + '</div>' +
          '<div class="asst-actions">' + primaryBtn +
            '<details class="asst-more"><summary class="icon-btn asst-more-btn" aria-label="更多設定">' + ICONS.more + '</summary>' +
              '<div class="asst-more-panel"><div class="asst-sheet-handle" role="separator" aria-label="拖曳調整面板高度"></div>' + moreItems + profileDetails(w.id) + '</div>' +
            '</details>' +
          '</div>' +
          (!isPrimary ? renderSkillPolicy(w, b, rdy) : '') +
          (isPrimary && state.teamInstruction
            ? '<div class="decision-facts mt-sm"><strong>主助理' + esc(LABELS.teamInstr) + '：</strong><textarea class="composer-textarea mt-sm" readonly rows="4">' + esc(state.teamInstruction) + '</textarea><button type="button" class="btn-secondary mt-sm" data-act="copy-text" data-val="' + esc(state.teamInstruction) + '">複製協作指令</button></div>'
            : '') +
        '</section>';
      };

      const ownList = ownWorkers();
      const sortedOwn = [...ownList.filter(w => w.id === pid), ...ownList.filter(w => w.id !== pid)];
      const nowD = new Date();
      const startOfDay = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate()).getTime();
      const timelineRows = sortedOwn.map(w => {
        const b = activeBinding(w.id);
        const lastRaw = b?.lastSignalAt || b?.lastPollAt || null;
        const ms = lastRaw ? Date.parse(lastRaw) : NaN;
        const isToday = !Number.isNaN(ms) && ms >= startOfDay && ms < startOfDay + 86400000;
        const hitHour = isToday ? new Date(ms).getHours() : -1;
        const live = isLiveBinding(b);
        let cells = '';
        for (let h = 0; h < 24; h++) {
          const cls = h === hitHour ? ('asst-tl-cell hit ' + (live ? 'live' : 'idle')) : 'asst-tl-cell';
          cells += '<span class="' + cls + '"></span>';
        }
        return '<div class="asst-tl-row">' +
          '<span class="asst-tl-name">' + esc(workerLabel(w.id)) + '</span>' +
          '<div class="asst-tl-track" role="img" aria-label="' + esc(workerLabel(w.id)) + (isToday ? ' 今日最近回報於 ' + fmtTimeShort(ms) : ' 今日尚無回報') + '">' +
            cells +
          '</div>' +
        '</div>';
      }).join('');
      const noticesCount = localNoticeCount();

      return '<div class="asst-page-head">' +
          '<h1>助理</h1>' +
          '<details class="asst-more asst-head-menu">' +
            '<summary class="icon-btn asst-head-btn" aria-label="助理與工作區設定">' + ICONS.more + '</summary>' +
            '<div class="asst-more-panel"><div class="asst-sheet-handle" role="separator" aria-label="拖曳調整面板高度"></div>' +
              '<button type="button" class="btn-ghost" data-act="open-sheet" data-sheet="add-muse">' + ICONS.plus + '<span>新增助理</span></button>' +
              '<button type="button" class="btn-ghost" data-act="go-tab" data-tab="brain">' + ICONS.brain + '<span>大腦與學習</span></button>' +
              '<button type="button" class="btn-ghost" data-act="open-sheet" data-sheet="notif">' + ICONS.bell + '<span>通知中心' + (noticesCount ? '（' + noticesCount + '）' : '') + '</span></button>' +
              '<button type="button" class="btn-ghost" data-act="toggle-search">' + ICONS.search + '<span>搜尋工作區</span></button>' +
              '<button type="button" class="btn-ghost" data-act="open-sheet" data-sheet="desk">' + ICONS.sliders + '<span>工作資料與備份</span></button>' +
              '<button type="button" class="btn-ghost" data-act="toggle-theme">' + ICONS.theme + '<span>切換主題外觀</span></button>' +
            '</div>' +
          '</details>' +
        '</div>' +
        sortedOwn.map((w, i) => renderPhoneAsstCard(w, i === 0)).join('') +
        (lents.length ? '<h2 class="asst-subhead">朋友借用助手</h2>' + lents.map(w =>
          '<section class="glass-card asst-card"><div class="asst-head">' + portrait(w.id, true) +
            '<div class="asst-title-wrap"><div class="asst-name-row"><strong>' + esc(workerLabel(w.id)) + '</strong><span class="status-tag neutral">借用</span></div>' +
            '<p class="muted">正式接單關閉 · 未接入雙向隔離驗證器</p></div></div></section>'
        ).join('') : '') +
        '<section class="glass-card asst-timeline-card">' +
          '<div class="asst-tl-head"><strong>今日回報紀錄</strong><span class="muted">僅標記最近一次</span></div>' +
          timelineRows +
          '<div class="asst-tl-axis tabular"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>' +
          '<p class="asst-tl-note muted">完整 24 小時在線區間待後端累積歷史紀錄。</p>' +
        '</section>' +
        roster + '<details class="inline-details mt-sm"><summary>朋友邀請與成員（/app）</summary>' +
          '<div class="action-cluster mb-sm"><button type="button" class="btn-secondary" data-act="create-invite">產生朋友邀請碼</button><button class="btn-secondary" data-act="open-sheet" data-sheet="friends">出借與查閱</button></div>' +
          '<div class="flat-list">' +
            ((state.membersData?.invites || []).filter(i => i.usable).slice(0, 5).map(inv =>
              '<div class="flat-row row-wrap"><div class="row-main"><strong>邀請：' + esc(inv.label || '朋友邀請') + '</strong><small>有效至 ' + fmtTime(inv.expiresAt) + '</small></div>' +
              '<button type="button" class="btn-danger" data-act="revoke-invite" data-id="' + esc(inv.inviteId) + '">撤銷</button></div>'
            ).join('') || '<div class="flat-row"><div class="row-main"><small>尚無使用中的朋友邀請碼。</small></div></div>') +
          '</div>' +
        '</details>';
    }
    return '<div class="section-bar mt-0">' +
      '<h1>助理與連線</h1>' +
      '<div class="action-cluster">' +
        '<button type="button" class="btn-secondary" data-act="open-sheet" data-sheet="desk">工作資料與備份</button>' +
        '<button type="button" class="btn-primary" data-act="open-sheet" data-sheet="add-muse">' + esc(LABELS.addMuse) + '</button>' +
      '</div>' +
    '</div>' +
    '<div class="artifact-workspace my-lg main-muse">' +
      '<div class="profile-heading"><div class="inline-row">' +
        portrait(pid, true) +
        '<div class="flex-grow-sm">' +
          '<div class="action-cluster">' +
            '<strong class="txt-lg">' + esc(pName) + '</strong>' +
            '<span class="status-tag">工作區主助理</span>' +
            '<span class="status-tag ' + (pLive ? 'ok' : pReady ? 'warm' : 'neutral') + '">' + (pLive ? '已連接 · 在線就緒' : pReady ? '已連接 · ' + connectionLabel(pBind) : '尚未連接') + '</span>' +
          '</div>' +
          '<p class="muted mt-xs">最近連線 ' + fmtTime(pBind?.lastSignalAt || pBind?.lastPollAt) + '</p>' +
        '</div>' +
      '</div>' +
      (pReady ? '<button type="button" class="btn-primary muse-dispatch" data-act="pin-and-home" data-worker="'+esc(pid)+'" data-bid="'+esc(pBind.bindingId)+'">交給 '+esc(pName)+'</button>' :
        !pBind || (!pBind.paired && pBind.status==='pairing') ? '<button class="btn-primary muse-dispatch" data-act="pair-worker" data-worker="'+esc(pid)+'">'+esc(LABELS.getPair)+'</button>' : '')+
      '</div><details class="inline-details muse-controls"><summary>連線與智慧分工'+(pReady?(pBind.teamEnabled?' · 已啟用':' · 未啟用'):'')+'</summary>'+
      '<p>配對代次：'+esc(pBind?.generation||'—')+'</p><div class="action-cluster">'+
        (pReady ? '<button class="btn-secondary" data-act="toggle-team" data-next="'+(!pBind.teamEnabled?'1':'0')+'">'+(pBind.teamEnabled?'停用智慧分工':esc(LABELS.enableTeam))+'</button>' : '')+
        (pReady && pBind.teamEnabled ? '<button class="btn-ghost" data-act="show-team-instr">顯示'+esc(LABELS.teamInstr)+'</button>' : '')+
        (pBind && (pBind.paired || pBind.status!=='pairing') ? '<button class="btn-danger" data-act="revoke-binding" data-bid="'+esc(pBind.bindingId)+'">解除連接</button>' : '')+
      '</div></details>'+
      profileDetails(pid) +
      (state.teamInstruction
        ? '<div class="decision-facts mt-md"><strong>主助理' + esc(LABELS.teamInstr) + '（貼給主助理並等它回報' + esc(LABELS.roster) + '）：</strong><textarea class="composer-textarea mt-sm" readonly rows="4">' + esc(state.teamInstruction) + '</textarea><div class="action-cluster mt-sm"><button type="button" class="btn-secondary" data-act="copy-text" data-val="' + esc(state.teamInstruction) + '">複製協作指令</button></div></div>'
        : '') +
      '<details class="inline-details"><summary>功能與使用限制</summary><div class="capability-grid">' +
        '<div class="cap-cell"><small class="muted">配對與背景回應</small><div><strong>' + (pReady ? '已驗證可用' : '待配對') + '</strong></div></div>' +
        '<div class="cap-cell"><small class="muted">原對話自動送達</small><div><strong class="txt-amber">待驗證</strong>（預設用任務討論）</div></div>' +
        '<div class="cap-cell"><small class="muted">自動分工' + esc(LABELS.roster) + '</small><div><strong>' + helpers.length + ' 位可自動分派</strong></div></div>' +
        '<div class="cap-cell"><small class="muted">大腦同步與更新</small><div><strong>'+ (analysis?'已讀取 '+analysis.fileSummaries.filter(f=>f.exists).length+' 檔':'尚未取得大腦檔案')+'</strong>（寫入由 Muse 本人確認）</div></div>' +
      '</div></details>' +
    '</div>' +
    '<h2>其他自有與借用助手</h2>' +
    '<div class="flat-list assistant-roster">' +
      (others.length ? others.map(w => {
        const b = activeBinding(w.id);
        const rdy = isReadyBinding(b);
        const live = isLiveBinding(b);
        return '<div class="flat-row row-wrap other-muse">' +
          '<div class="inline-row-sm">' +
            portrait(w.id, false) +
            '<div class="row-main">' +
              '<strong>' + esc(workerLabel(w.id)) + ' <span class="status-tag ' + (live ? 'ok' : rdy ? 'warm' : 'neutral') + '">' + (rdy ? connectionLabel(b) : '未配對') + '</span> ' +
                (b?.automatic ? '<span class="status-tag">已開放自動分工</span>' : '<span class="status-tag neutral">僅供指定</span>') +
              '</strong>' +
              '<small>' + esc(w.specialty ? '專長：' + w.specialty + ' · ' : '') + '每日上限 ' + esc(w.selfBudget?.dailyTaskCap || 40) + ' 次</small>' +
              renderSkillPolicy(w, b, rdy) +
              profileDetails(w.id) +
              (rdy && state.summary.reviewedSkills?.[b.bindingId]?.length ?
                '<details class="inline-details"><summary>私人能力紀錄</summary>' +
                '<p>與目前主助理合作，依各類最近十件已審交件統計。首次採用不代表內容正確。</p>' +
                state.summary.reviewedSkills[b.bindingId].map(s=>'<p>' + esc(s.skill) + ' · 首次採用 ' + s.first + '/' + s.total +
                  ' · 修訂 ' + (s.total-s.first) + ' 件' + (s.averageMinutes===null?'':' · 平均 ' + s.averageMinutes + ' 分鐘') + '</p>').join('') +
                '<button class="btn-ghost" data-act="reset-skills" data-worker="' + esc(w.id) + '" data-bid="' + esc(b.bindingId) +
                '" data-primary="' + esc(pBind?.bindingId) + '" data-revision="' + state.summary.desk.revision + '">重設能力紀錄</button></details>' : '') +
            '</div>' +
          '</div>' +
          '<div class="action-cluster">' +
            (rdy ? '<button type="button" class="btn-secondary" data-act="pin-and-home" data-worker="' + esc(w.id) + '" data-bid="'+esc(b.bindingId)+'">指定交辦</button>' : '') +
            (rdy ? '<button type="button" class="btn-secondary" data-act="toggle-auto" data-worker="' + esc(w.id) + '" data-bid="' + esc(b.bindingId) + '" data-next="' + (!b.automatic ? '1' : '0') + '">' + (b.automatic ? '退出自動分工' : '允許自動分工') + '</button>' : '') +
            (rdy ? '<button type="button" class="btn-ghost" data-act="set-primary" data-worker="' + esc(w.id) + '" data-bid="' + esc(b.bindingId) + '">設為主助理</button>' : '') +
            (!b || (!b.paired && b.status==='pairing') ? '<button type="button" class="btn-ghost" data-act="pair-worker" data-worker="' + esc(w.id) + '">連接</button>' : '') +
            (b ? '<details class="inline-details"><summary>連線管理</summary><button type="button" class="btn-danger" data-act="revoke-binding" data-bid="' + esc(b.bindingId) + '">解除連接</button></details>' : '') +
          '</div>' +
        '</div>';
      }).join('') : '<div class="flat-row"><div class="row-main"><small>目前沒有其他自有 Muse。點右上角「' + esc(LABELS.addMuse) + '」即可新增第二位自有助手。</small></div></div>') +
      lents.map(w =>
        '<div class="flat-row row-wrap">' +
          '<div class="inline-row-sm">' +
            portrait(w.id, false) +
            '<div class="row-main"><strong>' + esc(workerLabel(w.id)) + ' <span class="status-tag neutral">朋友借用 · 正式接單關閉</span></strong><small>本版未接入雙向隔離驗證器</small></div>' +
          '</div>' +
        '</div>'
      ).join('') +
    '</div>' +
    roster + '<div class="section-bar"><h2>朋友邀請與成員（/app）</h2><button type="button" class="btn-secondary" data-act="create-invite">產生朋友邀請碼</button><button class="btn-secondary" data-act="open-sheet" data-sheet="friends">出借與查閱</button></div>' +
    '<div class="flat-list">' +
      ((state.membersData?.invites || []).filter(i => i.usable).slice(0, 5).map(inv =>
        '<div class="flat-row row-wrap">' +
          '<div class="row-main"><strong>邀請：' + esc(inv.label || '朋友邀請') + '</strong><small>有效至 ' + fmtTime(inv.expiresAt) + ' · 入口 ' + esc(state.membersData?.memberPortalUrl || '/app') + '</small></div>' +
          '<button type="button" class="btn-danger" data-act="revoke-invite" data-id="' + esc(inv.inviteId) + '">撤銷邀請</button>' +
        '</div>'
      ).join('') || '<div class="flat-row"><div class="row-main"><small>尚無使用中的朋友邀請碼。朋友擁有獨立空間，讀不到你的私人任務與記憶。</small></div></div>') +
    '</div>';
  }

  // ==================== SHEETS (NOTIF / DESK / ADD-MUSE / PAIR / NEW-ROOM / NEW-ROUTINE) ====================
  function renderMilestones(pl, refs) {
    const index = pl.steps.findIndex(s => !s.done);
    const id = esc(pl.id);
    const choices = refs.filter(r => !r.issue && r.project === pl.project);
    return '<div class="decision-facts"><ol>' + pl.steps.map(s =>
      '<li>' + esc(s.title) + (s.done ? ' · ' + fmtTime(s.done) + ' · ' + esc(s.decision) : '') +
      (s.issue ? ' · ' + esc(s.issue) : '') + '</li>').join('') + '</ol><strong>已確認事項</strong>' +
      pl.notes.map((n,i) => {
        const replaced = pl.notes.findIndex(other => other.supersedes===i);
        const affected = ownRootTasks().filter(t=>t.project===pl.project && Date.parse(t.createdAt)<=n.at &&
          !['cancelled','stopped'].includes(t.status));
        return '<p><strong>第 ' + (i+1) + ' 筆 · ' + fmtTime(n.at) + '</strong> ' +
          (replaced >= 0 ? '<s>' + esc(n.value) + '</s> · 已由第 ' + (replaced+1) + ' 筆取代' : esc(n.value)) +
          (n.supersedes !== undefined ? ' · 取代第 ' + (n.supersedes+1) + ' 筆' : '') + '</p>' +
          (replaced < 0 && !pl.sleeping ? '<button class="btn-ghost" data-act="desk-note" data-id="' + id +
            '" data-replaces="' + i + '">用下方決定取代第 ' + (i+1) + ' 筆</button>' : '') +
          (replaced < 0 && n.supersedes !== undefined && affected.length ? '<details><summary>同專案可能受影響的工作</summary>' +
            affected.map(t=>'<button class="btn-ghost" data-act="open-task" data-task="' + esc(t.taskId) + '">' + esc(t.title) + '</button>').join('') +
            '<p>不自動改寫進行中的工作，請逐一核對或補充要求。</p></details>' : '');
      }).join('') +
      (!pl.sleeping ? '<input class="text-input plan-note" maxlength="400" data-id="' + id +
        '" placeholder="記下決定及原因" value="' + esc(state.planNotes[pl.id] || '') + '">' +
        '<button class="btn-ghost" data-act="desk-note" data-id="' + id + '">記錄決定</button>' +
        (index < 0 ? '' : [null,...choices].map(r =>
          '<button class="btn-secondary" data-act="desk-step" data-index="' + index + '" data-id="' + id +
          '" data-ref="' + esc(r?.id || '') + '">完成第 ' + (index+1) + ' 步' +
          (r ? ' · 引用 ' + esc(r.title) : ' · 不引用') + '</button>').join('')) : '') + '</div>';
  }

  function friendSheet() {
    const {members=[],grants=[],inspections=[]} = state.membersData || {};
    const friends = members.filter(m=>m.role==='member' && m.status==='active');
    const workers = Object.values(state.summary?.workers || {}).filter(w =>
      w.id !== primaryId() && w.id !== 't3' && w.channel !== 't3' && !w.primary &&
      (w.ownerMemberId || 'owner')==='owner' && w.enabled && !w.revoked && w.lendable && w.grantActive);
    const name = id => members.find(m=>m.memberId===id)?.displayName || id;
    const option = (group,id,label) => '<label class="friend-choice"><input type="radio" name="'+group+'" value="'+esc(id)+'"><span>'+esc(label)+'</span></label>';
    const tasks = state.tasks.filter(t=>t.redacted && friends.some(m=>m.memberId===t.ownerMemberId));
    const current = inspections.filter(i=>i.mode==='consented' && (i.effectiveActive || i.status==='pending_consent'));
    const available = tasks.filter(t=>!current.some(i=>i.scope.taskId===t.taskId));
    const active = grants.filter(g=>g.lenderMemberId==='owner' && (g.effectiveActive || g.status==='proposed_by_lender'));
    return '<div class="artifact-workspace friend-panel"><div class="section-bar mt-0"><h2>朋友協作</h2>'+
      '<div class="action-cluster"><button class="btn-secondary" data-act="refresh">更新狀態</button>'+
      '<button class="btn-ghost" data-act="close-sheet">關閉</button></div></div>'+
      '<section class="glass-card"><h3>出借助理</h3>'+
      (friends.length && workers.length ?
        '<p>本版未接入雙向隔離驗證器，雙方同意後仍不能借用接單。授權期限 7 天，每天上限 2 件。</p>'+
        '<fieldset><legend>朋友</legend>'+friends.map(m=>option('loan-member',m.memberId,m.displayName+' · '+m.memberId.slice(-6))).join('')+'</fieldset>'+
        '<fieldset><legend>助理</legend>'+workers.map(w=>option('loan-worker',w.id,workerLabel(w.id)+' · '+w.id)).join('')+'</fieldset>'+
        '<button class="btn-primary" data-act="offer-loan">送出借用邀請</button>' :
        '<p>'+(friends.length?'目前沒有可出借的非主力助理。':'朋友接受加入邀請後，就能在這裡選擇對象。')+'</p>')+
      active.map(g=>'<div class="flat-row row-wrap"><div class="row-main"><strong>'+esc(g.borrowerName)+' · '+esc(workerLabel(g.workerId))+
        '</strong><small>'+(g.effectiveActive?(g.usable?'借用中':'已同意，借用接單關閉'):'等待朋友同意')+' · 每日 '+esc(g.dailyTaskCap)+' 件 · 至 '+fmtTime(g.expiresAt)+
        '</small></div><button class="btn-danger" data-act="end-loan" data-id="'+esc(g.grantId)+'">撤銷出借</button></div>').join('')+
      '</section><section class="glass-card"><h3>限時查閱</h3><p>只查閱一件任務。朋友會看到理由，同意後開放 30 分鐘，可隨時中止。每次讀取都會留下紀錄。</p>'+
      (available.length ? '<fieldset><legend>受保護的任務</legend>'+
        available.map(t=>option('inspect-task',t.taskId,name(t.ownerMemberId)+' · '+fmtTime(t.createdAt)+' · '+t.taskId.slice(-8))).join('')+'</fieldset>'+
        '<label>查閱理由<textarea id="inspect-reason" maxlength="500" placeholder="請向朋友說明需要查閱的原因，至少 6 個字"></textarea></label>'+
        '<button class="btn-secondary" data-act="ask-inspection">送出查閱申請</button>' :
        (current.length?'':'<p>目前沒有可申請查閱的朋友任務。</p>'))+
      current.map(i=>'<div class="flat-row row-wrap"><div class="row-main"><strong>'+esc(i.targetMemberName)+' · '+esc(i.scope.taskId.slice(-8))+
        '</strong><small>'+esc(i.reason)+' · '+(i.effectiveActive?'已同意，至 '+fmtTime(i.expiresAt):'等待朋友同意')+'</small></div>'+
        (i.effectiveActive?'<button class="btn-primary" data-act="read-inspection" data-id="'+esc(i.inspectionId)+'">查閱並記錄</button>':'')+'</div>').join('')+
      '<div id="inspection-view" hidden></div></section></div>';
  }

  // Keep private text out of application state, drafts, search and notifications.
  let reading = null;
  function hideInspection() {
    if (!reading) return;
    clearTimeout(reading.timer);
    clearTimeout(reading.expiry);
    reading.view.replaceChildren();
    reading.view.hidden = true;
    reading = null;
  }
  async function inspectOnce(id) {
    hideInspection();
    const view = document.getElementById('inspection-view');
    const session = reading = {view};
    try {
      const {task,inspection} = await api('/inspections/'+encodeURIComponent(id)+'/read',{method:'POST',body:{}});
      if (reading!==session) return;
      if (!view.isConnected || document.hidden) return hideInspection();
      if (task.redacted || inspection.mode!=='consented' || inspection.scope.taskId!==task.taskId) throw Error('查閱未獲授權');
      const deadline = Math.min(Date.parse(inspection.expiresAt),Date.now()+60000);
      if (!(deadline>Date.now())) return hideInspection();
      session.expiry=setTimeout(hideInspection,deadline-Date.now());
      async function check() {
        if (reading!==session) return;
        session.timer=setTimeout(hideInspection,3000);
        try {
          const data=await api('/members',{cache:'no-store'});
          if (reading!==session) return;
          if (!view.isConnected || document.hidden || !(Date.now()<deadline) ||
              !data.inspections.some(i=>i.inspectionId===id && i.effectiveActive)) {
            hideInspection();
            if (view.isConnected) await refreshAll();
            return;
          }
          clearTimeout(session.timer);
          session.timer=setTimeout(check,2000);
        } catch {
          if (reading===session) {
            hideInspection();
            showToast('無法確認授權，已收起內容');
          }
        }
      }
      await check();
      if (reading!==session) return;
      view.innerHTML='<button class="btn-secondary" data-act="hide-inspection">收起內容</button>'+
        '<small>本次顯示最多 60 秒 · 已讀 '+esc(inspection.readCount)+' 次</small><h3>'+esc(task.title)+'</h3><p>'+esc(task.prompt)+'</p>'+
        (task.attempts||[]).filter(a=>a.summary).map(a=>'<p>'+esc(a.summary)+'</p>').join('');
      view.hidden=false;
      view.scrollIntoView({block:'nearest'});
    } catch (err) { if (reading===session) { hideInspection(); throw err; } }
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden) hideInspection();});
  window.addEventListener('pagehide',hideInspection);
  function renderSheet() {
    if (state.sheet==='friends') return friendSheet();
    if (!state.sheet) return null;

    if (state.sheet === 'notif') {
      const list=state.library?.notices || [];
      const groups=[['all','全部'],['action','待處理'],['results','成果'],['updates','動態']];
      const matches=(n,key)=>key==='all' || (key==='action'?n.level<=1:key==='results'?n.level===2:n.level===3);
      const notices=list.filter(n=>matches(n,state.noticeFilter));
      const config=state.preferences.notifications || {};
      const levelMeta = ['必須處理', '等你決定', '成果送達', '一般動態'];
      const levelCls = ['danger', 'warm', 'ok', 'neutral'];
      return '<div class="artifact-workspace">' +
        '<div class="section-bar mt-0"><h2>通知中心</h2><button type="button" class="btn-ghost" data-act="close-sheet">關閉</button></div>' +
        '<div class="notice-tabs" role="group" aria-label="篩選通知">'+groups.map(([key,title])=>
          '<button class="pill-btn" data-act="notice-filter" data-key="'+key+'" aria-pressed="'+(state.noticeFilter===key)+'">'+
          title+'<span>'+list.filter(n=>matches(n,key)).length+'</span></button>').join('')+'</div>'+
        '<div class="flat-list">' +
          '<details class="inline-details notice-settings"><summary>此裝置的提醒數字與安靜時段</summary><p>只在工作區顯示，不傳送裝置推播。</p>' +
          '<p>主要提醒裝置只控制工作區提醒數字，其他裝置仍可查閱通知。已核對原對話送達的成果不再提醒。</p>' +
          '<button type="button" class="btn-secondary" data-act="notice-device">' +
          (state.library.noticeDevice && state.library.noticeDevice===noticeDevice()?'取消此裝置優先，恢復各端顯示':'只在此裝置顯示提醒數字') + '</button>' +
          '<p>同一工作只計一次，超過上限合併顯示。安靜時段隱藏數字，所有通知仍可在這裡查看。兩欄留空即可關閉。</p>' +
          '<div class="grid-2"><label>安靜開始<input class="text-input" id="quiet-from" type="time" value="' + esc(config.start) + '"></label>' +
          '<label>安靜結束<input class="text-input" id="quiet-to" type="time" value="' + esc(config.end) + '"></label></div>' +
          '<label class="check-inline"><input type="checkbox" id="quiet-urgent" ' + (config.urgent?'checked':'') + '>安靜時仍顯示「必須處理」數字</label>' +
          '<label>顯示件數上限<input class="text-input" type="number" min="1" max="99" id="notice-limit" value="' + esc(config.limit ?? 5) + '"></label>' +
          ownWorkers().map(w=>{
            const b=activeBinding(w.id);
            if (!isReadyBinding(b)) return '';
            const id=esc(b.bindingId);
            return '<fieldset class="notice-density" data-binding="' + id + '"><legend>' + esc(workerLabel(w.id)) + '</legend>' +
              [['decisions','只計必須處理與待決'],['normal','含成果'],['all','含一般動態']].map(([key,label])=>
              '<label class="check-inline"><input type="radio" name="density-' + id + '" value="' + key + '" ' +
              ((config.density?.[b.bindingId] || 'normal')===key?'checked':'') + '>' + label + '</label>').join('') + '</fieldset>';
          }).join('') + '<button class="btn-secondary" data-act="save-notifications">儲存這台裝置的通知設定</button></details>' +
          (notices.length ? notices.map(n =>
            '<div class="flat-row row-wrap">' +
              '<div class="row-main"><strong><span class="status-tag ' + (levelCls[n.level] || 'neutral') + '">' + (n.sourceUpdate?'來源更新':levelMeta[n.level] || '通知') + '</span> ' + esc(n.label) + '</strong><small>' + fmtTime(n.time) + '</small></div>' +
              '<div class="action-cluster">' +
                (n.version ? '<button type="button" class="btn-secondary" data-act="open-notice-ver" data-ver="' + esc(n.version) + '" data-nid="' + esc(n.id) + '">前往查看</button>'
                  : n.taskId ? '<button type="button" class="btn-secondary" data-act="open-notice-task" data-task="' + esc(n.taskId) + '" data-nid="' + esc(n.id) + '">前往處理</button>' : '') +
                '<button type="button" class="btn-ghost" data-act="dismiss-notice" data-nid="' + esc(n.id) + '">已知悉</button>' +
              '</div>' +
            '</div>'
          ).join('') : '<div class="flat-row"><small class="muted">這個分類目前沒有通知。</small></div>') +
        '</div>' +
      '</div>';
    }

    if (state.sheet === 'add-muse') {
      const draft=state.addDraft;
      return '<section class="artifact-workspace add-muse-form">' +
        '<div class="section-bar mt-0"><h2>新增 Muse</h2><button type="button" class="btn-ghost" data-act="close-sheet">返回</button></div>' +
        '<p class="muted">先取個名字，再把連接指令貼到 Muse 對話裡。</p>' +
        '<div class="field-grid">' +
          '<label class="field-label">助理名稱<input required type="text" id="new-muse-name" class="text-input" maxlength="40" placeholder="例如：研究助手" value="'+esc(draft.name||'')+'"></label>' +
          '<details class="add-options" '+(draft.spec||draft.mail?'open':'')+'><summary>專長與通知信箱（選填）</summary>' +
          '<label class="field-label">專長<input type="text" id="new-muse-spec" class="text-input" maxlength="120" placeholder="例如：報價核對、文件整理" value="'+esc(draft.spec||'')+'"></label>' +
          '<label class="field-label">門鈴信箱（限 @muse.ai）<input type="email" id="new-muse-mail" class="text-input" placeholder="可留白" value="'+esc(draft.mail||'')+'"></label></details>' +
        '</div>' +
        '<button type="button" class="btn-primary" data-act="submit-add-muse">' + esc(LABELS.getPair) + '</button>' +
        '<p class="muted">預設只接你指定的工作，不自動分派或借給朋友。</p>' +
      '</section>';
    }

    if (state.sheet === 'pair-wizard' && state.activePair) {
      const p = state.activePair;
      const b = bindings().find(x => x.bindingId === p.bindingId);
      const rdy = isReadyBinding(b);
      return '<div class="artifact-workspace">' +
        '<div class="section-bar mt-0"><h2>連接 ' + esc(p.workerLabel) + '</h2><button type="button" class="btn-ghost" data-act="close-sheet">關閉</button></div>' +
        '<div class="decision-facts">' +
          '<div><strong>連線狀態：</strong><span class="status-tag ' + (rdy ? 'ok' : 'warm') + '">' + (rdy ? esc(LABELS.connected) + ' · 背景回應通過' : b?.paired ? '已授權，等待背景測試' : '等待貼上指令並點 Connect') + '</span></div>' +
        '</div>' +
        (!rdy && p.setupInstruction
          ? '<label class="field-label">一次性連接指令（貼到私人對話按 Connect）<textarea class="composer-textarea" readonly rows="5">' + esc(p.setupInstruction) + '</textarea></label>' +
            '<div class="action-cluster mt-md"><button type="button" class="btn-primary" data-act="copy-pair-instr">複製指令</button><button type="button" class="btn-secondary" data-act="refresh">檢查連線進度</button></div>'
          : rdy
            ? '<div class="action-cluster mt-md"><button type="button" class="btn-primary" data-act="pin-and-home" data-worker="' + esc(p.workerId) + '">' + esc(LABELS.trialTask) + '</button></div>'
            : '<div class="action-cluster mt-md"><button type="button" class="btn-primary" data-act="renew-pair-instr">重新產生指令</button><button type="button" class="btn-secondary" data-act="refresh">檢查連線進度</button></div>') +
      '</div>';
    }

    if (state.sheet === 'new-routine') {
      const pid = primaryId();
      const target = state.routineDraft.target || pid;
      const rt = state.routineDraft;
      const bound = activeBinding(target);
      if (!rt.zoneInitialized) {rt.timeZone=personalSettings().zone||'Asia/Taipei';rt.zoneInitialized=true;}
      if (!rt.target && bound) { rt.target=target; rt.targetBinding=bound.bindingId; }
      return '<div class="artifact-workspace">' +
        '<div class="section-bar mt-0"><h2>新增本機排程</h2><button type="button" class="btn-ghost" data-act="close-sheet">關閉</button></div>' +
        (rt.sourceVersion?'<p>追蹤來源 · '+esc(rt.sourceLabel)+'。僅保留版本關聯，不會自動帶入原文。<button class="btn-ghost" data-act="detach-routine">解除關聯</button></p>':'')+
        '<div class="field-grid">' +
          '<label class="field-label">排程名稱<input type="text" id="rt-name" class="text-input" value="' + esc(state.routineDraft.name) + '" placeholder="例如：每日晨間報價追蹤"></label>' +
          '<label class="field-label">執行指示<textarea id="rt-prompt" class="composer-textarea" rows="2" placeholder="輸入每次要執行的工作…">' + esc(state.routineDraft.prompt) + '</textarea></label>' +
          '<div class="grid-2">' +
            '<label class="field-label">指定時間（HH:MM）<input type="text" id="rt-time" class="text-input" value="' + esc(state.routineDraft.time) + '"></label>' +
            '<label class="field-label">具名時區<input type="text" id="rt-tz" class="text-input" value="' + esc(state.routineDraft.timeZone) + '"></label>' +
          '</div>' +
          '<details class="inline-details"><summary>交付時間、資料時效與漏跑策略</summary>' +
          '<p>準備時間填 0 表示指定開始時間。大於 0 時，以上方時間為希望收到成果的時間，提前開始，無法保證準時交付。</p>' +
          [['prepareMinutes','提前準備（分鐘）',0,720,0],['freshMinutes','資料時效（分鐘，0 不限）',0,10080,0],
           ['graceMinutes','開始時間錯過後，幾分鐘內可補跑一次',1,120,120]].map(([field,title,min,max,value]) =>
             '<label class="field-label">' + title + '<input type="number" class="text-input" id="rt-' + field + '" min="' +
             min + '" max="' + max + '" value="' + esc(rt[field] ?? value) + '"></label>').join('') +
          '<p>逾時略過，暫停期間不補跑。資料時效由助理核對，交件時請檢查來源。</p></details>' +
          '<div class="action-cluster">' + [['daily','每天'],['weekdays','平日'],['weekly','每週']].map(([key,label]) =>
            '<button class="pill-btn" data-act="rt-cycle" data-val="' + key + '" aria-pressed="' + ((rt.cycle || 'daily') === key) + '">' + label + '</button>').join('') +
            (rt.cycle === 'weekly' ? Array.from('日一二三四五六').map((label,i) =>
              '<button class="pill-btn" data-act="rt-day" data-val="' + i + '" aria-pressed="' + ((rt.days || []).includes(i)) + '">週' + label + '</button>').join('') : '') +
          '</div>' +
          '<div><span class="muted">執行助理：</span><div class="action-cluster mt-sm">' +
            ownWorkers().map(w =>
              '<button type="button" class="pill-btn" data-act="rt-target" data-val="' + esc(w.id) + '" aria-pressed="' + (target === w.id) + '">' + esc(workerLabel(w.id)) + '</button>'
            ).join('') +
          '</div></div>' +
        '</div>' +
        '<div class="action-cluster mt-md"><button type="button" class="btn-primary" data-act="submit-routine" data-worker="' + esc(target) + '" data-binding="' + esc(bound?.bindingId) + '">核對並建立本機排程</button></div>' +
      '</div>';
    }

    if (state.sheet === 'new-room') {
      const rd = state.roomDraft;
      const readyOwn = ownWorkers().filter(w => isReadyBinding(activeBinding(w.id)));
      const activeMembers = (state.membersData?.members || []).filter(m => m.role === 'member' && m.status === 'active');
      if (!rd.host && readyOwn.length) rd.host = readyOwn[0].id;
      const delivery = rd.version && allDeliveries().find(d => d.meta?.id === rd.version);
      const parts = delivery ? delivery.attempt.summary.split(/\\r?\\n/) : [];
      const invalid = !!rd.version && (!delivery?.isCurrent || delivery.task.allowSharing === false ||
        delivery.task.requiresPersonalContext || delivery.attempt.progressShareable === false ||
        delivery.attempt.uncertainExternalAction || delivery.attempt.grantId ||
        delivery.attempt.bindingId !== activeBinding(delivery.attempt.worker)?.bindingId);
      const preview = invalid ? '<p role="alert">原件已變更或禁止分享。請回到成果核對。</p>' :
        '<div class="decision-facts" id="room-preview"><strong>收件者會看到</strong>' +
        '<p>主持 · ' + esc(workerLabel(rd.host)) + '　發言 · ' + esc(rd.speakers.map(workerLabel).join('、') || '未選取') + '</p>' +
        '<p>受邀朋友 · ' + esc(rd.guests.map(id => activeMembers.find(m=>m.memberId===id)?.displayName || '已失效').join('、') || '未選取') + '</p>' +
        '<p class="muted">固定版本，未選段落、原委託與附件不包含在內。撤回後無法追回外部副本。</p>' +
        '<p id="preview-topic">' + esc(rd.topic) + '</p>' +
        (delivery ? '<small>選定成果 v' + delivery.versionNum + '</small>' +
          rd.lines.map(i => '<p>第 ' + (i+1) + ' 段　' + esc(parts[i]) + '</p>').join('') : '') +
        '</div>';
      return '<div class="artifact-workspace">' +
        '<div class="section-bar mt-0"><h2>發起專案討論與共同審稿</h2><button type="button" class="btn-ghost" data-act="close-sheet">關閉</button></div>' +
        '<div class="field-grid">' +
          '<label class="field-label">專案名稱<input type="text" id="rm-project" class="text-input" value="' + esc(rd.project) + '" placeholder="例如：甲案"></label>' +
          '<button type="button" class="btn-ghost" data-act="rm-reuse">沿用同專案最近的主持、發言人和預算</button>' +
          '<label class="field-label">討論議題<textarea id="rm-topic" class="composer-textarea" rows="2" placeholder="說明要請助理與朋友核對的重點…">' + esc(rd.topic) + '</textarea></label>' +
          '<div><span class="muted">主持助理（須已連線自有 Muse）：</span><div class="action-cluster mt-sm">' +
            readyOwn.map(w => '<button type="button" class="pill-btn" data-act="rm-host" data-val="' + esc(w.id) + '" aria-pressed="' + (rd.host === w.id) + '">' + esc(workerLabel(w.id)) + '</button>').join('') +
          '</div></div>' +
          '<div><span class="muted">發言人（可多選，不可與主持重複）：</span><div class="action-cluster mt-sm">' +
            readyOwn.filter(w => w.id !== rd.host).map(w =>
              '<button type="button" class="pill-btn" data-act="rm-speaker" data-val="' + esc(w.id) + '" aria-pressed="' + rd.speakers.includes(w.id) + '">' + esc(workerLabel(w.id)) + '</button>'
            ).join('') +
          '</div></div>' +
          (rd.version && activeMembers.length
            ? '<div><span class="muted">受邀審稿朋友（僅見選定段落）：</span><div class="action-cluster mt-sm">' +
                activeMembers.map(m => '<button type="button" class="pill-btn" data-act="rm-guest" data-val="' + esc(m.memberId) + '" aria-pressed="' + rd.guests.includes(m.memberId) + '">' + esc(m.displayName || m.memberId) + '</button>').join('') +
              '</div></div>'
            : '') +
          '<div><span class="muted">執行預算模式：</span><div class="action-cluster mt-sm">' +
            [[2, '節省（2 次）'], [5, '平衡（5 次）'], [11, '深入（11 次）']].map(([b, l]) =>
              '<button type="button" class="pill-btn" data-act="rm-budget" data-val="' + b + '" aria-pressed="' + (rd.budget === b) + '">' + l + '</button>'
            ).join('') +
          '</div></div>' +
          preview +
          '<label class="check-inline"><input type="checkbox" id="rm-confirm" ' + (invalid ? 'disabled ' : '') + (rd.confirmShare ? 'checked' : '') + '> <span>已核對分享預覽，確認只送出議題與選定段落</span></label>' +
        '</div>' +
        '<div class="action-cluster mt-md"><button type="button" class="btn-primary" data-act="submit-room"' + (invalid ? ' disabled' : '') + '>建立討論室</button></div>' +
      '</div>';
    }

    if (state.sheet === 'desk') {
      const desk = state.summary?.desk || { mode: 'normal', rules: [], references: [], plans: [], tracks: [], forgotten: [], pending: [] };
      const df = state.deskForm;
      const readyOwn = ownWorkers().filter(w => isReadyBinding(activeBinding(w.id)));
      if (!df.ruleWorker && readyOwn.length) {
        df.ruleWorker=readyOwn[0].id;
        df.ruleBinding=activeBinding(df.ruleWorker).bindingId;
      }
      const modes = [['normal', '一般模式'], ['read', '只讀（不新增）'], ['project', '專案限定'], ['fresh', '全新開始（停用記憶）']];

      return '<div class="artifact-workspace preferences-page">' +
        '<div class="section-bar mt-0"><h2>工作區設定</h2><button type="button" class="btn-ghost" data-act="close-sheet">關閉</button></div>' +
        '<p class="muted mb-md">偏好優先順序：本次 ＞ 專案 ＞ 助理 ＞ 個人 ＞ 開源中性預設。僅控制 OmniMuse 工作區，不動原生記憶。</p>' +

        '<nav class="settings-index" aria-label="工作區設定分類">' +
          [['privacy','記憶與隱私'],['rules','工作偏好'],['references','正式參考'],['plans','長期計畫'],['transfer','備份與移機']].map(([id,label]) =>
            '<button class="btn-ghost" data-act="jump-section" data-section="settings-' + id + '">' + label + '</button>').join('') +
        '</nav><section class="settings-block"><details class="inline-details"><summary>外觀與每日摘要 · 僅此裝置</summary>' +
        '<div class="action-cluster">主題質感' + [['warm','暖光毛絨'],['glass','清透玻璃'],['light','晨光紙感'],['dark','深邃夜幕']].map(([k,l])=>
          '<button type="button" class="pill-btn" data-act="set-theme" data-val="' + k + '" aria-pressed="' + (state.theme === k) + '">' + l + '</button>').join('') + '</div>' +
        [['accent','主題色',[['gold','香檳金'],['mint','薄荷綠'],['iris','鳶尾紫']]],
         ['surface','背景',[['plain','純色'],['dotted','點陣']]],
         ['art','首頁插畫',[['studio','暖光工作室'],['none','無'],['hills','遠山']]]].map(([field,title,values]) =>
           '<div class="action-cluster">' + title + values.map(([key,label])=>'<button class="pill-btn" data-act="appearance" data-field="' + field +
           '" data-val="' + key + '" aria-pressed="' + ((state.preferences[field] || values[0][0])===key) + '">' + label + '</button>').join('') + '</div>').join('') +
        '<fieldset><legend>關於我與每日關懷 · 僅限本裝置和目前主助理</legend>'+
        '<label>關懷稱呼<input class="text-input" id="personal-name" maxlength="30" value="'+esc(personalSettings().name||'')+'"></label>'+
        '<label>新排程與關懷時區<input class="text-input" id="personal-zone" value="'+esc(personalSettings().zone||'Asia/Taipei')+'"></label>'+
        '<label>每天幾點後詢問未完成工作，留空關閉<input class="text-input" type="time" id="personal-at" value="'+esc(personalSettings().at||'')+'"></label>'+
        '<label><input type="checkbox" id="personal-weekdays" '+(personalSettings().weekdays?'checked':'')+'>只在週一到週五</label>'+
        '<p>僅在開啟首頁且有待辦時顯示，不外發或派工。既有排程時間不變。</p>'+
        '<button class="btn-secondary" data-act="personal-save">儲存個人設定</button></fieldset>'+
        '<label>安靜首頁問候<input id="home-greeting" class="text-input" maxlength="45" value="' + esc(state.preferences.greeting) + '"></label>' +
        '<button class="btn-secondary" data-act="appearance" data-field="greeting">儲存問候</button>' +
        '<button class="btn-ghost" data-act="appearance" data-field="digest">' + (state.preferences.digest?'關閉':'開啟') + '本日摘要</button></details>' +
        '</section><section class="settings-block" id="settings-privacy-section"><h3>記憶與隱私模式</h3><p id="desk-mode-current">目前模式 · ' + esc(modes.find(m=>m[0]===desk.mode)?.[1]) + '</p>' +
        '<div class="action-cluster my-sm">' +
          modes.map(([m, l]) => '<button type="button" class="pill-btn" data-act="desk-mode-pick" data-val="' + m + '" aria-pressed="' + (df.mode === m) + '">' + l + '</button>').join('') +
          '<button type="button" class="btn-primary" data-act="desk-save-mode">套用記憶模式</button>' +
        '</div>' +

        '</section><section class="settings-block" id="settings-rules-section"><h3>工作偏好與專案設定（' + (desk.rules?.length || 0) + '）</h3>' +
        '<div class="decision-facts">' +
          '<div class="preference-groups">' +
          '<div class="preference-group" role="group" aria-label="助理"><span>助理</span><div class="action-cluster">' +
            readyOwn.map(w => '<button type="button" class="pill-btn" data-act="desk-rule-worker" data-val="' + esc(w.id) + '" aria-pressed="' + (df.ruleWorker === w.id) + '">' + esc(workerLabel(w.id)) + '</button>').join('') +
          '</div></div>' +
          '<div class="preference-group" role="group" aria-label="適用範圍"><span>適用範圍</span><div class="action-cluster">' +
            [['personal', '個人'], ['assistant', '助理'], ['project', '專案']].map(([s, l]) => '<button type="button" class="pill-btn" data-act="desk-rule-scope" data-val="' + s + '" aria-pressed="' + (df.ruleScope === s) + '">' + l + '</button>').join('') +
          '</div></div>' +
          '<div class="preference-group" role="group" aria-label="偏好類型"><span>偏好類型</span><div class="action-cluster">' +
            ['格式', '語言', '核對方式', '其他'].map(fld => '<button type="button" class="pill-btn" data-act="desk-rule-field" data-val="' + fld + '" aria-pressed="' + (df.ruleField === fld) + '">' + fld + '</button>').join('') +
          '</div></div>' +
          '</div>' +
          '<div class="field-grid grid-2">' +
            (df.ruleScope === 'project' ? '<input type="text" id="desk-rule-proj" class="text-input" value="' + esc(df.ruleProject) + '" placeholder="適用專案名稱">' : '') +
            '<input type="text" id="desk-rule-val" class="text-input" value="' + esc(df.ruleValue) + '" placeholder="要記住的做法，例如：先列結論">' +
          '</div>' +
          '<label class="field-label">保留天數（1 到 365）<input class="text-input" type="number" id="desk-rule-days" min="1" max="365" value="'+esc(df.ruleDays)+'"></label>' +
          '<p class="muted">僅影響這位助理，不改變權限。專案偏好限同名專案。</p>' +
          '<div class="action-cluster mt-sm"><button type="button" class="btn-primary" data-act="desk-add-rule">核對並記住偏好</button>' +
          '<button class="btn-ghost" data-act="rule-once">只填入這次交辦</button></div>' +
        '</div>' +
        '<div class="flat-list">' +
          ((desk.rules || []).map(r =>
            '<div class="flat-row row-wrap">' +
              '<div class="row-main"><strong>[' + esc(r.field) + '] ' + esc(r.value) + '</strong><small>' + esc(workerLabel(r.workerId)) + ' · ' + esc(({assistant:'助理',personal:'個人',project:'專案'})[r.scope]) + ' · ' + fmtTime(r.expires) + ' 到期' + (r.project ? '（' + esc(r.project) + '）' : '') + (r.issue ? ' · ' + esc(r.issue) : '') + '</small></div>' +
              '<div class="action-cluster">' +
                '<button type="button" class="btn-ghost" data-act="desk-pause-rule" data-id="' + esc(r.id) + '" data-next="' + (!r.paused ? '1' : '0') + '">' + (r.paused ? '恢復' : '暫停') + '</button>' +
                '<button class="btn-ghost" data-act="desk-reset" data-id="' + esc(r.id) + '" data-inherited="' + esc(r.inherited) + '">恢復為 ' + esc(r.inherited) + '</button>' +
                (!r.disabled ? '<button class="btn-ghost" data-act="desk-disable" data-id="' + esc(r.id) + '">不再套用</button>' : '') +
                '<button type="button" class="btn-danger" data-act="desk-forget" data-id="' + esc(r.id) + '">忘記</button>' +
              '</div>' +
            '</div>'
          ).join('') || '<div class="flat-row"><small class="muted">尚無工作偏好（乾淨開源預設）。</small></div>') +
        '</div>' +

        '</section><section class="settings-block" id="settings-references-section"><h3>正式參考與影響範圍（' + (desk.references?.length || 0) + '）</h3>' +
        '<div class="flat-list">' +
          ((desk.references || []).map(ref =>
            '<div class="flat-row row-wrap">' +
              '<div class="row-main"><strong>' + esc(ref.title) + (ref.issue ? ' <span class="status-tag warm">' + esc(ref.issue) + '</span>' : ' <span class="status-tag ok">有效</span>') + '</strong><small>專案：' + esc(ref.project) + ' · ' + esc((ref.value || '').slice(0, 80)) + '</small>' +
                '<details class="ref-impact"><summary>影響 ' + ref.tasks.length + ' 件工作、' + ref.plans.length + ' 個計畫</summary>' +
                '<p>限 ' + esc(workerLabel(ref.workerId)) + ' · ' + fmtTime(ref.expires) + ' 到期 · 固定採用版本</p>' +
                ref.tasks.map(t=>'<button class="btn-ghost" data-act="open-task" data-task="' + esc(t.id) + '">' + esc(t.title) + '</button>').join('') +
                ref.plans.map(title=>'<p>計畫 · ' + esc(title) + '</p>').join('') + '</details></div>' +
              '<div class="action-cluster">' +
                '<button type="button" class="btn-secondary" data-act="desk-track-ref" data-id="' + esc(ref.id) + '">追蹤變化</button>' +
                '<button type="button" class="btn-ghost" data-act="desk-pause-ref" data-id="' + esc(ref.id) + '" data-next="' + (!ref.paused ? '1' : '0') + '">' + (ref.paused ? '恢復' : '暫停') + '</button>' +
                '<button type="button" class="btn-danger" data-act="desk-forget" data-id="' + esc(ref.id) + '">忘記</button>' +
              '</div>' +
            '</div>'
          ).join('') || '<div class="flat-row"><small class="muted">尚無正式參考。可到「成果」採用段落後升格。</small></div>') +
        '</div>' +

        '<h3>變更追蹤</h3>' + (desk.tracks || []).map(t =>
          '<div class="decision-facts"><strong>' + esc(t.title) + ' · ' + (t.expired?'已到期':t.paused?'已暫停':t.changed?'有變化':'追蹤中') +
          '</strong> · ' + esc(t.status) + ' · 至 ' + fmtTime(t.until) + '<div class="action-cluster">' +
          (t.analysis ? '<p>最近本機分析 · '+fmtTime(t.analysis.at)+' · 關聯 '+t.analysis.tasks+' 件工作、'+t.analysis.plans+' 個計畫</p>' : '') +
          (t.changed ? '<button class="btn-secondary" data-act="desk-ack" data-id="' + esc(t.id) + '" data-key="' + esc(t.key) + '">標為已看</button>' : '') +
          (!t.expired ? '<button class="btn-ghost" data-act="desk-toggle-track" data-id="' + esc(t.id) + '">' + (t.paused?'恢復':'暫停') + '追蹤</button>' : '') +
          '<button class="btn-ghost" data-act="desk-stop-track" data-id="' + esc(t.id) + '">停止追蹤</button></div></div>').join('') +
        (desk.forgotten || []).map(f => '<p>' + esc(f.kind) + ' · ' + fmtTime(f.at) + ' 已移除本機內容，停止引用。歷史工作、原生記憶及備份未變更。</p>').join('') +
        '</section><section class="settings-block" id="settings-plans-section"><h3>長期計畫（' + (desk.plans?.length || 0) + '）</h3>' +
        '<div class="decision-facts">' +
          '<div class="field-grid grid-2">' +
            '<input type="text" id="desk-plan-proj" class="text-input" value="' + esc(df.planProject) + '" placeholder="專案名">' +
            '<input type="text" id="desk-plan-title" class="text-input" value="' + esc(df.planTitle) + '" placeholder="計畫標題">' +
          '</div>' +
          '<textarea id="desk-plan-steps" class="composer-textarea mt-sm" rows="2" placeholder="每行一個里程碑步驟…">' + esc(df.planSteps) + '</textarea>' +
          '<div class="action-cluster mt-sm"><button type="button" class="btn-primary" data-act="desk-add-plan">建立長期計畫</button></div>' +
        '</div>' +
        '<div class="flat-list">' +
          ((desk.plans || []).map(pl =>
            '<div class="flat-row row-wrap">' +
              '<div class="row-main"><strong>' + esc(pl.title) + ' <span class="status-tag ' + (pl.sleeping ? 'neutral' : 'ok') + '">' + (pl.sleeping ? '休眠中' : '進行中') + '</span></strong><small>專案：' + esc(pl.project) + ' · 步驟完成 ' + (pl.steps || []).filter(s => s.done).length + ' / ' + (pl.steps || []).length + '</small></div>' +
              renderMilestones(pl, desk.references) +
              '<button type="button" class="btn-secondary" data-act="desk-sleep-plan" data-id="' + esc(pl.id) + '" data-next="' + (!pl.sleeping ? '1' : '0') + '">' + (pl.sleeping ? '喚醒' : '休眠') + '</button>' +
            '</div>'
          ).join('') || '<div class="flat-row"><small class="muted">尚無長期計畫。</small></div>') +
        '</div>' +

        (desk.archive || []).map((a,index) => '<details><summary>還原的成果 · ' + esc(a.title) + '</summary><p class="reading">' + esc(a.value) + '</p>'+
          (a.attachments||[]).map((att,i)=>att.original?'<button class="btn-ghost" data-act="download-original" data-archive="'+index+'" data-index="'+i+'">下載原始檔 · '+esc(att.name)+'</button>':att.dataUrl||att.previewText?'<button class="btn-ghost" data-act="download-attachment" data-archive="'+index+'" data-index="'+i+'">下載'+(att.dataUrl?'附圖':'文字預覽')+' · '+esc(att.name)+'</button>':'<p>僅索引 · '+esc(att.name)+'</p>').join('')+'</details>').join('') +
        (desk.pending || []).map(p => '<div class="decision-facts"><strong>' + esc(p.name || p.title || p.field) +
          ' · 待授權</strong><p class="reading">' + esc(p.prompt || p.value) + '</p><small>' + esc(p.project || '個人') + ' · ' +
          (p.schedule ? esc((p.schedule.type==='interval'?'每 '+p.schedule.intervalMinutes+' 分鐘':
            (p.schedule.type==='weekly'?'每週'+p.schedule.daysOfWeek.map(i=>'日一二三四五六'[i]).join('、'):
              p.schedule.type==='weekdays'?'週一到週五':'每日')+' '+p.schedule.time+' '+(p.schedule.timeZone ||
              'UTC 偏移 '+p.schedule.timezoneOffsetMinutes+' 分鐘')) +
            (p.schedule.prepareMinutes?' · 提前 '+p.schedule.prepareMinutes+' 分鐘開始':'') +
            (p.schedule.freshMinutes?' · 資料時效 '+p.schedule.freshMinutes+' 分鐘':'') +
            ' · 逾 '+(p.schedule.graceMinutes ?? 120)+' 分鐘略過') : fmtTime(p.expires) + ' 到期') + '</small>' +
          (p.kind === 'routine' && !p.stopped ? '<p>舊端未鎖定，禁止啟用。</p>' : readyOwn.map(w =>
            '<button class="btn-secondary" data-act="desk-accept" data-id="' + esc(p.id) + '" data-sole="' + (p.kind === 'routine'?'1':'0') +
            '" data-worker="' + esc(w.id) + '" data-binding="' + esc(activeBinding(w.id)?.bindingId) + '">交由 ' + esc(workerLabel(w.id)) + ' 接手</button>').join('')) + '</div>').join('') +
        '<details class="inline-details"><summary>原件儲存與保留檢查</summary>'+
        '<button class="btn-secondary" data-act="original-usage">核對原件用量</button><p role="status"></p></details>'+
        '</section><section class="settings-block" id="settings-transfer-section"><h3>瀏覽器端加密備份與換機還原（PBKDF2 + AES-GCM）</h3>' +
        '<div class="decision-facts">' +
          '<label><input type="checkbox" id="backup-attachments">包含私人交件原始檔、附圖與文字預覽（備份上限 7 MiB）</label>'+
          '<p class="muted">密語至少 12 字且不送往主機；匯出排除授權憑證與待執行佇列。匯入僅限空白工作區，預設只讀、計畫休眠。</p>' +
          '<details><summary>移機前管理執行端</summary><button class="btn-secondary" data-act="desk-freeze">停用並鎖定原機排程</button>' +
          '<button class="btn-ghost" data-act="desk-cancel-freeze">取消移機，維持暫停</button></details>' +
          '<div class="search-input-bar mt-sm">' +
            '<input type="password" id="desk-backup-secret" class="text-input flex-grow-sm" placeholder="設定至少 12 字加密密語">' +
            '<button type="button" class="btn-primary" data-act="desk-export-backup">下載加密備份檔</button>' +
          '</div>' +
          '<div class="search-input-bar mt-md">' +
            '<input type="file" id="desk-restore-file" class="max-240">' +
            '<input type="password" id="desk-restore-secret" class="text-input flex-grow-sm" placeholder="輸入還原密語">' +
            '<button type="button" class="btn-secondary" data-act="desk-import-backup">解密並還原</button>' +
          '</div>' +
        '</div>' +
      '</section></div>';
    }
    return null;
  }

  function renderBrainDrawer() {
    const bd = state.brainDrawer;
    if (!bd) return '';
    const brain = state.brainData || state.summary?.brain || {};
    const analysis = brain.analysis || {};
    const backups = brain.backups || [];
    const packs = brain.enhancementPacks || [];
    const mem = analysis.memory || { pct: 0, entryCount: 0, duplicateCount: 0, duplicateSamples: [] };

    let title = 'Omi 的大腦';
    let sub = '保留原本人格與記憶 · 套用更新前自動先留存備份';
    let body = '';

    if (bd.updatePreview) {
      const up = bd.updatePreview;
      title = up.title;
      sub = up.backupId ? '已備份原版 · 更新後請同步確認' : '尚無備份，請先同步大腦再更新';
      const ready = up.backupId && !up.verified && isLiveBinding(activeBinding(primaryId())) && !up.sent && !up.sending;
      body = '<div class="diff-card">' +
        '<div class="diff-keep"><strong>變更前</strong><br>' + esc(up.keepPreview) + '</div>' +
        '<div class="diff-add-box"><strong>這次變更（' + esc(up.targetPath) + '）：</strong><br>' + esc(up.addPreview) + '</div>' +
      '</div>' +
      (up.memoryComparison ? '<details open class="inline-details"><summary>整理前後對照</summary>' +
        '<h3>備份原文</h3><pre class="reading">' + esc(up.memoryComparison.before) + '</pre>' +
        '<h3>最新讀回</h3><pre class="reading">' + esc(up.memoryComparison.after) + '</pre></details>' : '') +
      (up.message ? '<p role="status">' + esc(up.message) + '</p>' : '') +
      '<details class="inline-details"><summary>查看完整更新指令</summary><label class="field-label">貼給 Muse App 的更新指令<textarea class="composer-textarea" readonly rows="5">' + esc(up.instruction) + '</textarea></label></details>' +
      '<div class="action-cluster">' +
        '<button class="btn-primary" data-act="brain-send"' + (ready ? '' : ' disabled') + '>' +
          (up.verified ? '已確認更新' : up.sent ? '已交辦，等待更新' : up.sending ? '送出中…' : '確認並交給 Muse 更新') + '</button>' +
        '<button type="button" class="btn-ghost" data-act="copy-text" data-val="' + esc(up.instruction) + '">複製給 Muse 的指令</button>' +
        '<button type="button" class="btn-secondary" data-act="brain-sync">我已請 Muse 更新，同步確認</button>' +
      '</div>';
    } else if (bd.kind==='identity') {
      title='原生身分檔改名';
      sub='只更新身分檔。帳號名稱與工作區暱稱各自保留。';
      const rows=bd.fileContent?.split(/\\r?\\n/).map((value,i)=>({value,i}))
        .filter(r=>/^\\s*(?:[-*]\\s*)?(?:\\*\\*)?(?:name|名稱|名字|姓名|暱稱)(?:\\*\\*)?\\s*[:：]/iu.test(r.value))||[];
      body=bd.fileHash && rows.length ? '<label>新名稱<input class="text-input" maxlength="48" id="identity-name"></label>'+
        rows.map(r=>'<p>'+esc(r.value)+'</p><button class="btn-secondary" data-act="brain-prepare-update" data-kind="identity-name" data-line="'+(r.i+1)+'">核對第 '+(r.i+1)+' 行變更</button>').join(''):
        '<p>尚未讀到可辨識的名稱欄位。請同步完整身分檔，或使用工作區暱稱。</p>';
    } else if (bd.kind === 'soul') {
      title = '說話個性（SOUL.md）';
      sub = '選擇強化項目 · 保留原本個性不覆寫';
      body = (bd.fileContent ? '<details class="inline-details"><summary>查看目前 SOUL.md 全文</summary><div class="diff-card"><pre class="reading">' + esc(bd.fileContent) + '</pre></div></details>' : '') +
        '<div class="flat-list">' +
        packs.filter(p => p.targetPath === 'SOUL.md').map(p => {
          const applied = (analysis.appliedPacks || []).includes(p.id);
          return '<div class="flat-row row-wrap"><div class="row-main"><strong>' + esc(p.title) + (applied ? ' <span class="status-tag ok">已套用</span>' : '') + '</strong>' +
            '<small>' + esc(p.desc) + '</small></div>' +
            '<button type="button" class="btn-primary" data-act="brain-prepare-update" data-kind="enhancement" data-pack="' + esc(p.id) + '">' + (applied ? '再看指令' : '看前後對照') + '</button></div>';
        }).join('') +
        '</div>';
    } else if (bd.kind === 'memory') {
      title = '長期記憶整理（MEMORY.md）';
      sub = '空間 ' + mem.pct + '% · 合併與指定忘記分開處理';
      body = '<div class="diff-card">' +
        '<div class="diff-keep"><strong>目前狀態：</strong>已記住 ' + mem.entryCount + ' 條偏好（偵測到 ' + mem.duplicateCount + ' 條相似重複）</div>' +
        (mem.duplicateSamples?.length
          ? '<div class="diff-add-box">' + mem.duplicateSamples.map(([a, b]) => '相似：' + esc(a.slice(0, 40)) + ' ⇄ ' + esc(b.slice(0, 40))).join('<br>') + '</div>'
          : '<div class="diff-add-box">維持定期合併可避免常駐記憶膨脹。</div>') +
      '</div>' +
      (bd.fileContent ? '<details class="inline-details"><summary>查看目前 MEMORY.md 原文</summary><div class="diff-card"><pre class="reading">' + esc(bd.fileContent) + '</pre></div></details>' : '') +
      (bd.fileHash && bd.fileContent?'<details class="inline-details"><summary>忘記指定的一行原生記憶</summary><p>先備份再確認。其他檔案、本機備份和歷史對話仍保留。</p>'+
        bd.fileContent.split(/\\r?\\n/).map((line,i)=>!line.trim() || /^\\s*#/.test(line)?'':
          '<div class="decision-facts"><p>'+esc(line)+'</p><button class="btn-secondary" data-act="brain-prepare-update" data-kind="forget-line" data-line="'+(i+1)+'">預覽移除第 '+(i+1)+' 行</button></div>').join('')+'</details>':'')+
      '<div class="action-cluster"><button type="button" class="btn-primary" data-act="brain-prepare-update" data-kind="memory-merge">產生合併整理指令</button></div>';
    } else if (bd.kind === 'agents') {
      title = '做事原則與 10 檔大腦（AGENTS.md）';
      sub = '唯讀同步自官方 Muse 裝置 · 隨時可看任一檔案';
      const skills = analysis.skills || [];
      const dups = analysis.skillDuplicates || [];
      const files = analysis.fileSummaries || [];
      body = (dups.length ? '<div class="alert-banner"><div class="alert-body"><strong>偵測到同類重複技能</strong><p>' +
          dups.map(d => esc(d.topic) + '：' + d.names.map(esc).join('、')).join('；') + '</p>' +
          '<div class="action-cluster mt-sm"><button type="button" class="btn-secondary" data-act="brain-prepare-update" data-kind="skill-dedupe">產生重複技能整理指令</button></div></div></div>' : '') +
        packs.filter(p => p.targetPath === 'AGENTS.md').map(p =>
          '<div class="flat-row row-wrap"><div class="row-main"><strong>' + esc(p.title) + '</strong><small>' + esc(p.desc) + '</small></div>' +
          '<button type="button" class="btn-secondary" data-act="brain-prepare-update" data-kind="enhancement" data-pack="' + esc(p.id) + '">看對照</button></div>'
        ).join('') +
        (skills.length ? '<h3>已裝技能（' + skills.length + '）</h3><div class="flat-list">' + skills.map(s =>
          '<div class="flat-row"><div class="row-main"><strong>' + esc(s.name) + '</strong><small>' + esc(s.description || (s.enabled ? '已啟用' : '已停用')) + '</small></div><span class="status-tag ' + (s.enabled ? 'ok' : 'neutral') + '">' + (s.enabled ? '啟用' : '停用') + '</span></div>'
        ).join('') + '</div>' : '') +
        '<h3>大腦與設定檔（點選查看原文）</h3><div class="flat-list">' +
        (files.length ? files.map(f =>
          '<button type="button" class="flat-row" data-act="brain-read-file" data-path="' + esc(f.path) + '">' +
            '<div class="row-main"><strong>' + esc(f.label) + ' <span class="bc-file">' + esc(f.path) + '</span></strong><small>' + esc(f.summary) + '</small></div>' +
            '<span class="status-tag ' + (f.exists ? 'ok' : 'neutral') + '">' + (f.exists ? '已同步' : '未建立') + '</span>' +
          '</button>'
        ).join('') : '<div class="flat-row"><small class="muted">尚未同步檔案，請先在「大腦與學習」點同步大腦。</small></div>') +
        '</div>' +
        (bd.fileContent ? '<div class="diff-card"><strong>' + esc(bd.filePath) + '</strong><pre class="reading mt-sm">' + esc(bd.fileContent) + '</pre></div>' : '');
    } else if (bd.kind === 'backups') {
      title = '大腦自動備份紀錄（最多保留 30 份）';
      sub = '每次偵測到檔案變動或更新前自動留存，純本機保存';
      body = '<div class="flat-list">' +
        (backups.length ? backups.map(b =>
          '<div class="flat-row row-wrap"><div class="row-main"><strong>' + fmtTime(b.createdAt) + ' · ' + esc(b.reason) + '</strong>' +
            '<small>共 ' + b.fileCount + ' 檔 · 本機快照</small></div>' +
            '<details class="inline-details"><summary>選擇檔案比對</summary><div class="action-cluster">'+
              (analysis.fileSummaries||[]).map(f=>'<button class="btn-secondary" data-act="brain-read-file" data-path="'+
                esc(f.path)+'" data-backup="'+esc(b.backupId)+'">'+esc(f.label)+'</button>').join('')+'</div></details></div>'
        ).join('') : '<div class="flat-row"><small class="muted">尚未建立備份。同步大腦後會自動留存第一份快照。</small></div>') +
        '</div>' +
        (bd.fileContent ? '<div class="diff-card backup-comparison"><strong>備份 · ' + esc(bd.filePath) + '</strong><pre class="reading mt-sm">' + esc(bd.fileContent) +
          '</pre><strong>目前同步版本 · '+(bd.currentContent===bd.fileContent?'內容相同':'內容有變更')+'</strong><pre class="reading">'+esc(bd.currentContent)+'</pre>' +
          (bd.backupId && bd.fileHash && bd.currentContent !== bd.fileContent
            ? '<div class="action-cluster mt-sm"><button type="button" class="btn-primary" data-act="brain-prepare-update" data-kind="restore-file" data-path="' + esc(bd.filePath) + '" data-backup="' + esc(bd.backupId) + '">從這份備份還原此檔案</button></div>'
            : '') +
          '</div>' : '');
    } else if (bd.kind === 'learn') {
      title = '讓 Muse 學習這個方法';
      sub = '先收進「已學會的方法」筆記，不佔常駐記憶；確認好用再升級為專屬技能';
      body = '<div class="field-grid">' +
        '<label class="field-label">方法名稱<input type="text" id="brain-learn-title" class="text-input" maxlength="100" value="' + esc(bd.learnTitle || '') + '" placeholder="例如：競品深度拆解流程"></label>' +
        '<label class="field-label">步驟與規則重點<textarea id="brain-learn-detail" class="composer-textarea" rows="4" maxlength="2000" placeholder="說明下次遇到同類任務時要怎麼做…">' + esc(bd.learnDetail || '') + '</textarea></label>' +
      '</div>' +
      '<div class="action-cluster"><button type="button" class="btn-primary" data-act="brain-save-practice">記成方法</button></div>';
    }

    return '<div class="drawer-scrim" data-act="close-brain-scrim" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
      '<div class="drawer-panel">' +
        '<div class="sheet-grabber" aria-hidden="true"></div>' +
        '<div class="drawer-header"><div class="drawer-header-text"><h2>' + esc(title) + '</h2><p class="muted">' + esc(sub) + '</p></div>' +
        '<button type="button" class="sheet-close-btn" data-act="close-brain-drawer" aria-label="關閉抽屜">✕</button></div>' +
        '<div class="drawer-body">' + body + '</div>' +
      '</div>' +
    '</div>';
  }

  // ==================== MAIN SHELL RENDER ====================
  function renderToastOnly() {
    const slot = document.getElementById('toast-slot');
    if (slot) slot.innerHTML = state.toast ? '<div class="toast-live" role="status">' + esc(state.toast) + '</div>' : '';
  }

  function render() {
    state.lastRenderAt = Date.now();
    hideInspection();
    applyTheme();
    const root = document.getElementById('omnimuse-root');
    if (!root) return;

    if (state.loading && !state.summary) {
      root.innerHTML = '<div class="onboarding-stage"><p class="muted">正在載入 OmniMuse 工作區…</p></div>';
      return;
    }

    if (state.error && !state.summary) {
      root.innerHTML = '<div class="onboarding-stage"><div class="alert-banner danger"><div class="alert-body"><strong>無法載入工作區</strong><p>' + esc(state.error) + '</p></div><button type="button" class="btn-primary" data-act="refresh">重試</button></div></div>';
      return;
    }

    if (needsOnboarding()) {
      root.innerHTML = state.alerts.map(a => '<div role="alert" class="alert-banner">' +
        esc(a.title) + ' ' + esc(a.detail) + '<button class="btn-ghost" data-act="dismiss-alert" data-id="' +
        esc(a.id) + '">關閉</button></div>').join('') + renderOnboarding();
      checkProfileImages(root);
      return;
    }

    const pid = primaryId();
    const pName = workerLabel(pid);
    const pBind = activeBinding(pid);
    const attnCount = activeDecisions().length + (state.summary?.attention?.blockers?.length || 0) + (state.summary?.attention?.pendingGrantApprovals?.length || 0);
    const unreadCount = allDeliveries().filter(d => !d.meta?.read).length;
    const noticesCount = localNoticeCount();
    const anyOfflineOwn = ownWorkers().some(w => { const b = activeBinding(w.id); return isReadyBinding(b) && !isLiveBinding(b); });

    const pages = [
      ['home','今日待決',attnCount,ICONS.home], ['artifacts','成果室',unreadCount,ICONS.artifacts],
      ['brain','大腦與學習',0,ICONS.brain], ['muse',LABELS.myMuse,anyOfflineOwn ? '!' : '',ICONS.muse]
    ];
    const active = state.tab === 'tasks' ? 'home' : state.tab;
    const navigation = pages.map(([id,label,count,ico]) =>
      '<button class="nav-btn' + (active===id ? ' active" aria-current="page' : '') +
      '" data-act="go-tab" data-tab="' + id + '"><span class="nav-btn-label"><span class="nav-ico">' + ico + '</span><span>' + label + '</span></span>' +
      (count ? '<span class="nav-count">' + count + '</span>' : '') + '</button>').join('');
    const mobilePages = [
      ['home','今天',ICONS.home],
      ['tasks','任務',ICONS.checklist],
      ['new','新增',ICONS.plus],
      ['artifacts','成果',ICONS.artifacts],
      ['muse','助理',ICONS.muse]
    ];
    const mobileActive = state.tab === 'brain' ? 'muse' : state.tab;
    const mobileNavigation = mobilePages.map(([id,label,ico]) => id==='new' ?
      '<button type="button" class="mobile-create" data-act="open-composer" aria-label="新增交辦" aria-haspopup="dialog">' +
      '<span class="nav-ico nav-plus">' + ico + '</span>' + label + '</button>' :
      '<button class="nav-btn' + (mobileActive===id ? ' active" aria-current="page' : '') +
      '" data-act="go-tab" data-tab="' + id + '"><span class="nav-btn-label"><span class="nav-ico">' + ico + '</span><span>' + label + '</span></span></button>').join('');
    const sidebar = '<aside class="sidebar"><div><div class="brand">' + BRAND_MARK +
      'OmniMuse</div><nav class="nav-list" aria-label="主要導覽">' + navigation + '</nav></div>' +
      '<div class="sidebar-foot"><div class="mini-label">主助理與夥伴</div>' +
      assistantIds().map(id =>
        '<button class="agent-chip" data-act="go-tab" data-tab="muse">' + portrait(id,false) +
        '<span class="agent-name">' + esc(workerLabel(id)) + '<br><span class="agent-sub' + (isLiveBinding(activeBinding(id)) ? ' connected' : '') + '">' +
        (id === pid ? '主助理 · ' : '') + connectionLabel(activeBinding(id)) + '</span></span></button>'
      ).join('') + '</div></aside>';
    const toolbar = '<header class="workspace-bar">' +
      '<button class="icon-btn" data-act="toggle-search" aria-expanded="' + state.searchOpen + '" aria-label="全域搜尋" title="全域搜尋">' + ICONS.search + '<span class="studio-search">搜尋任務、成果與助理</span><kbd aria-hidden="true">/</kbd></button>' +
      '<div class="toolbar" role="group" aria-label="工作區工具">' +
      '<button class="icon-btn" data-act="open-sheet" data-sheet="desk" aria-label="工作資料與設定" title="工作資料與設定">' + ICONS.sliders + '</button>' +
      '<button class="icon-btn desk-only" data-act="refresh" aria-label="重新整理" title="重新整理">' + ICONS.refresh + '</button>' +
      '<button class="icon-btn" data-act="open-sheet" data-sheet="notif" aria-label="分級通知" title="分級通知"' + (noticesCount ? ' aria-describedby="notice-count"' : '') + '>' + ICONS.bell +
        (noticesCount ? '<span class="notice-count" id="notice-count">' + esc(noticesCount) + '</span>' : '') + '</button>' +
      '<button class="icon-btn" data-act="toggle-theme" aria-label="切換主題" title="切換主題">' + ICONS.theme + '</button>' +
      '<button class="btn-primary create-work" data-act="open-composer" aria-label="新增交辦"><span aria-hidden="true">＋</span>新增</button></div></header>';

    const alertsHtml = state.alerts.map(a =>
      '<div class="alert-banner ' + esc(a.kind) + '" role="alert"><div class="alert-body"><strong>' + esc(a.title) + '</strong>' + (a.detail ? '<p>' + esc(a.detail) + '</p>' : '') + '</div><button type="button" class="btn-ghost" data-act="dismiss-alert" data-id="' + esc(a.id) + '">關閉</button></div>'
    ).join('');

    const sheetContent = renderSheet();
    let stageContent = sheetContent;
    if (!stageContent) {
      if (state.tab === 'home') stageContent = renderHome();
      else if (state.tab === 'tasks') stageContent = renderTasks();
      else if (state.tab === 'artifacts') stageContent = renderArtifacts();
      else stageContent = renderAssistantPage();
    }

    const detailKey = JSON.stringify([state.mobileDetail, state.selectedTaskId, state.selectedAttemptId,
      state.selectedRoomId, state.artifactSubView]);
    const previousDetail = root.querySelector('.detail-drawer');
    const scroll = previousDetail?.dataset.key === detailKey ? previousDetail.scrollTop : 0;
    state.renderedDeskRevision = state.summary?.desk?.revision;
    const keepY = root.dataset.viewKey === (state.tab + '|' + (state.sheet || '')) ? window.scrollY : 0;
    root.dataset.viewKey = state.tab + '|' + (state.sheet || '');
    const modalHtml = state.brainDrawer ? renderBrainDrawer() : (state.composerOpen ? renderComposerDrawer() : '');
    document.body.classList.toggle('modal-open', Boolean(modalHtml));
    root.innerHTML = '<div class="app-shell" data-theme="' + state.theme + '" data-tab="' + esc(state.tab) + '"' + (state.mobileDetail ? ' data-detail="1"' : '') + '>' +
      '<div class="ambient-bg" aria-hidden="true"><div class="ribbon-arc"></div><div class="ribbon-glow"></div></div>' +
      '<div class="glass-window-frame"><div class="layout">' + sidebar +
      '<div class="workspace">' + toolbar + renderSearchPanel() +
      '<main data-view="' + esc(sheetContent ? state.sheet : state.tab) + '">' + alertsHtml + stageContent + '</main></div></div></div>' +
      '<nav class="mobile-nav" aria-label="手機導覽"' + (modalHtml ? ' inert' : '') + '>' + mobileNavigation + '</nav></div>' +
      '<div id="toast-slot" class="toast-slot">' + (state.toast ? '<div class="toast-live" role="status">' + esc(state.toast) + '</div>' : '') + '</div>' +
      modalHtml;
    if (keepY) window.scrollTo(0, keepY);
    const detail = root.querySelector('.detail-drawer');
    if (detail) {
      detail.dataset.key = detailKey;
      detail.scrollTop = scroll;
      if (previousDetail?.dataset.key === detailKey) detail.getAnimations().forEach(animation => animation.finish());
    }
    checkProfileImages(root);
    showLocalSuggestion();
  }

  function resumeIntent() {
    const draft=getDraft();
    if (state.composer.verb!=='dispatch' || draft.contextBanner || draft.outcomeUnknown) return null;
    const action=suggestedAction(draft.text);
    return action?.kind==='resume' ? action : null;
  }

  function resumeRows() {
    const intent=resumeIntent();
    if (!intent) return [];
    return continuationRows(ownRootTasks(),intent.value,getDraft().project.trim(),worker=>{
      const binding=activeBinding(worker);
      return isReadyBinding(binding) ? binding.bindingId : null;
    });
  }

  function resumePanel(rows,selected) {
    const item=rows.find(r=>r.attempt.attemptId===selected);
    const cancel='<button type="button" class="btn-ghost" data-act="resume-cancel">回到草稿</button>';
    if (!item) return '<div class="decision-facts"><strong>' +
      (rows.length ? '選擇要接續的工作' : '沒有符合日期與專案的未完成工作，請核對原助理連線或查看任務。') +
      '</strong>' + rows.map(({task,attempt,time})=>'<button type="button" class="flat-row row-col" data-act="resume-pick" data-id="' +
        esc(attempt.attemptId)+'"><strong>'+esc(task.title)+'</strong><span>'+esc(task.project||'未指定專案')+
        ' · '+esc(workerLabel(attempt.worker))+' · '+fmtTime(time)+' · '+esc(taskStatusLabel(task))+'</span></button>').join('')+
      cancel+'</div>';
    const {task,attempt}=item;
    const prev=allDeliveries().find(d=>d.task.taskId===task.taskId && d.attempt.progressShareable!==false && !d.attempt.uncertainExternalAction);
    const decision=task.answeredQuestions?.at(-1);
    return '<div class="decision-facts"><strong>接續「'+esc(task.title)+'」</strong><p>'+esc(workerLabel(attempt.worker))+
      ' · '+esc(task.project||'未指定專案')+' · '+esc(taskStatusLabel(task))+' · '+fmtTime(item.time)+'</p>'+
      '<p>原始目標 · '+esc(task.prompt?.slice(0,200)||task.title)+'</p>'+
      (attempt.revisionFeedback?'<p>本輪修訂 · '+esc(attempt.revisionFeedback.slice(0,160))+'</p>':'')+
      (attempt.summary?'<p>上次進度 · '+esc(attempt.summary.slice(0,160))+'</p>':'')+
      (task.allowSharing===false?'<p>僅限原助理處理，禁止轉交</p>':'')+
      (decision?'<p>最近決定 · '+esc(decision.answer.slice(0,160))+'</p>':'')+
      (task.pendingQuestion?'<p>待確認 · '+esc(task.pendingQuestion.question||task.pendingQuestion.title)+'</p>':'')+
      (task.sourcePin?'<p>指定來源 · '+esc(task.sourcePin.source)+' · '+esc(task.sourcePin.version)+' · 僅限原連線</p>':'')+
      (prev?'<p>前次成果 · 第 '+prev.versionNum+' 版 · '+esc(prev.attempt.summary.slice(0,120))+'</p>'+
        '<button type="button" class="btn-secondary" data-act="open-artifact" data-attempt="'+esc(prev.attempt.attemptId)+'">查看前次成果</button>':'')+
      '<div class="action-cluster"><button type="button" class="btn-primary" data-act="resume-enter" data-id="'+esc(attempt.attemptId)+
      '">回原任務接續</button>'+(rows.length>1?'<button type="button" class="btn-secondary" data-act="resume-other">換一件</button>':'')+
      cancel+'</div></div>';
  }

  function showLocalSuggestion() {
    const box = document.getElementById('local-suggestion');
    if (!box) return;
    const suggestion = state.composer.verb==='dispatch' && !getDraft().sourcePin && suggestedAction(getDraft().text);
    if (state.composer.verb==='dispatch') {
      const intent=resumeIntent();
      const btn=document.getElementById('composer-submit-btn');
      btn.textContent=intent?'查看原工作':'送出交辦';
      document.getElementById('composer-impact').textContent=intent?'只查本機，保留草稿，不建單':'送出後可在任務追蹤';
      if (intent) {
        const rows=resumeRows();
        const choice=getDraft().resumeChoice;
        box.innerHTML=choice==='closed'?'':resumePanel(rows,choice ?? (rows.length===1?rows[0].attempt.attemptId:null));
        return;
      }
    }
    box.innerHTML = suggestion && suggestion.kind!=='resume' ? '<button class="btn-ghost" data-act="use-suggestion">' +
      esc(suggestion.label) + ' · 不送出</button>' : '';
  }

  // ==================== ACTIONS ====================
  async function copyText(str) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(str);
        return true;
      }
    } catch {}
    return false;
  }

  async function startPairingFor(workerId, previousPairing) {
    try {
      const payload = { workerId };
      payload.previousPairing = previousPairing ?? null;
      const res = await api('/native/pair', { method: 'POST', body: payload });
      state.activePair = {
        workerId, workerLabel: workerLabel(workerId), bindingId: res.binding.bindingId,
        setupInstruction: res.setupInstruction, expiresAt: res.expiresAt, doorbellEmail: res.binding.doorbellEmail || ''
      };
      try { sessionStorage.setItem(PAIR_KEY, res.binding.bindingId); } catch {}
      if (needsOnboarding()) state.onboardStep = 2;
      else state.sheet = 'pair-wizard';
      await refreshAll();
    } catch (err) {
      const cur = activeBinding(workerId); if (!(isReadyBinding(cur) && cur.identityKey)) pushAlert('無法產生連接指令', err.message, 'danger', null, 'pairing');
    }
  }

  async function executeComposer() {
    const info = resolveComposerTarget();
    const draft = getDraft();
    if (state.composer.verb === 'search') {
      state.composerOpen = false;
      state.searchOpen = true;
      state.searchQuery = draft.text.trim();
      state.searchFilters = {type:'all',recent7d:false,worker:'all'};
      render();
      const inp = document.getElementById('global-search-input');
      if (inp) inp.focus();
      return;
    }
    if (state.composer.verb === 'ask') {
      if (!draft.text.trim()) return pushAlert('請先寫下問題', '', 'warn');
      const copied = await copyText(draft.text.trim());
      if (!copied) {
        document.getElementById('main-composer-input')?.select();
        return pushAlert('請複製選取的問題', '貼回原對話後再送出。', 'warn');
      }
      state.composer.lastNote = '問題已複製，請貼回原對話送出。尚未傳送給 Muse。';
      render();
      return;
    }
    if (resumeIntent()) {
      if (draft.resumeChoice==='closed') draft.resumeChoice=null;
      showLocalSuggestion();
      document.querySelector('#local-suggestion button')?.focus();
      return;
    }
    if (draft.needsConfirmation || state.composer.submitting || document.getElementById('composer-submit-btn')?.disabled) return;
    if (!draft.text.trim()) return;
    let receiptKey;
    const forgetReceipt = () => {
      try {
        if (receiptKey && sessionStorage.getItem(receiptKey)===draft.requestId) sessionStorage.removeItem(receiptKey);
      } catch { /* no browser storage */ }
    };
    state.composer.submitting = true;
    render();
    try {
      const body = {
        title: draft.text.trim().split(/\\r?\\n/)[0].slice(0, 64),
        prompt: draft.text.trim(),
        priority: draft.priority || 'medium',
        project: draft.project.trim() || undefined,
        requestedTarget: info.mode === 'direct' ? info.workerId : primaryId(),
        expectedBindingId: info.bindingId || undefined,
        allowSharing: !draft.privateOnly,
        includeMemory: false,
        requireReady: true,
        requireContact: info.mode === 'direct',
        live: true,
        kind: 'background'
      };
      if ((draft.once.trim() || draft.includeDecisions) && (!state.composer.deskPreview || state.composer.deskPreviewKey !== previewKeyFor(draft))) {
        return pushAlert('請先預覽附加資料', '核對做法與決定後再送出。', 'warn');
      }
      if (info.mode !== 'direct') body.teamMode = info.mode;
      if (draft.reference.trim()) body.reference = draft.reference.trim();
      if (draft.sourcePin) {
        if (info.mode!=='direct' || info.bindingId!==draft.sourcePin.bindingId ||
            info.workerId!==draft.sourcePin.workerId || draft.project!==draft.sourcePin.project ||
            !confirm('確認交給 '+workerLabel(info.workerId)+'？僅允許讀取已選定的 '+(draft.sourcePin.source==='muse'?'Muse 原生':'OmniKeep')+
              '「'+draft.sourceTitle+'」版本 '+draft.sourcePin.version+' 全文，不含其他對話、偏好與附件。')) return;
        body.sourcePin=draft.sourcePin;
        body.allowSharing=false;
      }
      if (draft.sourceVersion) {
        body.sourceVersion = draft.sourceVersion;
        body.allowSharing = false;
      }
      if (draft.practiceId && info.mode === 'direct' && info.workerId === primaryId()) {
        body.practiceId = draft.practiceId;
      }
      const pKey = previewKeyFor(draft);
      if (state.composer.deskPreview && state.composer.deskPreviewKey === pKey) {
        const preview = state.composer.deskPreview;
        body.allowSharing = false;
        body.workspace = {
          revision: preview.revision, sources: preview.sources,
          includeDecisions: !!draft.includeDecisions, field: draft.onceField, once: draft.once.trim() || null
        };
      }
      // Persist only opaque request IDs and fingerprints of the complete, scoped request.
      // Keep an ambiguous receipt until it is actually recovered, including across a reload.
      try {
        const bytes = new TextEncoder().encode(JSON.stringify(body));
        const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
        receiptKey=REQ_KEY + ':' + Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('');
        const pending=sessionStorage.getItem(receiptKey);
        if (pending) {
          draft.requestId=pending;
          draft.outcomeUnknown=true;
        } else if (draft.outcomeUnknown && draft.receiptKey && draft.receiptKey!==receiptKey) {
          return pushAlert('原請求結果仍待確認','請先核對任務回執，請勿以改寫內容重送。','warn');
        }
        draft.receiptKey=receiptKey;
        draft.requestId ||= Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
        sessionStorage.setItem(receiptKey,draft.requestId);
      } catch {
        receiptKey=null;
        draft.requestId ||= Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
      }
      body.idempotencyKey=draft.requestId;
      const res = await api('/tasks', { method: 'POST', body });
      if (!res?.task?.taskId) throw new Error('未收到可核對的工作編號，請先查看任務。');
      forgetReceipt();
      if (draft.text.trim() === body.prompt) draft.text = '';
      if (pKey === previewKeyFor(draft)) {
        draft.once = '';
        draft.includeDecisions = false;
        state.composer.deskPreview = null;
      }
      if (draft.reference.trim() === (body.reference || '')) draft.reference = '';
      draft.requestId = '';
      draft.outcomeUnknown = false;
      draft.sourcePin = null;
      draft.sourceTitle = '';
      draft.sourceVersion = null;
      draft.practiceId = null;
      draft.contextBanner = '';
      if (draft === getDraft()) state.derivedDraft = null;
      state.composer.lastNote = res.deduplicated ? '已找到同一請求回執，未重複建立任務。' : '已建立追蹤任務，可到「任務」查看即時進度。';
      state.selectedTaskId = res.task?.taskId || state.selectedTaskId;
      state.composerOpen = false;
      if (res.attempt?.sessionId && !res.deduplicated && !res.doorbell?.sent)
        pushAlert('已建單，獨立對話通知未確認','請先核對進度，避免重複交辦。','warn', res.task.taskId);
      else showToast(res.deduplicated ? '已確認既有任務（未重複建單）' : '已送出交辦');
      await refreshAll();
    } catch (err) {
      const refused = err.status >= 400 && err.status < 500;
      if (refused && !draft.outcomeUnknown) { forgetReceipt(); draft.requestId = ''; }
      if (!refused) draft.outcomeUnknown = true;
      pushAlert(refused ? '交辦未受理，草稿已保留' : '送出結果待確認，請先查看任務',
        err.message + (refused ? '' : receiptKey ? '。同分頁重試相同內容會沿用原請求編號。' : '。請勿重新載入，僅本頁可沿用原請求編號。'), 'danger');
    } finally {
      state.composer.submitting = false;
      render();
    }
  }

  function updateComposerButtonState() {
    const btn = document.getElementById('composer-submit-btn');
    if (!btn || state.composer.verb !== 'dispatch') return;
    const draft = getDraft();
    const info = resolveComposerTarget();
    const paused = state.summary?.paused?.active;
    const isDirect = info.mode === 'direct';
    const targetOffline = isDirect && !info.isLent && !isLiveBinding(info.binding);
    const targetNotReady = isDirect && !info.isLent && !isReadyBinding(info.binding);
    btn.disabled = state.composer.submitting || draft.needsConfirmation || !draft.text.trim() || paused || targetOffline || targetNotReady || info.isLent || (draft.privateOnly && (info.isLent || info.mode === 'project'));
  }

  document.addEventListener('pointerdown', function(e) {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    el.classList.add('is-pressed');
    const clear = () => { el.classList.remove('is-pressed'); removeEventListener('pointerup', clear); removeEventListener('pointercancel', clear); };
    addEventListener('pointerup', clear); addEventListener('pointercancel', clear);
  }, true);

  // Global delegated click handler (strict CSP, zero inline onclick)
  document.addEventListener('click', async function(e) {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.getAttribute('data-act');

    if (['open-notice-ver','artifact-modify','jump-work','pin-and-home'].includes(act)) state.focusReading=false;
    if (['open-notice-task','open-notice-ver','resume-enter','artifact-modify'].includes(act)) state.detailReturn=null;
    if (act==='resume-cancel') {
      getDraft().resumeChoice='closed';
      document.getElementById('local-suggestion').replaceChildren();
      document.getElementById('main-composer-input').focus();
      return;
    }
    if (['resume-pick','resume-other','resume-enter'].includes(act)) {
      const rows=resumeRows();
      const row=rows.find(r=>r.attempt.attemptId===el.dataset.id);
      if (act==='resume-enter' && row) {
        state.taskFilter='all';
        state.selectedTaskId=row.task.taskId;
        state.tab='tasks';
        state.mobileDetail='task';
        render();
      } else {
        const box=document.getElementById('local-suggestion');
        getDraft().resumeChoice=row?.attempt.attemptId || '';
        box.innerHTML=resumePanel(rows,getDraft().resumeChoice);
        box.querySelector('button')?.focus();
      }
      return;
    }
    if (act==='copy-adopted') {
      const d=allDeliveries().find(x=>x.attempt.attemptId===el.dataset.attempt);
      if (!d?.meta?.adopted?.length) return pushAlert('請先核對採用版本','','warn');
      const lines=d.attempt.summary.split(/\\r?\\n/);
      const text=d.meta.adopted.map(i=>lines[i]).join('\\n');
      return showToast(await copyText(text)?'已複製採用段落，尚未發送':'瀏覽器限制剪貼簿，請手動選取複製');
    }
    if (act==='check-message') {
      const box=el.closest('.conversation-check').querySelector('[role=status]');
      const request=box.request={};
      box.textContent='正在核對原連線與版本…';
      try {
        const item=await api('/native/conversation',{method:'POST',body:{
          taskId:el.dataset.task,attemptId:el.dataset.attempt,mode:el.dataset.mode,candidate:el.candidate}});
        if (!box.isConnected || box.request!==request) return;
        if (item.mode==='locate') {
          if (item.beforeClaim) {
            box.textContent='本批可查的訊息都早於接單，無法核對這次交件。可稍後再查，或複製成果回原對話。';
            return;
          }
          if (!item.candidate) {
            box.textContent=item.count?'有多則相同首行，無法判定是哪一則。':'近期索引找不到符合的訊息。';
            if (item.more) box.textContent+='還有更早的紀錄未查。';
            return;
          }
          const compare=el.cloneNode(false);
          compare.dataset.mode='compare';
          compare.candidate=item.candidate;
          compare.textContent='核對這一則的全文';
          box.textContent='首行相符 · ' + fmtTime(item.candidate.createdAt) + ' · 未核對全文 ';
          box.append(compare);
          return;
        }
        if (item.mode==='compare') {
          box.textContent=item.matched?'助理訊息與交件全文相符。無法確認是否送達原對話。':'首行相同，全文不同。未確認送達。';
          return;
        }
        const verified=allDeliveries().find(d=>d.attempt.attemptId===el.dataset.attempt)?.attempt;
        if (item.mode==='receipt' && verified && activeBinding(verified.worker)?.bindingId===verified.bindingId) (state.verifiedMessages??=new Set()).add(verified.bindingId);
        box.textContent=(item.mode==='origin'?'交辦來源':'已核對助理訊息與交件全文')+' · '+item.version+'\\n'+item.text;
        const close=document.createElement('button');
        close.type='button';
        close.className='btn-ghost';
        close.textContent='收起原訊息';
        close.addEventListener('click',()=>box.replaceChildren());
        box.append(close);
      } catch (err) { if (box.request===request) box.textContent=err.code==='muse-history-suspended'?'Muse 正在休眠，請在 Muse App 喚醒後再試。':err.code==='gadget-vm-unavailable'?
          'Muse 歷史服務暫時無法連線，請稍後重試。':'未能核對，請回原來源確認。任務討論仍可使用。'; }
      return;
    }
    if (act==='source-draft') {
      const pin=el.closest('.source-panel').selection;
      if (!pin || activeBinding(pin.workerId)?.bindingId!==pin.bindingId)
        return pushAlert('來源已變更','請重新預覽。','warn');
      state.onboardingDismissed=true;
      state.sheet=null;
      state.searchOpen=false;
      state.tab='home';
      state.composerOpen=true;
      state.composer.verb='dispatch';
      state.composer.target='to:'+pin.workerId;
      state.composer.deskPreview=null;
      state.composer.lastNote='尚未送出。接單時會再次核對原件與權限。';
      state.derivedDraft={target:state.composer.target,binding:pin.bindingId,key:'source:'+pin.fingerprint+':'+el.textContent};
      const draft=getDraft();
      if (!draft.sourcePin) {
        draft.text=el.textContent;
        draft.project=pin.project;
        draft.privateOnly=true;
        draft.sourcePin=pin;
        draft.sourceTitle=el.closest('.source-panel').selectionTitle;
        draft.contextBanner='「'+draft.sourceTitle+'」 · '+(pin.source==='muse'?'Muse 原生':'OmniKeep')+' · 版本 '+pin.version+
          ' · '+workerLabel(pin.workerId)+' · '+(pin.project||'未指定專案')+' · 僅此助理可讀全文';
      }
      render();
      document.getElementById('main-composer-input').focus();
      return;
    }
    if (['source-list','source-read','source-clear'].includes(act)) return viewSource(el);
    if (act === 'toggle-theme') {
      const order = ['warm', 'glass', 'light', 'dark'];
      const idx = order.indexOf(state.theme);
      state.theme = order[(idx + 1) % order.length];
      try { localStorage.setItem(THEME_KEY, state.theme); } catch {}
      render();
      showToast('已切換為「' + ({ warm: '暖光毛絨', glass: '清透玻璃', light: '晨光紙感', dark: '深邃夜幕' }[state.theme]) + '」');
    } else if (act === 'set-theme') {
      const next = el.dataset.val;
      if (['warm', 'glass', 'light', 'dark'].includes(next)) {
        state.theme = next;
        try { localStorage.setItem(THEME_KEY, state.theme); } catch {}
        render();
        const details = document.getElementById('home-greeting')?.closest('details');
        if (details) details.open = true;
      }
    } else if (act === 'retry-task') {
      const task = state.tasks.find(t => t.taskId === el.dataset.task);
      if (task) {
        const draft = getDraft();
        draft.text = task.prompt || '';
        draft.requestId = '';
        draft.outcomeUnknown = false;
        state.composerOpen = true;
        render();
        document.getElementById('main-composer-input')?.focus();
        showToast('已帶入原委託，確認後送出即重新交辦');
      }
    } else if (act === 'open-composer') {
      state.brainDrawer = null;
      state.composerOpen = true;
      render();
      document.getElementById('main-composer-input')?.focus();
    } else if (act === 'close-composer') {
      closeComposer();
    } else if (act === 'open-brain-drawer') {
      const kind = el.dataset.kind || 'soul';
      state.composerOpen = false;
      state.brainDrawer = { kind, mode:state.summary.desk?.mode, filePath: null, backupId: null, fileContent: null, updatePreview: null, learnTitle: '', learnDetail: '' };
      render();
      const autoPath = kind==='identity' ? 'IDENTITY.md' : kind === 'soul' ? 'SOUL.md' : kind === 'memory' ? 'MEMORY.md' : kind === 'agents' ? 'AGENTS.md' : null;
      if (autoPath && (state.brainData?.analysis || state.summary?.brain?.analysis)) {
        const drawer=state.brainDrawer;
        api('/native/brain?workerId=' + encodeURIComponent(primaryId()) + '&bindingId='+encodeURIComponent(activeBinding(primaryId())?.bindingId)+'&path=' + encodeURIComponent(autoPath)).then(res => {
          if (state.brainDrawer===drawer && !drawer.request && !drawer.updatePreview) {
            state.brainDrawer.filePath = res.file.path;
            drawer.fileHash=res.file.incomplete?null:res.file.sha256;
            state.brainDrawer.fileContent = res.file.content;
            render();
          }
        }).catch(() => {});
      }
    } else if (act === 'close-brain-drawer') {
      state.brainDrawer = null;
      render();
    } else if (act === 'close-brain-scrim') {
      if (e.target === el) { state.brainDrawer = null; render(); }
    } else if (act === 'learning') {
      const choice=el.dataset.choice;
      if (choice==='enable' && !confirm('允許本機從這位助理過去已採用的修訂中找出重複偏好？不會自動修改設定或送出內容。')) return;
      try {
        await api('/desk',{method:'POST',body:{action:'learning',choice,workerId:primaryId(),bindingId:el.dataset.binding,
          id:el.dataset.id,confirm:true}});
        await refreshAll();
      } catch (err) { pushAlert('未變更學習設定',err.message,'warn'); }
    } else if (act === 'brain-send') {
      const up = state.brainDrawer?.updatePreview;
      const binding = activeBinding(primaryId());
      if (!up?.backupId || up.verified || up.sent || up.sending || up.bindingId !== binding?.bindingId || !isLiveBinding(binding)) return;
      if (up.kind==='forget-line' && !confirm('確認交由原助理移除這一行記憶？本機備份仍會保留。')) return;
      if (up.kind==='restore-file' && !confirm('確認交由原助理將 ' + up.targetPath + ' 還原為所選備份？目前版本會先留存備份。')) return;
      up.sending = true;
      render();
      try {
        const receipt = await api('/tasks', {method:'POST', body:{
          ...(up.expectedHash ? {brainChange:{path:up.targetPath,backupId:up.backupId,expectedHash:up.expectedHash}}:{}),
          title:up.title, prompt:up.instruction, requestedTarget:primaryId(), expectedBindingId:up.bindingId,
          priority:'medium', allowSharing:false, includeMemory:false, requireReady:true, requireContact:true,
          live:true, kind:'background', idempotencyKey:up.requestId
        }});
        if (!receipt.task?.taskId) throw new Error('尚未收到工作編號');
        up.sent = true;
        up.message = '已送出。等助理回報後，再同步檢查。';
      } catch (err) { up.message = '交辦未確認，請先查看任務。' + err.message; }
      finally { up.sending = false; render(); }
    } else if (act === 'brain-sync') {
      if (state.brainSyncing) return;
      state.brainSyncing = true;
      render();
      try {
        const res = await api('/native/brain-sync', { method: 'POST', body: { workerId: primaryId(), bindingId: activeBinding(primaryId())?.bindingId } });
        if (res.bindingId && res.bindingId !== activeBinding(primaryId())?.bindingId) return;
        state.brainData = res.summary;
        const up = state.brainDrawer?.updatePreview;
        if (up) {
          const analysis = res.summary?.analysis;
          let matched = up.packId ? analysis?.appliedPacks.includes(up.packId)
            : up.skillSlug ? analysis?.skills.some(s => s.enabled && s.name === up.skillSlug)
            : up.kind === 'skill-dedupe' ? (analysis?.skillDuplicates?.length === 0) : false;
          if (up.afterHash) {
            const path='/native/brain?workerId='+encodeURIComponent(primaryId())+'&bindingId='+encodeURIComponent(up.bindingId)+'&path='+encodeURIComponent(up.targetPath);
            const current=await api(path);
            matched=current.bindingId===up.bindingId && current.file.exists && !current.file.incomplete && current.file.sha256===up.afterHash;
          }
          up.verified = matched;
          if (up.kind === 'memory-merge' && up.backupId) {
            const path = '/native/brain?workerId=' + encodeURIComponent(primaryId()) + '&bindingId='+encodeURIComponent(up.bindingId)+'&path=MEMORY.md';
            const [before, after] = await Promise.all([api(path + '&backupId=' + encodeURIComponent(up.backupId)), api(path)]);
            if (!before.file.exists || !after.file.exists || before.bindingId !== up.bindingId || after.bindingId !== up.bindingId)
              throw new Error('未能讀回相同連線的記憶檔案');
            up.memoryComparison = {before:before.file.content, after:after.file.content};
          }
          up.message = matched ? '已讀回確認' + (up.afterHash?'原檔逐字符合變更。':up.packId ? '強化內容。' : up.kind === 'skill-dedupe' ? '重複技能已整理完畢。' : '技能已啟用。')
            : up.kind === 'memory-merge' ? '請核對記憶整理前後的內容。'
            : up.kind === 'skill-dedupe' ? '目前仍有 ' + (analysis?.skillDuplicates?.length || 0) + ' 組重複技能，請稍後再同步。'
            : '尚未讀到完整更新，請稍後再同步。';
        }
        showToast('已同步 ' + res.okCount + ' 份大腦設定檔' + (res.backupCreated ? '並自動留存新備份' : ''));
        await refreshAll();
      } catch (err) {
        if (state.brainDrawer?.updatePreview) state.brainDrawer.updatePreview.message = '同步未完成，' + err.message;
        else pushAlert('大腦同步未完成', err.message, 'warn');
      } finally {
        state.brainSyncing = false;
        render();
      }
    } else if (act==='practice-draft') {
      const pr=state.brainData?.practices?.find(p=>p.id===el.dataset.practice);
      if (!pr || activeBinding(primaryId())?.bindingId!==el.dataset.binding || state.summary.desk.mode!=='normal')
        return pushAlert('請核對原連線與記憶模式','','warn');
      state.tab='home';
      state.sheet=null;
      state.brainDrawer=null;
      state.composerOpen=true;
      state.composer.verb='dispatch';
      state.composer.target='to:'+primaryId();
      state.composer.deskPreview=null;
      state.derivedDraft={target:state.composer.target,binding:el.dataset.binding,key:'practice:'+pr.id};
      const d=getDraft();
      if (!d.text) Object.assign(d,{text:pr.detail,privateOnly:true,practiceId:pr.id,contextBanner:'套用方法 · '+pr.title});
      else d.practiceId=pr.id;
      render();
      document.getElementById('main-composer-input')?.focus();
    } else if (act === 'brain-backup') {
      try {
        const res = await api('/native/brain-backup', { method: 'POST', body: { workerId: primaryId(), bindingId: activeBinding(primaryId())?.bindingId, reason: '手動快照' } });
        state.brainData = res.summary;
        showToast('已建立第 ' + res.backupCount + ' 份備份快照');
        await refreshAll();
      } catch (err) { pushAlert('建立備份失敗', err.message, 'warn'); }
    } else if (act === 'brain-read-file') {
      const path = el.dataset.path;
      const backupId = el.dataset.backup || '';
      try {
        const drawer=state.brainDrawer;
        const request=drawer.request={};
        const q='/native/brain?workerId='+encodeURIComponent(primaryId())+'&bindingId='+encodeURIComponent(activeBinding(primaryId())?.bindingId)+'&path='+encodeURIComponent(path);
        const latest=await api(q);
        const res=backupId ? await api(q+'&backupId='+encodeURIComponent(backupId)) : latest;
        if (state.brainDrawer===drawer && drawer.request===request) {
          drawer.currentContent=latest.file.exists ? latest.file.content || '（檔案目前為空）' : '（此檔案尚未建立）';
          drawer.fileHash = latest.file.exists && !latest.file.incomplete ? latest.file.sha256 : null;
          state.brainDrawer.filePath = res.file.path;
          state.brainDrawer.backupId = res.file.backupId;
          state.brainDrawer.fileContent = res.file.exists ? (res.file.content || '（檔案目前為空）') : '（此檔案尚未建立）';
          render();
          document.querySelector('.backup-comparison')?.scrollIntoView({block:'start'});
        }
      } catch (err) { pushAlert('無法讀取檔案', err.message, 'warn'); }
    } else if (act === 'brain-prepare-update') {
      const bindingId = activeBinding(primaryId())?.bindingId;
      try {
        const res = await api('/native/brain-learn', {
          method: 'POST',
          body: {
            workerId: primaryId(),
            bindingId: activeBinding(primaryId())?.bindingId,
            action: 'prepare-update',
            kind: el.dataset.kind, line:Number(el.dataset.line)||undefined,
            path: el.dataset.path || null,
            backupId: el.dataset.backup || null,
            expectedHash:state.brainDrawer?.fileHash, value:document.getElementById('identity-name')?.value,
            packId: el.dataset.pack || null,
            practiceId: el.dataset.practice || null
          }
        });
        if (activeBinding(primaryId())?.bindingId !== bindingId) return;
        state.brainData = res.summary;
        state.brainDrawer = {
          mode:state.summary.desk?.mode, kind: state.brainDrawer?.kind || 'soul',
          updatePreview: { ...res.prepared, bindingId, requestId:crypto.randomUUID() },
          filePath: null, fileContent: null
        };
        render();
      } catch (err) { pushAlert('無法產生更新對照', err.message, 'warn'); }
    } else if (act === 'learn-from-suggestion') {
      state.composerOpen = false;
      state.brainDrawer = {
        mode: state.summary.desk?.mode,
        kind: 'learn',
        learnTitle: (el.dataset.title || '').slice(0, 80),
        learnDetail: (el.dataset.detail || '').slice(0, 1800),
        learnSourceTaskId: null,
        learnSourceTitle: '重複修訂自動建議',
        updatePreview: null
      };
      render();
    } else if (act === 'learn-from-artifact') {
      const aid = el.dataset.attempt;
      const del = allDeliveries().find(d => d.attempt.attemptId === aid);
      if (!del) return;
      const lines = del.attempt.summary.split(/\\r?\\n/);
      const picked = [...(state.selectedSegments[aid] || [])].sort((a, b) => a - b).map(i => lines[i]).filter(Boolean);
      const detail = (picked.length ? picked.join('\\n') : del.attempt.summary).slice(0, 1800);
      state.composerOpen = false;
      state.brainDrawer = {
        mode:state.summary.desk?.mode, kind: 'learn',
        learnTitle: del.task.title.slice(0, 80),
        learnDetail: detail,
        learnSourceTaskId: del.task.taskId,
        learnSourceTitle: del.task.title,
        updatePreview: null
      };
      render();
    } else if (act === 'brain-save-practice') {
      const title = (document.getElementById('brain-learn-title')?.value || '').trim();
      const detail = (document.getElementById('brain-learn-detail')?.value || '').trim();
      if (!title || !detail) return pushAlert('請填寫方法名稱與內容', '', 'warn');
      try {
        const res = await api('/native/brain-learn', {
          method: 'POST',
          body: {
            workerId: primaryId(),
            bindingId: activeBinding(primaryId())?.bindingId,
            action: 'add',
            title, detail,
            sourceTaskId: state.brainDrawer?.learnSourceTaskId || null,
            sourceTitle: state.brainDrawer?.learnSourceTitle || null
          }
        });
        state.brainData = res.summary;
        state.brainDrawer = null;
        showToast('已收進「已學會的方法」，可在「大腦與學習」隨時升級成技能');
        await refreshAll();
      } catch (err) { pushAlert('儲存方法失敗', err.message, 'warn'); }
    } else if (act === 'brain-remove-practice') {
      try {
        const res = await api('/native/brain-learn', {
          method: 'POST',
          body: { workerId: primaryId(), bindingId: activeBinding(primaryId())?.bindingId, action: 'remove', practiceId: el.dataset.practice }
        });
        state.brainData = res.summary;
        showToast('已移除這筆方法');
        await refreshAll();
      } catch (err) { pushAlert('移除失敗', err.message, 'warn'); }
    } else if (['save-draft','list-drafts','load-draft','remove-draft'].includes(act)) {
      const target=resolveComposerTarget(), draft=getDraft();
      if (!draftShelf(target,draft) || state.composer.verb!=='dispatch') return;
      const key=JSON.stringify([currentDraftKey(),draft.project.trim()]);
      if (act==='remove-draft' && !confirm('從本人工作區移除這一份草稿？已填入的文字不受影響。')) return;
      try {
        const {drafts}=await api('/drafts',{method:'POST',body:{
          workerId:target.workerId,bindingId:target.bindingId,project:draft.project.trim(),
          ...(act==='save-draft'?{action:act,text:draft.text,privateOnly:draft.privateOnly}:
              act==='remove-draft'?{action:act,id:el.dataset.id,confirm:true}:{action:'list'})
        }});
        if (key!==JSON.stringify([currentDraftKey(),getDraft().project.trim()])) return;
        state.syncedDrafts={key,items:drafts};
        if (act==='load-draft') {
          const picked=drafts.find(d=>d.id===el.dataset.id);
          if (!picked || draft.text || draft.once || draft.reference || draft.requestId || draft.includeDecisions ||
              state.composer.deskPreview) return pushAlert('未覆蓋目前草稿','請核對已保存的版本，清空本頁輸入與附加資料後再填入。','warn');
          draft.text=picked.text;
          draft.privateOnly=draft.privateOnly || picked.privateOnly;
        }
        render();
        const shelf=document.getElementById('draft-shelf');
        if (shelf) {
          document.getElementById('composer-preview-details').open=true;
          shelf.open=true;
        }
        showToast(act==='load-draft'?'已填入，尚未送出':'可取回 ' + drafts.length + ' 份草稿');
      } catch(err) {pushAlert('跨裝置草稿未更新',err.message,'warn');}
    } else if (act==='notice-device') {
      const id=noticeDevice(), previous=state.library.noticeDevice ?? null;
      if (!id) return pushAlert('無法辨識這台裝置','請允許瀏覽器儲存工作區偏好。','warn');
      try {
        await api('/library',{method:'POST',body:{action:'notice-device',previous,device:previous===id?null:id}});
        await refreshAll();
        showToast('已更新提醒裝置');
      } catch(err) { pushAlert('提醒裝置未變更',err.message,'warn'); }
    } else if (act==='notice-filter') {
      const settings=document.querySelector('.notice-settings');
      state.noticeFilter=el.dataset.key;
      render();
      if (settings) document.querySelector('.notice-settings')?.replaceWith(settings);
    } else if (act==='save-notifications') {
      const start=document.getElementById('quiet-from').value;
      const end=document.getElementById('quiet-to').value;
      const limit=document.getElementById('notice-limit').valueAsNumber;
      if (!!start!==!!end || (start && start===end) || !Number.isInteger(limit) || limit<1 || limit>99)
        return pushAlert('請確認時段與上限','起訖時間需成對且不同，件數上限為 1 到 99。','warn');
      const density={};
      for (const group of document.querySelectorAll('.notice-density'))
        density[group.dataset.binding]=group.querySelector('input:checked').value;
      state.preferences.notifications={start,end,limit,density,urgent:document.getElementById('quiet-urgent').checked};
      try { localStorage.setItem('omnimuse-appearance',JSON.stringify(state.preferences)); }
      catch { return pushAlert('通知設定僅此頁有效','瀏覽器未允許儲存。','warn'); }
      render();
      showToast('已儲存通知設定');
    } else if (act==='use-suggestion') {
      const draft=getDraft();
      const suggestion=suggestedAction(draft.text);
      if (!suggestion) return;
      const {kind,value,field}=suggestion;
      if (kind==='find' || kind==='edit') {
        state.composerOpen=false;
        state.searchOpen=true;
        state.searchQuery=value;
        state.searchFilters={type:kind==='edit'?'artifacts':'all',recent7d:false,worker:'all'};
        render();
        document.getElementById('global-search-input').focus();
      } else if (kind==='reminder') {
        if (!state.reminderDraft.label && value.length<=160) state.reminderDraft.label=value;
        else if (state.reminderDraft.label!==value) return pushAlert('未覆蓋提醒草稿','請核對原有內容與 160 字上限。','warn');
        state.composerOpen=false;
        state.reminderDraft.due ||= reminderTime(value);
        state.tab='home'; state.sheet=null; state.mobileDetail=null;
        render();
        const due=document.getElementById('rem-due');
        due.closest('details').open=true;
        due.focus();
      } else if (kind==='routine') {
        const rt=state.routineDraft;
        if (rt.sourceVersion || rt.prompt && rt.prompt!==value) return pushAlert('已保留原排程草稿','請先到任務頁核對。','warn');
        const target=resolveComposerTarget();
        if (target.mode!=='direct' || target.isLent || !isReadyBinding(target.binding))
          return pushAlert('請先指定一位已接入的自有助理','','warn');
        Object.assign(rt,{prompt:value,cycle:/每週|每星期/.test(value)?'weekly':/平日/.test(value)?'weekdays':'daily',
          target:target.workerId,targetBinding:target.bindingId});
        state.composerOpen=false;
        state.sheet='new-routine';
        render();
      } else if (kind==='rule') {
        if (state.deskForm.ruleValue && state.deskForm.ruleValue!==value)
          return pushAlert('已保留原有偏好草稿','請先到設定核對。','warn');
        const target=resolveComposerTarget();
        if (target.mode!=='direct' || target.isLent || !isReadyBinding(target.binding))
          return pushAlert('請先指定一位已接入的自有助理','','warn');
        Object.assign(state.deskForm,{ruleWorker:target.workerId,ruleBinding:target.bindingId,ruleValue:value,
          ruleField:field,ruleProject:draft.project,ruleScope:draft.project || /專案/.test(value)?'project':'assistant'});
        state.composerOpen=false;
        state.sheet='desk';
        render();
        document.getElementById('desk-rule-val').focus();
      }
    } else if (act==='personal-save' || act==='checkin-dismiss') {
      const bid=activeBinding(primaryId())?.bindingId;
      if (!bid || state.summary.desk.mode==='fresh') return pushAlert('需有效主助理且非全新模式','','warn');
      const pref=personalSettings();
      if (act==='personal-save') {
        pref.name=document.getElementById('personal-name').value.trim();
        pref.at=document.getElementById('personal-at').value;
        pref.weekdays=document.getElementById('personal-weekdays').checked;
        pref.zone=document.getElementById('personal-zone').value.trim();
        try {new Intl.DateTimeFormat('zh-TW',{timeZone:pref.zone});}
        catch {return pushAlert('時區無效','例如 Asia/Taipei','warn');}
      } else pref.dismissed=el.dataset.day;
      try {localStorage.setItem('omnimuse-local-'+bid,JSON.stringify(pref));}
      catch {return pushAlert('裝置未允許保存設定','','warn');}
      render();
      if (act==='personal-save') showToast('已儲存本機設定');
    } else if (act === 'appearance') {
      const field = el.dataset.field;
      if (!['accent','surface','art','greeting','digest','columns'].includes(field)) return;
      state.preferences[field] = field==='greeting' ? document.getElementById('home-greeting').value.trim() :
        field==='digest' ? !state.preferences.digest : el.dataset.val;
      try {localStorage.setItem('omnimuse-appearance',JSON.stringify(state.preferences));}
      catch {return pushAlert('瀏覽器未允許保存外觀','僅此頁有效。','warn');}
      render();
      const details = document.getElementById('home-greeting')?.closest('details');
      if (details) details.open = true;
    } else if (act === 'remind' || act === 'finish-reminder') {
      try {
        const body=act==='remind' ? {action:act,label:state.reminderDraft.label,due:Date.parse(state.reminderDraft.due)} :
          {action:act,id:el.dataset.id};
        await api('/library',{method:'POST',body});
        if (act==='remind') state.reminderDraft={label:'',due:''};
        await refreshAll();
      } catch (err) {pushAlert('未更新提醒',err.message,'warn');}
    } else if (act === 'refresh') {
      await refreshAll();
      showToast('已更新工作區狀態');
    } else if (act === 'dismiss-alert') {
      const id = el.getAttribute('data-id');
      state.alerts = state.alerts.filter(a => a.id !== id);
      render();
    } else if (act==='find-in-list') {
      state.searchOpen=true;
      state.searchQuery='';
      state.searchFilters={type:el.dataset.kind,recent7d:false,worker:'all'};
      render();
      window.scrollTo(0,0);
      document.getElementById('global-search-input').focus();
    } else if (act==='jump-work' || act==='jump-section') {
      const section=el.dataset.section;
      if (section==='unread' || section==='current') {
        state.tab=section==='unread'?'artifacts':'tasks';
        if (section==='unread') { state.artifactFilter='unread'; state.selectedAttemptId=null; }
        else state.taskFilter='active';
        state.mobileDetail=null;
        render();
        window.scrollTo(0,0);
      } else {
        const anchor=section==='decision'?document.querySelector('.decision-spotlight'):document.getElementById(section+'-section');
        anchor?.scrollIntoView({block:'start'});
      }
    } else if (act === 'go-tab') {
      state.focusReading=false;
      state.detailReturn=null;
      state.tab = el.getAttribute('data-tab');
      if (el.dataset.section==='all-tasks') state.taskFilter='all';
      state.searchOpen = false;
      state.sheet = null;
      state.composerOpen = false;
      state.brainDrawer = null;
      state.mobileDetail = null;
      document.querySelectorAll('[data-act="go-tab"]').forEach(b => b.classList.toggle('active', b.getAttribute('data-tab') === state.tab));
      requestAnimationFrame(() => { render(); window.scrollTo(0, 0); });
      if (el.dataset.section==='schedule') document.getElementById('schedule-section')?.scrollIntoView();
      if (el.dataset.section === 'roster') {
        const roster = document.querySelector('.team-roster');
        if (roster) {
          roster.open = true;
          roster.querySelector('summary').focus({preventScroll:true});
          roster.scrollIntoView({block:'start'});
        }
      } else if (el.dataset.assistant) {
        const card = [...document.querySelectorAll('.asst-card')].find(c => c.dataset.assistant === el.dataset.assistant);
        card?.focus({preventScroll:true});
        card?.scrollIntoView({block:'start'});
      }
    } else if (act === 'open-sheet') {
      const next = el.getAttribute('data-sheet');
      if (next==='notif') state.noticeFilter='all';
      if (next==='add-muse' || next==='notif') state.addReturnY=window.scrollY;
      if (next==='new-room') selectRoomDraft();
      state.sheet = state.sheet === next ? null : next;
      if (next==='friends' && state.sheet) await refreshAll(true);
      state.composerOpen = false;
      state.brainDrawer = null;
      state.roomDraft.confirmShare = false;
      render();
      window.scrollTo(0, 0);
    } else if (act === 'close-sheet') {
      const returnY=['add-muse','notif'].includes(state.sheet)?state.addReturnY:0;
      state.sheet = null;
      render();
      window.scrollTo(0,returnY||0);
    } else if (act === 'close-detail') {
      const origin=state.detailReturn;
      state.detailReturn=null;
      state.mobileDetail=null;
      if (origin) {
        state.tab=origin.tab;
        state.artifactFilter=origin.filter;
        state.searchOpen=origin.search;
      }
      render();
      window.scrollTo(0,origin?.y||0);
    } else if (act === 'toggle-search') {
      state.searchOpen = !state.searchOpen;
      if (state.searchOpen) { state.composerOpen = false; state.brainDrawer = null; }
      render();
      if (state.searchOpen) {
        const inp = document.getElementById('global-search-input');
        if (inp) inp.focus();
      }
    } else if (act === 'close-search') {
      state.searchOpen = false;
      render();
    } else if (act === 'search-open') {
      state.searchOpen = false;
      state.tab = 'muse';
      state.sheet = el.dataset.kind === 'workers' ? null : 'desk';
      render();
      Array.from(document.querySelectorAll('[data-id],[data-worker]')).find(node =>
        (node.dataset.id || node.dataset.worker) === el.dataset.id)?.closest('.flat-row,.artifact-workspace')?.scrollIntoView();
    } else if (act === 'search-condition') {
      const {field,val} = el.dataset;
      if (field === 'tag') state.searchQuery = state.searchQuery.replace(/上星期|上禮拜/g,'上週').replace(val,'').trim();
      else if (['type','project','worker'].includes(field)) {
        state.searchFilters[field] = state.searchFilters[field] === val ? (field==='project'?'':'all') : val;
      }
      render();
    } else if (act === 'search-filter-type') {
      state.searchFilters.type = el.getAttribute('data-val');
      render();
    } else if (act === 'search-filter-7d') {
      state.searchFilters.recent7d = !state.searchFilters.recent7d;
      render();
    } else if (act === 'onboard-choice') {
      state.onboardChoice = el.getAttribute('data-val');
      render();
    } else if (act === 'resume-connection') {
      state.choosingConnection = false;
      state.onboardStep = 2;
      render();
    } else if (act === 'onboard-back') {
      state.onboardStep = 1;
      state.choosingConnection = true;
      render();
    } else if (act === 'dismiss-onboarding' || act === 'finish-onboarding') {
      state.onboardingDismissed = true;
      state.activePair = null;
      state.tab = 'home';
      render();
    } else if (act === 'finish-onboarding-sample') {
      state.onboardingDismissed = true;
      state.activePair = null;
      state.tab = 'home';
      state.composerOpen = true;
      const draft = getDraft();
      const existing = draft.text.trim();
      if (!existing) draft.text = '幫我比較兩份方案報價，保留原幣並標出缺漏條款，明天再看。';
      state.composer.lastNote = existing ? '已保留原有草稿，尚未送出。' : '已帶入範例草稿（尚未送出），確認後按送出交辦。';
      render();
      document.getElementById('main-composer-input')?.focus();
    } else if (act === 'start-primary-pair') {
      state.choosingConnection = false;
      await startPairingFor(primaryId(), activeBinding(primaryId())?.bindingId);
    } else if (act === 'pair-worker') {
      await startPairingFor(el.getAttribute('data-worker'));
    } else if (act === 'renew-pair-instr') {
      const pair = state.activePair || activeBinding(primaryId());
      if (pair) await startPairingFor(pair.workerId, pair.bindingId);
    } else if (act === 'copy-pair-instr' && state.activePair?.setupInstruction) {
      if (await copyText(state.activePair.setupInstruction)) showToast('已複製一次性連接指令');
      else showToast('請手動全選文字框複製');
    } else if (act === 'copy-text') {
      if (await copyText(el.getAttribute('data-val') || '')) showToast('已複製到剪貼簿');
      else showToast('瀏覽器限制剪貼簿，請手動選取複製');
    } else if (act === 'set-verb') {
      state.composer.verb = el.getAttribute('data-val');
      state.composer.deskPreview = null;
      state.composer.lastNote = state.composer.verb === 'search' ? '搜尋模式零外發、不耗額度。'
        : state.composer.verb === 'ask' ? '在原對話詢問，不建立背景任務。'
        : '交辦模式會建立可追蹤任務；切換對象保留各自草稿。';
      render();
    } else if (act==='reconfirm-target') {
      const target=resolveComposerTarget();
      if (target.mode!=='direct' || target.bindingId!==el.dataset.binding || !isLiveBinding(target.binding))
        return pushAlert('原連線已變更','請重新確認助理。','warn');
      getDraft().needsConfirmation=false;
      state.composer.lastNote='已確認原助理，尚未送出。';
      render();
    } else if (act === 'set-target') {
      state.composer.target = el.getAttribute('data-val');
      state.composer.deskPreview = null;
      state.composer.lastNote = '已切換對象，各自草稿已獨立保留且未送出。';
      render();
    } else if (act === 'insert-phrase') {
      const d = getDraft();
      const phrase = el.getAttribute('data-val') || '';
      d.text = (d.text ? d.text.trimEnd() + ' ' : '') + phrase;
      state.composer.lastNote = '已填入草稿，尚未送出。';
      render();
    } else if (act === 'clear-context-banner') {
      state.derivedDraft = null;
      state.composer.deskPreview = null;
      render();
    } else if (act === 'preview-desk') {
      const info = resolveComposerTarget();
      const d = getDraft();
      const previewKey = previewKeyFor(d);
      if (info.mode !== 'direct' || info.isLent || d.sourceVersion) return pushAlert('請先指定單一自有助理', '引用舊版或共同工作不能附加私人資料。', 'warn');
      if (!info.bindingId) return pushAlert('尚未配對連線', '請先確認該助理已完成連線再預覽工作偏好。', 'warn');
      try {
        const res = await api('/desk', {
          method: 'POST',
          body: {
            action: 'preview',
            workerId: info.workerId,
            bindingId: info.bindingId,
            project: d.project.trim(),
            includeDecisions: !!d.includeDecisions, field: d.onceField, once: d.once.trim() || null
          }
        });
        if (previewKeyFor(getDraft()) !== previewKey) return;
        d.privateOnly = true;
        state.composer.deskPreview = res;
        state.composer.deskPreviewKey = previewKeyFor(d);
        render();
        const det = document.getElementById('composer-preview-details');
        if (det) det.open = true;
      } catch (err) {
        pushAlert('無法預覽工作偏好', err.message, 'danger');
      }
    } else if (act === 'clear-desk-preview') {
      state.composer.deskPreview = null;
      render();
    } else if (act === 'execute-composer') {
      await executeComposer();
    } else if (act === 'pause-all') {
      try {
        await api('/pause', { method: 'POST', body: { reason: '已手動暫停新派工' } });
        await refreshAll();
        showToast('已暫停新派工，執行中的工作請另行停止');
      } catch (err) { pushAlert('暫停失敗', err.message, 'danger'); }
    } else if (act === 'resume-all') {
      try { await api('/resume', { method: 'POST', body: {} }); showToast('已恢復全域派工'); await refreshAll(); }
      catch (err) { pushAlert('恢復失敗', err.message, 'danger'); }
    } else if (act === 'supply-reference') {
      const box=el.closest('.team-reference');
      const input=box.querySelector('textarea');
      const error=box.querySelector('[role=alert]');
      const reference=input.value.trim();
      if (reference.length<4 || reference.length>500 || /[\\r\\n]/.test(reference)) {
        error.textContent='請貼上 4 至 500 字的一行原文。';
        input.focus();
        return;
      }
      el.disabled=true;
      input.readOnly=true;
      try {
        await api('/tasks/'+encodeURIComponent(el.dataset.task)+'/reference',{
          method:'POST',body:{attemptId:el.dataset.attempt,reference}
        });
        input.value='';
        await refreshAll();
        showToast('已補充核對原件');
      } catch (err) {
        error.textContent=err.message;
      } finally {
        el.disabled=false;
        input.readOnly=false;
      }
    } else if (act === 'focus-question') {
      state.tab='home';
      state.mobileDetail=null;
      state.focusQuestion = el.getAttribute('data-task');
      render();
      document.querySelector('.decision-spotlight')?.scrollIntoView({ block: 'start' });
    } else if (act === 'pick-q-opt') {
      const tid = el.getAttribute('data-task');
      const val = el.getAttribute('data-val');
      state.replyDrafts[tid] = { ...(state.replyDrafts[tid] || {}), option: val, text: val };
      render();
    } else if (act === 'answer-q') {
      const tid = el.getAttribute('data-task');
      const reqId = el.getAttribute('data-req');
      const qKey = el.getAttribute('data-qkey');
      const rd = state.replyDrafts[qKey] || { text: '' };
      if (!rd.text.trim()) return pushAlert('請先輸入或點選決定內容', '', 'warn');
      try {
        await api('/tasks/' + encodeURIComponent(tid) + '/answer', { method: 'POST', body: { requestId: reqId, answer: rd.text.trim() } });
        delete state.replyDrafts[qKey];
        showToast('已送出決定並接續原任務');
        await refreshAll();
      } catch (err) {
        state.replyDrafts[qKey] = { ...rd, conflict: err.message };
        await refreshAll();
      }
    } else if (act === 'dismiss-draft') {
      delete state.replyDrafts[el.dataset.key];
      render();
    } else if (act === 'defer-q') {
      const qKey = el.getAttribute('data-qkey');
      const later = el.getAttribute('data-later') === '1';
      const when = el.dataset.when;
      const date = new Date();
      if (when === 'tonight') date.setHours(20,0,0,0);
      else if (when === 'tomorrow' || when === 'delivery') {
        date.setDate(date.getDate() + 1);
        date.setHours(9,0,0,0);
      } else if (when === 'custom') date.setTime(Date.parse(document.getElementById('defer-time').value));
      else date.setTime(Date.now() + 3600000);
      if (!(date.getTime() > Date.now())) return pushAlert('請選擇未來的時間', '已保留待決問題。', 'warn');
      try {
        await api('/library', { method: 'POST', body: { action: 'defer', question: qKey, later,
          until: date.getTime(), condition: when === 'delivery' ? 'delivery' : undefined } });
        showToast(later ? '已延後提醒，原限制不變' : '已移回待決焦點');
        await refreshAll();
      } catch (err) { pushAlert('操作失敗', err.message, 'danger'); }
    } else if (act === 'send-supplement' || act === 'withdraw-supplement') {
      const {task,attempt,binding,previous,id} = el.dataset;
      const draft = state.supplements[attempt];
      if (!id && !draft?.text.trim()) return pushAlert('請填寫補充要求','','warn');
      try {
        el.disabled=true;
        await api('/tasks/'+encodeURIComponent(task)+'/supplement',{method:'POST',body:{
          attemptId:attempt,bindingId:binding,previous:previous || null,...(id ? {id,withdraw:true}:draft)
        }});
        if (state.supplements[attempt] === draft) delete state.supplements[attempt];
        await refreshAll();
        showToast(id ? '已撤回，已讀取的副本無法追回' : '已記錄，等待原助理回覆');
      } catch (err) { pushAlert('請核對補充紀錄',err.message,'warn'); }
    } else if (act === 'open-task' || act === 'select-task') {
      rememberList();
      state.selectedTaskId = el.getAttribute('data-task');
      state.tab = 'tasks';
      state.sheet = null;
      state.composerOpen = false;
      state.searchOpen = false;
      state.mobileDetail = 'task';
      render();
      if (isPhone()) window.scrollTo(0,0);
    } else if (act === 'select-room') {
      rememberList();
      state.selectedRoomId = el.getAttribute('data-room');
      state.tab = 'tasks';
      state.sheet = null;
      state.mobileDetail = 'room';
      render();
      if (isPhone()) window.scrollTo(0,0);
    } else if (act === 'task-filter') {
      state.taskFilter = el.getAttribute('data-val');
      state.selectedTaskId=null;
      render();
    } else if (act === 'artifact-filter' || act === 'diff-mode') {
      if (act === 'artifact-filter') {
        state.artifactFilter = el.dataset.val;
        state.selectedAttemptId = null;
      } else state.compareMode = el.dataset.val;
      render();
    } else if (act === 'reading-focus') {
      state.focusReading = !state.focusReading;
      if (state.focusReading) state.readReturnY=window.scrollY;
      render();
      window.scrollTo(0,state.focusReading?0:state.readReturnY||0);
    } else if (act === 'find-next' || act === 'resume-position') {
      const paragraphs = Array.from(document.querySelectorAll('.paragraph'));
      const term = normSearch(document.getElementById('find-paragraph').value);
      const hits = paragraphs.filter(p=>normSearch(p.querySelector('.reading')?.textContent).includes(term));
      const previous = document.querySelector('.paragraph.located');
      previous?.classList.remove('located');
      const next = act === 'resume-position' ? document.querySelector('.paragraph.saved-position') || paragraphs[0] :
        hits[(hits.indexOf(previous)+1) % hits.length];
      if (!next) return showToast('這一版沒有符合的段落');
      next.classList.add('located');
      next.scrollIntoView({block:'center'});
    } else if (act === 'download-text') {
      const d = allDeliveries().find(d => d.attempt.attemptId === el.dataset.attempt);
      if (!d) return pushAlert('找不到這一版','請重新整理後核對。','warn');
      const link = document.createElement('a');
      link.download = 'OmniMuse-v' + d.versionNum + '.txt';
      link.href = URL.createObjectURL(new Blob([d.attempt.summary],{type:'text/plain;charset=utf-8'}));
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    } else if (act==='original-usage') {
      const output=el.closest('details').querySelector('[role=status]');
      try {
        const stats=await api('/originals',{method:'POST',body:{action:'usage'}});
        output.textContent=(stats.external?'指定目錄':'本機目錄')+' · '+stats.count+' 份不重複原件 · '+
          stats.bytes.toLocaleString()+' / '+stats.limitBytes.toLocaleString()+' 位元組。超過 '+stats.reviewDays+
          ' 天需檢查的原件 '+stats.review+' 份。另有封存 '+stats.archivedBytes.toLocaleString()+' 位元組，仍佔磁碟空間。';
        for (const f of stats.files) {
          const line=document.createElement('div');
          line.textContent=f.title+' · '+f.name+' · '+(f.missing?'原件失效':f.archived?'已封存':f.due?'已到檢查日':'使用中');
          if (f.shared) line.append(' · 多版本共用，保留原件');
          else if (!f.missing) {
            const action=document.createElement('button');
            action.type='button';
            action.className='btn-ghost';
            action.textContent=f.archived?'取回原件':'封存原件';
            action.addEventListener('click',async()=>{
              if (!confirm(action.textContent+'「'+f.name+'」？封存會暫停原檔下載，可取回，預覽與加密備份不受影響。')) return;
              action.disabled=true;
              try {
                await api('/originals',{method:'POST',body:{action:f.archived?'restore':'archive',version:f.version,id:f.id,confirm:true}});
                el.click();
              } catch (err) {action.disabled=false;line.append(' · '+err.message);}
            });
            line.append(action);
          }
          output.append(line);
        }
      } catch {output.textContent='原件目錄無法讀取，請核對儲存位置。';}
    } else if (act==='download-original') {
      try {
        const saved=el.dataset.archive!==undefined?state.summary.desk.archive[el.dataset.archive]?.attachments?.[el.dataset.index]:null;
        const data=saved?await api('/originals',{method:'POST',body:{action:'restored',
          archive:Number(el.dataset.archive),index:Number(el.dataset.index),sha256:saved.sha256}}):
          await api('/originals',{method:'POST',body:{action:'read',id:el.dataset.id,version:el.dataset.version}});
        const link=document.createElement('a');
        link.href=URL.createObjectURL(new Blob([Uint8Array.from(atob(data.content),c=>c.charCodeAt(0))],{type:'application/octet-stream'}));
        link.download='OmniMuse-original.'+data.ext;
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),1000);
      } catch(err) {pushAlert('無法下載原件',err.message,'warn');}
    } else if (act === 'download-attachment') {
      const d = allDeliveries().find(d => d.attempt.attemptId === el.dataset.attempt);
      const att = el.dataset.archive!==undefined ? state.summary.desk.archive[el.dataset.archive]?.attachments?.[el.dataset.index]
        : d?.attempt?.attachments?.find(a => a.id === el.dataset.att);
      if (!att) return pushAlert('找不到這份附件','請重新整理後核對。','warn');
      const link = document.createElement('a');
      const ext=att.dataUrl?.match(/^data:image\\/(png|jpeg|webp);/)?.[1] || 'txt';
      link.download = (att.name || 'attachment') + '.' + ext;
      if (att.dataUrl) {
        link.href = att.dataUrl;
        link.click();
      } else if (att.previewText) {
        link.href = URL.createObjectURL(new Blob([att.previewText], { type: 'text/plain;charset=utf-8' }));
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
    } else if (act === 'toggle-source-access') {
      const enable = el.dataset.next === '1';
      try {
        await api('/source-access', { method: 'POST', body: { source: el.dataset.source, enabled: enable } });
        showToast(enable ? '已授權唯讀查詢 OmniKeep 收藏（不改變收藏進度）' : '已立即撤銷 OmniKeep 唯讀授權');
        await refreshAll();
      } catch (e) {
        pushAlert('無法變更來源授權', e.message, 'warn');
      }
    } else if (act==='close-version') {
      state.openedResults=state.openedResults.filter(id=>id!==el.dataset.version);
      const items=allDeliveries();
      if (items.find(d=>d.attempt.attemptId===state.selectedAttemptId)?.meta?.id===el.dataset.version) {
        const next=items.find(d=>d.meta?.id===state.openedResults.at(-1));
        state.selectedAttemptId=next?.attempt.attemptId || 'closed';
        state.artifactSubView='read';
      }
      render();
    } else if (act === 'open-artifact' || act === 'select-artifact') {
      rememberList();
      if (act === 'open-artifact') state.artifactFilter = 'all';
      state.focusReading = false;
      const aid = el.getAttribute('data-attempt');
      state.selectedAttemptId = aid;
      state.artifactSubView = 'read';
      state.tab = 'artifacts';
      state.sheet = null;
      state.composerOpen = false;
      state.searchOpen = false;
      state.mobileDetail = 'artifact';
      const del = allDeliveries().find(d => d.attempt.attemptId === aid);
      if (del?.meta?.id) {
        if (!isPhone() && !state.openedResults.includes(del.meta.id)) state.openedResults.push(del.meta.id);
        api('/library', { method: 'POST', body: { action: 'read', version: del.meta.id, position: del.meta.position || 0 } }).then(res => {
          if (state.selectedAttemptId === aid) state.library = res.library;
        }).catch(err => pushAlert('未同步閱讀位置',err.message,'warn'));
      }
      render();
      if (isPhone()) window.scrollTo(0,0);
    } else if (act === 'artifact-sub') {
      state.artifactSubView = el.getAttribute('data-val');
      render();
    } else if (act === 'mark-read-pos') {
      try {
        await api('/library', { method: 'POST', body: { action: 'read', version: el.getAttribute('data-ver'), position: Number(el.getAttribute('data-pos')) } });
        showToast('已記住閱讀位置（跨裝置同步）');
        await refreshAll();
      } catch (err) { pushAlert('記錄位置失敗', err.message, 'danger'); }
    } else if (act === 'pin-artifact') {
      try {
        await api('/library', { method: 'POST', body: { action: 'pin', version: el.getAttribute('data-ver'), pinned: el.getAttribute('data-next') === '1' } });
        await refreshAll();
      } catch (err) { pushAlert('釘選失敗', err.message, 'danger'); }
    } else if (act === 'later-artifact' || act === 'complete-artifact') {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate()+1);
      tomorrow.setHours(9,0,0,0);
      const undo = el.dataset.undo === '1';
      const change = act === 'later-artifact' ? {action:'later',until:undo ? null : tomorrow.getTime()}
        : {action:'complete',completed:!undo};
      try {
        await api('/library', {method:'POST', body:{...change, version:el.dataset.ver}});
        await refreshAll();
        showToast(undo ? '已復原' : '已更新接著做，可在成果室復原');
      } catch (err) { pushAlert('未更新閱讀進度',err.message,'warn'); }
    } else if (act === 'hide-artifact') {
      try {
        await api('/library', { method: 'POST', body: { action: 'hide', version: el.getAttribute('data-ver'), hidden: true } });
        showToast('已從首頁隱藏，可隨時復原');
        await refreshAll();
      } catch (err) { pushAlert('隱藏失敗', err.message, 'danger'); }
    } else if (act === 'restore-hidden') {
      const hidden = allDeliveries().filter(d => d.meta?.hidden && d.meta?.id);
      const results=await Promise.allSettled(hidden.map(d=>api('/library',
        {method:'POST',body:{action:'hide',version:d.meta.id,hidden:false}})));
      const failures=results.filter(r=>r.status==='rejected');
      if (failures.length) pushAlert('有 ' + failures.length + ' 份未復原',failures[0].reason.message,'warn');
      else showToast('已復原首頁顯示');
      await refreshAll();
    } else if (act === 'adopt-lines') {
      const aid = el.getAttribute('data-attempt');
      const del = allDeliveries().find(d => d.attempt.attemptId === aid);
      const set = state.selectedSegments[aid] || new Set();
      if (!del?.meta?.id || !set.size) return pushAlert('請先勾選至少一個段落', '', 'warn');
      if (el.dataset.version!==del.meta.id || el.dataset.current!==del.task.currentAttemptId ||
          (el.dataset.approval || null)!==del.meta.adoptionKey)
        return pushAlert('交件或採用紀錄已變更','請重新核對目前版本，勾選暫時保留。','warn');
      if (del.meta.adoptionKey) {
        const old=allDeliveries().find(d=>d.task.taskId===del.task.taskId && d.meta?.adopted);
        const refs=(state.summary.desk?.references || []).filter(r=>r.taskId===del.task.taskId);
        if (!confirm('將原本' + (old?' v'+old.versionNum:'') + ' 的採用決定改為 v' + del.versionNum +
          ' 第 ' + [...set].sort((a,b)=>a-b).map(i=>i+1).join('、') + ' 段？保留原紀錄，不會自動合併未選段落。' +
          (refs.length ? '有 ' + refs.length + ' 份正式參考需要重新核對。':''))) return;
      }
      try {
        await api('/library', {
          method: 'POST',
          body: {
            action: 'adopt',
            version: del.meta.id,
            lines: [...set].sort((a, b) => a - b),
            adoptionKey: del.meta.adoptionKey,
            currentAttemptId: del.task.currentAttemptId
          }
        });
        showToast('已採用選定段落');
        await refreshAll();
      } catch (err) { pushAlert('採用失敗', err.message, 'danger'); }
    } else if (act==='use-selection') {
      const aid=state.selectedAttemptId;
      const selected=state.selectedQuote;
      if (!selected || !selected.node.isConnected || selected.version!==el.dataset.version ||
          selected.version!==state.library?.versions?.[aid]?.id)
        return pushAlert('請先反白這一版中的文字','請選擇一段內的唯一文字。','warn');
      const d=allDeliveries().find(d=>d.attempt.attemptId===aid);
      if (!revisionLocation('text',selected.text,d.attempt.summary))
        return pushAlert('反白文字重複或太長','請選擇不重複的 400 字內片段，或勾選段落。','warn');
      state.revisionTargets[aid]={kind:'text',input:selected.text,version:selected.version};
      state.selectedQuote=null;
      render();
      document.getElementById('revision-location')?.scrollIntoView({block:'center'});
    } else if (act==='location-kind' || act==='location-file') {
      const d=allDeliveries().find(d=>d.attempt.attemptId===state.selectedAttemptId);
      if (!d?.meta) return;
      const loc=state.revisionTargets[state.selectedAttemptId] ??= {kind:'text',input:'',version:d.meta.id};
      if (act==='location-kind') { loc.kind=el.dataset.val; loc.input=''; }
      else {loc.file=el.dataset.val;loc.input='';}
      loc.version=d.meta.id;
      render();
      const input=document.getElementById('revision-location');
      input.closest('details').open=true;
      input.focus();
    } else if (act === 'submit-revise') {
      const aid = el.getAttribute('data-attempt');
      const del = allDeliveries().find(d => d.attempt.attemptId === aid);
      const fb = (state.revisionDrafts[aid] || '').trim();
      if (!del || !fb) return pushAlert('請輸入修訂要求', '', 'warn');
      if (!del.meta || del.meta.id !== el.dataset.version || !del.isCurrent)
        return pushAlert('版本已變更','請開啟最新版重新定位，原稿保留在此。','warn');
      const segments = [...(state.selectedSegments[aid] || [])].sort((a,b)=>a-b);
      const loc=state.revisionTargets[aid];
      const file=del.attempt.attachments?.find(a=>a.id===loc?.file);
      const position=loc && revisionLocation(loc.kind,loc.input,file ? file.previewText||'' : del.attempt.summary);
      if (loc && (position===null || loc.version!==del.meta.id || (loc.file && !file)))
        return pushAlert('請重新核對修訂位置','請確認版本、附件、文字是否唯一及範圍格式。','warn');
      const anchor=position || file ? '指定 v'+del.versionNum+' '+(file?'附件「'+file.name+'」('+file.id+') ':'正文 ')+(position||'整份')+'，其餘保留。\\n':'';
      const feedback = anchor + (segments.length ? '僅修改 v' + del.versionNum + ' 第 ' + segments.map(i=>i+1).join('、') + ' 段，其餘內容及限制保留。\\n' : '') + fb;
      if (feedback.length > 4000) return pushAlert('修訂要求過長','請縮短至 4000 字以內。','warn');
      try {
        await api('/tasks/' + encodeURIComponent(del.task.taskId) + '/revise', {
          method: 'POST',
          body: {
            feedback, t3Allowed:false,
            baseAttemptId: del.attempt.attemptId,
            version: del.meta?.id,
            target: del.attempt.worker,
            expectedBindingId: del.attempt.bindingId
          }
        });
        delete state.revisionTargets[aid];
        state.revisionDrafts[aid] = '';
        showToast('已送出修訂要求（沿用原主任務）');
        await refreshAll();
      } catch (err) { pushAlert('修訂遭拒（草稿已保留）', err.message, 'danger'); }
    } else if (act === 'draft-source-revision') {
      const tid = el.dataset.task;
      const aid = el.dataset.attempt;
      const node = state.library?.links?.[tid];
      const impact = state.library?.impact?.[tid];
      const source = node?.source;
      const parentTask = ownRootTasks().find(t => t.taskId === source?.taskId);
      const changed = sourceImpactChanges(parentTask, source, impact);
      if (!node || !changed.length || !aid) return;
      state.selectedAttemptId = aid;
      state.tab = 'artifacts';
      state.artifactFilter = 'all';
      state.sheet = null;
      state.artifactSubView = 'read';
      state.searchOpen = false;
      state.mobileDetail = 'artifact';
      if (impact?.derivedLines?.length) {
        state.selectedSegments[aid] ??= new Set();
        for (const lineIdx of impact.derivedLines) state.selectedSegments[aid].add(lineIdx);
      }
      const existingDraft = (state.revisionDrafts[aid] || '').trim();
      if (existingDraft) {
        render();
        pushAlert('已保留既有修訂草稿', '未覆蓋你尚未送出的修訂內容；受影響段落已標記，請自行核對後再送出。', 'warn');
        return;
      }
      const summaryLines = changed.slice(0, 6).map(c =>
        '原件第 ' + c.line + ' 段：' + (c.before || '（無）') + ' → ' + (c.after || '（移除）')
      ).join('；');
      state.revisionDrafts[aid] = '依原件「' + (parentTask?.title || '原件') + '」第 ' + source.latestNumber +
        ' 版更新核對，請檢查並同步更新受影響內容，其餘限制保留：' + summaryLines;
      render();
      showToast('已帶入修訂草稿（尚未送出）');
      document.querySelector('.rev-input')?.focus();
    } else if (act === 'artifact-modify') {
      state.selectedAttemptId = el.getAttribute('data-attempt');
      state.tab = 'artifacts';
      state.artifactFilter = 'all';
      state.sheet = null;
      state.artifactSubView = 'read';
      state.searchOpen = false;
      state.mobileDetail = 'artifact';
      render();
    } else if (['template-export','template-import','template-use'].includes(act)) {
      const panel=el.closest('.template-panel');
      const code=panel.querySelector('.template-code');
      const inputs=[...panel.querySelectorAll('[data-template]')];
      const spec={schema:'omnimuse-template/1',...Object.fromEntries(inputs.filter(i=>i.checked).map(i=>[i.dataset.template,i.value]))};
      if (act==='template-export') {
        code.value=JSON.stringify(spec);
        code.select();
      } else if (act==='template-import') {
        let parsed;
        try {parsed=JSON.parse(code.value);} catch {}
        if (!parsed || !workTemplate(parsed)) return pushAlert('分享碼格式或選項不符','未套用。','warn');
        for (const input of inputs) input.checked=input.value===parsed[input.dataset.template];
      } else {
        const d=getDraft();
        if (d.text || d.sourcePin) return pushAlert('已保留原草稿','請先處理現有內容。','warn');
        d.text=workTemplate(spec);
        state.composer.deskPreview=null;
        render();
      }
    } else if (['artifact-branch','artifact-copy','artifact-new','artifact-routine'].includes(act)) {
      const aid = el.getAttribute('data-attempt');
      const del = allDeliveries().find(d => d.attempt.attemptId === aid);
      if (!del?.meta || !del.attempt.bindingId || activeBinding(del.attempt.worker)?.bindingId !== del.attempt.bindingId ||
          !ownWorkers().some(w=>w.id === del.attempt.worker)) return pushAlert('原連線已變更','請先核對助理，未帶入舊內容。','warn');
      if (['artifact-branch','artifact-routine'].includes(act) && (del.attempt.grantId || del.task.team || del.attempt.uncertainExternalAction ||
          del.attempt.progressShareable === false)) return pushAlert('此版本不可直接引用','可改為另開空白工作。','warn');
      if (act==='artifact-routine') {
        const rt=state.routineDraft;
        if ((rt.prompt || rt.name || rt.sourceVersion) && rt.sourceVersion!==del.meta.id)
          return pushAlert('已保留排程草稿','請先處理現有排程草稿。','warn');
        Object.assign(rt,{sourceVersion:del.meta.id,sourceLabel:del.task.title+' v'+del.versionNum,
          target:del.attempt.worker,targetBinding:del.attempt.bindingId});
        state.sheet='new-routine';
        return render();
      }
      state.tab = 'home';
      state.sheet = null;
      state.composerOpen = true;
      state.searchOpen = false;
      state.composer.verb = 'dispatch';
      state.composer.target = 'to:' + del.attempt.worker;
      state.composer.deskPreview = null;
      const panel=el.closest('.template-panel');
      const prompt=panel?workTemplate({schema:'omnimuse-template/1',...Object.fromEntries(
        [...panel.querySelectorAll('[data-template]:checked')].map(i=>[i.dataset.template,i.value]))}):'';
      state.derivedDraft = {target:state.composer.target,binding:del.attempt.bindingId,key:act + ':' + del.meta.id+prompt};
      const d = getDraft();
      if (!d.contextBanner) {
        d.privateOnly = true;
        if (act === 'artifact-branch') {
          d.text=prompt;
          d.sourceVersion = del.meta.id;
          d.contextBanner = '另開新工作 · 引用「' + del.task.title + '」v' + del.versionNum + ' 全文，不含原委託';
        } else if (act === 'artifact-copy') {
          d.priority = del.task.priority;
          d.contextBanner = '複製設定 · 僅沿用對象及優先級，不帶入內容、專案、記憶或授權';
        } else d.contextBanner = '另開空白工作 · 不引用原件';
      }
      render();
      document.getElementById('main-composer-input')?.focus();
    } else if (act === 'promote-ref') {
      const aid = el.getAttribute('data-attempt');
      const del = allDeliveries().find(d => d.attempt.attemptId === aid);
      const proj = (document.getElementById('ref-project-input')?.value || '').trim();
      if (!del?.meta?.id || !proj) return pushAlert('請填寫適用專案名稱', '', 'warn');
      try {
        await api('/desk', {
          method: 'POST',
          body: {
            action: 'reference', confirm: true, workerId: del.attempt.worker, bindingId: del.attempt.bindingId,
            version: del.meta.id,
            adoptionKey: del.meta.adoptionKey,
            project: proj,
            title: del.task.title,
            days: 30
          }
        });
        showToast('已列為正式參考（30 天有效）');
        await refreshAll();
      } catch (err) { pushAlert('無法列為正式參考', err.message, 'danger'); }
    } else if (act === 'start-review-from-artifact') {
      const aid = el.getAttribute('data-attempt');
      const del = allDeliveries().find(d => d.attempt.attemptId === aid);
      const set = state.selectedSegments[aid] || new Set();
      if (!del?.meta?.id || !set.size) return pushAlert('請先勾選至少一個可分享段落', '', 'warn');
      selectRoomDraft(del.meta.id,[...set].sort((a,b)=>a-b),del.task.project || '共同審稿');
      state.sheet = 'new-room';
      render();
      window.scrollTo(0, 0);
    } else if (act === 'stop-request') {
      try {
        await api('/tasks/' + encodeURIComponent(el.getAttribute('data-task')) + '/stop-request', {
          method: 'POST', body: { attemptId: el.getAttribute('data-attempt'), reason: 'operator-stop' }
        });
        showToast('已送出停止請求，請核對後確認停止');
        await refreshAll();
      } catch (err) { pushAlert('停止請求失敗', err.message, 'danger'); }
    } else if (act === 'stop-confirm') {
      const tid = el.getAttribute('data-task');
      const scd = state.stopConfirmDrafts[tid] || { confirmed: false, uncertain: true, shareable: false };
      try {
        await api('/tasks/' + encodeURIComponent(tid) + '/stop-confirm', {
          method: 'POST',
          body: { attemptId: el.getAttribute('data-attempt'), confirmed: scd.confirmed, uncertainExternalAction: scd.uncertain, progressShareable: scd.shareable }
        });
        showToast('已記錄停止確認狀態');
        await refreshAll();
      } catch (err) { pushAlert('確認停止失敗', err.message, 'danger'); }
    } else if (act === 'submit-add-muse') {
      const label = (document.getElementById('new-muse-name')?.value || '').trim();
      const specialty = (document.getElementById('new-muse-spec')?.value || '').trim();
      const doorbellEmail = (document.getElementById('new-muse-mail')?.value || '').trim();
      if (!label) {
        const name=document.getElementById('new-muse-name');
        name.focus();
        name.reportValidity();
        return;
      }
      if (state.addPending) return;
      state.addPending=true;
      el.disabled=true;
      try {
        const res = await api('/native/add', { method: 'POST', body: { workerLabel: label, specialty, doorbellEmail: doorbellEmail || undefined } });
        state.addDraft={};
        state.activePair = {
          workerId: res.binding.workerId, workerLabel: label, bindingId: res.binding.bindingId,
          setupInstruction: res.setupInstruction, expiresAt: res.expiresAt, doorbellEmail
        };
        try { sessionStorage.setItem(PAIR_KEY, res.binding.bindingId); } catch {}
        state.sheet = 'pair-wizard';
        await refreshAll();
      } catch (err) { pushAlert('新增失敗', err.message, 'danger'); }
      finally { state.addPending=false; el.disabled=false; }
    } else if (act === 'pin-and-home') {
      const wid = el.getAttribute('data-worker');
      if (el.dataset.bid && activeBinding(wid)?.bindingId!==el.dataset.bid)
        return pushAlert('助理連線已變更','請重新選擇助理。','warn');
      state.derivedDraft=null;
      state.composer.deskPreview=null;
      state.composer.target = 'to:' + wid;
      state.composer.verb = 'dispatch';
      state.tab = 'home';
      state.sheet = null;
      state.composerOpen = true;
      state.composer.lastNote = '已指定交給 ' + workerLabel(wid) + '，填寫需求後按「送出交辦」才會送出。';
      render();
      document.getElementById('main-composer-input')?.focus();
    } else if (act === 'sync-native-profile') {
      const preferLight = document.documentElement.dataset.theme === 'light';
      try {
        const res = await api('/native/sync-profile', { method: 'POST', body: { workerId: el.dataset.worker, bindingId: el.dataset.bid, preferLight } });
        await refreshAll();
        if (res.scopeMissing) {
          pushAlert('已同步身分，但缺少頭像讀取權限', '目前憑證未取得 gadget.identity.read，無法讀取原生頭像。', 'warn');
        } else if (res.avatarStatus === 'pending') {
          showToast('已同步名稱，原生頭像仍在產生中');
        } else if (res.nameSynced && res.avatarSynced) {
          showToast('已同步原生名稱與頭像');
        } else {
          showToast('已同步可用原生資料');
        }
      } catch (err) { pushAlert('原生同步未完成', err.message, 'warn'); }
    } else if (act === 'save-gadget-pairing') {
      const box = el.closest('details').querySelector('.gadget-pairing-input');
      let pairing;
      try { pairing = JSON.parse(box.value.trim()); } catch { pushAlert('格式錯誤', '請貼上有效的 JSON 配對內容', 'warn'); return; }
      const preferLight = document.documentElement.dataset.theme === 'light';
      try {
        const res = await api('/native/gadget-pairing', { method: 'POST', body: { workerId: el.dataset.worker, pairing, syncNow: true, preferLight } });
        box.value = '';
        await refreshAll();
        if (res.syncResult && !res.syncResult.ok) {
          pushAlert('已儲存憑證，但即時同步失敗', '錯誤代碼：' + res.syncResult.code, 'warn');
        } else {
          showToast('已儲存官方憑證並完成同步');
        }
      } catch (err) { pushAlert('無法儲存憑證', err.message, 'warn'); }
    } else if (act === 'remove-gadget-pairing') {
      if (!confirm('移除此助理的本機官方 Gadget 同步憑證？已連線的任務通道不受影響。')) return;
      try {
        await api('/native/gadget-pairing', { method: 'POST', body: { workerId: el.dataset.worker, remove: true } });
        await refreshAll();
        showToast('已移除本機同步憑證');
      } catch (err) { pushAlert('無法移除憑證', err.message, 'warn'); }
    } else if (act==='side-chat') {
      const enabled=el.dataset.next==='1';
      if (enabled && !confirm('允許新交辦在這位 Muse 開啟獨立對話並傳送取件通知？既有排隊工作不重送。')) return;
      try {
        await api('/native/side-chat',{method:'POST',body:{workerId:el.dataset.worker,bindingId:el.dataset.binding,
          previous:!enabled,enabled,confirm:enabled}});
        await refreshAll();
        showToast(enabled?'新交辦將使用獨立對話':'已停止新增獨立對話');
      } catch(err) { pushAlert('獨立對話設定未更新',err.message,'warn'); }
    } else if (act==='profile-sync') {
      const enabled=el.dataset.enabled==='1';
      if (!confirm(enabled?'允許下次接入時同步個人資料？目前仍須等待來源回應。':
        '移除此連線已同步的名稱、頭像及個人資料並停止同步？保留連線、本機暱稱、工作歷史和備份，不修改原生帳號。')) return;
      try {
        await api('/native/profile-sync',{method:'POST',body:{workerId:el.dataset.id,bindingId:el.dataset.bid,
          enabled,previous:el.dataset.previous || null,confirm:true}});
        await refreshAll();
      } catch (err) { pushAlert('同步設定未變更',err.message,'warn'); }
    } else if (act === 'save-alias') {
      const alias = el.closest('details').querySelector('.alias-input').value;
      try {
        await api('/native/alias',{method:'POST',body:{workerId:el.dataset.worker,bindingId:el.dataset.binding,
          previous:el.dataset.previous,alias}});
        await refreshAll();
        showToast('已更新工作區暱稱');
      } catch (err) { pushAlert('未變更暱稱', err.message, 'warn'); }
    } else if (act === 'toggle-team') {
      const pb = activeBinding(primaryId());
      if (!pb) return;
      try {
        const res = await api('/native/team', { method: 'POST', body: { bindingId: pb.bindingId, enabled: el.getAttribute('data-next') === '1' } });
        state.teamInstruction = res.instruction || '';
        showToast(res.instruction ? '已啟用智慧分工，請複製協作指令' : '已停用智慧分工');
        await refreshAll();
      } catch (err) { pushAlert('無法變更智慧分工', err.message, 'danger'); }
    } else if (act === 'show-team-instr') {
      try {
        const res = await api('/native/team');
        state.teamInstruction = res.instruction || '';
        render();
      } catch (err) { pushAlert('無法取得協作指令', err.message, 'danger'); }
    } else if (act === 'reset-skills') {
      if (!confirm('將這兩位助理的分工統計重新起算？舊工作保留，之後選人不再採計重設前的工作。')) return;
      try {
        await api('/native/reset-skills',{method:'POST',body:{workerId:el.dataset.worker,bindingId:el.dataset.bid,
          primary:el.dataset.primary,revision:Number(el.dataset.revision),confirm:true}});
        await refreshAll();
      } catch(err) { pushAlert('未重設能力紀錄',err.message,'warn'); }
    } else if (act === 'toggle-auto') {
      const workerId = el.getAttribute('data-worker');
      const enabled = el.getAttribute('data-next') === '1';
      const peers = [...document.querySelectorAll('[data-act="toggle-auto"]')].filter(b => b.getAttribute('data-worker') === workerId);
      const apply = on => peers.forEach(b => { b.textContent = on ? '退出自動分工' : '允許自動分工'; b.setAttribute('data-next', on ? '0' : '1'); });
      apply(enabled);
      peers.forEach(b => { b.disabled = true; b.setAttribute('aria-busy', 'true'); });
      try {
        await api('/native/automatic', {
          method: 'POST',
          body: { workerId, bindingId: el.getAttribute('data-bid'), enabled }
        });
        showToast('已更新自動分工權限');
      } catch (err) { apply(!enabled); pushAlert('變更失敗', err.message, 'danger'); }
      finally { peers.forEach(b => { b.disabled = false; b.removeAttribute('aria-busy'); }); }
    } else if (act === 'set-primary') {
      const previousPrimary=primaryId();
      const previousBinding=activeBinding(previousPrimary)?.bindingId ?? null;
      const ongoing=ownRootTasks().filter(t=>!['done','failed','cancelled','stopped'].includes(t.status) &&
        t.attempts.some(a=>a.attemptId===t.currentAttemptId && a.worker===previousPrimary));
      const waiting=ongoing.filter(t=>t.status==='waiting_input').length;
      const schedules=state.routines.filter(r=>r.requestedTarget===previousPrimary).length;
      const automatic=state.routines.filter(r=>r.requestedTarget==='auto').length;
      if (!confirm('將 ' + workerLabel(el.dataset.worker) + ' 設為新工作的主助理？' +
        '\\n' + workerLabel(previousPrimary) + ' 保留 ' + ongoing.length + ' 件未完成工作（含 ' + waiting +
        ' 件待回覆）與 ' + schedules + ' 項指定排程。另有 ' + automatic + ' 項自動選擇排程。' +
        '\\n原草稿、明確指定、私人資料與授權都不移轉。')) return;
      try {
        await api('/native/primary', { method: 'POST', body: { workerId: el.dataset.worker, bindingId: el.dataset.bid,
          previousPrimary,previousBinding } });
        showToast('已更換主助理（僅影響往後新工作）');
        await refreshAll();
      } catch (err) { pushAlert('無法更換主助理', err.message, 'danger'); }
    } else if (act==='save-limit') {
      const cap=el.closest('details').querySelector('input').valueAsNumber;
      if (!Number.isInteger(cap) || cap<0 || cap>10000) return pushAlert('上限請填 0 到 10000 的整數','','warn');
      try {
        await api('/native/limit',{method:'POST',body:{cap,previous:Number(el.dataset.cap),workerId:el.dataset.worker,bindingId:el.dataset.binding}});
        await refreshAll();
        showToast('已更新本機每日上限');
      } catch(err) {pushAlert('未更新每日上限',err.message,'warn');}
    } else if (act==='save-skills') {
      const choices=Object.fromEntries([...el.closest('details').querySelectorAll('input[data-skill]:checked')]
        .filter(node=>node.value).map(node=>[node.dataset.skill,node.value]));
      try {
        await api('/native/skills',{method:'POST',body:{workerId:el.dataset.worker,bindingId:el.dataset.binding,
          revision:Number(el.dataset.revision),choices}});
        await refreshAll();
        showToast('已更新分工條件');
      } catch(err) { pushAlert('分工條件未更新',err.message,'warn'); }
    } else if (act==='intake') {
      try {
        await api('/native/intake',{method:'POST',body:{workerId:el.dataset.worker,bindingId:el.dataset.binding,paused:el.dataset.next==='1'}});
        await refreshAll();
      } catch (err) { pushAlert('未變更接單狀態',err.message,'warn'); }
    } else if (act === 'revoke-binding') {
      if (!confirm('解除連接並撤銷存取？原連線將無法接續進行中的工作。歷史工作保留，原生帳號不變。解除後才能重新配對。')) return;
      try {
        await api('/native/bindings/' + encodeURIComponent(el.getAttribute('data-bid')) + '/revoke', { method: 'POST', body: { reason: 'operator-revoked' } });
        showToast('已撤銷該連線');
        await refreshAll();
      } catch (err) { pushAlert('撤銷失敗', err.message, 'danger'); }
    } else if (act === 'hide-inspection') {
      hideInspection();
    } else if (['offer-loan','end-loan','ask-inspection','read-inspection'].includes(act)) {
      const id=el.dataset.id;
      el.disabled=true;
      try {
        if (act==='read-inspection') return await inspectOnce(id);
        if (act==='offer-loan') {
          const member=document.querySelector('input[name=loan-member]:checked'), worker=document.querySelector('input[name=loan-worker]:checked');
          if (!member || !worker) return showToast('請選擇朋友與助理');
          if (!confirm('將 '+worker.nextElementSibling.textContent+' 借給 '+member.nextElementSibling.textContent+'？期限 7 天，每日最多 2 件。')) return;
          await api('/grants/propose',{method:'POST',body:{workerId:worker.value,borrowerMemberId:member.value,dailyTaskCap:2,expiresInDays:7}});
          showToast('已送出，等待朋友同意');
        } else if (act==='end-loan') {
          if (!confirm('撤銷出借並要求停止相關任務？')) return;
          await api('/grants/'+encodeURIComponent(id)+'/revoke',{method:'POST',body:{}});
          showToast('已撤銷出借');
        } else {
          const taskId=document.querySelector('input[name=inspect-task]:checked')?.value;
          const reason=document.getElementById('inspect-reason').value.trim();
          if (!taskId || reason.length<6) return showToast('請選擇任務並填寫至少 6 個字的理由');
          await api('/inspections/request',{method:'POST',body:{taskId,reason,mode:'consented',ttlMinutes:30}});
          showToast('已通知朋友，等待同意');
        }
        await refreshAll();
      } catch (err) {
        if (el.isConnected) pushAlert('朋友協作操作未完成',err.message,'danger');
      } finally { el.disabled=false; }
    } else if (act === 'create-invite') {
      try {
        const res = await api('/members/invites', { method: 'POST', body: { label: '朋友邀請' } });
        await copyText(res.inviteUrl || res.code);
        pushAlert('已建立朋友邀請碼', '邀請碼：' + res.code + '（入口：' + (res.inviteUrl || '/app') + '）', 'ok');
        await refreshAll();
      } catch (err) { pushAlert('建立邀請失敗', err.message, 'danger'); }
    } else if (act === 'revoke-invite') {
      try {
        await api('/members/invites/' + encodeURIComponent(el.getAttribute('data-id')) + '/revoke', { method: 'POST', body: {} });
        showToast('已撤銷邀請碼');
        await refreshAll();
      } catch (err) { pushAlert('撤銷失敗', err.message, 'danger'); }
    } else if (act === 'grant-approve' || act === 'grant-revoke') {
      const id = el.getAttribute('data-id');
      const sub = act === 'grant-approve' ? 'approve' : 'revoke';
      const grant = state.membersData.grants.find(g=>g.grantId===id);
      if (sub === 'approve' && (!grant || !confirm('核准借用 ' + workerLabel(grant.workerId) + '？每日上限 ' +
          grant.dailyTaskCap + ' 次。請先核對對象、期限及可用範圍。'))) return;
      try {
        await api('/grants/' + encodeURIComponent(id) + '/' + sub, { method: 'POST', body: {} });
        showToast(sub === 'approve' ? '已核准授權' : '已撤銷授權');
        await refreshAll();
      } catch (err) { pushAlert('授權操作失敗', err.message, 'danger'); }
    } else if (act === 'open-notice-ver') {
      const ver = el.getAttribute('data-ver');
      const del = allDeliveries().find(d => d.meta?.id === ver);
      if (!del) return pushAlert('原交件已變更','請到成果室核對。','warn');
      try {
        await api('/library',{method:'POST',body:{action:'read',version:ver,position:del.meta.position || 0}});
        state.sheet = null;
        state.selectedAttemptId = del.attempt.attemptId;
        state.artifactFilter='all';
        state.artifactSubView='read';
        state.focusReading=false;
        state.tab = 'artifacts';
        state.mobileDetail = 'artifact';
        await refreshAll();
        window.scrollTo(0,0);
      } catch (err) { pushAlert('無法開啟交件',err.message,'warn'); }
    } else if (act === 'open-notice-task' || act === 'dismiss-notice') {
      try {
        await api('/library',{method:'POST',body:{action:'dismiss',notice:el.dataset.nid}});
        if (act === 'open-notice-task') {
          state.sheet = null;
          state.selectedTaskId = el.dataset.task;
          state.tab = 'tasks';
          state.mobileDetail = 'task';
        }
        await refreshAll();
        if (act==='open-notice-task') window.scrollTo(0,0);
      } catch (err) { pushAlert('通知狀態未更新',err.message,'warn'); }
    } else if (act === 'rt-cycle') {
      state.routineDraft.cycle = el.dataset.val;
      render();
    } else if (act === 'rt-day') {
      const days = new Set(state.routineDraft.days || []);
      const day = Number(el.dataset.val);
      if (days.has(day)) days.delete(day); else days.add(day);
      state.routineDraft.days = [...days].sort();
      render();
    } else if (act === 'rt-target') {
      if (state.routineDraft.sourceVersion) return pushAlert('已綁定原連線','請先解除來源關聯。','warn');
      state.routineDraft.target = el.getAttribute('data-val');
      state.routineDraft.targetBinding=activeBinding(state.routineDraft.target)?.bindingId;
      render();
    } else if (act==='detach-routine') {
      delete state.routineDraft.sourceVersion;
      delete state.routineDraft.sourceLabel;
      render();
    } else if (act === 'submit-routine') {
      const name = (document.getElementById('rt-name')?.value || '').trim();
      const prompt = (document.getElementById('rt-prompt')?.value || '').trim();
      const time = (document.getElementById('rt-time')?.value || '09:00').trim();
      const timeZone = (document.getElementById('rt-tz')?.value || 'Asia/Taipei').trim();
      if (!name || !prompt) return pushAlert('請填寫排程名稱與指示', '', 'warn');
      try {
        const {cycle='daily',days=[]}=state.routineDraft;
        const timing = {};
        for (const field of ['prepareMinutes','freshMinutes','graceMinutes']) {
          const input = document.getElementById('rt-' + field);
          if (!input.value || !input.validity.valid) return pushAlert('請確認準備、補跑與資料時效分鐘數','','warn');
          timing[field] = input.valueAsNumber;
        }
        const who = el.dataset.worker;
        if (!el.dataset.binding || state.routineDraft.targetBinding!==el.dataset.binding || activeBinding(who)?.bindingId !== el.dataset.binding || !isReadyBinding(activeBinding(who)))
          return pushAlert('請先確認自有助理連線','','warn');
        if (cycle === 'weekly' && !days.length) return pushAlert('請選擇星期','','warn');
        const label = cycle === 'daily' ? '每天' : cycle === 'weekdays' ? '平日' : '每週' + days.map(i => '日一二三四五六'[i]).join('、');
        if (!confirm(name + ' · ' + workerLabel(who) + ' · ' + label + ' ' + time + ' ' + timeZone +
          (timing.prepareMinutes ? ' 希望交付，提前 ' + timing.prepareMinutes + ' 分鐘開始' : ' 開始') +
          '，錯過後 ' + timing.graceMinutes + ' 分鐘內可補跑一次' +
          (timing.freshMinutes ? '，資料時效 ' + timing.freshMinutes + ' 分鐘' : '') +
          '\\n' + prompt + '\\n助理可讀取以上指示' +
          (state.routineDraft.sourceVersion ? '與指定版本的關聯，不自動附上原文' : '') +
          '。本機會建立任務並記錄交件，不另建原生排程。寄送、付款等對外操作須另行授權。')) return;
        await api('/routines', {
          method: 'POST',
          body: { name, prompt, sourceVersion:state.routineDraft.sourceVersion, requestedTarget: who, expectedBindingId:el.dataset.binding, schedule: { type:cycle, daysOfWeek:days, time, timeZone, ...timing } }
        });
        state.routineDraft = { name: '', prompt: '', target: '', time: '09:00', timeZone: 'Asia/Taipei' };
        state.sheet = null;
        showToast('已建立排程');
        await refreshAll();
      } catch (err) { pushAlert('建立排程失敗', err.message, 'danger'); }
    } else if (act === 'routine-toggle') {
      try {
        await api('/routines/' + encodeURIComponent(el.getAttribute('data-id')) + '/toggle', { method: 'POST', body: { enabled: el.getAttribute('data-next') === '1' } });
        await refreshAll();
      } catch (err) { pushAlert('切換失敗', err.message, 'danger'); }
    } else if (act === 'routine-skip' || act === 'routine-pause-until') {
      try {
        const body = {previousPlan: el.dataset.plan || null};
        if (act === 'routine-skip') body.skip = el.dataset.slot || null;
        else body.pauseUntil = el.dataset.reset ? null : new Date(el.closest('details').querySelector('input').value).toISOString();
        await api('/routines/' + encodeURIComponent(el.dataset.id) + '/plan', {method:'POST',body});
        showToast('已更新下一次執行安排');
        await refreshAll();
      } catch (err) { pushAlert('略過失敗', err.message, 'danger'); }
    } else if (act === 'routine-run') {
      try {
        const id = el.dataset.id;
        if (!confirm('確認現在執行一次？請先核對是否已有執行中的工作。')) return;
        el.disabled = true;
        const requestId = state.runRequests[id] ??= crypto.randomUUID();
        const res = await api('/routines/' + encodeURIComponent(id) + '/run', { method: 'POST', body: {requestId} });
        delete state.runRequests[id];
        showToast(res.triggered ? '已手動觸發排程' : ('未觸發：' + (res.reason || '受保護規則阻擋')));
        await refreshAll();
      } catch (err) { pushAlert('執行失敗', err.message, 'danger'); }
    } else if (act === 'routine-del') {
      if (!confirm('刪除此排程？將停止後續排程，已交辦的工作不受影響。')) return;
      try {
        await api('/routines/' + encodeURIComponent(el.getAttribute('data-id')) + '/delete', { method: 'POST', body: {} });
        showToast('已刪除排程');
        await refreshAll();
      } catch (err) { pushAlert('刪除失敗', err.message, 'danger'); }
    } else if (act === 'rm-reuse') {
      const draft=state.roomDraft;
      const room=state.summary.rooms.find(r=>r.project===draft.project.trim());
      draft.confirmShare=false;
      if (!room) return pushAlert('這個專案沒有可沿用的討論','請手動選擇主持與發言人。','warn');
      if ([room.host,...room.speakers].some(p=>{
        const b=activeBinding(p.workerId);
        return !isReadyBinding(b) || b.bindingId!==p.bindingId;
      })) return pushAlert('原助理已斷線或換綁','未改派，請逐一重新選擇。','warn');
      Object.assign(draft,{host:room.host.workerId,speakers:room.speakers.map(p=>p.workerId),budget:room.budget,guests:[]});
      render();
    } else if (act === 'rm-host') {
      const v = el.getAttribute('data-val');
      state.roomDraft.confirmShare = false;
      state.roomDraft.host = v;
      state.roomDraft.speakers = state.roomDraft.speakers.filter(s => s !== v);
      render();
    } else if (act === 'rm-speaker') {
      const v = el.getAttribute('data-val');
      state.roomDraft.confirmShare = false;
      state.roomDraft.speakers = state.roomDraft.speakers.includes(v)
        ? state.roomDraft.speakers.filter(s => s !== v) : [...state.roomDraft.speakers, v];
      render();
    } else if (act === 'rm-guest') {
      const v = el.getAttribute('data-val');
      state.roomDraft.confirmShare = false;
      state.roomDraft.guests = state.roomDraft.guests.includes(v)
        ? state.roomDraft.guests.filter(s => s !== v) : [...state.roomDraft.guests, v];
      render();
    } else if (act === 'rm-budget') {
      state.roomDraft.budget = Number(el.getAttribute('data-val'));
      state.roomDraft.confirmShare = false;
      render();
    } else if (act === 'submit-room') {
      const project = (document.getElementById('rm-project')?.value || '').trim();
      const topic = (document.getElementById('rm-topic')?.value || '').trim();
      const confirmShare = !!document.getElementById('rm-confirm')?.checked;
      if (!confirmShare || !state.roomDraft.confirmShare || !document.getElementById('room-preview')) {
        return pushAlert('請核對收件者與選定內容', '勾選確認後才能建立。', 'warn');
      }
      const hostBind = activeBinding(state.roomDraft.host);
      try {
        const res = await api('/rooms', {
          method: 'POST',
          body: {
            action: 'create', project, topic,
            host: { workerId: state.roomDraft.host, bindingId: hostBind?.bindingId },
            speakers: state.roomDraft.speakers.map(id => ({ workerId: id, bindingId: activeBinding(id)?.bindingId })),
            guests: state.roomDraft.guests,
            budget: state.roomDraft.budget,
            version: state.roomDraft.version,
            lines: state.roomDraft.lines,
            confirmShare
          }
        });
        state.roomDrafts.delete(JSON.stringify([state.roomDraft.version,state.roomDraft.lines]));
        state.roomDraft={project:'',topic:'',host:'',speakers:[],guests:[],budget:5,version:null,lines:[],confirmShare:false};
        state.selectedRoomId = res.id;
        state.sheet = null;
        state.tab = 'tasks';
        state.mobileDetail = 'room';
        showToast('已建立專案討論室');
        await refreshAll();
      } catch (err) { pushAlert('建立討論失敗', err.message, 'danger'); }
    } else if (act === 'room-note' || act === 'room-revoke') {
      const {id,rev,member} = el.dataset;
      if (member && !confirm('撤回此人的審稿權？已下載的副本無法追回。')) return;
      try {
        await api('/rooms',{method:'POST',body:{id,revision:Number(rev),...(member ? {action:'revoke',memberId:member}
          : {action:'note',note:state.roomNotes[id]})}});
        if (!member) delete state.roomNotes[id];
        await refreshAll();
      } catch (err) { pushAlert('未更新討論',err.message,'warn'); }
    } else if (act === 'room-round' || act === 'room-integrate' || act === 'room-close') {
      const sub = act === 'room-round' ? 'round' : act === 'room-integrate' ? 'integrate' : 'close';
      try {
        await api('/rooms', { method: 'POST', body: { action: sub, id: el.getAttribute('data-id'), revision: Number(el.getAttribute('data-rev')), speaker:el.dataset.speaker } });
        showToast('已更新討論室狀態');
        await refreshAll();
      } catch (err) { pushAlert('討論室操作失敗', err.message, 'danger'); }
    } else if (act === 'room-resolve') {
      const respId = el.getAttribute('data-resp');
      const reason = (state.roomDecisionDrafts[respId]?.reason || '').trim();
      if (!reason) return pushAlert('請填寫異議處理理由', '', 'warn');
      try {
        await api('/rooms', {
          method: 'POST',
          body: { action: 'resolve', id: el.getAttribute('data-id'), revision: Number(el.getAttribute('data-rev')), responseId: respId, decision: el.getAttribute('data-dec'), reason }
        });
        showToast('已記錄異議處理決定');
        await refreshAll();
      } catch (err) { pushAlert('記錄決定失敗', err.message, 'danger'); }
    } else if (act === 'desk-mode-pick') {
      state.deskForm.mode = el.getAttribute('data-val');
      render();
    } else if (act === 'desk-save-mode') {
      try {
        await api('/desk', { method: 'POST', body: { action: 'mode', mode: state.deskForm.mode } });
        showToast('已儲存記憶模式');
        await refreshAll();
      } catch (err) { pushAlert('儲存失敗', err.message, 'danger'); }
    } else if (act === 'desk-rule-worker') {
      state.deskForm.ruleWorker = el.getAttribute('data-val');
      state.deskForm.ruleBinding = activeBinding(state.deskForm.ruleWorker)?.bindingId;
      render();
    } else if (act === 'desk-rule-scope') {
      state.deskForm.ruleScope = el.getAttribute('data-val');
      render();
    } else if (act === 'desk-rule-field') {
      state.deskForm.ruleField = el.getAttribute('data-val');
      render();
    } else if (act==='rule-once') {
      const df=state.deskForm, target=resolveComposerTarget(), draft=getDraft();
      if (target.mode!=='direct' || target.workerId!==df.ruleWorker || target.bindingId!==df.ruleBinding ||
          !df.ruleValue.trim() || df.ruleValue.length>200 || draft.once || draft.sourceVersion ||
          (df.ruleScope==='project' && (!df.ruleProject.trim() || df.ruleProject.trim()!==draft.project.trim())))
        return pushAlert('未覆蓋交辦草稿','請核對接收助理、專案與原有的本次做法。','warn');
      if (draft.text===df.ruleValue) draft.text='';
      draft.once=df.ruleValue.trim();
      draft.onceField=df.ruleField;
      df.ruleValue='';
      state.sheet=null;
      state.tab='home';
      state.composerOpen=true;
      state.composer.verb='dispatch';
      state.composer.deskPreview=null;
      render();
      document.getElementById('composer-preview-details').open=true;
      document.getElementById('main-composer-input').focus();
    } else if (act === 'desk-add-rule') {
      const wid = state.deskForm.ruleWorker;
      const b = activeBinding(wid);
      const val = (document.getElementById('desk-rule-val')?.value || '').trim();
      const proj = (document.getElementById('desk-rule-proj')?.value || '').trim();
      if (!b || b.bindingId!==state.deskForm.ruleBinding || !val) return pushAlert('請選好已連線助理並輸入偏好內容', '', 'warn');
      try {
        await api('/desk', {
          method: 'POST',
          body: { action: 'rule', confirm: true, workerId: wid, bindingId: b.bindingId, scope: state.deskForm.ruleScope, project: proj, field: state.deskForm.ruleField, value: val, days: Number(state.deskForm.ruleDays) }
        });
        state.deskForm.ruleValue = '';
        showToast('已記住工作偏好');
        await refreshAll();
      } catch (err) { pushAlert('新增偏好失敗', err.message, 'danger'); }
    } else if (act.startsWith('desk-') && !['desk-add-plan','desk-export-backup','desk-import-backup'].includes(act)) {
      const id = el.dataset.id;
      const pause = el.dataset.next === '1' ? 'pause' : 'resume';
      const value = state.planNotes[id]?.trim();
      const body = {
        'desk-pause-rule': { action: pause, id }, 'desk-pause-ref': { action: pause, id },
        'desk-forget': { action: 'forget', id, confirm: true },
        'desk-reset': { action: 'reset', id, inherited: el.dataset.inherited },
        'desk-disable': { action: 'disable', id },
        'desk-track-ref': { action: 'track', ref: id, days: 30 },
        'desk-track-task': { action: 'track', taskId: id, days: 30 },
        'desk-ack': { action: 'ack', id, key: el.dataset.key },
        'desk-toggle-track': { action: 'toggleTrack', id },
        'desk-stop-track': { action: 'stopTrack', id },
        'desk-sleep-plan': { action: 'sleep', id },
        'desk-note': { action: 'decision', id, value, supersedes:el.hasAttribute('data-replaces') ? Number(el.dataset.replaces) : undefined },
        'desk-step': { action: 'step', id, value, index:Number(el.dataset.index),ref:el.dataset.ref },
        'desk-freeze': {action:'freeze',confirm:true},
        'desk-cancel-freeze': {action:'cancelFreeze',confirm:true,sole:true},
        'desk-accept': {action:'accept',confirm:true,id,workerId:el.dataset.worker,bindingId:el.dataset.binding,sole:el.dataset.sole==='1'}
      }[act];
      if (!body) return;
      const warning = {
        decision:body.supersedes===undefined ? null : '取代第 ' + (body.supersedes+1) + ' 筆並保留歷史？新決定為「' + (value || '') + '」',
        forget:'移除本機內容並停止引用？任務歷史、原生記憶及舊備份仍保留。',
        disable:'停止套用這個欄位？不會恢復舊偏好。',
        reset:'移除此設定並恢復為「' + body.inherited + '」？',
        freeze:'鎖定本機所有自有排程以移機？現有工作仍需另行確認停止。',
        cancelFreeze:'已確認只有本機執行？解鎖後各排程仍維持暫停。',
        accept:body.sole ? '確認舊端已停用且無待處理工作，只由本機執行？只會建立暫停排程。' : '確認內容、期限並授權這位助理接手？'
      }[body.action];
      if (warning && !confirm(warning)) return;
      try {
        const transfer = ['freeze','cancelFreeze','accept'].includes(body.action);
        await api(transfer ? '/transfer' : '/desk', { method: 'POST', body });
        if (act === 'desk-step' || act === 'desk-note') delete state.planNotes[id];
        showToast('已更新工作資料');
        await refreshAll();
      } catch (err) { pushAlert('更新失敗', err.message, 'danger'); }
    } else if (act === 'desk-add-plan') {
      const project = (document.getElementById('desk-plan-proj')?.value || '').trim();
      const title = (document.getElementById('desk-plan-title')?.value || '').trim();
      const steps = (document.getElementById('desk-plan-steps')?.value || '').split(/\\r?\\n/).map(s => s.trim()).filter(Boolean);
      if (!project || !title || !steps.length) return pushAlert('請填寫專案、標題與至少一個步驟', '', 'warn');
      try {
        await api('/desk', { method: 'POST', body: { action: 'plan', project, title, steps: steps.join('\\n') } });
        state.deskForm.planTitle = '';
        state.deskForm.planSteps = '';
        showToast('已建立長期計畫');
        await refreshAll();
      } catch (err) { pushAlert('建立計畫失敗', err.message, 'danger'); }
    } else if (act === 'desk-export-backup') {
      const secret = (document.getElementById('desk-backup-secret')?.value || '');
      try {
        const res = await api('/transfer', { method: 'POST', body: { action: 'export', includeAttachments:document.getElementById('backup-attachments').checked } });
        const blob = await portableFile(secret, res, false);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'omnimuse-backup-' + new Date().toISOString().slice(0, 10) + '.omnimuse';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast('已下載加密備份檔（密語未離開瀏覽器）');
      } catch (err) { pushAlert('匯出備份失敗', err.message, 'danger'); }
    } else if (act === 'desk-import-backup') {
      const fileInp = document.getElementById('desk-restore-file');
      const secret = (document.getElementById('desk-restore-secret')?.value || '');
      const file = fileInp?.files?.[0];
      if (!file || file.size > 8*1024*1024) return pushAlert('請選擇 8 MiB 以內的備份檔', '', 'warn');
      if (!confirm('確認還原到全新工作區？所有助理及排程均須重新確認。')) return;
      try {
        const buf = await file.arrayBuffer();
        const bundle = await portableFile(secret, buf, true);
        await api('/transfer', { method: 'POST', body: { action: 'restore', data: bundle, confirm: true } });
        showToast('已解密還原（預設只讀、計畫休眠、排程待確認）');
        await refreshAll();
      } catch (err) { pushAlert('還原失敗', err.message, 'danger'); }
    }
  });

  // Delegated input/change handlers (never re-render full DOM while typing!)
  document.addEventListener('input', function(e) {
    const t = e.target;
    if (t.id.startsWith('new-muse-')) { state.addDraft[t.id.slice(9)]=t.value; return; }
    const deskField = {'desk-rule-days':'ruleDays','desk-rule-proj':'ruleProject','desk-rule-val':'ruleValue','desk-plan-proj':'planProject',
      'desk-plan-title':'planTitle','desk-plan-steps':'planSteps'}[t.id];
    const rtField = {'rt-prepareMinutes':'prepareMinutes','rt-freshMinutes':'freshMinutes','rt-graceMinutes':'graceMinutes','rt-name':'name','rt-time':'time','rt-tz':'timeZone','rt-prompt':'prompt'}[t.id];
    if (t.id==='rem-label' || t.id==='rem-due') state.reminderDraft[t.id.slice(4)] = t.value;
    else if (t.classList.contains('supplement-input')) state.supplements[t.dataset.attempt]={text:t.value,id:crypto.randomUUID()};
    else if (t.classList.contains('room-note')) state.roomNotes[t.dataset.id]=t.value;
    else if (deskField) state.deskForm[deskField] = t.value;
    else if (rtField) state.routineDraft[rtField] = t.value;
    else if (t.classList.contains('plan-note')) state.planNotes[t.dataset.id] = t.value;
    else if (t.id === 'rm-project' || t.id === 'rm-topic') {
      state.roomDraft[t.id === 'rm-topic' ? 'topic' : 'project'] = t.value;
      state.roomDraft.confirmShare = false;
      document.getElementById('rm-confirm').checked = false;
      const topic = document.getElementById('preview-topic');
      if (topic) topic.textContent = state.roomDraft.topic;
    } else if (t.id === 'main-composer-input') {
      const target=resolveComposerTarget();
      getDraft().text = t.value;
      getDraft().resumeChoice=null;
      if (state.composer.verb==='dispatch' && target.mode==='direct' && !isLiveBinding(target.binding))
        getDraft().needsConfirmation=true;
      showLocalSuggestion();
      const note = document.getElementById('composer-status-note');
      if (note) note.textContent = '草稿已保存於本頁，尚未送出。';
      updateComposerButtonState();
    } else if (['composer-project','composer-once','composer-decisions'].includes(t.id)) {
      const draft = getDraft();
      if (t.id==='composer-decisions') draft.includeDecisions = t.checked;
      else if (t.id==='composer-project') {
        draft.project=t.value;
        draft.resumeChoice=null;
        showLocalSuggestion();
        state.syncedDrafts=null;
        document.getElementById('draft-list')?.replaceChildren();
      }
      else draft.once = t.value;
      const preview = document.getElementById('workspace-preview');
      if (preview) preview.textContent = '範圍已變更，請重新預覽。';
      state.composer.deskPreview = null;
    } else if (t.id === 'brain-learn-title' && state.brainDrawer) {
      state.brainDrawer.learnTitle = t.value;
    } else if (t.id === 'brain-learn-detail' && state.brainDrawer) {
      state.brainDrawer.learnDetail = t.value;
    } else if (t.id === 'composer-reference') {
      getDraft().reference = t.value;
    } else if (t.id === 'global-search-input') {
      state.searchQuery = t.value;
      if (e.isComposing) return;
      const pos = t.selectionStart;
      render();
      const inp = document.getElementById('global-search-input');
      if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch {} }
    } else if (t.classList.contains('reply-input')) {
      const tid = t.getAttribute('data-task');
      state.replyDrafts[tid] = { ...(state.replyDrafts[tid] || {}), text: t.value };
    } else if (t.id==='revision-location') {
      const aid=state.selectedAttemptId;
      const loc=state.revisionTargets[aid] ??= {kind:'text'};
      loc.input=t.value;
      loc.version=state.library?.versions?.[aid]?.id;
    } else if (t.classList.contains('rev-input')) {
      state.revisionDrafts[t.getAttribute('data-attempt')] = t.value;
    } else if (t.classList.contains('room-dec-input')) {
      const rid = t.getAttribute('data-resp');
      state.roomDecisionDrafts[rid] = { ...(state.roomDecisionDrafts[rid] || {}), reason: t.value };
    }
  });

  document.addEventListener('change', function(e) {
    const t = e.target;
    if (t.id === 'composer-private-only') {
      getDraft().privateOnly = t.checked;
      if (!t.checked) state.composer.deskPreview = null;
      render();
      const details = document.getElementById('composer-preview-details');
      if (details) {
        details.open = true;
        document.getElementById('composer-private-only')?.focus({preventScroll:true});
      }
    } else if (t.classList.contains('seg-chk')) {
      const aid = t.getAttribute('data-attempt');
      const idx = Number(t.getAttribute('data-idx'));
      const set = state.selectedSegments[aid] || new Set();
      if (t.checked) set.add(idx); else set.delete(idx);
      state.selectedSegments[aid] = set;
    } else if (t.classList.contains('stop-chk')) {
      const tid = t.getAttribute('data-task');
      const fld = t.getAttribute('data-field');
      state.stopConfirmDrafts[tid] = { ...(state.stopConfirmDrafts[tid] || { confirmed: false, uncertain: true, shareable: false }), [fld]: t.checked };
    } else if (t.id === 'rm-confirm') {
      state.roomDraft.confirmShare = t.checked;
    }
  });

  // Keyboard shortcuts: Ctrl/Cmd+K or / opens global search, Escape closes overlays
  document.addEventListener('selectionchange',()=>{
    const selection=window.getSelection();
    if (!selection || selection.isCollapsed) return;
    state.selectedQuote=null;
    const anchor=selection.anchorNode;
    const node=(anchor?.nodeType===1?anchor:anchor?.parentElement)?.closest('.paragraph .reading');
    if (!node || !node.contains(selection.focusNode)) return;
    const text=selection.toString().trim();
    if (text && text.length<=400) state.selectedQuote={node,text,version:state.library?.versions?.[state.selectedAttemptId]?.id};
  });
  document.addEventListener('pointerdown',e=>{
    const svg=e.target.closest?.('svg[data-area]');
    if (!svg || !e.isPrimary || e.button!==0) return;
    const bounds=svg.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const percent=(n,size)=>Math.max(0,Math.min(100,Math.round(n*100/size)));
    const point=ev=>[percent(ev.clientX-bounds.left,bounds.width),percent(ev.clientY-bounds.top,bounds.height)];
    const [x,y]=point(e);
    const rect=svg.querySelector('rect');
    const draw=ev=>{
      const [a,b]=point(ev);
      const area=[Math.min(a,x),Math.min(b,y),Math.abs(a-x),Math.abs(b-y)];
      ['x','y','width','height'].forEach((key,i)=>rect.setAttribute(key,area[i]));
      return area.join(',');
    };
    svg.setPointerCapture(e.pointerId);
    svg.onpointermove=draw;
    svg.onlostpointercapture=()=>{svg.onpointermove=svg.onpointerup=null;};
    svg.onpointerup=ev=>{
      const aid=state.selectedAttemptId;
      const input=draw(ev);
      if (!revisionLocation('area',input) || state.library?.versions?.[aid]?.id!==svg.dataset.version) return;
      state.revisionTargets[aid]={kind:'area',input,file:svg.dataset.area,version:svg.dataset.version};
      render();
      document.getElementById('revision-location')?.scrollIntoView({block:'center'});
    };
  });

  window.addEventListener('keydown', function(e) {
    const tag = e.target && e.target.tagName;
    const inInput = tag === 'INPUT' || tag === 'TEXTAREA';
    if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !inInput)) {
      e.preventDefault();
      state.searchOpen = true;
      render();
      const inp = document.getElementById('global-search-input');
      if (inp) inp.focus();
    } else if (e.key === 'Escape') {
      if (state.brainDrawer) { state.brainDrawer = null; render(); }
      else if (state.composerOpen) closeComposer();
      else if (state.searchOpen) { state.searchOpen = false; render(); }
      else if (state.sheet) { state.sheet = null; render(); }
      else if (state.focusReading && state.tab==='artifacts') { document.querySelector('[data-act=reading-focus]')?.click(); }
      else if (state.mobileDetail) { document.querySelector('[data-act=close-detail]')?.click(); }
    }
  });

  let lastPhone = isPhone(); let resizeTimer = null;
  window.addEventListener('resize', function() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (isPhone() === lastPhone) return;
      lastPhone = isPhone();
      const ae = document.activeElement;
      if (!ae || (ae.tagName !== 'INPUT' && ae.tagName !== 'TEXTAREA')) render();
    }, 200);
  });

  window.addEventListener('unhandledrejection', e => { showToast('操作失敗：' + (e.reason?.message || '請重試')); });
  applyTheme();
  render();
  refreshAll();
  setInterval(() => { refreshAll(true); }, 15000);
})();`;
}
