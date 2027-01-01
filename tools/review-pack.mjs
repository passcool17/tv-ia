#!/usr/bin/env node
// Build a private visual review pack. Usage:
// node tools/review-pack.mjs [--author viramimoza|KediVeKokteyl|u_kiyonma] [--limit N] [--date YYYY-MM-DD] [--out dir] [--preview-only] [--cache dir]
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { AUTHORS, authorOf, loadReview, isInside } from './review.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const values = (name) => args.flatMap((a, i) => {
  if (a !== name) return [];
  if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error(name + ' requires a value');
  return [args[i + 1]];
});

const review = loadReview(root);
const authors = values('--author').map((a) => {
  const account = authorOf(a);
  if (!account) throw new Error('Unknown priority account: ' + a);
  return account.key;
});
const date = values('--date')[0] || new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(new Date());
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid date');
const out = path.resolve(values('--out')[0] || path.join('/workspace/qa/tv-ia/pending', date));
if (isInside(root, out)) throw new Error('The review pack must be outside the published repository');
const idsFile = values('--ids-file')[0];
const incremental = idsFile !== undefined;
const selectedIds = incremental ? new Set(JSON.parse(fs.readFileSync(idsFile, 'utf8')).map(String)) : null;
const limitText = values('--limit')[0];
const limit = limitText === undefined ? Infinity : Number(limitText);
if (!(limit > 0)) throw new Error('Invalid limit');

const rejected = new Set(review.rejected.posts.map((p) => String(p.id)));
const cat = /猫|ネコ|ねこ|🐾|🐱|🐈|😸|\bcats?\b|kitten|kedi|miyav|pisi/iu;
const rank = (p) => {
  if (p.pascalPick) return -1;
  const i = AUTHORS.findIndex((a) => a.key === authorOf(p.author)?.key);
  return i < 0 ? AUTHORS.length : i;
};
const hint = (p) => cat.test(p.caption || '') ? 0 : 1;
let posts = review.pending.posts.filter((p) => !rejected.has(String(p.id))
  && (!incremental || selectedIds.has(String(p.id)))
  && (!args.includes('--picks') || p.pascalPick)
  && (!authors.length || authors.includes(authorOf(p.author)?.key) || (args.includes('--with-picks') && p.pascalPick)));
posts = [...posts].sort((a, b) => rank(a) - rank(b)
  || (a.pascalPick && b.pascalPick ? String(a.pickedAt || '').localeCompare(String(b.pickedAt || ''))
      || (a.pickOrder ?? 0) - (b.pickOrder ?? 0) : 0)
  || hint(a) - hint(b)
  || (BigInt(a.id) === BigInt(b.id) ? 0 : BigInt(a.id) > BigInt(b.id) ? -1 : 1));
posts = posts.slice(0, limit);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-ia-pack-'));
try {
  const manifest = path.join(tmp, 'manifest.json');
  fs.writeFileSync(manifest, JSON.stringify({
    out, posts, frames: !args.includes('--preview-only'),
    mergePicks: args.includes('--picks') && args.includes('--merge'),
    incremental,
    activeIds: review.pending.posts.filter((p) => !rejected.has(String(p.id))).map((p) => String(p.id)),
    caches: values('--cache').map((p) => path.resolve(p))
  }));
  const r = spawnSync('python3', [path.join(root, 'tools', 'review-pack.py'), manifest], { stdio: 'inherit' });
  if (r.error) throw r.error;
  process.exitCode = r.status ?? 1;
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
