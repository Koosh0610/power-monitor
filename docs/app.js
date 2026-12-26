'use strict';
const E=Engine,F=Feed,$=id=>document.getElementById(id);
const icons={
 prev:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',calendar:'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4',download:'M4 15v5h16v-5 M12 3v12 M7 10l5 5 5-5',
 avg:'M3 12h4l3-8 4 16 3-8h4',down:'M5 6l14 13 M8 19h11V8',up:'M5 18L18 5 M7 5h11v11',bolt:'M13 2L4 14h7l-1 8 10-13h-8z',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2'
};
const icon=(name,w=16)=>'<svg aria-hidden="true" width="'+w+'" height="'+w+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[name]+'"/></svg>';
const view=$('view'),fmt=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
const stamp=t=>t?new Date(t).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:false})+' IST':'—';
const today=()=>E.dateIST(),target=()=>E.day(today(),1),time=i=>E.hm(i)+'–'+E.hm(i+1);
const money=v=>Number.isFinite(v)?'₹'+(v/1000).toFixed(2):'—',pct=v=>Number.isFinite(v)?(100*v).toFixed(1)+'%':'—';
const nameOf=k=>({pair:'Regional ensemble · 50/50',full:'Portable · Market + weather',dam:'Gridline · DAM only',reference:'3-day reference'})[k]||'Unknown';
const tag=(s,c='')=>'<span class="pill '+c+'">'+s+'</span>';
const badge=r=>tag(r.type,r.type==='Issued'?'green':r.type==='Replay'?'':'amber');
const mode=()=>['performance','sources'].includes(location.hash.slice(1))?location.hash.slice(1):'forecast';
let db,model=window.GRID_PACK||null,cache=window.GRID_CACHE||null,log={},selected=target(),block=52,follow=true,filter='all',period='Issued',busy=false,storageOK=true,stale=false,refreshAt='',err='',lockHover=false;
const layer={v2:true,v3:true,forecast:true,external:true,actual:true};
const visibilityKey='gridline.visible';
try{
 const saved=JSON.parse(localStorage.getItem(visibilityKey));
 for(const k of Object.keys(layer))if(typeof saved?.[k]==='boolean')layer[k]=saved[k]
}catch{}
const key='gridline.v1';
const paired=()=>model?.version==='pair-01';
let pairProblem='',queuedRefresh=false;
const hosted=location.protocol.startsWith('http')&&!window.GRID_PACK;
let racePack=null,localRace=null,raceMessage='',intervalDays=0;
async function loadChallengers(){
 if(hosted&&!racePack)try{racePack=await Race.load()}catch{raceMessage='Using the published forecast record. Challenger weights unavailable.'}
}
function official(d){
 const r=board?.runs[d];return Race.eligible(d,r)?r.race:null
}
function supplemental(d){
 const q=recon[d]?.preview;
 return Race.preview(d,q)?q:null
}
function versions(d){
 const r=official(d);
 return localRace?.date===d&&localRace.verified?localRace:r||supplemental(d)
}
function compareLocal(data){
 const D=data.D,run=official(D);localRace=null;
 if(!racePack||!hosted)return;
 if(!data.pairRows){raceMessage='Missing regional inputs. Displaying available published forecasts.';return}
 try{
  const start=performance.now();
  const result=Race.infer(racePack,data.pairRows,D,run?.kumo,board?.runs||{},run?.fetched||data.fetched);
  const elapsed=Math.ceil(performance.now()-start);
  if(!run){raceMessage='v2 calculated locally. Waiting for a complete scheduled comparison.';return}
  const agree=(v,w)=>v.every((x,i)=>Math.abs(x-w[i])<.001);
  const verified=agree(result.v2,run.v2)&&agree(result.v3,run.v3)&&agree(Pair.infer(model,data.pairRows).curve.map(x=>x[0]),board.runs[D].curve.map(x=>x[0]));
  if(verified)localRace={...run,v2:result.v2,v3:result.v3,verified,date:D};
  raceMessage=verified?'All three curves verified in this browser. Challenger calculation took '+elapsed+' ms using the scheduled Kumo output.':'Inputs differ from issuance. Displaying the locked prices.'
 }catch{raceMessage='Browser check unavailable. Displaying the locked prices.'}
}
let board=null,boardError=false,publicError=false;
if(hosted)period='Scheduled';
async function publicHistory(){
 if(!hosted)return;
 try{
  const b=await Published.read();
  if(!board||b.checked>=board.checked){board=b;Published.sync(model,board)}
  boardError=false
 }catch{boardError=true}
}
function issuedRecord(d){
 const r=board?.runs[d];
 if(!r)return;
 const rows=cache?.D===d?cache?.actual?.[d]:cache?.dam?.[d];
 const actual=E.validDay(rows)?rows.map(a=>a[0]):log[d]?.actual;
 return {type:'Issued',kind:'pair',shared:true,fetched:r.fetched,curve:r.curve,actual:actual||null}
}

