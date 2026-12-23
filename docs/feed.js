'use strict';
const Feed=(()=>{
const E=typeof Engine==='undefined'?require('./engine.js'):Engine;
function onTime(D,stamp){
 const t=E.nowIST(Date.parse(stamp));
 return t.slice(0,10)===E.day(D,-1)&&t.slice(11,19)>='08:00:00'&&t.slice(11,23)<='10:00:00.000';
}
const PairEngine=typeof Pair==='undefined'?require('./pair.js'):Pair;
function parseBundle(p){
 if(p?.version==='pair-01'){
  if(p.fallback){if(p.fallback.version!=='grid-01')throw Error('Fallback model');parseBundle(p.fallback)}
  return PairEngine.parse(p)
 }
 if(p?.version!=='grid-01'||!Array.isArray(p.quantiles)||p.quantiles.join()!=[.05,.1,.25,.5,.65,.8,.9,.96,.99].join())throw Error('Select a Gridline model bundle.');
 for(const mode of ['dam','full'])for(const k of ['prob',...p.quantiles.map((_,i)=>'q'+i)]){
  let trees=p.models?.[mode]?.[k];
  if(!Array.isArray(trees)||trees.length!==160)throw Error('Missing trees');
  for(const [nodes,leaves] of trees){
   if(!Array.isArray(leaves)||!Array.isArray(nodes)||nodes.length>96||nodes.length+1!==leaves.length||!leaves.every(Number.isFinite))throw Error('Malformed tree');
   for(let i=0;i<nodes.length;i++){
    let [col,t,l,r,d]=nodes[i];
    if(!Number.isInteger(col)||col<0||col>=(mode==='full'?97:54)||!Number.isFinite(t)||![0,1].includes(d)||![l,r].every(j=>Number.isInteger(j)&&j>=-leaves.length&&j<nodes.length&&(j<0||j>i)))throw Error('Invalid split');
   }
  }
 }
 const valid=a=>Array.isArray(a)&&a.length===96&&a.every(v=>Number.isFinite(v)&&v>=0);
 for(const [D,v] of Object.entries(p.archive||{})){
  if(E.day(D)!==D||v.type!=='Replay'||v.kind!=='full'||!valid(v.actual)||!valid(v.previous)||v.curve?.length!==96||!v.curve.every(r=>Array.isArray(r)&&r.length===4&&r.every(Number.isFinite)))throw Error('Invalid archive');
 }
 return p;
}
async function getURL(url){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),24000);
 try{
  const r=await fetch(url,{signal:controller.signal,credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'});
  if(!r.ok)throw Error('HTTP '+r.status);
  return await r.json();
 }finally{clearTimeout(timer)}
}
async function load(D,fetcher=getURL){
 const u=E.urls(D),o={D,errors:{}};
 await Promise.all(['dam','rtm','wx','actual'].map(async k=>{
  try{const j=await fetcher(u[k]);o[k]=k==='wx'?E.parseWeather(D,j):E.parseMarket(j);o[k+'Time']=new Date().toISOString()}
  catch(e){o.errors[k]=e.message}
 }));
 o.fetched=new Date().toISOString();
 return o;
}
function record(data,pack){
 const {D,dam,rtm,wx,fetched}=data;
 if(!dam)throw Error('No day-ahead feed');
 const pair=pack?.version==='pair-01';
 const prediction=pair&&data.pairRows?PairEngine.infer(pack,data.pairRows):E.run(D,dam,rtm,wx,pair?pack.fallback:pack);
 const actual=E.validDay(data.actual?.[D])?data.actual[D].map(a=>a[0]):null;
 const info=E.prepare(D,dam,rtm,wx);
 const hasR=info.hasR,hasW=info.hasW;
 const complete=hasW&&hasR&&prediction.kind===(pair?'pair':'full');
 const local=E.nowIST(Date.parse(fetched)),tooEarly=local.slice(11,16)<'08:00';
 const type=data.actual?.[D]?.some(Boolean)?'Replay':(onTime(D,fetched)&&complete&&data.actual&&!data.errors?.actual?'Issued':(tooEarly||local.slice(11,16)<'10:00'?'Preview':'Late preview'));
 const aux=hasW?{temp:E.mean(wx[D].map(r=>r[0])),wind:E.mean(wx[D].map(r=>r[3])),sun:Math.max(...wx[D].map(r=>r[4]))}:null;
 return {...prediction,type,actual,fetched,hasW,hasR,aux};
}
function merge(prev,next){
 // Never rewrite a recorded forecast using a later version of its inputs.
 const rank={reference:0,dam:1,full:2,pair:3};
 if(prev?.type==='Issued'||(prev?.type==='Late preview'&&next.type!=='Issued'||prev?.type==='Replay'&&prev.fetched)&&rank[prev.kind]>=rank[next.kind])
   return {...prev,actual:next.actual||prev.actual||null};
 return next;
}
function summary(r){
 const a=r.curve.map(v=>v[0]),lo=Math.min(...a),hi=Math.max(...a);
 const window=Array.from({length:93},(_,i)=>E.mean(a.slice(i,i+4)));
 return {mean:E.mean(a),low:lo,high:hi,minAt:a.indexOf(lo),maxAt:a.indexOf(hi),count:a.filter(v=>v>=9999.995).length,
    minHour:window.indexOf(Math.min(...window)),maxHour:window.indexOf(Math.max(...window)),
    mae:r.actual?E.mean(a.map((v,i)=>Math.abs(v-r.actual[i])))/10:null};
}
return {load,record,merge,summary,parseBundle,getURL,onTime};
})();
if(typeof module!=='undefined')module.exports=Feed;
