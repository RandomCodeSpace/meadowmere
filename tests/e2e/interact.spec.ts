// World interactivity: tapping villagers, animals, trees on owned land, crops
// in progress, decor, paths, ponds and ducks triggers reactions and anchored
// speech bubbles positioned through src/ui/stage.ts.

import { expect, type Page } from '@playwright/test';
import { BUILDINGS, CROPS, MAP_H, MAP_W, PLOTS_X, RING } from '../../src/sim/defs';
import { xpForLevel } from '../../src/sim/state';
import {
  at, findSpot, openGame, pickBuilding, putToolAway, revealCard, setState, snapshot, tapMap, tapTool, test, type GameWindow, sayYes,
} from './helpers';

test.use({ serviceWorkers: 'block' });

interface ViewRenderer {
  view: { x: number; z: number; span: number };
  applyView(): void;
  animalScreen(penId: number, index: number, height: number, out: { x: number; y: number }): boolean;
  groundToScreen(x: number, y: number, height?: number): { x: number; y: number };
}

async function lookAt(page: Page, wx: number, wy: number, span = 12): Promise<{ x: number; y: number }> {
  return page.evaluate(({ wx, wy, span }) => {
    const game = (window as GameWindow).meadowmere!;
    const r = game.renderer as unknown as ViewRenderer;
    r.view.x = wx;
    r.view.z = wy;
    r.view.span = span;
    r.applyView();
    return game.pagePoint(wx, wy);
  }, { wx, wy, span });
}

