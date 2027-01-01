const SCOPE_PATH = new URL(self.registration.scope).pathname;
const CACHE_PREFIX = 'sz-shell-' + encodeURIComponent(SCOPE_PATH) + '-';
const SHELL = CACHE_PREFIX + 'v5';
const CORE = ['./', './css/style.css', './js/game.js', './assets/mark.svg', './manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL).then((cache) => cache.addAll(CORE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== SHELL)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      !url.pathname.startsWith(SCOPE_PATH) || url.pathname.includes('/api/')) return;
  const shellPage = request.mode === 'navigate' &&
    (url.pathname === new URL('./', self.registration.scope).pathname ||
     url.pathname === new URL('./index.html', self.registration.scope).pathname);
  const staticAsset = ['script', 'style', 'image', 'font', 'manifest'].includes(request.destination);
  if (!shellPage && !staticAsset) return;

  event.respondWith((async () => {
    const cache = await caches.open(SHELL);
    try {
      const response = await fetch(request);
      if (response.ok) {
        try { await cache.put(request, response.clone()); } catch {}
      }
      return response;
    } catch {
      const cached = await cache.match(request);
      if (cached) return cached;
      if (shellPage) return (await cache.match(new URL('./', self.registration.scope))) || Response.error();
      return Response.error();
    }
  })());
});
