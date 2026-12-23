// Lazy-loaded UI panels (src/ui/panels.ts):
// (a) a tap before panels.js arrives is not lost;
// (b) if a deployment removes old panels-<hash>.js while a page is open, the
//     service worker serves it from cache, or an uncached page saves and offers
//     reload into the new version instead of going dead;
// (c) offline right after a first visit, Build, a building, the map and
//     Settings all open cleanly.

import { expect, type Page } from '@playwright/test';
import { preview, type PreviewServer } from 'vite';
import { BUILDINGS } from '../../src/sim/defs';
import { TOWNHALL_X, TOWNHALL_Y } from '../../src/sim/state';
import { findSpot, ofKind, openGame, pickBuilding, putToolAway, showAt, snapshot, tapMap, test, waitForGame } from './helpers';

interface PanelsSite {
  url: string;
  /** Drop the v1 panels chunk (HTTP 404) and publish v2 index.html + panels chunk. */
  deployWithoutOldPanels(): Promise<string>;
  close(): Promise<void>;
}

/**
 * Opens the game while the panels' chunk is held back. The page's load event can wait for that chunk (WebKit on a slow
 * machine asks for it before the event), so nobody may wait for the event here.
 */
async function openHeld(page: Page): Promise<void> {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await waitForGame(page);
}

// Each of these takes seconds: one that hangs says so before the whole part runs out of time.
test.setTimeout(60_000);

async function startPanelsSite(): Promise<PanelsSite> {
  let overrides = new Map<string, { status: number; type: string; body: string }>();
  const server: PreviewServer = await preview({
    configFile: false,
    logLevel: 'silent',
    build: { outDir: 'dist' },
    preview: { host: '127.0.0.1', port: 0, open: false },
    plugins: [{
      name: 'e2e-lazy-panels',
      configurePreviewServer(s) {
        s.middlewares.use((req, res, next) => {
          const path = new URL((req as { url?: string }).url ?? '/', 'http://x').pathname;
          const hit = overrides.get(path === '/' ? '/index.html' : path);
          if (!hit) { next(); return; }
          res.statusCode = hit.status;
          res.setHeader('Content-Type', hit.type);
          res.setHeader('Cache-Control', 'no-cache');
          res.end(hit.body);
        });
      },
    }],
  });
  const url = server.resolvedUrls?.local[0]!;
  expect(url).toBeTruthy();
  return {
    url,
    async deployWithoutOldPanels() {
      const html = await (await fetch(new URL('index.html', url))).text();
      const sw = await (await fetch(new URL('sw.js', url))).text();
      const panelsMatch = /assets\/panels-[A-Za-z0-9_-]+\.js/.exec(sw);
      expect(panelsMatch, 'sw.js lists the hashed panels chunk').toBeTruthy();
      const oldPanels = panelsMatch![0]!;
      const oldPanelsBase = oldPanels.slice('assets/'.length);
      const newPanelsBase = 'panels-next0002.js';
      const newPanels = `assets/${newPanelsBase}`;
      const jsMatch = /assets\/index-[A-Za-z0-9_-]+\.js/.exec(html);
      expect(jsMatch, 'index.html references the hashed entry bundle').toBeTruthy();
      const oldJs = jsMatch![0]!;
      const oldJsBase = oldJs.slice('assets/'.length);
      const newJsBase = 'index-next0002.js';
      const newJs = `assets/${newJsBase}`;
      const oldPanelsText = await (await fetch(new URL(oldPanels, url))).text();
      const oldJsText = await (await fetch(new URL(oldJs, url))).text();
      const next = new Map<string, { status: number; type: string; body: string }>();
      // Old panels chunk is gone on the server (404), as after a GitHub Pages deploy.
      next.set(`/${oldPanels}`, { status: 404, type: 'text/plain', body: 'Not Found' });
      // New v2 build served on reload.
      next.set('/index.html', {
        status: 200,
        type: 'text/html',
        body: html.replaceAll(oldJs, newJs).replace('</head>', '<meta name="e2e-release" content="v2"></head>'),
      });
      next.set(`/${newJs}`, { status: 200, type: 'text/javascript', body: oldJsText.replaceAll(oldPanelsBase, newPanelsBase) });
      next.set(`/${newPanels}`, { status: 200, type: 'text/javascript', body: oldPanelsText.replaceAll(oldJsBase, newJsBase) });
      // Every other chunk that belongs to the entry bundle (the cloud's, the sound's) names the new one too, as in a real build,
      // where one changed word gives all of them new names. Else it would start the old game a second time in the same page.
      for (const chunk of new Set(sw.match(/assets\/[a-z]+-[A-Za-z0-9_-]+\.js/g))) {
        if (chunk === oldJs || chunk === oldPanels) continue;
        const text = await (await fetch(new URL(chunk, url))).text();
        if (text.includes(oldJsBase)) next.set(`/${chunk}`, { status: 200, type: 'text/javascript', body: text.replaceAll(oldJsBase, newJsBase) });
      }
      overrides = next;
      return `/${oldPanels}`;
    },
    close: () => server.close(),
  };
}

