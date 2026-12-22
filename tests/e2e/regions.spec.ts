// End-to-end: the outer regions. Zoomed fully out the screen is all map, at
// every edge; a plot of a region is bought through its panel; a region
// workplace is built from the Wilds tab and gives what it makes.

import { expect, type Page } from '@playwright/test';
import { BUILDINGS, MAP_H, MAP_W, PLOT_SIZE, PLOTS_X, type BuildingKind } from '../../src/sim/defs';
import { slowestProduceRate } from '../../src/sim/seasons';
import { ringPriceFor, plotIndex, plotRect, regionAt } from '../../src/sim/state';
import { openGame, pickBuilding, showAt, tapMap, test, type GameWindow } from './helpers';
import { LANDMARK_VIEW, MOUNTAIN_VIEW, SPARE, borderReach } from '../../src/render/view';

test.use({ serviceWorkers: 'block' });

interface View { x: number; z: number; span: number }
type Handle = {
  state: { wildBelow: number };
  renderer: {
    view: View; applyView(): void; screenToGround(x: number, y: number): { x: number; y: number };
    pickBuilding(sx: number, sy: number, state: unknown): { building: { id: number } | null };
  };
  pagePoint(x: number, y: number, height?: number): { x: number; y: number };
  advance(seconds: number): void;
};

/** The map's ground under each corner of the game screen, in tile units. */
function corners(page: Page): Promise<{ x: number; y: number }[]> {
  return page.evaluate(() => {
    const game = (window as GameWindow).meadowmere as unknown as Handle;
    const canvas = document.getElementById('game')!;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    return [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => game.renderer.screenToGround(x!, y!));
  });
}

function setView(page: Page, view: Partial<View>): Promise<View> {
  return page.evaluate((v) => {
    const r = ((window as GameWindow).meadowmere as unknown as Handle).renderer;
    Object.assign(r.view, v);
    r.applyView();
    return { ...r.view };
  }, view);
}

test('zoomed fully out over the middle the screen just fits the map; pushed anywhere, it shows no further than the border past it', async ({ page }) => {
  await openGame(page);
  // Zoom out with the wheel (a pinch, as the game sees it), as far as it goes. Playwright has
  // no wheel on a phone, so the event is sent to the canvas the way the browser would.
  let span = 0;
  for (let i = 0; i < 40; i++) {
    await page.evaluate(() => {
      const canvas = document.getElementById('game')!;
      const r = canvas.getBoundingClientRect();
      canvas.dispatchEvent(new WheelEvent('wheel', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, deltaY: 400, cancelable: true }));
    });
    const now = await page.evaluate(() => ((window as GameWindow).meadowmere as unknown as Handle).renderer.view.span);
    if (now === span) break;
    span = now;
  }
  expect(span).toBeGreaterThan(20);
  // Over the middle of the map, the whole screen is the map.
  await setView(page, { x: MAP_W / 2, z: MAP_H / 2 });
  const inside = (p: { x: number; y: number }): boolean => p.x >= -0.01 && p.y >= -0.01 && p.x <= MAP_W + 0.01 && p.y <= MAP_H + 0.01;
  for (const c of await corners(page)) expect(inside(c), `corner at ${c.x.toFixed(2)}, ${c.y.toFixed(2)}`).toBe(true);
  // Pushed past each edge and corner of the map, the middle of the screen stops a little past the map's edge, where the
  // mountains (north and west) and the landmarks (south and east) stand. In the south and east the screen never shows
  // anything past the scenery that is drawn there (src/render/border.ts); behind the mountains is the sky.
  const border = borderReach(MAP_W, MAP_H);
  const near = (p: { x: number; y: number }): boolean =>
    p.x >= -border - MOUNTAIN_VIEW - 0.01 && p.y >= -border - MOUNTAIN_VIEW - 0.01 && p.x <= MAP_W + border + SPARE + 0.01 && p.y <= MAP_H + border + SPARE + 0.01;
  for (const [x, z] of [[-99, MAP_H / 2], [MAP_W + 99, MAP_H / 2], [MAP_W / 2, -99], [MAP_W / 2, MAP_H + 99], [-99, -99], [MAP_W + 99, MAP_H + 99]]) {
    for (const s of [999, 14, 5]) {
      const v = await setView(page, { x, z, span: s });
      expect(v.x).toBe(Math.min(MAP_W + LANDMARK_VIEW, Math.max(-MOUNTAIN_VIEW, x!)));
      expect(v.z).toBe(Math.min(MAP_H + LANDMARK_VIEW, Math.max(-MOUNTAIN_VIEW, z!)));
      for (const c of await corners(page)) expect(near(c), `view ${x},${z} span ${s}: ${c.x.toFixed(2)}, ${c.y.toFixed(2)}`).toBe(true);
    }
  }
  // At the widest, a corner of the screen touches the map's edge: it shows all it can.
  await setView(page, { x: MAP_W / 2, z: MAP_H / 2, span: 999 });
  const touched = (await corners(page)).some((c) => Math.min(c.x, c.y, MAP_W - c.x, MAP_H - c.y) < 0.05);
  expect(touched).toBe(true);
});

