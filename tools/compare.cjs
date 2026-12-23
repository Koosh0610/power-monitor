/* Optional comparative display. No inputs from this module enter a Gridline forecast. */
'use strict';
const E=require('../docs/engine.js');
const base='https://power.arborum.ai/markets/api/';
const fs=require('node:fs');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function get(path){
 const r=await fetch(base+path,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('HTTP '+r.status);
 return r.json()
}
function extract(date,data){
 if(data?.date!==date||data.sample||!Number.isFinite(Date.parse(data.forecast_at))||!Array.isArray(data.blocks)||data.blocks.length!==96)throw Error('Invalid delivery or issue date');
 const curve=data.blocks.map((r,i)=>{
  if(r.block!==i+1||r.start!==E.hm(i)||r.end!==E.hm(i+1)||!Number.isFinite(r.forecast)||r.forecast<0||r.forecast>10000)throw Error('Invalid block');
  return Math.round(r.forecast*100)/100
 });
 return {curve,issued:new Date(data.forecast_at).toISOString()}
}
async function read(today,fetcher=get,pause=500){
 const info=await fetcher('days');
 if(info?.today!==today||info.sample!==false||!Array.isArray(info.days))throw Error('No current public index');
 const dates=info.days.filter(d=>['open','today','next'].includes(d.state)&&/^\d{4}-\d\d-\d\d$/.test(d.date)&&d.date>=E.day(today,-5)&&d.date<=E.day(today,1));
 const result={};
 for(const {date} of dates.slice(-7)){
  if(pause)await sleep(pause);
  try{result[date]=extract(date,await fetcher('dam?date='+date))}
  catch(e){console.warn('Skipping unavailable date',date,e.message);if(/^HTTP (401|403|429)/.test(e.message))break}
 }
 return result
}
async function main(){
 const today=E.dateIST();let prices={};
 try{prices=await read(today)}catch(e){console.warn('External comparison unavailable',e.message)}
 console.log('Public DAM comparison',Object.keys(prices));
 fs.writeFileSync('docs/comparison.json',JSON.stringify({checked:new Date().toISOString(),prices}))
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={extract,read};
