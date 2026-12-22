// Service worker: keeps a copy of the whole game on the device.
// The placeholders below are filled in by the build (see vite.config.ts).
//
// Core files install right away; age packs and age pictures are fetched only
// after the game has started (starting with the ages the current village wears).
// A new version downloads in the background and then WAITS until the next start
// or until the player accepts the "update ready" prompt.
const VERSION = '__VERSION__';
const CORE_ASSETS = "__CORE_ASSETS__";
const AGE_ASSETS = "__AGE_ASSETS__";
const CACHE = `meadowmere-${VERSION}`;
const KNOWN = new Set(
  [...CORE_ASSETS, ...Object.values(AGE_ASSETS).flat()].map((url) => new URL(url, self.location.href).href),
);

/** Caches URLs not yet stored in `CACHE` one at a time; never fails on a dropped link. */
async function cacheMissing(urls) {
  const cache = await caches.open(CACHE);
  for (const url of urls) {
    try {
      const req = new Request(url, { cache: 'reload' });
      if (await cache.match(req, { ignoreSearch: true })) continue;
      const response = await fetch(req);
      if (response.ok) await cache.put(req, response);
    } catch {
      // Offline or flaky link: keep playing, retry on the next trigger.
    }
  }
}

let ageCacheQueue = Promise.resolve();
function queueAgeCaching(priorityAges) {
  const order = [];
  const seen = new Set();
  for (const age of priorityAges ?? []) {
    const key = String(age);
    if (AGE_ASSETS[key] && !seen.has(key)) {
      seen.add(key);
      order.push(key);
    }
  }
  for (const key of Object.keys(AGE_ASSETS).sort()) {
    if (!seen.has(key)) order.push(key);
  }
  const urls = order.flatMap((key) => AGE_ASSETS[key]);
  ageCacheQueue = ageCacheQueue.then(() => cacheMissing(urls)).catch(() => undefined);
  return ageCacheQueue;
}

self.addEventListener('install', (event) => {
  // 'reload' skips the browser's own HTTP cache, which could otherwise hand
  // back the previous version's page and leave this copy pointing at files
  // that no longer exist.
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(CORE_ASSETS.map((url) => new Request(url, { cache: 'reload' })))),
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
  if (event.data === 'skip-waiting') {
    self.skipWaiting();
  } else if (event.data && event.data.type === 'cache-all-ages') {
    event.waitUntil(queueAgeCaching(event.data.priority));
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('Authorization')
      || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then((cache) => cache.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        const url = new URL(request.url);
        if (response.ok && KNOWN.has(url.origin + url.pathname)) {
          void cache.put(request, response.clone()).catch(() => undefined);
        }
        return response;
      }).catch(() => (request.mode === 'navigate' ? cache.match('./index.html') : Response.error()));
    })),
  );
});
