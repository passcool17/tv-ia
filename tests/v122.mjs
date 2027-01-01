import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { spawnSync } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';
import { chromium } from './classic-browser.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const prove=process.argv.includes('--prove-fail');
const OLD='d3f780d';
const PIN='2137938660053991446';
let n=0,failed=0;
const ok=(c,m)=>{n++;if(!c)failed++;console.log((c?'PASS ':'FAIL ')+m);};
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tv-ia-v122-'));
const repo=path.join(tmp,'repo');
const privateDir=path.join(tmp,'private');
const env={...process.env,TV_IA_PENDING_DIR:privateDir};
const json=(p,fallback=null)=>fs.existsSync(p)?JSON.parse(fs.readFileSync(p,'utf8')):fallback;
const save=(p,v)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,JSON.stringify(v,null,2));};
const read=(f)=>{
 if(!prove)return fs.existsSync(path.join(root,f))?fs.readFileSync(path.join(root,f)):null;
 const r=spawnSync('git',['-C',root,'show',OLD+':'+f],{maxBuffer:30*1024*1024});
 return r.status===0?r.stdout:null;
};
const run=(tool,...args)=>spawnSync(process.execPath,[path.join(repo,'tools',tool),...args],{encoding:'utf8',env});
const data=()=>json(path.join(repo,'data/videos.json'));
const queue=()=>json(path.join(privateDir,'data/pending.json'),{posts:[]}).posts;
const rejected=()=>json(path.join(privateDir,'data/rejected.json'),{posts:[]}).posts;

