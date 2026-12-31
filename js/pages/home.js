// PAGE 1: HOME
// ═══════════════════════════════════════════════════════
// Folder helpers (folderById, childFolders, projectsIn, …) live in folders.js.

// One card (project or folder). Built with textContent rather than
// innerHTML, so a name containing "<" or "&" shows as typed.
function homeCard({icon,iconCls,name,meta,onOpen,onMenu,extraCls}){
  const c=document.createElement('div');c.className='pcard'+(extraCls?' '+extraCls:'');
  const ic=document.createElement('div');ic.className='pfolder'+(iconCls?' '+iconCls:'');ic.textContent=icon;
  const nm=document.createElement('div');nm.className='pname';nm.textContent=name;
  const mt=document.createElement('div');mt.className='pmeta';mt.textContent=meta;
  c.append(ic,nm,mt);
  c.onclick=onOpen;
  const kb=document.createElement('button');kb.className='pkb';kb.textContent='⋮';
  kb.onclick=e=>{e.stopPropagation();onMenu(e.clientX,e.clientY);};
  c.appendChild(kb);
  return c;
}
function folderCardEl(f,meta){
  return homeCard({icon:'📁',iconCls:'ficon',extraCls:'fcard',name:f.name,meta,
    onOpen:()=>openFolder(f.id),onMenu:(x,y)=>showFolderMenu(x,y,f.id)});
}
function projectCardEl(p,meta){
  return homeCard({icon:'🔌',name:p.name,meta,
    onOpen:()=>openProj(p.id),onMenu:(x,y)=>showProjMenu(x,y,p.id)});
}

// "Projects › Avionics › 2026" above the grid; each ancestor is clickable
function renderHomePath(){
  const el=document.getElementById('home-path');if(!el)return;
  el.innerHTML='';
  const crumbs=[{id:null,name:'Projects'},...folderPath(currentFolderId)];
  crumbs.forEach((c,i)=>{
    if(i>0){const s=document.createElement('span');s.className='hp-sep';s.textContent='›';el.appendChild(s);}
    const isCur=i===crumbs.length-1;
    const b=document.createElement(isCur?'span':'button');
    b.className='hp-crumb'+(isCur?' cur':'');
    b.textContent=c.name;
    if(!isCur)b.onclick=()=>openFolder(c.id);
    el.appendChild(b);
  });
}

function renderHome(filter=''){
  // Pick up any folder changes a pull just brought in. Cheap (it no-ops if
  // nothing changed), and it also covers a pull that ran before folders.js
  // finished loading.
  ingestFolderIndex();
  if(currentFolderId&&!folderById(currentFolderId))currentFolderId=null;
  renderHomePath();
  const grid=document.getElementById('pgrid');grid.innerHTML='';
  const q=(filter||'').trim().toLowerCase();

  if(q){
    // Searching looks through EVERY folder, not just the current one, and
    // shows where each match lives.
    const fs=ST.folders.filter(f=>f.name.toLowerCase().includes(q))
      .sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
    const ps=realProjects().filter(p=>p.name.toLowerCase().includes(q));
    fs.forEach(f=>grid.appendChild(folderCardEl(f,'in '+folderPathLabel(folderParent(f)))));
    ps.forEach(p=>grid.appendChild(projectCardEl(p,'in '+folderPathLabel(projFolderId(p)))));
    if(!fs.length&&!ps.length){
      const e=document.createElement('div');e.className='home-empty';
      e.textContent=`No projects or folders match "${filter.trim()}".`;
      grid.appendChild(e);
    }
    return;
  }

  // Folders first, then projects, then the "+ New project" card
  childFolders(currentFolderId).forEach(f=>grid.appendChild(folderCardEl(f,folderCountLabel(f.id))));
  projectsIn(currentFolderId).forEach(p=>grid.appendChild(projectCardEl(p,p.desc||'No description')));
  const add=document.createElement('div');add.className='addcard';
  add.innerHTML='<div style="font-size:24px">+</div><div>New project</div>';
  add.onclick=()=>openNewProj();
  grid.appendChild(add);
}

