// ═══════════════════════════════════════════════════════
// SELECT, COPY, PASTE (Harness View)
//  • click a system       → selected (details panel), as before
//  • click a connector    → selected, stays enlarged
//  • Shift                → select mode: clicks add / remove, dragging draws a
//                           rectangle that adds everything inside it
//  • Ctrl/Cmd+C, Ctrl/Cmd+V, Delete
// The clipboard is kept in localStorage, so it also works in other projects
// and in every RocketWire window open in the same browser.
// ═══════════════════════════════════════════════════════
const CLIP_KEY='rw_clip';
// Connectors / systems selected by clicking a connector or with the rectangle.
// (A clicked system is selSysId, in system-panel.js.) Only one kind is in use.
const selSet={sys:new Set(),conn:new Set()};
let _clipMem=null; // same as localStorage, in case that is full or blocked

function isSysSelected(id){return id===selSysId||selSet.sys.has(id);}
function clearSelSet(){
  const had=selSet.sys.size+selSet.conn.size>0;
  selSet.sys.clear();selSet.conn.clear();
  updateSelBadge();
  return had;
}
function selectConn(conn){
  if(selSet.conn.size===1&&!selSet.sys.size&&selSet.conn.has(conn.id))return;
  clearSelSet();
  if(selSysId)clearSysSel();
  selSet.conn.add(conn.id);
  redraw();
}

// ── SELECT MODE ──
// Holding Shift turns it on until Shift is released. A quick tap on Shift keeps
// it on until Shift or Esc is pressed.
const TAP_MS=400;
const selMode={on:false,held:false,used:false,t:0};
function setSelMode(on){
  selMode.on=on;
  if(!on)selMode.held=false;
  if(cv&&!drag.on&&!panSt.on)cv.style.cursor=on?'crosshair':'default';
  updateSelBadge();
}
function updateSelBadge(){
  const b=document.getElementById('sel-badge');if(!b)return;
  b.style.display=selMode.on?'block':'none';
  const n=selSet.sys.size+selSet.conn.size;
  b.textContent=(n?n+' selected':'Select mode')+' · click items or drag a box'+(selMode.held?'':' · Esc to finish');
}
// Mouse pressed in select mode: a click or a rectangle, decided on release
function startSelecting(w){
  if(selMode.held)selMode.used=true;
  // Keep what is already selected, including a system picked with a normal click
  const base={sys:new Set(selSet.sys),conn:new Set(selSet.conn)},one=selSys();
  if(one)base.sys.add(one.id);
  clearSysSel();
  base.sys.forEach(id=>selSet.sys.add(id));base.conn.forEach(id=>selSet.conn.add(id));
  drag={on:true,isMarquee:true,from:w,pos:w,base};cv.style.cursor='crosshair';
  updateSelBadge();redraw();
}
function finishSelecting(d){
  if(!d.moved){ // a click: add the item, or take it out again
    const c=hitConn(d.from.x,d.from.y),s=c?null:hitSys(d.from.x,d.from.y);
    const set=c?selSet.conn:selSet.sys,it=c||s;
    if(it&&!set.delete(it.id))set.add(it.id);
  }
  cv.style.cursor=selMode.on?'crosshair':'default';
  updateSelBadge();redraw();
}
// Typing in a box, or a dialog is open: canvas shortcuts must stay out of it
function canvasKeysBlocked(){
  const t=document.activeElement;
  return !!t&&(t.isContentEditable||/^(TEXTAREA|SELECT)$/.test(t.tagName)||(t.tagName==='INPUT'&&t.type!=='checkbox'))
    ||[...document.querySelectorAll('.mbg')].some(m=>m.style.display!=='none');
}
document.addEventListener('keydown',e=>{
  if(e.key!=='Shift'){ // Shift is part of a shortcut such as Cmd+Shift+Z
    if(selMode.held&&e.shiftKey){selMode.used=true;setSelMode(false);}
    return;
  }
  if(e.repeat||currentPage!=='pg-canvas'||viewMode==='schematic'||drag.on||panSt.on)return;
  if(e.ctrlKey||e.metaKey||e.altKey||canvasKeysBlocked())return;
  if(selMode.on){setSelMode(false);return;} // second tap: done
  Object.assign(selMode,{held:true,used:false,t:Date.now()});
  setSelMode(true);
});
// First Esc ends select mode and keeps the selection; the next one clears it
// (system-panel.js). Capture phase, so this runs before that handler.
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&selMode.on){e.stopImmediatePropagation();setSelMode(false);}
},true);
document.addEventListener('keyup',e=>{
  if(e.key!=='Shift'||!selMode.held)return;
  selMode.held=false;
  setSelMode(!selMode.used&&Date.now()-selMode.t<TAP_MS);
});
window.addEventListener('blur',()=>{if(selMode.held)setSelMode(false);}); // the release would be missed

