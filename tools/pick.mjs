#!/usr/bin/env node
// Queue individual posts chosen by Pascal, never their whole accounts.
// node tools/pick.mjs <X-url> [more URLs] [--channel chats] [--dump saved.json]
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { loadReview, saveReview, lockReview, readJson, writeJson, missingFrenchTitle, loadQARejections, finishQACheck } from './review.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const channels = ['chats', 'animaux', 'bebes', 'cinema', 'espace', 'absurde', 'musique'];

function parseUrl(value) {
  let u;
  try { u = new URL(value); } catch { throw new Error('URL X invalide : ' + value); }
  if (!['https:', 'http:'].includes(u.protocol)
      || !['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'].includes(u.hostname.toLowerCase())) {
    throw new Error('URL X invalide : ' + value);
  }
  const m = u.pathname.match(/^\/(?:([A-Za-z0-9_]+)|i\/web)\/status\/(\d+)(?:\/(?:video|photo)\/\d+)?\/?$/);
  if (!m) throw new Error('Lien de publication X attendu : ' + value);
  return { id: m[2], author: m[1] || 'i' };
}

async function fetchPublic(item) {
  // Public metadata only. Playback and publication still use the official X embed.
  const response = await fetch('https://api.fxtwitter.com/' + encodeURIComponent(item.author) + '/status/' + item.id, {
    signal: AbortSignal.timeout(20000),
    headers: { 'User-Agent': 'TV-IA/1.2' }
  });
  if (!response.ok) throw new Error('Lecture publique impossible (HTTP ' + response.status + '). Utiliser --dump avec un résultat X enregistré.');
  const payload = await response.json();
  const t = payload.tweet;
  if (!t || String(t.id) !== item.id || !t.author?.screen_name) throw new Error('Publication introuvable : ' + item.id);
  const authorId = String(t.author.id || t.author.screen_name);
  const media = (t.media?.all || t.media?.videos || []).map((m, i) => ({
    media_key: String(m.id || item.id + '-' + i).replace(/\D/g, '') || String(i),
    type: m.type === 'gif' ? 'animated_gif' : m.type,
    preview_image_url: m.thumbnail_url || null,
    url: m.type === 'photo' ? m.url : undefined,
    duration_ms: m.duration ? Math.round(m.duration * 1000) : undefined,
    width: m.width,
    height: m.height,
    alt_text: m.altText || m.alt_text,
    variants: (m.variants || []).map((v) => ({
      url: v.url, content_type: v.content_type, bit_rate: v.bitrate || 0
    })).concat(!m.variants?.length && m.type === 'video' ? [{ url: m.url, content_type: 'video/mp4', bit_rate: 0 }] : [])
  }));
  return {
    data: [{
      id: item.id, author_id: authorId, text: t.text || '', lang: t.lang || null,
      created_at: t.created_timestamp ? new Date(t.created_timestamp * 1000).toISOString() : new Date(t.created_at).toISOString(),
      possibly_sensitive: !!t.possibly_sensitive,
      public_metrics: { like_count: t.likes || 0 },
      entities: { hashtags: [...String(t.text || '').matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => ({ tag: m[1] })) },
      attachments: { media_keys: media.map((m) => m.media_key) }
    }],
    includes: { users: [{ id: authorId, username: t.author.screen_name, name: t.author.name || t.author.screen_name }], media }
  };
}

function run(tool, toolArgs, options = {}) {
  const r = spawnSync(process.execPath, [path.join(root, 'tools', tool), ...toolArgs], {
    encoding: 'utf8', env: process.env, maxBuffer: 20 * 1024 * 1024
  });
  if (r.error) throw r.error;
  if (r.status !== 0 && !options.allowFailure) throw new Error(tool + ' : ' + (r.stderr || r.stdout || 'échec'));
  return r;
}

