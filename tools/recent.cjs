// Generate short-lived Gridline replays using public inputs. Never write to the issue record.
const fs=require('node:fs'),E=require('../docs/engine.js'),L=require('../docs/live.js'),F=require('../docs/feed.js'),R=require('../docs/regional.js'),D=require('../docs/features.js'),P=require('../docs/pair.js'),U=require('../docs/public.js');
const {weights}=require('./daily.cjs');
const {day}=E;
const days=(n,end)=>Array.from({length:n},(_,i)=>day(end,i+1-n));
const iso=d=>d.split('-').reverse().join('-');
function extend(u,extra){
 const url=new URL(u);url.searchParams.set('start_date',day(url.searchParams.get('start_date'),-extra));return url.href
}
function clipWeather(data,d){
 return data.map(s=>{
  const j=s.hourly.time.indexOf(day(d,-2)+'T00:00');if(j<0)throw Error('Weather date missing');
  return {...s,hourly:Object.fromEntries(Object.entries(s.hourly).map(([k,a])=>[k,a.slice(j,j+72)]))}
 })
}
async function build(collect=()=>{}){
 const T=E.dateIST(),end=day(T,1),dates=days(7,end),pack=weights(),c=pack.context,out={};
 let board;
 try{board=await U.read();U.sync(pack,board)}catch{console.warn('No recent matching state')}
 const base='https://raw.githubusercontent.com/Deducinnamoroll/Grid-Sentinel/main/Dataset/';
 const grid=await Promise.all(['study1_daily','study3_states','study2_scada'].map(async k=>{
  const r=await fetch(base+k+'.csv',{signal:AbortSignal.timeout(40000)});if(!r.ok)throw Error('Grid reports unavailable');return r.text()
 }));
 for(const d of dates.slice().reverse()){
  try{Object.assign(c,L.parse(grid,c,d));break}catch{}
 }
 if(!Object.keys(c.grid).length)throw Error('No matching grid report');
 const u=E.urls(end),rt=new URL(u.rtm);
 rt.searchParams.set('fromDate',iso(day(end,-8)));
 const [older,latest,real,meteo]=await Promise.all([E.urls(dates[0]).dam,u.dam,rt.href,extend(u.wx,6)].map(x=>F.getURL(x)));
 const dam={...E.parseMarket(older),...E.parseMarket(latest)},rtm=E.parseMarket(real),raw={};
 for(const [k,url] of Object.entries(R.urls(end,c)))raw[k]=await F.getURL(extend(url,6));
 for(const date of dates){
  try{
   const wx=E.parseWeather(date,clipWeather(meteo,date));
   const {rows,history}=D.make({D:date,dam,rtm,wx},c,raw);
   if(!c.history[date])c.history[date]=history;
   const {curve}=P.infer(pack,rows);
   const [load,wind,solar]=Array.from(rows[0].slice(113,116));
   collect(date,rows,board);
   out[date]={curve:curve.map(q=>q.map(v=>+v.toFixed(6))),load,wind,solar};
  }catch(e){console.warn('Replay unavailable',date,e.message)}
 }
 return out
}
module.exports={build};
if(require.main===module)build().then(replays=>{
 console.log('Recent Gridline replays',Object.keys(replays));fs.writeFileSync('docs/recent.json',JSON.stringify({checked:new Date().toISOString(),replays}))
}).catch(e=>{console.warn('Optional replays unavailable',e.message)})
