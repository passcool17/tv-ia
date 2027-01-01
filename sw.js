const VERSION = '1.2.2';
const CACHE = 'tv-ia-' + VERSION;
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css', 'js/app.js', 'js/extras.js', 'js/ranking.js', 'js/cinema.js', 'js/parental.js',
  'strings/fr.json', 'strings/en.json', 'data/videos.json',
  'fonts/figtree-latin.woff2', 'fonts/figtree-latin-ext.woff2',
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
  'og-card.png',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

function supportsAutoReload(client) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(false), 700);
    channel.port1.onmessage = () => { clearTimeout(timer); resolve(true); };
    try { client.postMessage({ type: 'tv-ia-sw-ping' }, [channel.port2]); }
    catch { clearTimeout(timer); resolve(false); }
  });
}

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const old = (await caches.keys()).filter((k) => k.startsWith('tv-ia-') && k !== CACHE);
    await Promise.all(old.map((k) => caches.delete(k)));
    await self.clients.claim();
    if (!old.length) return;
    // Pages still running an older app.js (1.1.1 or earlier) cannot reload themselves.
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: false });
    await Promise.all(clients.map(async (client) => {
      if (await supportsAutoReload(client)) return;
      // Do not await navigation here: it must not block activation of this worker.
      setTimeout(() => { client.navigate(client.url).catch(() => {}); }, 0);
    }));
  })());
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
    if (response.ok) {
      const key = new URL(req.url);
      key.search = '';
      await cache.put(key.href, response.clone());
      return response;
    }
    return (await cache.match(req, { ignoreSearch: true })) || response;
  } catch {
    const hit = await cache.match(req, { ignoreSearch: true });
    return hit || Response.error();
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const segments = new URL(req.url).pathname.split("/").filter(Boolean);
  if (segments.some((part, i) => (part === "data" && ["pending.json", "rejected.json"].includes(segments[i + 1]))
      || (part === "tools" && segments[i + 1] === "pending"))) {
    e.respondWith(Promise.resolve(new Response('Not found', { status: 404 })));
    return;
  }
  const u = new URL(req.url);
  if (u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((r) => (r.ok ? r : caches.open(CACHE).then((c) => c.match('index.html')))).catch(() => caches.open(CACHE).then((c) => c.match('index.html'))));
    return;
  }
  const dataPath = new URL('data/', self.registration.scope).pathname;
  if (u.pathname.startsWith(dataPath) && u.pathname.endsWith('.json')) {
    e.respondWith(networkFirst(req));
    return;
  }
  e.respondWith(caches.open(CACHE).then((c) => c.match(req, { ignoreSearch: true })).then((hit) => hit || fetch(req)));
});
