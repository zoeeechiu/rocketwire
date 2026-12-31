// ═══════════════════════════════════════════════════════
// BROWSER BACK / FORWARD
// Every in-app page change (project, subsystem, connector, sheets…) is also a
// browser history entry, so the browser's back arrow steps out of a system or
// connector page instead of leaving the site.
// ═══════════════════════════════════════════════════════
let restoreTab;
(function(){
  let restoring=false, started=false;

  function snapshot(){
    return {
      page:currentPage,
      projId:activeProjId,
      sysPath:navStack.slice(1).map(n=>n.sysId),
      connId:activeConnId
    };
  }
  function same(a,b){return !!a&&!!b&&JSON.stringify(a)===JSON.stringify(b);}

  const _goPage=goPage;
  goPage=function(id){
    const r=_goPage.apply(this,arguments);
    if(restoring)return r;
    const st=snapshot();
    try{
      if(!started){history.replaceState(st,'');started=true;}      // first load: no extra entry
      else if(!same(history.state,st))history.pushState(st,'');
    }catch(e){}
    return r;
  };

  // Rebuild navStack for a saved project + subsystem path. Returns false if
  // something in the path no longer exists.
  function rebuildNav(projId,sysPath){
    const p=ST.projects.find(x=>x.id===projId);
    if(!p)return false;
    activeProjId=projId;wireChVis={};
    navStack=[{label:p.name,sysId:null,systems:p.systems,connectors:p.connectors,wires:p.wires,splices:p.splices||[]}];
    for(const sid of sysPath){
      const cur=navStack[navStack.length-1];
      const sys=(cur.systems||[]).find(s=>s.id===sid);
      if(!sys)return false;
      navStack.push({label:sys.name,sysId:sys.id,systems:sys.systems||[],connectors:sys.connectors||[],wires:sys.wires||[],splices:sys.splices||[],parentSys:sys,parentScope:cur});
    }
    return true;
  }

  // Show the place described by a history entry
  function openState(st){
    restoring=true;
    try{
      if(st.page==='pg-home'||!st.projId||!rebuildNav(st.projId,st.sysPath||[])){
        navStack=[];_goPage('pg-home');
        renderHome(document.getElementById('home-search')?.value||'');
        return;
      }
      let page=st.page;
      // Splice editing needs live editor state that can't be rebuilt: use the canvas
      if(page==='pg-splice')page='pg-canvas';
      if(page==='pg-conn'){
        activeConnId=st.connId;
        if(!scope()?.connectors.find(c=>c.id===activeConnId))page='pg-canvas';
      }
      _goPage(page);
    }finally{restoring=false;}
  }
  window.addEventListener('popstate',e=>{if(e.state)openState(e.state);});

  // ── REFRESH ──
  // The browser keeps the current history entry for each tab across a refresh,
  // so every tab comes back to its own page. (localStorage is shared by all
  // tabs: it only says where a NEW tab should start.) Called by boot(); returns
  // false if this tab has no page to go back to.
  restoreTab=function(){
    const st=history.state;
    if(!st||!st.page)return false;
    try{ // zoom, position and Harness / Schematic View
      const v=JSON.parse(sessionStorage.getItem('rw_view')||'null');
      if(v){viewMode=v.mode;updateViewBtn();v.cams.forEach(([k,c])=>camViews.set(k,c));}
    }catch(e){}
    openState(st);
    started=true;
    try{history.replaceState(snapshot(),'');}catch(e){}
    return true;
  };
  window.addEventListener('pagehide',()=>{
    try{rememberView();sessionStorage.setItem('rw_view',JSON.stringify({mode:viewMode,cams:[...camViews]}));}catch(e){}
  });
})();
