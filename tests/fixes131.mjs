// TV IA 1.3.1 phone fixes. Usage: node tests/fixes131.mjs [baseUrl]
import fs from 'node:fs';
import { chromium } from '/workspace/pilier-work/node_modules/playwright-core/index.mjs';

const base = (process.argv[2] || 'http://127.0.0.1:8936').replace(/\/$/, '');
const axeSource = fs.readFileSync(process.env.AXE_PATH || '/workspace/pilier-work/node_modules/axe-core/axe.min.js', 'utf8');
const fails = [];
function ok(name, cond, detail = '') {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!cond) fails.push(name);
}
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable', args: ['--no-sandbox'] });
try {
  for (const [width, height] of [[384, 854], [412, 915]]) {
    const size = width + 'x' + height;
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'reduce' });
    await ctx.route(/https:\/\/(?:[^/]*\.)?(twitter\.com|twimg\.com|x\.com)\//, route => route.abort());
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(base + '/?shuffleSeed=4');
    await page.locator('#feedHostBtn').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelector('#videoTitle')?.textContent.trim());
    await page.addScriptTag({ content: axeSource });
    const violations = await page.evaluate(async () => {
      const r = await window.axe.run(document, { iframes: false });
      return r.violations.filter(v => v.id === 'label-content-name-mismatch' || v.impact === 'serious' || v.impact === 'critical')
        .flatMap(v => v.nodes.map(n => v.id + ' ' + n.target.join(' ')));
    });
    ok(size + ' axe : aucune violation sérieuse dans le fil', violations.length === 0, violations.join(', '));
    const labels = await page.evaluate(() => ['prevBtn', 'nextBtn', 'fsBtn'].map(id => {
      const b = document.getElementById(id);
      const visible = [...b.querySelectorAll('.ctrl-label,.phone-ctrl-label')].filter(e => e.getClientRects().length && getComputedStyle(e).display !== 'none' && getComputedStyle(e).clipPath === 'none').map(e => e.textContent.trim()).join(' ');
      return { id, visible, name: b.getAttribute('aria-label') };
    }));
    ok(size + ' noms accessibles commencent par le texte visible', labels.every(l => !l.name || l.name.toLowerCase().startsWith(l.visible.toLowerCase())), JSON.stringify(labels));
    const cat = await page.locator('#feedHostBtn').boundingBox();
    ok(size + ' bouton du chat ajusté à son contenu', cat && cat.width >= 44 && cat.width <= 60, JSON.stringify(cat && { width: cat.width, height: cat.height }));

    await page.locator('#feedHostBtn').click();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    const title = await page.locator('#videoTitle').textContent();
    ok(size + ' Échap ferme le panneau du chat', await page.locator('dialog[open]').count() === 0);
    while (await page.locator('dialog[open]').count()) await page.locator('dialog[open]').last().evaluate(d => d.close());

    for (const [button, dialog] of [['topWeekBtn', 'topDlg'], ['suggestBtn', null]]) {
      await page.locator('#feedHostBtn').click();
      await page.locator('#hostDlg #' + button).click();
      await page.waitForTimeout(100);
      const opened = await page.locator('dialog.sheet[open]').count();
      if (!dialog) await page.locator('dialog.sheet[open] input').first().focus();
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      ok(size + ' Échap ferme ' + (dialog || 'Envoyer à papa'), opened === 1 && await page.locator('dialog[open]').count() === 0 && title === await page.locator('#videoTitle').textContent());
      while (await page.locator('dialog[open]').count()) await page.locator('dialog[open]').last().evaluate(d => d.close());
    }

    // Check the layout with every Devine question's image and text.
    const devine = await (await ctx.request.get(base + '/data/devine.json')).json();
    let bad = [];
    const n = devine.videos.length;
    await page.locator('#feedHostBtn').click();
    await page.locator('#hostDlg #devineBtn').click();
    await page.locator('#devineDlg[open] #devineStill').waitFor();
    for (let i = 0; i < n; i++) {
      const q = devine.videos[i];
      const r = await page.evaluate(async q => {
        const img = document.querySelector('#devineStill');
        img.src = q.poster; img.width = q.width || 270; img.height = q.height || 480;
        await img.decode().catch(() => {});
        document.querySelector('.devine-prompt').textContent = q.prompt;
        [...document.querySelectorAll('.devine-choice')].forEach((b, j) => b.textContent = q.choices[j]);
        const dlg = document.querySelector('#devineDlg');
        dlg.scrollTop = 0;
        const d = dlg.getBoundingClientRect(), im = img.getBoundingClientRect();
        const choices = [...dlg.querySelectorAll('.devine-choice')];
        const inside = e => { const r = e.getBoundingClientRect(); return r.top >= Math.max(0, d.top) - 1 && r.bottom <= Math.min(innerHeight, d.bottom) + 1 && r.left >= 0 && r.right <= innerWidth + 1; };
        return { id: q.id, fits: choices.length === 3 && choices.every(inside) && inside(img), image: Math.round(im.height), last: Math.round(choices.at(-1)?.getBoundingClientRect().bottom || 0), vh: innerHeight };
      }, q);
      if (!r.fits || r.image > height * .45 + 1) bad.push(r);
    }
    ok(size + ' Devine : image et 3 choix visibles pour les ' + n + ' questions', bad.length === 0, JSON.stringify(bad.slice(0, 3)) + (bad.length ? ' (' + bad.length + ' en échec)' : ''));
    if (process.env.SHOTS) {
      fs.mkdirSync(process.env.SHOTS, { recursive: true });
      await page.screenshot({ path: process.env.SHOTS + '/devine-' + size + '.png' });
      await page.keyboard.press('Escape');
      await page.screenshot({ path: process.env.SHOTS + '/feed-' + size + '.png' });
    } else await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    ok(size + ' Échap ferme Devine', await page.locator('dialog[open]').count() === 0);
    await ctx.close();
  }
} finally {
  await browser.close();
}
if (fails.length) process.exit(1);
