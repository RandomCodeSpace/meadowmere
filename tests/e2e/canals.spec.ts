// Canals: mark a route from a pond toward a field, refuse disconnected tiles,
// watch villagers dig and fill the canal, see the field become irrigated and
// grow faster, fill a canal tile back in, and survive a reload.

import { expect } from '@playwright/test';
import { BUILDINGS, CANAL_DIG_SECONDS, CROPS, MAP_H, MAP_W, REFUND, WATER_VERSION } from '../../src/sim/defs';
import { spawnCitizen } from '../../src/sim/citizens';
import { checkQuests } from '../../src/sim/quests';
import { serialize } from '../../src/sim/save';
import {
  TOWNHALL_X, TOWNHALL_Y, buildingAt, emptyState, insertBuilding, plantCrop, refreshCapacity, removeBuilding,
  tileIndex, type GameState,
} from '../../src/sim/state';
import { spellWeather } from '../../src/sim/weather';
import { SAVE_KEY, openGame, pickBuilding, showAt, tapMap, test, waitForGame, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

interface CanalPlan {
  state: GameState;
  c1: { x: number; y: number };
  c2: { x: number; y: number };
  disconnected: { x: number; y: number };
  field: { x: number; y: number };
}

function clearAt(state: GameState, x: number, y: number): void {
  const b = buildingAt(state, x, y);
  if (b) removeBuilding(state, b.id);
}

function buildPlan(): CanalPlan {
  for (let seed = 20261221; seed < 20261260; seed++) {
    const state = emptyState(seed, WATER_VERSION);
    state.owned.fill(1);
    state.level = 6;
    state.coins = 5000;
    state.food = 500;
    // Pick a clear daytime spell so rain does not confound growth-rate assertion.
    for (let k = 0; k < 400; k++) {
      if (spellWeather(seed, k) === 'clear') {
        state.time = k * 270 + 10;
        break;
      }
    }
    insertBuilding(state, 'townhall_2', TOWNHALL_X, TOWNHALL_Y);
    // Find a real water tile in the starting 2x2 plots with 4 dry tiles going east.
    for (let y = 38; y < 58; y++) {
      for (let x = 38; x < 56; x++) {
        if (state.water[tileIndex(x, y)] !== 1) continue;
        // c1 (x+1), c2 (x+2), gap (x+3), field (x+4): none water, none occupied by hall.
        let ok = true;
        for (let dx = 1; dx <= 4 && ok; dx++) {
          if (state.water[tileIndex(x + dx, y)] || state.grid[tileIndex(x + dx, y)]) ok = false;
        }
        if (!ok) continue;
        // Field must NOT be irrigated before digging (no water within Chebyshev 2 of x+4, y).
        let fieldDry = true;
        for (let dy = -2; dy <= 2 && fieldDry; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (state.water[tileIndex(x + 4 + dx, y + dy)]) {
              fieldDry = false;
              break;
            }
          }
        }
        if (!fieldDry) continue;
        const c1 = { x: x + 1, y };
        const c2 = { x: x + 2, y };
        const field = { x: x + 4, y };
        const disconnected = { x: TOWNHALL_X - 5, y: TOWNHALL_Y + 1 };
        // Ensure disconnected tile is not touching water.
        let discOk = !state.water[tileIndex(disconnected.x, disconnected.y)] && !state.grid[tileIndex(disconnected.x, disconnected.y)];
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
          if (state.water[tileIndex(disconnected.x + dx, disconnected.y + dy)]) discOk = false;
        }
        if (!discOk) continue;
        // Place a cottage with 2 adult residents nearby (clear of the canal route and field).
        const hx = c1.x - 1;
        const hy = c1.y + 3;
        if (hy + 1 >= MAP_H || state.water[tileIndex(hx, hy)] || state.water[tileIndex(hx + 1, hy)]
          || state.water[tileIndex(hx, hy + 1)] || state.water[tileIndex(hx + 1, hy + 1)]
          || state.grid[tileIndex(hx, hy)] || state.grid[tileIndex(hx + 1, hy)]
          || state.grid[tileIndex(hx, hy + 1)] || state.grid[tileIndex(hx + 1, hy + 1)]) continue;
        const home = insertBuilding(state, 'cottage', hx, hy);
        home.residents = 2;
        const a = spawnCitizen(state, home);
        const b = spawnCitizen(state, home);
        a.id = 9001;
        b.id = 9002;
        state.citizens = [a, b];
        state.population = 2;
        clearAt(state, c1.x, c1.y);
        clearAt(state, c2.x, c2.y);
        clearAt(state, field.x, field.y);
        insertBuilding(state, 'field', field.x, field.y);
        refreshCapacity(state);
        // Pay the existing cottage goal before measuring the cost of the canal.
        checkQuests(state);
        return { state, c1, c2, disconnected, field };
      }
    }
  }
  throw new Error('no suitable real pond shore found');
}

