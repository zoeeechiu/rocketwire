// ── SPLICE SYSTEM ────────────────────────────────────────

function editSplice(conn){
  // Open splice page pre-populated with existing splice data
  const sc=scope();
  spliceState={
    wireId:null, t:conn.t||0.5,
    fromConnId:conn.stemFromId||conn.id,
    isConnEdit:true, connId:conn.id,
    wireFromConn:null, wireToConn:null,
    editingExistingSplice:true, spliceConnId:conn.id
  };
  // Pre-populate spChMappings from existing channelMap
  spChMappings=conn.channelMap
    ? conn.channelMap.map(arr=>Array.isArray(arr)?arr.map(m=>({...m})):[{connId:'',chName:''}])
    : [];
  goPage('pg-splice');
}

function openSplicePage(wire, wx, wy, isConnEdit, connId){
  const sc=scope();
  if(isConnEdit){
    spliceState={wireId:null,t:0.5,fromConnId:connId,isConnEdit:true,connId,
      wireFromConn:null,wireToConn:null};
  } else {
    const cA=sc.connectors.find(c=>c.id===wire.fromConn);
    const cB=sc.connectors.find(c=>c.id===wire.toConn);
    const eA=connEdgePos(cA),eB=connEdgePos(cB);
    const {c1,c2}=bezierCPs(eA.x,eA.y,eA.edge,eB.x,eB.y,eB.edge,wire,1);
    let bestT=0.5,bestD=Infinity;
    for(let t=0;t<=1;t+=0.01){
      const bx=bpt(eA.x,c1.x,c2.x,eB.x,t),by=bpt(eA.y,c1.y,c2.y,eB.y,t);
      const d=Math.hypot(wx-bx,wy-by);
      if(d<bestD){bestD=d;bestT=t;}
    }
    // Store both wire endpoint IDs — user will choose which side to stem from
    spliceState={wireId:wire.id,t:Math.max(0.05,Math.min(0.95,bestT)),
      fromConnId:wire.fromConn,  // default: fromConn side
      isConnEdit:false,connId:null,
      wireFromConn:wire.fromConn,wireToConn:wire.toConn};
  }
  goPage('pg-splice');
}

function initSplicePage(){
  const sc=scope();
  if(!sc||!spliceState)return;
  const isEdit=spliceState.isConnEdit;
  document.getElementById('sp-title').textContent=isEdit?'Convert connector to splice':'Configure wire splice';
  document.getElementById('sp-subtitle').textContent=isEdit?'This connector will fan out to multiple children':'Choose which side the splice inherits its type from, then add children.';

  // "Stems from" row: only shown for wire-splice mode, hidden for connector-convert mode
  const fromRow=document.getElementById('sp-from-row');
  if(fromRow)fromRow.style.display=isEdit?'none':'block';

  // "Different connector type" option only applies when creating a brand-new
  // splice by cutting into a wire — not when converting an existing connector
  // into a splice (it already IS a specific connector), and not when editing
  // an existing splice's children (changing its type after the fact would
  // require migrating channelMap, which is out of scope here).
  const diffRow=document.getElementById('sp-difftype-row');
  const diffForm=document.getElementById('sp-conn-type-form');
  if(isEdit){
    if(diffRow)diffRow.style.display='none';
    if(diffForm)diffForm.style.display='none';
  } else {
    if(diffRow)diffRow.style.display='block';
    spConnTemp=null;
    const chk=document.getElementById('sp-diff-type');
    if(chk)chk.checked=false;
    if(diffForm)diffForm.style.display='none';
  }

  const fromSel=document.getElementById('sp-from');
  if(isEdit){
    // Convert mode: stem is the connector itself — no choice
    fromSel.innerHTML=`<option value="${spliceState.fromConnId}" selected></option>`;
  } else {
    // Wire splice: only show the two connectors on this wire — user picks which side
    const wireConns=[spliceState.wireFromConn,spliceState.wireToConn].filter(Boolean);
    fromSel.innerHTML=wireConns.map(cid=>{
      const c=sc.connectors.find(x=>x.id===cid);if(!c)return'';
      const sys=sc.systems.find(s=>s.id===c.systemId);
      const sysName=sys?sys.name:(c.isSplice?'Splice':'?');
      return `<option value="${c.id}"${c.id===spliceState.fromConnId?' selected':''}>#${c.num} ${sysName} ${connTypeLabel(c)}</option>`;
    }).join('');
  }
  // If editing existing splice: pre-populate children count from existing branch wires
  if(spliceState.editingExistingSplice&&spliceState.spliceConnId){
    const existConn=sc.connectors.find(c=>c.id===spliceState.spliceConnId);
    const branchWires=sc.wires.filter(w=>w.fromConn===spliceState.spliceConnId&&w.isBranch);
    const nExist=Math.max(branchWires.length,1);
    document.getElementById('sp-nchildren').value=nExist;
    // spChMappings already set by editSplice()
    renderSpChildren(nExist);
    // Pre-select existing children in the dropdowns
    branchWires.forEach((w,i)=>{
      const childConn=sc.connectors.find(c=>c.id===w.toConn);
      if(!childConn)return;
      const sysSel=document.getElementById(`sp-child-sys-${i}`);
      const connSel=document.getElementById(`sp-child-conn-${i}`);
      if(sysSel&&childConn.systemId){
        sysSel.value=childConn.systemId;
        refreshSpChildConn(i);
      }
      if(connSel)connSel.value=w.toConn;
    });
    renderSpChannels();
  } else {
    document.getElementById('sp-nchildren').value=1;
    if(!spliceState.editingExistingSplice){spChMappings=[];spChildren=[];}
    renderSpChildren(1);
  }
  renderSpSVG();
}

