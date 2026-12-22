// The map's edges and corners can be brought to the middle of the screen,
// clear of the interface, zoomed in and fully zoomed out; past the edge lies
// scenery that is not part of the game (src/render/border.ts), so a tap there
// changes nothing. Runs in both projects: upright (stage turned) and sideways.

import { expect, type Page } from '@playwright/test';
import { MAP_H, MAP_W } from '../../src/sim/defs';
import { expectMapAt, openGame, snapshot, test, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

interface View { x: number; z: number; span: number }
type Game = {
  renderer: { view: View };
  pagePoint(x: number, y: number): { x: number; y: number };
  setPaused(paused: boolean): void;
};
const view = (page: Page): Promise<View> => page.evaluate(() => {
  const v = ((window as GameWindow).meadowmere as unknown as Game).renderer.view;
  return { x: v.x, z: v.z, span: v.span };
});

/** Page position of a ground point, and of the middle of the screen. */
const points = (page: Page, g: { x: number; y: number }): Promise<{ at: { x: number; y: number }; middle: { x: number; y: number } }> =>
  page.evaluate(({ x, y }) => {
    const m = (window as GameWindow).meadowmere as unknown as Game;
    const v = m.renderer.view;
    return { at: m.pagePoint(x, y), middle: m.pagePoint(v.x, v.z) };
  }, g);

/**
 * A drag with the mouse, by way of a point well off to the side (so even a
 * short one is a drag, not a tap), that rests before it lets go so the map
 * does not glide on.
 */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await expectMapAt(page, from);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 30, { steps: 5 });
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.waitForTimeout(140);
  await page.mouse.up();
}

/** Drags the map until the ground point `g` is in the middle of the screen. */
async function bring(page: Page, g: { x: number; y: number }): Promise<void> {
  const size = page.viewportSize()!;
  const step = Math.min(size.width, size.height) * 0.3;
  for (let i = 0; i < 40; i++) {
    const { at, middle } = await points(page, g);
    const dx = middle.x - at.x;
    const dy = middle.y - at.y;
    const length = Math.hypot(dx, dy);
    if (length < 1.5) return;
    const k = Math.min(1, step / length);
    await drag(page, middle, { x: middle.x + dx * k, y: middle.y + dy * k });
  }
}

/** Corner tiles, and the middle tile of every side. */
const TARGETS: [string, number, number][] = [
  ['north-west corner', 0.5, 0.5], ['north-east corner', MAP_W - 0.5, 0.5],
  ['south-east corner', MAP_W - 0.5, MAP_H - 0.5], ['south-west corner', 0.5, MAP_H - 0.5],
  ['middle of the north edge', MAP_W / 2 + 0.5, 0.5], ['middle of the east edge', MAP_W - 0.5, MAP_H / 2 + 0.5],
  ['middle of the south edge', MAP_W / 2 + 0.5, MAP_H - 0.5], ['middle of the west edge', 0.5, MAP_H / 2 + 0.5],
];

test('every corner and the middle of every side can be brought to the middle of the screen, zoomed in or out', async ({ page }) => {
  test.setTimeout(180_000);
  await openGame(page);
  for (const zoom of ['in', 'out'] as const) {
    if (zoom === 'out') {
      // The wheel out until the view goes no wider (mobile WebKit has no mouse
      // wheel, so the wheel event is sent to the canvas, as stage.spec.ts does).
      let span = -1;
      for (let i = 0; i < 60 && span !== (await view(page)).span; i++) {
        span = (await view(page)).span;
        await page.evaluate(() => {
          const canvas = document.getElementById('game')!;
          const r = canvas.getBoundingClientRect();
          canvas.dispatchEvent(new WheelEvent('wheel', { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, deltaY: 600, cancelable: true }));
        });
        await page.waitForTimeout(30);
      }
    }
    const span = (await view(page)).span;
    // Fully out, the screen is far wider than up close.
    if (zoom === 'out') expect(span).toBeGreaterThan(25);
    for (const [name, x, y] of TARGETS) {
      await bring(page, { x, y });
      const { at, middle } = await points(page, { x, y });
      expect(Math.hypot(at.x - middle.x, at.y - middle.y), `${name}, zoomed ${zoom}`).toBeLessThan(2);
      // The tile is on screen, and the map (not the interface) is under it.
      await expectMapAt(page, at);
      expect((await view(page)).span, `zoom kept for ${name}`).toBeCloseTo(span, 6);
    }
  }
});

test('a tap past the map\'s edge changes nothing in the game', async ({ page }) => {
  await openGame(page);
  await bring(page, { x: 0.5, y: 0.5 });
  await page.evaluate(() => ((window as GameWindow).meadowmere as unknown as Game).setPaused(true));
  const before = await snapshot(page);
  for (const [x, y] of [[-5, 5], [5, -5], [-3, -1]] as [number, number][]) {
    const { at } = await points(page, { x, y });
    await expectMapAt(page, at);
    await page.touchscreen.tap(at.x, at.y);
    // A word on what lies there, and nothing selected or opened.
    await expect(page.locator('#bubble')).toHaveAttribute('data-kind', 'beyond');
    await expect(page.locator('#panel')).toBeHidden();
  }
  expect(await snapshot(page)).toEqual(before);
});
