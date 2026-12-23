// Finding the way: the village map, the list of upgrades that goes to the
// building, double taps, and what a finger on a roof opens. Coordinates are
// worked out from the page at run time, for the phone held either way.

import { expect, type Locator, type Page } from '@playwright/test';
import { BUILDINGS, ERAS, MAP_W, PLOTS_X, PLOT_SIZE } from '../../src/sim/defs';
import { serialize } from '../../src/sim/save';
import {
  TOWNHALL_X, TOWNHALL_Y, insertBuilding, newGame, refreshCapacity, xpForLevel, type Building, type GameState,
} from '../../src/sim/state';
import { SAVE_KEY, openGame, test, thumbSrc, type GameWindow, revealCard } from './helpers';

test.use({ serviceWorkers: 'block' });

interface View { x: number; z: number; span: number }
type Game = GameWindow['meadowmere'] & {
  renderer: { view: View; applyView(): void; screenToGround(x: number, y: number): { x: number; y: number } };
  selected: Building | null;
  selectedPlot: number | null;
};

const view = (page: Page): Promise<View> => page.evaluate(() => ({ ...((window as GameWindow).meadowmere as unknown as Game).renderer.view }));
const settled = (page: Page): Promise<unknown> => page.waitForFunction(() => !(window as GameWindow).meadowmere!.glide);
const selected = (page: Page): Promise<number> => page.evaluate(() => ((window as GameWindow).meadowmere as unknown as Game).selected?.id ?? 0);

/** Opens a village built for the test. */
async function openVillage(page: Page, fill: (s: GameState) => void): Promise<void> {
  const s = newGame(1234);
  s.level = 6;
  s.xp = xpForLevel(6);
  s.quest = 12;
  fill(s);
  refreshCapacity(s);
  await page.addInitScript(({ key, save }) => localStorage.setItem(key, JSON.stringify(save)), { key: SAVE_KEY, save: serialize(s, Date.now()) });
  await openGame(page);
}

/** Lays a building, clearing what grows wild there. */
function put(s: GameState, kind: Building['kind'], x: number, y: number): Building {
  const def = BUILDINGS[kind];
  for (const b of [...s.buildings]) {
    if (b.x < x + def.w && b.x + BUILDINGS[b.kind].w > x && b.y < y + def.h && b.y + BUILDINGS[b.kind].h > y) {
      s.buildings.splice(s.buildings.indexOf(b), 1);
      s.byId.delete(b.id);
      s.grid[b.y * MAP_W + b.x] = 0;
    }
  }
  return insertBuilding(s, kind, x, y);
}

/** Opens the map: the camera flies up, and the pins come out once it is there. */
async function openMap(page: Page): Promise<Locator> {
  await page.locator('#btn-town').tap();
  const map = page.getByRole('dialog', { name: 'Village map' });
  await expect(map).toHaveClass(/here/);
  return map;
}

/** Where ground point (x, y) shows on the stage, as fractions of it. */
const shownAt = (page: Page, x: number, y: number): Promise<{ x: number; y: number }> => page.evaluate(({ x, y }) => {
  const stage = document.getElementById('stage')!;
  const p = (window as GameWindow).meadowmere!.renderer.groundToScreen(x, y);
  return { x: p.x / stage.clientWidth, y: p.y / stage.clientHeight };
}, { x, y });

/** The zoom a flight down and two quick taps lead back to (`ZOOM_USUAL` in src/main.ts). A young village by the sea opens a little further away. */
const USUAL = 18;

