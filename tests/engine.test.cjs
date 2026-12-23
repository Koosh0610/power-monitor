const {test}=require('node:test'),A=require('node:assert/strict');
const E=require('../docs/engine.js'),F=require('../docs/feed.js');
const D='2026-04-01',dates=Array.from({length:28},(_,i)=>E.day(D,-1-i));
const rows=()=>Array.from({length:96},(_,i)=>[3000+10*i,400,500,380]);
const sample=()=>({D,dam:Object.fromEntries(dates.map(d=>[d,rows()])),rtm:Object.fromEntries(dates.slice(0,2).map(d=>[d,rows()])),
 wx:{[D]:Array.from({length:96},()=>Array(15).fill(1)),[dates[0]]:Array.from({length:96},()=>Array(15).fill(1))},
 fetched:'2026-04-01T00:00:00Z',actual:{}});
test('IST rollover, month and last period',()=>{
 A.equal(E.dateIST(Date.parse('2026-03-31T18:30:00Z')),D);A.equal(dates[0],'2026-03-31');A.equal(E.hm(96),'24:00');
 A.equal(E.day('2024-03-01',-1),'2024-02-29');
 A.ok(E.urls(D).dam.endsWith('toDate=31-03-2026'));
});
test('missing, duplicate and invalid observations rejected',()=>{
 const row={date:'31-03-2026',period:'23:45 - 24:00',purchase_bid:100,sell_bid:200,mcv:50,mcp:2000};
 const parse=(...data)=>E.parseMarket({statusCode:200,data});
 A.equal(parse(row)[dates[0]][95][0],2000);
 A.throws(()=>parse(row,row));A.throws(()=>parse({...row,mcp:null}));A.throws(()=>parse({...row,mcv:' '}));A.throws(()=>parse({...row,period:'23:45-00:00'}));
 const x=sample();x.dam[dates[17]][3]=null;A.throws(()=>F.record(x,null));
});
test('prediction features exclude target auction, post-cutoff RTM and revised volumes',()=>{
 const a=sample(),z=E.prepare(D,a.dam,a.rtm,a.wx);A.equal(z.rows[0].length,97);
 for(let i=32;i<96;i++)a.rtm[dates[0]][i]=null;
 a.dam[D]=rows();a.dam[D][55][0]=9999;
 A.deepEqual(E.prepare(D,a.dam,a.rtm,a.wx),z);
 a.rtm[dates[0]][31]=null;A.equal(E.prepare(D,a.dam,a.rtm,a.wx).hasR,false)
});
test('only an on-time complete model run can qualify',()=>{
 A.ok(F.onTime(D,'2026-03-31T04:29:59Z'));A.ok(!F.onTime(D,'2026-03-31T04:30:01Z'));
 A.ok(!F.onTime(D,'2026-03-31T04:30:00.001Z'));A.ok(F.onTime(D,'2026-03-31T04:30:00.000Z'));
 A.ok(!F.onTime(D,'2026-03-31T02:29:00Z'));A.ok(!F.onTime(D,'2026-04-01T04:00:00Z'));
 const x=sample();x.fetched='2026-03-31T04:00:00Z';
 A.equal(F.record(x,null).type,'Preview');
});
test('freeze on-time values when actuals or revisions arrive',()=>{
 const old={type:'Issued',curve:[1,2],fetched:'before'};
 const m=F.merge(old,{type:'Replay',curve:[2,3],actual:[3,4]});
 A.deepEqual(m.curve,[1,2]);A.deepEqual(m.actual,[3,4]);A.equal(m.fetched,'before');
});
test('portable reference works with DAM only',()=>{
 let s=sample();let p=E.run(D,s.dam);A.equal(p.kind,'reference');A.equal(p.curve.length,96);A.equal(p.curve[95][0],3950)
});
test('network errors do not fabricate source values',async()=>{
 let out=await F.load(D,async()=>{throw Error('offline')});
 A.equal(Object.keys(out.errors).length,4);A.throws(()=>F.record(out,null));
});
