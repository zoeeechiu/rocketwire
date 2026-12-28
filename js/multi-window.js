// ═══════════════════════════════════════════════════════
// SEVERAL ROCKETWIRE WINDOWS AT ONCE
// All windows in a browser share one saved copy of the projects, and every
// save writes all of them. Without this, a window would save its own outdated
// copy over work done in another window. So whenever one window saves, the
// others take over what changed.
// Load order: after folders.js and history.js.
// ═══════════════════════════════════════════════════════
function adoptSaved(raw){
  let d=null;
  try{d=JSON.parse(raw||'null');}catch(e){}
  if(!d||!Array.isArray(d.projects))return;
  const mine=new Map(ST.projects.map(p=>[p.id,p]));
  let any=d.projects.length!==ST.projects.length,active=false;
  const next=d.projects.map(p=>{
    const m=mine.get(p.id);
    if(m&&projHash(m)===projHash(p))return m; // same content: keep our objects
    any=true;if(p.id===activeProjId)active=true;
    baselineFingerprints(p);
    return p;
  });
  const folders=JSON.stringify([ST.folders,ST.deletedFolderIds])!==JSON.stringify([d.folders||[],d.deletedFolderIds||[]]);
  ST.syncedHashes=d.syncedHashes||{};
  if(folders){ST.folders=d.folders||[];ST.deletedFolderIds=d.deletedFolderIds||[];}
  if(!any&&!folders)return;
  ST.projects=next;
  if(currentPage==='pg-home'){renderHome(homeSearchValue());return;}
  const proj=activeProj();
  if(!proj){navStack=[];activeProjId=null;goPage('pg-home');renderHome();return;} // deleted in the other window
  if(!active)return;
  // The project open here changed: point this window at the new copy
  drag={on:false};
  rebuildNavStack(proj);
  HIST.projId=null;ensureHistory(); // undo must not take back the other window's work
  if(currentPage==='pg-canvas'){
    const hint=document.getElementById('empty-hint');
    if(hint)hint.style.display=scope()?.systems.length?'none':'flex';
    if(!document.activeElement?.closest?.('#syp'))refreshSysPanel();
    redraw();
  } else {
    const show={'pg-sheet':renderHarness,'pg-boards':renderBoards,'pg-connlist':renderConnInv,'pg-power':renderPower,'pg-history':renderHistory}[currentPage];
    const page=document.getElementById(currentPage);
    if(show&&!page.contains(document.activeElement))show(); // not while typing in it
  }
}
window.addEventListener('storage',e=>{if(e.key==='rw3'&&e.newValue)adoptSaved(e.newValue);});
// Browsers can put background windows to sleep, so check again on return
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible')try{adoptSaved(localStorage.getItem('rw3'));}catch(e){}
});
