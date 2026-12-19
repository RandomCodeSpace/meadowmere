// Bridges and jetties: the only things that stand on water. Laid from the Decor
// tab across a pond, refused on dry land, and still there after a reload.

import { expect } from '@playwright/test';
import { BUILDINGS, MAP_H, MAP_W, type BuildingKind } from '../../src/sim/defs';
import { deserialize, serialize } from '../../src/sim/save';
import {
  buildingAt, insertBuilding, newGame, placementError, removeBuilding, tileIndex, xpForLevel, type GameState,
} from '../../src/sim/state';
import {
  SAVE_KEY, at, findSpot, openGame, pickBuilding, snapshot, tapMap, test, waitForGame, type GameWindow,
} from './helpers';

test.use({ serviceWorkers: 'block' });

interface Step {
  kind: BuildingKind;
  x: number;
  y: number;
}

/**
 * A valley with a pond five or seven tiles across somewhere, its two shore
 * tiles cleared of wild trees, and the pieces that cross it there: a jetty
 * from each shore as needed and a bridge between. Worked out with the game's
 * own rules, so the test names no positions.
 */
function crossing(): { state: GameState; steps: Step[] } {
  for (let seed = 20261220; seed < 20261260; seed++) {
    const state = newGame(seed);
    state.level = 10;
    state.xp = xpForLevel(10);
    state.coins = 5000;
    // All the land bought, so the ponds can be built on.
    state.owned.fill(1);
    for (let x = 1; x < MAP_W - 1; x++) {
      for (let t = 1; t < MAP_H - 1; t++) {
        const wet = (y: number): boolean => state.water[tileIndex(x, y)] === 1;
        if (!wet(t) || wet(t - 1)) continue;
        let b = t;
        while (b + 1 < MAP_H && wet(b + 1)) b++;
        const length = b - t + 1;
        if ((length !== 5 && length !== 7) || b + 1 >= MAP_H) continue;
        // Clear the shore at both ends (setting the scene, not the action under test).
        for (const y of [t - 1, b + 1]) {
          const there = buildingAt(state, x, y);
          if (there && there.id < state.wildBelow) removeBuilding(state, there.id);
        }
        const steps: Step[] = [{ kind: 'jetty', x, y: t - 1 }];
        if (length === 7) steps.push({ kind: 'jetty', x, y: b - 1 });
        steps.push({ kind: 'bridge', x, y: t + 2 });
        // Check the whole plan, in order, on a copy before using it.
        const copy = deserialize(JSON.parse(JSON.stringify(serialize(state, 0))))!;
        let ok = true;
        for (const step of steps) {
          if (placementError(copy, step.kind, step.x, step.y) !== null) {
            ok = false;
            break;
          }
          insertBuilding(copy, step.kind, step.x, step.y);
        }
        if (ok) return { state, steps };
      }
    }
  }
  throw new Error('no pond to cross in any valley tried');
}

/** Moves the camera over tile (x, y) of a piece's footprint centre and taps it there. */
async function tapPiece(page: Parameters<typeof tapMap>[0], step: Step): Promise<void> {
  const def = BUILDINGS[step.kind];
  const cx = step.x + def.w / 2;
  const cy = step.y + def.h / 2;
  const p = await page.evaluate(({ cx, cy }) => {
    const r = (window as GameWindow).meadowmere!.renderer as unknown as {
      view: { x: number; z: number; span: number }; applyView(): void;
      groundToScreen(x: number, y: number): { x: number; y: number };
    };
    r.view.x = cx;
    r.view.z = cy;
    r.view.span = 12;
    r.applyView();
    const q = r.groundToScreen(cx, cy);
    const rect = document.getElementById('game')!.getBoundingClientRect();
    return { x: q.x + rect.left, y: q.y + rect.top };
  }, { cx, cy });
  await tapMap(page, p);
}

test('lay a jetty and a bridge across a pond from the Decor tab; dry land is refused; both stay after a reload', async ({ page }) => {
  const { state, steps } = crossing();
  const save = serialize(state, Date.now());
  await page.addInitScript(({ key, save }) => {
    if (sessionStorage.getItem('e2e.seeded')) return;
    sessionStorage.setItem('e2e.seeded', '1');
    localStorage.setItem(key, JSON.stringify(save));
  }, { key: SAVE_KEY, save });
  await openGame(page);

  // ---- A jetty on dry ground is refused, with a reason ----
  await pickBuilding(page, 'jetty', 'decor');
  const dry = await findSpot(page, BUILDINGS.jetty.w, BUILDINGS.jetty.h);
  const before = await snapshot(page);
  await tapMap(page, dry.centres[0]!);
  await expect(page.locator('#toasts')).toContainText(/across the water/i);
  expect((await snapshot(page)).buildings).toHaveLength(before.buildings.length);

  // ---- Across the pond: jetty, (jetty,) bridge ----
  for (const step of steps) {
    await pickBuilding(page, step.kind, 'decor');
    await tapPiece(page, step);
    await expect.poll(async () => at(await snapshot(page), step.x, step.y)?.kind, `${step.kind} at ${step.x},${step.y}`)
      .toBe(step.kind);
  }
  const laid = await snapshot(page);
  expect(laid.coins).toBe(before.coins - steps.reduce((sum, s) => sum + BUILDINGS[s.kind].cost, 0));

  // ---- Reload: still across the water ----
  await page.evaluate(() => (window as GameWindow).meadowmere!.save());
  await page.reload();
  await waitForGame(page);
  const restored = await snapshot(page);
  for (const step of steps) expect(at(restored, step.x, step.y)?.kind, step.kind).toBe(step.kind);
});
