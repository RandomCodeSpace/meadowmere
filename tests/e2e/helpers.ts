// Shared pieces of the end-to-end tests: the page's game handle, a fixture that
// fails a test on any console error, a compact snapshot of the game state, and
// the gestures the tests play with.
//
// The game's numbers and layout are changing under these tests, so they never
// hard-code prices, positions or sizes: they read them from the game's own data
// (src/sim) and the page, and find free ground and its screen position at run time.

import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { MAP_H, MAP_W, type BuildingKind, type CropKind } from '../../src/sim/defs';
import { QUESTS } from '../../src/sim/quests';
import { deserialize } from '../../src/sim/save';
import type { GameState } from '../../src/sim/state';

export const SAVE_KEY = 'meadowmere.save.v1';

/** What the page exposes as `window.meadowmere` (the running Game in src/main.ts). */
export interface GameHandle {
  state: GameState;
  advance(seconds: number): void;
  save(): void;
  renderer: { groundToScreen(x: number, y: number, height?: number): { x: number; y: number } };
  /** Page position (what a finger touches) of a ground point; follows the stage's turn on an upright screen. */
  pagePoint(x: number, y: number, height?: number): { x: number; y: number };
}
export type GameWindow = Window & { meadowmere?: GameHandle };

export interface Snapshot {
  seed: number;
  time: number;
  coins: number;
  food: number;
  storage: number;
  housing: number;
  population: number;
  quest: number;
  level: number;
  xp: number;
  stats: GameState['stats'];
  buildings: {
    id: number; kind: BuildingKind; x: number; y: number; crop: CropKind | null; plantedAt: number; batchStart: number;
  }[];
}

/** Fails the test on any console error or uncaught exception, from load to finish. */
export const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
    });
    page.on('pageerror', (error) => errors.push(`uncaught: ${error.message}`));
    await use(errors);
    expect(errors, 'console errors or uncaught exceptions on the page').toEqual([]);
  }, { auto: true }],
});

export async function openGame(page: Page): Promise<void> {
  await page.goto('/');
  await waitForGame(page);
}

/** Waits for the loading screen to go and the game to be running. */
export async function waitForGame(page: Page): Promise<void> {
  await page.locator('#loading').waitFor({ state: 'detached', timeout: 60_000 });
  await page.waitForFunction(() => !!(window as GameWindow).meadowmere);
}

export function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    return {
      seed: s.seed, time: s.time, coins: s.coins, food: s.food, storage: s.storage, housing: s.housing,
      population: s.population, quest: s.quest, level: s.level, xp: s.xp, stats: { ...s.stats },
      buildings: s.buildings.map((b) => ({
        id: b.id, kind: b.kind, x: b.x, y: b.y, crop: b.crop?.kind ?? null, plantedAt: b.crop?.plantedAt ?? 0,
        batchStart: b.batchStart,
      })),
    };
  });
}

/**
 * The game as the page would save it right now, rebuilt here with the game's own
 * loader. Used as an oracle: run the game's own rules on it and compare.
 */
export async function savedCopy(page: Page): Promise<GameState> {
  const raw = await page.evaluate((key) => {
    (window as GameWindow).meadowmere!.save();
    return localStorage.getItem(key);
  }, SAVE_KEY);
  const state = deserialize(JSON.parse(raw!));
  expect(state, 'the page wrote a save the game can read').not.toBeNull();
  return state!;
}

/** Sets values on the running game's state (setting up a situation, never the action under test). */
export async function setState(page: Page, values: Partial<Pick<GameState, 'coins' | 'level' | 'xp' | 'food'>>): Promise<void> {
  await page.evaluate((v) => Object.assign((window as GameWindow).meadowmere!.state, v), values);
}

export const ofKind = (s: Snapshot, kind: BuildingKind): Snapshot['buildings'] => s.buildings.filter((b) => b.kind === kind);
export const at = (s: Snapshot, x: number, y: number): Snapshot['buildings'][number] | undefined =>
  s.buildings.find((b) => b.x === x && b.y === y);
export const layout = (s: Snapshot): string[] =>
  s.buildings.map((b) => `${b.id}:${b.kind}@${b.x},${b.y}:${b.crop ?? '-'}`).sort();

/** Coins paid out by goals completed between two snapshots. */
export function questRewards(before: Snapshot, after: Snapshot): number {
  let total = 0;
  for (let i = before.quest; i < after.quest; i++) total += QUESTS[i]!.reward;
  return total;
}

/**
 * Coins after an action that changed them by `delta`. Goal rewards are added in.
 * With nobody living in the village there are no taxes, so the sum is exact;
 * otherwise taxes can only add to it.
 */
export function expectCoins(before: Snapshot, after: Snapshot, delta: number): void {
  const expected = before.coins + delta + questRewards(before, after);
  if (before.population === 0 && after.population === 0) expect(after.coins).toBe(expected);
  else expect(after.coins).toBeGreaterThanOrEqual(expected);
}

export interface Piece {
  w: number;
  h: number;
}

export interface Placed {
  /** Tile of the corner with the smallest x and y. */
  x: number;
  y: number;
  /** Viewport (CSS pixel) position of the ground at the piece's centre. */
  centre: { x: number; y: number };
}

/**
 * Finds free, dry ground near the town hall for `pieces`, side by side along x
 * with their top edges in line, whose screen positions (and the ground around
 * them) land on the map itself, not under the interface.
 */
