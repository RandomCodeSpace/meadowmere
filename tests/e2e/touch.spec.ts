// Real touch input: every press in this test is a touchscreen tap, which WebKit
// delivers as trusted pointer events with pointerType 'touch' (checked below).
//
// What Playwright cannot do here: it has no touch drag (its touchscreen only
// taps) and no second finger, so sweeps and pinches are not tested by touch. A
// scripted PointerEvent is no stand-in either: the game captures every pointer
// (setPointerCapture), which WebKit refuses for a pointer it did not create.
// Sweeps are tested with the mouse in play.spec.ts and animals.spec.ts.

import { expect, type Locator, type Page } from '@playwright/test';
import { BUILDINGS, CROPS, type CropKind } from '../../src/sim/defs';
import { slowestCropRate } from '../../src/sim/seasons';
import { at, expectCoins, findSpot, openGame, snapshot, tapMap, test, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

/** Taps the middle of an element with the touchscreen itself, not through the locator. */
async function touch(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  const box = (await target.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

test('by touch: tap the toolbar, tap the map to lay a field, plant it, and tap it again to harvest', async ({ page }) => {
  await openGame(page);
  // Record every pointer the page receives, wherever it lands.
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { pointers: string[] }).pointers = seen;
    for (const type of ['pointerdown', 'pointerup']) {
      document.addEventListener(type, (e) => {
        const p = e as PointerEvent;
        seen.push(`${p.type}:${p.pointerType}:${p.isTrusted}:${(p.target as Element).id || (p.target as Element).tagName}`);
      }, true);
    }
  });
  const pointers = (): Promise<string[]> => page.evaluate(() => (window as unknown as { pointers: string[] }).pointers);

  // ---- Toolbar: Build opens the menu ----
  const build = page.locator('#toolbar [data-tool="build"]');
  await touch(page, build);
  await expect(page.locator('#palette')).toBeVisible();
  await touch(page, page.locator('#tabs [data-group="farm"]'));
  const fieldCard = page.locator('#cards .card[data-kind="field"]');
  await touch(page, fieldCard);
  await expect(fieldCard).toHaveClass(/active/);

  // ---- One tap on the map lays one field (a tap counts as a stroke that never moved) ----
  const spot = await findSpot(page, BUILDINGS.field.w, BUILDINGS.field.h);
  const before = await snapshot(page);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(async () => at(await snapshot(page), spot.x, spot.y)?.kind).toBe('field');
  const laid = await snapshot(page);
  expect(laid.buildings).toHaveLength(before.buildings.length + 1);
  expect(laid.stats.built).toBe(before.stats.built + 1);
  expectCoins(before, laid, -BUILDINGS.field.cost);

  // ---- Plant tool: tap a seed, then tap the field ----
  const plant = page.locator('#toolbar [data-tool="seed"]');
  const close = page.locator('#palette .close');
  await touch(page, close);
  await expect(page.locator('#palette')).toBeHidden();
  await touch(page, plant);
  await expect(page.locator('#palette')).toHaveAttribute('aria-label', 'Plant');
  const cropCard = page.locator('#cards .card[data-crop]:not(.locked)').first();
  await touch(page, cropCard);
  await expect(cropCard).toHaveClass(/active/);
  const crop = (await cropCard.getAttribute('data-crop')) as CropKind;
  await tapMap(page, spot.centres[0]!);
  await expect.poll(async () => at(await snapshot(page), spot.x, spot.y)?.crop).toBe(crop);
  const planted = await snapshot(page);
  expect(planted.stats.planted).toBe(laid.stats.planted + 1);
  expectCoins(laid, planted, -CROPS[crop].cost);

  // Closing the menu puts the tool away.
  await touch(page, close);
  await expect(page.locator('#palette')).toBeHidden();

  // ---- Ripen, then a tap with no tool harvests ----
  await page.evaluate((seconds) => (window as GameWindow).meadowmere!.advance(seconds), CROPS[crop].growTime / slowestCropRate(crop) + 1);
  const beforeHarvest = await snapshot(page);
  expect(beforeHarvest.time - at(beforeHarvest, spot.x, spot.y)!.plantedAt).toBeGreaterThanOrEqual(CROPS[crop].growTime);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(async () => (await snapshot(page)).stats.harvested).toBe(beforeHarvest.stats.harvested + 1);
  const harvested = await snapshot(page);
  expect(at(harvested, spot.x, spot.y)?.crop).toBeNull();
  // The harvest goes into the storehouse as goods to trade, rather than paying coins.
  expect(await page.evaluate((c) => (window as GameWindow).meadowmere!.state.goods[c], crop)).toBe(CROPS[crop].goods);
  // The tap harvested; it did not also open the field's panel.
  await expect(page.locator('#panel')).toBeHidden();

  // ---- Everything above arrived as real touches ----
  const seen = await pointers();
  const onMap = seen.filter((p) => p.endsWith(':game'));
  const onButtons = seen.filter((p) => !p.endsWith(':game'));
  // Three map taps (lay, plant, harvest), each a press and a lift.
  expect(onMap).toHaveLength(6);
  // Seven button taps: Build, Farm, Field, close, Plant, the seed, close again.
  expect(onButtons).toHaveLength(14);
  for (const p of seen) expect(p, 'every pointer is a trusted touch').toMatch(/^pointer(down|up):touch:true:/);
});

test('a tap on something ready to collect puts Build or Plant away and collects it', async ({ page }) => {
  await openGame(page);
  const build = page.locator('#toolbar [data-tool="build"]');
  const plant = page.locator('#toolbar [data-tool="seed"]');

  // Lay a field and plant it, and leave the Plant menu open.
  await touch(page, build);
  const close = page.locator('#palette .close');
  await touch(page, page.locator('#tabs [data-group="farm"]'));
  await touch(page, page.locator('#cards .card[data-kind="field"]'));
  const spot = await findSpot(page, BUILDINGS.field.w, BUILDINGS.field.h);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(async () => at(await snapshot(page), spot.x, spot.y)?.kind).toBe('field');
  await touch(page, close);
  await touch(page, plant);
  const cropCard = page.locator('#cards .card[data-crop]:not(.locked)').first();
  await touch(page, cropCard);
  const crop = (await cropCard.getAttribute('data-crop')) as CropKind;
  await tapMap(page, spot.centres[0]!);
  await expect.poll(async () => at(await snapshot(page), spot.x, spot.y)?.crop).toBe(crop);

  // Ripe, with Plant still open: one tap harvests and puts the menu away.
  await page.evaluate((seconds) => (window as GameWindow).meadowmere!.advance(seconds), CROPS[crop].growTime + 1);
  let before = await snapshot(page);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(async () => (await snapshot(page)).stats.harvested).toBe(before.stats.harvested + 1);
  await expect(page.locator('#palette')).toBeHidden();

  // The same with the Build menu open.
  await touch(page, plant);
  await touch(page, cropCard);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(async () => at(await snapshot(page), spot.x, spot.y)?.crop).toBe(crop);
  await touch(page, close);
  await touch(page, build);
  await expect(page.locator('#palette')).toBeVisible();
  await page.evaluate((seconds) => (window as GameWindow).meadowmere!.advance(seconds), CROPS[crop].growTime + 1);
  before = await snapshot(page);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(async () => (await snapshot(page)).stats.harvested).toBe(before.stats.harvested + 1);
  await expect(page.locator('#palette')).toBeHidden();
});
