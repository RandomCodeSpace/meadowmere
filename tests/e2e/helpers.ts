// Shared pieces of the end-to-end tests: the page's game handle, a fixture that
// fails a test on any console error, a compact snapshot of the game state, and
// the gestures the tests play with.
//
// The game's numbers and layout are changing under these tests, so they never
// hard-code prices, positions or sizes: they read them from the game's own data
// (src/sim) and the page, and find free ground and its screen position at run time.

import { NEWEST_CHANGE } from '../../src/ui/changelog';
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { groupOf } from '../../src/sim/categories';
import { MAP_H, MAP_W, PLOT_SIZE, PLOTS_X, improveSeconds, type BuildingKind, type CropKind } from '../../src/sim/defs';
import { QUESTS } from '../../src/sim/quests';
import { deserialize } from '../../src/sim/save';
import type { GameState } from '../../src/sim/state';

export const SAVE_KEY = 'meadowmere.save.v1';

/** What the page exposes as `window.meadowmere` (the running Game in src/main.ts). */
export interface GameHandle {
  state: GameState;
  glide: unknown;
  advance(seconds: number): void;
  save(): void;
  renderer: { groundToScreen(x: number, y: number, height?: number): { x: number; y: number }; shipPlaces(state: GameState): { x: number; y: number }[] };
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
    // Tests start from saves of their own: mark the latest "What's new" as read so
    // its note does not cover the game (tests/e2e/whatsnew.spec.ts checks the note).
    await page.addInitScript((id) => {
      try {
        if (!localStorage.getItem('meadowmere.whatsnew.seen')) localStorage.setItem('meadowmere.whatsnew.seen', id);
      } catch { /* No storage. */ }
    }, NEWEST_CHANGE);
    await use(errors);
    expect(errors, 'console errors or uncaught exceptions on the page').toEqual([]);
  }, { auto: true }],
});

export async function openGame(page: Page): Promise<void> {
  await page.goto('/');
  await waitForGame(page);
}

/**
 * Waits for the loading screen to go and the game to be running. A new village
 * shows its buttons only as they come to mean something (tests/e2e/hello.spec.ts
 * checks that); the other tests have them all from the start, unless `quiet`.
 */
