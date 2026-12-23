// Private snapshot tests. Generate the private bundle first.
const test=require('node:test'),assert=require('node:assert/strict'),P=require('../docs/pair.js'),D=require('../docs/features.js'),F=require('../docs/feed.js'),E=require('../docs/engine.js');
const m=F.parseBundle(require('../private/ensemble.json')),raw=require('../private/regional.json'),o=require('../private/snapshot.json');
const sample={...o,fetched:E.day(o.D,-1)+'T04:00:00Z',actual:{}};
const input=D.make(sample,m.context,raw);
test('Both components run and contribute equally to each price',()=>{
 const rec=F.record({...sample,pairRows:input.rows},m);
 assert.equal(rec.type,'Issued');assert.equal(rec.kind,'pair');
 for(const [value,low,high,p,tree,nn] of rec.curve){
  assert.equal(value,(tree+nn)/2);assert.ok(low<=tree&&tree<=high&&p>=0&&p<=1&&value>=0&&value<=10000)
 }
 const late=F.record({...sample,fetched:E.day(o.D,-1)+'T04:30:01Z',pairRows:input.rows},m);
 assert.equal(late.type,'Late preview');
 assert.equal(F.merge(rec,late).type,'Issued')
});
test('The auction result, newer reports and late real-time blocks cannot change features',()=>{
 const target=E.day(o.D,-1);
 const data=structuredClone(sample);
 data.actual={[o.D]:data.dam[target]};data.dam[o.D]=data.dam[target];
 data.rtm[target].fill([99999,0,0,0],32);
 const c={...m.context,grid:{...m.context.grid,[target]:{energy_met_total_mu:100000}}};
 const repeat=D.make(data,c,raw);assert.deepEqual(repeat.rows,input.rows);
 assert.equal(F.record({...data,pairRows:repeat.rows},m).type,'Replay')
});
test('Missing regional inputs cannot silently enter ensemble scoring',()=>{
 const c={...m.context,grid:{...m.context.grid}};delete c.grid[E.day(o.D,-3)];
 assert.throws(()=>D.make(sample,c,raw));
 const fallback=F.record(sample,m);
 assert.equal(fallback.type,'Preview');assert.equal(fallback.kind,'full');
 const previous={type:'Late preview',kind:'pair',curve:[[1000]]};
 assert.equal(F.merge(previous,fallback).kind,'pair')
});
test('Published archive reproduces the selected comparison',()=>{
 const x=Object.values(m.archive).map(r=>F.summary(r).mae);
 assert.equal(x.length,541);assert.equal(E.mean(x.slice(0,488)).toFixed(2),'41.16');assert.equal(E.mean(x.slice(488)).toFixed(2),'40.41')
});
