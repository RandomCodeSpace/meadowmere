// A ship at anchor that wants something: the sign over it opens its strip, goods are handed over there, and a map from the sea leads to a place.

import { expect } from '@playwright/test';
import type { Ship } from '../../src/sim/state';
import { serialize } from '../../src/sim/save';
import { newGame, xpForLevel } from '../../src/sim/state';
import { SAVE_KEY, openGame, test, type GameWindow } from './helpers';

const NONE = { from: 0, target: 0, x: 0, y: 0, part: 0, startedAt: 0, coins: 0, gives: null, count: 0, prize: null } as const;

test('the sign over a ship opens its strip, and a present from the sea is put up', async ({ page }) => {
  const state = newGame(1234);
  state.level = 3;
  state.xp = xpForLevel(3);
  state.time = 2000;
  state.food = 60;
  // The map has its button once this goal is done (see src/ui/quiet.ts).
  state.goalsPaid = ['pop4'];
  const ship: Ship = { ...NONE, id: 900, kind: 'gardener', until: 2290, what: 'food', need: 30, xp: 4, prize: 'sunflowers' };
  state.ships.slots[0] = { ship, nextAt: 2400 };
  state.ships.last = 'gardener';
  await page.addInitScript(({ key, save }) => localStorage.setItem(key, JSON.stringify(save)), { key: SAVE_KEY, save: serialize(state, Date.now()) });
  await openGame(page);

  // From the map: its pin goes to the ship and opens the strip.
  await page.locator('#btn-town').tap();
  const pin = page.locator('#map.here [data-map="ship"]');
  await expect(pin).toBeVisible();
  await pin.tap();
  const strip = page.locator('#panel[data-view="ships"]');
  await expect(strip.locator('.ship')).toHaveCount(1);
  await expect(strip).toContainText('The Marigold');
  await expect(strip).toContainText('A present for you');
  // There is enough: only what is asked.
  await expect(strip.locator('.bubble')).toHaveText('30');

  // Closed, and opened again by the sign over the ship.
  await page.locator('#panel .close').tap();
  await expect(page.locator('#panel')).toBeHidden();
  const sign = (): Promise<{ x: number; y: number }> => page.evaluate(() => {
    const game = (window as GameWindow).meadowmere!;
    const [at] = game.renderer.shipPlaces(game.state);
    return game.pagePoint(at!.x, at!.y);
  });
  await expect(async () => {
    const at = await sign();
    await page.touchscreen.tap(at.x, at.y);
    await expect(strip).toBeVisible({ timeout: 500 });
  }).toPass();

  await strip.locator('[data-act="ship"]').tap();
  await expect(strip).toContainText('No ship wants anything');
  expect(await page.evaluate(() => {
    const { state: s } = (window as GameWindow).meadowmere!;
    return [s.ships.gifts, s.ships.slots[0]!.ship];
  })).toEqual([{ sunflowers: 1 }, null]);
});

test('a message in a bottle leads to a place, and a tap there finds it', async ({ page }) => {
  const state = newGame(1234);
  state.level = 3;
  state.xp = xpForLevel(3);
  state.time = 2000;
  let at = 0;
  // Open ground of the village.
  for (let y = 52; y < 60 && !at; y++) for (let x = 40; x < 56 && !at; x++) if (!state.grid[y * 96 + x] && !state.water[y * 96 + x]) at = y * 96 + x;
  const ship: Ship = { ...NONE, id: 900, kind: 'bottle', until: 2290, what: null, need: 1, x: at % 96, y: Math.floor(at / 96), xp: 4, prize: 'paper_lantern' };
  state.ships.slots[0] = { ship, nextAt: 2400 };
  state.ships.last = 'bottle';
  await page.addInitScript(({ key, save }) => localStorage.setItem(key, JSON.stringify(save)), { key: SAVE_KEY, save: serialize(state, Date.now()) });
  await openGame(page);
  await page.locator('#quest').tap();
  await page.locator('#panel [data-wish="ship-900"]').tap();
  await page.locator('#panel[data-view="ships"] [data-act="ship"]').tap();
  await expect(page.locator('#panel')).toBeHidden();
  await expect(async () => {
    const p = await page.evaluate(({ x, y }) => (window as GameWindow).meadowmere!.pagePoint(x + 0.5, y + 0.5), ship);
    await page.touchscreen.tap(p.x, p.y);
    expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.ships.gifts)).toEqual({ paper_lantern: 1 });
  }).toPass();
});
