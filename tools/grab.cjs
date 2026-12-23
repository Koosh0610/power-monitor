/* One-off, locally time-stamped snapshot for offline use. Never uploads data. */
const E=require('../docs/engine.js'),fs=require('node:fs'),{execFileSync}=require('node:child_process');
const D=E.day(E.dateIST(),1),urls=E.urls(D),out={D};
fs.mkdirSync('private',{recursive:true});
for(const [k,u] of Object.entries(urls)){
 try{
  const raw=execFileSync('curl',['-fsSL','--max-time','40','--compressed',u],{maxBuffer:8e6});
  const z=JSON.parse(raw);
  out[k]=k==='wx'?E.parseWeather(D,z):E.parseMarket(z);
  out[k+'Time']=new Date().toISOString();
  console.log(k,Object.keys(out[k]).length, Object.keys(out[k]).at(-1));
 }catch(e){console.warn(k,e.message.slice(0,120));}
}
const data=E.prepare(D,out.dam,out.rtm,out.wx);
console.log(D,'features',data.rows[0].length,'RTM',data.hasR,'weather',data.hasW,'has actual',E.validDay(out.actual?.[D]));
if(fs.existsSync('private/ensemble.json')){
 const R=require('../docs/regional.js'),c=JSON.parse(fs.readFileSync('private/ensemble.json','utf8')).context,raw={};
 for(const [k,url] of Object.entries(R.urls(D,c))){
  raw[k]=JSON.parse(execFileSync('curl',['-fsSL','--max-time','60','--compressed',url],{maxBuffer:8e6}))
 }
 require('../docs/features.js').make(out,c,raw);
 fs.writeFileSync('private/regional.json',JSON.stringify(raw))
}
out.fetched=new Date().toISOString();
fs.writeFileSync('private/snapshot.json',JSON.stringify(out));
