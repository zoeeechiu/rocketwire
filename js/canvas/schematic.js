// ═══════════════════════════════════════════════════════
// SCHEMATIC VIEW
// A second, independent picture of the same project:
//  • sharp-cornered system boxes, no connector dots
//  • ONE line per net per cable (ten GND pins = one GND line)
//  • every line leaves the box at 90° and turns only at right angles
//  • all nets of one cable run side by side as a tight bundle
//  • boxes grow so every net gets its own lane
// Positions / bends live in sys.sch and wire.sch, so nothing done here
// changes the Harness View (and vice-versa).
// ═══════════════════════════════════════════════════════
const SCH={LANE:10,GROUP:24,MARGIN:14,STUB:24,SEP:6,MINH:60,GSEP:12};
const schSizes=new Map();   // system id -> {w,h} from the last layout
let schLay=null;            // last layout (used for hit testing)

function schMinSize(s){return{w:Math.max(140,(s.name||'').length*8+20),h:SCH.MINH};}
function schInit(sc){
  (sc.systems||[]).forEach(s=>{if(!s.sch)s.sch={cx:s.x+s.w/2,cy:s.y+s.h/2};});
}

// Unique named nets carried by one cable (one entry per net name)
function schNets(wire,cA,cB){
  const seen=new Map();
  const isJ=c=>c.isSplice&&!c.systemId;
  [cA,cB].forEach(c=>{
    if(isJ(c))return;
    const filt=(wire.usedChannelIndices&&wire.spliceConnId)?new Set(wire.usedChannelIndices):null;
    (c.channels||[]).slice(0,c.pins).forEach((n,i)=>{
      if(!n||(filt&&!filt.has(i)))return;
      if(!seen.has(n))seen.set(n,(c.colors&&c.colors[i])||'red');
    });
  });
  const nets=[...seen].map(([name,color])=>({name,color}));
  return nets.length?nets:[{name:'',color:'gray'}];
}

