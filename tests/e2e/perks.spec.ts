// Perks: a field given a crop to keep sows itself again and is harvested by the
// hands; a pen is collected by the herders; the town hall lists every perk; the
// map marks what is looked after, and what waits for room in the storehouse.
//
// The village is set up as a save, written before the game first starts: a town
// with a field and a coop by the town hall, rich and experienced enough for the
// perks. The test plays the buying, the switching and the assigning through the
// panels, and lets the village run with `advance`.

import { expect, type Page } from '@playwright/test';
import { AUTO_DELAY, BUILDINGS, CROPS, ERAS, MAX_LEVEL, PERKS, type BuildingKind } from '../../src/sim/defs';
import { QUESTS } from '../../src/sim/quests';
import { serialize } from '../../src/sim/save';
import { recompute } from '../../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, insertBuilding, newGame, placementError, refreshCapacity, xpForLevel, type GameState,
} from '../../src/sim/state';
import { SAVE_KEY, openGame, showAt, tapMap, test, waitForGame, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

/** Where the screenshots for the pull request go (landscape only), under the run's own output folder. */
const shot = (name: string): string => `test-results/perks/${name}.png`;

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

/** A town with a field and a coop beside the hall, on the goal of assigning a crop. */
function town(): { state: GameState; field: { id: number; x: number; y: number }; coop: { id: number; x: number; y: number } } {
  const state = newGame(20261220);
  state.level = MAX_LEVEL;
  state.xp = xpForLevel(MAX_LEVEL);
  state.coins = 20_000;
  state.buildings.find((b) => b.kind === 'townhall')!.kind = ERAS[2]!.hall;
  state.rev++;
  refreshCapacity(state);
  const field = put(state, 'field', TOWNHALL_X + 5, TOWNHALL_Y + 1);
  const coop = put(state, 'coop', TOWNHALL_X + 5, TOWNHALL_Y + 4);
  state.quest = QUESTS.findIndex((q) => q.id === 'assign');
  recompute(state);
  return { state, field, coop };
}

const advance = (page: Page, seconds: number): Promise<void> =>
  page.evaluate((s) => (window as GameWindow).meadowmere!.advance(s), seconds);

interface Seen {
  coins: number;
  wheat: number;
  eggs: number;
  automated: number;
  harvested: number;
  perks: string[];
  field: { crop: string | null; plantedAt: number; assign: string | null; stuck: boolean };
  coop: { batchStart: number; perksOff: number; stuck: boolean };
}

function seen(page: Page, ids: { field: number; coop: number }): Promise<Seen> {
  return page.evaluate(({ field, coop }) => {
    const s = (window as GameWindow).meadowmere!.state;
    const f = s.byId.get(field)!;
    const c = s.byId.get(coop)!;
    return {
      coins: s.coins, wheat: s.goods.wheat, eggs: s.goods.eggs, automated: s.automated, harvested: s.stats.harvested,
      perks: [...s.perks],
      field: { crop: f.crop?.kind ?? null, plantedAt: f.crop?.plantedAt ?? -1, assign: f.assign, stuck: f.stuck },
      coop: { batchStart: c.batchStart, perksOff: c.perksOff, stuck: c.stuck },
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

test('assign a crop that sows and harvests itself, collect eggs automatically, see every perk and the signs on the map', async ({ page }, info) => {
  const landscape = info.project.name.includes('landscape');
  const { state, field, coop } = town();
  await page.addInitScript(({ key, save }) => {
    if (sessionStorage.getItem('e2e.seeded')) return;
    sessionStorage.setItem('e2e.seeded', '1');
    localStorage.setItem(key, JSON.stringify(save));
  }, { key: SAVE_KEY, save: serialize(state, Date.now()) });
  await openGame(page);
  const ids = { field: field.id, coop: coop.id };
  await expect(page.locator('#quest')).toHaveAttribute('aria-label', /Assign a crop to a field/);

  await tapBuilding(page, field, 'field');
  const panel = page.locator('#panel');
  await expect(panel.locator('h2')).toContainText(BUILDINGS.field.name);
  await expect(panel.locator('[data-act="perk-buy"], [data-act="perk-switch"]')).toHaveCount(0);
  expect((await seen(page, ids)).perks.sort()).toEqual(['harvest', 'herd', 'replant']);

  // ---- The seed drill: the crop cards, as in the seed menu; wheat is sown at once ----
  const wheat = panel.locator('.keep [data-act="assign"][data-crop="wheat"]');
  await expect(wheat).toBeVisible();
  await wheat.tap();
  await expect(wheat).toHaveClass(/active/);
  await expect.poll(async () => (await seen(page, ids)).field).toMatchObject({ crop: 'wheat', assign: 'wheat' });
  await expect(panel.locator('h2 .auto-tag')).toBeVisible();
  // The goal is met by it.
  await expect(page.locator('#quest')).not.toHaveAttribute('aria-label', /Assign a crop to a field/);

  // ---- Harvest hands: the field is brought in a little after it ripens, and sown again ----
  if (landscape) await page.screenshot({ path: shot('field-panel') });
  const sown = await seen(page, ids);
  await advance(page, CROPS.wheat.growTime * (1 + AUTO_DELAY) + 2);
  await expect.poll(async () => (await seen(page, ids)).wheat).toBeGreaterThanOrEqual(sown.wheat + CROPS.wheat.goods);
  const after = await seen(page, ids);
  expect(after.automated).toBeGreaterThan(sown.automated);
  // Brought in by the hands, not by the player: no harvest counted for the goals.
  expect(after.harvested).toBe(sown.harvested);
  expect(after.field.crop).toBe('wheat');
  expect(after.field.plantedAt).toBeGreaterThan(sown.field.plantedAt);
  await panel.locator('[data-act="close"]').tap();
  await expect(panel).toBeHidden();

  // ---- A coop: its eggs are collected without a tap ----
  await tapBuilding(page, coop, 'coop');
  await expect(panel.locator('h2')).toContainText(BUILDINGS.coop.name);
  await expect(panel.locator('h2 .auto-tag')).toBeVisible();
  if (landscape) await page.screenshot({ path: shot('pen-panel') });
  const herded = await seen(page, ids);
  await advance(page, BUILDINGS.coop.produce!.seconds * (1 + AUTO_DELAY) + 2);
  await expect.poll(async () => (await seen(page, ids)).eggs).toBeGreaterThan(herded.eggs);
  expect((await seen(page, ids)).coop.batchStart).toBeGreaterThan(herded.coop.batchStart);

  // ---- Every perk, from the town hall ----
  await panel.locator('[data-act="close"]').tap();
  const hall = await page.evaluate(() => {
    const b = (window as GameWindow).meadowmere!.state.buildings.find((x) => x.kind.startsWith('townhall'))!;
    return { x: b.x, y: b.y, kind: b.kind };
  });
  // The hall's strip leads to the perks.
  const def = BUILDINGS[hall.kind];
  await tapMap(page, await showAt(page, { x: hall.x + def.w / 2, y: hall.y + def.h / 2 }, 16));
  await panel.getByRole('button', { name: 'Automation' }).tap();
  await expect(panel.locator('h2')).toHaveText('Automation');
  const owned = await page.evaluate(() => (window as GameWindow).meadowmere!.state.perks.size);
  await expect(panel.locator('.perk')).toHaveCount(Object.keys(PERKS).length);
  await expect(panel.locator('.perk.owned')).toHaveCount(owned);
  await expect(panel.locator('.perk.locked')).toHaveCount(Object.keys(PERKS).length - owned);
  // A tap on one says what it does.
  await panel.locator('.perk.owned').first().tap();
  await expect(panel.locator('.note .line')).toHaveText(PERKS.replant.name);
  await expect(panel.locator('.note .about')).toHaveText(PERKS.replant.desc);
  await expect(panel.locator('[data-act="perk-buy"]')).toHaveCount(0);
  if (landscape) await page.screenshot({ path: shot('perks-overview') });
  await panel.locator('.close').tap();
  await expect(panel).toBeHidden();

  // ---- Signs on the map: a crate where the storehouse is full, a gear only over a selected building that is looked after ----
  await page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    s.goods.eggs = s.goodsCapacity;
  });
  await advance(page, BUILDINGS.coop.produce!.seconds * (1 + AUTO_DELAY) + 2);
  await expect.poll(async () => (await seen(page, ids)).coop.stuck).toBe(true);
  expect((await seen(page, ids)).field.stuck).toBe(false);
  // Drawn on the next frame.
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
    (window as GameWindow).meadowmere!.state.goods.eggs = 0;
  });
  await advance(page, 2);
  await expect.poll(async () => (await seen(page, ids)).coop.stuck).toBe(false);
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

  // ---- A reload keeps the perks and the field's crop ----
  await page.evaluate(() => (window as GameWindow).meadowmere!.save());
  await page.reload();
  await waitForGame(page);
  const reloaded = await seen(page, ids);
  expect(reloaded.perks.sort()).toEqual(['harvest', 'herd', 'replant']);
  expect(reloaded.field.assign).toBe('wheat');
  expect(reloaded.coop.perksOff).toBe(0);
});
