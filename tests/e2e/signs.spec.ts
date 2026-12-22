// One cause, one sign: a full store shows in the numbers and as one box over
// the barn, not over every field that waits. A tap on either says what helps.
// And two wishes of one house have a bubble each.

import { expect, type Page } from '@playwright/test';
import { BUILDINGS } from '../../src/sim/defs';
import { QUESTS } from '../../src/sim/quests';
import { serialize } from '../../src/sim/save';
import { TOWNHALL_X, TOWNHALL_Y, insertBuilding, limitOf, newGame, refreshCapacity, removeBuilding, xpForLevel } from '../../src/sim/state';
import { SAVE_KEY, openGame, showAt, tapMap, test, type GameWindow } from './helpers';
import { spawnCitizen } from '../../src/sim/citizens';
import { ask } from '../helpers';

test.use({ serviceWorkers: 'block' });

/** Far enough down the screen that a sign over it is clear of the numbers. */
const LOW = { fx: 0.55, fy: 1.2 };

/** The causes of the signs over the village now, and where a finger finds the sign of a building. */
const shown = (page: Page): Promise<string[]> => page.evaluate(() =>
  ((window as GameWindow).meadowmere!.renderer as unknown as { asking: { shown: { cause: string }[] } }).asking.shown.map((s) => s.cause));
const signOf = (page: Page, id: number): Promise<{ x: number; y: number } | null> => page.evaluate((id) => {
  const game = (window as GameWindow).meadowmere!;
  const { marks } = game.renderer as unknown as { marks: { count: number; id: number[]; x: number[]; y: number[]; z: number[] } };
  const i = marks.id.slice(0, marks.count).indexOf(id);
  return i < 0 ? null : game.pagePoint(marks.x[i]!, marks.z[i]!, marks.y[i]!);
}, id);

test('a full store has one sign and one answer', async ({ page }) => {
  const state = newGame(7);
  for (const b of [...state.buildings]) {
    if (b.id < state.wildBelow && Math.abs(b.x - TOWNHALL_X) < 14 && Math.abs(b.y - TOWNHALL_Y) < 14) removeBuilding(state, b.id);
  }
  state.level = 5;
  state.xp = xpForLevel(5);
  state.coins = 5000;
  state.quest = QUESTS.length;
  const barn = insertBuilding(state, 'barn', TOWNHALL_X + 5, TOWNHALL_Y);
  const fields = [0, 1, 2, 3].map((i) => insertBuilding(state, 'field', TOWNHALL_X - 3 + i * 3, TOWNHALL_Y + 5));
  state.time = 900;
  for (const f of fields) f.crop = { kind: 'wheat', plantedAt: 100 };
  refreshCapacity(state);
  state.food = limitOf(state, 'food');
  const save = serialize(state, Date.now());
  await page.addInitScript(({ key, save }) => localStorage.setItem(key, JSON.stringify(save)), { key: SAVE_KEY, save });
  await openGame(page);

  // ---- One box, over the barn; the food in coral ----
  await showAt(page, { x: barn.x + 1, y: barn.y + 1 }, 18, LOW);
  await expect.poll(() => shown(page)).toEqual(['full']);
  const food = page.locator('#stat-food');
  await expect(food).toHaveClass(/stuck/);
  await expect(food).toHaveAttribute('aria-label', /, full$/);
  const panel = page.locator('#panel');
  const says = 'Your store is full.';
  await food.tap();
  await expect(panel).toContainText(says);
  await panel.locator('.close').tap();
  const box = (await signOf(page, barn.id))!;
  await tapMap(page, box);
  await expect(panel).toContainText(says);
  // Its button is the way out: the barn improved, built once more, or the hall.
  await expect(panel.locator('.acts .btn')).toHaveCount(1);
  await panel.locator('.close').tap();
  // A field that waits still says why.
  await page.waitForTimeout(500);
  const { w, h } = BUILDINGS.field;
  await tapMap(page, await showAt(page, { x: fields[1]!.x + w / 2, y: fields[1]!.y + h / 2 }, 18, LOW));
  await expect(page.locator('#toasts')).toContainText(says);

  // ---- Room again: one sign for all that is ripe ----
  await page.evaluate(() => { (window as GameWindow).meadowmere!.state.food = 0; });
  await expect.poll(() => shown(page)).toEqual(['crop']);
  await expect(food).not.toHaveClass(/stuck/);
});

test('two wishes of one house stand side by side, and each opens its own', async ({ page }) => {
  const state = newGame(7);
  state.level = 5;
  state.quest = QUESTS.length;
  const home = insertBuilding(state, 'cottage', TOWNHALL_X + 5, TOWNHALL_Y + 5);
  home.residents = 2;
  const [one, two] = [spawnCitizen(state, home), spawnCitizen(state, home)];
  ask(state, 'wood', 7, 0);
  ask(state, 'stone', 9, 1);
  const save = serialize(state, Date.now());
  await page.addInitScript(({ key, save }) => localStorage.setItem(key, JSON.stringify(save)), { key: SAVE_KEY, save });
  await openGame(page);
  await showAt(page, { x: home.x + 1, y: home.y + 1 }, 18, LOW);
  // Both at home, and nobody moves while the finger looks for them.
  await page.evaluate(() => {
    const game = (window as GameWindow).meadowmere! as unknown as { state: { citizens: { hidden: boolean; timer: number }[] } };
    for (const c of game.state.citizens) {
      c.hidden = true;
      c.timer = 1000;
    }
  });
  await expect.poll(async () => (await shown(page)).filter((c) => c === 'wish').length).toBe(2);
  for (const [villager, words] of [[one, 'I need 7 wood'], [two, 'I need 9 stone']] as const) {
    await page.waitForTimeout(500);
    const at = await signOf(page, -villager.id);
    expect(at, 'a bubble').not.toBeNull();
    await tapMap(page, at!);
    await expect(page.locator('#panel .order').first()).toContainText(words);
    await page.locator('#panel .close').tap();
    await expect(page.locator('#panel')).toBeHidden();
  }
});
