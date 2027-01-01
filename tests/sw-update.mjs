import fs from 'fs';
import http from 'http';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { chromium } from '/workspace/pilier-work/node_modules/playwright-core/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baseArg = process.argv.slice(2).find(a => !a.startsWith('--')) || 'http://127.0.0.1:8901/';
const base = baseArg.endsWith('/') ? baseArg : baseArg + '/';
const prove = process.argv.includes('--prove-fail');

function oldFile(f) {
  const r = spawnSync('git', ['-C', root, 'show', '587c833:' + f], { maxBuffer: 20 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(String(r.stderr));
  return r.stdout;
}
async function load(f) {
  if (prove) return oldFile(f);
  if (!/^https?:/.test(baseArg)) return fs.readFileSync(path.join(root, f));
  const r = await fetch(new URL(f, base), { headers: { 'cache-control': 'no-cache' }, cache: 'no-store' });
  if (!r.ok) throw new Error(f + ' HTTP ' + r.status);
  return Buffer.from(await r.arrayBuffer());
}

const candidate = {};
candidate['index.html'] = await load('index.html');
candidate['sw.js'] = await load('sw.js');
candidate['data/videos.json'] = await load('data/videos.json');
const swText = candidate['sw.js'].toString();
const shellList = swText.match(/const SHELL\s*=\s*\[([\s\S]*?)\]/)?.[1] ?? swText;
const shell = [...shellList.matchAll(/'([^']+)'/g)].map(m => m[1]).filter(x => x.includes('/') || ['index.html','manifest.webmanifest','og-card.png'].includes(x)).filter(x => x !== './');
for (const f of [...new Set([...shell, 'js/app.js', 'css/style.css', 'strings/fr.json'])]) {
  if (!candidate[f]) candidate[f] = await load(f);
}

const types = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css', '.json':'application/json', '.webmanifest':'application/manifest+json',
  '.svg':'image/svg+xml', '.png':'image/png', '.woff2':'font/woff2'
};
let deployed = candidate;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  const f = u.pathname.replace(/^\/tv-ia\//, '') || 'index.html';
  const body = deployed[f];
  if (!body) { res.writeHead(404); res.end('missing'); return; }
  res.writeHead(200, {
    'content-type': types[path.extname(f)] || 'application/octet-stream',
    'cache-control': 'max-age=600'
  });
  res.end(body);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = 'http://127.0.0.1:' + server.address().port + '/tv-ia/';

function withMarker(files, marker, version = null) {
  const out = { ...files };
  const d = JSON.parse(files['data/videos.json'].toString());
  const first = d.videos.find(v => v.category === 'chats');
  first.text = marker;
  d.videos = d.videos.filter(v => v.id !== '900000000000000001');
  if (marker === 'Ancienne vidéo de test') {
    d.videos.push({ ...first, id:'900000000000000001', url:'https://x.com/test/status/900000000000000001', text:'Vidéo retirée de test', category:'chats' });
  }
  out['data/videos.json'] = Buffer.from(JSON.stringify(d));
  if (version) out['sw.js'] = Buffer.from(files['sw.js'].toString().replace(/const VERSION = '[^']+'/, "const VERSION = '" + version + "'"));
  return out;
}

let n = 0, failures = 0;
const ok = (c, m) => { n++; if (!c) failures++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const browser = await chromium.launch({ executablePath:'/usr/bin/google-chrome', args:['--no-sandbox'] });

async function rendered(p) {
  await p.waitForSelector('#playlist button', { timeout:10000 }).catch(() => {});
  return p.evaluate(() => ({
    title: (() => {
      const h = document.querySelector('#nowTitle')?.cloneNode(true);
      if (!h) return '';
      for (const badge of h.querySelectorAll('.new-badge')) {
        if (badge.nextSibling?.nodeType === Node.TEXT_NODE && badge.nextSibling.textContent === ' ') badge.nextSibling.remove();
        badge.remove();
      }
      return h.textContent;
    })(),
    removed: !!document.querySelector('#playlist button[data-id="900000000000000001"]'),
    count: document.querySelectorAll('#playlist button').length
  })).catch(() => ({title:'', removed:false, count:0}));
}
function execGitFiles() {
  const r = spawnSync('git', ['-C', root, 'ls-tree', '-r', '--name-only', '587c833'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(String(r.stderr));
  return r.stdout.trim().split('\n');
}
const show = s => JSON.stringify(s);

try {
  const scenarios = [
    { name:'SW bump', bump:true, previous:false },
    { name:'transition depuis 1.1.1', bump:true, previous:true },
    { name:'données seules', bump:false, previous:false }
  ];
  for (const sc of scenarios) {
    const previousFiles = sc.previous
      ? new Set(execGitFiles())
      : null;
    const initialFiles = sc.previous
      ? Object.fromEntries(Object.keys(candidate).filter(f => previousFiles.has(f)).map(f => [f, oldFile(f)]))
      : candidate;
    deployed = withMarker(initialFiles, 'Ancienne vidéo de test', sc.bump && !sc.previous ? 'test-old' : null);
    const ctx = await browser.newContext({ viewport:{width:1280,height:800} });
    await ctx.route(/https:\/\/([^/]*\.)?(twitter\.com|x\.com|twimg\.com)\//, r => r.abort());
    const p = await ctx.newPage();
    await p.goto(url, {waitUntil:'domcontentloaded'});
    await p.evaluate(async () => { await navigator.serviceWorker.ready; });
    await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, {timeout:10000});
    await p.waitForTimeout(500);

    // First installation on a clean profile must not reload the page.
    let loads = 0;
    p.on('load', () => { loads++; });
    const start = await rendered(p);
    ok(start.title === 'Ancienne vidéo de test' && start.removed, sc.name + ': départ ancienne liste ' + show(start));

    deployed = withMarker(candidate, 'Nouvelle vidéo de test');
    await p.reload({waitUntil:'domcontentloaded'});
    try {
      await p.waitForFunction(() =>
        document.querySelector('#nowTitle')?.textContent === 'Nouvelle vidéo de test' &&
        !document.querySelector('#playlist button[data-id="900000000000000001"]'),
        null, {timeout:8000});
    } catch {}
    await p.waitForTimeout(1500);
    const after = await rendered(p);
    ok(after.title === 'Nouvelle vidéo de test' && !after.removed,
      sc.name + ': première recharge affiche les nouvelles données ' + show(after));
    if (sc.bump) {
      const expectedCache = 'tv-ia-' + (candidate['sw.js'].toString().match(/const VERSION = '([^']+)'/) || [])[1];
      const deadline = Date.now() + 10000;
      let installed = false;
      while (Date.now() < deadline) {
        installed = await p.evaluate(async (c) => (await caches.keys()).includes(c), expectedCache).catch(() => false);
        if (installed && loads >= 2) break;
        await p.waitForTimeout(200);
      }
      await p.waitForTimeout(500);
      const finalState = await rendered(p);
      ok(installed && loads >= 2 && finalState.title === 'Nouvelle vidéo de test' && !finalState.removed,
        sc.name + ': nouveau SW actif et rechargement automatique (' + loads + ' chargements)');
    }
    const loadCount = loads;
    await p.waitForTimeout(1000);
    ok(loads === loadCount && loads <= 3, sc.name + ': pas de boucle de rechargement (' + loads + ' chargements)');

    await ctx.setOffline(true);
    await p.reload({waitUntil:'domcontentloaded'}).catch(e => console.log('offline reload:', e.message));
    await p.waitForTimeout(800);
    const off = await rendered(p);
    const banner = await p.locator('#offline').isVisible().catch(() => false);
    ok(off.count > 0 && off.title === 'Nouvelle vidéo de test',
      sc.name + ': hors ligne affiche la liste en cache ' + show(off));
    ok(banner, sc.name + ': message hors ligne visible');
    await ctx.close();
  }
} finally {
  await browser.close();
  server.closeAllConnections?.();
  await new Promise(r => server.close(r));
}
console.log((n-failures) + '/' + n + ' passed, ' + failures + ' failed');
process.exit(failures ? 1 : 0);