/** Owns every plot from the middle straight down to the one before the forest, and returns the forest plot below them. */
async function roadToForest(page: Page): Promise<number> {
  const col = Math.floor(MAP_W / 2 / PLOT_SIZE);
  const rows = MAP_H / PLOT_SIZE;
  const forest = plotIndex(col, rows - 1);
  const owned: number[] = [];
  for (let row = 0; row < rows - 1; row++) owned.push(plotIndex(col, row));
  await page.evaluate(({ owned }) => {
    const s = (window as GameWindow).meadowmere!.state;
    for (const p of owned) s.owned[p] = 1;
    s.level = 10;
    s.coins = 200_000;
    s.wood = 500;
    // The forest opens to a village (see ERAS): raise the hall that far.
    s.buildings.find((b) => b.kind === 'townhall')!.kind = 'townhall_2';
    s.rev++;
  }, { owned: owned.filter((p) => { const r = plotRect(p); return r.y >= MAP_H / 2 - PLOT_SIZE; }) });
  return forest;
}

/** Free dry ground for a `w`×`h` building inside `plot`, all in its region, shown on the map near the middle of the screen. */
async function freeIn(page: Page, plot: number, kind: BuildingKind): Promise<{ x: number; y: number; at: { x: number; y: number } }> {
  const def = BUILDINGS[kind];
  const r = plotRect(plot);
  const { grid, water } = await page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    return { grid: Array.from(s.grid), water: Array.from(s.water) };
  });
  for (let y = r.y + 1; y + def.h < r.y + r.h - 1; y++) {
    for (let x = r.x + 1; x + def.w < r.x + r.w - 1; x++) {
      let ok = true;
      for (let dy = 0; dy < def.h && ok; dy++) {
        for (let dx = 0; dx < def.w && ok; dx++) {
          const i = (y + dy) * MAP_W + x + dx;
          if (grid[i] || water[i] || regionAt(x + dx, y + dy) !== def.region) ok = false;
        }
      }
      if (!ok) continue;
      // Near the map's edge the view cannot bring ground up to the middle above the
      // menus; it can to the corner beside them, as a player would see it.
      const tries = [[14, 0.62, 0.7], [14, 0.06, 1.05], [22, 0.06, 1.05], [22, 0.94, 1.05]] as const;
      for (const [span, fx, fy] of tries) {
        const at = await showAt(page, { x: x + def.w / 2, y: y + def.h / 2 }, span, { fx, fy });
        const clear = await page.evaluate(({ x, y }) => {
          const stage = document.getElementById('stage')!;
          const el = document.elementFromPoint(x, y);
          // Upright the stage is turned a quarter: its bottom is the page's left.
          const upright = innerHeight > innerWidth;
          const sx = upright ? y : x;
          const sy = upright ? stage.clientHeight - x : y;
          // Clear of the menu (open now) and of the screen's edges.
          if (el?.id !== 'game' || sy <= 24 || sy >= stage.clientHeight - 24) return false;
          // Not behind a building either: a tap there means the building whose roof shows, not the ground.
          const game = (window as GameWindow).meadowmere as unknown as Handle;
          const { building } = game.renderer.pickBuilding(sx, sy, game.state);
          return !building || building.id < game.state.wildBelow;
        }, at);
        if (clear) return { x, y, at };
      }
    }
  }
  // A thick forest can leave no free ground at all on some seeds: clear the
  // wild trees off the first dry stretch of the region, as a player would.
  for (let y = r.y + 1; y + def.h < r.y + r.h - 1; y++) {
    for (let x = r.x + 1; x + def.w < r.x + r.w - 1; x++) {
      const cells: number[] = [];
      let dry = true;
      for (let dy = 0; dy < def.h && dry; dy++) {
        for (let dx = 0; dx < def.w && dry; dx++) {
          const i = (y + dy) * MAP_W + x + dx;
          if (water[i] || regionAt(x + dx, y + dy) !== def.region) dry = false;
          cells.push(i);
        }
      }
      if (!dry) continue;
      const cleared = await page.evaluate((cells) => {
        const game = (window as GameWindow).meadowmere! as unknown as {
          state: { grid: ArrayLike<number>; buildings: { id: number }[] }; remove(b: unknown): void;
        };
        for (const i of cells) {
          const id = game.state.grid[i];
          if (id) game.remove(game.state.buildings.find((b) => b.id === id) ?? null);
        }
        return cells.every((i) => !game.state.grid[i]);
      }, cells);
      if (!cleared) continue;
      await setView(page, { x: x + def.w / 2, z: y + def.h / 2, span: 14 });
      const at = await page.evaluate(({ x, y }) => ((window as GameWindow).meadowmere as unknown as Handle).pagePoint(x, y), { x: x + def.w / 2, y: y + def.h / 2 });
      return { x, y, at };
    }
  }
  throw new Error(`no free ground for ${kind} in plot ${plot}`);
}

