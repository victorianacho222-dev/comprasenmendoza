/* Compras en Mendoza — Service Worker (PWA) */
const CACHE_NAME = 'cem-cache-v3';
const APP_SHELL = [
  '/', 
  '/index.html',
  '/index.fixed.html',
  '/styles.fixed.css',
  '/app.fixed.js',
  '/manifest.webmanifest',
  '/manifest.json',
  '/logo.png',
  '/offline.html',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-192-maskable.png',
  '/icons/icon-512-maskable.png',
  '/icons/apple-touch-icon.png',
  '/icons/favicon-32.png',
  '/icons/favicon-16.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // cache.addAll() fails the whole install if *any* file 404s.
    // Being tolerant here makes the PWA install reliably even if a single optional
    // asset changes or wasn't uploaded.
    await Promise.allSettled(
      APP_SHELL.map(async (path) => {
        try {
          await cache.add(path);
        } catch (_) {
          // ignore missing/blocked files
        }
      })
    );
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => (k === CACHE_NAME ? null : caches.delete(k))));
    self.clients.claim();
  })());
});

function isHTMLNavigation(request) {
  return request.mode === 'navigate'
    || (request.headers.get('accept') || '').includes('text/html');
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Only handle same-origin. Let Firebase/CDNs go straight to network.
  if (url.origin !== self.location.origin) return;

  // HTML navigations: Network-first, fallback to cache/offline.
  if (isHTMLNavigation(req)) {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(CACHE_NAME);
        cache.put('/index.html', fresh.clone());
        return fresh;
      } catch (e) {
        const cache = await caches.open(CACHE_NAME);
        return (await cache.match('/index.html')) || (await cache.match('/offline.html'));
      }
    })());
    return;
  }

  // Static assets: Cache-first, then update in background.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req);
    if (cached) {
      event.waitUntil(fetch(req).then((res) => {
        if (res && res.ok) cache.put(req, res.clone());
      }).catch(() => {}));
      return cached;
    }
    try {
      const res = await fetch(req);
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    } catch (e) {
      // No cached fallback for non-HTML requests
      return cached;
    }
  })());
});
