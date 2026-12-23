// What the school teaches: a research is started from the school, stopped (all
// that was paid comes back) and finished; a field given a crop to keep sows
// itself again and is harvested by the hands; a pen is collected by the herders
// and switched off and on again; the map marks what is looked after, and what
// waits for room in the store.
//
// The village is set up as a save, written before the game first starts: a town
// with a school, a field and a coop by the town hall, rich and experienced
// enough. The test plays the research and the assigning through the interface,
// and lets the village run with `advance`.

import { expect, type Page } from '@playwright/test';
import { AUTO_DELAY, BUILDINGS, CROPS, ERAS, MAX_LEVEL, TECHS, type BuildingKind, type TechKind } from '../../src/sim/defs';
import { QUESTS } from '../../src/sim/quests';
import { serialize } from '../../src/sim/save';
import { recompute } from '../../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, insertBuilding, newGame, placementError, refreshCapacity, xpForLevel, type GameState,
} from '../../src/sim/state';
import { agesPaid } from '../helpers';
import { SAVE_KEY, openGame, sayYes, showAt, tapMap, test, waitForGame, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

/** Where the screenshots for the pull request go (landscape only), under the run's own output folder. */
const shot = (name: string): string => `test-results/research/${name}.png`;

/** Puts `kind` on the nearest free owned ground to (x, y). */
function put(state: GameState, kind: BuildingKind, x: number, y: number): { id: number; x: number; y: number } {
  for (let r = 0; r < 12; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (placementError(state, kind, x + dx, y + dy, true) === null) {
          const b = insertBuilding(state, kind, x + dx, y + dy);
          return { id: b.id, x: b.x, y: b.y };
        }
      }
    }
  }
  throw new Error(`no room for ${kind}`);
}

type Spot = { id: number; x: number; y: number };

/** A town with a school, a field and a coop beside the hall, on the goal of assigning a crop. */
function town(): { state: GameState; school: Spot; field: Spot; coop: Spot } {
  const state = newGame(20261220);
  state.level = MAX_LEVEL;
  state.xp = xpForLevel(MAX_LEVEL);
  state.coins = 20_000;
  state.buildings.find((b) => b.kind === 'townhall')!.kind = ERAS[2]!.hall;
  agesPaid(state, 2);
  state.rev++;
  refreshCapacity(state);
  for (const tech of ['plough', 'seed_drill', 'herders', 'steam_thresher'] as const) state.known.add(tech);
  const school = put(state, 'school_3', TOWNHALL_X - 5, TOWNHALL_Y + 1);
  const field = put(state, 'field', TOWNHALL_X + 5, TOWNHALL_Y + 1);
  const coop = put(state, 'coop', TOWNHALL_X + 5, TOWNHALL_Y + 4);
  state.quest = QUESTS.findIndex((q) => q.id === 'assign');
  recompute(state);
  return { state, school, field, coop };
}

const advance = (page: Page, seconds: number): Promise<void> =>
  page.evaluate((s) => (window as GameWindow).meadowmere!.advance(s), seconds);

interface Seen {
  coins: number;
  food: number;
  automated: number;
  harvested: number;
  known: string[];
  research: string | null;
  field: { crop: string | null; plantedAt: number; assign: string | null; };
  coop: { batchStart: number };
}

function seen(page: Page, ids: { field: number; coop: number }): Promise<Seen> {
  return page.evaluate(({ field, coop }) => {
    const s = (window as GameWindow).meadowmere!.state;
    const f = s.byId.get(field)!;
    const c = s.byId.get(coop)!;
    return {
      coins: s.coins, food: s.food, automated: s.automated, harvested: s.stats.harvested,
      known: [...s.known], research: s.research?.tech ?? null,
      field: { crop: f.crop?.kind ?? null, plantedAt: f.crop?.plantedAt ?? -1, assign: f.assign },
      coop: { batchStart: c.batchStart },
    };
  }, ids);
}

/** Moves the map to show a building above the low sheet and taps it. */
async function tapBuilding(page: Page, b: { x: number; y: number }, kind: BuildingKind): Promise<void> {
  const def = BUILDINGS[kind];
  const p = await showAt(page, { x: b.x + def.w / 2, y: b.y + def.h / 2 }, 16);
  await tapMap(page, p);
  // A tap can land on an animal, whose bubble offers the pen's details.
  const details = page.locator('#bubble [data-bubble="open"]');
  await expect(page.locator('#panel:not([hidden]), #bubble [data-bubble="open"]').first()).toBeVisible();
  if (await details.isVisible()) await details.tap();
  await expect(page.locator('#panel')).toBeVisible();
}

