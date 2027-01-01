// Endless feed checks. Usage: node tests/feed130.mjs [baseUrl]
import { chromium } from '/workspace/pilier-work/node_modules/playwright-core/index.mjs';

const base = process.argv[2] || 'http://127.0.0.1:8936';
const fails = [];
const ok = (name, cond, detail = '') => {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!cond) fails.push(name);
};

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.route(/https:\/\/(?:[^/]*\.)?(twitter\.com|twimg\.com|x\.com)\//, route => route.abort());
  let added = [];
  await ctx.route('**/data/videos.json*', async route => {
    const res = await route.fetch();
    const data = await res.json();
    const recent = new Date(Date.now() - 3600000).toISOString();
    const older = new Date(Date.now() - 7200000).toISOString();
    for (const v of data.videos) {
      v.addedAt = v.leadPick ? recent : older;
      v.title_fr = 'Vidéo ' + v.id;
    }
    data.videos.push(...added);
    await route.fulfill({ response: res, json: data });
  });
  const page = await ctx.newPage();
  await page.goto(base + '/?shuffleSeed=4');
  await page.waitForTimeout(1200);
  const feed = await page.evaluate(() => document.body.classList.contains('feed-mode'));
  ok('fil vertical par défaut sur téléphone portrait', feed);
  if (!feed) throw new Error('Fil vertical absent');

  const title = () => page.locator('#videoTitle').textContent({ timeout: 1000 }).catch(() => '');
  const move = dir => page.evaluate(d => document.dispatchEvent(new KeyboardEvent('keydown', { key: d > 0 ? 'ArrowDown' : 'ArrowUp', bubbles: true, cancelable: true })), dir);
  const start = await title();
  await page.keyboard.press('ArrowDown');
  const next = await title();
  await page.keyboard.press('ArrowUp');
  const back = await title();
  ok('flèche bas = suivante, flèche haut = précédente', !!start && start !== next && back === start, start + ' / ' + next);

  const data = await page.evaluate(async () => (await fetch('data/videos.json')).json());
  const n = data.videos.length;
  const seen = [];
  const badges = [];
  for (let i = 0; i < n; i++) {
    const [id, badge] = await page.evaluate(() => {
      const text = document.querySelector('#videoTitle')?.textContent || '';
      const b = document.querySelector('#feedBadge');
      const badge = b && !b.hidden ? b.textContent.trim() : '';
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      return [text, badge];
    });
    seen.push(id);
    if (badge) badges.push(id);
  }
  ok('pas de répétition avant tout le catalogue', new Set(seen).size === n, new Set(seen).size + '/' + n);
  const expectedNew = data.videos.filter(v => v.leadPick).map(v => 'Vidéo ' + v.id);
  ok('badge Nouveau seulement sur le petit lot récent', JSON.stringify([...badges].sort()) === JSON.stringify(expectedNew.sort()), badges.join(', '));
  const loop = await title();
  ok('le fil continue après tout le catalogue', !!loop && loop !== seen[seen.length - 1], loop);

  await move(-1);
  const previous = await title();
  ok('précédente revient dans l’historique', previous === seen[seen.length - 1]);

  added = [{
    ...data.videos[0], id: '2199999999999999999', pinned: false, leadPick: undefined,
    title_fr: 'Vidéo toute neuve de test', addedAt: new Date().toISOString(),
    url: 'https://x.com/i/status/2199999999999999999'
  }];
  // Keep the injected JSON free of the pinned flag.
  delete added[0].leadPick;
  await page.evaluate(() => { window.__samePage = true; document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(800);
  const toast = await page.locator('#feedToast').textContent().catch(() => '');
  ok('toast des nouvelles vidéos', /nouvelle/.test(toast || ''), toast || '');
  await move(1);
  ok('nouvelle vidéo injectée sans recharger', await title() === 'Vidéo toute neuve de test' && await page.evaluate(() => window.__samePage === true));
  ok('nouvelle vidéo marquée Nouveau', await page.locator('#feedBadge').isVisible());

  const desk = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const dp = await desk.newPage();
  await dp.goto(base + '/?shuffleSeed=2');
  await dp.waitForTimeout(800);
  ok('ordinateur garde la vue classique', await dp.evaluate(() => !document.body.classList.contains('feed-mode')));
  await desk.close();
} catch (e) {
  ok('exécution', false, e.message);
} finally {
  await browser.close();
}
if (fails.length) {
  console.error(fails.length + ' échec(s)');
  process.exit(1);
}
console.log('tous les contrôles du fil ont réussi');