test('the map flies up over the whole world, and a tap on it flies down there', async ({ page }) => {
  await openVillage(page, () => undefined);
  const start = await view(page);
  const map = await openMap(page);
  // Every side of the world in sight, and nothing in the way of the pins.
  for (const [x, y] of [[0, MAP_W / 2], [MAP_W, MAP_W / 2], [MAP_W / 2, 0], [MAP_W / 2, MAP_W]] as const) {
    const side = await shownAt(page, x, y);
    expect(Math.min(side.x, side.y)).toBeGreaterThan(0);
    expect(Math.max(side.x, side.y)).toBeLessThan(1);
  }
  await expect(page.locator('#toolbar')).toBeHidden();
  const boxes: { x: number; y: number; width: number; height: number }[] = [];
  for (const button of await map.locator('button:visible').all()) {
    expect(await button.getAttribute('aria-label')).toBeTruthy();
    const box = (await button.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    for (const other of boxes) {
      const apart = box.x >= other.x + other.width - 2 || other.x >= box.x + box.width - 2 || box.y >= other.y + other.height - 2 || other.y >= box.y + box.height - 2;
      expect(apart, 'no pin on top of another').toBe(true);
    }
    boxes.push(box);
  }
  for (const name of ['Hills', 'River', 'Forest', 'Road']) await expect(map).toContainText(name);

  // Bare ground far off the screen the game opens on.
  const there = await page.evaluate(() => (window as GameWindow).meadowmere!.pagePoint(60, 22));
  await page.touchscreen.tap(there.x, there.y);
  await expect(map).toBeHidden();
  await settled(page);
  expect((await view(page)).span).toBeCloseTo(USUAL, 1);
  const at = await shownAt(page, 60, 22);
  expect(at.x).toBeGreaterThan(0.15);
  expect(at.x).toBeLessThan(0.85);
  expect(at.y).toBeGreaterThan(0.15);
  expect(at.y).toBeLessThan(0.8);

  // Home again, one tap away on the map.
  await openMap(page);
  await map.getByRole('button', { name: 'Town hall' }).tap();
  await expect(map).toBeHidden();
  await settled(page);
  const home = await view(page);
  expect(home.x).toBeCloseTo(start.x, 1);
  expect(home.z).toBeCloseTo(start.z, 1);
  expect(home.span).toBeCloseTo(start.span, 1);
});

test('the map closes back to where the player was, and fingers do not move it', async ({ page }) => {
  await openVillage(page, () => undefined);
  await page.evaluate(() => {
    const r = ((window as GameWindow).meadowmere as unknown as Game).renderer;
    Object.assign(r.view, { x: 40, z: 60, span: 11 });
    r.applyView();
  });
  const start = await view(page);
  const map = await openMap(page);
  const up = await view(page);
  const from = await page.evaluate(() => (window as GameWindow).meadowmere!.pagePoint(30, 60));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 40, { steps: 5 });
  await page.mouse.up();
  await expect(map).toBeVisible();
  expect(await view(page)).toEqual(up);
  await map.getByRole('button', { name: 'Close' }).tap();
  await expect(map).toBeHidden();
  await settled(page);
  expect(await view(page)).toEqual(start);
  await expect(page.locator('#toolbar')).toBeVisible();
});

test('the map names what wants the player and goes there', async ({ page }) => {
  let home = 0;
  await openVillage(page, (s) => {
    s.coins = 50_000;
    s.time = 5000;
    const field = put(s, 'field', TOWNHALL_X - 6, TOWNHALL_Y + 6);
    field.crop = { kind: 'wheat', plantedAt: 0 };
    home = put(s, 'cottage', TOWNHALL_X + 7, TOWNHALL_Y - 6).id;
  });
  // The home has no water, work or shops; hold its mood down so the test does not wait for it to fall.
  await page.evaluate((id) => { (window as GameWindow).meadowmere!.state.byId.get(id)!.happiness = 20; }, home);
  const map = await openMap(page);
  await expect(map.getByRole('button', { name: 'Ready to collect' })).toBeVisible();
  await map.getByRole('button', { name: 'Ready to collect' }).tap();
  await settled(page);
  let at = await shownAt(page, TOWNHALL_X - 5, TOWNHALL_Y + 7);
  expect(Math.abs(at.x - 0.5)).toBeLessThan(0.3);

  await page.evaluate((id) => { (window as GameWindow).meadowmere!.state.byId.get(id)!.happiness = 20; }, home);
  await openMap(page);
  await map.getByRole('button', { name: 'Homes missing something' }).tap();
  await expect(page.locator('#panel')).toBeVisible();
  expect(await selected(page)).toBe(home);
  await settled(page);
  // Clear of its own panel.
  const clear = await page.evaluate((id) => {
    const g = (window as GameWindow).meadowmere!;
    const b = g.state.byId.get(id)!;
    const p = g.pagePoint(b.x + 2, b.y + 2);
    return document.elementFromPoint(p.x, p.y)?.id;
  }, home);
  expect(clear).toBe('game');

  await page.locator('#panel [data-act="close"]').first().tap();
  await openMap(page);
  await map.getByRole('button', { name: /Land for sale/ }).tap();
  await expect(page.locator('#panel [data-act="buy"]')).toBeVisible();
  await settled(page);
  const plot = await page.evaluate(() => ((window as GameWindow).meadowmere as unknown as Game).selectedPlot!);
  at = await shownAt(page, (plot % PLOTS_X + 0.5) * PLOT_SIZE, (Math.floor(plot / PLOTS_X) + 0.5) * PLOT_SIZE);
  expect(at.x).toBeGreaterThan(0.1);
  expect(at.x).toBeLessThan(0.9);
});

