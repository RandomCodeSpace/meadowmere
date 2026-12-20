// Home upgrades: a cottage is improved in place from its panel.

import { expect } from '@playwright/test';
import { BUILDINGS, type BuildingKind } from '../../src/sim/defs';
import { upgradePrice, xpForLevel } from '../../src/sim/state';
import {
  at, expectCoins, findSpot, ofKind, openGame, pickBuilding, putToolAway, setState, snapshot, tapMap, test, waitForGame,
  type GameWindow, type Snapshot,
} from './helpers';

test.use({ serviceWorkers: 'block' });

/** Beds in the village, from the game's data for each building standing. */
const beds = (s: Snapshot): number => s.buildings.reduce((sum, b) => sum + (BUILDINGS[b.kind].housing ?? 0), 0);

test('select a cottage, upgrade it from its panel, and keep the bigger home after a reload', async ({ page }) => {
  const from = 'cottage';
  const to = BUILDINGS[from].upgradeTo!;
  expect(to, 'the cottage has something to become').toBeTruthy();
  const price = upgradePrice(from)!;

  await openGame(page);

  // ---- Build a cottage with one tap ----
  await pickBuilding(page, from, 'homes');
  const spot = await findSpot(page, BUILDINGS[from].w, BUILDINGS[from].h);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(async () => at(await snapshot(page), spot.x, spot.y)?.kind).toBe(from);
  await putToolAway(page);

  // ---- Before the level is reached the panel only says when ----
  await tapMap(page, spot.centres[0]!);
  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('h2')).toHaveText(BUILDINGS[from].name);
  await expect(panel.locator('[data-act="upgrade"]')).toHaveCount(0);
  await expect(panel.locator('button[disabled]', { hasText: String(BUILDINGS[to].level) })).toBeVisible();

  // ---- Reach the level, and have the price plus a little ----
  await setState(page, { level: BUILDINGS[to].level, xp: xpForLevel(BUILDINGS[to].level), coins: price + 7 });
  const button = panel.locator('[data-act="upgrade"]');
  await expect(button).toBeEnabled();
  await expect(button).toContainText(BUILDINGS[to].name);
  await expect(button).toContainText(String(price));

  const before = await snapshot(page);
  const home = at(before, spot.x, spot.y)!;
  expect(before.housing).toBe(beds(before));
  await button.tap();
  await expect.poll(async () => at(await snapshot(page), spot.x, spot.y)?.kind).toBe(to);
  const after = await snapshot(page);

  // Same building, same spot, the next kind up.
  const upgraded = at(after, spot.x, spot.y)!;
  expect(upgraded.id).toBe(home.id);
  expect(after.buildings).toHaveLength(before.buildings.length);
  expect(after.stats.upgraded).toBe(before.stats.upgraded + 1);
  expect(after.stats.built).toBe(before.stats.built);
  expectCoins(before, after, -price);
  // More beds: the difference between the two kinds.
  expect(after.housing).toBe(before.housing - BUILDINGS[from].housing! + BUILDINGS[to].housing!);
  expect(after.housing).toBe(beds(after));
  await expect(page.locator('#stat-pop small')).toHaveText(`/${after.housing}`);
  // The panel now shows the new kind.
  await expect(panel.locator('h2')).toHaveText(BUILDINGS[to].name);

  // ---- Reload: still the bigger home ----
  await page.reload();
  await waitForGame(page);
  const restored = await snapshot(page);
  expect(at(restored, spot.x, spot.y)).toMatchObject({ id: home.id, kind: to });
  expect(ofKind(restored, from)).toHaveLength(0);
  expect(restored.housing).toBe(after.housing);
  expect(restored.stats.upgraded).toBe(after.stats.upgraded);
  await expect(page.locator('#stat-pop small')).toHaveText(`/${after.housing}`);
});

