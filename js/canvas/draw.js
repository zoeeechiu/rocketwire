// ── DRAW ──
// ── DRAW ──
function redraw(){
  if(!cv||!ctx)return;
  const cw=cv.clientWidth,ch=cv.clientHeight;
  ctx.clearRect(0,0,cw,ch);
  // Grid dots
  ctx.save();ctx.fillStyle='#d8dbe0';
  const gs=28*cam.scale;
  const ox=((cam.x%gs)+gs)%gs,oy=((cam.y%gs)+gs)%gs;
  for(let gx=ox;gx<cw;gx+=gs)for(let gy=oy;gy<ch;gy+=gs)ctx.fillRect(gx-.5,gy-.5,1,1);
  ctx.restore();

  const sc=scope();if(!sc)return;
  if(selSysId)syncSysPanel();
  updateViewBtn();
  if(viewMode==='schematic'){drawSchematic(sc);return;}
  // Size each box to its connectors (grow or shrink, never below default),
  // nudging any neighbours out of the way
  const grownSys=autoSizeSystems(sc);
  if(grownSys.length){grownSys.forEach(g=>pushBoxes(g));save();}
  const showCnum=document.getElementById('v-cnum')?.checked;
  const showCtype=document.getElementById('v-ctype')?.checked;
  const showWlen=document.getElementById('v-wlen')?.checked;
  const showCur=document.getElementById('v-cur')?.checked;
  const showAllCh=document.getElementById('v-ch')?.checked;

  // ── DRAW WIRES ──
  sc.wires.forEach(wire=>{
    const cA=sc.connectors.find(c=>c.id===wire.fromConn);
    const cB=sc.connectors.find(c=>c.id===wire.toConn);
    if(!cA||!cB)return;
    const eA=connEdgePos(cA),eB=connEdgePos(cB);
    const sA=w2s(eA.x,eA.y),sB=w2s(eB.x,eB.y);
    // The curve is worked out in world units (as at 100%) and only then scaled
    // to the screen, so it has exactly the same shape at every zoom level
    let {c1,c2}=bezierCPs(eA.x,eA.y,eA.edge,eB.x,eB.y,eB.edge,wire,1);
    // If wire passes through a box, push control points outward until clear
    if(!wire.cpOx&&!wire.cpOy){
      const excSysIds=new Set([
        sc.connectors.find(c=>c.id===wire.fromConn)?.systemId,
        sc.connectors.find(c=>c.id===wire.toConn)?.systemId
      ].filter(Boolean));
      const obstacles=sc.systems.filter(s=>!excSysIds.has(s.id));
      for(const box of obstacles){
        if(bezierHitsBox(eA.x,eA.y,c1.x,c1.y,c2.x,c2.y,eB.x,eB.y,box)){
          // Push c1 and c2 further out (increase distance by 40% increments, up to 4x)
          const raw2=bezierCPs(eA.x,eA.y,eA.edge,eB.x,eB.y,eB.edge,{...wire,cpOx:0,cpOy:0},1);
          const ox1=c1.x-raw2.c1.x, oy1=c1.y-raw2.c1.y;
          const ox2=c2.x-raw2.c2.x, oy2=c2.y-raw2.c2.y;
          for(let boost=1.4;boost<=4;boost+=0.4){
            const tc1={x:raw2.c1.x+ox1*boost+(c1.x-raw2.c1.x)*(boost-1),y:raw2.c1.y+oy1*boost+(c1.y-raw2.c1.y)*(boost-1)};
            const tc2={x:raw2.c2.x+ox2*boost+(c2.x-raw2.c2.x)*(boost-1),y:raw2.c2.y+oy2*boost+(c2.y-raw2.c2.y)*(boost-1)};
            if(!bezierHitsBox(eA.x,eA.y,tc1.x,tc1.y,tc2.x,tc2.y,eB.x,eB.y,box)){
              c1=tc1;c2=tc2;break;
            }
          }
        }
      }
    }
    c1=w2s(c1.x,c1.y);c2=w2s(c2.x,c2.y);
    // wireChVis[wire.id] is a three-state override: undefined = follow the
    // global "All channel wires" checkbox, true/false = force show/hide
    // regardless of that checkbox. Using `||` here meant an explicit
    // per-wire "hide" (false) could never win over a global "show all".
    const wireOverride=wireChVis[wire.id];
    const showCh=wireOverride!==undefined?wireOverride:showAllCh;

    // Pad both connectors' arrays
    if(!cA.colors)cA.colors=[];if(!cB.colors)cB.colors=[];
    if(!cA.channels)cA.channels=[];if(!cB.channels)cB.channels=[];
    const nPinsA=cA.pins||cA.channels.length||0;
    const nPinsB=cB.pins||cB.channels.length||0;
    while(cA.colors.length<nPinsA)cA.colors.push('red');
    while(cB.colors.length<nPinsB)cB.colors.push('red');

    // Build merged source: for each pin index, pick the connector that has
    // a named channel OR a non-red color. cA (fromConn) is the default.
    // This way EITHER connector's edits are always reflected.
    let cSrc,nPinsMerge;
    if(cB.isSplice&&Array.isArray(cB.stemChannelMap)){
      // Stem wire feeding a splice that uses a DIFFERENT connector type than
      // its stem: splice pin indices don't correspond 1:1 to stem pin
      // indices, so a by-index merge would combine unrelated channels.
      // wire.usedChannelIndices already references stem-side indices here
      // (set in commitSplice), so just show the stem's own data directly.
      nPinsMerge=nPinsA;
      cSrc={pins:nPinsA,channels:cA.channels,colors:cA.colors};
    } else {
      nPinsMerge=Math.max(nPinsA,nPinsB,cA.pins||0,cB.pins||0);
      cSrc={pins:nPinsMerge};
    }

    // Filter channels shown on this wire:
    let activeChIndices=null;
    let branchChansToDraw=null;
    let namedChansToDraw=null;
    if(wire.isBranch&&cA.isSplice&&cA.channelMap){
      // Branch wire (splice -> child): resolve each routed channel by NAME
      // against the CHILD's own channels/colors, rather than assuming the
      // splice's pin index lines up with the child's pin index. This way it
      // keeps working correctly even if the child's own pin arrangement
      // changes later — the wire "follows" the channel, not a raw index.
      branchChansToDraw=[];
      // Child pins already claimed by an earlier mapping on this wire, so
      // two "GND" routings land on the child's 1st and 2nd GND pins (each
      // with its own color) instead of both resolving to the first one.
      const claimedChild=new Set();
      const findChildPin=name=>{
        for(let k=0;k<cB.channels.length;k++){
          if(cB.channels[k]===name&&!claimedChild.has(k))return k;
        }
        return cB.channels.indexOf(name); // all taken: reuse first match
      };
      cA.channelMap.forEach((mappings,chIdx)=>{
        const mapped=Array.isArray(mappings)?mappings:[mappings];
        const m=mapped.find(mm=>mm&&mm.connId===cB.id);
        if(!m)return;
        const storedName=m.chName||cA.channels[chIdx]||'';
        let childIdx=storedName?findChildPin(storedName):-1;
        if(childIdx>=0)claimedChild.add(childIdx);
        // If the stored name doesn't match anything on the child (e.g. the
        // child's channel was renamed since this mapping was made), fall
        // back to the child's own channel — if it has exactly one named
        // channel, that's unambiguously the one this branch feeds, so use
        // ITS current name/color instead of silently showing stale data
        // from the splice's own (possibly outdated) copy.
        if(childIdx<0){
          const namedIdxs=cB.channels.reduce((a,c,i)=>{if(c)a.push(i);return a;},[]);
          if(namedIdxs.length===1)childIdx=namedIdxs[0];
        }
        const name=childIdx>=0?cB.channels[childIdx]:storedName;
        if(!name)return;
        const col=childIdx>=0?(cB.colors[childIdx]||'red'):(cA.colors[chIdx]||'red');
        branchChansToDraw.push({ch:name,col:WHX[col]||'#c0392b',colName:col,i:chIdx});
      });
    } else if(cB.isSplice&&Array.isArray(cB.stemChannelMap)){
      // Custom-type splice stem wire: cSrc is already the stem's own data
      // directly (no merge), filtered by stem-side indices below.
      if(wire.usedChannelIndices&&wire.usedChannelIndices.length>0)activeChIndices=wire.usedChannelIndices;
    } else {
      // Plain wire (or a same-type splice's stem wire, which mirrors its
      // stem 1:1 so this degenerates to the same thing): pin position is
      // connector-local, so cA's channel at index i and cB's channel at
      // index i are NOT necessarily the same net. Build the list by NAME
      // instead of merging position-for-position, so the same net at
      // different pin numbers on each connector renders as ONE wire
      // segment, not two. Colors already stay in sync by name via
      // syncNetColors, so either side's color for a given name is correct.
      //
      // Match by NAME, but keep COUNT. A Map keyed by name collapses
      // duplicates, so two "24V" pins used to become one wire. Instead,
      // record every occurrence per name on each side. A name that appears
      // k times on cA and m times on cB is max(k,m) physical conductors
      // (e.g. 24V on pins 3 and 5 of both ends = 2 wires, not 1). The j-th
      // "24V" on one side pairs with the j-th "24V" on the other.
      const occA=new Map(),occB=new Map(),nameOrder=[];
      const addOcc=(m,name,col)=>{
        if(!m.has(name))m.set(name,[]);
        m.get(name).push(col);
        if(!nameOrder.includes(name))nameOrder.push(name);
      };
      cA.channels.forEach((name,i)=>{if(name)addOcc(occA,name,cA.colors[i]||'red');});
      cB.channels.forEach((name,i)=>{if(name)addOcc(occB,name,cB.colors[i]||'red');});
      // Same-type splice stem wire: usedChannelIndices are STEM-side pin
      // indices (set in commitSplice). Count them per name, so a splice that
      // takes only ONE of two 24V pins draws one 24V wire, not both.
      let allowedCount=null;
      if(wire.usedChannelIndices&&wire.usedChannelIndices.length>0){
        allowedCount=new Map();
        wire.usedChannelIndices.forEach(idx=>{
          const nm=cA.channels[idx];
          if(nm)allowedCount.set(nm,(allowedCount.get(nm)||0)+1);
        });
      }
      namedChansToDraw=[];
      nameOrder.forEach(name=>{
        const a=occA.get(name)||[],b=occB.get(name)||[];
        let count=Math.max(a.length,b.length);
        if(allowedCount!==null)count=Math.min(count,allowedCount.get(name)||0);
        for(let k=0;k<count;k++){
          // Prefer cA's color for this occurrence, else cB's
          const col=a[k]||b[k]||'red';
          namedChansToDraw.push({ch:name,col:WHX[col]||'#c0392b',colName:col,i:namedChansToDraw.length});
        }
      });
    }

    if(showCh&&nPinsMerge>0){
      let chansToDraw;
      if(branchChansToDraw!==null){
        chansToDraw=branchChansToDraw;
      } else if(namedChansToDraw!==null){
        chansToDraw=namedChansToDraw;
      } else {
        const nPins=cSrc.pins||cSrc.channels.length;
        const allChans=Array.from({length:nPins},(_,i)=>cSrc.channels[i]||'');
        const activeIdxSet=activeChIndices?new Set(activeChIndices):null;
        chansToDraw=allChans.map((ch,i)=>({ch,col:WHX[cSrc.colors[i]]||'#c0392b',colName:cSrc.colors[i],i}))
          .filter(({i})=>activeIdxSet===null||activeIdxSet.has(i));
      }
      chansToDraw=chansToDraw.filter(({ch})=>ch); // unlabeled channels aren't drawn at all
      // Bundle same-named nets into ONE line carrying a bus-style count
      {
        const byName=new Map();
        chansToDraw.forEach(c=>{
          const g=byName.get(c.ch);
          if(g)g.count++;else byName.set(c.ch,{...c,count:1});
        });
        chansToDraw=[...byName.values()];
      }
      const n=chansToDraw.length;
      if(n===0){
        // Branch wire with no mapped channels — draw thin gray placeholder
        ctx.save();ctx.strokeStyle='#ddd';ctx.lineWidth=1*cam.scale;ctx.setLineDash([4*cam.scale,4*cam.scale]);
        ctx.beginPath();ctx.moveTo(sA.x,sA.y);ctx.bezierCurveTo(c1.x,c1.y,c2.x,c2.y,sB.x,sB.y);
        ctx.stroke();ctx.setLineDash([]);ctx.restore();
      } else {
      const chans=chansToDraw; // rename for loop below
      // Constant spacing in WORLD units — scales with zoom like everything else,
      // so relative spacing between channel wires is preserved exactly.
      const spreadW=18;
      // Perpendicular direction based on the overall wire direction
      const wireAngle=Math.atan2(sB.y-sA.y,sB.x-sA.x);
      const perpX=-Math.sin(wireAngle),perpY=Math.cos(wireAngle);
      // Midpoint of the base bezier (for label placement)
      const mx0=bpt(sA.x,c1.x,c2.x,sB.x,0.5),my0=bpt(sA.y,c1.y,c2.y,sB.y,0.5);
      const mx1=bpt(sA.x,c1.x,c2.x,sB.x,0.51),my1=bpt(sA.y,c1.y,c2.y,sB.y,0.51);
      const tangAngle=Math.atan2(my1-my0,mx1-mx0);

      chans.forEach(({ch,col,colName,i,count},drawIdx)=>{
        const off=(drawIdx-(n-1)/2)*spreadW;
        const cpOx=perpX*off*cam.scale,cpOy=perpY*off*cam.scale;
        ctx.save();
        ctx.strokeStyle=col;
        ctx.lineWidth=1.5*cam.scale;
        ctx.beginPath();
        ctx.moveTo(sA.x,sA.y);
        ctx.bezierCurveTo(
          c1.x+cpOx, c1.y+cpOy,
          c2.x+cpOx, c2.y+cpOy,
          sB.x, sB.y
        );
        ctx.stroke();
        // Candy-cane wire: dashes of the second color over the first
        if(WSTRIPE[colName]){
          ctx.strokeStyle=WSTRIPE[colName];
          ctx.setLineDash([14*cam.scale,14*cam.scale]);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.strokeStyle=col;
        }
        // Bundle count: "X2" centered on the wire with a translucent backing
        if(count>1){
          const bx=bpt(sA.x,c1.x+cpOx,c2.x+cpOx,sB.x,0.25),by=bpt(sA.y,c1.y+cpOy,c2.y+cpOy,sB.y,0.25);
          const nfs=12*cam.scale,ntxt='X'+count;
          ctx.font=`700 ${nfs}px -apple-system,sans-serif`;
          const ntw=ctx.measureText(ntxt).width+4*cam.scale,nth=nfs+2*cam.scale;
          ctx.fillStyle='rgba(255,255,255,.7)';
          ctx.fillRect(bx-ntw/2,by-nth/2,ntw,nth);
          ctx.fillStyle=col;ctx.textAlign='center';ctx.textBaseline='middle';
          ctx.fillText(ntxt,bx,by);
        }
        // Only show label if channel has a name
        if(ch){
          const lx=bpt(sA.x,c1.x+cpOx,c2.x+cpOx,sB.x,0.5);
          const ly=bpt(sA.y,c1.y+cpOy,c2.y+cpOy,sB.y,0.5);
          const fs=15; // drawn at 100% size and scaled as a whole
          ctx.font=`600 ${fs}px -apple-system,sans-serif`;
          const tw=ctx.measureText(ch).width+4;
          let labelAngle=tangAngle;
          if(labelAngle>Math.PI/2||labelAngle<-Math.PI/2)labelAngle+=Math.PI;
          ctx.translate(lx,ly);ctx.rotate(labelAngle);ctx.scale(cam.scale,cam.scale);
          ctx.fillStyle='rgba(255,255,255,.9)';
          ctx.fillRect(-tw/2,-fs/2-1,tw,fs+2);
          ctx.fillStyle=col;ctx.textAlign='center';ctx.textBaseline='middle';
          ctx.fillText(ch,0,0);
        }
        ctx.restore();
      });
      } // end n>0
    } else {
      // Bundled wire always red
      ctx.save();ctx.strokeStyle='#c0392b';ctx.lineWidth=2.5*cam.scale;
      ctx.beginPath();
      ctx.moveTo(sA.x,sA.y);
      ctx.bezierCurveTo(c1.x,c1.y,c2.x,c2.y,sB.x,sB.y);
      ctx.stroke();
      const parts=[];
      if(showWlen&&wire.length)parts.push(wire.length+' in');
      if(showCur&&wire.current)parts.push(wire.current+' A');
      if(parts.length){
        const mx=bpt(sA.x,c1.x,c2.x,sB.x,0.5),my=bpt(sA.y,c1.y,c2.y,sB.y,0.5);
        const txt=parts.join(' · ');
        ctx.font=`bold ${13*cam.scale}px -apple-system,sans-serif`;
        const tw=ctx.measureText(txt).width+10*cam.scale;
        const th=19*cam.scale;
        ctx.fillStyle='rgba(255,255,255,.95)';ctx.fillRect(mx-tw/2,my-th/2,tw,th);
        ctx.fillStyle='#c0392b';ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillText(txt,mx,my);
      }
      ctx.restore();
    }
    // Draw draggable midpoint handle (always, so user knows they can drag)
    const mx=bpt(sA.x,c1.x,c2.x,sB.x,0.5),my=bpt(sA.y,c1.y,c2.y,sB.y,0.5);
    ctx.save();
    ctx.beginPath();ctx.arc(mx,my,4*cam.scale,0,Math.PI*2);
    ctx.fillStyle='rgba(192,57,43,0.3)';ctx.fill();
    ctx.restore();
  });

    // ── DRAW SYSTEMS ──
  sc.systems.forEach(sys=>{
    const sp=w2s(sys.x,sys.y);
    const sw=sys.w*cam.scale,sh=sys.h*cam.scale;
    ctx.save();
    ctx.shadowColor='rgba(0,0,0,.07)';ctx.shadowBlur=6;
    // Systems with "board" in the name (any case) are tinted light green
    ctx.fillStyle=/board/i.test(sys.name||'')?'#e3f4e1':'#fff';
    ctx.beginPath();
    if(ctx.roundRect)ctx.roundRect(sp.x,sp.y,sw,sh,5*cam.scale);
    else ctx.rect(sp.x,sp.y,sw,sh);
    ctx.fill();ctx.shadowColor='transparent';
    ctx.strokeStyle='#334155';ctx.lineWidth=1.5*cam.scale;ctx.stroke();
    if(isSysSelected(sys.id)){ // selected: bold red border
      ctx.strokeStyle='#c0392b';ctx.lineWidth=3*cam.scale;ctx.stroke();
    }
    // Name
    ctx.fillStyle='#1a1a2e';
    ctx.font=`500 ${13*cam.scale}px -apple-system,sans-serif`;
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText(sys.name,sp.x+sw/2,sp.y+sh/2);
    // Subsystem indicator removed per user request
    ctx.restore();

    // ── CONNECTORS drawn in second pass below ──
  });

  // ── DRAW ALL CONNECTORS ON TOP (after all system boxes, labels never blocked) ──
  // A clicked connector stays enlarged with its label, like on hover. With
  // several selected they are only enlarged, so the labels don't pile up.
  const picked=selSet.conn.size===1&&!drag.isMarquee?[...selSet.conn][0]:null;
  const plain=c=>c.id!==hoverConnId&&c.id!==picked;
  const size=c=>selSet.conn.has(c.id)?'big':false;
  sc.connectors.filter(c=>!c.isSplice&&c.systemId&&plain(c)).forEach(conn=>{
    drawConnectorDot(conn,sc,showCnum,showCtype,size(conn));
  });
  sc.connectors.filter(c=>c.isSplice&&plain(c)).forEach(conn=>{
    drawConnectorDot(conn,sc,showCnum,showCtype,size(conn));
  });
  const pick=picked!==hoverConnId&&sc.connectors.find(c=>c.id===picked);
  if(pick)drawConnectorDot(pick,sc,showCnum,showCtype,true);
  // Hovered connector is drawn LAST so it sits on top of its neighbours
  const hov=sc.connectors.find(c=>c.id===hoverConnId);
  if(hov)drawConnectorDot(hov,sc,showCnum,showCtype,true);
  // Connector being dragged over another system: outline it
  if(drag.on&&drag.isConnDot&&drag.dropSys){
    const t=drag.dropSys,tp=w2s(t.x,t.y),g=5*cam.scale;
    ctx.save();
    ctx.strokeStyle='#c0392b';ctx.lineWidth=2.5*cam.scale;ctx.setLineDash([7*cam.scale,5*cam.scale]);
    ctx.strokeRect(tp.x-g,tp.y-g,t.w*cam.scale+2*g,t.h*cam.scale+2*g);
    ctx.restore();
  }
  if(drag.isMarquee)drawMarquee();
}