// ── RECTANGLE ──
function marqueeRect(){
  const a=drag.from,b=drag.pos;
  return{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)};
}
function marqueeSelect(sc){
  const r=marqueeRect();
  const has=(x,y)=>x>=r.x&&x<=r.x+r.w&&y>=r.y&&y<=r.y+r.h;
  selSet.sys.clear();selSet.conn.clear();
  drag.base.sys.forEach(id=>selSet.sys.add(id));drag.base.conn.forEach(id=>selSet.conn.add(id));
  sc.systems.forEach(s=>{if(has(s.x,s.y)&&has(s.x+s.w,s.y+s.h))selSet.sys.add(s.id);});
  sc.connectors.forEach(c=>{const p=connEdgePos(c);if(has(p.x,p.y))selSet.conn.add(c.id);});
  updateSelBadge();
}
function drawMarquee(){
  const r=marqueeRect(),p=w2s(r.x,r.y);
  ctx.save();
  ctx.fillStyle='rgba(192,57,43,.07)';ctx.strokeStyle='#c0392b';ctx.lineWidth=1.2;ctx.setLineDash([5,4]);
  ctx.fillRect(p.x,p.y,r.w*cam.scale,r.h*cam.scale);
  ctx.strokeRect(p.x,p.y,r.w*cam.scale,r.h*cam.scale);
  ctx.restore();
}

// ── CLIPBOARD ──
function writeClip(clip){
  clip.t=Date.now();_clipMem=clip;
  try{localStorage.setItem(CLIP_KEY,JSON.stringify(clip));}
  catch(e){
    try{localStorage.removeItem(CLIP_KEY);}catch(e2){}
    notify('Copied, but it is too big to paste in another window','warn');return;
  }
  notify(clipText(clip)+' copied','ok');
}
function readClip(){
  let c=null;
  try{c=JSON.parse(localStorage.getItem(CLIP_KEY)||'null');}catch(e){}
  return c&&(!_clipMem||c.t>=_clipMem.t)?c:_clipMem; // the most recent copy, from any window
}
function clipText(c){
  const p=(n,w)=>n?[`${n} ${w}${n>1?'s':''}`]:[];
  return [...p(c.systems.length,'system'),...p(c.connectors.length,'connector'),...p(c.wires.length,'wire')].join(', ');
}
function copyConnectors(list){writeClip({systems:[],connectors:JSON.parse(JSON.stringify(list)),wires:[]});}
function copySelection(){
  const sc=scope();if(!sc)return;
  const one=selSys();
  if(one){ // clicked system: the box and its specs only, not its connectors
    const s={id:one.id,name:one.name,x:one.x,y:one.y,w:one.w,h:one.h,systems:[],connectors:[],wires:[],splices:[]};
    ['partNumber','datasheet','voltage','maxCurrent','notes'].forEach(k=>{if(one[k])s[k]=one[k];});
    writeClip({systems:[s],connectors:[],wires:[]});return;
  }
  const systems=sc.systems.filter(s=>selSet.sys.has(s.id)),connectors=sc.connectors.filter(c=>selSet.conn.has(c.id));
  if(!systems.length&&!connectors.length){notify('Select something to copy first','warn');return;}
  // Wires come along when both of their ends do
  const wires=sc.wires.filter(w=>selSet.conn.has(w.fromConn)&&selSet.conn.has(w.toConn));
  writeClip(JSON.parse(JSON.stringify({systems,connectors,wires})));
}

