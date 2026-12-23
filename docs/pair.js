/* Locked 50/50 ceiling model and three-seed curve transformer. Prices are INR/MWh. */
'use strict';
const Pair=(()=>{
const E=typeof Engine==='undefined'?require('./engine.js'):Engine;
const grid=[.05,.15,.25,.35,.45,.50,.60,.70,.80,.90,.95,.99],N=96,W=96;
const loaded=new WeakMap(),limit=p=>Math.min(10000,Math.max(0,p));
function check(t){if(!t)throw Error('Invalid ensemble inputs')}
function unpack(b){
 const bytes=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(b):Uint8Array.from(atob(b),v=>v.charCodeAt(0));
 return new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)
}
function read(model){
 if(loaded.has(model))return loaded.get(model);
 const w={};let count=0;
 for(const [key,b] of Object.entries(model)){w[key]=unpack(b);count+=w[key].length;check(w[key].every(Number.isFinite))}
 check(count===388130);loaded.set(model,w);return w
}
function parse(p){
 check(p?.version==='pair-01'&&p.scale.length===146&&p.models.length===3&&p.context.states.length===32);
 for(const m of p.models)read(m);
 for(const key of ['prob',...grid.map((_,k)=>'q'+k)]){
  let trees=p.net[key];check(trees.length===(key==='prob'?240:160));
  for(const [nodes,leaves] of trees){
   check(nodes.length<96&&nodes.length+1===leaves.length&&leaves.every(Number.isFinite));
   nodes.forEach(([j,t,l,r,d],i)=>check(Number.isInteger(j)&&j>=0&&j<(key==='prob'?113:146)&&Number.isFinite(t)&&[0,1].includes(d)&&[l,r].every(v=>Number.isInteger(v)&&v>=-leaves.length&&v<nodes.length&&(v<0||v>i))))
  }
 }
 for(const [d,a] of Object.entries(p.archive)){
  check(E.day(d)===d&&a.kind==='pair'&&a.type==='Replay'&&a.curve.length===96&&a.curve.every(q=>q.length===4&&Number.isFinite(q[0])&&q[1]===null&&q[2]===null&&Number.isFinite(q[3])));
  for(const z of [a.previous,a.actual])check(z.length===96&&z.every(Number.isFinite));
 }
 return p
}
function gelu(x){
 // erf approximation with absolute error under 2e-7.
 const u=Math.abs(x)*Math.SQRT1_2,t=1/(1+.3275911*u);
 const tail=(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-.284496736)*t+.254829592)*t*Math.exp(-u*u);
 return x*(x<0?tail/2:1-tail/2)
}
function forward(input,model){
 const w=read(model);
 function dense(x,name,act=false){
  const sep=name.endsWith('in_proj')?'_':'.',a=w[name+sep+'weight'],b=w[name+sep+'bias'];
  const m=x.length/N,n=b.length,out=new Float32Array(N*n);check(a.length===m*n);
  for(let i=0;i<N;i++)for(let j=0;j<n;j++){
   let v=b[j],q=i*m,r=j*m;
   for(let k=0;k<m;k++)v+=x[q+k]*a[r+k];
   out[i*n+j]=act?gelu(v):v
  }
  return out
 }
 function norm(x,name){
  const g=w[name+'.weight'],b=w[name+'.bias'],out=new Float32Array(x.length);
  for(let i=0;i<x.length;i+=W){
   let s=0,r=0;
   for(let j=i;j<i+W;j++){s+=x[j];r+=x[j]*x[j]}
   s/=W;const inv=1/Math.sqrt(r/W-s*s+1e-5);
   for(let j=0;j<W;j++)out[i+j]=(x[i+j]-s)*inv*g[j]+b[j]
  }
  return out
 }
 function attention(x,name){
  const a=dense(x,name+'.in_proj'),z=new Float32Array(N*W),v=new Float64Array(N);
  for(let i=0;i<N;i++)for(let h=0;h<W;h+=24){
   let max=-Infinity,den=0;
   for(let j=0;j<N;j++){
    let dot=0;
    for(let k=h;k<h+24;k++)dot+=a[i*288+k]*a[j*288+W+k];
    v[j]=dot/Math.sqrt(24);max=Math.max(max,v[j])
   }
   for(let j=0;j<N;j++){v[j]=Math.exp(v[j]-max);den+=v[j]}
   for(let k=h;k<h+24;k++){
    let dot=0;
    for(let j=0;j<N;j++)dot+=v[j]*a[j*288+2*W+k];
    z[i*W+k]=dot/den
   }
  }
  return dense(z,name+'.out_proj')
 }
 let x=dense(input,'proj.0',true);
 function residual(y){for(let k=0;k<x.length;k++)x[k]+=y[k]}
 for(let d=0;d<2;d++){
  const name='context.'+d+'.',v=norm(x,name+'norm'),a=w[name+'conv.0.weight'],b=w[name+'conv.0.bias'];
  const z=new Float32Array(x.length);
  for(let i=0;i<N;i++)for(let j=0;j<W;j++){
   let r=b[j];
   for(let l=0;l<3;l++){
    const row=i+(l-1)*(d+1);if(row<0||row>=N)continue;
    for(let k=0;k<W;k++)r+=v[row*W+k]*a[(j*W+k)*3+l]
   }
   z[i*W+j]=gelu(r)
  }
  residual(dense(z,name+'conv.3'))
 }
 for(let l=2;l<6;l++){
  const name='context.'+l+'.';
  residual(attention(norm(x,name+'norm1'),name+'self_attn'));
  residual(dense(dense(norm(x,name+'norm2'),name+'linear1',true),name+'linear2'))
 }
 return dense(norm(x,'head.0'),'head.1')
}
function infer(p,rows){
 check(rows.length===96&&rows.every(r=>r.length===146&&r.every(Number.isFinite)));
 const x=new Float32Array(N*146);
 for(let i=0;i<N;i++)for(let j=0;j<146;j++){
  const [,mu,sd]=p.scale[j];x[i*146+j]=Math.min(6,Math.max(-6,(rows[i][j]-mu)/sd))
 }
 const curves=p.models.map(m=>forward(x,m));
 const curve=rows.map((r,i)=>{
  const [tree,lo,hi,prob]=E.point(p.net,r,r[4],grid);
  const transformer=E.mean(curves.map(a=>limit(r[4]+1000*a[2*i])));
  check(Number.isFinite(transformer)&&Number.isFinite(tree)&&Number.isFinite(prob));
  return [(tree+transformer)/2,lo,hi,prob,tree,transformer]
 });
 return {kind:'pair',curve,previous:rows.map(r=>r[4])}
}
return {parse,infer,unpack,check}
})();
if(typeof module!=='undefined')module.exports=Pair;
