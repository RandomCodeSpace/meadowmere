// Settlement eras: the town hall lists what the next era needs, and raising it
// brings the new era with fireworks, a banner and a fanfare, through to a city.
//
// The village is set up as a save, written before the game first starts: a
// hamlet with every building the eras ask for already standing, so the test
// plays only the raising. Villagers, happiness, coins and stone are then set on
// the running game before each step (the situation, never the action).

import { expect, type Page } from '@playwright/test';
import { BUILDINGS, ERAS, MAX_LEVEL, type BuildingKind } from '../../src/sim/defs';
import { QUESTS } from '../../src/sim/quests';
import { serialize } from '../../src/sim/save';
import { recompute } from '../../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, insertBuilding, newGame, placementError, upgradePrice, xpForLevel, type GameState,
} from '../../src/sim/state';
import { SAVE_KEY, openGame, tapMap, test, waitForGame, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

/** Where the screenshots for the pull request go (landscape only), under the run's own output folder. */
const shot = (name: string): string => `test-results/eras/${name}.png`;

/** Puts `kind` on the nearest free ground to (x, y), ignoring land, level and era: a save can hold anything. */
function put(state: GameState, kind: BuildingKind, x: number, y: number): number {
  const def = BUILDINGS[kind];
  for (let r = 0; r < 30; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const px = x + dx;
        const py = y + dy;
        const err = placementError(state, kind, px, py, true);
        if (err === null || err === 'wild' || err === 'region' || err === 'beside') {
          let free = true;
          for (let ty = 0; ty < def.h && free; ty++) {
            for (let tx = 0; tx < def.w && free; tx++) {
              const i = (py + ty) * 96 + px + tx;
              if (px + tx < 0 || py + ty < 0 || px + tx >= 96 || py + ty >= 96 || state.grid[i] || state.water[i]) free = false;
            }
          }
          if (free) return insertBuilding(state, kind, px, py).id;
        }
      }
    }
  }
  throw new Error(`no room for ${kind}`);
}

/** A hamlet with homes, services and every building the eras ask for, at the top level, on the Village goal. */
function hamlet(): GameState {
  const state = newGame(20261221);
  state.level = MAX_LEVEL;
  state.xp = xpForLevel(MAX_LEVEL);
  // Homes enough for a city's head count, empty for now (a save with villagers in them would be placed in a later era).
  for (let i = 0; i < 17; i++) put(state, 'cottage_3', TOWNHALL_X - 12 + (i % 6) * 3, TOWNHALL_Y + 5 + Math.floor(i / 6) * 3);
  for (const kind of ['well_2', 'market_2', 'tavern', 'school', 'clock_tower', 'garden', 'bakery_2', 'workshop_2'] as BuildingKind[]) {
    put(state, kind, TOWNHALL_X + 6, TOWNHALL_Y + 4);
  }
  put(state, 'quarry', TOWNHALL_X, 2);
  put(state, 'caravan_stop', 2, TOWNHALL_Y + 4);
  state.quest = QUESTS.findIndex((q) => q.id === 'village');
  recompute(state);
  return state;
}

/** The running game's town hall: where it is and what it is now. */
function hall(page: Page): Promise<{ id: number; kind: BuildingKind; x: number; y: number }> {
  return page.evaluate(() => {
    const b = (window as GameWindow).meadowmere!.state.buildings.find((x) => x.kind.startsWith('townhall'))!;
    return { id: b.id, kind: b.kind, x: b.x, y: b.y };
  });
}

/**
 * Gives the village what raising its hall to `era` asks for: villagers in its
 * homes, the coins and the stone, and keeps it fed and happy while the test
 * runs (the hour and the weather would otherwise move happiness about).
 */
async function ready(page: Page, era: number): Promise<void> {
  const def = ERAS[era]!;
  const before = BUILDINGS[ERAS[era - 1]!.hall];
  await page.evaluate(({ people, coins, stone }) => {
    const w = window as GameWindow & { eraHold?: number };
    const s = w.meadowmere!.state;
    let left = people;
    for (const home of s.buildings) {
      if (!home.kind.startsWith('cottage')) continue;
      home.residents = Math.min(9, Math.max(0, left));
      left -= home.residents;
    }
    s.rev++;
    s.coins = coins;
    s.goods.stone = stone;
    if (w.eraHold === undefined) {
      w.eraHold = window.setInterval(() => {
        const g = w.meadowmere!.state;
        g.food = 100_000;
        for (const b of g.buildings) b.happiness = 100;
        g.happiness = 100;
      }, 50);
    }
  }, { people: def.needs.population, coins: BUILDINGS[def.hall].cost - before.cost + 50, stone: BUILDINGS[def.hall].stone ?? 0 });
  await expect.poll(() => page.evaluate(() => (window as GameWindow).meadowmere!.state.population)).toBeGreaterThanOrEqual(def.needs.population);
}

