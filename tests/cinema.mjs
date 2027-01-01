
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { chromium } from '/workspace/pilier-work/node_modules/playwright-core/index.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
let base=process.argv.slice(2).find(a=>!a.startsWith('--'))||'http://127.0.0.1:8901/';
if(!base.endsWith('/'))base+='/';
const prove=process.argv.includes('--prove-fail');
const OLD='ba0aa4f';
let n=0,failed=0;
const ok=(c,m)=>{n++;if(!c)failed++;console.log((c?'PASS ':'FAIL ')+m);};
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const cache=new Map();
const errors=[];

async function open(w,h,opts={}){
 const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:w<500,hasTouch:true,serviceWorkers:'block',reducedMotion:opts.reduced?'reduce':'no-preference'});
 await ctx.addInitScript(({seen,fallback})=>{
   if(seen && !sessionStorage.getItem('test-init')){
     localStorage.setItem('tv-ia-x-fullscreen-hint','true');
     sessionStorage.setItem('test-init','1');
   }
   const original=window.setTimeout.bind(window);
   window.setTimeout=(cb,ms,...args)=>{
     if(typeof cb==='function' && String(cb).includes('autoNext()'))window.__runAuto=()=>cb(...args);
     return original(cb,ms,...args);
   };
   if(fallback){
     Element.prototype.requestFullscreen=()=>Promise.reject(new Error('unavailable'));
   }
 },{seen:opts.seen!==false,fallback:!!opts.fallback});
 const p=await ctx.newPage();
 p.setDefaultTimeout(5000);
 p.on('pageerror',e=>{if(!e.message.includes("Failed to execute 'appendChild'"))errors.push(e.stack||e.message);});
 if(prove){
   await p.route(u=>u.origin===new URL(base).origin,async route=>{
     const u=new URL(route.request().url());
     const f=u.pathname.slice(new URL(base).pathname.length)||'index.html';
     if(!cache.has(f))cache.set(f,spawnSync('git',['-C',root,'show',OLD+':'+f],{maxBuffer:20*1024*1024}));
     const r=cache.get(f);
     if(r.status!==0)return route.fulfill({status:404,body:'missing'});
     return route.fulfill({status:200,contentType:types[path.extname(f)]||'application/octet-stream',body:r.stdout});
   });
 }
 await p.goto(base,{waitUntil:'domcontentloaded'});
 await ready(p);
 return {ctx,p};
}
async function ready(p){
 await p.locator('#embed iframe').waitFor({timeout:20000});
 await p.frameLocator('#embed iframe').locator('video').waitFor({timeout:20000});
 await p.waitForTimeout(900);
}
const current=p=>p.evaluate(()=>document.querySelector('#playlist button[aria-current="true"]')?.dataset.id||null);

async function measure(p){
 const el=await p.$('#embed iframe');
 if(!el)return {};
 const f=await el.contentFrame();
 const inner=await f.evaluate(()=>{
   const v=document.querySelector('video');
   if(!v)return null;
   const r=v.getBoundingClientRect();
   return {x:r.x,y:r.y,w:r.width,h:r.height};
 });
 return p.evaluate(inner=>{
   const f=document.querySelector('#embed iframe');
   const box=document.querySelector('#embed');
   const r=f.getBoundingClientRect();
   const b=box.getBoundingClientRect();
   const k=r.width/f.offsetWidth;
   const v=inner?{x:r.x+inner.x*k,y:r.y+inner.y*k,w:inner.w*k,h:inner.h*k}:null;
   const visible=e=>{
     if(!e)return false;
     const s=getComputedStyle(e),r=e.getBoundingClientRect();
     return s.display!=='none' && s.visibility!=='hidden' && Number(s.opacity)>0 && r.width>0 && r.height>0;
   };
   const chrome=['.top','#controls','#extraActions','#daily','.side','#meta','.hint','#cinemaBigBtn'].filter(s=>visible(document.querySelector(s)));
   let coverage=0;
   if(v){
     const l=Math.max(0,v.x,b.left),t=Math.max(0,v.y,b.top);
     const rr=Math.min(innerWidth,v.x+v.w,b.right),bb=Math.min(innerHeight,v.y+v.h,b.bottom);
     coverage=Math.max(0,rr-l)*Math.max(0,bb-t)/(innerWidth*innerHeight)*100;
   }
   const cx=innerWidth/2,cy=innerHeight/2;
   return {
     cinema:document.body.classList.contains('cinema-mode'),
     fullscreen:document.fullscreenElement===document.documentElement,
     v,box:{x:b.x,y:b.y,w:b.width,h:b.height},
     aligned:!!v && b.left>=v.x-2 && b.top>=v.y-2 && b.right<=v.x+v.w+2 && b.bottom<=v.y+v.h+2 &&
       b.width>=v.w*.94 && b.height>=v.h*.94,
     inside:b.left>=-1 && b.top>=-1 && b.right<=innerWidth+1 && b.bottom<=innerHeight+1,
     coverage:+coverage.toFixed(1),
     chrome,
     play:document.elementFromPoint(cx,cy)===f,
     overflow:document.documentElement.scrollWidth-innerWidth
   };
 },inner);
}

