// ═══════════════════════════════════════════════════════
// SYSTEM CURRENT DRAW ↔ WIRE CURRENT
// A system's "Maximum current draw" and the current of every wire connected
// to it are kept the same: changing either changes the other. Boards are left
// out (they pass current on to several systems).
// On a wire between two non-board systems either draw may apply: the last edit
// wins, and editing the wire updates whichever system it was in step with.
// ═══════════════════════════════════════════════════════
function isBoardSys(s){return /board/i.test(s?.name||'');}
// Typed draw ("2.5", "500 mA", "2-3 A") → amps, highest number; null if none
function sysDraw(s){
  const n=specNums(s.maxCurrent);
  const v=n.length?Math.max(...n):0;
  return v>0?+v.toFixed(6):null;
}
// Non-board systems at the two ends of a wire
function wireLoads(w,sc){
  const ids=[w.fromConn,w.toConn].map(id=>sc.connectors.find(c=>c.id===id)?.systemId).filter(Boolean);
  return [...new Set(ids)].map(id=>sc.systems.find(s=>s.id===id)).filter(s=>s&&!isBoardSys(s));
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
// feature) take the draw of the system they feed. Returns true if any changed.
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
// A connector was moved from one system to another: its wires follow the new one
function relinkMovedConn(conn,from,sc){
  const to=sc.systems.find(s=>s.id===conn.systemId);
  sc.wires.filter(w=>w.fromConn===conn.id||w.toConn===conn.id).forEach(w=>{
    const d=to&&!isBoardSys(to)?sysDraw(to):null;
    if(d)w.current=d;
    else if(from&&!isBoardSys(from)&&w.current&&w.current===sysDraw(from))w.current=null;
  });
}
