// Settlement eras: the town hall lists what the next era needs, and raising it
// brings the new era with fireworks, a banner and a fanfare, through to a city.
//
// The village is set up as a save, written before the game first starts: a
// hamlet with every building the eras ask for already standing, so the test
// plays only the raising. Villagers, happiness, coins and stone are then set on
// the running game before each step (the situation, never the action).

import { expect, type Page } from '@playwright/test';
import { BUILDINGS, ERAS, MAX_LEVEL, type BuildingKind } from '../../src/sim/defs';
import { lookModel } from '../../src/sim/looks';
import { QUESTS } from '../../src/sim/quests';
import { serialize } from '../../src/sim/save';
import { recompute } from '../../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, hash2, insertBuilding, newGame, placementError, townHall, upgradePrice, xpForLevel, type GameState,
} from '../../src/sim/state';
import { SAVE_KEY, openGame, tapMap, test, thumbSrc, waitForGame, type GameWindow, revealCard } from './helpers';

type EraRenderer = {
  eraAnimating: boolean;
  eraProgress: number;
  currentEra: number;
  particles: { count: number };
  buildingModel(id: number): string | undefined;
  view: { x: number; z: number; span: number };
  applyView(): void;
};

/** Checks that every building with looks for the ages wears the one for `era`. */
async function expectAllModelsInEra(page: Page, era: number): Promise<void> {
  const { seed, buildings } = await page.evaluate(() => {
    const g = (window as GameWindow).meadowmere!;
    const r = g.renderer as unknown as EraRenderer;
    return { seed: g.state.seed, buildings: g.state.buildings.map(({ id, kind, x, y }) => ({ id, kind, x, y, got: r.buildingModel(id) })) };
  });
  const looks = buildings.map((b) => ({ ...b, look: lookModel(b.kind, era, hash2(b.x, b.y, seed + 461)) })).filter((b) => b.look);
  expect(looks.length).toBeGreaterThan(0);
  expect(looks.filter((b) => b.got !== b.look), `all buildings match era ${era}`).toEqual([]);
}

/** Finds a clear tap spot on the open map canvas (above the bottom panel). */
async function openMapPoint(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const stage = document.getElementById('stage')!;
    // Stay well clear of the goal button, including WebKit's touch target margin.
    const x = Math.round(stage.clientWidth * 0.72);
    const y = Math.round(stage.clientHeight * 0.35);
    return innerHeight > innerWidth ? { x: stage.clientHeight - y, y: x } : { x, y };
  });
}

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
  // Pieces of the street, which change with the hall alone.
  for (const kind of ['lamp', 'fence', 'bench', 'cart'] as BuildingKind[]) put(state, kind, TOWNHALL_X - 4, TOWNHALL_Y + 2);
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

test('one barn grows to the City Granary on the same plot and keeps its art and storage after reload', async ({ page }) => {
  const s = newGame(1234);
  townHall(s)!.kind = 'townhall_5';
  s.level = MAX_LEVEL;
  s.xp = xpForLevel(MAX_LEVEL);
  s.coins = 10000;
  s.goods.planks = 50;
  s.goods.stone = 100;
  const id = put(s, 'barn', TOWNHALL_X + 4, TOWNHALL_Y);
  await page.addInitScript(({ key, save }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(save));
  }, { key: SAVE_KEY, save: serialize(s, Date.now()) });
  await openGame(page);
  await page.locator('#toolbar [data-tool="build"]').tap();
  await page.locator('#tabs [data-group="farm"]').tap();
  const barn = page.locator('#cards [data-kind="barn"]');
  await revealCard(page, barn);
  await barn.tap();
  for (const tier of ['barn_2', 'barn_3', 'barn_4', 'barn_5']) {
    await page.locator(`#panel [data-to="${tier}"]`).tap();
  }
  await expect(page.locator('#panel h2')).toHaveText('City Granary');
  await page.evaluate(() => (window as GameWindow).meadowmere!.save());
  await page.reload();
  await waitForGame(page);
  const restored = await page.evaluate(id => {
    const g = (window as GameWindow).meadowmere!;
    return { kind: g.state.byId.get(id)?.kind, capacity: g.state.goodsCapacity,
      model: (g.renderer as unknown as EraRenderer).buildingModel(id) };
  }, id);
  expect(restored.kind).toBe('barn_5');
  expect(restored.capacity).toBe(940);
  expect(restored.model).toBe(lookModel('barn_5', 4));
});

