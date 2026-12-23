// Run after training. Check the JavaScript model against independent Python outputs.
const fs=require('node:fs'),A=require('node:assert/strict'),E=require('../docs/engine.js'),F=require('../docs/feed.js');
const pack=F.parseBundle(require('../private/model.json')),spec=require('../private/spec.json');
const panel=fs.readFileSync('private/panel.bin');
let total=0,maxPrice=0,maxRisk=0;
for(const mode of ['full','dam']){
 const pred=fs.readFileSync('private/'+mode+'-verify.csv','utf8').trim().split('\n');
 const trees=pack.models[mode];
 const input=new Float64Array(panel.buffer,panel.byteOffset,panel.length/8);
 for(let i=0;i<pred.length;i++){
  const b=input.length-pred.length*spec.n+i*spec.n;
  const x=input.slice(b,b+(mode==='full'?spec.n-2:spec.base));
  const ref=pred[i].split(',').map(Number),q=E.point(trees,x,input[b+spec.n-1],pack.quantiles);
  for(let j=0;j<3;j++)maxPrice=Math.max(maxPrice,Math.abs(q[j]-ref[j]));
  maxRisk=Math.max(maxRisk,Math.abs(q[3]-ref[3]));total++;
 }
}
console.log({total,maxPrice,maxRisk});A.ok(maxPrice<.00001&&maxRisk<1e-9);
const snapshot=require('../private/snapshot.json'),s={...snapshot,actual:{},fetched:E.day(snapshot.D,-1)+'T04:00:00Z'};
const rec=F.record(s,pack);
A.equal(rec.type,'Issued');
A.equal(F.record({...s,actual:null},pack).type,'Preview');
A.equal(F.record({...s,actual:{[s.D]:[[2000,20,20,20]]}},pack).type,'Replay');
A.equal(F.record({...s,wx:null},pack).kind,'dam');
A.equal(F.record({...s,rtm:{}},pack).type,'Preview');
A.equal(F.record({...s,errors:{actual:'offline'}},pack).type,'Preview');
const repeated=F.record({...s,actual:{[s.D]:s.dam[E.day(s.D,-1)]}},pack);
A.equal(repeated.type,'Replay');A.deepEqual(repeated.curve,rec.curve);
A.equal(F.merge(rec,repeated).type,'Issued');
console.log('Snapshot issue and replay checks passed');
