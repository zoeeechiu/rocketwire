// PAGE 4: ADD SYSTEM
// ═══════════════════════════════════════════════════════
function initAdd(){
  addMode=null;newConnTemp=null;
  document.getElementById('ns-name').value='';
  document.getElementById('ob-ex').classList.remove('on');
  document.getElementById('ob-new').classList.remove('on');
  document.getElementById('add-form').innerHTML='';
  updPrev();
}
function updPrev(){
  const name=document.getElementById('ns-name').value||'New system';
  document.getElementById('prev-name').textContent=name;
  document.getElementById('prev-dots').innerHTML=newConnTemp?'<div class="cdot"></div>':'';
}
function setAddMode(mode){
  addMode=mode;
  document.getElementById('ob-ex').classList.toggle('on',mode==='existing');
  document.getElementById('ob-new').classList.toggle('on',mode==='new');
  renderAddForm();
}
function renderAddForm(){
  const form=document.getElementById('add-form');form.innerHTML='';
  const sc=scope();if(!sc)return;

  if(addMode==='existing'){
    // A connector is available if it has fewer than 2 wire connections
    // (each connector can connect to at most one other connector)
    const wireCount={};
    sc.wires.forEach(w=>{
      wireCount[w.fromConn]=(wireCount[w.fromConn]||0)+1;
      wireCount[w.toConn]=(wireCount[w.toConn]||0)+1;
    });
    const avail=sc.connectors.filter(c=>(wireCount[c.id]||0)<1);
    if(!avail.length){
      form.innerHTML='<div class="no-conn">No available connectors — all are already connected. Add a new connector or splice an existing wire.</div>';return;
    }
    // Group: system connectors and splice connectors
    const sysList=[...new Set(avail.filter(c=>!c.isSplice).map(c=>c.systemId))];
    const sysOpts=sysList.map(sid=>{const s=sc.systems.find(x=>x.id===sid);return s?`<option value="sys:${sid}">${s.name}</option>`:''}).join('');
    const spliceOpts=avail.filter(c=>c.isSplice).map(c=>`<option value="splice:${c.id}">Splice #${c.num} ${connTypeLabel(c)}</option>`).join('');
    const groupOpts=(sysOpts?`<optgroup label="System connectors">${sysOpts}</optgroup>`:'')+
                    (spliceOpts?`<optgroup label="Splice connectors">${spliceOpts}</optgroup>`:'');
    form.innerHTML=`
      <span class="sl">Select source</span>
      <select class="sel" id="ex-src" onchange="refreshExConn()">${groupOpts}</select>
      <span class="sl">Select connector</span>
      <select class="sel" id="ex-conn"></select>
    `;
    refreshExConn();
  }
  if(addMode==='new'){
    newConnTemp={type:'Amphenol 9-35',pins:6,channels:Array(6).fill(''),colors:Array(6).fill('red')};
    form.innerHTML=`
      <span class="sl">Connector type</span>
      <select class="sel" id="nc-type" onchange="onNcType(this.value)">
        <option value="Amphenol 9-35">Amphenol 9-35 (6-pin)</option>
        <option value="Amphenol 13-pin">Amphenol 11-35 (13-pin)</option>
        <option value="Amphenol 9-98">Amphenol 9-98 (3-pin)</option>
        <option value="DSUB-9">D-SUB 9</option>
        <option value="DSUB-15">D-SUB 15</option>
        <option value="DSUB-25">D-SUB 25</option>
        <option value="DSUB-37">D-SUB 37</option>
        <option value="Molex">Molex</option>
        <option value="XT60">XT60</option><option value="XT60 x2">XT60 x2</option>
        <option value="XT30">XT30</option>
        <option value="JST">JST</option>
        <option value="Custom">Custom…</option>
        <option value="Bundle">Bundle…</option>
      </select>
      <div id="nc-cname-wrap" style="display:none;margin-top:6px"><input class="inp" id="nc-cname" autocomplete="off" readonly onfocus="this.removeAttribute('readonly')" placeholder="Custom type name"></div>
      <div id="nc-gender-row"><span class="sl">Gender</span><select class="sel" id="nc-gender"><option>Male</option><option>Female</option></select></div>
      <div id="nc-bundle" style="display:none"></div>
      <div id="nc-pins-row"><span class="sl">Pin count</span><input class="inp" id="nc-pins" type="number" value="6" min="1" max="64" onchange="onNcPins(+this.value)"></div>
      <div id="nc-grid-row" style="display:none">
        <span class="sl">Columns</span>
        <input class="inp" id="nc-cols" type="number" min="1" max="32" value="5" onchange="onNcGrid()">
        <span class="sl">Rows</span>
        <input class="inp" id="nc-rows" type="number" min="1" max="32" value="1" onchange="onNcGrid()">
        <div style="font-size:10px;color:#aaa;margin-top:4px">Pin count = rows × columns</div>
      </div>
      <span class="sl">Channel names</span>
      <div id="nc-ch"></div>
    `;
    onNcType(newConnTemp.type);
  }
}
function refreshExConn(){
  const sc=scope();
  const wireCount={};
  sc.wires.forEach(w=>{wireCount[w.fromConn]=(wireCount[w.fromConn]||0)+1;wireCount[w.toConn]=(wireCount[w.toConn]||0)+1;});
  const src=document.getElementById('ex-src')?.value||'';
  let avail=[];
  if(src.startsWith('sys:')){
    const sid=src.slice(4);avail=sc.connectors.filter(c=>!c.isSplice&&c.systemId===sid&&(wireCount[c.id]||0)<1);
  } else if(src.startsWith('splice:')){
    const cid=src.slice(7);avail=sc.connectors.filter(c=>c.id===cid&&(wireCount[c.id]||0)<1);
  }
  const sel=document.getElementById('ex-conn');
  if(sel)sel.innerHTML=avail.map(c=>`<option value="${c.id}">#${c.num} ${connTypeLabel(c)}</option>`).join('');
}
function onNcType(val){
  if(!newConnTemp)return;
  const wasBundle=newConnTemp.type==='Bundle';
  if(wasBundle&&val!=='Bundle')bundleCapture(newConnTemp);
  const prevType=newConnTemp.type;newConnTemp.type=val;
  const bh=document.getElementById('nc-bundle');
  bh.style.display=val==='Bundle'?'block':'none';
  document.getElementById('nc-gender-row').style.display=val==='Bundle'?'none':'block';
  if(val==='Bundle'){
    bundleBegin(newConnTemp,prevType,(document.getElementById('nc-gender').value||'Male').toLowerCase());
    renderBundleEditor(bh,newConnTemp,renderNcCh);
    document.getElementById('nc-pins').value=newConnTemp.pins;
  }
  if(AUTO_PINS[val]!==undefined){newConnTemp.pins=AUTO_PINS[val];const e=document.getElementById('nc-pins');if(e)e.value=newConnTemp.pins;}
  document.getElementById('nc-cname-wrap').style.display=val==='Custom'?'block':'none';
  // Molex/JST/Custom use a rows×cols grid instead of a flat pin count
  const isGrid2=['Molex','JST','Custom'].includes(val);
  const pr=document.getElementById('nc-pins-row');if(pr)pr.style.display=FIXED_PINS.has(val)?'none':(isGrid2?'none':'block');
  const gr=document.getElementById('nc-grid-row');if(gr)gr.style.display=isGrid2?'block':'none';
  if(isGrid2){
    newConnTemp.cols=newConnTemp.cols||5;
    newConnTemp.rows=newConnTemp.rows||1;
    newConnTemp.pins=newConnTemp.cols*newConnTemp.rows;
    const ci=document.getElementById('nc-cols');const ri=document.getElementById('nc-rows');
    if(ci)ci.value=newConnTemp.cols;if(ri)ri.value=newConnTemp.rows;
    const pe=document.getElementById('nc-pins');if(pe)pe.value=newConnTemp.pins;
  }
  while(newConnTemp.channels.length<newConnTemp.pins)newConnTemp.channels.push('');
  while(newConnTemp.colors.length<newConnTemp.pins)newConnTemp.colors.push('red');
  renderNcCh();updPrev();
}
function onNcPins(v){if(!newConnTemp)return;newConnTemp.pins=Math.max(1,Math.min(64,v));renderNcCh();}
function onNcGrid(){
  if(!newConnTemp)return;
  const cols=Math.max(1,Math.min(32,+document.getElementById('nc-cols').value||5));
  const rows=Math.max(1,Math.min(32,+document.getElementById('nc-rows').value||1));
  newConnTemp.cols=cols;newConnTemp.rows=rows;newConnTemp.pins=cols*rows;
  const pe=document.getElementById('nc-pins');if(pe)pe.value=newConnTemp.pins;
  while(newConnTemp.channels.length<newConnTemp.pins)newConnTemp.channels.push('');
  while(newConnTemp.colors.length<newConnTemp.pins)newConnTemp.colors.push('red');
  renderNcCh();updPrev();
}
function renderNcCh(){
  const box=document.getElementById('nc-ch');if(!box||!newConnTemp)return;box.innerHTML='';
  Array.from({length:newConnTemp.pins},(_,i)=>{
    const row=document.createElement('div');row.className='chmini';
    row.innerHTML=`<span class="pb">${i+1}</span><input name="new-ch-name-${i}" autocomplete="off" readonly onfocus="this.removeAttribute('readonly')" placeholder="e.g. GND" value="${newConnTemp.channels[i]||''}"><select>${WC.map(c=>`<option value="${c}"${newConnTemp.colors[i]===c?' selected':''}>${c}</option>`).join('')}</select>`;
    row.querySelector('input').onchange=e=>{newConnTemp.channels[i]=e.target.value;};
    row.querySelector('select').onchange=e=>{newConnTemp.colors[i]=e.target.value;};
    box.appendChild(row);
  });
}
// Free spot for a new w×h box right beside the existing ones. Tries every side
// of every box and picks the one closest to `anchorId`'s box (or to the middle
// of the layout) that overlaps nothing, stays off the wires where possible,
// and enlarges the overall layout least, so the view barely has to zoom out.
// boxes: [{id,x,y,w,h}], links: [[idA,idB]] pairs of wired boxes.
function findFreeSpot(boxes,w,h,anchorId,links){
  if(!boxes.length)return{x:100,y:100};
  const GAP=60;
  const mid=b=>({x:b.x+b.w/2,y:b.y+b.h/2});
  const median=a=>{a=a.slice().sort((p,q)=>p-q);return a[Math.floor((a.length-1)/2)];};
  const anchorBox=boxes.find(b=>b.id===anchorId);
  // Median, not average: one stray far-away system must not pull it off
  const anchor=anchorBox?mid(anchorBox):{x:median(boxes.map(b=>mid(b).x)),y:median(boxes.map(b=>mid(b).y))};
  const extent=list=>{
    const W=Math.max(...list.map(b=>b.x+b.w))-Math.min(...list.map(b=>b.x));
    const H=Math.max(...list.map(b=>b.y+b.h))-Math.min(...list.map(b=>b.y));
    return Math.max(W,H*1.6); // canvas is wider than tall
  };
  const base=extent(boxes);
  const segs=(links||[]).map(([a,b])=>[boxes.find(o=>o.id===a),boxes.find(o=>o.id===b)])
    .filter(([a,b])=>a&&b&&a!==b).map(([a,b])=>[mid(a),mid(b)]);
  const onWire=c=>segs.some(([p,q])=>{
    for(let t=0;t<=1;t+=0.02){
      const x=p.x+(q.x-p.x)*t,y=p.y+(q.y-p.y)*t;
      if(x>c.x-10&&x<c.x+w+10&&y>c.y-10&&y<c.y+h+10)return true;
    }
    return false;
  });
  let best=null;
  boxes.forEach(b=>{
    const cx=b.x+(b.w-w)/2,cy=b.y+(b.h-h)/2;
    [[b.x+b.w+GAP,cy],[b.x-w-GAP,cy],[cx,b.y+b.h+GAP],[cx,b.y-h-GAP]].forEach(([x,y])=>{
      const c={x,y,w,h};
      if(boxes.some(o=>x<o.x+o.w+GAP-1&&x+w+GAP-1>o.x&&y<o.y+o.h+GAP-1&&y+h+GAP-1>o.y))return;
      const m=mid(c);
      const score=Math.hypot(m.x-anchor.x,m.y-anchor.y)+(extent([...boxes,c])-base)+(onWire(c)?200:0);
      if(!best||score<best.score)best={x,y,score};
    });
  });
  return{x:best.x,y:best.y}; // the outermost box always has a free side
}
function commitAdd(){
  if(!ST.isLoggedIn){reqAuth(commitAdd);return;}
  const name=document.getElementById('ns-name').value.trim();
  if(!name){notify('Enter a system name','err');return;}
  const sc=scope();
  const existId=addMode==='existing'?document.getElementById('ex-conn')?.value:null;
  if(addMode==='existing'&&!existId){notify('Select a connector','err');return;}
  // Place it next to the system it connects to, or beside the others
  const w=Math.max(140,name.length*8+20),h=60;
  const sysOf=id=>sc.connectors.find(c=>c.id===id)?.systemId;
  const links=sc.wires.map(wr=>[sysOf(wr.fromConn),sysOf(wr.toConn)]);
  const anchorId=existId?sysOf(existId):null;
  const loose=sc.connectors.filter(c=>c.isSplice&&!c.systemId).map(c=>({id:c.id,x:(c.x||0)-10,y:(c.y||0)-10,w:20,h:20}));
  const {x,y}=findFreeSpot([...sc.systems,...loose],w,h,anchorId,links);
  // Schematic View keeps its own positions: find a spot there too if in use
  let sch=null;
  if(sc.systems.some(s=>s.sch)){
    const p=findFreeSpot(schProxies(schBuildLayout(sc)),w,h,anchorId,links);
    sch={cx:p.x+w/2,cy:p.y+h/2};
  }
  const sysId='s'+Date.now();
  const newSys={id:sysId,name,x,y,w,h,systems:[],connectors:[],wires:[],splices:[]};
  if(sch)newSys.sch=sch;
  sc.systems.push(newSys);
  revealSysId=sysId;

  if(addMode==='new'&&newConnTemp){
    const isBundle=newConnTemp.type==='Bundle';
    const pins=isBundle?newConnTemp.pins:(+document.getElementById('nc-pins')?.value||newConnTemp.pins);
    const type=document.getElementById('nc-type')?.value||newConnTemp.type;
    const cname=document.getElementById('nc-cname')?.value||'';
    const channels=Array.from({length:pins},(_,i)=>{
      const inp=document.querySelector(`#nc-ch .chmini:nth-child(${i+1}) input`);
      return inp?inp.value:(newConnTemp.channels[i]||'');
    });
    const colors=Array.from({length:pins},(_,i)=>{
      const sel=document.querySelector(`#nc-ch .chmini:nth-child(${i+1}) select`);
      return sel?sel.value:(newConnTemp.colors[i]||'red');
    });
    const num=sc.connectors.length+1;
    const gender=isBundle?newConnTemp.gender:(document.getElementById('nc-gender')?.value||'Male').toLowerCase();
    const newConn={id:'c'+Date.now(),systemId:sysId,type,customName:cname,pins,channels,colors,gender,num};
    if(['Molex','JST','Custom'].includes(type)){newConn.cols=newConnTemp.cols||5;newConn.rows=newConnTemp.rows||1;}
    if(isBundle)setBundle(newConn,newConnTemp.bundle);
    sc.connectors.push(newConn);
    notify('System + connector added','ok');
  } else if(addMode==='existing'){
    const ex=sc.connectors.find(c=>c.id===existId);
    const num=sc.connectors.length+1;
    const ncid='c'+Date.now();
    // Default to the opposite gender, but it's only a default — either side
    // can be changed freely (male↔male, female↔female are allowed).
    const gender=ex?.gender?(ex.gender==='male'?'female':'male'):'male';
    const newConn={id:ncid,systemId:sysId,type:ex?.type||'Amphenol 9-35',customName:ex?.customName||'',pins:ex?.pins||6,channels:[...(ex?.channels||[])],colors:[...(ex?.colors||[])],gender,num};
    if(ex?.cols){newConn.cols=ex.cols;}
    if(ex?.rows){newConn.rows=ex.rows;}
    if(bundleOf(ex)){setBundle(newConn,mateBundle(ex.bundle));newConn.gender=newConn.bundle[0].gender;}
    sc.connectors.push(newConn);
    sc.wires.push({id:'w'+Date.now(),fromConn:existId,toConn:ncid,length:null});
    notify('System connected','ok');
  } else {
    notify('System added','ok');
  }
  // Push apart if overlapping
  pushBoxes(newSys);
  save();goPage('pg-canvas');
}

// ═══════════════════════════════════════════════════════
// EXPORT
// ═══════════════════════════════════════════════════════