test('tapping villagers, animals, trees, crops, decor and ponds opens anchored bubbles and acts', async ({ page }) => {
  await openGame(page);
  await setState(page, { level: 5, xp: xpForLevel(5), coins: 5000 });
  const bubble = page.locator('#bubble');
  const confirm = page.locator('#panel[data-view="confirm"] [data-act="yes"]');

  // ---- Place a tree on owned land and tap it -> bubble + confirmed Clear ----
  await pickBuilding(page, 'tree_oak');
  const treeSpot = await findSpot(page, 1, 1);
  await tapMap(page, treeSpot.centres[0]!);
  await expect.poll(async () => at(await snapshot(page), treeSpot.x, treeSpot.y)?.kind).toBe('tree_oak');
  await putToolAway(page);

  await tapMap(page, treeSpot.centres[0]!);
  await expect(bubble).toBeVisible();
  await expect(bubble).toHaveAttribute('data-kind', 'nature');
  await expect(bubble).toContainText(BUILDINGS.tree_oak.name);
  await expect(bubble).toContainText('Clear');
  await bubble.locator('[data-bubble="clear"]').tap();
  await sayYes(page);
  await expect(bubble).toBeHidden();
  await expect.poll(async () => at(await snapshot(page), treeSpot.x, treeSpot.y)).toBeUndefined();

  // ---- Plant a crop and tap while growing -> crop bubble (no #panel) ----
  await pickBuilding(page, 'field');
  const fieldSpot = await findSpot(page, BUILDINGS.field.w, BUILDINGS.field.h);
  await tapMap(page, fieldSpot.centres[0]!);
  await expect.poll(async () => at(await snapshot(page), fieldSpot.x, fieldSpot.y)?.kind).toBe('field');
  await tapTool(page, 'seed');
  await page.locator('#cards .card[data-crop="wheat"]').tap();
  await tapMap(page, fieldSpot.centres[0]!);
  await expect.poll(async () => at(await snapshot(page), fieldSpot.x, fieldSpot.y)?.crop).toBe('wheat');
  await putToolAway(page);

  await tapMap(page, fieldSpot.centres[0]!);
  await expect(bubble).toBeVisible();
  await expect(bubble).toHaveAttribute('data-kind', 'crop');
  await expect(bubble).toContainText(CROPS.wheat.name);
  await expect(bubble.getByRole('img', { name: 'Time left' })).toBeVisible();
  await expect(page.locator('#panel')).toBeHidden();
  await bubble.locator('[data-bubble="clear"]').tap();
  await expect(confirm).toBeVisible();
  expect(at(await snapshot(page), fieldSpot.x, fieldSpot.y)?.crop).toBe('wheat');
  await page.locator('#panel .close').tap();
  expect(at(await snapshot(page), fieldSpot.x, fieldSpot.y)?.crop).toBe('wheat');

  // ---- Place a bench (decor) and tap it -> what it does for homes ----
  await pickBuilding(page, 'bench');
  const benchSpot = await findSpot(page, 1, 1);
  await tapMap(page, benchSpot.centres[0]!);
  await expect.poll(async () => at(await snapshot(page), benchSpot.x, benchSpot.y)?.kind).toBe('bench');
  await putToolAway(page);

  await tapMap(page, benchSpot.centres[0]!);
  await expect(bubble).toBeVisible();
  await expect(bubble).toHaveAttribute('data-kind', 'decor');
  await expect(bubble.getByRole('img', { name: /^Comfort \+\d+ for homes within \d+ tiles$/ })).toBeVisible();
  await expect(bubble.getByRole('img', { name: '0 homes near it' })).toBeVisible();
  await bubble.locator('[data-bubble="clear"]').tap();
  await sayYes(page);
  await expect(bubble).toBeHidden();
  await expect.poll(async () => at(await snapshot(page), benchSpot.x, benchSpot.y)).toBeUndefined();

  await pickBuilding(page, 'road');
  await tapMap(page, benchSpot.centres[0]!);
  await putToolAway(page);
  await tapMap(page, benchSpot.centres[0]!);
  await expect(bubble).toContainText('Faster walks');
  await bubble.locator('[data-bubble="clear"]').tap();
  await sayYes(page);
  await expect.poll(async () => at(await snapshot(page), benchSpot.x, benchSpot.y)).toBeUndefined();

  // ---- Build a coop and tap an animal inside while not ready -> animal bubble ----
  await pickBuilding(page, 'coop');
  const coopSpot = await findSpot(page, BUILDINGS.coop.w, BUILDINGS.coop.h);
  await tapMap(page, coopSpot.centres[0]!);
  await expect.poll(async () => at(await snapshot(page), coopSpot.x, coopSpot.y)?.kind).toBe('coop');
  await putToolAway(page);

  // Let one frame draw the animals so the herd records their screen positions.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const henPt = await page.evaluate(({ x, y }) => {
    const game = (window as GameWindow).meadowmere!;
    const r = game.renderer as unknown as ViewRenderer;
    const pen = game.state.buildings.find((b) => b.x === x && b.y === y)!;
    const stagePt = { x: 0, y: 0 };
    if (!r.animalScreen(pen.id, 0, 0.12, stagePt)) return null;
    // Convert stage CSS px to page px using the same helper as ground points.
    const g = (r as unknown as { screenToGround(x: number, y: number): { x: number; y: number } }).screenToGround(stagePt.x, stagePt.y);
    return game.pagePoint(g.x, g.y);
  }, { x: coopSpot.x, y: coopSpot.y });
  expect(henPt, 'projected position of a hen in the coop').not.toBeNull();
  await tapMap(page, henPt!);
  await expect(bubble).toBeVisible();
  await expect(bubble).toHaveAttribute('data-kind', 'animal');
  // What the hens bring: food, and how much.
  await expect(bubble.getByRole('img', { name: `${BUILDINGS.coop.produce!.amount} food`, exact: true })).toBeVisible();
  await expect(bubble.getByRole('img', { name: 'Time left' })).toBeVisible();

  // ---- Make a cottage with a walking villager and tap the villager ----
  await pickBuilding(page, 'cottage');
  const homeSpot = await findSpot(page, BUILDINGS.cottage.w, BUILDINGS.cottage.h);
  await tapMap(page, homeSpot.centres[0]!);
  await expect.poll(async () => at(await snapshot(page), homeSpot.x, homeSpot.y)?.kind).toBe('cottage');
  await putToolAway(page);

  // Make the cottage welcoming so a villager moves in right away.
  const villagerPt = await page.evaluate(({ x, y }) => {
    const game = (window as GameWindow).meadowmere!;
    const home = game.state.buildings.find((b) => b.x === x && b.y === y)!;
    game.state.food = 200;
    home.happiness = 85;
    home.moveTimer = 14;
    game.advance(2);
    const c = game.state.citizens[0];
    if (!c) return null;
    // Ensure visible and clear of buildings for a deterministic tap.
    c.x = c.px = home.x + 1.0;
    c.y = c.py = home.y + 2.5;
    c.hidden = false;
    c.walking = true;
    c.state = 'visiting';
    c.timer = 10;
    return { id: c.id, pt: game.pagePoint(c.x, c.y, 0.45) };
  }, { x: homeSpot.x, y: homeSpot.y });
  expect(villagerPt, 'visible villager to tap').not.toBeNull();
  // The villager walks while the test talks to the page, and a slow machine can
  // let it get well past the point read a moment ago (even under the goal
  // banner); so put it back beside its home on each try, read where it is
  // now, tap there, and try again (a few times) if the finger came down behind it.
  await expect(async () => {
    await page.evaluate(({ id, x, y }) => {
      const c = (window as GameWindow).meadowmere!.state.citizens.find((v) => v.id === id)!;
      c.x = c.px = x + 1.0;
      c.y = c.py = y + 2.5;
    }, { id: villagerPt!.id, x: homeSpot.x, y: homeSpot.y });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const now = await page.evaluate((id) => {
      const game = (window as GameWindow).meadowmere!;
      const c = game.state.citizens.find((x) => x.id === id)!;
      // Bring the villager to the middle of the screen, clear of the top bar,
      // goal banner and buttons, before reading where to tap.
      const r = game.renderer as unknown as { view: { x: number; z: number }; applyView(): void };
      r.view.x = c.x;
      r.view.z = c.y;
      r.applyView();
      return game.pagePoint(c.x, c.y, 0.45);
    }, villagerPt!.id);
    await tapMap(page, now);
    await expect(bubble).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20000 });
  await expect(bubble).toHaveAttribute('data-kind', 'villager');
  await expect(bubble.getByRole('img', { name: /^Happiness \d+%$/ })).toBeVisible();
  await expect(bubble).toContainText(BUILDINGS.cottage.name);
  const paused = await page.evaluate((id) => {
    const c = (window as GameWindow).meadowmere!.state.citizens.find((x) => x.id === id)!;
    return { walking: c.walking, greetTimer: c.greetTimer ?? 0 };
  }, villagerPt!.id);
  expect(paused.walking).toBe(false);
  expect(paused.greetTimer).toBeGreaterThan(0);

  // ---- Tap a shore pond tile (away from ducks) on owned land -> pond bubble ----
  const waterTile = await page.evaluate(({ mapW, mapH, plotsX, ring }) => {
    const s = (window as GameWindow).meadowmere!.state;
    const isShoreWater = (x: number, y: number): boolean => {
      // A pond in the valley, not the river of the outer ring.
      if (x < ring || y < ring || x >= mapW - ring || y >= mapH - ring) return false;
      const i = y * mapW + x;
      if (s.water[i] !== 1 || s.grid[i] !== 0) return false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= mapW || ny >= mapH || s.water[ny * mapW + nx] !== 1) return true;
      }
      return false;
    };
    for (let y = 0; y < mapH; y++) {
      for (let x = 0; x < mapW; x++) {
        if (isShoreWater(x, y) && s.owned[Math.floor(y / 12) * plotsX + Math.floor(x / 12)] === 1) {
          return { x, y };
        }
      }
    }
    for (let y = 0; y < mapH; y++) {
      for (let x = 0; x < mapW; x++) {
        if (isShoreWater(x, y)) {
          s.owned[Math.floor(y / 12) * plotsX + Math.floor(x / 12)] = 1;
          return { x, y };
        }
      }
    }
    return null;
  }, { mapW: MAP_W, mapH: MAP_H, plotsX: PLOTS_X, ring: RING });
  expect(waterTile, 'a water tile to tap').not.toBeNull();
  const pondPt = await lookAt(page, waterTile!.x + 0.5, waterTile!.y + 0.5, 12);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await tapMap(page, pondPt);
  await expect(bubble).toBeVisible();
  await expect(bubble).toHaveAttribute('data-kind', 'pond');
  await expect(bubble).toContainText('Pond');
});

test('planting from the field opens the matching seed row in place of the panel, until the last empty field is sown', async ({ page }) => {
  await openGame(page);
  await setState(page, { level: 5, xp: xpForLevel(5), coins: 5000 });
  await pickBuilding(page, 'field');
  const fields = await findSpot(page, BUILDINGS.field.w, BUILDINGS.field.h, 2);
  for (const centre of fields.centres) await tapMap(page, centre);
  const sown = (): Promise<number> => page.evaluate(() => (window as GameWindow).meadowmere!.state.buildings.filter((b) => b.crop?.kind === 'corn').length);
  await putToolAway(page);
  await tapMap(page, fields.centres[0]!);
  const seed = page.locator('#panel [data-act="plant"][data-crop="corn"]');
  await expect(seed.locator(':scope > .art')).toBeVisible();
  await revealCard(page, seed);
  await seed.tap();
  await expect(page.locator('#panel')).toBeHidden();
  await expect(page.locator('#cards .active[data-crop="corn"]')).toBeVisible();
  expect(await sown()).toBe(1);
  // The other field is the last one that is empty: the seed goes back into the bag.
  await tapMap(page, fields.centres[1]!);
  await expect.poll(sown).toBe(2);
  await expect(page.locator('#palette')).toBeHidden();
});
