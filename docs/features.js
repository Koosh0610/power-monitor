/* Assemble the 146 discovery inputs in their original column order, without delivery prices. */
'use strict';
const Discovery=(()=>{
const E=typeof Engine==='undefined'?require('./engine.js'):Engine;
const R=typeof Regional==='undefined'?require('./regional.js'):Regional;
const P=typeof Pair==='undefined'?require('./pair.js'):Pair;
const {day,mean,median}=E,{check}=P;
const list=(n,f)=>Array.from({length:n},(_,i)=>f(i)),slots=f=>list(96,f),clamp=(x,l,h)=>Math.min(h,Math.max(l,x));
const ratio=(x,y)=>x/Math.max(1,y),pressure=a=>ratio(a[1]-a[2],a[1]+a[2]);
function sd(a){const m=mean(a);return Math.sqrt(mean(a.map(v=>(v-m)**2)))}
const cache=new WeakMap();
function unpack(x){
 if(!cache.has(x))cache.set(x,typeof x.m==='string'?P.unpack(x.m):x.m);
 return cache.get(x)
}
function make(o,c,raw){
 const {D,dam,rtm,wx}=o;
 const A=E.prepare(D,dam,rtm,wx);check(A.hasR&&A.hasW);
 const z=R.run(D,c,raw),date=n=>day(D,-n),d=n=>dam[date(n)],r=n=>rtm[date(n)];
 const prev=A.old,prevMean=mean(prev),prev2=d(2).map(v=>v[0]),prevPressure=d(1).map(pressure);
 const bmean=mean(d(1).map(v=>v[3])),pct=mean(prev.map(v=>+(v===10000))),gap=mean(prevPressure);
 const vals=prev.slice(72,88),eve=mean(vals)-mean(prev.slice(40,56));
 const wk=R.weekday(D),yr=R.yearDay(D),month=+D.slice(5,7),angle=2*Math.PI*(yr-81)/365.25;
 const flag=(key='in',age=0)=>+c.holidays[key].includes(date(age));
 const hol=flag(),after=flag('in',1),before=flag('in',-1);
 const share=mean(['MH','GJ','RJ','DL','UP','TN','KA','WB','MP','TG','AP','PB'].map(k=>flag(k)));
 const noon=12-(9.87*Math.sin(2*angle)-7.53*Math.cos(angle)-1.5*Math.sin(angle))/60;
 const lat=23*Math.PI/180,dec=23.44*Math.PI/180*Math.sin(angle),half=Math.acos(-Math.tan(lat)*Math.tan(dec))*12/Math.PI;
 const hist=list(300,i=>c.history[date(i+1)]);
 check(hist.every(a=>a&&a.p.length===96&&unpack(a).length===2016));
 const costs=hist.slice(0,180).map((h,j)=>({j,cost:mean(prev.map((v,i)=>Math.abs(v-h.p[i])))+(j%7===6?0:300)})).sort((a,b)=>a.cost-b.cost).slice(0,7);
 const next=(a,i)=>a===0?prev[i]:hist[a-1].p[i];
 const early=r(1).slice(0,32).map(a=>a[0]),spread=early.map((v,i)=>v-prev[i]);
 const rt=[early[31],mean(early.slice(-4)),mean(early),mean(early.slice(-4))-mean(early.slice(-8,-4)),
  mean(spread.slice(-4)),mean(spread),mean(early.map(v=>+(v>=10000)))];
 const mem=new Float32Array(96*21);
 const rows=slots(i=>{
  const lag=n=>d(n)[i],pr=n=>pressure(lag(n)),pos=k=>clamp(i+k,0,95),near=k=>prev[pos(k)];
  const p=prev[i],b=lag(1)[1],s=lag(1)[2],v=lag(1)[3],k=pr(1),t=(i+.5)/4;
  const trail=list(28,j=>lag(j+1)[0]),w=trail.slice(0,7),weekly=median([trail[6],trail[13],trail[20],trail[27]]);
  const around=list(5,n=>near(n-2)),ramp=near(2)-near(-2),age=f=>{const n=trail.findIndex(f);return n<0?29:n+1};
  const price7=mean(w.map(v=>+(v===10000))),weekend=+(wk===5)-+(wk===0);
  const solar=Math.max(0,Math.sin(lat)*Math.sin(dec)+Math.cos(lat)*Math.cos(dec)*Math.cos((t-noon)*Math.PI/12));
  const analog=costs.map(({j})=>next(j,i));
  const a=wx[D][i],old=wx[date(1)][i],temps=a.slice(5,11);
  const base=[i+1,wk,month,yr,p,trail[1],trail[6],mean(w),prevMean,p-trail[1],...[-4,-1,1,4].map(near),
   ...[1,2,7].flatMap(n=>[...lag(n).slice(1),lag(n)[1]-lag(n)[2]]),
   +(wk===6),weekend,hol,share,after,before,hol-after,solar,noon+half-t,t-noon+half,Math.sin(angle),Math.cos(angle),
   median(w),weekly,p-weekly,trail[13],sd(w),sd(trail),mean(w.slice(0,3))-mean(w.slice(3)),p-prevMean,prevMean-mean(prev2),ramp,
   near(2)+near(-2)-2*p,Math.min(...around),Math.max(...around),Math.min(...prev),Math.max(...prev),eve,age(x=>x===10000),age(x=>x<10000),
   price7,mean(trail.map(v=>+(v===10000))),mean(around.map(v=>+(v>=9900))),pct,10000-p,pct-mean(prev2.map(v=>+(v===10000))),
   ratio(v,b),ratio(v,s),b-v,s-v,k,k-pr(2),k-pr(7),prevPressure[pos(2)]-prevPressure[pos(-2)],gap,d(1)[pos(2)][3]-d(1)[pos(-2)][3],
   ratio(v,bmean),ratio(b,lag(2)[1]),ratio(s,lag(2)[2]),k-mean(list(7,j=>pr(j+1))),+(p>=9900)*ratio(b-v,v),b+s-2*v,
   median(analog),median(costs.map(({j})=>next(j,i)-hist[j].p[i])),sd(analog),mean(analog.map(x=>+(x===10000))),
   ...temps,a[0],a[1],mean(temps.map(t=>Math.max(0,18-t))),...a.slice(2,5),...a.slice(11),...list(5,j=>a[j]-old[j]),
   ...rt,r(2)[i][0],r(2)[i][0]-trail[1],2,...z.rows[i]];
  check(base.length===129);
  const q=i<32?1:2,rtmDay=r(q),damDay=d(q);
  const pool=f=>mean(list(5,l=>{const j=clamp(i+l-2,q===1?0:32,q===1?31:95);return f(rtmDay[j],damDay[j])}));
  const market=[pool(pressure),pool(v=>ratio(v[1]-v[3],v[1])),pool(v=>ratio(v[2]-v[3],v[2])),
    pool((v,y)=>v[0]-y[0]),pool(pressure)-pool((v,y)=>pressure(y)),ratio(pool(v=>v[3]),pool((v,y)=>y[3]))];
  const bal=z.balance[i],stress=z.stress[i];
  const fields=[p/1400,mean(around)/2300,k*4,gap*5,rt[5]/1500,price7*1.3,ramp/5000,weekend*1.3,+(wk===6)*1.4,(hol-after)*1.1,
    share*2,stress,z.changes[0][i]/2,z.changes[1][i]/180,solar*1.7,pressure(rtmDay[i])*2,clamp(rtmDay[i][0]-damDay[i][0],-4000,4000)/3000,
    bal[0]/10,bal[1]/20,bal[2]/36,bal[3]/20];
  mem.set(fields,i*21);
  const hits=hist.map((h,j)=>{
   const matrix=unpack(h);let cost=(j+1)/160;
   for(let k=i*21;k<(i+1)*21;k++)cost+=Math.abs(mem[k]-matrix[k]);
   return {cost,price:next(j,i),delta:next(j,i)-h.p[i]}
  }).sort((a,b)=>a.cost-b.cost).slice(0,15);
  const vote=median(hits.map(v=>v.delta)),weights=hits.map(v=>Math.exp(-.6*(v.cost-hits[0].cost)));
  const weighted=f=>mean(hits.map((v,j)=>f(v)*weights[j]))/mean(weights);
  const memory=[vote,weighted(v=>clamp(v.delta,-2500,2500)),median(hits.map(v=>v.price))-p,weighted(v=>+(v.price===10000)),
   weighted(v=>Math.abs(v.delta-vote)),mean(hits.map(v=>v.cost))];
  return Float32Array.from([...base,...memory,...market,stress,...bal])
 });
 const history={...z.history,m:mem,p:prev};
 return {rows,history}
}
return {make}
})();
if(typeof module!=='undefined')module.exports=Discovery;
