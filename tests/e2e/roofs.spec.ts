// Colour-coded roofs: the build menu shows each family's roof colour, and the
// setting that keeps the art's own colours starts the game again without them.

import { expect } from '@playwright/test';
import { FAMILY_COLORS } from '../../src/sim/defs';
import { openGame, snapshot, test, waitForGame } from './helpers';

test.use({ serviceWorkers: 'block' });

test('roofs are colour-coded, the menu says by what, and Settings turns it off', async ({ page }) => {
  await openGame(page);
  const before = await snapshot(page);
  const painted = () => page.evaluate(() => (window as unknown as { meadowmere: { renderer: { models: { paintRoofs: boolean } } } })
    .meadowmere.renderer.models.paintRoofs);
  expect(await painted()).toBe(true);

  // The Homes tab and its cards carry the homes' roof colour.
  await page.locator('[data-tool="build"]').tap();
  const homes = `#${FAMILY_COLORS.homes!.toString(16).padStart(6, '0')}`;
  await expect(page.locator('#tabs [data-category="homes"] .swatch')).toHaveAttribute('style', `--family:${homes}`);
  await expect(page.locator('#tabs [data-category="garden"] .swatch')).toHaveCount(0);
  await expect(page.locator('#cards .card[data-kind="cottage"]')).toHaveClass(/family/);
  await page.locator('[data-tool="build"]').tap();

  // Turning it off saves the village and starts again with the art's colours.
  await page.locator('#btn-settings').tap();
  const toggle = page.locator('[data-act="toggle"][data-key="roofColors"]');
  await expect(toggle).toHaveClass(/on/);
  await Promise.all([page.waitForEvent('load'), toggle.tap()]);
  await waitForGame(page);
  expect(await painted()).toBe(false);
  expect((await snapshot(page)).buildings.length).toBe(before.buildings.length);
  await page.locator('[data-tool="build"]').tap();
  await expect(page.locator('#tabs .swatch')).toHaveCount(0);
  await expect(page.locator('#cards .card.family')).toHaveCount(0);
});
