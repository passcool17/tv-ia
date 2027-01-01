// Fixes for TV IA 1.3.0. Usage: node tests/fixes130.mjs [baseUrl]
import assert from 'node:assert/strict';
import { chromium } from '/workspace/pilier-work/node_modules/playwright-core/index.mjs';
import { newVideoIds } from '../js/feed-new.js';

const base = process.argv[2] || 'http://127.0.0.1:8936';
const now = Date.now();
const batch = (n, hours, prefix) => Array.from({ length: n }, (_, i) => ({
  id: String(prefix + i), addedAt: new Date(now - hours * 3600000).toISOString()
}));
assert.equal(newVideoIds(batch(129, 1, 1000), now).size, 0);
assert.equal(newVideoIds(batch(12, 1, 1000), now).size, 12);
assert.equal(newVideoIds(batch(3, 25, 1000), now).size, 0);
assert.deepEqual([...newVideoIds([...batch(129, 2, 1000), ...batch(2, 1, 2000)], now)], ['2000', '2001']);
assert.equal(newVideoIds([...batch(10, 2, 1000), ...batch(10, 1, 2000)], now).size, 12);
const selected = batch(21, 1, 3000).map((v, i) => ({ ...v, newBatch: '2027-01-01-14h', created_at: new Date(now - (i + 1) * 60000).toISOString() }));
assert.deepEqual([...newVideoIds(selected, now)], selected.slice(0, 12).map(v => v.id));
{
  const fs = await import('node:fs');
  const catalog = JSON.parse(fs.readFileSync(new URL('../data/videos.json', import.meta.url), 'utf8'));
  const latest = catalog.videos.filter(v => v.newBatch === '2027-01-01-14h');
  assert.equal(latest.length, 21);
  const marked = newVideoIds(catalog.videos, Date.parse(latest[0].addedAt) + 1000);
  assert.equal(marked.size, 12);
  assert.ok([...marked].every(id => latest.some(v => String(v.id) === id)));
}
{
  const fs = await import('node:fs');
  const catalog = JSON.parse(fs.readFileSync(new URL('../data/videos.json', import.meta.url), 'utf8'));
  const latest = catalog.videos.filter(v => v.newBatch === '2027-01-01-1525');
  assert.equal(latest.length, 19);
  const marked = newVideoIds(catalog.videos.filter(v => Date.parse(v.addedAt) <= Date.parse(latest[0].addedAt)), Date.parse(latest[0].addedAt) + 1000);
  assert.equal(marked.size, 12);
  assert.ok([...marked].every(id => latest.some(v => String(v.id) === id)));
}
console.log('PASS règle du badge Nouveau');

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const mkdir = await import('node:fs');
mkdir.mkdirSync('/workspace/tv-ia-research/v130', { recursive: true });
try {
  for (const [width, height] of [[384, 854], [412, 915], [1280, 800]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(base + '/?shuffleSeed=4');
    await page.locator('#videoTitle').filter({ hasText: /.+/ }).waitFor();
    await page.waitForTimeout(1200);
    if (width < 600) {
      assert.equal(await page.locator('#feedHostBtn').isVisible(), true);
      await page.locator('#feedHostBtn').click();
      assert.equal(await page.locator('#hostDlg #host').isVisible(), true);
      if (width === 412) await page.screenshot({ path: '/workspace/tv-ia-research/v130/fix-host.png' });
      await page.locator('#hostDlg #topWeekBtn').click();
      assert.equal(await page.locator('#topDlg').isVisible(), true);
      await page.locator('#topDlg').getByRole('button', { name: 'Fermer' }).click();
      await page.locator('#feedHostBtn').click();
      await page.locator('#hostDlg #devineBtn').click();
      await page.locator('#devineStill').waitFor();
      const devine = await page.locator('#devineStill').evaluate(async im => { await im.decode(); return [im.naturalWidth, im.naturalHeight]; });
      assert.ok(devine[1] > 0);
      await page.locator('.devine-choice').first().click();
      await page.locator('#hostDlg').evaluate(() => {});
      await page.locator('#devineSkip').click();
      await page.waitForTimeout(200);
      await page.locator('#feedHostBtn').click();
      await page.locator('#hostDlg #suggestBtn').click();
      assert.equal(await page.locator('#suggestDlg').isVisible(), true);
      await page.locator('#suggestDlg').getByRole('button', { name: 'Fermer' }).click();
      await page.waitForTimeout(100);
      assert.equal(await page.locator('#host').count(), 1);
      assert.equal(await page.locator('#hostDlg #host').count(), 0);
    } else {
      assert.equal(await page.evaluate(() => document.body.classList.contains('feed-mode')), false);
      assert.equal(await page.locator('#feedToggle').isVisible(), true);
    }
    await page.screenshot({ path: '/workspace/tv-ia-research/v130/fix-' + width + '.png' });
    await page.locator('#settingsBtn').click();
    await page.locator('#pinInput').fill('2468');
    if (await page.locator('#pinConfirm').count()) await page.locator('#pinConfirm').fill('2468');
    await page.locator('#settingsDlg button[type=submit]').click();
    await page.locator('#reviewOpenBtn').click();
    await page.locator('#reviewSend').waitFor();
    await page.waitForTimeout(1500);
    const visible = async () => page.evaluate(() => {
      const r = document.querySelector('#reviewSend').getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && !!hit?.closest('#reviewSend');
    });
    assert.equal(await visible(), true, 'send visible ' + width);
    await page.locator('.review-content').evaluate(e => { e.scrollTop = e.scrollHeight; });
    assert.equal(await visible(), true, 'send visible after scroll ' + width);
    await page.locator('#reviewApprove').click();
    await page.locator('#reviewSend').click();
    await page.locator('#reviewCode').waitFor();
    assert.equal(await visible(), true, 'send visible with code ' + width);
    if (width !== 1280) await page.screenshot({ path: '/workspace/tv-ia-research/v130/fix-review-' + width + '.png' });
    console.log('PASS interface ' + width + 'x' + height);
    await ctx.close();
  }

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  await p.goto(base + '/?shuffleSeed=4');
  await p.locator('#playlist button').first().waitFor({ state: 'attached' });
  const ids = await p.locator('#playlist button').evaluateAll(bs => bs.slice(0, 3).map(b => b.dataset.id));
  assert.deepEqual(ids, ['2137938660053991446', '2138817494022287848', '2139033990090965134']);
  console.log('PASS deux nouveaux choix juste après la vidéo épinglée');
  await ctx.close();
} finally {
  await browser.close();
}
