// Starting over: Settings → Start over → confirm gives a new village, and the
// tools forget what the player last picked.

import { expect } from '@playwright/test';
import {
  BASE_STORAGE, BUILDINGS, CROP_ORDER, MAX_LEVEL, START_COINS, START_FOOD, type BuildingKind,
} from '../../src/sim/defs';
import { xpForLevel } from '../../src/sim/state';
import {
  findSpot, ofKind, openGame, pickBuilding, putToolAway, setState, snapshot, tapMap, tapTool, test, waitForGame,
} from './helpers';

test.use({ serviceWorkers: 'block' });

/** What the Build menu opens on in a new game: the first tab, and its first piece by level. */
const firstHome = (Object.keys(BUILDINGS) as BuildingKind[])
  .filter((k) => BUILDINGS[k].category === 'homes')
  .sort((a, b) => BUILDINGS[a].level - BUILDINGS[b].level)[0]!;

test('start over from the settings: a new village, and the tools back at their defaults', async ({ page }) => {
  await openGame(page);
  await setState(page, { level: MAX_LEVEL, xp: xpForLevel(MAX_LEVEL), coins: 5000 });

  // ---- Play a little, and leave the tools on something other than their defaults ----
  await pickBuilding(page, 'cottage', 'homes');
  const spot = await findSpot(page, BUILDINGS.cottage.w, BUILDINGS.cottage.h);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(async () => ofKind(await snapshot(page), 'cottage').length).toBe(1);
  await pickBuilding(page, 'coop', 'farm');
  await tapTool(page, 'seed');
  const otherCrop = CROP_ORDER[CROP_ORDER.length - 1]!;
  expect(otherCrop).not.toBe(CROP_ORDER[0]);
  await page.locator(`#cards .card[data-crop="${otherCrop}"]`).tap();
  await expect(page.locator(`#cards .card[data-crop="${otherCrop}"]`)).toHaveClass(/active/);
  await putToolAway(page);
  const old = await snapshot(page);
  expect(old.stats.built).toBe(1);

  // ---- Settings → Start over → confirm ----
  await page.locator('#btn-settings').tap();
  const sheet = page.locator('#sheet');
  await expect(sheet).toBeVisible();
  await sheet.locator('[data-act="reset"]').tap();
  // A second, explicit confirmation; nothing is erased yet.
  await expect(sheet.locator('[data-act="reset-confirm"]')).toBeVisible();
  expect(ofKind(await snapshot(page), 'cottage')).toHaveLength(1);
  await sheet.locator('[data-act="reset-confirm"]').tap();
  await expect(sheet).toBeHidden();

  // ---- A new village ----
  const fresh = await snapshot(page);
  expect(fresh.seed).not.toBe(old.seed);
  // Nothing but the town hall and what grows wild in a new valley and its regions:
  // trees, rocks, crags and berries, and the western road.
  const wild = (k: BuildingKind): boolean => BUILDINGS[k].category === 'decor' || ['rock', 'outcrop', 'berry_bush', 'road'].includes(k);
  expect(fresh.buildings.filter((b) => !wild(b.kind)).map((b) => b.kind)).toEqual(['townhall']);
  expect(fresh).toMatchObject({
    coins: START_COINS, food: START_FOOD, storage: BASE_STORAGE, level: 1, xp: 0, quest: 0, population: 0,
    stats: { planted: 0, harvested: 0, built: 0, upgraded: 0, collected: 0 },
  });
  await expect(page.locator('#stat-coins b')).toHaveText(START_COINS.toLocaleString('en-US'));
  await expect(page.locator('#level-badge')).toHaveText('1');

  // ---- Tools at their defaults: none chosen, and each opens on its first choice ----
  await expect(page.locator('#toolbar [data-tool].active')).toHaveCount(0);
  await expect(page.locator('#palette')).toBeHidden();
  await expect(page.locator('#panel')).toBeHidden();
  await tapTool(page, 'build');
  await expect(page.locator('#tabs [data-category].active')).toHaveAttribute('data-category', BUILDINGS[firstHome].category!);
  await expect(page.locator('#cards .card.active')).toHaveAttribute('data-kind', firstHome);
  await tapTool(page, 'seed');
  await expect(page.locator('#cards .card.active')).toHaveAttribute('data-crop', CROP_ORDER[0]!);
  await putToolAway(page);

  // ---- The new village is what was saved ----
  await page.reload();
  await waitForGame(page);
  const reloaded = await snapshot(page);
  expect(reloaded.seed).toBe(fresh.seed);
  expect(ofKind(reloaded, 'cottage')).toHaveLength(0);
  expect(reloaded.stats).toEqual(fresh.stats);
});
