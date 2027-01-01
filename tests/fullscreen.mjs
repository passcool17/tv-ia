import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { chromium } from '/workspace/pilier-work/node_modules/playwright-core/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv.slice(2).find(a => !a.startsWith('--')) || 'http://127.0.0.1:8901/';
const prove = process.argv.includes('--prove-fail');
const shots = process.argv.includes('--shots');
const outDir = '/workspace/qa/tv-ia/2027-01-01-v112';
if (shots) fs.mkdirSync(outDir, {recursive:true});

let n=0, failed=0;
const ok=(c,m)=>{n++; if(!c) failed++; console.log((c?'PASS ':'FAIL ')+m);};
let old={};
if(prove){
 for(const f of ['js/app.js','css/style.css','manifest.webmanifest']){
   const r=spawnSync('git',['-C',root,'show','587c833:'+f],{encoding:'utf8'});
   if(r.status!==0) throw new Error(r.stderr);
   old[f]=r.stdout;
 }
}
const manifest = prove ? JSON.parse(old['manifest.webmanifest']) :
 await fetch(new URL('manifest.webmanifest',base),{cache:'no-store'}).then(r=>r.json());
ok(manifest.display==='fullscreen' && JSON.stringify(manifest.display_override)===JSON.stringify(['fullscreen','standalone']),
 'manifeste plein écran avec repli standalone');

const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});

async function open(w,h){
 const ctx=await browser.newContext({viewport:{width:w,height:h},hasTouch:true,serviceWorkers:'block'});
 const p=await ctx.newPage();
 for(const [f,body] of Object.entries(old)){
   await p.route('**/'+f,route=>route.fulfill({status:200,
     contentType:f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'application/manifest+json',body}));
 }
 await p.goto(base,{waitUntil:'domcontentloaded'});
 await p.locator('#embed iframe').waitFor({timeout:20000});
 await p.waitForTimeout(1500);
 return {ctx,p};
}
const state=p=>p.evaluate(()=>{
 const card=document.querySelector('#embed iframe');
 const r=card?.getBoundingClientRect();
 return {
   root:document.fullscreenElement===document.documentElement,
   fs:document.body.classList.contains('app-fullscreen'),
   title:document.querySelector('#nowTitle')?.textContent,
   controls:getComputedStyle(document.querySelector('#controls')).opacity,
   header:getComputedStyle(document.querySelector('.top')).opacity,
   card:r?{top:Math.round(r.top),bottom:Math.round(r.bottom),left:Math.round(r.left),right:Math.round(r.right),
     ratio:r.width/r.height,natural:card.offsetWidth/card.offsetHeight}:null,
   center:r?Math.round(r.left+r.width/2):null,
   middle:r?Math.round(r.top+r.height/2):null,
   scroll:document.documentElement.scrollWidth-innerWidth
 };
});

