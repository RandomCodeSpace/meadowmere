// Starting over: Settings → Start over → confirm gives a new village that starts
// as quietly as a first one, and the tools forget what the player last picked.

import { expect } from '@playwright/test';
import {
  BASE_STORAGE, BUILDINGS, CATEGORIES, CROP_ORDER, MAX_LEVEL, START_COINS, START_FOOD, type BuildingKind,
} from '../../src/sim/defs';
import { groupOf, isDecoration, kindsIn } from '../../src/sim/categories';
import { xpForLevel } from '../../src/sim/state';
import {
  findSpot, ofKind, openGame, pickBuilding, pickCrop, putToolAway, setState, snapshot, tapMap, tapTool, test, waitForGame, openSettings, sayYes,
} from './helpers';

test.use({ serviceWorkers: 'block' });

/** What a new village shows only once it means something (src/ui/quiet.ts), beside the clipboard and the map. */
const LATER = ['#stat-food', '#stat-frame', '#stat-wall', '#stat-pop', '#stat-happy', '#toolbar [data-tool="seed"]'];

/** What the Build menu opens on in a new game: the first tab, and its first piece by level. */
const firstHome = kindsIn(CATEGORIES[0]!.id)[0]!;

test('start over from the settings: a new village, and the tools back at their defaults', async ({ page }) => {
  await openGame(page);
  await setState(page, { level: MAX_LEVEL, xp: xpForLevel(MAX_LEVEL), coins: 5000 });

  // ---- Play a little, and leave the tools on something other than their defaults ----
  await pickBuilding(page, 'cottage');
  const spot = await findSpot(page, BUILDINGS.cottage.w, BUILDINGS.cottage.h);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(async () => ofKind(await snapshot(page), 'cottage').length).toBe(1);
  await pickBuilding(page, 'coop');
  const otherCrop = CROP_ORDER[CROP_ORDER.length - 1]!;
  expect(otherCrop).not.toBe(CROP_ORDER[0]);
  await pickCrop(page, otherCrop);
  await putToolAway(page);
  const old = await snapshot(page);
  expect(old.stats.built).toBe(1);
  // Everything is on the screen by now, unread news too.
  for (const it of [...LATER, '#btn-orders', '#btn-town']) await expect(page.locator(it)).toBeVisible();
  await page.evaluate(() => {
    const { hud } = (window as unknown as { meadowmere: { hud: { offerNews(news: object[]): void } } }).meadowmere;
    hud.offerNews([{ id: 'x', date: 'Today', items: ['Something new'] }]);
  });
  await expect(page.locator('#btn-news')).toBeVisible();

  // ---- Settings → Start over → confirm ----
  const settings = await openSettings(page, 'village');
  await settings.locator('[data-act="reset"]').tap();
  // A second, explicit confirmation; nothing is erased yet.
  await expect(page.locator('#panel h2')).toHaveText('Erase this village?');
  expect(ofKind(await snapshot(page), 'cottage')).toHaveLength(1);
  // Close means no.
  await page.locator('#panel .close').tap();
  expect(ofKind(await snapshot(page), 'cottage')).toHaveLength(1);
  await (await openSettings(page, 'village')).locator('[data-act="reset"]').tap();
  // Messages of the old village, some of them still waiting their turn.
  await page.evaluate(() => {
    const { hud } = (window as unknown as { meadowmere: { hud: { toast(text: string): void } } }).meadowmere;
    for (const text of ['Old one', 'Old two', 'Old three', 'Old four', 'Old five']) hud.toast(text);
  });
  await sayYes(page);
  await expect(page.locator('#panel')).toBeHidden();

  // ---- A new village ----
  const fresh = await snapshot(page);
  expect(fresh.seed).not.toBe(old.seed);
  // Nothing but the town hall and what grows wild in a new valley and its regions:
  // trees, rocks, crags and berries, and the western road.
  const wild = (k: BuildingKind): boolean => isDecoration(k) || ['rock', 'outcrop', 'berry_bush', 'road'].includes(k);
  expect(fresh.buildings.filter((b) => !wild(b.kind)).map((b) => b.kind)).toEqual(['townhall']);
  expect(fresh).toMatchObject({
    coins: START_COINS, food: START_FOOD, storage: BASE_STORAGE, level: 1, xp: 0, quest: 0, population: 0,
    stats: { planted: 0, harvested: 0, built: 0, upgraded: 0, collected: 0 },
  });
  await expect(page.locator('#stat-coins b')).toHaveText(START_COINS.toLocaleString('en-US'));
  await expect(page.locator('#level-badge')).toHaveText('1');

  // ---- As quiet as a first village: nothing of the old one is left on the screen ----
  for (const it of [...LATER, '#btn-orders', '#btn-town', '#btn-news']) await expect(page.locator(it)).toBeHidden();
  for (const it of ['#sky', '#quest', '#btn-settings', '#toolbar [data-tool="build"]']) await expect(page.locator(it)).toBeVisible();
  await expect(page.locator('#ui .fresh')).toHaveCount(0);
  await expect(page.locator('.tool .badge:not([hidden])')).toHaveCount(0);
  await expect(page.locator('#quest')).toContainText('Build a cottage');
  await expect(page.locator('#toasts')).not.toContainText('Old');

  // ---- Tools at their defaults: none chosen, and each opens on its first choice ----
  await expect(page.locator('#palette')).toBeHidden();
  await expect(page.locator('#panel')).toBeHidden();
  await tapTool(page, 'build');
  await expect(page.locator('#tabs .active')).toHaveAttribute('data-group', groupOf(firstHome).id);
  await expect(page.locator('#cards .card.active')).toHaveAttribute('data-kind', firstHome);
  // The seeds come with the first field.
  await pickBuilding(page, 'field');
  const plot = await findSpot(page, BUILDINGS.field.w, BUILDINGS.field.h);
  await tapMap(page, plot.centres[0]!);
  await putToolAway(page);
  await expect(page.locator('#toolbar [data-tool="seed"]')).toBeVisible();
  await tapTool(page, 'seed');
  await expect(page.locator('#cards .card.active')).toHaveAttribute('data-crop', CROP_ORDER[0]!);
  await putToolAway(page);

  // ---- The new village is what was saved, and it goes on as quietly ----
  await page.evaluate(() => (window as unknown as { meadowmere: { save(): void } }).meadowmere.save());
  await page.reload();
  await waitForGame(page, true);
  const reloaded = await snapshot(page);
  expect(reloaded.seed).toBe(fresh.seed);
  expect(ofKind(reloaded, 'cottage')).toHaveLength(0);
  expect(ofKind(reloaded, 'field')).toHaveLength(1);
  expect(reloaded.stats).toEqual({ ...fresh.stats, built: 1 });
  await expect(page.locator('#toolbar [data-tool="seed"]')).toBeVisible();
  for (const it of ['#btn-orders', '#btn-town', '#btn-news', '#stat-pop']) await expect(page.locator(it)).toBeHidden();
});
