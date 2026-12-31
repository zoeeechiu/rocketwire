// ═══════════════════════════════════════════════════════
// RESIZE
// ═══════════════════════════════════════════════════════
window.addEventListener('resize',()=>{
  if(currentPage==='pg-canvas'&&cv){
    sizeCanvas();redraw();
  }
});

// ═══════════════════════════════════════════════════════
// DEMO PROJECT REMOVAL
// ═══════════════════════════════════════════════════════
// The old boot() seeded a demo project (id 'p_demo') on every browser that
// had never run RocketWire before. Deleting it on one device and pushing
// removed the cloud row, but:
//   1) each NEW device seeded a fresh copy locally on first launch, and
//   2) the next Push from any device uploaded its local copy again.
// Push re-uploads every local project, so a single device that still had
// the demo was enough to bring it back for everyone.
//
// Fix: never seed it (removed from boot below), and actively remove it,
// locally AND from the cloud, at boot and after every Sync / Push. The
// cleanup after Sync/Push covers teammates still running old cached code
// who push it back up once more. Only the exact id 'p_demo' is removed, so
// your real projects (including any Copy you made of the demo, which gets
// a new id) are never touched.
const DEMO_PROJECT_ID='p_demo';

async function purgeDemoProject(){
  const had=ST.projects.some(p=>p.id===DEMO_PROJECT_ID);
  if(had){
    ST.projects=ST.projects.filter(p=>p.id!==DEMO_PROJECT_ID);
    if(activeProjId===DEMO_PROJECT_ID){
      activeProjId=null;navStack=[];
      try{localStorage.removeItem('rw3_proj');}catch(e){}
      if(currentPage!=='pg-home')goPage('pg-home');
    }
    try{localStorage.setItem('rw3',JSON.stringify(ST));}catch(e){}
    if(currentPage==='pg-home')renderHome(document.getElementById('home-search')?.value||'');
  }
  // Delete the cloud row too: once per page load, and again whenever a pull
  // brought it back (so there isn't a network call on every pull)
  if(sbUser&&(had||!purgeDemoProject._cloudDone)){
    purgeDemoProject._cloudDone=true;
    try{await sb.from('projects').delete().eq('id',DEMO_PROJECT_ID);}
    catch(e){console.warn('Demo cloud cleanup failed:',e);}
  }
}

// pullFromCloud is the one function every pull goes through (login, page
// load, tab re-focus, Sync, Sync all), so clean up after it.
const _pullFromCloudKeepDemo=pullFromCloud;
pullFromCloud=async function(){
  const r=await _pullFromCloudKeepDemo.apply(this,arguments);
  await purgeDemoProject();
  return r;
};
const _pushChangesKeepDemo=pushChanges;
pushChanges=async function(){
  // Remove it BEFORE pushing so this device never uploads it…
  ST.projects=ST.projects.filter(p=>p.id!==DEMO_PROJECT_ID);
  const r=await _pushChangesKeepDemo.apply(this,arguments);
  // …and AFTER, because Push merges cloud rows back in (another device may
  // have just re-uploaded it) and then writes them all back up.
  await purgeDemoProject();
  return r;
};

// ═══════════════════════════════════════════════════════
// BOOT
// ═══════════════════════════════════════════════════════
async function boot() {
  load(); // load from localStorage first (instant)

  // Check if already signed in via Supabase session
  const { data: { session }, error } = await sb.auth.getSession();
  if (session?.user) {
    sbUser = session.user;
    ST.isLoggedIn = true;
    applyLogin();
    // Keep the app stable: do not auto-pull remote state on every login.
    // Users explicitly push their final changes and can use Sync manually.
  } else if (ST.isLoggedIn) {
    // No internet: stay logged in, Supabase reconnects by itself.
    // Otherwise the login has ended.
    if (isOfflineError(error)) applyLogin(); else sessionEnded();
  }

  // Drop the old demo project, locally and from the cloud, before anything
  // below can reopen or render it.
  await purgeDemoProject();

  // Refreshed: back to exactly where this tab was (history-nav.js)
  if (restoreTab()) return;

  // New tab: start where RocketWire was last used, if that was a canvas
  const savedPage = localStorage.getItem('rw3_page') || 'pg-home';
  if (savedPage === 'pg-canvas' && activeProjId && ST.projects.find(p => p.id === activeProjId)) {
    wireChVis = {};
    const p = ST.projects.find(x => x.id === activeProjId);
    navStack = [{ label: p.name, sysId: null, systems: p.systems, connectors: p.connectors, wires: p.wires, splices: p.splices || [] }];
    // Restore subsystem depth
    try {
      const savedNav = JSON.parse(localStorage.getItem('rw3_nav') || '[]');
      for (let i = 1; i < savedNav.length; i++) {
        const entry = savedNav[i];
        if (!entry.sysId) continue;
        const cur = navStack[navStack.length - 1];
        const sys = cur.systems ? cur.systems.find(s => s.id === entry.sysId) : null;
        if (sys) {
          navStack.push({
            label: sys.name, sysId: sys.id,
            systems: sys.systems, connectors: sys.connectors,
            wires: sys.wires, splices: sys.splices || [],
            parentSys: sys, parentScope: cur
          });
        }
      }
    } catch(e) {}
    goPage('pg-canvas');
  } else {
    goPage('pg-home');
  }
  renderHome();
  // (Demo project seeding removed: new devices now start with an empty
  // project list, or whatever Sync pulls from your account.)
}
boot();
