'use strict';
const Published=(()=>{
 const E=typeof Engine==='undefined'?require('./engine.js'):Engine;
 const P=typeof Pair==='undefined'?require('./pair.js'):Pair;
 const F=typeof Feed==='undefined'?require('./feed.js'):Feed;
 const url='https://raw.githubusercontent.com/Koosh0610/power-monitor/daily/monitor.json';
 function hydrate(history){
  for(const [d,h] of Object.entries(history)){
   P.check(E.day(d)===d&&typeof h.m==='string');
   const v=P.unpack(h.m);
   P.check(v.length===2016&&v.every(Number.isFinite));
   h.p=Array.from({length:96},(_,i)=>Math.round(v[i*21]*140000)/100)
  }
  return history
 }
 function open(p){
  P.check(p.version==='pair-01'&&p.context.gridFields?.length>10&&p.benchmark?.length===3);
  const c=p.context;c.grid={};c.state={};c.scada={};
  hydrate(c.history);return F.parseBundle(p)
 }
 async function load(){
  const r=await fetch('model/regional-v1.json.gz',{credentials:'omit',signal:AbortSignal.timeout(75000)});
  if(!r.ok)throw Error('Model unavailable');
  const body=await r.arrayBuffer();
  const stream=new Blob([body]).stream();
  const compressed=new Uint8Array(body)[0]===31;
  const json=await new Response(compressed?stream.pipeThrough(new DecompressionStream('gzip')):stream).json();
  return open(json)
 }
 function validate(board){
  P.check(board?.version==='pair-01'&&Number.isFinite(Date.parse(board.checked)));
  for(const [d,r] of Object.entries(board.runs)){
   P.check(E.day(d)===d&&F.onTime(d,r.fetched)&&r.curve.length===96);
   P.check(r.curve.every(q=>q.length===6&&q.every(Number.isFinite)&&q[0]>=0&&q[0]<=10000));
   if(r.score)P.check(['mae','rmse','bias','baseline','actualMean'].every(k=>Number.isFinite(r.score[k])))
  }
  return board
 }
 async function read(){
  const res=await fetch(url+'?minute='+Math.floor(Date.now()/60000),{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Error('Shared record unavailable');
  return validate(await res.json())
 }
 function sync(p,board){
  if(!board||p?.version!=='pair-01')return;
  Object.assign(p.context.history,hydrate(board.history||{}))
 }
 function score(curve,actual,prior){
  const diff=curve.map(([v],i)=>(v-actual[i])/10);
  return {mae:E.mean(diff.map(Math.abs)),rmse:Math.sqrt(E.mean(diff.map(v=>v*v))),bias:E.mean(diff),
   baseline:E.mean(prior.map((v,i)=>Math.abs(v-actual[i])/10)),actualMean:E.mean(actual)}
 }
 return {open,load,read,validate,sync,score}
})();
if(typeof module!=='undefined')module.exports=Published;
