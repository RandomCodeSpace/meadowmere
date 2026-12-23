// Home upgrades: a cottage is improved in place from its panel.

import { expect } from '@playwright/test';
import { gainsOf } from '../../src/ui/facts';
import { BUILDINGS, ERAS, HAND_SECONDS, improveSeconds } from '../../src/sim/defs';
import { QUESTS } from '../../src/sim/quests';
import { slowestProduceRate } from '../../src/sim/seasons';
import { emptyState, upgradePrice, xpForLevel } from '../../src/sim/state';
import {
  at, becomeVillage, expectCoins, findSpot, finishWork, ofKind, openGame, pickBuilding, putToolAway, sayYes, setState, snapshot, tapMap, test, waitForGame,
  type GameWindow, type Snapshot,
} from './helpers';

test.use({ serviceWorkers: 'block' });

/** Beds in the village, from the game's data for each building standing. */
const beds = (s: Snapshot): number => s.buildings.reduce((sum, b) => sum + (BUILDINGS[b.kind].housing ?? 0), 0);

test('select a cottage, upgrade it from its panel, and keep the bigger home after a reload', async ({ page }) => {
  const from = 'cottage';
  const to = BUILDINGS[from].upgradeTo!;
  expect(to, 'the cottage has something to become').toBeTruthy();
  const price = upgradePrice(emptyState(1), from)!;

  await openGame(page);

  // ---- Build a cottage with one tap ----
  await pickBuilding(page, from);
  const spot = await findSpot(page, BUILDINGS[from].w, BUILDINGS[from].h);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(async () => at(await snapshot(page), spot.x, spot.y)?.kind).toBe(from);
  await putToolAway(page);

  // ---- Before the level is reached the panel only says when ----
  await tapMap(page, spot.centres[0]!);
  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('h2')).toHaveText(BUILDINGS[from].name);
  const locked = panel.locator('[data-act="upgrade"]');
  await expect(locked).toBeDisabled();
  await expect(locked).toHaveAttribute('aria-label', new RegExp(`Opens at level ${BUILDINGS[to].level}$`));
  await expect(locked.locator('.price')).toHaveText(String(BUILDINGS[to].level));

  // ---- Reach the level, and have the price plus a little ----
  await becomeVillage(page);
  await setState(page, { level: BUILDINGS[to].level, xp: xpForLevel(BUILDINGS[to].level), coins: price + 107, wood: BUILDINGS[to].improve!.wood });
  const button = panel.locator('[data-act="upgrade"]');
  await expect(button).toBeEnabled();
  await expect(button).toContainText(BUILDINGS[to].name);
  await expect(button).toContainText(String(price));

  const before = await snapshot(page);
  const home = at(before, spot.x, spot.y)!;
  expect(before.housing).toBe(beds(before));
  await button.tap();
  // The work takes its time: paid for, the cottage stays a home, and says how long is left.
  await expect(panel.locator('[data-dyn="improve-left"]')).toBeVisible();
  await expect(panel.locator('[data-act="upgrade"]')).toHaveCount(0);
  // Lending the builders a hand makes it ready a little sooner; then they need none for a while.
  const lend = panel.locator('[data-act="lend"]');
  const startedAt = (): Promise<number> => page.evaluate(({ x, y }) => (window as GameWindow).meadowmere!.state.buildings.find((b) => b.x === x && b.y === y)!.improvement!.startedAt, spot);
  const began = await startedAt();
  await lend.tap();
  await expect(lend).toBeDisabled();
  expect(await startedAt()).toBe(began - HAND_SECONDS);
  const working = await snapshot(page);
  expect(at(working, spot.x, spot.y)).toMatchObject({ id: home.id, kind: from });
  expect(working.housing).toBe(before.housing);
  expectCoins(before, working, -price);
  await finishWork(page, spot.x, spot.y, to);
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
  await expect(page.locator('#stat-pop')).toHaveAttribute('aria-label', new RegExp(`beds for ${after.housing}$`));
  // The panel now shows the new kind.
  await expect(panel.locator('h2')).toHaveText(BUILDINGS[to].name);

  // Switching to a well must clear the home's needs from the map.
  await pickBuilding(page, 'well');
  await expect(panel).toBeHidden();

  // ---- Reload: still the bigger home ----
  await page.reload();
  await waitForGame(page);
  const restored = await snapshot(page);
  expect(at(restored, spot.x, spot.y)).toMatchObject({ id: home.id, kind: to });
  expect(ofKind(restored, from)).toHaveLength(0);
  expect(restored.housing).toBe(after.housing);
  expect(restored.stats.upgraded).toBe(after.stats.upgraded);
  await expect(page.locator('#stat-pop')).toHaveAttribute('aria-label', new RegExp(`beds for ${after.housing}$`));
});

