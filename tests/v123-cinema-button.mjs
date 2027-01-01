// The cinema entry button must leave every part of the X card uncovered.
import fs from 'fs';
import path from 'path';
import http from 'http';
import {spawnSync} from 'child_process';
import {fileURLToPath} from 'url';
import {chromium} from '/workspace/pilier-work/node_modules/playwright-core/index.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const prove=process.argv.includes('--prove-fail');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const cache=new Map();
const server=http.createServer((req,res)=>{
 const rel=decodeURIComponent(new URL(req.url,'http://localhost').pathname.slice(1))||'index.html';
 let body=null;
 if(!rel.includes('..')){
   if(prove){
     if(!cache.has(rel)){const r=spawnSync('git',['-C',root,'show','3371ece:'+rel],{maxBuffer:20*1024*1024});cache.set(rel,r.status===0?r.stdout:null);}
     body=cache.get(rel);
   }else{
     const f=path.join(root,rel);
     if(fs.existsSync(f)&&fs.statSync(f).isFile())body=fs.readFileSync(f);
   }
 }
 if(!body){res.writeHead(404);res.end();return;}
 res.writeHead(200,{'content-type':types[path.extname(rel)]||'application/octet-stream'});res.end(body);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
let failed=0,count=0;
const ok=(c,m)=>{count++;if(!c)failed++;console.log((c?'PASS ':'FAIL ')+m);};
const xapi=[
 'window.twttr={ready:f=>f(),widgets:{load:async box=>{for(const b of box.querySelectorAll("blockquote.twitter-tweet")){',
 'const w=document.createElement("div");w.className="twitter-tweet-rendered";w.style.width="550px";',
 'const f=document.createElement("iframe");f.src="https://platform.twitter.com/embed/test";f.width="550";f.height="742";f.style.cssText="width:550px;height:742px;border:0";',
 'w.append(f);b.replaceWith(w);}}}};'
].join('');
try{
 const data=JSON.parse(fs.readFileSync(path.join(root,'data/videos.json')));
 for(const id of ['2139024183497564437','2139047279277281587']){
   const v=data.videos.find(v=>v.id===id);
   ok(!prove && !!v?.original_text && v.original_text!==v.text && /^(Voilà|Pourquoi)/.test(v.text),'French caption '+id);
 }
 for(const [w,h] of [[384,854],[412,915],[915,412],[800,1280],[1280,800]]){
   const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:w<500,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
   await ctx.addInitScript(()=>localStorage.setItem('tv-ia-x-fullscreen-hint','true'));
   await ctx.route(/^https:\/\//,route=>{
     const u=route.request().url();
     if(u==='https://platform.twitter.com/widgets.js')return route.fulfill({contentType:'text/javascript',body:xapi});
     if(u.includes('platform.twitter.com/embed/'))return route.fulfill({contentType:'text/html',body:'<body style="margin:0;background:#222;color:#fff"><div style="height:620px">Video</div><a style="color:#9cd" href="#">Read conversation</a><br><a style="color:#9cd" href="#">Copy link</a></body>'});
     return route.fulfill({status:204,body:''});
   });
   const p=await ctx.newPage();
   try{
     await p.goto('http://127.0.0.1:'+server.address().port+'/');
     await p.locator('#embed iframe').waitFor();
     for(const id of ['2137938660053991446','2139024183497564437']){
       await p.locator('#playlist button[data-id="'+id+'"]').click();
       await p.evaluate(()=>window.scrollTo(0,0));
       await p.waitForTimeout(400);
       const m=await p.evaluate(()=>{
         const card=document.querySelector('#embed iframe').getBoundingClientRect();
         const b=document.querySelector('#cinemaBigBtn').getBoundingClientRect();
         const s=document.querySelector('#stage').getBoundingClientRect();
         return {cardBottom:card.bottom,cardTop:card.top,top:b.top,bottom:b.bottom,height:b.height,stageBottom:s.bottom,overflow:document.documentElement.scrollWidth-innerWidth,controls:document.querySelector('#controls').getBoundingClientRect().top,controlsPosition:getComputedStyle(document.querySelector('#controls')).position};
       });
       const tag=w+'x'+h+' '+id;
       ok(m.height>=44&&m.top>=m.cardBottom-.5&&m.bottom<=m.stageBottom+.5&&m.overflow<=1,tag+' cinema button below the whole X card '+JSON.stringify({cardBottom:Math.round(m.cardBottom),buttonTop:Math.round(m.top),buttonBottom:Math.round(m.bottom)}));
       if(m.controlsPosition==='fixed')ok(m.bottom<=m.controls+.5,tag+' cinema button above fixed controls');
     }
     if(process.env.TV_IA_TEST_SHOTS&&[412,1280].includes(w)){
       fs.mkdirSync(process.env.TV_IA_TEST_SHOTS,{recursive:true});
       await p.screenshot({path:path.join(process.env.TV_IA_TEST_SHOTS,'x-'+w+(prove?'-old':'')+'.png')});
     }
     await p.locator('#cinemaBigBtn').click();
     await p.waitForTimeout(250);
     ok(await p.evaluate(()=>document.body.classList.contains('cinema-mode')),w+'x'+h+' cinema opens');
   }catch(e){ok(false,w+'x'+h+' '+e.message);}
   await ctx.close();
 }
}finally{await browser.close();server.close();}
console.log((count-failed)+'/'+count+' passed, '+failed+' failed');
process.exitCode=failed?1:0;
