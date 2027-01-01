// Integration checks for the QA guard in approve, pick and refresh, using an isolated copy.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-ia-guard-'));
const repo = path.join(tmp, 'repo'), priv = path.join(tmp, 'private'), qa = path.join(tmp, 'qa');
const save = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(v, null, 2)); };
const load = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const env = { ...process.env, TV_IA_PENDING_DIR: priv, TV_IA_QA_DIR: qa, TV_IA_REVIEW_DIR: path.join(tmp, 'packs'), TV_IA_REVIEW_CACHE: path.join(tmp, 'cache') };
const run = (script, ...args) => spawnSync(process.execPath, [path.join(repo, script), ...args], { cwd: repo, env, encoding: 'utf8', timeout: 30000 });
const held = '990000000000000001';
const other = '990000000000000002';
const blocked = '990000000000000003';

try {
  for (const d of ['tools', 'js']) fs.cpSync(path.join(root, d), path.join(repo, d), { recursive: true });
  fs.mkdirSync(path.join(repo, 'tests'), { recursive: true });
  fs.copyFileSync(path.join(root, 'tests/approvals-guard.mjs'), path.join(repo, 'tests/approvals-guard.mjs'));
  const catalog = load(path.join(root, 'data/videos.json'));
  const initial = () => structuredClone(catalog);
  const cleanQA = () => save(path.join(qa, 'nested', 'approvals.json'), {
    [held]: { decision: 'reject', reason: 'test' },
    [other]: { decision: 'reject', reason: 'test' },
    [blocked]: { decision: 'reject', reason: 'test' }
  });
  cleanQA();
  const dirty = () => {
    const d = initial();
    d.authorSync.viramimoza.skipped.push({ id: other, reason: 'visual-qa-rejected' });
    d.blockedIds.push(blocked);
    save(path.join(repo, 'data/videos.json'), d);
    save(path.join(repo, 'data/pending-manifest.json'), { items: [[held, 'test'], [other, 'test']] });
    save(path.join(repo, 'data/devine.json'), { videos: [{ id: other, poster: '' }] });
  };
  const privateState = () => ({
    posts: [
      { id: held, author: 'unknown_test_author', video: { ...catalog.videos[0], id: held }, caption: 'A cat', pascalPick: true },
      { id: other, author: 'unknown_test_author', video: { ...catalog.videos[0], id: other }, caption: 'A cat', pascalPick: true }
    ]
  });
  const resetPrivate = () => {
    save(path.join(priv, 'data/pending.json'), privateState());
    save(path.join(priv, 'data/rejected.json'), { posts: [] });
    save(path.join(priv, 'data/rejected-awaiting-Pascal.json'), { posts: [{ id: held }] });
  };
  resetPrivate();
  dirty();
  let r = run('tests/approvals-guard.mjs');
  assert.notEqual(r.status, 0, 'guard detects rejected content');
  for (const f of ['data/videos.json', 'data/pending-manifest.json', 'data/devine.json']) assert.ok(r.stderr.includes(f), f);
  assert.ok(!r.stderr.includes(': ' + blocked), 'blocking list remains allowed');

  const dump = path.join(tmp, 'dump.json');
  save(dump, { data: [], includes: { users: [], media: [] } });
  const decisions = path.join(tmp, 'decisions.json');
  save(decisions, { [held]: { decision: 'reject' }, [other]: { decision: 'approve' } });
  const commands = {
    approve: ['tools/approve.mjs', decisions],
    pick: ['tools/pick.mjs', 'https://x.com/unknown_test_author/status/' + held, '--out', path.join(tmp, 'pick')],
    refresh: ['tools/refresh.mjs', dump, '--no-review-pack']
  };
  for (const [name, args] of Object.entries(commands)) {
    resetPrivate();
    dirty();
    r = run(...args);
    assert.ok(!r.error, String(r.error));
    const check = run('tests/approvals-guard.mjs');
    assert.equal(check.status, 0, name + ' cleans public files\n' + r.stdout + '\n' + r.stderr + '\n' + check.stderr);
    const d = load(path.join(repo, 'data/videos.json'));
    assert.ok(!d.videos.some(v => [held, other].includes(String(v.id))), name + ' does not publish rejected videos');
    assert.ok(!d.blockedIds.includes(held), name + ' keeps undecided video out of blockedIds');
    assert.ok(d.blockedIds.includes(blocked), name + ' preserves blocking list');
    assert.ok(load(path.join(priv, 'data/pending.json')).posts.some(p => p.id === held), name + ' preserves private pending video');

    // An uncleanable occurrence (a file name) must make each tool fail.
    dirty();
    fs.mkdirSync(path.join(repo, 'img'), { recursive: true });
    const image = path.join(repo, 'img', other + '.webp');
    fs.writeFileSync(image, 'test');
    r = run(...args);
    assert.notEqual(r.status, 0, name + ' fails when a rejected id remains public');
    assert.match(r.stderr, /QA-rejected videos in public files/, name + '\n' + r.stderr);
    fs.rmSync(image);
    console.log('PASS ' + name + ' : garde QA appliquée');
  }

  const d = initial();
  d.blockedIds.push(held);
  save(path.join(repo, 'data/videos.json'), d);
  r = run('tests/approvals-guard.mjs');
  assert.notEqual(r.status, 0, 'undecided video must not be publicly blocked');
  console.log('PASS garde QA : fichier imbriqué, liste bloquée et attente privée');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