function onSpFrom(){
  const val=document.getElementById('sp-from')?.value;
  if(val&&spliceState)spliceState.fromConnId=val;
  if(spConnTemp)renderSptCh(); // stem-channel dropdown options depend on which side is the stem
  renderSpSVG();
}

function onSpNchildren(n){
  n=Math.max(1,Math.min(20,n||1));
  renderSpChildren(n);
  renderSpChannels();
  renderSpSVG();
}

function renderSpChildren(n){
  const sc=scope();
  const area=document.getElementById('sp-children-area');

  // Snapshot current selections before wiping DOM
  const prevLen=spChildren.length;
  for(let i=0;i<prevLen;i++){
    const sysSel=document.getElementById(`sp-child-sys-${i}`);
    const connSel=document.getElementById(`sp-child-conn-${i}`);
    if(sysSel)spChildren[i]={sysId:sysSel.value,connId:connSel?.value||''};
  }
  // Grow array if n is larger
  while(spChildren.length<n)spChildren.push({sysId:sc.systems[0]?.id||'',connId:''});
  // Trim if n is smaller
  spChildren=spChildren.slice(0,n);

  area.innerHTML='<div class="sp-sect-hdr">Children</div>';
  for(let i=0;i<n;i++){
    const row=document.createElement('div');row.className='sp-child-row';
    const saved=spChildren[i]||{};
    const sysOpts=sc.systems.map(s=>`<option value="${s.id}"${s.id===saved.sysId?' selected':''}>${s.name}</option>`).join('');
    row.innerHTML=`<label>Child ${i+1}</label><select id="sp-child-sys-${i}" onchange="onSpChildSys(${i})">${sysOpts}</select><select id="sp-child-conn-${i}" onchange="renderSpChannels()"></select>`;
    area.appendChild(row);
    refreshSpChildConn(i);
    // Restore saved connector selection
    const connSel=document.getElementById(`sp-child-conn-${i}`);
    if(connSel&&saved.connId){
      const opt=[...connSel.options].find(o=>o.value===saved.connId);
      if(opt)opt.selected=true;
    }
  }
  renderSpChannels();
}

function onSpChildSys(i){refreshSpChildConn(i);renderSpChannels();renderSpSVG();}

function refreshSpChildConn(i){
  const sc=scope();
  const sysSel=document.getElementById(`sp-child-sys-${i}`);
  const connSel=document.getElementById(`sp-child-conn-${i}`);
  if(!sysSel||!connSel)return;
  const sysId=sysSel.value;
  const conns=sc.connectors.filter(c=>!c.isSplice&&c.systemId===sysId);
  connSel.innerHTML=conns.map(c=>`<option value="${c.id}">#${c.num} ${connTypeLabel(c)}</option>`).join('');
}

// spChMappings[chIdx] = [{connId, chName}, ...] — multi-child per channel
let spChMappings = [];
let spChildren = []; // [{sysId, connId}] — persists across renderSpChildren calls