test('the hall counts what is behind, marks it on the map, and each tap on a group shows the next of them', async ({ page }) => {
  const ids: number[] = [];
  await openVillage(page, (s) => {
    s.coins = 50_000;
    s.wood = s.stone = 50;
    // A village, where buildings can be improved, with as many homes as the next hall asks for: all but two of them up to date.
    s.buildings.find((b) => b.kind === 'townhall')!.kind = ERAS[1]!.hall;
    for (let i = 2; i < ERAS[2]!.needs.homes; i++) put(s, 'cottage_2', TOWNHALL_X - 8 + (i % 6) * 3, TOWNHALL_Y + 8 + Math.floor(i / 6) * 3);
    ids.push(put(s, 'cottage', TOWNHALL_X - 8, TOWNHALL_Y).id, put(s, 'cottage', TOWNHALL_X + 8, TOWNHALL_Y + 3).id);
  });
  const panel = page.locator('#panel');
  const marks = (): Promise<number> => page.evaluate(() => {
    const r = (window as GameWindow).meadowmere!.renderer as unknown as { icons: Map<string, { count: number }> };
    return r.icons.get('behind')!.count;
  });
  expect(await marks()).toBe(0);
  const seen: number[] = [];
  for (let i = 0; i < 3; i++) {
    if (await panel.isVisible()) await panel.locator('.close').tap();
    // Build says how many can be improved, and leads to the hall.
    await page.locator('#toolbar [data-tool="build"]').tap();
    await page.locator('#btn-upgrades').tap();
    const homes = panel.locator('[data-group="homes"]');
    await expect(homes).toHaveAttribute('aria-label', /^Homes: \d+ of \d+ up to date\. Show the next one$/);
    await expect.poll(marks).toBeGreaterThanOrEqual(2);
    await homes.tap();
    await expect(panel.locator('[data-act="upgrade"]')).toBeVisible();
    // The marks are the hall's own: another strip has none.
    await expect.poll(marks).toBe(0);
    await settled(page);
    seen.push(await selected(page));
  }
  // The two of them, then round again.
  expect(seen.slice(0, 2).sort()).toEqual(ids.sort());
  expect(seen[2]).toBe(seen[0]);
});

test('a tap on a roof opens that house, not what stands behind it, and never a tool beside the finger', async ({ page }) => {
  let front = 0;
  await openVillage(page, (s) => {
    const field = put(s, 'field', TOWNHALL_X - 5, TOWNHALL_Y + 5);
    field.crop = { kind: 'wheat', plantedAt: s.time };
    front = put(s, 'cottage', TOWNHALL_X - 3, TOWNHALL_Y + 7).id;
  });
  const roof = await page.evaluate((id) => {
    const g = (window as GameWindow).meadowmere!;
    const b = g.state.byId.get(id)!;
    return g.pagePoint(b.x + 1, b.y + 1, 1.3);
  }, front);
  await page.touchscreen.tap(roof.x, roof.y);
  await expect(page.locator('#panel')).toBeVisible();
  expect(await selected(page)).toBe(front);
  await page.locator('#panel [data-act="close"]').first().tap();

  // Just above the Build tool WebKit's click would snap to the button.
  const near = await page.locator('#toolbar [data-tool="build"]').evaluate((el) => {
    const turned = matchMedia('(orientation: portrait)').matches;
    const r = el.getBoundingClientRect();
    return turned ? { x: r.right + 6, y: r.top + r.height / 2 } : { x: r.left + r.width / 2, y: r.top - 6 };
  });
  await page.touchscreen.tap(near.x, near.y);
  await page.waitForTimeout(400);
  await expect(page.locator('#palette')).toBeHidden();
});