test('reach the town hall from its order board and improve it twice, with no way to clear it', async ({ page }) => {
  await openGame(page);
  const hallAt = (): Promise<{ id: number; kind: string; x: number; y: number }> => page.evaluate(() => {
    const b = (window as GameWindow).meadowmere!.state.buildings.find((x) => x.kind.startsWith('townhall'))!;
    return { id: b.id, kind: b.kind, x: b.x, y: b.y };
  });
  const hall = await hallAt();
  expect(hall.kind).toBe('townhall');
  const centre = await page.evaluate(({ x, y }) => {
    const game = (window as GameWindow).meadowmere!;
    return game.pagePoint(x, y);
  }, { x: hall.x + 1.5, y: hall.y + 1.5 });

  // A tap on the hall opens the order board; the board leads to the hall itself.
  await tapMap(page, centre);
  const sheet = page.locator('#sheet');
  await expect(sheet.locator('h2')).toHaveText('📋 Order board');
  await sheet.locator('[data-act="show-hall"]').tap();
  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('h2')).toHaveText(BUILDINGS.townhall.name);
  // Only the improvement, and not before its level.
  await expect(panel.locator('[data-act="remove"]')).toHaveCount(0);
  await expect(panel.locator('[data-act="upgrade"]')).toHaveCount(0);
  await expect(panel.locator('button[disabled]', { hasText: `level ${BUILDINGS.townhall_2.level}` })).toBeVisible();

  let kind: BuildingKind = 'townhall';
  while (BUILDINGS[kind].upgradeTo) {
    const to: BuildingKind = BUILDINGS[kind].upgradeTo!;
    const price = upgradePrice(kind)!;
    await setState(page, { level: BUILDINGS[to].level, xp: xpForLevel(BUILDINGS[to].level), coins: price + 3 });
    // The Grand Hall is built with stone from the hills as well.
    const stone = BUILDINGS[to].stone ?? 0;
    await page.evaluate((stone) => { (window as GameWindow).meadowmere!.state.goods.stone = stone; }, stone);
    const button = panel.locator('[data-act="upgrade"]');
    await expect(button).toBeEnabled();
    await expect(button).toContainText(BUILDINGS[to].name);
    await expect(button).toContainText(String(price));
    const before = await snapshot(page);
    await button.tap();
    await expect.poll(async () => (await hallAt()).kind).toBe(to);
    const after = await snapshot(page);
    expect((await hallAt()).id).toBe(hall.id);
    expectCoins(before, after, -price);
    // A hall is not a home: the cottage goal does not count it.
    expect(after.stats.upgraded).toBe(before.stats.upgraded);
    await expect(panel.locator('h2')).toHaveText(BUILDINGS[to].name);
    await expect(panel.locator('[data-act="remove"]')).toHaveCount(0);
    kind = to;
  }
  // At the top there is nothing left to press.
  await expect(panel.locator('.actions button')).toHaveCount(0);

  // A reload keeps the grand hall, and its order board still opens from it.
  await page.reload();
  await waitForGame(page);
  expect((await hallAt()).kind).toBe(kind);
  await tapMap(page, centre);
  await expect(page.locator('#sheet h2')).toHaveText('📋 Order board');
});

test('improve a chicken coop from its panel, which says what the hen house adds', async ({ page }) => {
  const from = 'coop';
  const to = BUILDINGS[from].upgradeTo!;
  expect(to, 'the coop has something to become').toBeTruthy();
  const price = upgradePrice(from)!;

  await openGame(page);
  await setState(page, { level: BUILDINGS[from].level, xp: xpForLevel(BUILDINGS[from].level), coins: BUILDINGS[from].cost + 5 });
  await pickBuilding(page, from, 'farm');
  const spot = await findSpot(page, BUILDINGS[from].w, BUILDINGS[from].h);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(async () => at(await snapshot(page), spot.x, spot.y)?.kind).toBe(from);
  await putToolAway(page);

  // Its panel names the improvement, and the level it waits for.
  // If a hen is under the tap, her bubble links straight to the pen panel.
  await tapMap(page, spot.centres[0]!);
  const panel = page.locator('#panel');
  const openPen = page.locator('#bubble [data-bubble="open"]');
  await expect(panel.locator('h2').or(openPen)).toBeVisible();
  if (await openPen.isVisible()) await openPen.tap();
  await expect(panel.locator('h2')).toHaveText(BUILDINGS[from].name);
  await expect(panel.locator('[data-act="upgrade"]')).toHaveCount(0);
  await expect(panel.locator('button[disabled]', { hasText: `level ${BUILDINGS[to].level}` })).toBeVisible();
  // It says what the improvement brings: more hens and bigger batches.
  await expect(panel).toContainText(`${BUILDINGS[to].produce!.count} chickens`);
  await expect(panel).toContainText(`+${BUILDINGS[to].produce!.goods} ${BUILDINGS[to].produce!.emoji} +${BUILDINGS[to].produce!.food} 🍞 a batch`);

  // Once the eggs are ready, Collect comes first and the improvement after it.
  await page.evaluate((s) => (window as GameWindow).meadowmere!.advance(s), BUILDINGS[from].produce!.seconds + 1);
  await setState(page, { level: BUILDINGS[to].level, xp: xpForLevel(BUILDINGS[to].level), coins: price + 7 });
  const acts = panel.locator('.actions button');
  await expect(acts.nth(0)).toHaveAttribute('data-act', 'collect');
  await expect(acts.nth(1)).toHaveAttribute('data-act', 'upgrade');
  const button = panel.locator('[data-act="upgrade"]');
  await expect(button).toBeEnabled();
  await expect(button).toContainText(BUILDINGS[to].name);
  await expect(button).toContainText(String(price));

  const before = await snapshot(page);
  const coop = at(before, spot.x, spot.y)!;
  await button.tap();
  await expect.poll(async () => at(await snapshot(page), spot.x, spot.y)?.kind).toBe(to);
  const after = await snapshot(page);
  expect(at(after, spot.x, spot.y)!.id).toBe(coop.id);
  expectCoins(before, after, -price);
  await expect(panel.locator('h2')).toHaveText(BUILDINGS[to].name);
  // At the top tier only Collect and Clear are left.
  await expect(panel.locator('[data-act="upgrade"]')).toHaveCount(0);

  await page.reload();
  await waitForGame(page);
  expect(at(await snapshot(page), spot.x, spot.y)).toMatchObject({ id: coop.id, kind: to });
});