test('buy a plot of the forest, build a forager\'s hut there from the Wilds tab, and collect what it makes', async ({ page }) => {
  await openGame(page);
  const plot = await roadToForest(page);
  expect(plot % PLOTS_X).toBe(Math.floor(MAP_W / 2 / PLOT_SIZE));

  // Tap the forest's wild land: its panel names the region and offers it.
  const r = plotRect(plot);
  const mid = { x: r.x + r.w / 2, y: r.y + 3.5 };
  await setView(page, { x: mid.x, z: mid.y, span: 16 });
  const point = await page.evaluate(({ x, y }) => ((window as GameWindow).meadowmere as unknown as Handle).pagePoint(x, y), mid);
  await tapMap(page, point);
  const panel = page.locator('#panel');
  await expect(panel.locator('h2')).toContainText('Southern Forest');
  // The first plot of the outer ring: ring plots have prices of their own.
  const buy = panel.locator('[data-act="buy"]');
  await expect(buy).toHaveAttribute('data-price', String(ringPriceFor(0)));
  await buy.tap();
  await expect(page.locator('#toasts')).toContainText('The land is yours');
  expect(await page.evaluate((p) => (window as GameWindow).meadowmere!.state.owned[p], plot)).toBe(1);

  // Wild berries there can be picked now.
  expect(await page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    return s.buildings.some((b) => b.kind === 'berry_bush');
  })).toBe(true);

  // A forager's hut from the Wilds tab, on free forest ground.
  await pickBuilding(page, 'forager_hut');
  await expect(page.locator('#palette .note').getByRole('img', { name: 'Only in the Southern Forest' })).toBeVisible();
  const spot = await freeIn(page, plot, 'forager_hut');
  await tapMap(page, spot.at);
  const hut = await page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    const b = s.buildings.find((b) => b.kind === 'forager_hut');
    return b ? { id: b.id, x: b.x, y: b.y } : null;
  });
  expect(hut).not.toBeNull();
  expect([hut!.x, hut!.y]).toEqual([spot.x, spot.y]);
  await page.locator('#palette .close').tap();
  await expect(page.locator('#palette')).toBeHidden();

  // It makes mushrooms: wait for a batch, tap the hut, collect.
  await page.evaluate((s) => ((window as GameWindow).meadowmere as unknown as Handle).advance(s), BUILDINGS.forager_hut.produce!.seconds / slowestProduceRate(BUILDINGS.forager_hut.produce!.boost) + 1);
  const before = await page.evaluate(() => (window as GameWindow).meadowmere!.state.stats.collected);
  // Forest trees right around the hut can stand between it and the camera,
  // and a tap picks what is nearest the finger: clear the hut's surroundings
  // first, as a player tidying the forest would, so the tap lands on the hut.
  await page.evaluate(({ x0, y0, hutX, hutY }) => {
    const game = (window as GameWindow).meadowmere! as unknown as {
      state: { buildings: { id: number; kind: string; x: number; y: number }[] };
      remove(b: unknown): void;
    };
    for (const b of [...game.state.buildings]) {
      if (b.x === hutX && b.y === hutY) continue;
      if (b.x >= x0 && b.x <= x0 + 6 && b.y >= y0 && b.y <= y0 + 6) game.remove(b);
    }
  }, { x0: spot.x - 2, y0: spot.y - 2, hutX: spot.x, hutY: spot.y });
  await setView(page, { x: spot.x + 1, z: spot.y + 1, span: 14 });
  const at = await page.evaluate(({ x, y }) => ((window as GameWindow).meadowmere as unknown as Handle).pagePoint(x, y, 0.5), { x: spot.x + 1, y: spot.y + 1 });
  // A tap on a workplace with a batch waiting collects it, as with a pen.
  await tapMap(page, at);
  await expect.poll(() => page.evaluate(() => (window as GameWindow).meadowmere!.state.stats.collected))
    .toBe(before + 1);

  // A quarry is refused outside the hills, with a message naming them.
  await setView(page, { x: spot.x + 1, z: spot.y - 3, span: 14 });
  await pickBuilding(page, 'quarry');
  const free = await freeIn(page, plot, 'forager_hut');
  await tapMap(page, free.at);
  await expect(page.locator('#toasts')).toContainText('Northern Hills');
  expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.buildings.some((b) => b.kind === 'quarry'))).toBe(false);
});
