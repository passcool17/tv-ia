#!/usr/bin/env node
// Refresh data/videos.json from a saved X search dump. No secrets, no network to X API.
// Usage:
//   node tools/refresh.mjs dump.json
//   node tools/refresh.mjs dump.json --since 8h
//   node tools/refresh.mjs dump.json --since 4h --check
//   node tools/refresh.mjs dump.json --since 24h --check --dry-run
import fs from 'fs';
import { heuristicFunny, isMusicContent, funnyScore, compareRefresh, compareDaily, isFeaturedAuthor, priorityDiff } from '../js/ranking.js';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataPath = path.join(root, 'data', 'videos.json');
const args = process.argv.slice(2);
const optionValues = new Set(['--since', '--author-dump']);
const dumpPath = args.find((a, i) => !a.startsWith('--') && !optionValues.has(args[i - 1]));
const authorDumpPath = args.includes('--author-dump') ? args[args.indexOf('--author-dump') + 1] : null;
const sinceArg = args.includes('--since') ? args[args.indexOf('--since') + 1] : null;
const doCheck = args.includes('--check');
const dry = args.includes('--dry-run');

function authorQueries() {
  const initial = fs.existsSync(dataPath) ? JSON.parse(fs.readFileSync(dataPath, 'utf8')) : {};
  const sync = initial.authorSync?.viramimoza || {};
  return {
    query: 'from:viramimoza has:videos -is:retweet',
    sort_order: 'recency',
    since_id: sync.lastSeenId || null,
    paginateAll: true,
    timeWindowHours: null,
    backfill: sync.backfillComplete ? null : { until_id: sync.backfillUntilId || null },
    pendingReview: (sync.pendingReview || []).length
  };
}

if (args.includes('--print-queries')) {
  const queries = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'search-queries.json'), 'utf8'));
  queries.authorPriority = { viramimoza: authorQueries() };
  console.log(JSON.stringify(queries, null, 2));
  process.exit(0);
}

if (!dumpPath) {
  console.error('Usage: node tools/refresh.mjs <dump.json> [--since 4h|8h|24h] [--check] [--dry-run]');
  process.exit(2);
}

const BAD = /\b(nsfw|porn|sexy|nude|fuck|shit|gore|onlyfans|18\+)\b/i;
// Suggestive words and song titles in captions; boundaries keep words such as Essex allowed.
const SUGGESTIVE = /(?<![\p{L}\p{N}])(?:sexy|sexier|sexiest|sex|sexes|sexual|sexualized|sexually|sexe|sexuel(?:le)?s?|nsfw|hot[\s_-]+girls?|twerk(?:s|ing)?|onlyfans|thirst(?:y)?|lingerie|erotic[a]?|érotiques?|striptease|stripper|suggestive|suggestif)(?![\p{L}\p{N}])/iu;
const isSuggestive = (...values) => values.some((v) => SUGGESTIVE.test(String(v || '').normalize('NFKC')));
// Permanent rule: no dinosaur content in TV IA.
const DINOSAUR = /(?<![\p{L}\p{N}])(?:dinosaurs?|dinosaures?|dinos?|t[\s‐‑–—_-]*rex(?:es)?|tyrannosaur(?:e|us|es|uses)?|raptors?|velociraptors?|vélociraptors?|jurassic|jurassiques?|triceratops|tricératops|brachiosaur(?:e|us)?s?|stegosaur(?:e|us)?s?|stégosaures?|pterodactyl(?:e|es|s)?|ptérodactyles?|pteranodons?|ptéranodons?|spinosaur(?:e|us)?s?|diplodocus|allosaur(?:e|us)?s?|ankylosaur(?:e|us)?s?|prehistoric[\s_-]+reptiles?|reptiles?[\s_-]+préhistoriques?)(?![\p{L}\p{N}])/iu;

function isDinosaur(...values) {
  return values.some((value) => {
    const text = String(value || '').normalize('NFKC');
    if (DINOSAUR.test(text)) return true;
    const split = text
      .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
      .replace(/_/g, ' ');
    return DINOSAUR.test(split);
  });
}


