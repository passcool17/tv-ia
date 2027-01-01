import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { chromium } from '/workspace/pilier-work/node_modules/playwright-core/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv.find((a, i) => i >= 2 && !a.startsWith('--')) || 'http://127.0.0.1:8901/';
const prove = process.argv.includes('--prove-fail');
const removed = '2138719460769059219';
let n = 0, fail = 0;
function ok(c, m) { n++; if (!c) fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); }

const data = JSON.parse(fs.readFileSync(path.join(root, 'data/videos.json'), 'utf8'));
ok(!JSON.stringify(data).includes(removed) && !/you sexy thing/i.test(JSON.stringify(data)), 'vidéo retirée de toutes les données');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-ia-v111-'));
try {
  fs.mkdirSync(path.join(tmp, 'tools'));
  fs.mkdirSync(path.join(tmp, 'data'));
  fs.mkdirSync(path.join(tmp, 'js'), { recursive: true });
  fs.copyFileSync(path.join(root, 'js', 'ranking.js'), path.join(tmp, 'js', 'ranking.js'));
  let script = fs.readFileSync(path.join(root, 'tools/refresh.mjs'), 'utf8');
  if (prove) script = script.replace(/const isSuggestive = .*;/, 'const isSuggestive = () => false;');
  fs.writeFileSync(path.join(tmp, 'tools/refresh.mjs'), script);
  fs.copyFileSync(path.join(root,'tools','review.mjs'),path.join(tmp,'tools','review.mjs'));

  const bad = ['SEXY', 'sex', 'NSFW', 'Hot Girl', 'TWERK', 'OnlyFans', 'thirst trap', 'Hot Chocolate - You Sexy Thing', '#twerking'];
  const good = ['Essex cats', 'sextet of cats', 'hot chocolate', 'AI cat dancing', 'Thirstless'];
  // Last safe example checks word boundaries independently of other words.
  const posts = [];
  const media = [];
  [...bad, ...good].forEach((text, i) => {
    const id = String(900000 + i);
    posts.push({
      id, author_id: 'u', lang: 'en', text: 'Made with AI. ' + text,
      created_at: new Date().toISOString(),
      attachments: { media_keys: ['m' + i] },
      public_metrics: { like_count: 10 }
    });
    media.push({ media_key: 'm' + i, type: 'video', duration_ms: 10000, alt_text: 'A cat' });
  });

  const fixture = structuredClone(data);
  const existing = { ...structuredClone(data.videos[0]), id: '800001', text: 'Made with AI. A cat and a hot girl' };
  fixture.videos.push(existing);
  fixture.recent.ids.push(existing.id);
  fixture.daily = { date: data.daily.date, id: existing.id };
  fs.writeFileSync(path.join(tmp, 'data/videos.json'), JSON.stringify(fixture));
  const dump = path.join(tmp, 'dump.json');
  fs.writeFileSync(dump, JSON.stringify({
    data: posts,
    includes: { users: [{ id: 'u', username: 'testauthor', name: 'Test Author' }], media }
  }));
  const run = spawnSync(process.execPath, [path.join(tmp, 'tools/refresh.mjs'), dump, '--since', '8h'], { encoding: 'utf8' });
  ok(run.status === 0, 'refresh filtre exit 0 ' + (run.stderr || '').slice(0, 300));
  const out = JSON.parse(fs.readFileSync(path.join(tmp, 'data/videos.json'), 'utf8'));
  const kept = new Set(out.videos.map(v => v.id));
  bad.forEach((text, i) => ok(!kept.has(String(900000 + i)), 'filtre rejette « ' + text + ' »'));
  good.forEach((text, i) => ok(kept.has(String(900000 + bad.length + i)), 'filtre garde « ' + text + ' »'));
  ok(!kept.has(existing.id) && !out.recent.ids.includes(existing.id) && out.daily?.id !== existing.id,
    'refresh retire une vidéo suggestive existante, recent et daily');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

let old = {};
if (prove) {
  for (const f of ['css/style.css', 'js/app.js']) {
    const r = spawnSync('git', ['-C', root, 'show', '7f1c031:' + f], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr);
    old[f] = r.stdout;
  }
}

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
  await Promise.all([[1280, 800], [1920, 1080], [915, 412], [412, 915]].map(async ([w, h]) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block' });
    const p = await ctx.newPage();
    if (prove) {
      for (const [f, body] of Object.entries(old)) {
        await p.route('**/' + f, route => route.fulfill({
          status: 200,
          contentType: f.endsWith('.css') ? 'text/css' : 'text/javascript',
          body
        }));
      }
    }
    await p.goto(base, { waitUntil: 'domcontentloaded' });
    await p.locator('#embed iframe').waitFor({ timeout: 20000 });
    await p.waitForTimeout(3500);
    const m = await p.evaluate(() => {
      const rect = s => {
        const r = document.querySelector(s).getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
      };
      const about = document.querySelector('#aboutBtn');
      const label = document.querySelector('#aboutLabel');
      const range = document.createRange();
      range.selectNodeContents(label);
      const lines = [...range.getClientRects()].filter(r => r.height > 0).length;
      return {
        card: rect('#embed iframe'), stage: rect('#stage'), controls: rect('#controls'),
        about: rect('#aboutBtn'), lines, aboutName: about.getAttribute('aria-label'),
        whiteSpace: getComputedStyle(about).whiteSpace, scrollY,
        overflow: document.documentElement.scrollWidth - innerWidth
      };
    });
    const fmt = x => Math.round(x);
    if (w === 1280 || w === 1920) {
      ok(m.card.top >= 0 && m.card.bottom <= m.controls.top + 0.5 && m.controls.bottom <= h + 0.5,
        w + 'x' + h + ' carte entière au-dessus des contrôles: carte ' + fmt(m.card.top) + '-' + fmt(m.card.bottom) + ', contrôles ' + fmt(m.controls.top) + '-' + fmt(m.controls.bottom));
    } else if (w === 915) {
      let center = null;
      const frame = p.frames().find(f => f.url().includes('/embed/Tweet'));
      if (frame) {
        const rel = await frame.evaluate(() => {
          const el = document.querySelector('[aria-label^="Play Video"], [aria-label*="Lire"], video');
          if (!el) return null;
          const r = el.getBoundingClientRect();
          const vh = document.documentElement.clientHeight || innerHeight;
          return { y: (r.top + r.height / 2) / vh };
        }).catch(() => null);
        if (rel) center = m.card.top + rel.y * m.card.height;
      }
      ok(m.stage.top >= 0 && m.stage.top < h && m.card.top >= 0 && center !== null && center < h,
        '915x412 lecteur et lecture visibles sans défiler: lecteur ' + fmt(m.stage.top) + ', centre lecture ' + (center === null ? 'absent' : fmt(center)));
    } else {
      const labelHidden = await p.locator('#aboutLabel').evaluate(el => el.getBoundingClientRect().width <= 1);
      ok((labelHidden || (m.lines === 1 && m.whiteSpace === 'nowrap')) && m.aboutName === 'À propos' && m.about.right <= w && m.about.height >= 56,
        '412x915 À propos sur une ligne ou icône, nom accessible: ' + m.aboutName);
    }
    ok(m.overflow <= 1 && m.scrollY === 0, w + 'x' + h + ' sans débordement ni défilement initial');
    await ctx.close();
  }));

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  await ctx.addInitScript(([gone, valid]) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('tv-ia-favorites', JSON.stringify([gone, valid]));
      sessionStorage.setItem('seeded', '1');
    }
  }, [removed, data.videos[0].id]);
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => { if (!/appendChild/.test(e.message)) errs.push(e.message); });
  await p.goto(base, { waitUntil: 'domcontentloaded' });
  await p.locator('.channel[data-channel="favoris"]').click();
  const favLabel = await p.locator('.channel[data-channel="favoris"]').innerText();
  const count = await p.locator('#playlist button').count();
  ok(/· 1$/.test(favLabel.trim()) && count === 1 && errs.length === 0,
    'favori supprimé ignoré, autre favori conservé: ' + favLabel + ' ' + errs.join(','));
  await p.locator('#favBtn').click();
  ok(await p.locator('#emptyFav').isVisible(), 'favoris vides après retrait du dernier favori valide');
  await p.evaluate(gone => localStorage.setItem('tv-ia-favorites', JSON.stringify([gone])), removed);
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.locator('.channel[data-channel="favoris"]').click();
  ok(await p.locator('#emptyFav').isVisible(), 'favoris contenant seulement la vidéo supprimée: état vide');
  await ctx.close();
} finally {
  await browser.close();
}
console.log((n - fail) + '/' + n + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
