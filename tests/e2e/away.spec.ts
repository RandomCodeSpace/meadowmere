// Time away: a save from hours ago is caught up on load, and the welcome-back
// sheet tells the player what happened meanwhile.
//
// The page saves on its way out (pagehide), so a save edited and then reloaded
// would simply be overwritten with a fresh one. The edit is therefore made by a
// script that runs in the new page before the game reads its save, which is what
// a phone that kept the game closed for hours would hand it.
//
// The time away is longer than the game will catch up (MAX_OFFLINE_SECONDS), so
// the catch-up is exactly that long however long the reload takes, and the
// game's own fastForward run here on the same save must agree line for line.

import { expect } from '@playwright/test';
import { BEAUTY_TARGET, BUILDINGS, CROPS, LARDER_LOW_SECONDS, MAX_OFFLINE_SECONDS, type BuildingKind } from '../../src/sim/defs';
import { QUESTS } from '../../src/sim/quests';
import { deserialize, serialize, type SaveData } from '../../src/sim/save';
import { fastForward, settleNeeds } from '../../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, cropStage, newGame, placeBuilding, placementError, plantCrop, produceReady, xpForLevel,
  type GameState,
} from '../../src/sim/state';
import { welcomeBackLines } from '../../src/ui/hud';
import { SAVE_KEY, openGame, snapshot, tapTool, test, waitForGame, type GameWindow } from './helpers';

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

