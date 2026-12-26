/* India DAM comparison. Price arrays in INR/MWh. No target-day labels in infer(). */
'use strict';
const Race=(()=>{
 const E=typeof Engine==='undefined'?require('./engine.js'):Engine;
 const F=typeof Feed==='undefined'?require('./feed.js'):Feed;
 const P=typeof Pair==='undefined'?require('./pair.js'):Pair;
 const id='dam-01',cap=v=>Math.min(10000,Math.max(0,v));
 const vector=a=>Array.isArray(a)&&a.length===96&&Array.from(a).every(v=>Number.isFinite(v)&&v>=0&&v<=10000);
 const {check}=P;
 function open(p){
  check(p.id===id&&p.through==='2025-06-30');
  for(const name of ['v2','short','long']){
   const trees=p.trees[name];
   check(trees.length===160);
   for(const [nodes,leaves] of trees){
    check(nodes.length<64&&nodes.length+1===leaves.length&&leaves.every(Number.isFinite));
    nodes.forEach(([j,t,l,r],i)=>check(Number.isInteger(j)&&j>=0&&j<(name==='v2'?149:133)&&Number.isFinite(t)&&
      [l,r].every(v=>Number.isInteger(v)&&v>=-leaves.length&&v<nodes.length&&(v<0||v>i))))
   }
  }
  const history=P.unpack(p.pool);check(history.length===792*96*3&&history.every(Number.isFinite));
  return {id,trees:p.trees,history}
 }
 async function load(){
  const r=await fetch('model/challengers-v1.json.gz',{credentials:'omit',signal:AbortSignal.timeout(45000)});
  if(!r.ok)throw Error('Challenger models unavailable');
  const buf=await r.arrayBuffer(),s=new Blob([buf]).stream();
  return open(await new Response(new Uint8Array(buf)[0]===31?s.pipeThrough(new DecompressionStream('gzip')):s).json())
 }
 function tree(trees,x,offset){
  let sum=0;
  for(const [nodes,leaves] of trees){
   let i=0;
   while(i>=0){const [j,t,l,r]=nodes[i];i=x[j]<=t?l:r}
   sum+=leaves[-1-i]
  }
  return cap(offset+sum)
 }
 function predict(p,rows){
  check(rows?.length===96&&rows.every(x=>x.length===146&&x.every(Number.isFinite)));
  const v2=[],short=[],long=[];
  for(const x of rows){
   const offset=cap(x[4]+.25*x[130]),extra=[x[142]*x[66],x[132]*x[142],(10000-x[4])*x[132]];
   const plain=Float32Array.from([...x.slice(0,113),...x.slice(129),...extra]);
   v2.push(tree(p.trees.v2,Float32Array.from([...x,...extra]),offset));
   short.push(tree(p.trees.short,plain,offset));long.push(tree(p.trees.long,plain,offset))
  }
  return {v2,short,long}
 }
 function matches(pool,d,rows){
  // One training record per block from 2023-05-01 through June 2025.
  const first=Date.parse('2023-05-01'),t=Date.parse(d),month=Date.parse(d.slice(0,7)+'-01');
  const offset=((t-first)/86400000)%7;
  const out=Array(96).fill(0);
  for(let b=40;b<96;b++){
   const price=rows[b][4],gap=rows[b][66],hits=[];
   for(let j=offset;j<792&&first+j*86400000<month;j+=7){
    const k=3*(j*96+b);
    hits.push([Math.abs(pool[k]-price)/3283.5099487304688+Math.abs(pool[k+1]-gap)/.4906361810863018,pool[k+2]])
   }
   check(hits.length>=7);
   hits.sort((a,b)=>a[0]-b[0]);
   out[b]=cap(price+E.median(hits.slice(0,7).map(x=>x[1])))
  }
  return out
 }
 function blend({short,long},kumo,match){
  check([short,long,kumo,match].every(vector));
  return short.map((v,i)=>{
   const a=.4*(v+long[i])+.2*kumo[i];
   return cap(i<40?a:.9*a+.1*match[i])
  })
 }
 function group(i,v){
  return 6*[24,40,60,72,88].filter(k=>i>=k).length+[1500,3000,4500,6500,9000].filter(k=>v>=k).length
 }
 function residuals(raw,actual){
  check(vector(raw)&&vector(actual));
  const groups={};
  raw.forEach((v,i)=>(groups[group(i,v)]??=[]).push(actual[i]-v));
  return Object.fromEntries(Object.entries(groups).map(([key,v])=>[key,[v.length,E.median(v)]]))
 }
 function correct(raw,d,runs,stamp){
  const past=[];
  for(let j=1;j<=56;j++){
   const r=runs[E.day(d,-j)]?.race;
   if(r?.id===id&&r.residuals&&Date.parse(r.scored)<=Date.parse(stamp))past.push(r.residuals)
  }
  return raw.map((v,i)=>{
   const k=group(i,v),g=past.map(h=>h[k]).filter(Boolean);
   const adj=g.reduce((s,z)=>s+z[0],0)>=48?Math.max(-200,Math.min(200,E.median(g.map(z=>z[1]))/2)):0;
   return cap(v+adj)
  })
 }
 function infer(p,rows,d,kumo,runs,stamp){
  const trees=predict(p,rows);
  if(!kumo)return {v2:trees.v2};
  const raw=blend(trees,kumo,matches(p.history,d,rows));
  return {id,v2:trees.v2,v3:correct(raw,d,runs,stamp),raw,kumo}
 }
 function preview(d,q){
  if(q?.id!==id||!['Replay','Late preview'].includes(q.type)||!vector(q.v2)||!vector(q.v3))return false;
  const stamp=Date.parse(q.fetched);
  return Number.isFinite(stamp)&&stamp>Date.parse(E.day(d,-1)+'T10:00:00+05:30')&&
   (q.type==='Replay'||E.dateIST(stamp)===E.day(d,-1))
 }
 function eligible(d,r){
  const q=r?.race;
  return q?.id===id&&Number.isFinite(Date.parse(q.fetched))&&Number.isFinite(Date.parse(r.fetched))&&Date.parse(q.fetched)>=Date.parse(r.fetched)&&F.onTime(d,r.fetched)&&F.onTime(d,q.fetched)&&r.curve?.length===96&&
   vector(r.curve.map(a=>a[0]))&&[q.v2,q.v3,q.raw,q.kumo].every(vector)
 }
 // Each quarter-hour has equal weight. A zero clearing price makes MAPE undefined.
 function dayScore(prices,actual){
  if(!vector(prices)||!vector(actual))return null;
  const e=prices.map((v,i)=>(v-actual[i])/10);
  const accuracy=actual.includes(0)?null:100*(1-E.mean(prices.map((v,i)=>Math.abs(v-actual[i])/actual[i])));
  return {accuracy,mae:E.mean(e.map(Math.abs)),bias:E.mean(e),rmse:Math.sqrt(E.mean(e.map(v=>v*v)))}
 }
 function score(r,actual,stamp){
  check(vector(actual));
  const q=r.race;
  if(q.scores)return;
  q.scores=[r.curve.map(a=>a[0]),q.v2,q.v3].map(a=>dayScore(a,actual));
  q.residuals=residuals(q.raw,actual);q.scored=stamp
 }
 function results(runs){
  const eligibleDays=Object.entries(runs).filter(([d,r])=>eligible(d,r)).sort(([a],[b])=>b.localeCompare(a));
  const scored=eligibleDays.filter(([,r])=>r.race.scores?.length===3&&r.race.scores.every(z=>[z.mae,z.bias,z.rmse].every(Number.isFinite)));
  const stats=[0,1,2].map(i=>{
   const rows=scored.map(([,r])=>r.race.scores[i]);
   const wins=scored.filter(([,r])=>r.race.scores.every((v,j)=>i===j||v.mae>r.race.scores[i].mae)).length;
   return rows.length?{mae:E.mean(rows.map(s=>s.mae)),rmse:Math.sqrt(E.mean(rows.map(s=>s.rmse**2))),bias:E.mean(rows.map(s=>s.bias)),wins}:null
  });
  return {eligibleDays,scored,stats}
 }
 return {id,open,load,predict,matches,blend,residuals,correct,infer,vector,preview,eligible,dayScore,score,results}
})();
if(typeof module!=='undefined')module.exports=Race;