// ── PASTE ──
let _idN=0;
function newId(prefix){return prefix+Date.now()+Math.random().toString(36).slice(2,6)+(_idN++);}
// Give everything in the copy (nested subsystems too) its own new id, and
// update every reference between the copied items to match
function freshIds(clip){
  const map=new Map();
  (function walk(n){
    [['systems','s'],['connectors','c'],['wires','w'],['splices','c']].forEach(([k,p])=>(n[k]||[]).forEach(o=>{
      if(o.id!=null&&!map.has(o.id))map.set(o.id,newId(p));
      if(k==='systems')walk(o);
    }));
  })(clip);
  return JSON.parse(JSON.stringify(clip,(k,v)=>
    k==='_fp'||k==='updatedAt'||k==='updated_at'?undefined:typeof v==='string'&&map.has(v)?map.get(v):v));
}
// Things that belong to the original only: stock counts, board revisions, etc.
function dropOriginals(n){
  (n.systems||[]).forEach(s=>{delete s.revs;delete s.powerOff;dropOriginals(s);});
  (n.wires||[]).forEach(w=>{delete w.inventory;});
}
function copyName(name,used){
  if(!used.has(name))return name;
  const base=name.replace(/ \(copy(?: \d+)?\)$/,'');
  let out=base+' (copy)';
  for(let i=2;used.has(out);i++)out=`${base} (copy ${i})`;
  return out;
}
function pasteClip(){
  const sc=scope(),src=readClip();
  if(!sc)return;
  if(!src){notify('Nothing copied yet','warn');return;}
  if(!ST.isLoggedIn){reqAuth(pasteClip);return;}
  const clip=freshIds(src);
  dropOriginals(clip);
  const free=c=>c.isSplice&&!c.systemId; // splice sitting on a wire: has its own position
  const newSys=new Set(clip.systems.map(s=>s.id));
  const placed=clip.connectors.filter(c=>free(c)||newSys.has(c.systemId)); // keep their place
  const loose=clip.connectors.filter(c=>!placed.includes(c));              // need a system to go on
  // The selected system, or the one the selected connector is on
  const one=selSet.sys.size===1&&[...selSet.sys][0];
  const selConns=sc.connectors.filter(c=>selSet.conn.has(c.id)&&c.systemId);
  const target=selSys()||sc.systems.find(s=>s.id===one)||
    (!selSet.sys.size&&selConns.length===1&&sc.systems.find(s=>s.id===selConns[0].systemId))||null;
  if(loose.length&&!target&&!clip.systems.length&&!placed.length){
    notify('Click the system to paste the connector on, then paste','warn');return;
  }
  const wasEmpty=!sc.systems.length;
  let num=Math.max(sc.connectors.length,...sc.connectors.map(c=>+c.num||0));

  // Boxes (and free splices) keep their arrangement, moved as a group to a free spot
  const boxes=[...clip.systems.map(s=>({x:s.x,y:s.y,w:s.w,h:s.h})),...placed.filter(free).map(c=>({x:c.x-10,y:c.y-10,w:20,h:20}))];
  let area=null;
  if(boxes.length){
    const x0=Math.min(...boxes.map(b=>b.x)),y0=Math.min(...boxes.map(b=>b.y));
    const W=Math.max(...boxes.map(b=>b.x+b.w))-x0,H=Math.max(...boxes.map(b=>b.y+b.h))-y0;
    const sysOf=id=>sc.connectors.find(c=>c.id===id)?.systemId;
    const links=sc.wires.map(w=>[sysOf(w.fromConn),sysOf(w.toConn)]);
    const anchor=src.systems.length===1?src.systems[0].id:null; // beside the original if it is here
    const there=[...sc.systems,...sc.connectors.filter(free).map(c=>({id:c.id,x:(c.x||0)-10,y:(c.y||0)-10,w:20,h:20}))];
    const at=findFreeSpot(there,W,H,anchor,links);
    // Schematic View has its own layout: find a free spot there as well
    const at2=sc.systems.some(s=>s.sch)?findFreeSpot(schProxies(schBuildLayout(sc)),W,H,anchor,links):null;
    clip.systems.forEach(s=>{
      delete s.sch;
      if(at2)s.sch={cx:s.x-x0+at2.x+s.w/2,cy:s.y-y0+at2.y+s.h/2};
      s.x+=at.x-x0;s.y+=at.y-y0;
    });
    placed.filter(free).forEach(c=>{c.x+=at.x-x0;c.y+=at.y-y0;});
    area={x:at.x,y:at.y,w:W,h:H};
  }
  const names=new Set(sc.systems.map(s=>s.name));
  clip.systems.forEach(s=>{s.name=copyName(s.name,names);names.add(s.name);});

  // Splices only keep links to connectors that were copied with them
  const ids=new Set(placed.map(c=>c.id));
  const added=[...placed];
  if(target)loose.forEach(c=>{
    c.systemId=target.id;
    delete c._edge;delete c._pinnedEdge;delete c._edgeT;
    added.push(c);
  });
  added.forEach(c=>{
    c.num=++num;
    if(c.stemFromId&&!ids.has(c.stemFromId)){delete c.stemFromId;delete c.stemChannelMap;}
    if(Array.isArray(c.channelMap))c.channelMap.forEach(m=>Array.isArray(m)&&m.forEach(x=>{if(x&&x.connId&&!ids.has(x.connId)){x.connId='';x.chName='';}}));
  });
  const wires=clip.wires.filter(w=>ids.has(w.fromConn)&&ids.has(w.toConn));
  wires.forEach(w=>{delete w.sch;});

  sc.systems.push(...clip.systems);
  sc.connectors.push(...added);
  sc.wires.push(...wires);
  // Final box sizes before saving (longer names, more connectors), so the whole
  // paste is one undo step
  autoSizeSystems(sc);
  if(target&&loose.length)pushBoxes(target);
  if(clip.systems.length)settleAllBoxes(sc);

  // Select what was pasted (a connector paste keeps its system selected, so
  // it can be pasted again)
  if(clip.systems.length===1&&!added.length){clearSelSet();selectSys(clip.systems[0]);}
  else if(area){
    if(selSysId)clearSysSel();
    clearSelSet();
    clip.systems.forEach(s=>selSet.sys.add(s.id));placed.forEach(c=>selSet.conn.add(c.id));
  }
  save();
  if(area){ // make sure it is on screen
    const a=w2s(area.x,area.y),b=w2s(area.x+area.w,area.y+area.h);
    if(wasEmpty||a.x<0||a.y<0||b.x>cv.clientWidth||b.y>cv.clientHeight)fitView();
  }
  redraw();
  const skipped=target?0:loose.length;
  notify(clipText({systems:clip.systems,connectors:added,wires})+' pasted'+
    (skipped?` · ${skipped} connector${skipped>1?'s':''} left out (their system wasn’t copied)`:''),skipped?'warn':'ok');
}

