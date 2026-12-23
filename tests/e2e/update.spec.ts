// The update flow: a game already installed (its service worker controls the
// page) learns that a new version was published, offers it, and switches to it
// when the player taps the offer, keeping the village.
//
// Each test runs its own server for the built game (dist/, built by the config's
// web server before any test starts), on a port of its own so its storage and
// service worker are its own. Publishing the second version swaps in a copy of
// sw.js with a different version (as a real release would have) and a marked
// index.html, so the page can tell which version it runs.

import { expect, type Page } from '@playwright/test';
import { preview, type PreviewServer } from 'vite';
import { thumbnailKeys } from '../../src/render/pack';
import { BUILDINGS } from '../../src/sim/defs';
import { LAST_AGE, lookModel, lookOf } from '../../src/sim/looks';
import { serialize } from '../../src/sim/save';
import { BENCH_SEED, buildBenchmarkVillage } from '../../tools/perf/village';
import {
  SAVE_KEY, findSpot, layout, ofKind, pickBuilding, putToolAway, snapshot, tapMap, test, waitForGame, type GameWindow,
} from './helpers';

interface Site {
  url: string;
  /** Paths requested from the server since the last `clearRequests()`. */
  requests: string[];
  clearRequests(): void;
  /** Serves the second version from now on. With `changeAge4`, also re-hashes models-a4 and the JS bundle. */
  publishSecondVersion(options?: { changeAge4?: boolean }): Promise<{ newAge4?: string }>;
  /** Serves a minimal legacy service worker (`models.bin` + unhashed thumbnails, no `__hashes__`), or restores the built site. */
  serveLegacy(on: boolean): void;
  close(): Promise<void>;
}

const LEGACY_SW = `
const CACHE = 'meadowmere-legacy';
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll([
      './',
      './index.html',
      './models.bin',
      './thumbs/cottage_a2.png',
      './thumbs/townhall_a4.png',
    ])),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener('fetch', () => {});
`;

