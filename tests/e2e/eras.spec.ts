// Settlement eras: the town hall lists what the next era needs, and raising it
// brings the new era with fireworks, a banner and a fanfare, through to a city.
//
// The village is set up as a save, written before the game first starts: a
// hamlet with every building the eras ask for already standing and improved to
// its last level, so the test plays only the raising. Villagers, happiness, coins and stone are then set on
// the running game before each step (the situation, never the action).

import { expect, type Page } from '@playwright/test';
import { BASE_STORAGE, BUILDINGS, ERAS, MAX_LEVEL, builtAs, improveSeconds, type BuildingKind } from '../../src/sim/defs';
import { LAST_ERA, essentials, leftBehind } from '../../src/sim/eras';
import { lookModel } from '../../src/sim/looks';
import { QUESTS } from '../../src/sim/quests';
import { keyTechs } from '../../src/sim/research';
import { serialize } from '../../src/sim/save';
import { recompute } from '../../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, emptyState, hash2, insertBuilding, newGame, placementError, townHall, upgradePrice, xpForLevel, type GameState,
} from '../../src/sim/state';
import { withA } from '../../src/sim/words';
import { agesPaid } from '../helpers';
import { SAVE_KEY, openGame, tapMap, test, thumbSrc, waitForGame, type GameWindow, revealCard } from './helpers';

type EraRenderer = {
  eraAnimating: boolean;
  eraProgress: number;
  currentEra: number;
  particles: { count: number };
  eraBurst(x: number, y: number): void;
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
  const { homes, fields } = ERAS[LAST_ERA]!.needs;
  const best = (kind: BuildingKind): BuildingKind => {
    const next = BUILDINGS[kind].upgradeTo;
    return next ? best(next) : kind;
  };
  // Homes enough for a city's head count, empty for now (a save with villagers in them would be placed in a later era).
  for (let i = 0; i < homes; i++) put(state, best('cottage'), TOWNHALL_X - 12 + (i % 6) * 3, TOWNHALL_Y + 5 + Math.floor(i / 6) * 3);
  for (let i = 0; i < fields; i++) put(state, best('field'), TOWNHALL_X - 16, TOWNHALL_Y - 6);
  put(state, 'garden', TOWNHALL_X + 6, TOWNHALL_Y + 4);
  for (const kind of essentials(LAST_ERA)) {
    const { region } = BUILDINGS[kind];
    if (region === 'hills') put(state, best(kind), TOWNHALL_X, 2);
    else if (region === 'road') put(state, best(kind), 2, TOWNHALL_Y + 4);
    // Behind the hall, so that nothing tall stands between it and a finger.
    else put(state, best(kind), TOWNHALL_X - 2, TOWNHALL_Y - 12);
  }
  // Pieces of the street, which change with the hall alone.
  for (const kind of ['lamp', 'fence', 'bench', 'cart'] as BuildingKind[]) put(state, kind, TOWNHALL_X - 4, TOWNHALL_Y + 2);
  state.quest = QUESTS.findIndex((q) => q.id === 'village');
  recompute(state);
  return state;
}

/** Runs the village forward. */
const advance = (page: Page, seconds: number): Promise<void> =>
  page.evaluate((s) => (window as GameWindow).meadowmere!.advance(s), seconds);

/** The running game's town hall: where it is and what it is now. */
function hall(page: Page): Promise<{ id: number; kind: BuildingKind; x: number; y: number }> {
  return page.evaluate(() => {
    const b = (window as GameWindow).meadowmere!.state.buildings.find((x) => x.kind.startsWith('townhall'))!;
    return { id: b.id, kind: b.kind, x: b.x, y: b.y };
  });
}

/**
 * Gives the village what raising its hall to `era` asks for: villagers in its
 * homes, the key technologies, the coins and the stone, and keeps it fed and happy while the test
 * runs (the hour and the weather would otherwise move happiness about).
 */