const AI = /(made with ai|ai[- ]generated|#aivideo|#aianimation|grok imagine|\bsora\b|\bveo\b|kling|hailuo|runway|seedance|higgsfield|latent creations|\bai\b|\bia\b)/i;

function loadDump(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const dumps = Array.isArray(raw) ? raw : [raw];
  const posts = [];
  for (const d of dumps) {
    const users = Object.fromEntries((d.includes?.users || []).map((u) => [u.id, u]));
    const media = Object.fromEntries((d.includes?.media || []).map((m) => [m.media_key, m]));
    for (const p of d.data || []) {
      const vids = (p.attachments?.media_keys || []).map((k) => media[k]).filter((m) => m && m.type === 'video');
      if (!vids.length) continue;
      const u = users[p.author_id] || {};
      posts.push({
        id: p.id,
        handle: u.username || '',
        name: u.name || u.username || '',
        text: (p.note_tweet?.text || p.text || '').replace(/https:\/\/t\.co\/\S+/g, '').replace(/\s+/g, ' ').trim(),
        likes: p.public_metrics?.like_count ?? 0,
        views: vids[0].public_metrics?.view_count ?? 0,
        duration_s: vids[0].duration_ms ? Math.round(vids[0].duration_ms / 1000) : null,
        created_at: p.created_at || null,
        lang: p.lang || null,
        sensitive: !!p.possibly_sensitive,
        reviewedAI: typeof d.reviewedAI === 'string' ? d.reviewedAI : '',
        funnyOverride: p.funnyOverride,
        category: CATEGORIES.includes(p.category) ? p.category : CATEGORIES.includes(d.category) ? d.category : null,
        dino: isDinosaur(
          p.text, p.note_tweet?.text, p.alt, p.alt_text,
          u.name, u.username, u.description,
          ...(p.attachments?.media_keys || []).flatMap((k) => {
            const m = media.get ? media.get(k) : media[k];
            return m ? [m.alt_text, m.alt, m.description] : [];
          }),
          ...(p.entities?.hashtags || []).map((h) => h.tag),
          ...(p.note_tweet?.entities?.hashtags || []).map((h) => h.tag),
          ...(Array.isArray(p.hashtags) ? p.hashtags : []),
        ),
      });
    }
  }
  return posts;
}

const CATEGORIES = ['chats', 'animaux', 'bebes', 'cinema', 'espace', 'absurde', 'musique'];
const INITIAL_ADDED_AT = '2027-01-01T10:15:15-05:00';
const words = (pattern) => new RegExp('(?<![\\p{L}\\p{N}])(?:' + pattern + ')(?![\\p{L}\\p{N}])', 'iu');
const BABY = words('baby (?:animals?|elephants?|pandas?|bunn(?:y|ies)|penguins?|otters?|fox(?:es)?|bears?|lions?|dogs?|seals?|dragons?)|pupp(?:y|ies)|pups|cubs?|ducklings?|lambs?|chicks|piglets?|fawns?|baby animals|bébés? animaux|chiots?|canetons?|oursons?|lionceaux?');
const SPACE = words('space|outer space|astronauts?|galax(?:y|ies)|planets?|saturn|jupiter|mars|moon|lunar|nebula|interstellar|espace|astronaute|astronautes|galaxie|planètes?|lune|lunaire|saturne');
const MUSIC = words('danc(?:e|es|ed|ing|er|ers)|music|musical|singing|songs?|concert|orchestra|piano|guitar|disco|drums?|band|dans(?:e|es|er|ent|ant)|musique|chant|chante|chanter|orchestre');

function guessCategory(text) {
  const t = text.toLowerCase();
  if (BABY.test(t)) return 'bebes';
  if (SPACE.test(t)) return 'espace';
  if (MUSIC.test(t)) return 'musique';
  if (/\b(cat|cats|kitten|chat|chats|chaton)\b/.test(t)) return 'chats';
  if (/\b(dog|puppy|frog|bear|animal|animals|panda|otter|bunny)\b/.test(t)) return 'animaux';
  if (/trailer|film|cinema|short film/.test(t)) return 'cinema';
  return 'absurde';
}

const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const authorRaw = authorDumpPath ? JSON.parse(fs.readFileSync(authorDumpPath, 'utf8')) : [];
const authorPages = Array.isArray(authorRaw) ? authorRaw : [authorRaw];
const incomingPosts = [
  ...loadDump(dumpPath),
  ...(authorDumpPath ? loadDump(authorDumpPath).filter((post) => String(post.handle).toLowerCase() === 'viramimoza').map((post) => ({ ...post, authorImport: true, category: 'chats' })) : [])
];
const authorSync = data.authorSync?.viramimoza;
const authorSkipped = new Set((authorSync?.skipped || []).map((x) => x.id));
function recordAuthorSkip(postId, reason) {
  if (reason === 'dinosaur') reason = 'excluded-content';
  if (!authorSync) return;
  if (!authorSkipped.has(postId)) {
    authorSync.skipped ||= [];
    authorSync.skipped.push({ id: postId, reason });
    authorSkipped.add(postId);
  }
  authorSync.pendingReview = (authorSync.pendingReview || []).filter((id) => id !== postId);
}
const incomingDinos = new Set(incomingPosts.filter((p) => p.dino).map((p) => p.id));
const blockedIds = new Set((data.blockedIds || []).map(String));
const removedExisting = data.videos.filter((v) =>
  blockedIds.has(String(v.id)) ||
  isSuggestive(v.text, v.author_name, v.author_handle) ||
  isDinosaur(v.text, v.author_name, v.author_handle, v.alt, v.alt_text, ...(Array.isArray(v.hashtags) ? v.hashtags : [])) ||
  incomingDinos.has(v.id)
).map((v) => v.id);
{
  const gone = new Set(removedExisting);
  data.videos = data.videos.filter((v) => !gone.has(v.id));
  if (gone.size) {
    if (data.recent?.ids) data.recent.ids = data.recent.ids.filter((id) => !gone.has(id));
    for (const c of data.channels || []) {
      if (Array.isArray(c.ids)) c.ids = c.ids.filter((id) => !gone.has(id));
      if (Array.isArray(c.videos)) c.videos = c.videos.filter((id) => !gone.has(id));
    }
    if (data.daily && gone.has(data.daily.id)) {
      const fallback = data.videos.find((v) => v.kid_safe === true);
      data.daily = fallback ? { date: data.daily.date, id: fallback.id, reason: 'Remplacement après retrait d’une vidéo' } : null;
    }
  }
}
for (const v of data.videos) if (!v.addedAt) v.addedAt = INITIAL_ADDED_AT;
data.channels ||= [];
for (const id of ['bebes', 'espace', 'musique']) {
  if (!data.channels.some((c) => c.id === id)) {
    data.channels.push({ id, order: Math.max(0, ...data.channels.map((c) => c.order || 0)) + 1 });
  }
}
const refreshTime = new Date().toISOString();
const known = new Map(data.videos.map((v) => [v.id, v]));
const incoming = incomingPosts;
const added = [];
const skipped = [];
for (const p of incoming) {
  if (blockedIds.has(String(p.id))) { skipped.push([p.id, 'permanently-blocked']); continue; }
  const featured = String(p.handle).toLowerCase() === 'viramimoza';
  if (p.dino) {
    skipped.push([p.id, 'dinosaur']);
    if (featured) recordAuthorSkip(p.id, 'dinosaur');
    continue;
  }
  if (known.has(p.id)) continue;
  if (featured && authorSkipped.has(p.id)) { skipped.push([p.id, 'previously-skipped']); continue; }
  if (featured) {
    const reason = isSuggestive(p.text, p.name, p.handle) || p.text.includes('👙') ? 'suggestive-text'
      : p.sensitive || BAD.test(p.text) || BAD.test(p.name) ? 'unsafe-text' : null;
    if (reason) {
      skipped.push([p.id, reason]);
      recordAuthorSkip(p.id, reason);
      continue;
    }
  }
  if (isSuggestive(p.text, p.name, p.handle)) { skipped.push([p.id, 'suggestive-text']); continue; }
  if (p.sensitive || BAD.test(p.text) || BAD.test(p.name)) { skipped.push([p.id, 'unsafe-text']); continue; }
  if (!featured && p.lang && !['en', 'fr', 'zxx', 'und', 'qme', 'qht'].includes(p.lang)) { skipped.push([p.id, 'lang ' + p.lang]); continue; }
  if (!featured && !AI.test(p.text) && !AI.test(p.name) && !p.reviewedAI) { skipped.push([p.id, 'not-clearly-ai']); continue; }
  const v = {
    id: p.id,
    url: 'https://x.com/' + p.handle + '/status/' + p.id,
    author_handle: p.handle,
    author_name: p.name,
    text: p.text.slice(0, 140),
    category: featured ? 'chats' : (p.category || guessCategory(p.text)),
    likes: p.likes,
    views: p.views,
    duration_s: p.duration_s,
    created_at: p.created_at,
    added: new Date().toISOString().slice(0, 10),
    addedAt: refreshTime,
    lang: p.lang,
    kid_safe: false,
    needs_review: true,
    ai_evidence: p.reviewedAI || 'Ajout automatique : mention IA dans le texte. Revue enfant à faire avant publication.',
    funny: heuristicFunny(p.text),
    funnySource: 'heuristic',
    music: isMusicContent(p.text),
  };
  if (typeof p.funnyOverride === 'number' && Number.isFinite(p.funnyOverride)) {
    v.funnyOverride = Math.max(0, Math.min(10, p.funnyOverride));
  }
  known.set(p.id, v);
  data.videos.push(v);
  added.push(v.id);
}

for (const v of data.videos) {
  if (isFeaturedAuthor(v)) v.authorPriority = true;
  else delete v.authorPriority;
  if (typeof v.pinned !== 'boolean') v.pinned = false;
  if (v.funnySource === 'manual' && typeof v.funny === 'number') {
    // Manual review score is preserved across refreshes.
  } else if (typeof v.funny !== 'number' || v.funnySource === 'heuristic') {
    v.funny = heuristicFunny([v.text, v.alt, v.alt_text, ...(v.hashtags || []).map((h) => '#' + h)].filter(Boolean).join(' '));
    v.funnySource = 'heuristic';
  }
  if (typeof v.funnyOverride === 'number' && Number.isFinite(v.funnyOverride)) {
    v.funnyOverride = Math.max(0, Math.min(10, v.funnyOverride));
  }
  if (typeof v.music !== 'boolean') v.music = isMusicContent(v.text, (v.hashtags || []).map((h) => '#' + h));
}
data.videos.sort(compareRefresh);

function inWindow(v, hours, now) {
  if (!v.created_at) return false;
  return now - new Date(v.created_at).getTime() <= hours * 3600 * 1000;
}

const now = Date.now();
let windowHours = 4;
if (sinceArg || args.includes('--since')) {
  const m = String(sinceArg).match(/^(\d+)h$/);
  if (!m || Number(m[1]) <= 0) { console.error('--since expects 4h, 8h or 24h'); process.exit(2); }
  windowHours = Number(m[1]);
}

if (windowHours) {
  const eligible = (hours) => data.videos
    .filter((v) => v.kid_safe === true && v.logged_out_play?.ok !== false && inWindow(v, hours, now))
    .sort((a, b) => Number(b.pinned === true) - Number(a.pinned === true) || funnyScore(b) - funnyScore(a) || ((b.likes || 0) * 10 + (b.views || 0)) - ((a.likes || 0) * 10 + (a.views || 0)));
  let hours = windowHours;
  let list = eligible(hours);
  let fallback = false;
  if ((hours === 4 || hours === 8) && list.length < 5) {
    hours = 24;
    list = eligible(24);
    fallback = true;
  }
  data.recent = {
    updatedAt: new Date().toISOString(),
    windowHours: hours,
    requestedHours: windowHours,
    fallback,
    ids: list.slice(0, 12).map((v) => v.id),
  };
}

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
function chooseDaily() {
  const safe = data.videos.filter((v) => v.kid_safe === true && v.logged_out_play?.ok !== false);
  safe.sort(compareDaily);
  if (safe[0]) data.daily = { date: today, id: safe[0].id, reason: 'Vidéo la plus drôle parmi les vidéos sûres (note ' + funnyScore(safe[0]) + '/10).' };
  else data.daily = null;
}
chooseDaily();

data.updated = today;

if (doCheck && added.length) {
  const tmp = path.join(root, 'data', '.refresh-new.json');
  fs.writeFileSync(tmp, JSON.stringify({ videos: added.map((id) => known.get(id)) }));
  const out = path.join(root, 'data', '.refresh-check.json');
  const r = spawnSync(process.execPath, [path.join(root, 'tools', 'check-embeds.mjs'), tmp, out], { stdio: 'inherit' });
  if (r.status !== 0) console.error('playback check exited', r.status);
  if (fs.existsSync(out)) {
    const checked = JSON.parse(fs.readFileSync(out, 'utf8'));
    const fail = new Set(checked.results.filter((x) => !x.played || (x.gate || []).length).map((x) => x.id));
    data.videos = data.videos.filter((v) => !fail.has(v.id));
    for (const v of data.videos) {
      if (added.includes(v.id)) v.logged_out_play = { ok: true, checked: today, profile: 'Chrome neuf, sans connexion X' };
    }
    if (data.recent) data.recent.ids = data.recent.ids.filter((id) => !fail.has(id) && data.videos.some((v) => v.id === id));
  }
  fs.rmSync(tmp, { force: true });
}

if (authorSync) {
  const present = new Set(data.videos.map((v) => v.id));
  if (authorDumpPath) {
    const newIds = incomingPosts.filter((post) => post.authorImport).map((post) => String(post.id));
    const pending = new Set(authorSync.pendingReview || []);
    for (const postId of newIds) {
      if (!present.has(postId) && !authorSkipped.has(postId)) pending.add(postId);
    }
    authorSync.pendingReview = [...pending];

    // Advance only after every page of the incremental search has been supplied.
    const complete = authorPages.length > 0 && !args.includes('--author-partial')
      && !authorPages.some((page, i) => page.meta?.next_token && i === authorPages.length - 1);
    if (complete) {
      let latest = authorSync.lastSeenId || '0';
      for (const postId of newIds) {
        if (/^\d+$/.test(postId) && BigInt(postId) > BigInt(latest)) latest = postId;
      }
      authorSync.lastSeenId = latest;
    } else {
      console.error('Author sync incomplete: lastSeenId unchanged.');
    }
  }
  for (const [postId, reason] of skipped) {
    const post = incomingPosts.find((x) => x.id === postId);
    if (post && String(post.handle).toLowerCase() === 'viramimoza'
        && ['dinosaur', 'suggestive-text', 'unsafe-text'].includes(reason)) recordAuthorSkip(postId, reason);
  }
  for (const postId of added) {
    if (!present.has(postId)) {
      const post = incomingPosts.find((x) => x.id === postId);
      if (post && String(post.handle).toLowerCase() === 'viramimoza') recordAuthorSkip(postId, 'logged-out-playback-failed');
    }
  }
  authorSync.pendingReview = (authorSync.pendingReview || []).filter((id) => !present.has(id) && !authorSkipped.has(id) && !blockedIds.has(String(id)));
}

chooseDaily();

if (!dry) fs.writeFileSync(dataPath, JSON.stringify(data, null, 2) + '\n');
console.log(JSON.stringify({
  added,
  skipped: skipped.length,
  recent: data.recent || null,
  daily: data.daily || null,
  dry,
}, null, 2));
