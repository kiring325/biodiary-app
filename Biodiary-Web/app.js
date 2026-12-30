(() => {
  'use strict';
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  // ジャンル・季節・時間帯・都道府県・バージョンは shared-definitions.js（shared/definitions.mjs から自動生成）から読む
  const SHARED = window.BIODIARY_SHARED;
  const SEASONS = SHARED.seasons;
  const CATEGORIES = SHARED.categories.filter(c=>c.selectable).map(c=>c.label);
  const FALLBACK_CATEGORY = SHARED.categories.find(c=>c.code===SHARED.fallbackCategory)||SHARED.categories[0];
  const CATEGORY_BY_NAME = new Map(SHARED.categories.flatMap(c=>[c.code,c.label,...c.aliases].map(name=>[name,c])));
  // サーバーの内部名（PLANT など）や昔の名前を、画面に出す名前に直す
  const categoryLabel = value => CATEGORY_BY_NAME.get(value)?.label||value||FALLBACK_CATEGORY.label;
  const categoryColor = category => {const raw=(CATEGORY_BY_NAME.get(category)||FALLBACK_CATEGORY).color;return '#'+[1,3,5].map(i=>Math.floor(parseInt(raw.slice(i,i+2),16)*.85).toString(16).padStart(2,'0')).join('');};
  const PREFECTURE_CAPITALS = SHARED.prefectureCapitals;
  // 種との関係（亜種・近縁種など）。知らない値や空は「なし」（''）
  const SPECIES_RELATIONS = SHARED.speciesRelations;
  const relationCode = value => SPECIES_RELATIONS.some(x=>x.code===value)?value:'';
  const relationLabel = value => SPECIES_RELATIONS.find(x=>x.code===value)?.label||'';
  function coordinatePoint(lat,lng){
    if(![lat,lng].every(value=>(typeof value==='number'||typeof value==='string')&&String(value).trim()!==''))return null;
    lat=Number(lat);lng=Number(lng);
    return Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180?{lat,lng}:null;
  }
  const recordPoint=o=>coordinatePoint(o.lat??o.latitude,o.lng??o.longitude);
  const mapPoint=o=>{const capital=o.locationPrivate&&PREFECTURE_CAPITALS.find(x=>x[0]===o.prefecture);return capital?{lat:capital[1],lng:capital[2]}:recordPoint(o);};
  const coordinateLabel=o=>{const point=mapPoint(o);return point?point.lat.toFixed(5)+', '+point.lng.toFixed(5):'位置情報がありません。編集画面で場所を選んでください。';};
  const DEFAULT_GROUPS = [];
  const DB_NAME='morinote-web-v1'; const DEFAULT_SERVER=String(window.BIODIARY_CONFIG?.apiUrl||'');
  // 以前の版で保存された、写真サーバー（Tailscale）への直接の接続先は使わない
  const isLegacyPiUrl=url=>/\.ts\.net(?:[/:]|$)/i.test(String(url||''));
  let db, observations=[], groups=DEFAULT_GROUPS.map(g=>structuredClone(g)), profile=null, communityMembers=[];
  // 他のメンバーのタググループ（共有記録のタグ表示用）。自分のタググループ一覧には混ぜない
  let sharedGroups=[], deletedGroupIds=[];
  // 同期で届いたタググループの振り分け。自分のものは手元にないときだけ復元（削除したものは戻さない）、他人のものは表示用に別保存
  function mergeRemoteGroups(remote){const owner=remote.owner?.accountId||'',me=communitySession?.accountId||'';for(const group of remote.tagGroups||[]){if(!group?.id)continue;const {sharedOwner,...plain}=group;if(owner&&owner===me){if(!groups.some(g=>g.id===group.id)&&!deletedGroupIds.includes(group.id))groups.push(plain);}else if(owner){sharedGroups=sharedGroups.filter(g=>!(g.id===group.id&&g.sharedOwner===owner));sharedGroups.push({...plain,sharedOwner:owner});}}}
  // 以前の版で自分の一覧に入ってしまった他人のタググループを表示用へ移す
  function separateSharedGroups(){const me=communitySession?.accountId;if(!me)return;groups=groups.filter(g=>{if(!g.sharedOwner)return true;if(g.sharedOwner===me){delete g.sharedOwner;return true;}if(!sharedGroups.some(x=>x.id===g.id&&x.sharedOwner===g.sharedOwner))sharedGroups.push(g);return false;});}
  function groupForTag(o,groupId){const owner=o.owner?.accountId;if(owner&&owner!==communitySession?.accountId){const shared=sharedGroups.find(x=>x.id===groupId&&x.sharedOwner===owner);if(shared)return shared;}return groups.find(x=>x.id===groupId);}
  let communitySession=(()=>{try{const saved=JSON.parse(sessionStorage.getItem('biodiary-session')||'null');return isLegacyPiUrl(saved?.baseUrl)?null:saved;}catch{return null}})();
  let activeSeasons=new Set(), activeTags={}, activeBuiltinTags={}, activeShareOwners=new Set(), activeMap='japan', mapTabs=[{id:'japan',name:'日本地図'}], currentView='map-view', mainMap, pinLayer, surveyLayer, currentObservation=null, toastTimer, pendingPlace=null, editDraft=null;
  const timeBandFor = value => {const h=new Date(value).getHours();const bands=SHARED.timeBands;return (bands.find(t=>t.from!==null&&h>=t.from&&h<=t.to)||bands[bands.length-1]).label;};
  const seasonFor = value => { const m=new Date(value).getMonth(); return SEASONS.find(s=>s.months.includes(m))||SEASONS[0]; };
  const localDateTime = value => {const d=new Date(value);return `${d.getFullYear()}年${d.getMonth()+1}月${d.getDate()}日 ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;};
  const esc = v => String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // 通信中のボタン：押せなくするだけだと止まって見えるので、回るマークと「〜中…」の文字を出す
  function setButtonLoading(button,loading,text){if(!button)return;if(loading){if(!('idleLabel' in button.dataset))button.dataset.idleLabel=button.textContent;if(text)button.textContent=text;button.classList.add('is-loading');button.setAttribute('aria-busy','true');button.disabled=true;}else{if('idleLabel' in button.dataset){button.textContent=button.dataset.idleLabel;delete button.dataset.idleLabel;}button.classList.remove('is-loading');button.removeAttribute('aria-busy');button.disabled=false;}}
  const withButtonLoading=(selector,text,action)=>async(...args)=>{const button=$(selector);if(button?.disabled)return;setButtonLoading(button,true,text);try{return await action(...args);}finally{if(button?.isConnected)setButtonLoading(button,false);}};
  function notify(text){const el=$('#toast');el.textContent=text;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),2400);}
  function openDB(){return new Promise((resolve,reject)=>{const request=indexedDB.open(DB_NAME,1);request.onupgradeneeded=()=>{const d=request.result;d.createObjectStore('observations',{keyPath:'id'});d.createObjectStore('settings',{keyPath:'id'});};request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});}
  function store(name,mode='readonly'){return db.transaction(name,mode).objectStore(name);}
  const dbGetAll=()=>new Promise((resolve,reject)=>{const r=store('observations').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  const dbGet=(key)=>new Promise((resolve,reject)=>{const r=store('settings').get(key);r.onsuccess=()=>resolve(r.result?.value);r.onerror=()=>reject(r.error);});
  const dbSet=(id,value)=>new Promise((resolve,reject)=>{const r=store('settings','readwrite').put({id,value});r.onsuccess=resolve;r.onerror=()=>reject(r.error);});
  const dbPutObservation=value=>new Promise((resolve,reject)=>{const {_url,...record}=value;const r=store('observations','readwrite').put(record);r.onsuccess=resolve;r.onerror=()=>reject(r.error);});
  const dbDeleteObservation=id=>new Promise((resolve,reject)=>{const r=store('observations','readwrite').delete(id);r.onsuccess=resolve;r.onerror=()=>reject(r.error);});
  const seasonList = SEASONS.map(s=>s.name);
  let releaseHistoryRequest=null;
  async function showReleaseHistory(){
    const button=$('#release-history-button');if(button.disabled)return;button.disabled=true;
    try{
      releaseHistoryRequest ||= fetch('./release-history.json').then(response=>{if(!response.ok)throw new Error('履歴を読み込めませんでした');return response.json();}).catch(error=>{releaseHistoryRequest=null;throw error;});
      const releases=await releaseHistoryRequest;
      const body='<div class="release-history">'+releases.map(release=>`<section><h3>ver${esc(release.version)}（${esc(release.date.slice(-5).split('-').map(Number).join('/'))}）</h3><ul>${release.changes.map(change=>`<li>${esc(change)}</li>`).join('')}</ul></section>`).join('')+'</div>';
      const modal=showModal('更新履歴',body),dismiss=()=>{closeModal();button.focus();};
      $('#modal-close').onclick=dismiss;modal.tabIndex=-1;modal.focus();
    }catch(error){notify('更新履歴を読み込めませんでした。再読み込みしてお試しください。');}
    finally{button.disabled=false;}
  }
  function init(){
    $('#notification-bell').onclick=showNotifications;
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!$('#notification-panel'))refreshNotifications();});
    window.addEventListener('focus',()=>{if(!$('#notification-panel')&&Date.now()-notificationState.fetchedAt>10000)refreshNotifications();});
    setInterval(()=>{if(!document.hidden&&!$('#notification-panel'))refreshNotifications();},60000);
    document.addEventListener('click',event=>{const button=event.target.closest('[data-profile]');if(!button||button.disabled)return;event.preventDefault();event.stopPropagation();showMemberProfile(button.dataset.profile,button.closest('.modal')?.dataset.observationId||null);},true);
    $('#release-history-button').onclick=showReleaseHistory;
    $('#release-history-button').textContent='ver'+SHARED.version;$('#release-history-button').setAttribute('aria-label',`ver${SHARED.version}の更新履歴を開く`);
    $$('.nav-item').forEach(b=>b.addEventListener('click',()=>switchView(b.dataset.view)));initNavScroll();initCalendar();window.addEventListener('popstate',surveyPopState);
    $('#bulk-share').onclick=openBulkShare;$('#add-observation').onclick=openRecordMenu;$('#book-add').onclick=openRecordMenu;$('#map-new-tag-group').onclick=()=>editGroup();
    $('#book-search').oninput=renderBook;
    document.addEventListener('click',e=>{const toggle=e.target.closest('[data-row-toggle]');if(toggle){e.stopPropagation();toggleFilterRow(toggle.dataset.rowToggle);}},true);
    document.addEventListener('scroll',e=>{if(e.target.classList?.contains('chip-row'))updateChipFade(e.target);},true);
    window.addEventListener('resize',()=>$$('.chip-row').forEach(updateChipFade));
    $('#book-share-filters').onclick=e=>{const accountId=e.target.closest('[data-share-owner]')?.dataset.shareOwner;if(!accountId)return;activeShareOwners.has(accountId)?activeShareOwners.delete(accountId):activeShareOwners.add(accountId);renderSharingFilters();renderMapPins();renderBook();};
    initMapSheet();
    initPlaceSearch($('#place-search'),{onPlace:place=>{if(mainMap)showPlaceOnMap(mainMap,place);},onSearch:()=>{if(!wideMapLayout())setSheetState('collapsed');}/* 候補が一覧のシートに隠れないように閉じる */,findCreatures:findMapCreatures,onCreature:showCreatureOnMap});
    $('#sync-banner').onclick=e=>{if(e.target.closest('[data-sync-now]'))syncCommunity();};
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkForSharedUpdates();});
    setInterval(()=>{if(!document.hidden&&['map-view','book-view'].includes(currentView))checkForSharedUpdates({force:true});},UPDATE_CHECK_INTERVAL);
    $('#filter-groups').onclick=e=>{if(e.target.closest('[data-delete-group]'))return handleGroupAction(e);const id=e.target.closest('[data-filter-group-toggle]')?.dataset.filterGroupToggle;if(!id)return;selectedFilterGroups.has(id)?selectedFilterGroups.delete(id):selectedFilterGroups.add(id);saveSelectedFilterGroups();renderMapFilters();renderMapPins();};
    for(const id of ['filter-groups','map-filters'])$(`#${id}`).addEventListener('wheel',e=>{const row=e.target.closest('.chip-row');if(!row||row.scrollWidth<=row.clientWidth||Math.abs(e.deltaY)<=Math.abs(e.deltaX))return;row.scrollLeft+=e.deltaY;e.preventDefault();},{passive:false});
    $('#map-filters').onclick=e=>{if(e.target.closest('[data-edit-group]'))return handleGroupAction(e);const b=e.target.closest('[data-filter-key][data-filter-value]');if(!b)return;toggleFilterValue(b.dataset.filterKey,b.dataset.filterValue);afterFilterChange(b.dataset.filterKey);};
    $('#avatar-button').onclick=()=>$('#avatar-file').click();$('#avatar-file').onchange=chooseAvatar;
    $('#resend-avatar').onclick=async()=>{if(!communitySession||!profile?.avatar)return;try{const account=await uploadAvatar(profile.avatar);profile.avatarUrl=account.avatarUrl;profile.avatarUpdatedAt=account.avatarUpdatedAt;await dbSet('profile',profile);if(communitySession.communityMember)await refreshCommunityMembers();renderAvatarState();notify('アイコンを保存しました');}catch(error){notify(error.message||'アイコンを保存できませんでした');}};
    $('#save-profile').onclick=withButtonLoading('#save-profile','保存しています…',saveProfile);$('#new-tag-group').onclick=()=>editGroup();
    $('#export-data').onclick=exportBackup;$('#import-data').onclick=()=>$('#import-file').click();$('#import-file').onchange=importBackup;
    $('#server-check').onclick=withButtonLoading('#server-check','確認しています…',checkServer);$('#server-login').onclick=withButtonLoading('#server-login','ログイン中…',loginCommunity);$('#server-register').onclick=withButtonLoading('#server-register','作成中…',registerCommunity);$('#server-logout').onclick=withButtonLoading('#server-logout','ログアウト中…',logoutCommunity);$('#server-sync').onclick=syncCommunity;$('#community-join-button').onclick=withButtonLoading('#community-join-button','参加しています…',joinCommunity);$('#save-community-name').onclick=renameCommunity;
    $('#refresh-community').onclick=()=>refreshCommunityMembers().catch(e=>notify(e.message||'メンバーを取得できませんでした'));
    $('#tag-group-list').onclick=handleGroupAction;
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#modal-root .modal')?.dataset.busy)closeModal();});
    $('#genre-legend').innerHTML=CATEGORIES.map(category=>`<span><i class="dot" style="background:${categoryColor(category)}"></i>${esc(category)}</span>`).join('');
  }
  function serverBase(){const url=($('#server-url').value.trim()||DEFAULT_SERVER).replace(/\/+$/,'');if(!/^https:\/\//i.test(url))throw new Error('接続先設定にCloudflareのAPI URLを入力してください。');return url;}
  let piTicket=null;
  async function piAccess(){if(!communitySession)throw new Error('ログインしてください');if(piTicket?.sessionToken===communitySession.token&&piTicket.expiresAt*1000>Date.now()+15000)return piTicket;const r=await fetch(communitySession.baseUrl+'/api/v1/auth/pi-ticket',{headers:{Authorization:`Bearer ${communitySession.token}`}});const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||'写真サーバーへの接続情報を取得できませんでした');piTicket={...data,sessionToken:communitySession.token};return piTicket;}
  async function piFetch(path,options={}){
    const retryable=['GET','HEAD'].includes((options.method||'GET').toUpperCase());
    for(let attempt=0;attempt<2;attempt++){
      const ticket=await piAccess(),headers=new Headers(options.headers||{});
      headers.set('X-Biodiary-Identity',ticket.identity);
      let response;
      try{response=await fetch(ticket.baseUrl+path,{...options,headers});}
      catch{if(retryable&&attempt===0){await new Promise(resolve=>setTimeout(resolve,500));continue;}throw new Error('写真サーバーに接続できません。ラズパイの通信状態を確認してください。');}
      if(retryable&&attempt===0&&(response.status===401||[502,503,504,525].includes(response.status))){
        if(response.status===401)piTicket=null;
        await response.body?.cancel().catch(()=>{});
        await new Promise(resolve=>setTimeout(resolve,500));continue;
      }
      return response;
    }
  }
  async function serverRequest(path,options={}){const base=communitySession?.baseUrl||serverBase();if(!/^https:\/\//i.test(base))throw new Error('CloudflareのAPI URLを入力してください。');const onPi=path.startsWith('/api/v1/tag-groups')||path.startsWith('/api/v1/survey-spots')||path.startsWith('/api/v1/observations')||path.startsWith('/api/v1/notifications')||/^\/api\/v1\/community\/members\/BD-[A-F0-9]{8,12}\/observations$/.test(path.split('?')[0]);const headers=new Headers(options.headers||{});headers.set('Accept','application/json');if(!onPi&&communitySession?.token)headers.set('Authorization',`Bearer ${communitySession.token}`);const response=onPi?await piFetch(path,{...options,headers}):await fetch(base+path,{...options,headers});const body=await response.json().catch(()=>({}));if(!response.ok)throw new Error(body.error||`サーバーとの通信に失敗しました（${response.status}）`);return body;}
  function setServerMessage(message){$('#server-status').textContent=message;}
  async function checkServer(){setServerMessage('接続を確認しています…');try{const r=await serverRequest('/api/v1/status');setServerMessage(`接続できました：${r.service}`);}catch(e){setServerMessage(e.message||'接続できませんでした');}}
  let notificationState={key:'',items:[],announcements:[],announcementUnread:0,surveyInvites:[],surveyInviteUnread:0,openAnnouncement:null,unread:0,newest:0,before:null,busy:false,loaded:false,error:'',fetchedAt:0};
  function notificationSessionKey(){return (communitySession?.token||'')+':'+!!communitySession?.communityMember;}
  function syncNotificationSession(){
    const key=notificationSessionKey();
    if(notificationState.key===key)return;
    notificationState={key,items:[],announcements:[],announcementUnread:0,surveyInvites:[],surveyInviteUnread:0,openAnnouncement:null,unread:0,newest:0,before:null,busy:false,loaded:false,error:'',fetchedAt:0};
    renderNotificationBadge();renderNotifications();
    if(communitySession?.communityMember)refreshNotifications();
  }
  // いいね・コメントの未読と、運営からのお知らせ・調査の地点への招待の未読を合わせた件数
  function totalUnread(state){return state.unread+state.announcementUnread+state.surveyInviteUnread;}
  function applyNotificationCounts(state,response){state.unread=Math.max(0,Number(response.unreadCount)||0);state.announcementUnread=Math.max(0,Number(response.announcementUnreadCount)||0);state.surveyInviteUnread=Math.max(0,Number(response.surveyInviteUnreadCount)||0);}
  function renderNotificationBadge(){
    const count=totalUnread(notificationState),badge=$('#notification-badge');
    badge.hidden=!count;badge.textContent=count>99?'99+':String(count);
    $('#notification-bell').setAttribute('aria-label','通知を開く・未読'+count+'件');
  }
  async function refreshNotifications(before=null){
    const state=notificationState;
    if(!communitySession?.communityMember||state.busy||state.key!==notificationSessionKey())return;
    state.busy=true;state.error='';renderNotifications();
    try{
      const response=await serverRequest('/api/v1/notifications?limit=30'+(before?'&before='+before:''));
      if(notificationState!==state||state.key!==notificationSessionKey())return;
      const page=response.notifications||[];
      state.items=(before?[...state.items,...page]:page).filter((item,i,all)=>all.findIndex(other=>other.id===item.id)===i);
      applyNotificationCounts(state,response);state.newest=Number(response.newestId)||0;
      if(!before&&Array.isArray(response.announcements))state.announcements=response.announcements;
      if(!before&&Array.isArray(response.surveyInvites))state.surveyInvites=response.surveyInvites;
      state.before=response.nextBefore||null;state.loaded=true;state.fetchedAt=Date.now();renderNotificationBadge();
    }catch(error){if(notificationState===state)state.error=error.message||'通知を取得できませんでした';}
    finally{state.busy=false;if(notificationState===state)renderNotifications();}
  }
  function showNotifications(){
    showModal('通知','<div id="notification-panel"></div>');
    renderNotifications();refreshNotifications();
  }
  function renderNotifications(){
    const root=$('#notification-panel');if(!root)return;
    if(!communitySession?.communityMember){root.innerHTML='<p>'+(!communitySession?'ログインすると通知を確認できます。':'コミュニティに参加すると、コメント・返信・いいねの通知を確認できます。')+'</p>';return;}
    const state=notificationState;
    root.innerHTML=`<div class="notification-tools"><small>未読${totalUnread(state)}件</small><button type="button" class="quiet-button" data-refresh-notifications ${state.busy?'disabled':''}>更新</button><button type="button" class="quiet-button" data-read-all ${state.busy||!((state.unread&&state.newest)||state.announcementUnread||state.surveyInviteUnread)?'disabled':''}>すべて既読にする</button></div>${state.error?`<p class="social-error" role="status">${esc(state.error)}</p>`:''}${state.busy?'<p class="notification-loading" role="status">読み込み中…</p>':''}${state.announcements.length?`<section class="announcement-list" aria-label="運営からのお知らせ">${state.announcements.map(item=>{
      const open=state.openAnnouncement===item.id;
      return `<button type="button" class="announcement-item ${item.read?'':'unread'} ${open?'open':''}" data-announcement-id="${item.id}" aria-expanded="${open}" ${state.busy?'disabled':''}><span class="announcement-label">お知らせ</span><strong>${esc(item.title)}</strong><span class="announcement-body">${esc(open?item.body:item.body.replace(/\s+/g,' '))}</span><small>${esc(localDateTime(item.createdAt))}${open?'':'・タップで全文を表示'}</small>${item.read?'':'<span class="notification-unread-dot" aria-label="未読"></span>'}</button>`;
    }).join('')}</section>`:''}${state.surveyInvites.length?`<section class="notification-list survey-invite-list" aria-label="調査の地点への招待">${state.surveyInvites.map(item=>{
      const actor=communityMembers.find(m=>m.accountId===item.actor?.accountId)||item.actor||{},name=actor.displayName||actor.loginName||'メンバー';
      return `<button type="button" class="notification-item ${item.read?'':'unread'}" data-survey-invite-id="${item.id}" ${state.busy?'disabled':''}><span class="notification-avatar">${actor.avatarDataUrl?`<img src="${esc(actor.avatarDataUrl)}" alt="">`:esc(name.slice(0,1))}</span><span class="notification-content"><span>${esc(name)}さんが調査の地点に招待しました</span><strong>${esc(item.spotName)}</strong><small>${esc(localDateTime(item.createdAt))}・タップで地点を開く</small></span>${item.read?'':'<span class="notification-unread-dot" aria-label="未読"></span>'}</button>`;
    }).join('')}</section>`:''}<div class="notification-list">${state.items.map(item=>{
      const actor=communityMembers.find(m=>m.accountId===item.actor?.accountId)||item.actor||{},name=actor.displayName||actor.loginName||'メンバー';
      const action=item.kind==='like'?'さんがあなたの投稿にいいねしました':item.kind==='reply'?'さんがあなたのコメントに返信しました':'さんがあなたの投稿にコメントしました';
      const cached=observations.find(o=>o.id===item.observationId);
      return `<button type="button" class="notification-item ${item.read?'':'unread'}" data-notification-id="${item.id}" ${state.busy?'disabled':''}><span class="notification-avatar">${actor.avatarDataUrl?`<img src="${esc(actor.avatarDataUrl)}" alt="">`:esc(name.slice(0,1))}</span><span class="notification-content"><span>${esc(name+action)}</span><strong>${esc(item.observationName)}</strong>${item.commentBody?`<span class="notification-excerpt">${esc(item.commentBody)}</span>`:''}<small>${esc(localDateTime(item.createdAt))}</small></span>${cached?.photo?`<span class="notification-photo"><img src="${photoUrl(cached)}" alt=""></span>`:''}${item.read?'':'<span class="notification-unread-dot" aria-label="未読"></span>'}</button>`;
    }).join('')||(!state.busy&&state.loaded&&!state.announcements.length&&!state.surveyInvites.length?'<p>通知はまだありません。</p>':'')}</div>${state.before?`<button type="button" class="secondary-button wide" data-older-notifications ${state.busy?'disabled':''}>以前の通知を読み込む</button>`:''}`;
    root.onclick=async event=>{
      const button=event.target.closest('button');if(!button||state.busy||notificationState!==state)return;
      if(button.hasAttribute('data-refresh-notifications'))return refreshNotifications();
      if(button.hasAttribute('data-older-notifications'))return refreshNotifications(state.before);
      if(button.dataset.announcementId){
        const announcement=state.announcements.find(a=>String(a.id)===button.dataset.announcementId);if(!announcement)return;
        state.openAnnouncement=state.openAnnouncement===announcement.id?null:announcement.id;
        if(announcement.read)return renderNotifications();
        announcement.read=true;renderNotifications();const token=communitySession.token;
        try{const response=await serverRequest('/api/v1/notifications/read',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({announcementIds:[announcement.id]})});if(notificationState===state&&communitySession?.token===token){applyNotificationCounts(state,response);renderNotificationBadge();renderNotifications();}}
        catch(error){announcement.read=false;if(notificationState===state){state.error=error.message||'お知らせを既読にできませんでした';renderNotifications();}}
        return;
      }
      if(button.dataset.surveyInviteId){
        // 招待：既読にして、その地点のページを開く（地点の一覧は読み直す）
        const invite=state.surveyInvites.find(a=>String(a.id)===button.dataset.surveyInviteId);if(!invite)return;
        if(!invite.read){invite.read=true;state.surveyInviteUnread=Math.max(0,state.surveyInviteUnread-1);renderNotificationBadge();
          serverRequest('/api/v1/notifications/read',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({surveyInviteIds:[invite.id]})}).then(response=>{if(notificationState===state){applyNotificationCounts(state,response);renderNotificationBadge();}}).catch(()=>{});}
        closeModal();surveyLoaded=false;switchView('survey-view');
        ensureSurveySpots().then(()=>{if(surveySpots.some(spot=>spot.id===invite.spotId))openSurveySpot(invite.spotId);else notify('この地点は見られなくなりました');}).catch(error=>notify(error.message||'地点を読み込めませんでした'));
        return;
      }
      const item=state.items.find(item=>String(item.id)===button.dataset.notificationId);
      const all=button.hasAttribute('data-read-all');if(!all&&!item)return;
      state.busy=true;state.error='';renderNotifications();const token=communitySession.token;
      try{
        const mark=async()=>{
          const response=await serverRequest('/api/v1/notifications/read',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(all?{all:true,throughId:state.newest}:{ids:[item.id]})});
          if(notificationState!==state||communitySession?.token!==token)return;
          applyNotificationCounts(state,response);if(all){state.announcements=state.announcements.map(a=>({...a,read:true}));state.surveyInvites=state.surveyInvites.map(a=>({...a,read:true}));}
          state.items=state.items.map(row=>all&&row.id<=state.newest||row.id===item?.id?{...row,read:true}:row);renderNotificationBadge();
        };
        if(all)await mark();else await openSharedProfilePost(item.observationId,root,token,mark);
      }catch(error){if(notificationState===state)state.error=error.message||'通知を開けませんでした';}
      finally{state.busy=false;if(notificationState===state)renderNotifications();}
    };
  }
  function setCommunitySession(session){communitySession=session;piTicket=null;if(session){sessionStorage.setItem('biodiary-session',JSON.stringify(session));localStorage.setItem('biodiary-base-url',session.baseUrl);}else sessionStorage.removeItem('biodiary-session');document.body.classList.toggle('account-required',!session);renderCommunitySession();renderCommunity();renderAvatarState();renderSyncStatus().catch(()=>{});switchView(session?'map-view':'account-view');}
  function maybeShowOnboardingGuide(account){
    if(!account?.accountId||communitySession?.accountId!==account.accountId)return;
    const seenKey='biodiary-guide-v1-'+account.accountId;
    const syncedKey='biodiary-guide-synced-v1-'+account.accountId;
    if(account.guideSeenAt){localStorage.setItem(seenKey,'shown');localStorage.setItem(syncedKey,'yes');return;}
    if(localStorage.getItem(seenKey)!=='shown'){
      localStorage.setItem(seenKey,'shown');
      showModal('はじめての観察記録','<ol class="onboarding-guide"><li>地図の「＋ 記録する」から写真を選ぶか、カメラで撮影します。</li><li>生きものの名前・ジャンル・撮影場所を確認します。位置情報がなければ、現在地か地図から場所を選べます。</li><li>「記録を保存」を押すと、自分の地図と図鑑に追加されます。この時点では公開されません。</li><li>コミュニティに参加したあと、記録の詳細から「コミュニティに共有」を押すと公開できます。複数の記録は「まとめて共有」で選べます。</li></ol><div class="modal-actions"><button type="button" id="onboarding-start" class="primary-button">はじめる</button></div>');
      $('#onboarding-start').onclick=closeModal;
    }
    if(localStorage.getItem(syncedKey)!=='yes')serverRequest('/api/v1/account/me/guide-seen',{method:'POST'})
      .then(()=>{if(communitySession?.accountId===account.accountId)localStorage.setItem(syncedKey,'yes');}).catch(()=>{});
  }
  function renderCommunitySession(){syncNotificationSession();const loggedIn=!!communitySession;$('#community-settings').hidden=!(communitySession?.communityMember&&communitySettings?.accountId===communitySession.accountId);$('#community-admin-settings').hidden=!(communitySettings?.accountId===communitySession?.accountId&&communitySettings?.isAdmin);$('#account-auth').hidden=loggedIn;$('#account-profile').hidden=!loggedIn;$('#community-join').hidden=!loggedIn||!!communitySession?.communityMember;$('#server-sync').hidden=!communitySession?.communityMember;$('#community-membership-status').textContent=!loggedIn?'アカウントにログインしてください。':communitySession.communityMember?'コミュニティに参加しています。':'コミュニティへの参加は任意です。招待コードがあれば参加できます。';}
  async function loadAccountObservations(accountId, previousAccountId=''){const all=await dbGetAll();for(const item of all){if(item.localAccountId)continue;item.localAccountId=item.owner?.accountId||previousAccountId||accountId;await dbPutObservation(item);}observations=all.filter(item=>item.localAccountId===accountId||(communitySession?.communityMember&&item.isShared&&item.owner?.accountId));renderSharingFilters();renderMapPins();renderBook();}
  async function applyServerProfile(account){if(!account)return;const previousAccountId=profile.accountId||'';if(previousAccountId&&previousAccountId!==account.accountId){profile.avatar='';profile.avatarUpdatedAt=0;}if(account.avatarUrl&&(!profile.avatar||profile.avatarUpdatedAt!==account.avatarUpdatedAt)){try{const response=await piFetch(account.avatarUrl);if(response.ok)profile.avatar=await blobToDataUrl(await response.blob());}catch{}}profile={...profile,accountId:account.accountId,id:account.accountId,loginName:account.loginName||'',name:account.displayName||profile.name,message:account.message||'',registeredAt:account.registeredAt||profile.registeredAt,avatarUrl:account.avatarUrl||'',avatarUpdatedAt:account.avatarUpdatedAt||0};await dbSet('profile',profile);await loadAccountObservations(account.accountId,previousAccountId);renderAccount();}
  async function loginCommunity(){setServerMessage('ログインしています…');try{const base=serverBase(),r=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({loginName:$('#server-login-name').value.trim(),password:$('#server-password').value})});const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||`ログインに失敗しました（${r.status}）`);await finishLogin(base,data);}catch(e){setServerMessage(e.message||'ログインできませんでした');}}
  async function finishLogin(base,data){setCommunitySession({baseUrl:base,token:data.token,accountId:data.account.accountId,displayName:data.account.displayName,communityMember:!!data.account.communityMember});await applyServerProfile(data.account);if(data.account.communityMember)await refreshCommunityMembers().catch(()=>{});setServerMessage('ログインしました。');maybeShowOnboardingGuide(data.account);checkForSharedUpdates({force:true});}
  // URL に ?guest を付けて開いたとき、見学用アカウントでログインする（パスワードはサーバー側で管理し、URL には含めない）
  async function loginAsGuest(){setServerMessage('見学用アカウントでログインしています…');try{const base=serverBase(),r=await fetch(base+'/api/v1/auth/guest',{method:'POST',headers:{'Accept':'application/json'}});const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||`見学用アカウントでログインできませんでした（${r.status}）`);await finishLogin(base,data);notify('見学用アカウントでログインしました。閲覧だけができます。');}catch(e){setServerMessage(e.message||'見学用アカウントでログインできませんでした');switchView('account-view');}}
  async function registerCommunity(){setServerMessage('アカウントを作成しています…');try{const base=serverBase();if(!/^https:\/\//i.test(base))throw new Error('接続先にはhttps:// URLを入力してください。');const r=await fetch(base+'/api/v1/auth/register',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({loginName:$('#server-login-name').value.trim(),password:$('#server-password').value,displayName:$('#server-display-name').value.trim()})});const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||`登録に失敗しました（${r.status}）`);setCommunitySession({baseUrl:base,token:data.token,accountId:data.account.accountId,displayName:data.account.displayName,communityMember:!!data.account.communityMember});await applyServerProfile(data.account);setServerMessage('アカウントを作成しました。');maybeShowOnboardingGuide(data.account);}catch(e){setServerMessage(e.message||'登録できませんでした');}}
  async function joinCommunity(){if(!communitySession)return;const code=$('#community-invite').value.trim();if(!code)return notify('招待コードを入力してください');try{const result=await serverRequest('/api/v1/community/join',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({inviteCode:code})});communitySession={...communitySession,communityMember:!!result.account.communityMember};piTicket=null;sessionStorage.setItem('biodiary-session',JSON.stringify(communitySession));renderCommunitySession();await refreshCommunityMembers().catch(()=>{});$('#community-invite').value='';notify('コミュニティに参加しました');checkForSharedUpdates({force:true});}catch(error){notify(error.message||'コミュニティに参加できませんでした');}}
  async function logoutCommunity(){try{await serverRequest('/api/v1/auth/logout',{method:'POST'});}catch{}setCommunitySession(null);setServerMessage('ログアウトしました。端末内の記録は残っています。');}
  async function renderSyncStatus(){
    const el=$('#sync-status');
    if(!el)return;
    if(!communitySession?.communityMember){el.textContent='';return;}
    const state=await dbGet('sync-status-'+communitySession.accountId).catch(()=>null);
    el.textContent=state?'前回の同期：'+new Date(state.at).toLocaleString('ja-JP')+'（更新'+state.records+'件・写真'+state.photos+'枚'+(state.failures?'・未取得'+state.failures+'枚':'')+'）':'まだ同期していません。';
  }
  // 共有記録の新着：前回の同期以降に更新された投稿の文字情報だけを問い合わせ（写真は落とさない）、
  // 新着があれば地図・図鑑の上に「今すぐ同期」の帯を出す。まだ一度も同期していなければ自動で同期する
  const UPDATE_CHECK_LIMIT=50,UPDATE_CHECK_INTERVAL=5*60*1000;
  let sharedUpdates={count:0,more:false,deleted:0},syncRunning=false,syncAuto=false,syncFailed=false,lastUpdateCheck=0;
  async function checkForSharedUpdates({force=false}={}){
    if(!communitySession?.communityMember||syncRunning)return;
    if(!force&&Date.now()-lastUpdateCheck<60000)return;
    lastUpdateCheck=Date.now();
    const accountId=communitySession.accountId,since=Number(await dbGet('sync-cursor-'+accountId).catch(()=>0))||0;
    if(!since){syncAuto=true;try{await syncCommunity();}finally{syncAuto=false;renderSyncBanner();}return;}
    try{
      const page=await serverRequest('/api/v1/observations?limit='+UPDATE_CHECK_LIMIT+'&offset=0&since='+since);
      if(communitySession?.accountId!==accountId||syncRunning)return;
      const list=page.observations||[];
      const changed=list.filter(remote=>{const prior=observations.find(o=>o.id===remote.id);if(prior&&remote.owner?.accountId===accountId)return false;return !prior||prior.remoteUpdatedAt!==(Number(remote.updatedAt)||0);}).length;
      const visible=Array.isArray(page.visibleIds)?new Set(page.visibleIds):null;
      const deleted=visible?observations.filter(o=>o.owner?.accountId&&o.owner.accountId!==accountId&&!visible.has(o.id)).length:0;
      sharedUpdates={count:changed,more:list.length===UPDATE_CHECK_LIMIT&&changed===UPDATE_CHECK_LIMIT,deleted};
    }catch{/* 確認に失敗しても、手動の同期はコミュニティ画面からできるので黙っておく */}
    renderSyncBanner();
  }
  function renderSyncBanner(){
    const el=$('#sync-banner');if(!el)return;
    const pending=sharedUpdates.count>0||sharedUpdates.deleted>0;
    const show=!!communitySession?.communityMember&&['map-view','book-view'].includes(currentView)&&(syncRunning||syncFailed||pending);
    el.hidden=!show;el.classList.toggle('busy',syncRunning);if(!show){el.innerHTML='';return;}
    if(syncRunning){el.innerHTML=`<span class="sync-banner-spinner" aria-hidden="true"></span><span class="sync-banner-text">${syncAuto?'みんなの共有記録を読み込んでいます…':'共有記録を同期しています…'}</span>`;return;}
    const text=syncFailed?'共有記録を読み込めませんでした。':sharedUpdates.count?`新しい共有記録が${sharedUpdates.count}件${sharedUpdates.more?'以上':''}あります`:'共有記録に変更があります';
    el.innerHTML=`<span class="sync-banner-text">${text}</span><button type="button" class="sync-banner-button" data-sync-now>${syncFailed?'もう一度読み込む':'今すぐ同期'}</button>`;
  }
  // 地名検索（OpenStreetMap の Nominatim）。利用規約に合わせ、検索ボタンを押したときだけ、1秒に1回までにする。
  // 候補が1つならそのまま選び、複数なら候補を並べて選んでもらう
  // 地図の画面（生きものの名前でも探せる）と、記録の編集画面で同じものを使う
  let lastPlaceSearchAt=0;
  function placeDetail(place,name){return String(place.display_name||'').split(',').map(x=>x.trim()).filter(x=>x&&x!==name&&x!=='日本'&&!/^[0-9-]+$/.test(x)).reverse().join(' ');}
  const placeName=(place,query)=>(place.name||String(place.display_name||'').split(',')[0]||query).trim();
  function showPlaceOnMap(map,place){
    const box=place.boundingbox?.map(Number);
    if(box?.length===4&&box.every(Number.isFinite)&&box[1]-box[0]>0.0005)map.fitBounds([[box[0],box[2]],[box[1],box[3]]],{maxZoom:16,padding:[20,20]});
    else map.setView([Number(place.lat),Number(place.lon)],14);
  }
  // findCreatures(query) は {items:[{label,count,...}],note} を返す。通信しないので、地名の結果を待たずに先に並べる
  function initPlaceSearch(form,{onPlace,onSearch=null,findCreatures=null,onCreature=null}){
    const input=$('input',form),button=$('button[type=submit]',form),messageBox=form.nextElementSibling,results=messageBox.nextElementSibling;
    let places=[],creatures=[],version=0;
    const message=text=>{messageBox.textContent=text||'';messageBox.hidden=!text;};
    const close=()=>{version++;places=[];creatures=[];results.innerHTML='';results.hidden=true;};
    const choosePlace=(place,query)=>{close();message('');onPlace(place,placeName(place,query),message);};
    const render=query=>{
      const title=text=>`<p class="place-results-title">${text}</p>`,row=(attr,name,detail)=>`<button type="button" class="place-result" ${attr}><strong>${esc(name)}</strong>${detail?`<small>${esc(detail)}</small>`:''}</button>`;
      results.innerHTML=(creatures.length?title('生きものの記録')+creatures.map((c,index)=>row(`data-creature-index="${index}"`,c.label,`${c.count}件の記録を地図に表示`)).join(''):'')
        +(places.length?title(creatures.length?'場所':'候補から選んでください')+places.map((place,index)=>{const name=placeName(place,query);return row(`data-place-index="${index}"`,name,placeDetail(place,name));}).join(''):'')
        +'<button type="button" class="place-results-close" data-place-close>閉じる</button>';
      results.hidden=false;
    };
    let lastQuery='';
    results.onclick=e=>{
      if(e.target.closest('[data-place-close]'))return close();
      const creature=e.target.closest('[data-creature-index]')?.dataset.creatureIndex,place=e.target.closest('[data-place-index]')?.dataset.placeIndex;
      if(creature!=null&&creatures[creature]){const chosen=creatures[creature];close();message('');input.value='';onCreature(chosen);}
      else if(place!=null&&places[place])choosePlace(places[place],lastQuery);
    };
    form.onsubmit=async event=>{
      event.preventDefault();
      const query=input.value.trim();
      if(!query||button.disabled)return;
      close();message('');input.blur();lastQuery=query;onSearch?.();
      const current=version,found=findCreatures?.(query),note=found?.note||'';
      creatures=found?.items||[];
      if(creatures.length)render(query);
      if(Date.now()-lastPlaceSearchAt<1100)return message(creatures.length?'':'少し待ってから、もう一度検索してください。');
      lastPlaceSearchAt=Date.now();
      setButtonLoading(button,true,'検索中…');
      try{
        const response=await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=jp&accept-language=ja&q='+encodeURIComponent(query),{headers:{Accept:'application/json'}});
        if(!response.ok)throw new Error('地名を検索できませんでした（'+response.status+'）');
        const list=(await response.json()).filter(place=>Number.isFinite(Number(place.lat))&&Number.isFinite(Number(place.lon)));
        // 待っているあいだに候補を選んだ・閉じた・編集画面を閉じたときは、何もしない
        if(current!==version||!form.isConnected)return;
        if(!list.length){if(!creatures.length)message(note||(findCreatures?'「'+query+'」に合う生きものの記録も地名も見つかりませんでした。別の書き方で試してください。':'「'+query+'」は見つかりませんでした。別の書き方で試してください。'));return;}
        if(list.length===1&&!creatures.length&&!note)return choosePlace(list[0],query);
        places=list;message(note);render(query);
      }catch(error){if(current===version)message(note||(error.message&&!/fetch/i.test(error.message)?error.message:'地名を検索できませんでした。通信状態を確認してください。'));}
      finally{setButtonLoading(button,false);}
    };
  }
  // 地図の検索で出す生きもの。ほかの絞り込みに合う記録だけを数え、2種類以上あれば先頭に「すべて」を出す
  function findMapCreatures(query){
    const q=normalizeCreatureName(query),hits=q?observations.filter(o=>mapCreatureKey(o)&&mapPoint(o)&&creatureMatches(o,q)):[],shown=hits.filter(mapMatchesFilters);
    if(!shown.length)return {items:[],note:hits.length?'「'+query+'」の記録はありますが、今の絞り込みでは表示されません。':''};
    const byKey=new Map();
    for(const o of shown){const key=mapCreatureKey(o);if(!byKey.has(key))byKey.set(key,[]);byKey.get(key).push(bookLabel(o));}
    const items=[...byKey].map(([key,labels])=>{const counts=new Map();labels.forEach(label=>counts.set(label,(counts.get(label)||0)+1));return {label:mostUsedLabel(counts),count:labels.length,key};}).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'ja'));
    return {items:items.length>1?[{label:'「'+query+'」を含むすべて',count:shown.length,query:q,chip:'「'+query+'」'},...items.slice(0,8)]:items};
  }
  // 選んだ生きものだけを地図に出し、その記録がすべて見えるように動かす
  function showCreatureOnMap(item){
    mapCreature={label:item.chip||item.label,key:item.key||'',query:item.query||''};
    selectedMapId='';mapListLimit=50;showSheetPane('records');setSheetState('half');renderMapPins();$('#map-sheet-body').scrollTop=0;
    requestAnimationFrame(()=>{
      const points=observations.filter(mapMatches).map(mapPoint).filter(Boolean);if(!points.length||!mainMap)return;
      const {left,top,bottom}=mapInsets(),size=mainMap.getSize(),bounds=L.latLngBounds(points.map(p=>[p.lat,p.lng]));
      // 写真は場所の点から右上に出るので、上と右を広めに空ける。画面が低くて余白が取れないときは、余白なしで合わせる
      const roomy=size.y-top-bottom>160&&size.x-left>160;
      mainMap.fitBounds(bounds,{maxZoom:14,...(roomy?{paddingTopLeft:[left+20,top+60],paddingBottomRight:[70,bottom+20]}:{})});
    });
  }
  async function syncCommunity(){
    if(!communitySession?.communityMember)return setServerMessage('コミュニティに参加すると共有記録を同期できます。');
    const button=$('#server-sync');if(button.disabled||syncRunning)return;setButtonLoading(button,true,'同期しています…');syncRunning=true;syncFailed=false;renderSyncBanner();
    const accountId=communitySession.accountId,key='sync-cursor-'+accountId,since=Number(await dbGet(key).catch(()=>0))||0;
    let offset=0,serverTime=0,visibleIds=null,changed=0,photosDownloaded=0;
    const failures=[];
    $('#sync-status').textContent='新しい共有記録を確認しています…';
    try{
      await refreshCommunityMembers().catch(()=>{});
      separateSharedGroups();
      let page;
      do{
        page=await serverRequest('/api/v1/observations?limit=200&offset='+offset+'&since='+since);
        if(!offset){serverTime=Number(page.serverTime)||0;visibleIds=Array.isArray(page.visibleIds)?new Set(page.visibleIds):null;}
        for(const remote of page.observations||[]){
          mergeRemoteGroups(remote);
          const prior=observations.find(o=>o.id===remote.id),cached=prior?observationPhotos(prior):[];
          const urls=(remote.photoUrls?.length?remote.photoUrls:[remote.photoUrl]).slice(0,4),revision=Number(remote.updatedAt)||0,photos=[];
          let photoFailed=false;
          for(let index=0;index<urls.length;index++){
            let photo=cached[index]||null;
            if(!(revision>0&&prior?.remoteUpdatedAt===revision&&photo instanceof Blob)){
              try{
                const result=await piFetch(urls[index]);if(!result.ok)throw new Error('写真の取得に失敗しました（'+result.status+'）');
                const downloaded=await result.blob();if(!downloaded.size||!downloaded.type.startsWith('image/'))throw new Error('写真データの形式が正しくありません');
                photo=downloaded;photosDownloaded++;
              }catch(error){photoFailed=true;failures.push((remote.name||'名前未設定')+' 写真'+(index+1)+'：'+error.message);}
            }
            photos.push(photo);
          }
          const tags=[];for(const[groupId,names]of Object.entries(remote.tagValues||{}))for(const name of names||[])tags.push({groupId,name});
          const keepExact=!!(remote.locationPrivate&&prior?.locationPrivate&&remote.owner?.accountId===accountId);
          const item={...(prior||{}),id:remote.id,name:remote.name,photo:photos[0],photos,date:remote.dateMillis,postedAt:remote.createdAt||prior?.postedAt||remote.dateMillis,likeCount:remote.likeCount||0,likedByMe:!!remote.likedByMe,oshi:'oshi' in remote?!!remote.oshi:!!prior?.oshi,lat:keepExact?prior.lat:remote.latitude,lng:keepExact?prior.lng:remote.longitude,locationPrivate:!!remote.locationPrivate,prefecture:remote.prefecture||'',place:keepExact?prior.place:remote.place||'',comment:remote.comment||'',category:categoryLabel(remote.category),species:remote.species||'',scientificName:remote.speciesScientificName||'',speciesRelation:relationCode(remote.speciesRelation),genus:remote.genus||'',family:remote.family||'',order:remote.order||'',tags,mapId:prior?.mapId||'japan',isShared:!!remote.shared,owner:remote.owner,localAccountId:remote.owner?.accountId||accountId,remoteUpdatedAt:photoFailed?0:revision};
          delete item._url;await dbPutObservation(item);
          const ix=observations.findIndex(o=>o.id===item.id);if(ix<0)observations.push(item);else observations[ix]=item;
          changed++;
        }
        offset+=(page.observations||[]).length;
        $('#sync-status').textContent='同期中：'+changed+'件を確認・写真'+photosDownloaded+'枚を取得';
      }while((page.observations||[]).length===200);
      if(visibleIds)for(const item of observations.filter(o=>o.owner?.accountId&&!visibleIds.has(o.id))){await dbDeleteObservation(item.id);observations=observations.filter(o=>o.id!==item.id);}
      if(serverTime&&!failures.length)await dbSet(key,serverTime);
      await dbSet('sync-status-'+accountId,{at:Date.now(),records:changed,photos:photosDownloaded,failures:failures.length});
      await dbSet('groups',groups);await dbSet('shared-groups',sharedGroups);renderCustomFilters();renderSharingFilters();renderMapPins();renderBook();await refreshGuideReactions();await renderSyncStatus();
      sharedUpdates={count:0,more:false,deleted:0};if(syncAuto&&changed)notify('みんなの共有記録を読み込みました');
      setServerMessage('同期完了：更新'+changed+'件・写真'+photosDownloaded+'枚'+(failures.length?'。未取得の写真は次回再試行します。':''));
      if(failures.length)showModal('同期できなかった写真','<p>ほかの記録は同期しました。通信が復旧したら、もう一度同期してください。</p><ul>'+failures.map(message=>'<li>'+esc(message)+'</li>').join('')+'</ul>');
    }catch(error){syncFailed=true;$('#sync-status').textContent='同期に失敗しました。もう一度「共有記録を同期」を押してください。';setServerMessage(error.message||'同期できませんでした');}
    finally{setButtonLoading(button,false);syncRunning=false;lastUpdateCheck=Date.now();renderSyncBanner();}
  }
  async function refreshCommunityMembers(){await refreshCommunitySettings();
    if(!communitySession?.communityMember){communityMembers=[];renderCommunity();renderAvatarState();return;}
    let response=await serverRequest('/api/v1/community/members');
    const own=response.members?.find(m=>m.accountId===communitySession.accountId);
    if(profile?.avatar&&own&&!own.avatarUrl){
      try{await uploadAvatar(profile.avatar);response=await serverRequest('/api/v1/community/members');}
      catch(error){setServerMessage(`端末内のアイコンを共有できませんでした：${error.message}`);}
    }
    const previous=new Map(communityMembers.map(m=>[m.accountId,m]));
    communityMembers=await Promise.all((response.members||[]).map(async member=>{
      let avatarDataUrl='',avatarError='';const old=previous.get(member.accountId);
      if(member.avatarUrl&&old?.avatarUpdatedAt===member.avatarUpdatedAt)avatarDataUrl=old.avatarDataUrl||'';
      if(member.avatarUrl&&!avatarDataUrl&&member.avatarUrl.startsWith('/api/v1/community/members/')&&!member.avatarUrl.includes('..')){
        try{const r=await piFetch(member.avatarUrl);if(!r.ok)throw new Error(`HTTP ${r.status}`);avatarDataUrl=await blobToDataUrl(await r.blob());}
        catch(error){avatarError=error.message||'アイコンを取得できませんでした';}
      }
      return{...member,avatarDataUrl,avatarError};
    }));
    await dbSet('community-members',communityMembers);renderSharingFilters();renderCommunity();renderAvatarState();renderMapPins();renderBook();
  }
  function ownerFor(o){return communityMembers.find(m=>m.accountId===o.owner?.accountId)||o.owner||null;}
  function avatarBadge(o,extra=''){if(!o.isShared||!o.owner?.accountId)return '';const owner=ownerFor(o),label=owner?.displayName||owner?.loginName||'共有者';return `<button type="button" data-profile="${esc(o.owner.accountId)}" class="owner-avatar ${extra}" title="${esc(label)}" aria-label="${esc(label)}のプロフィール">${owner?.avatarDataUrl?`<img src="${esc(owner.avatarDataUrl)}" alt="">`:esc(label.slice(0,1).toUpperCase())}</button>`;}
  function sharingOwners(){const known=new Map(communityMembers.map(m=>[m.accountId,m.displayName||m.loginName]));for(const o of observations)if(o.isShared&&o.owner?.accountId&&!known.has(o.owner.accountId))known.set(o.owner.accountId,o.owner.displayName||o.owner.loginName||o.owner.accountId);return [...known];}
  function renderSharingFilters(){const options=sharingOwners().map(([id,name])=>`<button class="filter-chip ${activeShareOwners.has(id)?'active':''}" data-share-owner="${esc(id)}">${esc(name)}</button>`).join('');$('#book-share-filters').innerHTML=options?`<div class="custom-filter-row"><span>共有</span><div class="chip-row">${options}</div></div>`:'';renderMapFilters();}
  let communitySettings=null;
  async function refreshCommunitySettings(){
    const panel=$('#community-settings'),admin=$('#community-admin-settings');
    panel.hidden=true;admin.hidden=true;
    if(!communitySession?.communityMember){communitySettings=null;return;}
    const accountId=communitySession.accountId,token=communitySession.token;
    const result=await serverRequest('/api/v1/community');
    if(communitySession?.accountId!==accountId||communitySession?.token!==token)return;
    communitySettings={...result.community,accountId};
    $('#community-name').textContent=communitySettings.name;
    $('#community-name-input').value=communitySettings.name;
    panel.hidden=false;admin.hidden=!communitySettings.isAdmin;
  }
  async function renameCommunity(){
    const name=$('#community-name-input').value.trim(),button=$('#save-community-name');
    if(!name||name.length>60)return notify('コミュニティ名は1〜60文字で入力してください');
    setButtonLoading(button,true,'変更しています…');const accountId=communitySession?.accountId,token=communitySession?.token;
    try{
      const result=await serverRequest('/api/v1/community',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name})});
      if(communitySession?.accountId!==accountId||communitySession?.token!==token)return;
      communitySettings={...result.community,accountId};$('#community-name').textContent=communitySettings.name;$('#community-name-input').value=communitySettings.name;
      notify('コミュニティ名を変更しました');
    }catch(error){notify(error.message);}
    finally{setButtonLoading(button,false);}
  }
  function renderCommunity(){const root=$('#community-members');renderCommunitySession();if(!communitySession){root.innerHTML='<p class="account-note">アカウントにログインしてください。</p>';return;}if(!communitySession.communityMember){root.innerHTML='<p class="account-note">参加前でも地図と図鑑を利用できます。</p>';return;}root.innerHTML=communityMembers.length?communityMembers.map(m=>`<article class="community-member"><button type="button" class="member-avatar" data-profile="${esc(m.accountId)}" aria-label="${esc(m.displayName||m.loginName)}のプロフィール">${m.avatarDataUrl?`<img src="${m.avatarDataUrl}" alt="">`:esc((m.displayName||m.loginName||'?').slice(0,1).toUpperCase())}</button><div><strong>${esc(m.displayName||m.loginName)}</strong><small>アカウントID：${esc(m.accountId)}</small>${m.avatarUrl&&!m.avatarDataUrl?'<small>アイコンを読み込めませんでした</small>':''}<p>${esc(m.message||'ひとことはまだありません')}</p></div></article>`).join(''):'<p class="account-note">メンバー情報を読み込んでいます。更新を押してください。</p>';}
  function resizeAvatar(source){return new Promise((resolve,reject)=>{const url=URL.createObjectURL(source),image=new Image();image.onload=()=>{const side=Math.min(image.naturalWidth,image.naturalHeight),canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;canvas.getContext('2d').drawImage(image,(image.naturalWidth-side)/2,(image.naturalHeight-side)/2,side,side,0,0,256,256);URL.revokeObjectURL(url);canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('アイコンを処理できませんでした')),'image/jpeg',.82);};image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('アイコンを読み込めませんでした'));};image.src=url;});}
  async function uploadAvatar(source){if(!communitySession)throw new Error('アカウントにログインしてください');const blob=source instanceof Blob?source:await(await fetch(source)).blob();const compact=await resizeAvatar(blob),form=new FormData();form.append('avatar',compact,'avatar.jpg');const upload=await piFetch('/api/v1/account/me/avatar',{method:'PUT',body:form});const result=await upload.json().catch(()=>({}));if(!upload.ok)throw new Error(result.error||`アイコンの保存に失敗しました（${upload.status}）`);if(!result.account?.avatarUrl)throw new Error('サーバーがアイコンの保存を確認できませんでした');const response=await serverRequest('/api/v1/account/me/avatar-updated',{method:'POST'});return response.account;}
  function switchView(id){if(!communitySession&&id!=='account-view')id='account-view';currentView=id;document.body.classList.toggle('map-mode',id==='map-view');placeSyncBanner(id);$$('.view').forEach(v=>v.classList.toggle('active',v.id===id));$$('.nav-item').forEach(b=>b.classList.toggle('selected',b.dataset.view===id));if(id==='map-view'){setTimeout(()=>mainMap?.invalidateSize(),80);refreshGuideReactions();loadSurveyMapSpots();}if(id==='book-view'){renderBook();refreshGuideReactions();}if(id==='account-view')renderAccount();if(id==='calendar-view')renderCalendar();if(id==='survey-view')renderSurvey();revealNavItem(id);if(id==='community-view'){renderCommunity();if(communitySession?.communityMember)refreshCommunityMembers().catch(e=>notify(e.message||'メンバーを取得できませんでした'));}renderSyncBanner();if(id==='map-view'||id==='book-view')checkForSharedUpdates();}
  // 地図の絞り込み（Android版と同じ作り）：上の列で絞り込みの種類を選び、選んだ種類のタグの列だけを出す
  const FILTER_GROUPS_KEY='biodiary-map-filter-groups';
  const selectedFilterGroups=(()=>{try{const saved=JSON.parse(localStorage.getItem(FILTER_GROUPS_KEY)||'null');if(Array.isArray(saved))return new Set(saved.map(String));}catch{}return new Set(['season','time']);})();
  function saveSelectedFilterGroups(){try{localStorage.setItem(FILTER_GROUPS_KEY,JSON.stringify([...selectedFilterGroups]));}catch{}}
  const seasonRange=s=>`${s.months[0]+1}–${s.months[s.months.length-1]+1}月`;
  function filterGroupDefinitions(){
    const years=[...new Set(observations.map(o=>new Date(o.date).getFullYear()))].filter(Number.isFinite).sort((a,b)=>b-a);
    const months=[...new Set(observations.map(o=>new Date(o.date).getMonth()+1))].filter(Number.isFinite).sort((a,b)=>a-b);
    const categories=new Set(observations.map(o=>o.category));
    return [
      {key:'season',name:'季節',values:SEASONS.map(s=>[s.name,`${s.name} ${seasonRange(s)}`,s.color])},
      {key:'year',name:'撮影年',values:years.map(v=>[String(v),`${v}年`,'#6D9FBF'])},
      {key:'category',name:'ジャンル',values:CATEGORIES.filter(c=>categories.has(c)).map(c=>[c,c,(CATEGORY_BY_NAME.get(c)||FALLBACK_CATEGORY).color])},
      {key:'month',name:'月',values:months.map(v=>[String(v),`${v}月`,'#81947E'])},
      {key:'time',name:'時間帯',values:SHARED.timeBands.map(t=>[t.label,t.label,t.color])},
      {key:'likes',name:'いいね',values:[['mine','自分がいいねした投稿','#D9D917']]},
      {key:'share',name:'共有',values:sharingOwners().map(([id,name])=>[id,name,'#91BDF0'])},
      ...groups.map(g=>({key:'tag:'+g.id,name:g.name,group:g,values:g.tags.map(t=>[t.name,t.name,safeColor(t.colorHex)])})),
    ];
  }
  function activeFilterValues(key){if(key==='season')return activeSeasons;if(key==='share')return activeShareOwners;if(key.startsWith('tag:'))return new Set(activeTags[key.slice(4)]||[]);return new Set(activeBuiltinTags[key]||[]);}
  function toggleFilterValue(key,value){if(key==='creature'){mapCreature=null;return;}const values=activeFilterValues(key);values.has(value)?values.delete(value):values.add(value);if(key==='season'||key==='share')return;const tag=key.startsWith('tag:'),bucket=tag?activeTags:activeBuiltinTags,id=tag?key.slice(4):key;if(values.size)bucket[id]=[...values];else delete bucket[id];}
  const filterGroupOn=key=>selectedFilterGroups.has(key);
  // 横にスクロールできるボタンの列は、続きがある側の端をぼかす
  // 絞り込みの各行：はみ出す行には「すべて表示」を出し、押すと折り返して全部を表示する
  const expandedFilterRows=new Set();
  function updateChipFade(row){const expanded=row.classList.contains('expanded'),max=expanded?0:row.scrollWidth-row.clientWidth;row.classList.toggle('fade-right',max>1&&row.scrollLeft<max-1);row.classList.toggle('fade-left',max>1&&row.scrollLeft>1);const toggle=row.parentElement?.querySelector(':scope>.row-toggle');if(toggle)toggle.hidden=!(expanded||max>1);}
  function toggleFilterRow(key){expandedFilterRows.has(key)?expandedFilterRows.delete(key):expandedFilterRows.add(key);const row=$$('.chip-row[data-row-key]').find(item=>item.dataset.rowKey===key),toggle=row?.parentElement.querySelector(':scope>.row-toggle');if(!row||!toggle)return;const open=expandedFilterRows.has(key);row.classList.toggle('expanded',open);if(!open)row.scrollLeft=0;toggle.textContent=open?'閉じる':'すべて表示';toggle.setAttribute('aria-expanded',String(open));updateChipFade(row);}
  function renderMapFilters(){
    const bar=$('#filter-groups'),panel=$('#map-filters');if(!bar||!panel)return;
    const defs=filterGroupDefinitions(),scroll=bar.scrollLeft;
    bar.innerHTML=defs.map(d=>{const on=filterGroupOn(d.key);return `<span class="filter-group-item"><button type="button" class="filter-group-chip ${on?'active':''}" data-filter-group-toggle="${esc(d.key)}" aria-pressed="${on}">${esc(d.name)}</button>${d.group?`<button type="button" class="filter-group-delete" data-delete-group="${esc(d.group.id)}" aria-label="${esc(d.group.name)}を削除">×</button>`:''}</span>`;}).join('');
    bar.scrollLeft=scroll;
    panel.innerHTML=defs.filter(d=>filterGroupOn(d.key)).map(d=>{const active=activeFilterValues(d.key);
      const chips=`<div class="chip-row">${d.values.map(([value,label,color])=>`<button type="button" class="filter-chip map-filter-chip ${active.has(value)?'active':''}" style="--tag-color:${esc(color)}" data-filter-key="${esc(d.key)}" data-filter-value="${esc(value)}" aria-pressed="${active.has(value)}">${esc(label)}</button>`).join('')}</div>`;
      const row=`<div class="custom-filter-row map-filter-row"><span>${esc(d.name)}</span>${chips}${d.group?`<button type="button" class="filter-tag-manage" data-edit-group="${esc(d.group.id)}" aria-label="${esc(d.group.name)}のタグ管理">タグ管理</button>`:''}</div>`;
      return row+(d.group&&!d.values.length?'<p class="filter-empty map-filter-empty-row">このグループにはまだタグがありません</p>':'');}).join('');
    requestAnimationFrame(()=>$$('.chip-row').forEach(updateChipFade));
  }
  function renderSeasons(){renderMapFilters();}
  function renderBuiltInFilters(){renderMapFilters();}
  function renderCustomFilters(){renderMapFilters();}
  function matchesBuiltInTag(o,group,tag){return group==='year'?String(new Date(o.date).getFullYear())===tag:group==='category'?o.category===tag:group==='month'?String(new Date(o.date).getMonth()+1)===tag:group==='time'?timeBandFor(o.date)===tag:group==='likes'?tag==='mine'&&!!o.isShared&&!!o.likedByMe:true;}
  // 地図の検索で選んだ生きもの。key は1種類（図鑑と同じまとめ方）、query は名前・学名・属・科に含むもの
  let mapCreature=null;
  const mapCreatureKey=o=>o.instant?'':normalizeCreatureName(bookLabel(o));
  const mapCreatureMatches=o=>!mapCreature||!!mapCreatureKey(o)&&(mapCreature.key?mapCreatureKey(o)===mapCreature.key:creatureMatches(o,mapCreature.query));
  function mapMatches(o){return mapCreatureMatches(o)&&mapMatchesFilters(o);}
  function mapMatchesFilters(o){if(filterGroupOn('season')&&activeSeasons.size&&!activeSeasons.has(seasonFor(o.date).name))return false;if(!Object.entries(activeBuiltinTags).every(([group,tags])=>!filterGroupOn(group)||!tags.length||tags.some(tag=>matchesBuiltInTag(o,group,tag))))return false;if(filterGroupOn('share')&&activeShareOwners.size&&(!o.isShared||!activeShareOwners.has(o.owner?.accountId)))return false;return Object.entries(activeTags).every(([group,tags])=>!filterGroupOn('tag:'+group)||!tags.length||tags.some(name=>(o.tags||[]).some(t=>t.groupId===group&&t.name===name)));}
  function showObservationOnMap(o){
    const point=mapPoint(o);
    if(!point){notify('位置情報がありません。記録を編集して場所を指定してください。');return;}
    if(!mapCreatureMatches(o))mapCreature=null;
    if(activeSeasons.size&&!activeSeasons.has(seasonFor(o.date).name))activeSeasons.clear();
    activeBuiltinTags=Object.fromEntries(Object.entries(activeBuiltinTags).filter(([group,tags])=>!tags.length||tags.some(tag=>matchesBuiltInTag(o,group,tag))));
    activeTags=Object.fromEntries(Object.entries(activeTags).filter(([group,tags])=>!tags.length||tags.some(name=>(o.tags||[]).some(t=>t.groupId===group&&t.name===name))));
    if(activeShareOwners.size&&(!o.isShared||!activeShareOwners.has(o.owner?.accountId)))activeShareOwners.clear();
    closeModal();renderSeasons();renderBuiltInFilters();renderCustomFilters();renderSharingFilters();
    switchView('map-view');renderMapPins();
    requestAnimationFrame(()=>{if(currentView!=='map-view'||!mainMap)return;mainMap.invalidateSize();mainMap.setView([point.lat,point.lng],13);selectMapRecord(o.id,{pan:'focus'});});
  }
  const observationPhotos=o=>Array.isArray(o.photos)&&o.photos.length?o.photos.slice(0,4):[o.photo||null];
  const photoUrls=new WeakMap();
  function photoUrl(o){if(!(o.photo instanceof Blob))return '';let url=photoUrls.get(o.photo);if(!url){url=URL.createObjectURL(o.photo);photoUrls.set(o.photo,url);}return url;}
  function renderMapPins(){
    if(!mainMap)return;
    pinLayer.clearLayers();mapMarkers.clear();
    const matched=observations.filter(mapMatches),list=matched.filter(o=>mapPoint(o));
    // 250m 以内の記録は1つのピンにまとめる。写真はいいねの多いもの、同じなら新しいものを出し、右上に「+n」、左上に投稿した人のアイコンを並べる
    clusterMapRecords(list).forEach(({top,members})=>{
      const point=mapPoint(top),node=document.createElement('div');
      node.className='photo-pin';node.style.setProperty('--genre-color',categoryColor(top.category));
      node.innerHTML='<img alt="">'+clusterAvatars(top,members)+(members.length>1?`<span class="pin-count">+${members.length-1}</span>`:'');node.querySelector('img').src=photoUrl(top);
      const icon=L.divIcon({className:'',html:node.outerHTML,iconSize:[52,52],iconAnchor:[0,52]});
      const marker=L.marker([point.lat,point.lng],{icon,title:members.length>1?`${mapRecordName(top)} ほか${members.length-1}件`:mapRecordName(top)}).addTo(pinLayer).on('click',event=>{L.DomEvent.stopPropagation(event);selectMapRecord(top.id,{pan:'center'});});
      members.forEach(o=>mapMarkers.set(o.id,marker));
    });
    if(selectedMapId&&!list.some(o=>o.id===selectedMapId))selectedMapId='';
    highlightSelectedPin();renderMapSheet(matched,list);renderActiveFilters();
  }
  // ---- 下のメニュー：狭い画面では横に送れるようにし、隠れている側に矢印を出す ----
  function updateNavArrows(){const scroller=$('.nav-scroll');if(!scroller)return;const max=scroller.scrollWidth-scroller.clientWidth;$('.nav-arrow.left').hidden=scroller.scrollLeft<=2;$('.nav-arrow.right').hidden=scroller.scrollLeft>=max-2;}
  function initNavScroll(){const scroller=$('.nav-scroll');if(!scroller)return;scroller.addEventListener('scroll',updateNavArrows,{passive:true});window.addEventListener('resize',updateNavArrows);
    $('.nav-arrow.left').onclick=()=>scroller.scrollBy({left:-scroller.clientWidth*.6,behavior:'smooth'});$('.nav-arrow.right').onclick=()=>scroller.scrollBy({left:scroller.clientWidth*.6,behavior:'smooth'});requestAnimationFrame(updateNavArrows);}
  function revealNavItem(id){const scroller=$('.nav-scroll'),item=$(`.nav-item[data-view="${id}"]`);if(!scroller||!item)return;const left=item.offsetLeft-scroller.offsetLeft,right=left+item.offsetWidth;if(left<scroller.scrollLeft)scroller.scrollTo({left:left-24,behavior:'smooth'});else if(right>scroller.scrollLeft+scroller.clientWidth)scroller.scrollTo({left:right-scroller.clientWidth+24,behavior:'smooth'});requestAnimationFrame(updateNavArrows);}
  // ---- 生きものの名前でまとめる：種（和名）があれば和名、なければ名前。ひらがなとカタカナ、全角と半角、空白の有無は同じものとして扱う ----
  function normalizeCreatureName(value){return String(value||'').normalize('NFKC').replace(/[\s　]+/g,'').replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60)).toLowerCase();}
  const creatureLabel=o=>String(o.species||'').trim()||String(o.name||'').trim();
  // 図鑑と「同じ生きもの」：カレンダーと同じく和名→名前。どちらもなければ学名
  const bookLabel=o=>creatureLabel(o)||String(o.scientificName||'').trim();
  const mostUsedLabel=labels=>[...labels].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ja'))[0][0];
  const creatureKey=o=>o.instant?'':normalizeCreatureName(creatureLabel(o));
  // 生きものの名前で探す：名前・種（和名）・学名・属・科を、ひらがなとカタカナ・全角と半角の違いなしで比べる
  const creatureSearchText=o=>normalizeCreatureName([o.name,o.species,o.scientificName,o.genus,o.family].filter(Boolean).join(''));
  const creatureMatches=(o,q)=>!q||creatureSearchText(o).includes(q);
  // 同じ生きものの記録をまとめる。見出しには、いちばん多く使われている書き方を出す
  function groupByCreature(list){const groups=new Map();for(const o of list){const key=creatureKey(o);if(!key)continue;let g=groups.get(key);if(!g){g={key,labels:new Map(),records:[]};groups.set(key,g);}g.records.push(o);const label=creatureLabel(o);g.labels.set(label,(g.labels.get(label)||0)+1);}
    for(const g of groups.values())g.label=[...g.labels].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ja'))[0][0];return [...groups.values()];}
  // ---- カレンダー：初見日（その年に初めて見た日、去年との比べ）と出現暦（どの月に見られるか） ----
  let calendarScope='own',calendarYear=new Date().getFullYear(),calendarGridYears='all';
  const MONTH_LABELS=['1','2','3','4','5','6','7','8','9','10','11','12'];
  // 年をまたいで比べるため、月日だけを同じ年（うるう年の2000年）の日付にする
  const monthDayValue=t=>{const d=new Date(t);return Date.UTC(2000,d.getMonth(),d.getDate());};
  const recordYear=t=>new Date(t).getFullYear();
  const shortDate=t=>{const d=new Date(t);return `${d.getMonth()+1}/${d.getDate()}`;};
  function calendarRecords(){return observations.filter(o=>!o.instant&&Number(o.date)>0&&creatureKey(o)&&(calendarScope==='own'?isOwnObservation(o):o.isShared));}
  function firstRecordIn(group,year){let first=null;for(const o of group.records)if(recordYear(o.date)===year&&(!first||Number(o.date)<Number(first.date)))first=o;return first;}
  function initCalendar(){
    $$('[data-calendar-scope]').forEach(b=>b.onclick=()=>{calendarScope=b.dataset.calendarScope;$$('[data-calendar-scope]').forEach(x=>{x.classList.toggle('active',x===b);x.setAttribute('aria-pressed',String(x===b));});renderCalendar();});
    $('#calendar-search').oninput=renderCalendar;
    $('#calendar-prev').onclick=()=>{calendarYear--;renderCalendar();};$('#calendar-next').onclick=()=>{calendarYear++;renderCalendar();};
  }
  function firstSightingRow(group,current,previous,isNew){
    let compare;
    if(current&&previous){const diff=Math.round((monthDayValue(current.date)-monthDayValue(previous.date))/86400000);compare=diff===0?'<span class="cal-same">去年と同じ日</span>':diff<0?`<span class="cal-early">${-diff}日早い</span>`:`<span class="cal-late">${diff}日遅い</span>`;}
    else if(current)compare=isNew?'<span class="cal-new">初めての記録</span>':'<span class="cal-muted">去年は記録なし</span>';
    else compare='<span class="cal-muted">今年はまだ</span>';
    const open=(current||previous).id;
    return `<button type="button" class="cal-row" data-open="${esc(open)}"><strong>${esc(group.label)}</strong><span class="cal-date">${current?shortDate(current.date):'—'}</span><span class="cal-date cal-prev">${previous?shortDate(previous.date):'—'}</span><span class="cal-compare">${compare}</span></button>`;
  }
  function renderCalendar(){
    const root=$('#calendar-content');if(!root)return;
    const thisYear=new Date().getFullYear();if(calendarYear>thisYear)calendarYear=thisYear;
    $('#calendar-year-label').textContent=calendarYear+'年';$('#calendar-next').disabled=calendarYear>=thisYear;
    const query=normalizeCreatureName($('#calendar-search')?.value||''),all=groupByCreature(calendarRecords()),groups=query?all.filter(g=>g.records.some(o=>creatureMatches(o,query))):all;
    if(query&&all.length&&!groups.length){root.innerHTML='<div class="empty-state">その名前の生きものは見つかりませんでした。</div>';return;}
    if(!groups.length){root.innerHTML=`<div class="empty-state">${calendarScope==='own'?'名前の入った自分の記録がまだありません。':'共有された記録がまだありません。'}</div>`;return;}
    const rows=groups.map(g=>({g,current:firstRecordIn(g,calendarYear),previous:firstRecordIn(g,calendarYear-1),isNew:!g.records.some(o=>recordYear(o.date)<calendarYear)}));
    const seen=rows.filter(r=>r.current).sort((a,b)=>monthDayValue(a.current.date)-monthDayValue(b.current.date)||a.g.label.localeCompare(b.g.label,'ja'));
    const notYet=rows.filter(r=>!r.current&&r.previous).sort((a,b)=>monthDayValue(a.previous.date)-monthDayValue(b.previous.date));
    const head=`<div class="cal-row cal-head" aria-hidden="true"><span>生きもの</span><span class="cal-date">${calendarYear}年</span><span class="cal-date cal-prev">${calendarYear-1}年</span><span class="cal-compare">去年と比べて</span></div>`;
    const first=`<article class="profile-card calendar-card"><h2>初見日</h2><p class="account-note">その年に初めて記録した日です。押すとその記録を開きます。</p>${seen.length?head+seen.map(r=>firstSightingRow(r.g,r.current,r.previous,r.isNew)).join(''):`<p class="account-note">${calendarYear}年の記録はまだありません。</p>`}${notYet.length?`<h3 class="cal-subhead">去年は見られて、${calendarYear}年はまだ</h3>${notYet.map(r=>firstSightingRow(r.g,null,r.previous,false)).join('')}`:''}</article>`;
    // 出現暦：月ごとの記録の数。すべての年をまとめるか、選んだ年だけにするかを選べる
    const gridRows=groups.map(g=>{const counts=Array(12).fill(0);g.records.forEach(o=>{if(calendarGridYears==='all'||recordYear(o.date)===calendarYear)counts[new Date(o.date).getMonth()]++;});return{g,counts};}).filter(r=>r.counts.some(Boolean))
      .sort((a,b)=>a.counts.findIndex(Boolean)-b.counts.findIndex(Boolean)||b.counts.reduce((x,y)=>x+y)-a.counts.reduce((x,y)=>x+y)||a.g.label.localeCompare(b.g.label,'ja'));
    const nowMonth=calendarYear===thisYear||calendarGridYears==='all'?new Date().getMonth():-1;
    const level=n=>n===0?0:n===1?1:n<=3?2:3;
    const grid=`<article class="profile-card calendar-card"><div class="settings-title"><h2>出現暦</h2><div class="segmented small" role="group" aria-label="出現暦に使う年"><button type="button" data-grid-years="all" class="${calendarGridYears==='all'?'active':''}" aria-pressed="${calendarGridYears==='all'}">すべての年</button><button type="button" data-grid-years="year" class="${calendarGridYears==='year'?'active':''}" aria-pressed="${calendarGridYears==='year'}">${calendarYear}年</button></div></div><p class="account-note">記録のあった月に色を付けています。色が濃いほど記録が多い月です。</p>
      ${gridRows.length?`<div class="phenology" role="table" aria-label="出現暦"><div class="ph-row ph-head" role="row"><span role="columnheader">生きもの</span>${MONTH_LABELS.map((m,i)=>`<span role="columnheader" class="${i===nowMonth?'now':''}">${m}</span>`).join('')}</div>${gridRows.map(({g,counts})=>`<div class="ph-row" role="row"><span role="rowheader" title="${esc(g.label)}">${esc(g.label)}</span>${counts.map((n,i)=>`<span role="cell" class="ph-cell lv${level(n)}${i===nowMonth?' now':''}" title="${i+1}月：${n}件" aria-label="${i+1}月 ${n}件"></span>`).join('')}</div>`).join('')}</div>`:`<p class="account-note">${calendarYear}年の記録はまだありません。</p>`}</article>`;
    root.innerHTML=first+grid;
    root.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>showObservation(b.dataset.open));
    root.querySelectorAll('[data-grid-years]').forEach(b=>b.onclick=()=>{calendarGridYears=b.dataset.gridYears;renderCalendar();});
  }
  // ---- 調査（定点調査）：地点を作り、記録を手で入れて、年×月の表で移り変わりを見る。地点はサーバーに保存する ----
  let surveySpots=[],surveyAccount='',surveyLoaded=false,surveyLoading=null,surveyOpenId='';
  const surveyCacheKey=()=>'biodiary-survey-spots-'+(communitySession?.accountId||'');
  const surveyDate=t=>{const d=new Date(t);return `${d.getFullYear()}年${d.getMonth()+1}月${d.getDate()}日`;};
  // 地点が変わったら（読み込み・作成・編集・削除・記録の出し入れ）、端末に残し、地図の地点の印も描き直す
  function saveSurveyCache(){try{localStorage.setItem(surveyCacheKey(),JSON.stringify(surveySpots));}catch{}renderSurveyMapSpots();}
  function upsertSurveySpot(spot){const i=surveySpots.findIndex(s=>s.id===spot.id);if(i>=0)surveySpots[i]=spot;else surveySpots.push(spot);saveSurveyCache();}
  // 地点の一覧を読む。読めないときは、前に読んだもの（端末に残したもの）を出す
  function ensureSurveySpots(){
    const account=communitySession?.accountId||'';
    if(surveyAccount!==account){surveyAccount=account;surveyLoaded=false;surveyOpenId='';try{surveySpots=JSON.parse(localStorage.getItem(surveyCacheKey())||'[]')||[];}catch{surveySpots=[];}renderSurveyMapSpots();}
    if(surveyLoaded)return Promise.resolve();
    if(!surveyLoading)surveyLoading=serverRequest('/api/v1/survey-spots').then(body=>{surveySpots=Array.isArray(body.spots)?body.spots:[];surveyLoaded=true;saveSurveyCache();}).finally(()=>{surveyLoading=null;});
    return surveyLoading;
  }
  function spotRecords(spot){const ids=new Set(spot.observationIds||[]);return observations.filter(o=>ids.has(o.id)).sort((a,b)=>Number(a.date)-Number(b.date));}
  // ---- 地点の共有：作った人がコミュニティのメンバーを招待し、メンバーは自分の記録を入れられる（小さなグループ） ----
  // 前の版で端末に残した地点には isOwner がないので、自分の地点として扱う
  const spotIsOwner=spot=>spot.isOwner!==false;
  const spotShared=spot=>!spotIsOwner(spot)||(spot.members||[]).length>0;
  const spotOwnerName=spot=>spot.owner?.displayName||spot.owner?.loginName||'作った人';
  // 作った人はどの記録でも外せる。メンバーは自分の入れた記録だけ
  const canRemoveFromSpot=(spot,id)=>spotIsOwner(spot)||spot.addedBy?.[id]===communitySession?.accountId;
  function spotPerson(person){const known=communityMembers.find(m=>m.accountId===person?.accountId);return {...(person||{}),...(known||{}),name:known?.displayName||person?.displayName||person?.loginName||'メンバー'};}
  function spotAvatar(person){const p=spotPerson(person);return `<span class="member-avatar survey-avatar" title="${esc(p.name)}">${p.avatarDataUrl?`<img src="${esc(p.avatarDataUrl)}" alt="">`:esc(p.name.slice(0,1).toUpperCase())}</span>`;}
  function spotShareLine(spot){if(!spotShared(spot))return '';const count=(spot.members||[]).length+1;return spotIsOwner(spot)?`共有中 · ${count}人`:`${spotOwnerName(spot)}さんの地点 · ${count}人`;}
  // メンバーのいる地点に入れる前に、まだ共有していない自分の記録を共有する（ほかのメンバーにも見えるように）
  async function shareRecordsForSurvey(list){
    const member=communityMembers.find(m=>m.accountId===communitySession.accountId);
    for(const o of list){if(o.isShared)continue;await uploadObservation({...o,isShared:true},!!o.owner?.accountId);o.isShared=true;o.owner={accountId:communitySession.accountId,displayName:communitySession.displayName,loginName:member?.loginName||communitySession.displayName};await dbPutObservation(o);}
    renderSharingFilters();renderMapPins();renderBook();
  }
  // 共有していない記録があれば確かめて共有する。やめたら false
  async function confirmShareForSurvey(spot,list){
    const unshared=list.filter(o=>!o.isShared);if(!spotShared(spot)||!unshared.length)return true;
    if(!communitySession?.communityMember){notify('共有するにはコミュニティへの参加が必要です');return false;}
    if(!confirm(`「${spot.name}」はメンバーと共有している地点です。まだ共有していない記録が${unshared.length}件あります。コミュニティに共有してから入れますか？`))return false;
    await shareRecordsForSurvey(unshared);return true;
  }
  async function surveyMemberRequest(spot,accountId,method){const body=await serverRequest(`/api/v1/survey-spots/${encodeURIComponent(spot.id)}/members/${encodeURIComponent(accountId)}`,{method});if(body.spot)upsertSurveySpot(body.spot);return body;}
  // メンバーの一覧。作った人は招待・外す、メンバーは抜ける
  function openSurveyMembers(spot){
    const draw=()=>{spot=surveySpots.find(s=>s.id===spot.id)||spot;const owner=spotIsOwner(spot),inSpot=new Set([spot.owner?.accountId,...(spot.members||[]).map(m=>m.accountId)]);
      const candidates=owner?communityMembers.filter(m=>m.accountId&&m.accountId!==communitySession.accountId&&!inSpot.has(m.accountId)):[];
      const unshared=owner?spotRecords(spot).filter(o=>isOwnObservation(o)&&!o.isShared&&!o.instant):[];
      const row=(person,label,action)=>`<div class="survey-member">${spotAvatar(person)}<span><strong>${esc(spotPerson(person).name)}</strong>${label?`<small>${esc(label)}</small>`:''}</span>${action||''}</div>`;
      showModal('地点のメンバー',`<p class="account-note">${owner?'招待したメンバーは、この地点の表と一覧を見て、自分の記録を入れられます。地点の名前・位置の変更と削除は、作った人だけができます。':`この地点は${esc(spotOwnerName(spot))}さんが作りました。メンバーは自分の記録を入れられます。`}</p>
        <div class="survey-member-list">${row(spot.owner||{accountId:communitySession.accountId,displayName:communitySession.displayName},'作った人')}${(spot.members||[]).map(m=>row(m,m.accountId===communitySession.accountId?'自分':'',owner?`<button type="button" class="quiet-button" data-remove-member="${esc(m.accountId)}">外す</button>`:'')).join('')}</div>
        ${owner&&unshared.length&&(spot.members||[]).length?`<p class="account-note survey-unshared">共有していない記録が${unshared.length}件あり、メンバーには見えません。<button type="button" id="survey-share-unshared" class="quiet-button">まとめて共有する</button></p>`:''}
        ${owner?`<h3 class="survey-invite-title">招待する</h3>${communitySession?.communityMember?(candidates.length?`<div class="survey-member-list">${candidates.map(m=>row(m,'',`<button type="button" class="secondary-button" data-invite="${esc(m.accountId)}">招待</button>`)).join('')}</div>`:'<p class="account-note">招待できるメンバーがいません。</p>'):'<p class="account-note">招待するにはコミュニティへの参加が必要です。</p>'}`
          :'<div class="modal-actions"><button type="button" id="survey-leave" class="secondary-full survey-leave">この地点から抜ける</button></div>'}`);
      $$('#modal-root [data-invite]').forEach(b=>b.onclick=async()=>{setButtonLoading(b,true,'招待しています…');try{await surveyMemberRequest(spot,b.dataset.invite,'PUT');notify(`${spotPerson({accountId:b.dataset.invite}).name}さんを招待しました`);draw();if(currentView==='survey-view')renderSurvey();}catch(error){setButtonLoading(b,false);notify(error.message||'招待できませんでした');}});
      $$('#modal-root [data-remove-member]').forEach(b=>b.onclick=async()=>{const name=spotPerson({accountId:b.dataset.removeMember}).name;if(!confirm(`${name}さんをこの地点のメンバーから外しますか？その人が入れた記録も地点から外れます（記録そのものは消えません）。`))return;b.disabled=true;try{await surveyMemberRequest(spot,b.dataset.removeMember,'DELETE');notify(`${name}さんを外しました`);draw();if(currentView==='survey-view')renderSurvey();}catch(error){b.disabled=false;notify(error.message||'外せませんでした');}});
      const share=$('#survey-share-unshared');if(share)share.onclick=async()=>{setButtonLoading(share,true,'共有しています…');try{await shareRecordsForSurvey(unshared);notify(unshared.length+'件を共有しました');draw();}catch(error){setButtonLoading(share,false);notify(error.message||'共有できませんでした');}};
      const leave=$('#survey-leave');if(leave)leave.onclick=async()=>{if(!confirm(`「${spot.name}」から抜けますか？自分が入れた記録も地点から外れます（記録そのものは消えません）。`))return;setButtonLoading(leave,true,'抜けています…');
        try{await surveyMemberRequest(spot,communitySession.accountId,'DELETE');surveySpots=surveySpots.filter(s=>s.id!==spot.id);saveSurveyCache();closeModal();notify(`「${spot.name}」から抜けました`);if(surveyOpenId===spot.id)closeSurveySpot();else if(currentView==='survey-view')renderSurvey();}
        catch(error){setButtonLoading(leave,false);notify(error.message||'抜けられませんでした');}};};
    draw();
  }
  function renderSurvey(){
    const root=$('#survey-content');if(!root||!communitySession)return;
    const waiting=!surveyLoaded;
    ensureSurveySpots().then(()=>{if(waiting&&currentView==='survey-view')renderSurvey();}).catch(error=>{if(waiting&&currentView==='survey-view'){notify(error.message||'地点を読み込めませんでした');renderSurveyNow(root,error.message||'地点を読み込めませんでした');}});
    renderSurveyNow(root,'');
  }
  function renderSurveyNow(root,error){const spot=surveySpots.find(s=>s.id===surveyOpenId);if(spot)renderSurveySpot(root,spot);else{surveyOpenId='';renderSurveyList(root,error);}}
  function renderSurveyList(root,error){
    root.innerHTML=`<div class="section-heading"><div><p class="eyebrow">SURVEY</p><h1>調査</h1></div><button type="button" id="survey-add" class="primary-button">＋ 地点を作る</button></div>
      <p class="book-hint">同じ場所で続けて記録する「定点調査」の地点です。地点を作って記録を入れると、年と月の表で移り変わりを見られます。記録の詳細の「調査の地点に入れる」からも入れられます。コミュニティのメンバーを地点に招待すると、いっしょに記録できます。</p>
      ${error?`<p class="account-note survey-error">${esc(error)}（端末に残っている地点を出しています）</p>`:''}
      ${surveySpots.length?`<div class="survey-list">${surveySpots.map(spot=>{const records=spotRecords(spot),last=records[records.length-1];return `<button type="button" class="survey-spot-card" data-spot="${esc(spot.id)}">${last?`<img src="${photoUrl(last)}" alt="">`:'<span class="survey-spot-empty" aria-hidden="true">◎</span>'}<span class="survey-spot-text"><strong>${esc(spot.name)}</strong><small>${records.length}件の記録${last?` · 最新 ${esc(surveyDate(last.date))}`:''}</small>${spotShared(spot)?`<small class="survey-share-line">${esc(spotShareLine(spot))}</small>`:''}${spot.memo?`<small class="survey-memo">${esc(spot.memo)}</small>`:''}</span><span class="survey-chevron" aria-hidden="true">›</span></button>`;}).join('')}</div>`
        :`<div class="empty-state">${surveyLoading?'地点を読み込んでいます…':'まだ地点がありません。「＋ 地点を作る」から始めましょう。'}</div>`}`;
    $('#survey-add').onclick=()=>editSurveySpot();
    root.querySelectorAll('[data-spot]').forEach(b=>b.onclick=()=>openSurveySpot(b.dataset.spot));
  }
  // 地点のページ：ブラウザの戻る（Android の戻る）でも一覧に戻れるよう、履歴に残す
  function openSurveySpot(id,replace=false){surveyOpenId=id;const state={...(history.state||{}),surveySpot:id};if(replace)history.replaceState(state,'');else history.pushState(state,'');renderSurvey();window.scrollTo({top:0});}
  function closeSurveySpot(){if(history.state?.surveySpot)history.back();else{surveyOpenId='';renderSurvey();}}
  function surveyPopState(event){const id=event.state?.surveySpot||'';if(currentView!=='survey-view'){surveyOpenId=id;return;}if(id===surveyOpenId)return;surveyOpenId=id;renderSurvey();}
  // 地点の記録を開くボタン。ほかのメンバーの記録には、記録した人の名前を添える
  const surveyRecordButton=o=>{const who=mapRecordOwner(o);return `<button type="button" class="survey-pick" data-open="${esc(o.id)}"><img src="${photoUrl(o)}" alt=""><span><strong>${esc(mapRecordName(o))}</strong><small>${esc(localDateTime(o.date))}${who?` · ${esc(who)}`:''}</small></span></button>`;};
  function renderSurveySpot(root,spot){
    const index=surveySpots.indexOf(spot),prev=surveySpots[index-1],next=surveySpots[index+1],records=spotRecords(spot);
    const now=new Date(),thisYear=now.getFullYear();
    const years=[...new Set([thisYear,...records.map(o=>recordYear(o.date))])].sort((a,b)=>b-a);
    const cells=new Map();records.forEach(o=>{const d=new Date(o.date),key=d.getFullYear()+'-'+d.getMonth();if(!cells.has(key))cells.set(key,[]);cells.get(key).push(o);});
    const cell=(y,m)=>{const items=cells.get(y+'-'+m);if(!items){const future=y>thisYear||(y===thisYear&&m>now.getMonth());return `<span class="sg-cell empty${future?' future':''}${y===thisYear&&m===now.getMonth()?' now':''}" aria-label="${y}年${m+1}月 記録なし"></span>`;}
      const latest=items[items.length-1];return `<button type="button" class="sg-cell${y===thisYear&&m===now.getMonth()?' now':''}" data-cell="${y}-${m}" aria-label="${y}年${m+1}月 ${items.length}件"><img src="${photoUrl(latest)}" alt="">${items.length>1?`<span class="sg-count">${items.length}</span>`:''}</button>`;};
    root.innerHTML=`<div class="survey-nav"><button type="button" id="survey-back" class="quiet-button">‹ 地点の一覧</button><div class="survey-step"><button type="button" id="survey-prev" class="icon-button" aria-label="前の地点"${prev?'':' disabled'}>‹</button><span>${index+1} / ${surveySpots.length}</span><button type="button" id="survey-next" class="icon-button" aria-label="次の地点"${next?'':' disabled'}>›</button></div></div>
      <div class="section-heading"><div><p class="eyebrow">SURVEY SPOT</p><h1>${esc(spot.name)}</h1></div>${spotIsOwner(spot)?'<button type="button" id="survey-edit" class="secondary-button">編集</button>':''}</div>
      ${spot.memo?`<p class="account-note survey-memo-full">${esc(spot.memo)}</p>`:''}
      <button type="button" id="survey-members" class="survey-members-strip"><span class="survey-avatars">${[spot.owner||{accountId:communitySession.accountId,displayName:communitySession.displayName},...(spot.members||[])].slice(0,6).map(spotAvatar).join('')}</span><span>${spotShared(spot)?esc(spotShareLine(spot)):'自分だけの地点'}</span><span class="survey-members-action">${spotIsOwner(spot)?'メンバーを招待 ›':'メンバー ›'}</span></button>
      <div class="button-row survey-actions"><button type="button" id="survey-add-records" class="primary-button">＋ 記録を入れる</button>${spot.latitude!=null?'<button type="button" id="survey-show-map" class="secondary-button">地図で見る</button>':''}</div>
      <p class="book-hint">${records.length}件の記録。行が年、列が月です。写真を押すと、その月の記録を開きます。</p>
      <div class="survey-grid-wrap"><div class="survey-grid" role="table" aria-label="${esc(spot.name)}の記録"><div class="sg-row sg-head" role="row"><span></span>${MONTH_LABELS.map((label,m)=>`<span role="columnheader" class="${m===now.getMonth()?'now':''}">${label}月</span>`).join('')}</div>${years.map(y=>`<div class="sg-row" role="row"><span class="sg-year" role="rowheader">${y}</span>${MONTH_LABELS.map((_,m)=>cell(y,m)).join('')}</div>`).join('')}</div></div>`;
    $('#survey-back').onclick=closeSurveySpot;
    if(prev)$('#survey-prev').onclick=()=>openSurveySpot(prev.id,true);
    if(next)$('#survey-next').onclick=()=>openSurveySpot(next.id,true);
    if(spotIsOwner(spot))$('#survey-edit').onclick=()=>editSurveySpot(spot);
    $('#survey-members').onclick=()=>openSurveyMembers(spot);
    $('#survey-add-records').onclick=()=>openSurveyPicker(spot);
    if(spot.latitude!=null)$('#survey-show-map').onclick=()=>focusSurveySpotOnMap(spot);
    root.querySelectorAll('[data-cell]').forEach(b=>b.onclick=()=>{const items=cells.get(b.dataset.cell)||[];if(items.length===1)return showObservation(items[0].id);const [y,m]=b.dataset.cell.split('-').map(Number);
      showModal(`${esc(spot.name)}・${y}年${m+1}月`,`<div class="survey-pick-list">${items.map(surveyRecordButton).join('')}</div>`);
      $$('#modal-root [data-open]').forEach(x=>x.onclick=()=>showObservation(x.dataset.open));});
    // 表は今の月が見えるところまで送っておく
    const wrap=$('.survey-grid-wrap',root),current=$('.sg-head .now',root);if(wrap&&current&&wrap.scrollWidth>wrap.clientWidth)wrap.scrollLeft=Math.max(0,current.offsetLeft+current.offsetWidth-wrap.clientWidth+8);
    renderSurveySpecies(root,spot,records);
  }
  // ---- 地点で見つけた生きものの一覧：名前・発見回数・時期・初回発見日。名前で探せて、見出しを押すと並べ替える ----
  let surveySpeciesQuery='',surveySpeciesSort='count',surveySpeciesSpot='';
  const slashDate=t=>{const d=new Date(t);return `${d.getFullYear()}/${d.getMonth()+1}/${d.getDate()}`;};
  const dayKey=t=>{const d=new Date(t);return d.getFullYear()+'-'+d.getMonth()+'-'+d.getDate();};
  // 見つけた月を「7〜8月」のようにまとめる。12月と1月はつながっているとみなす（「12〜2月」）。全部の月なら「通年」
  function monthRangeLabel(months){
    if(!months.size)return '';if(months.size===12)return '通年';
    const runs=[];for(let m=0;m<12;m++){if(!months.has(m))continue;if(runs.length&&runs[runs.length-1][1]===m-1)runs[runs.length-1][1]=m;else runs.push([m,m]);}
    if(runs.length>1&&runs[0][0]===0&&runs[runs.length-1][1]===11){const first=runs.shift();runs[runs.length-1][1]=first[1];}
    return runs.map(([a,b])=>a===b?`${a+1}月`:`${a+1}〜${b+1}月`).join('・');
  }
  // 地点の記録を生きものごとにまとめる。まとめ方は図鑑と同じ（和名→名前→学名。ひらがなとカタカナは同じ）。名前のない記録は入れない
  function surveySpeciesRows(records){
    const groups=new Map();
    for(const o of records){const label=bookLabel(o),key=normalizeCreatureName(label);if(!key)continue;let g=groups.get(key);if(!g){g={key,labels:new Map(),records:[]};groups.set(key,g);}g.records.push(o);g.labels.set(label,(g.labels.get(label)||0)+1);}
    return [...groups.values()].map(g=>{const sorted=g.records.slice().sort((a,b)=>Number(a.date)-Number(b.date));
      return {key:g.key,label:mostUsedLabel(g.labels),records:sorted,count:new Set(sorted.map(o=>dayKey(o.date))).size,season:monthRangeLabel(new Set(sorted.map(o=>new Date(o.date).getMonth()))),first:sorted[0],last:sorted[sorted.length-1]};});
  }
  function renderSurveySpecies(root,spot,records){
    if(surveySpeciesSpot!==spot.id){surveySpeciesSpot=spot.id;surveySpeciesQuery='';}
    const rows=surveySpeciesRows(records);
    const heads=[['name','名前'],['count','発見回数'],['season','時期'],['first','初回発見日']];
    const section=document.createElement('section');section.className='survey-species';
    section.innerHTML=`<h2>見つけた生きもの <small>${rows.length}種</small></h2>
      <p class="book-hint">同じ日の記録は1回と数えます。時期は、年を問わず見つけた月です。見出しを押すと並べ替え、行を押すとその生きものの記録を開きます。</p>
      ${rows.length?`<input id="survey-species-search" class="survey-search" type="search" placeholder="名前・種・学名で探す" aria-label="見つけた生きものを探す" value="${esc(surveySpeciesQuery)}">
      <div class="survey-species-table" role="table" aria-label="${esc(spot.name)}で見つけた生きもの"><div class="ss-row ss-head" role="row">${heads.map(([key,label])=>`<button type="button" role="columnheader" data-species-sort="${key}">${label}</button>`).join('')}</div><div id="survey-species-body" role="rowgroup"></div></div>`
      :'<p class="account-note">名前の入った記録がまだありません。</p>'}`;
    root.appendChild(section);
    if(!rows.length)return;
    const byName=(a,b)=>a.label.localeCompare(b.label,'ja');
    const sorters={name:byName,count:(a,b)=>b.count-a.count||byName(a,b),season:(a,b)=>monthDayValue(a.first.date)-monthDayValue(b.first.date)||byName(a,b),first:(a,b)=>Number(a.first.date)-Number(b.first.date)||byName(a,b)};
    const draw=()=>{
      $$('[data-species-sort]',section).forEach(x=>{const on=x.dataset.speciesSort===surveySpeciesSort,label=heads.find(h=>h[0]===x.dataset.speciesSort)[1];x.classList.toggle('active',on);x.setAttribute('aria-sort',on?(x.dataset.speciesSort==='count'?'descending':'ascending'):'none');x.textContent=label+(on?' ▾':'');});
      const q=normalizeCreatureName(surveySpeciesQuery),list=rows.filter(r=>!q||r.key.includes(q)||r.records.some(o=>creatureMatches(o,q))).sort(sorters[surveySpeciesSort]||sorters.count);
      $('#survey-species-body',section).innerHTML=list.length?list.map(r=>`<button type="button" class="ss-row" role="row" data-species="${esc(r.key)}"><span class="ss-name" role="cell"><img src="${photoUrl(r.last)}" alt=""><strong>${esc(r.label)}</strong></span><span role="cell" class="ss-count">${r.count}回</span><span role="cell">${esc(r.season)}</span><span role="cell">${esc(slashDate(r.first.date))}</span></button>`).join(''):`<p class="account-note ss-empty">「${esc(surveySpeciesQuery)}」に当てはまる生きものはいません。</p>`;
      $$('#survey-species-body [data-species]',section).forEach(b=>b.onclick=()=>{const r=rows.find(x=>x.key===b.dataset.species);if(!r)return;if(r.records.length===1)return showObservation(r.records[0].id);
        showModal(`${esc(spot.name)}・${esc(r.label)}`,`<div class="survey-pick-list">${r.records.slice().reverse().map(surveyRecordButton).join('')}</div>`);
        $$('#modal-root [data-open]').forEach(x=>x.onclick=()=>showObservation(x.dataset.open));});};
    $('#survey-species-search',section).oninput=e=>{surveySpeciesQuery=e.target.value;draw();};
    $$('[data-species-sort]',section).forEach(b=>b.onclick=()=>{surveySpeciesSort=b.dataset.speciesSort;draw();});
    draw();
  }
  async function surveyRecordRequest(spot,observationId,method){const body=await serverRequest(`/api/v1/survey-spots/${encodeURIComponent(spot.id)}/records/${encodeURIComponent(observationId)}`,{method});if(body.spot)upsertSurveySpot(body.spot);return body.spot;}
  // 記録を入れる：地点に位置があれば近い順、なければ新しい順。自分の記録だけ
  function openSurveyPicker(spot){
    const inSpot=new Set(spot.observationIds||[]),center=spot.latitude!=null?{lat:spot.latitude,lng:spot.longitude}:null;
    const shared=spotShared(spot);
    // メンバーのいる地点には共有できる記録だけ（インスタント投稿は共有できないので出さない）
    const candidates=observations.filter(o=>isOwnObservation(o)&&!inSpot.has(o.id)&&!(shared&&o.instant)).map(o=>{const p=mapPoint(o);return{o,km:center&&p?distanceKm(center,p):null};})
      .sort((a,b)=>center?(a.km??1e9)-(b.km??1e9)||Number(b.o.date)-Number(a.o.date):Number(b.o.date)-Number(a.o.date));
    const chosen=new Set();let limit=60;
    showModal('記録を入れる',`<p class="account-note">${center?'地点から近い順':'新しい順'}に並べています。入れる記録を選んでください。${shared?'メンバーと共有している地点なので、まだ共有していない記録は、入れるときにコミュニティに共有します。':''}</p><input id="survey-pick-search" class="survey-search" type="search" placeholder="名前で絞り込む"><div id="survey-pick-list" class="survey-pick-list"></div><div class="modal-actions"><button type="button" id="survey-pick-save" class="primary-button" disabled>選んだ記録を入れる</button></div>`);
    const draw=()=>{const q=normalizeCreatureName($('#survey-pick-search').value),list=candidates.filter(c=>!q||normalizeCreatureName(mapRecordName(c.o)+(c.o.species||'')).includes(q));
      $('#survey-pick-list').innerHTML=(list.length?list.slice(0,limit).map(({o,km})=>`<label class="survey-pick"><input type="checkbox" value="${esc(o.id)}"${chosen.has(o.id)?' checked':''}><img src="${photoUrl(o)}" alt=""><span><strong>${esc(mapRecordName(o))}</strong><small>${esc(localDateTime(o.date))}${km!=null?` · ${distanceLabel(km)}`:''}${shared&&!o.isShared?' · 未共有':''}</small></span></label>`).join(''):'<p class="account-note">入れられる記録がありません。</p>')+(list.length>limit?'<button type="button" id="survey-pick-more" class="secondary-full">もっと見る</button>':'');
      $$('#survey-pick-list input').forEach(box=>box.onchange=()=>{if(box.checked)chosen.add(box.value);else chosen.delete(box.value);const save=$('#survey-pick-save');save.disabled=!chosen.size;save.textContent=chosen.size?`${chosen.size}件を入れる`:'選んだ記録を入れる';});
      const more=$('#survey-pick-more');if(more)more.onclick=()=>{limit+=60;draw();};};
    $('#survey-pick-search').oninput=()=>{limit=60;draw();};draw();
    $('#survey-pick-save').onclick=async()=>{const button=$('#survey-pick-save');setButtonLoading(button,true,'入れています…');let added=0;
      try{const list=observations.filter(o=>chosen.has(o.id));if(!await confirmShareForSurvey(spot,list)){setButtonLoading(button,false);return;}
        for(const id of chosen){await surveyRecordRequest(spot,id,'PUT');added++;}closeModal();notify(added+'件を入れました');}
      catch(error){setButtonLoading(button,false);notify(error.message||'記録を入れられませんでした');}
      finally{if(currentView==='survey-view')renderSurvey();}};
  }
  // 記録の詳細から：どの地点に入れるかを選ぶ（押すたびに入れる・外す）
  async function chooseSurveySpots(o){
    showModal('調査の地点に入れる','<p class="account-note">地点を読み込んでいます…</p>');const modal=$('#modal-root .modal');
    try{await ensureSurveySpots();}catch(error){if(modal.isConnected)notify(error.message||'地点を読み込めませんでした');if(!surveySpots.length)return;}
    if(!modal.isConnected)return;
    const draw=()=>{const point=mapPoint(o);
      showModal('調査の地点に入れる',`<p class="account-note"><strong>${esc(mapRecordName(o))}</strong>（${esc(surveyDate(o.date))}）を入れる地点を選んでください。もう一度押すと外します。</p>${surveySpots.length?`<div class="survey-pick-list">${surveySpots.map(spot=>{const on=(spot.observationIds||[]).includes(o.id),km=point&&spot.latitude!=null?distanceKm(point,{lat:spot.latitude,lng:spot.longitude}):null;const locked=on&&!canRemoveFromSpot(spot,o.id);return `<button type="button" class="survey-pick survey-toggle${on?' on':''}" data-spot="${esc(spot.id)}" aria-pressed="${on}"${locked?' disabled':''}><span class="survey-check" aria-hidden="true">${on?'✓':''}</span><span><strong>${esc(spot.name)}</strong><small>${(spot.observationIds||[]).length}件${km!=null?` · ここから${distanceLabel(km)}`:''}${spotShared(spot)?` · ${esc(spotShareLine(spot))}`:''}</small></span></button>`;}).join('')}</div>`:'<p class="account-note">まだ地点がありません。</p>'}<div class="modal-actions"><button type="button" id="survey-new-for-record" class="secondary-full">＋ 新しい地点を作って入れる</button><button type="button" id="survey-back-detail" class="secondary-full">記録に戻る</button></div>`);
      $$('#modal-root [data-spot]').forEach(b=>b.onclick=async()=>{const spot=surveySpots.find(s=>s.id===b.dataset.spot);if(!spot)return;const on=(spot.observationIds||[]).includes(o.id);b.disabled=true;
        try{if(!on&&o.instant&&spotShared(spot)){b.disabled=false;return notify(INSTANT_SHARE_MESSAGE);}if(!on&&!await confirmShareForSurvey(spot,[o])){b.disabled=false;return;}await surveyRecordRequest(spot,o.id,on?'DELETE':'PUT');notify(on?`「${spot.name}」から外しました`:`「${spot.name}」に入れました`);draw();}catch(error){b.disabled=false;notify(error.message||'変更できませんでした');}});
      $('#survey-new-for-record').onclick=()=>editSurveySpot(null,o);
      $('#survey-back-detail').onclick=()=>showObservation(o.id);};
    draw();
  }
  // ---- 地図の上の調査の地点：位置のある地点を、金色の輪と名前で出す。押すと地点のまとめを開く ----
  const surveyMapMarkers=new Map();
  function renderSurveyMapSpots(){
    if(!surveyLayer)return;surveyLayer.clearLayers();surveyMapMarkers.clear();
    // 別のアカウントの地点が残っていても出さない
    if(!communitySession||surveyAccount!==communitySession.accountId)return;
    surveySpots.filter(spot=>spot.latitude!=null&&spot.longitude!=null).forEach(spot=>{
      const icon=L.divIcon({className:'survey-map-spot',html:`<span class="survey-map-ring" aria-hidden="true"></span><span class="survey-map-label">${esc(spot.name)}</span>`,iconSize:[30,30],iconAnchor:[15,15]});
      const marker=L.marker([spot.latitude,spot.longitude],{icon,title:`調査の地点：${spot.name}`,zIndexOffset:-500}).addTo(surveyLayer).on('click',event=>{L.DomEvent.stopPropagation(event);showSurveySpotSummary(spot.id);});
      surveyMapMarkers.set(spot.id,marker);
    });
  }
  // 地図の画面を開いたときに地点を読む（読めなくても、端末に残した地点を出す）
  function loadSurveyMapSpots(){if(communitySession)ensureSurveySpots().catch(()=>{});renderSurveyMapSpots();}
  // 地点のページの「地図で見る」：地図を地点に合わせ、印を少しのあいだ目立たせる
  function focusSurveySpotOnMap(spot){
    switchView('map-view');
    setTimeout(()=>{if(!mainMap)return;mainMap.invalidateSize();mainMap.setView([spot.latitude,spot.longitude],Math.max(mainMap.getZoom(),16));
      const el=surveyMapMarkers.get(spot.id)?.getElement();if(el){el.classList.remove('is-focused');void el.offsetWidth;el.classList.add('is-focused');setTimeout(()=>el.classList.remove('is-focused'),2600);}},120);
  }
  // 地図で地点を押したとき：記録の数・最新の日・最近の写真と、地点のページへのボタン
  function showSurveySpotSummary(id){
    const spot=surveySpots.find(s=>s.id===id);if(!spot)return;
    const records=spotRecords(spot),last=records[records.length-1],recent=records.slice(-8).reverse();
    showModal(spot.name,`<p class="account-note survey-map-summary">調査の地点 · ${records.length}件の記録${last?` · 最新 ${esc(surveyDate(last.date))}`:''}${spotShared(spot)?` · ${esc(spotShareLine(spot))}`:''}</p>${spot.memo?`<p class="account-note survey-memo-full">${esc(spot.memo)}</p>`:''}
      ${recent.length?`<div class="survey-map-photos">${recent.map(o=>`<button type="button" class="survey-map-photo" data-open="${esc(o.id)}" aria-label="${esc(mapRecordName(o))}（${esc(surveyDate(o.date))}）を開く"><img src="${photoUrl(o)}" alt=""><small>${esc(shortDate(o.date))}</small></button>`).join('')}</div>`:'<p class="account-note">まだ記録が入っていません。</p>'}
      <div class="modal-actions"><button type="button" id="survey-map-add" class="secondary-button">＋ 記録を入れる</button><button type="button" id="survey-map-open" class="primary-button">地点のページを開く</button></div>`);
    $$('#modal-root [data-open]').forEach(b=>b.onclick=()=>showObservation(b.dataset.open));
    $('#survey-map-add').onclick=()=>openSurveyPicker(spot);
    $('#survey-map-open').onclick=()=>{closeModal();switchView('survey-view');openSurveySpot(spot.id);};
  }
  // 地点を作る・直す。位置は地図を押して決める（なくてもよい）
  function editSurveySpot(spot=null,withRecord=null){
    let point=spot&&spot.latitude!=null?{lat:spot.latitude,lng:spot.longitude}:withRecord?mapPoint(withRecord):null;
    showModal(spot?'地点を編集':'地点を作る',`<label class="form-field">地点の名前<input id="survey-name" maxlength="40" value="${esc(spot?.name||'')}" placeholder="例：裏山の池"></label><label class="form-field">メモ（調べ方・回る順番など）<textarea id="survey-memo" maxlength="500" rows="3">${esc(spot?.memo||'')}</textarea></label><p class="form-field">位置（地図を押して決めます。なくてもかまいません）</p><div id="survey-map" class="location-map"></div><p id="survey-map-status" class="account-note"></p><div class="button-row"><button type="button" id="survey-here" class="secondary-button">現在地にする</button><button type="button" id="survey-clear-point" class="secondary-button">位置をなしにする</button></div>${spot?'<button type="button" id="survey-delete" class="danger-link survey-delete">この地点を削除</button>':''}<div class="modal-actions"><button type="button" id="survey-save" class="primary-button">${spot?'保存':withRecord?'作って記録を入れる':'作る'}</button></div>`);
    let map=null,marker=null;
    const status=()=>{$('#survey-map-status').textContent=point?`位置：${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`:'位置：なし';};
    const place=p=>{point=p;if(map){if(!p){marker?.remove();marker=null;}else if(marker)marker.setLatLng([p.lat,p.lng]);else marker=L.marker([p.lat,p.lng],{icon:L.divIcon({className:'location-pin',html:'●',iconSize:[26,32],iconAnchor:[13,28]})}).addTo(map);}status();};
    if(typeof L!=='undefined')requestAnimationFrame(()=>{const el=$('#survey-map');if(!el)return;// 位置がまだなければ、いちばん新しい自分の記録のあたりから始める（地図の画面が隠れていると、地図の中心は正しく取れない）
      const recent=observations.filter(isOwnObservation).sort((x,y)=>Number(y.date)-Number(x.date)).map(mapPoint).find(Boolean),start=point||recent||{lat:36.2,lng:138.25};map=L.map(el,{scrollWheelZoom:false}).setView([start.lat,start.lng],point?15:recent?13:5);L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(map);map.on('click',e=>place({lat:e.latlng.lat,lng:e.latlng.lng}));place(point);modalCleanup=()=>{map?.remove();map=null;};setTimeout(()=>map?.invalidateSize(),150);});
    status();
    $('#survey-here').onclick=async()=>{const b=$('#survey-here');setButtonLoading(b,true,'取得しています…');try{const here=await currentPosition();place(here);map?.setView([here.lat,here.lng],16);}catch(error){notify(error.message);}finally{setButtonLoading(b,false);}};
    $('#survey-clear-point').onclick=()=>place(null);
    if(spot)$('#survey-delete').onclick=async()=>{if(!confirm(`地点「${spot.name}」を削除しますか？入れた記録そのものは消えません。`))return;try{await serverRequest('/api/v1/survey-spots/'+encodeURIComponent(spot.id),{method:'DELETE'});surveySpots=surveySpots.filter(s=>s.id!==spot.id);saveSurveyCache();closeModal();notify('地点を削除しました');if(surveyOpenId===spot.id)closeSurveySpot();else renderSurvey();}catch(error){notify(error.message||'削除できませんでした');}};
    $('#survey-save').onclick=async()=>{const name=$('#survey-name').value.trim();if(!name)return notify('地点の名前を入力してください');const button=$('#survey-save');setButtonLoading(button,true,'保存しています…');
      const values={name,memo:$('#survey-memo').value.trim(),latitude:point?point.lat:null,longitude:point?point.lng:null};
      try{const body=spot?await serverRequest('/api/v1/survey-spots/'+encodeURIComponent(spot.id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(values)})
          :await serverRequest('/api/v1/survey-spots',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:newId(),...values})});
        upsertSurveySpot(body.spot);if(withRecord)await surveyRecordRequest(body.spot,withRecord.id,'PUT');
        closeModal();notify(spot?'地点を保存しました':withRecord?`「${name}」を作って記録を入れました`:`地点「${name}」を作りました`);
        if(withRecord){showObservation(withRecord.id);if(currentView==='survey-view')renderSurvey();}else if(currentView==='survey-view'){if(!spot)openSurveySpot(body.spot.id);else renderSurvey();}}
      catch(error){setButtonLoading(button,false);notify(error.message||'保存できませんでした');}};
  }
  // ---- 地図の下の一覧（スマホは下から引き出すシート、768px以上は左の一覧） ----
  // 何も選んでいないときは新しい順、ピンを選んだらその記録から近い順に並べる。詳細はこれまでどおりダイアログで開く
  const mapMarkers=new Map();
  let selectedMapId='',mapSheetPane='records',mapListLimit=50;
  const wideMapLayout=()=>window.matchMedia('(min-width:768px)').matches;
  function setSheetState(state){const sheet=$('#map-sheet');if(!sheet)return;sheet.dataset.state=state;sheet.style.height='';$('#map-sheet-handle').setAttribute('aria-expanded',String(state==='half'));}
  function showSheetPane(pane){mapSheetPane=pane;$('#map-sheet-records').hidden=pane!=='records';$('#map-sheet-filters').hidden=pane!=='filters';$('#map-filter-button').setAttribute('aria-pressed',String(pane==='filters'));$('#map-filter-button').classList.toggle('active',pane==='filters');$('#map-sheet-body').scrollTop=0;}
  function distanceKm(a,b){const rad=Math.PI/180,dLat=(b.lat-a.lat)*rad,dLng=(b.lng-a.lng)*rad,h=Math.sin(dLat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dLng/2)**2;return 12742*Math.asin(Math.min(1,Math.sqrt(h)));}
  function distanceLabel(km){return km<1?Math.round(km*1000/10)*10+'m':km<10?km.toFixed(1)+'km':Math.round(km).toLocaleString('ja-JP')+'km';}
  function mapRecordName(o){return String(o.name||'').trim()||'名前未入力';}
  function mapRecordPlace(o){return o.locationPrivate?(o.prefecture?o.prefecture+'（場所の詳細は非公開）':'場所の詳細は非公開'):(o.place||'');}
  function mapRecordOwner(o){if(!o.isShared||!o.owner?.accountId||o.owner.accountId===communitySession?.accountId)return '';const owner=ownerFor(o);return owner?.displayName||owner?.loginName||'共有者';}
  function highlightSelectedPin(){const chosen=mapMarkers.get(selectedMapId);new Set(mapMarkers.values()).forEach(marker=>{const on=marker===chosen;marker.getElement()?.classList.toggle('is-selected',on);marker.setZIndexOffset(on?1000:0);});}
  // ---- 地図のピンのまとめ ----
  const CLUSTER_METERS=250;
  const recordLikes=o=>Number(o.likeCount)||0,recordPostedAt=o=>Number(o.postedAt)||Number(o.date)||0;
  // 並べ方：いいねの多いもの → 推し写真 → 新しいもの
  const recordOshi=o=>o.oshi?1:0;
  const pinPriority=(a,b)=>recordLikes(b)-recordLikes(a)||recordOshi(b)-recordOshi(a)||recordPostedAt(b)-recordPostedAt(a)||String(a.id).localeCompare(String(b.id));
  function clusterMapRecords(list){
    const sorted=[...list].sort(pinPriority),points=new Map(sorted.map(o=>[o.id,mapPoint(o)])),used=new Set(),clusters=[];
    const latSpan=CLUSTER_METERS/111320;
    for(const top of sorted){
      if(used.has(top.id))continue;used.add(top.id);
      const center=points.get(top.id),members=[top];
      for(const other of sorted){
        if(used.has(other.id))continue;const p=points.get(other.id);
        if(Math.abs(p.lat-center.lat)>latSpan)continue;
        if(distanceKm(center,p)*1000<=CLUSTER_METERS){used.add(other.id);members.push(other);}
      }
      clusters.push({top,members});
    }
    return clusters;
  }
  // まとめたピンの左上のアイコン：投稿した人が2人以上なら、その人数分を並べる（3人まで）
  function clusterAvatars(top,members){
    const owners=[...new Set(members.map(o=>o.owner?.accountId||o.localAccountId||'').filter(Boolean))];
    if(owners.length<2)return avatarBadge(top);
    const shown=owners.slice(0,3).map(id=>{const member=communityMembers.find(m=>m.accountId===id),label=member?.displayName||member?.loginName||(id===communitySession?.accountId?(profile?.name||'自分'):'共有者');return `<span class="owner-avatar stacked" title="${esc(label)}">${member?.avatarDataUrl?`<img src="${esc(member.avatarDataUrl)}" alt="">`:esc(label.slice(0,1).toUpperCase())}</span>`;}).join('');
    return `<span class="owner-avatars">${shown}${owners.length>3?`<span class="owner-avatar stacked more">+${owners.length-3}</span>`:''}</span>`;
  }
  // 地図の上に重なっている部品（上の検索欄と一覧のシート）の大きさ
  function mapInsets(){const sheet=$('#map-sheet'),wide=wideMapLayout();return {top:($('.map-overlay')?.offsetHeight||0)+10,left:wide&&sheet?sheet.offsetLeft+sheet.offsetWidth:0,bottom:!wide&&sheet?(sheet.dataset.state==='half'?sheet.parentElement.clientHeight*0.52:64):0};}
  // 選んだ記録の写真ピンを、地図の見えている範囲（上の検索欄と一覧のシートを除いた部分）の真ん中に出す。
  // how='center' は拡大率をそのまま、'focus' は少なくとも12まで拡大する（一覧や図鑑から選んだとき）
  function revealOnMap(o,how){const point=mapPoint(o);if(!point||!mainMap)return;
    const {left,top,bottom}=mapInsets(),size=mainMap.getSize();
    const zoom=how==='focus'?Math.max(mainMap.getZoom(),12):mainMap.getZoom();
    // ピンは場所の点から右上に写真が出るので、写真の真ん中（右に26px・上に26px）を基準にする
    const photo=mainMap.project([point.lat,point.lng],zoom).add([26,-26]);
    const visibleCenter=L.point((left+size.x)/2,(top+size.y-bottom)/2);
    mainMap.setView(mainMap.unproject(photo.add(size.divideBy(2)).subtract(visibleCenter),zoom),zoom);}
  function selectMapRecord(id,{pan=''}={}){const o=observations.find(x=>x.id===id);if(!o)return;selectedMapId=id;mapListLimit=50;showSheetPane('records');setSheetState('half');highlightSelectedPin();renderMapSheet();$('#map-sheet-body').scrollTop=0;if(pan)requestAnimationFrame(()=>revealOnMap(o,pan));}
  function clearMapSelection(){selectedMapId='';mapListLimit=50;highlightSelectedPin();renderMapSheet();}
  function renderMapSheet(matched=observations.filter(mapMatches),list=matched.filter(o=>mapPoint(o))){
    if(!$('#map-sheet'))return;
    const selected=list.find(o=>o.id===selectedMapId),origin=selected&&mapPoint(selected);
    let rows=list.filter(o=>o!==selected).map(o=>({o,km:origin?distanceKm(origin,mapPoint(o)):null}));
    rows.sort((a,b)=>origin?a.km-b.km:new Date(b.o.date)-new Date(a.o.date));
    $('#map-summary').textContent=list.length+'件の記録';
    $('#map-sheet-sort').textContent=selected?'選んだ記録から近い順':'新しい順';
    $('#map-sheet-note').textContent=matched.length>list.length?'位置情報のない'+(matched.length-list.length)+'件は図鑑から確認できます':'';
    $('#map-selected').innerHTML=selected?`<article class="map-selected-card" style="--genre-color:${categoryColor(selected.category)}"><span class="map-selected-photo">${selected.photo?`<img src="${photoUrl(selected)}" alt="">`:'<span class="map-record-empty">🌿</span>'}</span><div class="map-selected-text"><strong>${esc(mapRecordName(selected))}</strong>${selected.instant?'<small class="instant-badge">インスタント投稿（共有するには「編集」で名前とジャンルを入力）</small>':''}<small>${esc(selected.instant?'ジャンル未入力':selected.category||'')} · ${esc(seasonFor(selected.date).name)} · ${esc(localDateTime(selected.date))}</small>${mapRecordPlace(selected)?`<small>${esc(mapRecordPlace(selected))}</small>`:''}${mapRecordOwner(selected)?`<small>共有者：${esc(mapRecordOwner(selected))}</small>`:''}<div class="map-selected-actions"><button type="button" class="primary-button" data-map-detail="${esc(selected.id)}">詳細を見る</button><button type="button" class="quiet-button" data-map-clear>選択を解除</button></div></div></article><p class="map-list-label">${rows.length?'この記録から近い順':'ほかの記録はありません'}</p>`:'';
    const shown=rows.slice(0,mapListLimit);
    $('#map-record-list').innerHTML=(list.length?'':'<p class="map-list-empty">'+(observations.length?'条件に合う記録はありません。絞り込みを変えてみてください。':'まだ記録がありません。右下の「＋」から観察を記録できます。')+'</p>')+shown.map(({o,km})=>{const owner=mapRecordOwner(o),place=mapRecordPlace(o);return `<button type="button" class="map-record" data-map-record="${esc(o.id)}" style="--genre-color:${categoryColor(o.category)}"><span class="map-record-photo">${o.photo?`<img src="${photoUrl(o)}" alt="" loading="lazy">`:'<span class="map-record-empty">🌿</span>'}</span><span class="map-record-text"><strong>${esc(mapRecordName(o))}</strong><small>${esc(o.instant?'インスタント投稿':o.category||'')} · ${esc(localDateTime(o.date))}</small>${owner||place?`<small>${esc(owner?owner+(place?' · '+place:''):place)}</small>`:''}</span>${km!=null?`<span class="map-record-distance">${esc(distanceLabel(km))}</span>`:''}</button>`;}).join('')+(rows.length>shown.length?`<button type="button" class="quiet-button map-list-more" data-map-more>さらに表示（残り${rows.length-shown.length}件）</button>`:'');
  }
  // 地図の上：使っている絞り込みを「夏 ×」のように並べ、× で外せるようにする
  function activeFilterItems(){return (mapCreature?[{key:'creature',value:'',label:mapCreature.label,color:'#D9D917'}]:[]).concat(filterGroupDefinitions().filter(d=>filterGroupOn(d.key)).flatMap(d=>{const active=activeFilterValues(d.key);return d.values.filter(([value])=>active.has(value)).map(([value,label,color])=>({key:d.key,value,label:d.key==='season'?value:label,color}));}));}
  function renderActiveFilters(){const box=$('#active-filters');if(!box)return;const items=activeFilterItems();box.innerHTML=items.map(item=>`<button type="button" class="active-filter-chip" style="--tag-color:${esc(item.color)}" data-active-key="${esc(item.key)}" data-active-value="${esc(item.value)}" aria-label="${esc(item.label)}の絞り込みを外す">${esc(item.label)}<span aria-hidden="true">×</span></button>`).join('');box.hidden=!items.length;const count=$('#map-filter-count');count.textContent=String(items.length);count.hidden=!items.length;$('#map-filter-clear').hidden=!items.length;}
  function afterFilterChange(key){renderMapFilters();renderMapPins();if(key==='share')renderSharingFilters(),renderBook();}
  function clearAllMapFilters(){const keys=activeFilterItems();keys.forEach(item=>toggleFilterValue(item.key,item.value));renderMapFilters();renderMapPins();if(keys.some(item=>item.key==='share'))renderSharingFilters(),renderBook();}
  // シートのつまみ：押すと開閉、上下に引っぱると途中で止めずに近い方へ寄せる
  function initMapSheet(){
    const sheet=$('#map-sheet'),handle=$('#map-sheet-handle');if(!sheet)return;
    let drag=null;
    handle.addEventListener('pointerdown',e=>{if(wideMapLayout()||e.button>0)return;drag={y:e.clientY,h:sheet.offsetHeight,moved:false,id:e.pointerId};sheet.classList.add('dragging');handle.setPointerCapture(e.pointerId);});
    handle.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.id)return;const dy=drag.y-e.clientY;if(Math.abs(dy)>6)drag.moved=true;if(!drag.moved)return;const max=sheet.parentElement.clientHeight*0.82;sheet.style.height=Math.max(56,Math.min(max,drag.h+dy))+'px';});
    const end=e=>{if(!drag||e.pointerId!==drag.id)return;const d=drag;drag=null;sheet.classList.remove('dragging');if(!d.moved){sheet.style.height='';return;}const dy=d.y-e.clientY,state=Math.abs(dy)>40?(dy>0?'half':'collapsed'):sheet.dataset.state;setSheetState(state);handle.dataset.suppressClick='1';setTimeout(()=>delete handle.dataset.suppressClick,0);};
    handle.addEventListener('pointerup',end);handle.addEventListener('pointercancel',end);
    handle.addEventListener('click',()=>{if(handle.dataset.suppressClick||wideMapLayout())return;setSheetState(sheet.dataset.state==='half'?'collapsed':'half');});
    handle.addEventListener('keydown',e=>{if(e.key!=='Enter'&&e.key!==' ')return;e.preventDefault();handle.click();});
    $('#map-sheet-body').addEventListener('click',e=>{
      const detail=e.target.closest('[data-map-detail]');if(detail)return showObservation(detail.dataset.mapDetail);
      if(e.target.closest('[data-map-clear]'))return clearMapSelection();
      if(e.target.closest('[data-map-more]')){mapListLimit+=50;return renderMapSheet();}
      const record=e.target.closest('[data-map-record]');if(record)selectMapRecord(record.dataset.mapRecord,{pan:'focus'});
    });
    $('#map-filter-button').onclick=()=>{if(mapSheetPane==='filters'&&(wideMapLayout()||sheet.dataset.state==='half')){showSheetPane('records');return;}showSheetPane('filters');setSheetState('half');};
    $('#map-filter-done').onclick=()=>showSheetPane('records');
    $('#map-filter-clear').onclick=clearAllMapFilters;
    $('#active-filters').onclick=e=>{const chip=e.target.closest('[data-active-key]');if(!chip)return;toggleFilterValue(chip.dataset.activeKey,chip.dataset.activeValue);afterFilterChange(chip.dataset.activeKey);};
    document.addEventListener('keydown',e=>{if(e.key!=='Escape'||currentView!=='map-view'||$('#modal-root')?.children.length||wideMapLayout())return;if(sheet.dataset.state==='half')setSheetState('collapsed');});
  }
  // 共有記録のお知らせは、地図では検索欄の下に浮かせて出す
  function placeSyncBanner(view){const banner=$('#sync-banner');if(!banner)return;if(view==='map-view')$('#map-banner-slot').append(banner);else if(banner.parentElement!==$('main'))$('main').prepend(banner);}
  function isOwnObservation(o){const accountId=communitySession?.accountId;return !!accountId && (o.owner?.accountId||o.localAccountId)===accountId;}
  // 図鑑。Android版と同じく、ジャンルごとに見出しを付けて並べる。まだ記録のないジャンルも見出しを出し、見出しを押すと畳める
  let bookSort='newest';
  const BOOK_COLLAPSED_KEY='biodiary-book-collapsed';
  let bookCollapsed=new Set((()=>{try{return JSON.parse(localStorage.getItem(BOOK_COLLAPSED_KEY))||[];}catch{return [];}})());
  function saveBookCollapsed(){localStorage.setItem(BOOK_COLLAPSED_KEY,JSON.stringify([...bookCollapsed]));}
  function renderBook(){const q=normalizeCreatureName($('#book-search').value),sort=bookSort;const entries=new Map();observations.filter(o=>(!activeShareOwners.size||(o.isShared&&activeShareOwners.has(o.owner?.accountId)))&&creatureMatches(o,q)).forEach(o=>{const label=bookLabel(o),creature=normalizeCreatureName(label);if(!creature)return;const category=(CATEGORY_BY_NAME.get(o.category)||FALLBACK_CATEGORY).code,key=category+'\n'+creature;if(!entries.has(key))entries.set(key,{labels:new Map(),category,records:[]});const entry=entries.get(key);entry.records.push(o);entry.labels.set(label,(entry.labels.get(label)||0)+1);});const items=[...entries.values()].map(({labels,category,records})=>({name:mostUsedLabel(labels),category,o:records.sort(guideOrder)[0],newest:Math.max(...records.map(guidePostedAt)),oldest:Math.min(...records.map(guidePostedAt))}));items.sort((a,b)=>sort==='name'?a.name.localeCompare(b.name,'ja'):sort==='oldest'?a.oldest-b.oldest||a.name.localeCompare(b.name,'ja'):b.newest-a.newest||a.name.localeCompare(b.name,'ja'));
    const card=({name,o})=>`<article class="creature-card" data-observation="${esc(o.id)}"><div class="creature-photo" style="--genre-color:${categoryColor(o.category)}">${o.photo?`<img alt="${esc(name)}" src="${photoUrl(o)}">`:'<div class="creature-empty">🌿</div>'}${avatarBadge(o)}${isOwnObservation(o)?`<button type="button" class="catalog-edit-shortcut" data-edit-observation="${esc(o.id)}" aria-label="${esc(name)}の記録を編集" title="編集">✎</button>`:''}</div><strong>${esc(name)}</strong></article>`;
    // 検索中は該当のないジャンルを出さない。旧記録のジャンルは記録があるときだけ出す
    const sections=SHARED.categories.map(c=>({c,list:items.filter(x=>x.category===c.code)})).filter(({c,list})=>list.length||(!q&&c.selectable));
    const allCollapsed=sections.length&&sections.every(({c})=>bookCollapsed.has(c.code));
    $('#book-sort-chips').innerHTML=[['newest','新しい順'],['name','あいうえお順'],['oldest','古い順']].map(([value,label])=>`<button type="button" class="filter-chip ${sort===value?'active':''}" data-book-sort="${value}">${label}</button>`).join('')+`<button type="button" class="filter-chip" data-book-collapse-all="${allCollapsed?'open':'close'}">${allCollapsed?'すべて開く':'すべて畳む'}</button>`;
    $('#book-sort-chips').onclick=e=>{const sortButton=e.target.closest('[data-book-sort]');if(sortButton){bookSort=sortButton.dataset.bookSort;renderBook();return;}const all=e.target.closest('[data-book-collapse-all]');if(all){bookCollapsed=all.dataset.bookCollapseAll==='close'?new Set(SHARED.categories.map(c=>c.code)):new Set();saveBookCollapsed();renderBook();}};
    $('#book-grid').innerHTML=(items.length?'':`<div class="empty-state">${q||activeShareOwners.size?'該当する観察記録はありません。':'観察を記録すると、ここに図鑑ができます。'}</div>`)+sections.map(({c,list})=>{const closed=bookCollapsed.has(c.code);return `<section class="book-section${list.length?'':' empty'}"><button type="button" class="book-section-header" data-book-toggle="${esc(c.code)}" aria-expanded="${!closed}"><span class="dot" style="background:${categoryColor(c.code)}"></span><strong>${esc(c.label)}</strong><small>${list.length}種</small><span class="book-section-toggle">${closed?'▸ 開く':'▾ 畳む'}</span></button>${closed?'':list.length?`<div class="book-section-grid">${list.map(card).join('')}</div>`:'<p class="book-section-empty">まだ記録がありません</p>'}</section>`;}).join('');
    $('#book-grid').onclick=e=>{const toggle=e.target.closest('[data-book-toggle]');if(toggle){const code=toggle.dataset.bookToggle;bookCollapsed.has(code)?bookCollapsed.delete(code):bookCollapsed.add(code);saveBookCollapsed();renderBook();return;}const edit=e.target.closest('[data-edit-observation]');if(edit){const record=observations.find(o=>o.id===edit.dataset.editObservation);if(record&&isOwnObservation(record))openEditor(record);return;}const card=e.target.closest('[data-observation]');if(card)showObservation(card.dataset.observation);};}
  function renderAvatarState(){if(!profile)return;const own=communitySession?communityMembers.find(m=>m.accountId===communitySession.accountId):null;const image=own?.avatarDataUrl||profile.avatar;$('#avatar-button').innerHTML=image?`<img src="${image}" alt="プロフィールアイコン">`:'🌿';$('#avatar-sync-status').textContent=!communitySession?'ログイン後にアイコンを設定できます':own?.avatarDataUrl||profile.avatarUrl?'アイコンは保存されています':profile.avatar?'アイコンを保存しています':'アイコンは未設定です';$('#resend-avatar').hidden=!communitySession||!profile.avatar;}
  function renderAccount(){renderStorageStatus();if(!profile)return;$('#profile-name').value=profile.name||'';$('#profile-id').value=communitySession?.accountId||profile.id;$('#profile-login-id').value=profile.loginName||'';$('#profile-message').value=profile.message||'';$('#registered-date').textContent=`登録日時：${new Date(profile.registeredAt).toLocaleDateString('ja-JP')}`;renderAvatarState();renderGroups();}
  function renderGroups(){const root=$('#tag-group-list');root.innerHTML=groups.length?groups.map(g=>`<div class="tag-group-row"><div><strong>${esc(g.name)}</strong><div class="tag-list">${g.tags.map(t=>`<span class="tag-badge" style="background:${safeColor(t.colorHex)}">${esc(t.name)}</span>`).join('')}</div></div><div><button class="danger-link" data-edit-group="${esc(g.id)}">編集</button> <button class="danger-link" data-delete-group="${esc(g.id)}">削除</button></div></div>`).join(''):'<p class="account-note">タググループはまだありません。</p>';}
  function safeColor(v){return /^#[\da-f]{6}$/i.test(v||'')?v:'#719b78';}
  function newId(){return crypto.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random().toString(16).slice(2)}`;}
  let editorLocationMap=null, editorLocationMarker=null;
  function releaseEditorLocationMap(){if(editorLocationMap){editorLocationMap.remove();editorLocationMap=null;editorLocationMarker=null;}}
  function closeModal(){modalCleanup?.();modalCleanup=null;releaseEditorLocationMap();const root=$('#modal-root');root.innerHTML='';pendingPlace=null;editDraft=null;selectedPhoto=null;sourceImage=null;cropLoadVersion++;if(cropSourceUrl)URL.revokeObjectURL(cropSourceUrl);cropSourceUrl=null;cropChanged=false;editorPhotoItems=[];activePhotoIndex=0;editorSelectionVersion++;}
  function showModal(title,html,actions=''){modalCleanup?.();modalCleanup=null;releaseEditorLocationMap();const root=$('#modal-root');root.innerHTML=`<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true"><div class="modal-header"><h2>${title}</h2><button type="button" class="icon-button modal-close" id="modal-close" aria-label="閉じる">×</button></div>${html}${actions}</section></div>`;const preview=$('#photo-preview',root);if(preview){const frame=document.createElement('div');frame.className='photo-frame';preview.parentNode.insertBefore(frame,preview);frame.append(preview);}$('#modal-close').onclick=closeModal;return $('.modal',root);}
  function handleGroupAction(e){const del=e.target.closest('[data-delete-group]')?.dataset.deleteGroup;const edit=e.target.closest('[data-edit-group]')?.dataset.editGroup;if(del){if(!confirm('このタググループを削除しますか？記録に付いたタグも削除されます。'))return;groups=groups.filter(g=>g.id!==del);if(!deletedGroupIds.includes(del))deletedGroupIds.push(del);delete activeTags[del];selectedFilterGroups.delete('tag:'+del);saveSelectedFilterGroups();observations=observations.map(o=>({...o,tags:(o.tags||[]).filter(t=>t.groupId!==del)}));Promise.all([dbSet('groups',groups),dbSet('deleted-groups',deletedGroupIds),...observations.map(dbPutObservation)]).then(()=>{renderGroups();renderCustomFilters();renderMapPins();notify('タググループを削除しました');});}else if(edit)editGroup(groups.find(g=>g.id===edit));}
  function editGroup(group){const isNew=!group,g=group||{id:newId(),name:'',tags:[]};const row=(tag={name:'',colorHex:'#6A994E'})=>`<div class="tag-editor-row"><input type="text" class="tag-name-input" maxlength="100" value="${esc(tag.name)}" placeholder="タグ名"><input type="color" class="tag-color-input" value="${safeColor(tag.colorHex)}" aria-label="タグ色"><button type="button" class="remove-tag-row" aria-label="タグを削除">×</button></div>`;const body=`<label class="form-field">グループ名<input id="group-name" value="${esc(g.name)}" maxlength="30"></label><div id="tag-editor-list">${g.tags.map(row).join('')}</div><button id="add-tag-row" class="secondary-button" type="button" style="margin-top:10px">＋ タグを追加</button><div class="modal-actions"><button class="secondary-full" id="group-cancel">キャンセル</button><button class="primary-button" id="group-save">保存</button></div>`;showModal(isNew?'タググループを作成':'タググループを編集',body);$('#group-cancel').onclick=closeModal;$('#add-tag-row').onclick=()=>$('#tag-editor-list').insertAdjacentHTML('beforeend',row());$('#tag-editor-list').onclick=e=>{if(e.target.closest('.remove-tag-row'))e.target.closest('.tag-editor-row').remove();};$('#group-save').onclick=async()=>{const name=$('#group-name').value.trim();if(!name)return notify('グループ名を入力してください');if(groups.some(x=>x.id!==g.id&&x.name===name))return notify('同じ名前のグループがあります');const tags=$$('#tag-editor-list .tag-editor-row').map(el=>({name:el.querySelector('.tag-name-input').value.trim(),colorHex:safeColor(el.querySelector('.tag-color-input').value)})).filter(t=>t.name);if(new Set(tags.map(t=>t.name)).size!==tags.length)return notify('同じ名前のタグがあります');if(!isNew){const keep=new Set(tags.map(t=>t.name));observations=observations.map(o=>({...o,tags:(o.tags||[]).filter(t=>t.groupId!==g.id||keep.has(t.name))}));await Promise.all(observations.map(dbPutObservation));}groups=isNew?[...groups,{...g,name,tags}]:groups.map(x=>x.id===g.id?{...g,name,tags}:x);await dbSet('groups',groups);if(isNew){selectedFilterGroups.add('tag:'+g.id);saveSelectedFilterGroups();}closeModal();renderGroups();renderCustomFilters();renderMapPins();notify('タググループを保存しました');};}
  function seasonColor(date){return seasonFor(date).color;}
  // ---- 端末に保存した記録を、ブラウザが消さないように頼む ----
  // 共有していない記録はブラウザの中にしかない。空き容量が少ないときや、しばらく開かないとき（iPhone の Safari など）に消されることがある
  let storagePersisted=null,storagePersistAsked=false;
  const hasLocalOnlyRecords=()=>observations.some(o=>isOwnObservation(o)&&!o.isShared);
  const isAppleMobile=()=>/iP(hone|ad|od)/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const isInstalledApp=()=>window.matchMedia?.('(display-mode: standalone)').matches||navigator.standalone===true;
  async function requestPersistentStorage(){
    try{
      if(!navigator.storage?.persisted)storagePersisted=null;
      else{storagePersisted=await navigator.storage.persisted();if(!storagePersisted&&!storagePersistAsked&&hasLocalOnlyRecords()&&navigator.storage.persist){storagePersistAsked=true;storagePersisted=await navigator.storage.persist();}}
    }catch{storagePersisted=null;}
    renderStorageStatus();
  }
  function renderStorageStatus(){
    const el=$('#storage-status');if(!el)return;
    const warn=storagePersisted!==true&&hasLocalOnlyRecords()&&!(isAppleMobile()&&isInstalledApp());
    el.hidden=!warn;if(!warn)return;
    el.textContent=isAppleMobile()?'iPhone・iPad の Safari は、しばらくこのサイトを開かないと、保存した記録を消すことがあります。共有ボタンから「ホーム画面に追加」して使うか、ときどき「書き出す」でバックアップしてください。':'このブラウザは、空き容量が少ないときなどに、保存した記録を消すことがあります。ときどき「書き出す」でバックアップしてください。';
  }
  // ---- インスタント投稿：写真の位置情報と撮影日時だけで、自分の記録としてすぐ保存する（共有はできない） ----
  // ブラウザのカメラは画質が落ちることがあるので、端末に保存してある写真からも投稿できるようにする
  const INSTANT_SHARE_MESSAGE='インスタント投稿は共有できません。「編集」で名前とジャンルを入力して保存すると、共有できるようになります。';
  const INSTANT_MAX_FILES=10;
  function openRecordMenu(){
    showModal('観察を記録',`<p class="account-note">インスタント投稿は、写真の位置情報と撮影日時だけで、自分の地図にすぐ保存します。名前やジャンルは、あとから「編集」で入力できます。インスタント投稿のままでは共有できません。</p><div class="record-menu"><button type="button" id="instant-library" class="primary-button">インスタント投稿（端末の写真から）</button><button type="button" id="instant-camera" class="secondary-button">インスタント投稿（カメラで撮る）</button><button type="button" id="record-detail" class="secondary-button">詳しく記録する</button></div><p class="account-note record-menu-note">端末の写真からは、一度に${INSTANT_MAX_FILES}枚まで選べます。1枚ごとに1件の記録になります。</p><input id="instant-library-input" type="file" accept="image/*" multiple hidden><input id="instant-camera-input" type="file" accept="image/*" capture="environment" hidden><div id="instant-status" class="instant-status" role="status" aria-live="polite"></div>`);
    $('#instant-library').onclick=()=>$('#instant-library-input').click();
    $('#instant-camera').onclick=()=>$('#instant-camera-input').click();
    $('#record-detail').onclick=()=>openEditor();
    $('#instant-library-input').onchange=e=>{const files=[...(e.target.files||[])];e.target.value='';if(files.length)instantPost(files,'library');};
    $('#instant-camera-input').onchange=e=>{const files=[...(e.target.files||[])];e.target.value='';if(files.length)instantPost(files,'camera');};
  }
  function currentPosition(){return new Promise((resolve,reject)=>{if(!navigator.geolocation)return reject(new Error('このブラウザでは位置情報を利用できません。'));navigator.geolocation.getCurrentPosition(p=>resolve({lat:p.coords.latitude,lng:p.coords.longitude}),err=>reject(new Error(err.code===1?'位置情報の利用が許可されていません。':'現在地を取得できませんでした。')),{enableHighAccuracy:true,timeout:12000});});}
  function setRecordMenuBusy(busy,text,source='library'){for(const id of ['instant-library','instant-camera','record-detail']){const b=$('#'+id);if(b)b.disabled=busy;}const b=$(source==='camera'?'#instant-camera':'#instant-library');if(b)setButtonLoading(b,busy,'保存しています…');const status=$('#instant-status');if(status&&text!=null)status.innerHTML=text;}
  async function saveInstantRecords(items){
    const saved=[];
    for(const item of items){
      const photo=await photoWithoutExif(item.file);
      const record={id:newId(),name:'',photo,photos:[photo],date:item.date,lat:item.lat,lng:item.lng,locationPrivate:false,prefecture:'',place:'',comment:'',category:'',species:'',scientificName:'',speciesRelation:relationCode(''),genus:'',family:'',order:'',mapId:'japan',tags:[],localAccountId:communitySession.accountId,postedAt:Date.now(),instant:true};
      await dbPutObservation(record);observations.push(record);saved.push(record);
    }
    requestPersistentStorage();
    return saved;
  }
  function finishInstant(saved){
    if(!saved.length)return;
    closeModal();renderBuiltInFilters();renderMapPins();renderBook();switchView('map-view');
    const last=saved[saved.length-1];
    if(observations.filter(mapMatches).some(o=>o.id===last.id))requestAnimationFrame(()=>selectMapRecord(last.id,{pan:'focus'}));
    notify('インスタント投稿で'+saved.length+'件保存しました。名前やジャンルは「編集」で入力できます');
  }
  async function instantPost(files,source){
    if(!communitySession)return notify('記録するにはログインしてください');
    if(files.length>INSTANT_MAX_FILES)return notify('一度に選べる写真は'+INSTANT_MAX_FILES+'枚までです');
    setRecordMenuBusy(true,'',source);
    try{
      const items=await Promise.all(files.map(async file=>{const meta=await readExif(file);return{file,lat:meta.lat,lng:meta.lng,date:meta.date||(source==='camera'?Date.now():file.lastModified||Date.now())};}));
      const located=items.filter(item=>item.lat!=null&&item.lng!=null),missing=items.filter(item=>!(item.lat!=null&&item.lng!=null));
      // カメラで撮った写真は位置情報が付かないことが多いので、その場の現在地を使う
      if(missing.length&&source==='camera'){
        try{const here=await currentPosition();missing.forEach(item=>{item.lat=here.lat;item.lng=here.lng;});located.push(...missing.splice(0));}
        catch(error){setRecordMenuBusy(false,null,source);return askInstantLocation(missing,[],error.message);}
      }
      const saved=await saveInstantRecords(located);
      if(missing.length){setRecordMenuBusy(false,null,source);return askInstantLocation(missing,saved);}
      finishInstant(saved);
    }catch(error){console.error(error);setRecordMenuBusy(false,'',source);notify(error.message||'保存できませんでした');}
  }
  // 位置情報のない写真：現在地で保存するか、詳しく記録する画面で地図から場所を選んでもらう
  function askInstantLocation(missing,saved,reason=''){
    const status=$('#instant-status');if(!status)return finishInstant(saved);
    const one=missing.length===1;
    status.innerHTML=`<p><strong>${saved.length?saved.length+'件を保存しました。':''}位置情報のない写真が${missing.length}枚あります。</strong><br>${reason?esc(reason)+'<br>':''}写真を撮った場所の近くにいるなら、現在地で保存できます。${one?'別の場所なら、詳しく記録する画面で地図から場所を選んでください。':'別の場所の写真は、1枚ずつ「詳しく記録する」から記録してください。'}</p><div class="button-row"><button type="button" id="instant-use-here" class="primary-button">現在地で保存</button>${one?'<button type="button" id="instant-open-editor" class="secondary-button">地図で場所を選ぶ</button>':''}<button type="button" id="instant-skip" class="secondary-button">${saved.length?'保存した分だけにする':'やめる'}</button></div>`;
    $('#instant-use-here').onclick=async()=>{
      const button=$('#instant-use-here');setButtonLoading(button,true,'現在地を取得しています…');
      try{const here=await currentPosition();missing.forEach(item=>{item.lat=here.lat;item.lng=here.lng;});finishInstant([...saved,...await saveInstantRecords(missing)]);}
      catch(error){setButtonLoading(button,false);notify(error.message||'保存できませんでした');}
    };
    if(one)$('#instant-open-editor').onclick=()=>{const file=missing[0].file;if(saved.length){renderBuiltInFilters();renderMapPins();renderBook();}openEditor();previewPhoto({target:{files:[file],value:''}});};
    $('#instant-skip').onclick=()=>saved.length?finishInstant(saved):closeModal();
  }
  function openEditor(existing){currentObservation=existing||null;selectedPhoto=null;sourceImage=null;cropChanged=false;editorPhotoItems=existing?observationPhotos(existing).map(blob=>({blob,isNew:false})):[];activePhotoIndex=0;editDraft=existing?{...existing}:{};const body=`<div class="form-field"><span>写真</span><div class="button-row"><button id="choose-photo" class="secondary-button">写真を追加</button><button id="take-photo" class="secondary-button">カメラで撮る</button></div><input id="photo-input" type="file" accept="image/*" multiple hidden><input id="camera-input" type="file" accept="image/*" capture="environment" hidden></div><div id="editor-photo-list" class="editor-photo-list"></div><p class="account-note">最大4枚。1枚目を地図と図鑑に表示します。</p><button id="remove-editor-photo" class="secondary-button" type="button">選択した写真を外す</button><img id="photo-preview" class="photo-preview" alt="写真プレビュー" hidden><div id="crop-controls" class="crop-controls" hidden><label>拡大<input id="crop-zoom" type="range" min="1" max="2.8" step=".05" value="1"></label><label>横位置<input id="crop-x" type="range" min="0" max="100" value="50"></label><label>縦位置<input id="crop-y" type="range" min="0" max="100" value="50"></label></div><p class="account-note">位置の調整範囲がない場合は、拡大すると横・縦に動かせます。</p><label class="form-field">生きものの名前<input id="obs-name" value="${esc(existing?.name||'')}" placeholder="例：アオサギ"></label><div class="taxonomy-row"><button id="taxonomy-search" class="secondary-button">GBIFで分類を検索</button><span id="taxonomy-status" class="account-note"></span></div><div id="taxonomy-results" class="taxonomy-results"></div><label class="form-field">種（和名）<input id="obs-species" value="${esc(existing?.species||'')}" placeholder="アオサギ"></label><label class="form-field">種の学名<input id="obs-scientific" value="${esc(existing?.scientificName||'')}"></label><label class="form-field">種との関係<select id="obs-relation"><option value="">なし</option>${SPECIES_RELATIONS.map(x=>`<option value="${esc(x.code)}" ${existing?.speciesRelation===x.code?'selected':''}>${esc(x.label)}</option>`).join('')}</select></label><div class="form-grid"><label class="form-field">属<input id="obs-genus" value="${esc(existing?.genus||'')}"></label><label class="form-field">科<input id="obs-family" value="${esc(existing?.family||'')}"></label><label class="form-field">目<input id="obs-order" value="${esc(existing?.order||'')}"></label><label class="form-field">ジャンル（必須）<select id="obs-category" required><option value="" disabled ${existing?.category?'':'selected'}>ジャンルを選んでください（必須）</option>${(existing?.category&&!CATEGORIES.includes(categoryLabel(existing.category))?[categoryLabel(existing.category),...CATEGORIES]:CATEGORIES).map(c=>`<option ${existing?.category&&categoryLabel(existing.category)===c?'selected':''}>${esc(c)}</option>`).join('')}</select></label></div><label class="form-field">撮影日時<input id="obs-date" type="datetime-local" value="${toLocalInput(existing?.date||Date.now())}"></label><label class="form-field">場所のメモ<input id="obs-place" value="${esc(existing?.place||'')}" placeholder="例：近所の公園"></label><button id="gps-button" class="secondary-button">現在地を使う</button><button id="pick-location" class="secondary-button">地図で場所を選ぶ</button><p id="location-status" class="account-note">${existing?coordinateLabel(existing):'写真の位置情報がない場合は、地図で指定できます。'}</p><label class="form-field privacy-choice"><input id="location-private" type="checkbox" ${existing?.locationPrivate?'checked':''}> 場所の詳細を非公開にする</label><label id="prefecture-field" class="form-field" ${existing?.locationPrivate?'':'hidden'}>表示する都道府県（必須）<select id="obs-prefecture"><option value="">選んでください</option>${PREFECTURE_CAPITALS.map(([name])=>`<option value="${name}" ${existing?.prefecture===name?'selected':''}>${name}</option>`).join('')}</select><small>地図と共有先には県庁所在地を表示し、正確な座標と場所メモは共有しません。</small></label><form id="editor-place-search" class="place-search editor-place-search" role="search" autocomplete="off"><input type="search" placeholder="地名で場所を探す" enterkeyhint="search" aria-label="地名で場所を探す"><button type="submit" class="secondary-button">検索</button></form><p class="place-search-message" role="status" aria-live="polite" hidden></p><div class="place-results" hidden></div><div id="editor-map" class="location-map" aria-label="観察場所を選ぶ地図"></div><p id="editor-map-status" class="account-note">地図をタップして観察場所を選べます。</p><label class="form-field">ひとことコメント<textarea id="obs-comment" rows="2">${esc(existing?.comment||'')}</textarea></label><div id="custom-tag-fields"></div><div class="modal-actions"><button id="editor-cancel" class="secondary-full">キャンセル</button><button id="editor-save" class="primary-button">${existing?'変更を保存':'記録を保存'}</button></div>`;const modal=showModal(existing?'観察記録を編集':'観察を記録',body);if(existing?.photo){const img=$('#photo-preview');img.src=photoUrl(existing);img.hidden=false;$('#crop-controls').hidden=false;}else if(sourceImage){const img=$('#photo-preview');img.src=sourceImage.src;img.hidden=false;$('#crop-controls').hidden=false;}renderEditorTags(existing);$('#editor-cancel').onclick=closeModal;$('#choose-photo').onclick=()=>$('#photo-input').click();$('#take-photo').onclick=()=>$('#camera-input').click();$('#photo-input').onchange=previewPhoto;$('#camera-input').onchange=previewPhoto;$('#crop-controls').oninput=updateCropPreview;$('#crop-controls').onchange=updateCropPreview;$('#gps-button').onclick=useCurrentLocation;$('#pick-location').onclick=pickLocation;$('#editor-save').onclick=saveObservation;$('#taxonomy-search').onclick=searchTaxonomy;$('#location-private').onchange=()=>{$('#prefecture-field').hidden=!$('#location-private').checked;};initEditorLocationMap(existing);initPlaceSearch($('#editor-place-search'),{onPlace:(place,name,message)=>{setEditorLocation(Number(place.lat),Number(place.lon),`「${name}」に設定しました`);if(editorLocationMap)showPlaceOnMap(editorLocationMap,place);message(`「${name}」に設定しました。細かい位置は、地図をタップして調整できます。`);}});$('#remove-editor-photo').onclick=removeEditorPhoto;renderEditorPhotoList();if(editorPhotoItems[0]?.blob)selectEditorPhoto(0);return modal;}
  function toLocalInput(value){const d=new Date(value);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}T${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;}
  function renderEditorTags(existing){const root=$('#custom-tag-fields');root.innerHTML=groups.map(g=>{const selected=new Set((existing?.tags||[]).filter(t=>t.groupId===g.id).map(t=>t.name));return `<fieldset class="tag-fieldset"><legend>${esc(g.name)}</legend><div class="tag-list">${g.tags.map(t=>`<label class="tag-choice"><input type="checkbox" data-group="${esc(g.id)}" value="${esc(t.name)}" ${selected.has(t.name)?'checked':''}><span class="tag-badge" style="background:${safeColor(t.colorHex)}">${esc(t.name)}</span></label>`).join('')}</div></fieldset>`;}).join('');}
  let selectedPhoto=null,sourceImage=null,cropSourceUrl=null,cropLoadVersion=0,cropChanged=false;
  let editorPhotoItems=[],activePhotoIndex=0,editorSelectionVersion=0;
  async function loadCropSource(file){
    const version=++cropLoadVersion;
    sourceImage=null;
    if(cropSourceUrl)URL.revokeObjectURL(cropSourceUrl);
    cropSourceUrl=URL.createObjectURL(file);
    const url=cropSourceUrl,image=new Image(),save=$('#editor-save');
    if(save)save.disabled=true;
    try{
      await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('写真を読み込めませんでした。JPEG・PNG・WebP形式の写真を選んでください。'));image.src=url;});
      if(version!==cropLoadVersion)return;
      sourceImage=image;$('#crop-controls').hidden=false;updateCropPreview();
    }catch(error){if(version===cropLoadVersion){selectedPhoto=null;notify(error.message);}}
    finally{if(version===cropLoadVersion&&save)save.disabled=false;}
  }
  function renderEditorPhotoList(){
    const root=$('#editor-photo-list');if(!root)return;
    root.innerHTML=editorPhotoItems.map((item,index)=>'<button type="button" data-photo-index="'+index+'" aria-pressed="'+(index===activePhotoIndex)+'"><img src="'+photoUrl({photo:item.blob})+'" alt="写真'+(index+1)+'"><span>写真'+(index+1)+'</span></button>').join('');
    root.onclick=event=>{const button=event.target.closest('[data-photo-index]');if(button)selectEditorPhoto(Number(button.dataset.photoIndex)).catch(error=>notify(error.message));};
    $('#choose-photo').disabled=editorPhotoItems.length>=4;$('#take-photo').disabled=editorPhotoItems.length>=4;
    $('#remove-editor-photo').disabled=!editorPhotoItems.length;
  }
  async function commitEditorPhoto(){
    const items=editorPhotoItems,index=activePhotoIndex;
    if(cropChanged&&sourceImage&&items[index]){
      const blob=await cropImage();items[index]={blob,isNew:false};
      if(items===editorPhotoItems&&index===activePhotoIndex)cropChanged=false;
    }
  }
  async function selectEditorPhoto(index){
    if(index<0||index>=editorPhotoItems.length)return;
    const version=++editorSelectionVersion;
    await commitEditorPhoto();if(version!==editorSelectionVersion||!$('#photo-preview'))return;activePhotoIndex=index;
    const item=editorPhotoItems[index];
    selectedPhoto=item.blob;cropChanged=item.isNew;
    $('#crop-zoom').value='1';$('#crop-x').value=$('#crop-y').value='50';
    renderEditorPhotoList();
    if(item.blob)await loadCropSource(item.blob);
    else{sourceImage=null;$('#photo-preview').hidden=true;$('#crop-controls').hidden=true;notify('この写真を取得できていません。同期するか写真を選び直してください。');}
  }
  async function removeEditorPhoto(){
    if(!editorPhotoItems.length)return;
    cropLoadVersion++;editorSelectionVersion++;editorPhotoItems.splice(activePhotoIndex,1);sourceImage=null;selectedPhoto=null;cropChanged=false;
    activePhotoIndex=Math.max(0,Math.min(activePhotoIndex,editorPhotoItems.length-1));
    renderEditorPhotoList();
    if(editorPhotoItems.length)await selectEditorPhoto(activePhotoIndex);
    else{$('#photo-preview').hidden=true;$('#crop-controls').hidden=true;$('#photo-preview').parentElement.hidden=true;}
  }
  async function previewPhoto(e){
    const files=[...(e.target.files||[])];e.target.value='';if(!files.length)return;
    if(editorPhotoItems.length+files.length>4){notify('写真は1件につき4枚までです。追加する枚数を減らしてください。');return;}
    try{
      const initial=editorPhotoItems.length===0&&!currentObservation;
      const items=editorPhotoItems;
      await commitEditorPhoto();
      if(items!==editorPhotoItems)return;
      const firstNew=editorPhotoItems.length;editorPhotoItems.push(...files.map(blob=>({blob,isNew:true})));
      await selectEditorPhoto(firstNew);
      if(initial){const meta=await readExif(files[0]);if(!$('#obs-date'))return;if(meta.date)$('#obs-date').value=toLocalInput(meta.date);if(meta.lat!=null)setEditorLocation(meta.lat,meta.lng,'写真の位置情報を読み取りました');}
    }catch(error){notify(error.message);}
  }
  async function prepareEditorPhotos(){
    if(!editorPhotoItems.length||editorPhotoItems.length>4)throw new Error('写真は1〜4枚で登録してください');
    const items=editorPhotoItems;
    await commitEditorPhoto();
    const photos=[];
    for(const item of items){
      if(!(item.blob instanceof Blob))throw new Error('未取得の写真があります。同期するか写真を選び直してください。');
      if(item.isNew){item.blob=await photoWithoutExif(item.blob);item.isNew=false;}
      photos.push(item.blob);
    }
    return photos;
  }
  async function readExif(file){try{const buf=await file.arrayBuffer();const v=new DataView(buf);if(v.getUint16(0)!==0xffd8)return{};let pos=2;while(pos+4<buf.byteLength){if(v.getUint8(pos)!==0xff)break;const marker=v.getUint8(pos+1),length=v.getUint16(pos+2);if(marker===0xe1&&length>10&&String.fromCharCode(...new Uint8Array(buf,pos+4,6))==='Exif\0\0'){const base=pos+10,le=v.getUint16(base)===0x4949,rd16=o=>v.getUint16(o,le),rd32=o=>v.getUint32(o,le),ifd0=base+rd32(base+4),count=rd16(ifd0);let exifOffset=0,gpsOffset=0,date='';for(let i=0;i<count;i++){const e=ifd0+2+i*12,tag=rd16(e);if(tag===0x8769)exifOffset=base+rd32(e+8);if(tag===0x8825)gpsOffset=base+rd32(e+8);}if(exifOffset){const n=rd16(exifOffset);for(let i=0;i<n;i++){const e=exifOffset+2+i*12;if(rd16(e)===0x9003){const off=base+rd32(e+8),size=rd32(e+4);date=String.fromCharCode(...new Uint8Array(buf,off,Math.min(size,32))).replace(/\0.*$/,'');break;}}}let lat=null,lng=null;if(gpsOffset){const n=rd16(gpsOffset),found={};for(let i=0;i<n;i++){const e=gpsOffset+2+i*12,tag=rd16(e),type=rd16(e+2),cnt=rd32(e+4),off=base+rd32(e+8);if(tag===1||tag===3){found[tag]=String.fromCharCode(v.getUint8(type===2&&cnt<=4?e+8:off));}if((tag===2||tag===4)&&type===5&&cnt>=3){const a=[];for(let k=0;k<3;k++){const p=off+k*8;a.push(rd32(p)/rd32(p+4));}found[tag]=a[0]+a[1]/60+a[2]/3600;}}if(found[2]!=null&&found[4]!=null){lat=found[2]*(found[1]==='S'?-1:1);lng=found[4]*(found[3]==='W'?-1:1);}}const d=date.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);return{date:d?new Date(+d[1],+d[2]-1,+d[3],+d[4],+d[5],+d[6]).getTime():null,lat,lng};}pos+=2+length;}return{};}catch{return{};}}
  function cropBounds(image,zoom,x,y,ratio=4/3){
    const width=image.naturalWidth,height=image.naturalHeight;
    let sw=width/zoom,sh=height/zoom;
    if(sw/sh>ratio)sw=sh*ratio;else sh=sw/ratio;
    return {sx:(width-sw)*x,sy:(height-sh)*y,sw,sh};
  }
  function drawCrop(canvas){
    const bounds=cropBounds(sourceImage,Number($('#crop-zoom').value),Number($('#crop-x').value)/100,Number($('#crop-y').value)/100);
    canvas.getContext('2d').drawImage(sourceImage,bounds.sx,bounds.sy,bounds.sw,bounds.sh,0,0,canvas.width,canvas.height);
    return bounds;
  }
  function updateCropPreview(event){
    const img=$('#photo-preview');if(!img||!sourceImage)return;
    if(event)cropChanged=true;
    const canvas=document.createElement('canvas');canvas.width=600;canvas.height=450;
    const bounds=drawCrop(canvas);
    img.style.transform='none';img.style.objectPosition='center';img.src=canvas.toDataURL('image/jpeg',.9);img.hidden=false;
    if(img.parentElement?.classList.contains('photo-frame'))img.parentElement.hidden=false;
    $('#crop-x').disabled=sourceImage.naturalWidth-bounds.sw<.01;
    $('#crop-y').disabled=sourceImage.naturalHeight-bounds.sh<.01;
  }
  function cropImage(){return new Promise((resolve,reject)=>{
    if(!cropChanged&&editorPhotoItems[activePhotoIndex]?.blob){resolve(editorPhotoItems[activePhotoIndex].blob);return;}
    if(!sourceImage){reject(new Error('写真の読み込みが完了してから保存してください'));return;}
    const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=900;drawCrop(canvas);
    canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('写真を処理できませんでした')),'image/jpeg',.88);
  });}
  async function useCurrentLocation(){const status=$('#location-status');if(!navigator.geolocation){status.textContent='このブラウザでは位置情報を利用できません。';return;}status.textContent='現在地を取得しています…';navigator.geolocation.getCurrentPosition(p=>{setEditorLocation(p.coords.latitude,p.coords.longitude,'現在地を設定しました');},err=>{status.textContent=err.code===1?'位置情報の利用が許可されていません。ブラウザ設定で許可してください。':'現在地を取得できませんでした。';},{enableHighAccuracy:true,timeout:12000});}
  function setEditorLocation(lat,lng,label){const valid=coordinatePoint(lat,lng);if(!valid){notify('位置情報が正しくありません。地図から場所を選んでください。');return;}({lat,lng}=valid);pendingPlace=valid;const status=$('#location-status');if(status)status.textContent=`${label}：${lat.toFixed(5)}, ${lng.toFixed(5)}`;if(editorLocationMap){const point=[lat,lng];editorLocationMap.setView(point,Math.max(editorLocationMap.getZoom(),12));if(editorLocationMarker)editorLocationMarker.setLatLng(point);else editorLocationMarker=L.marker(point,{icon:L.divIcon({className:'location-pin',html:'●',iconSize:[26,32],iconAnchor:[13,28]})}).addTo(editorLocationMap);}}
  function initEditorLocationMap(existing){const el=$('#editor-map');if(!el||typeof L==='undefined')return;requestAnimationFrame(()=>{if(!el.isConnected)return;const selected=(pendingPlace&&coordinatePoint(pendingPlace.lat,pendingPlace.lng))||(existing?recordPoint(existing):null);editorLocationMap=L.map(el,{zoomControl:true,scrollWheelZoom:false,tap:true}).setView(selected?[selected.lat,selected.lng]:[36.2,138.25],selected?12:5);const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(editorLocationMap);tiles.on('tileerror',()=>{const status=$('#editor-map-status');if(status)status.textContent='地図を読み込めませんでした。通信環境を確認して再度お試しください。';});if(selected){editorLocationMarker=L.marker([selected.lat,selected.lng],{icon:L.divIcon({className:'location-pin',html:'●',iconSize:[26,32],iconAnchor:[13,28]})}).addTo(editorLocationMap);}editorLocationMap.on('click',event=>{setEditorLocation(event.latlng.lat,event.latlng.lng,'地図で場所を設定しました');const found=$('#editor-place-search')?.nextElementSibling;if(found)found.hidden=true;});requestAnimationFrame(()=>editorLocationMap?.invalidateSize());});}
  function pickLocation(){const el=$('#editor-map');if(!el)return;el.scrollIntoView({behavior:'smooth',block:'center'});setTimeout(()=>editorLocationMap?.invalidateSize(),250);}
  async function saveObservation(){const name=$('#obs-name').value.trim();if(!name)return notify('生きものの名前を入力してください');if(!CATEGORIES.includes($('#obs-category').value))return notify('ジャンルを選択してください');const coords=(pendingPlace&&coordinatePoint(pendingPlace.lat,pendingPlace.lng))||(currentObservation?recordPoint(currentObservation):null);if(!coords){notify('現在地を使うか、地図で観察場所を選んでください');return;}try{const photos=await prepareEditorPhotos(),photo=photos[0];const tags=$$('#custom-tag-fields input:checked').map(x=>({groupId:x.dataset.group,name:x.value}));const locationPrivate=$('#location-private').checked,prefecture=$('#obs-prefecture').value;if(locationPrivate&&!prefecture)return requirePrefecture();const record={...(currentObservation||{}),id:currentObservation?.id||newId(),name,photo,photos,date:new Date($('#obs-date').value).getTime(),lat:coords.lat,lng:coords.lng,locationPrivate,prefecture:locationPrivate?prefecture:'',place:$('#obs-place').value.trim(),comment:$('#obs-comment').value.trim(),category:$('#obs-category').value,species:$('#obs-species').value.trim(),scientificName:$('#obs-scientific').value.trim(),speciesRelation:relationCode($('#obs-relation').value),genus:$('#obs-genus').value.trim(),family:$('#obs-family').value.trim(),order:$('#obs-order').value.trim(),mapId:'japan',tags,localAccountId:communitySession.accountId,postedAt:currentObservation?.postedAt||currentObservation?.date||Date.now(),instant:false};if(record.isShared||record.owner?.accountId===communitySession?.accountId){if(!communitySession)throw new Error('共有中の記録を編集するにはログインしてください。');await uploadObservation(record,true);}await dbPutObservation(record);const ix=observations.findIndex(o=>o.id===record.id);if(ix>=0)observations[ix]=record;else observations.push(record);selectedPhoto=null;sourceImage=null;closeModal();renderBuiltInFilters();renderMapPins();renderBook();notify('観察記録を保存しました');requestPersistentStorage();}catch(err){console.error(err);notify(err.message||'保存できませんでした。写真サイズを小さくしてお試しください。');}}
  function requirePrefecture(){const field=$('#obs-prefecture');field.focus();field.scrollIntoView({behavior:'smooth',block:'center'});notify('保存するには都道府県を選んでください');}
  function serverObservation(o,shared){const tagValues={};for(const t of o.tags||[])(tagValues[t.groupId]??=[]).push(t.name);const point=mapPoint(o);if(!point)throw new Error('位置情報がありません。記録を編集して場所を指定してください。');return{id:o.id,name:o.name,photoCount:observationPhotos(o).length,dateMillis:o.date,latitude:point.lat,longitude:point.lng,place:o.locationPrivate?'':o.place||'',locationPrivate:!!o.locationPrivate,prefecture:o.locationPrivate?o.prefecture||'':'',comment:o.comment||'',category:o.category||'その他',species:o.species||'',speciesScientificName:o.scientificName||'',speciesRelation:relationCode(o.speciesRelation),genus:o.genus||'',family:o.family||'',order:o.order||'',tags:(o.tags||[]).map(t=>t.name),tagValues,shared,oshi:!!o.oshi};}
  function photoWithoutExif(blob){return new Promise((resolve,reject)=>{const url=URL.createObjectURL(blob),image=new Image();image.onload=()=>{const scale=Math.min(1,1800/Math.max(image.naturalWidth,image.naturalHeight)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);URL.revokeObjectURL(url);canvas.toBlob(result=>result?resolve(result):reject(new Error('写真を処理できませんでした')),'image/jpeg',.85);};image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('写真を読み込めませんでした'));};image.src=url;});}
  async function uploadObservation(o,update,syncGroups=true){
    if(!communitySession)throw new Error('コミュニティへログインしてください。');
    const photos=observationPhotos(o);
    if(photos.length<1||photos.length>4||photos.some(photo=>!(photo instanceof Blob)))throw new Error('全写真を取得してから共有してください。写真は最大4枚です。');
    if(photos.length>1){const response=await piFetch('/api/v1/status');const status=await response.json();if(!response.ok||status.maxPhotosPerObservation<photos.length||!status.maxPhotosPerObservation)throw new Error('複数写真を共有するには写真サーバーの更新が必要です');}
    if(syncGroups)await serverRequest('/api/v1/tag-groups',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({groups:groups.filter(g=>!g.sharedOwner||g.sharedOwner===communitySession.accountId)})});
    const form=new FormData();form.append('metadata',JSON.stringify(serverObservation(o,!!o.isShared)));
    for(let index=0;index<photos.length;index++){const photo=o.locationPrivate?await photoWithoutExif(photos[index]):photos[index];form.append(index===0?'photo':'photo'+(index+1),photo,o.id+'-'+(index+1)+'.jpg');}
    return serverRequest(update?'/api/v1/observations/'+encodeURIComponent(o.id):'/api/v1/observations',{method:update?'PUT':'POST',body:form});
  }
  function openBulkShare(){
    if(!communitySession?.communityMember)return notify('まとめて共有するにはコミュニティへの参加が必要です');
    const accountId=communitySession.accountId,selected=new Set();
    const eligible=()=>observations.filter(o=>!o.isShared&&!o.instant&&isOwnObservation(o)&&(!o.owner?.accountId||o.owner.accountId===accountId))
      .sort((a,b)=>guidePostedAt(b)-guidePostedAt(a));
    let busy=false;
    showModal('まとめて共有','<p>未共有の自分の投稿を選んでください。写真・撮影日時・場所・タグ・コメントを公開します。</p><div class="bulk-share-tools"><span id="bulk-share-count">0件選択</span><button type="button" id="bulk-share-all" class="quiet-button">すべて選択</button><button type="button" id="bulk-share-clear" class="quiet-button">解除</button></div><div id="bulk-share-list" class="bulk-share-list"></div><p id="bulk-share-status" role="status" class="account-note"></p><div class="modal-actions"><button type="button" id="bulk-share-cancel" class="secondary-full">キャンセル</button><button type="button" id="bulk-share-confirm" class="primary-button">選択した投稿を共有</button></div>');
    const render=()=>{
      const items=eligible();
      $('#bulk-share-count').textContent=selected.size+'件選択';
      $('#bulk-share-confirm').disabled=busy||!items.some(o=>selected.has(o.id));$('#bulk-share-confirm').classList.toggle('is-loading',busy);
      $('#bulk-share-all').disabled=busy||!items.length;
      $('#bulk-share-clear').disabled=busy||!selected.size;
      $('#bulk-share-cancel').disabled=busy;
      $('#modal-close').disabled=busy;
      $('#bulk-share-list').innerHTML=items.length?items.map(o=>{
        const place=o.locationPrivate?esc(o.prefecture||'都道府県未選択')+'の県庁所在地':esc(coordinateLabel(o))+' '+esc(o.place||'');
        const tags=(o.tags||[]).map(t=>t.name).join('・')||'なし';
        return '<label class="bulk-share-item"><input type="checkbox" data-bulk-id="'+esc(o.id)+'" '+(selected.has(o.id)?'checked ':'')+(busy?'disabled':'')+'><span class="bulk-share-photo">'+(o.photo?'<img src="'+photoUrl(o)+'" alt="">':'写真未取得')+'</span><span class="bulk-share-info"><strong>'+esc(o.name)+'</strong><small>'+esc(localDateTime(o.date))+'・写真'+observationPhotos(o).length+'枚</small><small>公開場所：'+place+'</small><small>タグ：'+esc(tags)+'</small>'+(o.comment?'<small>コメント：'+esc(o.comment)+'</small>':'')+'</span></label>';
      }).join(''):'<p>未共有の投稿はありません。</p>';
    };
    $('#bulk-share-list').onchange=event=>{const input=event.target.closest('[data-bulk-id]');if(!input||busy)return;input.checked?selected.add(input.dataset.bulkId):selected.delete(input.dataset.bulkId);render();};
    $('#bulk-share-all').onclick=()=>{eligible().forEach(o=>selected.add(o.id));render();};
    $('#bulk-share-clear').onclick=()=>{selected.clear();render();};
    $('#bulk-share-cancel').onclick=closeModal;
    $('#bulk-share-confirm').onclick=async()=>{
      if(busy||communitySession?.accountId!==accountId)return;
      const items=eligible().filter(o=>selected.has(o.id));if(!items.length)return;
      busy=true;$('#modal-root .modal').dataset.busy='true';render();
      const status=$('#bulk-share-status'),failures=[];
      let shared=0;
      try{
        await serverRequest('/api/v1/tag-groups',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({groups:groups.filter(g=>!g.sharedOwner||g.sharedOwner===accountId)})});
        for(let index=0;index<items.length;index++){
          if(communitySession?.accountId!==accountId){failures.push('アカウントが切り替わりました');break;}
          const o=items[index];status.textContent='共有中 '+(index+1)+'/'+items.length+'件…';
          try{
            if(o.locationPrivate&&!o.prefecture)throw new Error('編集画面で都道府県を選んでください');
            await uploadObservation({...o,isShared:true},!!o.owner?.accountId,false);
            const member=communityMembers.find(m=>m.accountId===accountId);
            o.isShared=true;o.owner={accountId,displayName:communitySession.displayName,loginName:member?.loginName||communitySession.displayName};
            await dbPutObservation(o);selected.delete(o.id);shared++;
          }catch(error){failures.push(o.name+'：'+(error.message||'共有できませんでした'));}
        }
        renderSharingFilters();renderMapPins();renderBook();
        if(!failures.length){closeModal();notify(shared+'件をコミュニティに共有しました');return;}
        status.textContent=shared+'件共有しました。失敗した'+failures.length+'件は選択を残しています。\n'+failures.join('\n');
      }catch(error){status.textContent='共有を開始できませんでした：'+(error.message||'通信エラー');}
      finally{busy=false;if($('#bulk-share-list')){delete $('#modal-root .modal').dataset.busy;render();}}
    };
    render();
  }
  async function toggleObservationSharing(id){
    if(!communitySession?.communityMember)return notify('共有するにはコミュニティへの参加が必要です');
    const o=observations.find(x=>x.id===id);if(!o)return;
    const share=!o.isShared;
    if(share&&o.instant)return notify(INSTANT_SHARE_MESSAGE);
    if(!share&&!confirm('「'+o.name+'」の共有を停止しますか？'))return;
    const perform=async()=>{
      const button=$('#share-preview-confirm');setButtonLoading(button,true,share?'共有しています…':'停止しています…');
      try{
        if(share){
          await uploadObservation({...o,isShared:true},!!o.owner?.accountId);
          o.isShared=true;
          const member=communityMembers.find(m=>m.accountId===communitySession.accountId);
          o.owner={accountId:communitySession.accountId,displayName:communitySession.displayName,loginName:member?.loginName||communitySession.displayName};
        }else{await uploadObservation({...o,isShared:false},true);o.isShared=false;}
        await dbPutObservation(o);closeModal();renderSharingFilters();renderMapPins();renderBook();
        notify(share?'コミュニティに共有しました':'共有を停止しました');
      }catch(error){notify(error.message||'共有設定を変更できませんでした');if(button?.isConnected)setButtonLoading(button,false);}
    };
    if(!share)return perform();
    const tagNames=(o.tags||[]).map(tag=>tag.name).join('・')||'なし';
    const photos=observationPhotos(o);
    const images=photos.map((photo,index)=>photo instanceof Blob?'<img src="'+photoUrl({photo})+'" alt="写真'+(index+1)+'">':'<span>写真未取得</span>').join('');
    showModal('共有前に確認','<div class="share-preview-photos">'+images+'</div><p><strong>'+esc(o.name)+'</strong>（'+esc(o.category)+'）・写真'+photos.length+'枚</p><p>撮影日時：'+esc(localDateTime(o.date))+'</p><p>公開する場所：'+(o.locationPrivate?esc(o.prefecture)+'の県庁所在地':esc(coordinateLabel(o))+' '+esc(o.place||''))+'</p><p>タグ：'+esc(tagNames)+'</p><p>コメント：'+esc(o.comment||'なし')+'</p><div class="modal-actions"><button type="button" id="share-preview-cancel" class="secondary-full">戻る</button><button type="button" id="share-preview-confirm" class="primary-button">共有する</button></div>');
    $('#share-preview-cancel').onclick=()=>showObservation(id);
    $('#share-preview-confirm').onclick=perform;
  }
  async function searchTaxonomy(){const query=$('#obs-name').value.trim();if(!query)return notify('生きものの名前を先に入力してください');$('#taxonomy-status').textContent='GBIFを検索しています…';$('#taxonomy-results').innerHTML='';try{const url=`https://api.gbif.org/v1/species/search?q=${encodeURIComponent(query)}&qField=VERNACULAR&rank=SPECIES&status=ACCEPTED&limit=8`;let response=await fetch(url);let data=await response.json();let results=data.results||[];if(!results.length){response=await fetch(`https://api.gbif.org/v1/species/search?q=${encodeURIComponent(query)}&qField=SCIENTIFIC&rank=SPECIES&status=ACCEPTED&limit=8`);data=await response.json();results=data.results||[];}if(!results.length){$('#taxonomy-status').textContent='候補が見つかりません。手入力できます。';return;}$('#taxonomy-status').textContent='候補から選択してください';$('#taxonomy-results').innerHTML=results.map((r,i)=>`<button class="taxonomy-result" data-taxonomy="${i}">${esc(r.vernacularName||query)}<small>${esc(r.canonicalName||r.scientificName)} · 種</small></button>`).join('');$('#taxonomy-results').onclick=async e=>{const i=e.target.closest('[data-taxonomy]')?.dataset.taxonomy;if(i==null)return;const candidate=results[Number(i)];$('#taxonomy-status').textContent='分類情報を取得しています…';try{const lineage=await getLineage(candidate);$('#obs-name').value=candidate.vernacularName||query;$('#obs-species').value=candidate.vernacularName||query;$('#obs-scientific').value=candidate.canonicalName||candidate.scientificName||'';$('#obs-genus').value=lineage.GENUS||'';$('#obs-family').value=lineage.FAMILY||'';$('#obs-order').value=lineage.ORDER||'';$('#taxonomy-results').innerHTML='';$('#taxonomy-status').textContent='分類を入力しました。必要に応じて編集できます。';}catch(err){$('#taxonomy-status').textContent='種名を入力しました。上位分類は手入力してください。';$('#obs-species').value=candidate.vernacularName||query;$('#obs-scientific').value=candidate.canonicalName||candidate.scientificName||'';}};}catch(err){$('#taxonomy-status').textContent='検索できませんでした。通信環境をご確認ください。';}}
  async function getLineage(candidate){const arr=await (await fetch(`https://api.gbif.org/v1/species/${candidate.key}/parents`)).json();const rankMap={};for(const t of [...arr,candidate])rankMap[String(t.rank||'').toUpperCase()]=t;const entries=await Promise.all(['GENUS','FAMILY','ORDER'].map(async rank=>{const t=rankMap[rank];if(!t)return[rank,''];try{const names=await(await fetch(`https://api.gbif.org/v1/species/${t.key}/vernacularNames`)).json();const jp=names.filter(n=>String(n.language||'').toLowerCase()==='ja').sort((a,b)=>Number(b.preferred)-Number(a.preferred))[0];return[rank,jp?.vernacularName||t.canonicalName||t.scientificName||''];}catch{return[rank,t.canonicalName||t.scientificName||''];}}));return Object.fromEntries(entries);}
  function renderDetailPhotos(o){
    attachRelatedObservations(o);
    const photos=observationPhotos(o),frame=$('#modal-root .detail-photo'),image=frame.querySelector('.photo-preview');
    const missing=document.createElement('p');missing.className='detail-photo-missing';missing.textContent='この写真は未取得です。共有記録を同期してください。';frame.append(missing);
    let index=0;
    const pager=document.createElement('div');pager.className='photo-pager';
    pager.innerHTML='<button type="button" class="secondary-button">前へ</button><span></span><button type="button" class="secondary-button">次へ</button>';
    const [prev,next]=pager.querySelectorAll('button'),label=pager.querySelector('span');
    const render=()=>{const photo=photos[index];image.hidden=!photo;missing.hidden=!!photo;image.src=photoUrl({photo});image.alt=o.name+' 写真'+(index+1);label.textContent=(index+1)+' / '+photos.length;prev.disabled=index===0;next.disabled=index===photos.length-1;};
    prev.onclick=()=>{if(index>0){index--;render();}};next.onclick=()=>{if(index<photos.length-1){index++;render();}};
    if(photos.length>1)frame.after(pager);render();
  }
  function decorateObservationDetail(o){
    const point=mapPoint(o),button=document.createElement('button');
    button.className='secondary-button wide';button.textContent='地図で見る';button.disabled=!point;
    button.onclick=()=>showObservationOnMap(o);
    $('#modal-root .modal-actions')?.before(button);
    if(!point)return;
    const link=document.createElement('a');link.className='secondary-button map-link';
    link.href='https://www.google.com/maps/search/?api=1&query='+point.lat+','+point.lng;
    link.target='_blank';link.rel='noopener noreferrer';link.textContent='この地点をGoogleマップで確認';
    $('#modal-root .modal-actions')?.before(link);
  }
  function attachRelatedObservations(o){
    // カレンダーと同じまとめ方（種（和名）→名前、ひらがなとカタカナは同じ）。名前のない記録（インスタント投稿など）は、ほかの記録とまとめない
    const title=record=>normalizeCreatureName(bookLabel(record));
    if(!title(o))return;
    const related=observations.filter(record=>title(record)===title(o)).sort(guideOrder);
    const summary=document.createElement('section');
    summary.className='species-summary';
    summary.innerHTML='<strong>この生きものの観察：'+related.length+'件</strong><span>初回：'+esc(localDateTime(Math.min(...related.map(x=>Number(x.date)||0))))+'<br>最新：'+esc(localDateTime(Math.max(...related.map(x=>Number(x.date)||0))))+'</span>';
    $('#modal-root .detail-photo').before(summary);
    if(related.length<2)return;
    const section=document.createElement('section');section.className='related-observations';section.setAttribute('aria-label','同じ生きものの投稿');
    section.innerHTML=`<h3>同じ生きものの投稿（${related.length}件）</h3><p>写真を選ぶと、その投稿の詳細を開きます</p><div class="related-posts">${related.map(record=>{
      const selected=record.id===o.id,author=record.isShared?(ownerFor(record)?.displayName||record.owner?.displayName||record.owner?.loginName||record.owner?.accountId||'共有者'):'自分の記録';
      return `<div class="related-post-wrap"><button type="button" class="related-post" data-related-post="${esc(record.id)}" aria-pressed="${selected}" aria-label="${esc(author+'・'+localDateTime(record.date)+'の詳細を開く')}"><span class="related-photo" style="--genre-color:${categoryColor(record.category)}">${record.photo?`<img src="${photoUrl(record)}" alt="${esc(record.name)}">`:'<span>写真未取得</span>'}</span><strong>${esc(author)}</strong><small>${esc(localDateTime(record.date))}</small>${selected?'<small class="related-selected">表示中</small>':''}</button>${isOwnObservation(record)?`<button type="button" class="related-edit" data-edit-related="${esc(record.id)}" aria-label="${esc(record.name)}の記録を編集">✎ 編集</button>`:''}</div>`;
    }).join('')}</div>`;
    $('#modal-root .detail-photo').before(section);
    section.onclick=event=>{const edit=event.target.closest('[data-edit-related]');if(edit){const record=observations.find(item=>item.id===edit.dataset.editRelated);if(record&&isOwnObservation(record))openEditor(record);return;}const button=event.target.closest('[data-related-post]');if(button&&button.dataset.relatedPost!==o.id)showObservation(button.dataset.relatedPost);};
    $('.related-post[aria-pressed=true]',section)?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function showObservation(id){const o=observations.find(x=>x.id===id);if(!o)return;const body=`<div class="detail-photo" style="--genre-color:${categoryColor(o.category)}"><img class="photo-preview" src="${photoUrl(o)}" alt="${esc(mapRecordName(o))}">${avatarBadge(o)}</div><h3 style="color:#d9d917;margin:13px 0 4px">${esc(mapRecordName(o))}</h3>${o.instant?'<p class="instant-note">インスタント投稿です。共有するには「編集」で名前とジャンルを入力して保存してください。</p>':''}<p>${esc(o.category||'ジャンル未入力')} · ${esc(seasonFor(o.date).name)}<br>撮影：${esc(localDateTime(o.date))}${Number(o.postedAt)>0?`<br>投稿：${esc(localDateTime(o.postedAt))}`:''}</p><p>${o.locationPrivate?`場所の詳細は非公開です（${esc(o.prefecture)}の県庁所在地）`:esc(o.place||'場所のメモなし')}<br>${coordinateLabel(o)}</p>${o.species?`<p>種：${esc(o.species)}${relationLabel(o.speciesRelation)?`（${esc(relationLabel(o.speciesRelation))}）`:''}</p>`:relationLabel(o.speciesRelation)?`<p>種との関係：${esc(relationLabel(o.speciesRelation))}</p>`:''}${o.scientificName?`<p>学名：<i>${esc(o.scientificName)}</i></p>`:''}${o.genus?`<p>属：${esc(o.genus)}　科：${esc(o.family)}　目：${esc(o.order)}</p>`:''}${o.comment?`<p>${esc(o.comment)}</p>`:''}${o.isShared&&o.owner?.accountId?`<p>共有者：${esc(ownerFor(o)?.displayName||o.owner.displayName||o.owner.loginName||o.owner.accountId)}</p>`:''}${(o.tags||[]).map(t=>{const g=groupForTag(o,t.groupId),tag=g?.tags.find(x=>x.name===t.name);return `<span class="tag-badge" style="background:${safeColor(tag?.colorHex)}">${esc(t.name)}</span>`}).join('')}<div class="modal-actions detail-actions"><button id="detail-share" class="secondary-full">${o.isShared?'共有を停止':'コミュニティに共有'}</button><button id="detail-edit" class="secondary-full">編集</button><button id="detail-survey" class="secondary-full">調査の地点に入れる</button><button id="detail-delete" class="secondary-full" style="color:#ff9b9b">削除</button></div>`;showModal('観察記録',body);$('.modal').dataset.observationId=id;renderDetailPhotos(o);decorateObservationDetail(o);attachObservationLikes(o);attachObservationOshi(o);attachObservationComments(o);const isOther=o.owner?.accountId&&communitySession?.accountId!==o.owner.accountId;$('.detail-actions').hidden=!!isOther;$('#detail-share').hidden=!!isOther;$('#detail-edit').hidden=!!isOther;$('#detail-survey').hidden=!!isOther;$('#detail-survey').onclick=()=>chooseSurveySpots(o);$('#detail-delete').hidden=!!isOther;$('#detail-share').onclick=()=>toggleObservationSharing(o.id);$('#detail-edit').onclick=()=>{if(isOther)return notify('他のメンバーの記録は編集できません');closeModal();openEditor(o);};$('#detail-delete').onclick=async()=>{if(isOther)return notify('他のメンバーの記録は削除できません');if(!confirm(o.owner?.accountId===communitySession?.accountId?'この記録をサーバーと端末から削除しますか？':'この観察記録を削除しますか？'))return;try{if(o.owner?.accountId===communitySession?.accountId)await serverRequest(`/api/v1/observations/${encodeURIComponent(o.id)}`,{method:'DELETE'});await dbDeleteObservation(o.id);observations=observations.filter(x=>x.id!==o.id);closeModal();renderBook();renderMapPins();notify('記録を削除しました');}catch(e){notify(e.message||'削除できませんでした');}};}
  let modalCleanup=null,reactionRefreshPending=false,reactionRevision=0;
  const reactionRevisions=new Map();
  const guideLikes=o=>o.isShared?Math.max(0,Number(o.likeCount)||0):0;
  const guidePostedAt=o=>Number(o.postedAt||o.createdAt||o.date)||0;
  // 図鑑の代表写真：いいねの多いもの → 推し写真 → 新しいもの
  const guideOrder=(a,b)=>guideLikes(b)-guideLikes(a)||(b.oshi?1:0)-(a.oshi?1:0)||guidePostedAt(b)-guidePostedAt(a)||String(b.id).localeCompare(String(a.id));
  async function applyReaction(o,reaction){
    reactionRevision++;
    reactionRevisions.set(o.id,reactionRevision);
    o.likeCount=Math.max(0,Number(reaction.likeCount)||0);o.likedByMe=!!reaction.likedByMe;if('oshi' in reaction)o.oshi=!!reaction.oshi;
    if(reaction.createdAt)o.postedAt=Number(reaction.createdAt);
    await dbPutObservation(o);renderBook();renderMapPins();
  }
  async function refreshGuideReactions(){
    if(!communitySession?.communityMember||reactionRefreshPending)return;
    const token=communitySession.token,revision=reactionRevision;reactionRefreshPending=true;
    try{
      const response=await serverRequest('/api/v1/observations/reactions/summary');if(communitySession?.token!==token)return;
      const byId=new Map(response.reactions.map(reaction=>[reaction.id,reaction]));
      for(const o of observations){const reaction=byId.get(o.id);if(!reaction||(reactionRevisions.get(o.id)||0)>revision)continue;o.likeCount=Math.max(0,Number(reaction.likeCount)||0);o.likedByMe=!!reaction.likedByMe;if('oshi' in reaction)o.oshi=!!reaction.oshi;o.postedAt=Number(reaction.createdAt)||o.postedAt;await dbPutObservation(o);}
      renderBook();renderMapPins();
    }catch{}finally{reactionRefreshPending=false;}
  }
  function attachObservationLikes(o){
    if(!o.isShared||!o.owner?.accountId||!communitySession?.communityMember)return;
    const frame=$('#modal-root .detail-photo'),root=document.createElement('section'),status=document.createElement('p');
    root.className='observation-likes';frame.append(root);status.className='social-error like-status';status.setAttribute('role','status');status.hidden=true;frame.after(status);
    const token=communitySession.token,own=o.owner.accountId===communitySession.accountId,state={count:guideLikes(o),liked:false,busy:true,available:false,error:''};
    const valid=()=>root.isConnected&&communitySession?.token===token;
    function render(){
      if(!valid())return;
      const label=state.error?'いいねを再取得':`いいね ${state.count}件`+(own?'。自分の投稿にはいいねを付けられません':state.liked?'。タップして取り消し':'。タップしていいね');
      root.innerHTML=`<button type="button" class="like-button" aria-label="${esc(label)}" title="${esc(label)}" aria-pressed="${state.liked}" ${state.busy||(!state.error&&(!state.available||own))?'disabled':''}><span class="like-symbol" aria-hidden="true">${state.error?'!':state.liked?'♥':'♡'}</span><span class="like-count" aria-hidden="true">${state.error?'再取得':state.count}</span></button>`;
      status.textContent=state.error;status.hidden=!state.error;
      $('.like-button',root).onclick=()=>load(state.error?'GET':state.liked?'DELETE':'PUT');
    }
    async function load(method){
      if(!valid()||((method==='PUT'||method==='DELETE')&&(own||state.busy||!state.available)))return;
      state.busy=true;state.error='';render();
      try{const response=await serverRequest('/api/v1/observations/'+encodeURIComponent(o.id)+'/likes',{method});if(!valid())return;const reaction=response.reaction;state.count=Math.max(0,Number(reaction.likeCount)||0);state.liked=!!reaction.likedByMe;state.available=true;await applyReaction(o,reaction);}
      catch(error){state.error=error.message||'いいねを取得できませんでした';}
      finally{state.busy=false;render();}
    }
    render();load('GET');
  }
  // ---- 推し写真：自分の記録にはいいねできない代わりに、☆で「推す」。並べ方で、いいねの次に優先する ----
  // サーバーにある記録（共有したことのある記録）はサーバーにも保存し、ほかの人の並べ方にも効くようにする
  function attachObservationOshi(o){
    const frame=$('#modal-root .detail-photo');if(!frame)return;
    const own=isOwnObservation(o)||(!o.owner?.accountId&&!o.isShared);
    if(!own&&!o.oshi)return;
    const root=document.createElement('section');root.className='observation-oshi';
    // いいねのボタンがあるときは、その左に並べる
    if($('.observation-likes',frame))root.classList.add('beside-likes');
    frame.append(root);
    const token=communitySession?.token;let busy=false;
    function render(){
      if(!own){root.innerHTML='<span class="oshi-button oshi-badge" role="img" aria-label="投稿した人の推し写真" title="投稿した人の推し写真"><span class="oshi-symbol" aria-hidden="true">★</span><span class="oshi-label" aria-hidden="true">推し</span></span>';return;}
      const label=o.oshi?'推し写真です。タップして推すのをやめる':'タップしてこの写真を推す';
      root.innerHTML=`<button type="button" class="oshi-button" aria-pressed="${!!o.oshi}" aria-label="${label}" title="${label}"${busy?' disabled':''}><span class="oshi-symbol" aria-hidden="true">${o.oshi?'★':'☆'}</span><span class="oshi-label" aria-hidden="true">${o.oshi?'推し':'推す'}</span></button>`;
      $('.oshi-button',root).onclick=toggle;
    }
    async function toggle(){
      if(busy)return;const next=!o.oshi;busy=true;render();
      try{
        if(o.owner?.accountId){const response=await serverRequest('/api/v1/observations/'+encodeURIComponent(o.id)+'/oshi',{method:next?'PUT':'DELETE'});if(communitySession?.token!==token)return;o.oshi=!!response.reaction?.oshi;}
        else o.oshi=next;
        await dbPutObservation(o);renderBook();renderMapPins();
        notify(o.oshi?'推し写真にしました':'推すのをやめました');
      }catch(error){notify(error.message||'推しを変更できませんでした');}
      finally{busy=false;if(root.isConnected)render();}
    }
    render();
  }
  function commentThreads(comments){
    const sorted=[...comments].sort((a,b)=>a.createdAt-b.createdAt||a.id.localeCompare(b.id)),ids=new Set(sorted.map(c=>c.id)),children=new Map();
    for(const c of sorted){const list=children.get(c.parentId)||[];list.push(c);children.set(c.parentId,list);}
    const stack=sorted.filter(c=>!ids.has(c.parentId)).reverse().map(c=>[c,0]),result=[],visited=new Set();
    while(stack.length){const[c,depth]=stack.pop();if(visited.has(c.id))continue;visited.add(c.id);result.push([c,depth]);for(const child of [...(children.get(c.id)||[])].reverse())stack.push([child,depth+1]);}
    return result;
  }
  function attachObservationComments(o){
    const root=document.createElement('section');root.className='observation-comments';$('#modal-root .modal-actions').before(root);
    if(!o.isShared||!o.owner?.accountId||!communitySession?.communityMember){root.innerHTML='<h3>コメント</h3><p>コミュニティに共有した投稿には、自分やメンバーがコメントできます。</p>';return;}
    const token=communitySession.token,state={comments:[],draft:'',reply:null,busy:false,error:'',nextBefore:null,editing:null};
    const valid=()=>root.isConnected&&communitySession?.token===token;
    const authorFor=c=>communityMembers.find(m=>m.accountId===c.author?.accountId)||c.author||{};
    const authorName=c=>authorFor(c).displayName||authorFor(c).loginName||'メンバー';
    function render(){
      if(!valid())return;
      const rows=commentThreads(state.comments).map(([c,depth])=>{
        const author=authorFor(c),parent=state.comments.find(x=>x.id===c.parentId),avatar=author.avatarDataUrl;
        const editing=state.editing?.id===c.id,disabled=state.busy||!!state.editing;
        const body=editing?`<label class="form-field">コメントを編集<textarea rows="3" maxlength="1000" data-comment-edit-input ${state.busy?'disabled':''}>${esc(state.editing.draft)}</textarea></label><div class="comment-actions"><button type="button" class="primary-button" data-save-comment-edit ${state.busy?'disabled':''}>保存</button><button type="button" class="quiet-button" data-cancel-comment-edit ${state.busy?'disabled':''}>キャンセル</button></div>`:`<p>${esc(c.deleted?'このコメントは削除されました':c.body)}</p>${c.deleted?'':`<div class="comment-actions"><button type="button" class="quiet-button" data-reply="${esc(c.id)}" ${disabled?'disabled':''}>返信</button>${author.accountId===communitySession.accountId?`<button type="button" class="quiet-button" data-edit-comment="${esc(c.id)}" ${disabled?'disabled':''}>編集</button><button type="button" class="quiet-button danger-link" data-delete-comment="${esc(c.id)}" ${disabled?'disabled':''}>削除</button>`:''}</div>`}`;
        return `<article class="post-comment" style="margin-left:${Math.min(depth,2)*12}px"><div class="comment-author"><button type="button" class="member-avatar" data-profile="${esc(author.accountId)}" aria-label="${esc(authorName(c))}のプロフィール">${avatar?`<img src="${esc(avatar)}" alt="">`:esc(authorName(c).slice(0,1))}</button><div><strong>${esc(authorName(c))}</strong><small>${esc(localDateTime(c.createdAt))}${c.editedAt&&!c.deleted?'（編集済み）':''}</small></div></div>${c.parentId?`<small>返信先：${esc(parent?authorName(parent):'以前のコメント')}</small>`:''}${body}</article>`;
      }).join('');
      root.innerHTML=`<div class="comments-heading"><h3>コメント</h3><button type="button" class="quiet-button" data-refresh-comments ${state.busy?'disabled':''}>更新</button></div>${state.error?`<p class="social-error" role="status">${esc(state.error)}</p>`:''}${state.nextBefore?`<button type="button" class="secondary-button" data-older-comments ${state.busy?'disabled':''}>以前のコメントを読み込む</button>`:''}${rows||`<p>${state.busy?'読み込み中…':'まだコメントはありません。'}</p>`}<form class="comment-form">${state.reply?`<div class="reply-hint">${esc(authorName(state.reply))}への返信<button type="button" class="quiet-button" data-cancel-reply ${state.busy?'disabled':''}>解除</button></div>`:''}<label class="form-field">${state.reply?'返信を書く':'コメントを書く'}<textarea rows="3" maxlength="1000" aria-label="コメント本文" ${state.busy?'disabled':''}>${esc(state.draft)}</textarea></label><small>1000文字まで</small><button type="submit" class="primary-button" ${state.busy?'disabled':''}>${state.busy?'処理中…':'送信'}</button></form>`;
      $('.comment-form textarea',root).oninput=event=>state.draft=event.target.value;
      const editInput=$('[data-comment-edit-input]',root);if(editInput)editInput.oninput=event=>state.editing.draft=event.target.value;
      const composerDisabled=state.busy||!!state.editing;
      $('.comment-form textarea',root).disabled=composerDisabled;
      $('.comment-form [type=submit]',root).disabled=composerDisabled;
      $$('[data-refresh-comments],[data-older-comments],[data-cancel-reply],[data-profile]',root).forEach(button=>button.disabled=composerDisabled);
      $('.comment-form',root).onsubmit=async event=>{
        event.preventDefault();if(state.busy||state.editing||!valid())return;if(!state.draft.trim())return notify('コメントを入力してください');
        state.busy=true;state.error='';render();
        try{const response=await serverRequest(`/api/v1/observations/${encodeURIComponent(o.id)}/comments`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({body:state.draft.trim(),parentId:state.reply?.id||null})});if(!valid())return;state.comments.push(response.comment);state.draft='';state.reply=null;}
        catch(error){state.error=error.message||'コメントを送信できませんでした';}
        finally{state.busy=false;render();}
      };
    }
    async function load(before=null){
      if(state.busy||!valid())return;state.busy=true;state.error='';render();
      try{const response=await serverRequest(`/api/v1/observations/${encodeURIComponent(o.id)}/comments`+(before?'?before='+encodeURIComponent(before):''));if(!valid())return;state.comments=before?[...response.comments,...state.comments].filter((c,i,all)=>all.findIndex(x=>x.id===c.id)===i):response.comments;state.nextBefore=response.nextBefore||null;}
      catch(error){state.error=error.message||'コメントを取得できませんでした';}
      finally{state.busy=false;render();}
    }
    root.onclick=async event=>{
      const button=event.target.closest('button');if(!button||state.busy||!valid())return;
      if(button.hasAttribute('data-cancel-comment-edit')){state.editing=null;state.error='';render();return;}
      if(button.hasAttribute('data-save-comment-edit')){
        if(!state.editing?.draft.trim())return notify('コメントを入力してください');
        const edit={...state.editing};state.busy=true;state.error='';render();
        try{const response=await serverRequest(`/api/v1/observations/${encodeURIComponent(o.id)}/comments/${encodeURIComponent(edit.id)}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({body:edit.draft.trim()})});if(!valid())return;state.comments=state.comments.map(c=>c.id===response.comment.id?response.comment:c);state.editing=null;}
        catch(error){state.error=error.message||'編集内容を保存できませんでした';}
        finally{state.busy=false;render();}return;
      }
      if(state.editing)return;
      if(button.dataset.editComment){const target=state.comments.find(c=>c.id===button.dataset.editComment);if(!target||target.deleted||target.author?.accountId!==communitySession.accountId)return;state.editing={id:target.id,draft:target.body};state.error='';render();$('[data-comment-edit-input]',root).focus();return;}
      if(button.hasAttribute('data-refresh-comments'))return load();
      if(button.hasAttribute('data-older-comments'))return load(state.nextBefore);
      if(button.hasAttribute('data-cancel-reply')){state.reply=null;render();return;}
      if(button.dataset.reply){state.reply=state.comments.find(c=>c.id===button.dataset.reply);render();$('textarea',root).focus();return;}
      if(button.dataset.deleteComment){
        if(!confirm('このコメントを削除しますか？返信は残ります。'))return;state.busy=true;state.error='';render();
        try{const response=await serverRequest(`/api/v1/observations/${encodeURIComponent(o.id)}/comments/${encodeURIComponent(button.dataset.deleteComment)}`,{method:'DELETE'});if(!valid())return;state.comments=state.comments.map(c=>c.id===response.comment.id?response.comment:c);}
        catch(error){state.error=error.message||'コメントを削除できませんでした';}
        finally{state.busy=false;render();}
      }
    };
    render();load();
  }
  async function openSharedProfilePost(id,root,token,beforeOpen=null){
    const response=await serverRequest('/api/v1/observations/'+encodeURIComponent(id)),remote=response.observation;
    if(!remote?.shared)throw new Error('この投稿は共有されていません');
    if(!root.isConnected||communitySession?.token!==token)return;
    const prior=observations.find(o=>o.id===id),cached=prior?observationPhotos(prior):[],photos=[];
    const urls=(remote.photoUrls?.length?remote.photoUrls:[remote.photoUrl]).slice(0,4);
    for(let index=0;index<urls.length;index++){
      let photo=cached[index]||null;
      try{const result=await piFetch(urls[index]);if(result.ok){const blob=await result.blob();if(blob.size&&blob.type.startsWith('image/'))photo=blob;}}catch{}
      photos.push(photo);
    }
    if(!root.isConnected||communitySession?.token!==token)return;
    const tags=[];for(const[groupId,names]of Object.entries(remote.tagValues||{}))for(const name of names||[])tags.push({groupId,name});
    separateSharedGroups();mergeRemoteGroups(remote);
    const keepExact=remote.locationPrivate&&prior?.locationPrivate&&remote.owner?.accountId===communitySession.accountId;
    const item={...(prior||{}),id,name:remote.name,photo:photos[0],photos,date:remote.dateMillis,postedAt:remote.createdAt||prior?.postedAt||remote.dateMillis,likeCount:remote.likeCount||0,likedByMe:!!remote.likedByMe,oshi:'oshi' in remote?!!remote.oshi:!!prior?.oshi,lat:keepExact?prior.lat:remote.latitude,lng:keepExact?prior.lng:remote.longitude,place:keepExact?prior.place:remote.place||'',locationPrivate:!!remote.locationPrivate,prefecture:remote.prefecture||'',comment:remote.comment||'',category:categoryLabel(remote.category),species:remote.species||'',scientificName:remote.speciesScientificName||'',speciesRelation:relationCode(remote.speciesRelation),genus:remote.genus||'',family:remote.family||'',order:remote.order||'',tags,mapId:prior?.mapId||'japan',isShared:true,owner:remote.owner,localAccountId:remote.owner?.accountId};
    await dbPutObservation(item);await dbSet('groups',groups);await dbSet('shared-groups',sharedGroups);const index=observations.findIndex(o=>o.id===id);if(index<0)observations.push(item);else observations[index]=item;
    if(beforeOpen)await beforeOpen();
    if(!root.isConnected||communitySession?.token!==token)return;
    switchView('book-view');showObservation(id);renderBook();renderMapPins();renderCustomFilters();
  }
  function showMemberProfile(accountId,returnObservationId=null){
    if(!communitySession?.communityMember)return notify('プロフィールを見るにはコミュニティへの参加が必要です');
    if(!/^BD-[A-F0-9]{8,12}$/.test(accountId))return;
    const token=communitySession.token,urls=[];
    showModal('プロフィール','<div id="member-profile-card"></div>'+(returnObservationId?'<div class="modal-actions"><button type="button" id="profile-back" class="secondary-full">‹ 観察記録に戻る</button></div>':''));
    const root=$('#member-profile-card'),state={member:communityMembers.find(m=>m.accountId===accountId)||{accountId},posts:[],total:null,busy:false,error:'',hasMore:false,nextOffset:0};
    modalCleanup=()=>urls.forEach(url=>URL.revokeObjectURL(url));
    const valid=()=>root.isConnected&&communitySession?.token===token;
    $('#modal-close').onclick=()=>returnObservationId?showObservation(returnObservationId):closeModal();if(returnObservationId)$('#profile-back').onclick=()=>showObservation(returnObservationId);
    function render(){
      if(!valid())return;const m=state.member;
      root.innerHTML=`<div class="profile-summary"><button type="button" class="member-avatar profile-card-avatar" data-profile="${esc(accountId)}" aria-label="プロフィール">${m.avatarDataUrl?`<img src="${esc(m.avatarDataUrl)}" alt="">`:esc((m.displayName||m.loginName||'?').slice(0,1))}</button><h3>${esc(m.displayName||m.loginName||'読み込み中…')}</h3><p>アカウントID：${esc(accountId)}<br>登録日時：${m.registeredAt?esc(localDateTime(m.registeredAt)):'取得中'}</p><p class="profile-message">${esc(m.message||'ひとことはまだありません')}</p><strong>投稿件数（共有）：${state.total??'取得中'}</strong></div>${state.error?`<p class="social-error" role="status">${esc(state.error)}</p>`:''}<button type="button" class="secondary-button wide" data-refresh-profile ${state.busy?'disabled':''}>投稿一覧を更新</button><div class="profile-posts">${state.posts.map(post=>`<button type="button" class="profile-post" data-profile-post="${esc(post.id)}" ${state.busy?'disabled':''}><span class="profile-post-photo" style="--genre-color:${categoryColor(post.category)}"><img alt="" data-profile-photo="${esc(post.id)}"></span><span><strong>${esc(post.name)}</strong></span></button>`).join('')||`<p>${state.busy?'読み込み中…':'共有された投稿はありません。'}</p>`}</div>${state.hasMore?`<button type="button" class="secondary-button wide" data-more-profile ${state.busy?'disabled':''}>さらに読み込む</button>`:''}`;
      for(const post of state.posts){const img=$(`[data-profile-photo="${post.id}"]`,root);if(!img)continue;const cached=observations.find(o=>o.id===post.id);if(cached?.photo){img.src=photoUrl(cached);continue;}piFetch(post.photoUrl).then(async response=>{if(!response.ok)return;const blob=await response.blob();if(!valid()||!img.isConnected||!blob.type.startsWith('image/'))return;const url=URL.createObjectURL(blob);urls.push(url);img.src=url;}).catch(()=>{});}
    }
    async function load(offset=0){
      if(state.busy||!valid())return;state.busy=true;state.error='';render();
      try{const response=await serverRequest(`/api/v1/community/members/${encodeURIComponent(accountId)}/observations?limit=20&offset=${offset}`);if(!valid())return;state.posts=offset?[...state.posts,...response.observations].filter((p,i,all)=>all.findIndex(x=>x.id===p.id)===i):response.observations;state.total=response.total;state.hasMore=response.hasMore;state.nextOffset=response.nextOffset;}
      catch(error){state.error=error.message||'投稿一覧を取得できませんでした';}
      finally{state.busy=false;render();}
    }
    root.onclick=async event=>{
      const button=event.target.closest('button');if(!button||!valid()||state.busy)return;
      if(button.hasAttribute('data-refresh-profile'))return load();if(button.hasAttribute('data-more-profile'))return load(state.nextOffset);
      if(button.dataset.profilePost){state.busy=true;state.error='';render();try{await openSharedProfilePost(button.dataset.profilePost,root,token);}catch(error){state.error=error.message||'投稿を開けませんでした';}finally{state.busy=false;render();}}
    };
    render();
    (async()=>{try{const response=await serverRequest('/api/v1/community/members/'+encodeURIComponent(accountId));if(!valid())return;state.member={...state.member,...response.member};if(response.member.avatarUrl){try{const result=await piFetch(response.member.avatarUrl);if(result.ok){const data=await blobToDataUrl(await result.blob());if(valid())state.member.avatarDataUrl=data;}}catch{}}render();}catch(error){state.error=error.message;render();}if(valid())load();})();
  }
  let avatarLoadVersion=0;
  async function chooseAvatar(e){
    const file=e.target.files?.[0];if(!file)return;
    const version=++avatarLoadVersion,accountId=communitySession?.accountId;
    const url=URL.createObjectURL(file),image=new Image();
    try{
      await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('この画像を読み込めませんでした'));image.src=url;});
      if(version!==avatarLoadVersion||communitySession?.accountId!==accountId)return;
      openAvatarCrop(image,accountId);
    }catch(error){notify(error.message||'アイコンを読み込めませんでした');}
    finally{URL.revokeObjectURL(url);e.target.value='';}
  }
  function openAvatarCrop(image,accountId){
    showModal('アイコンをトリミング',`<p class="account-note">丸い枠の中がアイコンになります。画像をドラッグするか、下の項目で位置と拡大を調整してください。</p><div class="avatar-crop-preview"><canvas id="avatar-crop-canvas" width="512" height="512" aria-label="アイコンの切り抜きプレビュー"></canvas></div><div class="crop-controls"><label>拡大<input id="avatar-crop-zoom" type="range" min="1" max="4" step=".05" value="1"></label><label>横位置<input id="avatar-crop-x" type="range" min="0" max="100" value="50"></label><label>縦位置<input id="avatar-crop-y" type="range" min="0" max="100" value="50"></label></div><p class="account-note">動かせる範囲がない場合は、拡大すると位置を調整できます。</p><div class="modal-actions"><button type="button" id="avatar-crop-cancel" class="secondary-full">キャンセル</button><button type="button" id="avatar-crop-save" class="primary-button">この範囲で保存</button></div>`);
    const canvas=$('#avatar-crop-canvas'),zoom=$('#avatar-crop-zoom'),x=$('#avatar-crop-x'),y=$('#avatar-crop-y');
    const bounds=()=>cropBounds(image,Number(zoom.value),Number(x.value)/100,Number(y.value)/100,1);
    function render(){
      const b=bounds(),ctx=canvas.getContext('2d');ctx.fillStyle='#3b663b';ctx.fillRect(0,0,512,512);
      ctx.drawImage(image,b.sx,b.sy,b.sw,b.sh,0,0,512,512);
      x.disabled=image.naturalWidth-b.sw<.01;y.disabled=image.naturalHeight-b.sh<.01;
    }
    [zoom,x,y].forEach(input=>input.oninput=render);
    let pointer=null;
    canvas.onpointerdown=event=>{pointer={id:event.pointerId,x:event.clientX,y:event.clientY};canvas.setPointerCapture(event.pointerId);};
    canvas.onpointermove=event=>{
      if(!pointer||pointer.id!==event.pointerId)return;
      const b=bounds(),rect=canvas.getBoundingClientRect(),dx=event.clientX-pointer.x,dy=event.clientY-pointer.y;
      const move=(input,delta,size,overflow)=>{if(overflow>.01)input.value=String(Math.max(0,Math.min(100,Number(input.value)-delta/rect.width*size/overflow*100)));};
      move(x,dx,b.sw,image.naturalWidth-b.sw);move(y,dy,b.sh,image.naturalHeight-b.sh);
      pointer={id:event.pointerId,x:event.clientX,y:event.clientY};render();
    };
    canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{pointer=null;};
    $('#avatar-crop-cancel').onclick=closeModal;
    $('#avatar-crop-save').onclick=async()=>{
      if(communitySession?.accountId!==accountId)return notify('アカウントが変更されました。もう一度画像を選んでください。');
      const save=$('#avatar-crop-save');if(save.disabled)return;save.disabled=true;$('#avatar-crop-cancel').disabled=true;$('#modal-close').disabled=true;
      try{
        const compact=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('切り抜きに失敗しました')),'image/jpeg',.9));
        const dataUrl=await blobToDataUrl(compact);
        if(communitySession?.accountId!==accountId)return;
        profile.avatar=dataUrl;await dbSet('profile',profile);
        const own=communityMembers.find(member=>member.accountId===accountId);if(own)own.avatarDataUrl=dataUrl;
        closeModal();renderAvatarState();renderCommunity();renderBook();renderMapPins();
        try{
          const account=await uploadAvatar(compact);
          if(communitySession?.accountId!==accountId)return;
          profile.avatarUrl=account.avatarUrl;profile.avatarUpdatedAt=account.avatarUpdatedAt;await dbSet('profile',profile);
          if(communitySession.communityMember)await refreshCommunityMembers();
          renderAvatarState();renderBook();renderMapPins();notify('アイコンを保存しました');
        }catch(error){renderAvatarState();notify(`端末には保存しました。同期は失敗しました：${error.message}`);}
      }catch(error){notify(error.message||'アイコンを保存できませんでした');if(save.isConnected){save.disabled=false;$('#avatar-crop-cancel').disabled=false;$('#modal-close').disabled=false;}}
    };
    render();
  }
  async function saveProfile(){if(!communitySession)return notify('アカウントにログインしてください');const name=$('#profile-name').value.trim(),message=$('#profile-message').value.trim();if(!name||name.length>80)return notify('アカウント名を1〜80文字で入力してください');let account;try{const r=await serverRequest('/api/v1/account/me',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({displayName:name,message})});account=r.account;}catch(e){setServerMessage(`プロフィールを保存できませんでした：${e.message}`);notify('保存できませんでした');return;}profile.name=account.displayName;profile.message=account.message;await dbSet('profile',profile);communitySession.displayName=account.displayName;sessionStorage.setItem('biodiary-session',JSON.stringify(communitySession));let refreshError;if(communitySession.communityMember)await refreshCommunityMembers().catch(e=>{refreshError=e;});renderAccount();setServerMessage(refreshError?`アカウント名は保存しました。コミュニティ一覧の更新に失敗しました：${refreshError.message}`:'アカウント名とプロフィールを保存しました。');notify('プロフィールを保存しました');}
  function blobToDataUrl(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});}
  async function exportBackup(){try{const out=await Promise.all(observations.map(async o=>{const {_url,...record}=o,photos=await Promise.all(observationPhotos(o).map(photo=>photo?blobToDataUrl(photo):null));return{...record,photo:photos[0],photos};}));const blob=new Blob([JSON.stringify({version:1,observations:out,groups,maps:mapTabs,profile},null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`biodiary-backup-${new Date().toISOString().slice(0,10)}.json`;a.click();URL.revokeObjectURL(a.href);notify('バックアップを書き出しました');}catch(e){console.error(e);notify('書き出しに失敗しました');}}
  async function importBackup(e){const file=e.target.files?.[0];if(!file)return;try{const data=JSON.parse(await file.text());if(!Array.isArray(data.observations))throw new Error('invalid');for(const o of data.observations){const photos=await Promise.all((o.photos?.length?o.photos:[o.photo]).slice(0,4).map(async photo=>photo?await(await fetch(photo)).blob():null));const copy={...o,photo:photos[0],photos,localAccountId:communitySession.accountId};await dbPutObservation(copy);}await loadAccountObservations(communitySession.accountId);if(data.groups){groups=data.groups;await dbSet('groups',groups);}if(data.maps){mapTabs=data.maps;await dbSet('maps',mapTabs);}renderMapPins();renderBook();renderAccount();notify('バックアップを読み込みました');}catch(err){console.error(err);notify('バックアップを読み込めませんでした');}finally{e.target.value='';}}
  async function start(){init();try{
    const savedBase=localStorage.getItem('biodiary-base-url')||'';
    $('#server-url').value=communitySession?.baseUrl||(isLegacyPiUrl(savedBase)?'':savedBase)||DEFAULT_SERVER;
    db=await openDB();observations=await dbGetAll();groups=(await dbGet('groups')||DEFAULT_GROUPS.map(g=>structuredClone(g))).filter(g=>g.id!=='time-of-day');
    sharedGroups=await dbGet('shared-groups').catch(()=>null)||[];deletedGroupIds=await dbGet('deleted-groups').catch(()=>null)||[];
    mapTabs=await dbGet('maps')||mapTabs;communityMembers=await dbGet('community-members')||[];
    profile=await dbGet('profile')||{name:'自然観察者',avatar:'',id:`BD-${newId().slice(0,8).toUpperCase()}`,message:'',registeredAt:Date.now()};
    await dbSet('profile',profile);await dbSet('groups',groups);
    renderSeasons();renderBuiltInFilters();renderCustomFilters();renderSharingFilters();renderAccount();renderCommunitySession();renderCommunity();renderBook();await renderSyncStatus();
    mainMap=L.map('map',{zoomControl:false,attributionControl:false,scrollWheelZoom:true,tap:true}).setView([36.2,138.25],5.15);
    const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(mainMap);
    tiles.on('tileload',()=>$('#map-loading').classList.add('hidden'));
    tiles.on('tileerror',()=>{const status=$('#map-loading');status.textContent='地図タイルを読み込めません。通信環境を確認して再試行してください。';status.classList.remove('hidden');});
    pinLayer=L.layerGroup().addTo(mainMap);surveyLayer=L.layerGroup().addTo(mainMap);mainMap.on('click',()=>{if(selectedMapId)clearMapSelection();setSheetState('collapsed');});renderMapPins();loadSurveyMapSpots();
    const resizeMap=()=>requestAnimationFrame(()=>mainMap.invalidateSize({pan:false}));
    window.addEventListener('resize',resizeMap);window.addEventListener('pageshow',resizeMap);
    window.addEventListener('orientationchange',()=>setTimeout(resizeMap,250));
    window.visualViewport?.addEventListener('resize',resizeMap);
    if('ResizeObserver'in window)new ResizeObserver(resizeMap).observe($('#map-wrap'));
    document.body.classList.toggle('account-required',!communitySession);
    const wantsGuest=new URLSearchParams(location.search).has('guest');
    if(wantsGuest)history.replaceState(null,'',location.pathname+location.hash);
    if(!communitySession&&wantsGuest)await loginAsGuest();
    else if(!communitySession)switchView('account-view');
    else {try{const response=await serverRequest('/api/v1/account/me');communitySession={...communitySession,displayName:response.account.displayName,communityMember:!!response.account.communityMember};sessionStorage.setItem('biodiary-session',JSON.stringify(communitySession));renderCommunitySession();await applyServerProfile(response.account);if(communitySession.communityMember)await refreshCommunityMembers();maybeShowOnboardingGuide(response.account);}catch(error){setServerMessage('アカウント情報を更新できませんでした。再ログインが必要な場合があります。');}}
    resizeMap();
    checkForSharedUpdates({force:true});
    requestPersistentStorage();
  }catch(error){console.error(error);const status=$('#map-loading');if(status){status.textContent=`地図を初期化できませんでした：${error?.message||'原因不明'}`;status.classList.remove('hidden');}notify('画面の初期化に失敗しました。');}}
  start();
  if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(console.warn));
})();
