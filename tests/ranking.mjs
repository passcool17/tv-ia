import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { pathToFileURL } from 'url';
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


const fixture=structuredClone(data);
// Isolate funny-score ordering; tests/v121.mjs covers pinned and featured videos.
function withoutPriority(d) {
 for (const v of d.videos) {
   v.pinned = false;
   if (['viramimoza', 'kedivekokteyl', 'u_kiyonma'].includes(v.author_handle?.toLowerCase())) v.author_handle = 'test-cat-author';
   delete v.pascalPick;
   delete v.topPick;
   delete v.leadPick;
   v.similarToPicks = false;
 }
 return d;
}
if (!prove) withoutPriority(fixture);
// Two cats with reversed date/engagement to verify sorting.
const cats=fixture.videos.filter(v=>v.category==='chats');
for(const v of cats){delete v.funnyOverride;v.funny=3;}
cats[0].funny=4;cats[0].created_at='2026-12-20T00:00:00Z';
cats[1].funny=9;cats[1].created_at='2026-12-01T00:00:00Z';
cats[2].funny=9;cats[2].created_at='2026-12-25T00:00:00Z';

{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tv-ia-rank-'));
 try{
  fs.mkdirSync(path.join(tmp,'tools'));fs.mkdirSync(path.join(tmp,'data'));fs.mkdirSync(path.join(tmp,'js'));
  for(const f of ['tools/refresh.mjs','tools/search-queries.json','js/ranking.js']){
   const b=prove?oldFile(f):fs.readFileSync(path.join(root,f));
   if(b)fs.writeFileSync(path.join(tmp,f),b);
  }
  const d=structuredClone(data);
  d.videos=d.videos.filter(v=>['2137938660053991446','2138788783646777544','2137958315212824846'].includes(v.id));
  for(const v of d.videos)if(v.id==='2137938660053991446'){v.funny=7;delete v.funnyOverride;}
  for(const v of d.videos){
   if(v.id!=='2137938660053991446'){v.likes=1000000;v.views=100000000;}
  }
  // Put a low-score video first and give it huge engagement.
  fs.writeFileSync(path.join(tmp,'data/videos.json'),JSON.stringify(d));
  const now=new Date().toISOString();
  const make=(id,text,likes=0,extra={})=>({id:String(id),author_id:'u',lang:'en',text:'Made with AI. '+text,created_at:now,attachments:{media_keys:['m']},public_metrics:{like_count:likes},...extra});
  const dump={data:[
   make(991001,'Oscar sings a new song from our playlist 🎵',100000),
   make(991002,'Funny slapstick dog, lol 😂',1),
   make(991003,'A quiet scene in a garden',50000,{attachments:{media_keys:['quiet']}}),
   make(991004,'A funny dog with background music',0),
   make(991005,'A calm scene',0,{funnyOverride:10,attachments:{media_keys:['quiet']}}),
   make(991006,'A funny sexy dance song',0),
   make(991007,'A funny dinosaur song',0)
  ],includes:{users:[{id:'u',username:'tester',name:'Tester'}],media:[{media_key:'m',type:'video',duration_ms:10000},{media_key:'quiet',type:'video',duration_ms:10000,alt_text:'A dog'}]}};
  fs.writeFileSync(path.join(tmp,'dump.json'),JSON.stringify(dump));
  fs.copyFileSync(path.join(root,'tools','review.mjs'),path.join(tmp,'tools','review.mjs'));
 const run=(...a)=>spawnSync(process.execPath,[path.join(tmp,'tools/refresh.mjs'),...a],{encoding:'utf8'});
  let r=run(path.join(tmp,'dump.json'),'--since','24h');
  let out=JSON.parse(fs.readFileSync(path.join(tmp,'data/videos.json')));
  const get=id=>out.videos.find(v=>v.id===String(id));
  ok(r.status===0,'refresh de classement réussi');
  ok(!!get(991001),'une chanson sûre reste acceptée');
  ok(get(991002)?.funny>get(991001)?.funny && get(991002)?.funny>get(991003)?.funny,'les vidéos drôles reçoivent une meilleure note que les chansons et vidéos calmes');
  ok(get(991004)?.funny>=6,'musique de fond : un gag reste drôle');
  ok(!get(991006)&&!get(991007),'chansons suggestives et dinosaures toujours rejetés');
  ok(get(991005)?.funnyOverride===10,'note manuelle transmise conservée');

  // New posts are unreviewed; approve them in the fixture and rerun.
  for(const id of [991001,991002,991003,991004,991005]){
    const v=get(id);if(v){v.kid_safe=true;delete v.needs_review;v.logged_out_play={ok:true};}
  }
  fs.writeFileSync(path.join(tmp,'data/videos.json'),JSON.stringify(out));
  fs.writeFileSync(path.join(tmp,'dump.json'),JSON.stringify({data:[]}));
  r=run(path.join(tmp,'dump.json'),'--since','24h');
  out=JSON.parse(fs.readFileSync(path.join(tmp,'data/videos.json')));
  ok(out.daily?.id==='991005','vidéo du jour = note maximale, avec correction manuelle');
  if(get(991005))delete get(991005).funnyOverride;
  fs.writeFileSync(path.join(tmp,'data/videos.json'),JSON.stringify(out));
  r=run(path.join(tmp,'dump.json'),'--since','24h');
  out=JSON.parse(fs.readFileSync(path.join(tmp,'data/videos.json')));
  ok(out.daily?.id==='2137938660053991446' || out.daily?.id==='991002','vidéo du jour choisie selon le comique avant la popularité');
  const score=v=>v.funnyOverride??v.funny??-1;
  const max=Math.max(...out.videos.map(score));
  ok(!!out.daily && score(get(out.daily.id))===max,'vidéo du jour atteint le maximum');
  const recent=(out.recent?.ids||[]).map(get);
  ok(recent.length>=3 && recent.every((v,i)=>i===0||score(recent[i-1])>=score(v)),'vidéos récentes classées par note');
  ok(!!get(991001)&&recent.findIndex(v=>v.id==='991002')<recent.findIndex(v=>v.id==='991001'),'gag classé avant une chanson plus populaire');

  r=run('--print-queries');
  let q={};try{q=JSON.parse(r.stdout);}catch{}
  ok(r.status===0 && ['funny AI cats','AI cat meme','cats acting human','slapstick cat AI','cats wearing clothes','funny AI animal videos'].every(x=>q.en?.includes(x)) && q.fr?.length>=6,'requêtes de recherche par défaut en anglais et en français');
 }catch(e){ok(false,'refresh classement: '+e.message);}
 finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
ok(data.videos.every(v=>typeof v.funny==='number'&&v.funny>=0&&v.funny<=10),'chaque vidéo a une note comique de 0 à 10');
const effective=v=>v.funnyOverride??v.funny;
ok(effective(videos.get(data.daily.id))===Math.max(...data.videos.map(effective)),'données publiées : vidéo du jour la plus drôle');

try{
 await section('classement',{fixture},async p=>{
   const list=await playlist(p);
   ok(list[0]===cats[2].id && list[1]===cats[1].id,'chaîne triée par note décroissante, puis date décroissante');
   await p.locator('.channel[data-channel="cinema"]').click();
   await p.locator('#likeBtn').click();
   ok((await channels(p))[0]==='cinema','votes locaux prioritaires sur le classement comique');
   await p.locator('.channel[data-channel="chats"]').click();
   ok((await playlist(p))[0]===cats[2].id,'ordre comique conservé après un vote dans une autre chaîne');
 });

 const small=structuredClone(data);
 if (!prove) withoutPriority(small);
 small.videos=small.videos.filter(v=>v.category==='chats').slice(0,5);
 small.videos.forEach((v,i)=>{delete v.funnyOverride;v.funny=i===1?1:i===2?10:i===3?1:i===4?10:5;});
 small.daily={date:'2027-01-01',id:small.videos[2].id};
 // Keep a separate selection anchor: current video is the first.
 small.videos[0].funnyOverride=undefined;
 delete small.videos[0].funnyOverride;
 small.videos[4].funny=10;
 await section('tirage pondéré',{fixture:small,storage:{'tv-ia-autonext':'1'}},async p=>{
   // Prepare deterministic random sequence in the page.
   await p.evaluate(()=>{
     let seed=123456789;
     Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
   });
   const high=new Set(small.videos.filter(v=>effective(v)>=8).map(v=>v.id));
   const low=new Set(small.videos.filter(v=>effective(v)<=2).map(v=>v.id));
   let h=0,l=0;
   const result=await p.evaluate(()=>{
    const out=[];
    for(let i=0;i<200;i++){
      document.querySelector('#surpriseBtn').click();
      out.push(document.querySelector('#playlist button[aria-current="true"]')?.dataset.id);
    }
    return out;
   });
   for(const id of result){if(high.has(id))h++;if(low.has(id))l++;}
   ok(h>l*2 && h>0,'Surprise favorise les vidéos drôles : '+h+' fortes contre '+l+' faibles');

   const auto=await p.evaluate(()=>{
    // Capture auto-next callbacks without waiting for the video timer.
    const original=window.setTimeout;
    let pending=null;
    window.setTimeout=(fn,ms,...args)=>{
      if(ms>=8000){pending=fn;return -1;}
      return original(fn,ms,...args);
    };
    try{
      const auto=document.querySelector('#autoBtn');
      if(auto.getAttribute('aria-pressed')==='true')auto.click();
      auto.click();
      const out=[];
      for(let i=0;i<200&&pending;i++){
        const fn=pending;pending=null;fn();
        out.push(document.querySelector('#playlist button[aria-current="true"]')?.dataset.id);
      }
      auto.click();
      return out;
    }finally{window.setTimeout=original;}
   });
   h=0;l=0;
   for(const id of auto){if(high.has(id))h++;if(low.has(id))l++;}
   ok(auto.length===200 && h>l*2,'Auto-suivant favorise les vidéos drôles : '+h+' fortes contre '+l+' faibles');
 });
}finally{await browser.close();}
ok(errors.length===0,'aucune erreur JavaScript '+errors.slice(0,3).join(' | '));
console.log((n-fail)+'/'+n+' passed, '+fail+' failed');
process.exit(fail?1:0);
