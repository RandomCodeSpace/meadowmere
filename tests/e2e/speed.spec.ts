// Speed belongs to the village, even when opening an old playtest link.

import { expect, type Page } from '@playwright/test';
import { TICK } from '../../src/sim/defs';
import { test, waitForGame, type GameHandle, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

// Slow WebGL frames are capped at 100 ms. Measure against the unscaled animation
// clock so this checks the simulation multiplier independently of frame rate.
async function expectSpeed(page: Page, speed: number): Promise<void> {
  const { elapsed, advanced } = await page.evaluate(async () => {
    const game = (window as GameWindow).meadowmere! as GameHandle & { clock: number };
    const start = game.clock;
    const before = game.state.time;
    while (game.clock - start < 1) await new Promise<number>(requestAnimationFrame);
    return { elapsed: game.clock - start, advanced: game.state.time - before };
  });
  expect(Math.abs(advanced - elapsed * speed)).toBeLessThanOrEqual(TICK);
}

test('only Settings changes village speed, which persists through reloads and adds no time away', async ({ page }) => {
  await page.goto('./?speed=10');
  await waitForGame(page);
  await page.locator('#btn-settings').tap();
  const select = page.getByLabel('Game speed');
  await expect(select).toHaveValue('1');
  await select.selectOption('10');
  await page.locator('#sheet-card [data-act="close"]').tap();
  await expectSpeed(page, 10);

  const saved = await page.evaluate(() => {
    (window as GameWindow).meadowmere!.save();
    const save = JSON.parse(localStorage.getItem('meadowmere.save.v1')!);
    save.savedAt -= 3_600_000;
    return save;
  });
  expect(saved.speed).toBe(10);
  await page.addInitScript(save => localStorage.setItem('meadowmere.save.v1', JSON.stringify(save)), saved);
  await page.goto('./?speed=2');
  await waitForGame(page);
  // An hour with the game closed is no time at all in the village, at any speed.
  expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.time)).toBeLessThan(saved.time + 600);
  await page.locator('#btn-settings').tap();
  await expect(select).toHaveValue('10');
  await select.selectOption('1');
  await page.locator('#sheet-card [data-act="close"]').tap();
  await expectSpeed(page, 1);
});
