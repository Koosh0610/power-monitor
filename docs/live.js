/* Fetch delayed grid vintages only when needed. Retain historical inputs in IndexedDB. */
'use strict';
const Live=(()=>{
 const E=typeof Engine==='undefined'?require('./engine.js'):Engine;
 const R=typeof Regional==='undefined'?require('./regional.js'):Regional;
 const A=typeof Discovery==='undefined'?require('./features.js'):Discovery;
 const F=typeof Feed==='undefined'?require('./feed.js'):Feed;
 const base='https://raw.githubusercontent.com/Deducinnamoroll/Grid-Sentinel/main/Dataset/';
 const reports=['study1_daily','study3_states','study2_scada'];
 const {day}=E;
 function table(text,first,last,apply){
  const rows=text.trim().split(/\r?\n/),header=rows.shift().replace(/^\uFEFF/,'').split(',');
  if(header[0]!=='date')throw Error('Grid schema changed');
  for(const line of rows){
   const d=line.slice(0,10);
   if(d<first||d>last)continue;
   if(!/^\d{4}-\d\d-\d\d$/.test(d)||day(d)!==d)throw Error('Grid date');
   const values=line.split(',');
   if(values.length!==header.length)throw Error('Grid column count');
   const get=k=>values[header.indexOf(k)];
   const number=k=>get(k)?.trim()&&Number.isFinite(+get(k))?+get(k):null;
   apply(d,get,number)
  }
 }
 function parse(files,c,D){
  const last=day(D,-3),grid={},state={},scada={};
  const fields=c.gridFields||Object.keys(Object.values(c.grid).at(-1));
  table(files[0],day(D,-390),last,(d,get,num)=>{
   if(grid[d])throw Error('Duplicate report');
   grid[d]=Object.fromEntries(fields.map(k=>[k,num(k)]))
  });
  table(files[1],day(D,-60),last,(d,get,num)=>{
   const s=get('state');if(!c.states.includes(s))return;
   state[d]??={};if(s in state[d])throw Error('Duplicate state');
   state[d][s]=num('energy_met_mu')
  });
  table(files[2],day(D,-30),last,(d,get,num)=>{
   const t=get('time'),i=Number(t.slice(0,2))*4+Number(t.slice(3,5))/15;
   if(!Number.isInteger(i)||i<0||i>=96||E.hm(i)!==t)throw Error('Telemetry clock');
   scada[d]??=Array(96).fill(null);if(scada[d][i])throw Error('Duplicate telemetry');
   scada[d][i]=[num('wind_mw'),num('solar_mw')]
  });
  for(const d in scada)if(!scada[d].every(v=>v&&v.every(Number.isFinite)))delete scada[d];
  if(!grid[last]||!state[last]||!scada[last]||!c.states.every(s=>state[last][s]>0)||
   !fields.every(k=>['wind_gen_er_mu','wind_gen_ner_mu'].includes(k)||Number.isFinite(grid[last][k])))throw Error('Grid reports incomplete');
  return {grid,state,scada}
 }
 async function request(name){
  const res=await fetch(base+name+'.csv',{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(45000)});
  if(!res.ok)throw Error('Grid response');return res.text()
 }
 const wxCache=new Map();
 async function weather(D,c){
  if(wxCache.has(D))return wxCache.get(D);
  const inputs=await Promise.all(Object.entries(R.urls(D,c)).map(async ([key,url])=>[key,await F.getURL(url)]));
  const raw=Object.fromEntries(inputs);
  if(wxCache.size>4)wxCache.clear();
  wxCache.set(D,raw);return raw
 }
 function history(h){
  const m=btoa(String.fromCharCode(...new Uint8Array(h.m.buffer)));
  return {...h,m}
 }
 function save(db,items){
  if(!db)return;
  try{const tx=db.transaction('pack','readwrite');tx.objectStore('pack').put(items,'daily-pair-01')}catch{}
 }
 async function restore(db,model){
  if(!db||model?.version!=='pair-01')return;
  const saved=await new Promise(resolve=>{
    const q=db.transaction('pack').objectStore('pack').get('daily-pair-01');
    q.onsuccess=()=>resolve(q.result);q.onerror=()=>resolve(null)
  });
  if(saved){
   for(const [d,h] of Object.entries(saved))if(!model.context.history[d]&&/^\d{4}-\d\d-\d\d$/.test(d))model.context.history[d]=h
  }
 }
 async function extend(o,model,db){
  const {D}=o,c=model.context,last=day(D,-3);
  if(!o.dam||!o.wx||!o.rtm)throw Error('Required market or weather data unavailable');
  if(!c.grid[last]||!c.state[last]||!c.scada[last]){
   let files=[await request(reports[0])];
   if(!files[0].includes('\n'+last+','))throw Error('Waiting for daily grid report');
   files.push(...await Promise.all(reports.slice(1).map(request)));
   Object.assign(c,parse(files,c,D))
  }
  let gap=0;
  while(!c.history[day(D,-1-gap)]&&gap<15)gap++;
  if(gap>=15)throw Error('Refresh historical context');
  const keep=()=>save(db,Object.fromEntries(Object.entries(c.history).filter(([d,h])=>d>=day(D,-301)&&h.collected)));
  for(let i=gap;i>=0;i--){
   const d=day(D,-i),data=i?await F.load(d):o;
   const raw=await weather(d,c);
   try{
    const built=A.make(data,c,raw);
    if(!c.history[d]){
     c.history[d]={...history(built.history),collected:true};keep()
    }
    if(!i){o.pairRows=built.rows;o.regionalTime=new Date().toISOString()}
   }catch(e){wxCache.delete(d);throw e}
  }
 }
 return {extend,restore,parse,weather}
})();
if(typeof module!=='undefined')module.exports=Live;
