// End-to-end land buying: tap wild land, read the plot's panel, buy it, try to
// build on wild land, and keep the land after a reload. Like play.spec.ts it
// reads prices, levels and plot sizes from the game's own data, never hard-codes them.

import { expect, type Page } from '@playwright/test';
import { PLOT_SIZE, START_PLOT_X, START_PLOT_Y } from '../../src/sim/defs';
import { landPriceFor, plotIndex } from '../../src/sim/state';
import { openGame, showAt, test, waitForGame, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

/** The wild plot left of the middle block, which borders the village's land. */
const PLOT = plotIndex(START_PLOT_X - 1, START_PLOT_Y);
/** A ground point inside it, a few tiles in from the edge of owned land. */
const INSIDE = { x: START_PLOT_X * PLOT_SIZE - 3.5, y: (START_PLOT_Y + 1) * PLOT_SIZE - 3.5 };

/** Shows a ground point where a finger reaches it with a menu open, and returns where it is on the screen. */
const lookAt = (page: Page, at: { x: number; y: number }): Promise<{ x: number; y: number }> => showAt(page, at, 14);

const owned = (page: Page): Promise<number> =>
  page.evaluate((plot) => (window as GameWindow).meadowmere!.state.owned[plot]!, PLOT);

test('tap wild land, see what it costs, buy it, and keep it after a reload', async ({ page }) => {
  await openGame(page);
  expect(await owned(page)).toBe(0);
  const price = landPriceFor(0);

  // A new player: the plot is shown, but cannot be bought yet.
  let point = await lookAt(page, INSIDE);
  await page.touchscreen.tap(point.x, point.y);
  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('h2')).toContainText('Wild land');
  await expect(panel).toContainText(price.toLocaleString('en-US'));
  await expect(panel.locator('[data-act="buy"]')).toBeDisabled();
  await expect(panel.locator('[data-act="buy"]')).toHaveAttribute('aria-label', /at level \d+/);
  await panel.locator('[data-act="close"]').tap();
  await expect(panel).toBeHidden();

  // With a building in hand a tap on wild land shows what it costs, and nothing is built.
  await page.locator('#toolbar [data-tool="build"]').tap();
  await page.locator('#cards .card[data-kind="cottage"]').tap();
  const built = await page.evaluate(() => (window as GameWindow).meadowmere!.state.stats.built);
  point = await lookAt(page, INSIDE);
  await page.touchscreen.tap(point.x, point.y);
  await expect(panel.locator('h2')).toContainText('Wild land');
  await expect(page.locator('#palette')).toBeHidden();
  expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.stats.built)).toBe(built);
  await panel.locator('[data-act="close"]').tap();
  await expect(panel).toBeHidden();

  // With the level and the coins, the panel offers it; one buy, however many taps.
  const coins = await page.evaluate((price) => {
    const s = (window as GameWindow).meadowmere!.state;
    s.level = Math.max(s.level, 2);
    s.coins = price * 3;
    return s.coins;
  }, price);
  point = await lookAt(page, INSIDE);
  await page.touchscreen.tap(point.x, point.y);
  const buy = panel.locator('[data-act="buy"]');
  await expect(buy).toBeEnabled();
  // The tap that opened the panel did not also press what opened under the finger.
  await page.waitForTimeout(300);
  expect(await owned(page)).toBe(0);
  await expect(buy).toHaveAttribute('data-price', String(price));
  await buy.tap();
  await expect(page.locator('#toasts')).toContainText('The land is yours');
  await expect(panel).toBeHidden();
  expect(await owned(page)).toBe(1);
  const after = await page.evaluate(() => (window as GameWindow).meadowmere!.state.coins);
  expect(after).toBeGreaterThanOrEqual(coins - price);
  expect(after).toBeLessThan(coins - price + 50);

  // It is the village's land now: a tap there no longer opens the plot.
  await page.touchscreen.tap(point.x, point.y);
  await expect(page.locator('#panel h2', { hasText: 'Wild land' })).toBeHidden();

  // The land is saved.
  await page.evaluate(() => (window as unknown as { meadowmere: { save(): void } }).meadowmere.save());
  await page.reload();
  await waitForGame(page);
  expect(await owned(page)).toBe(1);
});
