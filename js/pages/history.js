// ═══════════════════════════════════════════════════════
// VERSION HISTORY
// Every Push saves a full copy of the project, with a message, in the Supabase
// table `project_versions` (set up by sql/version-history.sql, which also
// drops everything past the newest 100 per project). The History page lists
// them on a timeline and can revert to any of them.
//
// Load order: after export.js, so the wrappers here sit outside the ones in
// folders.js and export.js.
// ═══════════════════════════════════════════════════════
const VERSIONS='project_versions';
const VERSION_LIMIT=100;

// ── WHAT CHANGED BETWEEN TWO COPIES OF A PROJECT ──
const LAYOUT_KEYS=new Set(['x','y','w','h','sch','cpOx','cpOy']);
const TREE_KEYS=new Set(['systems','connectors','wires','splices','deletedIds','id','name','folderId','updatedAt','updated_at']);
function versionItems(proj){
  const out=new Map();
  // Own fields only; empty values count as "not set"
  const pick=(o,want)=>canonJSON(Object.fromEntries(Object.entries(o).filter(([k,v])=>
    want(k)&&k[0]!=='_'&&v!=null&&v!==''&&v!==0&&!(Array.isArray(v)&&!v.length))));
  const own=k=>k==='name'||!TREE_KEYS.has(k);
  const put=(kind,o,name)=>out.set(kind+':'+o.id,{kind,name,body:pick(o,k=>own(k)&&!LAYOUT_KEYS.has(k)),layout:pick(o,k=>LAYOUT_KEYS.has(k))});
  (function walk(sc){
    const sysName=new Map((sc.systems||[]).map(s=>[s.id,s.name||'?']));
    const conns=new Map((sc.connectors||[]).map(c=>[c.id,c]));
    const at=c=>!c?'?':c.isSplice&&!c.systemId?'Splice #'+c.num:sysName.get(c.systemId)||'?';
    (sc.systems||[]).forEach(s=>{put('System',s,s.name||'?');walk(s);});
    (sc.connectors||[]).forEach(c=>put('Connector',c,`#${c.num} ${connTypeLabel(c)} on ${at(c)}`));
    (sc.wires||[]).forEach(w=>put('Wire',w,`${at(conns.get(w.fromConn))} to ${at(conns.get(w.toConn))}`));
  })(proj||{});
  if(proj?.connInv)out.set('inv',{kind:'Inventory',name:'Connector inventory',body:canonJSON(proj.connInv),layout:''});
  return out;
}
function diffVersions(before,after){
  const a=versionItems(before),b=versionItems(after),s={added:[],removed:[],changed:[],moved:0};
  const entry=i=>[i.kind,i.name];
  b.forEach((i,k)=>{
    const o=a.get(k);
    if(!o)s.added.push(entry(i));
    else if(o.body!==i.body)s.changed.push(entry(i));
    else if(o.layout!==i.layout)s.moved++;
  });
  a.forEach((i,k)=>{if(!b.has(k))s.removed.push(entry(i));});
  return s;
}

// ── SAVING VERSIONS ──
function versionCopy(p){return JSON.parse(JSON.stringify(p,(k,v)=>k==='_fp'?undefined:v));}
function versionHash(p){return String(projHash(p));}
async function addVersion(p,message,summary,when){
  const row={user_id:sbUser.id,project_id:p.id,message,hash:versionHash(p),summary,data:versionCopy(p)};
  if(when)row.created_at=when;
  const {error}=await sb.from(VERSIONS).insert(row);
  if(error)throw error;
}
async function hasVersion(p){
  const {data,error}=await sb.from(VERSIONS).select('id').eq('project_id',p.id).eq('hash',versionHash(p)).limit(1);
  if(error)throw error;
  return data.length>0;
}
// The copy now in the cloud, saved to the history first if it isn't there yet
// (pushed before history existed, or by someone on an old cached page), so
// replacing it can always be undone.
async function keepCloudCopy(projId){
  const {data,error}=await sb.from('projects').select('data,updated_at').eq('id',projId).maybeSingle();
  if(error)throw error;
  const cloud=data&&data.data;
  if(!cloud)return null;
  const empty=!(cloud.systems||[]).length&&!(cloud.connectors||[]).length;
  if(!empty&&!(await hasVersion(cloud))){
    const t=Math.min(Date.parse(data.updated_at)||Infinity,Date.now()-1000);
    await addVersion(cloud,'Earlier version (saved automatically)',{},new Date(t).toISOString());
  }
  return cloud;
}

