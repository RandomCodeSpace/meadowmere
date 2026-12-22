// "Improve all": one button over the strip of a building, with how many and the whole price.

import { expect } from '@playwright/test';
import { BUILDINGS, type BuildingKind } from '../../src/sim/defs';
import { improveAllPlan } from '../../src/sim/improve';
import { serialize } from '../../src/sim/save';
import { TOWNHALL_X, TOWNHALL_Y, insertBuilding, newGame, refreshCapacity, removeBuilding, townHall, xpForLevel } from '../../src/sim/state';
import { SAVE_KEY, openGame, showAt, tapMap, test, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

test('improves all homes with one tap as coins come in, and begins no more after Stop', async ({ page }) => {
  const state = newGame(7);
  for (const b of [...state.buildings]) {
    if (b.id < state.wildBelow && Math.abs(b.x - TOWNHALL_X) < 14 && Math.abs(b.y - TOWNHALL_Y) < 14) removeBuilding(state, b.id);
  }
  townHall(state)!.kind = BUILDINGS.townhall.upgradeTo as BuildingKind;
  state.level = 8;
  state.xp = xpForLevel(8);
  const homes = [0, 1, 2].map((i) => insertBuilding(state, 'cottage', TOWNHALL_X - 3 + i * 4, TOWNHALL_Y + 5));
  refreshCapacity(state);
  const plan = improveAllPlan(state, 'cottage')!;
  expect(plan.count).toBe(3);
  // Enough for one of the three.
  state.wood = state.stone = state.storage;
  state.coins = Math.ceil(plan.cost.coins / 3);
  const save = serialize(state, Date.now());
  await page.addInitScript(({ key, save }) => localStorage.setItem(key, JSON.stringify(save)), { key: SAVE_KEY, save });
  await openGame(page);
  await tapMap(page, await showAt(page, { x: homes[1]!.x + 1, y: homes[1]!.y + 1 }, 16));
  const panel = page.locator('#panel');
  const all = panel.locator('[data-act="improve-all"]');
  await expect(all).toContainText('Improve 3');
  await expect(all).toContainText(plan.cost.coins.toLocaleString('en-US'));
  await all.tap();
  const working = (): Promise<number> => page.evaluate(() => (window as GameWindow).meadowmere!.state.sites.filter((b) => b.improvement).length);
  await expect.poll(working).toBe(1);
  await expect(panel.locator('.all')).toContainText('2 to go');
  await expect(page.locator('#toasts')).toContainText('1 started, 2 wait for coins');
  // Coins for one more come in: it begins by itself.
  const give = (coins: number): Promise<void> => page.evaluate((coins) => { (window as GameWindow).meadowmere!.state.coins += coins; }, coins);
  await give(state.coins);
  await expect.poll(working).toBe(2);
  await panel.locator('[data-act="improve-stop"]').tap();
  await expect(page.locator('#toasts')).toContainText('Stopped. Work that has begun goes on');
  await give(state.coins * 5);
  await page.waitForTimeout(1500);
  expect(await working()).toBe(2);
});