test('a tap on a panel before panels.js arrives opens as soon as the chunk loads', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  let releasePanels!: () => void;
  const panelsGate = new Promise<void>((resolve) => { releasePanels = resolve; });
  await page.route('**/assets/panels-*.js', async (route) => {
    await panelsGate;
    await route.continue();
  });

  await openHeld(page);
  // Tap Settings immediately while panels-*.js is still in flight.
  await page.locator('#btn-settings').tap();
  await expect(page.locator('#panel')).toBeHidden();

  // Release the chunk: the pending tap must open Settings without needing a second tap.
  releasePanels();
  await expect(page.locator('#panel')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#panel .tabs')).toBeVisible();
  expect(errors).toEqual([]);
  await context.close();
});

for (const [first, then, name] of [
  ['#btn-settings', '#toolbar [data-tool="build"]', 'Build after Settings'], ['#btn-town', '#toolbar [data-tool="build"]', 'Build after the map'], ['#btn-settings', '#btn-town', 'the map after Settings'],
] as const) {
  test(`tapped before panels.js arrives, the last one opens alone: ${name}`, async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    let releasePanels!: () => void;
    const panelsGate = new Promise<void>((resolve) => { releasePanels = resolve; });
    await page.route('**/assets/panels-*.js', async (route) => {
      await panelsGate;
      await route.continue();
    });
    await openHeld(page);
    await page.locator(first).tap();
    await page.locator(then).tap();
    const arrived = page.waitForResponse('**/assets/panels-*.js');
    releasePanels();
    await (await arrived).finished();
    await page.waitForTimeout(500);
    await expect(page.locator('#palette')).toBeVisible({ visible: then !== '#btn-town' });
    await expect(page.locator('#panel')).toBeHidden();
    expect(await page.evaluate(() => (window as unknown as { meadowmere: { map: { isOpen: boolean } } }).meadowmere.map.isOpen)).toBe(then === '#btn-town');
    await context.close();
  });
}

test('when a deploy removes old panels-<hash>.js, a SW-cached page still opens panels and an uncached page saves and offers reload', async ({ browser }) => {
  // Two sites and four starts of the game: half a minute alone, more beside other tests.
  test.setTimeout(120_000);
  const site = await startPanelsSite();
  try {
    // Part 1: with Service Worker installed, panels still open from cache even after the server returns 404.
    const swContext = await browser.newContext();
    const swPage = await swContext.newPage();
    const swErrors: string[] = [];
    swPage.on('console', (m) => { if (m.type() === 'error') swErrors.push(m.text()); });
    swPage.on('pageerror', (e) => swErrors.push(e.message));

    await swPage.goto(site.url);
    await waitForGame(swPage);
    await swPage.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30_000 });

    // Publish v2 (old panels chunk now 404s on the server).
    await site.deployWithoutOldPanels();

    // Reload from the v1 service worker cache and open Settings: served from SW store, no errors.
    await swPage.reload();
    await waitForGame(swPage);
    await swPage.locator('#btn-settings').tap();
    await expect(swPage.locator('#panel')).toBeVisible({ timeout: 10_000 });
    expect(swErrors).toEqual([]);
    await swContext.close();

    // Part 2: without a service worker (e.g. first visit before SW took over), a 404 on panels-<hash>.js
    // must not leave the page dead: it saves the village and offers New version to reload into v2.
    const freshSite = await startPanelsSite();
    try {
      const ctx = await browser.newContext({ serviceWorkers: 'block' });
      const page = await ctx.newPage();
      const pageErrors: string[] = [];
      page.on('pageerror', (e) => pageErrors.push(e.message));

      // Hold panels-*.js until we build a cottage and deploy v2 (so the server drops old panels-*.js).
      let releaseHold!: () => void;
      const hold = new Promise<void>((resolve) => { releaseHold = resolve; });
      await page.route('**/assets/panels-*.js', async (route) => {
        await hold;
        await route.continue();
      });

      await page.goto(freshSite.url, { waitUntil: 'domcontentloaded' });
      await waitForGame(page);

      // Make a change worth keeping before the deploy.
      await pickBuilding(page, 'cottage');
      const spot = await findSpot(page, BUILDINGS.cottage.w, BUILDINGS.cottage.h);
      await tapMap(page, spot.centres[0]!);
      await expect.poll(async () => ofKind(await snapshot(page), 'cottage').length).toBe(1);
      await putToolAway(page);

      // Deploy v2 on the server (old panels-*.js now returns 404), then release the held request.
      await freshSite.deployWithoutOldPanels();
      releaseHold();

      // Tapping Settings fails to load the deleted chunk -> saves the village and offers New version.
      await page.locator('#btn-settings').tap();
      const offer = page.locator('#update');
      await expect(offer).toBeVisible({ timeout: 10_000 });
      expect(pageErrors).toEqual([]);

      // Tapping New version reloads into v2 with the cottage preserved and Settings working.
      await page.unroute('**/assets/panels-*.js');
      await offer.tap();
      // A locator waits through the reload, where a question to the page itself would be cut off by it.
      await expect(page.locator('meta[name="e2e-release"][content="v2"]')).toHaveCount(1, { timeout: 20_000 });
      await waitForGame(page);
      expect(ofKind(await snapshot(page), 'cottage').length).toBe(1);
      await page.locator('#btn-settings').tap();
      await expect(page.locator('#panel')).toBeVisible({ timeout: 10_000 });
      expect(pageErrors).toEqual([]);
      await ctx.close();
    } finally {
      await freshSite.close();
    }
  } finally {
    await site.close();
  }
});

