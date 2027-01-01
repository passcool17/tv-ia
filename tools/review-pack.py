#!/usr/bin/env python3
import concurrent.futures, html, json, os, shutil, subprocess, sys, tempfile, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from PIL import Image, ImageDraw, ImageFont, ImageOps

cfg=json.load(open(sys.argv[1],encoding='utf-8'))
out=Path(cfg['out'])
images=out/'images'
images.mkdir(parents=True,exist_ok=True)

def allowed(url,hosts):
 try:
  u=urlparse(url)
  return u.scheme=='https' and u.hostname in hosts
 except Exception:
  return False

def download(url,dest,hosts):
 if not allowed(url,hosts): raise ValueError('URL média non autorisée')
 req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0'})
 with urllib.request.urlopen(req,timeout=35) as r:
  if not allowed(r.geturl(),hosts): raise ValueError('Redirection non autorisée')
  data=r.read(40*1024*1024+1)
 if len(data)>40*1024*1024: raise ValueError('Média trop volumineux')
 Path(dest).write_bytes(data)

def valid(path):
 try:
  with Image.open(path) as im: im.verify()
  return True
 except Exception: return False

def cached(name):
 for c in cfg.get('caches',[]):
  p=Path(c)/name
  if p.is_file(): return p
 return None

def build(post):
 pid=str(post['id'])
 if not pid.isdigit(): raise ValueError('Invalid id')
 result={'id':pid,'author':post['author'],
 'review_group':post.get('review_group'),'pascalPick':bool(post.get('pascalPick')),
 'suggested_channel':post.get('suggested_channel'),'suggested_channel_name':post.get('suggested_channel_name'),
 'suggested_rank':post.get('suggested_rank'),'logged_out_check':post.get('logged_out_check'),
 'review_note':post.get('review_note'),'url':post['url'],'caption':post.get('caption',''),'preview_image_url':post.get('preview_image_url'),'images':[],'errors':[]}
 thumbs=[]
 for u in [post.get('preview_image_url'),*(post.get('media_thumbnails') or [])]:
  if u and u not in thumbs: thumbs.append(u)
 for n,u in enumerate(thumbs):
  dest=images/f'{pid}-thumb-{n}.jpg'
  try:
   if not valid(dest):
    c=cached(f'{pid}-thumb.jpg') if n==0 else None
    with tempfile.TemporaryDirectory() as t:
     tmp=Path(t)/'image'
     if c: shutil.copyfile(c,tmp)
     else: download(u,tmp,{'pbs.twimg.com'})
     with Image.open(tmp) as im: im.convert('RGB').save(dest,'JPEG',quality=88)
   result['images'].append({'kind':'preview','path':str(dest.relative_to(out))})
  except Exception as e:
   result['errors'].append(f'preview {n+1}: {e}')
 if cfg.get('frames',True):
  for mn,m in enumerate(x for x in post.get('media',[]) if x.get('type')=='video'):
   dests=[images/f'{pid}-m{mn}-frame-{n}.jpg' for n in range(5)]
   if all(valid(d) for d in dests):
    result['images'].extend({'kind':'frame','path':str(d.relative_to(out))} for d in dests)
    continue
   try:
    with tempfile.TemporaryDirectory() as t:
     video=cached(f'{pid}.mp4') if mn==0 else None
     if not video:
      variants=[v for v in m.get('variants',[]) if v.get('content_type')=='video/mp4' and allowed(v.get('url',''),{'video.twimg.com'})]
      variants.sort(key=lambda v:v.get('bit_rate',0))
      if not variants: raise ValueError('Aucune variante MP4')
      pick=next((v for v in variants if v.get('bit_rate',0)>=200000),variants[-1])
      video=Path(t)/'video.mp4'
      download(pick['url'],video,{'video.twimg.com'})
     duration=(m.get('duration_ms') or 10000)/1000
     for n,frac in enumerate([.15,.5,.85,.07,.95]):
      dest=dests[n]
      if not valid(dest):
       c=cached(f'{pid}-{n+1}.jpg') if mn==0 and n<3 else None
       if c and valid(c): shutil.copyfile(c,dest)
       else:
        subprocess.run(['ffmpeg','-loglevel','error','-y','-ss',str(round(duration*frac,2)),'-i',str(video),'-frames:v','1','-vf','scale=480:480:force_original_aspect_ratio=decrease',str(dest)],capture_output=True,timeout=40,check=True)
      if not valid(dest): raise ValueError('Image extraite illisible')
      result['images'].append({'kind':'frame','path':str(dest.relative_to(out))})
   except Exception as e:
    result['errors'].append(f'frames {mn+1}: {e}')
 return result

with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
 records=list(pool.map(build,cfg['posts']))

