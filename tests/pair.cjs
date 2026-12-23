const assert=require('node:assert/strict'),fs=require('node:fs'),P=require('../docs/pair.js');
const p=P.parse(require('../private/ensemble.json'));
const load=(path,C)=>{const b=fs.readFileSync('private/'+path+'.bin');return new C(b.buffer,b.byteOffset,b.length/C.BYTES_PER_ELEMENT)};
const x=load('pair-x',Float32Array),ref=load('pair-ref',Float64Array);
const err=[0,0,0,0];let n=0,mae=0;
for(let d=0;d<541;d++){
 const q=P.infer(p,Array.from({length:96},(_,i)=>x.subarray((d*96+i)*146,(d*96+i+1)*146)));
 q.curve.forEach(a=>{
  [a[4]/10,a[5]/10,a[0]/10,a[3]].forEach((v,j)=>err[j]=Math.max(err[j],Math.abs(v-ref[n*4+j])));
  mae+=Math.abs(a[0]/10-ref[n*4+2]);n++;
 });
 if(d%100===0)console.log(n,err)
}
console.log({n,err,average:mae/n});
assert.ok(n===51936&&err[0]<.001&&err[1]<.1&&err[2]<.05&&err[3]<1e-8)
