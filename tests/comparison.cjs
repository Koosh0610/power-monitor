const test=require('node:test'),a=require('node:assert/strict'),E=require('../docs/engine.js'),{read,extract}=require('../tools/compare.cjs');
const date='2026-12-23';
const feed=()=>({date,forecast_at:'2026-12-22T09:56:00+05:30',blocks:Array.from({length:96},(_,i)=>({block:i+1,start:E.hm(i),end:E.hm(i+1),forecast:4000+i,actual:3500}))});
test('only explicitly open delivery dates are requested',async()=>{
 const requested=[];
 const x=await read(date,async path=>{
  requested.push(path);
  return path==='days'?{today:date,sample:false,days:[{date,state:'today'},{date:'2026-12-22',state:'locked'},{date:'2026-12-21',state:'other'}]}:feed()
 },0);
 a.deepEqual(requested,['days','dam?date='+date]);a.equal(x[date].curve[95],4095);a.deepEqual(Object.keys(x[date]),['curve','issued'])
});
test('exclude wrong dates, incomplete blocks, invalid prices and samples',async()=>{
 for(const change of [{date:'2026-12-21'},{sample:true},{blocks:feed().blocks.slice(1)},{forecast_at:null}])a.throws(()=>extract(date,{...feed(),...change}));
 for(const change of [{forecast:null},{forecast:-5},{start:'03:00'},{block:1}]){const f=feed();Object.assign(f.blocks[5],change);a.throws(()=>extract(date,f))}
 await a.rejects(read(date,async()=>({today:date,sample:true,days:[]})))
});
