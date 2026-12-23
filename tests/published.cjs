const test=require('node:test'),assert=require('node:assert/strict');
const {weights,update}=require('../tools/daily.cjs'),E=require('../docs/engine.js'),U=require('../docs/public.js');
const pack=weights();
test('public artifact contains the ensemble without raw tables, portable model or forecast log',()=>{
 assert.equal(pack.models.length,3);assert.equal(pack.net.prob.length,240);assert.equal(Object.keys(pack.net).length,13);
 assert.equal(Object.keys(pack.context.history).length,300);assert.deepEqual(pack.archive,{});assert.ok(!pack.fallback);
 for(const k of ['state','grid','scada'])assert.deepEqual(pack.context[k],{});
 assert.equal(pack.benchmark[0].mae.toFixed(2),'41.16')
});
test('day-level MAE, RMSE and signed bias are in paise per kWh',()=>{
 const r=U.score([[2000],[3000]],[1000,4000],[1100,3800]);
 assert.equal(r.mae,100);assert.equal(r.rmse,100);assert.equal(r.bias,0);assert.equal(r.baseline,15)
});
test('scheduled history excludes replays, incomplete checks and delayed completions',()=>{
 const D='2026-12-24',now='2026-12-23T03:15:00Z',late='2026-12-23T04:30:01Z';
 const day=()=>Array.from({length:96},()=>[3000,100,110,98]),dam={},wx={},rtm={};
 for(let j=1;j<=28;j++)dam[E.day(D,-j)]=day();
 for(let j=0;j<2;j++){rtm[E.day(D,-1-j)]=day();wx[E.day(D,-j)]=day().map(()=>Array(15).fill(1))}
 const data={D,fetched:now,dam,wx,rtm,actual:{},pairRows:day().map(()=>pack.scale.map(s=>s[1]))};
 const fresh=()=>({version:'pair-01',runs:{},history:{}});
 for(const changed of [{actual:{[D]:day()}},{actual:null},{errors:{actual:'offline'}},{pairRows:null}]){
  assert.deepEqual(update(fresh(),{...data,...changed},pack,()=>now).runs,{})
 }
 assert.deepEqual(update(fresh(),data,pack,()=>late).runs,{});
 const board=update(fresh(),data,pack,()=>now);assert.equal(board.status,'issued');
 const before=JSON.stringify(board.runs[D].curve);
 const partial=day();partial[54]=null;
 update(board,{...data,actual:{[D]:partial}},pack,()=>late);assert.ok(!board.runs[D].score);
 update(board,{...data,actual:{[D]:day()}},pack,()=>late);
 assert.equal(board.status,'scored');assert.equal(JSON.stringify(board.runs[D].curve),before);
 assert.equal(board.runs[D].score.actualMean,3000);assert.ok(!board.runs[D].actual);
});
