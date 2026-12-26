const test=require('node:test'),a=require('node:assert/strict');
const C=require('../docs/race.js'),E=require('../docs/engine.js'),M=require('../tools/race.cjs'),p=M.weights();
const D='2026-12-25',stamp='2026-12-24T03:00:00Z',late='2026-12-24T04:30:01Z';
const price=v=>Array(96).fill(v);
test('day accuracy uses 96 equally weighted percentage errors, independent of display units',()=>{
 const y=price(4000),p=price(3600);
 y.fill(1000,0,48);p.fill(1200,0,48);
 const s=C.dayScore(p,y);
 a.ok(Math.abs(s.accuracy-85)<1e-10);a.equal(s.mae,30);
 a.ok(Math.abs(C.dayScore(p.map(x=>x/1000),y.map(x=>x/1000)).accuracy-85)<1e-10);
 a.equal(C.dayScore(y,y).accuracy,100);
 a.equal(C.dayScore(price(3000),price(1000)).accuracy,-100)
});
test('no partial scores or division by zero, MAE still valid at zero',()=>{
 const y=price(2000);y[0]=0;
 const s=C.dayScore(price(2000),y);
 a.equal(s.accuracy,null);a.equal(s.mae,200/96);
 for(const bad of [null,price(1).slice(1),price(null),price(NaN),Array(96)]){
  a.equal(C.dayScore(bad,y),null);a.equal(C.dayScore(y,bad),null)
 }
});
const rows=price(0).map((_,i)=>{const r=Array(146).fill(0);r[0]=i;r[4]=3200+i;return r});
const query={delivery:D,checked:stamp,rows},result={delivery:D,kumo:price(3500)};
const record=()=>({runs:{[D]:{curve:price(0).map(()=>[3000,2300,3600,0,2900,3100]),fetched:stamp}}});
test('complete inputs and verification required before locking all three models',()=>{
 for(const args of [[null,stamp],[{[D]:[[10]]},stamp],[{},late]]){
  const b=record();a.equal(M.seal(b,query,result,p,args[0],()=>args[1]),false);a.ok(!b.runs[D].race)
 }
 for(const bad of [{...result,delivery:E.day(D,-1)},{...result,kumo:[1]},{...result,kumo:price(NaN)}])
  a.equal(M.seal(record(),query,bad,p,{},()=>stamp),false);
 const b=record();a.ok(M.seal(b,query,result,p,{},()=>stamp));const r=b.runs[D];
 a.ok(C.eligible(D,r));a.equal(C.results(b.runs).scored.length,0);
 a.equal(M.seal(b,query,result,p,{},()=>stamp),false);
 a.throws(()=>C.score(r,[1],stamp));C.score(r,price(3300),late);
 a.equal(C.results(b.runs).stats[0].mae,30);
 const before=JSON.stringify(b);C.score(r,price(1),late);a.equal(JSON.stringify(b),before);
 r.race.fetched=late;a.equal(C.results(b.runs).scored.length,0)
});
test('auction matches begin at block 41 and never use outcomes from this auction',()=>{
 const m=C.matches(p.history,D,rows);a.equal(m[39],0);a.ok(m[40]>0);
 const mix=C.blend({short:price(1000),long:price(2000)},price(3000),price(4000));
 a.equal(mix[39],1800);a.equal(mix[40],2020);
 a.throws(()=>C.predict(p,rows.slice(1)));a.throws(()=>C.infer(p,rows,D,[0],{},stamp))
});
test('56-day correction uses only prior scored days, at least 48 examples and capped half medians',()=>{
 const runs={},raw=price(3000);
 const add=(j,delta,when=stamp)=>runs[E.day(D,-j)]={race:{id:C.id,scored:when,residuals:C.residuals(raw,price(3000+delta))}};
 add(0,900);add(57,900);add(8,900,late);add(1,700);
 a.deepEqual(C.correct(raw,D,runs,stamp),raw);
 add(2,700);a.equal(C.correct(raw,D,runs,stamp)[0],3200);a.equal(C.correct(raw,D,runs,stamp)[42],3000);
 add(3,-500);add(4,-500);a.equal(C.correct(raw,D,runs,stamp)[0],3050)
});
test('a v1-only date cannot enter matched ranking',()=>{
 const b=record(); b.runs[D].score={mae:1};
 a.equal(M.seal(b,query,result,p,{},()=>stamp),false);a.deepEqual(C.results(b.runs).stats,[null,null,null])
});
test('daily reconciliation gives all models the same 96 outcomes and preserves prices on retries',()=>{
 const {update}=require('../tools/daily.cjs');
 const b={...record(),version:'pair-01',history:{}};
 a.ok(M.seal(b,query,result,p,{},()=>stamp));const r=b.runs[D],raw=JSON.stringify(r.race.raw);
 const pack={context:{history:{}}},prior=price(3200).map(x=>[x,1,1,1]);
 const data={D,dam:{[E.day(D,-1)]:prior},actual:{[D]:prior.slice(1)}};
 update(b,data,pack,()=>late);a.equal(C.results(b.runs).scored.length,0);
 data.actual[D]=prior;update(b,data,pack,()=>late);
 a.equal(C.results(b.runs).scored.length,1);a.equal(r.race.scores[0].mae,r.score.mae);
 a.equal(r.score.accuracy,93.75);
 a.equal(r.race.scores[0].accuracy,r.score.accuracy);
 a.ok(r.race.scores.every(s=>Number.isFinite(s.accuracy)));
 a.equal(JSON.stringify(r.race.raw),raw);
 const snap=JSON.stringify(r);data.actual[D]=price(2500).map(x=>[x,1,1,1]);
 update(b,data,pack,()=>late);a.equal(JSON.stringify(r),snap)
});
test('missed windows allow comparison previews without making a scheduled record',()=>{
 const {due,previous,infer}=require('../tools/previews.cjs');
 const b=record(),r=b.runs[D];
 a.equal(due(D,r,stamp),false);a.equal(due(D,r,late),true);
 const out=infer(p,{...query,rows},result,b.runs);
 const preview={...out,id:C.id,type:'Late preview',fetched:late};
 a.ok(C.preview(D,preview));a.equal(C.eligible(D,{...r,race:preview}),false);
 a.equal(C.results(b.runs).eligibleDays.length,0);a.equal(r.race,undefined);
 const item={curve:r.curve,load:1,wind:1,solar:1,preview};
 a.deepEqual(previous(D,item),item);
 for(const patch of [{type:'Issued'},{fetched:stamp},{v3:[1]},{v2:price(null)},{fetched:'2026-12-25T06:00:00Z'}]){
  a.equal(previous(D,{...item,preview:{...preview,...patch}}),undefined)
 }
 a.throws(()=>infer(p,query,{...result,delivery:E.day(D,-1)},{}));
 a.ok(M.seal(b,query,result,p,{},()=>stamp));a.equal(due(D,r,late),false)
});
test('replays cannot use corrections that were unavailable at the delivery cutoff',()=>{
 const {infer}=require('../tools/previews.cjs'),lateRuns={},prior=E.day(D,-1);
 const groups=Object.fromEntries(Array.from({length:36},(_,i)=>[i,[48,300]]));
 lateRuns[prior]={race:{id:C.id,scored:late,residuals:groups}};
 const base=infer(p,query,result,{});
 a.deepEqual(infer(p,query,result,lateRuns),base);
 lateRuns[prior].race.scored=stamp;
 a.notDeepEqual(infer(p,query,result,lateRuns).v3,base.v3)
});
