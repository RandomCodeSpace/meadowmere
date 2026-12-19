// End-to-end play test: the production build in WebKit with an iPhone profile,
// played through the real page. Taps on buttons go through Playwright's
// touchscreen; press-and-slide gestures go through its mouse (pointerType
// 'mouse'), because Playwright has no touch drag. Taps on the map itself by touch
// are covered in touch.spec.ts.

import { devices, expect } from '@playwright/test';
import { BUILDINGS, CROPS, type CropKind } from '../../src/sim/defs';
import {
  at, expectCoins, findSpot, layout, ofKind, openGame, questRewards, slide, snapshot, tapTool, test, waitForGame,
  type GameWindow,
} from './helpers';

// Play with the service worker blocked. It is covered on its own in offline.spec.ts;
// here its "update ready" prompt can appear over the map on a first visit (a race in
// registerServiceWorker, src/main.ts) and swallow taps meant for the village.
test.use({ serviceWorkers: 'block' });

test('build a cottage and a farm, plant, grow, harvest, and keep it all after a reload', async ({ page }) => {
  await openGame(page);
  const start = await snapshot(page);
  expect(ofKind(start, 'townhall')).toHaveLength(1);
  expect(ofKind(start, 'cottage')).toHaveLength(0);
  expect(start.stats).toMatchObject({ built: 0, planted: 0, harvested: 0 });

  // ---- Build menu: pick the cottage and slide it into place ----
  const build = await tapTool(page, 'build');
  await expect(build).toHaveClass(/active/);
  await expect(page.locator('#palette')).toBeVisible();
  const cottageCard = page.locator('#cards .card[data-kind="cottage"]');
  await cottageCard.tap();
  await expect(cottageCard).toHaveClass(/active/);
  const cottageCost = Number(await cottageCard.getAttribute('data-cost'));
  expect(cottageCost).toBe(BUILDINGS.cottage.cost);
  expect(start.coins).toBeGreaterThanOrEqual(cottageCost);

  const home = await findSpot(page, BUILDINGS.cottage.w, BUILDINGS.cottage.h);
  const homeCentre = home.centres[0]!;
  const beforeCottage = await snapshot(page);
  // Press a little off to one side, slide onto the spot, let go.
  await slide(page, { x: homeCentre.x - 30, y: homeCentre.y + 20 }, homeCentre);
  await expect.poll(async () => ofKind(await snapshot(page), 'cottage').length).toBe(1);
  const afterCottage = await snapshot(page);
  expect(at(afterCottage, home.x, home.y)?.kind).toBe('cottage');
  expect(afterCottage.buildings).toHaveLength(beforeCottage.buildings.length + 1);
  expect(afterCottage.stats.built).toBe(beforeCottage.stats.built + 1);
  expectCoins(beforeCottage, afterCottage, -cottageCost);

  // ---- Farm tab: drag out two fields side by side ----
  await page.locator('#tabs [data-category="farm"]').tap();
  const fieldCard = page.locator('#cards .card[data-kind="field"]');
  await fieldCard.tap();
  await expect(fieldCard).toHaveClass(/active/);
  const fieldCost = Number(await fieldCard.getAttribute('data-cost'));
  expect(fieldCost).toBe(BUILDINGS.field.cost);

  const farm = await findSpot(page, BUILDINGS.field.w, BUILDINGS.field.h, 2);
  const [fieldA, fieldB] = farm.centres as [{ x: number; y: number }, { x: number; y: number }];
  const fieldTiles = [{ x: farm.x, y: farm.y }, { x: farm.x + BUILDINGS.field.w, y: farm.y }];
  const beforeFields = await snapshot(page);
  expect(beforeFields.coins).toBeGreaterThanOrEqual(2 * fieldCost);
  await slide(page, fieldA, fieldB);
  await expect.poll(async () => ofKind(await snapshot(page), 'field').length).toBe(2);
  const afterFields = await snapshot(page);
  for (const t of fieldTiles) expect(at(afterFields, t.x, t.y)?.kind).toBe('field');
  expect(afterFields.stats.built).toBe(beforeFields.stats.built + 2);
  expectCoins(beforeFields, afterFields, -2 * fieldCost);

  // ---- Plant tool: choose a crop and sweep it across both fields ----
  const plant = await tapTool(page, 'seed');
  await expect(plant).toHaveClass(/active/);
  const cropCard = page.locator('#cards .card[data-crop]:not(.locked)').first();
  await cropCard.tap();
  await expect(cropCard).toHaveClass(/active/);
  const crop = (await cropCard.getAttribute('data-crop')) as CropKind;
  expect(Object.keys(CROPS)).toContain(crop);
  const seedCost = Number(await cropCard.getAttribute('data-cost'));
  expect(seedCost).toBe(CROPS[crop].cost);

  const beforePlant = await snapshot(page);
  await slide(page, fieldA, fieldB);
  await expect.poll(async () => (await snapshot(page)).stats.planted).toBe(beforePlant.stats.planted + 2);
  const afterPlant = await snapshot(page);
  for (const t of fieldTiles) expect(at(afterPlant, t.x, t.y)?.crop).toBe(crop);
  expectCoins(beforePlant, afterPlant, -2 * seedCost);

  // Put the tool away: tapping the active tool again turns it off.
  await plant.tap();
  await expect(plant).not.toHaveClass(/active/);
  await expect(page.locator('#palette')).toBeHidden();

  // ---- Run the village forward until the crop is ripe ----
  await page.evaluate((seconds) => (window as GameWindow).meadowmere!.advance(seconds), CROPS[crop].growTime + 1);
  const ripe = await snapshot(page);
  for (const t of fieldTiles) {
    const field = at(ripe, t.x, t.y)!;
    expect(field.crop).toBe(crop);
    expect(ripe.time - field.plantedAt).toBeGreaterThanOrEqual(CROPS[crop].growTime);
  }

  // ---- Sweep across the ripe fields to harvest them ----
  await slide(page, fieldA, fieldB);
  await expect.poll(async () => (await snapshot(page)).stats.harvested).toBe(ripe.stats.harvested + 2);
  const harvested = await snapshot(page);
  for (const t of fieldTiles) expect(at(harvested, t.x, t.y)?.crop).toBeNull();
  // Each harvest puts the crop into the storehouse as goods to trade, rather than paying coins.
  const goods = await page.evaluate((c) => (window as GameWindow).meadowmere!.state.goods[c], crop);
  expect(goods).toBe(2 * CROPS[crop].goods);
  expect(harvested.coins).toBeGreaterThanOrEqual(ripe.coins + questRewards(ripe, harvested));
  if (ripe.population === 0 && harvested.population === 0) {
    expect(harvested.food).toBe(Math.min(harvested.storage, ripe.food + 2 * CROPS[crop].food));
  }

  // ---- Reload: the village must come back as it was ----
  const kept = await snapshot(page);
  await page.reload();
  await waitForGame(page);
  const restored = await snapshot(page);
  expect(layout(restored)).toEqual(layout(kept));
  expect(restored.stats).toEqual(kept.stats);
  expect(restored.quest).toBeGreaterThanOrEqual(kept.quest);
  expect(restored.level).toBeGreaterThanOrEqual(kept.level);
  // Coins only grow while the game is closed (taxes, goals); they must not be back at the start.
  expect(restored.coins).toBeGreaterThanOrEqual(kept.coins);
  expect(restored.coins).not.toBe(start.coins);
  await expect(page.locator('#stat-coins b')).not.toHaveText(String(start.coins));
});

