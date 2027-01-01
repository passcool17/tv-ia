import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { chromium as classicChromium } from './classic-browser.mjs';
// These suites describe « Meilleures d’abord »; default random order is tested in v130.mjs.
const chromium = {
  async launch(...args) {
    const browser = await classicChromium.launch(...args);
    const create = browser.newContext.bind(browser);
    browser.newContext = async (...opts) => {
      const ctx = await create(...opts);
      await ctx.addInitScript(() => {
        if (window !== window.top) return;
        const get = Storage.prototype.getItem;
        Storage.prototype.getItem = function (key) {
          const v = get.call(this, key);
          if (this === window.localStorage && String(key) === 'tv-ia-order' && v === null) return JSON.stringify('ranked');
          return v;
        };
      });
      return ctx;
    };
    return browser;
  }
};


const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
let base=process.argv.slice(2).find(a=>!a.startsWith('--'))||'http://127.0.0.1:8901/';
if(!base.endsWith('/'))base+='/';
const prove=process.argv.includes('--prove-fail');
const OLD='ba0aa4f';
let n=0,failed=0;
const ok=(c,m)=>{n++;if(!c)failed++;console.log((c?'PASS ':'FAIL ')+m);};
const files=new Map();
function oldFile(f){
 if(!files.has(f)){
  const r=spawnSync('git',['-C',root,'show',OLD+':'+f],{maxBuffer:20*1024*1024});
  files.set(f,r.status===0?r.stdout:null);
 }
 return files.get(f);
}
const source=f=>prove?oldFile(f):fs.readFileSync(path.join(root,f));
const data=JSON.parse(await (prove?Promise.resolve(source('data/videos.json').toString()):fetch(new URL('data/videos.json',base)).then(r=>r.text())));
const PINID='2137938660053991446';
const pin=String(crypto.randomInt(1000,9999));
const salt=crypto.randomBytes(8).toString('hex');
const hash=crypto.createHash('sha256').update(salt+':'+pin).digest('hex');
const pinRecord={salt,hash,algorithm:'SHA-256'};

for(const c of ['bebes','espace','musique']){
 const l=data.videos.filter(v=>v.category===c);
 ok(l.length>=10&&l.every(v=>v.kid_safe===true&&v.logged_out_play?.ok===true),c+' : '+l.length+' vidéos sûres vérifiées');
}
ok(data.videos.find(v=>v.id===PINID)?.pinned===true,'vidéo épinglée dans les données');

