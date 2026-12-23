/* Upstream state load, peak, generation and weather models for the research pair. */
'use strict';
const Regional=(()=>{
const E=typeof Engine==='undefined'?require('./engine.js'):Engine;
const P=typeof Pair==='undefined'?require('./pair.js'):Pair;
const {day,median,mean}=E,{check}=P,sum=a=>a.reduce((s,v)=>s+v,0),clip=(x,l,h)=>Math.min(h,Math.max(l,x));
const each=(n,f)=>Array.from({length:n},(_,i)=>f(i)),blocks=f=>each(96,f),dot=(a,b)=>{check(a.length===b.length);return sum(a.map((v,i)=>v*b[i]))};
const valid=a=>a.filter(Number.isFinite),reg=['nr','wr','sr','er','ner'],pow=(t,s)=>Math.max(t-s,0);
const fields=['temperature_2m','relative_humidity_2m','wind_speed_80m','shortwave_radiation'];
const weekday=D=>(new Date(D+'T00:00:00Z').getUTCDay()+6)%7;
const yearDay=D=>1+(Date.parse(D)-Date.parse(D.slice(0,4)+'-01-01'))/86400000;
function urls(D,c){
 const xy=[...E.sites.slice(0,3),E.sites[5],E.sites[3],E.sites[4],...c.extraSites,...E.sites.slice(6)];
 return Object.fromEntries([['cities',xy.slice(0,6),23,3],['states',xy.slice(6,18),23,3],['sites',xy.slice(18),5,2]].map(([key,coords,n,k])=>{
  const u=new URL(E.urls(D).wx);
  for(const [name,index] of [['latitude',0],['longitude',1]])u.searchParams.set(name,coords.map(a=>a[index]).join(','));
  u.searchParams.set('start_date',day(D,-n));
  if(k===2)u.searchParams.set('hourly','wind_speed_80m_previous_day2,shortwave_radiation_previous_day2');
  return [key,u.href]
 }))
}
function weather(D,c,raw){
 const u=urls(D,c);
 function make(key){
  const a=raw[key],args=new URL(u[key]).searchParams,lat=args.get('latitude').split(','),lon=args.get('longitude').split(',');
  check(a.length===lat.length);
  return a.map((z,i)=>{
   const t=z.hourly.time,start=Date.parse(t[0]+'Z'),lead=key==='sites'?2:3;
   check(z.utc_offset_seconds===0&&Math.abs(z.latitude-lat[i])<.65&&Math.abs(z.longitude-lon[i])<.65);
   check(t.every((v,h)=>Date.parse(v+'Z')===start+h*3600000));
   const a=fields.map((f,j)=>{
    let k=f+'_previous_day'+lead;
    if(j<2&&lead===2)return null;
    check(z.hourly_units[k]===['°C','%','m/s','W/m²'][j]);return z.hourly[k]
   });
   return (age,j)=>blocks(b=>{
    let h=(Date.parse(D)-start)/3600000-age*24-5.5+(b+.5)/4,l=Math.floor(h),v=a[j];
    check(Number.isFinite(v[l])&&Number.isFinite(v[l+1]));
    return j===3?v[l+1]:v[l]+(v[l+1]-v[l])*(h-l)
   })
  })
 }
 const stations=make('cities').concat(make('states')),sites=make('sites');
 const table=each(21,age=>stations.map(get=>{
  const t=get(age,0),rh=get(age,1);
  return {t,rh,temp:mean(t),humid:mean(t.map((v,i)=>pow(v,24)*rh[i]/100)),evening:mean(t.slice(72,88)),max:Math.max(...t),min:Math.min(...t),heat:mean(t.map(v=>pow(18,v))),humidity:mean(rh)}
 }));
 const res={wind:sites.map(s=>s(0,2)),solar:sites.map(s=>s(0,3))};
 const wide={wind:c.resourceOrder.map(i=>mean(stations[i](0,2))),solar:c.resourceOrder.map(i=>mean(stations[i](0,3)))};
 const changes=[2,3].map(j=>{const values=sites.map(s=>[s(0,j),s(1,j)]);return blocks(i=>mean(values.map(([v,y])=>v[i]-y[i]))) });
 return {table,res,wide,changes}
}
function run(D,c,raw){
 const date=a=>day(D,-a),hist=a=>c.history[date(a)],g=a=>c.grid[date(a)],state=(s,a)=>c.state[date(a)]?.[s];
 check(g(3)&&c.state[date(3)]&&c.scada[date(3)]&&D<'2028-12-31');
 const {table,res,wide,changes}=weather(D,c,raw);
 const lag=(n,f,start=3)=>each(n,i=>f(i+start)),avg=(n,f,start=3)=>mean(valid(lag(n,f,start)));
 const weight=(s,a=0)=>avg(28,k=>state(s,k),3+a);
 const city=c.cities.map(s=>weight(s)),priorCity=c.cities.map(s=>weight(s,1));
 const h=(v,a=0)=>+c.holidays[v].includes(date(a)),dow=weekday(D),phi=yearDay(D)*2*Math.PI/365.25;
 const calendar=[...each(7,i=>+(i===dow)),Math.sin(phi),Math.cos(phi),Math.sin(2*phi),Math.cos(2*phi)];
 const stateIndices=reg.map((_,j)=>c.states.map((s,i)=>i).filter(i=>c.regions[i]===j));
 const wh=(inds,a)=>sum(inds.map(i=>weight(c.states[i],a)*h(c.codes[i],a)))/sum(inds.map(i=>weight(c.states[i],a)));
 function wx(s,r,a){
  const j=c.cities.indexOf(s);
  const t=table[a][j>=0?j:[0,1,4,2,2][r]].temp;
  const rh=j>=0?table[a][j].humidity:mean(table[a].slice(0,6).map(v=>v.humidity));
  return [t,pow(t,24),pow(18,t),rh,pow(t,22)*rh/100]
 }
 const demand=c.states.map((s,i)=>{
  function y(a){for(let k=0;k<=5;k++){const v=state(s,a+k);if(v>0)return v}throw Error('Missing state report')}
  let ref=avg(7,y),a=[y(3)/ref-1,y(7)/ref-1,(y(3)-y(4))/ref,ref/avg(7,y,10)-1,y(14)/ref-1].map(v=>clip(v,-.5,.5)*10);
  a.push(...[0,1,-1,3,7].map(t=>2*h(c.codes[i],t)),...calendar);
  const days=each(10,t=>wx(s,c.regions[i],t));
  [4,3,3,15,2].forEach((scale,j)=>{
   for(const value of [days[3][j],days[7][j],avg(7,k=>days[k][j])])a.push(clip((days[0][j]-value)/scale,-4,4))
  });
  return ref*(1+clip(dot([...a,1],c.load[i]),-.45,.45))
 });
 const energy=stateIndices.map((inds,i)=>{
  const values=valid(lag(28,a=>g(a)?.['energy_met_'+reg[i]+'_mu']/sum(inds.map(j=>state(c.states[j],a)??NaN))));
  check(values.length>=20);return sum(inds.map(j=>demand[j]))*clip(median(values),.8,1.5)
 });
 const total=sum(energy);
 const peak=sum(stateIndices.map((inds,i)=>{
  const weather=inds.map(j=>c.cities.indexOf(c.states[j])).filter(j=>j>=0);
  function temp(key,a){const w=weather.map(j=>weight(c.cities[j],a));return dot(w,weather.map(j=>table[a][j][key]))/sum(w)}
  const r=reg[i],ratio=a=>g(a)['evening_peak_demand_'+r+'_mw']*.024/g(a)['energy_met_'+r+'_mu'];
  const base=avg(7,ratio);
  const x=[...calendar,wh(inds,0),wh(inds,3),...['evening','temp','humid','heat','max','min'].map(k=>(temp(k,0)-avg(7,a=>temp(k,a)))/4),
   (temp('evening',0)-temp('temp',0))/3,(ratio(3)-base)/.05,(ratio(7)-base)/.05,(base-avg(7,ratio,10))/.05];
  const [a,b]=c.peak[i];return clip(base+dot(x,a)+b[0],.6,1.8)*energy[i]/24
 }));
 const daily=[],q={},q0={};
 for(const fuel of ['wind','solar']){
  const wind=fuel==='wind',rs=reg.slice(0,wind?3:5),obs=(i,a)=>g(a)?.[fuel+'_gen_'+rs[i]+'_mu'];
  const scale=rs.map((_,i)=>{
   const v=valid(lag(wind?365:35,a=>obs(i,a))).sort((a,b)=>a-b);
   check(v.length>=25);const t=.9*(v.length-1),j=Math.floor(t);return v[j]+(t-j)*(v[Math.ceil(t)]-v[j])
  });
  const power=v=>clip((v**3-27)/1701,0,1);
  const x=res[fuel].flatMap(v=>wind?[mean(v),mean(v.map(power)),mean(v.slice(0,24).concat(v.slice(72)))]:[mean(v),Math.max(...v),mean(v.slice(28,46))]);
  x.push(Math.cos(phi),Math.sin(phi),Math.cos(2*phi),Math.sin(2*phi),...scale.map((v,i)=>obs(i,3)/v),...scale.map((v,i)=>avg(7,a=>obs(i,a))/v));
  function predict(mode,input){
   const [mu,sd,coef,intercept]=c[mode+fuel],z=input.map((v,i)=>(v-mu[i])/sd[i]);
   return scale.map((v,i)=>clip(dot(z,coef[i])+intercept[i],0,1.7)*v)
  }
  const basic=predict('basic',x),ext=predict('wide',x.concat(wide[fuel]));
  daily.push(...ext);
  const corrected=ext.map((v,i)=>Math.max(0,v+.5*avg(21,a=>obs(i,a)-hist(a).wide[(wind?0:3)+i])));
  const normalize=a=>a.map(v=>v/sum(a));
  const past=lag(14,a=>c.scada[date(a)]).filter(Boolean).map(a=>normalize(a.map(v=>Math.max(0,v[wind?0:1])))).filter(a=>a.every(Number.isFinite));
  const clear=normalize(blocks(i=>Math.max(0,Math.cos(Math.PI*((i+.5)/4-12.55)/(12+1.2*Math.sin(phi-81*2*Math.PI/365.25))))**1.5));
  const profile=rs.map((r,j)=>{
   if(j>=3)return clear;
   const arr=j===2?res[fuel].slice(2):[res[fuel][j]];
   const wt=normalize(blocks(i=>mean(arr.map(v=>wind?.05+(v[i]>=25?0:power(v[i])):v[i]))));
   if(!wt.every(Number.isFinite))return clear;
   return wind?wt:normalize(blocks(i=>sum(each(5,k=>wt[clip(i+k-2,0,95)]))))
  });
  function shape(v){
   const a=wind?.25:.1;
   return blocks(i=>4*((1-a)*sum(v)*(past.length>=4?mean(past.map(f=>f[i])):wind?1/96:clear[i])+a*dot(v,profile.map(f=>f[i]))))
  }
  q[fuel]=shape(corrected);q0[fuel]=shape(basic);
  q[fuel+'Total']=sum(corrected);q0[fuel+'Daily']=basic
 }
 const residual=total-q.windTotal-q.solarTotal,report=g(3);
 const delta=reg.map((r,i)=>energy[i]-q0.solarDaily[i]-(q0.windDaily[i]||0)-report['energy_met_'+r+'_mu']+report['solar_gen_'+r+'_mu']+(report['wind_gen_'+r+'_mu']||0));
 const change=residual-report.energy_met_total_mu+report.wind_gen_total_mu+report.solar_gen_total_mu;
 const offset=sum(delta.map(Math.abs))-Math.abs(sum(delta));
 const shape=fn=>{const v=blocks(i=>fn((i+.5)/4)),m=mean(v);return v.map(f=>total/24+(peak-total/24)*(f-m)/(Math.max(...v)-m))};
 const gauss=(h,m,s)=>Math.exp(-.5*((h-m)/s)**2);
 const proxy=shape(t=>gauss(t,19.5,2.2)).map((v,i)=>v-q.wind[i]-q.solar[i]);
 const net=shape(t=>gauss(t,19.5,2)-.94*gauss(t,4,2.75)+.27*gauss(t,10,1.9)).map((v,i)=>v-q0.wind[i]-q0.solar[i]);
 const prev=hist(1),balance=blocks(i=>[net[i]-prev.net[i],mean(net)-mean(prev.net),net[i]-hist(7).net[i],peak-prev.peak]);
 const stress=blocks(()=>0);
 for(let j=0;j<18;j++){
  let slow,fast;const sig=[];
  for(let a=20;a>=0;a--)for(let i=0;i<96;i++){
   const t=table[a][j].t[i],rh=table[a][j].rh[i],humid=t+5/9*(6.112*Math.exp(17.67*t/(t+243.5))*rh/100-10);
   const pressure=pow(humid,32)**1.3+.7*pow(17,t)**1.3;
   fast=pressure+((fast??pressure)-pressure)*2**(-1/8);
   slow=pressure+((slow??pressure)-pressure)*2**(-1/40);
   sig.push(.6*fast+.4*slow)
  }
  for(let i=0;i<96;i++){
   let v=age=>sig[(20-age)*96+i],surprise=v(1)-avg(14,v,2);
   stress[i]+=city[j]/sum(city)*Math.tanh((v(0)-v(1))/2.5)*(1+Math.tanh(surprise/6))
  }
 }
 const rows=blocks(i=>{
  const heat=(a,ids)=>{
   const w=a?priorCity:city;
   let s=0,z=0;
   for(let k=0;k<18;k++)if(!ids||ids.includes(k)){
    const t=table[a][k].t[i],rh=table[a][k].rh[i];s+=w[k]*(pow(t,24)*(1+rh/200)+(ids?pow(18,t):0));z+=w[k]
   }
   return s/z
  };
  const diff=ids=>heat(0,ids)-heat(1,ids);
  return [total,q.windTotal,q.solarTotal,residual,change,proxy[i],proxy[i]-prev.proxy[i],proxy[i]-(i<12?prev.proxy[i+84]:proxy[i-12]),q.solar[i],q.wind[i],
    sum(city.map((w,j)=>w*+(table[0][j].t[i]>=35)))/sum(city),diff(),peak-report.evening_peak_demand_total_mw/1000,diff([0,3,11,12,7]),diff([4,5,10,8,16]),offset]
 });
 return {rows,balance,stress,changes,history:{net,peak,proxy,wide:daily}}
}
return {run,urls,weekday,yearDay}
})();
if(typeof module!=='undefined')module.exports=Regional;
