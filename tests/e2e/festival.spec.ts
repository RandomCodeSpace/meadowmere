// The season's festival: a full bar begins it, and what it gives is put up once from its strip.

import { expect } from '@playwright/test';
import { FESTIVAL_POINTS } from '../../src/sim/defs';
import { serialize } from '../../src/sim/save';
import { newGame, xpForLevel } from '../../src/sim/state';
import { SAVE_KEY, openGame, test, type GameWindow } from './helpers';

test('a full bar begins the festival, and its decoration is put up once from the strip', async ({ page }) => {
  const state = newGame(1234);
  state.level = 3;
  state.xp = xpForLevel(3);
  state.festivals.bars[0] = FESTIVAL_POINTS / 2;
  await page.addInitScript(({ key, save }) => localStorage.setItem(key, JSON.stringify(save)), { key: SAVE_KEY, save: serialize(state, Date.now()) });
  await openGame(page);
  await page.locator('#btn-orders').tap();
  await page.locator('#panel [data-tab="festival"]').tap();
  const strip = page.locator('#panel[data-view="festival"]');
  await expect(strip.locator('[data-dyn="festival"]')).toHaveText('50%');
  await expect(strip.locator('.card.unknown')).toHaveCount(12);

  await page.evaluate((full) => {
    const game = (window as GameWindow).meadowmere!;
    game.state.festivals.bars[0] = full;
    game.advance(2);
  }, FESTIVAL_POINTS);
  const kites = strip.locator('[data-festival="festival_kites"]');
  await expect(kites).toHaveAttribute('aria-label', /Put it up/);
  await kites.tap();
  await expect(page.locator('#cards .active')).toHaveAttribute('data-kind', 'festival_kites');
  await expect(page.locator('#panel')).toBeHidden();

  // Free ground above the open strip.
  const at = await page.evaluate(() => {
    const game = (window as GameWindow).meadowmere!;
    const hall = game.state.buildings.find((b) => b.kind.startsWith('townhall'))!;
    return game.pagePoint(hall.x + 5, hall.y + 1);
  });
  await page.touchscreen.tap(at.x, at.y);
  const standing = (): Promise<number> => page.evaluate(() => (window as GameWindow).meadowmere!.state.buildings.filter((b) => b.kind === 'festival_kites').length);
  await expect.poll(standing).toBe(1);
  // There is only one of it: Build is closed again.
  await expect(page.locator('#palette')).toBeHidden();
});