// ── DELETE ── (Delete key and the right-click menu)
// Removes systems with their connectors, single connectors, and every wire
// attached to any of them. Always asks first.
function deleteItems(sysIds,connIds){
  const sc=scope();if(!sc)return;
  if(!ST.isLoggedIn){reqAuth(()=>deleteItems(sysIds,connIds));return;}
  const systems=sc.systems.filter(s=>sysIds.has(s.id));
  const conns=sc.connectors.filter(c=>connIds.has(c.id)||(c.systemId&&sysIds.has(c.systemId)));
  if(!systems.length&&!conns.length)return;
  const cs=new Set(conns.map(c=>c.id));
  const wires=sc.wires.filter(w=>cs.has(w.fromConn)||cs.has(w.toConn));
  const one=systems.length===1&&![...connIds].some(id=>sc.connectors.find(c=>c.id===id&&c.systemId!==systems[0].id))?`"${systems[0].name}"`
    :!systems.length&&conns.length===1?`${conns[0].isSplice?'splice':'connector'} #${conns[0].num}`:'';
  const what=clipText({systems:one?[]:systems,connectors:one&&!systems.length?[]:conns,wires});
  if(!confirm(one?`Delete ${one}?`+(what?`\n\nThis also deletes: ${what}.`:''):`Delete ${what}?`))return;
  const gone=[...systems,...conns,...wires].map(o=>o.id);
  removeWhere(sc.systems,s=>sysIds.has(s.id));
  removeWhere(sc.connectors,c=>cs.has(c.id));
  removeWhere(sc.wires,w=>wires.includes(w));
  markDeleted(gone);
  hoverConnId=null;clearSysSel();
  save();
  if(!sc.systems.length)fitView(); // shows the "no systems yet" hint
  redraw();notify('Deleted');
}

// ── KEYS ── Ctrl works on a Mac too, as well as Cmd. The Mac "delete" key is
// Backspace to the browser.
document.addEventListener('keydown',e=>{
  if(currentPage!=='pg-canvas'||e.shiftKey||e.altKey)return;
  const mod=e.ctrlKey||e.metaKey,k=e.key.toLowerCase();
  const act=mod&&k==='c'?'copy':mod&&k==='v'?'paste':!mod&&(k==='delete'||k==='backspace')?'delete':'';
  if(!act)return;
  if(canvasKeysBlocked())return;
  if(act==='copy'&&String(window.getSelection()))return; // copying highlighted text
  if(drag.on)return;
  e.preventDefault();
  if(act==='delete'){
    if(!e.repeat&&viewMode!=='schematic')
      deleteItems(new Set(selSys()?[selSysId]:selSet.sys),new Set(selSet.conn));
    return;
  }
  if(viewMode==='schematic'){notify('Copy and paste work in Harness View','warn');return;}
  if(act==='copy')copySelection();else if(!e.repeat)pasteClip();
});