function schBuildLayout(sc){
  schInit(sc);
  const center=s=>({x:s.sch.cx,y:s.sch.cy});
  const size=s=>schSizes.get(s.id)||schMinSize(s);
  const endOf=c=>{
    if(!c)return null;
    if(c.isSplice&&!c.systemId)return{junction:true,x:c.x||0,y:c.y||0,conn:c};
    const sys=sc.systems.find(s=>s.id===c.systemId);
    return sys?{sys,conn:c}:null;
  };
  const items=[];
  (sc.wires||[]).forEach(w=>{
    const cA=sc.connectors.find(c=>c.id===w.fromConn),cB=sc.connectors.find(c=>c.id===w.toConn);
    const eA=endOf(cA),eB=endOf(cB);
    if(!eA||!eB)return;
    if(eA.sys&&eB.sys&&eA.sys===eB.sys)return;
    items.push({wire:w,nets:schNets(w,cA,cB),ends:[eA,eB]});
  });
  // Which side of its box each cable leaves from: always the two FACING sides
  // (closest edges) of the two boxes, so a cable never has to cross a box.
  const rectOf=s=>{const c=center(s),z=size(s);return{x1:c.x-z.w/2,x2:c.x+z.w/2,y1:c.y-z.h/2,y2:c.y+z.h/2,cx:c.x,cy:c.y};};
  items.forEach(it=>{
    const [eA,eB]=it.ends;
    if(eA.sys&&eB.sys){
      const a=rectOf(eA.sys),b=rectOf(eB.sys);
      const gapX=Math.max(b.x1-a.x2,a.x1-b.x2),gapY=Math.max(b.y1-a.y2,a.y1-b.y2);
      if(gapX>=gapY){eA.edge=b.cx>=a.cx?'right':'left';eB.edge=b.cx>=a.cx?'left':'right';}
      else{eA.edge=b.cy>=a.cy?'bottom':'top';eB.edge=b.cy>=a.cy?'top':'bottom';}
      eA.other={x:b.cx,y:b.cy};eB.other={x:a.cx,y:a.cy};
      // where the other box's facing side is (start point of the cable seen from this box)
      const face=(e,o)=>e==='right'?{x:o.x1,y:o.cy}:e==='left'?{x:o.x2,y:o.cy}:e==='bottom'?{x:o.cx,y:o.y1}:{x:o.cx,y:o.y2};
      eA.S=face(eA.edge,b);eB.S=face(eB.edge,a);
      return;
    }
    // cable to a splice junction: leave on the side that faces it
    it.ends.forEach((e,k)=>{
      if(e.junction)return;
      const o=it.ends[1-k],c=center(e.sys),sz=size(e.sys);
      const dx=o.x-c.x,dy=o.y-c.y;
      e.edge=(Math.abs(dx)/sz.w>=Math.abs(dy)/sz.h)?(dx>=0?'right':'left'):(dy>=0?'bottom':'top');
      e.other={x:o.x,y:o.y};e.S={x:o.x,y:o.y};
    });
  });
  // Cable ends the user has dragged elsewhere keep that side / position
  items.forEach(it=>it.ends.forEach((e,k)=>{
    const ov=it.wire.sch&&it.wire.sch.ends&&it.wire.sch.ends[k];
    if(!e.junction&&ov&&ov.edge){e.edge=ov.edge;e.ov=ov;}
  }));
  // Group cables per box side; order them along the side by where they go
  const groups=new Map();
  items.forEach(it=>it.ends.forEach((e,k)=>{
    if(e.junction)return;
    const key=e.sys.id+'|'+e.edge;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push({it,e});
  }));
  const need=new Map();
  groups.forEach((list,key)=>{
    const [sid,edge]=key.split('|');
    const vert=(edge==='left'||edge==='right');
    schOrderGroups(list,edge,vert,center(list[0].e.sys),size(list[0].e.sys));
    let total=0;
    list.forEach((g,gi)=>{total+=(g.it.nets.length-1)*SCH.LANE+(gi?SCH.GROUP:0);});
    list.total=total;
    if(!need.has(sid))need.set(sid,{left:0,right:0,top:0,bottom:0});
    need.get(sid)[edge]=total+2*SCH.MARGIN;
  });
  // Box rectangles (centre stays put; size follows the number of lanes)
  const boxes=sc.systems.map(s=>{
    const m=schMinSize(s),n=need.get(s.id)||{left:0,right:0,top:0,bottom:0};
    const w=Math.max(m.w,n.top,n.bottom),h=Math.max(m.h,n.left,n.right);
    schSizes.set(s.id,{w,h});
    return{id:s.id,sys:s,x:s.sch.cx-w/2,y:s.sch.cy-h/2,w,h};
  });
  const boxOf=new Map(boxes.map(b=>[b.id,b]));
  // Lane positions along each side
  groups.forEach((list,key)=>{
    const [sid,edge]=key.split('|');
    const b=boxOf.get(sid),vert=(edge==='left'||edge==='right');
    const len=vert?b.h:b.w;
    let pos=(len-list.total)/2;
    list.forEach(g=>{
      g.e.lane0=(vert?b.y:b.x)+pos;
      g.e.box=b;
      pos+=(g.it.nets.length-1)*SCH.LANE+SCH.GROUP;
    });
    if(list.every(g=>g.e.S)){
      const Lc=list.map(g=>g.e.lane0+((g.it.nets.length-1)*SCH.LANE)/2);
      const Sa=list.map(g=>vert?g.e.S.y:g.e.S.x);
      schCloser(Lc,Sa).forEach((v,j)=>{list[j].e.closer=v;});
    }
  });
  const lanePt=(e,i)=>{
    const b=e.box,a=e.lane0+i*SCH.LANE;
    if(e.edge==='right') return{x:b.x+b.w,y:a,dx:1,dy:0};
    if(e.edge==='left')  return{x:b.x,    y:a,dx:-1,dy:0};
    if(e.edge==='bottom')return{x:a,y:b.y+b.h,dx:0,dy:1};
    return                 {x:a,y:b.y,dx:0,dy:-1};
  };
  items.forEach(it=>{
    const n=it.nets.length,mid=Math.floor((n-1)/2),m=(it.wire.sch&&it.wire.sch.m)||0;
    // Where the bundle turns by default: in the gap between the two boxes,
    // but never through a third box
    let baseOv=null;
    if(!it.ends[0].junction&&!it.ends[1].junction){
      const A0=lanePt(it.ends[0],mid),B0=lanePt(it.ends[1],mid);
      const hA=A0.dx!==0;
      if(hA===(B0.dx!==0)){
        const T=p=>({x:p.y,y:p.x,dx:p.dy,dy:p.dx});
        const a=hA?A0:T(A0),b=hA?B0:T(B0);
        const facing=(a.dx===1&&b.dx===-1&&b.x-a.x>SCH.STUB/2)||(a.dx===-1&&b.dx===1&&a.x-b.x>SCH.STUB/2);
        if(facing){
          const obs=boxes.filter(bx=>bx.sys!==it.ends[0].sys&&bx.sys!==it.ends[1].sys)
            .map(bx=>hA?{x:bx.x,y:bx.y,w:bx.w,h:bx.h}:{x:bx.y,y:bx.x,w:bx.h,h:bx.w});
          baseOv=schPickMid(a,b,obs,(a.x+b.x)/2,Math.min(a.x,b.x)+6,Math.max(a.x,b.x)-6,((n-1)/2)*SCH.LANE+1,((n-1)/2)*SCH.SEP+1);
        }
      }
    }
    it.lines=it.nets.map((net,i)=>{
      const info={};
      const [eA,eB]=it.ends;
      let pts,A,B;
      if(eA.junction&&eB.junction)return null;
      if(eA.junction||eB.junction){
        const jE=eA.junction?eA:eB,rE=eA.junction?eB:eA;
        const P=lanePt(rE,i);
        pts=P.dx!==0?[[P.x,P.y],[jE.x,P.y],[jE.x,jE.y]]:[[P.x,P.y],[P.x,jE.y],[jE.x,jE.y]];
        if(eA.junction)pts.reverse();
        A=eA.junction?{x:jE.x,y:jE.y}:P;B=eA.junction?P:{x:jE.x,y:jE.y};
      } else {
        A=lanePt(eA,i);B=lanePt(eB,i);
        pts=schRoute(A,B,i,n,m,i===mid?info:null,baseOv,eA.closer||0,eB.closer||0);
        if(info.orient)it.mid=info;
      }
      return{net,pts,A,B,eA,eB};
    }).filter(Boolean);
  });
  return{boxes,boxOf,items};
}