let tmp;
try {
  const urls = [], dumps = [];
  let channel = null, out = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (['--channel', '--dump', '--out'].includes(a)) {
      const v = args[++i];
      if (!v || v.startsWith('--')) throw new Error(a + ' requiert une valeur');
      if (a === '--channel') channel = v;
      if (a === '--dump') dumps.push(path.resolve(v));
      if (a === '--out') out = path.resolve(v);
    } else if (a.startsWith('--')) throw new Error('Option inconnue : ' + a);
    else urls.push(a);
  }
  if (!urls.length) throw new Error('Usage : node tools/pick.mjs <https://x.com/auteur/status/id> [autres URL] [--channel chats] [--dump résultat.json]');
  if (channel && !channels.includes(channel)) throw new Error('Chaîne inconnue : ' + channel + '. Choix : ' + channels.join(', '));

  const items = [...new Map(urls.map(parseUrl).map((p) => [p.id, p])).values()];
  const saved = dumps.flatMap((f) => {
    const raw = readJson(f);
    return Array.isArray(raw) ? raw : [raw];
  }).map((p) => ({ ...p, data: Array.isArray(p.data) ? p.data : p.data ? [p.data] : [] }));

  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-ia-pick-'));
  const initial = loadReview(root);
  const data = readJson(path.join(root, 'data', 'videos.json'));
  const results = [];
  const pages = [];
  const qa = loadQARejections(root);

  for (const item of items) {
    if (qa.rejected.has(String(item.id))) {
      results.push({ id: item.id, state: 'rejected', reason: qa.awaiting.has(String(item.id)) ? 'rejected-awaiting-Pascal' : 'qa-rejected' });
      continue;
    }
    const rejected = initial.rejected.posts.some((p) => String(p.id) === item.id)
      || (data.rejectedPicks || []).map(String).includes(item.id)
      || (data.blockedIds || []).map(String).includes(item.id)
      || Object.values(data.authorSync || {}).some((s) => (s.skipped || []).some((p) => String(p.id) === item.id));
    if (rejected) { results.push({ id: item.id, state: 'rejected', reason: 'previously-rejected' }); continue; }
    if (data.videos.some((v) => String(v.id) === item.id)) { results.push({ id: item.id, state: 'already-published' }); continue; }
    const existing = initial.pending.posts.find((p) => String(p.id) === item.id);
    let page;
    if (existing) {
      // Reuse the private metadata of a post already waiting for review.
      const media = (existing.media || []).map((m) => ({ ...m }));
      page = {
        data: [{
          id: existing.id, author_id: 'pick', text: existing.caption,
          lang: existing.video?.lang || null, created_at: existing.video?.created_at,
          possibly_sensitive: !!existing.sensitive,
          public_metrics: { like_count: existing.video?.likes || 0 },
          entities: { hashtags: (existing.check_fields || []).filter((x) => x.startsWith('#')).map((x) => ({ tag: x.slice(1) })) },
          alt_text: (existing.check_fields || []).join(' '),
          attachments: { media_keys: media.map((m) => m.media_key) }
        }],
        includes: { users: [{ id: 'pick', username: existing.author, name: existing.author_name || existing.author }], media }
      };
    } else {
      const source = saved.find((p) => p.data.some((x) => String(x.id) === item.id));
      if (source) page = { data: source.data.filter((x) => String(x.id) === item.id), includes: source.includes || {} };
      else if (dumps.length) throw new Error('Publication absente du fichier fourni : ' + item.id);
      else page = await fetchPublic(item);
      page = { ...page, picks: { [item.id]: channel ? { channel } : {} } };
    }
    page.picks = { [item.id]: channel ? { channel } : {} };
    const media = page.includes?.media || [];
    if (!page.data[0]?.attachments?.media_keys?.some((k) => media.some((m) => m.media_key === k && m.type === 'video'))) {
      throw new Error('Cette publication ne contient pas de vidéo native : ' + item.id);
    }
    pages.push(page);
  }

  if (pages.length) {
    const input = path.join(tmp, 'picks.json');
    const empty = path.join(tmp, 'empty.json');
    writeJson(input, pages);
    writeJson(empty, { data: [] });
    run('refresh.mjs', [empty, '--pick-dump', input, '--private-picks']);

    let current = loadReview(root);
    const toCheck = items.map((item) => current.pending.posts.find((p) => String(p.id) === item.id))
      .filter((p) => p && (!p.logged_out_check || !p.logged_out_check.played));
    if (toCheck.length) {
      const a = path.join(tmp, 'check-input.json');
      const b = path.join(tmp, 'check-output.json');
      writeJson(a, { videos: toCheck.map((p) => ({ id: p.id, url: p.url })) });
      run('check-embeds.mjs', [a, b], { allowFailure: true });
      const checked = fs.existsSync(b) ? readJson(b).results || [] : [];
      const release = lockReview(root);
      try {
        current = loadReview(root);
        for (const p of current.pending.posts) {
          if (!toCheck.some((x) => x.id === p.id)) continue;
          const c = checked.find((x) => String(x.id) === String(p.id));
          p.logged_out_check = {
            played: !!(c && c.played && !(c.gate || []).length),
            gate: c?.gate || [],
            checkedAt: new Date().toISOString(),
            ...(c?.error ? { error: c.error } : {})
          };
        }
        saveReview(current, { rejected: false });
      } finally { release(); }
    }
  }

  const final = loadReview(root);
  for (const item of items) {
    const p = final.pending.posts.find((x) => String(x.id) === String(item.id));
    const v = p ? p.video : data.videos.find((x) => String(x.id) === String(item.id));
    if ((p || v) && missingFrenchTitle(v)) throw new Error('Titre français manquant ou de plus de 50 caractères : ' + item.id);
  }
  for (const item of items) {
    if (results.some((r) => r.id === item.id)) continue;
    const p = final.pending.posts.find((x) => String(x.id) === item.id);
    if (p) results.push({
      id: item.id, state: 'pending', group: p.review_group, author: p.author,
      caption: p.caption, suggested_channel: p.suggested_channel_name,
      logged_out_play: p.logged_out_check?.played === true
    });
    else {
      const rejection = final.rejected.posts.find((x) => String(x.id) === item.id);
      results.push({ id: item.id, state: rejection ? 'rejected' : 'not-queued', reason: rejection?.reason });
    }
  }

  {
    const release = lockReview(root);
    try { finishQACheck(root); } finally { release(); }
  }

  const packArgs = ['--picks', '--merge'];
  if (out) packArgs.push('--out', out);
  if (process.env.TV_IA_REVIEW_CACHE) packArgs.push('--cache', process.env.TV_IA_REVIEW_CACHE);
  const pack = run('review-pack.mjs', packArgs);
  console.log(JSON.stringify({ results, pack: JSON.parse(pack.stdout) }, null, 2));
  if (results.some((r) => r.state === 'not-queued' || r.state === 'rejected')) process.exitCode = 1;
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
}
