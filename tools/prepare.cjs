const E=require('../docs/engine.js'),fs=require('node:fs');
fs.mkdirSync('private',{recursive:true});
const dam={},rtm={},wx={};
function rows(path,cb){let all=fs.readFileSync('../forecasting/'+path,'utf8').trim().split(/\r?\n/);
const head=all.shift().split(',');
for(let l of all)cb(l.split(','),head);
}
function add(o,d,b,a){o[d]??=Array(96).fill(null);o[d][+b-1]=a.map(v=>v===''?null:Number(v))}
rows('data/dam.csv',a=>add(dam,a[0],a[1],a.slice(2)));
rows('extension/rtm/iex_rtm.csv',a=>add(rtm,a[1],a[2],[a[7],a[3],a[4],a[5]]));
rows('extension/weather/features.csv',a=>add(wx,a[0],a[1],[a[8],a[9],a[11],a[12],a[13],...a.slice(2,8),...a.slice(14,18)]));
const f=fs.openSync('private/panel.bin','w'), dates=[];
let n=0;
for(let d='2023-05-01';d<='2026-12-23';d=E.day(d,1)){
 const result=E.prepare(d,dam,rtm,wx);
 if(!result.hasR||!result.hasW)continue;
 const panel=result.rows.flatMap((r,i)=>[...r,dam[d][i][0],result.old[i]]);
 n=panel.length/96;dates.push(d);fs.writeSync(f,Buffer.from(new Float64Array(panel.map(v=>v??NaN)).buffer));
}
fs.closeSync(f);
const info={dates,n,base:E.prepare(dates[0],dam,null,null).rows[0].length};
fs.writeFileSync('private/spec.json',JSON.stringify(info));
console.log(dates.length,dates.at(-1),n,info.base,dates.filter(d=>d>='2025-07-01').length);