// Order the cables along one side of a box so they don't cross each other:
// cables coming from the near side of the box sit on the outside of the
// stack, cables from further away sit closer to the middle ("staircase").
// Cables the user dragged are placed where they were dropped.
// Sketch each cable's Z-route for a given order along the side and count how
// often they cross; swap neighbours while that lowers the count, so a cable
// from further away trades places with a closer one instead of crossing it.
// How far each cable's vertical run is pulled toward the box so that cables
// arriving from the same direction nest like a staircase instead of crossing.
// Lc = lane centres in order along the side, Sa = where each cable comes from
// (same axis). Cables whose source lies beyond their lane in the + direction
// are nested so later lanes sit closer; the mirror image for the - direction.
function schCloser(Lc,Sa){
  const n=Lc.length,out=new Array(n).fill(0),tol=SCH.LANE;
  let r=0;for(let j=0;j<n;j++)if(Sa[j]>Lc[j]+tol)out[j]=(r++)*SCH.GSEP;
  r=0;for(let j=n-1;j>=0;j--)if(Sa[j]<Lc[j]-tol)out[j]=(r++)*SCH.GSEP;
  return out;
}
function schUncross(nat,vert,c,z,Et){
  const n=nat.length;
  if(n<2||nat.some(g=>!g.e.S))return;
  const F=p=>vert?{x:p.x,y:p.y}:{x:p.y,y:p.x};            // into the frame where the side is vertical
  const len=vert?z.h:z.w,start0=vert?c.y-z.h/2:c.x-z.w/2;
  const seg=(a,b,c2,d)=>{                                 // proper crossing of two axis-aligned segments
    const o=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
    const d1=o(a,b,c2),d2=o(a,b,d),d3=o(c2,d,a),d4=o(c2,d,b);
    return d1*d2<0&&d3*d4<0;
  };
  const cost=order=>{
    let total=0;order.forEach((g,gi)=>{total+=(g.it.nets.length-1)*SCH.LANE+(gi?SCH.GROUP:0);});
    let pos=(len-total)/2,routes=[];
    const Lcs=[],Sas=[];
    order.forEach(g=>{Lcs.push(start0+pos+((g.it.nets.length-1)*SCH.LANE)/2);pos+=(g.it.nets.length-1)*SCH.LANE+SCH.GROUP;Sas.push(F(g.e.S).y);});
    const clo=schCloser(Lcs,Sas);
    order.forEach((g,gi)=>{
      const Lc=Lcs[gi];
      const S=F(g.e.S),xm=(S.x+Et)/2+Math.sign(Et-S.x)*clo[gi];
      routes.push([[{x:S.x,y:S.y},{x:xm,y:S.y}],[{x:xm,y:S.y},{x:xm,y:Lc}],[{x:xm,y:Lc},{x:Et,y:Lc}]]);
    });
    let k=0;
    for(let i=0;i<routes.length;i++)for(let j=i+1;j<routes.length;j++)
      routes[i].forEach(a=>routes[j].forEach(b=>{if(seg(a[0],a[1],b[0],b[1]))k++;}));
    return k;
  };
  let best=cost(nat);
  for(let pass=0;pass<n*n&&best>0;pass++){
    let improved=false;
    for(let j=0;j<n-1;j++){
      const t=nat.slice();[t[j],t[j+1]]=[t[j+1],t[j]];
      const cst=cost(t);
      if(cst<best){best=cst;t.forEach((g,i)=>nat[i]=g);improved=true;}
    }
    if(!improved)break;
  }
}

