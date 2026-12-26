// Separate, rolling display data. Never write a late result to daily/monitor.json.
'use strict';
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const E=require('../docs/engine.js'),C=require('../docs/race.js'),F=require('../docs/feed.js');
const {weights}=require('./race.cjs'),{build}=require('./recent.cjs');
const output='docs/recent.json';
const cutoff=d=>E.day(d,-1)+'T10:00:00+05:30';
const due=(d,r,now)=>Date.parse(now)>Date.parse(cutoff(d))&&!C.eligible(d,r);
function previous(d,r){
 const q=r?.preview;
 if(!C.preview(d,q)||!Array.isArray(r.curve)||r.curve.length!==96||
    !r.curve.every(row=>Array.isArray(row)&&row.length===6&&row.every(Number.isFinite))||
    ![r.load,r.wind,r.solar].every(Number.isFinite))return;
 return {curve:r.curve,load:r.load,wind:r.wind,solar:r.solar,
  preview:{id:q.id,type:q.type,fetched:q.fetched,v2:q.v2,v3:q.v3}}
}
async function prepare(file){
 const now=new Date().toISOString(),jobs=[],replays={},inputs={};
 let runs={};
 try{
  const old=await F.getURL('https://koosh0610.github.io/power-monitor/recent.json?at='+Date.now());
  for(let n=-5;n<=1;n++){
   const d=E.day(E.dateIST(),n),saved=previous(d,old.replays?.[d]);
   if(saved)replays[d]=saved
  }
 }catch(e){console.warn('Could not load previous previews',e.message)}
 const fresh=await build((d,rows,board)=>{
  runs=board?.runs||{};
  if(due(d,runs[d],now)&&!replays[d])inputs[d]=rows.map(x=>Array.from(x))
 }).catch(e=>{console.warn('Recent market data unavailable',e.message);return {}});
 for(const d of Object.keys(fresh).sort().reverse()){
  if(!replays[d]||C.eligible(d,runs[d]))replays[d]=fresh[d];
  if(inputs[d])jobs.push({delivery:d,rows:inputs[d]})
 }
 if(!Object.keys(replays).length)throw Error('No recent curves available');
 fs.writeFileSync(output,JSON.stringify({checked:now,replays}));
 // Only historical, on-time corrections are eligible. Keep the inputs off Pages.
 if(jobs.length)fs.writeFileSync(file,JSON.stringify({jobs,runs}));
 console.log('Recent dates',Object.keys(replays),'Pending comparisons',jobs.map(x=>x.delivery))
}
function infer(p,job,result,runs){
 const d=job.delivery;
 if(d!==result.delivery||!C.vector(result.kumo))throw Error('Invalid Kumo result');
 // A replay must never learn from errors settled after its original issue window.
 const {v2,v3}=C.infer(p,job.rows,d,result.kumo,runs,cutoff(d));
 return {v2,v3}
}
async function finish(file){
 const read=f=>JSON.parse(fs.readFileSync(f)),{jobs,runs}=read(file),data=read(output),p=weights();
 const input=path.join(path.dirname(file),'one.json'),result=path.join(path.dirname(file),'one-result.json');
 for(const job of jobs){
  const d=job.delivery;
  fs.writeFileSync(input,JSON.stringify(job));
  execFileSync('python',['tools/kumo.py',input,result],{stdio:'inherit',timeout:150000});
  const prices=infer(p,job,read(result),runs);
  const fetched=new Date().toISOString();
  let type='Replay';
  if(d===E.day(E.dateIST(),1)){
   try{
    const response=await F.getURL(E.urls(d).actual);
    if(E.parseMarket(response)&&response.data.length===0)type='Late preview'
   }catch{console.warn('Cannot verify auction timing, labelling as replay')}
  }
  const preview={...prices,id:C.id,type,fetched};
  if(!C.preview(d,preview))throw Error('Invalid preview');
  data.replays[d].preview=preview;
  console.log(d,type,fetched,'96 blocks per model')
 }
 data.checked=new Date().toISOString();
 fs.writeFileSync(output,JSON.stringify(data))
}
if(require.main===module)(process.argv[2]==='prepare'?prepare:finish)(process.argv[3]).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={due,previous,infer};