// If set, the splice connector being created uses THIS pinout (type, gender,
// pins/cols/rows, per-pin stem-channel mapping) instead of mirroring the
// stem connector 1:1. Null means "same as stem" (the original/default
// behavior). stemMap[pinIdx] = index into the STEM connector's channels
// that this splice pin is wired to (or null if this pin is unused) — the
// pin's name/color are inherited directly from that stem channel.
let spConnTemp = null;

function onSpDiffType(checked){
  const form=document.getElementById('sp-conn-type-form');
  if(checked){
    spConnTemp=spConnTemp||{type:'Amphenol 9-35',pins:6,channels:Array(6).fill(''),colors:Array(6).fill('red'),gender:'male',stemMap:Array(6).fill(null)};
    if(form)form.style.display='block';
    document.getElementById('spt-type').value=spConnTemp.type;
    document.getElementById('spt-gender').value=spConnTemp.gender==='female'?'Female':'Male';
    onSptType(spConnTemp.type);
  } else {
    spConnTemp=null;
    if(form)form.style.display='none';
    renderSpChannels();
  }
}
function onSptType(val){
  if(!spConnTemp)return;spConnTemp.type=val;
  if(AUTO_PINS[val]!==undefined){spConnTemp.pins=AUTO_PINS[val];const e=document.getElementById('spt-pins');if(e)e.value=spConnTemp.pins;}
  document.getElementById('spt-cname-wrap').style.display=val==='Custom'?'block':'none';
  const isGrid2=['Molex','JST','Custom'].includes(val);
  const pr=document.getElementById('spt-pins-row');if(pr)pr.style.display=FIXED_PINS.has(val)?'none':(isGrid2?'none':'block');
  const gr=document.getElementById('spt-grid-row');if(gr)gr.style.display=isGrid2?'block':'none';
  if(isGrid2){
    spConnTemp.cols=spConnTemp.cols||5;
    spConnTemp.rows=spConnTemp.rows||1;
    spConnTemp.pins=spConnTemp.cols*spConnTemp.rows;
    const ci=document.getElementById('spt-cols');const ri=document.getElementById('spt-rows');
    if(ci)ci.value=spConnTemp.cols;if(ri)ri.value=spConnTemp.rows;
    const pe=document.getElementById('spt-pins');if(pe)pe.value=spConnTemp.pins;
  }
  while(spConnTemp.channels.length<spConnTemp.pins)spConnTemp.channels.push('');
  while(spConnTemp.colors.length<spConnTemp.pins)spConnTemp.colors.push('red');
  if(!spConnTemp.stemMap)spConnTemp.stemMap=[];
  while(spConnTemp.stemMap.length<spConnTemp.pins)spConnTemp.stemMap.push(null);
  renderSptCh();renderSpChannels();
}
function onSptPins(v){
  if(!spConnTemp)return;spConnTemp.pins=Math.max(1,Math.min(64,v));
  while(spConnTemp.channels.length<spConnTemp.pins)spConnTemp.channels.push('');
  while(spConnTemp.colors.length<spConnTemp.pins)spConnTemp.colors.push('red');
  if(!spConnTemp.stemMap)spConnTemp.stemMap=[];
  while(spConnTemp.stemMap.length<spConnTemp.pins)spConnTemp.stemMap.push(null);
  renderSptCh();renderSpChannels();
}
function onSptGrid(){
  if(!spConnTemp)return;
  const cols=Math.max(1,Math.min(32,+document.getElementById('spt-cols').value||5));
  const rows=Math.max(1,Math.min(32,+document.getElementById('spt-rows').value||1));
  spConnTemp.cols=cols;spConnTemp.rows=rows;spConnTemp.pins=cols*rows;
  const pe=document.getElementById('spt-pins');if(pe)pe.value=spConnTemp.pins;
  while(spConnTemp.channels.length<spConnTemp.pins)spConnTemp.channels.push('');
  while(spConnTemp.colors.length<spConnTemp.pins)spConnTemp.colors.push('red');
  if(!spConnTemp.stemMap)spConnTemp.stemMap=[];
  while(spConnTemp.stemMap.length<spConnTemp.pins)spConnTemp.stemMap.push(null);
  renderSptCh();renderSpChannels();
}
function onSptGender(val){if(spConnTemp)spConnTemp.gender=val==='Female'?'female':'male';}