function schOrderGroups(list,edge,vert,c,z){
  const edgeCoord=vert?(edge==='right'?c.x+z.w/2:c.x-z.w/2):(edge==='bottom'?c.y+z.h/2:c.y-z.h/2);
  const side=g=>(vert?g.e.other.y<c.y:g.e.other.x<c.x)?0:1;
  const dist=g=>vert?Math.abs(g.e.other.x-edgeCoord):Math.abs(g.e.other.y-edgeCoord);
  const along=g=>vert?g.e.other.y:g.e.other.x;
  const nat=list.filter(g=>!g.e.ov),man=list.filter(g=>g.e.ov);
  nat.sort((p,q)=>(side(p)-side(q))||(side(p)===0?dist(p)-dist(q):dist(q)-dist(p))||(along(p)-along(q)));
  schUncross(nat,vert,c,z,edgeCoord);
  if(man.length){
    // where would each natural group sit if laid out alone? merge by that
    let total=0;nat.forEach((g,gi)=>{total+=(g.it.nets.length-1)*SCH.LANE+(gi?SCH.GROUP:0);});
    const start=(vert?c.y-z.h/2:c.x-z.w/2)+((vert?z.h:z.w)-total)/2;
    let pos=0;
    nat.forEach(g=>{g.key=start+pos+((g.it.nets.length-1)*SCH.LANE)/2;pos+=(g.it.nets.length-1)*SCH.LANE+SCH.GROUP;});
    man.forEach(g=>{g.key=g.e.ov.pos;});
    list.length=0;
    nat.concat(man).sort((p,q)=>p.key-q.key).forEach(g=>list.push(g));
  } else {
    list.length=0;nat.forEach(g=>list.push(g));
  }
}

// Pick where a bundle turns so that none of its three runs
// (out of A, across, into B) touches a box in `obs`. Works in a frame where
// both cable ends exit horizontally. Falls back to `pref` if nothing is clear.
function schPickMid(A,B,obs,pref,lo,hi,hy,hx){
  const M=6;
  const rects=obs.map(r=>({x1:r.x-M,x2:r.x+r.w+M,y1:r.y-M,y2:r.y+r.h+M}));
  const hit=(x1,x2,y1,y2)=>rects.some(r=>x1<r.x2&&x2>r.x1&&y1<r.y2&&y2>r.y1);
  const ya=Math.min(A.y,B.y),yb=Math.max(A.y,B.y);
  const ok=x=>!hit(Math.min(A.x,x),Math.max(A.x,x),A.y-hy,A.y+hy)
           &&!hit(Math.min(B.x,x),Math.max(B.x,x),B.y-hy,B.y+hy)
           &&!hit(x-hx,x+hx,ya,yb);
  if(pref>=lo&&pref<=hi&&ok(pref))return pref;
  const cand=[lo,hi,(lo+hi)/2];
  rects.forEach(r=>{cand.push(r.x1-1-hx,r.x2+1+hx);});
  const valid=cand.filter(x=>x>=lo&&x<=hi&&ok(x));
  if(!valid.length)return pref;
  valid.sort((p,q)=>Math.abs(p-pref)-Math.abs(q-pref));
  return valid[0];
}

