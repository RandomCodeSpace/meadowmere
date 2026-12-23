// Service worker: keeps a copy of the whole game on the device.
// The placeholders below are filled in by the build (see vite.config.ts).
//
// Core files (including age 1) install right away; ages 2..7 are fetched after
// the game has started. On an update, every age asset already held in an older
// cache is installed for the new version inside `install` before the update is
// offered, and unchanged files (by filename hash or STATIC_HASHES) are copied
// from the old cache instead of downloaded again.
const VERSION = '__VERSION__';
const CORE_ASSETS = "__CORE_ASSETS__";
const AGE_ASSETS = "__AGE_ASSETS__";
const MENU_THUMBS = "__MENU_THUMBS__";
const STATIC_HASHES = "__STATIC_HASHES__";
const CACHE = `meadowmere-${VERSION}`;
const HASHES_KEY = './__hashes__';
const ALL_AGE_URLS = Object.values(AGE_ASSETS).flat();
const KNOWN = new Set(
  ['./', ...CORE_ASSETS, ...ALL_AGE_URLS].map((url) => new URL(url, self.location.href).href),
);
// 1x1 transparent PNG returned on an offline thumbnail miss so <img> stays quiet
// (no console error, no broken-image icon) and is never stored in cache.
const EMPTY_PNG = Uint8Array.from(atob(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
), (c) => c.charCodeAt(0));

/** True when a URL carries a content hash in its filename (immutable across releases). */
function isHashedUrl(absUrl) {
  const path = new URL(absUrl).pathname;
  return /\/(?:assets\/[^/]+-[A-Za-z0-9_-]{6,}\.(?:js|css)|(?:models-(?:base|a[1-7]|festivals|landmarks|tower_of_light|wind_garden|sky_lift)|land)\.[0-9a-f]{8}\.bin|thumbs\/[^/]+\.[0-9a-f]{8}\.png)$/.test(path);
}

/** Logical identity of a deferred asset, ignoring its content hash, so updates match older caches. */
function logicalAgeKey(absUrl) {
  const path = new URL(absUrl).pathname;
  const mModel = /\/(models-(?:a[2-7]|festivals|landmarks|tower_of_light|wind_garden|sky_lift))(?:\.[0-9a-f]{8})?\.bin$/.exec(path);
  if (mModel) return `${mModel[1]}.bin`;
  const mThumb = /\/(thumbs\/(?:[^/]+_a[2-7]|festival_(?!tent(?:\.[0-9a-f]{8})?\.png$)[^/]+|[a-z_]+_[0-3]|(?:tower_of_light|wind_garden|sky_lift)_[1-8]))(?:\.[0-9a-f]{8})?\.png$/.exec(path);
  if (mThumb) return `${mThumb[1]}.png`;
  const mExtra = /\/(probe\.html|icons\/(?:research\.webp|emblems\.webp|icon-(?:192|512|maskable-512)\.png|apple-touch-icon\.png))$/.exec(path);
  if (mExtra) return mExtra[1];
  return null;
}

/** Scans older `meadowmere-*` caches for reusable responses and already-cached age assets. */
async function inspectOldCaches() {
  const keys = (await caches.keys()).filter((k) => k.startsWith('meadowmere-') && k !== CACHE);
  const byUrl = new Map();
  const staticHashes = new Map();
  const heldAgeKeys = new Set();
  for (const key of keys) {
    const oldCache = await caches.open(key);
    const hashRes = await oldCache.match(HASHES_KEY);
    if (hashRes) {
      try {
        const parsed = await hashRes.json();
        if (parsed && typeof parsed === 'object') {
          for (const [rel, h] of Object.entries(parsed)) {
            const abs = new URL(rel, self.location.href).href;
            if (!staticHashes.has(abs)) staticHashes.set(abs, h);
          }
        }
      } catch {
        // Corrupt metadata: fall back to fetching static files fresh.
      }
    }
    for (const req of await oldCache.keys()) {
      const abs = new URL(req.url).origin + new URL(req.url).pathname;
      if (!byUrl.has(abs)) byUrl.set(abs, { cache: oldCache, req });
      if (/\/models\.bin$/.test(new URL(abs).pathname)) {
        // Legacy live cache kept every age in one models.bin: treat all age packs as held.
        for (const age of Object.keys(AGE_ASSETS)) heldAgeKeys.add(`models-a${age}.bin`);
        continue;
      }
      const ageKey = logicalAgeKey(abs);
      if (ageKey) heldAgeKeys.add(ageKey);
    }
  }
  return { byUrl, staticHashes, heldAgeKeys };
}

/** Copies an unchanged file from an older cache when possible, else downloads it (reusing HTTP cache for hashed/first-visit assets). */
async function storeAsset(cache, url, old) {
  const abs = new URL(url, self.location.href).href;
  const hashed = isHashedUrl(abs);
  // Content-hashed files are immutable, and on a first visit (no older cache) the browser HTTP
  // cache can only hold the files just fetched for this release — avoid downloading them twice.
  const cacheMode = hashed || (old.byUrl.size === 0 && url !== './index.html') ? 'default' : 'reload';
  const req = new Request(url, { cache: cacheMode });
  if (await cache.match(req, { ignoreSearch: true })) return;
  const reusable = hashed
    || (Object.hasOwn(STATIC_HASHES, url) && old.staticHashes.get(abs) === STATIC_HASHES[url]);
  if (reusable) {
    const prev = old.byUrl.get(abs);
    if (prev) {
      const res = await prev.cache.match(prev.req);
      if (res && res.ok) {
        await cache.put(req, res.clone());
        return;
      }
    }
  }
  const response = await fetch(req);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  // Store index.html under both './index.html' and './' so navigation to root never causes a second download.
  if (url === './index.html') await cache.put(new Request('./'), response.clone());
  await cache.put(req, response);
}