// For each pin of the custom splice type, show a dropdown of the STEM
// connector's channels instead of free-text entry. Picking one wires that
// pin to the stem channel and inherits its name + color directly, so the
// connection between stem and splice is explicit rather than name-typed.
function renderSptCh(){
  const box=document.getElementById('spt-ch');if(!box||!spConnTemp)return;box.innerHTML='';
  const sc=scope();
  const fromId=document.getElementById('sp-from')?.value;
  const fromConn=fromId&&sc?sc.connectors.find(c=>c.id===fromId):null;
  const stemOpts=fromConn
    ? fromConn.channels.slice(0,fromConn.pins).map((c,idx)=>`<option value="${idx}">${idx+1}: ${c||'(unnamed)'}</option>`).join('')
    : '';
  Array.from({length:Math.min(spConnTemp.pins,24)},(_,i)=>{
    const row=document.createElement('div');row.className='chmini';
    const badge=document.createElement('span');badge.className='pb';badge.textContent=i+1;
    const sel=document.createElement('select');
    sel.style.flex='1';
    sel.innerHTML='<option value="">— unused —</option>'+stemOpts;
    const cur=spConnTemp.stemMap?.[i];
    if(cur!==null&&cur!==undefined){
      const opt=[...sel.options].find(o=>o.value===String(cur));
      if(opt)opt.selected=true;
    }
    sel.onchange=()=>{
      if(sel.value===''){
        spConnTemp.stemMap[i]=null;
        spConnTemp.channels[i]='';
        spConnTemp.colors[i]='red';
      } else {
        const stemIdx=+sel.value;
        spConnTemp.stemMap[i]=stemIdx;
        spConnTemp.channels[i]=fromConn?.channels[stemIdx]||'';
        spConnTemp.colors[i]=fromConn?.colors[stemIdx]||'red';
      }
      renderSpChannels();
    };
    row.appendChild(badge);row.appendChild(sel);
    box.appendChild(row);
  });
}

function renderSpChannels(){
  const sc=scope();
  const fromId=document.getElementById('sp-from')?.value;
  const fromConn=sc.connectors.find(c=>c.id===fromId);
  if(!fromConn)return;
  // If a different splice-connector type was chosen, channel routing is
  // based on ITS pinout, not the stem's — otherwise it mirrors the stem.
  const srcPins=spConnTemp?spConnTemp.pins:fromConn.pins;
  const srcChannels=spConnTemp?spConnTemp.channels:fromConn.channels;
  const n=srcPins;
  const nChildren=+document.getElementById('sp-nchildren')?.value||1;
  const area=document.getElementById('sp-channels-area');
  area.innerHTML='';

  // Init mappings if needed
  if(spChMappings.length!==n){
    spChMappings=Array.from({length:n},()=>[{connId:'',chName:''}]);
  }

  const hdr=document.createElement('div');hdr.className='sp-sect-hdr';
  hdr.textContent=`Channel routing (${n} channels)`;
  area.appendChild(hdr);

  Array.from({length:n},(_,i)=>srcChannels[i]||'').forEach((ch,chIdx)=>{
    const block=document.createElement('div');
    block.style.cssText='background:#fafafa;border:1px solid #eee;border-radius:8px;padding:8px 10px;margin-bottom:8px';
    block.id=`sp-ch-block-${chIdx}`;

    const title=document.createElement('div');
    title.style.cssText='font-size:11px;font-weight:700;color:#c0392b;margin-bottom:6px';
    title.textContent=`Ch ${chIdx+1}: ${ch||'(unnamed)'}`;
    block.appendChild(title);

    // Render each mapping row for this channel
    function renderMappings(){
      // Clear existing mapping rows (not title)
      while(block.children.length>1)block.removeChild(block.lastChild);
      const mappings=spChMappings[chIdx];
      mappings.forEach((mapping,mIdx)=>{
        const row=document.createElement('div');
        row.style.cssText='display:flex;gap:5px;align-items:center;margin-bottom:4px;flex-wrap:wrap';

        // Child selector
        const childOpts=buildChildOpts(nChildren);
        const csel=document.createElement('select');
        csel.style.cssText='flex:1;min-width:90px;padding:4px 6px;border:1px solid #e2e5ea;border-radius:5px;font-size:10px;background:#fff';
        csel.innerHTML='<option value="">— child —</option>'+childOpts;
        if(mapping.connId){const opt=[...csel.options].find(o=>o.value===mapping.connId);if(opt)opt.selected=true;}
        csel.onchange=()=>{
          spChMappings[chIdx][mIdx].connId=csel.value;
          // Refresh chName selector
          refreshChNameSel(nsel,csel.value);
          renderSpSVG();renderSpChSummary();
        };

        // Channel name selector on child
        const nsel=document.createElement('select');
        nsel.style.cssText='flex:1;min-width:80px;padding:4px 6px;border:1px solid #e2e5ea;border-radius:5px;font-size:10px;background:#fff';
        nsel.innerHTML='<option value="">— pin —</option>';
        if(mapping.connId)refreshChNameSel(nsel,mapping.connId,mapping.chName);
        nsel.onchange=()=>{spChMappings[chIdx][mIdx].chName=nsel.value;renderSpChSummary();};

        // Remove button (only if >1 mapping)
        const rmBtn=document.createElement('button');
        rmBtn.textContent='✕';rmBtn.title='Remove';
        rmBtn.style.cssText='padding:2px 6px;border:1px solid #e2e5ea;border-radius:4px;background:#fff;cursor:pointer;font-size:10px;color:#aaa;flex-shrink:0';
        rmBtn.onclick=()=>{
          if(spChMappings[chIdx].length>1){spChMappings[chIdx].splice(mIdx,1);renderMappings();}
        };

        row.appendChild(csel);row.appendChild(nsel);row.appendChild(rmBtn);
        block.appendChild(row);
      });

      // Add child button
      const addBtn=document.createElement('button');
      addBtn.innerHTML='+ Add child';
      addBtn.style.cssText='font-size:10px;color:#c0392b;border:1px dashed #f5c6c3;background:#fceae8;border-radius:5px;padding:3px 8px;cursor:pointer;margin-top:2px';
      addBtn.onclick=()=>{spChMappings[chIdx].push({connId:'',chName:''});renderMappings();};
      block.appendChild(addBtn);
    }

    renderMappings();
    area.appendChild(block);
  });
  renderSpSVG();renderSpChSummary();
}