try{
 await Promise.all([[1280,800],[1024,768],[1920,1080],[800,1280],[412,915]].map(async([w,h])=>{
   const {ctx,p}=await open(w,h);
   const tag=w+'x'+h;
   try{
     await p.locator('#fsBtn').click();
     await p.waitForTimeout(500);
     let s=await state(p);
     ok(s.root&&s.fs,tag+': toute l’application en plein écran '+JSON.stringify({root:s.root,fs:s.fs}));
     const c=s.card;
     ok(!!c && c.top>=-1 && c.left>=-1 && c.bottom<=h+1 && c.right<=w+1 &&
        Math.abs(s.center-w/2)<=2 && Math.abs(s.middle-h/2)<=2 &&
        Math.abs(c.ratio-c.natural)<0.01 &&
        ((c.bottom-c.top)>=h-40 || (c.right-c.left)>=w-110),
        tag+': carte X centrée, proportions conservées, taille maximale '+JSON.stringify(c));

     await p.waitForTimeout(3300);
     s=await state(p);
     ok(s.controls==='0'&&s.header==='0',tag+': commandes et en-tête masqués après 3 s');
     if(shots&&(w===1280||w===1920)) await p.screenshot({path:path.join(outDir,'fullscreen-'+tag+'-hidden.png')});

     await p.keyboard.press('ArrowLeft');
     await p.waitForTimeout(300);
     s=await state(p);
     const ring=await p.evaluate(()=>{
       const e=document.activeElement;
       if(!e||e===document.body) return {active:false};
       const cs=getComputedStyle(e);
       return {active:true,outline:parseFloat(cs.outlineWidth),id:e.id||e.className};
     });
     ok(s.controls==='1'&&s.header==='1',tag+': une touche réaffiche les commandes');
     ok(ring.active&&ring.outline>=4,tag+': anneau de focus télécommande visible '+JSON.stringify(ring));
     if(shots&&(w===1280||w===1920)) await p.screenshot({path:path.join(outDir,'fullscreen-'+tag+'-shown.png')});

     const before=await p.locator('#position').innerText();
     await p.locator('#nextBtn').click({timeout:5000});
     await p.waitForTimeout(700);
     s=await state(p);
     const after=await p.locator('#position').innerText();
     ok(s.root&&s.fs&&before!==after,tag+': plein écran conservé après Suivante '+before+' -> '+after);

     if(w===1280){
       await p.locator('#prevBtn').click();
       await p.waitForTimeout(500);
       await p.evaluate(()=>{
         const z=document.querySelector('.swipe-zone.right');
         const r=z.getBoundingClientRect();
         const x=r.x+r.width/2, y=r.y+300;
         const o=cy=>({bubbles:true,clientX:x,clientY:cy,pointerId:1,pointerType:'touch'});
         z.dispatchEvent(new PointerEvent('pointerdown',o(y)));
         z.dispatchEvent(new PointerEvent('pointerup',o(y-140)));
       });
       await p.waitForTimeout(500);
       s=await state(p);
       ok(s.root&&s.fs&&(await p.locator('#position').innerText())===after,tag+': précédent et glissement gardent le plein écran');

       await p.waitForTimeout(3300);
       await p.mouse.move(20,400);
       await p.mouse.move(40,420);
       await p.waitForTimeout(300);
       s=await state(p);
       ok(s.controls==='1',tag+': mouvement de souris réaffiche les commandes');

       await p.waitForTimeout(3300);
       await p.touchscreen.tap(15,300);
       await p.waitForTimeout(300);
       s=await state(p);
       ok(s.controls==='1',tag+': toucher réaffiche les commandes');

       const pos=await p.locator('#position').innerText();
       await p.keyboard.press('Escape');
       await p.waitForTimeout(600);
       s=await state(p);
       ok(!s.fs&&!s.root&&(await p.locator('#position').innerText())===pos,tag+': Échap quitte le plein écran sans changer de vidéo');

       for(const key of ['10009','Backspace','button','system']){
         await p.locator('#fsBtn').click();
         await p.waitForTimeout(600);
         const entered=(await state(p)).root;
         if(key==='10009'){
           await p.evaluate(()=>document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'XF86Back',keyCode:10009,bubbles:true})));
         }else if(key==='Backspace') await p.keyboard.press('Backspace');
         else if(key==='button') await p.locator('#fsBtn').click();
         else await p.evaluate(()=>document.exitFullscreen());
         await p.waitForTimeout(600);
         s=await state(p);
         ok(entered&&!s.root&&!s.fs&&(await p.locator('.side').isVisible()),tag+': sortie du plein écran par '+key);
       }
     }else{
       await p.keyboard.press('Escape');
       await p.waitForTimeout(500);
       s=await state(p);
       ok(!s.root&&!s.fs,tag+': Échap quitte le plein écran');
     }
   }catch(e){
     ok(false,tag+': '+String(e.message).split('\n')[0]);
   }finally{
     await ctx.close();
   }
 }));
}finally{
 await browser.close();
}
console.log((n-failed)+'/'+n+' passed, '+failed+' failed');
process.exit(failed?1:0);
