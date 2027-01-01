import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prove = process.argv.includes('--prove-fail');
const ids = ['990000000000000105', '990000000000000106'];
let n = 0, failed = 0;
const ok = (c, m) => { n++; if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const old = f => {
  const r = spawnSync('git', ['-C', root, 'show', 'd3f780d:' + f], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout;
};
const source = f => prove ? old(f) : fs.readFileSync(path.join(root, f), 'utf8');
const data = JSON.parse(source('data/videos.json'));
const previous = JSON.parse(old('data/videos.json'));
const sw = source('sw.js').match(/const VERSION = ['"]([^'"]+)/)?.[1];
ok(data.version === sw, 'version des données identique à celle de l’app');
ok((data.blockedIds || []).length > 0, 'liste de blocage permanente présente');
const blockedSet = new Set((data.blockedIds || []).map(String));
ok(!data.videos.some(v => blockedSet.has(String(v.id))), 'toutes les vidéos bloquées absentes des vidéos publiées');
ok(![data.daily, data.recent, data.channels].some(x => (data.blockedIds || []).some(id => JSON.stringify(x || null).includes(String(id)))), 'aucune sélection ne contient une vidéo bloquée');
// Neutral fixtures: add fake blocked videos only to this in-memory test run.
const fakeVideo = id => {
  const v = structuredClone(data.videos.find(x => x.category === 'chats') || data.videos[0]);
  delete v.leadPick;
  return { ...v, id, url: 'https://x.com/i/status/' + id, pinned: false, topPick: false, pascalPick: false };
};
data.blockedIds = [...(data.blockedIds || []), ...ids];
const fakePrevious = ids.map(fakeVideo);
for (const id of ids) {
  ok(!data.videos.some(v => v.id === id), id + ' absent des vidéos');
  ok((data.blockedIds || []).includes(id), id + ' bloqué définitivement');
}
ok(![data.daily, data.recent, data.channels].some(x => ids.some(id => JSON.stringify(x || null).includes(id))), 'aucune sélection ne contient les vidéos retirées');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-ia-blocked-'));
try {
  for (const d of ['tools', 'data', 'js']) fs.mkdirSync(path.join(tmp, d));
  fs.writeFileSync(path.join(tmp, 'tools/refresh.mjs'), source('tools/refresh.mjs'));
  fs.writeFileSync(path.join(tmp, 'js/ranking.js'), source('js/ranking.js'));
  if (!prove) {
    fs.copyFileSync(path.join(root, 'tools/review.mjs'), path.join(tmp, 'tools/review.mjs'));
  }
  const control = '830001';
  const fixture = structuredClone(data);
  // Simulate an import without the older per-author skip list.
  if (fixture.authorSync?.viramimoza) {
    fixture.authorSync.viramimoza.skipped = (fixture.authorSync.viramimoza.skipped || []).filter(x => !ids.includes(x.id));
    fixture.authorSync.viramimoza.pendingReview = [];
  }
  for (const mode of ['search', 'author', 'existing']) {
    const f = structuredClone(fixture);
    if (mode === 'existing') {
      f.videos.push(fakePrevious[0]);
      f.daily = { date: f.daily?.date, id: ids[0] };
      f.recent.ids.push(ids[0]);
    }
    fs.writeFileSync(path.join(tmp, 'data/videos.json'), JSON.stringify(f));
    const handle = mode === 'author' ? 'viramimoza' : 'anotherauthor';
    const all = [...ids, control];
    const dump = {
      data: all.map(id => ({ id, author_id: 'u', lang: 'en', text: id === control && mode !== 'author' ? 'Made with AI. Funny dog' : 'Made with AI. Funny cat', category: 'chats', created_at: new Date().toISOString(), attachments: { media_keys: ['m' + id] }, public_metrics: { like_count: 99999 } })),
      includes: { users: [{ id: 'u', username: handle, name: handle }], media: all.map(id => ({ media_key: 'm' + id, type: 'video', duration_ms: 10000 })) }
    };
    // Input dumps are private and must stay outside the published directory.
    const inputDir = path.join(tmp + '-pending', mode + '-input');
    fs.mkdirSync(inputDir, { recursive: true });
    const file = path.join(inputDir, 'dump.json');
    fs.writeFileSync(file, JSON.stringify(mode === 'author' ? { data: [] } : dump));
    const authorFile = path.join(inputDir, 'author.json');
    fs.writeFileSync(authorFile, JSON.stringify(dump));
    const r = spawnSync(process.execPath, [path.join(tmp, 'tools/refresh.mjs'), file, '--since', '8h', ...(mode === 'author' ? ['--author-dump', authorFile] : [])], { encoding: 'utf8', env: { ...process.env, TV_IA_PENDING_DIR: path.join(tmp + '-pending', mode) } });
    ok(r.status === 0, mode + ' : rafraîchissement réussi ' + (r.status ? r.stderr : ''));
    const out = JSON.parse(fs.readFileSync(path.join(tmp, 'data/videos.json'), 'utf8'));
    const privateFile = path.join(tmp + '-pending', mode, 'data', 'pending.json');
    const queued = fs.existsSync(privateFile) ? JSON.parse(fs.readFileSync(privateFile, 'utf8')).posts : [];
    ok(!out.videos.some(v => ids.includes(v.id)) && !queued.some(v => ids.includes(v.id)), mode + ' : vidéos bloquées absentes');
    ok(out.videos.some(v => v.id === control) || (mode === 'author' && queued.some(v => v.id === control)), mode + ' : vidéo normale ajoutée');
    if (mode === 'existing') ok(!JSON.stringify([out.daily, out.recent, out.channels]).includes(ids[0]), 'vidéo bloquée retirée des sélections');
    if (mode === 'author') ok(!(out.authorSync?.viramimoza?.pendingReview || []).some(id => ids.includes(id)), 'vidéos bloquées absentes de la file');
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.rmSync(tmp + '-pending', { recursive: true, force: true });
}
console.log((n - failed) + '/' + n + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
