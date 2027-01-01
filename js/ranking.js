// Shared ranking for the app and the refresh script.
const word = (pattern) => new RegExp('(?<![\\p{L}\\p{N}])(?:' + pattern + ')(?![\\p{L}\\p{N}])', 'iu');

const STRONG = word('slapstick|hilarious|hilarant(?:e|es|s)?|lmao|lmfao|mdr|ptdr|gags?|comedy|comédie|comique|burlesque|cats acting human|chats? (?:comme|habillés?)');
const FUNNY = word('funny|lol|rofl|memes?|mèmes?|jokes?|prank|fail|fails|failed|oops|drôles?|rigolo|rigolos|blagues?|chaotic|chaos|mischievous|caught|oopsie|regret|silly|absurd|absurde');
const CALM = word('zen|minimalism|minimalisme|stillness|calm|calme|peaceful|relaxing|cozy|cosy|heartwarming|educational|beautiful|cinematic vision');
const SONG = word('songs?|sing|sings|singing|singers?|sang|covers?|lyrics|music videos?|mv|karaok[eé]|lip[\\s-]?sync(?:ing)?|playlists?|chansons?|chante|chantent|chanter|chanteurs?|chanteuses?|paroles|clips? musicaux|clip musical|concerts?|choirs?|chorales?|chorus|remix(?:es)?|raps?|jukebox|orchestra|orchestre|violin|violon');
const MUSIC = word('music|musique|musical|musicale|beats?|dance|dancing|danse|danser|dansent');

export function isMusicContent(...values) {
  const text = values.flat().filter(Boolean).join(' ');
  if (SONG.test(text)) return true;
  const tags = text.split('#').slice(1).map((x) => x.split(/\s/)[0].replace(/([\p{Ll}])([\p{Lu}])/gu, '$1 $2'));
  if (tags.some((tag) => SONG.test(tag) || /^(?:ai)?(?:music|song|songs|musique|chanson)s?$/i.test(tag))) return true;
  // Musical notes or a generic music mention are only a supporting signal:
  // background music does not turn a gag into a song.
  return MUSIC.test(text) && /[🎵🎶🎤🎼]/u.test(text);
}