// New project modal: the folder picker defaults to the folder you're
// currently viewing (Home when you're on the top-level page).
function openNewProj(){
  reqAuth(()=>{
    fillFolderSelect(document.getElementById('np-folder'),currentFolderId);
    openM('m-newproj');
    setTimeout(()=>document.getElementById('np-name')?.focus(),0);
  });
}
function openProj(id){
  activeProjId=id;wireChVis={};
  forgetViews(id); // opening a project starts with everything in view
  const p=ST.projects.find(x=>x.id===id);
  navStack=[{label:p.name,sysId:null,systems:p.systems,connectors:p.connectors,wires:p.wires,splices:p.splices||[]}];
  goPage('pg-canvas');
}
async function createProj(){
  if(!ST.isLoggedIn){reqAuth(createProj);return;}
  const name=document.getElementById('np-name').value.trim();
  if(!name){notify('Enter a project name','err');return;}
  const p={id:'p'+Date.now(),name,desc:document.getElementById('np-desc').value.trim(),
    systems:[],connectors:[],wires:[],splices:[]};
  // Folder picked in the modal; left on "Home" = no folderId = top level
  const folderId=document.getElementById('np-folder')?.value||'';
  if(folderId&&folderById(folderId))p.folderId=folderId;
  ST.projects.push(p);
  // Show the folder the project was created in, so it's visible right away
  currentFolderId=p.folderId||null;
  // Save locally first
  try{localStorage.setItem('rw3',JSON.stringify(ST));localStorage.setItem('rw3_folder',currentFolderId||'');sessionStorage.setItem('rw3_folder',currentFolderId||'');}catch(e){}
  closeM('m-newproj');
  document.getElementById('np-name').value='';document.getElementById('np-desc').value='';
  const s=document.getElementById('home-search');if(s)s.value='';
  renderHome();
  // Then save to cloud immediately and wait for it
  await saveToCloud();
  notify('Project created','ok');
}
function showProjMenu(x,y,id){
  const p=ST.projects.find(x=>x.id===id);
  showCtx(x,y,[
    {label:'Open',icon:'📂',fn:()=>openProj(id)},
    {label:'Rename',icon:'✏️',fn:()=>reqAuth(()=>{renameProjId=id;document.getElementById('rp-name').value=p.name;openM('m-rename');})},
    {label:'Copy',icon:'📄',fn:()=>reqAuth(()=>openCopyProj(id))},
    {label:'Move to…',icon:'➡️',fn:()=>reqAuth(()=>openMove('project',id))},
    {divider:true},
    {label:'Delete project',icon:'🗑',danger:true,fn:()=>reqAuth(async()=>{
      if(!confirm(`Delete "${p.name}"? Its push history is deleted too.`))return;
      ST.projects=ST.projects.filter(x=>x.id!==id);
      try{localStorage.setItem('rw3',JSON.stringify(ST));}catch(e){}
      renderHome(homeSearchValue());notify('Deleted');
      // Delete from Supabase so it disappears for all users
      if(sbUser){
        deleteHistory(id);
        try{await sb.from('projects').delete().eq('id',id);}catch(e){console.warn('Cloud delete failed:',e);}
      }
    })}
  ]);
}
function doRename(){
  if(!ST.isLoggedIn){reqAuth(doRename);return;}
  const n=document.getElementById('rp-name').value.trim();if(!n)return;
  const p=ST.projects.find(x=>x.id===renameProjId);
  if(p){p.name=n;save();renderHome();buildBC(currentPage);}
  closeM('m-rename');notify('Renamed','ok');
}

// ─── COPY PROJECT ──────────────────────────────────────
let copyProjId=null;

