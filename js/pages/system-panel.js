// ── SYSTEM DETAILS PANEL ──
// Single-click a system on the canvas → it gets a border and this panel
// replaces the right-hand View/Legend/Inventory panel. Clicking or
// right-clicking empty canvas (or Escape) clears the selection and brings the original panel back.
let selSysId=null;
let _panelSysId=null; // which system the inputs currently show

function selSys(){
  if(!selSysId)return null;
  const sc=scope();
  return sc?sc.systems.find(s=>s.id===selSysId)||null:null;
}
// Commit a field still being typed in BEFORE the selection changes: canvas
// mousedown runs ahead of the browser's own blur/change event.
function commitSysInput(){
  const a=document.activeElement;
  if(a&&a.closest&&a.closest('#syp'))a.blur();
}
function selectSys(sys){
  const had=clearSelSet();
  if(selSysId===sys.id){if(had)redraw();return;}
  commitSysInput();
  selSysId=sys.id;syncSysPanel();redraw();
}
function clearSysSel(){
  const had=clearSelSet();
  if(!selSysId){if(had)redraw();return;}
  commitSysInput();
  selSysId=null;syncSysPanel();redraw();
}
// Show/hide the panel to match the selection. Inputs are only refilled when
// the selected system changes, so typing is never overwritten by a redraw.
function syncSysPanel(){
  if(viewMode==='schematic')selSysId=null; // harness view only
  const sys=selSys();
  if(!sys&&selSysId)selSysId=null;
  const rp=document.getElementById('rp'),sp=document.getElementById('syp');
  if(!rp||!sp)return;
  const was=sp.style.display!=='none';
  rp.style.display=sys?'none':'';
  sp.style.display=sys?'flex':'none';
  if(was!==!!sys)onPanelToggled(); // canvas width may have changed
  if(!sys){_panelSysId=null;return;}
  if(_panelSysId===sys.id)return;
  _panelSysId=sys.id;
  document.getElementById('syp-name').textContent=sys.name;
  document.getElementById('syp-pn').value=sys.partNumber||'';
  document.getElementById('syp-url').value=sys.datasheet||'';
  document.getElementById('syp-volt').value=sys.voltage||'';
  document.getElementById('syp-amp').value=sys.maxCurrent||'';
  document.getElementById('syp-notes').value=sys.notes||'';
  updateDatasheetBtn();updateSysPower();
}
// Refill the inputs after the system changed somewhere else
function refreshSysPanel(){_panelSysId=null;syncSysPanel();}
function sysSet(field,val){
  const sys=selSys();if(!sys)return;
  if(!ST.isLoggedIn){reqAuth(()=>{});_panelSysId=null;syncSysPanel();return;}
  setSysSpec(sys,field,val,scope());
  if(field==='maxCurrent')redraw();
  save();updateDatasheetBtn();
}
// Store one spec on a system (shared with the Power sheet). `sc` = its scope.
function setSysSpec(sys,field,val,sc){
  val=(val||'').trim();
  if(val)sys[field]=val;else delete sys[field];
  if(field==='maxCurrent')pushDrawToWires(sys,sc);
  if(_panelSysId===sys.id&&currentPage!=='pg-canvas')_panelSysId=null; // refill when the canvas is back
}
// Numbers in a typed value, in base units: "12" → [12], "500 mA" → [0.5],
// "9-36 V" → [9,36]
function specNums(txt){
  const t=String(txt||'');
  const k=/\dm|\d\s+m/.test(t)?0.001:1; // milli-units
  return (t.match(/\d*\.?\d+/g)||[]).map(n=>parseFloat(n)*k);
}
// Power = voltage × max current. Derived, never stored. A voltage range
// gives a power range.
function sysPowerText(volt,amp){
  const v=specNums(volt),a=specNums(amp);
  if(!v.length||!a.length)return '—';
  const fmt=n=>String(+n.toFixed(2));
  const i=Math.max(...a),lo=fmt(Math.min(...v)*i),hi=fmt(Math.max(...v)*i);
  return (lo===hi?hi:lo+' – '+hi)+' W';
}
function updateSysPower(){
  document.getElementById('syp-power').textContent=
    sysPowerText(document.getElementById('syp-volt').value,document.getElementById('syp-amp').value);
}
// Typed link → safe web address ('' if it isn't one)
function urlOf(txt){
  let u=(txt||'').trim();
  if(!u)return '';
  if(!/^[a-z][a-z0-9+.-]*:/i.test(u))u='https://'+u;
  return /^https?:/i.test(u)?u:'';
}
function datasheetHref(){return urlOf(document.getElementById('syp-url').value);}
function updateDatasheetBtn(){
  const b=document.getElementById('syp-open');if(!b)return;
  const ok=!!datasheetHref();
  b.disabled=!ok;b.style.opacity=ok?1:.45;b.style.cursor=ok?'pointer':'default';
}
function openDatasheet(){
  const h=datasheetHref();
  if(h)window.open(h,'_blank','noopener');
}
// Copy a system: only the box + its entered specs. No connectors, wires or
// nested systems come along. The copy lands beside the original.
function copySystem(sys){
  const sc=scope();if(!sc)return;
  const n={id:'s'+Date.now(),name:sys.name+' (copy)',x:sys.x+sys.w+BOX_GAP+12,y:sys.y,
    w:sys.w,h:sys.h,systems:[],connectors:[],wires:[],splices:[]};
  ['partNumber','datasheet','voltage','maxCurrent','notes'].forEach(k=>{if(sys[k])n[k]=sys[k];});
  n.w=Math.max(n.w,140,n.name.length*8+20);
  sc.systems.push(n);
  settleAllBoxes(sc);
  save();selSysId=null;selectSys(n);redraw();notify('System copied','ok');
}
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!/INPUT|TEXTAREA/.test(document.activeElement?.tagName||''))clearSysSel();
});

// ── RESIZE HANDLE ──
// Drag the panel's left edge to widen it. The fields fill the panel, so they
// stretch with it. The width is remembered on this computer.
(function(){
  const sp=document.getElementById('syp'),grip=document.getElementById('syp-grip');
  if(!sp||!grip)return;
  const MIN=210,KEY='rw-syp-width';
  const setW=w=>{
    sp.style.width=Math.round(Math.max(MIN,Math.min(w,window.innerWidth*0.6)))+'px';
    if(currentPage==='pg-canvas'&&cv){sizeCanvas();redraw();}
  };
  let saved=0;
  try{saved=parseInt(localStorage.getItem(KEY),10)||0;}catch(e){}
  if(saved>=MIN)sp.style.width=saved+'px'; // CSS max-width caps it on small windows
  const remember=()=>{try{localStorage.setItem(KEY,parseInt(sp.style.width,10));}catch(e){}};
  let st=null;
  grip.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    e.preventDefault(); // no text selection while dragging
    st={x:e.clientX,w:sp.offsetWidth};
    grip.setPointerCapture(e.pointerId);grip.classList.add('on');
  });
  grip.addEventListener('pointermove',e=>{if(st)setW(st.w+st.x-e.clientX);});
  const end=()=>{if(!st)return;st=null;grip.classList.remove('on');remember();};
  grip.addEventListener('pointerup',end);
  grip.addEventListener('pointercancel',end);
  grip.addEventListener('dblclick',()=>{setW(MIN);remember();});
})();
