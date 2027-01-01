import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const prove=process.argv.includes('--prove-fail');
let n=0,fail=0;
const ok=(c,m)=>{n++;if(!c)fail++;console.log((c?'PASS ':'FAIL ')+m);};
function source(f){
 if(!prove) return fs.readFileSync(path.join(root,f),'utf8');
 const r=spawnSync('git',['-C',root,'show','587c833:'+f],{encoding:'utf8'});
 if(r.status!==0) throw new Error(r.stderr);
 return r.stdout;
}
const data=JSON.parse(source('data/videos.json'));
ok(!JSON.stringify(data).includes('2138993778765836418') && !/dinosaur|t-rex|jurassic|jurassique/i.test(JSON.stringify(data)),
 'aucune vidéo de dinosaure dans les données publiées');

const words=[
 'dinosaur','Dinosaurs','DINOSAURE','dinosaures','dino','dinos','T-Rex','trex',
 'tyrannosaur','tyrannosaure','Tyrannosaurus','raptor','raptors','velociraptor',
 'Jurassic','jurassique','triceratops','brachiosaur','brachiosaure','stegosaur','stegosaure',
 'pterodactyl','ptérodactyle','ptéranodon','spinosaur','spinosaure','diplodocus',
 'allosaur','allosaure','ankylosaur','ankylosaure','prehistoric reptile'
];
const cases=[];
for(const w of words) cases.push({label:'légende '+w,text:'Made with AI. '+w,reject:true});
cases.push(
 {label:'auteur nom',text:'Made with AI. Funny animals',name:'Dino Studio',reject:true},
 {label:'auteur handle',text:'Made with AI. Funny animals',handle:'jurassic_world',reject:true},
 {label:'alt vidéo',text:'Made with AI. Funny animals',alt:'A dinosaur in a forest',reject:true},
 {label:'hashtag',text:'Made with AI. Funny animals #DINOSAURS',reject:true},
 {label:'hashtag entité',text:'Made with AI. Funny animals',tag:'TRex',reject:true},
 {label:'hashtag composé',text:'Made with AI. Funny animals #FunnyDinosaur',reject:true},
 {label:'texte original',text:'Made with AI. Short caption',original:'A triceratops walks',note:'Made with AI. Short caption',reject:true},
 {label:'chat normal',text:'Made with AI. Funny cat',reject:false},
 {label:'limite des mots',text:'Made with AI. Funny cat. Giuseppe Sardino, dinosaurless, raptorlike',reject:false},
 {label:'dragon non listé',text:'Made with AI. A little cartoon dragon with a cat',reject:false}
);

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tv-ia-dino-'));
try{
 fs.mkdirSync(path.join(tmp,'tools')); fs.mkdirSync(path.join(tmp,'data'));
 fs.mkdirSync(path.join(tmp,'js'),{recursive:true}); fs.copyFileSync(path.join(root,'js','ranking.js'),path.join(tmp,'js','ranking.js'));
 fs.writeFileSync(path.join(tmp,'tools/refresh.mjs'),source('tools/refresh.mjs'));
 fs.copyFileSync(path.join(root,'tools','review.mjs'),path.join(tmp,'tools','review.mjs'));
 const fixture=structuredClone(data);
 const existing={...structuredClone(data.videos[0]),id:'810001',text:'Made with AI. Dinosaur dance',category:'animaux'};
 fixture.videos.push(existing);
 fixture.daily={date:data.daily.date,id:existing.id};
 fixture.recent.ids.push(existing.id);
 fixture.channels[0].ids=[existing.id,data.videos[0].id];
 fs.writeFileSync(path.join(tmp,'data/videos.json'),JSON.stringify(fixture));

 const users=[],posts=[],media=[];
 cases.forEach((c,i)=>{
   const id=String(820000+i);
   users.push({id:'u'+i,username:c.handle||('author'+i),name:c.name||('Author '+i)});
   const p={
     id,author_id:'u'+i,lang:'en',text:c.original||c.text,
     created_at:new Date().toISOString(),
     attachments:{media_keys:['m'+i]},public_metrics:{like_count:99999}
   };
   if(c.note)p.note_tweet={text:c.note};
   if(c.tag)p.entities={hashtags:[{tag:c.tag}]};
   posts.push(p);
   media.push({media_key:'m'+i,type:'video',duration_ms:10000,...(c.alt?{alt_text:c.alt}:{})});
 });
 // An already stored video can be rejected when incoming metadata reveals a dinosaur.
 const known=data.videos[1];
 posts.push({id:known.id,author_id:'u0',lang:'en',text:'Made with AI. Funny cat',created_at:new Date().toISOString(),attachments:{media_keys:['known']}});
 media.push({media_key:'known',type:'video',alt_text:'A T-Rex behind the cat'});
 users[0].name=cases[0].name||'Author 0';

 const dump=path.join(tmp,'dump.json');
 fs.writeFileSync(dump,JSON.stringify({data:posts,includes:{users,media}}));
 const run=spawnSync(process.execPath,[path.join(tmp,'tools/refresh.mjs'),dump,'--since','8h'],{encoding:'utf8'});
 ok(run.status===0,'refresh exit 0 '+(run.stderr||'').slice(0,400));
 const out=JSON.parse(fs.readFileSync(path.join(tmp,'data/videos.json'),'utf8'));
 const privateFile=path.join(tmp+'-pending','data','pending.json');
 const queued=fs.existsSync(privateFile)?JSON.parse(fs.readFileSync(privateFile,'utf8')).posts:[];
 const kept=new Set([...out.videos.map(v=>v.id),...queued.map(v=>v.id)]);
 cases.forEach((c,i)=>ok(kept.has(String(820000+i))===!c.reject,(c.reject?'rejeté : ':'gardé : ')+c.label));
 ok(!JSON.stringify({videos:out.videos.map(v=>v.id),daily:out.daily,recent:out.recent,channels:out.channels}).includes(existing.id),
   'vidéo existante retirée de la liste, daily, recent et chaînes');
 ok(!kept.has(known.id),'vidéo existante retirée si les nouveaux métadonnées montrent un dinosaure');
}finally{
 fs.rmSync(tmp,{recursive:true,force:true});
 fs.rmSync(tmp+'-pending',{recursive:true,force:true});
}
console.log((n-fail)+'/'+n+' passed, '+fail+' failed');
process.exit(fail?1:0);
