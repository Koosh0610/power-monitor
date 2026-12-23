// Build a single-file local page outside the public Pages directory.
const fs=require('node:fs'),E=require('../docs/engine.js'),F=require('../docs/feed.js');
const load=f=>fs.readFileSync(f,'utf8');
const pair=fs.existsSync('private/ensemble.json');
const pack=F.parseBundle(JSON.parse(load(pair?'private/ensemble.json':'private/model.json')));
const snapshot=JSON.parse(load('private/snapshot.json'));
if(pair)snapshot.regional=JSON.parse(load('private/regional.json'));
const preview=F.record(pair?{...snapshot,pairRows:require('../docs/features.js').make(snapshot,pack.context,snapshot.regional).rows}:snapshot,pack);
if(preview.kind!==(pair?'pair':'full'))throw Error('Incomplete full-engine snapshot');
console.log(snapshot.D,preview.type,F.summary(preview));
const embed=o=>JSON.stringify(o).replaceAll('<','\\u003c');
let html=load('docs/index.html').replace("script-src 'self'","script-src 'self' 'unsafe-inline'").replace(/<link rel="stylesheet" href="styles\.css(?:\?v=[\w-]+)?">/,()=>'<style>'+load('docs/styles.css')+'</style>')
.replace('<!--PRIVATE-->',()=>'<script>window.GRID_PACK='+embed(pack)+';window.GRID_CACHE='+embed(snapshot)+'</script>');
html=html.replace(/<script src="([a-z]+\.js)(?:\?v=[\w-]+)?"><\/script>/g,(_,f)=>'<script>'+load('docs/'+f)+'</script>');
fs.writeFileSync('private/Gridline.html',html);