test('research at the school, a crop that sows and harvests itself, eggs that collect themselves, and the signs on the map', async ({ page }, info) => {
  const landscape = info.project.name.includes('landscape');
  const { state, school, field, coop } = town();
  await page.addInitScript(({ key, save }) => {
    if (sessionStorage.getItem('e2e.seeded')) return;
    sessionStorage.setItem('e2e.seeded', '1');
    localStorage.setItem(key, JSON.stringify(save));
  }, { key: SAVE_KEY, save: serialize(state, Date.now()) });
  await openGame(page);
  const ids = { field: field.id, coop: coop.id };
  await expect(page.locator('#quest')).toHaveAttribute('aria-label', /Assign a crop to a field/);

  // ---- The school: research something, stop it, and find it out ----
  const panel = page.locator('#panel');
  const tech: TechKind = 'digging_stick';
  await tapBuilding(page, school, 'school_3');
  await expect(panel).toHaveAttribute('data-view', 'school');
  const card = panel.locator(`.study[data-tech="${tech}"]`);
  // The hall waits for it: it comes first, and carries the hall's mark.
  await expect(panel.locator('.study').first()).toHaveAttribute('data-tech', tech);
  await expect(card).toHaveClass(/key/);
  await expect(card).toContainText(TECHS[tech].short);
  // What needs another skill first shows which.
  await expect(panel.locator('.study.closed[data-tech="baskets"] .tag')).toHaveText(TECHS[tech].name);
  if (landscape) await page.screenshot({ path: shot('sheet') });
  const start = panel.locator(`[data-act="research"][data-tech="${tech}"]`);
  const rich = await seen(page, ids);
  await start.tap();
  await expect.poll(async () => (await seen(page, ids)).research).toBe(tech);
  expect((await seen(page, ids)).coins).toBeLessThan(rich.coins);
  await expect(panel.locator('.study').first()).toHaveClass(/running/);
  await panel.locator('[data-act="research-stop"]').tap();
  await sayYes(page);
  await expect.poll(async () => (await seen(page, ids)).research).toBeNull();
  expect((await seen(page, ids)).coins).toBeGreaterThanOrEqual(rich.coins);
  await start.tap();
  await expect.poll(async () => (await seen(page, ids)).research).toBe(tech);
  await advance(page, TECHS[tech].seconds + 2);
  await expect.poll(async () => (await seen(page, ids)).known).toContain(tech);
  await expect(start).toHaveCount(0);
  await expect(page.locator('#toasts')).toContainText(TECHS[tech].short);
  // Known: small, at the end. A tap says what it does.
  await expect(panel.locator(`.known[data-tech="${tech}"]`)).toHaveCount(1);
  await panel.locator('.close').tap();
  await expect(panel).toBeHidden();

  await tapBuilding(page, field, 'field');
  await expect(panel.locator('h2')).toContainText(BUILDINGS.field.name);

  // ---- The seed drill: the crop cards, as in the seed menu; wheat is sown at once ----
  const wheat = panel.locator('.keep [data-act="assign"][data-crop="wheat"]');
  await expect(wheat).toBeVisible();
  await wheat.tap();
  await expect(wheat).toHaveClass(/active/);
  await expect.poll(async () => (await seen(page, ids)).field).toMatchObject({ crop: 'wheat', assign: 'wheat' });
  await expect(panel.locator('h2 .auto-tag')).toBeVisible();
  // The goal is met by it.
  await expect(page.locator('#quest')).not.toHaveAttribute('aria-label', /Assign a crop to a field/);

  // ---- The thresher: the field is brought in a little after it ripens, and sown again ----
  if (landscape) await page.screenshot({ path: shot('field-panel') });
  const sown = await seen(page, ids);
  await advance(page, CROPS.wheat.growTime * (1 + AUTO_DELAY) + 2);
  await expect.poll(async () => (await seen(page, ids)).food).toBeGreaterThanOrEqual(sown.food + CROPS.wheat.food);
  const after = await seen(page, ids);
  expect(after.automated).toBeGreaterThan(sown.automated);
  // Brought in by the hands, not by the player: no harvest counted for the goals.
  expect(after.harvested).toBe(sown.harvested);
  expect(after.field.crop).toBe('wheat');
  expect(after.field.plantedAt).toBeGreaterThan(sown.field.plantedAt);
  await panel.locator('[data-act="close"]').tap();
  await expect(panel).toBeHidden();

  // ---- A coop: its eggs are collected without a tap, unless switched off ----
  // A batch just begun: a tap on a pen with something ready collects it and opens nothing.
  await page.evaluate((id) => {
    const s = (window as GameWindow).meadowmere!.state;
    s.byId.get(id)!.batchStart = s.time;
  }, coop.id);
  await tapBuilding(page, coop, 'coop');
  await expect(panel.locator('h2')).toContainText(BUILDINGS.coop.name);
  await expect(panel.locator('h2 .auto-tag')).toBeVisible();
  if (landscape) await page.screenshot({ path: shot('pen-panel') });
  const herded = await seen(page, ids);
  await advance(page, BUILDINGS.coop.produce!.seconds * (1 + AUTO_DELAY) + 2);
  await expect.poll(async () => (await seen(page, ids)).food).toBeGreaterThan(herded.food);
  expect((await seen(page, ids)).coop.batchStart).toBeGreaterThan(herded.coop.batchStart);

  // The switch in its name: off, the eggs wait for a tap; on again.
  const hands = panel.locator('h2 [data-act="hands"]');
  await hands.tap();
  await expect(hands).toHaveClass(/off/);
  await hands.tap();
  await expect(hands).not.toHaveClass(/off/);
  await panel.locator('[data-act="close"]').tap();
  await expect(panel).toBeHidden();

  // ---- Signs on the map: a crate where the store is full, a gear only over a selected building that is looked after ----
  await page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    s.food = s.storage;
  });
  await advance(page, BUILDINGS.coop.produce!.seconds * (1 + AUTO_DELAY) + 2);
  // Over the hall, for there is no barn. Drawn on the next frame.
  await showAt(page, { x: TOWNHALL_X + 1.5, y: TOWNHALL_Y + 1.5 }, 14, { fx: 0.55, fy: 1.2 });
  await expect.poll(() => page.evaluate(() => {
    const r = (window as GameWindow).meadowmere!.renderer as unknown as { icons: Map<string, { count: number }> };
    return r.icons.get('full')!.count;
  })).toBeGreaterThan(0);
  await showAt(page, { x: (field.x + coop.x) / 2 + 1, y: (field.y + coop.y) / 2 + 1 }, 10, { fx: 0.55, fy: 1.05 });
  // The panel and sheet are shut, so the map shows whole; a moment for the icons to settle.
  await page.waitForTimeout(400);
  if (landscape) await page.screenshot({ path: shot('map-signs') });
  // Room again: the coop is collected and the crate goes.
  await page.evaluate(() => {
    (window as GameWindow).meadowmere!.state.food = 0;
  });
  await advance(page, 2);
  await expect.poll(() => page.evaluate(() => {
    const r = (window as GameWindow).meadowmere!.renderer as unknown as { icons: Map<string, { count: number }> };
    return r.icons.get('full')!.count;
  })).toBe(0);
  const gears = () => page.evaluate(() => {
    const r = (window as GameWindow).meadowmere!.renderer as unknown as { icons: Map<string, { count: number }> };
    return r.icons.get('auto')!.count;
  });
  const select = (id: number | null) => page.evaluate((id) => {
    const g = (window as GameWindow).meadowmere!;
    const r = g.renderer as unknown as { setSelection(b: unknown): void };
    r.setSelection(id === null ? null : g.state.byId.get(id));
  }, id);
  expect(await gears()).toBe(0);
  await select(ids.coop);
  await expect.poll(gears).toBe(1);
  await select(null);
  await expect.poll(gears).toBe(0);

  // ---- A reload keeps what is known and the field's crop ----
  await page.evaluate(() => (window as GameWindow).meadowmere!.save());
  await page.reload();
  await waitForGame(page);
  const reloaded = await seen(page, ids);
  expect(reloaded.known.sort()).toEqual([tech, 'herders', 'plough', 'seed_drill', 'steam_thresher'].sort());
  expect(reloaded.field.assign).toBe('wheat');
});
