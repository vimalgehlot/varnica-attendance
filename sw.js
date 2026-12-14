// ============================================================
// VARNICA JEWELS — Service Worker v4.0
// Fixes: (1) the page now always asks the server for the newest app file first and
// only uses the saved copy when the network is down, so phones cannot get stuck on
// an old index.html; (2) the saved copy is made in a safe way (no "clone" error);
// (3) API calls are never saved or intercepted.
// ============================================================
const CACHE_NAME = 'varnica-v82';
const CACHE_FILES = ['./', './index.html', './manifest.json'];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(c =>
      // cache:'reload' skips the browser's own old copy, so the NEW file is saved
      Promise.all(CACHE_FILES.map(f =>
        fetch(new Request(f, {cache: 'reload'})).then(r => (r && r.ok) ? c.put(f, r) : null).catch(() => null)
      ))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Network first (with a short wait), saved copy only if the network fails.
function networkFirst(req, fallbackKey) {
  return new Promise(resolve => {
    let done = false;
    const useCache = () => caches.match(req, {ignoreSearch: true}).then(c => c || caches.match(fallbackKey));
    const timer = setTimeout(() => {
      if (done) return;
      useCache().then(c => { if (c && !done) { done = true; resolve(c); } });
    }, 4000);
    // 'no-cache' = ask the server if the file changed (cheap 304 when it did not)
    fetch(req, {cache: 'no-cache'}).then(res => {
      clearTimeout(timer);
      if (res && res.status === 200 && res.type === 'basic') {
        const copy1 = res.clone(), copy2 = res.clone();   // clone BEFORE the page reads it
        caches.open(CACHE_NAME).then(c => Promise.all([c.put(req, copy1), c.put(fallbackKey, copy2)])).catch(() => {});
      }
      if (!done) { done = true; resolve(res); }
    }).catch(() => {
      clearTimeout(timer);
      useCache().then(c => { if (!done) { done = true; resolve(c || Response.error()); } });
    });
  });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;          // Google, CDNs, face models: browser handles
  if (url.pathname.startsWith('/api/')) return;             // API and photos: never touched
  const isPage = req.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('/index.html');
  if (isPage) { e.respondWith(networkFirst(req, './index.html')); return; }
  if (url.pathname.endsWith('/sw.js')) return;
  // Other small files (manifest, icons): saved copy first, refreshed quietly
  e.respondWith(
    caches.match(req).then(cached => {
      const net = fetch(req).then(res => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      return cached || net;
    })
  );
});
