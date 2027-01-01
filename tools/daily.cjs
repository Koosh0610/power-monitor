// Runs under GitHub Actions. Only new on-time forecasts and aggregate errors are shared.
const Race=require('../docs/race.js'),comparison=require('./race.cjs');
const fs=require('node:fs'),zlib=require('node:zlib');
const E=require('../docs/engine.js'),F=require('../docs/feed.js'),L=require('../docs/live.js'),U=require('../docs/public.js');
function weights(){
 return U.open(JSON.parse(zlib.gunzipSync(fs.readFileSync('docs/model/regional-v1.json.gz'))))
}
function update(board,data,pack,stamp){
 const {D}=data;
 let result='waiting';
 if(!board.runs[D]&&data.pairRows&&F.onTime(D,data.fetched)){
  const forecast=F.record(data,pack);
  const done=stamp();
  if(forecast.kind==='pair'&&forecast.type==='Issued'&&F.onTime(D,done)){
   board.runs[D]={curve:forecast.curve,fetched:done};
   result='issued'
  }
 }
 for(const [d,r] of Object.entries(board.runs)){
  const actual=d===D?data.actual?.[d]:data.dam?.[d],prev=data.dam?.[E.day(d,-1)];
  if(Race.eligible(d,r)&&!r.race.scores&&E.validDay(actual)&&E.validDay(prev)){
   Race.score(r,actual.map(x=>x[0]),stamp())
  }
  if(!r.score&&E.validDay(actual)&&E.validDay(prev)){
   r.score=U.score(r.curve,actual.map(x=>x[0]),prev.map(x=>x[0]));
   r.score.accuracy=Race.dayScore(r.curve.map(x=>x[0]),actual.map(x=>x[0]))?.accuracy??null;
   r.scored=stamp()
  }
 }
 for(const [d,h] of Object.entries(pack.context.history)){
  if(h.collected&&d<=D){
   const {m,net,peak,proxy,wide}=h;
   board.history[d]={m,net,peak,proxy,wide}
  }
 }
 for(const d of Object.keys(board.history))if(d<E.day(D,-306))delete board.history[d];
 for(const h of Object.values(board.history))delete h.p;
 board.checked=stamp();board.delivery=D;
 board.status=board.runs[D]?.score?'scored':board.runs[D]?'issued':F.onTime(D,board.checked)?'waiting':'no-issue';
 return U.validate(board)
}
async function main(file){
 const now=()=>new Date().toISOString(),D=E.day(E.dateIST(),1);
 const board=fs.existsSync(file)?U.validate(JSON.parse(fs.readFileSync(file))):{version:'pair-01',history:{},runs:{}};
 const pack=weights();
 U.sync(pack,board);
 const issuing=F.onTime(D,now());
 const build=!board.runs[D]&&!pack.context.history[D]&&E.nowIST().slice(11,16)>='08:00';
 const market=require('./gridmap.cjs');
 const data=issuing||build?await market.load(D,pack,{needActual:issuing}):await market.settlement(D);
 if(!data.dam)throw Error('Prior auctions unavailable: '+(data.errors.dam||'missing DAM'));
 let problem;
 if(build||(!board.runs[D]?.race&&issuing)){
  try{await L.extend(data,pack,null)}catch(e){problem=e.message}
 }
 data.fetched=now();
 if(E.day(E.dateIST(),1)!==D)throw Error('Date changed');
 update(board,data,pack,now);
 if(!issuing&&board.runs[D]&&!board.runs[D].score){
  console.log('Pending IEX prices for',D,'— retry after midnight IST using delivery-day history');
 }
 const today=E.day(D,-1);
 if(board.runs[today]&&!board.runs[today].score)problem='Delivery-day result still missing for '+today;
 console.log({delivery:D,status:board.status,checked:board.checked,scored:Object.values(board.runs).filter(r=>r.score).length,missing:Object.keys(data.errors),problem});
 fs.writeFileSync(file,JSON.stringify(board));
 if(process.argv[3]&&F.onTime(D,now())&&!board.runs[D]?.race){
  try{
   const q=comparison.candidate(board,data,pack);
   if(q)fs.writeFileSync(process.argv[3],JSON.stringify(q));
   else problem=problem||'No matching pre-auction rows'
  }catch(e){problem=e.message}
  if(problem)console.warn('Challengers pending:',problem)
 }
 if(problem||(issuing&&data.errors.actual)||board.status==='waiting')process.exitCode=2
}
if(require.main===module)main(process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={weights,update};
