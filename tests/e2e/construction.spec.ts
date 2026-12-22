// Timed construction: placing a workshop creates a construction site, shows
// live progress and materials in its panel, finishes via advance(), and can be
// cancelled via normal removal for half its coin cost (materials spent).

import { expect, type Page } from '@playwright/test';
import { BUILDINGS } from '../../src/sim/defs';
import { xpForLevel } from '../../src/sim/state';
import {
  findSpot, openGame, pickBuilding, putToolAway, setState, tapMap, test, waitForGame, type GameWindow,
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

function storeNow(page: Page): Promise<{ wood: number; stone: number; coins: number; population: number }> {
  return page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    return {
      wood: s.wood,
      stone: s.stone,
      coins: s.coins,
      population: s.population,
    };
  });
}

test('place a workshop with seeded materials, inspect its construction site, and finish with advance()', async ({ page }) => {
  const def = BUILDINGS.workshop;
  const buildSeconds = def.buildSeconds!;
  const woodNeed = def.wood!;
  expect(buildSeconds).toBeGreaterThan(20);

  await openGame(page);
  await setState(page, { level: def.level, xp: xpForLevel(def.level), coins: def.cost + 200 });

  // ---- Before seeding materials, the build card and hint explain what is short ----
  const card = await pickBuilding(page, 'workshop');
  await expect(card).toHaveClass(/poor/);
  await expect(card.locator('.mats')).toHaveText(`${woodNeed}`);
  await expect(card.locator('.mats .art')).toHaveAttribute('aria-label', 'wood');
  await expect(page.locator('#palette .hint')).toContainText('have 0');
  await expect(page.locator('#palette .hint')).toContainText("Woodcutter's Lodge");

  // ---- Seed inventory and place the workshop ----
  const extraWood = 3;
  await setState(page, { wood: woodNeed + extraWood });

  await expect(card).not.toHaveClass(/poor/);
  await expect(page.locator('#palette .hint')).toContainText(`have ${woodNeed + extraWood}`);

  const spot = await findSpot(page, def.w, def.h);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(() => buildingAtTile(page, spot.x, spot.y)).toMatchObject({
    kind: 'construction_site',
    construction: { kind: 'workshop' },
  });

  const site = (await buildingAtTile(page, spot.x, spot.y))!;
  const afterPlace = await storeNow(page);
  expect(afterPlace.wood).toBe(extraWood);

  await putToolAway(page);

  // ---- Inspect the construction site: title, progress, materials, cancel only ----
  const sitePt = await page.evaluate(
    ({ x, y }) => (window as GameWindow).meadowmere!.pagePoint(x, y, 0.4),
    { x: spot.x + def.w / 2, y: spot.y + def.h / 2 },
  );
  await tapMap(page, sitePt);

  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('h2')).toContainText(`Building ${def.name}`);
  await expect(panel).toContainText('Under construction');
  await expect(panel.locator('.fact', { hasText: `${woodNeed}` }).locator('.art[aria-label="wood"]')).toBeVisible();
  await expect(panel.locator('[data-dyn="left"]')).toContainText('left');
  await expect(panel.locator('[data-dyn="growth"]')).toBeVisible();
  await expect(panel.locator('[data-act="remove"]')).toBeVisible();
  await expect(panel.locator('[data-act="upgrade"]')).toHaveCount(0);
  await expect(panel.locator('[data-act="collect"]')).toHaveCount(0);

  // ---- Advance halfway and verify progress updates live ----
  const half = Math.floor(buildSeconds / 2);
  await page.evaluate((s) => (window as GameWindow).meadowmere!.advance(s), half);
  await expect.poll(async () => {
    const text = (await panel.locator('[data-dyn="left"]').textContent()) ?? '';
    const match = /\((\d+)%\)/.exec(text);
    return match ? Number(match[1]) : -1;
  }).toBeGreaterThanOrEqual(45);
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
  await expect(panel).toContainText(`Work for ${def.jobs}`);
  await expect(panel).not.toContainText('Under construction');

  // ---- Reload: finished workshop persists ----
  await page.reload();
  await waitForGame(page);
  expect(await buildingAtTile(page, spot.x, spot.y)).toEqual({
    id: site.id,
    kind: 'workshop',
    construction: null,
  });
});

test('cancel a workshop construction site and get everything back', async ({ page }) => {
  const def = BUILDINGS.workshop;
  const woodNeed = def.wood!;

  await openGame(page);
  await setState(page, { level: def.level, xp: xpForLevel(def.level), coins: def.cost + 200, wood: woodNeed + 1 });

  await pickBuilding(page, 'workshop');
  const spot = await findSpot(page, def.w, def.h);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(() => buildingAtTile(page, spot.x, spot.y)).toMatchObject({
    kind: 'construction_site',
    construction: { kind: 'workshop' },
  });
  await putToolAway(page);

  const beforeCancel = await storeNow(page);
  const sitePt = await page.evaluate(
    ({ x, y }) => (window as GameWindow).meadowmere!.pagePoint(x, y, 0.4),
    { x: spot.x + def.w / 2, y: spot.y + def.h / 2 },
  );
  await tapMap(page, sitePt);

  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  // First tap arms confirmation; site stays in place.
  await panel.locator('[data-act="remove"]').tap();
  await expect(page.locator('#sheet-card [data-act="remove-confirm"]')).toBeVisible();
  expect((await buildingAtTile(page, spot.x, spot.y))?.kind).toBe('construction_site');

  // Second tap removes the site: nothing was built, so everything comes back.
  await page.locator('#sheet-card [data-act="remove-confirm"]').tap();
  await expect(panel).toBeHidden();
  await expect.poll(() => buildingAtTile(page, spot.x, spot.y)).toBeNull();

  const afterCancel = await storeNow(page);
  const expectedRefund = def.cost;
  if (beforeCancel.population === 0 && afterCancel.population === 0) {
    expect(afterCancel.coins).toBe(beforeCancel.coins + expectedRefund);
  } else {
    expect(afterCancel.coins).toBeGreaterThanOrEqual(beforeCancel.coins + expectedRefund);
  }
  expect(afterCancel.wood).toBe(beforeCancel.wood + woodNeed);
  expect(afterCancel.stone).toBe(beforeCancel.stone);
});