test('stop the work on an improvement and get everything paid for it back', async ({ page }) => {
  const to = BUILDINGS.cottage.upgradeTo!;
  await openGame(page);
  await pickBuilding(page, 'cottage');
  const spot = await findSpot(page, BUILDINGS.cottage.w, BUILDINGS.cottage.h);
  await tapMap(page, spot.centres[0]!);
  await putToolAway(page);
  await becomeVillage(page);
  await setState(page, { level: BUILDINGS[to].level, xp: xpForLevel(BUILDINGS[to].level), coins: upgradePrice(emptyState(1), 'cottage')!, wood: BUILDINGS[to].improve!.wood });
  await tapMap(page, spot.centres[0]!);
  const panel = page.locator('#panel');
  const before = await snapshot(page);
  await panel.locator('[data-act="upgrade"]').tap();
  await expect(panel.locator('[data-dyn="improve-left"]')).toBeVisible();
  await panel.locator('[data-act="remove"]').tap();
  await sayYes(page);
  const after = await snapshot(page);
  expect(at(after, spot.x, spot.y)?.kind).toBe('cottage');
  expectCoins(before, after, 0);
  await page.evaluate((s) => (window as GameWindow).meadowmere!.advance(s), improveSeconds(to) + 1);
  expect(at(await snapshot(page), spot.x, spot.y)?.kind).toBe('cottage');
});

test('at the barn limit its Build card opens the existing barn and its next upgrade', async ({ page }) => {
  await openGame(page);
  await setState(page, { level: 5, xp: xpForLevel(5), coins: 2000, wood: BUILDINGS.barn.wood ?? 0 });
  const barn = await pickBuilding(page, 'barn');
  await expect(page.locator('#palette .note .quota')).toHaveText('0/1');
  const spot = await findSpot(page, BUILDINGS.barn.w, BUILDINGS.barn.h);
  await tapMap(page, spot.centres[0]!);
  await expect(barn).toHaveClass(/full/);
  await expect(barn.locator('.quota')).toBeVisible();
  await expect(barn.locator('.quota')).toHaveText('1/1');
  await barn.tap();
  await expect(page.locator('#palette')).toBeHidden();
  await expect(page.locator('#panel h2')).toHaveText('Barn');
  const next = page.locator('#panel [data-act="upgrade"]');
  await expect(next).toBeDisabled();
  await expect(next).toContainText('Big Barn');
  await expect(next).toHaveAttribute('aria-label', /Opens when you become a Village$/);
  await expect(next).toHaveAttribute('aria-label', new RegExp(`Room for ${BUILDINGS.barn_2.storage} more food and of each building material`));
  expect(ofKind(await snapshot(page), 'barn')).toHaveLength(1);
});