// size: true = enlarged with full label (hover / selected), 'big' = enlarged only
function drawConnectorDot(conn,sc,showCnum,showCtype,size){
  const hover=size===true;
  const ep=connEdgePos(conn);
  const sp=w2s(ep.x,ep.y);
  const k=cam.scale,r=(size?11:8)*k; // every size scales with the zoom
  ctx.save();
  ctx.beginPath();ctx.arc(sp.x,sp.y,r,0,Math.PI*2);
  ctx.fillStyle='#c0392b';ctx.fill();
  ctx.strokeStyle='#fff';ctx.lineWidth=1.5*cam.scale;ctx.stroke();
  // Labels NEXT TO dot (not above), using a small offset to the side
  const edge=ep.edge;
  let lx=sp.x,ly=sp.y;
  const off=r+6*cam.scale;
  // Place label to the right by default, or below for top/bottom edges
  if(edge==='right'||edge==='center')     {lx=sp.x+off;ly=sp.y;}
  else if(edge==='left')  {lx=sp.x-off;ly=sp.y;}
  else if(edge==='bottom'){lx=sp.x;ly=sp.y+off;}
  else                    {lx=sp.x;ly=sp.y-off;}

  const fs=(hover?13:11)*cam.scale;
  const showCname=hover||document.getElementById('v-cname')?.checked;
  let line1='',line2='',line3='';
  // On hover show everything, with the full (unabbreviated) connector type
  if(showCnum||hover)line1='#'+conn.num;
  if((hover||showCtype)&&bundleOf(conn))line2=bundleLabel(conn.bundle);
  else if(hover)line2=conn.customName||conn.type;
  else if(showCtype)line2=conn.isSplice?shortTypeLabel(conn.type):(conn.customName||shortTypeLabel(conn.type));
  if(showCname&&conn.name)line3=conn.name;
  if(line1||line2||line3){
    const lines=[line1,line2,line3].filter(Boolean);
    const maxW=lines.reduce((m,l)=>{ctx.font=`700 ${fs}px -apple-system,sans-serif`;return Math.max(m,ctx.measureText(l).width);},0)+6*k;
    const totalH=lines.length*(fs+2*k)+4*k;
    let bgX=lx,bgY=ly-totalH/2;
    if(edge==='left')bgX=lx-maxW;
    // Draw pill background
    // Solid white background so text is never obscured by wires
    ctx.fillStyle=hover?'#fff':'rgba(255,255,255,0.96)';ctx.beginPath();
    if(ctx.roundRect)ctx.roundRect(bgX-2*k,bgY-k,maxW+4*k,totalH+2*k,4*k);
    else ctx.rect(bgX-2*k,bgY-k,maxW+4*k,totalH+2*k);
    ctx.fill();
    // Subtle red tint border
    ctx.strokeStyle=hover?'#c0392b':'rgba(192,57,43,.25)';ctx.lineWidth=(hover?1.5:0.8)*cam.scale;ctx.stroke();
    lines.forEach((ln,i)=>{
      ctx.fillStyle='#c0392b';
      ctx.font=`700 ${fs}px -apple-system,sans-serif`;
      ctx.textAlign=edge==='left'?'right':'left';
      ctx.textBaseline='top';
      ctx.fillText(ln,edge==='left'?lx:lx+2*k,bgY+2*k+i*(fs+2*k));
    });
  }
  ctx.restore();
}

function drawPolyline(pts){
  if(pts.length<2)return;
  ctx.beginPath();ctx.moveTo(pts[0][0],pts[0][1]);
  for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i][0],pts[i][1]);
  ctx.stroke();
}
function midPt(pts){
  if(pts.length===0)return{x:0,y:0};
  if(pts.length===1)return{x:pts[0][0],y:pts[0][1]};
  // Find point at half total length
  let total=0;
  for(let i=1;i<pts.length;i++)total+=Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]);
  let half=total/2,acc=0;
  for(let i=1;i<pts.length;i++){
    const seg=Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]);
    if(acc+seg>=half){const t=(half-acc)/seg;return{x:pts[i-1][0]+(pts[i][0]-pts[i-1][0])*t,y:pts[i-1][1]+(pts[i][1]-pts[i-1][1])*t};}
    acc+=seg;
  }
  return{x:pts[pts.length-1][0],y:pts[pts.length-1][1]};
}