test('only affordable upgrades appear and unmet town hall requirements stay visible', async ({ page }) => {
  const s = newGame(1234);
  townHall(s)!.kind = 'townhall_2';
  s.level = 5;
  s.xp = xpForLevel(5);
  s.coins = upgradePrice('barn')!;
  put(s, 'barn', TOWNHALL_X - 3, TOWNHALL_Y);
  const planks = BUILDINGS.barn_2.planks!;
  s.goods.planks = planks - 1;
  await page.addInitScript(({ key, save }) => localStorage.setItem(key, JSON.stringify(save)),
    { key: SAVE_KEY, save: serialize(s, Date.now()) });
  await openGame(page);
  // Nothing can be improved: Build has no sign of it, and the hall lists what the next era needs.
  await page.evaluate(() => {
    const game = (window as GameWindow).meadowmere! as unknown as { state: GameState; select(b: unknown): void };
    game.select(game.state.buildings.find((b) => b.kind === 'townhall_2'));
  });
  const needs = page.locator('#panel .era-needs');
  await expect(needs.getByRole('img', { name: 'Tavern' })).toHaveClass(/low/);
  await expect(needs.getByRole('img', { name: 'School' })).toHaveClass(/low/);
  await expect(needs).toContainText('0/55');
  await page.locator('#panel .close').tap();
  const badge = page.locator('#toolbar [data-tool="build"] .badge');
  await expect(badge).toBeHidden();
  await page.evaluate(n => { (window as GameWindow).meadowmere!.state.goods.planks = n; }, planks);
  await expect(badge).toHaveText('1');
  await page.locator('#toolbar [data-tool="build"]').tap();
  const button = page.locator('#btn-upgrades');
  await expect(button.locator('b')).toHaveText('1');
  await button.tap();
  const sheet = page.locator('#sheet');
  await expect(sheet.getByRole('button', { name: /Barn → Big Barn/ })).toBeVisible();
  await page.evaluate(() => { (window as GameWindow).meadowmere!.state.coins--; });
  await expect(sheet.locator('[data-act="view-upgrade"]')).toHaveCount(0);
  await page.evaluate(() => { (window as GameWindow).meadowmere!.state.coins++; });
  // The village can change the hall's requirements while a finger is on View.
  const view = sheet.locator('[data-act="view-upgrade"]');
  await expect(view.locator('img')).toHaveAttribute('src', thumbSrc('barn_a1'));
  await view.hover();
  await page.mouse.down();
  await page.evaluate(() => {
    const game = (window as GameWindow).meadowmere!;
    const { hud } = game as typeof game & { hud: { update(state: GameState): void } };
    game.state.population++;
    hud.update(game.state);
  });
  await page.mouse.up();
  await expect(page.locator('#panel [data-act="upgrade"]')).toBeEnabled();
  expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.goods.planks)).toBe(planks);
});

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
  await expect(page.locator('#quest')).toHaveAttribute('aria-label', /Become a Village/);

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
  await expect(panel.locator('h2')).toHaveText('Hamlet 1/5');
  expect(await panel.evaluate(el => (el as HTMLElement).offsetHeight)).toBeLessThanOrEqual(135);
  const needs = panel.locator('.era-needs .need.low');
  await expect(needs.first()).toContainText(`/${ERAS[1]!.needs.population}`);
  await expect(panel.locator('[data-act="upgrade"]', { hasText: 'Village' })).toBeDisabled();
  await expect(panel.locator('.facts').getByRole('img', { name: `Room for ${ERAS[0]!.population} villagers in this era` })).toBeVisible();
  if (landscape) await page.screenshot({ path: shot('hall-needs') });

  for (let era = 1; era < ERAS.length; era++) {
    const def = ERAS[era]!;
    await ready(page, era);
    const button = panel.locator('[data-act="upgrade"]');
    await expect(button).toBeEnabled();
    await expect(button).toContainText(def.name);
    await expect(button).toContainText(upgradePrice(ERAS[era - 1]!.hall)!.toLocaleString('en-US'));
    await expect(needs).toHaveCount(0);
    if (landscape && era === 1) await page.screenshot({ path: shot('hall-ready') });
    await button.tap();
    await expect.poll(async () => (await hall(page)).kind).toBe(def.hall);
    expect((await hall(page)).id).toBe(h.id);
    expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.era)).toBe(era);

    // ---- The transformation wave starts before the banner and toast ----
    const banner = page.locator('#era-banner');
    await expect(panel).toBeHidden();
    if (era === 1) {
      // Let the first wave play out naturally (beam, wave ring, staggered pops, then banner/toast/fireworks).
      await expect.poll(() => page.evaluate(() => ((window as GameWindow).meadowmere!.renderer as unknown as EraRenderer).eraAnimating)).toBe(true);
      await expect(banner).toBeHidden();
      // Verify the wave progresses steadily (software WebGL runs slowly, so allow generous wall time).
      const startedAt = await page.evaluate(() => ((window as GameWindow).meadowmere!.renderer as unknown as EraRenderer).eraProgress);
      await expect.poll(() => page.evaluate(() => {
        const r = (window as GameWindow).meadowmere!.renderer as unknown as EraRenderer;
        return r.eraAnimating ? r.eraProgress : 1;
      }), { timeout: 20_000 }).toBeGreaterThan(startedAt);
      await expect.poll(() => page.evaluate(() => ((window as GameWindow).meadowmere!.renderer as unknown as EraRenderer).eraAnimating), { timeout: 60_000 }).toBe(false);
    } else {
      // On subsequent eras, verify the wave is running, then one tap on the map skips straight to the end state.
      await expect.poll(() => page.evaluate(() => ((window as GameWindow).meadowmere!.renderer as unknown as EraRenderer).eraAnimating)).toBe(true);
      const skipPt = await openMapPoint(page);
      await tapMap(page, skipPt);
      await expect.poll(() => page.evaluate(() => ((window as GameWindow).meadowmere!.renderer as unknown as EraRenderer).eraAnimating)).toBe(false);
    }

    // ---- Every building ends in its new era look, with banner, toast and fireworks ----
    await expectAllModelsInEra(page, era);
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(def.name);
    await expect(page.locator('#toasts')).toContainText(`Your village is now a ${def.name}`);
    const sparks = await page.evaluate(() => {
      const r = (window as GameWindow).meadowmere!.renderer as unknown as { particles: { count: number } };
      return r.particles.count;
    });
    expect(sparks, 'confetti in the air').toBeGreaterThan(30);
    if (landscape && era === 1) {
      await page.screenshot({ path: shot('era-celebration') });
    }
    await expect(panel).toBeVisible();
    await expect(panel.locator('h2')).toHaveText(`${def.name} ${era + 1}/5`);
  }

  // ---- A city: the last era, with nothing above it ----
  await expect(panel.locator('h2')).toContainText('5/5');
  await expect(panel.locator('[data-act="upgrade"]')).toHaveCount(0);
  if (landscape) await page.screenshot({ path: shot('city-hall') });

  // ---- A reload keeps the city without replaying the animation ----
  await page.evaluate(() => window.clearInterval((window as GameWindow & { eraHold?: number }).eraHold));
  await page.reload();
  await waitForGame(page);
  expect((await hall(page)).kind).toBe(ERAS[ERAS.length - 1]!.hall);
  expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.era)).toBe(ERAS.length - 1);
  expect(await page.evaluate(() => ((window as GameWindow).meadowmere!.renderer as unknown as EraRenderer).eraAnimating)).toBe(false);
  await expect(page.locator('#era-banner')).toBeHidden();
  await expectAllModelsInEra(page, ERAS.length - 1);
});

test('loading an older save placed into a later era does not replay the wave animation', async ({ page }) => {
  // Build a hamlet save holding more residents than a Village allows: placeInEra raises it to Town on load.
  const older = hamlet();
  let left = ERAS[1]!.population + 1;
  for (const home of older.buildings) {
    if (!home.kind.startsWith('cottage')) continue;
    home.residents = Math.min(9, Math.max(0, left));
    left -= home.residents;
  }
  const save = serialize(older, Date.now());
  await page.addInitScript(({ key, data }) => {
    localStorage.setItem(key, JSON.stringify(data));
  }, { key: SAVE_KEY, data: save });
  await openGame(page);
  const era = await page.evaluate(() => (window as GameWindow).meadowmere!.state.era);
  expect(era).toBeGreaterThanOrEqual(2);
  expect(await page.evaluate(() => ((window as GameWindow).meadowmere!.renderer as unknown as EraRenderer).eraAnimating)).toBe(false);
  await expect(page.locator('#era-banner')).toBeHidden();
  await expectAllModelsInEra(page, era);
});