/** Serves dist/ with Vite's own preview server, with the second version's files layered on top once published. */
async function startSite(): Promise<Site> {
  let overrides = new Map<string, { type: string; body: string | Uint8Array }>();
  const requests: string[] = [];
  const server: PreviewServer = await preview({
    configFile: false,
    logLevel: 'silent',
    build: { outDir: 'dist' },
    preview: { host: '127.0.0.1', port: 0, open: false },
    plugins: [{
      name: 'e2e-second-version',
      configurePreviewServer(s) {
        s.middlewares.use((request, response, next) => {
          const path = new URL((request as { url?: string }).url ?? '/', 'http://x').pathname;
          requests.push(path);
          const file = overrides.get(path === '/' ? '/index.html' : path);
          if (!file) {
            next();
            return;
          }
          response.setHeader('Content-Type', file.type);
          response.setHeader('Cache-Control', 'no-cache');
          response.end(file.body);
        });
      },
    }],
  });
  const url = server.resolvedUrls?.local[0];
  expect(url, 'the test server is listening').toBeTruthy();
  return {
    url: url!,
    requests,
    clearRequests() {
      requests.length = 0;
    },
    async publishSecondVersion(options = {}) {
      let sw = await (await fetch(new URL('sw.js', url))).text();
      const version = /const VERSION = '([^']+)'/.exec(sw)?.[1];
      expect(version, 'the built sw.js names its version').toBeTruthy();
      let html = await (await fetch(new URL('index.html', url))).text();
      expect(html).toContain('</head>');
      sw = sw.replace(`const VERSION = '${version}'`, `const VERSION = '${version}-next'`);
      html = html.replace('</head>', '<meta name="e2e-release" content="next"></head>');
      const nextOverrides = new Map<string, { type: string; body: string | Uint8Array }>();
      let newAge4: string | undefined;
      if (options.changeAge4) {
        const age4Match = /models-a4\.([0-9a-f]{8})\.bin/.exec(sw);
        expect(age4Match, 'sw.js lists a hashed models-a4 pack').toBeTruthy();
        const oldAge4 = age4Match![0]!;
        newAge4 = 'models-a4.00000002.bin';
        const age4Bytes = new Uint8Array(await (await fetch(new URL(oldAge4, url))).arrayBuffer());
        const jsMatch = /assets\/index-[A-Za-z0-9_-]+\.js/.exec(html);
        expect(jsMatch, 'index.html references the hashed entry bundle').toBeTruthy();
        const oldJs = jsMatch![0]!;
        const oldJsBase = oldJs.slice('assets/'.length);
        const newJsBase = 'index-next0002.js';
        const newJs = `assets/${newJsBase}`;
        let jsText = (await (await fetch(new URL(oldJs, url))).text()).replaceAll(oldAge4, newAge4);
        sw = sw.replaceAll(oldAge4, newAge4).replaceAll(oldJs, newJs);
        html = html.replaceAll(oldAge4, newAge4).replaceAll(oldJs, newJs);
        // Any split chunk (such as cloud sync when VITE_CLOUD_URL is set) that imports the entry bundle
        // must also point at the new entry bundle so v2 stays self-contained offline.
        const extraChunks = [...new Set(sw.match(/assets\/(?!index-)[A-Za-z0-9_-]+\.js/g) ?? [])];
        for (const oldChunk of extraChunks) {
          const chunkText = await (await fetch(new URL(oldChunk, url))).text();
          if (!chunkText.includes(oldJsBase)) continue;
          const oldChunkBase = oldChunk.slice('assets/'.length);
          const prefix = oldChunkBase.split('-')[0]!;
          const newChunkBase = `${prefix}-next0002.js`;
          const newChunk = `assets/${newChunkBase}`;
          jsText = jsText.replaceAll(oldChunkBase, newChunkBase);
          sw = sw.replaceAll(oldChunk, newChunk);
          nextOverrides.set(`/${newChunk}`, { type: 'text/javascript', body: chunkText.replaceAll(oldJsBase, newJsBase) });
        }
        nextOverrides.set(`/${newAge4}`, { type: 'application/octet-stream', body: age4Bytes });
        nextOverrides.set(`/${newJs}`, { type: 'text/javascript', body: jsText });
      }
      nextOverrides.set('/sw.js', { type: 'text/javascript', body: sw });
      nextOverrides.set('/index.html', { type: 'text/html', body: html });
      overrides = nextOverrides;
      return { newAge4 };
    },
    serveLegacy(on: boolean) {
      if (!on) {
        overrides = new Map();
        return;
      }
      overrides = new Map<string, { type: string; body: string | Uint8Array }>([
        ['/sw.js', { type: 'text/javascript', body: LEGACY_SW }],
        ['/index.html', { type: 'text/html', body: '<!doctype html><title>Legacy</title><script>navigator.serviceWorker.register("./sw.js");</script>' }],
        ['/models.bin', { type: 'application/octet-stream', body: new Uint8Array([1, 2, 3, 4]) }],
        ['/thumbs/cottage_a2.png', { type: 'image/png', body: new Uint8Array([137, 80, 78, 71]) }],
        ['/thumbs/townhall_a4.png', { type: 'image/png', body: new Uint8Array([137, 80, 78, 71]) }],
      ]);
    },
    close: () => server.close(),
  };
}

const release = (page: Page): Promise<string> =>
  page.evaluate(() => document.querySelector('meta[name="e2e-release"]')?.getAttribute('content') ?? 'first');

const cacheNames = (page: Page): Promise<string[]> => page.evaluate(() => caches.keys());

async function waitForController(page: Page): Promise<void> {
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30_000 });
}

/** What the browser does from time to time on its own: ask the server for a newer sw.js. */
async function checkForUpdate(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    await registration!.update();
  });
}

