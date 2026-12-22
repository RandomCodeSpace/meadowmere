// Colour-coded roofs: painted from the start, and the setting that keeps the art's own colours starts the game again without them.

import { expect } from '@playwright/test';
import { openGame, openSettings, snapshot, test, waitForGame } from './helpers';

test.use({ serviceWorkers: 'block' });

test('roofs are colour-coded, and Settings turns it off', async ({ page }) => {
  await openGame(page);
  const before = await snapshot(page);
  const painted = () => page.evaluate(() => (window as unknown as { meadowmere: { renderer: { models: { paintRoofs: boolean } } } })
    .meadowmere.renderer.models.paintRoofs);
  expect(await painted()).toBe(true);

  // Turning it off saves the village and starts again with the art's colours.
  await openSettings(page, 'looks');
  const toggle = page.locator('[data-act="toggle"][data-key="roofColors"]');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await Promise.all([page.waitForEvent('load'), toggle.tap()]);
  await waitForGame(page);
  expect(await painted()).toBe(false);
  expect((await snapshot(page)).buildings.length).toBe(before.buildings.length);
});