// ── orthogonal routing ──
function schRoute(A,B,i,n,m,info,baseOv,cA,cB){
  const S=SCH.STUB,SEP=SCH.SEP;
  const hA=A.dx!==0,hB=B.dx!==0;
  if(hA&&hB)return schRouteHH(A,B,i,n,m,info,false,baseOv,cA,cB);
  if(!hA&&!hB){
    const T=p=>({x:p.y,y:p.x,dx:p.dy,dy:p.dx});
    const pts=schRouteHH(T(A),T(B),i,n,m,info,true,baseOv,cA,cB);
    return pts.map(p=>[p[1],p[0]]);
  }
  // one horizontal exit, one vertical exit: a single elbow when it fits
  const L=(H,V)=>{
    if((V.x-H.x)*H.dx>S/2&&(H.y-V.y)*V.dy>S/2)return[[H.x,H.y],[V.x,H.y],[V.x,V.y]];
    const hx=H.x+H.dx*S,vy=V.y+V.dy*S;
    return[[H.x,H.y],[hx,H.y],[hx,vy],[V.x,vy],[V.x,V.y]];
  };
  return hA?L(A,B):L(B,A).reverse();
}
function schRouteHH(A,B,i,n,m,info,swap,baseOv,cA,cB){
  const S=SCH.STUB,SEP=SCH.SEP;
  const dir=(B.y-A.y)>=0?1:-1,sgnX=(B.x-A.x)>=0?1:-1;
  const rec=(orient,pos,base,lo,hi,cmin,cmax)=>{if(info){info.orient=swap?(orient==='v'?'h':'v'):orient;info.pos=pos;info.base=base;info.lo=lo;info.hi=hi;info.cmin=cmin;info.cmax=cmax;}};
  const facing=(A.dx===1&&B.dx===-1&&B.x-A.x>S/2)||(A.dx===-1&&B.dx===1&&A.x-B.x>S/2);
  if(facing){
    // The vertical run always stays in the gap between the two boxes
    const lo=Math.min(A.x,B.x)+6,hi=Math.max(A.x,B.x)-6;
    const st=Math.min(SEP,(hi-lo)/(n+1));
    const half=((n-1)/2)*st;
    const base=((baseOv!=null)?baseOv:(A.x+B.x)/2)+sgnX*((cB||0)-(cA||0));
    const cmin=lo+half,cmax=hi-half;
    const c0=Math.min(cmax,Math.max(cmin,base+m));
    const xm=c0+(dir>0?-1:1)*sgnX*(i-(n-1)/2)*st;
    rec('v',c0,base,Math.min(A.y,B.y),Math.max(A.y,B.y),cmin,cmax);
    return[[A.x,A.y],[xm,A.y],[xm,B.y],[B.x,B.y]];
  }
  if(A.dx===B.dx){
    const ext=A.dx>0?Math.max(A.x,B.x):Math.min(A.x,B.x);
    const stag=(dir>0?(n-1-i):i)*SEP;
    const base=ext+A.dx*(S+stag),xo=base+m;
    rec('v',xo,base,Math.min(A.y,B.y),Math.max(A.y,B.y));
    return[[A.x,A.y],[xo,A.y],[xo,B.y],[B.x,B.y]];
  }
  // opposite sides but the boxes are the wrong way round: go round via a middle row
  const xa=A.x+A.dx*(S+i*SEP),xb=B.x+B.dx*(S+i*SEP);
  const base=(A.y+B.y)/2+(i-(n-1)/2)*SEP,ym=base+m;
  rec('h',ym,base,Math.min(xa,xb),Math.max(xa,xb));
  return[[A.x,A.y],[xa,A.y],[xa,ym],[xb,ym],[xb,B.y],[B.x,B.y]];
}