async function ready(page: Page, era: number): Promise<void> {
  const def = ERAS[era]!;
  const step = BUILDINGS[def.hall].improve!;
  await page.evaluate(({ people, beds, techs, coins, wood, stone }) => {
    const w = window as GameWindow & { eraHold?: number };
    const s = w.meadowmere!.state;
    let left = people;
    for (const home of s.buildings) {
      if (!home.kind.startsWith('cottage')) continue;
      home.residents = Math.min(beds, Math.max(0, left));
      left -= home.residents;
    }
    for (const tech of techs) s.known.add(tech);
    s.techRev++;
    s.rev++;
    s.coins = coins;
    s.wood = wood;
    s.stone = stone;
    if (w.eraHold === undefined) {
      w.eraHold = window.setInterval(() => {
        const g = w.meadowmere!.state;
        g.food = 100_000;
        for (const b of g.buildings) b.happiness = 100;
        g.happiness = 100;
      }, 50);
    }
  }, { people: def.needs.population, beds: BUILDINGS.cottage_7.housing!, techs: keyTechs(era - 1), coins: step.coins + 50, wood: step.wood, stone: step.stone });
  await expect.poll(() => page.evaluate(() => (window as GameWindow).meadowmere!.state.population)).toBeGreaterThanOrEqual(def.needs.population);
}

test('one barn grows to the store of the last age on the same plot and keeps its art and storage after reload', async ({ page }) => {
  const s = newGame(1234);
  townHall(s)!.kind = 'townhall_7';
  s.level = MAX_LEVEL;
  s.xp = xpForLevel(MAX_LEVEL);
  s.coins = 200_000;
  s.wood = 4000;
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
  for (const tier of ['barn_2', 'barn_3', 'barn_4', 'barn_5', 'barn_6', 'barn_7'] as const) {
    await page.locator(`#panel [data-to="${tier}"]`).tap();
    await expect(page.locator('#panel [data-dyn="improve-left"]')).toBeVisible();
    await advance(page, improveSeconds(tier) + 1);
  }
  await expect(page.locator('#panel h2')).toHaveText(BUILDINGS.barn_7.name);
  await page.evaluate(() => (window as GameWindow).meadowmere!.save());
  await page.reload();
  await waitForGame(page);
  const restored = await page.evaluate(id => {
    const g = (window as GameWindow).meadowmere!;
    return { kind: g.state.byId.get(id)?.kind, capacity: g.state.storage,
      model: (g.renderer as unknown as EraRenderer).buildingModel(id) };
  }, id);
  expect(restored.kind).toBe('barn_7');
  expect(restored.capacity).toBe(BASE_STORAGE + BUILDINGS.townhall_7.storage! + BUILDINGS.barn_7.storage!);
  expect(restored.model).toBe(lookModel('barn_7', LAST_ERA));
});

