// Build a single-file local page outside the public Pages directory.
const fs=require('node:fs'),E=require('../docs/engine.js'),F=require('../docs/feed.js');
const load=f=>fs.readFileSync(f,'utf8');
const pack=F.parseBundle(JSON.parse(load('private/model.json')));
const snapshot=JSON.parse(load('private/snapshot.json'));
const preview=F.record(snapshot,pack);
if(preview.kind!=='full')throw Error('Incomplete full-engine snapshot');
console.log(snapshot.D,preview.type,F.summary(preview));
const embed=o=>JSON.stringify(o).replaceAll('<','\\u003c');
let html=load('docs/index.html').replace("script-src 'self'","script-src 'self' 'unsafe-inline'").replace('<link rel="stylesheet" href="styles.css">',()=>'<style>'+load('docs/styles.css')+'</style>')
.replace('<!--PRIVATE-->',()=>'<script>window.GRID_PACK='+embed(pack)+';window.GRID_CACHE='+embed(snapshot)+'</script>');
html=html.replace(/<script src="([a-z]+\.js)"><\/script>/g,(_,f)=>'<script>'+load('docs/'+f)+'</script>');
fs.writeFileSync('private/Gridline.html',html);
