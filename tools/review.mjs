// Private review queue. This directory must always be outside the published repository.
import fs from 'fs';
import path from 'path';

export const AUTHORS = [
  { key: 'viramimoza', handle: 'viramimoza' },
  { key: 'kedivekokteyl', handle: 'KediVeKokteyl' },
  { key: 'u_kiyonma', handle: 'u_kiyonma' }
];
export const PINNED_ID = '2137938660053991446';

export function authorOf(handle) {
  const h = String(handle || '').replace(/^@/, '').toLowerCase();
  return AUTHORS.find((a) => a.key === h) || null;
}

export function readJson(file, fallback) {
  if (!fs.existsSync(file)) {
    if (fallback !== undefined) return structuredClone(fallback);
    throw new Error('Missing file: ' + file);
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid;
  const serialized = JSON.stringify(value, null, 2) + '\n';
  fs.writeFileSync(tmp, serialized.toWellFormed());
  fs.renameSync(tmp, file);
}

function canonical(p) {
  let current = path.resolve(p);
  const rest = [];
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    rest.unshift(path.basename(current));
    current = parent;
  }
  return path.join(fs.realpathSync(current), ...rest);
}

export function isInside(parent, child) {
  const rel = path.relative(canonical(parent), canonical(child));
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}

export function reviewDir(root) {
  root = canonical(root);
  let dir;
  if (process.env.TV_IA_PENDING_DIR) dir = path.resolve(process.env.TV_IA_PENDING_DIR);
  else if (path.dirname(root) === '/workspace/apps' && /^tv-ia(?:-\d+)?$/.test(path.basename(root))) {
    dir = '/workspace/apps/tv-ia-pending';
  } else dir = path.join(path.dirname(root), path.basename(root) + '-pending');
  if (isInside(root, dir)) throw new Error('The review queue must be outside the published repository: ' + dir);
  return dir;
}

export function loadReview(root) {
  const dir = reviewDir(root);
  const pendingPath = path.join(dir, 'data', 'pending.json');
  const rejectedPath = path.join(dir, 'data', 'rejected.json');
  const pending = readJson(pendingPath, { posts: [] });
  const rejected = readJson(rejectedPath, { posts: [] });
  if (!Array.isArray(pending.posts) || !Array.isArray(rejected.posts)) throw new Error('Invalid review queue');
  return { dir, pendingPath, rejectedPath, pending, rejected };
}

export function saveReview(review, { pending = true, rejected = true } = {}) {
  // Persist rejections first so an interrupted run cannot requeue a rejected post.
  if (rejected && (review.rejected.posts.length || fs.existsSync(review.rejectedPath))) writeJson(review.rejectedPath, review.rejected);
  if (pending && (review.pending.posts.length || fs.existsSync(review.pendingPath))) writeJson(review.pendingPath, review.pending);
}

export function lockReview(root) {
  const dir = reviewDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, '.lock');
  try {
    fs.writeFileSync(file, String(process.pid), { flag: 'wx' });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    const pid = Number(fs.readFileSync(file, 'utf8'));
    let alive = false;
    if (Number.isInteger(pid) && pid > 0) {
      try { process.kill(pid, 0); alive = true; } catch (err) { alive = err.code === 'EPERM'; }
    }
    if (alive) throw new Error('Another refresh or approval is using the review queue (pid ' + pid + ')');
    fs.rmSync(file, { force: true });
    fs.writeFileSync(file, String(process.pid), { flag: 'wx' });
  }
  let released = false;
  const release = () => {
    if (!released) { released = true; fs.rmSync(file, { force: true }); }
  };
  process.on('exit', release);
  return release;
}

export function normalize(value) {
  return String(value || '').normalize('NFKC')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/@?kedivekokteyl/gi, ' ')
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/ı/g, 'i')
    .normalize('NFD').replace(/\p{M}/gu, '')
    .normalize('NFC').toLowerCase();
}

const word = (pattern) => new RegExp('(?<![\\p{L}\\p{N}])(?:' + pattern + ')(?![\\p{L}\\p{N}])', 'iu');

