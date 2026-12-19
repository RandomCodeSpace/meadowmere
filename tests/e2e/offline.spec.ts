// Offline support: the production build's service worker on a first visit,
// with a fresh browser context (no cache, no save from an earlier run).

import { expect } from '@playwright/test';
import { openGame, snapshot, test, waitForGame } from './helpers';

test('a first visit installs offline support, and the game then starts with no network', async ({ page, context }) => {
  await openGame(page);
  const before = await snapshot(page);

  // The worker installs, takes over the page, and has stored the game.
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30_000 });

  await context.setOffline(true);
  await page.reload();
  await waitForGame(page);
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // The same village came back (saved on the way out), drawn from stored files.
  const after = await snapshot(page);
  expect(after.buildings.map((b) => `${b.id}:${b.kind}@${b.x},${b.y}`))
    .toEqual(before.buildings.map((b) => `${b.id}:${b.kind}@${b.x},${b.y}`));
  await expect(page.locator('#toolbar [data-tool="build"]')).toBeVisible();
  await context.setOffline(false);
});

// Known bug, kept here so it is checked once fixed: on a first visit the
// "New version ready" prompt can appear although nothing new was downloaded.
// registerServiceWorker (src/main.ts) offers the update when a worker reaches
// "installed" and `navigator.serviceWorker.controller` is set; on a first
// install clients.claim() can set the controller before that statechange
// event is handled. Seen on 2 of 20 first visits in WebKit locally.
test.fixme('a first visit does not offer an update', async ({ page }) => {
  await openGame(page);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30_000 });
  await page.waitForTimeout(2_000);
  await expect(page.locator('#update')).toHaveCount(0);
});