test('the hall says what the next age needs, and leads to a building that is behind', async ({ page }) => {
  const s = newGame(1234);
  townHall(s)!.kind = 'townhall_2';
  agesPaid(s, 1);
  s.level = 5;
  s.xp = xpForLevel(5);
  s.coins = upgradePrice(emptyState(1), 'barn')!;
  put(s, 'barn', TOWNHALL_X - 3, TOWNHALL_Y);
  const wood = BUILDINGS.barn_2.improve!.wood;
  s.wood = wood - 1;
  await page.addInitScript(({ key, save }) => localStorage.setItem(key, JSON.stringify(save)),
    { key: SAVE_KEY, save: serialize(s, Date.now()) });
  await openGame(page);
  // Nothing can be improved: Build has no sign of it, and the hall lists what the next era needs.
  await page.evaluate(() => {
    const game = (window as GameWindow).meadowmere! as unknown as { state: GameState; select(b: unknown): void };
    game.select(game.state.buildings.find((b) => b.kind === 'townhall_2'));
  });
  const needs = page.locator('#panel .needs');
  await expect(needs.locator('[data-need="population"]')).toHaveText(`0/${ERAS[2]!.needs.population}`);
  // Each group of buildings with its count, and in words what is still to be built.
  const groups = leftBehind(s, 1);
  for (const g of groups) {
    const tile = needs.locator(`[data-group="${g.group}"]`);
    await expect(tile).toHaveClass(/low/);
    await expect(tile).toHaveText(`${g.ready}/${g.total}`);
    for (const { kind } of g.missing) await expect(tile).toHaveAttribute('aria-label', new RegExp(`Still to build: .*${BUILDINGS[builtAs(kind, 1)].name}`));
  }
  // With nothing behind in it, a group leads to Build, at what is missing.
  const services = needs.locator('[data-group="services"]');
  await revealCard(page, services);
  await services.tap();
  await expect(page.locator('#cards .card.active')).toHaveAttribute('data-kind', groups.find((g) => g.group === 'services')!.missing[0]!.kind);
  await page.locator('#palette .close').tap();
  const badge = page.locator('#toolbar [data-tool="build"] .badge');
  await expect(badge).toBeHidden();
  await page.evaluate(n => { (window as GameWindow).meadowmere!.state.wood = n; }, wood);
  await expect(badge).toHaveText('1');
  await page.locator('#toolbar [data-tool="build"]').tap();
  const button = page.locator('#btn-upgrades');
  await expect(button.locator('b')).toHaveText('1');
  await button.tap();
  // It leads to the hall, whose strip has a tile for each group: Storage is behind.
  const storage = page.locator('#panel[data-view="hall"] [data-group="storage"]');
  await expect(storage).toHaveClass(/low/);
  await expect(storage).toHaveText('0/1');
  // The village can change while a finger is on the tile: the press still counts, and goes to the barn.
  await storage.hover();
  await page.mouse.down();
  await page.evaluate(() => {
    const game = (window as GameWindow).meadowmere!;
    const { hud } = game as typeof game & { hud: { update(state: GameState): void } };
    game.state.population++;
    hud.update(game.state);
  });
  await page.mouse.up();
  await expect(page.locator('#panel h2')).toHaveText('Barn');
  await expect(page.locator('#panel img.pic').first()).toHaveAttribute('src', thumbSrc('barn_a1'));
  await page.evaluate(() => { (window as GameWindow).meadowmere!.state.coins--; });
  await expect(page.locator('#panel [data-act="upgrade"]')).toBeDisabled();
  await page.evaluate(() => { (window as GameWindow).meadowmere!.state.coins++; });
  await expect(page.locator('#panel [data-act="upgrade"]')).toBeEnabled();
  expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.wood)).toBe(wood);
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
  // Its heading and picture are the next age's.
  await expect(panel.locator('h2')).toHaveText(`Village 2/${ERAS.length}`);
  expect(await panel.evaluate(el => (el as HTMLElement).offsetHeight)).toBeLessThanOrEqual(135);
  const people = panel.locator('[data-need="population"]');
  await expect(people).toHaveClass(/low/);
  await expect(people).toHaveText(`0/${ERAS[1]!.needs.population}`);
  await expect(panel.locator('[data-act="upgrade"]')).toBeDisabled();
  await expect(panel.locator('.facts').getByRole('img', { name: `Room for ${ERAS[1]!.population} villagers` })).toBeVisible();
  if (landscape) await page.screenshot({ path: shot('hall-needs') });

  // The confetti is counted as it is thrown: by the time a slow machine has looked at the words, it may have fallen.
  await page.evaluate(() => {
    const w = window as GameWindow & { confetti?: number };
    const r = w.meadowmere!.renderer as unknown as EraRenderer;
    const burst = r.eraBurst.bind(r);
    r.eraBurst = (x, y) => {
      burst(x, y);
      w.confetti = r.particles.count;
    };
  });

  for (let era = 1; era < ERAS.length; era++) {
    const def = ERAS[era]!;
    await ready(page, era);
    const button = panel.locator('[data-act="upgrade"]');
    await expect(button).toBeEnabled();
    await expect(button).toHaveAttribute('aria-label', new RegExp(`become ${withA(def.name)} `));
    await expect(panel.locator('h2')).toHaveText(`${def.name} ${era + 1}/${ERAS.length}`);
    await expect(button).toContainText(upgradePrice(emptyState(1), ERAS[era - 1]!.hall)!.toLocaleString('en-US'));
    await expect(people).not.toHaveClass(/low/);
    await expect(panel.locator('[data-need="happiness"]')).not.toHaveClass(/low/);
    if (landscape && era === 1) await page.screenshot({ path: shot('hall-ready') });
    await button.tap();
    // Raising takes its time: until then the village stays what it is.
    await expect(panel.locator('[data-dyn="improve-left"]')).toBeVisible();
    await expect(panel.locator('[data-act="upgrade"]')).toHaveCount(0);
    // All of it is paid: nothing is asked for again.
    await expect(panel.locator('.need')).toHaveCount(0);
    expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.era)).toBe(era - 1);
    if (landscape && era === 1) await page.screenshot({ path: shot('hall-raising') });
    await advance(page, def.raiseSeconds + 1);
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
    const sparks = await page.evaluate(() => {
      const w = window as GameWindow & { confetti?: number };
      const thrown = w.confetti ?? 0;
      w.confetti = 0;
      return thrown;
    });
    expect(sparks, 'confetti in the air').toBeGreaterThan(30);
    if (landscape && era === 1) {
      await page.screenshot({ path: shot('era-celebration') });
    }
    // Nothing else is on the screen while the age begins (a tap has ended it already); then all of it is back, with the news.
    if (era === 1) await expect(page.locator('#ui')).toHaveClass(/hushed/);
    await expect(page.locator('#ui')).not.toHaveClass(/hushed/, { timeout: 60_000 });
    await expect(page.locator('#toasts')).toContainText(`Your village is now ${withA(def.name)}`);
    await expect(panel).toBeVisible();
    const after = ERAS[era + 1] ?? def;
    await expect(panel.locator('h2')).toHaveText(`${after.name} ${Math.min(era + 2, ERAS.length)}/${ERAS.length}`);
  }

  // ---- The last era, with nothing above it ----
  await expect(panel.locator('h2')).toContainText(`${ERAS.length}/${ERAS.length}`);
  await expect(panel.locator('[data-act="upgrade"]')).toHaveCount(0);
  if (landscape) await page.screenshot({ path: shot('last-hall') });

  // ---- A reload keeps the age without replaying the animation ----
  await page.evaluate(() => window.clearInterval((window as GameWindow & { eraHold?: number }).eraHold));
  await page.reload();
  await waitForGame(page);
  expect((await hall(page)).kind).toBe(ERAS[ERAS.length - 1]!.hall);
  expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.era)).toBe(ERAS.length - 1);
  expect(await page.evaluate(() => ((window as GameWindow).meadowmere!.renderer as unknown as EraRenderer).eraAnimating)).toBe(false);
  await expect(page.locator('#era-banner')).toBeHidden();
  await expectAllModelsInEra(page, ERAS.length - 1);
});