/** Marks the current document, to tell later whether the page was reloaded. */
const mark = (page: Page): Promise<void> => page.evaluate(() => { (window as unknown as { e2eMark: boolean }).e2eMark = true; });
const marked = (page: Page): Promise<boolean> => page.evaluate(() => !!(window as unknown as { e2eMark?: boolean }).e2eMark);

let site: Site;
test.beforeEach(async () => {
  site = await startSite();
});
test.afterEach(async () => {
  await site.close();
});

/** Waits until the browser has finished downloading a new version that now waits to take over. */
async function waitForWaitingVersion(page: Page): Promise<void> {
  // expect.poll, not waitForFunction: the check is asynchronous.
  await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting), { timeout: 60_000 }).toBe(true);
}

test('returning to an installed game offers a new version and tapping it keeps the village', async ({ page }) => {
  await page.goto(site.url);
  await waitForGame(page);
  expect(await page.evaluate(() => window.isSecureContext)).toBe(true);
  await waitForController(page);

  // Resume from the stored copy before making changes to the village.
  await page.reload();
  await waitForGame(page);
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  expect(await release(page)).toBe('first');
  const firstCaches = await cacheNames(page);
  expect(firstCaches).toHaveLength(1);

  // A village worth keeping: one cottage.
  await pickBuilding(page, 'cottage');
  const spot = await findSpot(page, BUILDINGS.cottage.w, BUILDINGS.cottage.h);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(async () => ofKind(await snapshot(page), 'cottage').length).toBe(1);
  await putToolAway(page);

  // The app stays open while a new version is published. Bring it back to the foreground.
  await site.publishSecondVersion();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const offer = page.locator('#update');
  await expect(offer).toBeVisible();
  // It waits for the player: the page still runs the first version.
  expect(await release(page)).toBe('first');

  // ---- Tap it ----
  const kept = await snapshot(page);
  await mark(page);
  await offer.tap();
  await expect.poll(() => marked(page).catch(() => true), { message: 'the page reloads' }).toBe(false);
  await waitForGame(page);
  expect(await release(page)).toBe('next');
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // Only the new version's copy is kept.
  const stored = await cacheNames(page);
  expect(stored).toHaveLength(1);
  expect(stored[0]).not.toBe(firstCaches[0]);
  // The same village, saved on the way.
  const after = await snapshot(page);
  expect(after.seed).toBe(kept.seed);
  expect(layout(after)).toEqual(layout(kept));
  await expect(page.locator('#update')).toHaveCount(0);
});

test('the session that first installed the game checks for an update when it comes back online', async ({ page }) => {
  await page.goto(site.url);
  await waitForGame(page);
  await mark(page);
  await waitForController(page);
  // Taking control the first time does not reload the page, and offers nothing.
  expect(await marked(page)).toBe(true);
  await expect(page.locator('#update')).toHaveCount(0);
  const kept = await snapshot(page);

  await page.context().setOffline(true);
  await site.publishSecondVersion();
  await page.context().setOffline(false);
  const offer = page.locator('#update');
  await expect(offer).toBeVisible();
  await offer.tap();
  // The page moves on to the new version instead of sticking on "Updating…".
  await expect.poll(() => marked(page).catch(() => true), { message: 'the page reloads' }).toBe(false);
  await waitForGame(page);
  expect(await release(page)).toBe('next');
  await expect(page.locator('#update')).toHaveCount(0);
  expect(layout(await snapshot(page))).toEqual(layout(kept));
});

test('a new version downloaded during one session is offered when the game next starts', async ({ page }) => {
  await page.goto(site.url);
  await waitForGame(page);
  await waitForController(page);
  const kept = await snapshot(page);

  // The browser fetches the new version in the background and keeps it waiting.
  await site.publishSecondVersion();
  await checkForUpdate(page);
  await waitForWaitingVersion(page);

  // Next start: still the first version, with the waiting one offered at once.
  await page.reload();
  await waitForGame(page);
  expect(await release(page)).toBe('first');
  const offer = page.locator('#update');
  await expect(offer).toBeVisible();

  await mark(page);
  await offer.tap();
  await expect.poll(() => marked(page).catch(() => true), { message: 'the page reloads' }).toBe(false);
  await waitForGame(page);
  expect(await release(page)).toBe('next');
  await expect(page.locator('#update')).toHaveCount(0);
  expect(layout(await snapshot(page))).toEqual(layout(kept));
});

