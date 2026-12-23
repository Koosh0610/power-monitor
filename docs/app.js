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
const layer={previous:true,band:true,actual:true};
const key='gridline.v1';
const paired=()=>model?.version==='pair-01';
let pairProblem='',queuedRefresh=false;
const hosted=location.protocol.startsWith('http')&&!window.GRID_PACK;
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
 const older=cache?.dam?.[E.day(d,-1)],rows=cache?.D===d?cache?.actual?.[d]:cache?.dam?.[d];
 const previous=E.validDay(older)?older.map(a=>a[0]):log[d]?.previous;
 const actual=E.validDay(rows)?rows.map(a=>a[0]):log[d]?.actual;
 return {type:'Issued',kind:'pair',shared:true,fetched:r.fetched,curve:r.curve,previous:previous||Array(96).fill(null),actual:actual||null}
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
function recordFor(d){return issuedRecord(d)||log[d]||model?.archive?.[d]}
function dates(){return [...new Set([...Object.keys(model?.archive||{}),...Object.keys(board?.runs||{}),...Object.keys(log)])].sort()}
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
 if(follow)selected=o.D;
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
  const D=target(),[data]=await Promise.all([F.load(D),publicHistory()]);
  pairProblem='';
  if(paired()&&data.dam){
   try{await Live.extend(data,model,db)}
   catch{pairProblem='Check regional weather, grid reports and history under Data sources.'}
   data.fetched=new Date().toISOString()
  }
  if(D!==target())throw Error('Date changed');
  recordData(data,true);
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
function navDate(){
 const ds=dates(),j=ds.indexOf(selected);
 return '<div class="date"><button aria-label="Earlier delivery day" data-step="-1" '+(j<=0?'disabled':'')+'>'+icon('prev')+'</button><label>'+icon('calendar',17)+'<select aria-label="Delivery date" id="day">'+[...ds].reverse().map(d=>'<option '+(d===selected?'selected':'')+' value="'+d+'">'+(d===target()?'Tomorrow · ':d===today()?'Today · ':'')+fmt(d)+'</option>').join('')+'</select></label><button aria-label="Later delivery day" data-step="1" '+(j+1>=ds.length?'disabled':'')+'>'+icon('next')+'</button></div><button class="export primary" id="export" aria-label="Export selected day as CSV">'+icon('download')+'<span>Export CSV</span></button>';
}
function showDay(d){
 if(!recordFor(d))return;
 selected=d;follow=d===target();lockHover=false;filter='all';
 block=F.summary(recordFor(d)).minAt;
 if(mode()!=='forecast')location.hash='forecast';else render();
}
function forecast(){
 const r=recordFor(selected);
 if(!r)return heading('Day-ahead prices','National market clearing price · 96 blocks per day')+
  '<section class="card empty"><h2>'+(busy?'Fetching public market data…':'Waiting for a complete auction')+'</h2><p>Gridline loads the regional model automatically. A new forecast needs 28 complete day-ahead auctions plus real-time, weather and regional inputs.</p><a href="#sources">View data sources →</a></section>';
 const s=F.summary(r),actual=r.actual,hasRange=r.curve[0][1]!=null;
 const highRisk=r.curve.filter(q=>q[3]>=.5).length;
 const status=paired()&&r.kind!=='pair'?'Fallback preview · excluded from ensemble scores':r.type==='Issued'?(r.shared?'Scheduled forecast · saved before 10:00 IST':'Browser forecast · saved before 10:00 IST'):r.type==='Late preview'?'Created after the 10:00 IST cutoff · excluded from live scores':r.type==='Replay'?'Historical reconstruction · excluded from live scores':'Provisional · waiting for a complete on-time run';
 const keyItem=(k,text,cls,always=false)=>'<button class="legend '+(!always&&!layer[k]?'off':'')+'" '+(always?'disabled':'data-key="'+k+'" aria-pressed="'+!!layer[k]+'"')+'><i class="sw '+cls+'"></i>'+text+'</button>';
 return heading('Day-ahead prices',(r.kind==='pair'?'Regional ensemble · '+(hasRange?'LightGBM + transformer · ':''):'')+status,navDate())+
 '<section class="metrics card">'+metric('Average price',money(s.mean),'/ kWh','Mean of 96 blocks','avg')+
 metric('Lowest price',money(s.low),'/ kWh',time(s.minAt)+' IST','down','green')+
 metric('Highest price',money(s.high),'/ kWh',time(s.maxAt)+' IST','up','amber')+
 (actual?metric('Absolute error',s.mae.toFixed(2),'p / kWh','Mean across all blocks','bolt'):r.kind==='pair'?metric('High ceiling risk',highRisk,'/ 96 blocks','Tree probability ≥ 50%','bolt','amber'):metric('At price ceiling',s.count,'/ 96 blocks',s.count/4+' hours at ₹10/kWh','bolt'))+
 '</section><div class="layout"><section class="card chart"><div class="row"><h2>Price curve <small> &nbsp;₹/kWh</small></h2>'+badge(r)+'</div>'+
 '<div class="keys">'+keyItem('','Forecast','',true)+(hasRange?keyItem('band',r.kind==='pair'?'Tree P10–P90':'P10–P90','band'):'')+(actual?keyItem('actual','Actual','actual'):'')+keyItem('previous','Previous day','yday')+'</div>'+
 '<svg id="plot" class="plot" role="img" tabindex="0" aria-label="Price curve in rupees per kilowatt-hour. Move pointer or use left and right arrow keys to inspect individual blocks"></svg>'+
 '<div class="statusbar"><span>'+nameOf(r.kind)+'</span><span>'+(r.fetched?'Saved '+stamp(r.fetched):'Retrospective forecast')+'</span><a href="#sources">Data sources ↗</a></div></section>'+
 '<aside class="card detail" id="detail"></aside></div>'+
 '<section class="card"><div class="row tableHead"><div><h2>Delivery blocks</h2><p>15-minute intervals · IST · ₹/kWh</p></div><select id="filter" aria-label="Filter delivery blocks">'+[['all','All 96 blocks'],['cap',r.kind==='pair'?'High ceiling risk':'At the ceiling'],['morning','Morning · 06–10'],['solar','Midday · 10–15'],['eve','Evening · 18–22']].map(([v,t])=>'<option value="'+v+'" '+(filter===v?'selected':'')+'>'+t+'</option>').join('')+'</select></div>'+
 '<div class="heat" id="heat">'+r.curve.map(([v],i)=>'<button title="'+time(i)+' · '+money(v)+'" aria-label="'+time(i)+'" data-block="'+i+'" style="background:hsl('+(222-Math.max(0,v-7000)/3000*20)+' 76% '+(94-44*v/10000)+'%)"></button>').join('')+'</div><div class="scroller" id="blocks"></div></section>';
}
function blockTable(){
 let r=recordFor(selected);if(!r||!$('blocks'))return;
 const entries=r.curve.map((q,i)=>({q,i})).filter(({q,i})=>filter==='all'||filter==='cap'&&(r.kind==='pair'?q[3]>=.5:q[0]>=9999.995)||filter==='morning'&&i>=24&&i<40||filter==='solar'&&i>=40&&i<60||filter==='eve'&&i>=72&&i<88);
 $('blocks').innerHTML=entries.length?'<table><thead><tr><th>Block &nbsp; / &nbsp; Time</th><th>Forecast</th>'+(r.actual?'<th>Actual</th><th>Abs. error · p/kWh</th>':'')+'<th>Previous day</th><th>'+(r.kind==='pair'?'Tree P10':'P10')+'</th><th>'+(r.kind==='pair'?'Tree P90':'P90')+'</th><th>Cap probability</th></tr></thead><tbody>'+
 entries.map(({q,i})=>'<tr data-block="'+i+'"><td><span class="dim">'+String(i+1).padStart(2,'0')+'</span>'+time(i)+'</td><td class="mark">'+money(q[0])+'</td>'+(r.actual?'<td>'+money(r.actual[i])+'</td><td>'+(Math.abs(q[0]-r.actual[i])/10).toFixed(2)+'</td>':'')+'<td>'+money(r.previous[i])+'</td><td>'+money(q[1])+'</td><td>'+money(q[2])+'</td><td>'+pct(q[3])+'</td></tr>').join('')+'</tbody></table>':'<p class="pad">No blocks match this filter.</p>';
}
let chartWidth=0;
function draw(){
 const svg=$('plot'),r=recordFor(selected);if(!svg||!r)return;
 const W=svg.clientWidth,H=svg.clientHeight,L=30,T=14,R=W-16,B=H-32;
 chartWidth=W;
 const x=i=>L+(R-L)*i/96,y=p=>T+(B-T)*(1-p/10000);
 const path=a=>a.map((p,i)=>(i?'L':'M')+x(i+.5).toFixed(2)+','+y(p).toFixed(2)).join('');
 const line=(a,c,w,dash='')=>'<path d="'+path(a)+'" fill="none" stroke="'+c+'" stroke-width="'+w+'" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="'+dash+'"/>';
 let html='';
 for(let i=0;i<=10;i+=2)html+='<path d="M'+L+' '+y(i*1000)+'H'+R+'" stroke="#e4e9f1" stroke-dasharray="'+(i?'4 4':'')+'"/><text x="'+(L-10)+'" y="'+(y(i*1000)+4)+'" text-anchor="end">'+i+'</text>';
 for(let i=0;i<=96;i+=W<480?24:12)html+='<text x="'+x(i)+'" y="'+(B+21)+'" text-anchor="middle">'+E.hm(i)+'</text>';
 html='<g font-size="11" fill="#718097">'+html+'</g>';
 if(r.curve[0][1]!=null&&layer.band){
  const hi=r.curve.map(a=>a[2]),lo=r.curve.map(a=>a[1]);
  html+='<path d="'+path(hi)+lo.map((p,i)=>'L'+x(i+.5)+','+y(p)).reverse().join('')+'Z" fill="#dbe3ff" opacity=".82"/>';
 }
 if(layer.previous&&r.previous.every(Number.isFinite))html+=line(r.previous,'#98a3bc',1.7,'5 5');
 if(r.actual&&layer.actual)html+=line(r.actual,'#099374',2.25);
 html+=line(r.curve.map(a=>a[0]),'#344eee',2.8);
 svg.innerHTML=html+'<g id="marker"></g>';
 svg.onpointermove=e=>{if(!lockHover&&e.pointerType!=='touch')selectPoint(e)};
 function selectPoint(e){block=Math.min(95,Math.max(0,Math.floor((e.clientX-svg.getBoundingClientRect().left-L)*96/(R-L))));inspect()}
 svg.onclick=e=>{selectPoint(e);lockHover=!lockHover;inspect()};
 svg.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();stepBlock(e.key==='ArrowLeft'?-1:1)}if(e.key==='Escape'){lockHover=false;inspect()}};
 inspect()
}
function stepBlock(n){block=(block+n+96)%96;lockHover=true;inspect()}
function inspect(){
 const r=recordFor(selected),i=block;
 if(!r||!$('marker'))return;
 const [p,lo,hi,prob]=r.curve[i],H=$('plot').clientHeight,x=30+(chartWidth-46)*(i+.5)/96,y=14+(H-46)*(1-p/10000);
 $('marker').innerHTML='<line x1="'+x+'" x2="'+x+'" y1="9" y2="'+(H-31)+'" stroke="#697ff4" stroke-dasharray="4 3"/><circle cx="'+x+'" cy="'+y+'" r="9" fill="#334ddd" opacity=".17"/><circle cx="'+x+'" cy="'+y+'" r="5" stroke="#fff" fill="#334ddd" stroke-width="2"/>';
 const field=(a,b)=>'<div><dt>'+a+'</dt><dd>'+b+'</dd></div>';
 $('detail').innerHTML='<div class="row"><h2>Block '+String(i+1).padStart(2,'0')+' <small> / 96</small></h2><div class="blockbar"><button class="mini-btn" aria-label="Previous block" data-arrow="-1">'+icon('prev')+'</button><button class="mini-btn" aria-label="Next block" data-arrow="1">'+icon('next')+'</button></div></div>'+
 '<div><div class="slot">'+time(i)+' <small>IST</small></div><div class="value">'+money(p)+' <small>/ kWh</small></div></div>'+
 '<div class="rail"><span style="left:'+(lo??p)/100+'%;width:'+((hi??p)-(lo??p))/100+'%"></span><i style="left:'+p/100+'%"></i></div>'+
 '<dl>'+(r.actual?field('Actual',money(r.actual[i])):'')+field('Previous day',money(r.previous[i]))+(r.kind==='pair'&&r.curve[i].length===6?field('LightGBM',money(r.curve[i][4]))+field('Transformer',money(r.curve[i][5])):field('P10–P90',lo==null?'—':money(lo)+' – '+money(hi)))+field('Cap probability',pct(prob))+'</dl>'+
 '<p class="under">'+(lockHover?'Block pinned. Click the curve to resume tracking.':'Hover or tap the curve to inspect a block. Click to pin.')+'</p>';
 document.querySelectorAll('[data-block].active,[data-block].sel').forEach(e=>e.classList.remove('active','sel'));
 document.querySelectorAll('[data-block="'+i+'"]').forEach(e=>e.classList.add(e.tagName==='TR'?'sel':'active'))
}
function scheduledPanel(){
 const all=Object.entries(board?.runs||{}).sort(([a],[b])=>b.localeCompare(a));
 const scores=all.filter(([,r])=>r.score).map(([,r])=>r.score);
 const avg=k=>scores.length?E.mean(scores.map(x=>x[k])).toFixed(2):'—';
 const last=board?'Last check '+stamp(board.checked):'Waiting for the first scheduled check';
 let page=heading('Forecast performance','Regional ensemble · Scheduled runs for all visitors · All times IST',
 '<select id="period" aria-label="Performance group"><option value="Scheduled">Scheduled forecasts</option><option value="Replay">Historical backtest</option><option value="Issued">This browser · on time</option><option value="Late preview">This browser · late</option></select>'+
 '<button id="scoreExport" '+(all.length?'':'disabled')+'>'+icon('download')+'Export scores</button>');
 page+='<section class="card metrics">'+metric('Mean absolute error',avg('mae'),'p / kWh','Average absolute price miss','avg')+
 metric('Root mean square error',scores.length?Math.sqrt(E.mean(scores.map(r=>r.rmse**2))).toFixed(2):'—','p / kWh','Gives larger misses more weight','up','amber')+
 metric('Previous-day error',avg('baseline'),'p / kWh','Same time one day earlier','clock')+
 metric('Scored days',scores.length,'',scores.length*96+' quarter-hours','calendar','green')+'</section>';
 page+='<section class="card pad timing"><div class="row"><h2>Daily schedule</h2>'+tag(boardError?'Record unavailable':last,boardError?'amber':'')+'</div>'+
 '<p class="note"><b>08:15 · 08:45 · 09:15 · 09:35</b> &nbsp; The first complete forecast before 10:00 is saved for tomorrow. The page can be closed.</p>'+
 '<p class="note"><b>15:45 · 17:45 · 20:45</b> &nbsp; Check for all 96 auction results. A delay leaves the score pending until a later check.</p>'+
 '<p class="note">Times are scheduled starts. <a href="https://github.com/Koosh0610/power-monitor/actions/workflows/daily.yml" target="_blank" rel="noreferrer">View job status ↗</a></p></section>';
 if(!all.length)page+='<section class="card empty"><h2>'+(boardError?'Shared record unavailable':'No scheduled forecasts scored yet')+'</h2><p>'+(boardError?'Check job status and refresh.':'Only on-time forecasts enter these metrics. Late previews and historical replays stay separate.')+'</p><button id="backtest" class="primary">View historical backtest</button></section>';
 else page+='<section class="card"><div class="tableHead"><h2>Daily errors</h2><p>Choose a delivery day to inspect its 96 blocks. Positive bias means overprediction.</p></div><div class="scroller"><table><thead><tr><th>Delivery</th><th>Issued IST</th><th>MAE · p/kWh</th><th>RMSE</th><th>Bias</th><th>Previous day MAE</th></tr></thead><tbody>'+all.map(([d,r])=>'<tr data-day="'+d+'"><td><button class="txtbtn">'+fmt(d)+'</button></td><td>'+stamp(r.fetched)+'</td>'+(r.score?['mae','rmse','bias','baseline'].map(k=>'<td>'+r.score[k].toFixed(2)+'</td>').join(''):'<td colspan="4">Pending all 96 prices</td>')+'</tr>').join('')+'</tbody></table></div></section>';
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
  return html+'<section class="card"><div class="tableHead"><h2>Historical backtest</h2><p>Retrospective estimates. Excluded from the scheduled record.</p></div><div class="scroller"><table><thead><tr><th>Period</th><th>Days</th><th>MAE · p/kWh</th><th>RMSE · p/kWh</th></tr></thead><tbody>'+model.benchmark.map(b=>'<tr><td>'+fmt(b.start)+' – '+fmt(b.end)+'</td><td>'+b.days+'</td><td>'+b.mae.toFixed(2)+'</td><td>'+b.rmse.toFixed(2)+'</td></tr>').join('')+'</tbody></table></div></section>'
 }
 if(!scored.length){
   html+='<section class="card empty"><h2>'+(period==='Replay'?'No model archive loaded':entries.length?'Awaiting published results':'No '+(period==='Issued'?'on-time forecasts':'late previews')+' yet')+'</h2><p>'+(period==='Replay'?'Import a private bundle under Data sources to see historical scores.':'These runs are saved only in this browser. The scheduled forecast history runs independently on GitHub.')+'</p>'+(model&&period!=='Replay'?'<button id="backtest" class="primary">View historical backtest</button>':'<a href="#sources">View data sources →</a>')+'</section>';
 }else{
   const points=scored.map(d=>F.summary(data[d]).mae),mae=E.mean(points);
   const old=E.mean(scored.map(d=>E.mean(data[d].previous.map((v,i)=>Math.abs(v-data[d].actual[i])))/10));
   const cover=scored.filter(d=>data[d].curve[0][1]!=null);
   const coverage=cover.length?E.mean(cover.map(d=>E.mean(data[d].curve.map((q,i)=>+(q[1]<=data[d].actual[i]&&data[d].actual[i]<=q[2]))))):null;
   html+='<section class="card metrics">'+metric('Mean absolute error',mae.toFixed(2),'p / kWh','Across scored blocks','avg')+
     metric('Previous-day error',old.toFixed(2),'p / kWh','Same block one day earlier','clock')+
     (paired()?metric('Main backtest','41.16','p / kWh','488 historical days','bolt','green'):metric('P10–P90 coverage',pct(coverage),'','Share inside model range','bolt','green'))+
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
 source('Published clearing price','Actuals for '+fmt(D)+' appear only once all 96 blocks are available. Excluded from prediction inputs.',!!r?.actual,o?.actualTime,'https://www.iexindia.com/market-data/day-ahead-market/market-snapshot')+
 '</section><section class="card pad"><div class="row"><h2>Local forecast engine</h2>'+tag(paired()?'Regional ensemble':model?'Model loaded':'Reference only',model?'green':'amber')+'</div><p class="note">'+(paired()?'The forecast averages the LightGBM ceiling model and the mean of three four-layer transformers. Both use 146 inputs for price estimation. The classifier uses the original 113 inputs. P10–P90 and ceiling probabilities describe the tree component only. Missing regional inputs trigger a labeled fallback.':model?'The browser evaluates a LightGBM ceiling classifier and nine price quantiles. If weather or RTM is unavailable it uses a separate DAM-only model. Both models were fitted through 30 June 2025. The P10–P90 interval is an estimate, with no coverage guarantee.':'The reference uses the median for the same block yesterday, two days ago and one week ago. Reload the page to retry loading the ensemble.')+'</p>'+
 '<p class="note">Inference runs on this device. The ensemble uses GRID-INDIA data via <a href="https://github.com/Deducinnamoroll/Grid-Sentinel/tree/main/Dataset" target="_blank" rel="noreferrer">Grid-Sentinel</a>, aggregated and forecast under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>. Forecasts are bounded to ₹0–10/kWh. Check the market limits and data rights before any operational use.</p>'+
 '<div class="btnrow">'+(hosted?'<a href="model/regional-v1.json.gz" download>Download public ensemble</a>':'<button class="primary" id="import">Import model</button>'+(model?'<button id="saveModel">Save private bundle</button>':''))+'<button id="exportLog">Export forecast log</button></div></section>'+
 '<section class="card pad"><h2>Refresh & privacy</h2>'+(hosted?'<p class="note">The model loads automatically. GitHub Actions records forecasts and daily errors even when this browser is closed. See <a href="#performance">Performance</a> for the shared schedule.</p>':'')+'<p class="note">This page refreshes every 15 minutes while visible, and on demand. The first complete forecast from 08:00 through 10:00 IST, before published prices, is saved for scoring. Previews and replays stay separate. Closing the tab pauses local refreshes.</p>'+
 '<p class="note">Personal forecast records stay in this browser. Public feed providers receive date and location queries. The page never uploads your personal log. Download the log before clearing browser data. The clock uses your device time.</p><p class="note">Last successful refresh in this tab: '+(refreshAt?stamp(refreshAt):'none')+'. This research monitor tracks the national IEX clearing price.</p></section></div>';
}
function render(){
 const route=mode();
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('on',a.hash==='#'+route));
 if(!recordFor(selected)&&dates().length)selected=dates().at(-1);
 view.innerHTML=route==='sources'?sources():route==='performance'?performanceView():forecast();
 note(issues());if(route==='forecast'){blockTable();draw()}
}
function download(name,content,type){
 const u=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=u;a.download=name;
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),4000)
}
function csv(){
 const r=recordFor(selected);
 const pair=r.kind==='pair';
 const rows=[['delivery_date','block','start_ist','end_ist','forecast_inr_kwh',pair?'tree_p10_inr_kwh':'p10_inr_kwh',pair?'tree_p90_inr_kwh':'p90_inr_kwh','cap_probability','previous_inr_kwh','actual_inr_kwh','run_type','model','saved_utc','tree_inr_kwh','transformer_inr_kwh']];
 const price=v=>v==null?'':(v/1000).toFixed(6);
 r.curve.forEach((q,i)=>rows.push([selected,i+1,E.hm(i),E.hm(i+1),price(q[0]),price(q[1]),price(q[2]),q[3]??'',price(r.previous[i]),price(r.actual?.[i]),r.type,r.kind,r.fetched||'',price(q[4]),price(q[5])]));
 download('gridline-'+selected+'.csv',rows.map(a=>a.join(',')).join('\r\n'),'text/csv')
}
view.addEventListener('click',e=>{
 const el=e.target.closest('button,[data-block],[data-day]');if(!el)return;
 const d=el.dataset;
 if(el.closest('[data-day]'))showDay(el.closest('[data-day]').dataset.day);
 if(d.step)showDay(dates()[dates().indexOf(selected)+Number(d.step)]);
 if(d.arrow)stepBlock(+d.arrow);
 if(d.key){layer[d.key]=!layer[d.key];el.classList.toggle('off',!layer[d.key]);el.setAttribute('aria-pressed',layer[d.key]);draw()}
 if(d.block!=null){block=+d.block;lockHover=true;inspect();$('plot').scrollIntoView({block:'center',behavior:'smooth'})}
 if(el.id==='import')$('importModel').click();
 if(el.id==='export')csv();
 if(el.id==='scoreExport'){
  const out=[['delivery_date','issued_utc','scored_utc','mae_paise_kwh','rmse_paise_kwh','bias_paise_kwh','previous_day_mae_paise_kwh']];
  for(const [d,r] of Object.entries(board?.runs||{}))out.push([d,r.fetched,r.scored||'',...['mae','rmse','bias','baseline'].map(k=>r.score?.[k]??'')]);
  download('gridline-daily-scores.csv',out.map(a=>a.join(',')).join('\r\n'),'text/csv')
 }
 if(el.id==='backtest'){period='Replay';render()}
 if(el.id==='saveModel')download('gridline-private.json',JSON.stringify(model),'application/json');
 if(el.id==='exportLog')download('gridline-forecasts-'+today()+'.json',JSON.stringify({units:'INR/MWh',records:log}),'application/json')
});
view.addEventListener('change',e=>{
 if(e.target.id==='day')showDay(e.target.value);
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
 if(recordFor(selected))block=F.summary(recordFor(selected)).minAt;
 refresh();render();
 setInterval(()=>{if(!document.hidden)refresh()},900000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&(!refreshAt||Date.now()-Date.parse(refreshAt)>600000||cache?.D!==target()))refresh()});
}
start()
