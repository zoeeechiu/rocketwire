// ═══════════════════════════════════════════════════════
// BUNDLE — several connectors treated as one
// A connector of type 'Bundle' is ONE connector everywhere (one dot, one wire,
// one channel list). conn.bundle lists what it is made of:
//   [{type, gender, cols?, rows?, name?}, ...]
// Pins run straight through: all of connector 1, then connector 2, and so on.
// ═══════════════════════════════════════════════════════
const BUNDLE_MAX=8;
const GRID_TYPES=new Set(['Molex','JST','Custom']); // sized by columns × rows
const BUNDLE_TYPES=[['Amphenol 9-35','Amphenol 9-35 (6-pin)'],['Amphenol 13-pin','Amphenol 11-35 (13-pin)'],
  ['Amphenol 9-98','Amphenol 9-98 (3-pin)'],['DSUB-9','D-SUB 9'],['DSUB-15','D-SUB 15'],['DSUB-25','D-SUB 25'],
  ['DSUB-37','D-SUB 37'],['Molex','Molex'],['XT60','XT60'],['XT30','XT30'],['JST','JST'],['Custom','Custom…']];

function bundleOf(c){return c&&c.type==='Bundle'&&Array.isArray(c.bundle)&&c.bundle.length?c.bundle:null;}
function partPins(p){return AUTO_PINS[p.type]||(p.cols||5)*(p.rows||1);}
function clonePart(p){
  const o={type:p.type,gender:p.gender==='female'?'female':'male'};
  if(GRID_TYPES.has(p.type)){o.cols=p.cols||5;o.rows=p.rows||1;}
  if(p.type==='Custom'&&p.name)o.name=p.name;
  return o;
}
// Same connectors for the other end of a cable. Genders already chosen there
// are kept; anything new defaults to the opposite gender.
function mateBundle(list,had){
  return list.map((p,i)=>({...clonePart(p),gender:had?.[i]?.gender||(p.gender==='female'?'male':'female')}));
}
// Put the bundle of `src` (or none) on connector `dst`
function setBundle(dst,list){if(list)dst.bundle=list.map(clonePart);else delete dst.bundle;}

// A connector as the list of physical connectors it is made of, each shaped
// like a normal connector. Ordinary connectors return just themselves.
function connParts(c){
  const b=bundleOf(c);
  return b?b.map(p=>({...p,pins:partPins(p),customName:p.name||''})):[c];
}
function bundleLabel(list){ // "2× XT60 + DSUB-9"
  const n=new Map();
  list.forEach(p=>{const l=p.name||shortTypeLabel(p.type);n.set(l,(n.get(l)||0)+1);});
  return [...n].map(([l,k])=>(k>1?k+'× ':'')+l).join(' + ');
}
// Do two connectors physically match (same type, or same connectors in order)?
function sameConnType(a,b){
  const key=c=>{const p=bundleOf(c);return p?p.map(x=>x.type+':'+partPins(x)).join('|'):c.type;};
  return key(a)===key(b);
}

// ── EDITING (on a draft connector) ──
// d._parts holds every connector ever listed in this editing session with its
// own names and colors, so names stay with THEIR connector when another one
// in the bundle changes size, and return if a removed connector is re-added.
function bundleBegin(d,prevType,prevGender){
  if(!d._parts){
    let list=bundleOf(d);
    if(!list){
      // Start from what the connector already was
      const t=BUNDLE_TYPES.some(x=>x[0]===prevType)?prevType:'XT60';
      const one={type:t,gender:prevGender||'male',cols:d.cols,rows:d.rows,name:d.customName};
      list=[one,one];
    }
    d._parts=list.map(p=>({...clonePart(p),ch:[],col:[]}));
    d._n=d._parts.length;
  }
  bundleCapture(d);bundleLayout(d);
}
// Flat channel list → each connector's own names
function bundleCapture(d){
  let off=0;
  d._parts.slice(0,d._n).forEach(p=>{
    const k=partPins(p);
    for(let j=0;j<k;j++){
      if(d.channels[off+j]!==undefined)p.ch[j]=d.channels[off+j];
      if(d.colors[off+j]!==undefined)p.col[j]=d.colors[off+j];
    }
    off+=k;
  });
}
// Each connector's own names → flat channel list, pins numbered straight through
function bundleLayout(d){
  const parts=d._parts.slice(0,d._n);
  d.type='Bundle';d.customName='';
  d.bundle=parts.map(clonePart);
  d.gender=parts[0].gender;
  d.channels=[];d.colors=[];
  parts.forEach(p=>{
    for(let j=0;j<partPins(p);j++){d.channels.push(p.ch[j]||'');d.colors.push(p.col[j]||'red');}
  });
  d.pins=d.channels.length;
}
function bundleEdit(d,fn){bundleCapture(d);fn();bundleLayout(d);}

// The "how many / which type / which gender" form. onChange runs after each edit.
function renderBundleEditor(host,d,onChange){
  host.innerHTML='';
  const clamp=(v,max)=>Math.max(1,Math.min(max,parseInt(v,10)||1));
  const go=fn=>{bundleEdit(d,fn);renderBundleEditor(host,d,onChange);onChange();};
  const mk=(tag,cls,html)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(html!==undefined)e.innerHTML=html;return e;};
  host.appendChild(mk('span','sl','Number of connectors'));
  const cnt=mk('input','inp');cnt.type='number';cnt.min=1;cnt.max=BUNDLE_MAX;cnt.value=d._n;
  cnt.onchange=()=>go(()=>{
    const n=clamp(cnt.value,BUNDLE_MAX);
    while(d._parts.length<n)d._parts.push({...clonePart(d._parts[d._parts.length-1]),ch:[],col:[]});
    d._n=n;
  });
  host.appendChild(cnt);
  let off=0;
  d._parts.slice(0,d._n).forEach((p,i)=>{
    const k=partPins(p),card=mk('div','bdl-card');
    card.appendChild(mk('div','bdl-hd',`<b>Connector ${i+1}</b><span>${pinRange(off,k)}</span>`));
    off+=k;
    const ty=mk('select','sel',BUNDLE_TYPES.map(([v,l])=>`<option value="${v}">${l}</option>`).join(''));
    ty.value=p.type;
    ty.onchange=()=>go(()=>{p.type=ty.value;});
    card.appendChild(ty);
    if(p.type==='Custom'){
      const nm=mk('input','inp');nm.placeholder='Custom type name';nm.autocomplete='off';nm.value=p.name||'';
      nm.onchange=()=>go(()=>{p.name=nm.value.trim();});
      card.appendChild(nm);
    }
    if(GRID_TYPES.has(p.type)){
      const g=mk('div','bdl-grid');
      [['cols','Columns',5],['rows','Rows',1]].forEach(([f,l,def])=>{
        const w=mk('label','',l),inp=mk('input','inp');
        inp.type='number';inp.min=1;inp.max=32;inp.value=p[f]||def;
        inp.onchange=()=>go(()=>{p[f]=clamp(inp.value,32);});
        w.appendChild(inp);g.appendChild(w);
      });
      card.appendChild(g);
    }
    const ge=mk('select','sel','<option value="male">Male</option><option value="female">Female</option>');
    ge.value=p.gender;
    ge.onchange=()=>go(()=>{p.gender=ge.value;});
    card.appendChild(ge);
    host.appendChild(card);
  });
}
function pinRange(off,k){return k===1?`Pin ${off+1}`:`Pins ${off+1}–${off+k}`;}
