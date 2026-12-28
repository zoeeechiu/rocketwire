// ═══════════════════════════════════════════════════════
// WIRING HARNESS SHEET
// Auto-generated from the physical wiring: one row per red (system-level)
// wire in the project, including wires inside subsystems. Only part number,
// inventory and length are typed by the user (stored on the wire itself).
// ═══════════════════════════════════════════════════════

// Every scope (project root + nested subsystems) with its connectors/wires
function harnessScopes(){
  const out=[];
  (function walk(s){
    out.push(s);
    (s.systems||[]).forEach(walk);
  })(navStack[0]);
  return out;
}

// Cable-side type label, e.g. "DSUB 9", "Molex 24", "Amp 9-98"
function harnessTypeLabel(c){
  const t=c.type;
  if(/^DSUB-\d+$/.test(t))return 'DSUB '+t.split('-')[1];
  if(t==='Molex'||t==='JST')return t+' '+c.pins;
  if(t==='Custom')return c.customName||'Custom';
  return shortTypeLabel(t);
}

function buildHarnessRows(){
  const rows={board:[],other:[],none:[]};
  // Canvas order of every system, so rows can be grouped one system at a time
  const sysOrd={};let n=0;
  harnessScopes().forEach(sc=>(sc.systems||[]).forEach(sy=>{sysOrd[sy.id]=n++;}));
  harnessScopes().forEach(sc=>{
    (sc.wires||[]).forEach(w=>{
      const a=sc.connectors.find(c=>c.id===w.fromConn);
      const b=sc.connectors.find(c=>c.id===w.toConn);
      if(!a||!b)return;
      const end=c=>{
        if(c.isSplice)return{name:'Splice #'+c.num,isBoard:false,conn:c,ord:1e9+(c.num||0)};
        const sys=sc.systems.find(s=>s.id===c.systemId);
        const name=sys?sys.name:'?';
        return{name,isBoard:/board/i.test(name),conn:c,ord:sysOrd[c.systemId]??1e8};
      };
      let L=end(a),R=end(b);
      let kind;
      if(L.isBoard&&R.isBoard)kind='board';
      else if(L.isBoard||R.isBoard){
        kind='other';
        if(R.isBoard){const t=L;L=R;R=t;} // board always first
      } else kind='none';
      // Earlier system always goes first, so its row group is complete
      // before the next system starts (board-to-other keeps the board first)
      if(kind!=='other'&&R.ord<L.ord){const t=L;L=R;R=t;}
      rows[kind].push({wire:w,L,R});
    });
  });
  // One system at a time: group by first system, then by the second
  Object.values(rows).forEach(list=>list.sort((p,q)=>(p.L.ord-q.L.ord)||(p.R.ord-q.R.ord)));
  return rows;
}

function openHarness(){goPage('pg-sheet');}

function harnessSet(wireId,field,val){
  for(const sc of harnessScopes()){
    const w=(sc.wires||[]).find(x=>x.id===wireId);
    if(w){
      // Length is the same value as the canvas wire length (inches)
      if(field==='current'){setWireCurrent(w,val,sc);refreshHarnessCurrents(wireId);}
      else if(field==='length'){const n=parseFloat(val);w[field]=(n>0)?n:null;}
      else w[field]=val;
      save();return;
    }
  }
}

// Other wires of the same system may have changed too: update their boxes
// (not the one being typed in)
function refreshHarnessCurrents(exceptId){
  const cur=new Map();
  harnessScopes().forEach(sc=>(sc.wires||[]).forEach(w=>cur.set(w.id,w.current)));
  document.querySelectorAll('#sheet-body input[data-cur]').forEach(i=>{
    if(i.dataset.cur!==exceptId)i.value=cur.get(i.dataset.cur)||'';
  });
}

function harnessEsc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');}

// Cable end that plugs into connector c: opposite gender of c. A bundle lists
// each connector in it, identical ones counted together.
function harnessCableHtml(c){
  const n=new Map();
  connParts(c).forEach(p=>{
    const g=(p.gender||'male')==='male'?'female':'male';
    const h=`${harnessEsc(harnessTypeLabel(p))} <span class="hx-g hx-${g}">${g}</span>`;
    n.set(h,(n.get(h)||0)+1);
  });
  return [...n].map(([h,k])=>`<span class="hx-part">${k>1?k+'× ':''}${h}</span>`).join(' + ');
}

function renderHarness(){
  const host=document.getElementById('sheet-body');if(!host)return;
  const rows=buildHarnessRows();
  const sections=[
    {key:'board',title:'Board to board cable'},
    {key:'other',title:'Board to system harness'},
    {key:'none',title:'System to system'}
  ];
  let html='<div class="hx-wrap"><div class="hx-title">Wiring Harness</div>';
  let any=false;
  sections.forEach(s=>{
    const list=rows[s.key];
    if(!list.length&&s.key==='none')return;
    if(list.length)any=true;
    html+=`<section class="hx-card"><h3>${s.title}<span class="hx-count">${list.length}</span></h3>
      <div class="hx-row hx-head"><div>${s.key==='other'?'Board / system names':s.key==='none'?'System names':'Board names'}</div><div>Connector type</div><div>Part number</div><div>Inventory</div><div>Current (A)</div><div>Length (in)</div></div>`;
    if(!list.length)html+='<div class="hx-empty">No wires</div>';
    list.forEach(r=>{
      const id=harnessEsc(r.wire.id);
      const inp=(f,v)=>`<div><input ${(f==='length'||f==='current')?'type="number" min="0" step="any" ':''}${f==='current'?`data-cur="${id}" `:''}value="${harnessEsc(v||'')}" oninput="harnessSet('${id}','${f}',this.value)"></div>`;
      html+=`<div class="hx-row">
        <div class="hx-txt"><b>${harnessEsc(r.L.name)}</b> <i>to</i> <b>${harnessEsc(r.R.name)}</b></div>
        <div class="hx-txt${bundleOf(r.L.conn)||bundleOf(r.R.conn)?' hx-multi':''}">${harnessCableHtml(r.L.conn)} <i>to</i> ${harnessCableHtml(r.R.conn)}</div>
        ${inp('partNumber',r.wire.partNumber)}${inp('inventory',r.wire.inventory)}${inp('current',r.wire.current)}${inp('length',r.wire.length)}
      </div>`;
    });
    html+='</section>';
  });
  if(!any)html+='<div class="hx-empty" style="text-align:center;padding:20px">No wires yet — connect two connectors on the canvas and they will appear here.</div>';
  host.innerHTML=html+'</div>';
}
