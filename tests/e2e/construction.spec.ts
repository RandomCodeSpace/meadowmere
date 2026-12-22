// Timed construction: placing a workshop creates a construction site, shows
// live progress and materials in its panel, finishes via advance(), and can be
// cancelled via normal removal for half its coin cost (materials spent).

import { expect, type Page } from '@playwright/test';
import { BUILDINGS, REFUND } from '../../src/sim/defs';
import { xpForLevel } from '../../src/sim/state';
import {
  findSpot, openGame, pickBuilding, putToolAway, setState, tapMap, test, waitForGame, type GameWindow, sayYes,
} from './helpers';

test.use({ serviceWorkers: 'block' });

interface SiteInfo {
  id: number;
  kind: string;
  construction: { kind: string; startedAt: number } | null;
}

function buildingAtTile(page: Page, x: number, y: number): Promise<SiteInfo | null> {
  return page.evaluate(({ x, y }) => {
    const b = (window as GameWindow).meadowmere!.state.buildings.find((item) => item.x === x && item.y === y);
    if (!b) return null;
    return {
      id: b.id,
      kind: b.kind,
      construction: b.construction ? { kind: b.construction.kind, startedAt: b.construction.startedAt } : null,
    };
  }, { x, y });
}

function goodsNow(page: Page): Promise<{ wood: number; stone: number; planks: number; coins: number; population: number }> {
  return page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    return {
      wood: s.goods.wood,
      stone: s.goods.stone,
      planks: s.goods.planks,
      coins: s.coins,
      population: s.population,
    };
  });
}

test('place a workshop with seeded materials, inspect its construction site, and finish with advance()', async ({ page }) => {
  const def = BUILDINGS.workshop;
  const buildSeconds = def.buildSeconds!;
  const woodNeed = def.wood!;
  const stoneNeed = def.stone!;
  expect(buildSeconds).toBe(60);
  expect(woodNeed).toBe(4);
  expect(stoneNeed).toBe(2);

  await openGame(page);
  await setState(page, { level: def.level, xp: xpForLevel(def.level), coins: def.cost + 200 });

  // ---- Before seeding materials, the build card and hint explain what is short ----
  const card = await pickBuilding(page, 'workshop');
  await expect(card).toHaveClass(/poor/);
  await expect(card).toHaveAttribute('aria-label', `${def.name}, ${def.cost} coins, ${woodNeed} wood, ${stoneNeed} stone`);
  const wood = card.locator('[data-part="frame"]');
  const stone = card.locator('[data-part="wall"]');
  await expect(wood.locator('b')).toHaveText(String(woodNeed));
  await expect(stone.locator('b')).toHaveText(String(stoneNeed));
  for (const part of [wood, stone]) await expect(part).toHaveClass(/short/);
  await expect(card.locator('[data-part="coins"]')).not.toHaveClass(/short/);
  // Picking it says where to get what is missing.
  await expect(page.locator('#toasts')).toContainText(/clear wild rocks|Woodcutter's Lodge/);

  // ---- Seed inventory and place the workshop ----
  const extraWood = 3;
  const extraStone = 2;
  await page.evaluate(({ wood, stone }) => {
    const s = (window as GameWindow).meadowmere!.state;
    s.goods.wood = wood;
    s.goods.stone = stone;
  }, { wood: woodNeed + extraWood, stone: stoneNeed + extraStone });

  await expect(card).not.toHaveClass(/poor/);
  for (const part of [wood, stone]) await expect(part).not.toHaveClass(/short/);

  const spot = await findSpot(page, def.w, def.h);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(() => buildingAtTile(page, spot.x, spot.y)).toMatchObject({
    kind: 'construction_site',
    construction: { kind: 'workshop' },
  });

  const site = (await buildingAtTile(page, spot.x, spot.y))!;
  const afterPlace = await goodsNow(page);
  expect(afterPlace.wood).toBe(extraWood);
  expect(afterPlace.stone).toBe(extraStone);

  await putToolAway(page);

  // ---- Inspect the construction site: title, progress, materials, cancel only ----
  const sitePt = await page.evaluate(
    ({ x, y }) => (window as GameWindow).meadowmere!.pagePoint(x, y, 0.4),
    { x: spot.x + def.w / 2, y: spot.y + def.h / 2 },
  );
  await tapMap(page, sitePt);

  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('h2')).toHaveText(def.name);
  const work = panel.getByRole('group', { name: 'Under construction' });
  await expect(work).toBeVisible();
  await expect(panel.locator('[data-dyn="left"]')).toHaveText(/^\d+s$|^1m$/);
  await expect(panel.locator('[data-dyn="growth"]')).toBeVisible();
  await expect(panel.locator('[data-act="remove"]')).toBeVisible();
  await expect(panel.locator('[data-act="upgrade"]')).toHaveCount(0);
  await expect(panel.locator('[data-act="collect"]')).toHaveCount(0);

  // ---- Advance halfway and verify progress updates live ----
  const half = Math.floor(buildSeconds / 2);
  await page.evaluate((s) => (window as GameWindow).meadowmere!.advance(s), half);
  await expect.poll(async () => {
    const fill = await panel.locator('[data-dyn="growth"]').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
    return Math.round(fill * 100);
  }).toBeGreaterThanOrEqual(45);
  expect(parseInt((await panel.locator('[data-dyn="left"]').textContent())!, 10)).toBeLessThanOrEqual(buildSeconds - half);
  expect((await buildingAtTile(page, spot.x, spot.y))?.kind).toBe('construction_site');

  // ---- Advance past completion: same id becomes the finished workshop ----
  await page.evaluate((s) => (window as GameWindow).meadowmere!.advance(s), buildSeconds);
  await expect.poll(() => buildingAtTile(page, spot.x, spot.y)).toEqual({
    id: site.id,
    kind: 'workshop',
    construction: null,
  });

  // Panel transitions automatically from site to finished building.
  await expect(panel.locator('h2')).toHaveText(def.name);
  await expect(panel.getByRole('img', { name: `Work for ${def.jobs}` })).toBeVisible();
  await expect(work).toHaveCount(0);

  // ---- Reload: finished workshop persists ----
  await page.reload();
  await waitForGame(page);
  expect(await buildingAtTile(page, spot.x, spot.y)).toEqual({
    id: site.id,
    kind: 'workshop',
    construction: null,
  });
});