test('turning the phone to landscape keeps the map drawn and the toolbar usable', async ({ page }) => {
  await openGame(page);
  const portrait = page.viewportSize()!;
  expect(portrait.height).toBeGreaterThan(portrait.width);

  const landscape = devices['iPhone 17 landscape']!.viewport;
  await page.setViewportSize(landscape);

  // The canvas follows the new size and its drawing buffer turns wide.
  await expect.poll(() => page.evaluate(() => {
    const canvas = document.getElementById('game') as HTMLCanvasElement;
    return { cssW: canvas.clientWidth, cssH: canvas.clientHeight, wide: canvas.width > canvas.height };
  })).toEqual({ cssW: landscape.width, cssH: landscape.height, wide: true });

  // The game keeps running (frames advance the clock) and the town hall is still on screen.
  const t0 = (await snapshot(page)).time;
  await expect.poll(async () => (await snapshot(page)).time).toBeGreaterThan(t0 + 0.5);
  const hall = await page.evaluate(() => {
    const game = (window as GameWindow).meadowmere!;
    const b = game.state.buildings.find((x) => x.kind === 'townhall')!;
    return game.renderer.groundToScreen(b.x + 1.5, b.y + 1.5);
  });
  expect(hall.x).toBeGreaterThan(0);
  expect(hall.x).toBeLessThan(landscape.width);
  expect(hall.y).toBeGreaterThan(0);
  expect(hall.y).toBeLessThan(landscape.height);

  // Every toolbar button is fully on screen.
  const buttons = page.locator('#toolbar [data-tool]');
  await expect(buttons).toHaveCount(3);
  for (const button of await buttons.all()) {
    const box = (await button.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(landscape.width);
    expect(box.y + box.height).toBeLessThanOrEqual(landscape.height);
  }

  // And tappable: open the Build menu, then close it again.
  const build = await tapTool(page, 'build');
  await expect(build).toHaveClass(/active/);
  await expect(page.locator('#palette')).toBeVisible();
  await expect(page.locator('#cards .card').first()).toBeInViewport();
  await build.tap();
  await expect(build).not.toHaveClass(/active/);
  await expect(page.locator('#palette')).toBeHidden();
});