export function heuristicFunny(textValue) {
  const text = String(textValue || '');
  let n = 4;
  let signals = 0;
  if (STRONG.test(text)) signals += 3;
  if (FUNNY.test(text)) signals += 2;
  if (/[😂🤣😹]/u.test(text)) signals += 2;
  if (/#(?:funny|funnycats?|funnyanimals?|catmemes?|memes?|comedy|slapstick|aicomedy)/i.test(text)) signals += 1;
  if (/\b(?:cats?|chats?|dogs?|animals?|animaux)\b/iu.test(text) && /\b(?:acting human|wearing clothes|in clothes|habillés?)\b/iu.test(text)) signals += 2;
  n += Math.min(signals, 5);
  if (CALM.test(text) && signals === 0) n -= 2;
  if (isMusicContent(text)) n = signals ? Math.max(0, n - 3) : Math.min(n, 2);
  return Math.max(0, Math.min(10, Math.round(n)));
}

export function funnyScore(v) {
  if (!v) return 0;
  if (typeof v.funnyOverride === 'number' && Number.isFinite(v.funnyOverride)) return Math.max(0, Math.min(10, v.funnyOverride));
  if (typeof v.funny === 'number' && Number.isFinite(v.funny)) return Math.max(0, Math.min(10, v.funny));
  return heuristicFunny(v.text);
}

export const engagement = (v) => (v.likes || 0) * 10 + (v.views || 0);
const dateOf = (v) => Date.parse(v.created_at || v.addedAt || '') || 0;

const PRIORITY_AUTHORS = ['viramimoza', 'kedivekokteyl', 'u_kiyonma'];

const normalizeStyle = (value) => String(value || '').normalize('NFKC')
  .replace(/([\p{Ll}])(\p{Lu})/gu, '$1 $2')
  .replace(/ı/g, 'i').normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC').toLowerCase();

let styleProfile = {"threshold": 7, "keywords": {"cat": ["cat", "cats", "kitten", "kittens", "kitty", "chat", "chats", "chaton", "chatons", "minou", "minous", "kedi", "kediler", "kedisi", "kedicik", "gato", "gatos", "gata", "gatto", "gatti", "katze", "katzen", "猫", "ねこ", "ネコ", "고양이", "猫咪", "貓", "🐱", "🐈", "😸"], "activity": ["cook", "cooks", "cooking", "cooked", "cuisine", "cuisiner", "cuisinent", "cuisinière", "kitchen", "meal", "meals", "dinner", "lunch", "breakfast", "food", "eating", "eats", "eat", "noodle", "noodles", "ramen", "fish", "seafood", "cake", "dessert", "snack", "chef", "yemek", "yemekler", "mutfak", "aşçı", "料理", "ご飯", "食べる", "ラーメン", "repas", "manger", "mange", "mangent", "souper", "dîner", "déjeuner", "nouilles", "poisson", "gâteau", "gâteaux", "comer", "cocina", "cocinar", "cocina", "comida", "kochen", "kocht", "cleaning", "clean", "cleans", "laundry", "ménage", "nettoie", "nettoient", "nettoyage", "scooter", "driving", "drives", "car", "voiture", "family", "famille", "costume", "disguise", "wearing", "habillé", "habillés", "déguisé", "déguisés", "acting human", "ドタバタ", "掃除", "家族", "做饭"], "comedy": ["funny", "comedy", "hilarious", "meme", "memes", "drôle", "drôles", "marrant", "rigolo", "comédie", "komik", "面白い", "愉快", "笑", "かわいい", "gracioso", "divertido", "divertidos", "lustige", "搞笑", "😂", "🤣", "😹"], "ai": ["ai", "ia", "aivideo", "aicat", "aicats", "yapay zeka", "生成ai", "ai動画", "人工知能", "grok", "veo", "sora", "kling", "seedance", "higgsfield", "inteligencia artificial", "人工知能", "ki katze", "ki katzen"]}, "picks": [{"handle": "MoonIQ09"}, {"handle": "g55628830"}, {"handle": "Anmanrgbz"}, {"handle": "tanuki_nikomi"}, {"handle": "BallerToy1327"}, {"handle": "3sunces"}, {"handle": "NadeemJuttkojh"}, {"handle": "commence_vie"}, {"handle": "Catkingdomyfsr"}, {"handle": "Alexisqueetnbb"}, {"handle": "xAIworlds"}, {"handle": "PHILIP08815236"}]};
let compiledStyle = null;

export function setReferenceProfile(profile) {
  styleProfile = profile && profile.keywords ? profile : {"threshold": 7, "keywords": {"cat": ["cat", "cats", "kitten", "kittens", "kitty", "chat", "chats", "chaton", "chatons", "minou", "minous", "kedi", "kediler", "kedisi", "kedicik", "gato", "gatos", "gata", "gatto", "gatti", "katze", "katzen", "猫", "ねこ", "ネコ", "고양이", "猫咪", "貓", "🐱", "🐈", "😸"], "activity": ["cook", "cooks", "cooking", "cooked", "cuisine", "cuisiner", "cuisinent", "cuisinière", "kitchen", "meal", "meals", "dinner", "lunch", "breakfast", "food", "eating", "eats", "eat", "noodle", "noodles", "ramen", "fish", "seafood", "cake", "dessert", "snack", "chef", "yemek", "yemekler", "mutfak", "aşçı", "料理", "ご飯", "食べる", "ラーメン", "repas", "manger", "mange", "mangent", "souper", "dîner", "déjeuner", "nouilles", "poisson", "gâteau", "gâteaux", "comer", "cocina", "cocinar", "cocina", "comida", "kochen", "kocht", "cleaning", "clean", "cleans", "laundry", "ménage", "nettoie", "nettoient", "nettoyage", "scooter", "driving", "drives", "car", "voiture", "family", "famille", "costume", "disguise", "wearing", "habillé", "habillés", "déguisé", "déguisés", "acting human", "ドタバタ", "掃除", "家族", "做饭"], "comedy": ["funny", "comedy", "hilarious", "meme", "memes", "drôle", "drôles", "marrant", "rigolo", "comédie", "komik", "面白い", "愉快", "笑", "かわいい", "gracioso", "divertido", "divertidos", "lustige", "搞笑", "😂", "🤣", "😹"], "ai": ["ai", "ia", "aivideo", "aicat", "aicats", "yapay zeka", "生成ai", "ai動画", "人工知能", "grok", "veo", "sora", "kling", "seedance", "higgsfield", "inteligencia artificial", "人工知能", "ki katze", "ki katzen"]}, "picks": [{"handle": "MoonIQ09"}, {"handle": "g55628830"}, {"handle": "Anmanrgbz"}, {"handle": "tanuki_nikomi"}, {"handle": "BallerToy1327"}, {"handle": "3sunces"}, {"handle": "NadeemJuttkojh"}, {"handle": "commence_vie"}, {"handle": "Catkingdomyfsr"}, {"handle": "Alexisqueetnbb"}, {"handle": "xAIworlds"}, {"handle": "PHILIP08815236"}]};
  compiledStyle = null;
}

function getStyle() {
  if (!compiledStyle) {
    compiledStyle = {
      groups: Object.fromEntries(Object.entries(styleProfile.keywords || {}).map(([key, terms]) => [
        key, terms.map((term) => {
          const n = normalizeStyle(term).trim();
          return { n, latin: /^[\p{Script=Latin}\p{N} ]+$/u.test(n) };
        })
      ])),
      handles: new Set((styleProfile.picks || []).map((p) => String(p.handle || '').replace(/^@/, '').toLowerCase())),
      threshold: Number(styleProfile.threshold ?? 7)
    };
  }
  return compiledStyle;
}

// Similarity is only a ranking signal; all safety filters and visual review still apply.
export function isTopPick(v) {
  return v?.topPick === true || v?.pascalPick === true;
}

export function similarityScore(v) {
  if (!v) return 0;
  const style = getStyle();
  const raw = normalizeStyle([
    v.text, v.caption, v.alt, v.alt_text,
    ...(Array.isArray(v.hashtags) ? v.hashtags.map((h) => typeof h === 'string' ? h : h?.tag) : []),
    ...(Array.isArray(v.check_fields) ? v.check_fields : []),
    ...(Array.isArray(v.styleFields) ? v.styleFields : [])
  ].filter(Boolean).join(' '));
  const latin = ' ' + raw.replace(/[^\p{Script=Latin}\p{N}]+/gu, ' ') + ' ';
  const has = (group) => (style.groups[group] || []).some((t) =>
    t.n && (t.latin ? latin.includes(' ' + t.n + ' ') : raw.includes(t.n)));
  const handle = String(v.author_handle || v.author || '').replace(/^@/, '').toLowerCase();
  const knownHandle = style.handles.has(handle);
  if (!has('cat') && !(v.category === 'chats' && v.kid_safe === true) && !isTopPick(v)) return 0;

  let score = 4;
  if (has('activity')) score += 3;
  if (has('comedy')) score += 1;
  if (has('ai')) score += 1;
  if (knownHandle) score += 2;
  if (typeof v.mediaRatio === 'number' && v.mediaRatio > 0 && v.mediaRatio < 0.8) score += 1;
  if (typeof v.duration_s === 'number' && v.duration_s >= 5 && v.duration_s <= 120) score += 1;
  if (v.music === true || isMusicContent(v.text || v.caption || '')) score -= 2;
  return Math.max(0, Math.min(10, score));
}

export function isSimilarToPicks(v) {
  if (!v) return false;
  if (v.similarToPicks === true) return true;
  if (v.similarToPicks === false) return false;
  return similarityScore(v) >= getStyle().threshold;
}

export function authorRank(v) {
  // Individually selected posts are the top tier after the pinned video.
  if (isTopPick(v)) return -1;
  const h = String(v?.author_handle || '').replace(/^@/, '').toLowerCase();
  const i = PRIORITY_AUTHORS.indexOf(h);
  if (i >= 0) return i;
  if (isSimilarToPicks(v)) return PRIORITY_AUTHORS.length;
  return PRIORITY_AUTHORS.length + 1;
}

export function isFeaturedAuthor(v) {
  return authorRank(v) <= PRIORITY_AUTHORS.length;
}

export function priorityDiff(a, b) {
  return Number(b?.pinned === true) - Number(a?.pinned === true)
    || (a?.leadPick ?? 999) - (b?.leadPick ?? 999)
    || authorRank(a) - authorRank(b);
}
export function compareApp(a, b) {
  return funnyScore(b) - funnyScore(a) || dateOf(b) - dateOf(a) || engagement(b) - engagement(a);
}
export function compareRefresh(a, b) {
  const similar = authorRank(a) === 3 && authorRank(b) === 3 ? similarityScore(b) - similarityScore(a) : 0;
  return priorityDiff(a, b) || similar || funnyScore(b) - funnyScore(a) || engagement(b) - engagement(a) || dateOf(b) - dateOf(a);
}
export function compareRecent(a, b) {
  return Number(b.pinned === true) - Number(a.pinned === true)
    || Number(isTopPick(b)) - Number(isTopPick(a))
    || Number(isSimilarToPicks(b)) - Number(isSimilarToPicks(a))
    || funnyScore(b) - funnyScore(a)
    || engagement(b) - engagement(a);
}

export function funnyWeight(v) {
  const f = funnyScore(v);
  // Each additional 2.5 points doubles the chance, without eliminating variety.
  return Math.pow(2, f / 2.5);
}

export function weightedPick(list, random = Math.random) {
  if (!list.length) return null;
  const total = list.reduce((sum, v) => sum + funnyWeight(v), 0);
  let target = random() * total;
  for (const v of list) {
    target -= funnyWeight(v);
    if (target < 0) return v;
  }
  return list[list.length - 1];
}

export function compareDaily(a, b) {
  return funnyScore(b) - funnyScore(a) || engagement(b) - engagement(a) || dateOf(b) - dateOf(a);
}
