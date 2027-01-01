#!/usr/bin/env node
// Apply visual QA decisions. Usage: node tools/approve.mjs <approvals.json> [--dry-run] [--playback checks.json]
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { authorOf, loadReview, saveReview, lockReview, readJson, writeJson, reviewReason, PINNED_ID, frenchTitle, missingFrenchTitle } from './review.mjs';
import { loadQARejections, finishQACheck } from './review.mjs';
import { compareRefresh, compareDaily, funnyScore, compareRecent, setReferenceProfile, similarityScore } from '../js/ranking.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataPath = path.join(root, 'data', 'videos.json');
const referencePath = path.join(root, 'data', 'reference-picks.json');
if (fs.existsSync(referencePath)) setReferenceProfile(readJson(referencePath));
const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const playbackIndex = args.indexOf('--playback');
const playbackFile = playbackIndex >= 0 ? args[playbackIndex + 1] : null;
const input = args.find((a, i) => !a.startsWith('--') && !(playbackIndex >= 0 && i === playbackIndex + 1));

if (!input || (playbackIndex >= 0 && (!playbackFile || playbackFile.startsWith('--')))) {
  console.error('Usage: node tools/approve.mjs <approvals.json> [--dry-run] [--playback checks.json]');
  process.exit(2);
}

function parseDecisions(raw) {
  const entries = [];
  const add = (id, value) => {
    let decision, reason = '';
    if (value === null || value === '' || value === undefined) { decision = null; }
    else if (typeof value === 'string') decision = value;
    else if (typeof value === 'object' && !Array.isArray(value)) {
      decision = value.decision ?? value.status ?? null;
      reason = value.reason ?? '';
    } else throw new Error('Invalid decision for ' + id);
    if (decision === '' || decision === 'pending' || decision === 'approve|reject') decision = null;
    if (decision !== null && decision !== 'approve' && decision !== 'reject') {
      throw new Error('Invalid decision for ' + id + ': use approve or reject');
    }
    if (!/^\d+$/.test(String(id))) throw new Error('Invalid video id: ' + id);
    if (typeof reason !== 'string') throw new Error('Invalid reason for ' + id);
    entries.push({ id: String(id), decision, reason });
  };
  if (Array.isArray(raw)) {
    for (const item of raw) add(item.id, item);
  } else if (raw && Array.isArray(raw.decisions)) {
    for (const item of raw.decisions) add(item.id, item);
  } else if (raw && typeof raw === 'object') {
    const source = raw.decisions && typeof raw.decisions === 'object' ? raw.decisions : raw;
    for (const [id, value] of Object.entries(source)) add(id, value);
  } else throw new Error('Invalid approvals file');

  const seen = new Map();
  for (const e of entries) {
    if (seen.has(e.id) && seen.get(e.id).decision !== e.decision) throw new Error('Conflicting decisions for ' + e.id);
    seen.set(e.id, e);
  }
  return [...seen.values()];
}