export const BAD = /\b(nsfw|porn|sexy|nude|fuck|shit|gore|onlyfans|18\+)\b/i;
// Suggestive words and song titles in captions; boundaries keep words such as Essex allowed.
export const SUGGESTIVE = /(?<![\p{L}\p{N}])(?:sexy|sexier|sexiest|sex|sexes|sexual|sexualized|sexually|sexe|sexuel(?:le)?s?|nsfw|hot[\s_-]+girls?|twerk(?:s|ing)?|onlyfans|thirst(?:y)?|lingerie|erotic[a]?|érotiques?|striptease|stripper|suggestive|suggestif)(?![\p{L}\p{N}])/iu;
export const isSuggestive = (...values) => values.some((v) => SUGGESTIVE.test(String(v || '').normalize('NFKC')));
// Permanent rule: no dinosaur content in TV IA.
export const DINOSAUR = /(?<![\p{L}\p{N}])(?:dinosaurs?|dinosaures?|dinos?|t[\s‐‑–—_-]*rex(?:es)?|tyrannosaur(?:e|us|es|uses)?|raptors?|velociraptors?|vélociraptors?|jurassic|jurassiques?|triceratops|tricératops|brachiosaur(?:e|us)?s?|stegosaur(?:e|us)?s?|stégosaures?|pterodactyl(?:e|es|s)?|ptérodactyles?|pteranodons?|ptéranodons?|spinosaur(?:e|us)?s?|diplodocus|allosaur(?:e|us)?s?|ankylosaur(?:e|us)?s?|prehistoric[\s_-]+reptiles?|reptiles?[\s_-]+préhistoriques?)(?![\p{L}\p{N}])/iu;

function isBaseDinosaur(...values) {
  return values.some((value) => {
    const text = String(value || '').normalize('NFKC');
    if (DINOSAUR.test(text)) return true;
    const split = text
      .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
      .replace(/_/g, ' ');
    return DINOSAUR.test(split);
  });
}


const ALCOHOL = word([
  // Turkish
  'kokteyl\\p{L}*', 'raki(?:lar\\p{L}*|yi|ya|yla|nin|si|sina|dan|da|mi|me|m)?',
  'bira(?:lar\\p{L}*|yi|ya|yla|nin|si\\p{L}*|dan|da|ci\\p{L}*|m|mi)?',
  'sarap\\p{L}*', 'sarab\\p{L}*', 'alkol\\p{L}*', 'viski\\p{L}*', 'votka\\p{L}*', 'sampanya\\p{L}*', 'sarhos\\p{L}*',
  'icki\\p{L}*', 'icelim', 'icince', 'icip', 'ictim', 'ictik', 'ictin', 'ictiler', 'iciyor\\p{L}*', 'icmeye', 'icmis\\p{L}*',
  'tekila\\p{L}*', 'likor\\p{L}*', 'meyhane\\p{L}*', 'ayya[ks]\\p{L}*', 'amatem\\p{L}*',
  // English
  'cocktails?', 'beers?', 'wines?', 'winery', 'vodka', 'whisk(?:e)?ys?', 'whiskeys', 'alcohol(?:ic|ics)?',
  'drunk(?:en)?', 'drunkard', 'booze', 'boozy', 'liquor', 'liqueurs?', 'champagne', 'prosecco', 'martinis?', 'margaritas?',
  'mojitos?', 'sangria', 'sake', 'tequilas?', 'rum', 'gin', 'brandy', 'bourbon', 'cognac', 'hangover', 'hungover',
  'intoxicated', 'tipsy', 'drinking', 'cider', 'hard seltzer',
  // French
  'vins?', 'bieres?', 'alcools?', 'alcoolis\\p{L}*', 'alcoolique\\p{L}*', 'ivre\\p{L}*', 'ivresse', 'saoul\\p{L}*',
  'bourr(?:e|ee|es|ees)', 'apero\\p{L}*', 'rhum', 'cidre', 'boire', 'bois un', 'calvados', 'pastis', 'absinthe'
].join('|'));

