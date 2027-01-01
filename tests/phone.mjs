import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import { chromium } from '/workspace/pilier-work/node_modules/playwright-core/index.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const base=process.argv.slice(2).find(a=>!a.startsWith('--'))||'http://127.0.0.1:8901/';
const prove=process.argv.includes('--prove-fail');
let n=0,fail=0;
const ok=(c,m)=>{n++;if(!c)fail++;console.log((c?'PASS ':'FAIL ')+m);};

const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
try{
 await Promise.all([[384,780],[384,854],[412,915]].map(async([w,h])=>{
  const tag=w+'x'+h;
  const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  const p=await ctx.newPage();
  try{
   if(prove){
    for(const f of ['css/style.css','js/app.js','index.html']){
     const r=spawnSync('git',['-C',root,'show','b563158:'+f]);
     if(r.status!==0)throw new Error(String(r.stderr));
     const contentType=f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html';
     await p.route(url=>f==='index.html'
       ? (url.pathname===new URL(base).pathname)
       : url.pathname.endsWith('/'+f),
       route=>route.fulfill({status:200,contentType,body:r.stdout}));
    }
   }
   await p.goto(base,{waitUntil:'domcontentloaded'});
   await p.locator('#embed iframe').waitFor({timeout:20000});
   await p.waitForTimeout(3000);
   const frame=p.frames().find(f=>f.url().includes('/embed/Tweet'));
   const rel=frame?await frame.evaluate(()=>{
     const el=document.querySelector('[aria-label^="Play Video"],video');
     if(!el)return null;
     const r=el.getBoundingClientRect();
     return {x:(r.left+r.width/2)/innerWidth,y:(r.top+r.height/2)/innerHeight};
   }):null;
   const m=await p.evaluate(()=>{
    const rr=s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();return{top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height};};
    const ch=document.querySelector('#channels');
    const cs=getComputedStyle(ch);
    ch.scrollLeft=ch.scrollWidth;
    const scrolled=ch.scrollLeft;
    ch.scrollLeft=0;
    const chip=ch.querySelector('.channel');
    chip.focus({preventScroll:true});
    const chipFocused=document.activeElement===chip;
    chip.blur();
    const title=document.querySelector('.daily-card h2');
    const buttons=[...document.querySelectorAll('#controls .ctrl')].map(b=>{
      const r=b.getBoundingClientRect();
      return{top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height,
        overflow:b.scrollWidth>b.clientWidth+1};
    });
    return{
     header:rr('.top'),stage:rr('#stage'),card:rr('#embed iframe'),daily:rr('.daily-card'),
     controls:rr('#controls'),controlPosition:getComputedStyle(document.querySelector('#controls')).position,
     subtitle:getComputedStyle(document.querySelector('.tagline')).display,
     about:document.querySelector('#aboutBtn').getAttribute('aria-label'),
     ch:{client:ch.clientWidth,scroll:ch.scrollWidth,overflow:cs.overflowX,snap:cs.scrollSnapType,
       direction:cs.flexDirection,scrolled,chipFocused,tabindex:ch.getAttribute('tabindex')},
     titleWhiteSpace:getComputedStyle(title).whiteSpace,
     titleOverflow:getComputedStyle(title).textOverflow,
     buttons,scrollY,overflow:document.documentElement.scrollWidth-innerWidth
    };
   });
   const py=rel?m.card.top+rel.y*m.card.height:null;
   const px=rel?m.card.left+rel.x*m.card.width:null;
   ok(m.header.height<=64 && m.subtitle==='none' && m.about==='À propos',
      tag+': petit en-tête '+Math.round(m.header.height)+' px');
   ok(m.stage.top>=m.header.bottom && m.stage.top<m.daily.top && m.card.top>=0 &&
      py!==null && py<m.controls.top && px>=0 && px<=w,
      tag+': lecteur en premier et lecture visibles sans défiler; lecteur '+Math.round(m.stage.top)+', lecture '+(py===null?'absente':Math.round(py)));
   ok(m.card.bottom<=m.controls.top+.5,
      tag+': carte X au-dessus de la barre; carte '+Math.round(m.card.bottom)+', barre '+Math.round(m.controls.top));
   ok(m.daily.height<=72 && m.titleWhiteSpace==='nowrap' && m.titleOverflow==='ellipsis',
      tag+': vidéo du jour compacte '+Math.round(m.daily.height)+' px');
   ok(m.controlPosition==='fixed' && Math.abs(m.controls.bottom-h)<=1 &&
      m.buttons.length===(prove?5:6) && m.buttons.every(b=>b.height>=44 && b.width>=44 && b.left>=0 && b.right<=w && !b.overflow && Math.abs(b.top-m.buttons[0].top)<2),
      tag+': barre fixe en bas, commandes sur une ligne '+JSON.stringify(m.buttons.map(b=>[Math.round(b.width),Math.round(b.height),b.overflow])));
   ok(m.ch.direction==='row' && ['auto','scroll'].includes(m.ch.overflow) && m.ch.snap.includes('x') &&
      m.ch.scroll>m.ch.client && m.ch.scrolled>0 && m.ch.chipFocused && m.ch.tabindex==='0',
      tag+': chaînes en bande horizontale défilante '+JSON.stringify(m.ch));
   ok(m.scrollY===0 && m.overflow<=1,tag+': aucun débordement horizontal de la page');
  }catch(e){ok(false,tag+': '+e.message.split(String.fromCharCode(10))[0]);}
  finally{await ctx.close();}
 }));
}finally{await browser.close();}
console.log((n-fail)+'/'+n+' passed, '+fail+' failed');
process.exit(fail?1:0);