// "Copy of X", or "Copy of X (2)", "(3)"… if that name is already taken.
function uniqueCopyName(name){
  const taken=new Set(ST.projects.map(p=>p.name));
  const base=`Copy of ${name}`;
  if(!taken.has(base))return base;
  let i=2;while(taken.has(`${base} (${i})`))i++;
  return `${base} (${i})`;
}

function openCopyProj(id){
  const p=ST.projects.find(x=>x.id===id);if(!p)return;
  copyProjId=id;
  const nameEl=document.getElementById('cp-name');
  nameEl.value=uniqueCopyName(p.name);
  document.getElementById('cp-desc').value=p.desc||'';
  document.getElementById('cp-sub').textContent=`Duplicate everything in "${p.name}" into a new project.`;
  openM('m-copyproj');
  // Focus + select so the user can type a new name straight away
  // (focusing also clears the readonly anti-autofill attribute).
  setTimeout(()=>{nameEl.focus();nameEl.select();},0);
}

async function doCopyProj(){
  if(!ST.isLoggedIn){reqAuth(doCopyProj);return;}
  const src=ST.projects.find(x=>x.id===copyProjId);
  if(!src){closeM('m-copyproj');notify('Original project not found','err');return;}
  const name=document.getElementById('cp-name').value.trim();
  if(!name){notify('Enter a project name','err');return;}

  // Deep clone so the copy shares no object references with the original —
  // editing one must never mutate the other.
  const clone=JSON.parse(JSON.stringify(src));

  // Drop anything the original had tombstoned, then start the copy with a
  // clean deletion history (it's a brand-new project).
  const delSet=new Set((clone.deletedIds||[]).map(d=>d.id));
  if(delSet.size)pruneDeletedTree(clone,delSet);
  clone.deletedIds=[];
  delete clone.__remoteUpdatedAt;

  // New project identity. Inner system/connector/wire/splice ids are kept
  // as-is: they are only referenced within the same project, so keeping
  // them preserves every wire→connector and splice link without remapping.
  clone.id='p'+Date.now();
  clone.name=name;
  clone.desc=document.getElementById('cp-desc').value.trim();
  touchProjectTree(clone);

  ST.projects.push(clone);
  try{localStorage.setItem('rw3',JSON.stringify(ST));}catch(e){}
  closeM('m-copyproj');
  copyProjId=null;
  renderHome();
  await saveToCloud();
  notify('Project copied','ok');
}

// ═══════════════════════════════════════════════════════
// CANVAS ENGINE
// ═══════════════════════════════════════════════════════
function initCanvas(){
  if(currentPage!=='pg-canvas')return; // user already moved on to another page
  setSelMode(false);clearSelSet();
  cv=document.getElementById('cvs');
  sizeCanvas();
  cv.onmousedown=onMD;cv.onmousemove=onMM;cv.onmouseup=onMU;cv.onmouseleave=()=>{if(hoverConnId){hoverConnId=null;redraw();}};
  cv.onwheel=onWheel;cv.oncontextmenu=onCtx;cv.ondblclick=onDbl;
  // Clear any boxes that overlap (older layouts) so none block another
  const filled=fillWireCurrents();
  if(settleAllBoxes(scope())||filled)save();
  openView();
}

