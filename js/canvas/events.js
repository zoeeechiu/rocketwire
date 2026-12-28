// ── COLLISION PUSH ──
// The box being dragged always sits exactly under the mouse. Every other box
// is bulldozed out of its way, keeping BOX_GAP of clear space, and pushed
// boxes push the boxes behind them in turn. A box is pushed in the direction
// the dragged box is travelling (so it slides away continuously instead of
// popping to the opposite side), by exactly the distance needed to clear it.
const BOX_GAP=28;

// How far must `b` move to clear `a` in each direction (all > 0 = overlapping)
function boxClearances(a,b){
  return{
    right:(a.x+a.w+BOX_GAP)-b.x,
    left :(b.x+b.w+BOX_GAP)-a.x,
    down :(a.y+a.h+BOX_GAP)-b.y,
    up   :(b.y+b.h+BOX_GAP)-a.y
  };
}
function pushOne(a,b,mvx,mvy){
  const c=boxClearances(a,b);
  if(!(c.right>0&&c.left>0&&c.down>0&&c.up>0))return false; // not overlapping
  const bRight=(b.x+b.w/2)>(a.x+a.w/2), bBelow=(b.y+b.h/2)>(a.y+a.h/2);
  // Directions that carry b AWAY from a, preferring the way a is moving
  let cand=[];
  if(mvx>0&&bRight)cand.push(['x',c.right]);
  if(mvx<0&&!bRight)cand.push(['x',-c.left]);
  if(mvy>0&&bBelow)cand.push(['y',c.down]);
  if(mvy<0&&!bBelow)cand.push(['y',-c.up]);
  if(!cand.length){ // no usable motion: shortest way out, away from a's centre
    cand=[['x',bRight?c.right:-c.left],['y',bBelow?c.down:-c.up]];
  }
  cand.sort((p,q)=>Math.abs(p[1])-Math.abs(q[1]));
  const [axis,d]=cand[0];
  if(axis==='x')b.x+=d;else b.y+=d;
  return {dx:axis==='x'?d:0,dy:axis==='y'?d:0};
}
function pushBoxes(movedSys,mvx=0,mvy=0,list){
  const sc=scope();if(!sc)return;
  const boxes=list||sc.systems; // schematic view passes its own box list
  // queue of boxes whose neighbours must be checked, with their motion
  let queue=[{box:movedSys,mx:mvx,my:mvy}];
  let guard=0;
  for(let round=0;round<6&&queue.length;round++){
    while(queue.length&&guard++<400){
      const {box:a,mx,my}=queue.shift();
      boxes.forEach(b=>{
        if(b.id===a.id||b.id===movedSys.id)return; // the dragged box never yields
        const r=pushOne(a,b,mx,my);
        if(r)queue.push({box:b,mx:r.dx,my:r.dy});
      });
    }
    // A pushed box may have been shoved back into the dragged box: go again
    const stillHit=boxes.some(b=>{
      if(b.id===movedSys.id)return false;
      const c=boxClearances(movedSys,b);
      return c.right>0&&c.left>0&&c.down>0&&c.up>0;
    });
    if(stillHit)queue=[{box:movedSys,mx:0,my:0}];
  }
}
// Resolve every existing overlap (e.g. layouts saved before this behaviour)
function settleAllBoxes(sc){
  if(!sc||!sc.systems)return false;
  let moved=false;
  sc.systems.forEach(s=>{
    const before=sc.systems.map(o=>o.x+','+o.y).join('|');
    pushBoxes(s);
    if(sc.systems.map(o=>o.x+','+o.y).join('|')!==before)moved=true;
  });
  return moved;
}

