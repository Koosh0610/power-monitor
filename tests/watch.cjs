const test=require('node:test'),a=require('node:assert/strict');
const {slots,needed,busy}=require('../tools/watch.cjs');
const clock=t=>Date.parse('2026-12-24T'+t+':00+05:30'),iso=t=>new Date(clock(t)).toISOString();
const task=(t,k)=>slots(clock(t)).find(x=>x.kind===k);
const delivery='2026-12-25';
test('IST watchdog covers each primary slot from early start through late queue arrival',()=>{
 for(const t of ['00:12','08:15','08:45','09:15','09:35','10:12','11:42','15:45','16:12','17:45','20:45']){
  const due=clock(t);
  for(const diff of [-2,0,7])a.ok(slots(due+diff*60000).some(x=>x.at===due&&x.delivery===delivery))
 }
 a.ok(!task('10:00','issue'));a.ok(!task('23:55','issue'));
 a.equal(task('10:14','compare').at,clock('10:12'))
});
test('detect a stale comparison, honor publication lag, recover missing or incomplete curves',()=>{
 const c=task('10:14','compare'),data={checked:iso('08:18'),prices:{}};
 a.ok(needed(c,data,clock('10:14')));
 data.checked=iso('10:14');a.ok(!needed(c,data,clock('10:16')));
 a.ok(needed(c,data,clock('10:40')));
 data.prices[delivery]={curve:Array(96).fill(4200),issued:iso('09:56')};
 a.ok(!needed(c,data,clock('10:40')));
 a.ok(needed(task('11:43','compare'),data,clock('11:43')));
 data.prices[delivery].curve.pop();a.ok(needed(c,data,clock('10:40')))
});
test('skip in-flight work and recent attempts, retry failures after cooldown',()=>{
 const row={status:'in_progress',created_at:iso('10:12')};
 a.ok(busy([row],clock('10:24')));row.status='completed';
 a.ok(busy([row],clock('10:14')));a.ok(!busy([row],clock('10:24')))
});
test('skip complete issue, retry unfinished triples, and score only missing outcomes',()=>{
 const a96=Array(96).fill(5000),r={fetched:iso('08:16'),curve:a96.map(x=>[x])};
 const b={checked:iso('08:16'),runs:{[delivery]:r}};
 a.ok(needed(task('08:41','issue'),b,clock('08:41')));
 r.race={id:'dam-01',fetched:iso('08:17'),v2:a96,v3:a96,raw:a96,kumo:a96};
 a.ok(!needed(task('08:41','issue'),b,clock('08:41')));
 a.ok(needed(task('15:48','score'),b,clock('15:48')));
 b.checked=iso('15:46');a.ok(!needed(task('15:48','score'),b,clock('15:48')));
 a.ok(needed(task('16:40','score'),b,clock('16:40')));
 r.score={};r.race.scores=[{},{},{}];a.ok(!needed(task('16:40','score'),b,clock('16:40')))
});
