import { chromium } from '/workspace/pilier-work/node_modules/playwright-core/index.mjs';

const base = process.argv[2] || 'http://127.0.0.1:8901/';
const prove = process.argv.includes('--prove-fail');
let passed = 0, failed = 0;
const ok = (cond, name) => { console.log((cond ? 'PASS ' : 'FAIL ') + name); cond ? passed++ : failed++; };

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto(base, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#dailyWatch');
await page.waitForTimeout(1500);

if (prove) {
  await page.evaluate(() => {
    document.addEventListener('keydown', (e) => {
      if (e.key.startsWith('Arrow')) e.stopImmediatePropagation();
    }, true);
  });
}

const active = () => page.evaluate(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return '';
  return el.id || el.dataset.channel || el.dataset.id || el.className || el.tagName;
});

await page.keyboard.press('ArrowDown');
const first = await active();
ok(first !== '', 'une flèche place le focus: ' + first);

const seen = new Set([first]);
for (let i = 0; i < 18; i++) {
  const dir = ['ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'][i % 5];
  await page.keyboard.press(dir);
  seen.add(await active());
}
ok(seen.size >= 4, 'le focus se déplace entre plusieurs éléments: ' + [...seen].join(', '));

await page.locator('#dailyWatch').focus();
const before = await page.locator('#nowTitle').innerText();
await page.keyboard.press('Enter');
await page.waitForTimeout(400);
const dailyTitle = await page.locator('.daily-card h2').innerText();
const now = await page.locator('#nowTitle').innerText();
ok(now === dailyTitle || now !== before, 'Entrée sur Vidéo du jour ouvre cette vidéo');

await page.locator('#aboutBtn').focus();
await page.keyboard.press('Enter');
await page.waitForTimeout(200);
ok(await page.locator('#aboutDlg').evaluate((d) => d.open), 'Entrée ouvre À propos');
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
ok(!(await page.locator('#aboutDlg').evaluate((d) => d.open)), 'Échap ferme À propos');

await page.locator('.channel[data-channel="animaux"]').focus();
await page.keyboard.press('Enter');
await page.waitForTimeout(300);
ok(await page.locator('.channel[data-channel="animaux"]').getAttribute('aria-selected') === 'true', 'Entrée choisit la chaîne Animaux');
await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'XF86Back', keyCode: 10009, bubbles: true })));
await page.waitForTimeout(300);
const selected = await page.locator('.channel[aria-selected="true"]').getAttribute('data-channel');
ok(selected === 'chats', 'touche Retour 10009 revient à la chaîne précédente: ' + selected);

const ring = await page.evaluate(() => {
  const el = document.querySelector('#nextBtn');
  el.focus();
  document.body.classList.add('key-nav');
  const cs = getComputedStyle(el);
  return { outline: cs.outlineWidth, style: cs.outlineStyle, shadow: cs.boxShadow };
});
ok(parseFloat(ring.outline) >= 4 || /8px/.test(ring.shadow), 'anneau de focus >= 4 px: ' + JSON.stringify(ring));

const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
ok(overflow <= 1, 'pas de débordement horizontal à 1920x1080');

await page.locator('#favBtn').focus();
await page.screenshot({ path: '/workspace/qa/tv-ia/2027-01-01-v121/remote-1920x1080.png' });
await browser.close();
console.log(passed + '/' + (passed + failed) + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