try {
  const decisions = parseDecisions(readJson(path.resolve(input)));
  if (!dry) lockReview(root);
  const data = readJson(dataPath);
  const review = loadReview(root);
  const pending = new Map(review.pending.posts.map((p) => [String(p.id), p]));
  const rejected = new Map(review.rejected.posts.map((p) => [String(p.id), p]));
  const skipped = new Set([...Object.values(data.authorSync || {}).flatMap((s) => (s.skipped || []).map((x) => String(x.id))), ...(data.rejectedPicks || []).map(String), ...(data.blockedIds || []).map(String)]);
  const now = new Date().toISOString();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(new Date());
  const result = { approved: [], rejected: [], unchanged: [], blocked: [], dry };

  const qaInitial = loadQARejections(root, decisions);
  const candidates = [];
  const toReject = [];
  // Validate the whole file before changing anything.
  for (const d of decisions) {
    if (!d.decision) continue;
    const p = pending.get(d.id);
    const live = data.videos.find((v) => String(v.id) === d.id);
    const wasRejected = rejected.has(d.id) || skipped.has(d.id) || qaInitial.rejected.has(d.id);
    if (qaInitial.awaiting.has(d.id)) {
      // Pascal has not decided: leave the private entry untouched and do not block publicly.
      if (d.decision === 'approve') result.blocked.push({ id: d.id, reason: 'rejected-awaiting-Pascal' });
      else result.unchanged.push(d.id);
      continue;
    }
    if (d.decision === 'reject') {
      if (p || (live && (authorOf(live.author_handle) || live.topPick === true || live.pascalPick === true))) toReject.push({ d, p, live });
      else if (wasRejected) result.unchanged.push(d.id);
      else throw new Error('Unknown pending video: ' + d.id);
    } else {
      if (wasRejected) {
        result.blocked.push({ id: d.id, reason: 'previously-rejected' });
      } else if (p) {
        if (!authorOf(p.author) && p.pascalPick !== true && p.video?.similarToPicks !== true) throw new Error('Unexpected author for ' + d.id);
        const reason = reviewReason(p);
        if (reason) result.blocked.push({ id: d.id, reason });
        else candidates.push({ d, p });
      } else if (live) {
        // Existing live videos are left unchanged.
        result.unchanged.push(d.id);
      } else throw new Error('Unknown pending video: ' + d.id);
    }
  }

  let playback = new Map();
  if (candidates.length) {
    let checked;
    if (playbackFile) checked = readJson(path.resolve(playbackFile));
    else if (!dry) {
      fs.mkdirSync(review.dir, { recursive: true });
      const tmp = fs.mkdtempSync(path.join(review.dir, '.approval-'));
      try {
        const a = path.join(tmp, 'videos.json');
        const b = path.join(tmp, 'checks.json');
        writeJson(a, { videos: candidates.map(({ p }) => ({ id: p.id, url: p.url })) });
        const r = spawnSync(process.execPath, [path.join(root, 'tools', 'check-embeds.mjs'), a, b], { encoding: 'utf8' });
        if (r.stdout) process.stderr.write(r.stdout);
        if (r.stderr) process.stderr.write(r.stderr);
        checked = fs.existsSync(b) ? readJson(b) : { results: [] };
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    } else checked = { results: [] };
    const list = Array.isArray(checked) ? checked : checked.results || [];
    playback = new Map(list.map((x) => [String(x.id), x]));
  }

  const done = new Set();
  for (const { d, p, live } of toReject) {
    const author = p?.author || live?.author_handle;
    const record = { id: d.id, author, reason: d.reason || 'visual-qa-rejected', rejectedAt: now };
    if (!rejected.has(d.id)) {
      review.rejected.posts.push(record);
      rejected.set(d.id, record);
    }
    const account = authorOf(author);
    if (account) {
      data.authorSync ||= {};
      data.authorSync[account.key] ||= { lastSeenId: null, backfillUntilId: null, backfillComplete: false, skipped: [] };
      const sync = data.authorSync[account.key];
      sync.skipped ||= [];
      if (!sync.skipped.some((x) => String(x.id) === d.id)) sync.skipped.push({ id: d.id, reason: 'visual-qa-rejected' });
      if (sync.pendingReview) sync.pendingReview = sync.pendingReview.filter((id) => String(id) !== d.id);
    } else {
      data.rejectedPicks ||= [];
      if (!data.rejectedPicks.includes(d.id)) data.rejectedPicks.push(d.id);
    }
    data.blockedIds ||= [];
    if (!data.blockedIds.map(String).includes(d.id)) data.blockedIds.push(d.id);
    data.videos = data.videos.filter((v) => String(v.id) !== d.id);
    if (data.recent?.ids) data.recent.ids = data.recent.ids.filter((id) => String(id) !== d.id);
    for (const c of data.channels || []) {
      if (Array.isArray(c.ids)) c.ids = c.ids.filter((id) => String(id) !== d.id);
      if (Array.isArray(c.videos)) c.videos = c.videos.filter((id) => String(id) !== d.id);
    }
    done.add(d.id);
    result.rejected.push(d.id);
  }

  for (const { d, p } of candidates) {
    const check = playback.get(d.id);
    const ok = check && (check.played === true || check.ok === true) && !(check.gate || []).length;
    if (!ok) {
      result.blocked.push({ id: d.id, reason: dry && !playbackFile ? 'logged-out-playback-not-checked' : 'logged-out-playback-failed' });
      continue;
    }
    const v = {
      ...p.video,
      id: d.id,
      url: 'https://x.com/' + p.author + '/status/' + d.id,
      author_handle: p.author,
      category: p.pascalPick === true ? (p.suggested_channel || p.video.category || 'chats') : (p.video?.similarToPicks ? p.video.category : 'chats'),
      ...(p.pascalPick === true ? { topPick: true } : {}),
      added: now.slice(0, 10),
      addedAt: now,
      kid_safe: true,
      ai_evidence: 'Vérification visuelle par Testeur QA : contenu adapté aux 13 ans et plus.',
      logged_out_play: { ok: true, checked: today, profile: 'Chrome neuf, sans connexion X' },
      pinned: d.id === PINNED_ID,
      authorPriority: true
    };
    delete v.pascalPick;
    v.similarity = similarityScore({ ...v, text: p.caption, check_fields: p.check_fields });
    delete v.needs_review;
    if (missingFrenchTitle(v)) v.title_fr = frenchTitle(p.caption || v.text, v.category);
    if (missingFrenchTitle(v)) {
      result.blocked.push({ id: d.id, reason: 'missing-french-title' });
      continue;
    }
    if (!data.videos.some((x) => String(x.id) === d.id)) data.videos.push(v);
    const sync = data.authorSync?.[authorOf(p.author)?.key];
    if (sync?.pendingReview) sync.pendingReview = sync.pendingReview.filter((id) => String(id) !== d.id);
    done.add(d.id);
    result.approved.push(d.id);
  }

  if (done.size) {
    review.pending.posts = review.pending.posts.filter((p) => !done.has(String(p.id)));
    data.videos.sort(compareRefresh);
    const safe = data.videos.filter((v) => v.kid_safe === true && v.logged_out_play?.ok !== false);
    if (data.daily && !data.videos.some((v) => String(v.id) === String(data.daily.id))) {
      safe.sort(compareDaily);
      data.daily = safe[0] ? { date: today, id: safe[0].id, reason: 'Vidéo la plus drôle parmi les vidéos sûres (note ' + funnyScore(safe[0]) + '/10).' } : null;
    }
    if (data.recent && Array.isArray(data.recent.ids)) {
      const hours = data.recent.windowHours || 4;
      for (const id of result.approved) {
        const v = data.videos.find((x) => x.id === id);
        if (v?.created_at && Date.now() - Date.parse(v.created_at) <= hours * 3600000 && !data.recent.ids.includes(id)) {
          data.recent.ids.push(id);
        }
      }
      const byId = new Map(data.videos.map((v) => [v.id, v]));
      data.recent.ids = data.recent.ids.filter((id) => byId.has(id));
      data.recent.ids.sort((a, b) => compareRecent(byId.get(a), byId.get(b)));
      data.recent.ids = data.recent.ids.slice(0, 12);
    }
    data.updated = today;
    if (!dry) {
      saveReview(review, { pending: false });
      writeJson(dataPath, data);
      saveReview(review, { rejected: false });
    }
  }
  finishQACheck(root, { dry, extra: decisions });
  console.log(JSON.stringify(result, null, 2));
  if (result.blocked.length && !(dry && !playbackFile && result.blocked.every((b) => b.reason === 'logged-out-playback-not-checked'))) {
    process.exitCode = 1;
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
