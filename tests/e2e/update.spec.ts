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
import { BUILDINGS } from '../../src/sim/defs';
import {
  findSpot, layout, ofKind, pickBuilding, putToolAway, snapshot, tapMap, test, waitForGame,
} from './helpers';

interface Site {
  url: string;
  /** Serves the second version from now on. */
  publishSecondVersion(): Promise<void>;
  close(): Promise<void>;
}

/** Serves dist/ with Vite's own preview server, with the second version's files layered on top once published. */
async function startSite(): Promise<Site> {
  let overrides = new Map<string, { type: string; body: string }>();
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
    async publishSecondVersion() {
      const sw = await (await fetch(new URL('sw.js', url))).text();
      const version = /const VERSION = '([^']+)'/.exec(sw)?.[1];
      expect(version, 'the built sw.js names its version').toBeTruthy();
      const html = await (await fetch(new URL('index.html', url))).text();
      expect(html).toContain('</head>');
      overrides = new Map([
        ['/sw.js', { type: 'text/javascript', body: sw.replace(`const VERSION = '${version}'`, `const VERSION = '${version}-next'`) }],
        ['/index.html', { type: 'text/html', body: html.replace('</head>', '<meta name="e2e-release" content="next"></head>') }],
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
