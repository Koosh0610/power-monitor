'use strict';
const fs=require('node:fs'), zlib=require('node:zlib'), assert=require('node:assert/strict');
const C=require('../docs/race.js'),E=require('../docs/engine.js'),F=require('../docs/feed.js'),P=require('../docs/pair.js');
const weights=()=>C.open(JSON.parse(zlib.gunzipSync(fs.readFileSync('docs/model/challengers-v1.json.gz'))));
function same(v,r){return v.length===96&&v.every((a,i)=>a.every((x,k)=>Math.abs(x-r[i][k])<1e-6))}
function candidate(board,data,pack){
 const {D,actual,errors,pairRows}=data,r=board.runs[D];
 if(!r||r.race||r.score||!pairRows||!F.onTime(D,r.fetched)||!F.onTime(D,data.fetched)||!actual||errors?.actual||actual[D]?.some(Boolean))return;
 if(!same(P.infer(pack,pairRows).curve,r.curve))throw Error('Different v1 inputs on retry');
 return {delivery:D,rows:pairRows.map(x=>Array.from(x)),checked:data.fetched}
}
function seal(board,query,result,p,actual,now){
 const d=query.delivery,run=board.runs[d];
 if(!run||run.race||run.score||result.delivery!==d||!C.vector(result.kumo)||!actual||actual[d]?.some(Boolean))return false;
 const race=C.infer(p,query.rows,d,result.kumo,board.runs,now());
 race.fetched=now();
 if(!F.onTime(d,query.checked)||!C.eligible(d,{...run,race})||Date.parse(race.fetched)<Date.parse(query.checked))return false;
 run.race=race;
 return true
}
async function main(){
 const [file,input,output]=process.argv.slice(2),read=name=>JSON.parse(fs.readFileSync(name));
 const board=read(file),q=read(input),result=read(output),now=()=>new Date().toISOString();
 assert(F.onTime(q.delivery,now()),'Missed issue window');
 const actual=E.parseMarket(await F.getURL(E.urls(q.delivery).actual));
 assert(seal(board,q,result,weights(),actual,now),'No eligible matched forecast');
 board.checked=board.runs[q.delivery].race.fetched;
 fs.writeFileSync(file,JSON.stringify(board));
 console.log('Gridline v1 / v2 / v3 locked',q.delivery,board.checked)
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={weights,candidate,seal};