const ASIAN_ALCOHOL = /ビール|麥酒|麦酒|ワイン|カクテル|アルコール|ウイスキー|ウィスキー|ウォッカ|テキーラ|酒|晩酌|焼酎|シャンパン|ハイボール|酔っ払|酔っぱらい|泥酔|二日酔い/u;
const ALCOHOL_EMOJI = /[🍸🍺🍻🍷🍾🥃🍶]/u;

export function isAlcohol(...values) {
  return values.some((value) => {
    const raw = String(value || '').normalize('NFKC');
    if (ALCOHOL_EMOJI.test(raw) || ASIAN_ALCOHOL.test(raw)) return true;
    const n = normalize(raw).replace(/\bfor (?:[a-z]+ ){0,2}sake\b/g, ' ');
    for (const tag of raw.match(/#[\p{L}\p{N}_]+/gu) || []) {
      const t = normalize(tag.slice(1));
      if (/^(?:beer|wine|cocktail|sarap|kokteyl|biere)|^(?:bira|raki|sake)(?:s|cat|cats|kedi|party|lover|time|drinking)?$/u.test(t)
          || /(?:beer|wine|cocktail|bira|sarap|kokteyl|biere)s?$/u.test(t)) return true;
    }
    if (word('sakes|beers?|beer\\p{L}*|cocktail\\p{L}*|vin rouge|vin blanc').test(n)) return true;
    return ALCOHOL.test(n) || /(?:^|[^\p{L}])soû(?:l|le|ls|les)(?:$|[^\p{L}])/iu.test(raw);
  });
}

const EXTRA_SUGGESTIVE = word([
  'seks\\p{L}*', 'ciplak\\p{L}*', 'bikini\\p{L}*', 'erotik\\p{L}*', 'porno\\p{L}*', 'flort\\p{L}*', 'manita\\p{L}*',
  'sixpack', 'nakeds?', 'nudity', 'nudes?', 'topless', 'underwear', 'cleavage', 'breasts?', 'buttocks',
  'nu', 'nue', 'nues', 'nus', 'nudite', 'deshabille\\p{L}*', 'maillot de bain', 'sous vetements', 'seins', 'fesses',
  'orgasm\\p{L}*', 'fetish', 'hentai', 'r18'
].join('|'));
const ASIAN_SUGGESTIVE = /セクシー|セクシ|エッチ|エロ|ヌード|裸|下着|パンツ|おっぱい|セックス|水着|ビキニ|R-?18/iu;
const SUGGESTIVE_EMOJI = /[👙🍑🍆🔞]/u;

export function isExtraSuggestive(...values) {
  return values.some((value) => {
    const raw = String(value || '').normalize('NFKC').toLowerCase();
    return EXTRA_SUGGESTIVE.test(normalize(raw)) || ASIAN_SUGGESTIVE.test(raw) || SUGGESTIVE_EMOJI.test(raw)
      || word('got(?:u|um|un|lu|une|umu|unu|ten|ler\\p{L}*)?'.replaceAll('got','göt')).test(raw);
  });
}

const UNSAFE = word([
  'nsfw', 'porn\\p{L}*', 'fuck\\p{L}*', 'shit\\p{L}*', 'gore', 'suicide', 'suicidal', 'murder\\p{L}*', 'blood', 'bloody',
  'cocaine', 'heroin', 'cannabis', 'marijuana', 'drugs?', 'cigarettes?', 'smoking', 'vaping',
  'siktir\\p{L}*', 'sikeyim', 'amk\\p{L}*', 'amq', 'orospu\\p{L}*', 'yarrak\\p{L}*', 'gerizekali\\p{L}*',
  'uyusturucu\\p{L}*', 'esrar', 'sigara\\p{L}*', 'intihar\\p{L}*', 'cinayet\\p{L}*',
  'meurtre\\p{L}*', 'drogues?', 'putain', 'connard\\p{L}*', 'salope\\p{L}*', 'merde'
].join('|'));
const ASIAN_UNSAFE = /自殺|殺人|殺害|殺し|麻薬|大麻|タバコ|煙草|流血/u;

export function isExtraUnsafe(...values) {
  return values.some((value) => UNSAFE.test(normalize(value)) || ASIAN_UNSAFE.test(String(value || '')));
}

export function isDinosaur(...values) {
  return values.some((value) => {
    const raw = String(value || '');
    return isBaseDinosaur(raw) || /dinozor/u.test(normalize(raw))
      || /恐竜|きょうりゅう|ティラノ|ジュラ紀|ジュラシック|トリケラトプス/.test(raw);
  });
}

// 1.2.3: additional safety and subject filters.
export function isTurkishVulgar(...values) {
  return values.some((value) => {
    const raw = String(value || '').normalize('NFKC').replace(/İ/g, 'i').toLowerCase()
      .replace(/https?:\/\/\S+/g, ' ');
    const split = raw.replace(/_/g, ' ');
    // Preserve Turkish letters: English "got", "sick" and Turkish "sık" are not vulgar.
    for (const token of split.match(/[\p{L}\p{N}]+/gu) || []) {
      if (token.startsWith('göt') || token.startsWith('bunak') || token.startsWith('bunağ')) return true;
      if (token.startsWith('sik')) return true;
    }
    return false;
  });
}

const CATS = /(?:猫|ねこ|ネコ|にゃ|ニャ|キティ|ハチワレ|二毛|三毛|茶猫|こねこ|[🐱🐈😺😸😹😻😼😽😾😿🙀])|(?:^|[^\p{L}])(?:cats?|cat[sz]|kitt(?:y|ies)|kittens?|meows?|felines?|chats?|chatons?|chattes?|minous?|matous?|kedi[\p{L}]*|kedicik[\p{L}]*|pisi[\p{L}]*|miyav[\p{L}]*|gatos?|gatt[oi]|katzen?)(?=$|[^\p{L}])/iu;
const CAT_COMPOUND = /(?:funny|ai|cute|baby|orange|black|crazy|silly)cats?|cats?(?:memes?|videos?|lovers?|sof)|kedivideo|kediai|aicat/iu;

const ANIMALS = /(?:犬|いぬ|イヌ|わんこ|動物|どうぶつ|小鳥|鳥|うさぎ|ウサギ|兎|パンダ|柴犬|アヒル|ペンギン|ハムスター|亀|カメ|熊|クマ|狐|キツネ|猿|サル|馬|牛|豚|羊|鶏|ニワトリ|[🐶🐕🦮🐩🐾🐰🐇🐹🐻🐻‍❄️🐼🐨🐯🦁🐮🐷🐸🐵🦊🐧🐦🐤🐥🦆🦉🐴🐔🦢🦭🦦🦫🦔🐊🐬🐳🐠🐘🦒🐑🐐🐺🦝🐁🐀])/u;
const ANIMAL_WORDS = word([
 'dogs?','pupp(?:y|ies)','doggy','dogs','animals?','pets?','wildlife','bunn(?:y|ies)','rabbits?','pandas?','otters?','hamsters?','birds?','parrots?','ducks?','ducklings?','capybaras?','monkeys?','penguins?','goats?','horses?','pon(?:y|ies)','turtles?','tortoises?','raccoons?','bears?','fox(?:es)?','lions?','tigers?','elephants?','giraffes?','zebras?','cows?','pigs?','piglets?','sheeps?','lambs?','chickens?','hens?','roosters?','geese','goose','frogs?','squirrels?','hedgehogs?','mice','mouse','rats?','deers?','wol(?:f|ves)','seals?','dolphins?','whales?','fish','shark','owls?','sloths?','alpacas?','llamas?','donkeys?','puppies','cubs?','zoo',
 'chiens?','chiots?','animaux','animal','lapins?','canards?','oiseaux?','pandas?','loutres?','poussins?','poules?','vaches?','chevaux','chevaux','ours','renards?','singes?','tortues?','moutons?','cochons?','chevres?','souris','grenouilles?','poissons?',
 'kopek[\p{L}]*','hayvan[\p{L}]*','kus(?:lar[\p{L}]*)?','tavsan[\p{L}]*','ordek[\p{L}]*','tavuk[\p{L}]*','inek[\p{L}]*','koyun[\p{L}]*','fare[\p{L}]*','balik[\p{L}]*','penguen[\p{L}]*',
 'perros?','animales'
].join('|'));

export function hasCatSubject(...values) {
 return values.some((v) => {
   const raw=String(v||'').normalize('NFKC').replace(/https?:\/\/\S+/g,' ');
   const n=normalize(raw).replace(/(\d)/g,' ');
   return CATS.test(raw) || CATS.test(n) || CAT_COMPOUND.test(n);
 });
}
export function hasAnimalSubject(...values) {
 if(hasCatSubject(...values))return true;
 return values.some((v)=>{
   const raw=String(v||'').normalize('NFKC').replace(/https?:\/\/\S+/g,' ');
   return ANIMALS.test(raw) || ANIMAL_WORDS.test(normalize(raw))
      || /(?:funny|cute|ai|baby)(?:dogs?|animals?|pets?)|(?:dogs?|animals?)(?:memes?|videos?)/iu.test(normalize(raw));
 });
}

const SPORT = word(['dodgers?','baseball','mlb','sumo','marathons?','marathon[\p{L}]*','boxing','boxer','boxe','kickboxing'].join('|'));
const JAPANESE_SPORT=/ドジャース|野球|相撲|マラソン|ボクシング|キックボクシング/u;

export function subjectReason(p) {
 const content=[p.text??p.caption??'',...(p.check_fields||[])].map(v=>String(v||''));
 const handle=String(p.handle??p.author_handle??p.author??'').replace(/^@/,'').toLowerCase();
 if(handle==='u_kiyonma' && content.some(v=>SPORT.test(normalize(v))||JAPANESE_SPORT.test(v.normalize('NFKC'))) && !hasCatSubject(...content)) return 'sport-without-cat';
 if(p.pick)return null;
 const priority=!!authorOf(handle);
 const category=p.category || null;
 if(!priority && category && !['chats','animaux','bebes'].includes(category))return null;
 if(hasAnimalSubject(...content))return null;

 // An empty caption or neutral emojis cannot identify the subject.
 // Priority accounts may send such posts to private visual review only.
 const meaningful=content.join(' ').replace(/https?:\/\/\S+/g,' ').replace(/[\p{P}\p{S}\p{Z}\p{C}\p{N}\s]/gu,'');
 if(priority && !meaningful)return null;

 if(!priority && !category){
   const t=normalize(content.join(' '));
   if(word('space|outer space|astronauts?|galax(?:y|ies)|planets?|saturn|jupiter|mars|moon|espace|astronaute|lune|music|musical|dance|dancing|song|songs|musique|danse|trailer|film|cinema|movie|short film').test(t))return null;
 }
 return 'no-animal-subject';
}

export function isPromo(...values) {
  const text = values.filter((v) => v != null).map(String).join('\n').normalize('NFKC');
  return /subscri(?:be|bed|ber|bers|bing|ption|ptions)|チャンネル\s*登録|チャンネル登録|登録お願い|高評価.*(?:お願い|よろ)/iu.test(text)
    || /follow[\s_-]*(?:for|back)(?:[\s_-]*follow)?|follow[\s_-]*me\b|follows[\s_-]*back/iu.test(text)
    || /moneti[sz](?:e|ed|ing|ation)|mon[ée]tis(?:ation|er|é)|収益化|相互フォロー|フォロー返し|フォロバ|フォローお願い/iu.test(text)
    || /youtube|youtu\.be|ユーチューブ/iu.test(text)
    || /abonne(?:z)?[\s-]+(?:vous|toi)|abonne[zr]?[\s-]+(?:vous|toi)|abonne[zr]?[\s-]+[aà][\s-]+(?:ma|notre|la)|suscr[ií]b(?:ete|anse|irse)|suscr[ií]bete|abon[e][\s-]*ol|登録して|구독/iu.test(text)
    || /(?:フォロワー|登録者).{0,12}(?:達成|記念)|\b\d[\d,.]*\s*[kK]?\s*followers\b/iu.test(text);
}

export function reviewReason(p) {
  const content = [p.caption ?? p.text ?? '', ...(p.check_fields || [])];
  const author = [p.author_name ?? p.name ?? '', p.author_handle ?? p.author ?? p.handle ?? ''];
  if (p.dino || isDinosaur(...content, ...author)) return 'dinosaur';
  if (isSuggestive(...content, ...author) || isExtraSuggestive(...content, ...author)) return 'suggestive-text';
  if (isPromo(...content, p.text, p.caption_fr, p.original_text, p.video?.text, p.video?.original_text, ...author)) return 'promo-text';
  if (isAlcohol(...content, p.author_name ?? p.name ?? '')) return 'alcohol-text';
  if (isTurkishVulgar(...content, ...author)) return 'unsafe-text';
  if (p.sensitive || content.some((v) => BAD.test(String(v || ''))) || author.some((v) => BAD.test(String(v || '')))
      || isExtraUnsafe(...content, ...author)) return 'unsafe-text';
  return null;
}

export function sortVideos(data, compareRefresh) {
  for (const v of data.videos) if (String(v.id) === PINNED_ID) v.pinned = true;
  data.videos.sort(compareRefresh);
}

// 1.3.0: every published video needs a short French title.
const TITLE_STOP = new Set(['et','de','du','des','la','le','les','un','une','avec','à','au','aux','son','sa','ses','sur','pour','dans','en','ce','qui','leur','sans','sous','par','comme','se']);
export function frenchTitle(text, category = 'chats') {
  let t = String(text || '').normalize('NFKC').replace(/https?:\/\/\S+/g, ' ').replace(/#\S+/g, ' ');
  t = t.replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/gu, ' ');
  t = t.replace(/\s+/g, ' ').trim();
  const french = /[àâçéèêëîïôùûüœ]|\b(le|la|les|un|une|des|chat|chats|chaton|et|qui|dans)\b/i.test(t);
  if (!french || t.length < 8) {
    const fallback = {
      chats: 'Une vidéo de chats à découvrir',
      animaux: 'Une vidéo d’animaux à découvrir',
      bebes: 'Une vidéo de bébés animaux',
      cinema: 'Une petite histoire en images',
      espace: 'Une aventure dans l’espace',
      absurde: 'Une scène complètement absurde',
      musique: 'Une vidéo en musique'
    };
    return fallback[category] || fallback.chats;
  }
  if (t.length > 50) {
    const cut = t.slice(0, 50);
    const i = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('…'), cut.lastIndexOf(', '));
    t = (i >= 18 ? cut.slice(0, i) : cut.slice(0, cut.lastIndexOf(' '))).trim();
  }
  const words = t.replace(/[.]+$/, '').split(' ');
  while (words.length > 3 && TITLE_STOP.has(words[words.length - 1].toLowerCase())) words.pop();
  const title = words.join(' ').replace(/[,;:–—-]+$/, '').trim();
  if (!title || title.length > 50) return category === 'animaux' ? 'Une vidéo d’animaux à découvrir' : 'Une petite vidéo à découvrir';
  return title;
}
export function missingFrenchTitle(v) {
  return !v || typeof v.title_fr !== 'string' || !v.title_fr.trim() || v.title_fr.length > 50;
}


