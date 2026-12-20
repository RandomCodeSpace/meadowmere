// Playtesting: ?speed=N runs the village N times faster, with a badge; without it, normal speed.

import { expect } from '@playwright/test';
import { test, waitForGame, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

const gameTime = (page: import('@playwright/test').Page): Promise<number> =>
  page.evaluate(() => (window as GameWindow).meadowmere!.state.time);

test('?speed=10 runs the village ten times faster and says so; no flag, normal speed', async ({ page }) => {
  await page.goto('./?speed=10');
  await waitForGame(page);
  await expect(page.locator('#test-speed')).toHaveText('TEST ×10');
  const a = await gameTime(page);
  await page.waitForTimeout(2000);
  const fast = (await gameTime(page)) - a;
  expect(fast).toBeGreaterThan(8);

  await page.goto('./');
  await waitForGame(page);
  await expect(page.locator('#test-speed')).toHaveCount(0);
  const b = await gameTime(page);
  await page.waitForTimeout(2000);
  const normal = (await gameTime(page)) - b;
  expect(normal).toBeLessThan(3.5);
});
