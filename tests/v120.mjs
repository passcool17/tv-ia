import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { chromium } from '/workspace/pilier-work/node_modules/playwright-core/index.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const base=process.argv.slice(2).find(a=>!a.startsWith('--'))||'http://127.0.0.1:8901/';
const prove=process.argv.includes('--prove-fail');
const OLD='096375b';
let n=0,fail=0;
const ok=(c,m)=>{n++;if(!c)fail++;console.log((c?'PASS ':'FAIL ')+m);};
function oldFile(f){
 const r=spawnSync('git',['-C',root,'show',OLD+':'+f],{maxBuffer:20*1024*1024});
 return r.status===0?r.stdout:null;
}
const source=async f=>{
 if(prove)return oldFile(f);
 const r=await fetch(new URL(f,base),{cache:'no-store'});
 return Buffer.from(await r.arrayBuffer());
};
const data=JSON.parse((await source('data/videos.json')).toString());
const videos=new Map(data.videos.map(v=>[v.id,v]));
// Random throwaway value for this isolated browser test only.
const testPin=String(crypto.randomInt(1000,9999));
const wrongPin=String((Number(testPin)-1000+1)%9000+1000);

// Refresh pipeline on isolated copies.
{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tv-ia-v120-'));
 try{
  fs.mkdirSync(path.join(tmp,'tools'));fs.mkdirSync(path.join(tmp,'data'));
  for(const f of ['tools/refresh.mjs','data/videos.json']){
   fs.writeFileSync(path.join(tmp,f),prove?oldFile(f):fs.readFileSync(path.join(root,f)));
  }
  for(const f of ['js/ranking.js']){
   const body=prove?oldFile(f):fs.readFileSync(path.join(root,f));
   if(body){fs.mkdirSync(path.join(tmp,'js'),{recursive:true});fs.writeFileSync(path.join(tmp,f),body);}
  }
  const fp=path.join(tmp,'data/videos.json');
  const fixture=JSON.parse(fs.readFileSync(fp));
  const previous=fixture.videos[1].addedAt;
  delete fixture.videos[0].addedAt;
  fs.writeFileSync(fp,JSON.stringify(fixture));
  const make=(id,text)=>({id:String(id),author_id:'u',lang:'en',text:'Made with AI. '+text,created_at:new Date().toISOString(),attachments:{media_keys:['m']}});
  const dump={data:[
   make(990001,'A baby elephant plays with bubbles'),
   make(990002,'An astronaut visits Saturn'),
   make(990003,'Dancing penguins at a music concert'),
   make(990004,'Baby dinosaur in space'),
   make(990005,'Sexy dancing astronaut'),
   make(990006,'Reviewed choice')
  ],includes:{users:[{id:'u',username:'tester',name:'Tester'}],media:[{media_key:'m',type:'video',duration_ms:10000}]}};
  fs.copyFileSync(path.join(root,'tools','review.mjs'),path.join(tmp,'tools','review.mjs'));
 const dp=path.join(tmp,'dump.json');fs.writeFileSync(dp,JSON.stringify(dump));
  const start=Date.now();
  let r=spawnSync(process.execPath,[path.join(tmp,'tools/refresh.mjs'),dp],{encoding:'utf8'});
  let out=JSON.parse(fs.readFileSync(fp));
  const get=id=>out.videos.find(v=>v.id===String(id));
  ok(r.status===0 && get(990001)?.category==='bebes' && get(990002)?.category==='espace' && get(990003)?.category==='musique','refresh classe les trois nouvelles catégories');
  ok(!get(990004)&&!get(990005),'refresh rejette toujours dinosaures et contenu suggestif dans les nouvelles chaînes');
  ok(!!get(990001)?.addedAt && Date.parse(get(990001).addedAt)>=start-1000,'refresh écrit addedAt pour chaque nouveauté');
  ok(out.videos[0].addedAt==='2027-01-01T10:15:15-05:00','refresh complète un ancien addedAt avec la date de la 1.0.0');
  const firstAdded=get(990001)?.addedAt;
  const second={...dump,category:'espace',data:[make(990001,'An astronaut'),make(990007,'Selected review')]};
  fs.writeFileSync(dp,JSON.stringify(second));
  r=spawnSync(process.execPath,[path.join(tmp,'tools/refresh.mjs'),dp],{encoding:'utf8'});
  out=JSON.parse(fs.readFileSync(fp));
  ok(get(990007)?.category==='espace','refresh accepte la catégorie explicite du fichier de recherche');
  ok(!!firstAdded && get(990001)?.addedAt===firstAdded && get(fixture.videos[1].id)?.addedAt===previous,'refresh conserve addedAt des vidéos existantes');
 }catch(e){ok(false,'refresh: '+e.message);}
 finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
ok(data.videos.every(v=>v.addedAt&&!Number.isNaN(Date.parse(v.addedAt))),'toutes les vidéos ont addedAt');
const oldIds=new Set(JSON.parse(oldFile('data/videos.json')).videos.map(v=>v.id));
ok(data.videos.filter(v=>oldIds.has(v.id)).every(v=>v.addedAt==='2027-01-01T10:15:15-05:00'),'anciennes vidéos : addedAt = 1.0.0');
for(const c of ['bebes','espace','musique']){
 const list=data.videos.filter(v=>v.category===c);
 ok(list.length>=3 && list.every(v=>v.kid_safe===true&&v.logged_out_play?.ok===true),'chaîne '+c+' : au moins 3 vidéos sûres et vérifiées sans connexion');
}

const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json'};
const errors=[];

async function open({storage={},fixture=null,time='2027-01-02T12:00:00-05:00',width=1280,height=800}={}){
 const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block',timezoneId:'America/Toronto'});
 await ctx.addInitScript(({storage,time})=>{
   let clock=Date.parse(time), real=performance.now();
   const saved=sessionStorage.getItem('test-clock');
   if(saved)clock=Number(saved);
   Date.now=()=>Math.round(clock+(performance.now()-real));
   window.advanceTime=ms=>{clock+=ms;};
   window.addEventListener('pagehide',()=>sessionStorage.setItem('test-clock',String(Date.now())));
   window.saveClock=()=>sessionStorage.setItem('test-clock',String(Date.now()));
   Object.defineProperty(document,'hidden',{configurable:true,get:()=>!!window.testHidden});
   Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.testHidden?'hidden':'visible'});
   window.setHidden=h=>{window.testHidden=h;document.dispatchEvent(new Event('visibilitychange'));};
   window.shared=[];window.copied=[];
   Object.defineProperty(navigator,'share',{configurable:true,writable:true,value:async x=>{
      if(window.shareMode==='abort')throw new DOMException('cancel','AbortError');
      if(window.shareMode==='error')throw new Error('share failed');
      window.shared.push(x);
   }});
   Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async x=>{window.copied.push(x);}}});
   if(!sessionStorage.getItem('test-init')){
     sessionStorage.setItem('test-init','1');
     for(const [k,v] of Object.entries(storage))localStorage.setItem(k,typeof v==='string'?v:JSON.stringify(v));
   }
   window.twttr={widgets:{load:async box=>{
     for(const b of box.querySelectorAll('blockquote')){
       const w=document.createElement('div');w.className='twitter-tweet-rendered';
       const f=document.createElement('iframe');f.src='about:blank';f.style.cssText='width:400px;height:400px;border:0';
       w.append(f);b.replaceWith(w);
     }
   }}};
 },{storage,time});
 const p=await ctx.newPage();
 p.setDefaultTimeout(3000);
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',async route=>{
   const u=new URL(route.request().url());
   const b=new URL(base);
   if(u.origin!==b.origin)return route.abort();
   let f=u.pathname.slice(b.pathname.length)||'index.html';
   if(fixture&&f==='data/videos.json')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(fixture)});
   if(prove){
     const body=oldFile(f);
     if(!body)return route.fulfill({status:404,body:'missing'});
     if(types[path.extname(f)])return route.fulfill({status:200,contentType:types[path.extname(f)],body});
   }
   return route.continue();
 });
 await p.goto(base,{waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>document.querySelector('#channels .channel')||document.querySelector('#breakDlg[open]'));
 return {ctx,p};
}
const current=p=>p.evaluate(()=>{
 const a=document.querySelector('#playlist button[aria-current="true"]');
 return a?.dataset.id||null;
});
const channels=p=>p.locator('#channels .channel').evaluateAll(es=>es.map(e=>e.dataset.channel));
const playlist=p=>p.locator('#playlist button').evaluateAll(es=>es.map(e=>e.dataset.id));
const reload=async p=>{
 await p.evaluate(()=>window.saveClock());
 await p.reload({waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>document.querySelector('#channels .channel')||document.querySelector('#breakDlg[open]'));
};
async function section(name,opts,fn){
 let s;
 try{s=await open(opts);await fn(s.p,s.ctx);}
 catch(e){ok(false,name+': '+String(e.message).split('\n')[0]);}
 finally{if(s)await s.ctx.close();}
}

try{
 await Promise.all([
 section('votes',{},async p=>{
   await p.locator('.channel[data-channel="cinema"]').click();
   let id=await current(p);
   await p.locator('#likeBtn').click();
   ok((await channels(p))[0]==='cinema','catégorie aimée placée en premier');
   ok(await current(p)===id && await p.locator('#likeBtn').getAttribute('aria-pressed')==='true','vote positif garde la vidéo courante');
   await reload(p);
   ok((await channels(p))[0]==='cinema','vote positif persistant');

   await p.locator('#dailyWatch').click();
   const daily=await current(p);
   await p.locator('#favBtn').click();
   await p.locator('#dislikeBtn').click();
   ok(await current(p)!==daily && !(await playlist(p)).includes(daily),'vote négatif masque la vidéo et passe à une autre');
   ok(await p.locator('#toast').isVisible(),'toast de vidéo masquée');
   await p.locator('#toastUndo').click();
   ok(await current(p)===daily && (await playlist(p)).includes(daily),'Annuler restaure la vidéo');

   await p.locator('#dislikeBtn').click();
   await reload(p);
   let found=false;
   for(const c of await channels(p)){
     await p.locator('.channel[data-channel="'+c+'"]').click();
     if((await playlist(p)).includes(daily))found=true;
   }
   const dailyUrl=videos.get(daily);
   const dailyText=await p.locator('#daily').innerText();
   ok(!found,'vidéo masquée absente de toutes les chaînes, favoris et récentes après rechargement');
   ok(!dailyText.includes(dailyUrl.text),'vidéo masquée absente de la vidéo du jour');
   await p.locator('#hiddenBtn').click();
   ok(await p.locator('#hiddenDlg').isVisible(),'liste Vidéos masquées');
   await p.locator('#hiddenDlg [data-restore="'+daily+'"]').click();
   await p.locator('#hiddenClose').click();
   await p.locator('.channel[data-channel="favoris"]').click();
   ok((await playlist(p)).includes(daily),'restauration depuis Vidéos masquées, favori conservé');
 }),

 section('surprise et chaînes',{storage:{'tv-ia-last-visit':Date.parse('2027-01-01T09:00:00-05:00')}},async p=>{
   const disliked=[...videos.values()].filter(v=>v.category==='animaux').slice(0,2).map(v=>v.id);
   const votes=Object.fromEntries(disliked.map(id=>[id,'down']));
   await p.evaluate(v=>{localStorage.setItem('tv-ia-votes',JSON.stringify(v));},votes);
   await reload(p);
   const seen=new Set();let valid=true;
   for(let i=0;i<18;i++){
     const before=await current(p);
     await p.evaluate(i=>{window.originalRandom ||= Math.random;Math.random=()=>((i*0.173)+0.03)%1;},i);
     await p.locator('#surpriseBtn').click();
     await p.evaluate(()=>{Math.random=window.originalRandom;});
     const id=await current(p);
     if(!id||id===before||disliked.includes(id)||!videos.has(id))valid=false;
     seen.add(videos.get(id)?.category);
   }
   ok(valid && seen.size>=3,'Surprise choisit parmi toutes les chaînes, sans vidéo négative ni vidéo courante '+[...seen].join(','));
   const cs=await channels(p);
   ok(['bebes','espace','musique'].every(c=>cs.includes(c))&&!cs.some(c=>/dino/i.test(c)),'nouvelles chaînes visibles, aucune chaîne dinosaures');
 }),

 section('chaînes courtes',{fixture:(()=>{
   const d=structuredClone(data);let count=0;
   d.videos=d.videos.filter(v=>v.category!=='espace'||++count<=2);
   return d;
 })()},async p=>{
   const cs=await channels(p);
   ok(!cs.includes('espace')&&cs.includes('bebes')&&cs.includes('musique'),'chaîne de moins de 3 vidéos masquée');
   let jumped=false;
   for(let i=0;i<30;i++){
    await p.evaluate(i=>{Math.random=()=> (i+.5)/30;},i);
    await p.locator('#surpriseBtn').click();
    if(videos.get(await current(p))?.category==='espace')jumped=true;
   }
   ok(!jumped,'Surprise exclut les chaînes masquées');
 }),

 section('nouveau',{fixture:(()=>{
   const d=structuredClone(data);
   d.videos[0].addedAt='2027-01-02T10:00:00-05:00';
   return d;
 })(),storage:{'tv-ia-last-visit':Date.parse('2027-01-02T09:00:00-05:00')}},async p=>{
   const id=data.videos[0].id;
   ok(await p.locator('#playlist button[data-id="'+id+'"] .new-badge').count()===1,'Nouveau sur une vidéo ajoutée depuis la dernière visite');
   ok(await p.locator('#playlist .new-badge').count()===1,'pas de badge sur les vidéos déjà présentes');
   const stored=await p.evaluate(()=>Number(JSON.parse(localStorage.getItem('tv-ia-last-visit'))));
   ok(stored>=Date.parse('2027-01-02T12:00:00-05:00'),'horodatage de visite enregistré');
   await p.evaluate(()=>sessionStorage.removeItem('tv-ia-visit-baseline'));
   await p.evaluate(()=>window.advanceTime(60000));
   await reload(p);
   ok(await p.locator('.new-badge').count()===0,'badge disparu à la visite suivante');
 }),

 section('première visite',{},async p=>{
   ok(await p.evaluate(()=>localStorage.getItem('tv-ia-last-visit')!==null),'première visite enregistre un horodatage');
 }),

 section('partage',{},async p=>{
   const id=await current(p), url=videos.get(id).url;
   ok(await p.evaluate(()=>window.shared.length===0&&window.copied.length===0),'aucun partage automatique');
   await p.locator('#shareBtn').click();
   ok(await p.evaluate(()=>window.shared[0]?.url)===url,'Web Share utilise le lien du post X original');
   await p.evaluate(()=>{window.shareMode='abort';});
   await p.locator('#shareBtn').click();
   ok(await p.evaluate(()=>window.copied.length===0),'annulation du partage sans copie');
   await p.evaluate(()=>{window.shareMode='error';});
   await p.locator('#shareBtn').click();
   ok(await p.evaluate(()=>window.copied[0])===url,'erreur de partage : copie du lien');
   await p.evaluate(()=>{window.copied=[];Object.defineProperty(navigator,'share',{configurable:true,writable:true,value:undefined});});
   await p.locator('#shareBtn').click();
   ok(await p.evaluate(()=>window.copied[0])===url && await p.locator('#toast').isVisible(),'sans Web Share : lien copié et toast');
 }),

 section('minuteur',{time:'2027-01-02T20:00:00-05:00'},async p=>{
   const advance=async(ms)=>{
     await p.evaluate(ms=>{window.advanceTime(ms);document.dispatchEvent(new Event('visibilitychange'));},ms);
     await p.waitForTimeout(50);
   };
   await advance(10*60000);
   await p.evaluate(()=>window.setHidden(true));
   await advance(60*60000/2);
   // Return before midnight after hidden interval.
   ok(await p.locator('#breakDlg').count()===1 && !(await p.locator('#breakDlg').isVisible()),'temps masqué non compté');
   await p.evaluate(()=>window.setHidden(false));
   await advance(19*60000);
   ok(!(await p.locator('#breakDlg').isVisible()),'pas de pause avant 30 minutes visibles');
   await p.locator('#fsBtn').click();
   await p.waitForTimeout(150);
   await advance(60*1000);
   await p.locator('#breakDlg').waitFor({state:'visible'});
   ok(await p.locator('#breakDlg').isVisible() && await p.locator('#embed iframe').count()===0,'après 30 minutes : écran de pause et vidéo arrêtée');
   ok(await p.evaluate(()=>!document.fullscreenElement || !!document.fullscreenElement.querySelector('#breakDlg') || document.fullscreenElement===document.documentElement),'pause visible en plein écran');
   for(const key of ['Escape','Backspace'])await p.locator('#breakDlg h2').evaluate(()=>document.activeElement?.blur()),await p.keyboard.press(key);
   await p.evaluate(()=>document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'XF86Back',keyCode:10009,bubbles:true})));
   ok(await p.locator('#breakDlg').isVisible(),'Retour et Échap ne ferment pas la pause');
   await reload(p);
   ok(await p.locator('#breakDlg').isVisible(),'pause conservée après rechargement');

   // No PIN was set yet: first opening of parental access creates one.
   await p.locator('#breakDlg #pinInput').fill(testPin);
   await p.locator('#breakDlg #pinConfirm').fill(testPin);
   await p.locator('#breakDlg #pinSubmit').click();
   await p.waitForFunction(()=>!document.querySelector('#breakDlg')?.open);

   // Midnight reset. The visible time used is 30 min; fake clock is 23:30 + 30 hidden.
   await p.evaluate(()=>{});
 }),

 section('parents',{time:'2027-01-02T22:00:00-05:00'},async p=>{
   await p.locator('#settingsBtn').click();
   await p.locator('#pinInput').fill('12');
   await p.locator('#pinConfirm').fill('12');
   await p.locator('#pinSubmit').click();
   ok(await p.evaluate(()=>!localStorage.getItem('tv-ia-parent-pin')),'NIP trop court refusé');
   await p.locator('#pinInput').fill(testPin);
   await p.locator('#pinConfirm').fill(testPin);
   await p.locator('#pinSubmit').click();
   await p.locator('[data-limit="30"]').waitFor({state:'visible'});
   const stored=await p.evaluate(()=>({...localStorage}));
   const pin=JSON.parse(stored['tv-ia-parent-pin']);
   const expected=crypto.createHash('sha256').update(pin.salt+':'+testPin).digest('hex');
   ok(!!pin.salt && pin.hash===expected && !('pin' in pin),'NIP enregistré avec SHA-256 et sel aléatoire');
   const opts=await p.locator('[data-limit]').evaluateAll(es=>es.map(e=>e.dataset.limit));
   ok(JSON.stringify(opts)===JSON.stringify(['0','15','30','45','60']) && await p.locator('[data-limit="30"]').getAttribute('aria-pressed')==='true','options désactivé, 15, 30, 45, 60; défaut 30');
   await p.locator('[data-limit="15"]').click();
   await p.locator('#settingsClose').click();
   await p.locator('#settingsBtn').click();
   ok(await p.locator('[data-limit]').count()===0 && await p.locator('#pinInput').isVisible(),'réglages reverrouillés à la fermeture');
   await p.locator('#pinInput').fill(wrongPin);
   await p.locator('#pinSubmit').click();
   await p.waitForTimeout(150);
   ok(await p.locator('[data-limit]').count()===0,'mauvais NIP refusé');
   for(const digit of testPin)await p.locator('#settingsDlg [data-digit="'+digit+'"]').click();
   await p.locator('#pinSubmit').click();
   await p.locator('[data-limit="15"]').waitFor({state:'visible'});
   ok(await p.locator('[data-limit="15"]').getAttribute('aria-pressed')==='true','clavier télécommande et réglage persistant');
   await p.locator('[data-limit="0"]').click();
   await p.locator('#settingsClose').click();
   const advance=async ms=>{
    await p.evaluate(ms=>{window.advanceTime(ms);document.dispatchEvent(new Event('visibilitychange'));},ms);
    await p.waitForTimeout(40);
   };
   await advance(5*60000);
   await p.locator('#settingsBtn').click();
   await p.locator('#pinInput').fill(testPin);await p.locator('#pinSubmit').click();
   await p.locator('[data-limit="15"]').click();
   await p.locator('#settingsClose').click();
   await advance(11*60000);
   ok(await p.locator('#breakDlg').isVisible(),'limite choisie appliquée');
   await p.locator('#pinInput').fill(wrongPin);await p.locator('#pinSubmit').click();
   await p.waitForTimeout(150);
   ok(await p.locator('#breakDlg').isVisible(),'pause maintenue avec un mauvais NIP');
   await p.locator('#pinInput').fill(testPin);await p.locator('#pinSubmit').click();
   await p.waitForFunction(()=>!document.querySelector('#breakDlg').open);
   ok(await p.locator('#embed iframe').count()===1,'bon NIP autorise la reprise');
   await advance(16*60000);
   ok(await p.locator('#breakDlg').isVisible(),'nouvelle pause après le temps supplémentaire');

   await p.evaluate(()=>{
    const d=new Date(Date.now());d.setHours(24,0,1,0);
    window.advanceTime(d.getTime()-Date.now());
    document.dispatchEvent(new Event('visibilitychange'));
   });
   await p.waitForTimeout(100);
   ok(!(await p.locator('#breakDlg').isVisible()),'remise à zéro à minuit local');

   await p.locator('#settingsBtn').click();
   await p.locator('#pinInput').fill(testPin);await p.locator('#pinSubmit').click();
   await p.locator('[data-limit="0"]').click();
   await p.locator('#settingsClose').click();
   await advance(90*60000);
   ok(!(await p.locator('#breakDlg').isVisible()),'minuteur désactivé');
 }),

 section('télécommande',{width:1920,height:1080},async p=>{
   const ids=['likeBtn','dislikeBtn','surpriseBtn','shareBtn','settingsBtn','hiddenBtn'];
   const focusable=await p.evaluate(ids=>ids.every(id=>{
     const e=document.getElementById(id);if(!e)return false;
     e.focus();return document.activeElement===e&&e.tabIndex===0;
   }),ids);
   ok(focusable,'tous les nouveaux boutons peuvent recevoir le focus');
   await p.locator('#likeBtn').focus();
   await p.keyboard.press('ArrowRight');
   ok(await p.evaluate(()=>document.activeElement.id)==='dislikeBtn','D-pad : droite passe du vote positif au vote négatif');
   await p.keyboard.press('ArrowRight');
   ok(await p.evaluate(()=>document.activeElement.id)==='surpriseBtn','D-pad : droite vers Surprise');
   await p.keyboard.press('ArrowRight');
   ok(await p.evaluate(()=>document.activeElement.id)==='shareBtn','D-pad : droite vers Partager');
   await p.locator('#fsBtn').click();
   await p.waitForTimeout(200);
   ok(await p.locator('#surpriseBtn').isVisible(),'nouvelles commandes disponibles en plein écran');
   await p.locator('#surpriseBtn').click();
   ok(await p.evaluate(()=>document.fullscreenElement===document.documentElement),'plein écran conservé après Surprise');
   await p.keyboard.press('Escape');
 })
 ]);
}finally{await browser.close();}
ok(errors.length===0,'aucune erreur JavaScript '+errors.slice(0,3).join(' | '));
console.log((n-fail)+'/'+n+' passed, '+fail+' failed');
process.exit(fail?1:0);
