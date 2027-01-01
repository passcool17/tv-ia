#!/usr/bin/env node
// Refresh data/videos.json from a saved X search dump. No secrets, no network to X API.
// Usage:
//   node tools/refresh.mjs dump.json
//   node tools/refresh.mjs dump.json --since 8h
//   node tools/refresh.mjs dump.json --since 4h --check
//   node tools/refresh.mjs dump.json --since 24h --check --dry-run
import fs from 'fs';
import os from 'os';
import { heuristicFunny, isMusicContent, funnyScore, compareRefresh, compareDaily, isFeaturedAuthor, priorityDiff, setReferenceProfile, similarityScore, compareRecent } from '../js/ranking.js';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { loadQARejections, finishQACheck, assertQARejections, cleanQAData, saveQARemoved } from './review.mjs';
import {
  AUTHORS, authorOf, loadReview, saveReview, lockReview, writeJson,
  BAD, SUGGESTIVE, isDinosaur, reviewReason, isAlcohol, isTurkishVulgar, subjectReason, frenchTitle, missingFrenchTitle
} from './review.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataPath = path.join(root, 'data', 'videos.json');
const referencePath = path.join(root, 'data', 'reference-picks.json');
const reference = fs.existsSync(referencePath) ? JSON.parse(fs.readFileSync(referencePath, 'utf8')) : null;
if (reference) setReferenceProfile(reference);
const args = process.argv.slice(2);
const optionValues = new Set(['--since', '--author-dump', '--backfill-dump', '--pick-dump']);
const dumpPath = args.find((a, i) => !a.startsWith('--') && !optionValues.has(args[i - 1]));
function optionPaths(name) {
  const out = [];
  args.forEach((a, i) => {
    if (a === name) {
      if (!args[i + 1] || args[i + 1].startsWith('--')) {
        console.error(name + ' requires a file');
        process.exit(2);
      }
      out.push(args[i + 1]);
    }
  });
  return out;
}
const authorDumpPaths = optionPaths('--author-dump');
const backfillDumpPaths = optionPaths('--backfill-dump');
const pickDumpPaths = optionPaths('--pick-dump');
const sinceArg = args.includes('--since') ? args[args.indexOf('--since') + 1] : null;
const doCheck = args.includes('--check');
const dry = args.includes('--dry-run');

function authorQueries(account) {
  const initial = fs.existsSync(dataPath) ? JSON.parse(fs.readFileSync(dataPath, 'utf8')) : {};
  const sync = initial.authorSync?.[account.key] || {};
  const review = loadReview(root);
  return {
    query: 'from:' + account.handle + ' has:videos -is:retweet',
    sort_order: 'recency',
    since_id: sync.lastSeenId || null,
    paginateAll: true,
    timeWindowHours: null,
    backfill: sync.backfillComplete ? null : { until_id: sync.backfillUntilId || null },
    pendingReview: review.pending.posts.filter((p) => authorOf(p.author)?.key === account.key).length
      + (sync.pendingReview || []).filter((id) => !review.pending.posts.some((p) => p.id === id)).length
  };
}

if (args.includes('--print-queries')) {
  const queries = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'search-queries.json'), 'utf8'));
  queries.authorPriority = Object.fromEntries(AUTHORS.map((a) => [a.key, authorQueries(a)]));
  if (reference) queries.referenceSimilar = { timeWindowHours: 4, search_keywords: reference.search_keywords };
  console.log(JSON.stringify(queries, null, 2));
  process.exit(0);
}

if (!dumpPath) {
  console.error('Usage: node tools/refresh.mjs <dump.json> [--since 4h|8h|24h] [--check] [--dry-run]');
  process.exit(2);
}

const isSuggestive = (...values) => values.some((v) => SUGGESTIVE.test(String(v || '').normalize('NFKC')));