function tmpRun(fn){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tv-ia-v121-'));
 try{
  for(const dir of ['tools','data','js'])fs.mkdirSync(path.join(tmp,dir));
  for(const f of ['tools/refresh.mjs','tools/search-queries.json','js/ranking.js']){
   const b=source(f);if(b)fs.writeFileSync(path.join(tmp,f),b);
  }
  fs.copyFileSync(path.join(root,'tools','review.mjs'),path.join(tmp,'tools','review.mjs'));
  const dp=path.join(tmp,'data/videos.json'),input=path.join(tmp,'input.json');
  const make=(i,hours,funny,handle='tester',text='Made with AI. A funny cat')=>({
   id:String(800000+i),url:'https://x.com/'+handle+'/status/'+(800000+i),
   author_handle:handle,author_name:handle,text,category:'chats',likes:0,views:0,
   duration_s:10,created_at:new Date(Date.now()-hours*3600000).toISOString(),
   addedAt:new Date().toISOString(),kid_safe:true,funny,funnySource:'manual',logged_out_play:{ok:true}
  });
  const videos=[make(1,1,3),make(2,2,9),make(3,3,5),make(4,.5,7),make(5,3.5,4),make(6,6,8),make(7,20,6)];
  const fixture={videos:videos,daily:null,authorSync:{viramimoza:{lastSeenId:'100',pendingReview:[],skipped:[],backfillComplete:false,backfillUntilId:'50'}}};
  const save=d=>fs.writeFileSync(dp,JSON.stringify(d));
  save(structuredClone(fixture));
  const run=(args=[],dump={data:[],includes:{users:[],media:[]}})=>{
   fs.writeFileSync(input,JSON.stringify(dump));
   const r=spawnSync(process.execPath,[path.join(tmp,'tools/refresh.mjs'),input,...args],{encoding:'utf8'});
   return {status:r.status,stderr:r.stderr,stdout:r.stdout,data:JSON.parse(fs.readFileSync(dp,'utf8'))};
  };
  fn({tmp,dp,fixture,save,run,make});
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
try{
 tmpRun(({tmp,fixture,save,run})=>{
  let r=run();
  ok(r.status===0&&r.data.recent?.requestedHours===4&&r.data.recent.windowHours===4&&r.data.recent.fallback===false,'rafraîchissement par défaut : 4 h');
  ok(JSON.stringify(r.data.recent?.ids)===JSON.stringify(['800002','800004','800003','800005','800001']),'4 h : seules les vidéos récentes, les plus drôles en premier');
  save(structuredClone(fixture));r=run(['--since','8h']);
  ok(r.status===0&&r.data.recent?.windowHours===8&&r.data.recent.ids.includes('800006'),'option --since 8h conservée');
  save(structuredClone(fixture));r=run(['--since','24h']);
  ok(r.status===0&&r.data.recent?.windowHours===24&&r.data.recent.ids.includes('800007'),'option --since 24h conservée');
  const few=structuredClone(fixture);few.videos[0].kid_safe=false;
  save(few);r=run();
  ok(r.status===0&&r.data.recent?.windowHours===24&&r.data.recent.fallback===true&&!r.data.recent.ids.includes('800001'),'moins de 5 vidéos sûres : repli sur 24 h');
  save(structuredClone(few));r=run(['--since','4h']);
  ok(r.status===0&&r.data.recent?.requestedHours===4&&r.data.recent.windowHours===24,'option --since 4h et son repli');

  const priority=structuredClone(fixture);
  priority.videos[0].pinned=true;priority.videos[0].funny=1;
  priority.videos.push({...priority.videos[1],id:'800010',author_handle:'viramimoza',author_name:'viramimoza',funny:2});
  save(priority);
  const post=(id,author,text,hours=30)=>({id,author_id:author,lang:'en',text,created_at:new Date(Date.now()-hours*3600000).toISOString(),attachments:{media_keys:['m']}});
  const dump={data:[
   post('800010','v','Made with AI. Existing cat'),
   post('810001','v','🐱',48),
   post('810002','v','Made with AI. dinosaur cat'),
   post('810003','v','Made with AI. sexy cat'),
   post('810004','u','Made with AI. funny cat')
  ],includes:{users:[{id:'v',username:'viramimoza',name:'viramimoza'},{id:'u',username:'tester',name:'Tester'}],media:[{media_key:'m',type:'video',duration_ms:10000}]}};
  const author=path.join(tmp,'author.json');fs.writeFileSync(author,JSON.stringify(dump));
  r=run(['--author-dump',author]);
  const vs=r.data.videos;
  ok(r.status===0&&vs[0]?.id==='800001'&&vs[0].pinned===true,'épinglage conservé après rafraîchissement');
  ok(vs[1]?.author_handle==='viramimoza','@viramimoza juste après la vidéo épinglée');
  const queuePath=path.join(path.dirname(tmp),path.basename(tmp)+'-pending','data','pending.json');
  const queue=fs.existsSync(queuePath)?JSON.parse(fs.readFileSync(queuePath,'utf8')).posts:[];
  const fresh=queue.find(v=>v.id==='810001');
  ok(!!fresh&&fresh.video.category==='chats'&&!vs.some(v=>v.id==='810001'),'nouvelle vidéo ancienne de 48 h placée dans la file privée pour révision');
  ok(!vs.some(v=>['810002','810003'].includes(v.id)),'@viramimoza : dinosaures et contenu suggestif rejetés');
  ok(r.data.authorSync?.viramimoza?.lastSeenId==='810004'||r.data.authorSync?.viramimoza?.lastSeenId==='810003','dernier id de @viramimoza enregistré');
  const q=spawnSync(process.execPath,[path.join(tmp,'tools/refresh.mjs'),'--print-queries'],{encoding:'utf8'});
  let query=null;try{query=JSON.parse(q.stdout).authorPriority.viramimoza;}catch{}
  ok(query?.since_id===r.data.authorSync?.viramimoza?.lastSeenId&&query?.timeWindowHours===null&&query?.query.includes('from:viramimoza'),'requête suivante depuis le dernier id, sans limite de 4 h');
  const partial={...dump,data:[post('820000','v','🐱')],meta:{next_token:'next'}};
  fs.writeFileSync(author,JSON.stringify(partial));
  const before=r.data.authorSync?.viramimoza?.lastSeenId;
  r=run(['--author-dump',author]);
  ok(!!before&&r.data.authorSync?.viramimoza?.lastSeenId===before,'pagination incomplète : dernier id inchangé');
 });
}catch(e){ok(false,'rafraîchissement : '+e.message);}

const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml'};
const errors=[];
async function open({width=1280,height=800,fixture=null}={}){
 const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block',timezoneId:'America/Toronto',isMobile:width<500,hasTouch:true});
 await ctx.addInitScript(()=>{
  let offset=Number(sessionStorage.getItem('test-offset')||0);
  const real=Date.now.bind(Date);
  Date.now=()=>real()+offset;
  window.advanceTime=ms=>{offset+=ms;sessionStorage.setItem('test-offset',String(offset));document.dispatchEvent(new Event('visibilitychange'));};
  window.runTestAuto=null;
  const st=window.setTimeout.bind(window);
  window.setTimeout=(cb,ms,...args)=>{
   if(typeof cb==='function'&&String(cb).includes('autoNext()')){window.runTestAuto=()=>cb(...args);return st(()=>{},600000);}
   return st(cb,ms,...args);
  };
  window.twttr={widgets:{load:async box=>{
   for(const b of box.querySelectorAll('blockquote')){
    const w=document.createElement('div');w.className='twitter-tweet-rendered';
    const f=document.createElement('iframe');f.src='about:blank';f.style.cssText='width:400px;height:400px;border:0';
    w.append(f);b.replaceWith(w);
   }
  }}};
 });
 const p=await ctx.newPage();p.setDefaultTimeout(4000);
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',async route=>{
  const u=new URL(route.request().url()),b=new URL(base);
  if(u.origin!==b.origin)return route.abort();
  const f=u.pathname.slice(b.pathname.length)||'index.html';
  if(f==='__blank_test.html')return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Test</title>'});
  if(f==='data/videos.json'&&fixture)return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(fixture)});
  if(prove){
   const body=oldFile(f);
   if(!body)return route.fulfill({status:404,body:'missing'});
   return route.fulfill({status:200,contentType:types[path.extname(f)]||'application/octet-stream',body});
  }
  return route.continue();
 });
 await p.goto(base,{waitUntil:'domcontentloaded'});await ready(p);
 return {ctx,p};
}
async function ready(p){
 await p.waitForFunction(()=>document.querySelector('#channels .channel')||document.querySelector('#breakDlg[open]'));
}
async function section(name,opts,fn){
 let s;
 try{s=await open(opts);await fn(s.p);}
 catch(e){ok(false,name+' : '+String(e.message).split('\n')[0]);}
 finally{if(s)await s.ctx.close();}
}
const list=p=>p.locator('#playlist button').evaluateAll(es=>es.map(e=>e.dataset.id));
const current=p=>p.evaluate(()=>document.querySelector('#playlist button[aria-current="true"]')?.dataset.id||null);

