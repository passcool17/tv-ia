#!/usr/bin/env node
// Apply Pascal's choices from the parent review screen.
// Usage: node tools/import-choices.mjs "<TVIA1:a:...;r:...>" [--dry-run] [--playback checks.json]
// Pascal's approval counts as approval. Blocklisted or previously rejected ids stay out.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { loadReview, readJson } from './review.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const playbackIndex = args.indexOf('--playback');
const code = args.find((a, i) => !a.startsWith('--') && !(playbackIndex >= 0 && i === playbackIndex + 1));

function decodeList(part) {
  if (!part) return [];
  return part.split(',').filter(Boolean).map((token) => {
    if (!/^[0-9a-z]+$/i.test(token)) throw new Error('Code invalide : ' + token);
    return BigInt('0x' + '0') === 0n ? BigInt(parseBase36(token)).toString() : token;
  });
}
function parseBase36(token) {
  let n = 0n;
  for (const ch of token.toLowerCase()) {
    const d = parseInt(ch, 36);
    if (Number.isNaN(d)) throw new Error('Code invalide');
    n = n * 36n + BigInt(d);
  }
  return n;
}

export function parseChoices(text) {
  const raw = String(text || '').trim();
  const m = raw.match(/TVIA1:a:([0-9a-z,]*)(?:;r:([0-9a-z,]*))?/i);
  if (!m) throw new Error('Code attendu : TVIA1:a:<ids>;r:<ids>');
  const approved = decodeList(m[1]);
  const rejected = decodeList(m[2] || '');
  const both = approved.filter((id) => rejected.includes(id));
  if (both.length) throw new Error('Identifiant à la fois approuvé et refusé : ' + both.join(', '));
  return { approved: [...new Set(approved)], rejected: [...new Set(rejected)] };
}

if (!code) {
  console.error('Usage: node tools/import-choices.mjs "<TVIA1:...>" [--dry-run] [--playback checks.json]');
  process.exit(2);
}

try {
  const { approved, rejected } = parseChoices(code);
  const data = readJson(path.join(root, 'data', 'videos.json'));
  const review = loadReview(root);
  const blocked = new Set([
    ...(data.blockedIds || []).map(String),
    ...review.rejected.posts.map((p) => String(p.id)),
    ...(data.rejectedPicks || []).map(String)
  ]);
  for (const sync of Object.values(data.authorSync || {})) {
    for (const item of sync.skipped || []) if (item.id) blocked.add(String(item.id));
  }
  const live = new Set(data.videos.map((v) => String(v.id)));
  const decisions = {};
  const skipped = [];
  for (const id of approved) {
    if (blocked.has(id)) skipped.push({ id, reason: 'blocked' });
    else if (live.has(id)) skipped.push({ id, reason: 'already-live' });
    else decisions[id] = { decision: 'approve', reason: 'Approuvé par Pascal (écran À approuver).' };
  }
  for (const id of rejected) {
    if (blocked.has(id)) skipped.push({ id, reason: 'already-blocked' });
    else decisions[id] = { decision: 'reject', reason: 'Refusé par Pascal (écran À approuver).' };
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-ia-choices-'));
  const file = path.join(tmp, 'choices.json');
  fs.writeFileSync(file, JSON.stringify(decisions));
  const pass = [file];
  if (dry) pass.push('--dry-run');
  if (playbackIndex >= 0) pass.push('--playback', args[playbackIndex + 1]);
  const r = spawnSync(process.execPath, [path.join(root, 'tools', 'approve.mjs'), ...pass], { encoding: 'utf8' });
  fs.rmSync(tmp, { recursive: true, force: true });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  console.log(JSON.stringify({ skipped }, null, 2));
  process.exitCode = r.status || 0;
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