test('mark a canal from a pond to a field, villagers dig and fill it, field irrigates and grows faster, fill back', async ({ page }) => {
  const { state, c1, c2, disconnected, field } = buildPlan();
  const save = serialize(state, Date.now());
  await page.addInitScript(({ key, baseSave }) => {
    if (sessionStorage.getItem('e2e.canals')) return;
    sessionStorage.setItem('e2e.canals', '1');
    localStorage.setItem(key, JSON.stringify(baseSave));
  }, { key: SAVE_KEY, baseSave: save });

  await openGame(page);
  await pickBuilding(page, 'canal');

  // Disconnected tile is refused with a clear message.
  const discPt = await showAt(page, { x: disconnected.x + 0.5, y: disconnected.y + 0.5 }, 14);
  await tapMap(page, discPt);
  await expect(page.locator('#toasts')).toContainText(/connect to water/i);

  // Mark c1 and c2 from the pond toward the field.
  const coinsStart = await page.evaluate(() => (window as GameWindow).meadowmere!.state.coins);
  const c1Pt = await showAt(page, { x: c1.x + 0.5, y: c1.y + 0.5 }, 14);
  await tapMap(page, c1Pt);
  await expect.poll(async () => page.evaluate(({ x, y, w }) =>
    (window as GameWindow).meadowmere!.state.canals.get(y * w + x)?.phase ?? null,
    { x: c1.x, y: c1.y, w: MAP_W },
  )).toBe('planned');

  const c2Pt = await showAt(page, { x: c2.x + 0.5, y: c2.y + 0.5 }, 14);
  await tapMap(page, c2Pt);
  await expect.poll(async () => page.evaluate(({ x, y, w }) =>
    (window as GameWindow).meadowmere!.state.canals.get(y * w + x)?.phase ?? null,
    { x: c2.x, y: c2.y, w: MAP_W },
  )).toBe('planned');

  const coinsAfterMark = await page.evaluate(() => (window as GameWindow).meadowmere!.state.coins);
  expect(coinsAfterMark).toBeLessThanOrEqual(coinsStart - BUILDINGS.canal.cost * 2 + 5);

  // Advance simulation so villagers walk out, dig both tiles, and water fills in.
  await page.evaluate((secs) => {
    const g = (window as GameWindow).meadowmere!;
    g.advance(secs);
  }, CANAL_DIG_SECONDS * 6);

  const phases = await page.evaluate(({ c1, c2, w }) => {
    const s = (window as GameWindow).meadowmere!.state;
    return {
      p1: s.canals.get(c1.y * w + c1.x)?.phase ?? null,
      p2: s.canals.get(c2.y * w + c2.x)?.phase ?? null,
      w1: s.water[c1.y * w + c1.x],
      w2: s.water[c2.y * w + c2.x],
    };
  }, { c1, c2, w: MAP_W });
  expect(phases).toEqual({ p1: 'filled', p2: 'filled', w1: 1, w2: 1 });

  // Close build tool, tap the field, and verify it shows Irrigated.
  await page.locator('#palette .close').click();
  const fieldPt = await showAt(page, { x: field.x + 0.5, y: field.y + 0.5 }, 14);
  await tapMap(page, fieldPt);
  await expect(page.locator('#panel [aria-label^="Watered: grows"]')).toBeVisible();

  // Plant wheat on the irrigated field and advance 10 s: progresses faster than base 10/30.
  const prog = await page.evaluate(({ field, growTime }) => {
    const g = (window as GameWindow).meadowmere!;
    const f = g.state.buildings.find((b) => b.kind === 'field' && b.x === field.x && b.y === field.y)!;
    f.crop = { kind: 'wheat', plantedAt: g.state.time };
    g.advance(10);
    return (g.state.time - f.crop.plantedAt) / growTime;
  }, { field, growTime: CROPS.wheat.growTime });
  expect(prog).toBeGreaterThan(10 / CROPS.wheat.growTime + 0.08);

  // Close panel, tap filled canal c2, and fill it back in via the bubble button.
  await page.locator('#panel [data-act="close"]').click();
  const coinsBeforeFill = await page.evaluate(() => (window as GameWindow).meadowmere!.state.coins);
  const c2Tap = await showAt(page, { x: c2.x + 0.5, y: c2.y + 0.5 }, 14);
  await tapMap(page, c2Tap);
  await expect(page.locator('#bubble')).toBeVisible();
  await page.locator('#bubble [data-bubble="fill-canal"]').click();

  await expect.poll(async () => page.evaluate(({ c2, w }) => {
    const s = (window as GameWindow).meadowmere!.state;
    return { has: s.canals.has(c2.y * w + c2.x), water: s.water[c2.y * w + c2.x] };
  }, { c2, w: MAP_W })).toEqual({ has: false, water: 0 });
  const coinsAfterFill = await page.evaluate(() => (window as GameWindow).meadowmere!.state.coins);
  expect(coinsAfterFill).toBeGreaterThanOrEqual(coinsBeforeFill + Math.floor(BUILDINGS.canal.cost * REFUND));

  // Reload: c1 stays filled, c2 stays dry.
  await page.evaluate(() => (window as GameWindow).meadowmere!.save());
  await page.reload();
  await waitForGame(page);
  const reloaded = await page.evaluate(({ c1, c2, w }) => {
    const s = (window as GameWindow).meadowmere!.state;
    return {
      p1: s.canals.get(c1.y * w + c1.x)?.phase ?? null,
      w1: s.water[c1.y * w + c1.x],
      has2: s.canals.has(c2.y * w + c2.x),
      w2: s.water[c2.y * w + c2.x],
    };
  }, { c1, c2, w: MAP_W });
  expect(reloaded).toEqual({ p1: 'filled', w1: 1, has2: false, w2: 0 });
});

void MAP_H;
void plantCrop;