export async function waitForGame(page: Page, quiet = false): Promise<void> {
  await page.locator('#loading').waitFor({ state: 'detached', timeout: 60_000 });
  await page.waitForFunction(() => !!(window as GameWindow).meadowmere);
  if (!quiet) await page.evaluate(() => (window as unknown as { meadowmere: { hud: { quiet: { end(): void } } } }).meadowmere.hud.quiet.end());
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
export async function setState(page: Page, values: Partial<Pick<GameState, 'coins' | 'level' | 'xp' | 'food' | 'wood' | 'stone'>>): Promise<void> {
  await page.evaluate((v) => Object.assign((window as GameWindow).meadowmere!.state, v), values);
}

/** Makes the hamlet a village, the first age in which buildings can be improved, without the celebration and as if it had been paid for. */
export async function becomeVillage(page: Page): Promise<void> {
  await page.evaluate((paid) => {
    const { state } = (window as GameWindow).meadowmere!;
    state.goalsPaid.push(...paid.filter((id) => !state.goalsPaid.includes(id)));
    state.buildings.find((b) => b.kind === 'townhall')!.kind = 'townhall_2';
    state.era = 1;
    state.rev++;
  }, QUESTS.filter((q) => q.era === 1).map((q) => q.id));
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

/** Lets the improvement just started on the building at (x, y) finish, and checks what it became. */
export async function finishWork(page: Page, x: number, y: number, to: BuildingKind): Promise<void> {
  await page.evaluate((s) => (window as GameWindow).meadowmere!.advance(s), improveSeconds(to) + 1);
  await expect.poll(async () => at(await snapshot(page), x, y)?.kind).toBe(to);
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
  // A glide would move the ground after we aim the camera, also one the guide is only about to start.
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !(window as GameWindow).meadowmere!.glide);
  const row = await page.evaluate(({ pieces, mapW, mapH, plotSize, plotsX }) => {
    const game = (window as GameWindow).meadowmere!;
    const s = game.state;
    const canvas = document.getElementById('game')!;
    const stage = document.getElementById('stage')!;
    const r = game.renderer as unknown as {
      view: { x: number; z: number; span: number }; applyView(): void; screenToGround(x: number, y: number): { x: number; y: number };
    };
    // On a phone a menu is a strip along the bottom of the (landscape) stage,
    // with names and pictures standing over it, and the level and goal stand at the
    // top left: keep the row out of where they will be, not only where they
    // are. As a player would, the map is moved to show each row tried there.
    const phone = stage.clientHeight <= 540;
    const band = phone ? stage.clientHeight - 170 : stage.clientHeight;
    const width = pieces.reduce((sum, p) => sum + p.w, 0);
    if (phone) {
      // Long rows run diagonally. Zoom out enough to keep both ends below the resource buttons.
      r.view.span = Math.max(r.view.span, 20, width * 2.2);
      r.applyView();
    }
    const hall = s.buildings.find((b) => b.kind.startsWith('townhall'))!;
    let hallAt = { x: -999, y: -999 };
    const onMap = (gx: number, gy: number): { x: number; y: number } | null => {
      const at = game.renderer.groundToScreen(gx, gy);
      if (phone) {
        if (at.y > band - 8 || (at.x < stage.clientWidth * 0.5 && at.y < 180)) return null;
        // Not behind the town hall, whose roof stands up over the ground beyond it.
        if (Math.abs(at.x - hallAt.x) < 60 && at.y < hallAt.y + 10 && at.y > hallAt.y - 110) return null;
      }
      const { x, y } = game.pagePoint(gx, gy);
      // Keep clear of the screen edges, and make sure nothing covers the spot.
      if (x < 24 || y < 24 || x > innerWidth - 24 || y > innerHeight - 24) return null;
      return document.elementFromPoint(x, y) === canvas ? { x, y } : null;
    };
    const height = Math.max(...pieces.map((p) => p.h));
    for (let d = 1; d < 12; d++) {
      for (let y = hall.y - d; y <= hall.y + d; y++) {
        for (let x = hall.x - d; x <= hall.x + d; x++) {
          if (Math.max(Math.abs(x - hall.x), Math.abs(y - hall.y)) !== d) continue;
          if (x < 0 || y < 0 || x + width > mapW || y + height > mapH) continue;
          let free = true;
          // One spare tile all round, so pieces never touch something already there.
          for (let ty = y - 1; ty <= y + height && free; ty++) {
            for (let tx = x - 1; tx <= x + width && free; tx++) {
              if (tx < 0 || ty < 0 || tx >= mapW || ty >= mapH) continue;
              const i = ty * mapW + tx;
              if (s.grid[i] || s.water[i]) free = false;
              else if (ty >= y && ty < y + height && tx >= x && tx < x + width
                && !s.owned[Math.floor(ty / plotSize) * plotsX + Math.floor(tx / plotSize)]) free = false;
            }
          }
          if (!free) continue;
          // The placement hand and its text can now receive taps. Try another
          // camera position if either covers the intended patch of ground.
          for (const fraction of phone ? [0.72, 0.81, 0.63] : [0.72]) {
            if (phone) {
              // Show the row's middle in the band above the menus, right of the goal.
              const want = r.screenToGround(stage.clientWidth * fraction, band * 0.70);
              r.view.x += x + width / 2 - want.x;
              r.view.z += y + height / 2 - want.y;
              r.applyView();
              (game as unknown as { guide: { frame(): void } }).guide.frame();
              hallAt = game.renderer.groundToScreen(hall.x + 1.5, hall.y + 1.5);
            }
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
    }
    return null;
  }, { pieces, mapW: MAP_W, mapH: MAP_H, plotSize: PLOT_SIZE, plotsX: PLOTS_X });
  expect(row, `free ground for ${pieces.map((p) => `${p.w}×${p.h}`).join(' + ')} near the town hall`).not.toBeNull();
  return row!;
}

/**
 * Moves the map to show a ground point where a finger can reach it with a menu
 * open: the middle of the screen, or on a phone (menus along the bottom half)
 * the band above them, by default right of the goal (`where` in fractions of the
 * stage's width and of the band's height). Returns its page position.
 */
export async function showAt(
  page: Page, at: { x: number; y: number }, span: number, where = { fx: 0.62, fy: 0.7 },
): Promise<{ x: number; y: number }> {
  // The game looks at the open menus a few times a second to let the view go further down the map.
  await page.waitForTimeout(250);
  await page.waitForFunction(() => !(window as GameWindow).meadowmere!.glide);
  return page.evaluate(({ at, span, where }) => {
    const game = (window as GameWindow).meadowmere!;
    const r = game.renderer as unknown as {
      view: { x: number; z: number; span: number }; applyView(): void; screenToGround(x: number, y: number): { x: number; y: number };
    };
    const stage = document.getElementById('stage')!;
    r.view.x = at.x;
    r.view.z = at.y;
    r.view.span = span;
    r.applyView();
    if (stage.clientHeight <= 540) {
      const want = r.screenToGround(stage.clientWidth * where.fx, (stage.clientHeight - 235) * where.fy);
      r.view.x += at.x - want.x;
      r.view.z += at.y - want.y;
      r.applyView();
    }
    return game.pagePoint(at.x, at.y);
  }, { at, span, where });
}

/** Where a found spot is on the page now: the guide may have glided the map since it was found. */
export async function centreNow(page: Page, spot: Placed, piece: Piece): Promise<{ x: number; y: number }> {
  await page.waitForFunction(() => !(window as GameWindow).meadowmere!.glide);
  return page.evaluate(({ x, y }) => (window as GameWindow).meadowmere!.pagePoint(x, y), { x: spot.x + piece.w / 2, y: spot.y + piece.h / 2 });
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

/** Opens Build or Plant. The tools make room for an open strip, so that is closed first, as a player does. */
export async function tapTool(page: Page, tool: 'build' | 'seed'): Promise<Locator> {
  await closeStrip(page);
  await page.locator(`#toolbar [data-tool="${tool}"]`).tap();
  const menu = page.locator('#palette');
  await expect(menu).toBeVisible();
  await expect(menu).toHaveAttribute('aria-label', tool === 'build' ? 'Build' : 'Plant');
  return menu;
}

/** Closes the open strip, if any, with its close button; the tools are back then. */
export async function closeStrip(page: Page): Promise<void> {
  const close = page.locator('.strip:not([hidden]) .close');
  if (await close.count()) await close.tap();
  await expect(page.locator('#toolbar')).toBeVisible();
}

/** Asks for help with the goal: a tap on its flag, and Go in the strip that opens (a new player's flag helps at once). */
export async function askGoal(page: Page): Promise<void> {
  await closeStrip(page);
  await page.locator('#quest').tap();
  const go = page.locator('#panel [data-wish="goal"]');
  if (await go.isVisible()) await go.tap();
}

/** Opens one of the groups of Settings. */
export async function openSettings(page: Page, tab: 'play' | 'looks' | 'village' | 'cloud' = 'play'): Promise<Locator> {
  await page.locator('#btn-settings').tap();
  const panel = page.locator('#panel[data-view="settings"]');
  await expect(panel).toBeVisible();
  await panel.locator(`[data-tab="${tab}"]`).tap();
  await expect(panel.locator(`[data-tab="${tab}"]`)).toHaveAttribute('aria-pressed', 'true');
  return panel;
}

/** Says yes to a question; the strip takes no yes in its first moment, against a double tap. */
export async function sayYes(page: Page): Promise<void> {
  const yes = page.locator('#panel[data-view="confirm"] [data-act="yes"]');
  await expect(yes).toBeVisible();
  await page.waitForTimeout(400);
  await yes.tap();
  await expect(yes).toBeHidden();
}

/** Puts Build or Plant away. */
export async function putToolAway(page: Page): Promise<void> {
  if (await page.locator('#palette').isVisible()) await page.locator('#palette .close').tap();
  await expect(page.locator('#palette')).toBeHidden();
  await expect(page.locator('#toolbar [data-tool="build"]')).toBeVisible();
}

/** Drags the open strip's row sideways by `by` stage pixels (to the left with a positive number), and lets it rest. */
export async function dragRow(page: Page, by: number): Promise<void> {
  const box = (await page.locator('.strip:not([hidden]) .view').boundingBox())!;
  const turned = page.viewportSize()!.height > page.viewportSize()!.width;
  const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const step = (d: number): { x: number; y: number } => (turned ? { x: mid.x, y: mid.y + d } : { x: mid.x + d, y: mid.y });
  const from = step(by / 2);
  const to = step(-by / 2);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  // Rest before lifting, so the row does not run on.
  await page.waitForTimeout(100);
  await page.mouse.up();
}

/** Drags the open strip's row until `card` shows whole, as a finger would. */
export async function revealCard(page: Page, card: Locator): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const by = await card.evaluate((el) => {
      const turned = matchMedia('(orientation: portrait)').matches;
      const side = (r: DOMRect): [number, number] => (turned ? [r.top, r.bottom] : [r.left, r.right]);
      const [left, right] = side(el.getBoundingClientRect());
      const [from, to] = side(el.closest('.strip')!.querySelector('.view')!.getBoundingClientRect());
      const most = (to - from) * 0.8;
      if (left < from - 1) return Math.max(-most, left - from - 40);
      if (right > to + 1) return Math.min(most, right - to + 40);
      return 0;
    });
    if (!by) return;
    // A finger has to move a little before the row follows it.
    await dragRow(page, Math.abs(by) < 12 ? Math.sign(by) * 12 : by);
  }
  throw new Error('the card never came into sight');
}

/** Opens the Build menu on `kind`'s group and picks its card. */
export async function pickBuilding(page: Page, kind: BuildingKind): Promise<Locator> {
  const menu = page.locator('#palette');
  if (!(await menu.isVisible()) || (await menu.getAttribute('aria-label')) !== 'Build') await tapTool(page, 'build');
  const tab = page.locator(`#tabs [data-group="${groupOf(kind).id}"]`);
  await tab.tap();
  await expect(tab).toHaveClass(/active/);
  const card = page.locator(`#cards .card[data-kind="${kind}"]`);
  await revealCard(page, card);
  await card.tap();
  await expect(card).toHaveClass(/active/);
  await expect(card).not.toHaveClass(/locked/);
  return card;
}

/** Opens the Plant menu and picks `crop`'s card. */
export async function pickCrop(page: Page, crop: CropKind): Promise<Locator> {
  const menu = page.locator('#palette');
  if (!(await menu.isVisible()) || (await menu.getAttribute('aria-label')) !== 'Plant') await tapTool(page, 'seed');
  const card = page.locator(`#cards .card[data-crop="${crop}"]`);
  await revealCard(page, card);
  await card.tap();
  await expect(card).toHaveClass(/active/);
  await expect(card).not.toHaveClass(/locked/);
  return card;
}

/** The coins a card's price tag shows. */
export const shownPrice = async (card: Locator): Promise<number> => Number(await card.locator('[data-part="coins"] b').textContent());

/** Matches a shipped thumbnail URL for `key`, with or without its build content hash. */
export const thumbSrc = (key: string): RegExp =>
  new RegExp(`thumbs/${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\.[0-9a-f]{8})?\\.png$`);