// ── WHERE THE USER WAS LOOKING ──
// Zoom and position are kept for each canvas (project, each system's inside,
// and Harness / Schematic View separately), so coming back from a connector,
// a system or a sheet doesn't zoom out. Lasts until the page is reloaded.
const camViews=new Map();
let camKey=null;      // the canvas `cam` belongs to; null = nothing worth keeping
let revealSysId=null; // a system just added: make sure it is on screen
function viewKey(){return JSON.stringify([activeProjId,viewMode,...navStack.slice(1).map(n=>n.sysId)]);}
function rememberView(){if(camKey)camViews.set(camKey,{...cam});}
function forgetViews(projId){
  camKey=null;
  [...camViews.keys()].forEach(k=>{if(JSON.parse(k)[0]===projId)camViews.delete(k);});
}
function openView(){
  // navStack may already point at the new canvas; `cam` is still the old one's
  rememberView();
  const sc=scope(),key=viewKey(),v=camViews.get(key),reveal=revealSysId;
  revealSysId=null;
  if(!v||!sc||!sc.systems.length){fitView();return;}
  cam={...v};camKey=key;
  const boxes=viewBoxes(sc),cw=cv.clientWidth,ch=cv.clientHeight;
  const b=reveal&&boxes.find(b=>b.id===reveal);
  if(b){
    // Slide just far enough to show it, without changing the zoom
    const pad=40,p=w2s(b.x,b.y),w=b.w*cam.scale,h=b.h*cam.scale;
    cam.x+=Math.max(pad,Math.min(p.x,cw-pad-w))-p.x;
    cam.y+=Math.max(pad,Math.min(p.y,ch-pad-h))-p.y;
  }
  // Nothing left in that spot (e.g. it was deleted): show everything instead
  const seen=boxes.some(b=>{const p=w2s(b.x,b.y);return p.x<cw&&p.y<ch&&p.x+b.w*cam.scale>0&&p.y+b.h*cam.scale>0;});
  if(!seen){fitView();return;}
  document.getElementById('empty-hint').style.display='none';
  updateZL();redraw();
}
// Size the canvas backing store to the device's actual pixel density so
// strokes/text/curves render crisp (not blurry) at any zoom level, while
// all drawing code keeps working in CSS-pixel coordinates as before.
//
// IMPORTANT: <canvas> is a replaced element, so `position:absolute;inset:0`
// does NOT stretch it to fill its container the way it would a <div> —
// it falls back to its intrinsic size (the width/height attributes). So we
// must explicitly pin the displayed CSS size with style.width/height,
// separately from the (larger) backing-store resolution used for crispness.
function sizeCanvas(){
  if(!cv)return;
  const area=cv.parentElement;
  const dpr=window.devicePixelRatio||1;
  const cssW=area.clientWidth,cssH=area.clientHeight;
  cv.style.width=cssW+'px';
  cv.style.height=cssH+'px';
  cv.width=Math.round(cssW*dpr);
  cv.height=Math.round(cssH*dpr);
  ctx=cv.getContext('2d');
  ctx.setTransform(dpr,0,0,dpr,0,0);
}
function w2s(wx,wy){return{x:wx*cam.scale+cam.x,y:wy*cam.scale+cam.y};}
function s2w(sx,sy){return{x:(sx-cam.x)/cam.scale,y:(sy-cam.y)/cam.scale};}
function updateZL(){const l=document.getElementById('zlbl');if(l)l.textContent=Math.round(cam.scale*100)+'%';}
function zoomBy(f){cam.scale=Math.min(3,Math.max(.1,cam.scale*f));updateZL();redraw();}
function fitView(){
  const sc=scope();
  const hint=document.getElementById('empty-hint');
  camKey=sc&&sc.systems.length?viewKey():null;
  if(!camKey){cam={x:80,y:80,scale:1};updateZL();if(hint)hint.style.display='flex';redraw();return;}
  if(hint)hint.style.display='none';
  let minX=1e9,minY=1e9,maxX=-1e9,maxY=-1e9;
  viewBoxes(sc).forEach(s=>{minX=Math.min(minX,s.x);minY=Math.min(minY,s.y);maxX=Math.max(maxX,s.x+s.w);maxY=Math.max(maxY,s.y+s.h);});
  const pad=80,cw=cv?cv.clientWidth:600,ch=cv?cv.clientHeight:400;
  const sx=(cw-pad*2)/Math.max(maxX-minX,1),sy=(ch-pad*2)/Math.max(maxY-minY,1);
  cam.scale=Math.max(.1,Math.min(sx,sy,1.4)); // never 0/negative on a tiny canvas
  cam.x=(cw-(maxX+minX)*cam.scale)/2;cam.y=(ch-(maxY+minY)*cam.scale)/2;
  updateZL();redraw();
}