// 1.3.1: QA rejections are private decisions and must not become public content.
// The only public exception is the existing blocking list data/videos.json -> blockedIds.
export function awaitingPath(root) {
  return path.join(reviewDir(root), 'data', 'rejected-awaiting-Pascal.json');
}

export function loadQARejections(root, extra = []) {
  const shared = path.dirname(path.resolve(root)) === '/workspace/apps' && /^tv-ia(?:-\d+)?$/.test(path.basename(path.resolve(root)));
  const dir = process.env.TV_IA_QA_DIR ? path.resolve(process.env.TV_IA_QA_DIR) : '/workspace/qa/tv-ia/pending';
  const rejected = new Map();
  const awaiting = new Map();
  const files = [];
  const addRaw = (raw, source) => {
    let entries;
    if (Array.isArray(raw)) entries = raw.map(x => [x?.id, x]);
    else if (raw && Array.isArray(raw.decisions)) entries = raw.decisions.map(x => [x?.id, x]);
    else if (raw && typeof raw === 'object') entries = Object.entries(raw.decisions && typeof raw.decisions === 'object' ? raw.decisions : raw);
    else throw new Error('Invalid approvals file: ' + source);
    for (const [id, value] of entries) {
      const decision = typeof value === 'string' ? value : (value && (value.decision ?? value.status));
      if (typeof decision === 'string' && ['reject', 'rejected', 'refuse', 'refusé'].includes(decision.trim().toLowerCase()) && id != null) {
        rejected.set(String(id), source);
      }
    }
  };
  const walk = current => {
    for (const e of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name === 'approvals.json') {
        files.push(full);
        addRaw(readJson(full), full);
      }
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  else if (process.env.TV_IA_QA_DIR || shared) throw new Error('Missing QA directory: ' + dir);

  const held = readJson(awaitingPath(root), { posts: [] });
  if (!Array.isArray(held.posts)) throw new Error('Invalid private rejected-awaiting-Pascal list');
  for (const p of held.posts) {
    awaiting.set(String(p.id), p);
    rejected.set(String(p.id), awaitingPath(root));
  }
  for (const e of extra) {
    if (e.decision === 'reject') rejected.set(String(e.id), 'approval input');
  }
  return { rejected, awaiting, files };
}

// All files used by the published app. GitHub Pages also serves development tests and tools;
// those may contain regression fixtures, so the default scan covers the app and every data file.
export function checkQARejections(root, extra = []) {
  const qa = loadQARejections(root, extra);
  const problems = [];
  const ids = [...qa.rejected.keys()];
  const numeric = ids.filter(id => /^\d+$/.test(id));
  const numericSet = new Set(numeric);
  const other = ids.filter(id => !/^\d+$/.test(id));
  const find = text => {
    const found = new Set();
    for (const m of text.matchAll(/\d+/g)) if (numericSet.has(m[0])) found.add(m[0]);
    for (const id of other) if (text.includes(id)) found.add(id);
    return found;
  };
  const scanFile = (full, rel) => {
    let text = fs.readFileSync(full).toString('latin1');
    // Parse JSON to catch escaped characters and to exclude only the blocking list.
    if (rel.startsWith('data/') || rel.endsWith('.json') || rel.endsWith('.webmanifest')) {
      const raw = fs.readFileSync(full, 'utf8');
      const utf = raw;
      let parsed;
      try { parsed = JSON.parse(utf); } catch { parsed = undefined; }
      if (parsed !== undefined) {
        if (rel === 'data/videos.json' && parsed && typeof parsed === 'object') {
          const blocked = Array.isArray(parsed.blockedIds) ? parsed.blockedIds.map(String) : [];
          for (const id of qa.awaiting.keys()) {
            if (blocked.includes(id)) problems.push({ file: rel + '#blockedIds', id });
          }
          parsed = { ...parsed };
          if (Array.isArray(parsed.blockedIds) && parsed.blockedIds.every(id => typeof id === 'string' || typeof id === 'number')) delete parsed.blockedIds;
        }
        text = JSON.stringify(parsed);
      } else text = raw;
    }
    for (const id of new Set([...find(text), ...find(rel)])) problems.push({ file: rel, id });
  };
  const excluded = new Set(['.git', 'node_modules', 'tests', 'tools', '__pycache__']);
  const walk = (current, prefix) => {
    for (const e of fs.readdirSync(current, { withFileTypes: true })) {
      const rel = prefix ? prefix + '/' + e.name : e.name;
      if (!prefix && excluded.has(e.name)) continue;
      const full = path.join(current, e.name);
      if (e.isDirectory()) walk(full, rel);
      else if (e.isFile()) scanFile(full, rel);
      else if (e.isSymbolicLink() && fs.statSync(full).isFile()) scanFile(full, rel);
    }
  };
  walk(root, '');
  return { ...qa, problems };
}

export function assertQARejections(root, extra = []) {
  const result = checkQARejections(root, extra);
  if (result.problems.length) {
    const lines = result.problems.map(p => '  ' + p.file + ': ' + p.id);
    throw new Error('QA-rejected videos in public files (' + result.problems.length + '):\n' + lines.join('\n'));
  }
  return result;
}

function scrubQA(value, rejected, removed, location) {
  const isRejected = v => (typeof v === 'string' || typeof v === 'number') && rejected.has(String(v));
  if (Array.isArray(value)) {
    const out = [];
    for (let i = 0; i < value.length; i++) {
      const v = value[i];
      const own = v && typeof v === 'object' && !Array.isArray(v) && v.id != null && isRejected(v.id);
      const pair = location === 'data/pending-manifest.json.items' && Array.isArray(v) && isRejected(v[0]);
      if (isRejected(v) || own || pair) removed.push({ location, value: v });
      else out.push(scrubQA(v, rejected, removed, location));
    }
    return out;
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (rejected.has(k)) { removed.push({ location: location + '.' + k, value: v }); continue; }
      out[k] = scrubQA(v, rejected, removed, location + '.' + k);
    }
    return out;
  }
  if (isRejected(value)) {
    removed.push({ location, value });
    return null;
  }
  return value;
}