def font(size,bold=False):
 choices=['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' if bold else '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf']
 for f in choices:
  if os.path.exists(f): return ImageFont.truetype(f,size)
 return ImageFont.load_default()

label=font(19,True)
small=font(15,False)
CELL_W,CELL_H=480,540
sheets=[]
retained=[]
if cfg.get('incremental') and (out/'index.json').exists():
 previous_index=json.load(open(out/'index.json',encoding='utf-8'))
 current_ids={r['id'] for r in records}
 active=set(cfg.get('activeIds',[]))
 retained=[r for r in previous_index.get('posts',[]) if r['id'] not in current_ids and r['id'] in active]
elif cfg.get('mergePicks') and (out/'index.json').exists():
 previous_index=json.load(open(out/'index.json',encoding='utf-8'))
 current_ids={r['id'] for r in records}
 active=set(cfg.get('activeIds',[]))
 retained=[r for r in previous_index.get('posts',[]) if r['id'] not in current_ids and r['id'] in active and not r.get('pascalPick')]

# Separate sheets by author so QA can review one account at a time.
groups={}
for r in records:
 group='00-choix-de-pascal' if r.get('pascalPick') else r['author'].lower()
 groups.setdefault(group,[]).append(r)

for author,items in groups.items():
 safe='00-choix-de-pascal' if author=='00-choix-de-pascal' else ''.join(c if c.isalnum() or c in '_-' else '_' for c in author)
 for start in range(0,len(items),12):
  chunk=items[start:start+12]
  rows=(len(chunk)+3)//4
  sheet=Image.new('RGB',(CELL_W*4,CELL_H*rows),(22,23,27))
  draw=ImageDraw.Draw(sheet)
  name=f'contact-{safe}-{start//12+1:02d}.png'
  if cfg.get('incremental'):
   number=1
   while True:
    name=f'contact-nouveautes-{safe}-{number:02d}.png'
    if not (out/name).exists(): break
    number+=1
  for k,r in enumerate(chunk):
   x=(k%4)*CELL_W;y=(k//4)*CELL_H
   draw.rectangle((x,y,x+CELL_W-2,y+CELL_H-2),outline=(75,77,85),width=2)
   draw.text((x+8,y+6),f"{start+k+1}. {r['id']}",font=label,fill='white')
   subtitle='@'+r['author']
   if r.get('pascalPick'):
    channel_labels={'chats':'Chats drôles','animaux':'Animaux','bebes':'Bébés animaux','cinema':'Cinéma','espace':'Espace','absurde':'Absurde','musique':'Musique & danse'}
    subtitle='Choix de Pascal | @'+r['author']+' | '+channel_labels.get(r.get('suggested_channel'),'')
    subtitle=('@'+r['author']+' | '+channel_labels.get(r.get('suggested_channel'),'')+' | Choix de Pascal')[:55]
   draw.text((x+8,y+31),subtitle,font=small,fill=(255,220,120) if r.get('pascalPick') else (190,195,205))
   ims=r['images']
   if ims:
    # First preview plus five video frames arranged in chronological order.
    previews=[i for i in ims if i['kind']=='preview']
    frames=[i for i in ims if i['kind']=='frame']
    ordered=[]
    for n in [3,0,1,2,4]:
     if len(frames)==5: ordered.append(frames[n])
    if len(frames)!=5: ordered=frames
    chosen=previews[:1]+ordered[:5]
    for extra in previews[1:]+ordered[5:]:
     if len(chosen)<6: chosen.append(extra)
    columns=3 if len(chosen)>4 else 2
    width=474//columns
    for n,item in enumerate(chosen):
     with Image.open(out/item['path']) as im:
      box=ImageOps.contain(im.convert('RGB'),(width-2,238))
      bx=x+3+(n%columns)*width;by=y+56+(n//columns)*240
      sheet.paste(box,(bx+(width-box.width)//2,by+(238-box.height)//2))
   else:
    draw.text((x+12,y+80),'Aucune image disponible',font=label,fill=(255,150,150))
   r['contact_sheet']=name
  sheet.save(out/name)
  sheets.append(name)

if cfg.get('incremental'):
 picks=[r for r in retained+records if r.get('pascalPick')]
 records=picks+[r for r in records if not r.get('pascalPick')]+[r for r in retained if not r.get('pascalPick')]
 for r in records:
  name=r.get('contact_sheet')
  if name and name not in sheets: sheets.append(name)
 # Match the order of the review: Pascal's picks first, then new imports, then earlier entries.
 ordered=[]
 for group in [
   [r for r in records if r.get('pascalPick')],
   [r for r in records if not r.get('pascalPick')]]:
  for r in group:
   name=r.get('contact_sheet')
   if name and name not in ordered: ordered.append(name)
 sheets=ordered
else:
 records.extend(retained)
 for r in retained:
  name=r.get('contact_sheet')
  if name and name not in sheets: sheets.append(name)

def save_json(path,obj):
 tmp=path.with_name(path.name+'.tmp')
 tmp.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
 tmp.replace(path)

save_json(out/'index.json',{'posts':records,'contact_sheets':sheets})
approval_path=out/'approvals.json'
previous=json.load(open(approval_path,encoding='utf-8')) if approval_path.exists() else {}
if not isinstance(previous,dict): raise SystemExit('approvals.json existant : format inattendu, fichier conservé')
approvals={}
for r in records:
 approvals[r['id']]=previous.get(r['id'],{'decision':None,'reason':''})
# Preserve already reviewed decisions from this same pack if the pack selection changes.
for k,v in previous.items():
 if k not in approvals:
  decision=v if isinstance(v,str) else (v or {}).get('decision')
  if decision in ('approve','reject'): approvals[k]=v
save_json(approval_path,approvals)

(out/'README.txt').write_text(
 "Dossier de révision visuelle — TV IA\n\n"
 "Chaque planche présente jusqu'à 12 vidéos (4 colonnes × 3 lignes), avec leur identifiant.\n"
 "Les images montrent l'aperçu X et, lorsque c'est possible, cinq images extraites de la vidéo.\n"
 "Ouvrir la vidéo originale en cas de doute : quelques images ne montrent pas tout le contenu ni le son.\n"
 "Refuser : contenu inadapté à 13 ans, dinosaures, contenu suggestif, alcool ou boisson alcoolisée.\n"
 "Pour @KediVeKokteyl, approuver seulement les vidéos de chats clairement sans alcool.\n\n"
 "Dans approvals.json, remplacer null par \"approve\" ou \"reject\" et indiquer la raison.\n"
 "Laisser null maintient la vidéo en attente.\n"
 "Exemple : {\"123\": {\"decision\": \"approve\", \"reason\": \"Chat drôle, sans alcool\"}}\n\n"
 "Appliquer : node tools/approve.mjs "+str(approval_path)+"\n",
 encoding='utf-8')

parts=['<!doctype html><html lang="fr"><meta charset="utf-8"><title>TV IA — révision visuelle</title>',
'<style>body{font-family:system-ui;background:#17181c;color:#eee;margin:24px}article{display:inline-block;vertical-align:top;width:480px;margin:8px;padding:12px;background:#262830;border-radius:8px}img{width:230px;height:230px;object-fit:contain;background:#111}a{color:#9dccff}p{overflow-wrap:anywhere}</style>',
'<h1>TV IA — révision visuelle</h1><p>Décisions à inscrire dans approvals.json. Regarder la vidéo originale en cas de doute.</p>']
last_group=None
for r in records:
 group='Choix de Pascal' if r.get('pascalPick') else '@'+r['author']
 if group!=last_group:
  parts.append('<h2 style="clear:both">'+html.escape(group)+'</h2>')
  last_group=group
 parts.append('<article><h2>'+html.escape(r['id'])+'</h2><p>@'+html.escape(r['author'])+' · <a href="'+html.escape(r['url'],quote=True)+'">Voir sur X</a></p>')
 if r.get('pascalPick'):
  check=r.get('logged_out_check') or {}
  playback='Lecture sans connexion : '+('oui' if check.get('played') else 'non vérifiée ou échouée')
  parts.append('<p><strong>Choix de Pascal</strong><br>Chaîne suggérée : '+html.escape(str(r.get('suggested_channel_name') or ''))+'<br>Rang suggéré : '+html.escape(str(r.get('suggested_rank') or ''))+'<br>'+playback+'</p>')
  if r.get('review_note'): parts.append('<p>'+html.escape(str(r['review_note']))+'</p>')
 if cfg.get('frames',True) and sum(1 for im in r['images'] if im['kind']=='frame')<4:
  parts.append('<p><strong>Peu d’images extraites : vérifier la vidéo originale.</strong></p>')
 parts.append('<p>À chercher dans chaque image : alcool, lingerie, contenu suggestif, dinosaures. En cas de doute, ouvrir la vidéo.</p>')
 for im in r['images']: parts.append('<img loading="lazy" src="'+html.escape(im['path'],quote=True)+'" alt="">')
 parts.append('<p>'+html.escape(r['caption'])+'</p></article>')
parts.append('</html>')
(out/'index.html').write_text('\n'.join(parts),encoding='utf-8')

errors=[r for r in records if r['errors']]
print(json.dumps({'out':str(out),'posts':len(records),'sheets':len(sheets),'with_errors':len(errors),'without_images':sum(not r['images'] for r in records),'approvals':str(approval_path)},ensure_ascii=False,indent=2))
