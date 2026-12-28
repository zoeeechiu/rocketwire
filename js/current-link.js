// ═══════════════════════════════════════════════════════
// SYSTEM CURRENT DRAW ↔ WIRE CURRENT
// For a system with ONE connector, its "Maximum current draw" and the current
// of the wire on it are the same thing: changing either changes the other.
// With several connectors there is no telling how the draw is split, so
// neither side touches the other and the user enters each wire's current.
// Boards are left out (they pass current on to several systems).
// On a wire between two such systems either draw may apply: the last edit
// wins, and editing the wire updates whichever system it was in step with.
// ═══════════════════════════════════════════════════════
function isBoardSys(s){return /board/i.test(s?.name||'');}
// Typed draw ("2.5", "500 mA", "2-3 A") → amps, highest number; null if none
function sysDraw(s){
  const n=specNums(s.maxCurrent);
  const v=n.length?Math.max(...n):0;
  return v>0?+v.toFixed(6):null;
}
function hasOneConnector(sys,sc){return sc.connectors.filter(c=>c.systemId===sys.id).length===1;}
// Systems at the ends of a wire whose draw is linked to it
function wireLoads(w,sc){
  const ids=[w.fromConn,w.toConn].map(id=>sc.connectors.find(c=>c.id===id)?.systemId).filter(Boolean);
  return [...new Set(ids)].map(id=>sc.systems.find(s=>s.id===id)).filter(s=>s&&!isBoardSys(s)&&hasOneConnector(s,sc));
}
function pushDrawToWires(sys,sc){
  if(isBoardSys(sys))return;
  const d=sysDraw(sys);
  sc.wires.forEach(w=>{if(wireLoads(w,sc).includes(sys))w.current=d;});
}
function setWireCurrent(w,val,sc){
  const n=parseFloat(val),old=w.current||null;
  const amps=n>0?n:null;
  const loads=wireLoads(w,sc);
  const linked=loads.length===1?loads:loads.filter(s=>old!==null&&sysDraw(s)===old);
  w.current=amps;
  linked.forEach(s=>{
    if(sysDraw(s)!==amps){if(amps)s.maxCurrent=String(amps);else delete s.maxCurrent;}
    pushDrawToWires(s,sc);
  });
  if(typeof refreshSysPanel==='function')refreshSysPanel();
}
// Wires that have no current yet (just drawn, spliced, or older than this
// feature) take the draw of the system they feed, if it is linked. Returns true if any changed.
function fillWireCurrents(){
  if(!navStack[0])return false;
  let changed=false;
  harnessScopes().forEach(sc=>(sc.wires||[]).forEach(w=>{
    if(w.current)return;
    const d=Math.max(0,...wireLoads(w,sc).map(s=>sysDraw(s)||0));
    if(d>0){w.current=d;changed=true;}
  }));
  return changed;
}
// A connector was moved from one system to another (already updated on `conn`)
function relinkMovedConn(conn,from,sc){
  // It was the only connector there, so its wires carried that system's draw
  const old=from&&!isBoardSys(from)&&!sc.connectors.some(c=>c.systemId===from.id)?sysDraw(from):null;
  const to=sc.systems.find(s=>s.id===conn.systemId);
  sc.wires.filter(w=>w.fromConn===conn.id||w.toConn===conn.id).forEach(w=>{
    const d=to&&wireLoads(w,sc).includes(to)?sysDraw(to):null;
    if(d)w.current=d;
    else if(old&&w.current===old)w.current=null;
  });
}
