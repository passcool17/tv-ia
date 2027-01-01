import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const prove=process.argv.includes('--prove-fail');
const PIN='2137938660053991446';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tv-ia-picks-'));
const repo=path.join(tmp,'repo'),priv=path.join(tmp,'private'),pack=path.join(tmp,'pack'),cache=path.join(tmp,'cache');
const env={...process.env,TV_IA_PENDING_DIR:priv,TV_IA_REVIEW_CACHE:cache};
delete env.TV_IA_REVIEW_DIR;
let n=0,failed=0;
const ok=(c,m)=>{n++;if(!c)failed++;console.log((c?'PASS ':'FAIL ')+m);};
const save=(p,v)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,JSON.stringify(v,null,2));};
const json=(p,fallback=null)=>fs.existsSync(p)?JSON.parse(fs.readFileSync(p,'utf8')):fallback;
const data=()=>json(path.join(repo,'data/videos.json'));
const queue=()=>json(path.join(priv,'data/pending.json'),{posts:[]}).posts;
const run=(tool,args=[],extra={})=>fs.existsSync(path.join(repo,'tools',tool))
 ?spawnSync(process.execPath,[path.join(repo,'tools',tool),...args],{encoding:'utf8',env:{...env,...extra}})
 :{status:1,stdout:'',stderr:tool+' absent'};
function copy(f){
 let b=null;
 if(prove){
  const r=spawnSync('git',['-C',root,'show','d3f780d:'+f],{maxBuffer:20*1024*1024});
  if(r.status===0)b=r.stdout;
 }else if(fs.existsSync(path.join(root,f)))b=fs.readFileSync(path.join(root,f));
 if(b){fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true});fs.writeFileSync(path.join(repo,f),b);}
}
const now=new Date().toISOString();
const post=(id,handle,text,lang='en')=>({id:String(id),author_id:handle,text,lang,created_at:now,public_metrics:{like_count:id==='950010'?10000:1},attachments:{media_keys:['m'+id]}});
const dump=posts=>({data:posts,includes:{
 users:[...new Set(posts.map(p=>p.author_id))].map(h=>({id:h,username:h,name:h})),
 media:posts.map(p=>({media_key:'m'+p.id,type:'video',duration_ms:20000,width:720,height:1280,
 preview_image_url:'https://pbs.twimg.com/ext_tw_video_thumb/'+p.id+'/img/test.jpg',
 variants:[{content_type:'video/mp4',bit_rate:256000,url:'https://video.twimg.com/test/'+p.id+'.mp4'}]}))
}});
const video=(id,handle,extra={})=>({id,url:'https://x.com/'+handle+'/status/'+id,author_handle:handle,author_name:handle,
 text:'Funny cat',category:'chats',likes:0,views:0,duration_s:20,created_at:now,addedAt:now,kid_safe:true,funny:9,
 funnySource:'manual',logged_out_play:{ok:true},pinned:id===PIN,...extra});