export function cleanQAData(data, qa, removed = []) {
  if (!data) return data;
  const next = structuredClone(data);
  for (const sync of Object.values(next.authorSync || {})) {
    for (const field of ['lastSeenId', 'backfillUntilId']) {
      let cursor = sync?.[field];
      if (cursor != null && qa.rejected.has(String(cursor))) {
        removed.push({ location: 'data/videos.json.authorSync.' + field, value: cursor });
        // Move the pagination boundary back by one; any replayed rejection remains excluded.
        let n = BigInt(cursor);
        do { n -= 1n; } while (qa.rejected.has(String(n)));
        sync[field] = String(n);
      }
    }
  }
  if (next.daily && qa.rejected.has(String(next.daily.id))) {
    removed.push({ location: 'data/videos.json.daily', value: next.daily });
    const fallback = (next.videos || []).find(v => !qa.rejected.has(String(v.id)) && v.kid_safe === true);
    next.daily = fallback ? { date: next.daily.date, id: fallback.id, reason: 'Remplacement après retrait d’une vidéo' } : null;
  }
  for (const key of Object.keys(next)) {
    if (key === 'blockedIds') continue;
    next[key] = scrubQA(next[key], qa.rejected, removed, 'data/videos.json.' + key);
  }
  return next;
}

export function saveQARemoved(root, removed) {
  if (!removed.length) return;
  const file = path.join(reviewDir(root), 'data', 'qa-rejected-metadata.json');
  const saved = readJson(file, { removed: [] });
  saved.removed.push(...removed.map(x => ({ ...x, removedAt: new Date().toISOString() })));
  writeJson(file, saved);
}

// Called by approve, pick and refresh. Only existing public files are cleaned; no new public file is created.
export function finishQACheck(root, { dry = false, extra = [] } = {}) {
  const qa = loadQARejections(root, extra);
  if (!dry) {
    const changes = [];
    const removed = [];
    for (const name of ['videos.json', 'pending-manifest.json', 'devine.json', 'reference-picks.json']) {
      const file = path.join(root, 'data', name);
      if (!fs.existsSync(file)) continue;
      const before = readJson(file);
      const local = [];
      const after = name === 'videos.json' ? cleanQAData(before, qa, local) : scrubQA(before, qa.rejected, local, 'data/' + name);
      if (local.length) {
        changes.push({ file, after });
        removed.push(...local);
      }
    }
    saveQARemoved(root, removed);
    for (const c of changes) writeJson(c.file, c.after);
  }
  return assertQARejections(root, extra);
}