test('two quick taps come closer to that place and, from close by, go back out', async ({ page }) => {
  await openVillage(page, () => undefined);
  const before = await view(page);
  const point = await page.evaluate(() => {
    const stage = document.getElementById('stage')!;
    const g = (window as GameWindow).meadowmere as unknown as Game;
    const at = g.renderer.screenToGround(stage.clientWidth * 0.4, stage.clientHeight * 0.55);
    return { at, page: (window as GameWindow).meadowmere!.pagePoint(at.x, at.y) };
  });
  // On a slow machine more time can pass between two taps of the test than between those of a finger. They are then two
  // slow ones, which leave the view as it is, and the finger tries again.
  const twice = async (done: (span: number) => boolean): Promise<void> => {
    await expect(async () => {
      await page.waitForTimeout(700);
      await page.touchscreen.tap(point.page.x, point.page.y);
      await page.touchscreen.tap(point.page.x, point.page.y);
      await expect.poll(async () => done((await view(page)).span), { timeout: 3000 }).toBe(true);
    }).toPass({ timeout: 25_000 });
    await settled(page);
  };
  // The first touch of all starts the sound, which can hold a slow machine up: that one goes by itself.
  await page.touchscreen.tap(point.page.x, point.page.y);
  await twice((span) => Math.abs(span - before.span) > 0.001);
  const close = await view(page);
  expect(close.span).toBeLessThan(before.span * 0.7);
  const now = await page.evaluate(({ x, y }) => (window as GameWindow).meadowmere!.pagePoint(x, y), point.at);
  expect(Math.hypot(now.x - point.page.x, now.y - point.page.y)).toBeLessThan(2);
  await twice((span) => Math.abs(span - USUAL) < 0.05);

  // Two quick taps the game gets to late, after a busy moment, are still two quick taps; two slow ones are not.
  const late = (apart: number): Promise<void> => page.evaluate(async ({ x, y, apart }) => {
    const canvas = document.getElementById('game')!;
    canvas.setPointerCapture = () => undefined;
    const start = performance.now();
    for (const at of [start, start + apart]) {
      for (const type of ['pointerdown', 'pointerup']) {
        const e = new PointerEvent(type, { pointerId: 7, isPrimary: true, pointerType: 'touch', button: 0, clientX: x, clientY: y, bubbles: true });
        Object.defineProperty(e, 'timeStamp', { value: at });
        canvas.dispatchEvent(e);
      }
      await new Promise((done) => setTimeout(done, 400));
    }
  }, { ...point.page, apart });
  await late(600);
  expect((await view(page)).span).toBeCloseTo(USUAL, 1);
  await page.waitForTimeout(700);
  await late(120);
  await expect.poll(async () => (await view(page)).span).toBeLessThan(before.span * 0.7);
});

test('a sideways swipe moves the Build row, and Build opens again where it was left', async ({ page }) => {
  await openVillage(page, () => undefined);
  const build = page.locator('#toolbar [data-tool="build"]');
  await build.tap();
  await page.locator('#tabs [data-group="pretty"]').tap();
  /** How far the row is scrolled. */
  const scrolled = (): Promise<number> => page.locator('#cards').evaluate((el) => Math.abs(new DOMMatrix(getComputedStyle(el).transform).e));
  expect(await scrolled()).toBe(0);
  const picked = await page.locator('#cards .card.active').getAttribute('data-kind');
  const box = (await page.locator('#palette .view').boundingBox())!;
  const turned = page.viewportSize()!.height > page.viewportSize()!.width;
  const from = turned ? { x: box.x + box.width / 2, y: box.y + box.height * 0.8 } : { x: box.x + box.width * 0.8, y: box.y + box.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x - (turned ? 0 : 120), from.y - (turned ? 120 : 0), { steps: 6 });
  await page.waitForTimeout(120);
  await page.mouse.up();
  const left = await scrolled();
  expect(left).toBeGreaterThan(100);
  // The swipe moved the row and picked nothing.
  await expect(page.locator('#cards .card.active')).toHaveAttribute('data-kind', picked!);

  // The next card along, put away and opened again: the same group, card and place in the row.
  const next = page.locator('#cards .card').nth(5);
  await next.tap();
  const chosen = (await next.getAttribute('data-kind'))!;
  await page.locator('#palette .close').tap();
  await expect(page.locator('#palette')).toBeHidden();
  await build.tap();
  await expect(page.locator('#tabs .active')).toHaveAttribute('data-group', 'pretty');
  await expect(page.locator('#cards .card.active')).toHaveAttribute('data-kind', chosen);
  expect(Math.abs((await scrolled()) - left)).toBeLessThan(45);
});

