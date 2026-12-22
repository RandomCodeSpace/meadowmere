// Every tap gets an answer, whatever is in hand: a building opens, a tree in
// the way shows its label, wild land its price. And messages wait their turn.

import { expect, type Page } from '@playwright/test';
import { BUILDINGS } from '../../src/sim/defs';
import { serialize } from '../../src/sim/save';
import { TOWNHALL_X, TOWNHALL_Y, insertBuilding, newGame, placementError, removeBuilding, tileOwned, type Building } from '../../src/sim/state';
import { SAVE_KEY, openGame, showAt, snapshot, tapMap, tapTool, test, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

/** A cottage, an empty field and a wild tree on open ground, well apart, in a village with coins to build. */
async function openVillage(page: Page): Promise<Record<'cottage' | 'field' | 'tree', Building>> {
  const state = newGame(7);
  state.coins = 5000;
  // Open ground for all of it: what grew wild by the hall is cleared, but for one tree in front of it.
  const wild = state.buildings.filter((b) => b.id < state.wildBelow && Math.abs(b.x - TOWNHALL_X) < 12 && Math.abs(b.y - TOWNHALL_Y) < 12);
  const tree = wild.find((b) => b.kind.startsWith('tree_') && b.y > TOWNHALL_Y + 4 && tileOwned(state, b.x, b.y))!;
  for (const b of wild) if (b !== tree) removeBuilding(state, b.id);
  const put = (kind: 'cottage' | 'field', dx: number, dy: number): Building => {
    const [x, y] = [TOWNHALL_X + dx, TOWNHALL_Y + dy];
    expect(placementError(state, kind, x, y, true), kind).toBeNull();
    return insertBuilding(state, kind, x, y);
  };
  const made = { cottage: put('cottage', 5, 0), field: put('field', -4, 0), tree };
  const save = serialize(state, Date.now());
  await page.addInitScript(({ key, save }) => localStorage.setItem(key, JSON.stringify(save)), { key: SAVE_KEY, save });
  await openGame(page);
  return made;
}

/** Taps the middle of a building on the ground, brought to where no menu lies over it. */
async function tapOn(page: Page, b: { x: number; y: number; kind: Building['kind'] }): Promise<void> {
  const { w, h } = BUILDINGS[b.kind];
  // Two quick taps in one place would zoom.
  await page.waitForTimeout(500);
  await tapMap(page, await showAt(page, { x: b.x + w / 2, y: b.y + h / 2 }, 14));
}

const messages = (page: Page): Promise<string[]> => page.locator('#toasts .toast').allTextContents();

test('with a building in hand, a tap on a house opens it and a tree in the way offers to go', async ({ page }) => {
  const { cottage, tree } = await openVillage(page);
  const panel = page.locator('#panel');
  const menu = await tapTool(page, 'build');
  await menu.locator('[data-kind="well"]').tap();
  await tapOn(page, tree);
  const clear = page.locator('#bubble [data-bubble="clear"]');
  await expect(clear).toBeVisible();
  await expect(menu).toBeVisible();
  expect((await snapshot(page)).buildings.some((b) => b.kind === 'well')).toBe(false);
  await clear.tap();
  // The well is still in hand: the same place takes it now.
  await expect.poll(async () => (await snapshot(page)).buildings.some((b) => b.id === tree.id)).toBe(false);
  await tapOn(page, tree);
  await expect.poll(async () => (await snapshot(page)).buildings.find((b) => b.kind === 'well')).toMatchObject({ x: tree.x, y: tree.y });

  await tapOn(page, cottage);
  await expect(panel.locator('h2')).toContainText('Cottage');
  await expect(menu).toBeHidden();
});

test('with seeds in hand, a tap beside the fields shows which are empty, and one on a house opens it', async ({ page }) => {
  const { cottage, field } = await openVillage(page);
  const menu = await tapTool(page, 'seed');
  await page.evaluate(() => {
    const r = (window as GameWindow).meadowmere!.renderer as unknown as { pokeBuilding(b: { id: number }, how: string): void };
    const poke = r.pokeBuilding.bind(r);
    const seen: number[] = [];
    (window as unknown as { poked: number[] }).poked = seen;
    r.pokeBuilding = (b, how) => {
      seen.push(b.id);
      poke(b, how);
    };
  });
  await tapMap(page, await showAt(page, { x: field.x + 1, y: field.y + 4 }, 14));
  await expect.poll(() => page.evaluate(() => (window as unknown as { poked: number[] }).poked)).toEqual([field.id]);
  await expect(menu).toBeVisible();
  await tapOn(page, cottage);
  await expect(page.locator('#panel h2')).toContainText('Cottage');
});

test('messages wait their turn, and why something cannot be done comes at once', async ({ page }) => {
  await openVillage(page);
  // The goals this village has done already are paid, and say so: until nothing more waits to be said.
  await page.evaluate(() => (window as GameWindow).meadowmere!.advance(5));
  await expect.poll(() => page.evaluate(() => {
    const { hud } = (window as GameWindow).meadowmere! as unknown as { hud: { later: unknown[] } };
    const { goalsPaid } = (window as GameWindow).meadowmere!.state;
    return goalsPaid.length > 0 && hud.later.length === 0 && document.querySelectorAll('#toasts .toast').length === 0;
  }), { timeout: 30_000 }).toBe(true);
  const say = (text: string, kind: 'good' | 'bad'): Promise<void> => page.evaluate(({ text, kind }) => {
    ((window as GameWindow).meadowmere! as unknown as { hud: { toast(text: string, kind: string): void } }).hud.toast(text, kind);
  }, { text, kind });
  for (const text of ['One', 'Two', 'Three', 'Three']) await say(text, 'good');
  expect(await messages(page)).toEqual(['One', 'Two']);
  await say('No room here', 'bad');
  await say('No room there', 'bad');
  expect(await messages(page)).toEqual(['One', 'Two', 'No room there']);
  await expect.poll(() => messages(page), { timeout: 8000 }).toContain('Three');
  await expect.poll(() => messages(page), { timeout: 8000 }).toEqual([]);

  // Over the map one stands at a time, where no sign or pin is.
  await page.locator('#btn-town').tap();
  await expect(page.locator('#map')).toHaveClass(/here/);
  await say('A caravan is here with a big order', 'good');
  await say('Later', 'good');
  expect(await messages(page)).toEqual(['A caravan is here with a big order']);
  const box = (await page.locator('#toasts .toast').boundingBox())!;
  for (const button of await page.locator('#map button:visible').all()) {
    const b = (await button.boundingBox())!;
    const apart = b.x >= box.x + box.width || box.x >= b.x + b.width || b.y >= box.y + box.height || box.y >= b.y + b.height;
    expect(apart, `the message lies on "${await button.getAttribute('aria-label')}"`).toBe(true);
  }
});
