// Speed belongs to the village, even when opening an old playtest link.

import { expect } from '@playwright/test';
import { test, waitForGame, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

const gameTime = (page: import('@playwright/test').Page): Promise<number> =>
  page.evaluate(() => (window as GameWindow).meadowmere!.state.time);

test('only Settings changes village speed, which persists through reloads and time away', async ({ page }) => {
  await page.goto('./?speed=10');
  await waitForGame(page);
  await page.locator('#btn-settings').tap();
  const select = page.getByLabel('Game speed');
  await expect(select).toHaveValue('1');
  await select.selectOption('10');
  await page.locator('#sheet-card [data-act="close"]').tap();
  const a = await gameTime(page);
  await page.waitForTimeout(2000);
  const fast = (await gameTime(page)) - a;
  expect(fast).toBeGreaterThan(8);

  const saved = await page.evaluate(() => {
    (window as GameWindow).meadowmere!.save();
    const save = JSON.parse(localStorage.getItem('meadowmere.save.v1')!);
    save.savedAt -= 5000;
    return save;
  });
  expect(saved.speed).toBe(10);
  await page.addInitScript(save => localStorage.setItem('meadowmere.save.v1', JSON.stringify(save)), saved);
  await page.goto('./?speed=2');
  await waitForGame(page);
  expect(await gameTime(page)).toBeGreaterThanOrEqual(saved.time + 49);
  await page.locator('#btn-settings').tap();
  await expect(select).toHaveValue('10');
  await select.selectOption('1');
  await page.locator('#sheet-card [data-act="close"]').tap();
  const b = await gameTime(page);
  await page.waitForTimeout(2000);
  const normal = (await gameTime(page)) - b;
  expect(normal).toBeLessThan(3.5);
});