function note(msg){$('notice').textContent=msg;$('notice').hidden=!msg}
function store(){
 try{localStorage.setItem(key,JSON.stringify(log));storageOK=true}catch{storageOK=false}
}
function readPack(){
 return new Promise(resolve=>{
  try{
    const req=indexedDB.open('gridline-local',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('pack');
    req.onsuccess=()=>{db=req.result;let q=db.transaction('pack').objectStore('pack').get('model');q.onsuccess=()=>resolve(q.result);q.onerror=()=>resolve(null)};
    req.onerror=req.onblocked=()=>resolve(null)
  }catch{resolve(null)}
 });
}
function persistPack(p){
 if(!db){storageOK=false;return}
 const tx=db.transaction('pack','readwrite');
 tx.objectStore('pack').put(p,'model');
 tx.onabort=()=>note('Storage unavailable. Reimport the model next time.');
}
function recordFor(d){return issuedRecord(d)||(supplemental(d)?replayRecord(d):null)||(log[d]?.kind==='pair'?log[d]:null)||replayRecord(d)||log[d]||model?.archive?.[d]}
function dates(){return [...new Set([...Object.keys(model?.archive||{}),...Object.keys(board?.runs||{}),...Object.keys(log),...Object.keys(recon).filter(d=>d<=today())])].sort()}
function recordData(o,fresh=false){
 if(paired()&&o.regional&&!o.pairRows)o.pairRows=Discovery.make(o,model.context,o.regional).rows;
 const p=F.record(o,model);
 if(p.type==='Issued'){
  const now=new Date().toISOString();
  if(!fresh||!F.onTime(o.D,now))p.type='Preview';
  else p.fetched=now;
 }
 const old=log[o.D];
 if(paired()&&p.kind!=='pair'&&p.type==='Late preview')p.type='Preview';
 log[o.D]=F.merge(old,p);
 for(const [d,rows] of Object.entries(o.dam||{}))if(log[d]&&!log[d].actual&&E.validDay(rows))log[d].actual=rows.map(a=>a[0]);
 cache=o;store();
 if(defaultDay&&recordFor(today())){selected=today();block=currentSlot();follow=false;defaultDay=false}
 else if(follow)selected=o.D;
}
function issues(){
 if(!storageOK)return 'Local storage is unavailable. Export your log before closing and keep the model bundle.';
 if(publicError)return 'Could not load the public ensemble. Reload the page to retry. Check the model name below the chart.';
 if(err)return err;
 if(paired()&&selected===target()&&recordFor(selected)?.kind!=='pair'&&recordFor(selected))return 'Ensemble unavailable. Showing '+nameOf(recordFor(selected).kind)+' as a fallback. '+pairProblem;
 if(!recordFor(selected))return '';
 if(selected!==target()&&follow)return 'Showing the latest available curve. Today’s run is not ready.';
 if(selected===target()&&recordFor(selected).kind==='dam')return 'One or more live inputs are missing. This preview uses the DAM-only model.';
 if(selected===target()&&!model)return 'The model is unavailable. Showing the reference forecast. Reload to retry.';
 return '';
}
async function refresh(){
 if(busy)return;
 busy=true;$('refresh').disabled=true;$('refresh').classList.add('busy');
 try{
  const D=target(),[data]=await Promise.all([F.load(D),publicHistory(),monitorData(),loadChallengers(),(async()=>{
   try{const u=new URL(E.urls(D).rtm);u.searchParams.set('fromDate',E.day(D,-6).split('-').reverse().join('-'));realtime=E.parseMarket(await F.getURL(u.href))}catch{}
  })()]);
  if(defaultDay&&official(D)){selected=D;follow=true;defaultDay=false;block=currentSlot()}
  if(hosted&&data.dam&&defaultDay&&(recon[today()]||board?.runs[today()])){
   cache=data;selected=today();follow=false;defaultDay=false;block=currentSlot();render()
  }
  pairProblem='';
  if(paired()&&data.dam){
   try{await Live.extend(data,model,db)}
   catch{pairProblem='Check regional weather, grid reports and history under Data sources.'}
   data.fetched=new Date().toISOString()
  }
  if(D!==target())throw Error('Date changed');
  recordData(data,true);compareLocal(data);
  refreshAt=data.fetched;stale=false;err='';
  if(pairProblem&&recordFor(D)?.kind==='pair')err='Ensemble refresh incomplete. Showing the previously saved ensemble curve.';
  if(data.errors.actual)err='Could not check the auction result. Published prices and error metrics may be delayed.';
  if(!E.validDay(data.rtm?.[E.day(D,-1)],32)||!E.validDay(data.rtm?.[E.day(D,-2)])||!data.wx)err='Partial feed refresh. Check Data sources for model and input status.';
 }catch{
  stale=true;err='Market refresh failed or 28 complete auctions are not yet available. '+(dates().length?'Showing saved data.':'Retry after IEX publishes the next complete day.');
 }finally{
  busy=false;$('refresh').disabled=false;$('refresh').classList.remove('busy');render();if(queuedRefresh){queuedRefresh=false;refresh()}
 }
}
function metric(label,value,unit,caption,sym,color='blue'){
 return '<div class="metric"><div><span class="tile '+color+'">'+icon(sym)+'</span>'+label+'</div><b>'+value+' <em>'+unit+'</em></b><small>'+caption+'</small></div>';
}
function heading(title,subtitle,actions=''){
 return '<div class="row intro"><div><div class="eyebrow">IEX &nbsp;/&nbsp; Day-ahead market</div><h1>'+title+'</h1><p>'+subtitle+'</p></div><div class="line">'+actions+'</div></div>';
}
const provider='https://power.arborum.ai/markets/';
let comparisons={},recon={},compAt='',perUnit=false,defaultDay=true,realtime={};
const priceLabel=()=>perUnit?'₹/kWh':'₹/MWh';
const valueOfPrice=v=>Number.isFinite(v)?(perUnit?(v/1000).toFixed(2):Math.round(v).toLocaleString('en-IN')):'—';
const shortName=d=>new Date(d+'T00:00Z').toLocaleDateString('en-GB',{timeZone:'UTC',weekday:'short',day:'numeric'});
const fullName=d=>new Date(d+'T00:00Z').toLocaleDateString('en-GB',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long'});
const pastWeek=()=>Array.from({length:7},(_,i)=>E.day(today(),i-5));
const accuracyText=n=>Number.isFinite(n)?n.toFixed(1)+'%':'—';
function dayComparison(r,arborum){
 const run=r.shared?board?.runs[selected]:null,locked=official(selected);
 const scores=locked?.scores,q=locked||supplemental(selected);
 const first=r.kind==='reference'?'Reference':r.type==='Replay'?'v1 replay':r.type==='Issued'?'Gridline v1':'v1 preview';
 const rows=[[first,r.curve.map(x=>x[0]),scores?.[0]||run?.score],
  ['Gridline v2',q?.v2,scores?.[1]],['Gridline v3',q?.v3,scores?.[2]],
  ['Arborum',arborum?.curve]];
 const settled=Race.vector(r.actual);
 const body=rows.map(([name,prices,saved])=>{
  const score=Race.dayScore(prices,r.actual)||(Number.isFinite(saved?.mae)?saved:null);
  const cells=!prices?'<td colspan="2">No forecast</td>':!score?'<td colspan="2">Pending</td>':
    '<td class="accuracy">'+accuracyText(score.accuracy)+'</td><td>'+score.mae.toFixed(2)+'</td>';
  return '<tr><th scope="row">'+name+'</th>'+cells+'</tr>'
 }).join('');
 const note=!settled?(run?.score?'Saved scores · IEX feed unavailable':'Awaiting 96 IEX prices'):
  r.actual.includes(0)?'Zero price · percentage unavailable':'96 blocks · MAE in p/kWh';
 return '<h3>Day accuracy</h3><table aria-label="Scores for '+fmt(selected)+'"><thead><tr><th>Model</th><th>Accuracy</th><th>MAE</th></tr></thead><tbody>'+body+'</tbody></table>'+
  '<p>'+note+'</p><details><summary>How is this calculated?</summary><p>Accuracy is 100% minus the average absolute percentage error. Each of the 96 blocks counts equally. For each block, divide the absolute forecast error by the IEX price. Low prices can make the score negative. A zero price leaves accuracy undefined.</p><p>MAE is the mean absolute error in paise/kWh. All available models use the same IEX prices, even when hidden. Replays and previews are excluded from scheduled results.</p></details>'
}
async function monitorData(quick=false){
 if(!hosted)return;
 const get=async name=>{
  const r=await fetch(name+'.json?minute='+Math.floor(Date.now()/60000),{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw Error('Missing chart data');
  return r.json()
 };
 const allowed=pastWeek();
 const [a,g]=await Promise.all([get('comparison').catch(()=>null),quick&&(official(target())||supplemental(target()))?null:get('recent').catch(()=>null)]);
 if(compAt&&Date.now()-Date.parse(compAt)>=30*3600000){comparisons={};compAt=''}
 if(a&&(!compAt||a.checked>compAt)&&Date.now()-Date.parse(a.checked)<30*3600000){
  comparisons={};compAt=a.checked;
  for(const d of allowed){
   const z=a.prices?.[d];
   if(z?.curve?.length===96&&z.curve.every(v=>Number.isFinite(v)&&v>=0&&v<=10000)&&Number.isFinite(Date.parse(z.issued)))comparisons[d]=z
  }
 }
 if(!g?.replays)return;
 recon={};
 for(const d of allowed){
  const r=g.replays[d];
  if(r?.curve?.length===96&&r.curve.every(q=>q?.length===6&&q.every(Number.isFinite))&&[r.load,r.wind,r.solar].every(Number.isFinite))recon[d]=r
 }
}
function replayRecord(d){
 if(!recon[d]||d>target())return null;
 const actual=cache?.D===d?cache?.actual?.[d]:cache?.dam?.[d];
 const q=supplemental(d);
 return {kind:'pair',type:q?.type||'Replay',fetched:q?.fetched,curve:recon[d].curve,actual:E.validDay(actual)?actual.map(x=>x[0]):log[d]?.actual||null}
}
function navDate(){
 const week=pastWeek();
 if(!week.includes(selected))week.unshift(selected);
 return '<section class="week" aria-label="Delivery days">'+week.map(d=>{
  const data=recordFor(d),label=d===today()?'Today':d===target()?'Tomorrow':'';
  return '<button class="daychip '+(label==='Tomorrow'?'nextday ':'')+(d===selected?'selected':'')+'" data-day="'+d+'" aria-pressed="'+(selected===d)+'" '+(!data?'disabled title="No Gridline forecast available"':'')+'><small>'+(label||shortName(d).split(' ')[0])+'</small><b>'+d.slice(8)+' '+fmt(d).split(' ')[1]+'</b></button>'
 }).join('')+'</section>'
}
function showDay(d){
 if(!recordFor(d))return;
 defaultDay=false;selected=d;follow=d===target();lockHover=false;filter='all';
 block=currentSlot();
 if(mode()!=='forecast')location.hash='forecast';else render();
}
function currentSlot(){
 const t=E.nowIST();return 4*Number(t.slice(11,13))+Math.floor(Number(t.slice(14,16))/15)
}
function smallTrend(rows,colors,labels){
 const vals=rows.flat().filter(Number.isFinite);
 if(!vals.length)return '';
 let lo=Math.min(...vals),hi=Math.max(...vals);
 if(lo===hi){hi+=1;lo-=1}
 const x=i=>55+690*i/Math.max(1,rows[0].length-1),y=v=>120-(v-lo)/(hi-lo)*102;
 let out='<svg class="trend" viewBox="0 0 765 158" role="img" aria-label="Trend by time">';
 for(let i=0;i<=2;i++){
  const v=lo+(hi-lo)*i/2;
  out+='<path d="M55 '+y(v)+' H745" stroke="#dce4ed"/><text x="46" y="'+(y(v)+4)+'" text-anchor="end">'+Math.round(v).toLocaleString('en-IN')+'</text>'
 }
 rows.forEach((row,j)=>{
  let d='',pen=false;
  row.forEach((v,i)=>{if(!Number.isFinite(v)){pen=false;return}d+=(pen?'L':'M')+x(i)+' '+y(v);pen=true});
  out+='<path d="'+d+'" fill="none" stroke="'+colors[j]+'" stroke-width="2.3"/>';
  if(row.length<10)row.forEach((v,i)=>{if(Number.isFinite(v))out+='<circle cx="'+x(i)+'" cy="'+y(v)+'" r="4" fill="'+colors[j]+'"><title>'+labels[i]+' · '+Math.round(v)+'</title></circle>'})
 });
 labels.forEach((label,i)=>{if(label)out+='<text x="'+x(i)+'" y="149" text-anchor="middle">'+label+'</text>'});
 return out+'</svg>'
}
function below(r){
 const z=recon[selected],days=pastWeek().filter(d=>recon[d]);
 const rt=realtime[selected]||cache?.rtm?.[selected],actual=r.actual;
 const mini=(label,val,desc)=>'<div><small>'+label+'</small><strong>'+val+'</strong><small>'+desc+'</small></div>';
 const h=days.map(d=>shortName(d));
 let result='';
 if(rt?.some(Boolean)){
  const prices=rt.map(a=>a?.[0]??null),j=prices.findLastIndex(Number.isFinite);
  result+='<section class="card section"><div class="row"><h2>Real-time market</h2><p>'+time(j)+' IST · ₹'+Math.round(prices[j]).toLocaleString('en-IN')+'/MWh</p></div><p>Published RTM price in green'+(actual?' · Day-ahead clearing price in navy':'')+' · ₹/MWh</p>'+smallTrend([prices,...(actual?[actual]:[])],['#008465','#263755'],prices.map((_,i)=>i%12===0?E.hm(i):''))+'</section>'
 }
 if(z){
  result+='<section class="card section"><div class="row"><h2>Demand and renewable generation</h2><p>Gridline · '+fullName(selected)+'</p></div><div class="ribbon triple">'+mini('Demand forecast',Math.round(z.load).toLocaleString('en-IN'),'GWh')+mini('Solar forecast',Math.round(z.solar).toLocaleString('en-IN'),'GWh')+mini('Wind forecast',Math.round(z.wind).toLocaleString('en-IN'),'GWh')+'</div><div class="twotrends"><div><p>Daily demand · GWh</p>'+smallTrend([days.map(d=>recon[d].load)],['#008465'],h)+'</div><div><p>Solar in orange · Wind in teal · GWh</p>'+smallTrend(['solar','wind'].map(k=>days.map(d=>recon[d][k])),['#d67b21','#008b83'],h)+'</div></div><p>Reconstructed regional forecasts. These estimates use weather and lagged grid reports.</p></section>'
 }
 return result
}
function forecast(){
 const r=recordFor(selected);
 if(!r)return '<section class="card empty first"><h2>'+(busy?'Loading day-ahead prices…':'Waiting for market inputs')+'</h2><p>Regional ensemble · IEX India · 96 delivery blocks</p><a href="#sources">Check data sources →</a></section>';
 const q=versions(selected),a=comparisons[selected];
 const label=official(selected)?'v1 · v2 · v3 locked by '+stamp(q.fetched):
  q?((r.shared?'v2 · v3':'v1 · v2 · v3')+' · '+q.type+' · '+stamp(q.fetched)+' · Excluded from live scores'):
   (r.kind==='pair'?'v1 only':'Fallback')+' · No three-model comparison';
 const key=(k,t,c)=>'<button class="legend" data-key="'+k+'" aria-controls="plot" aria-pressed="'+layer[k]+'"><i class="sw '+c+'"></i>'+t+'<i class="toggle" aria-hidden="true"></i></button>';
 const status=q?.type&&!r.shared?(r.type==='Replay'?'Reconstructed with historical inputs':'Generated after the 10:00 IST cutoff'):r.type==='Replay'?'Gridline replay · excluded from live MAE':r.type==='Issued'?(r.shared?'v1 issued':'Local forecast')+' · '+stamp(r.fetched):r.type+' · excluded from live MAE';
 const facts=r.kind==='pair'?'v1 · Regional ensemble · 50/50':nameOf(r.kind);
 return '<div class="row intro"><div class="tit"><div class="eyebrow">IEX &nbsp; / &nbsp; DAM &nbsp; / &nbsp; India</div><h1>Day-ahead prices</h1></div><button id="export" aria-label="Export selected day as CSV">'+icon('download')+'Export CSV</button></div>'+
 navDate()+(hosted?'<div class="racebar"><span>'+label+'</span><a href="#performance">Compare live scores →</a></div>':'')+'<section class="card mainplot"><div class="plotgrid"><div class="panel">'+
 '<div class="row titleline"><div><h2>'+fullName(selected)+'</h2><p>'+status+'</p></div><div class="switch"><button data-unit="m" aria-pressed="'+!perUnit+'">₹/MWh</button><button data-unit="k" aria-pressed="'+perUnit+'">₹/kWh</button></div></div>'+
 '<div class="keys" role="group" aria-label="Toggle chart lines">'+key('forecast',r.kind==='reference'?'Reference':'Gridline v1','')+(q?key('v2','Gridline v2','v2')+key('v3','Gridline v3','v3'):'')+(r.actual?key('actual','IEX actual','actual'):'')+(a?key('external','Arborum','external'):'')+'</div>'+
 '<svg id="plot" class="plot" role="img" tabindex="0" aria-label="Day-ahead prices in '+priceLabel()+'. Use left and right arrows to select a block."></svg>'+
 '<div class="scrub"><input aria-label="Delivery block" id="slider" min="0" max="95" step="1" type="range" value="'+block+'"></div>'+
 '</div><aside class="readout"><div id="detail"></div><div class="comparison">'+dayComparison(r,a)+'</div></aside></div>'+
 '<div class="statusbar"><span>'+facts+'</span><span>96 blocks · IST</span>'+(compAt?'<span id="comparisonTime">Arborum checked '+stamp(compAt)+'</span>':'')+'<a href="'+provider+'" target="_blank" rel="noreferrer">Arborum Labs · '+(a?'issued '+stamp(a.issued):'comparison unavailable')+' ↗</a></div></section>'+
 below(r)+'<section class="card"><div class="row tableHead"><div><h2>Delivery blocks</h2><p>15-minute intervals · IST · ₹/kWh</p></div><select id="filter" aria-label="Filter delivery blocks">'+[['all','All 96 blocks'],['cap','High ceiling risk'],['morning','Morning · 06–10'],['solar','Midday · 10–15'],['eve','Evening · 18–22']].map(([v,t])=>'<option '+(filter===v?'selected':'')+' value="'+v+'">'+t+'</option>').join('')+'</select></div>'+
 '<div class="heat" id="heat">'+r.curve.map(([v],i)=>'<button title="'+time(i)+' · '+money(v)+'" aria-label="'+time(i)+'" data-block="'+i+'" style="background:hsl('+(155+v/1000)+' 52% '+(94-68*v/10000)+'%)"></button>').join('')+'</div><div class="scroller" id="blocks"></div></section>'
}
let geometry;
function draw(){
 const svg=$('plot'),r=recordFor(selected);if(!svg||!r)return;
 const W=svg.clientWidth,H=svg.clientHeight,narrow=W<610,L=narrow?39:58,R=W-(narrow?9:18),B=H-38,T=16;
 chartWidth=W;
 const x=i=>L+(R-L)*i/96,y=v=>T+(B-T)*(1-v/12000);
 const v=versions(selected);
 const lines=[['forecast','Gridline v1','#008463',r.curve.map(q=>q[0])],['v3','Gridline v3','var(--v3)',v?.v3],['v2','Gridline v2','#375ad3',v?.v2],['external','Arborum','var(--arborum)',comparisons[selected]?.curve],['actual','IEX actual','#263755',r.actual]].filter(([k,,,a])=>layer[k]&&a);
 geometry={x,y,lines,B,T};
 let s='<g fill="#5d6c68" font-size="'+(narrow?10:12)+'">';
 for(let i=0;i<=12000;i+=3000)s+='<path d="M'+L+' '+y(i)+'H'+R+'" stroke="#e1e8e5"/><text text-anchor="end" x="'+(L-(narrow?5:11))+'" y="'+(y(i)+4)+'">'+valueOfPrice(i)+'</text>';
 for(let i=0;i<96;i+=narrow?24:12)s+='<text text-anchor="middle" x="'+x(i)+'" y="'+(B+27)+'">'+E.hm(i)+'</text>';
 s+='</g>';
 const path=a=>a.map((v,i)=>(i?'L':'M')+x(i+.5).toFixed(1)+' '+y(v).toFixed(2)).join('');
 if(!lines.length)s+='<text x="'+((L+R)/2)+'" y="'+((T+B)/2)+'" text-anchor="middle" fill="#46645b" font-size="13">Turn on a line above to view prices</text>';
 for(const [k,title,color,v] of lines){
  const dash=k==='external'?'8 5':k==='v2'?'3 3':'none';
  const width=k==='forecast'?2.8:k==='v3'?2.6:k==='external'?2.4:2;
  s+='<g data-series="'+k+'"><path data-trace="'+k+'" d="'+path(v)+'" stroke="'+color+'" stroke-width="'+width+'" stroke-linejoin="round" fill="none" stroke-dasharray="'+dash+'"/>';
  if(k==='external'){
   const step=narrow?16:8;
   for(let i=step/2;i<96;i+=step){
    s+='<path class="diamond" transform="translate('+x(i+.5)+' '+y(v[i])+')" d="M0 -4L4 0L0 4L-4 0Z" stroke="'+color+'" stroke-width="2" fill="white"/>';
   }
  }
  s+='</g>';
 }
 svg.innerHTML=s+'<g id="marker"></g>';
 function select(e){block=Math.max(0,Math.min(95,Math.floor((e.clientX-svg.getBoundingClientRect().left-L)*96/(R-L))));inspect()}
 svg.onpointermove=e=>{if(!lockHover&&e.pointerType==='mouse')select(e)};
 svg.onclick=e=>{select(e);lockHover=!lockHover};
 svg.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();stepBlock(e.key==='ArrowLeft'?-1:1)}if(e.key==='Escape')lockHover=false};
 $('slider').oninput=e=>{block=+e.target.value;lockHover=true;inspect()};
 const active=document.querySelector('.daychip.selected');
 if(active){const row=active.parentElement;row.scrollLeft=Math.max(0,active.offsetLeft-Math.floor(row.clientWidth/active.offsetWidth/2)*(active.offsetWidth+6))}
 inspect()
}
function stepBlock(n){block=Math.max(0,Math.min(95,block+n));lockHover=true;inspect()}
function inspect(){
 const i=block,r=recordFor(selected);
 if(!r||!$('marker')||!geometry)return;
 const {x,y,lines,B,T}=geometry,X=x(i+.5);
 $('marker').innerHTML='<rect x="'+(X-4)+'" y="'+(T-4)+'" width="8" height="'+(B-T+4)+'" fill="#07182514"/>'+lines.map(([k,t,c,v])=>'<circle cx="'+X+'" cy="'+y(v[i])+'" r="4.8" fill="'+c+'" stroke="white" stroke-width="1.8"/>').join('');
 const classes={forecast:'modelprice',v2:'pricev2',v3:'pricev3',external:'arbprice',actual:'iexprice'};
 const field=([k,name,,prices])=>'<div class="reading '+classes[k]+'"><span>'+(k==='forecast'&&r.kind==='reference'?'Reference':name)+'</span><strong>'+valueOfPrice(prices[i])+'</strong></div>';
 const order=['forecast','v2','v3','external','actual'];
 $('detail').innerHTML='<div class="kicker">Block '+String(i+1).padStart(2,'0')+' / 96 <span>'+priceLabel()+'</span></div>'+
  '<div class="slot">'+time(i)+' <small>IST</small></div>'+
  order.map(k=>lines.find(line=>line[0]===k)).filter(Boolean).map(field).join('');
 $('slider').value=i;$('slider').setAttribute('aria-valuetext',time(i));
 document.querySelectorAll('[data-block].active,[data-block].sel').forEach(e=>e.classList.remove('active','sel'));
 document.querySelectorAll('[data-block="'+i+'"]').forEach(e=>e.classList.add(e.tagName==='TR'?'sel':'active'))
}

function blockTable(){
 let r=recordFor(selected);if(!r||!$('blocks'))return;
 const v=versions(selected);
 const entries=r.curve.map((q,i)=>({q,i})).filter(({q,i})=>filter==='all'||filter==='cap'&&(r.kind==='pair'?q[3]>=.5:q[0]>=9999.995)||filter==='morning'&&i>=24&&i<40||filter==='solar'&&i>=40&&i<60||filter==='eve'&&i>=72&&i<88);
 $('blocks').innerHTML=entries.length?'<table><thead><tr><th>Block &nbsp; / &nbsp; Time</th><th>Gridline v1</th>'+(v?'<th>v2</th><th>v3</th>':'')+'<th>Arborum</th>'+(r.actual?'<th>Actual</th><th>v1 error · p/kWh</th>':'')+'<th>v1 cap probability</th></tr></thead><tbody>'+
 entries.map(({q,i})=>'<tr data-block="'+i+'"><td><span class="dim">'+String(i+1).padStart(2,'0')+'</span>'+time(i)+'</td><td class="mark">'+money(q[0])+'</td>'+(v?'<td>'+money(v.v2[i])+'</td><td>'+money(v.v3[i])+'</td>':'')+'<td>'+money(comparisons[selected]?.curve[i])+'</td>'+(r.actual?'<td>'+money(r.actual[i])+'</td><td>'+(Math.abs(q[0]-r.actual[i])/10).toFixed(2)+'</td>':'')+'<td>'+pct(q[3])+'</td></tr>').join('')+'</tbody></table>':'<p class="pad">No blocks match this filter.</p>';
}
let chartWidth=0;
function matched(){
 const runs=Object.entries(board?.runs||{}).filter(([d])=>!intervalDays||d>=E.day(target(),1-intervalDays));
 return {...Race.results(Object.fromEntries(runs)),total:runs.length}
}
function leaderboard(){
 const {eligibleDays,scored,stats,total}=matched(),n=scored.length;
 const titles=['Regional ensemble','Extended LightGBM','Kumo + daily correction'];
 const fixed=v=>v==null?'—':v.toFixed(2);
 const best=n?Math.min(...stats.map(s=>s.mae)):null;
 const row=([d,r])=>{
  const scores=r.race.scores;
  return '<tr data-day="'+d+'"><td><button class="txtbtn">'+fmt(d)+'</button></td><td>'+stamp(r.race.fetched)+'</td>'+
   (scores?scores.map(v=>'<td>'+fixed(v.mae)+'<small class="daypct">'+accuracyText(v.accuracy)+'</small></td>').join(''):'<td colspan="3">Awaiting IEX auction</td>')+'</tr>'
 };
 return '<section class="card compare"><div class="row comparetop"><div><h2>Live model comparison</h2><p>Mean absolute error · paise/kWh · Lower is better</p></div>'+
 '<div class="line"><select aria-label="Comparison period" id="horizon">'+[0,7,30,60].map(x=>'<option value="'+x+'" '+(intervalDays===x?'selected':'')+'>'+(x?x+' delivery days':'All dates')+'</option>').join('')+'</select><button id="raceExport" '+(eligibleDays.length?'':'disabled')+'>'+icon('download')+'Export comparison</button></div></div>'+
 '<div class="matchgrid">'+stats.map((v,i)=>'<div class="entry v'+(i+1)+'"><div class="row"><b>Gridline v'+(i+1)+'</b>'+(n&&v.mae===best?tag('Lowest MAE','green'):'')+'</div><p>'+titles[i]+'</p><strong>'+fixed(v?.mae)+'</strong><p>'+(v?v.wins+' daily wins · RMSE '+fixed(v.rmse)+' · Bias '+fixed(v.bias):'No matched scores yet')+'</p></div>').join('')+'</div>'+
 '<div class="matchnote"><b>'+n+' matched '+(n===1?'day':'days')+' · '+(n*96).toLocaleString('en-IN')+' blocks</b><p>Only complete forecasts locked by 10:00 IST before the auction count. '+(eligibleDays.length-n)+' pending · '+(total-eligibleDays.length)+' v1-only. Replays are excluded.</p>'+
 (n<30?'<p>Early results. Aim for at least 30 matched days before choosing a model.</p>':'')+'</div>'+
 (eligibleDays.length?'<div class="scroller"><table id="matches"><thead><tr><th>Delivery</th><th>Locked by</th><th>v1 MAE<small class="daypct">Day accuracy</small></th><th>v2 MAE<small class="daypct">Day accuracy</small></th><th>v3 MAE<small class="daypct">Day accuracy</small></th></tr></thead><tbody>'+eligibleDays.map(row).join('')+'</tbody></table></div>':'')+
 '<details><summary>How the forecasts differ</summary><p>v1 averages a ceiling-aware tree model and three transformers. v2 is trial 434 with regional inputs and an extra year of training history. v3 combines two trial 200 trees with Kumo Large, similar past auctions and a rolling 56-day correction.</p><p>Weights and reference histories are frozen at June 2025. The correction builds from live errors. Each day carries equal weight, and ties earn no win. Arborum is shown separately on Forecast.</p><p>GitHub Actions runs Kumo Large. Your browser evaluates the other models and verifies the next delivery. '+raceMessage+'</p></details></section>'
}
function exportComparison(){
 const metrics=['mae','rmse','bias','accuracy'];
 const rows=[['delivery_date','v1_utc','comparison_utc','scored_utc',...[1,2,3].flatMap(i=>metrics.map(m=>'v'+i+'_'+m+(m==='accuracy'?'_pct':'_paise_kwh')))]];
 for(const [d,r] of matched().eligibleDays)rows.push([d,r.fetched,r.race.fetched,r.race.scored||'',...[0,1,2].flatMap(i=>metrics.map(m=>r.race.scores?.[i]?.[m]??''))]);
 download('gridline-comparison-'+today()+'.csv',rows.map(a=>a.join(',')).join('\r\n'),'text/csv')
}

function scheduledPanel(){
 const all=Object.entries(board?.runs||{}).sort(([a],[b])=>b.localeCompare(a));
 const scores=all.filter(([,r])=>r.score).map(([,r])=>r.score);
 const avg=k=>scores.length?E.mean(scores.map(x=>x[k])).toFixed(2):'—';
 const last=board?'Last check '+stamp(board.checked):'Waiting for the first scheduled check';
 let page=heading('Forecast performance','Scheduled DAM forecasts · All times IST',
 '<select id="period" aria-label="Performance group"><option value="Scheduled">Scheduled forecasts</option><option value="Replay">v1 historical backtest</option><option value="Issued">This browser · on time</option><option value="Late preview">This browser · late</option></select>'+
 '<button id="scoreExport" '+(all.length?'':'disabled')+'>'+icon('download')+'Export scores</button>');
 page+=leaderboard()+'<h2 class="raceheading">Gridline v1 · All scheduled dates</h2><section class="card metrics">'+metric('Mean absolute error',avg('mae'),'p / kWh','Average absolute price miss','avg')+
 metric('Root mean square error',scores.length?Math.sqrt(E.mean(scores.map(r=>r.rmse**2))).toFixed(2):'—','p / kWh','Gives larger misses more weight','up','amber')+
 metric('Mean bias',avg('bias'),'p / kWh','Positive means overprediction','clock')+
 metric('Scored days',scores.length,'',scores.length*96+' quarter-hours','calendar','green')+'</section>';
 page+='<section class="card pad timing"><div class="row"><h2>Daily schedule</h2>'+tag(boardError?'Record unavailable':last,boardError?'amber':'')+'</div>'+
 '<p class="note"><b>08:15 · 08:45 · 09:15 · 09:35</b> &nbsp; The first complete forecast before 10:00 is saved for tomorrow. The page can be closed.</p>'+
 '<p class="note"><b>15:45 · 17:45 · 20:45</b> &nbsp; Check for all 96 auction results. A delay leaves the score pending until a later check.</p>'+
 '<p class="note">Start times may slip. <a href="https://github.com/Koosh0610/power-monitor/actions/workflows/watch.yml" target="_blank" rel="noreferrer">Backup checks ↗</a> · <a href="https://github.com/Koosh0610/power-monitor/actions/workflows/daily.yml" target="_blank" rel="noreferrer">View job status ↗</a></p></section>';
 if(!all.length)page+='<section class="card empty"><h2>'+(boardError?'Shared record unavailable':'No scheduled forecasts scored yet')+'</h2><p>'+(boardError?'Check job status and refresh.':'Only on-time forecasts enter these metrics. Late previews and historical replays stay separate.')+'</p><button id="backtest" class="primary">View historical backtest</button></section>';
 else page+='<section class="card"><div class="tableHead"><h2>Daily errors</h2><p>Choose a delivery day to inspect its 96 blocks. Positive bias means overprediction.</p></div><div class="scroller"><table><thead><tr><th>Delivery</th><th>Issued IST</th><th>MAE · p/kWh</th><th>Day accuracy</th><th>RMSE</th><th>Bias</th></tr></thead><tbody>'+all.map(([d,r])=>'<tr data-day="'+d+'"><td><button class="txtbtn">'+fmt(d)+'</button></td><td>'+stamp(r.fetched)+'</td>'+(r.score?['mae','accuracy','rmse','bias'].map(k=>'<td>'+(k==='accuracy'?accuracyText(r.score[k]):r.score[k].toFixed(2))+'</td>').join(''):'<td colspan="4">Pending all 96 prices</td>')+'</tr>').join('')+'</tbody></table></div></section>';
 return page
}
function performanceView(){
 if(hosted&&period==='Scheduled')return scheduledPanel();

 const data=period==='Replay'?model?.archive||{}:log;
 const entries=Object.keys(data).sort().reverse().filter(d=>period==='Replay'||(data[d].type===period&&data[d].kind===(paired()?'pair':'full')));
 const scored=entries.filter(d=>data[d].actual);
 let html=heading('Forecast performance',(paired()?'Regional ensemble · ':'Portable model · ')+'The 10:00 IST cutoff applies to all on-time forecasts.',
  '<select id="period" aria-label="Performance group">'+[...(hosted?[['Scheduled','Scheduled forecasts']]:[]),['Issued',hosted?'This browser · on time':'On-time forecasts'],['Late preview',hosted?'This browser · late':'Late previews'],['Replay','Historical backtest']].map(([v,t])=>'<option '+(period===v?'selected':'')+' value="'+v+'">'+t+'</option>').join('')+'</select><button id="exportLog">'+icon('download')+'Export log</button>');
 if(period==='Replay'&&model?.benchmark){
  return html+'<section class="card"><div class="tableHead"><h2>Gridline v1 historical backtest</h2><p>Retrospective estimates. Excluded from the scheduled record.</p></div><div class="scroller"><table><thead><tr><th>Period</th><th>Days</th><th>MAE · p/kWh</th><th>RMSE · p/kWh</th></tr></thead><tbody>'+model.benchmark.map(b=>'<tr><td>'+fmt(b.start)+' – '+fmt(b.end)+'</td><td>'+b.days+'</td><td>'+b.mae.toFixed(2)+'</td><td>'+b.rmse.toFixed(2)+'</td></tr>').join('')+'</tbody></table></div></section>'
 }
 if(!scored.length){
   html+='<section class="card empty"><h2>'+(period==='Replay'?'No model archive loaded':entries.length?'Awaiting published results':'No '+(period==='Issued'?'on-time forecasts':'late previews')+' yet')+'</h2><p>'+(period==='Replay'?'Import a private bundle under Data sources to see historical scores.':'These runs are saved only in this browser. The scheduled forecast history runs independently on GitHub.')+'</p>'+(model&&period!=='Replay'?'<button id="backtest" class="primary">View historical backtest</button>':'<a href="#sources">View data sources →</a>')+'</section>';
 }else{
   const points=scored.map(d=>F.summary(data[d]).mae),mae=E.mean(points);
   const bias=E.mean(scored.map(d=>E.mean(data[d].curve.map(([v],i)=>v-data[d].actual[i]))/10));
   html+='<section class="card metrics">'+metric('Mean absolute error',mae.toFixed(2),'p / kWh','Across scored blocks','avg')+
     metric('Mean bias',bias.toFixed(2),'p / kWh','Positive means overprediction','clock')+
     (paired()?metric('Main backtest','41.16','p / kWh','488 historical days','bolt','green'):metric('Scored blocks',scored.length*96,'','15-minute intervals','bolt','green'))+
     metric('Scored days',scored.length,'',scored.length*96+' quarter-hours','calendar')+'</section>';
   if(period==='Replay')html+='<p class="desc">Retrospective '+(paired()?'regional ensemble':'portable model')+' run · '+fmt(scored.at(-1))+' to '+fmt(scored[0])+'. Includes the later 53-day check. These prices were reconstructed after publication.</p>';
 }
 if(entries.length)html+='<section class="card"><div class="tableHead"><h2>Forecast history</h2><p>Select a day to inspect the full curve.</p></div><div class="scroller"><table><thead><tr><th>Delivery date</th><th>Run</th><th>Mean forecast</th><th>Mean actual</th><th>MAE · p/kWh</th></tr></thead><tbody>'+entries.map(d=>{
  let r=data[d],s=F.summary(r);return '<tr data-day="'+d+'"><td><button class="txtbtn">'+fmt(d)+'</button></td><td>'+r.type+'</td><td>'+money(s.mean)+'</td><td>'+(r.actual?money(E.mean(r.actual)):'Pending')+'</td><td>'+(s.mae==null?'—':s.mae.toFixed(2))+'</td></tr>'}).join('')+'</tbody></table></div></section>';
 return html
}
function sources(){
 const D=target(),o=cache?.D===D?cache:null;
 const source=(name,desc,ok,when,url)=>'<article><div><h3>'+name+'</h3><p>'+desc+'</p><p><a target="_blank" rel="noreferrer" href="'+url+'">Source ↗</a>'+(when?' &nbsp;·&nbsp; Retrieved '+stamp(when):'')+'</p></div>'+tag(ok?(stale?'Saved':'Available'):'Waiting',ok&&!stale?'green':'amber')+'</article>';
 const r=log[D],w=r?.aux;
 return heading('Data sources','Delivery '+fmt(D)+' · Input checks for the next auction')+
 '<div class="stack"><section class="card feedlist"><h2>Market & weather</h2>'+
 source('Day-ahead market','28 complete auction days · 2,688 blocks of clearing prices, buy bids, sell bids and cleared volume.',!!o?.dam,o?.damTime,'https://www.iexindia.com/market-data/day-ahead-market/market-snapshot')+
 source('Real-time market','D−2 and blocks ending by 08:00 IST on D−1 · used only for the full model.',o&&E.validDay(o.rtm?.[E.day(D,-1)],32)&&E.validDay(o.rtm?.[E.day(D,-2)]),o?.rtmTime,'https://www.iexindia.com/market-data/real-time-market/market-snapshot')+
 source('Open-Meteo · GFS','72-hour lead · six demand cities and four wind and solar sites.'+(w?' Saved run averages '+w.temp.toFixed(1)+' °C and '+w.wind.toFixed(1)+' m/s. Peak irradiance '+Math.round(w.sun)+' W/m².':''),!!o?.wx,o?.wxTime,'https://open-meteo.com/en/docs/previous-runs-api')+
 (paired()?source('Regional ensemble inputs','18 weather cities, 16 renewable sites and 32 reporting groups. Required report date '+fmt(E.day(D,-3))+'. The weather models use 48 h and 72 h forecasts.',!!o?.pairRows,o?.regionalTime||o?.fetched,'https://github.com/Deducinnamoroll/Grid-Sentinel/tree/main/Dataset'):'')+
 source('Gridline v2 and v3','Three LightGBM models and a historical auction index. '+(raceMessage||'Kumo Large runs once in GitHub Actions. The browser applies its published prices, tree predictions and rolling error correction.'),!!racePack,null,'https://github.com/Koosh0610/power-monitor/blob/main/tools/RACE.md')+
 source('Arborum Labs · comparison','Public DAM forecasts for '+Object.keys(comparisons).length+' available dates. Display only. Excluded from training, prediction and scheduled Gridline scores.',!!comparisons[D],compAt,provider)+
 source('Published clearing price','Actuals for '+fmt(D)+' appear only once all 96 blocks are available. Excluded from prediction inputs.',!!r?.actual,o?.actualTime,'https://www.iexindia.com/market-data/day-ahead-market/market-snapshot')+
 '</section><section class="card pad"><div class="row"><h2>Local forecast engine</h2>'+tag(paired()?'Regional ensemble':model?'Model loaded':'Reference only',model?'green':'amber')+'</div><p class="note">'+(paired()?'The forecast averages the LightGBM ceiling model and the mean of three four-layer transformers. Both use 146 inputs for price estimation. The classifier uses the original 113 inputs. Ceiling probabilities describe the tree component only. Missing regional inputs trigger a labeled fallback.':model?'The browser evaluates a LightGBM ceiling classifier and nine price quantiles. If weather or RTM is unavailable it uses a separate DAM-only model. Both models were fitted through 30 June 2025.':'The reference uses the median for the same block yesterday, two days ago and one week ago. Reload the page to retry loading the ensemble.')+'</p>'+
 '<p class="note">Inference runs on this device. The ensemble uses GRID-INDIA data via <a href="https://github.com/Deducinnamoroll/Grid-Sentinel/tree/main/Dataset" target="_blank" rel="noreferrer">Grid-Sentinel</a>, aggregated and forecast under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>. Forecasts are bounded to ₹0–10/kWh. Check the market limits and data rights before any operational use.</p>'+
 '<div class="btnrow">'+(hosted?'<a href="model/regional-v1.json.gz" download>Download public ensemble</a>':'<button class="primary" id="import">Import model</button>'+(model?'<button id="saveModel">Save private bundle</button>':''))+'<button id="exportLog">Export forecast log</button></div></section>'+
 '<section class="card pad"><h2>Refresh & privacy</h2>'+(hosted?'<p class="note">The model loads automatically. GitHub Actions records forecasts and daily errors even when this browser is closed. See <a href="#performance">Performance</a> for the shared schedule.</p>':'')+'<p class="note">While visible, the page refreshes its full inputs every 15 minutes and checks for new published data every minute around scheduled updates. The first complete forecast from 08:00 through 10:00 IST, before published prices, is saved for scoring. Previews and replays stay separate. Closing the tab pauses local refreshes.</p>'+
 '<p class="note">Personal forecast records stay in this browser. Public feed providers receive date and location queries. The page never uploads your personal log. Download the log before clearing browser data. The clock uses your device time.</p><p class="note">Last successful refresh in this tab: '+(refreshAt?stamp(refreshAt):'none')+'. This research monitor tracks the national IEX clearing price.</p></section></div>';
}
function render(){
 const route=mode();
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('on',a.hash==='#'+route));
 if(!recordFor(selected)&&dates().length)selected=dates().at(-1);
 view.innerHTML=route==='sources'?sources():route==='performance'?performanceView():forecast();
 note(issues());if(route==='forecast'){blockTable();draw()}
 const last=$('lastUpdated');if(last)last.textContent=refreshAt?'Updated '+E.nowIST(Date.parse(refreshAt)).slice(11,16)+' IST':'Updating market data…';
}
function download(name,content,type){
 const u=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=u;a.download=name;
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),4000)
}
function csv(){
 const r=recordFor(selected);
 const race=official(selected)||supplemental(selected);
 const rows=[['delivery_date','block','start_ist','end_ist','forecast_inr_kwh','cap_probability','actual_inr_kwh','run_type','model','saved_utc','tree_inr_kwh','transformer_inr_kwh']];
 if(race)rows[0].push('v2_inr_kwh','v3_inr_kwh','comparison_generated_utc','comparison_type');
 const price=v=>v==null?'':(v/1000).toFixed(6);
 r.curve.forEach((q,i)=>rows.push([selected,i+1,E.hm(i),E.hm(i+1),price(q[0]),q[3]??'',price(r.actual?.[i]),r.type,r.kind,r.fetched||'',price(q[4]),price(q[5]),...(race?[price(race.v2[i]),price(race.v3[i]),race.fetched,race.type||'Issued']:[])]));
 download('gridline-'+selected+'.csv',rows.map(a=>a.join(',')).join('\r\n'),'text/csv')
}
view.addEventListener('click',e=>{
 const el=e.target.closest('button,[data-block],[data-day]');if(!el)return;
 const d=el.dataset;
 if(el.closest('[data-day]'))showDay(el.closest('[data-day]').dataset.day);
 if(d.unit){perUnit=d.unit==='k';render()}
 if(d.step)showDay(dates()[dates().indexOf(selected)+Number(d.step)]);
 if(d.arrow)stepBlock(+d.arrow);
 if(d.key){
  layer[d.key]=!layer[d.key];
  try{localStorage.setItem(visibilityKey,JSON.stringify(layer))}catch{}
  el.setAttribute('aria-pressed',layer[d.key]);draw()
 }
 if(d.block!=null){block=+d.block;lockHover=true;inspect();$('plot').scrollIntoView({block:'center',behavior:'smooth'})}
 if(el.id==='import')$('importModel').click();
 if(el.id==='export')csv();
 if(el.id==='raceExport')exportComparison();
 if(el.id==='scoreExport'){
  const out=[['delivery_date','issued_utc','scored_utc','mae_paise_kwh','rmse_paise_kwh','bias_paise_kwh','accuracy_pct']];
  for(const [d,r] of Object.entries(board?.runs||{}))out.push([d,r.fetched,r.scored||'',...['mae','rmse','bias','accuracy'].map(k=>r.score?.[k]??'')]);
  download('gridline-daily-scores.csv',out.map(a=>a.join(',')).join('\r\n'),'text/csv')
 }
 if(el.id==='backtest'){period='Replay';render()}
 if(el.id==='saveModel')download('gridline-private.json',JSON.stringify(model),'application/json');
 if(el.id==='exportLog')download('gridline-forecasts-'+today()+'.json',JSON.stringify({units:'INR/MWh',records:log}),'application/json')
});
view.addEventListener('change',e=>{
 if(e.target.id==='day')showDay(e.target.value);
 if(e.target.id==='horizon'){intervalDays=+e.target.value;render()}
 if(e.target.id==='period'){period=e.target.value;render()}
 if(e.target.id==='filter'){filter=e.target.value;blockTable();inspect()}
});
$('importModel').onchange=async e=>{
 try{
  const file=e.target.files[0];if(!file)return;
  if(file.size>44e6)throw Error();
  const p=F.parseBundle(JSON.parse(await file.text()));

  model=p;await Live.restore(db,model);
  try{persistPack(p)}catch{storageOK=false}
  if(cache&&cache.D===target()&&(!paired()||cache.pairRows))recordData(cache);
  render();note('Model imported locally. No data was uploaded.');if(!busy)refresh();else queuedRefresh=true;
 }catch{note('The bundle could not be loaded. Choose a valid Gridline JSON model under 44 MB.')}
 finally{e.target.value=''}
};
$('refresh').onclick=refresh;
window.onhashchange=()=>{render();window.scrollTo(0,0)};
window.onresize=()=>{if($('plot')&&$('plot').clientWidth!==chartWidth)draw()};
function updateClock(){$('clock').textContent=E.nowIST().slice(11,19)+' IST'}
updateClock();setInterval(updateClock,1000);
let polling=false;
async function pollUpdates(){
 if(!hosted||document.hidden||busy||polling)return;
 const now=E.nowIST(),m=60*Number(now.slice(11,13))+Number(now.slice(14,16));
 const D=target(),before=board?.checked,last=compAt,preview=supplemental(D)?.fetched;
 if(cache?.D&&cache.D!==D)return refresh();
 const compare=m<60||m>=610&&m<780||m>=970&&m<1050;
 const records=m>=490&&m<615&&!official(D)||m>=940&&m<1350&&!board?.runs[D]?.race?.scores;
 if(!compare&&!records)return;
 polling=true;
 try{
  await Promise.all([compare&&monitorData(true),records&&publicHistory()]);
  if(busy||D!==target())return;
  if(board?.checked!==before){
   if(cache?.D===D)compareLocal(cache);
   if(board?.runs[D]?.score&&!E.validDay(cache?.actual?.[D]))return refresh()
  }
  if(last!==compAt||before!==board?.checked||preview!==supplemental(D)?.fetched)render()
 }finally{polling=false}
}
async function start(){
 try{log=JSON.parse(localStorage.getItem(key)||'{}')||{}}catch{storageOK=false}
 const incoming=hosted?Published.load().catch(()=>null):null;
 const imported=await readPack();
 if(hosted){
  const online=await incoming;
  if(online)model=online;
  else publicError=true
 }
 if(imported&&!paired())try{model=F.parseBundle(imported)}catch{}
 await Live.restore(db,model);
 if(cache&&model){
  try{if(!log[cache.D]||paired()&&log[cache.D].kind!=='pair')recordData(cache)}catch{err='Saved input snapshot was incomplete.'}
 }
 if(!recordFor(selected)&&dates().length)selected=dates().at(-1);
 block=currentSlot();
 refresh();render();
 setInterval(()=>{if(!document.hidden)refresh()},900000);
 if(hosted)setInterval(pollUpdates,60000);
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden)return;
  if(!refreshAt||Date.now()-Date.parse(refreshAt)>600000||cache?.D!==target())refresh();
  else pollUpdates()
 });
}
start()