test('raise the town hall era by era, from the list of what each needs to a city, with a celebration each time', async ({ page }, info) => {
  const landscape = info.project.name.includes('landscape');
  const village = serialize(hamlet(), Date.now());
  await page.addInitScript(({ key, save }) => {
    if (sessionStorage.getItem('e2e.seeded')) return;
    sessionStorage.setItem('e2e.seeded', '1');
    localStorage.setItem(key, JSON.stringify(save));
  }, { key: SAVE_KEY, save: village });
  await openGame(page);
  expect((await hall(page)).kind).toBe('townhall');
  await expect(page.locator('#quest')).toContainText('Become a Village');

  // ---- On the era goal, a tap on the hall opens its panel with the next era's needs ----
  const h = await hall(page);
  const centre = await page.evaluate(({ x, y }) => (window as GameWindow).meadowmere!.pagePoint(x, y), { x: h.x + 1.5, y: h.y + 1.5 });
  // Nobody lives here yet: the Village waits on its villagers.
  await page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    for (const b of s.buildings) b.residents = 0;
    s.rev++;
  });
  await tapMap(page, centre);
  const panel = page.locator('#panel');
  await expect(panel.locator('h2')).toHaveText(BUILDINGS.townhall.name);
  await expect(panel).toContainText('Hamlet');
  await expect(panel).toContainText(`Next: ${ERAS[1]!.emoji} Village`);
  const needs = panel.locator('.era-needs li');
  await expect(needs.first()).toContainText(`${ERAS[1]!.needs.population} villagers`);
  await expect(needs.first()).toHaveClass(/todo/);
  await expect(panel.locator('button[disabled]', { hasText: 'not ready yet' })).toBeVisible();
  if (landscape) {
    await needs.last().scrollIntoViewIfNeeded();
    await page.screenshot({ path: shot('hall-needs') });
  }

  for (let era = 1; era < ERAS.length; era++) {
    const def = ERAS[era]!;
    await ready(page, era);
    const button = panel.locator('[data-act="upgrade"]');
    await expect(button).toBeEnabled();
    await expect(button).toContainText(`Become a ${def.name}`);
    await expect(button).toContainText(String(upgradePrice(ERAS[era - 1]!.hall)));
    await expect(needs.filter({ hasNot: page.locator('i', { hasText: '✅' }) })).toHaveCount(0);
    if (landscape && era === 1) {
      await button.scrollIntoViewIfNeeded();
      await page.screenshot({ path: shot('hall-ready') });
    }
    await button.tap();
    await expect.poll(async () => (await hall(page)).kind).toBe(def.hall);
    expect((await hall(page)).id).toBe(h.id);
    expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.era)).toBe(era);

    // ---- The celebration: a banner, a toast, and fireworks over the hall ----
    const banner = page.locator('#era-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(def.name);
    await expect(page.locator('#toasts')).toContainText(`You are a ${def.name}`);
    const sparks = await page.evaluate(() => {
      const r = (window as GameWindow).meadowmere!.renderer as unknown as { particles: { count: number } };
      return r.particles.count;
    });
    expect(sparks, 'confetti in the air').toBeGreaterThan(50);
    if (landscape && era === 1) {
      // A moment later the first shells have burst.
      await page.waitForTimeout(700);
      await page.screenshot({ path: shot('era-celebration') });
    }
    await expect(panel.locator('h2')).toHaveText(BUILDINGS[def.hall].name);
    await expect(panel).toContainText(def.name);
  }

  // ---- A city: the last era, with nothing above it ----
  await expect(panel).toContainText('the last era');
  await expect(panel.locator('[data-act="upgrade"]')).toHaveCount(0);
  if (landscape) await page.screenshot({ path: shot('city-hall') });

  // ---- A reload keeps the city ----
  await page.evaluate(() => window.clearInterval((window as GameWindow & { eraHold?: number }).eraHold));
  await page.reload();
  await waitForGame(page);
  expect((await hall(page)).kind).toBe(ERAS[ERAS.length - 1]!.hall);
  expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.era)).toBe(ERAS.length - 1);
});
