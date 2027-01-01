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

export function isFeaturedAuthor(v) {
  return String(v?.author_handle || '').replace(/^@/, '').toLowerCase() === 'viramimoza';
}
export function priorityDiff(a, b) {
  return Number(b?.pinned === true) - Number(a?.pinned === true)
    || Number(isFeaturedAuthor(b)) - Number(isFeaturedAuthor(a));
}
export function compareApp(a, b) {
  return funnyScore(b) - funnyScore(a) || dateOf(b) - dateOf(a) || engagement(b) - engagement(a);
}
export function compareRefresh(a, b) {
  return priorityDiff(a, b) || funnyScore(b) - funnyScore(a) || engagement(b) - engagement(a) || dateOf(b) - dateOf(a);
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