/** Timestamp of the most recent page navigation so background caching yields during startup. */
let lastNavAt = 0;

/** Caches URLs not yet stored in `CACHE` (small pictures in batches of 6, large packs one at a time); never fails on a dropped link. */
async function cacheMissing(urls) {
  const cache = await caches.open(CACHE);
  const existing = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
  const pending = [];
  const seen = new Set();
  for (const url of urls) {
    const abs = new URL(url, self.location.href);
    if (existing.has(abs.pathname) || seen.has(abs.pathname)) continue;
    seen.add(abs.pathname);
    pending.push({ url, abs });
  }
  const fetchOne = async ({ url, abs }) => {
    try {
      const req = new Request(url, { cache: isHashedUrl(abs.href) ? 'default' : 'reload' });
      const response = await fetch(req);
      if (response.ok) {
        await cache.put(req, response);
        existing.add(abs.pathname);
      }
    } catch {
      // Offline or flaky link: keep playing, retry on the next trigger.
    }
  };
  const SMALL_BATCH = 6;
  for (let i = 0; i < pending.length;) {
    while (Date.now() - lastNavAt < 2500) {
      await new Promise((r) => setTimeout(r, 250));
    }
    if (pending[i].url.endsWith('.bin')) {
      await fetchOne(pending[i++]);
      continue;
    }
    const batch = [];
    while (i < pending.length && batch.length < SMALL_BATCH && !pending[i].url.endsWith('.bin')) {
      batch.push(pending[i++]);
    }
    await Promise.all(batch.map(fetchOne));
  }
}

let ageCacheQueue = Promise.resolve();
function queueAgeCaching(priorityAges, ownAge) {
  const ageKeys = ['2', '3', '4', '5', '6', '7'].filter((k) => AGE_ASSETS[k]);
  const otherKeys = Object.keys(AGE_ASSETS).filter((k) => !ageKeys.includes(k)).sort();
  const orderedAges = [];
  const seen = new Set();
  for (const age of priorityAges ?? []) {
    const key = String(age);
    if (AGE_ASSETS[key] && !seen.has(key)) {
      seen.add(key);
      orderedAges.push(key);
    }
  }
  for (const key of ageKeys) {
    if (!seen.has(key)) orderedAges.push(key);
  }
  const isThumb = (u) => u.includes('/thumbs/');
  const villageAge = String(ownAge ?? priorityAges?.[0] ?? 1);
  // 1. Menu pictures of the village's own age right away (before models, other ages, and landmarks).
  // 2. Remaining menu pictures of priority and other ages.
  // 3. Model packs of priority ages, then other ages, then festivals/landmarks/Great Works/extra.
  const urls = [
    ...(MENU_THUMBS[villageAge] ?? []),
    ...orderedAges.flatMap((key) => AGE_ASSETS[key].filter(isThumb)),
    ...orderedAges.flatMap((key) => AGE_ASSETS[key].filter((u) => !isThumb(u))),
    ...otherKeys.flatMap((key) => AGE_ASSETS[key]),
  ];
  ageCacheQueue = ageCacheQueue.then(() => cacheMissing(urls)).catch(() => undefined);
  return ageCacheQueue;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const old = await inspectOldCaches();
    // Install core assets plus every age asset held by any older cache so the
    // update is offered only once offline play is complete for this player.
    const toInstall = [...CORE_ASSETS];
    for (const url of ALL_AGE_URLS) {
      const key = logicalAgeKey(new URL(url, self.location.href).href);
      if (key && old.heldAgeKeys.has(key)) toInstall.push(url);
    }
    const BATCH = 6;
    for (let i = 0; i < toInstall.length; i += BATCH) {
      await Promise.all(toInstall.slice(i, i + BATCH).map((url) => storeAsset(cache, url, old)));
    }
    await cache.put(
      new Request(HASHES_KEY),
      new Response(JSON.stringify(STATIC_HASHES), { headers: { 'Content-Type': 'application/json' } }),
    );
  })());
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
    event.waitUntil(queueAgeCaching(event.data.priority, event.data.age));
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('Authorization')
      || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === 'navigate') lastNavAt = Date.now();
  event.respondWith(
    caches.open(CACHE).then((cache) => cache.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        const url = new URL(request.url);
        if (response.ok && KNOWN.has(url.origin + url.pathname)) {
          const key = url.search ? new Request(url.origin + url.pathname) : request;
          void cache.put(key, response.clone()).catch(() => undefined);
        }
        return response;
      }).catch(() => {
        if (request.mode === 'navigate') return cache.match('./index.html');
        if (/\/thumbs\/[^/]+\.png$/.test(new URL(request.url).pathname)) {
          return new Response(EMPTY_PNG, {
            status: 200,
            headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' },
          });
        }
        return Response.error();
      });
    })),
  );
});