test('picking the quarry shows the hills it goes in, and what is built stays clear of the menu', async ({ page }) => {
  await openVillage(page, (s) => {
    s.owned.fill(1);
    s.level = 10;
    s.xp = xpForLevel(10);
    s.coins = 1e6;
    s.wood = s.stone = 2000;
    s.buildings.find((b) => b.kind === 'townhall')!.kind = 'townhall_5';
    s.era = 4;
  });
  await page.locator('#toolbar [data-tool="build"]').tap();
  await page.locator('#tabs [data-group="work"]').tap();
  const card = page.locator('#cards .card[data-kind="quarry"]');
  await revealCard(page, card);
  // The card shows what this age builds: its picture and its price.
  await expect(card.locator('.pic')).toHaveAttribute('src', thumbSrc('quarry_a5'));
  await expect(card.locator('[data-part="coins"]')).toHaveText(BUILDINGS.quarry_5.cost.toLocaleString('en-US'));
  await card.tap();
  await settled(page);
  await expect.poll(async () => (await view(page)).z).toBeLessThan(26);

  // A cottage placed as low as a finger can reach above the menu.
  await page.locator('#tabs [data-group="homes"]').tap();
  await page.locator('#cards .card[data-kind="cottage"]').tap();
  const low = await page.evaluate(() => {
    const g = (window as GameWindow).meadowmere as unknown as Game;
    const stage = document.getElementById('stage')!;
    const menu = document.getElementById('palette')!;
    const top = menu.offsetTop + menu.querySelector<HTMLElement>('.over')!.offsetTop;
    const s = g.state;
    for (let x = 60; x < stage.clientWidth - 60; x += 12) {
      const at = g.renderer.screenToGround(x, top - 8);
      const c = { x: Math.round(at.x - 1), y: Math.round(at.y - 1) };
      let free = true;
      for (let v = 0; v < 2; v++) for (let u = 0; u < 2; u++) {
        const i = (c.y + v) * 96 + c.x + u;
        if (s.grid[i] || s.water[i]) free = false;
      }
      const page = g.pagePoint(at.x, at.y);
      if (free && document.elementFromPoint(page.x, page.y)?.id === 'game') return { ...c, page };
    }
    return null;
  });
  expect(low, 'free ground just above the menu').not.toBeNull();
  await page.touchscreen.tap(low!.page.x, low!.page.y);
  await expect.poll(() => page.evaluate(({ x, y }) => (window as GameWindow).meadowmere!.state.grid[y * 96 + x], low!)).not.toBe(0);
  await page.waitForTimeout(200);
  await settled(page);
  const foot = await page.evaluate(({ x, y }) => {
    const p = (window as GameWindow).meadowmere!.pagePoint(x + 1.9, y + 1.9);
    return document.elementFromPoint(p.x, p.y)?.id;
  }, low!);
  expect(foot).toBe('game');
});

test('sliding a building to the edge of the screen moves the map on', async ({ page }) => {
  await openVillage(page, (s) => { s.coins = 5000; });
  await page.locator('#toolbar [data-tool="build"]').tap();
  await page.locator('#cards .card[data-kind="cottage"]').tap();
  await settled(page);
  const before = await view(page);
  const at = (fx: number, fy: number): Promise<{ x: number; y: number }> => page.evaluate(({ fx, fy }) => {
    const stage = document.getElementById('stage')!;
    const g = (window as GameWindow).meadowmere as unknown as Game;
    const ground = g.renderer.screenToGround(stage.clientWidth * fx, stage.clientHeight * fy);
    return (window as GameWindow).meadowmere!.pagePoint(ground.x, ground.y);
  }, { fx, fy });
  const from = await at(0.6, 0.45);
  const edge = await at(0.985, 0.45);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(edge.x, edge.y, { steps: 8 });
  // To the right on the screen is towards larger x and smaller y.
  await expect.poll(async () => (await view(page)).x).toBeGreaterThan(before.x + 3);
  expect((await view(page)).z).toBeLessThan(before.z - 3);
  await page.mouse.move(from.x, from.y, { steps: 4 });
  await page.waitForTimeout(100);
  const stopped = await view(page);
  await page.waitForTimeout(400);
  expect(await view(page)).toEqual(stopped);
  await page.mouse.up();
});