test('cancel a workshop construction site for half coin refund with materials spent', async ({ page }) => {
  const def = BUILDINGS.workshop;
  const woodNeed = def.wood!;
  const stoneNeed = def.stone!;

  await openGame(page);
  await setState(page, { level: def.level, xp: xpForLevel(def.level), coins: def.cost + 200 });
  await page.evaluate(({ wood, stone }) => {
    const s = (window as GameWindow).meadowmere!.state;
    s.goods.wood = wood;
    s.goods.stone = stone;
  }, { wood: woodNeed + 1, stone: stoneNeed + 1 });

  await pickBuilding(page, 'workshop');
  const spot = await findSpot(page, def.w, def.h);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(() => buildingAtTile(page, spot.x, spot.y)).toMatchObject({
    kind: 'construction_site',
    construction: { kind: 'workshop' },
  });
  await putToolAway(page);

  const beforeCancel = await goodsNow(page);
  const sitePt = await page.evaluate(
    ({ x, y }) => (window as GameWindow).meadowmere!.pagePoint(x, y, 0.4),
    { x: spot.x + def.w / 2, y: spot.y + def.h / 2 },
  );
  await tapMap(page, sitePt);

  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  // First tap arms confirmation; site stays in place.
  await panel.locator('[data-act="remove"]').tap();
  await expect(panel.locator('h2')).toHaveText(`Cancel work on ${def.name}?`);
  await expect(panel.getByRole('img', { name: /coins back/ })).toBeVisible();
  expect((await buildingAtTile(page, spot.x, spot.y))?.kind).toBe('construction_site');

  // Second tap removes the site: half coin refund, materials stay spent.
  await sayYes(page);
  await expect(panel).toBeHidden();
  await expect.poll(() => buildingAtTile(page, spot.x, spot.y)).toBeNull();

  const afterCancel = await goodsNow(page);
  const expectedRefund = Math.floor(def.cost * REFUND);
  if (beforeCancel.population === 0 && afterCancel.population === 0) {
    expect(afterCancel.coins).toBe(beforeCancel.coins + expectedRefund);
  } else {
    expect(afterCancel.coins).toBeGreaterThanOrEqual(beforeCancel.coins + expectedRefund);
  }
  expect(afterCancel.wood).toBe(beforeCancel.wood);
  expect(afterCancel.stone).toBe(beforeCancel.stone);
});
