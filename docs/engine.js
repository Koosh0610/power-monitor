/* 96-block India DAM forecast engine. Internal units: INR/MWh, MW and IST. */
'use strict';
const Engine=(()=>{
const step=86400000, years=365.25, count=96;
const day=(d,n=0)=>new Date(Date.parse(d+'T00:00:00Z')+n*step).toISOString().slice(0,10);
const nowIST=(t=Date.now())=>new Date(t+19800000).toISOString();
const dateIST=(t=Date.now())=>nowIST(t).slice(0,10);
const hm=i=>String(Math.floor(i/4)).padStart(2,'0')+':'+String((i%4)*15).padStart(2,'0');
const fmt=d=>d.split('-').reverse().join('-');
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const median=a=>{let b=[...a].sort((x,y)=>x-y);return (b[(b.length-1)>>1]+b[b.length>>1])/2};
const cap=v=>Math.min(10000,Math.max(0,v));
const ratio=(x,y)=>x/Math.max(1,y);
const assert=(v,msg)=>{if(!v)throw new Error(msg)};
const sites=[[28.61,77.21],[19.08,72.88],[22.57,88.36],[13.08,80.27],[17.39,78.49],[26.85,80.95],[27.54,71.92],[23.24,69.67],[14.1,77.28],[8.26,77.56]];
const fields=['temperature_2m','relative_humidity_2m','wind_speed_80m','shortwave_radiation'].map(k=>k+'_previous_day3');
function urls(D){
 const end=day(D,-1);
 const iex=(m,n)=>'https://www.iexindia.com/api/v1/'+m+'/market-snapshot?interval=ONE_FOURTH_HOUR&fromDate='+fmt(day(D,-n))+'&toDate='+fmt(end);
 return {dam:iex('dam',28),rtm:iex('rtm',2),wx:'https://previous-runs-api.open-meteo.com/v1/forecast?latitude='+sites.map(a=>a[0]).join(',')+'&longitude='+sites.map(a=>a[1]).join(',')+'&models=gfs_seamless&hourly='+fields.join(',')+'&start_date='+day(D,-2)+'&end_date='+D+'&wind_speed_unit=ms&timezone=GMT',actual:iex('dam',1).replaceAll(fmt(end),fmt(D))};
}
function parseMarket(json){
 assert(json.statusCode===200&&Array.isArray(json.data),'Market feed unavailable');
 const out={};
 for(const r of json.data){
  const ds=r.date.split('-').reverse().join('-'), period=r.period.replaceAll(' ','');
  const ix=Number(period.slice(0,2))*4+Number(period.slice(3,5))/15;
  assert(day(ds)===ds&&Number.isInteger(ix)&&ix>=0&&ix<96&&period===hm(ix)+'-'+hm(ix+1),'Unknown delivery block');
  const vals=['mcp','purchase_bid','sell_bid','mcv'].map(k=>{
   const v=r[k];assert((typeof v==='number'||typeof v==='string'&&v.trim())&&Number.isFinite(+v)&&+v>=0,'Missing market observation');return +v});
  if(!out[ds])out[ds]=Array(96).fill(null);
  assert(!out[ds][ix],'Duplicate market block');
  out[ds][ix]=vals;
 }
 return out;
}
function parseWeather(D,json){
 assert(Array.isArray(json)&&json.length===sites.length,'Incomplete weather coverage');
 json.forEach((z,i)=>{
  assert(z.utc_offset_seconds===0&&Math.abs(z.latitude-sites[i][0])<.65&&Math.abs(z.longitude-sites[i][1])<.65,'Weather location mismatch');
  assert(z.hourly.time.length===72&&z.hourly.time.every((t,k)=>t===new Date(Date.parse(day(D,-2)+'T00:00:00Z')+3600000*k).toISOString().slice(0,16)),'Weather clock mismatch');
  for(const j of i<6?[0,1]:[2,3])assert(z.hourly_units[fields[j]]===['°C','%','m/s','W/m²'][j],'Weather units changed');
 });
 function make(n){
  return Array.from({length:96},(_,i)=>{
   let h=(n+2)*24-5.5+(i+.5)/4,j=Math.floor(h),w=h-j;
   function read(site,f){
    const x=site.hourly[fields[f]];
    assert(Number.isFinite(x[j])&&Number.isFinite(x[j+1]),'Missing weather observation');
    return f===3?x[j+1]:x[j]*(1-w)+x[j+1]*w;
   }
   const ts=json.slice(0,6).map(z=>read(z,0)), rh=json.slice(0,6).map(z=>read(z,1));
   const wind=json.slice(6).map(z=>read(z,2)),sun=json.slice(6).map(z=>read(z,3));
   return [mean(ts),mean(ts.map(t=>Math.max(0,t-24))),mean(rh),mean(wind),mean(sun),...ts,mean(wind.slice(0,2)),mean(wind.slice(2)),mean(sun.slice(0,2)),mean(sun.slice(2))].map(v=>+v.toFixed(4));
  });
 }
 return {[day(D,-1)]:make(-1),[D]:make(0)};
}
function validDay(v,n=96){return v?.length===96&&Array.from({length:n},(_,i)=>v[i]).every(a=>Array.isArray(a)&&a.length===4&&a.every(f=>Number.isFinite(f)&&f>=0))}
function prepare(D,dam,rtm,wx){
 const days=Array.from({length:28},(_,i)=>dam[day(D,-1-i)]);
 // Only prices are consumed beyond the first week. Never synthesize bids or volumes.
 const priceDay=x=>x?.length===96&&Array.from(x).every(a=>Array.isArray(a)&&a.length===1&&Number.isFinite(a[0])&&a[0]>=0&&a[0]<=10000);
 assert(days.every((x,i)=>validDay(x)||(i>=7&&priceDay(x))),'Need 28 complete DAM days');
 const d1=days[0],rt1=rtm?.[day(D,-1)],rt2=rtm?.[day(D,-2)];
 const hasR=validDay(rt1,32)&&validDay(rt2), w=wx?.[D],pw=wx?.[day(D,-1)];
 const hasW=w?.length===96&&pw?.length===96;
 const pr=a=>ratio(a[1]-a[2],a[1]+a[2]),prices=d=>d.map(a=>a[0]);
 const old=prices(d1), oldMean=mean(old),week=[0,1,2,3,4,5,6];
 const stamp=new Date(D+'T00:00:00Z'),weekday=(stamp.getUTCDay()+6)%7,yearDay=1+(stamp-Date.UTC(stamp.getUTCFullYear(),0,1))/step;
 const near=(v,i,delta)=>v[Math.max(0,Math.min(95,i+delta))];
 const spread=hasR?rt1.slice(0,32).map((r,i)=>r[0]-old[i]):[];
 const pday=mean(d1.map(pr)), capShare=mean(old.map(p=>+(p===10000)));
 const rows=old.map((p,i)=>{
  const now=d1[i],k=pr(now),lag=n=>days[n-1][i],v7=week.map(n=>days[n][i][0]);
  const slots=days.map(a=>a[i][0]),wm=median([7,14,21,28].map(n=>lag(n)[0]));
  const around=[-2,-1,0,1,2].map(n=>near(old,i,n));
  const f=[i+1,weekday,stamp.getUTCMonth()+1,yearDay,Math.cos(yearDay/years*6.283),Math.sin(yearDay/years*6.283),+(weekday===6),+(weekday===5)-+(weekday===0),
   p,lag(2)[0],lag(7)[0],lag(14)[0],mean(v7),oldMean,p-lag(2)[0],...[-4,-1,1,4].map(n=>near(old,i,n)),
   ...[1,2,7].flatMap(n=>{const a=lag(n);return [a[1],a[2],a[3],a[1]-a[2],pr(a)]}),
   median(v7),wm,p-wm,Math.min(...around),Math.max(...around),p-oldMean,mean(around),near(old,i,2)-near(old,i,-2),
   mean(slots.map(q=>+(q===10000))),mean(v7.map(q=>+(q===10000))),capShare,mean(around.map(q=>+(q>=9900))),
   ratio(now[3],now[1]),ratio(now[3],now[2]),now[1]-now[3],now[2]-now[3],k-pr(lag(2)),k-pr(lag(7)),pday,pr(near(d1,i,2))-pr(near(d1,i,-2))];
  if(hasR){
    const a=i<32?rt1:rt2,ref=i<32?d1:days[1],r=a[i],l=i<32?0:32,h=i<32?31:95;
    const pool=fn=>mean([-2,-1,0,1,2].map(q=>{let j=Math.min(h,Math.max(l,q+i));return fn(a[j],ref[j])}));
    f.push(r[0],rt2[i][0],r[0]-ref[i][0],mean(spread),mean(spread.slice(-4)),rt1[31][0],pr(r),pool(pr),pool((x,b)=>x[0]-b[0]),pool(x=>ratio(x[1]-x[3],x[1])),pool(x=>ratio(x[2]-x[3],x[2])),pool((x,b)=>pr(x)-pr(b)),ratio(pool(x=>x[3]),pool((x,b)=>b[3])));
  }
  if(hasW){
    const a=w[i],prev=pw[i];
    f.push(...a,...a.map((x,k)=>Number.isFinite(x)&&Number.isFinite(prev[k])?x-prev[k]:null));
  }
  return f;
 });
 return {rows,old,hasR,hasW:!!hasW};
}
// A compact numerical LightGBM evaluator, reading only arrays of split thresholds and leaf values.
function predict(tree,x){
 let i=0;
 for(let step=0;step<80;step++){
   if(i<0)return tree[1][-1-i];
   const [col,t,left,right,defaultLeft]=tree[0][i];
   i=(Number.isFinite(x[col])?x[col]<=t:defaultLeft)?left:right;
 }
 throw Error('Invalid decision path');
}
function point(net,x,price,quantiles){
    const pred=k=>net[k].reduce((y,t)=>y+predict(t,x),0);
    const prob=1/(1+Math.exp(-pred('prob')));
    const q=quantiles.map((v,k)=>cap(price+pred('q'+k))).sort((a,b)=>a-b);
    function value(level){
      if(level>=1-prob)return 10000;
      let v=level/(1-prob),i=quantiles.findIndex(p=>p>=v);
      if(i===-1)return q.at(-1);if(!i)return q[0];
      let f=(v-quantiles[i-1])/(quantiles[i]-quantiles[i-1]);
      return q[i-1]+f*(q[i]-q[i-1]);
    }
    return [value(.5),value(.1),value(.9),prob];
}
function run(D,dam,rtm,wx,pack){
 const {old,rows,hasR,hasW}=prepare(D,dam,rtm,wx);
 const kind=pack?(hasR&&hasW?'full':'dam'):'reference';
 const net=pack?.models[kind];
 const curve=rows.map((x,i)=>{
    const price=old[i];
    if(!net){
      let point=median([price,dam[day(D,-2)][i][0],dam[day(D,-7)][i][0]]);
      return [point,null,null,null];
    }
    return point(net,x,price,pack.quantiles);
 });
 assert(curve.every(a=>Number.isFinite(a[0])),'Invalid forecast');
 return {kind,curve,previous:old};
}
return {point,day,hm,dateIST,nowIST,parseWeather,parseMarket,urls,prepare,run,validDay,sites,mean,median};
})();
if(typeof module!=='undefined')module.exports=Engine;