// ── HIT TESTING ──
function hitConn(wx,wy){
  const sc=scope();if(!sc)return null;
  const thresh=10/cam.scale;
  for(const c of sc.connectors){
    const ep=connEdgePos(c);
    if(Math.hypot(wx-ep.x,wy-ep.y)<thresh)return c;
  }return null;
}
function hitSys(wx,wy){
  const sc=scope();if(!sc)return null;
  return sc.systems.find(s=>wx>=s.x&&wx<=s.x+s.w&&wy>=s.y&&wy<=s.y+s.h)||null;
}
function hitWire(wx,wy){
  const sc=scope();if(!sc)return null;
  const thresh=7/cam.scale;
  for(const wire of sc.wires){
    const cA=sc.connectors.find(c=>c.id===wire.fromConn);
    const cB=sc.connectors.find(c=>c.id===wire.toConn);
    if(!cA||!cB)continue;
    const eA=connEdgePos(cA),eB=connEdgePos(cB);
    const {c1,c2}=bezierCPs(eA.x,eA.y,eA.edge,eB.x,eB.y,eB.edge,wire,1);
    for(let t=0;t<=1;t+=0.03){
      const bx=bpt(eA.x,c1.x,c2.x,eB.x,t),by=bpt(eA.y,c1.y,c2.y,eB.y,t);
      if(Math.hypot(wx-bx,wy-by)<thresh)return wire;
    }
  }return null;
}
function ptSegDist(px,py,x1,y1,x2,y2){
  const dx=x2-x1,dy=y2-y1;const len2=dx*dx+dy*dy;
  if(len2===0)return Math.hypot(px-x1,py-y1);
  let t=((px-x1)*dx+(py-y1)*dy)/len2;t=Math.max(0,Math.min(1,t));
  return Math.hypot(px-x1-t*dx,py-y1-t*dy);
}

// ── CONNECTOR EDGE REORDERING ──
// Connectors sharing an edge are laid out evenly along it purely based on
// the order they appear in sc.connectors (see connEdgePos in routing.js —
// it computes each one's slot as (index-among-same-edge-peers)/(total+1)).
// So "moving" a connector up/down its own edge doesn't need new x/y state
// at all — it just means changing that relative order. Dragging a
// connector dot along its edge, past a neighbor's slot, swaps the two in
// the underlying array, which immediately swaps their visual position and
// re-routes their wires accordingly. This lets a user untangle crossed
// wires without manually re-routing anything.
function reorderConnOnEdge(conn, sys, edge, w, sc){
  const onEdge=sc.connectors.filter(c=>c.systemId===sys.id&&bestEdgeForConn(c,sys,sc)===edge);
  if(onEdge.length<2)return; // no neighbors to swap with
  const siblings=onEdge.filter(c=>c!==conn);
  const scalarOf=c=>{
    const p=connEdgePos(c);
    return (edge==='left'||edge==='right')?p.y:p.x;
  };
  const mouseScalar=(edge==='left'||edge==='right')?w.y:w.x;
  siblings.sort((a,b)=>scalarOf(a)-scalarOf(b));
  let k=0;
  while(k<siblings.length&&mouseScalar>=scalarOf(siblings[k]))k++;
  const newOrder=[...siblings.slice(0,k),conn,...siblings.slice(k)];
  // Re-assign back into the same master-array slots this edge group
  // already occupies, leaving every other connector's position untouched.
  const slotIdxs=[];
  sc.connectors.forEach((c,i)=>{if(onEdge.includes(c))slotIdxs.push(i);});
  slotIdxs.forEach((mi,i)=>{sc.connectors[mi]=newOrder[i];});
}

