// ═══════════════════════════════════════════════════════
// BOARDS INVENTORY
// Every system whose name contains "board" (any case), in the project or any
// subsystem. Each board has revisions (Rev 1, Rev 2, …) stored on the system
// itself as sys.revs; every board starts with Rev 1.
// ═══════════════════════════════════════════════════════
const BOARD_REV_FIELDS=[
  {key:'blank',        label:'Blank boards',          num:true},
  {key:'manufactured', label:'Manufactured',          num:true},
  {key:'boardVerified',label:'Board Level Verified'},
  {key:'sysVerified',  label:'System Level Verified'}
];

function openBoards(){goPage('pg-boards');}

const boardPaths=new Map(); // system -> where it lives (kept out of saved data)
function listBoards(){
  const out=[];
  boardPaths.clear();
  // Walk the project root and every subsystem, remembering where each board
  // lives (a board inside another system is not visible on the top canvas)
  (function walk(scope,path){
    (scope.systems||[]).forEach(s=>{
      if(/board/i.test(s.name||'')){boardPaths.set(s,path.join(' › '));out.push(s);}
      walk(s,path.concat(s.name));
    });
  })(navStack[0],[]);
  return out;
}
function findBoard(id){return listBoards().find(s=>s.id===id);}

function boardSet(sysId,revIdx,key,val){
  const s=findBoard(sysId);
  if(s&&s.revs&&s.revs[revIdx]){s.revs[revIdx][key]=val;save();}
}
function addBoardRev(sysId){
  if(!ST.isLoggedIn){reqAuth(()=>addBoardRev(sysId));return;}
  const s=findBoard(sysId);if(!s)return;
  s.revs=s.revs||[{}];
  s.revs.push({});
  save();renderBoards();
}

function deleteBoardRev(sysId,i){
  if(!ST.isLoggedIn){reqAuth(()=>deleteBoardRev(sysId,i));return;}
  const s=findBoard(sysId);
  if(!s||!s.revs||s.revs.length<2)return; // a board always keeps at least one rev
  if(!confirm(`Delete Rev ${i+1} of ${s.name}? Later revs will be renumbered.`))return;
  s.revs.splice(i,1);
  save();renderBoards();
}

function renderBoards(){
  const host=document.getElementById('boards-body');if(!host)return;
  const boards=listBoards();
  let created=false;
  boards.forEach(s=>{if(!s.revs||!s.revs.length){s.revs=[{}];created=true;}}); // every board starts with Rev 1
  if(created)save();
  let html='<div class="hx-wrap"><div class="hx-title">Boards</div><section class="hx-card"><h3>Boards<span class="hx-count">'+boards.length+'</span></h3>';
  html+='<div class="hx-row bd-row hx-head"><div>Board name</div>'+BOARD_REV_FIELDS.map(f=>`<div>${f.label}</div>`).join('')+'</div>';
  if(!boards.length)html+='<div class="hx-empty">No boards yet — any system with “board” in its name will appear here.</div>';
  boards.forEach(s=>{
    const id=harnessEsc(s.id);
    html+=`<div class="hx-row bd-row bd-name"><div><b>${harnessEsc(s.name)}</b>${boardPaths.get(s)?`<span class="bd-path">inside ${harnessEsc(boardPaths.get(s))}</span>`:''}<button class="bd-add" onclick="addBoardRev('${id}')">+ Rev</button></div><div></div><div></div><div></div><div></div></div>`;
    s.revs.forEach((r,i)=>{
      html+=`<div class="hx-row bd-row"><div class="bd-rev">Rev ${i+1}${s.revs.length>1?`<button class="bd-del" title="Delete this rev" onclick="deleteBoardRev('${id}',${i})">×</button>`:''}</div>`+
        BOARD_REV_FIELDS.map(f=>`<div><input ${f.num?'type="number" min="0" step="1" ':''}value="${harnessEsc(r[f.key]??'')}" oninput="boardSet('${id}',${i},'${f.key}',this.value)"></div>`).join('')+'</div>';
    });
  });
  host.innerHTML=html+'</section></div>';
}
