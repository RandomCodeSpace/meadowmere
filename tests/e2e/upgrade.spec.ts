// Home upgrades: a cottage is improved in place from its panel.

import { expect } from '@playwright/test';
import { BUILDINGS } from '../../src/sim/defs';
import { upgradePrice, xpForLevel } from '../../src/sim/state';
import {
  at, expectCoins, findSpot, ofKind, openGame, pickBuilding, putToolAway, setState, snapshot, tapMap, test, waitForGame,
  type Snapshot,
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