let _pushMessage='',_pushBy='',_historyError=null;
function historyMissing(e){return !!e&&(e.code==='42P01'||e.code==='PGRST205'||/project_versions/.test(e.message||''));}
// Called by pushChanges() in storage.js around each project upload. A history
// problem never blocks the push itself; it is reported afterwards.
async function historyBeforePush(p){
  if(isFolderIndexRow(p))return null;
  try{return await keepCloudCopy(p.id);}
  catch(e){_historyError=e;console.warn('[RocketWire] history (before push):',e);return null;}
}
async function historyAfterPush(p,before){
  if(isFolderIndexRow(p))return;
  try{await addVersion(p,_pushMessage||'Push',{...diffVersions(before,p),by:_pushBy});}
  catch(e){_historyError=e;console.warn('[RocketWire] history (after push):',e);}
}

// ── PUSH: ask for a message and initials first ──
// Initials are stored inside `summary` (as `by`), so the table needs no new column
const _pushNow=pushChanges;
let _pushTarget;
pushChanges=function(projId){
  if(!sbUser)return _pushNow(projId); // explains that a cloud login is needed
  save();
  _pushTarget=typeof projId==='string'?projId:undefined;
  const id=_pushTarget||(currentPage!=='pg-home'&&activeProjId)||null;
  const changed=dirtyProjects().filter(p=>!isFolderIndexRow(p)&&(!id||p.id===id));
  const row=ST.projects.find(isFolderIndexRow);
  const folders=!id&&(row?JSON.stringify([row.folders,row.deletedFolderIds])!==JSON.stringify([ST.folders,ST.deletedFolderIds])||dirtyProjects().includes(row):ST.folders.length>0);
  if(!changed.length&&!folders){notify('Nothing to push — no changes since last sync','warn');return;}
  document.getElementById('push-what').textContent=changed.length
    ?(changed.length===1?`Upload “${changed[0].name}” to the cloud.`:`Upload ${changed.length} changed projects: ${changed.map(p=>p.name).join(', ')}.`)
    :'Upload your folder changes.';
  const m=document.getElementById('push-msg');m.value='';
  document.getElementById('push-by').value='';
  pushErr('push-err',false);pushErr('push-by-err',false);
  openM('m-push');m.focus();
};
function pushErr(id,on){document.getElementById(id).style.display=on?'block':'none';}
// Checks one box; if it is empty, says so and puts the cursor in it
function pushField(id,errId){
  const el=document.getElementById(id),v=el.value.trim();
  pushErr(errId,!v);
  if(!v)el.focus();
  return v;
}
// Enter in the message box moves on to the initials
function pushMsgDone(){if(pushField('push-msg','push-err'))document.getElementById('push-by').focus();}
async function confirmPush(){
  const msg=pushField('push-msg','push-err');if(!msg)return;
  const by=pushField('push-by','push-by-err');if(!by)return;
  closeM('m-push');
  _pushMessage=msg;_pushBy=by.toUpperCase();_historyError=null;
  await _pushNow(_pushTarget);
  if(_historyError)notify(historyMissing(_historyError)
    ?'Pushed, but not added to History: it isn’t set up yet. Open History to see how.'
    :'Pushed, but this version could not be added to History. See console.','warn');
  if(currentPage==='pg-history')renderHistory();
}

