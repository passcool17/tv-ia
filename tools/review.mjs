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

export function reviewReason(p) {
  const content = [p.caption ?? p.text ?? '', ...(p.check_fields || [])];
  const author = [p.author_name ?? p.name ?? '', p.author_handle ?? p.author ?? p.handle ?? ''];
  if (p.dino || isDinosaur(...content, ...author)) return 'dinosaur';
  if (isSuggestive(...content, ...author) || isExtraSuggestive(...content, ...author)) return 'suggestive-text';
  if (isAlcohol(...content, p.author_name ?? p.name ?? '')) return 'alcohol-text';
  if (p.sensitive || content.some((v) => BAD.test(String(v || ''))) || author.some((v) => BAD.test(String(v || '')))
      || isExtraUnsafe(...content, ...author)) return 'unsafe-text';
  return null;
}

export function sortVideos(data, compareRefresh) {
  for (const v of data.videos) if (String(v.id) === PINNED_ID) v.pinned = true;
  data.videos.sort(compareRefresh);
}