function buildChildOpts(nChildren){
  const sc=scope();
  let opts='';
  for(let i=0;i<nChildren;i++){
    const sysSel=document.getElementById(`sp-child-sys-${i}`);
    const connSel=document.getElementById(`sp-child-conn-${i}`);
    if(sysSel&&connSel&&connSel.value){
      const sys=sc.systems.find(s=>s.id===sysSel.value);
      opts+=`<option value="${connSel.value}">${sys?sys.name:'?'} #${connSel.value.slice(-4)}</option>`;
    }
  }
  return opts;
}

function refreshChNameSel(sel,connId,selectedName){
  const sc=scope();
  const conn=sc.connectors.find(c=>c.id===connId);
  sel.innerHTML='<option value="">— pin —</option>';
  if(conn&&conn.channels&&conn.channels.filter(Boolean).length){
    conn.channels.slice(0,conn.pins).forEach((c,idx)=>{
      const opt=document.createElement('option');
      opt.value=c;opt.textContent=`${idx+1}: ${c}`;
      if(c===selectedName)opt.selected=true;
      sel.appendChild(opt);
    });
  }
}

function renderSpChSummary(){
  const box=document.getElementById('sp-channel-summary');
  if(!box)return;
  const sc=scope();
  const fromId=document.getElementById('sp-from')?.value;
  const fromConn=sc.connectors.find(c=>c.id===fromId);
  if(!fromConn||!spChMappings.length){box.style.display='none';return;}
  const srcChannels=spConnTemp?spConnTemp.channels:fromConn.channels;
  const lines=spChMappings.map((mappings,i)=>{
    const ch=srcChannels[i]||`Ch${i+1}`;
    const targets=mappings.filter(m=>m.connId).map(m=>{
      const conn=sc.connectors.find(c=>c.id===m.connId);
      const sys=conn?sc.systems.find(s=>s.id===conn.systemId):null;
      return `${sys?sys.name:'?'}${m.chName?' → '+m.chName:''}`;
    });
    return `<div style="padding:3px 0;border-bottom:1px solid #f0f0f0"><b style="color:#c0392b">${ch}</b> → ${targets.length?targets.join(', '):'<span style="color:#bbb">unassigned</span>'}</div>`;
  }).join('');
  box.innerHTML='<div style="font-weight:600;margin-bottom:6px;font-size:11px">Channel summary</div>'+lines;
  box.style.display='block';
}

function onSpChChild(i){renderSpChannels();}

function refreshSpChName(i){
  // Legacy compat — now handled inside renderSpChannels
}

