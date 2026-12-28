// ═══════════════════════════════════════════════════════
// CONNECTOR INVENTORY
// Two lists of the distinct connector types used in the project:
//  • on boards  – connectors on systems with "board" in the name
//  • on systems – every other connector (other systems, free splices)
// Type + gender come from the connectors themselves (gender as set on the
// connector). Part number / quantity / inventory are typed by the user and
// stored on the project, keyed by the type label.
// ═══════════════════════════════════════════════════════
function openConnInv(){goPage('pg-connlist');}

function connInvLabel(c){return harnessTypeLabel(c)+' '+(c.gender||'male');}

function buildConnInv(){
  const out={board:new Map(),other:new Map()};
  // label -> {where: names of the systems it is on, count: how many such connectors}
  const add=(map,label,where)=>{
    if(!map.has(label))map.set(label,{where:new Set(),count:0});
    const e=map.get(label);e.where.add(where);e.count++;
  };
  harnessScopes().forEach(sc=>{
    // A bundle counts as the individual connectors it contains
    (sc.connectors||[]).forEach(cn=>connParts(cn).forEach(part=>{
      const c=bundleOf(cn)?{...part,isSplice:cn.isSplice,systemId:cn.systemId}:part;
      if(c.isSplice&&!c.systemId){add(out.other,connInvLabel(c),'Splice');return;}
      const sys=(sc.systems||[]).find(s=>s.id===c.systemId);
      if(!sys)return;
      add(/board/i.test(sys.name||'')?out.board:out.other,connInvLabel(c),sys.name);
    }));
  });
  return out;
}

function connInvStore(){
  const p=ST.projects.find(x=>x.id===activeProjId);
  if(!p)return null;
  if(!p.connInv)p.connInv={};
  return p.connInv;
}
function connInvSet(section,label,field,val){
  const st=connInvStore();if(!st)return;
  const key=section+'|'+label;
  st[key]={...(st[key]||{}),[field]:val};
  save();
}

function renderConnInv(){
  const host=document.getElementById('connlist-body');if(!host)return;
  const data=buildConnInv(),st=connInvStore()||{};
  const sections=[
    {key:'board',title:'Connectors on boards',on:'On'},
    {key:'other',title:'Connectors on systems',on:'For'}
  ];
  let html='<div class="hx-wrap"><div class="hx-title">Connectors</div>';
  sections.forEach(sec=>{
    const rows=[...data[sec.key]].sort((a,b)=>a[0].localeCompare(b[0]));
    html+=`<section class="hx-card"><h3>${sec.title}<span class="hx-count">${rows.length}</span></h3>
      <div class="hx-row cn-row hx-head"><div>Connector type</div><div>Quantity</div><div>Part number</div><div>Inventory</div><div>${sec.on}</div></div>`;
    if(!rows.length)html+='<div class="hx-empty">No connectors</div>';
    rows.forEach(([label,info])=>{
      const where=info.where;
      const v=st[sec.key+'|'+label]||{};
      const gm=label.match(/^(.*) (male|female)$/);
      const L=gm?`${harnessEsc(gm[1])} <span class="hx-g hx-${gm[2]}">${gm[2]}</span>`:harnessEsc(label);
      const inp=(f,val,num)=>`<div><input ${num?'type="number" min="0" step="1" ':''}value="${harnessEsc(val??'')}" oninput="connInvSet('${sec.key}',this.dataset.l,'${f}',this.value)" data-l="${harnessEsc(label)}"></div>`;
      const names=[...where].join(', ');
      html+=`<div class="hx-row cn-row"><div class="hx-txt"><b>${L}</b></div>
        <div class="cn-qty">${info.count}</div>${inp('partNumber',v.partNumber)}${inp('inventory',v.inventory)}
        <div class="hx-txt cn-on" title="${harnessEsc(names)}">${harnessEsc(names)}</div></div>`;
    });
    html+='</section>';
  });
  host.innerHTML=html+'</div>';
}