export async function findRow(page: Page, pieces: Piece[]): Promise<Placed[]> {
  const row = await page.evaluate(({ pieces, mapW, mapH }) => {
    const game = (window as GameWindow).meadowmere!;
    const s = game.state;
    const canvas = document.getElementById('game')!;
    const stage = document.getElementById('stage')!;
    // On a phone the menus open as a column at the right of the (landscape)
    // stage: keep the row out of where they will be, not only where they are.
    const menus = stage.clientHeight <= 540 ? 340 : 0;
    const onMap = (gx: number, gy: number): { x: number; y: number } | null => {
      if (game.renderer.groundToScreen(gx, gy).x > stage.clientWidth - menus) return null;
      const { x, y } = game.pagePoint(gx, gy);
      // Keep clear of the screen edges, and make sure nothing covers the spot.
      if (x < 24 || y < 24 || x > innerWidth - 24 || y > innerHeight - 24) return null;
      return document.elementFromPoint(x, y) === canvas ? { x, y } : null;
    };
    const hall = s.buildings.find((b) => b.kind.startsWith('townhall'))!;
    const width = pieces.reduce((sum, p) => sum + p.w, 0);
    const height = Math.max(...pieces.map((p) => p.h));
    for (let r = 1; r < 12; r++) {
      for (let y = hall.y - r; y <= hall.y + r; y++) {
        for (let x = hall.x - r; x <= hall.x + r; x++) {
          if (Math.max(Math.abs(x - hall.x), Math.abs(y - hall.y)) !== r) continue;
          if (x < 0 || y < 0 || x + width > mapW || y + height > mapH) continue;
          let free = true;
          // One spare tile all round, so pieces never touch something already there.
          for (let ty = y - 1; ty <= y + height && free; ty++) {
            for (let tx = x - 1; tx <= x + width && free; tx++) {
              if (tx < 0 || ty < 0 || tx >= mapW || ty >= mapH) continue;
              const i = ty * mapW + tx;
              if (s.grid[i] || s.water[i]) free = false;
            }
          }
          if (!free) continue;
          const placed: { x: number; y: number; centre: { x: number; y: number } }[] = [];
          let px = x;
          for (const p of pieces) {
            const centre = onMap(px + p.w / 2, y + p.h / 2);
            if (!centre) break;
            placed.push({ x: px, y, centre });
            px += p.w;
          }
          // Also the ground just around the row, where a slide starts or passes.
          const around = [onMap(x - 0.5, y + height + 0.5), onMap(x + width / 2, y + 1)];
          if (placed.length === pieces.length && around.every(Boolean)) return placed;
        }
      }
    }
    return null;
  }, { pieces, mapW: MAP_W, mapH: MAP_H });
  expect(row, `free ground for ${pieces.map((p) => `${p.w}×${p.h}`).join(' + ')} near the town hall`).not.toBeNull();
  return row!;
}

/** Free ground for `count` pieces of `w`×`h` in a row along x. */
export async function findSpot(page: Page, w: number, h: number, count = 1): Promise<{ x: number; y: number; centres: Placed['centre'][] }> {
  const row = await findRow(page, Array.from({ length: count }, () => ({ w, h })));
  return { x: row[0]!.x, y: row[0]!.y, centres: row.map((p) => p.centre) };
}

/** Fails unless the map (not some piece of the interface) is what a finger at `p` would touch. */
export async function expectMapAt(page: Page, p: { x: number; y: number }): Promise<void> {
  const under = await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return el?.id === 'game' ? null : el ? el.outerHTML.slice(0, 120) : 'nothing';
  }, p);
  expect(under, `the map, not the interface, is under the finger at ${Math.round(p.x)},${Math.round(p.y)}`).toBeNull();
}

/** Presses at `from`, slides through `to` in small steps and lifts there (mouse: Playwright has no touch drag). */
export async function slide(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 12): Promise<void> {
  await expectMapAt(page, from);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

/** A real one-finger tap on the map, through the touchscreen. */
export async function tapMap(page: Page, p: { x: number; y: number }): Promise<void> {
  await expectMapAt(page, p);
  await page.touchscreen.tap(p.x, p.y);
}

export async function tapTool(page: Page, tool: 'build' | 'seed' | 'remove'): Promise<Locator> {
  const button = page.locator(`#toolbar [data-tool="${tool}"]`);
  await button.tap();
  return button;
}

/** Turns the active tool off (tapping the active tool again does that). */
export async function putToolAway(page: Page): Promise<void> {
  const active = page.locator('#toolbar [data-tool].active');
  if (await active.count()) await active.tap();
  await expect(page.locator('#toolbar [data-tool].active')).toHaveCount(0);
  await expect(page.locator('#palette')).toBeHidden();
}

/** Opens the Build menu on `kind`'s tab and picks its card. */
export async function pickBuilding(page: Page, kind: BuildingKind, category: string): Promise<Locator> {
  const build = page.locator('#toolbar [data-tool="build"]');
  if (!(await build.getAttribute('class'))?.includes('active')) await build.tap();
  await expect(page.locator('#palette')).toBeVisible();
  await page.locator(`#tabs [data-category="${category}"]`).tap();
  const card = page.locator(`#cards .card[data-kind="${kind}"]`);
  await card.tap();
  await expect(card).toHaveClass(/active/);
  await expect(card).not.toHaveClass(/locked/);
  return card;
}