// ── SYNC: always ask first ──
const _syncNow=syncFromTopbar;
syncFromTopbar=function(){
  if(!sbUser)return _syncNow();
  const id=currentPage==='pg-home'?null:activeProjId;
  // Projects never pushed are left alone by Sync, so nothing in them is at risk
  const risk=dirtyProjects().filter(p=>!isFolderIndexRow(p)&&p.id in syncedHashes()&&(!id||p.id===id));
  document.getElementById('sync-text').textContent=risk.length
    ?`You have changes that were never pushed in: ${risk.map(p=>p.name).join(', ')}. Syncing replaces them with the cloud version, and they can’t be recovered.`
    :'This gets the latest pushed version from the cloud. You have no unpushed changes, so nothing will be lost.';
  document.getElementById('sync-text').classList.toggle('danger',!!risk.length);
  document.getElementById('sync-go').textContent=risk.length?'Discard my changes and sync':'Sync';
  openM('m-sync');
};
async function confirmSync(){
  closeM('m-sync');
  const btn=document.getElementById('sync-btn');
  if(btn){btn.disabled=true;btn.textContent='Syncing…';}
  // The user has just agreed, so don't ask a second time
  try{await pullFromCloud({manual:true,takeCloud:true,projId:currentPage==='pg-home'?null:activeProjId});}
  finally{if(btn)btn.disabled=false;syncButtonLabels();}
}

// ── HISTORY PAGE ──
let _versions=[],_revertId=null,_histLoad=0;
function openHistory(){if(activeProjId)goPage('pg-history');}
function versionDate(iso){
  const d=new Date(iso),o={month:'short',day:'numeric',hour:'numeric',minute:'2-digit'};
  if(d.getFullYear()!==new Date().getFullYear())o.year='numeric';
  return d.toLocaleString('en-US',o);
}
function versionChangesHtml(s){
  const kinds=[['added','+','Added'],['removed','−','Removed'],['changed','•','Changed']];
  const plural=(n,k)=>`${n} ${k==='Inventory'?'inventory':k.toLowerCase()+(n>1?'s':'')}`;
  let lines='',lists='';
  kinds.forEach(([key,sign,title])=>{
    const l=(s&&s[key])||[];if(!l.length)return;
    const n=new Map();l.forEach(([k])=>n.set(k,(n.get(k)||0)+1));
    lines+=`<div class="hs-ch"><span class="hs-ic hs-${key}">${sign}</span>${[...n].map(([k,c])=>plural(c,k)).join(', ')} ${title.toLowerCase()}</div>`;
    lists+=l.map(([k,name])=>`<div class="hs-ch"><span class="hs-ic hs-${key}">${sign}</span><span>${harnessEsc(name)} <i>${harnessEsc(k.toLowerCase())}</i></span></div>`).join('');
  });
  if(s&&s.moved)lines+='<div class="hs-ch"><span class="hs-ic hs-changed">•</span>Layout moved</div>';
  return lines+(lists?`<details><summary>Show details</summary><div class="hs-list">${lists}</div></details>`:'');
}
async function renderHistory(){
  const host=document.getElementById('history-body');if(!host)return;
  const p=ST.projects.find(x=>x.id===activeProjId);
  const page=(inner)=>{host.innerHTML=`<div class="hs-wrap"><div class="hx-title">History</div>
    <div class="hs-sub">${p?harnessEsc(p.name)+' · ':''}Every push, newest first. The last ${VERSION_LIMIT} are kept.</div>${inner}</div>`;};
  const box=t=>`<div class="hx-card hs-info">${t}</div>`;
  if(!p){page(box('Open a project to see its history.'));return;}
  if(!sbUser){page(box('History is stored in the cloud. Log in with your email account to see it.'));return;}
  const run=++_histLoad;
  page(box('Loading…'));
  // The copies themselves are only downloaded when reverting
  const {data,error}=await sb.from(VERSIONS).select('id,message,created_at,hash,summary')
    .eq('project_id',p.id).order('created_at',{ascending:false}).limit(VERSION_LIMIT);
  if(run!==_histLoad||currentPage!=='pg-history')return; // left the page meanwhile
  if(error){
    page(box(historyMissing(error)
      ?'<b>History needs a one-time setup.</b><br>In your Supabase dashboard, open <b>SQL Editor</b>, paste in the contents of <a href="sql/version-history.sql" target="_blank">sql/version-history.sql</a> and click <b>Run</b>. Then reload this page. Your projects are not affected.'
      :'Could not load the history: '+harnessEsc(error.message||'unknown error')));
    return;
  }
  _versions=data;
  if(!data.length){page(box('No pushes yet. Each time you press <b>Push</b>, that version will appear here.'));return;}
  const here=versionHash(p);
  page('<div class="hs-line">'+data.map((v,i)=>{
    const same=v.hash===here;
    return `<div class="hs-item${i===0?' hs-now':''}"><div class="hs-card">
      <div class="hs-top"><div class="hs-msg">${harnessEsc(v.message)}</div>${i===0?'<span class="hs-pill">Latest</span>':''}</div>
      <div class="hs-date">${versionDate(v.created_at)}${v.summary?.by?' · <b>'+harnessEsc(v.summary.by)+'</b>':''}</div>
      ${versionChangesHtml(v.summary)}
      <button class="btn btn-ol btn-sm hs-rev" ${same?'disabled title="This is what you have open now"':''} onclick="askRevert('${harnessEsc(v.id)}')">${same?'Current version':'Revert to this version'}</button>
    </div></div>`;}).join('')+'</div>');
}