test('a grown village keeps all ages offline after an update and reuses unchanged files from the old cache', async ({ page, context }) => {
  const grown = buildBenchmarkVillage(BENCH_SEED);
  const save = serialize(grown, Date.now());
  await page.addInitScript(({ key, data }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data));
  }, { key: SAVE_KEY, data: save });

  await page.goto(site.url);
  await waitForGame(page);
  await waitForController(page);

  // Wait until all model packs and all shipped thumbnails are stored in the v1 cache.
  const expectedThumbs = thumbnailKeys().length;
  await expect.poll(() => page.evaluate(async () => {
    const keys = await caches.keys();
    if (!keys.length) return { packs: [] as string[], land: 0, thumbs: 0 };
    const cache = await caches.open(keys[0]!);
    const paths = (await cache.keys()).map((r) => new URL(r.url).pathname);
    const packs = paths
      .map((p) => p.split('/').pop()!)
      .filter((f) => /^models-(?:base|a[1-7])\.[0-9a-f]{8}\.bin$/.test(f))
      .map((f) => f.replace(/\.[0-9a-f]{8}\.bin$/, '.bin'))
      .sort();
    const land = paths.map((p) => p.split('/').pop()!).filter((f) => /^land\.[0-9a-f]{8}\.bin$/.test(f)).length;
    const thumbs = paths.filter((p) => /\/thumbs\/[^/]+\.[0-9a-f]{8}\.png$/.test(p)).length;
    return { packs, land, thumbs };
  }), { timeout: 30_000 }).toEqual({
    packs: [...Array.from({ length: LAST_AGE }, (_, i) => `models-a${i + 1}.bin`), 'models-base.bin'],
    land: 1,
    thumbs: expectedThumbs,
  });

  // Publish v2 with a changed models-a4 pack and entry JS; all other packs, thumbnails and icons are unchanged.
  const { newAge4 } = await site.publishSecondVersion({ changeAge4: true });
  site.clearRequests();
  await checkForUpdate(page);
  const offer = page.locator('#update');
  await expect(offer).toBeVisible();

  // Only changed files were downloaded during v2 install; unchanged packs and thumbnails were copied from v1's cache.
  const downloaded = site.requests.slice();
  expect(downloaded).toContain(`/${newAge4}`);
  expect(downloaded.filter((p) => /^\/models-(?:base|a[1235])\./.test(p))).toEqual([]);
  expect(downloaded.filter((p) => /^\/land\./.test(p))).toEqual([]);
  expect(downloaded.filter((p) => p.startsWith('/thumbs/'))).toEqual([]);
  expect(downloaded.filter((p) => p.startsWith('/icons/') || p.startsWith('/fonts/'))).toEqual([]);

  // Accept the update so v2 activates and deletes the v1 cache, then go offline immediately and reload.
  await mark(page);
  await offer.tap();
  await expect.poll(() => marked(page).catch(() => true), { message: 'the page reloads into v2' }).toBe(false);
  await waitForGame(page);
  expect(await release(page)).toBe('next');

  await context.setOffline(true);
  await page.reload();
  await waitForGame(page);
  expect(await release(page)).toBe('next');
  expect(await cacheNames(page)).toHaveLength(1);

  // Every look-bearing building in the grown village wears its exact loaded age model offline.
  const check = await page.evaluate(() => {
    const g = (window as GameWindow).meadowmere!;
    const r = g.renderer as unknown as {
      buildingModel(id: number): string | undefined;
      models: { has(key: string): boolean };
    };
    return {
      era: g.state.era,
      buildings: g.state.buildings.map((b) => {
        const drawn = r.buildingModel(b.id);
        return { kind: b.kind, drawn, loaded: drawn ? r.models.has(drawn) : true };
      }),
    };
  });
  expect(check.era).toBe(grown.era);
  const wrong = check.buildings.filter((b) => {
    const want = lookModel(b.kind, check.era);
    if (!want) return false;
    const expectedLook = lookOf(want);
    const drawnLook = b.drawn ? lookOf(b.drawn) : null;
    return !b.loaded || !drawnLook || drawnLook.kind !== expectedLook?.kind || drawnLook.age !== expectedLook.age;
  });
  expect(wrong, 'every building wears its loaded age look offline after updating').toEqual([]);
  await context.setOffline(false);
});

