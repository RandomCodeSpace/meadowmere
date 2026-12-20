// Service worker: keeps a copy of the whole game on the device.
// The two placeholders below are filled in by the build (see vite.config.ts).
//
// A new version downloads in the background and then WAITS. It only takes over
// when the game is next started, or when the player accepts the "update ready"
// prompt. Swapping files under a running page would mix two versions.
const VERSION = '__VERSION__';
const ASSETS = "__ASSETS__";
const CACHE = `meadowmere-${VERSION}`;

self.addEventListener('install', (event) => {
  // 'reload' skips the browser's own HTTP cache, which could otherwise hand
  // back the previous version's page and leave this copy pointing at files
  // that no longer exist.
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Only this game's old copies: other sites on the same address keep theirs.
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith('meadowmere-') && key !== CACHE).map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('Authorization')
      || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then((cache) => cache.match(request, { ignoreSearch: true })).then((cached) => {
      if (cached) return cached;
      return fetch(request).catch(() => (request.mode === 'navigate' ? caches.match('./index.html') : Response.error()));
    }),
  );
});