async function reveal(p){
 await p.evaluate(()=>document.querySelector('.swipe-zone.left').dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'mouse'})));
 await p.locator('#cinemaUi').waitFor({state:'visible'});
}

async function section(name,w,h,fn,opts={}){
 let opened;
 try{
   opened=await open(w,h,opts);
   await fn(opened.p,opened.ctx);
 }catch(e){
   ok(false,name+': '+String(e.message).split('\n')[0]);
 }finally{
   if(opened)await opened.ctx.close();
 }
}

try{
 const sizes=[[384,854,42],[412,915,42],[1280,800,59],[1024,768,71],[1920,1080,53]];
 await Promise.all(sizes.map(([w,h,min])=>section(w+'x'+h,w,h,async p=>{
   const tag=w+'x'+h;
   if(w>=900){
     const actions=await p.evaluate(()=>['likeBtn','dislikeBtn','surpriseBtn','shareBtn'].map(id=>{
       const r=document.getElementById(id).getBoundingClientRect();
       const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
       return {id,bottom:Math.round(r.bottom),ok:r.top>=0&&r.left>=0&&r.bottom<=innerHeight&&r.right<=innerWidth&&r.width>=44&&r.height>=44&&!!hit?.closest('#'+id)};
     }));
     ok(await p.evaluate(()=>scrollY===0) && actions.every(a=>a.ok),
       tag+': quatre actions visibles sans défiler '+JSON.stringify(actions.map(a=>a.bottom)));
   }
   const first=await current(p);
   await p.locator('#cinemaBigBtn').focus();
   await p.keyboard.press('Enter');
   await p.waitForTimeout(1300);
   let m=await measure(p);
   ok(m.cinema&&m.fullscreen,tag+': OK sur le grand bouton ouvre le mode cinéma en plein écran');
   ok(m.cinema&&m.chrome.length===0,tag+': interface masquée '+JSON.stringify(m.chrome));
   ok(m.aligned&&m.inside&&m.coverage>=min,
     tag+': vidéo recadrée, '+m.coverage+' % de l’écran (minimum '+min+' %)');
   ok(m.play&&m.overflow<=1,tag+': lecture X accessible au centre et aucun débordement');

   await p.waitForTimeout(2100);
   ok(!(await p.locator('#cinemaUi').isVisible()),tag+': commandes cinéma masquées après 3 secondes');

   // Tap a dark margin, or the edge swipe zone.
   const point=await p.evaluate(()=>{
     const z=document.querySelector('.swipe-zone.left').getBoundingClientRect();
     return {x:z.x+z.width/2,y:z.y+z.height/2};
   });
   await p.touchscreen.tap(point.x,point.y);
   await p.waitForTimeout(150);
   ok(await p.locator('#cinemaExit').isVisible(),tag+': toucher affiche Quitter');

   await p.locator('#cinemaNext').click();
   await p.waitForTimeout(700);
   await ready(p);
   const second=await current(p);
   m=await measure(p);
   ok(second!==first&&m.cinema&&m.fullscreen&&m.aligned&&m.chrome.length===0,
      tag+': Suivante conserve le mode cinéma et le recadrage');

   await p.keyboard.press('ArrowLeft');
   await p.waitForTimeout(700);
   await ready(p);
   m=await measure(p);
   ok(await current(p)===first&&m.cinema,tag+': flèche gauche revient à la vidéo précédente en mode cinéma');

   await p.evaluate(()=>{
     const z=document.querySelector('.swipe-zone.right');
     const r=z.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height*.7;
     const o=cy=>({bubbles:true,clientX:x,clientY:cy,pointerId:1,pointerType:'touch'});
     const originalCapture=Element.prototype.setPointerCapture;
     Element.prototype.setPointerCapture=()=>{};
     z.dispatchEvent(new PointerEvent('pointerdown',o(y)));
     Element.prototype.setPointerCapture=originalCapture;
     z.dispatchEvent(new PointerEvent('pointerup',o(y-100)));
   });
   await p.waitForTimeout(600);
   ok(await current(p)!==first&&await p.evaluate(()=>document.body.classList.contains('cinema-mode')),
      tag+': glissement conserve le mode cinéma');

   const exiting=w===384?'button':w===412?'10009':w===1280?'Escape':w===1024?'system':'button';
   if(exiting==='button'){
     await reveal(p);
     await p.locator('#cinemaExit').click();
   }else if(exiting==='10009'){
     await p.evaluate(()=>document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'XF86Back',keyCode:10009,bubbles:true})));
   }else if(exiting==='system'){
     await p.evaluate(()=>document.exitFullscreen());
   }else await p.keyboard.press('Escape');
   await p.waitForTimeout(700);
   const restored=await p.evaluate(()=>({
     cinema:document.body.classList.contains('cinema-mode'),
     fs:!!document.fullscreenElement,
     controls:getComputedStyle(document.querySelector('#controls')).display!=='none',
     inert:document.querySelectorAll('.cinema-chrome-hidden,[inert]').length,
     left:document.querySelector('#embed').style.getPropertyValue('--cinema-left')
   }));
   ok(!restored.cinema&&!restored.fs&&restored.controls&&restored.inert===0&&!restored.left,
      tag+': sortie par '+exiting+' rétablit l’interface');
 })));

 await section('indication',412,915,async p=>{
   ok(await p.locator('#xFullscreenHint').isVisible(),'indication affichée à la première visite');
   const info=await p.evaluate(()=>({
     text:document.querySelector('#xFullscreenHint').textContent,
     animation:getComputedStyle(document.querySelector('#xHintArrow svg')).animationName,
     stored:localStorage.getItem('tv-ia-x-fullscreen-hint')
   }));
   ok(info.animation==='x-hint-arrow'&&info.stored==='true'&&info.text.includes('⤢'),'flèche animée et indication mémorisée');
   await p.locator('#xHintClose').click();
   ok(!(await p.locator('#xFullscreenHint').isVisible()),'indication fermée par le bouton');
   await p.reload();
   await ready(p);
   ok(!(await p.locator('#xFullscreenHint').isVisible()),'indication absente à la visite suivante');

   await p.locator('#cinemaBtn').click();
   await p.waitForTimeout(800);
   ok(await p.evaluate(()=>document.body.classList.contains('cinema-mode')),'bouton de la barre ouvre le mode cinéma');
   const before=await current(p);
   await p.evaluate(()=>{
     document.querySelector('#autoBtn').click();
     window.__runAuto?.();
   });
   await p.waitForTimeout(800);
   ok(await current(p)!==before&&await p.evaluate(()=>document.body.classList.contains('cinema-mode')),
      'Auto-suivant conserve le mode cinéma');

   // Landscape video.
   await reveal(p);
   await p.locator('#cinemaExit').click();
   await p.waitForTimeout(600);
   const data=await p.evaluate(async()=>await (await fetch('data/videos.json')).json());
   const wide=data.videos.find(v=>v.id==='2138157184743784492');
   await p.locator('.channel[data-channel="'+wide.category+'"]').click();
   await p.locator('#playlist button[data-id="'+wide.id+'"]').click();
   await ready(p);
   await p.locator('#cinemaBigBtn').click();
   await p.waitForTimeout(1200);
   const m=await measure(p);
   ok(m.cinema&&m.aligned&&m.inside,'vidéo horizontale correctement recadrée '+JSON.stringify({coverage:m.coverage,v:m.v}));
 },{seen:false});

 await section('mouvement réduit et repli',1280,800,async p=>{
   ok(await p.locator('#xFullscreenHint').isVisible() &&
      await p.$eval('#xHintArrow svg',e=>getComputedStyle(e).animationName)==='none',
      'mouvement réduit : indication affichée sans animation');
   await p.locator('#cinemaBigBtn').click();
   await p.waitForTimeout(1200);
   let m=await measure(p);
   ok(m.cinema&&!m.fullscreen&&m.aligned&&m.chrome.length===0,'repli immersif si le plein écran natif est indisponible');
   await p.keyboard.press('Escape');
   await p.waitForTimeout(500);
   ok(!(await p.evaluate(()=>document.body.classList.contains('cinema-mode'))),'Échap quitte le mode cinéma de repli');
 },{seen:false,reduced:true,fallback:true});

 if(!prove)ok(errors.length===0,'aucune erreur JavaScript '+errors.join(' | '));
}finally{
 await browser.close();
}
console.log((n-failed)+'/'+n+' passed, '+failed+' failed');
process.exit(failed?1:0);