function renderSpSVG(){
  const sc=scope();
  const ns='http://www.w3.org/2000/svg';
  const svg=document.getElementById('sp-svg');
  if(!svg)return;
  svg.innerHTML='';
  const W=420,H=280,cy=H/2;
  const isEdit=spliceState&&spliceState.isConnEdit;
  const fromId=document.getElementById('sp-from')?.value;
  const fromConn=fromId?sc.connectors.find(c=>c.id===fromId):null;
  const nChildren=+document.getElementById('sp-nchildren')?.value||1;
  function el(tag,attrs,txt){
    const e=document.createElementNS(ns,tag);
    for(const k in attrs)e.setAttribute(k,attrs[k]);
    if(txt!==undefined)e.textContent=txt;
    return e;
  }
  const childSpacing=Math.min(50,(H-40)/Math.max(nChildren,1));
  const startY=cy-(nChildren-1)*childSpacing/2;

  if(isEdit){
    // Convert mode: show the connector being converted as the source (large dot, left)
    // No intermediate S dot — wires fan directly from it
    const fromSys=fromConn?sc.systems.find(s=>s.id===fromConn.systemId):null;
    const srcLabel=fromConn?`#${fromConn.num} ${fromSys?.name||''}`:'Connector';
    svg.appendChild(el('circle',{cx:90,cy,r:22,fill:'#c0392b',stroke:'#fff','stroke-width':2.5}));
    svg.appendChild(el('text',{x:90,y:cy,'text-anchor':'middle','dominant-baseline':'middle','font-size':10,'font-weight':'700',fill:'#fff'},`#${fromConn?.num||'?'}`));
    svg.appendChild(el('text',{x:90,y:cy+32,'text-anchor':'middle','font-size':9,fill:'#666'},srcLabel));
    // Fan lines directly from source dot to children
    for(let i=0;i<nChildren;i++){
      const ty=startY+i*childSpacing;
      const csel=document.getElementById(`sp-child-sys-${i}`);
      const sysName=csel?csel.options[csel.selectedIndex]?.text:`Child ${i+1}`;
      const path=`M 112 ${cy} C 200 ${cy} 230 ${ty} 300 ${ty}`;
      svg.appendChild(el('path',{d:path,stroke:'#c0392b','stroke-width':1.5,fill:'none'}));
      svg.appendChild(el('circle',{cx:300,cy:ty,r:10,fill:'#c0392b',stroke:'#fff','stroke-width':1.5}));
      svg.appendChild(el('text',{x:316,y:ty+1,'dominant-baseline':'middle','font-size':9,fill:'#444'},sysName));
    }
  } else {
    // Wire splice mode: source connector → S dot → fan to children
    const fromSys=fromConn?sc.systems.find(s=>s.id===fromConn.systemId):null;
    const srcLabel=fromConn?`#${fromConn.num} ${fromSys?.name||''}`:'Source';
    svg.appendChild(el('circle',{cx:70,cy,r:16,fill:'#c0392b',stroke:'#fff','stroke-width':2}));
    svg.appendChild(el('text',{x:70,y:cy+26,'text-anchor':'middle','font-size':9,fill:'#666'},srcLabel));
    // Line from source to S dot
    svg.appendChild(el('line',{x1:86,y1:cy,x2:178,y2:cy,stroke:'#c0392b','stroke-width':2}));
    // S splice dot
    svg.appendChild(el('circle',{cx:192,cy,r:14,fill:'#c0392b',stroke:'#fff','stroke-width':2}));
    svg.appendChild(el('text',{x:192,y:cy+1,'text-anchor':'middle','dominant-baseline':'middle','font-size':9,'font-weight':'700',fill:'#fff'},'S'));
    // Fan lines from S dot to children
    for(let i=0;i<nChildren;i++){
      const ty=startY+i*childSpacing;
      const csel=document.getElementById(`sp-child-sys-${i}`);
      const sysName=csel?csel.options[csel.selectedIndex]?.text:`Child ${i+1}`;
      const path=`M 206 ${cy} C 250 ${cy} 270 ${ty} 310 ${ty}`;
      svg.appendChild(el('path',{d:path,stroke:'#c0392b','stroke-width':1.5,fill:'none'}));
      svg.appendChild(el('circle',{cx:310,cy:ty,r:10,fill:'#c0392b',stroke:'#fff','stroke-width':1.5}));
      svg.appendChild(el('text',{x:326,y:ty+1,'dominant-baseline':'middle','font-size':9,fill:'#444'},sysName));
    }
  }
}

