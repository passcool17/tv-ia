// 1.2.3 import filters. Usage: node tests/v123-filters.mjs [--prove-fail]
import fs from 'fs';
import os from 'os';
import path from 'path';
import {spawnSync} from 'child_process';
import {fileURLToPath} from 'url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const prove=process.argv.includes('--prove-fail');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tv-ia-v123-filters-'));
const repo=path.join(tmp,'repo'),priv=path.join(tmp,'private');
let n=0,failed=0;
const ok=(c,m)=>{n++;if(!c)failed++;console.log((c?'PASS ':'FAIL ')+m);};
const save=(f,d)=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,JSON.stringify(d));};
const read=(f,d)=>{try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch{return d;}};
try{
 for(const f of ['js/ranking.js','tools/refresh.mjs','tools/review.mjs','tools/approve.mjs']){
   const b=prove?spawnSync('git',['-C',root,'show','3371ece:'+f]).stdout:fs.readFileSync(path.join(root,f));
   fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true});
   fs.writeFileSync(path.join(repo,f),b);
 }
 save(path.join(repo,'data/videos.json'),{channels:[],videos:[],blockedIds:[]});
 const cases=[];
 const bad=(text,handle='KediVeKokteyl',extra={})=>cases.push({text,handle,keep:false,...extra});
 const good=(text,handle='KediVeKokteyl',extra={})=>cases.push({text,handle,keep:true,...extra});
 bad('AI funny video of a truck in the snow');
 bad('Selfie at the gym');
 bad('AI gym selfie','someauthor',{category:'chats'});
 for(const w of ['göt','götlü','GÖTÜM','sik','sikimde','SİKTİR','sikseler','sikilmek','bunak','BUNAKLAR'])bad('Kedi '+w);
 for(const w of ['bira','şarap','rakı','kokteyl','beer','wine','sake','酒','お酒','ビール','ワイン','bière','vin','#beercat','#winecat'])bad('Kedi 猫 '+w);
 for(const w of ['Dodgers','baseball','野球','sumo','相撲','marathon','boxing','ドジャース'])bad(w+' today 犬','u_kiyonma');
 bad('Funny cat','KediVeKokteyl',{tag:'bunak'});
 good('Funny AI cat cooking','someauthor');
 good('AI funny dog playing','someauthor');
 good('Komik kedi dans ediyor');
 good('猫とドジャース','u_kiyonma');
 good('😹 baseball','u_kiyonma');
 good('クソジジイ手作りの弁当と猫','u_kiyonma');
 good('クソジジイ 😸','u_kiyonma');
 good('The cat got sick and went home');
 good('Kedi sık sık uyuyor');
 good('I got a cat','viramimoza');
 good('~~ 🤣');
 good('AI trip to the moon','someauthor',{category:'espace'});
 good('AI dog beside a pond','someauthor');

 const posts=cases.map((c,i)=>({id:String(980000+i),author_id:c.handle,text:c.text,lang:'en',created_at:new Date().toISOString(),
   attachments:{media_keys:[String(i)]},...(c.tag?{entities:{hashtags:[{tag:c.tag}]}}:{}),...(c.category?{category:c.category}:{})}));
 const dump=(list)=>({data:list,includes:{
   users:[...new Set(list.map(p=>p.author_id))].map(h=>({id:h,username:h,name:h})),
   media:list.map(p=>({media_key:p.attachments.media_keys[0],type:'video',duration_ms:8000,width:720,height:720}))
 }});
 const priority=new Set(['KediVeKokteyl','u_kiyonma','viramimoza']);
 const main=path.join(tmp,'main.json'),authors=path.join(tmp,'authors.json');
 save(main,dump(posts.filter(p=>!priority.has(p.author_id))));
 save(authors,dump(posts.filter(p=>priority.has(p.author_id))));
 const env={...process.env,TV_IA_PENDING_DIR:priv};
 const run=(tool,...args)=>spawnSync(process.execPath,[path.join(repo,'tools',tool),...args],{encoding:'utf8',env});
 const r=run('refresh.mjs',main,'--author-dump',authors,'--no-review-pack');
 ok(r.status===0,'refresh runs '+r.stderr);
 const ids=()=>new Set([
   ...read(path.join(repo,'data/videos.json'),{videos:[]}).videos.map(v=>String(v.id)),
   ...read(path.join(priv,'data/pending.json'),{posts:[]}).posts.map(v=>String(v.id))
 ]);
 let have=ids();
 cases.forEach((c,i)=>ok(have.has(String(980000+i))===c.keep,(c.keep?'keep: ':'reject: ')+c.handle+' · '+c.text+(c.tag?' #'+c.tag:'')));

 const rejectId=String(980000+cases.findIndex(c=>c.keep&&c.handle==='KediVeKokteyl'));
 const approvals=path.join(tmp,'approve.json');
 save(approvals,{[rejectId]:{decision:'reject',reason:'test'}});
 const a=run('approve.mjs',approvals);
 ok(a.status===0,'QA rejection applied');
 ok((read(path.join(repo,'data/videos.json'),{}).blockedIds||[]).includes(rejectId),'QA rejection added to permanent blocklist');
 run('refresh.mjs',main,'--author-dump',authors,'--no-review-pack');
 have=ids();
 ok(!have.has(rejectId),'rejected video is not imported again');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
console.log((n-failed)+'/'+n+' passed, '+failed+' failed');
process.exitCode=failed?1:0;
