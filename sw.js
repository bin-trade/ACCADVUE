/* ACCAD PERCEPTION — cache d'interface du dashboard. Les données sont conservées par l'application, pas dans le cache réseau. */
const CACHE = 'accadp-dashboard-1.0.0';
const FILES = ['./', 'index.html', 'offline.html', 'manifest.json', 'app.js', 'dashboard.css', 'favicon.png',
  '../shared/app.css', '../shared/config.js', '../shared/core.js', '../shared/assets/logo-accad.png',
  '../perception/assets/icon-192.png', '../perception/assets/icon-512.png', '../perception/assets/icon-maskable-512.png'];
self.addEventListener('install', (event) => { self.skipWaiting(); event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES))); });
self.addEventListener('activate', (event) => event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('accadp-dashboard-') && key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(fetch(request).then((response) => { if (response.ok) caches.open(CACHE).then((cache) => cache.put(request, response.clone())); return response; })
    .catch(() => caches.match(request, { ignoreSearch: true }).then((cached) => cached || (request.mode === 'navigate' ? caches.match('./').then((home) => home || caches.match('offline.html')) : Response.error()))));
});