test('after hours away the welcome-back sheet reports what really changed, and closing it returns to the game', async ({ page }) => {
  const village = serialize(startingVillage(), Date.now());
  // Seed the save once, before the game's first start in this browser.
  await page.addInitScript(({ key, save }) => {
    if (sessionStorage.getItem('e2e.seeded')) return;
    sessionStorage.setItem('e2e.seeded', '1');
    localStorage.setItem(key, JSON.stringify(save));
  }, { key: SAVE_KEY, save: village });
  await openGame(page);

  // A save from a moment ago: no welcome-back sheet.
  await expect(page.locator('#sheet')).toBeHidden();
  // The first goals catch up with the village at once.
  await expect.poll(async () => (await snapshot(page)).quest).toBe(QUESTS.findIndex((q) => /villagers/i.test(q.text)));

  // Just short of the next level, so the goal finished while away also brings one.
  const { level } = await snapshot(page);
  await page.evaluate((xp) => { (window as GameWindow).meadowmere!.state.xp = xp; }, xpForLevel(level + 1) - 1);

  // ---- Close the game for three hours ----
  const awayMs = (MAX_OFFLINE_SECONDS + 3600) * 1000;
  await page.addInitScript(({ key, awayMs }) => {
    if (sessionStorage.getItem('e2e.aged')) return;
    const save = JSON.parse(localStorage.getItem(key)!) as { savedAt: number };
    save.savedAt -= awayMs;
    const raw = JSON.stringify(save);
    localStorage.setItem(key, raw);
    sessionStorage.setItem('e2e.aged', raw);
  }, { key: SAVE_KEY, awayMs });
  await page.reload();
  await waitForGame(page);

  // What the game should have found, from its own rules on the very save it read.
  const aged = JSON.parse((await page.evaluate(() => sessionStorage.getItem('e2e.aged')))!) as SaveData;
  const before = deserialize(aged)!;
  const expected = deserialize(aged)!;
  const away = fastForward(expected, (Date.now() - aged.savedAt) / 1000);
  expect(away.seconds).toBe(MAX_OFFLINE_SECONDS);
  // The setup above must give the sheet something to say on every count.
  expect(away.villagers, 'villagers moved in').toBeGreaterThan(0);
  expect(away.coins, 'taxes were paid').toBeGreaterThan(0);
  expect(away.goals, 'a goal was reached').toBeGreaterThan(0);
  expect(away.levels, 'a level was reached').toBeGreaterThan(0);
  // Villagers bring in ripe harvests and batches themselves when the food runs low,
  // so the field and the pen may have been emptied for food: one or the other shows.
  expect(away.ripe + away.tended, 'a field ripened, or villagers brought it in').toBeGreaterThan(0);
  expect(away.pens + away.tended, 'a pen filled, or villagers brought it in').toBeGreaterThan(0);

  // ---- The sheet ----
  const sheet = page.locator('#sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('h2')).toHaveText(/welcome back/i);
  await expect(sheet).toContainText('2h 0m');
  const lines = sheet.locator('.summary > div');
  const line = (pattern: RegExp) => lines.filter({ hasText: pattern });
  // One line for each count that is not zero (the merchant may have come by too), and one more if the food ran out.
  await expect(lines).toHaveCount(welcomeBackLines(away, expected.level).length);
  await expect(line(/brought in/)).toHaveCount(away.tended > 0 ? 1 : 0);
  if (away.tended > 0) await expect(line(/brought in/)).toContainText(String(away.tended));
  await expect(line(/food store ran empty/)).toHaveCount(away.hungry ? 1 : 0);
  const n = (value: number): string => value.toLocaleString('en-US');
  await expect(line(/reached level/)).toContainText(`level ${expected.level}`);
  await expect(line(/goals? completed/)).toContainText(`${away.goals} goal`);
  await expect(line(/goals? completed/)).toContainText(`+${n(away.goalCoins)}`);
  await expect(line(/in taxes/)).toContainText(`+${n(away.coins)}`);
  if (away.ripe > 0) await expect(line(/ready to harvest/)).toContainText(String(away.ripe));
  if (away.pens > 0) await expect(line(/to collect/)).toContainText(String(away.pens));
  await expect(line(/moved in/)).toContainText(String(away.villagers));

  // ---- And the sheet agrees with what changed in the running game ----
  const now = await snapshot(page);
  expect(now.level).toBe(expected.level);
  expect(now.level - before.level).toBe(away.levels);
  expect(now.quest - before.quest).toBe(away.goals);
  expect(QUESTS.slice(before.quest, now.quest).reduce((sum, q) => sum + q.reward, 0)).toBe(away.goalCoins);
  expect(now.time).toBeGreaterThanOrEqual(before.time + MAX_OFFLINE_SECONDS);
  // Coins only grow after the sheet was written (more taxes), never fall short of it,
  // less what villagers paid for seed (and may still pay, sowing again for food).
  expect(now.coins).toBeGreaterThanOrEqual(before.coins + away.coins + away.goalCoins - away.seedCoins - 5 * CROPS.wheat.cost);
  const counts = await page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    return { residents: s.buildings.reduce((sum, b) => sum + b.residents, 0) };
  });
  expect(counts.residents).toBeGreaterThanOrEqual(before.population + away.villagers);
  // Ripe fields and full pens stay that way until the player gathers them, unless
  // the food is low and the villagers bring them in (then there are fewer, never more).
  const gameState = deserialize(JSON.parse((await page.evaluate((key) => {
    (window as GameWindow).meadowmere!.save();
    return localStorage.getItem(key);
  }, SAVE_KEY))!))!;
  const low = gameState.food * 30 < gameState.population * LARDER_LOW_SECONDS + 1;
  const ripeNow = gameState.buildings.filter((b) => cropStage(gameState, b) === 3).length;
  const pensNow = gameState.buildings.filter((b) => produceReady(gameState, b)).length;
  if (low || away.tended > 0) {
    expect(ripeNow).toBeLessThanOrEqual(Math.max(away.ripe, 1));
    expect(pensNow).toBeLessThanOrEqual(Math.max(away.pens, 1));
  } else {
    expect(ripeNow).toBe(away.ripe);
    expect(pensNow).toBe(away.pens);
  }
  // Goals and levels reached while away are on the sheet, not announced again as toasts.
  await expect(page.locator('#toasts .toast')).toHaveCount(0);

  // ---- Back to the village ----
  await sheet.locator('[data-act="close"]').tap();
  await expect(sheet).toBeHidden();
  const build = await tapTool(page, 'build');
  await expect(build).toHaveClass(/active/);
  await expect(page.locator('#palette')).toBeVisible();
  const t = (await snapshot(page)).time;
  await expect.poll(async () => (await snapshot(page)).time).toBeGreaterThan(t + 0.5);
});
