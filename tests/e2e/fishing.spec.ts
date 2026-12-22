// Life on the water: a fish caught by tapping its shadow from beside a jetty,
// landing in the fish book; and a duck house built on a pond's bank from the
// Animals tab, laying eggs that are collected. Positions come from the game's
// own rules (see waterside.ts), never hard-coded.

import { expect } from '@playwright/test';
import { FISH_ORDER } from '../../src/sim/defs';
import { slowestProduceRate } from '../../src/sim/seasons';
import { serialize } from '../../src/sim/save';
import { defNow, placementError, type GameState } from '../../src/sim/state';
import { activeFish, fishingSpot, type Fish } from '../../src/sim/water';
import { SAVE_KEY, openGame, pickBuilding, putToolAway, savedCopy, showAt, tapMap, test, type GameWindow } from './helpers';
import { momentWith, waterside } from './waterside';

test.use({ serviceWorkers: 'block' });

async function seed(page: Parameters<typeof openGame>[0], state: GameState): Promise<void> {
  const save = serialize(state, Date.now());
  await page.addInitScript(({ key, save }) => {
    if (sessionStorage.getItem('e2e.seeded')) return;
    sessionStorage.setItem('e2e.seeded', '1');
    localStorage.setItem(key, JSON.stringify(save));
  }, { key: SAVE_KEY, save });
  await openGame(page);
}

/** Moves the camera over a point of the ground and returns where it shows on the page. */
async function lookAt(page: Parameters<typeof openGame>[0], x: number, y: number, span = 9): Promise<{ x: number; y: number }> {
  return page.evaluate(({ x, y, span }) => {
    const game = (window as GameWindow).meadowmere!;
    const r = game.renderer as unknown as { view: { x: number; z: number; span: number }; applyView(): void };
    r.view.x = x;
    r.view.z = y;
    r.view.span = span;
    r.applyView();
    return game.pagePoint(x, y);
  }, { x, y, span });
}

const waterside$ = (page: Parameters<typeof openGame>[0]) => page.evaluate(() => {
  const w = (window as GameWindow).meadowmere!.state.waterside;
  return { caught: w.caught, kinds: Object.keys(w.book).length };
});

test('tap a fish shadow by the jetty to catch it; it goes into the fish book', async ({ page }) => {
  const w = waterside();
  w.state.time = momentWith(w.state, 0.5, 'clear');
  await seed(page, w.state);
  expect(await waterside$(page)).toEqual({ caught: 0, kinds: 0 });

  // A fish in reach of somewhere to fish from, with time left to tap it.
  let fish: Fish | null = null;
  for (let tries = 0; tries < 40 && !fish; tries++) {
    const copy = await savedCopy(page);
    const all: Fish[] = [];
    const n = activeFish(copy, all);
    fish = all.slice(0, n).find((f) => f.left > 12 && fishingSpot(copy, f.x, f.y)) ?? null;
    if (!fish) await page.evaluate(() => (window as GameWindow).meadowmere!.advance(5));
  }
  expect(fish, 'a fish within reach of the jetty').not.toBeNull();
  const at = await lookAt(page, fish!.x + 0.5, fish!.y + 0.5);
  await page.waitForTimeout(200);
  const foodBefore = await page.evaluate(() => (window as GameWindow).meadowmere!.state.food);
  await tapMap(page, at);
  await expect.poll(() => waterside$(page)).toEqual({ caught: 1, kinds: 1 });
  // Exactly the fish that was shown.
  expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.waterside.book)).toEqual({ [fish!.kind]: 1 });
  await expect(page.locator('#toasts')).toContainText(/fish book/i);
  // It is food (the villagers eat a little meanwhile).
  expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.food)).toBeGreaterThan(foodBefore);

  // The fish book shows it, from the wishes.
  await page.locator('#btn-orders').tap();
  const book = page.locator('#panel');
  await book.getByRole('button', { name: 'Fish book' }).tap();
  await expect(book.locator('.facts')).toHaveText(`1/${FISH_ORDER.length}`);
  await expect(book.locator('.fish:not(.unknown)')).toHaveCount(1);
});

test('build a duck house on the bank from the Animals tab, and collect its eggs', async ({ page }) => {
  const w = waterside();
  w.state.time = momentWith(w.state, 0.45, 'cloudy');
  await seed(page, w.state);
  const copy = await savedCopy(page);
  // A spot by the pond the rules accept, nearest the pond's middle.
  let spot: { x: number; y: number } | null = null;
  let best = Infinity;
  for (let y = w.pond.y - 10; y <= w.pond.y + 10; y++) {
    for (let x = w.pond.x - 10; x <= w.pond.x + 10; x++) {
      if (placementError(copy, 'duck_house', x, y) !== null) continue;
      const d = (x - w.pond.x) ** 2 + (y - w.pond.y) ** 2;
      if (d < best) {
        best = d;
        spot = { x, y };
      }
    }
  }
  expect(spot, 'somewhere on the bank for a duck house').not.toBeNull();
  await pickBuilding(page, 'duck_house');
  // Shown above the build menu, which on a phone opens along the bottom.
  await tapMap(page, await showAt(page, { x: spot!.x + 0.5, y: spot!.y + 0.5 }, 9));
  // Built at the level of the village's age.
  const built = defNow(copy, 'duck_house');
  await expect.poll(() => page.evaluate(({ x, y }) =>
    (window as GameWindow).meadowmere!.state.buildings.find((b) => b.x === x && b.y === y)?.kind, spot!)).toBe(built.kind);
  await putToolAway(page);

  // Eggs after a while; tap the house and collect them.
  const p = built.produce!;
  await page.evaluate((s) => (window as GameWindow).meadowmere!.advance(s), p.seconds / slowestProduceRate(p.boost) + 1);
  const collected = await page.evaluate(() => (window as GameWindow).meadowmere!.state.stats.collected);
  // A tap on a house with eggs waiting gathers them (or opens it, with a Collect button).
  await tapMap(page, await lookAt(page, spot!.x + 0.5, spot!.y + 0.5));
  const collect = page.locator('#panel [data-act="collect"], #bubble [data-bubble="collect"]');
  if (await collect.first().isVisible().catch(() => false)) await collect.first().tap();
  await expect.poll(() => page.evaluate(() => (window as GameWindow).meadowmere!.state.stats.collected)).toBe(collected + 1);
});
