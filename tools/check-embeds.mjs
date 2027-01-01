// Logged-out playback check. Usage: node tools/check-embeds.mjs [videos.json] [out.json]
import { chromium } from '/workspace/pilier-work/node_modules/playwright-core/index.mjs';
import fs from 'fs';
import http from 'http';
const file = process.argv[2] || new URL('../data/videos.json', import.meta.url).pathname;
const outFile = process.argv[3] || '/workspace/qa/tv-ia/embed-check.json';
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const videos = data.videos || data;
const pageHtml = (v) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>
<blockquote class="twitter-tweet" data-theme="dark" data-dnt="true"><a href="${v.url}"></a></blockquote>
<script async src="https://platform.twitter.com/widgets.js" charset="utf-8"><\/script></body></html>`;
const server = http.createServer((req, res) => {
  const id = new URL(req.url, 'http://x').searchParams.get('id');
  const v = videos.find(x => x.id === id) || videos[0];
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(pageHtml(v));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true });
const results = [];
async function checkOne(v) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true });
  const page = await ctx.newPage();
  const rec = { id: v.id, url: v.url, rendered: false, hasVideo: false, played: false, gate: [], currentTime: 0, duration: null, error: null };
  try {
    await page.goto(`http://127.0.0.1:${port}/?id=${v.id}`, { waitUntil: 'load', timeout: 30000 });
    let frame = null;
    for (let k = 0; k < 30 && !frame; k++) {
      await page.waitForTimeout(500);
      frame = page.frames().find(f => f.url().includes('/embed/Tweet.html')) || null;
    }
    if (!frame) { rec.error = 'embed iframe missing'; results.push(rec); await ctx.close(); return; }
    rec.rendered = true;
    await page.waitForTimeout(2500);
    const scan = async () => frame.evaluate(() => {
      const t = document.body ? document.body.innerText : '';
      const gates = ['Log in', 'Sign up to', 'sensitive content', 'Sensitive content', 'age-restricted', 'Age-restricted', 'may contain sensitive', 'Something went wrong', 'This post is unavailable', 'post is unavailable', 'Hmm...this page', 'Nothing to see here'];
      const v = document.querySelector('video');
      return { hits: gates.filter(s => t.includes(s)), hasVideo: !!v, t: v ? v.currentTime : 0, paused: v ? v.paused : null, dur: v ? v.duration : null, text: t.replace(/\s+/g, ' ').slice(0, 180) };
    });
    let s = await scan();
    rec.gate = s.hits;
    rec.hasVideo = s.hasVideo;
    rec.sample = s.text;
    if (s.hasVideo && s.hits.length === 0) {
      const btn = frame.locator('[aria-label^="Play Video"]').first();
      try { await btn.click({ timeout: 5000 }); } catch (e) {
        try { await frame.locator('video').first().click({ timeout: 3000, force: true }); } catch (e2) { rec.error = 'play click failed'; }
      }
      await page.waitForTimeout(3500);
      s = await scan();
      if (s.t < 0.4) {
        try { await btn.click({ timeout: 3000 }); } catch {}
        await page.waitForTimeout(3000);
        s = await scan();
      }
      rec.currentTime = +Number(s.t).toFixed(2);
      rec.duration = s.dur && isFinite(s.dur) ? +Number(s.dur).toFixed(2) : null;
      rec.played = s.t >= 0.4 && s.paused === false || s.t >= 0.4;
      rec.gate = s.hits;
    }
  } catch (e) {
    rec.error = String(e.message || e).slice(0, 160);
  }
  results.push(rec);
  await ctx.close();
}
const queue = [...videos];
async function worker() { while (queue.length) { const v = queue.shift(); await checkOne(v); } }
await Promise.all([worker(), worker(), worker()]);
await browser.close();
server.close();
results.sort((a, b) => a.id.localeCompare(b.id));
fs.mkdirSync(outFile.replace(/\/[^/]+$/, ''), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify({ checked_at: new Date().toISOString(), profile: 'fresh context, no X login', viewport: '1280x800', results }, null, 1));
const bad = results.filter(r => !r.played || r.gate.length);
console.log(`checked ${results.length}, played ${results.filter(r => r.played).length}, failed ${bad.length}`);
for (const r of results) console.log([r.played ? 'PLAY' : 'FAIL', r.id, 't=' + r.currentTime, 'dur=' + r.duration, r.gate.join('/') || '', r.error || ''].join(' '));