// Access a static same-origin page to change storage without app unload handlers rewriting it.
async function storeOp(p,op,arg={}){
 await p.goto(new URL('__blank_test.html',base).href,{waitUntil:'domcontentloaded'});
 const result=await p.evaluate(async({op,arg})=>{
  const dbInfo=(await indexedDB.databases()).find(d=>d.name?.startsWith('tv-ia-parental-'));
  const cacheNames=await caches.keys();
  const cacheName=cacheNames.find(k=>k.startsWith('parental-controls-tv-ia-'));
  const readDb=async()=>{
   if(!dbInfo)return null;
   return new Promise((resolve,reject)=>{
    const r=indexedDB.open(dbInfo.name);
    r.onerror=()=>reject(r.error);
    r.onsuccess=()=>{
     const db=r.result;
     if(!db.objectStoreNames.contains('controls')){db.close();resolve(null);return;}
     const tx=db.transaction('controls','readonly');
     const q=tx.objectStore('controls').get('current');
     tx.oncomplete=()=>{db.close();resolve(q.result||null);};
     tx.onerror=()=>{db.close();reject(tx.error);};
    };
   });
  };
  if(op==='read'){
   const local={};
   for(const k of ['tv-ia-parent-pin','tv-ia-screen-limit','tv-ia-screen-time'])local[k]=JSON.parse(localStorage.getItem(k)||'null');
   let cache=null;
   if(cacheName){const c=await caches.open(cacheName);const keys=await c.keys();if(keys[0])cache=await (await c.match(keys[0])).json();}
   return {local,idb:await readDb(),cache,meta:JSON.parse(localStorage.getItem('tv-ia-parental')||'null')};
  }
  if(op==='wipe'){
   if(arg.stores.includes('local')){
    if(arg.allSite)localStorage.clear();
    else for(const k of ['tv-ia-parent-pin','tv-ia-screen-limit','tv-ia-screen-time','tv-ia-pin-attempts','tv-ia-parental'])localStorage.removeItem(k);
   }
   if(arg.stores.includes('idb')&&dbInfo)await new Promise((resolve,reject)=>{
    const r=indexedDB.deleteDatabase(dbInfo.name);r.onsuccess=resolve;r.onerror=()=>reject(r.error);r.onblocked=()=>reject(new Error('delete blocked'));
   });
   if(arg.stores.includes('cache')&&cacheName)await caches.delete(cacheName);
  }
  if(op==='legacy'){
   localStorage.setItem('tv-ia-parent-pin',JSON.stringify(arg.pin));
   localStorage.setItem('tv-ia-screen-limit','15');
  }
  return true;
 },{op,arg});
 await p.goto(base,{waitUntil:'domcontentloaded'});await ready(p);
 await p.waitForTimeout(200);
 return result;
}
async function createSettings(p){
 await p.locator('#settingsBtn').click();
 await p.locator('#pinInput').fill(pin);
 await p.locator('#pinConfirm').fill(pin);
 await p.locator('#pinSubmit').click();
 await p.locator('[data-limit="15"]').click();
 await p.locator('#settingsClose').click();
 await p.evaluate(()=>window.advanceTime(2*60000));
 await p.waitForTimeout(250);
}
async function updateUsageOnly(p){ /* reading stores changes page state */ }