test('a tap on the town hall says what it is, and after the first goals what the next era needs, with no way to clear it', async ({ page }) => {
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

  await tapMap(page, centre);
  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  // In the first minutes it only says what it is.
  await expect(panel.locator('h2')).toHaveText('Town hall');
  await expect(panel.locator('.about')).toContainText('Your village grows around it');
  await page.evaluate((quest) => { (window as GameWindow).meadowmere!.state.quest = quest; }, QUESTS.findIndex((q) => q.id === 'market'));
  await expect(panel.locator('h2')).toHaveText(`${ERAS[1]!.name} 2/${ERAS.length}`);
  // No clearing it, and no raising it before its level; the next era's needs are listed (see eras.spec.ts).
  await expect(panel.locator('[data-act="remove"]')).toHaveCount(0);
  await expect(panel.locator('[data-act="upgrade"]')).toBeDisabled();
  await expect(panel.locator('[data-act="upgrade"]')).toHaveAttribute('aria-label', /Opens at level \d+$|not ready yet$/);
  await expect(panel.locator('.need.low')).not.toHaveCount(0);
  // Its strip leads to the wishes.
  await panel.locator('[data-act="orders"]').tap();
  await expect(page.locator('#panel[data-view="orders"]')).toBeVisible();
});

test('improve a chicken coop from its panel, which says what the hen house adds', async ({ page }) => {
  const from = 'coop';
  const to = BUILDINGS[from].upgradeTo!;
  expect(to, 'the coop has something to become').toBeTruthy();
  const price = upgradePrice(emptyState(1), from)!;

  await openGame(page);
  await setState(page, { level: BUILDINGS[from].level, xp: xpForLevel(BUILDINGS[from].level), coins: BUILDINGS[from].cost + 5 });
  await pickBuilding(page, from);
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
  const locked = panel.locator('[data-act="upgrade"]');
  await expect(locked).toBeDisabled();
  await expect(locked).toHaveAttribute('aria-label', new RegExp(`Opens at level ${BUILDINGS[to].level}$`));
  // It says what the coop gives, and what the improvement brings: more food.
  const [gain] = gainsOf(BUILDINGS[from], BUILDINGS[to], 0);
  expect(gain!.label).toMatch(/food a minute$/);
  expect(await locked.getAttribute('aria-label')).toContain(gain!.label);
  await expect(panel.locator('.facts').getByRole('img', { name: /food a minute/ })).toBeVisible();

  // Once the eggs are ready, Collect comes first and the improvement after it.
  // Long enough at the slowest the hens ever lay (rain, winter: see src/sim/seasons.ts).
  const batch = BUILDINGS[from].produce!.seconds / slowestProduceRate(BUILDINGS[from].produce!.boost) + 1;
  await page.evaluate((s) => (window as GameWindow).meadowmere!.advance(s), batch);
  await becomeVillage(page);
  await setState(page, { level: BUILDINGS[to].level, xp: xpForLevel(BUILDINGS[to].level), coins: price + 107, wood: BUILDINGS[to].improve!.wood });
  const acts = panel.locator('.acts button');
  await expect(acts.nth(0)).toHaveAttribute('data-act', 'collect');
  await expect(acts.nth(1)).toHaveAttribute('data-act', 'upgrade');
  const button = panel.locator('[data-act="upgrade"]');
  await expect(button).toBeEnabled();
  await expect(button).toContainText(BUILDINGS[to].name);
  await expect(button).toContainText(String(price));

  const before = await snapshot(page);
  const coop = at(before, spot.x, spot.y)!;
  await button.tap();
  await expect(panel.locator('[data-dyn="improve-left"]')).toBeVisible();
  await finishWork(page, spot.x, spot.y, to);
  const after = await snapshot(page);
  expect(at(after, spot.x, spot.y)!.id).toBe(coop.id);
  expectCoins(before, after, -price);
  await expect(panel.locator('h2')).toHaveText(BUILDINGS[to].name);
  // The level after it is offered next, and says what it waits for.
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute('aria-label', new RegExp(`^Upgrade to ${BUILDINGS[BUILDINGS[to].upgradeTo!].name} .*Opens at level \\d+$`));

  await page.reload();
  await waitForGame(page);
  expect(at(await snapshot(page), spot.x, spot.y)).toMatchObject({ id: coop.id, kind: to });
});
