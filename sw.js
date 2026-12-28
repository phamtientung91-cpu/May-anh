// Giữ app chạy được khi mất mạng. Có mạng thì luôn lấy bản mới nhất.
// Mỗi lần ra bản mới: tăng số ở đây và ở ?v= trong index.html.
const CACHE = 'anh-dinh-vi-6';
const FILES = ['./', 'ui.css?v=6', 'ui.js?v=6', 'exif.js?v=6', 'stamp.js?v=6', 'address.js?v=6', 'library.js?v=6', 'camera.js?v=6', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  'fonts/oswald-latin-500-normal.woff2', ...['latin', 'latin-ext', 'vietnamese'].map(s => `fonts/roboto-condensed-${s}-500-normal.woff2`)];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    try {
      const r = await fetch(e.request.url, { cache: 'no-cache', signal: AbortSignal.timeout(4000) });
      if (r.ok) c.put(e.request, r.clone());
      return r;
    } catch { return (await c.match(e.request, { ignoreSearch: true })) || Response.error(); }
  }));
});