// Cursor IDs are coordination metadata only; no pending content may be published.
function withoutCursors(text){
 const d=JSON.parse(text);
 for(const sync of Object.values(d.authorSync||{})){delete sync.lastSeenId;delete sync.backfillUntilId;}
 return JSON.stringify(d);
}
let server,browser;
try{
 // Copy the current application for a real local HTTP and browser test.
 for(const dir of ['js','css','strings','icons','fonts']){
  if(fs.existsSync(path.join(root,dir)))fs.cpSync(path.join(root,dir),path.join(repo,dir),{recursive:true});
 }
 for(const f of ['index.html','sw.js','manifest.webmanifest','.gitignore','tools/refresh.mjs','tools/review.mjs','tools/approve.mjs','tools/search-queries.json','js/ranking.js','js/app.js']){
  const b=read(f);
  if(b){fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true});fs.writeFileSync(path.join(repo,f),b);}
 }
 const video=(id,handle,funny,extra={})=>({
  id,url:'https://x.com/'+handle+'/status/'+id,author_handle:handle,author_name:handle,
  text:'Funny cat',category:'chats',likes:0,views:0,duration_s:10,
  created_at:new Date().toISOString(),addedAt:new Date().toISOString(),
  kid_safe:true,funny,funnySource:'manual',logged_out_play:{ok:true},pinned:false,...extra
 });
 save(path.join(repo,'data/videos.json'),{
  channels:[{id:'chats',order:1}],daily:null,
  videos:[video(PIN,'viramimoza',10,{pinned:true}),video('900001','tester',10),video('900002','tester',9)],
  authorSync:{viramimoza:{lastSeenId:'100',backfillUntilId:'90',backfillComplete:false,skipped:[]}}
 });

 const handles=['u_kiyonma','KediVeKokteyl','viramimoza'];
 const post=(id,handle,text='Funny cat')=>({
  id:String(id),author_id:handle,lang:handle==='KediVeKokteyl'?'tr':handle==='u_kiyonma'?'ja':'en',
  text,created_at:new Date(Date.now()-48*3600000).toISOString(),attachments:{media_keys:['m'+id]}
 });
 const dump=(posts)=>({
  data:posts,
  includes:{
   users:[...new Set(posts.map(p=>p.author_id))].map(h=>({id:h,username:h,name:h})),
   media:posts.map(p=>({media_key:'m'+p.id,type:'video',duration_ms:10000,width:720,height:720,
    preview_image_url:'https://pbs.twimg.com/ext_tw_video_thumb/'+p.id+'/img/test.jpg',variants:[]}))
  }
 });
 const empty=path.join(tmp,'empty.json');save(empty,{data:[]});
 const input=path.join(tmp,'input.json');
 const alcohol=['kokteyl','KOKTEYLLER','rakı','RAKI','bira','şarap','alkol','cocktail','beer','wine','vodka','drunk','alcools','alcool','bière','vin','ivre','ビール','🍸'];
 const bad=[
  ...alcohol.map((w,i)=>post(910100+i,handles[i%3],'Kedi '+w)),
  post(910200,'KediVeKokteyl','dinosaures cat'),
  post(910201,'u_kiyonma','恐竜の猫'),
  post(910202,'viramimoza','dinozor kedi'),
  post(910203,'KediVeKokteyl','sexy cat'),
  post(910204,'u_kiyonma','セクシーな猫'),
  post(910205,'viramimoza','NSFW cat')
 ];
 const tagPost=post(910206,'KediVeKokteyl','Komik kedi');
 tagPost.entities={hashtags:[{tag:'rakı'}]};
 bad.push(tagPost);
 const good=[
  post(920001,'u_kiyonma','面白い猫'),
  post(920002,'KediVeKokteyl','Komik kedi'),
  post(920003,'viramimoza','Funny cat'),
  post(920004,'KediVeKokteyl','Autre chat'),
  post(920005,'u_kiyonma','Another cat'),
  post(920006,'viramimoza','Undecided cat'),
  post(920007,'KediVeKokteyl','@KediVeKokteyl kedi videosu')
 ];
 save(input,dump([...good,...bad]));

 let r=run('refresh.mjs',input,'--dry-run');
 ok(r.status===0&&queue().length===0,'dry-run : aucune écriture dans la file');

 r=run('refresh.mjs',empty,'--author-dump',input);
 ok(r.status===0,'import des trois comptes '+r.stderr.slice(0,200));
 const q=queue();
 ok(good.every(p=>q.some(x=>x.id===p.id))&&q.length===good.length,'les trois comptes et leurs légendes turques ou japonaises vont dans la file privée');
 ok(q.every(p=>p.id&&p.author&&typeof p.caption==='string'&&p.preview_image_url&&Array.isArray(p.media_thumbnails)&&p.media_thumbnails.length>0),'file : id, auteur, légende et miniatures');
 ok(good.every(p=>!withoutCursors(JSON.stringify(data())).includes(p.id)),'aucun contenu en attente dans videos.json (hors curseurs)');
 ok(bad.every(p=>!q.some(x=>x.id===p.id)&&!data().videos.some(v=>v.id===p.id)),'alcool (TR, EN, FR, JA), dinosaures, contenu suggestif et inadapté rejetés');

 const queries=run('refresh.mjs','--print-queries');
 let qs={};try{qs=JSON.parse(queries.stdout).authorPriority||{};}catch{}
 ok(['viramimoza','kedivekokteyl','u_kiyonma'].every(k=>qs[k]&&qs[k].since_id&&qs[k].timeWindowHours===null),'curseurs indépendants des trois comptes, sans limite de temps');
 ok(qs.viramimoza?.since_id==='920006'&&qs.kedivekokteyl?.since_id==='920007'&&qs.u_kiyonma?.since_id==='920005','chaque compte mémorise son propre dernier id');

 run('refresh.mjs',empty,'--author-dump',input);
 ok(queue().length===good.length,'réimport : aucun doublon dans la file');

 const later=path.join(tmp,'later.json');
 save(later,{...dump([post(930001,'u_kiyonma','new cat')]),meta:{next_token:'more'}});
 run('refresh.mjs',empty,'--author-dump',later);
 ok(data().authorSync?.u_kiyonma?.lastSeenId==='920005','pagination partielle : curseur inchangé');

 const older=path.join(tmp,'older.json');
 save(older,dump([post(800001,'u_kiyonma','old cat')]));
 run('refresh.mjs',empty,'--backfill-dump',older);
 ok(data().authorSync?.u_kiyonma?.backfillUntilId==='800001'&&data().authorSync?.u_kiyonma?.lastSeenId==='920005','historique : curseur arrière distinct du curseur des nouveautés');

 const inside=spawnSync(process.execPath,[path.join(repo,'tools/refresh.mjs'),input],{encoding:'utf8',env:{...env,TV_IA_PENDING_DIR:path.join(repo,'data','private')}});
 ok(inside.status!==0&&!fs.existsSync(path.join(repo,'data/private')),'file privée refusée à l’intérieur du dépôt publié');

 const approvals=path.join(tmp,'approvals.json');
 const playback=path.join(tmp,'playback.json');
 save(approvals,{
  '920001':{decision:'approve',reason:'safe'},
  '920002':{decision:'approve',reason:'safe'},
  '920003':'approve',
  '920004':{decision:'reject',reason:'alcohol visible'},
  '920005':{decision:'approve',reason:'safe but unavailable'},
  '920006':{decision:null,reason:''}
 });
 save(playback,{results:[
  ...['920001','920002','920003'].map(id=>({id,played:true,gate:[]})),
  {id:'920005',played:false,gate:['login']}
 ]});
 const before=JSON.stringify([data(),queue(),rejected()]);
 run('approve.mjs',approvals,'--playback',playback,'--dry-run');
 ok(fs.existsSync(path.join(repo,'tools/approve.mjs'))&&before===JSON.stringify([data(),queue(),rejected()]),'approbation dry-run : aucune écriture');

 r=run('approve.mjs',approvals,'--playback',playback);
 const d=data();
 ok(['920001','920002','920003'].every(id=>d.videos.some(v=>v.id===id&&v.kid_safe===true&&!v.needs_review&&v.logged_out_play?.ok===true)),'les vidéos approuvées et lisibles passent dans videos.json');
 ok(['920001','920002','920003','920004'].every(id=>!queue().some(p=>p.id===id))&&queue().some(p=>p.id==='920006'),'approuvées et refusées retirées de la file ; décision vide toujours en attente');
 ok(queue().some(p=>p.id==='920005')&&!d.videos.some(v=>v.id==='920005'),'lecture sans connexion impossible : reste en attente');
 ok(rejected().some(p=>p.id==='920004'&&p.reason==='alcohol visible'),'refus enregistré avec sa raison');

 const ids=d.videos.map(v=>v.id);
 const expected=[PIN,'920003','920002','920001','900001','900002'];
 ok(JSON.stringify(ids)===JSON.stringify(expected),'classement : épinglée > viramimoza > KediVeKokteyl > u_kiyonma > autres '+JSON.stringify(ids));

 // Lower-priority accounts have funnier videos; priority must still win.
 {
  const x=data();
  for(const v of x.videos){
   if(v.id==='920003')v.funny=1;
   if(v.id==='920002')v.funny=3;
   if(v.id==='920001')v.funny=6;
  }
  save(path.join(repo,'data/videos.json'),x);
 }

 run('refresh.mjs',input,'--author-dump',input);
 ok(!queue().some(p=>p.id==='920004')&&!data().videos.some(v=>v.id==='920004'),'une vidéo refusée ne revient jamais dans la file ni dans l’application');
 ok(bad.every(p=>!queue().some(x=>x.id===p.id)),'les rejets textuels ne reviennent pas');
 const reverse=path.join(tmp,'reverse.json');save(reverse,{'920004':'approve'});
 run('approve.mjs',reverse,'--playback',playback);
 ok(!data().videos.some(v=>v.id==='920004'),'une ancienne approbation ne peut pas rétablir une vidéo refusée');

 const invalid=path.join(tmp,'invalid.json');save(invalid,{'920006':{decision:'maybe',reason:''}});
 const snapshot=JSON.stringify([data(),queue(),rejected()]);
 r=run('approve.mjs',invalid,'--playback',playback);
 ok(fs.existsSync(path.join(repo,'tools/approve.mjs'))&&r.status!==0&&snapshot===JSON.stringify([data(),queue(),rejected()]),'décision invalide : aucune modification');

 // Check the actual current repository too, without exposing private captions.
 const listed=spawnSync('git',['-C',root,'ls-files','--cached','--others','--exclude-standard'],{encoding:'utf8'}).stdout.split('\n').filter(Boolean);
 const forbidden=listed.filter(f=>/^(data\/(pending|rejected)\.json|data\/approvals.*|tools\/pending\/)/.test(f));
 let actualPending=[];
 try{
  const mod=await import(pathToFileURL(path.join(root,'tools/review.mjs')).href);
  const saved=process.env.TV_IA_PENDING_DIR;
  delete process.env.TV_IA_PENDING_DIR;
  actualPending=mod.loadReview(root).pending.posts;
  if(saved!==undefined)process.env.TV_IA_PENDING_DIR=saved;
 }catch{}
 const published=withoutCursors(fs.readFileSync(path.join(root,'data/videos.json'),'utf8'));
 const sw=read('sw.js')?.toString()||'';
 ok(forbidden.length===0&&!actualPending.some(p=>published.includes(p.id))&&!/pending\.json['"]/.test(sw.split('self.addEventListener')[0]),'dépôt et cache hors ligne : aucune vidéo réelle en attente');

 const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
 server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://localhost');
  const f=path.resolve(repo,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));
  if(!f.startsWith(repo+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream'});
  fs.createReadStream(f).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port+'/';
 const pendingHttp=await fetch(base+'data/pending.json');
 ok(pendingHttp.status===404,'serveur de l’application : data/pending.json absent (404)');

 browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
 const ctx=await browser.newContext({viewport:{width:412,height:915},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 await ctx.addInitScript(()=>{
  if(window!==window.top)return;
  const get=Storage.prototype.getItem;
  Storage.prototype.getItem=function(key){
   const v=get.call(this,key);
   return this===window.localStorage&&String(key)==='tv-ia-order'&&v===null?JSON.stringify('ranked'):v;
  };
 });
 await ctx.addInitScript(()=>{
  window.runTestAuto=null;
  window.setInterval=(fn,ms,...rest)=>{
   if(typeof fn==='function'&&fn.toString().includes('auto'))window.runTestAuto=fn;
   return 1;
  };
  window.twttr={widgets:{load:async box=>{}}};
 });
 const page=await ctx.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin?route.continue():route.abort());
 await page.goto(base,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#playlist button'));
 const list=await page.locator('#playlist button').evaluateAll(es=>es.map(e=>e.dataset.id));
 ok(JSON.stringify(list)===JSON.stringify(expected),'application : ordre épinglée > viramimoza > KediVeKokteyl > u_kiyonma > autres '+JSON.stringify(list));
 const html=await page.content();
 ok(!['920004','920005','920006','920007','930001','800001'].some(id=>html.includes(id)),'application : vidéos en attente et refusées absentes de la page');
 ok(errors.length===0,'application : aucune erreur JavaScript '+errors.join(' | '));

 const ranking=await import(pathToFileURL(path.join(repo,'js/ranking.js')).href+'?x='+Date.now());
 const sorted=[...data().videos].reverse().sort(ranking.compareRefresh).map(v=>v.id);
 ok(JSON.stringify(sorted)===JSON.stringify(expected),'la priorité des comptes passe avant la note comique');
}catch(e){
 ok(false,'exécution : '+e.message);
}finally{
 if(browser)await browser.close();
 if(server)await new Promise(resolve=>server.close(resolve));
 fs.rmSync(tmp,{recursive:true,force:true});
}
if(prove){
 console.log('prove-fail : '+failed+' échec(s) sur '+n+' avec la version 1.2.1');
 process.exit(failed?0:1);
}
console.log((n-failed)+'/'+n+' passed, '+failed+' failed');
process.exit(failed?1:0);
