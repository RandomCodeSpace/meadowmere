// Time away: while the game is closed or in the background, nothing happens in
// the village. It goes on from the very moment it was left.
//
// The page saves on its way out (pagehide), so a save edited and then reloaded
// would simply be overwritten with a fresh one. The edit is therefore made by a
// script that runs in the new page before the game reads its save, which is what
// a phone that kept the game closed for hours would hand it.

import { expect, type Page } from '@playwright/test';
import { BEAUTY_TARGET, BUILDINGS, type BuildingKind } from '../../src/sim/defs';
import { deserialize, serialize, type SaveData } from '../../src/sim/save';
import { settleNeeds } from '../../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, newGame, placeBuilding, placementError, plantCrop, xpForLevel, type GameState,
} from '../../src/sim/state';
import { SAVE_KEY, openGame, snapshot, test, waitForGame, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

/** Builds `kind` on the nearest free ground to (x, y). */
function buildNear(state: GameState, kind: BuildingKind, x: number, y: number): number {
  for (let r = 0; r < 10; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (placementError(state, kind, x + dx, y + dy) === null) return placeBuilding(state, kind, x + dx, y + dy)!.id;
      }
    }
  }
  throw new Error(`no room for ${kind}`);
}

/**
 * A small village, set up directly: a cottage with water, shopping and comfort
 * beside it (so villagers move in, and stay even once the food runs out), a
 * planted field and a chicken coop, and the first goals' work done so that
 * "welcome villagers" is the goal in progress.
 */
function startingVillage(): GameState {
  const state = newGame(20261220);
  state.level = Math.max(BUILDINGS.coop.level, BUILDINGS.market.level, BUILDINGS.flowerbed.level);
  state.xp = xpForLevel(state.level);
  state.coins = 5000;
  const cottage = buildNear(state, 'cottage', TOWNHALL_X - 3, TOWNHALL_Y);
  const home = state.byId.get(cottage)!;
  buildNear(state, 'well', home.x, home.y + 2);
  buildNear(state, 'market', home.x - 2, home.y);
  for (let i = 0; i * BUILDINGS.flowerbed.beauty! < BEAUTY_TARGET; i++) buildNear(state, 'flowerbed', home.x + 1, home.y - 1);
  const field = buildNear(state, 'field', TOWNHALL_X + 4, TOWNHALL_Y);
  buildNear(state, 'coop', TOWNHALL_X, TOWNHALL_Y + 4);
  plantCrop(state, field, 'wheat');
  state.stats.harvested = 1;
  state.coins = 300;
  settleNeeds(state);
  expect(home.needs, 'the cottage has everything but food to give').toMatchObject({ water: 1, market: 1, beauty: 1, jobs: 1 });
  return state;
}

const HOURS = 3;
/** Far more game time than any part of a test plays, far less than hours away would bring. */
const MOMENT = 60;

/** Checks that the village is where it was, give or take the seconds it has been played since. */
async function expectSameMoment(page: Page, before: GameState): Promise<void> {
  const now = await snapshot(page);
  expect(now.time).toBeGreaterThanOrEqual(before.time);
  expect(now.time).toBeLessThan(before.time + MOMENT);
  expect(now.level).toBe(before.level);
  expect(now.quest).toBe(before.quest);
  // Nobody ate for hours, and no hours of taxes came in.
  expect(now.food).toBeGreaterThan(before.food - 20);
  expect(now.coins).toBeLessThan(before.coins + 60);
  await expect(page.locator('#panel')).toBeHidden();
  await expectWelcome(page);
}

/** Only a welcome and what the village was busy with: no word of anything lost or missed. */
async function expectWelcome(page: Page): Promise<void> {
  const messages = page.locator('#toasts .toast');
  await expect(messages).toHaveCount(2);
  await expect(messages.first()).toHaveText('Your village waited for you');
}

test('nothing happens in the village while the game is closed', async ({ page }) => {
  const village = serialize(startingVillage(), Date.now());
  // Seed the save once, before the game's first start in this browser.
  await page.addInitScript(({ key, save }) => {
    if (sessionStorage.getItem('e2e.seeded')) return;
    sessionStorage.setItem('e2e.seeded', '1');
    localStorage.setItem(key, JSON.stringify(save));
  }, { key: SAVE_KEY, save: village });
  await openGame(page);
  // The first goals catch up with the village; let their messages go.
  await expect.poll(async () => (await snapshot(page)).quest).toBeGreaterThan(0);

  await page.addInitScript(({ key, awayMs }) => {
    if (sessionStorage.getItem('e2e.aged')) return;
    const save = JSON.parse(localStorage.getItem(key)!) as { savedAt: number };
    save.savedAt -= awayMs;
    const raw = JSON.stringify(save);
    localStorage.setItem(key, raw);
    sessionStorage.setItem('e2e.aged', raw);
  }, { key: SAVE_KEY, awayMs: HOURS * 3_600_000 });
  await page.reload();
  await waitForGame(page);
  const aged = JSON.parse((await page.evaluate(() => sessionStorage.getItem('e2e.aged')))!) as SaveData;
  await expectSameMoment(page, deserialize(aged)!);
  // And the village is alive again.
  const { time } = await snapshot(page);
  await expect.poll(async () => (await snapshot(page)).time).toBeGreaterThan(time + 0.5);
});

test('nothing happens in the village while the game is in the background', async ({ page }) => {
  await openGame(page);
  const before = await page.evaluate((awayMs) => {
    const show = (hidden: boolean): void => {
      Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    const { state } = (window as GameWindow).meadowmere!;
    const { time, coins, food } = state;
    show(true);
    // The phone's clock runs on for hours while the page does not.
    const now = Date.now.bind(Date);
    Date.now = () => now() + awayMs;
    show(false);
    return { time, coins, food };
  }, HOURS * 3_600_000);
  const now = await snapshot(page);
  expect(now.time).toBeLessThan(before.time + MOMENT);
  expect(now.coins).toBe(before.coins);
  await expect(page.locator('#panel')).toBeHidden();
  await expectWelcome(page);
  await expect.poll(async () => (await snapshot(page)).time).toBeGreaterThan(now.time + 0.5);
});