try{
 const tablet=[[1024,768],[1280,800],[1340,800]];
 await Promise.all(tablet.map(([w,h])=>section('tablette '+w+'x'+h,{width:w,height:h},async p=>{
  await p.waitForTimeout(200);
  const check=()=>p.evaluate(()=>{
   const ids=['likeBtn','dislikeBtn','surpriseBtn','shareBtn',...[...document.querySelectorAll('#controls button')].map(e=>e.id)];
   const bad=ids.filter(id=>{
    const e=document.getElementById(id);if(!e)return true;
    const r=e.getBoundingClientRect();
    const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    return r.width<=0||r.height<=0||r.top<0||r.left<0||r.bottom>innerHeight+.5||r.right>innerWidth+.5||!(hit===e||e.contains(hit));
   });
   const stage=document.querySelector('#stage').getBoundingClientRect();
   const extra=document.querySelector('#extraActions').getBoundingClientRect();
   return {bad,scroll:scrollY,side:extra.left>=stage.right-1,overflow:document.documentElement.scrollWidth>innerWidth+1};
  });
  let r=await check();
  ok(!r.bad.length&&r.scroll===0&&!r.overflow,w+'x'+h+' : actions et commandes visibles sans défilement '+r.bad.join(','));
  await p.locator('#autoBtn').click();
  await p.waitForTimeout(200);
  r=await check();
  ok(!r.bad.length&&r.scroll===0,w+'x'+h+' : commandes visibles avec Auto-suivant '+r.bad.join(','));
  ok(r.side,w+'x'+h+' : actions dans une colonne à côté du lecteur');
 })));

 await section('ouverture, épinglage et auteur',{},async p=>{
  ok(await current(p)===PINID,'première vidéo à l’ouverture : vidéo épinglée');
  let l=await list(p);
  const by=new Map(data.videos.map(v=>[v.id,v]));
  const top=v=>v!==PINID&&by.get(v)?.topPick===true;
  const featured=v=>top(v)||by.get(v)?.author_handle?.toLowerCase()==='viramimoza';
  const count=l.filter(featured).length;
  const topCount=l.filter(top).length;
  const priorities=list=>list[0]===PINID&&list.slice(1,1+topCount).every(top)&&list.slice(1+topCount,count).every(v=>!top(v)&&featured(v));
  ok(l[0]===PINID&&l[1]!==undefined&&priorities(l),'Chats drôles : épinglée, puis choix individuels, puis toutes les vidéos @viramimoza');
  await p.locator('#nextBtn').click();
  const cats=data.videos.filter(v=>v.category==='chats');
  const other=cats.find(v=>v.author_handle.toLowerCase()!=='viramimoza'&&!v.topPick);
  await p.locator('#playlist button[data-id="'+other.id+'"]').click();
  await p.locator('#likeBtn').click();
  const favorite=data.videos.find(v=>v.category==='animaux');
  await p.locator('.channel[data-channel="animaux"]').click();
  await p.locator('#likeBtn').click();
  await p.locator('.channel[data-channel="chats"]').click();
  l=await list(p);
  ok(priorities(l),'priorités conservées après des votes J’aime');

  for(const c of ['animaux','bebes','espace','musique']){
   await p.locator('.channel[data-channel="'+c+'"]').click();
   const actual=await list(p);
   const expected=data.videos.filter(v=>v.category===c).sort((a,b)=>{
    const fs=(a.funnyOverride??a.funny??0),gs=(b.funnyOverride??b.funny??0);
    const da=Date.parse(a.created_at||a.addedAt)||0,db=Date.parse(b.created_at||b.addedAt)||0;
    return gs-fs||db-da||((b.likes||0)*10+(b.views||0))-((a.likes||0)*10+(a.views||0));
   }).map(v=>v.id);
   ok(JSON.stringify(actual)===JSON.stringify(expected),c+' : classement habituel conservé');
  }
  await p.locator('.channel[data-channel="chats"]').click();
  await p.locator('#playlist button[data-id="'+other.id+'"]').click();
  await p.locator('#autoBtn').click();
  await p.evaluate(()=>window.runTestAuto?.());
  await p.waitForTimeout(100);
  ok(await current(p)===PINID,'Auto-suivant commence par la vidéo épinglée');
  let auto=[];
  for(let i=1;i<count;i++){
   await p.evaluate(()=>window.runTestAuto?.());
   auto.push(await current(p));
  }
  ok(auto.length===count-1&&auto.slice(0,topCount).every(top)&&auto.slice(topCount).every(v=>!top(v)&&featured(v))&&new Set(auto).size===auto.length,'Auto-suivant lit ensuite les choix individuels et toutes les vidéos @viramimoza ('+auto.length+')');
  await p.evaluate(()=>window.runTestAuto?.());
  ok(!featured(await current(p)),'Auto-suivant passe ensuite aux autres auteurs');

  await p.locator('.channel[data-channel="recent"]').click().catch(()=>{});
 });

 for(const [hours,label] of [[4,'Dernières 4 h'],[24,'Dernières 24 h'],[8,'Dernières 8 h']]){
  const fixture=structuredClone(data);
  fixture.recent={updatedAt:new Date().toISOString(),windowHours:hours,fallback:hours===24,ids:data.videos.slice(0,6).map(v=>v.id)};
  await section('libellé '+hours,{fixture},async p=>{
   const text=await p.locator('.channel[data-channel="recent"]').innerText();
   ok(text.includes(label),'libellé '+label+' : '+text.trim());
  });
 }

 const wipeCases=[
  ['local'],['idb'],['cache'],
  ['local','idb'],['local','cache'],['idb','cache']
 ];
 await Promise.all(wipeCases.map(stores=>section('suppression '+stores.join('+'),{width:412,height:915},async p=>{
  await createSettings(p);
  const before=await storeOp(p,'read');
  await storeOp(p,'wipe',{stores});
  const after=await storeOp(p,'read');
  const initial=before.local;
  const same=(x)=>!!x&&x.pin?.hash===initial['tv-ia-parent-pin']?.hash&&x.limit===15&&x.usage?.usedMs>=2*60000;
  const local=after.local;
  ok(initial['tv-ia-screen-limit']===15&&local['tv-ia-parent-pin']?.hash===initial['tv-ia-parent-pin']?.hash
    &&local['tv-ia-screen-limit']===15&&local['tv-ia-screen-time']?.usedMs>=2*60000
    &&same(before.idb)&&same(before.cache)&&same(after.idb)&&same(after.cache),
    'restauration et synchronisation des 3 copies après suppression de '+stores.join(' + '));
  await p.locator('#settingsBtn').click();
  ok(await p.locator('#pinInput').isVisible()&&await p.locator('#pinConfirm').count()===0&&await p.locator('#settingsResetNotice').count()===0,
    'ancien NIP toujours demandé après suppression de '+stores.join(' + '));
 })));

 for(const allSite of [false,true]){
  await section('tout supprimer '+(allSite?'site':'copies'),{width:412,height:915},async p=>{
   await createSettings(p);
   await storeOp(p,'wipe',{stores:['local','idb','cache'],allSite});
   ok(await p.locator('#settingsResetNotice').count()===0,'aucun avis avant ouverture des réglages parents');
   await p.locator('#settingsBtn').click();
   const notice=p.locator('#settingsResetNotice');
   ok(allSite ? await notice.count()===0 : await notice.count()===1&&(await notice.innerText()).includes('Réglages réinitialisés'),'avis Réglages réinitialisés ('+(allSite?'effacement total indiscernable d’une première visite':'trois copies')+')');
   ok(await p.locator('[data-limit]').count()===0&&await p.locator('#pinConfirm').isVisible(),'aucun changement possible avant un nouveau NIP');
   await p.locator('#settingsClose').click();
   let s=await storeOp(p,'read');
   ok(s.local['tv-ia-screen-limit']===30&&!s.local['tv-ia-parent-pin'],'minuteur réinitialisé à 30 minutes');
   await p.evaluate(()=>window.advanceTime(31*60000));
   await p.locator('#breakDlg').waitFor({state:'visible'});
   ok(await p.locator('#breakDlg #pinConfirm').isVisible(),'pause après 30 minutes et nouveau NIP requis');
   await p.locator('#breakDlg #pinInput').fill(pin);
   await p.locator('#breakDlg #pinConfirm').fill(pin);
   await p.locator('#breakDlg #pinSubmit').click();
   await p.waitForFunction(()=>!document.querySelector('#breakDlg').open);
   ok(await p.evaluate(()=>!!localStorage.getItem('tv-ia-parent-pin')),'nouveau NIP enregistré avant de reprendre');
   await p.locator('#settingsBtn').click();
   await p.locator('#pinInput').fill(pin);
   await p.locator('#pinSubmit').click();
   await p.locator('[data-limit="0"]').waitFor({state:'visible'});
   ok(await p.locator('#settingsResetNotice').count()===0,'avis affiché une seule fois');
   await p.locator('[data-limit="0"]').click();
   ok(await p.evaluate(()=>JSON.parse(localStorage.getItem('tv-ia-screen-limit')))===0,'nouveau NIP permet de désactiver le minuteur');
  });
 }

 await section('première visite',{width:412,height:915},async p=>{
  await p.locator('#settingsBtn').click();
  ok(await p.locator('#settingsResetNotice').count()===0,'première visite : pas de faux avis de réinitialisation');
 });
}finally{
 await browser.close();
}
ok(errors.length===0,'aucune erreur JavaScript '+errors.slice(0,3).join(' | '));
console.log((n-failed)+'/'+n+' passed, '+failed+' failed');
process.exit(failed?1:0);
