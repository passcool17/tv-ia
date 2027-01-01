import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { chromium } from '/workspace/pilier-work/node_modules/playwright-core/index.mjs';

import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[2] || 'http://127.0.0.1:8901/';
let fail = 0, n = 0;
function ok(cond, msg) { n++; if (!cond) { fail++; console.log('FAIL', msg); } else console.log('PASS', msg); }

const data = JSON.parse(fs.readFileSync(path.join(root, 'data/videos.json'), 'utf8'));
const ids = data.videos.map(v => v.id);
ok(new Set(ids).size === ids.length, 'ids uniques');
ok(data.videos.every(v => v.id && v.url && v.author_handle && v.author_name && v.category && v.created_at && v.added), 'champs crédit et catégorie');
ok(data.channels[0].id === 'chats', 'chaîne chats en premier');
ok(data.videos.filter(v => v.category === 'chats').length >= 15, 'au moins 15 chats');
ok(data.daily && /^\d{4}-\d{2}-\d{2}$/.test(data.daily.date) && ids.includes(data.daily.id), 'daily date + id connu');
ok(data.recent && Array.isArray(data.recent.ids) && [4, 8, 24].includes(data.recent.windowHours) && data.recent.updatedAt, 'bloc recent');
ok(data.recent.ids.every(id => ids.includes(id)), 'recent ids connus');
ok(data.videos.every(v => v.kid_safe === true), 'toutes les vidéos publiées sont kid_safe');
ok(!JSON.stringify(data).match(/Camille|Pascal/i), 'pas de prénom de famille');

const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
for (const f of ['index.html', 'css/style.css', 'js/app.js', 'data/videos.json', 'strings/fr.json', 'manifest.webmanifest', 'og-card.png']) {
  ok(sw.includes(f), 'SW précache ' + f);
}

// refresh fallback on a copy
const tmp = '/tmp/tv-ia-refresh';
fs.rmSync(tmp, { recursive: true, force: true });
fs.cpSync(root, tmp, { recursive: true });
const dump = path.join(tmp, 'empty-dump.json');
fs.writeFileSync(dump, JSON.stringify({ data: [] }));
// Deterministic dates on the test copy: five safe videos posted 12 hours ago.
const fixturePath = path.join(tmp, 'data/videos.json');
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
fixture.videos.forEach((v, i) => {
  if (i < 5) v.created_at = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
  else if (Date.now() - new Date(v.created_at).getTime() < 8 * 3600 * 1000) {
    v.created_at = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
  }
});
fs.writeFileSync(fixturePath, JSON.stringify(fixture));
const run = spawnSync(process.execPath, [path.join(tmp, 'tools/refresh.mjs'), dump, '--since', '8h'], { encoding: 'utf8' });
ok(run.status === 0, 'refresh --since 8h exit 0');
const after = JSON.parse(fs.readFileSync(path.join(tmp, 'data/videos.json'), 'utf8'));
ok(after.recent && after.recent.requestedHours === 8, 'refresh garde requestedHours 8');
ok(after.recent.windowHours === 24 && after.recent.fallback === true, 'fallback 24 h si moins de 5 en 8 h');
ok(after.recent.ids.length >= 5, 'recent 24 h a au moins 5 ids');

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(base, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
ok(await page.locator('#appName').innerText() === 'TV IA', 'titre TV IA');
const dailyDate = await page.locator('#dailyDate').innerText();
ok(/2027/.test(dailyDate), 'date vidéo du jour affichée: ' + dailyDate);
const firstChannel = await page.locator('.channel').first().getAttribute('data-channel');
ok(firstChannel === 'chats', 'premier onglet chats');
const recentLabel = await page.locator('.channel[data-channel="recent"]').innerText();
ok(/Dernières 4 h/.test(recentLabel), 'libellé récent: ' + recentLabel);

const title1 = await page.locator('#nowTitle').innerText();
await page.locator('#nextBtn').click();
await page.waitForTimeout(300);
const title2 = await page.locator('#nowTitle').innerText();
ok(title1 !== title2, 'bouton suivante change la vidéo');
await page.locator('#prevBtn').click();
await page.waitForTimeout(300);
ok(await page.locator('#nowTitle').innerText() === title1, 'bouton précédente revient');
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(200);
ok(await page.locator('#nowTitle').innerText() === title1, 'flèche droite déplace le focus, ne change pas la vidéo');
const focused = await page.evaluate(() => document.activeElement && document.activeElement.id);
ok(!!focused || await page.evaluate(() => document.activeElement !== document.body), 'une flèche donne le focus à un élément: ' + focused);

await page.locator('#favBtn').click();
const favs = await page.evaluate(() => JSON.parse(localStorage.getItem('tv-ia-favorites') || '[]'));
ok(favs.length === 1, 'favori enregistré');
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(800);
const favs2 = await page.evaluate(() => JSON.parse(localStorage.getItem('tv-ia-favorites') || '[]'));
ok(favs2.length === 1, 'favori conservé après rechargement');
await page.locator('.channel[data-channel="favoris"]').click();
await page.waitForTimeout(400);
ok(await page.locator('#playlist button').count() === 1, 'chaîne favoris montre le favori');
await page.locator('#favBtn').click();
await page.waitForTimeout(300);
ok(await page.locator('#emptyFav').isVisible(), 'état vide des favoris');

await page.locator('.channel[data-channel="recent"]').click();
await page.waitForTimeout(400);
ok(await page.locator('#recentUpdated').innerText().then(t => /Mis à jour à \d{2}:\d{2}/.test(t)), 'mis à jour à HH:MM');

// swipe on edge zone
await page.locator('.channel[data-channel="chats"]').click();
await page.waitForTimeout(400);
const before = await page.locator('#nowTitle').innerText();
await page.evaluate(() => {
  const z = document.querySelector('.swipe-zone.right');
  const r = z.getBoundingClientRect();
  const x = r.x + r.width / 2;
  const y1 = Math.min(r.y + 280, innerHeight - 40);
  const y2 = y1 - 140;
  const opts = (y) => ({ bubbles: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'touch' });
  z.dispatchEvent(new PointerEvent('pointerdown', opts(y1)));
  z.dispatchEvent(new PointerEvent('pointerup', opts(y2)));
});
await page.waitForTimeout(400);
const afterSwipe = await page.locator('#nowTitle').innerText();
ok(before !== afterSwipe, 'glissement vers le haut = suivante');

const targets = await page.locator('#controls .ctrl').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height); }));
ok(targets.every(v => v >= 56), 'contrôles >= 56 px: ' + targets.map(v => Math.round(v)).join(','));

await ctx.setOffline(true);
await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1200);
const offlineText = await page.locator('body').innerText();
ok(/Hors ligne/.test(offlineText) && /Internet/.test(offlineText), 'message hors ligne');
await ctx.setOffline(false);

const appErrors = errors.filter(e => !/appendChild/.test(e));
ok(appErrors.length === 0, 'console appli sans erreur: ' + appErrors.slice(0, 3).join(' | '));
console.log('console all', errors.slice(0, 8));
await browser.close();
console.log(`\n${n - fail}/${n} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
