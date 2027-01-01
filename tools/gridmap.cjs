// Server-only adapter. Only the fixed GridMap list endpoints receive the key.
// Price-only lags 8..28 come from previously computed matching vectors.
'use strict';
const E=require('../docs/engine.js'), F=require('../docs/feed.js');
const root='https://api.gridmap.in/api/v1/iex/';
function check(ok,reason){if(!ok)throw Error('GridMap: '+reason)}
function decode(rows,from,to){
 const data=rows.map(r=>{
  const i=Number(r.time_block)-1;
  check(/^\d{4}-\d\d-\d\d$/.test(r.market_date)&&r.market_date>=from&&r.market_date<=to,'wrong date');
  check(Number.isInteger(i)&&i>=0&&i<96&&r.start_time?.slice(0,5)===E.hm(i)&&
   (r.end_time?.slice(0,5)===E.hm(i+1)||i===95&&r.end_time?.slice(0,5)==='00:00'),'wrong block');
  check([r.mcp_mwh,r.purchase_bid,r.sell_bid,r.mcv].every(x=>
   (typeof x==='number'||typeof x==='string'&&x.trim())&&Number.isFinite(+x)&&+x>=0)&&+r.mcp_mwh<=10000,'invalid market value');
  return {date:r.market_date.split('-').reverse().join('-'),period:E.hm(i)+'-'+E.hm(i+1),
   mcp:r.mcp_mwh,purchase_bid:r.purchase_bid,sell_bid:r.sell_bid,mcv:r.mcv}
 });
 return E.parseMarket({statusCode:200,data})
}
async function get(path,key,fetcher){
 const headers={Accept:'application/json'};
 if(key)headers['X-API-Key']=key;
 const res=await fetcher(root+path,{headers,credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
 check(res.ok,path.split('/')[0]+' HTTP '+res.status);
 const body=await res.json();
 check(body.status==='success'&&body.data,'invalid response');
 return body.data
}
async function list(market,from,to,key,fetcher){
 check(['dam','rtm'].includes(market)&&key,'missing market or key');
 const args=new URLSearchParams({start_date:from,end_date:to,page_size:500,page:1});
 const page=await get(market+'/list/?'+args,key,fetcher);
 check(Array.isArray(page.results)&&!page.next&&Number(page.count)===page.results.length,'incomplete page');
 return decode(page.results,from,to)
}
function history(dam,D,context){
 // Vector for day d+1 contains d's previous-auction price at each block.
 for(let lag=8;lag<=28;lag++){
  const d=E.day(D,-lag),p=context.history[E.day(d,1)]?.p;
  check(p?.length===96&&Array.from(p).every(x=>Number.isFinite(x)&&x>=0&&x<=10000),'missing matching history '+d);
  dam[d]=p.map(price=>[price])
 }
 return dam
}
// Issuance guard only. The free plan reports the auction state but does
// not serve the next delivery day's prices until the IST date rolls over.
async function auction(D,fetcher=fetch){
 const meta=await get('meta/?section=markets',null,fetcher);
 const c=meta.markets?.find(x=>x.alias==='dam')?.coverage;
 check(c?.current_date_ist===E.day(D,-1),'stale market status');
 // A failed or empty list request is never evidence of an uncleared auction.
 check(c.is_next_day_delivery_cleared===false&&c.latest_date===c.current_date_ist,'auction cleared or status ambiguous');
 return {}
}
async function settlement(D,key=process.env.GRIDMAP_API_KEY,fetcher=fetch){
 // Settlement needs neither RTM nor weather, particularly before 08:00 IST.
 const urls=E.urls(D),o={D,errors:{}},date=n=>E.day(D,-n);
 await Promise.all(['dam','actual'].map(async k=>{
  try{o[k]=E.parseMarket(await F.getURL(urls[k]))}
  catch(e){o.errors[k]=e.message}
 }));
 if(!E.validDay(o.dam?.[date(1)])||!E.validDay(o.dam?.[date(2)])){
  check(key,'missing settlement key');
  const dam=await list('dam',date(4),date(1),key,fetcher);
  check(E.validDay(dam[date(1)])&&E.validDay(dam[date(2)]),'incomplete settlement prices');
  o.dam=dam;delete o.errors.dam;
  console.log('GridMap settlement prices through',date(1))
 }
 return o
}
async function load(D,pack,{key=process.env.GRIDMAP_API_KEY,fetcher=fetch,direct=F.load,needActual=true}={}){
 const o=await direct(D);
 if(!key)return o;
 const date=n=>E.day(D,-n),stamp=()=>new Date().toISOString();
 if(!o.dam||!Array.from({length:28},(_,i)=>E.validDay(o.dam[date(i+1)])).every(Boolean)){
  // Split into disjoint ranges below the 500-row limit. Seven complete days.
  const dam={...await list('dam',date(7),date(4),key,fetcher),...await list('dam',date(3),date(1),key,fetcher)};
  for(let i=1;i<=7;i++)check(E.validDay(dam[date(i)]),'incomplete DAM '+date(i));
  o.dam=history(dam,D,pack.context);o.damTime=stamp();delete o.errors.dam;
  console.log('GridMap DAM: 672 blocks plus 21 days of verified price history')
 }
 if(!E.validDay(o.rtm?.[date(2)])||!E.validDay(o.rtm?.[date(1)],32)){
  try{
   const rtm=await list('rtm',date(2),date(1),key,fetcher);
   check(E.validDay(rtm[date(2)])&&E.validDay(rtm[date(1)],32),'RTM pending');
   o.rtm=rtm;o.rtmTime=stamp();delete o.errors.rtm;
   console.log('GridMap RTM: complete through required 08:00 IST block')
  }catch(e){o.errors.rtm=e.message;console.warn(e.message)}
 }
 if(!o.actual&&needActual){
  try{o.actual=await auction(D,fetcher);o.actualTime=stamp();delete o.errors.actual}
  catch(e){o.errors.actual=e.message;console.warn(e.message)}
 }
 o.fetched=stamp();
 return o
}
async function recheck(D){
 try{return E.parseMarket(await F.getURL(E.urls(D).actual))}
 catch(e){if(!process.env.GRIDMAP_API_KEY)throw e;return auction(D)}
}
module.exports={decode,history,load,auction,recheck,settlement};
