// ═══════════════════════════════════════════════════════
// BROWSER BACK / FORWARD
// Every in-app page change (project, subsystem, connector, sheets…) is also a
// browser history entry, so the browser's back arrow steps out of a system or
// connector page instead of leaving the site.
// ═══════════════════════════════════════════════════════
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

  window.addEventListener('popstate',e=>{
    const st=e.state;
    if(!st)return;
    restoring=true;
    try{
      if(st.page==='pg-home'||!st.projId){
        navStack=[];
        _goPage('pg-home');
        renderHome(document.getElementById('home-search')?.value||'');
      } else if(!rebuildNav(st.projId,st.sysPath||[])){
        navStack=[];_goPage('pg-home');
        renderHome(document.getElementById('home-search')?.value||'');
      } else {
        let page=st.page;
        // Splice editing needs live editor state that can't be rebuilt: use the canvas
        if(page==='pg-splice')page='pg-canvas';
        if(page==='pg-conn'){
          activeConnId=st.connId;
          if(!scope()?.connectors.find(c=>c.id===activeConnId))page='pg-canvas';
        }
        _goPage(page);
      }
    }finally{restoring=false;}
  });
})();