test('updating from the live legacy cache (models.bin and unhashed thumbs) installs all age packs before going offline', async ({ page, context }) => {
  const grown = buildBenchmarkVillage(BENCH_SEED);
  const save = serialize(grown, Date.now());
  await page.addInitScript(({ key, data }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data));
  }, { key: SAVE_KEY, data: save });

  // First visit runs the legacy release: one models.bin and unhashed thumbs, no __hashes__.
  site.serveLegacy(true);
  await page.goto(site.url);
  await waitForController(page);
  expect(await cacheNames(page)).toEqual(['meadowmere-legacy']);

  // Deploy the new split-pack build and let its service worker install while online.
  site.serveLegacy(false);
  await checkForUpdate(page);
  await waitForWaitingVersion(page);

  // Activate the waiting worker (deleting meadowmere-legacy), then cut the network
  // BEFORE the new game ever loads so no background age caching can run.
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    reg!.waiting!.postMessage('skip-waiting');
  });
  await expect.poll(() => cacheNames(page), { timeout: 15_000 }).toHaveLength(1);
  await expect.poll(async () => (await cacheNames(page))[0]).not.toBe('meadowmere-legacy');

  await context.setOffline(true);
  await page.reload();
  await waitForGame(page);
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  // Every look-bearing building in the grown village wears its exact loaded age model offline.
  const check = await page.evaluate(() => {
    const g = (window as GameWindow).meadowmere!;
    const r = g.renderer as unknown as {
      buildingModel(id: number): string | undefined;
      models: { has(key: string): boolean };
    };
    return {
      era: g.state.era,
      buildings: g.state.buildings.map((b) => {
        const drawn = r.buildingModel(b.id);
        return { kind: b.kind, drawn, loaded: drawn ? r.models.has(drawn) : true };
      }),
    };
  });
  expect(check.era).toBe(grown.era);
  const wrong = check.buildings.filter((b) => {
    const want = lookModel(b.kind, check.era);
    if (!want) return false;
    const expectedLook = lookOf(want);
    const drawnLook = b.drawn ? lookOf(b.drawn) : null;
    return !b.loaded || !drawnLook || drawnLook.kind !== expectedLook?.kind || drawnLook.age !== expectedLook.age;
  });
  expect(wrong, 'every building wears its right age look offline after updating from models.bin').toEqual([]);
  await context.setOffline(false);
});

test('a village with landmarks takes their pack along into an update without loading it again', async ({ page }) => {
  await page.goto(`${site.url}?landmarks=3`);
  await waitForGame(page);
  await waitForController(page);
  /** The stored copies of the game that hold the landmarks. */
  const held = () => page.evaluate(async () => {
    const holding: string[] = [];
    for (const key of await caches.keys()) if ((await (await caches.open(key)).keys()).some((r) => r.url.includes('models-landmarks'))) holding.push(key);
    return holding;
  });
  await expect.poll(held, { timeout: 30_000 }).toHaveLength(1);
  await site.publishSecondVersion();
  site.clearRequests();
  await checkForUpdate(page);
  await expect(page.locator('#update')).toBeVisible();
  expect(await held()).toHaveLength(2);
  expect(site.requests.filter((p) => p.includes('models-landmarks'))).toEqual([]);
});
