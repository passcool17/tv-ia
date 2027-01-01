// TV IA 1.3 checks. Usage: node tests/v130.mjs [baseUrl]
// Expected to fail on 1.2.3: no French title, stable order across shuffle seeds, slower next card.
import { chromium } from './classic-browser.mjs';

const base = process.argv[2] || 'http://127.0.0.1:8936';
const fails = [];
const ok = (name, cond, detail = '') => {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!cond) fails.push(name);
};

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

async function playlist(seed, order) {
  const ctx = await browser.newContext({ viewport: { width: 384, height: 854 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  if (order) await page.addInitScript((o) => localStorage.setItem('tv-ia-order', JSON.stringify(o)), order);
  await page.goto(base + '/?shuffleSeed=' + seed);
  await page.locator('#playlist button').first().waitFor({ state: 'attached' });
  const ids = await page.evaluate(() => [...document.querySelectorAll('#playlist button')].map((b) => b.dataset.id));
  const title = await page.locator('#videoTitle').textContent().catch(() => '');
  const host = await page.locator('#host').count();
  await ctx.close();
  return { ids, title: (title || '').trim(), host };
}

const a = await playlist(1);
const c = await playlist(2);
const again = await playlist(1);
ok('titre français au-dessus de la carte', a.title.length > 0, a.title);
ok('chat hôte présent', a.host === 1);
ok('ordre différent selon la graine', JSON.stringify(a.ids) !== JSON.stringify(c.ids));
ok('même graine, même ordre', JSON.stringify(a.ids) === JSON.stringify(again.ids));
ok('vidéo épinglée en premier', a.ids[0] === c.ids[0], a.ids[0]);

const ranked1 = await playlist(1, 'ranked');
const ranked2 = await playlist(8, 'ranked');
ok('Meilleures d’abord stable', JSON.stringify(ranked1.ids) === JSON.stringify(ranked2.ids));

// No repeat until the small Cinéma channel is exhausted.
{
  const ctx = await browser.newContext({ viewport: { width: 384, height: 854 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(base + '/?shuffleSeed=9');
  await page.locator('#playlist button').first().waitFor({ state: 'attached' });
  await page.locator('#channels button').filter({ hasText: 'Cinéma' }).first().click();
  await page.waitForTimeout(400);
  const n = await page.locator('#playlist button').count();
  const seen = [];
  for (let i = 0; i < n; i++) {
    seen.push(await page.evaluate(() => document.querySelector('#playlist button[aria-current="true"]')?.dataset.id));
    await page.locator('#nextBtn').click();
    await page.waitForTimeout(80);
  }
  ok('pas de répétition avant la fin de la chaîne', new Set(seen).size === n, seen.length + '/' + n);
  await ctx.close();
}

// Next card timing, slow 4G, 384x854.
{
  const ctx = await browser.newContext({ viewport: { width: 384, height: 854 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.emulateNetworkConditions', { offline: false, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8, latency: 150 });
  await page.goto(base + '/?shuffleSeed=4', { waitUntil: 'domcontentloaded' });
  await page.locator('#playlist button').first().waitFor({ state: 'attached' });
  await page.waitForFunction(() => document.querySelector('#embed iframe'), null, { timeout: 60000 });
  if (await page.locator('#preload').count()) {
    try { await page.waitForFunction(() => document.querySelector('#preload iframe'), null, { timeout: 25000 }); } catch {}
  }
  await page.waitForTimeout(1200);
  const t0 = Date.now();
  await page.locator('#nextBtn').click();
  let ms = null;
  try {
    await page.waitForFunction(() => {
      const f = document.querySelector('#embed iframe');
      if (!f) return false;
      const r = f.getBoundingClientRect();
      return r.width > 40 && r.height > 40;
    }, null, { timeout: 30000 });
    ms = Date.now() - t0;
  } catch {}
  ok('carte suivante visible en moins de 300 ms', ms !== null && ms < 300, String(ms));
  await ctx.close();
}

await browser.close();
if (fails.length) {
  console.error(fails.length + ' échec(s)');
  process.exit(1);
}
console.log('tous les contrôles 1.3 ont réussi');
