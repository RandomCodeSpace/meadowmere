// Farm animals: pens make something on a timer; a tap collects one pen, a sweep
// collects every pen (and ripe field) it crosses.
//
// The expected coins and food come from the game's own rules: the page's save is
// loaded here with the game's loader and the same collections are applied to it.

import { expect, type Page } from '@playwright/test';
import { BUILDINGS, CROPS, type BuildingKind, type CropKind } from '../../src/sim/defs';
import { slowestCropRate, slowestProduceRate } from '../../src/sim/seasons';
import { collectProduce, harvestCrop, produceReady, xpForLevel, type GameState } from '../../src/sim/state';
import {
  at, centreNow, findRow, openGame, pickBuilding, putToolAway, savedCopy, setState, slide, snapshot, tapMap, tapTool, test,
  waitForGame, type GameWindow, type Placed, type Snapshot,
} from './helpers';

test.use({ serviceWorkers: 'block' });

const PENS = ['coop', 'sheep_pen', 'cow_pen'] as const satisfies readonly BuildingKind[];

const advance = (page: Page, seconds: number): Promise<void> =>
  page.evaluate((s) => (window as GameWindow).meadowmere!.advance(s), seconds);

/** The building at a placed spot in the oracle copy. */
const idAt = (state: GameState, p: Placed): number => state.buildings.find((b) => b.x === p.x && b.y === p.y)!.id;

async function buildWithTap(page: Page, kind: BuildingKind, spot: Placed): Promise<void> {
  await pickBuilding(page, kind);
  await tapMap(page, await centreNow(page, spot, BUILDINGS[kind]));
  await expect.poll(async () => at(await snapshot(page), spot.x, spot.y)?.kind).toBe(kind);
}

function expectSameEconomy(actual: Snapshot, expected: GameState): void {
  expect(actual.coins).toBe(expected.coins);
  expect(actual.food).toBe(expected.food);
  expect(actual.stats).toEqual(expected.stats);
}