test('offline 5 seconds after a first visit, Build, a building, the map and Settings all open cleanly', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  await openGame(page);
  // Wait at most 5 s (plus SW control) after the first visit, then go offline.
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15_000 });
  await page.waitForTimeout(5_000);
  await context.setOffline(true);

  // 1. Build
  await page.locator('#toolbar [data-tool="build"]').tap();
  await expect(page.locator('#palette')).toBeVisible();
  await page.locator('#palette .close').tap();
  await expect(page.locator('#palette')).toBeHidden();

  // 2. A building (Town Hall)
  const hallPt = await showAt(page, { x: TOWNHALL_X + 1, y: TOWNHALL_Y + 1 }, 20);
  await tapMap(page, hallPt);
  await expect(page.locator('#panel')).toBeVisible({ timeout: 10_000 });
  await page.locator('#panel .close').tap();
  await expect(page.locator('#panel')).toBeHidden();

  // 3. The map
  await page.locator('#btn-town').tap();
  await expect(page.locator('#ui')).toHaveClass(/map-open/, { timeout: 10_000 });
  await page.keyboard.press('Escape');
  await expect(page.locator('#ui')).not.toHaveClass(/map-open/, { timeout: 10_000 });

  // 4. Settings
  await page.locator('#btn-settings').tap();
  await expect(page.locator('#panel')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#panel .tabs')).toBeVisible();

  expect(errors).toEqual([]);
  await context.setOffline(false);
});

test('the service worker caches audio and panels in its first batch, and a failed audio load retries quietly on a later tap', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  // Verify sw.js puts both audio-*.js and panels-*.js in its first install batch (BATCH = 6).
  const swText = await (await context.request.get(`${baseURL}sw.js`)).text();
  const coreMatch = /const CORE_ASSETS = (\[.*?\]);/.exec(swText);
  const batchMatch = /const BATCH = (\d+);/.exec(swText);
  expect(coreMatch, 'CORE_ASSETS in sw.js').not.toBeNull();
  const batchSize = batchMatch ? Number(batchMatch[1]) : 6;
  const firstBatch = (JSON.parse(coreMatch![1]!) as string[]).slice(0, batchSize);
  expect(firstBatch.some((u) => /^\.\/assets\/audio-/.test(u)), `audio chunk in first batch: ${firstBatch.join(', ')}`).toBe(true);
  expect(firstBatch.some((u) => /^\.\/assets\/panels-/.test(u)), `panels chunk in first batch: ${firstBatch.join(', ')}`).toBe(true);

  // Fail the first attempt to load audio-*.js (as if offline before the chunk is cached).
  let failedAttempts = 0;
  await page.route('**/assets/audio-*.js', (route) => {
    failedAttempts++;
    return route.abort('failed');
  });

  await page.goto(baseURL!, { waitUntil: 'domcontentloaded' });
  await waitForGame(page);

  await page.locator('#toolbar [data-tool="build"]').tap();
  await expect(page.locator('#palette')).toBeVisible();
  await expect.poll(() => failedAttempts).toBeGreaterThan(0);
  // Wait a beat to ensure no unhandled rejection fires after the failed import.
  await page.waitForTimeout(300);
  expect(pageErrors).toEqual([]);
  await page.locator('#palette .close').tap();
  await expect(page.locator('#palette')).toBeHidden();

  // Once the audio chunk is reachable again, the next tap retries and loads it cleanly.
  await page.unroute('**/assets/audio-*.js');
  const loaded = page.waitForResponse((res) => /\/assets\/audio-.*\.js$/.test(res.url()) && res.status() === 200);
  await page.locator('#toolbar [data-tool="build"]').tap();
  await expect(page.locator('#palette')).toBeVisible();
  await (await loaded).finished();
  await page.waitForTimeout(200);
  expect(pageErrors).toEqual([]);
  await context.close();
});