// Child connectors chosen on the splice page (each one once)
function pickedChildren(n){
  const ids=Array.from({length:n},(_,i)=>document.getElementById(`sp-child-conn-${i}`)?.value);
  return [...new Set(ids.filter(Boolean))];
}
// Make the branch wires of a splice match its children. A wire to a child that
// is still there is kept as it is, so it stays where it was dragged and keeps
// its length and current. `isOld` picks the wires that may be reused or removed.
function setBranchWires(sc,spliceId,childIds,isOld){
  const old=new Map(),drop=new Set();
  sc.wires.filter(isOld).forEach(w=>{
    const child=w.fromConn===spliceId?w.toConn:w.fromConn;
    if(childIds.includes(child)&&!old.has(child))old.set(child,w);else drop.add(w);
  });
  markDeleted([...drop].map(w=>w.id));
  removeWhere(sc.wires,w=>drop.has(w));
  childIds.forEach((id,i)=>{
    const w=old.get(id);
    if(w){
      // Turned round: its two Schematic View ends swap places as well
      if(w.fromConn!==spliceId&&w.sch?.ends)w.sch={...w.sch,ends:[w.sch.ends[1],w.sch.ends[0]]};
      w.fromConn=spliceId;w.toConn=id;w.isBranch=true;
    }
    else sc.wires.push({id:'w'+(Date.now()+i+1),fromConn:spliceId,toConn:id,length:null,isBranch:true});
  });
}