test('a coop is collected with a tap, three pens and a field with one sweep, and the timers survive a reload', async ({ page }) => {
  await openGame(page);
  // Unlock every pen and afford them all, the field and its seed.
  const level = Math.max(...PENS.map((k) => BUILDINGS[k].level));
  const total = PENS.reduce((sum, k) => sum + BUILDINGS[k].cost, 0) + BUILDINGS.field.cost + Math.max(...Object.values(CROPS).map((c) => c.cost));
  const wood = PENS.reduce((sum, k) => sum + (BUILDINGS[k].wood ?? 0), 0);
  await setState(page, { level, xp: xpForLevel(level), coins: total + 25, wood });

  // Coop, field, sheep pen, cow pen, side by side, so one straight sweep crosses them all.
  const [coopSpot, fieldSpot, sheepSpot, cowSpot] = await findRow(page, [
    BUILDINGS.coop, BUILDINGS.field, BUILDINGS.sheep_pen, BUILDINGS.cow_pen,
  ]) as [Placed, Placed, Placed, Placed];

  // ---- A coop, collected with a tap once its batch is done ----
  await buildWithTap(page, 'coop', coopSpot);
  await putToolAway(page);
  const coop = at(await snapshot(page), coopSpot.x, coopSpot.y)!;
  // Long enough at the slowest the hens ever lay (rain, winter: see src/sim/seasons.ts).
  await advance(page, BUILDINGS.coop.produce!.seconds / slowestProduceRate('eggs') + 1);

  const tapOracle = await savedCopy(page);
  expect(produceReady(tapOracle, tapOracle.byId.get(coop.id)!)).toBe(true);
  expect(collectProduce(tapOracle, coop.id)).not.toBeNull();
  const beforeTap = await snapshot(page);
  await tapMap(page, await centreNow(page, coopSpot, BUILDINGS.coop));
  await expect.poll(async () => (await snapshot(page)).stats.collected).toBe(beforeTap.stats.collected + 1);
  const afterTap = await snapshot(page);
  expectSameEconomy(afterTap, tapOracle);
  // The next batch started when it was collected; the tap did not open the panel.
  expect(at(afterTap, coopSpot.x, coopSpot.y)!.batchStart).toBeGreaterThan(coop.batchStart);
  expect(at(afterTap, coopSpot.x, coopSpot.y)!.batchStart).toBeLessThanOrEqual(afterTap.time);
  await expect(page.locator('#panel')).toBeHidden();
  await expect(page.locator('#stat-coins b')).toHaveText(Math.floor(afterTap.coins).toLocaleString('en-US'));

  // ---- A field and two more pens beside the coop ----
  await buildWithTap(page, 'field', fieldSpot);
  await buildWithTap(page, 'sheep_pen', sheepSpot);
  await buildWithTap(page, 'cow_pen', cowSpot);
  await putToolAway(page);
  await tapTool(page, 'seed');
  const cropCard = page.locator('#cards .card[data-crop]:not(.locked)').first();
  await cropCard.tap();
  const crop = (await cropCard.getAttribute('data-crop')) as CropKind;
  await tapMap(page, await centreNow(page, fieldSpot, BUILDINGS.field));
  await expect.poll(async () => at(await snapshot(page), fieldSpot.x, fieldSpot.y)?.crop).toBe(crop);
  await putToolAway(page);

  // Long enough for the crop and every pen.
  await advance(page, Math.max(
    CROPS[crop].growTime / slowestCropRate(crop),
    ...PENS.map((k) => BUILDINGS[k].produce!.seconds / slowestProduceRate(BUILDINGS[k].produce!.boost)),
  ) + 1);

  // What the sweep should pay, in the order it crosses them.
  const sweepOracle = await savedCopy(page);
  expect(collectProduce(sweepOracle, idAt(sweepOracle, coopSpot))).not.toBeNull();
  expect(harvestCrop(sweepOracle, idAt(sweepOracle, fieldSpot))).not.toBeNull();
  expect(collectProduce(sweepOracle, idAt(sweepOracle, sheepSpot))).not.toBeNull();
  expect(collectProduce(sweepOracle, idAt(sweepOracle, cowSpot))).not.toBeNull();

  // ---- One sweep, from the coop to the cow pen ----
  const beforeSweep = await snapshot(page);
  await slide(page, await centreNow(page, coopSpot, BUILDINGS.coop), await centreNow(page, cowSpot, BUILDINGS.cow_pen), 24);
  await expect.poll(async () => (await snapshot(page)).stats.collected).toBe(beforeSweep.stats.collected + 3);
  const afterSweep = await snapshot(page);
  expect(afterSweep.stats.harvested).toBe(beforeSweep.stats.harvested + 1);
  expectSameEconomy(afterSweep, sweepOracle);
  expect(at(afterSweep, fieldSpot.x, fieldSpot.y)!.crop).toBeNull();
  for (const spot of [coopSpot, sheepSpot, cowSpot]) {
    const pen = at(afterSweep, spot.x, spot.y)!;
    expect(pen.batchStart, `${pen.kind} started a new batch`).toBeGreaterThan(beforeSweep.time - 1);
  }
  await expect(page.locator('#stat-coins b')).toHaveText(Math.floor(afterSweep.coins).toLocaleString('en-US'));
  const food = Math.floor(afterSweep.food).toLocaleString('en-US');
  await expect(page.locator('#stat-food b')).toHaveText(food);
  await expect(page.locator('#stat-food')).toHaveAttribute('aria-label', `Food: ${food} of ${afterSweep.storage.toLocaleString('en-US')}`);

  // ---- Reload: the pens and their timers are kept ----
  const kept = await snapshot(page);
  await page.reload();
  await waitForGame(page);
  const restored = await snapshot(page);
  for (const spot of [coopSpot, sheepSpot, cowSpot]) {
    const was = at(kept, spot.x, spot.y)!;
    expect(at(restored, spot.x, spot.y)).toMatchObject({ id: was.id, kind: was.kind, batchStart: was.batchStart });
  }
  expect(restored.stats).toEqual(kept.stats);
  expect(restored.time).toBeGreaterThanOrEqual(kept.time);
  // Nothing became ready again in the moment the reload took.
  const ready = await page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    return s.buildings.filter((b) => b.kind === 'coop' || b.kind === 'sheep_pen' || b.kind === 'cow_pen')
      .map((b) => s.time - b.batchStart);
  });
  expect(ready).toHaveLength(3);
  for (const elapsed of ready) expect(elapsed).toBeLessThan(BUILDINGS.coop.produce!.seconds);
});