// ── CANVAS EVENTS ──
// ── MOVE A CONNECTOR TO ANOTHER SYSTEM ──
// Drag a connector dot onto a different box and release. Everything on the
// connector (type, pins, net names, wires) goes with it. Nothing changes until
// the drop; released over empty space it just stays on its own system.
function connDropTarget(conn,w,sc){
  const M=10; // a little slack around the box
  return sc.systems.find(s=>s.id!==conn.systemId&&
    w.x>=s.x-M&&w.x<=s.x+s.w+M&&w.y>=s.y-M&&w.y<=s.y+s.h+M)||null;
}
function moveConnToSystem(conn,sys,w,sc){
  const wires=sc.wires.filter(x=>x.fromConn===conn.id||x.toConn===conn.id);
  const loops=wires.some(x=>{
    const o=sc.connectors.find(c=>c.id===(x.fromConn===conn.id?x.toConn:x.fromConn));
    return o&&o.systemId===sys.id;
  });
  if(loops){notify(`Can't move: this connector is already wired to ${sys.name}`,'err');return;}
  // Attach to whichever side it was dropped nearest to
  const side=nearestSide(sys,w);
  const from=sc.systems.find(s=>s.id===conn.systemId);
  conn.systemId=sys.id;
  relinkMovedConn(conn,from,sc);
  conn._pinnedEdge=side;conn._edge=side;delete conn._edgeT;
  // Hand-made bends were for the old route
  wires.forEach(x=>{x.cpOx=0;x.cpOy=0;delete x.sch;});
  reorderConnOnEdge(conn,sys,side,w,sc);
  autoSizeSystems(sc);
  pushBoxes(sys); // the box may have grown to fit
  notify(`Connector moved to ${sys.name}`,'ok');
}
function onMD(e){
  if(viewMode==='schematic'){schOnMD(e);return;}
  hideCtx();
  const r=cv.getBoundingClientRect();
  const sx=e.clientX-r.left,sy=e.clientY-r.top;
  const w=s2w(sx,sy);
  if(e.button===1||(e.button===0&&e.altKey)){panSt={on:true,sx,sy,cx:cam.x,cy:cam.y};cv.style.cursor='grabbing';return;}
  if(e.button===0&&e.shiftKey){ // rectangle select (clipboard.js)
    e.preventDefault(); // no text highlighting
    document.activeElement?.blur?.();window.getSelection()?.removeAllRanges();
    if(!scope())return;
    clearSysSel();
    drag={on:true,isMarquee:true,from:w,pos:w};cv.style.cursor='crosshair';
    return;
  }
  if(e.button===0){
    const conn=hitConn(w.x,w.y);
    if(conn)selectConn(conn);
    if(conn&&conn.isSplice&&!conn.systemId){
      if(!ST.isLoggedIn){reqAuth(()=>{});return;}
      drag={on:true,target:conn,isSplice:true,isWire:false,ox:w.x-(conn.x||0),oy:w.y-(conn.y||0)};
      cv.style.cursor='grabbing';
    } else if(conn&&conn.systemId){
      if(!ST.isLoggedIn){reqAuth(()=>{});return;}
      // Drag any system connector dot — pins it to closest edge and slides along it
      drag={on:true,target:conn,isSplice:false,isWire:false,isConnDot:true,ox:w.x,oy:w.y};
      cv.style.cursor='grabbing';
    } else if(!conn){
      // Check if clicking near wire midpoint for dragging
      const sc2=scope();
      let hitW=null;
      if(sc2){
        for(const wire of sc2.wires){
          const cA2=sc2.connectors.find(c=>c.id===wire.fromConn);
          const cB2=sc2.connectors.find(c=>c.id===wire.toConn);
          if(!cA2||!cB2)continue;
          const eA2=connEdgePos(cA2),eB2=connEdgePos(cB2);
          const {c1:cc1,c2:cc2}=bezierCPs(eA2.x,eA2.y,eA2.edge,eB2.x,eB2.y,eB2.edge,wire,1);
          const mx=bpt(eA2.x,cc1.x,cc2.x,eB2.x,0.5),my=bpt(eA2.y,cc1.y,cc2.y,eB2.y,0.5);
          if(Math.hypot(w.x-mx,w.y-my)<12/cam.scale){hitW=wire;break;}
        }
      }
      if(hitW){
        if(!ST.isLoggedIn){reqAuth(()=>{});return;}
        drag={on:true,target:hitW,isSplice:false,isWire:true,ox:w.x,oy:w.y,
          startCpOx:hitW.cpOx||0,startCpOy:hitW.cpOy||0};
        cv.style.cursor='grabbing';
      } else {
        const sys=hitSys(w.x,w.y);
        if(sys){
          selectSys(sys);
          if(!ST.isLoggedIn){reqAuth(()=>{});return;}
          drag={on:true,target:sys,isSplice:false,isWire:false,ox:w.x-sys.x,oy:w.y-sys.y};cv.style.cursor='grabbing';
        } else {
          // Empty space — plain click-drag pans the camera (no login/auth
          // needed since panning doesn't modify project data).
          panSt={on:true,empty:true,sx,sy,cx:cam.x,cy:cam.y};
          cv.style.cursor='grabbing';
        }
      }
    }
  }
}
function onMM(e){
  if(viewMode==='schematic'){schOnMM(e);return;}
  const r=cv.getBoundingClientRect();
  const sx=e.clientX-r.left,sy=e.clientY-r.top;
  if(panSt.on){cam.x=panSt.cx+(sx-panSt.sx);cam.y=panSt.cy+(sy-panSt.sy);redraw();return;}
  // Hover highlight for connectors (not while dragging)
  if(!drag.on){
    const hw=s2w(sx,sy);
    const hc=hitConn(hw.x,hw.y);
    const hid=hc?hc.id:null;
    if(hid!==hoverConnId){hoverConnId=hid;redraw();}
  }
  if(drag.isMarquee){
    drag.pos=s2w(sx,sy);marqueeSelect(scope());redraw();return;
  }
  if(drag.on&&drag.target){
    const w=s2w(sx,sy);
    if(drag.isSplice){
      drag.target.x=w.x-drag.ox;
      drag.target.y=w.y-drag.oy;
    } else if(drag.isConnDot){
      // Dragging a connector dot does two different things depending on
      // the motion: crossing to a different side of the box re-pins the
      // connector to that edge (as before); staying on the SAME edge lets
      // the user drag up/down (or left/right) past a neighboring connector
      // to swap places with it.
      const conn2=drag.target;
      const sc2=scope();
      const sys2=sc2?.systems.find(s=>s.id===conn2.systemId);
      // A plain click only selects: start moving after a few pixels
      if(!drag.pos){
        if(Math.hypot(w.x-drag.ox,w.y-drag.oy)*cam.scale<4)return;
        // Auto-pin to the current edge on first drag
        if(sys2&&!conn2._pinnedEdge)conn2._pinnedEdge=bestEdgeForConn(conn2,sys2,sc2)||'right';
      }
      drag.pos=w;
      drag.dropSys=sc2?connDropTarget(conn2,w,sc2):null;
      if(sys2&&!drag.dropSys){
        // Find which of the 4 edge midpoints is closest to the mouse
        const edgeMids=[
          {edge:'right',  x:sys2.x+sys2.w,     y:sys2.y+sys2.h/2},
          {edge:'left',   x:sys2.x,             y:sys2.y+sys2.h/2},
          {edge:'top',    x:sys2.x+sys2.w/2,    y:sys2.y},
          {edge:'bottom', x:sys2.x+sys2.w/2,    y:sys2.y+sys2.h},
        ];
        let nearest=edgeMids[0], nearestD=Infinity;
        edgeMids.forEach(em=>{
          const d=Math.hypot(w.x-em.x,w.y-em.y);
          if(d<nearestD){nearestD=d;nearest=em;}
        });
        const curEdge=conn2._pinnedEdge||conn2._edge||'right';
        if(nearest.edge!==curEdge){
          // Crossed to a different side of the box — re-pin there,
          // centered among whatever connectors are already on that edge.
          conn2._pinnedEdge=nearest.edge;
          conn2._edge=nearest.edge;
          conn2._edgeT=undefined;
        } else if(sc2){
          // Still on the same edge — reorder relative to neighbors instead
          reorderConnOnEdge(conn2,sys2,curEdge,w,sc2);
        }
      }
    } else if(drag.isWire){
      const dx=w.x-drag.ox, dy=w.y-drag.oy;
      drag.target.cpOx=(drag.startCpOx||0)+dx;
      drag.target.cpOy=(drag.startCpOy||0)+dy;
    } else {
      // Drag system box
      const nx=w.x-drag.ox,ny=w.y-drag.oy;
      const mvx=nx-drag.target.x,mvy=ny-drag.target.y;
      drag.target.x=nx;drag.target.y=ny;
      pushBoxes(drag.target,mvx,mvy);
    }
    redraw();
  }
}
// Released outside the canvas (side panel, top bar…): end the drag there too,
// otherwise it would still be stuck to the mouse on the way back
window.addEventListener('mouseup',e=>{
  if(e.target===cv||!(drag.on||panSt.on))return;
  drag.dropSys=null;panSt.empty=false;
  onMU();
});
function onMU(){
  // A click on empty canvas (no real panning) unselects the system
  if(panSt.empty&&Math.hypot(cam.x-panSt.cx,cam.y-panSt.cy)<4)clearSysSel();
  if(drag.isMarquee){drag={on:false};cv.style.cursor='default';redraw();return;} // selecting changes nothing
  const d=drag,moved=d.on||panSt.on;
  drag={on:false};panSt={on:false};cv.style.cursor='default';
  if(d.on&&d.isConnDot){
    if(d.dropSys)moveConnToSystem(d.target,d.dropSys,d.pos,scope());
    redraw(); // clear the drag preview
  }
  if(moved)save();
}
function onWheel(e){
  e.preventDefault();
  const r=cv.getBoundingClientRect();
  const mx=e.clientX-r.left,my=e.clientY-r.top;
  const w0=s2w(mx,my);
  cam.scale=Math.min(3,Math.max(.1,cam.scale*(e.deltaY<0?1.1:.91)));
  const w1=s2w(mx,my);
  cam.x+=(w1.x-w0.x)*cam.scale;cam.y+=(w1.y-w0.y)*cam.scale;
  updateZL();redraw();
}
function onDbl(e){
  if(viewMode==='schematic'){schOnDbl(e);return;}
  const r=cv.getBoundingClientRect();
  const w=s2w(e.clientX-r.left,e.clientY-r.top);
  const conn=hitConn(w.x,w.y);
  if(conn){activeConnId=conn.id;goPage('pg-conn');return;}
  // Double-click wire midpoint to reset its shape
  const sc2=scope();
  if(sc2){
    for(const wire of sc2.wires){
      const cA2=sc2.connectors.find(c=>c.id===wire.fromConn);
      const cB2=sc2.connectors.find(c=>c.id===wire.toConn);
      if(!cA2||!cB2)continue;
      const eA2=connEdgePos(cA2),eB2=connEdgePos(cB2);
      const {c1:cc1,c2:cc2}=bezierCPs(eA2.x,eA2.y,eA2.edge,eB2.x,eB2.y,eB2.edge,wire,1);
      const mx=bpt(eA2.x,cc1.x,cc2.x,eB2.x,0.5),my=bpt(eA2.y,cc1.y,cc2.y,eB2.y,0.5);
      if(Math.hypot(w.x-mx,w.y-my)<12/cam.scale){reqAuth(()=>{wire.cpOx=0;wire.cpOy=0;save();redraw();});return;}
    }
  }
  const sys=hitSys(w.x,w.y);
  if(sys){enterSubsystem(sys);}
}
function enterSubsystem(sys){
  // Ensure sys has sub-scope arrays
  if(!sys.systems)sys.systems=[];
  if(!sys.connectors)sys.connectors=[];
  if(!sys.wires)sys.wires=[];
  if(!sys.splices)sys.splices=[];
  const sc=scope();
  // Merge: subsystem scope connectors may include pass-through connectors from parent
  navStack.push({
    label:sys.name,
    sysId:sys.id,
    systems:sys.systems,
    connectors:sys.connectors,
    wires:sys.wires,
    splices:sys.splices||[],
    parentSys:sys,
    parentScope:sc
  });
  save();goPage('pg-canvas');
}
function renameSystem(sys){
  const name=prompt('System name:',sys.name);
  if(name===null)return; // cancelled
  const trimmed=name.trim();
  if(!trimmed){notify('Name cannot be empty','err');return;}
  sys.name=trimmed;_panelSysId=null;
  // Keep the box wide enough for the new label (same sizing rule used on creation)
  sys.w=Math.max(140,trimmed.length*8+20);
  // If we're currently inside this system's subsystem view, refresh the
  // breadcrumb entry so it doesn't show the stale name
  const liveEntry=navStack.find(n=>n.parentSys===sys);
  if(liveEntry)liveEntry.label=trimmed;
  save();redraw();buildBC(currentPage);notify('System renamed','ok');
}
function onCtx(e){
  e.preventDefault();
  if(viewMode==='schematic')return;
  const r=cv.getBoundingClientRect();
  const w=s2w(e.clientX-r.left,e.clientY-r.top);
  const sc=scope();if(!sc)return;
  const conn=hitConn(w.x,w.y);
  const wire=!conn&&hitWire(w.x,w.y);
  const sys=!conn&&!wire&&hitSys(w.x,w.y);

  if(conn){
    const items=[
      {header:(conn.isSplice?'Splice ':'Connector ')+'#'+conn.num+' · '+(conn.name||(bundleOf(conn)?bundleLabel(conn.bundle):conn.customName||conn.type))},
      {label:'View / edit',icon:'🔌',fn:()=>{activeConnId=conn.id;goPage('pg-conn');}},
    ];
    if(conn.isSplice){
      items.push({label:'Edit splice',icon:'✂️',fn:()=>reqAuth(()=>editSplice(conn))});
    } else {
      items.push({label:'Convert to splice',icon:'✂️',fn:()=>reqAuth(()=>openSplicePage(null,0,0,true,conn.id))});
    }
    items.push({label:'Copy',icon:'📋',fn:()=>{copyConnectors([conn]);}});
    // Allow user to pin the connector to a specific edge
    const curEdge=conn._pinnedEdge||conn._edge||'auto';
    items.push({divider:true});
    items.push({header:'Pin to edge'});
    ['auto','right','left','top','bottom'].forEach(e=>{
      items.push({label:(e==='auto'?'Auto (shortest)':e.charAt(0).toUpperCase()+e.slice(1))+(curEdge===e?' ✓':''),icon:'',fn:()=>reqAuth(()=>{
        conn._pinnedEdge=(e==='auto'?null:e);
        conn._edge=(e==='auto'?null:e);
        save();redraw();
      })});
    });
    items.push({divider:true});
    items.push({label:'Delete connector',icon:'🗑',danger:true,fn:()=>reqAuth(()=>{
      const wireIds=sc.wires.filter(x=>x.fromConn===conn.id||x.toConn===conn.id).map(w=>w.id);
      removeWhere(sc.connectors,c=>c.id===conn.id);
      removeWhere(sc.wires,x=>x.fromConn===conn.id||x.toConn===conn.id);
      markDeleted([conn.id,...wireIds]);
      save();redraw();notify('Connector deleted');
    })});
    showCtx(e.clientX,e.clientY,items);return;
  }
  if(wire){
    const cA=sc.connectors.find(c=>c.id===wire.fromConn);
    const chStr=cA?.channels?.filter(Boolean).slice(0,cA.pins||99).join(', ')||'—';
    const showAllCh=document.getElementById('v-ch')?.checked;
    const wireOverride=wireChVis[wire.id];
    const chOn=wireOverride!==undefined?wireOverride:showAllCh;
    showCtx(e.clientX,e.clientY,[
      {header:'Wire'},
      {prop:'Length',val:wire.length?wire.length+' in':'Not set',editFn:()=>{editWireId=wire.id;document.getElementById('wl-val').value=wire.length||'';openM('m-wirelen');}},
      {prop:'Current',val:wire.current?wire.current+' A':'Not set',editFn:()=>{editWireId=wire.id;document.getElementById('wc-val').value=wire.current||'';openM('m-wirecur');}},
      {prop:'Channels',val:chStr.length>26?chStr.slice(0,26)+'…':chStr},
      {label:chOn?'Hide channels':'Show channels',icon:chOn?'📦':'〰️',fn:()=>{wireChVis[wire.id]=!chOn;redraw();}},
      {label:'Splice wire',icon:'✂️',fn:()=>reqAuth(()=>openSplicePage(wire,w.x,w.y,false))},
      {label:'Edit connector',icon:'🔌',fn:()=>{if(cA){activeConnId=cA.id;goPage('pg-conn');}}},
      {divider:true},
      {label:'Delete wire',icon:'🗑',danger:true,fn:()=>reqAuth(()=>{removeWhere(sc.wires,x=>x.id===wire.id);markDeleted([wire.id]);save();redraw();notify('Wire deleted');})}
    ]);return;
  }
  if(sys){
    const clip=readClip();
    showCtx(e.clientX,e.clientY,[
      {header:sys.name},
      {label:'Enter subsystem view',icon:'🔍',fn:()=>enterSubsystem(sys)},
      {label:'Rename system',icon:'✏️',fn:()=>reqAuth(()=>renameSystem(sys))},
      {label:'Copy system',icon:'📄',fn:()=>reqAuth(()=>copySystem(sys))},
      {label:'Add connector',icon:'🔌',fn:()=>reqAuth(()=>{
        const num=sc.connectors.length+1;
        const cid='c'+Date.now();
        sc.connectors.push({id:cid,systemId:sys.id,type:'Amphenol 9-35',customName:'',pins:6,channels:Array(6).fill(''),colors:Array(6).fill('red'),num});
        save();redraw();activeConnId=cid;goPage('pg-conn');notify('Connector added');
      })},
      ...(clip&&clip.connectors.length&&!clip.systems.length?[{label:clip.connectors.length>1?`Paste ${clip.connectors.length} connectors`:'Paste connector',icon:'📋',fn:()=>{selectSys(sys);pasteClip();}}]:[]),
      {divider:true},
      {label:'Delete system',icon:'🗑',danger:true,fn:()=>reqAuth(()=>{
        if(!confirm(`Delete "${sys.name}"?`))return;
        const connIds=sc.connectors.filter(c=>c.systemId===sys.id).map(c=>c.id);
        const wireIds=sc.wires.filter(w=>connIds.includes(w.fromConn)||connIds.includes(w.toConn)).map(w=>w.id);
        removeWhere(sc.systems,s=>s.id===sys.id);
        removeWhere(sc.connectors,c=>c.systemId===sys.id);
        removeWhere(sc.wires,w=>connIds.includes(w.fromConn)||connIds.includes(w.toConn));
        markDeleted([sys.id,...connIds,...wireIds]);
        save();redraw();notify('System deleted');
      })}
    ]);return;
  }
  // Right-click on empty canvas: drop the selection → original panel returns
  hideCtx();clearSysSel();
}