// ── drawing ──
function schLineColor(name){return name==='none'?'#9aa3ad':(WHX[name]||'#9aa3ad');}
function drawSchematic(sc){
  schLay=schBuildLayout(sc);
  // keep boxes from sitting on each other (labels + wires need room)
  if(schSettle(schLay)){schLay=schBuildLayout(sc);save();}
  const L=schLay,k=cam.scale;
  const poly=(pts)=>{ctx.beginPath();pts.forEach((p,j)=>{const s=w2s(p[0],p[1]);j?ctx.lineTo(s.x,s.y):ctx.moveTo(s.x,s.y);});ctx.stroke();};
  // systems
  L.boxes.forEach(b=>{
    const sp=w2s(b.x,b.y);
    ctx.save();
    ctx.fillStyle=/board/i.test(b.sys.name||'')?'#e3f4e1':'#fff';
    ctx.fillRect(sp.x,sp.y,b.w*k,b.h*k);
    ctx.strokeStyle='#334155';ctx.lineWidth=1.5*k;ctx.strokeRect(sp.x,sp.y,b.w*k,b.h*k);
    ctx.fillStyle='#1a1a2e';ctx.font=`500 ${13*k}px -apple-system,sans-serif`;
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText(b.sys.name,sp.x+b.w*k/2,sp.y+b.h*k/2);
    ctx.restore();
  });
  // wires
  L.items.forEach(it=>it.lines.forEach(ln=>{
    ctx.save();
    ctx.lineJoin='miter';ctx.lineCap='butt';
    // Same look as the channel wires in Harness View: plain colour line, no border
    ctx.strokeStyle=schLineColor(ln.net.color);ctx.lineWidth=1.5*k;poly(ln.pts);
    const st=WSTRIPE[ln.net.color];
    if(st){ctx.strokeStyle=st;ctx.setLineDash([14*k,14*k]);poly(ln.pts);ctx.setLineDash([]);}
    ctx.restore();
  }));
  // Net names: decided per cable, never half on one end and half on the other.
  // Both ends if every name fits at both; otherwise the one end where they fit.
  L.items.forEach(it=>{
    const named=it.lines.filter(l=>l.net.name);
    if(!named.length)return;
    ctx.save();ctx.font=`600 ${8.5*k}px -apple-system,sans-serif`;
    const maxW=Math.max(...named.map(l=>ctx.measureText(l.net.name).width))+12*k;
    ctx.restore();
    const lead=pts=>{ // straight run from the start of the line, in screen px
      let len=0,dx0=null,dy0=null;
      for(let j=1;j<pts.length;j++){
        const dx=Math.sign(pts[j][0]-pts[j-1][0]),dy=Math.sign(pts[j][1]-pts[j-1][1]);
        if(dx===0&&dy===0)continue;
        if(dx0===null){dx0=dx;dy0=dy;}
        if(dx!==dx0||dy!==dy0)break;
        len+=Math.hypot(pts[j][0]-pts[j-1][0],pts[j][1]-pts[j-1][1]);
      }
      return len*k;
    };
    const hasA=named.every(l=>l.A&&l.A.dx!==undefined),hasB=named.every(l=>l.B&&l.B.dx!==undefined);
    const leadA=hasA?Math.min(...named.map(l=>lead(l.pts))):-1;
    const leadB=hasB?Math.min(...named.map(l=>lead(l.pts.slice().reverse()))):-1;
    // On a straight run both ends share the same stretch of wire, so both
    // sets of names only fit when it is at least two names long
    const total=Math.min(...named.map(l=>{let t=0;for(let j=1;j<l.pts.length;j++)t+=Math.hypot(l.pts[j][0]-l.pts[j-1][0],l.pts[j][1]-l.pts[j-1][1]);return t;}))*k;
    const straight=leadA>=0&&Math.abs(leadA-total)<1;
    const fitA=leadA>=maxW,fitB=leadB>=maxW;
    let showA=fitA,showB=fitB;
    if(straight&&fitA&&fitB&&total<2*maxW){showB=false;} // too close: one side only
    if(!showA&&!showB){ if(leadA>=leadB)showA=hasA;else showB=hasB; } // too tight: still just one side
    named.forEach(l=>{
      if(showA)schLabel(l.pts,l.net.name,l.A,k);
      if(showB)schLabel(l.pts.slice().reverse(),l.net.name,l.B,k);
    });
  });
  // splice junctions
  const drawn=new Set();
  L.items.forEach(it=>it.ends.forEach(e=>{
    if(!e.junction||drawn.has(e.conn.id))return;drawn.add(e.conn.id);
    const s=w2s(e.x,e.y);ctx.fillStyle='#334155';ctx.fillRect(s.x-4*k,s.y-4*k,8*k,8*k);
  }));
}
// Draw a net name just outside a box, along the first segment of the line
function schLabel(pts,text,P,k){
  if(!P||P.dx===undefined||(P.dx===0&&P.dy===0))return;
  const a=pts[0];
  ctx.save();
  ctx.font=`600 ${8.5*k}px -apple-system,sans-serif`;
  ctx.fillStyle='#334155';ctx.textBaseline='alphabetic'; // letters sit on the wire
  const s=w2s(a[0],a[1]);
  if(P.dx!==0){
    ctx.textAlign=P.dx>0?'left':'right';
    ctx.fillText(text,s.x+P.dx*5*k,s.y-1.1*k);
  } else {
    ctx.translate(s.x,s.y+P.dy*5*k);
    ctx.rotate(P.dy>0?Math.PI/2:-Math.PI/2);
    ctx.textAlign='left';
    ctx.fillText(text,0,-1.1*k);
  }
  ctx.restore();
}

// ── collisions between schematic boxes ──
function schProxies(L){return L.boxes.map(b=>({id:b.id,x:b.x,y:b.y,w:b.w,h:b.h,sys:b.sys}));}
function schWriteBack(list){
  let changed=false;
  list.forEach(p=>{
    const cx=p.x+p.w/2,cy=p.y+p.h/2;
    if(Math.abs(cx-p.sys.sch.cx)>0.001||Math.abs(cy-p.sys.sch.cy)>0.001){p.sys.sch.cx=cx;p.sys.sch.cy=cy;changed=true;}
  });
  return changed;
}
function schSettle(L){
  const list=schProxies(L);
  list.forEach(p=>pushBoxes(p,0,0,list));
  return schWriteBack(list);
}