const AI = /(made with ai|ai[- ]generated|#aivideo|#aianimation|grok imagine|\bsora\b|\bveo\b|kling|hailuo|runway|seedance|higgsfield|latent creations|\bai\b|\bia\b)/i;

function pagesOf(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(raw) ? raw : [raw];
}

function loadDump(file) {
  const dumps = pagesOf(file);
  const posts = [];
  for (const d of dumps) {
    const users = Object.fromEntries((d.includes?.users || []).map((u) => [u.id, u]));
    const media = Object.fromEntries((d.includes?.media || []).map((m) => [m.media_key, m]));
    for (const p of d.data || []) {
      const vids = (p.attachments?.media_keys || []).map((k) => media[k]).filter((m) => m && m.type === 'video');
      if (!vids.length) continue;
      const u = users[p.author_id] || {};
      const attached = (p.attachments?.media_keys || []).map((k) => media[k]).filter(Boolean);
      const hashtags = [
        ...(p.entities?.hashtags || []).map((h) => h.tag),
        ...(p.note_tweet?.entities?.hashtags || []).map((h) => h.tag),
        ...(Array.isArray(p.hashtags) ? p.hashtags : [])
      ];
      posts.push({
        id: String(p.id),
        handle: u.username || '',
        name: u.name || u.username || '',
        text: (p.note_tweet?.text || p.text || '').replace(/https:\/\/t\.co\/\S+/g, '').replace(/\s+/g, ' ').trim(),
        likes: p.public_metrics?.like_count ?? 0,
        views: vids[0].public_metrics?.view_count ?? 0,
        duration_s: vids[0].duration_ms ? Math.round(vids[0].duration_ms / 1000) : null,
        created_at: p.created_at || null,
        lang: p.lang || null,
        sensitive: !!p.possibly_sensitive,
        check_fields: [
          p.alt, p.alt_text,
          ...attached.flatMap((m) => [m.alt_text, m.alt, m.description]),
          ...hashtags.map((h) => '#' + h)
        ].filter((x) => typeof x === 'string' && x),
        media: attached.map((m) => ({
          media_key: m.media_key,
          type: m.type,
          preview_image_url: m.preview_image_url || (m.type === 'photo' ? m.url : null) || null,
          url: m.url || null,
          width: m.width || null,
          height: m.height || null,
          duration_ms: m.duration_ms || null,
          variants: m.variants || [],
          thumbnails: [
            m.preview_image_url, m.thumbnail_url, m.type === 'photo' ? m.url : null,
            ...(Array.isArray(m.thumbnails) ? m.thumbnails : []),
            ...(m.variants || []).flatMap((v) => [
              v.thumbnail_url, v.preview_image_url,
              String(v.content_type || '').startsWith('image/') ? v.url : null
            ])
          ].map((x) => typeof x === 'string' ? x : x?.url).filter((x) => typeof x === 'string' && x)
        })),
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
if (!dry) lockReview(root);
const review = loadReview(root);
const rejectedIds = new Set([
  ...(data.blockedIds || []).map(String),
  ...review.rejected.posts.map((p) => String(p.id)),
  ...(data.rejectedPicks || []).map(String)
]);
for (const sync of Object.values(data.authorSync || {})) {
  for (const item of sync.skipped || []) if (item.id) rejectedIds.add(String(item.id));
}
const qa = loadQARejections(root);
for (const id of qa.rejected.keys()) rejectedIds.add(id);
{
  const removed = new Set(data.videos.map(v => String(v.id)).filter(id => qa.rejected.has(id)));
  if (removed.size) {
    data.videos = data.videos.filter(v => !removed.has(String(v.id)));
  }
  // Clean the in-memory catalog before writing it; finishQACheck archives removed public entries.
}

const authorBatches = authorDumpPaths.map((file) => ({ file, pages: pagesOf(file), backfill: false }));
const backfillBatches = backfillDumpPaths.map((file) => ({ file, pages: pagesOf(file), backfill: true }));
const pickSettings = new Map();
const pickedPosts = [];
for (const file of pickDumpPaths) {
  for (const page of pagesOf(file)) {
    for (const [id, settings] of Object.entries(page.picks || {})) pickSettings.set(String(id), settings || {});
  }
  for (const post of loadDump(file)) {
    if (pickSettings.has(post.id) && !pickedPosts.some((p) => p.id === post.id)) {
      pickedPosts.push({ ...post, pick: true });
    }
  }
}
// Explicit picks take precedence over duplicate copies from ordinary searches.
const incomingPosts = [
  ...pickedPosts,
  ...[
    ...loadDump(dumpPath),
    ...[...authorBatches, ...backfillBatches].flatMap(({ file }) =>
      loadDump(file).filter((post) => authorOf(post.handle)).map((post) => ({ ...post, authorImport: true, category: 'chats' })))
  ].filter((post) => !pickSettings.has(post.id))
];

function syncFor(handle) {
  const account = authorOf(handle);
  if (!account) return null;
  data.authorSync ||= {};
  data.authorSync[account.key] ||= { lastSeenId: null, backfillUntilId: null, backfillComplete: false, skipped: [] };
  return data.authorSync[account.key];
}
function recordAuthorSkip(postId, reason, handle) {
  if (reason === 'dinosaur') reason = 'excluded-content';
  if (!handle) handle = incomingPosts.find((p) => p.id === postId)?.handle;
  const sync = syncFor(handle);
  if (!sync) {
    if (pickSettings.has(String(postId)) || review.pending.posts.some((p) => String(p.id) === String(postId) && p.pascalPick)) {
      if (!review.rejected.posts.some((p) => String(p.id) === String(postId))) {
        review.rejected.posts.push({ id: String(postId), author: handle, reason, rejectedAt: new Date().toISOString() });
      }
      rejectedIds.add(String(postId));
      review.pending.posts = review.pending.posts.filter((p) => String(p.id) !== String(postId));
    }
    return;
  }
  sync.skipped ||= [];
  if (!sync.skipped.some((x) => String(x.id) === String(postId))) sync.skipped.push({ id: postId, reason });
  rejectedIds.add(String(postId));
  if (sync.pendingReview) sync.pendingReview = sync.pendingReview.filter((id) => id !== postId);
  review.pending.posts = review.pending.posts.filter((p) => p.id !== postId);
}
const incomingDinos = new Set(incomingPosts.filter((p) => p.dino).map((p) => p.id));
const removedExisting = data.videos.filter((v) =>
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
// A private rejection also applies if an earlier approval was interrupted.
{
  const privateRejected = new Set([
    ...(data.blockedIds || []).map(String),
    ...review.rejected.posts.map((p) => String(p.id)),
    ...(data.rejectedPicks || []).map(String),
    ...qa.rejected.keys()
  ]);
  if (data.videos.some((v) => privateRejected.has(String(v.id)))) {
    data.videos = data.videos.filter((v) => !privateRejected.has(String(v.id)));
    if (data.recent?.ids) data.recent.ids = data.recent.ids.filter((id) => !privateRejected.has(String(id)));
    for (const c of data.channels || []) {
      if (Array.isArray(c.ids)) c.ids = c.ids.filter((id) => !privateRejected.has(String(id)));
      if (Array.isArray(c.videos)) c.videos = c.videos.filter((id) => !privateRejected.has(String(id)));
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
const queued = [];
const skipped = [];
const pendingIds = new Set(review.pending.posts.map((p) => String(p.id)));

// Reapply current filters to posts that are still waiting for visual review.
for (const entry of [...review.pending.posts]) {
  const reason = reviewReason(entry);
  if (reason) {
    skipped.push([entry.id, reason]);
    recordAuthorSkip(entry.id, reason, entry.author);
    pendingIds.delete(entry.id);
  }
}
review.pending.posts = review.pending.posts.filter((p) => qa.awaiting.has(String(p.id)) || (!known.has(p.id) && !rejectedIds.has(String(p.id))));

const CHANNEL_NAMES = {
  chats: 'Chats drôles', animaux: 'Animaux', bebes: 'Bébés animaux',
  cinema: 'Cinéma', espace: 'Espace', absurde: 'Absurde', musique: 'Musique & danse'
};
function markPick(entry, p) {
  const settings = pickSettings.get(String(p.id)) || {};
  const previous = entry.pascalPick ? entry.suggested_channel : null;
  const channel = settings.channel || reference?.picks?.find((x) => String(x.id) === String(p.id))?.suggested_channel || previous
    || (/猫|ネコ|ねこ|🐾|🐱|🐈|😸|🐱|(?<![a-z])(?:cats?|kittens?|chats?|chatons?|kedi|kediler)(?![a-z])/iu.test(p.text + ' ' + p.handle + ' ' + p.name)
      ? 'chats' : guessCategory(p.text));
  if (!Object.hasOwn(CHANNEL_NAMES, channel)) throw new Error('Unknown channel: ' + channel);
  entry.pascalPick = true;
  entry.review_group = 'Choix de Pascal';
  entry.suggested_channel = channel;
  entry.suggested_channel_name = CHANNEL_NAMES[channel];
  entry.suggested_rank = 'Juste après la vidéo épinglée, avant les trois comptes prioritaires';
  entry.pickedAt ||= refreshTime;
  entry.pickOrder ??= [...pickSettings.keys()].indexOf(String(p.id));
  entry.video.category = channel;
  entry.video.pascalPick = true;
  entry.video.funny = 9;
  entry.video.funnySource = 'manual';
  entry.video.ai_evidence = 'Post individuel choisi par Pascal. Revue enfant à faire avant publication.';
}

for (const p of incoming) {
  const featured = Boolean(authorOf(p.handle) || p.pick);
  if (p.dino || (featured && isDinosaur(p.text, ...p.check_fields, p.name, p.handle))) {
    skipped.push([p.id, 'dinosaur']);
    if (featured) recordAuthorSkip(p.id, 'dinosaur', p.handle);
    continue;
  }
  if (qa.rejected.has(String(p.id))) {
    skipped.push([p.id, 'previously-skipped']);
    continue;
  }
  if (rejectedIds.has(p.id) && (featured || review.rejected.posts.some((r) => String(r.id) === p.id)
      || (data.rejectedPicks || []).map(String).includes(String(p.id))
      || (data.blockedIds || []).map(String).includes(String(p.id)))) {
    skipped.push([p.id, 'previously-skipped']);
    continue;
  }
  if (known.has(p.id)) continue;
  const inferred = featured ? null : guessCategory(p.text);
  const subject = subjectReason(featured ? p : {
    ...p,
    category: p.category || (inferred !== 'absurde' ? inferred : null)
  });
  if (subject) {
    skipped.push([p.id, subject]);
    if (featured) recordAuthorSkip(p.id, subject, p.handle);
    continue;
  }
  if (isTurkishVulgar(p.text, ...p.check_fields, p.name, p.handle)) {
    skipped.push([p.id, 'unsafe-text']);
    if (featured) recordAuthorSkip(p.id, 'unsafe-text', p.handle);
    continue;
  }
  // A general search must not publish a post that is already waiting for visual review.
  if (!featured && (pendingIds.has(String(p.id)) || reference?.picks?.some((x) => String(x.id) === String(p.id)))) {
    skipped.push([p.id, 'awaiting-visual-review']);
    continue;
  }
  if (featured) {
    const reason = reviewReason(p);
    if (reason) {
      skipped.push([p.id, reason]);
      recordAuthorSkip(p.id, reason, p.handle);
      continue;
    }
    if (pendingIds.has(p.id)) {
      const existing = review.pending.posts.find((x) => String(x.id) === String(p.id));
      if (p.pick && existing && !existing.pascalPick) markPick(existing, p);
      else if (p.pick && existing && pickSettings.get(p.id)?.channel) markPick(existing, p);
      continue;
    }
  } else {
    if (isSuggestive(p.text, p.name, p.handle)) { skipped.push([p.id, 'suggestive-text']); continue; }
    if (p.sensitive || BAD.test(p.text) || BAD.test(p.name)) { skipped.push([p.id, 'unsafe-text']); continue; }
    if (isAlcohol(p.text, ...p.check_fields, p.name)) { skipped.push([p.id, 'alcohol-text']); continue; }
    const m = p.media.find((x) => x.type === 'video');
    const score = similarityScore({ text: p.text, author_handle: p.handle, check_fields: p.check_fields,
      duration_s: p.duration_s, mediaRatio: m?.width && m?.height ? m.width / m.height : null });
    const similar = score >= (reference?.threshold ?? 7);
    if (p.lang && !['en', 'fr', 'zxx', 'und', 'qme', 'qht'].includes(p.lang) && !similar) { skipped.push([p.id, 'lang ' + p.lang]); continue; }
    if (similar) {
      const reason = reviewReason(p);
      if (reason) { skipped.push([p.id, reason]); continue; }
    }
    const multilingualAI = /yapay zeka|人工知能|生成AI|AI動画|inteligencia artificial|intelligenza artificiale|人工智能|KI[- ]?(?:Katze|Video)/iu.test(p.text);
    if (!AI.test(p.text) && !AI.test(p.name) && !p.reviewedAI && !(similar && multilingualAI)) { skipped.push([p.id, 'not-clearly-ai']); continue; }
  }
  const v = {
    id: p.id,
    url: 'https://x.com/' + p.handle + '/status/' + p.id,
    author_handle: p.handle,
    author_name: p.name,
    text: Array.from(p.text).slice(0, 140).join(''),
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
  const styleMedia = p.media.find((m) => m.type === 'video');
  if (styleMedia?.width && styleMedia?.height) v.mediaRatio = Number((styleMedia.width / styleMedia.height).toFixed(4));
  v.similarity = similarityScore({ ...v, text: p.text, check_fields: p.check_fields });
  if (p.check_fields.length && similarityScore(v) !== v.similarity) v.styleFields = p.check_fields;
  v.similarToPicks = v.similarity >= (reference?.threshold ?? 7);
  if (!featured && v.similarToPicks && !p.category) v.category = 'chats';
  if (typeof p.funnyOverride === 'number' && Number.isFinite(p.funnyOverride)) {
    v.funnyOverride = Math.max(0, Math.min(10, p.funnyOverride));
  }
  if (featured || v.similarToPicks) {
    const firstVideo = p.media.find((m) => m.type === 'video');
    if (firstVideo?.width && firstVideo?.height) v.mediaRatio = Number((firstVideo.width / firstVideo.height).toFixed(4));
    const thumbnails = [...new Set(p.media.flatMap((m) => m.thumbnails))];
    review.pending.posts.push({
      id: p.id,
      author: p.handle,
      author_name: p.name,
      url: v.url,
      caption: p.text,
      preview_image_url: firstVideo?.preview_image_url || thumbnails[0] || null,
      media_thumbnails: thumbnails,
      media: p.media,
      check_fields: p.check_fields.filter((x) => x !== undefined),
      sensitive: p.sensitive,
      queuedAt: refreshTime,
      video: v
    });
    v.title_fr = v.title_fr || frenchTitle(p.text, v.category);
    if (p.pick) markPick(review.pending.posts[review.pending.posts.length - 1], p);
    pendingIds.add(p.id);
    queued.push(p.id);
    syncFor(p.handle);
    for (const sync of Object.values(data.authorSync || {})) {
      if (sync.pendingReview) sync.pendingReview = sync.pendingReview.filter((id) => id !== p.id);
    }
    continue;
  }
  v.title_fr = frenchTitle(p.text, v.category);
  known.set(p.id, v);
  data.videos.push(v);
  added.push(v.id);
}

for (const v of data.videos) {
  if (typeof v.title_fr !== 'string' || !v.title_fr.trim()) v.title_fr = frenchTitle(v.text, v.category);
}
if (data.videos.some(missingFrenchTitle) || queued.some(id => {
  const p = review.pending.posts.find(x => String(x.id) === String(id));
  return p && missingFrenchTitle(p.video);
})) {
  console.error('Titre français manquant ou de plus de 50 caractères.');
  process.exit(1);
}
for (const v of data.videos) {
  if (v.pascalPick === true) v.topPick = true;
  delete v.pascalPick;
  if (reference) {
    v.similarity = similarityScore(v.sourceRatio ? { ...v, mediaRatio: v.sourceRatio } : v);
    v.similarToPicks = v.similarity >= (reference.threshold ?? 7);
  }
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
    .sort(compareRecent);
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

function idCompare(a, b) {
  return BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0;
}
for (const batch of [...authorBatches, ...backfillBatches]) {
  const posts = loadDump(batch.file).filter((p) => authorOf(p.handle));
  const accounts = new Map();
  for (const p of posts) accounts.set(authorOf(p.handle).key, authorOf(p.handle));
  for (const page of batch.pages) {
    const account = authorOf(page.author || page.author_handle);
    if (account) accounts.set(account.key, account);
  }
  for (const account of accounts.values()) {
    const sync = syncFor(account.handle);
    const ids = posts.filter((p) => authorOf(p.handle)?.key === account.key)
      .map((p) => String(p.id)).filter((id) => /^\d+$/.test(id)).sort(idCompare);
    if (batch.backfill) {
      if (ids.length && (!sync.backfillUntilId || idCompare(ids[0], String(sync.backfillUntilId)) < 0)) {
        sync.backfillUntilId = ids[0];
      }
      for (const page of batch.pages) {
        if (page.backfillComplete === true && authorOf(page.author)?.key === account.key) sync.backfillComplete = true;
      }
      continue;
    }
    const pages = batch.pages.filter((page) => {
      const explicit = authorOf(page.author || page.author_handle);
      if (explicit) return explicit.key === account.key;
      const users = Object.fromEntries((page.includes?.users || []).map((u) => [u.id, u]));
      if ((page.data || []).length) {
        return page.data.some((p) => authorOf(users[p.author_id]?.username)?.key === account.key);
      }
      return accounts.size === 1;
    });
    const last = pages[pages.length - 1];
    const complete = pages.length > 0 && !args.includes('--author-partial') && !last?.meta?.next_token;
    // First import: remember where the collected history stops.
    if (!sync.lastSeenId && !sync.backfillUntilId && ids.length) sync.backfillUntilId = ids[0];
    if (complete) {
      let latest = sync.lastSeenId || '0';
      if (ids.length && idCompare(ids[ids.length - 1], String(latest)) > 0) latest = ids[ids.length - 1];
      sync.lastSeenId = latest;
    } else {
      console.error('Author sync incomplete for @' + account.handle + ': lastSeenId unchanged.');
    }
  }
}

chooseDaily();

{
  const removedQA = [];
  const cleanedQA = cleanQAData(data, qa, removedQA);
  if (removedQA.length) {
    if (!dry) saveQARemoved(root, removedQA);
    for (const key of Object.keys(data)) delete data[key];
    Object.assign(data, cleanedQA);
  }
}
if (!dry) finishQACheck(root);

if (!dry) {
  if (args.includes('--private-picks')) {
    // Individual choices remain entirely private until visual approval.
    for (const [id, reason] of skipped) {
      if (!pickSettings.has(String(id)) || reason === 'previously-skipped') continue;
      if (!review.rejected.posts.some((p) => String(p.id) === String(id))) {
        const p = incomingPosts.find((x) => String(x.id) === String(id));
        review.rejected.posts.push({
          id: String(id), author: p?.handle || '',
          reason: reason === 'dinosaur' ? 'excluded-content' : reason,
          rejectedAt: new Date().toISOString()
        });
      }
    }
    saveReview(review);
  } else {
    // Save the private queue before advancing public cursors.
    saveReview(review);
    writeJson(dataPath, data);
  }
}
// Every import prepares visual frames for newly queued posts.
// Tests and isolated checkouts can choose a separate private review directory.
const sharedCheckout = path.dirname(root) === '/workspace/apps' && /^tv-ia(?:-\d+)?$/.test(path.basename(root));
const automaticPack = (sharedCheckout && !process.env.TV_IA_PENDING_DIR) || Boolean(process.env.TV_IA_REVIEW_DIR);
if (!dry && !args.includes('--private-picks') && !args.includes('--no-review-pack')
    && queued.length && (automaticPack || args.includes('--review-pack'))) {
  const packTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-ia-import-pack-'));
  try {
    const idsFile = path.join(packTmp, 'ids.json');
    fs.writeFileSync(idsFile, JSON.stringify(queued));
    const packArgs = [path.join(root, 'tools', 'review-pack.mjs'), '--ids-file', idsFile];
    const target = process.env.TV_IA_REVIEW_DIR || (!sharedCheckout ? path.join(review.dir, 'packs') : null);
    if (target) packArgs.push('--out', target);
    if (process.env.TV_IA_REVIEW_CACHE) packArgs.push('--cache', process.env.TV_IA_REVIEW_CACHE);
    const r = spawnSync(process.execPath, packArgs, { encoding: 'utf8', env: process.env, maxBuffer: 20 * 1024 * 1024 });
    if (r.status !== 0) console.error('Review pack failed: ' + (r.stderr || r.stdout || (r.error && r.error.message) || 'unknown error'));
    else console.error(r.stdout.trim());
  } finally {
    fs.rmSync(packTmp, { recursive: true, force: true });
  }
}

if (dry) finishQACheck(root, { dry: true });
else assertQARejections(root);

console.log(JSON.stringify({
  added,
  queued,
  skipped: skipped.length,
  recent: data.recent || null,
  daily: data.daily || null,
  dry,
}, null, 2));