// ── REVERT ──
function askRevert(id){
  const v=_versions.find(x=>x.id===id),p=ST.projects.find(x=>x.id===activeProjId);if(!v||!p)return;
  _revertId=id;
  const dirty=projHash(p)!==syncedHashes()[p.id];
  document.getElementById('revert-text').textContent=
    `“${p.name}” will go back to “${v.message}” from ${versionDate(v.created_at)}, here and in the cloud. `+
    'Newer versions stay in the history, so you can undo this.'+(dirty?' Your unpushed changes will be saved to the history first.':'');
  openM('m-revert');
}
async function confirmRevert(){
  closeM('m-revert');
  const v=_versions.find(x=>x.id===_revertId),p=ST.projects.find(x=>x.id===activeProjId);
  if(!v||!p||!sbUser)return;
  notify('Reverting…');
  try{
    const {data:old,error}=await sb.from(VERSIONS).select('data').eq('id',v.id).single();
    if(error)throw error;
    // Nothing is replaced until the current state is safely in the history
    const cloud=await keepCloudCopy(p.id);
    if(projHash(p)!==syncedHashes()[p.id]&&!(await hasVersion(p)))
      await addVersion(p,'Unpushed changes (saved before reverting)',diffVersions(cloud,p));
    // The project keeps its current name and folder
    const next={systems:[],connectors:[],wires:[],splices:[],...old.data,id:p.id,name:p.name};
    if(p.folderId)next.folderId=p.folderId;else delete next.folderId;
    const {data:w,error:e2}=await sb.from('projects').upsert({id:p.id,user_id:sbUser.id,name:next.name,data:next,updated_at:new Date().toISOString()}).select('id');
    if(e2)throw e2;
    if(!w||w.length!==1)throw new Error('database wrote 0 rows');
    ST.projects=ST.projects.map(x=>x.id===p.id?next:x);
    baselineFingerprints(next);
    syncedHashes()[p.id]=projHash(next);
    rebindNavStack();persistLocal();
    let logged=true;
    try{await addVersion(next,`Reverted to “${v.message}”`,diffVersions(p,next));}
    catch(e){logged=false;console.warn('[RocketWire] history (after revert):',e);}
    notify(logged?`Reverted to “${v.message}”`:'Reverted, but the revert could not be added to History',logged?'ok':'warn');
  }catch(e){
    console.warn('[RocketWire] revert failed:',e);
    notify('Revert failed, nothing was changed: '+(e.message||'unknown error'),'err');
  }
  if(currentPage==='pg-history')renderHistory();
}
// Deleting a project deletes its history too
async function deleteHistory(projId){
  try{await sb.from(VERSIONS).delete().eq('project_id',projId);}catch(e){console.warn('History delete failed:',e);}
}
