// Only the selected ensemble and its required derived state. Never copy private/ into docs/.
const fs=require('node:fs'),zlib=require('node:zlib'),F=require('../docs/feed.js');
const {version,scale,columns,net,models,context:c,archive}=F.parseBundle(JSON.parse(fs.readFileSync('private/ensemble.json')));
const keys=['load','peak','resourceOrder','basicsolar','widesolar','basicwind','widewind','states','cities','regions','extraSites','holidays','codes','windOrder'];
const context=Object.fromEntries(keys.map(k=>[k,c[k]]));
context.gridFields=Object.keys(Object.values(c.grid).at(-1));
context.history={};
for(const d of Object.keys(c.history).sort().slice(-300)){
 const {m,wide,net,peak,proxy}=c.history[d];
 context.history[d]={m,wide,net,peak,proxy}
}
const dates=Object.keys(archive).sort();
function score(set){
 const er=set.flatMap(d=>archive[d].curve.map(([p],i)=>(p-archive[d].actual[i])/10));
 return {start:set[0],end:set.at(-1),days:set.length,mae:er.reduce((s,x)=>s+Math.abs(x),0)/er.length,rmse:Math.sqrt(er.reduce((s,x)=>s+x*x,0)/er.length)}
}
const benchmark=[score(dates.slice(0,488)),score(dates.slice(488)),score(dates)];
const out={version,scale,columns,net,models,context,archive:{},benchmark};
const buf=zlib.gzipSync(JSON.stringify(out),{level:9});
fs.mkdirSync('docs/model',{recursive:true});
fs.writeFileSync('docs/model/regional-v1.json.gz',buf);
console.log(buf.length,benchmark);
