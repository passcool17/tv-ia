const VERSION = '1.3.0';
const CACHE = 'tv-ia-' + VERSION;
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css', 'js/app.js', 'js/extras.js', 'js/ranking.js', 'js/cinema.js', 'js/parental.js', 'js/plus.js', 'js/feed-new.js', 'css/plus.css', 'data/devine.json', 'data/pending-manifest.json',
  'img/mascotte/mascotte-idle.svg', 'img/mascotte/mascotte-talking.svg', 'img/mascotte/mascotte-excited.svg',
  'strings/fr.json', 'strings/en.json', 'data/videos.json',
  'fonts/figtree-latin.woff2', 'fonts/figtree-latin-ext.woff2',
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
  'og-card.png',
  'audio/chat-bonjour.mp3',
  'audio/chat-video-du-jour.mp3',
  'audio/chat-regarde.mp3',
  'audio/chat-trop-drole.mp3',
  'audio/chat-encore.mp3',
  'audio/chat-devine.mp3',
  'audio/chat-bravo.mp3',
  'audio/chat-presque.mp3',
  'audio/chat-top-semaine.mp3',
  'audio/chat-bye.mp3',
  'img/devine/2136328673095725430.webp',
  'img/devine/2136512983417405729.webp',
  'img/devine/2136823113186775256.webp',
  'img/devine/2137381551977750910.webp',
  'img/devine/2137676265104757045.webp',
  'img/devine/2137848197691179378.webp',
  'img/devine/2137938660053991446.webp',
  'img/devine/2137985373733367967.webp',
  'img/devine/2138201258129563691.webp',
  'img/devine/2138484332016873479.webp',
  'img/devine/2138696276300673340.webp',
  'img/devine/2138775008134730087.webp',
  'img/devine/2138799986011697536.webp',
  'img/devine/2138825789248323879.webp',
  'img/devine/2138834880780013595.webp',
  'img/devine/2138872058939646395.webp',
  'img/devine/2138873543484149870.webp',
  'img/devine/2138937162204594643.webp',
  'img/devine/2138947363876090356.webp',
  'img/devine/2138950713225158921.webp',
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