try{
 for(const f of ['js/ranking.js','tools/refresh.mjs','tools/review.mjs','tools/approve.mjs','tools/pick.mjs','tools/review-pack.mjs','tools/review-pack.py','tools/search-queries.json','data/reference-picks.json'])copy(f);
 const refs=json(path.join(repo,'data/reference-picks.json'));
 ok(refs?.picks?.length===14&&new Set(refs.picks.map(p=>p.id)).size===14&&refs.picks.every(p=>p.id&&p.handle&&p.url.includes('/status/'+p.id)&&p.description),
  'profil : 14 choix distincts avec identifiant, auteur, lien et description');
 ok(!!refs?.style_profile&&['en','fr','tr','ja'].every(l=>refs.search_keywords?.[l]?.length),'profil de style et recherches multilingues');

 save(path.join(repo,'data/videos.json'),{
  channels:[{id:'chats',order:1}],daily:null,blockedIds:['950099'],
  videos:[video(PIN,'viramimoza'),video('900001','viramimoza'),video('900002','KediVeKokteyl'),video('900003','u_kiyonma'),
   video('900004','ordinary',{text:'A cat sleeps',category:'chats',duration_s:300})]
 });
 const similar=post(950001,'newcook','AI funny cat cooking noodles');
 similar.public_metrics.like_count=0;
 const japanese=post(950002,'japanesecat','生成AI 猫 料理 面白い','ja');
 const ordinary=post(950010,'othercreator','AI funny dog chasing a ball');
 const unsafe=[
  post(950020,'badone','AI funny cat cooking with beer'),
  post(950021,'badtwo','AI funny cat cooking for dinosaurs'),
  post(950022,'badthree','AI funny cat cooking in lingerie'),
  post(950099,'blockedone','AI funny cat cooking noodles')
 ];
 const chosen=post(950030,'individual','');
 const chosen2=post(950031,'individual','A cat cleans the table');
 const sameAuthor=post(950032,'individual','AI rocket launch into space');
 const f=path.join(tmp,'input.json'),empty=path.join(tmp,'empty.json'),pf=path.join(tmp,'picked.json');
 save(f,dump([ordinary,similar,japanese,...unsafe]));
 save(empty,{data:[]});
 save(pf,{...dump([chosen,chosen2,sameAuthor]),picks:{'950030':{channel:'chats'},'950031':{channel:'chats'}}});

 let r=run('refresh.mjs',[f,'--since','4h']);
 ok(r.status===0,'rafraîchissement : '+r.stderr.slice(0,300));
 ok(['950001','950002'].every(id=>queue().some(p=>p.id===id&&p.video.similarToPicks)&&!data().videos.some(v=>v.id===id)),
  'vidéos similaires en anglais et japonais : file privée avant validation');
 ok(unsafe.every(p=>!queue().some(x=>x.id===p.id)&&!data().videos.some(v=>v.id===p.id)),
  'vidéos similaires : alcool, dinosaures, contenu suggestif et blocage permanent respectés');

 // Exercise the one-line command offline with local media and a playback stub.
 fs.mkdirSync(cache,{recursive:true});
 const gen=spawnSync('ffmpeg',['-loglevel','error','-y','-f','lavfi','-i','testsrc2=size=180x320:rate=2','-t','20','-pix_fmt','yuv420p',path.join(cache,'950030.mp4')],{encoding:'utf8'});
 if(gen.status!==0)throw new Error(gen.stderr);
 fs.copyFileSync(path.join(cache,'950030.mp4'),path.join(cache,'950031.mp4'));
 spawnSync('ffmpeg',['-loglevel','error','-y','-i',path.join(cache,'950030.mp4'),'-frames:v','1',path.join(cache,'950030-thumb.jpg')]);
 fs.copyFileSync(path.join(cache,'950030-thumb.jpg'),path.join(cache,'950031-thumb.jpg'));
 fs.writeFileSync(path.join(repo,'tools/check-embeds.mjs'),
  "import fs from 'fs';const d=JSON.parse(fs.readFileSync(process.argv[2]));fs.writeFileSync(process.argv[3],JSON.stringify({results:d.videos.map(v=>({id:v.id,played:v.id!=='950031',gate:v.id==='950031'?['login']:[]}))}));");
 const publicBefore=fs.readFileSync(path.join(repo,'data/videos.json'),'utf8');
 const u='https://x.com/individual/status/950030';
 r=run('pick.mjs',[u,u+'?s=20','https://twitter.com/individual/status/950030/video/1','https://x.com/individual/status/950031','--channel','chats','--dump',pf,'--out',pack]);
 ok(r.status===0,'commande pick : '+r.stderr.slice(0,400));
 ok(queue().filter(p=>p.id==='950030').length===1&&queue().filter(p=>p.pascalPick).length===2&&!queue().some(p=>p.id==='950032'),
  'choix individuel : doublons retirés, autres posts du même auteur non importés');
 ok(fs.readFileSync(path.join(repo,'data/videos.json'),'utf8')===publicBefore,'choix individuels : données publiques inchangées avant approbation');
 let idx=json(path.join(pack,'index.json'),{posts:[],contact_sheets:[]});
 ok(idx.posts.length===2&&idx.posts[0].pascalPick&&idx.posts.every(p=>p.images.filter(i=>i.kind==='frame').length>=4&&p.images.filter(i=>i.kind==='frame').length<=6),
  'dossier visuel : choix de Pascal en premier et 4 à 6 images par vidéo');

 const repeated=dump([post(950030,'individual','AI rocket launch'),post(950001,'newcook','AI space documentary')]);
 const rf=path.join(tmp,'repeat.json');save(rf,repeated);
 run('refresh.mjs',[rf,'--since','4h']);
 ok(!data().videos.some(v=>['950030','950001'].includes(v.id))&&queue().some(p=>p.id==='950030')&&queue().some(p=>p.id==='950001'),
  'une recherche générale ne publie pas une vidéo déjà en attente');

 const ap=path.join(tmp,'a.json'),pb=path.join(tmp,'pb.json');
 save(ap,{'950030':'approve','950031':'approve','950001':'approve','950002':{decision:'reject',reason:'unsafe visual'}});
 save(pb,{results:[{id:'950030',played:true},{id:'950031',played:false,gate:['login']},{id:'950001',played:true}]});
 run('approve.mjs',[ap,'--playback',pb]);
 ok(data().videos.some(v=>v.id==='950030'&&v.topPick&&!v.pascalPick&&v.category==='chats'),'choix approuvé et lisible ajouté dans la chaîne suggérée');
 ok(!data().videos.some(v=>v.id==='950031')&&queue().some(p=>p.id==='950031'),'choix illisible sans connexion : reste en attente');

 run('refresh.mjs',[f,'--since','4h']);
 let ids=data().videos.map(v=>v.id);
 const at=id=>ids.indexOf(id);
 ok(at(PIN)===0&&at('950030')===1&&at('900001')===2&&at('900002')===3&&at('900003')===4,
  'ordre : épinglée > choix de Pascal > viramimoza > KediVeKokteyl > u_kiyonma '+JSON.stringify(ids));
 ok(at('950001')===5&&at('950001')<at('900004')&&at('950001')<at('950010'),
  'vidéo similaire approuvée placée avant les vidéos ordinaires');
 ok(!ids.includes('950002')&&!queue().some(p=>p.id==='950002'),'vidéo similaire refusée : jamais remise en file');

 if(refs){
  const ranking=await import(pathToFileURL(path.join(repo,'js/ranking.js')).href);
  ranking.setReferenceProfile(refs);
  ok(ranking.similarityScore({text:'AI funny cat cooking',duration_s:20,mediaRatio:.5625})>
     ranking.similarityScore({text:'A dog runs',duration_s:20,mediaRatio:.5625}),'score fondé sur le sujet et les activités humaines');
  const changed=structuredClone(refs);changed.threshold=11;
  save(path.join(repo,'data/reference-picks.json'),changed);
  run('refresh.mjs',[empty,'--since','4h']);
  ok(data().videos.find(v=>v.id==='950001')?.similarToPicks===false,'chaque rafraîchissement recalcule la ressemblance selon le profil');
  save(path.join(repo,'data/reference-picks.json'),refs);
 }

 // Automatic import pack adds only new posts and preserves existing decisions.
 const autoId='950040';
 fs.copyFileSync(path.join(cache,'950030.mp4'),path.join(cache,autoId+'.mp4'));
 fs.copyFileSync(path.join(cache,'950030-thumb.jpg'),path.join(cache,autoId+'-thumb.jpg'));
 const approvals=json(path.join(pack,'approvals.json'),{});
 approvals['950031']={decision:'approve',reason:'QA test'};
 save(path.join(pack,'approvals.json'),approvals);
 const idsFile=path.join(tmp,'ids.json');save(idsFile,[autoId]);
 save(f,dump([post(autoId,'viramimoza','Funny cat')]));
 r=run('refresh.mjs',[f,'--review-pack'],{TV_IA_REVIEW_DIR:pack});
 idx=json(path.join(pack,'index.json'),{posts:[],contact_sheets:[]});
 ok(r.status===0&&idx.posts.some(p=>p.id===autoId&&p.images.filter(i=>i.kind==='frame').length===5)
   &&idx.posts.length===2&&idx.posts[0].pascalPick
   &&json(path.join(pack,'approvals.json'),{})['950031']?.reason==='QA test',
 'import automatique : nouvelles images ajoutées, choix de Pascal et décisions conservés');
 // Rebuilding a normal pack must also produce labelled contact sheets.
 const normal=path.join(tmp,'normal-pack');
 fs.cpSync(pack+'/images',normal+'/images',{recursive:true});
 r=run('review-pack.mjs',['--picks','--out',normal]);
 idx=json(path.join(normal,'index.json'),{posts:[],contact_sheets:[]});
 ok(r.status===0&&idx.contact_sheets.length===1&&idx.posts.length===1
   &&idx.posts.every(p=>p.contact_sheet&&fs.existsSync(path.join(normal,p.contact_sheet))),
   'dossier visuel normal : planche de contact créée');
}catch(e){ok(false,'exécution : '+e.message);}
finally{fs.rmSync(tmp,{recursive:true,force:true});}
if(prove){console.log('prove-fail : '+failed+' échec(s) sur '+n+' avec la version 1.2.1');process.exit(failed?0:1);}
console.log((n-failed)+'/'+n+' passed, '+failed+' failed');
process.exit(failed?1:0);
