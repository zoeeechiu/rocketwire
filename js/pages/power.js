// ═══════════════════════════════════════════════════════
// POWER SHEET
// Every system that isn't a board, with the same specs as the details panel
// (part number, voltage, max current, datasheet). Both edit the same fields on
// the system. Power is calculated; the total is shown at the top.
// ═══════════════════════════════════════════════════════
function openPower(){goPage('pg-power');}

// [{sys, sc, path, parents}] in canvas order, subsystems right after their parent
function listPowerSystems(){
  const out=[];
  (function walk(sc,parents){
    (sc.systems||[]).forEach(s=>{
      if(!isBoardSys(s))out.push({sys:s,sc,parents});
      walk(s,parents.concat(s));
    });
  })(navStack[0]||{},[]);
  return out;
}

// Highest power for typed voltage/current, in watts (null if either is missing)
function maxPower(volt,amp){
  const v=specNums(volt),a=specNums(amp);
  return v.length&&a.length?Math.max(...v)*Math.max(...a):null;
}

function powerSet(el){
  const r=listPowerSystems().find(x=>x.sys.id===el.dataset.id);if(!r)return;
  if(!ST.isLoggedIn){reqAuth(()=>{});renderPower();return;}
  setSysSpec(r.sys,el.dataset.f,el.value,r.sc);
  save();refreshPower();
}

// Recalculate power, total and datasheet buttons from what is in the boxes, so
// they follow along while typing
function refreshPower(){
  const val=(id,f)=>document.querySelector(`#power-body input[data-id="${id}"][data-f="${f}"]`)?.value||'';
  const list=listPowerSystems();
  const watts=new Map(list.map(r=>[r.sys.id,maxPower(val(r.sys.id,'voltage'),val(r.sys.id,'maxCurrent'))]));
  let total=0,filled=0;
  list.forEach(r=>{
    const id=r.sys.id,w=watts.get(id);
    // A system's draw already covers what is inside it: don't count that twice
    const inside=r.parents.find(p=>watts.get(p.id)!=null);
    if(w!=null){filled++;if(!inside)total+=w;}
    const cell=document.querySelector(`#power-body [data-pw="${id}"]`);
    if(cell){
      cell.textContent=sysPowerText(val(id,'voltage'),val(id,'maxCurrent'));
      cell.classList.toggle('pw-in',!!(w!=null&&inside));
      cell.title=w!=null&&inside?`Already counted in ${inside.name}, so not added to the total`:'';
    }
    const b=document.querySelector(`#power-body [data-ds="${id}"]`);
    if(b)b.disabled=!urlOf(val(id,'datasheet'));
  });
  document.getElementById('pw-total').textContent=(+total.toFixed(2)).toLocaleString('en-US')+' W';
  document.getElementById('pw-note').textContent=
    filled===list.length?`All ${list.length} systems included`:`${filled} of ${list.length} systems have voltage and max current filled in`;
}
function openPowerSheet(id){
  const u=urlOf(document.querySelector(`#power-body input[data-id="${id}"][data-f="datasheet"]`)?.value);
  if(u)window.open(u,'_blank','noopener');
}

function renderPower(){
  const host=document.getElementById('power-body');if(!host)return;
  const list=listPowerSystems();
  let html=`<div class="hx-wrap"><div class="hx-title">Power</div>
    <div class="pw-total"><div><div class="pw-lbl">Total max power</div><div class="pw-note" id="pw-note"></div></div><div class="pw-num" id="pw-total"></div></div>
    <section class="hx-card"><h3>Systems<span class="hx-count">${list.length}</span></h3>
    <div class="hx-row pw-row hx-head"><div>System name</div><div>Part number</div><div>Voltage (V)</div><div>Max current (A)</div><div>Power</div><div>Datasheet</div></div>`;
  if(!list.length)html+='<div class="hx-empty">No systems yet. Boards are not listed here.</div>';
  list.forEach(({sys,parents})=>{
    const id=harnessEsc(sys.id);
    const inp=(f,ph)=>`<input data-id="${id}" data-f="${f}" autocomplete="off" placeholder="${ph||''}" value="${harnessEsc(sys[f]||'')}" oninput="refreshPower()" onchange="powerSet(this)">`;
    html+=`<div class="hx-row pw-row">
      <div class="hx-txt"><b>${harnessEsc(sys.name)}</b>${parents.length?`<div class="pw-path">inside ${harnessEsc(parents.map(p=>p.name).join(' › '))}</div>`:''}</div>
      <div>${inp('partNumber')}</div><div>${inp('voltage')}</div><div>${inp('maxCurrent')}</div>
      <div class="pw-w" data-pw="${id}"></div>
      <div class="pw-ds">${inp('datasheet','Paste URL')}<button class="cv-btn" data-ds="${id}" onclick="openPowerSheet(this.dataset.ds)">Open ↗</button></div>
    </div>`;
  });
  host.innerHTML=html+'</section></div>';
  refreshPower();
}
