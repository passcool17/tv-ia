// Default order: pinned video, then all of Pascal's picks, in every view.
// Usage: node tests/order133.mjs [baseUrl]
import assert from 'node:assert/strict';
import { chromium } from '/workspace/pilier-work/node_modules/playwright-core/index.mjs';

const base = (process.argv[2] || 'http://127.0.0.1:8936').replace(/\/$/, '');
const PIN = '2137938660053991446';
const picks = [
  '2138817494022287848', '2139033990090965134', '2138937162204594643',
  '2138825789248323879', '2139025838301753687', '2138950713225158921',
  '2138696276300673340', '2138872058939646395', '2138947363876090356',
  '2138873543484149870', '2138799986011697536', '2138856231502774455',
  '2139024183497564437', '2139047279277281587'
];
const views = [
  { name: 'fil vertical téléphone', width: 412, height: 915, feed: true },
  { name: 'vue classique téléphone', width: 412, height: 915, feed: false, classic: true },
  { name: 'Chats drôles ordinateur', width: 1280, height: 800, feed: false, channel: true },
  { name: 'Chats drôles téléphone', width: 412, height: 915, feed: false, classic: true, channel: true }
];

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let failed = 0;
async function run(view, seed, order) {
  const mobile = view.width < 600;
  const ctx = await browser.newContext({ viewport: { width: view.width, height: view.height }, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
  try {
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, async route => {
      const u = new URL(route.request().url());
      if (u.origin !== new URL(base).origin) await route.abort();
      else await route.continue();
    });
    await ctx.route('**/data/videos.json*', async route => {
      const res = await route.fetch();
      if (!res.ok()) return route.fulfill({ response: res });
      const data = await res.json();
      for (const v of data.videos) v.title_fr = 'Vidéo ' + v.id;
      await route.fulfill({ response: res, json: data });
    });
    const page = await ctx.newPage();
    await page.addInitScript(({ classic, order, seen }) => {
      if (window !== window.top) return;
      if (classic) localStorage.setItem('tv-ia-view', JSON.stringify('classic'));
      if (order === 'returning') localStorage.setItem('tv-ia-seen-channels', JSON.stringify({ chats: seen }));
      else if (order) localStorage.setItem('tv-ia-order', JSON.stringify(order));
    }, { classic: !!view.classic, order: order || null, seen: [PIN, ...picks] });
    await page.goto(base + '/?shuffleSeed=' + seed);
    await page.waitForFunction(() => /^Vidéo \d+$/.test(document.querySelector('#videoTitle')?.textContent || ''));
    assert.equal(await page.evaluate(() => document.body.classList.contains('feed-mode')), view.feed);
    if (view.channel) {
      await page.evaluate(() => document.querySelector('#channels [data-channel="animaux"]').click());
      await page.evaluate(() => document.querySelector('#channels [data-channel="chats"]').click());
      assert.equal(await page.locator('#channels [data-channel="chats"]').getAttribute('aria-selected'), 'true');
    }
    const ids = await page.evaluate(() => {
      const out = [];
      for (let i = 0; i < 20; i++) {
        out.push((document.querySelector('#videoTitle').textContent || '').replace('Vidéo ', '').trim());
        if (i < 19) document.querySelector('#nextBtn').click();
      }
      return out;
    });
    return ids;
  } finally {
    await ctx.close();
  }
}
function check(ids) {
  assert.equal(ids[0], PIN, 'pinned video first: ' + ids.join(','));
  assert.deepEqual([...ids.slice(1, 15)].sort(), [...picks].sort(), '14 picks must follow the pinned video: ' + ids.join(','));
  assert.equal(new Set(ids).size, ids.length, 'no repeats: ' + ids.join(','));
}
try {
  const results = await Promise.all(views.map(async view => {
    const ids = [];
    for (const seed of [1, 3]) {
      try {
        const got = await run(view, seed);
        check(got);
        ids.push(got);
        console.log('PASS ' + view.name + ' (graine ' + seed + ')');
      } catch (e) {
        failed++;
        console.error('FAIL ' + view.name + ' (graine ' + seed + ') : ' + e.message.split('\n').slice(0, 3).join(' '));
      }
    }
    return { view, ids };
  }));
  for (const { view, ids } of results) {
    if (ids.length === 2) {
      try {
        assert.notDeepEqual(ids[0].slice(15), ids[1].slice(15));
        console.log('PASS ' + view.name + ' : suite aléatoire');
      } catch {
        failed++;
        console.error('FAIL ' + view.name + ' : suite identique entre deux graines');
      }
    }
  }
  if (!failed) {
    const a = await run(views[2], 1, 'ranked');
    const b = await run(views[2], 3, 'ranked');
    check(a);
    assert.deepEqual(a, b, 'Meilleures d’abord reste stable');
    console.log('PASS Meilleures d’abord');
    check(await run(views[1], 1, 'returning'));
    check(await run(views[2], 3, 'returning'));
    console.log('PASS nouvelle session après des vidéos déjà vues');
  }
} catch (e) {
  failed++;
  console.error('FAIL : ' + e.message);
} finally {
  await browser.close();
}
process.exitCode = failed ? 1 : 0;