// bounds for fitView
function viewBoxes(sc){
  if(viewMode==='schematic'){
    const L=schBuildLayout(sc);
    return L.boxes.map(b=>({id:b.sys.id,x:b.x,y:b.y,w:b.w,h:b.h}));
  }
  return sc.systems;
}

// ── interaction ──
function schHitBox(wx,wy){
  if(!schLay)return null;
  for(let j=schLay.boxes.length-1;j>=0;j--){
    const b=schLay.boxes[j];
    if(wx>=b.x&&wx<=b.x+b.w&&wy>=b.y&&wy<=b.y+b.h)return b;
  }
  return null;
}
function schHitMid(wx,wy){
  if(!schLay)return null;
  const tol=7/cam.scale;
  for(const it of schLay.items){
    const m=it.mid;if(!m)continue;
    const n=it.nets.length,half=((n-1)/2)*SCH.LANE+tol;
    if(m.orient==='v'){
      if(Math.abs(wx-m.pos)<=tol+(n-1)*SCH.SEP&&wy>=m.lo-tol&&wy<=m.hi+tol)return it;
    } else {
      if(Math.abs(wy-m.pos)<=tol+(n-1)*SCH.SEP&&wx>=m.lo-tol&&wx<=m.hi+tol)return it;
    }
  }
  return null;
}
// The short stub of a cable right next to its box: dragging it moves the cable
// along (or round to another side of) that box
function schHitEnd(wx,wy){
  if(!schLay)return null;
  const tol=5;
  for(const it of schLay.items){
    for(let k=0;k<2;k++){
      const e=it.ends[k];
      if(e.junction||!e.box)continue;
      const b=e.box,ext=(it.nets.length-1)*SCH.LANE,a0=e.lane0-tol,a1=e.lane0+ext+tol,R=SCH.STUB;
      let hit=false;
      if(e.edge==='right')hit=wx>=b.x+b.w-1&&wx<=b.x+b.w+R&&wy>=a0&&wy<=a1;
      else if(e.edge==='left')hit=wx<=b.x+1&&wx>=b.x-R&&wy>=a0&&wy<=a1;
      else if(e.edge==='bottom')hit=wy>=b.y+b.h-1&&wy<=b.y+b.h+R&&wx>=a0&&wx<=a1;
      else hit=wy<=b.y+1&&wy>=b.y-R&&wx>=a0&&wx<=a1;
      if(hit)return{it,k};
    }
  }
  return null;
}
function schSetEnd(wire,k,edge,pos){
  const sch=wire.sch||{};
  const ends=sch.ends?sch.ends.slice():[null,null];
  ends[k]=edge?{edge,pos}:null;
  wire.sch={...sch,ends};
}
function schOnMD(e){
  hideCtx();
  const r=cv.getBoundingClientRect();
  const sx=e.clientX-r.left,sy=e.clientY-r.top,w=s2w(sx,sy);
  if(e.button===1||(e.button===0&&e.altKey)){panSt={on:true,sx,sy,cx:cam.x,cy:cam.y};cv.style.cursor='grabbing';return;}
  if(e.button!==0)return;
  const endHit=schHitEnd(w.x,w.y);
  if(endHit){
    if(!ST.isLoggedIn){reqAuth(()=>{});return;}
    drag={on:true,target:endHit.it.wire,isSchEnd:true,k:endHit.k,sysId:endHit.it.ends[endHit.k].sys.id};
    cv.style.cursor='grabbing';return;
  }
  const mid=schHitMid(w.x,w.y);
  if(mid){
    if(!ST.isLoggedIn){reqAuth(()=>{});return;}
    const o=mid.mid.orient;
    drag={on:true,target:mid.wire,isSchWire:true,orient:o,startM:(mid.wire.sch&&mid.wire.sch.m)||0,start:o==='v'?w.x:w.y,mid:mid.mid};
    cv.style.cursor='grabbing';return;
  }
  const b=schHitBox(w.x,w.y);
  if(b){
    if(!ST.isLoggedIn){reqAuth(()=>{});return;}
    drag={on:true,target:b.sys,isSchSys:true,ox:w.x-b.sys.sch.cx,oy:w.y-b.sys.sch.cy};
    cv.style.cursor='grabbing';return;
  }
  panSt={on:true,sx,sy,cx:cam.x,cy:cam.y};cv.style.cursor='grabbing';
}
// returns true when it handled the move
function schOnMM(e){
  const r=cv.getBoundingClientRect();
  const sx=e.clientX-r.left,sy=e.clientY-r.top;
  if(panSt.on){cam.x=panSt.cx+(sx-panSt.sx);cam.y=panSt.cy+(sy-panSt.sy);redraw();return true;}
  const w=s2w(sx,sy);
  if(drag.on&&drag.isSchWire){
    const cur=drag.orient==='v'?w.x:w.y;
    // keep the bundle inside the gap between the two boxes
    let nm=drag.startM+(cur-drag.start);
    const md=drag.mid;
    if(md&&md.cmin!==undefined)nm=Math.min(md.cmax-md.base,Math.max(md.cmin-md.base,nm));
    drag.target.sch={...(drag.target.sch||{}),m:nm};
    redraw();return true;
  }
  if(drag.on&&drag.isSchEnd){
    const b=schLay&&schLay.boxOf.get(drag.sysId);
    if(b){
      const dx=w.x-(b.x+b.w/2),dy=w.y-(b.y+b.h/2);
      const edge=(Math.abs(dx)/b.w>=Math.abs(dy)/b.h)?(dx>=0?'right':'left'):(dy>=0?'bottom':'top');
      const pos=(edge==='left'||edge==='right')?w.y:w.x;
      schSetEnd(drag.target,drag.k,edge,pos);
      redraw();
    }
    return true;
  }
  if(drag.on&&drag.isSchSys){
    const sys=drag.target;
    const nx=w.x-drag.ox,ny=w.y-drag.oy;
    const sc=scope();
    const ocx=sys.sch.cx,ocy=sys.sch.cy;
    sys.sch.cx=nx;sys.sch.cy=ny;
    schLay=schBuildLayout(sc);
    // Clip into line: when this box's cable lanes are nearly level with the
    // lanes on the box at the other end, snap so they meet dead straight
    // (no tiny step in the wire)
    const snap=schSnapDelta(sys);
    if(snap.dx||snap.dy){sys.sch.cx+=snap.dx;sys.sch.cy+=snap.dy;schLay=schBuildLayout(sc);}
    const mvx=sys.sch.cx-ocx,mvy=sys.sch.cy-ocy;
    const list=schProxies(schLay);
    const me=list.find(p=>p.sys===sys);
    if(me){pushBoxes(me,mvx,mvy,list);schWriteBack(list.filter(p=>p!==me));}
    redraw();return true;
  }
  if(drag.on)return true;
  // hover cursor
  if(schHitEnd(w.x,w.y)){cv.style.cursor='grab';return true;}
  const mid=schHitMid(w.x,w.y);
  cv.style.cursor=mid?(mid.mid.orient==='v'?'ew-resize':'ns-resize'):'default';
  return true;
}
function schOnDbl(e){
  const r=cv.getBoundingClientRect();
  const w=s2w(e.clientX-r.left,e.clientY-r.top);
  const endHit=schHitEnd(w.x,w.y);
  if(endHit){reqAuth(()=>{schSetEnd(endHit.it.wire,endHit.k,null);save();redraw();});return;} // back to automatic
  const mid=schHitMid(w.x,w.y);
  if(mid){reqAuth(()=>{mid.wire.sch={...(mid.wire.sch||{}),m:0};save();redraw();});return;} // reset the bend
  const b=schHitBox(w.x,w.y);
  if(b)enterSubsystem(b.sys);
}