function commitSplice(){
  if(!ST.isLoggedIn){reqAuth(commitSplice);return;}
  const sc=scope();
  if(!sc||!spliceState){notify('No splice state','err');return;}
  const fromId=document.getElementById('sp-from')?.value;
  const fromConn=sc.connectors.find(c=>c.id===fromId);
  if(!fromConn){notify('Select a source connector','err');return;}
  const nChildren=+document.getElementById('sp-nchildren')?.value||1;
  const channelMap=spChMappings.map(arr=>arr.map(m=>({...m})));

  if(spliceState.isConnEdit){
    if(spliceState.editingExistingSplice){
      // ── EDIT EXISTING SPLICE: update channelMap + refresh branch wires ──
      const spliceConn=sc.connectors.find(c=>c.id===spliceState.spliceConnId);
      if(!spliceConn){notify('Splice not found','err');return;}
      spliceConn.channelMap=channelMap;
      // Recompute usedChannelIndices
      const usedSet=new Set();
      channelMap.forEach((mappings,chIdx)=>{
        if(Array.isArray(mappings)?mappings.some(m=>m&&m.connId):false)usedSet.add(chIdx);
      });
      spliceConn.usedChannelIndices=[...usedSet];
      // Update stem wire usedChannelIndices
      const stemWire=sc.wires.find(w=>w.toConn===spliceState.spliceConnId||w.spliceConnId===spliceState.spliceConnId);
      if(stemWire)stemWire.usedChannelIndices=[...usedSet];
      setBranchWires(sc,spliceState.spliceConnId,pickedChildren(nChildren),w=>w.fromConn===spliceState.spliceConnId&&w.isBranch);
      spChMappings=[];
      save();notify('Splice updated','ok');
      goPage('pg-canvas');
      return;
    }
    // ── CONVERT mode: the existing connector BECOMES the splice ──
    fromConn.isSplice=true;
    fromConn.channelMap=channelMap;
    fromConn.stemFromId=fromId;
    // Its point-to-point wire becomes a branch wire, or goes if no longer used
    setBranchWires(sc,fromId,pickedChildren(nChildren),w=>w.fromConn===fromId||w.toConn===fromId);
    spChMappings=[];
    save();notify('Connector converted to splice','ok');
    goPage('pg-canvas');
    return;
  }

  // ── WIRE SPLICE mode: create a new free-floating splice connector ──
  const wire=sc.wires.find(w=>w.id===spliceState.wireId);
  if(!wire){notify('Wire not found','err');return;}

  // Compute position at t along the wire
  const cA=sc.connectors.find(c=>c.id===wire.fromConn);
  const cB=sc.connectors.find(c=>c.id===wire.toConn);
  let spliceX=200,spliceY=200;
  if(cA&&cB){
    const eA=connEdgePos(cA),eB=connEdgePos(cB);
    const {c1,c2}=bezierCPs(eA.x,eA.y,eA.edge,eB.x,eB.y,eB.edge,wire,1);
    const t=spliceState.t||0.5;
    spliceX=bpt(eA.x,c1.x,c2.x,eB.x,t);
    spliceY=bpt(eA.y,c1.y,c2.y,eB.y,t);
  }

  // Compute which SPLICE PIN indices are actually routed to a child
  // (informational — stored on the splice connector itself)
  const usedChIndices=new Set();
  channelMap.forEach((mappings,chIdx)=>{
    const hasMapped=Array.isArray(mappings)?mappings.some(m=>m&&m.connId):false;
    if(hasMapped)usedChIndices.add(chIdx);
  });

  const spliceId='c'+Date.now();
  const num=sc.connectors.length+1;
  const useCustomType=!!spConnTemp;

  // Which STEM channel indices are actually tapped by this splice — needed
  // for the stem wire's usedChannelIndices, which must reference stem-side
  // indices (that's what the stem wire's rendering filters against). A
  // same-type splice mirrors the stem 1:1, so splice-pin index === stem
  // index; a custom-type splice needs the explicit per-pin stemMap instead.
  const stemUsedIndices=useCustomType
    ? new Set((spConnTemp.stemMap||[]).filter(v=>v!==null&&v!==undefined))
    : usedChIndices;

  const splice={id:spliceId,isSplice:true,x:spliceX,y:spliceY,
    type: useCustomType?spConnTemp.type:fromConn.type,
    customName: useCustomType?(document.getElementById('spt-cname')?.value||spConnTemp.type):(fromConn.customName||fromConn.type),
    gender: useCustomType?spConnTemp.gender:fromConn.gender,
    pins: useCustomType?spConnTemp.pins:fromConn.pins,
    channels: useCustomType?Array.from({length:spConnTemp.pins},(_,i)=>spConnTemp.channels[i]||''):[...fromConn.channels],
    colors: useCustomType?Array.from({length:spConnTemp.pins},(_,i)=>spConnTemp.colors[i]||'red'):[...fromConn.colors],
    num,channelMap,stemFromId:fromId,
    usedChannelIndices:[...usedChIndices]};  // which SPLICE pins flow out to a child
  if(!useCustomType)setBundle(splice,bundleOf(fromConn));
  if(useCustomType){
    // splice pin index -> stem channel index (or null if that pin is unused)
    splice.stemChannelMap=Array.from({length:spConnTemp.pins},(_,i)=>spConnTemp.stemMap?.[i]??null);
    if(['Molex','JST','Custom'].includes(spConnTemp.type)){
      splice.cols=spConnTemp.cols;splice.rows=spConnTemp.rows;
    }
  }
  sc.connectors.push(splice);

  // Remove original wire, replace with fromConn→splice
  // Stem wire carries only the stem channels actually tapped by this splice
  removeWhere(sc.wires,w=>w.id===wire.id);
  markDeleted([wire.id]);
  sc.wires.push({id:'w'+Date.now(),fromConn:wire.fromConn,toConn:spliceId,length:null,
    spliceConnId:spliceId,
    usedChannelIndices:[...stemUsedIndices]});  // draw loop uses this to filter channels (stem-side indices)

  // Branch wires from splice to each child
  const added=new Set();
  for(let i=0;i<nChildren;i++){
    const cconn=document.getElementById(`sp-child-conn-${i}`);
    if(cconn?.value&&!added.has(cconn.value)){
      added.add(cconn.value);
      sc.wires.push({id:'w'+(Date.now()+i+2),fromConn:spliceId,toConn:cconn.value,length:null,isBranch:true});
    }
  }

  spChMappings=[];spChildren=[];spConnTemp=null;
  goPage('pg-canvas');
}

function saveWireCur(){
  if(!ST.isLoggedIn){reqAuth(saveWireCur);return;}
  const v=parseFloat(document.getElementById('wc-val').value);
  if(!v||v<=0){notify('Enter a valid current','err');return;}
  const sc=scope();
  const wire=sc?.wires.find(w=>w.id===editWireId);
  if(wire){setWireCurrent(wire,v,sc);save();redraw();notify('Wire current saved','ok');}
  closeM('m-wirecur');
}
function saveWireLen(){
  if(!ST.isLoggedIn){reqAuth(saveWireLen);return;}
  const v=parseFloat(document.getElementById('wl-val').value);
  if(!v||v<=0){notify('Enter a valid length','err');return;}
  const sc=scope();
  const wire=sc?.wires.find(w=>w.id===editWireId);
  if(wire){wire.length=v;save();redraw();notify('Wire length saved','ok');}
  closeM('m-wirelen');
}