test('an age begins without taking a player away from an open strip, and quite still for less motion', async ({ page }) => {
  await page.addInitScript(({ key, data }) => {
    localStorage.setItem(key, JSON.stringify(data));
  }, { key: SAVE_KEY, data: serialize(hamlet(), Date.now()) });
  await openGame(page);
  type Moment = { active: boolean; now: string | null };
  const look = () => page.evaluate(() => {
    const g = (window as GameWindow).meadowmere!;
    const { x, z, span } = (g.renderer as unknown as EraRenderer).view;
    return { at: [x, z, span].map((v) => Math.round(v * 100) / 100), ...{ now: (g as unknown as { moment: Moment }).moment.now } };
  });
  /** The builders are done with the next hall now. */
  const raise = () => page.evaluate((halls) => {
    const { state } = (window as GameWindow).meadowmere!;
    const b = state.buildings.find((q) => q.kind.startsWith('townhall'))!;
    b.improvement = { to: halls[halls.indexOf(b.kind) + 1]!, startedAt: state.time - 1e5 };
    state.sites.push(b);
    state.rev++;
  }, ERAS.map((era) => era.hall));
  const over = () => expect.poll(async () => (await look()).now, { timeout: 60_000 }).toBeNull();
  const line = page.locator('#age-line');

  // With Build open the light and the name come to where the player is.
  await page.locator('[data-tool="build"]').tap();
  await expect(page.locator('#palette')).toBeVisible();
  const before = await look();
  await raise();
  await expect(page.locator('#era-banner')).toContainText(ERAS[1]!.name, { timeout: 60_000 });
  await expect(page.locator('#palette')).toBeVisible();
  expect((await look()).at).toEqual(before.at);
  await over();
  expect((await look()).at).toEqual(before.at);
  await page.locator('#palette .close').tap();

  // On a phone that asks for less motion too.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const still = await look();
  await raise();
  await expect(page.locator('#era-banner')).toContainText(ERAS[2]!.name, { timeout: 60_000 });
  await over();
  expect((await look()).at).toEqual(still.at);
  await expect(line).toHaveCount(0);

  // Otherwise the camera goes out to the first train, one line says so, and a tap there ends it by the hall.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await raise();
  await expect.poll(async () => (await look()).now, { timeout: 60_000 }).toBe('there');
  await expect(line).toHaveText('The railway has reached your town.');
  expect((await look()).at[0]).toBeLessThan(5);
  await tapMap(page, await openMapPoint(page));
  await over();
  const h = await hall(page);
  const [x, z] = (await look()).at;
  expect(Math.hypot(x! - h.x - 1.5, z! - h.y - 1.5)).toBeLessThan(0.1);
  await expect(page.locator('#ui')).not.toHaveClass(/hushed/);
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
  // From before there was a level for each age: only those are placed by their villagers.
  const { ag: _ages, ...save } = serialize(older, Date.now());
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
