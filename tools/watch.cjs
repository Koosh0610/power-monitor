// A late GitHub cron event is evaluated against the current IST clock, never its nominal slot.
'use strict';
const E=require('../docs/engine.js'), Race=require('../docs/race.js');
const minute=60000;
const schedules=[
 ['daily','settle',[10,40,70],450],           // 00:10, 00:40, 01:10 IST, catch up until 07:30
 ['daily','issue',[495,525,555,575],598],       // 08:15 to 09:58
 ['daily','score',[945,1065,1245],1395],        // 15:45 to 23:15
 ['monitor','pages',[12],90],
 ['monitor','compare',[612,702],780],           // 10:12 and 11:42
 ['monitor','pages',[972],1080]
];
function slots(ms){
 const day=E.dateIST(ms),midnight=Date.parse(day+'T00:00:00+05:30');
 const items=[];
 for(const [workflow,kind,times,stop] of schedules){
  const starts=times.map(t=>midnight+t*minute);
  const due=starts.filter(t=>t<=ms).at(-1),next=starts.find(t=>t>ms);
  const base={workflow,kind,delivery:E.day(day,1)};
  if(due&&ms<midnight+stop*minute)items.push({...base,at:due});
  if(next&&next-ms<=5*minute)items.push({...base,at:next})
 }
 return items
}
function needed(task,data,now){
 const {kind,at,delivery}=task,run=data?.runs?.[delivery],checked=Date.parse(data?.checked);
 if(kind==='issue')return !Race.eligible(delivery,run);
 if(kind==='score'||kind==='settle'){
  if(!data?.runs)return true;
  const last=kind==='settle'?E.day(delivery,-1):delivery;
  const pending=Object.entries(data.runs).some(([d,r])=>d<=last&&d>=E.day(delivery,-27)&&(!r.score||(Race.eligible(d,r)&&!r.race.scores)));
  return pending&&!(checked>=at&&now-checked<25*minute)
 }
 if(!(checked>=at))return true;
 if(kind==='compare'){
  const q=data.prices?.[delivery];
  if(!Race.vector(q?.curve)||!Number.isFinite(Date.parse(q?.issued))){
   const retry=Date.parse(E.day(delivery,-1)+'T10:35:00+05:30');
   return now>=retry&&now-checked>=15*minute
  }
 }
 return false
}
function busy(runs,now){
 return runs.some(r=>r.status!=='completed'||now-Date.parse(r.created_at)<8*minute)
}
async function read(url,options={}){
 const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000),...options});
 if(!res.ok)throw Error('HTTP '+res.status+' from '+new URL(url).pathname);
 return res.status===204?null:res.json()
}
function api(path,post=false){
 const repo=process.env.GITHUB_REPOSITORY;
 if(repo!=='Koosh0610/power-monitor'||!process.env.GITHUB_TOKEN)throw Error('Missing workflow identity');
 return read('https://api.github.com/repos/'+repo+'/'+path,{
  method:post?'POST':'GET',
  headers:{Authorization:'Bearer '+process.env.GITHUB_TOKEN,Accept:path.startsWith('contents/')?'application/vnd.github.raw+json':'application/vnd.github+json','Content-Type':'application/json'},
  ...(post?{body:JSON.stringify({ref:'main'})}:{})
 })
}
async function inspect(task){
 let data;
 try{
  data=task.workflow==='daily'?await api('contents/monitor.json?ref=daily'):
    await read('https://koosh0610.github.io/power-monitor/comparison.json?check='+Date.now())
 }catch(e){console.warn('Could not verify published data',e.message)}
 if(!needed(task,data,Date.now()))return 'complete or awaiting release';
 const endpoint='actions/workflows/'+task.workflow+'.yml/';
 const runs=(await api(endpoint+'runs?branch=main&per_page=12')).workflow_runs;
 if(busy(runs,Date.now()))return 'active or recently started';
 if(Date.now()<task.at)return 'standby';
 if(!slots(Date.now()).some(x=>x.at===task.at&&x.kind===task.kind))return 'window closed';
 if(process.argv.includes('--dry-run'))return 'would dispatch';
 await api(endpoint+'dispatches',true);
 return 'dispatched'
}
async function main(){
 let failures=0;
 console.log('Current IST',E.nowIST().slice(0,19));
 for(const task of slots(Date.now())){
  try{
   let result=await inspect(task);
   if(result==='standby'){
    // Briefly arm ahead of the requested minute, then recheck the primary workflow.
    const delay=task.at-Date.now();
    console.log(task.kind,'waiting',Math.ceil(delay/1000),'seconds');
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,delay)));
    result=await inspect(task)
   }
   console.log(E.nowIST(task.at).slice(11,16),task.kind,result)
  }catch(e){console.error(task.kind,e.message);failures++}
 }
 if(failures)process.exitCode=1
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={slots,needed,busy};