// How far to shift `sys` so its lanes line up with those of the boxes it is
// cabled to (only when already within SNAP units of lining up)
const SCH_SNAP=14;
function schSnapDelta(sys){
  let bx=null,by=null;
  schLay.items.forEach(it=>{
    const [a,b]=it.ends;
    if(!a.sys||!b.sys||(a.sys!==sys&&b.sys!==sys))return;
    const me=a.sys===sys?a:b,ot=a.sys===sys?b:a;
    if(me.lane0===undefined||ot.lane0===undefined)return;
    const meVert=(me.edge==='left'||me.edge==='right'),otVert=(ot.edge==='left'||ot.edge==='right');
    if(meVert!==otVert)return;
    const d=ot.lane0-me.lane0;
    if(Math.abs(d)>=SCH_SNAP)return;
    if(meVert){if(by===null||Math.abs(d)<Math.abs(by))by=d;}
    else{if(bx===null||Math.abs(d)<Math.abs(bx))bx=d;}
  });
  return{dx:bx||0,dy:by||0};
}

// ── Harness / Schematic toggle ──
function updateViewBtn(){
  const b=document.getElementById('view-toggle');
  if(b)b.textContent=viewMode==='schematic'?'Harness View':'Schematic View';
}
function toggleView(){
  setSelMode(false);
  rememberView();
  viewMode=viewMode==='schematic'?'harness':'schematic';
  hoverConnId=null;schLay=null;drag={on:false};panSt={on:false};
  updateViewBtn();
  fitView();
}
