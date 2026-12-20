// The game is always landscape. On an upright screen (the phone held upright,
// or rotation lock on) the whole stage is turned a quarter clockwise, so the
// player turns the phone instead (src/ui/stage.ts). These checks run in both
// projects of playwright.config.ts: an upright iPhone (stage turned) and a
// sideways one (not turned). They make sure the picture, the interface and
// the fingers all agree, and that turning the phone mid-game keeps the map.

import { expect, type Page } from '@playwright/test';
import { BUILDINGS } from '../../src/sim/defs';
import { findSpot, openGame, tapMap, test, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

interface View { x: number; z: number; span: number }
type Renderer = { view: View; screenToGround(x: number, y: number): { x: number; y: number } };

const view = (page: Page): Promise<View> => page.evaluate(() => {
  const v = ((window as GameWindow).meadowmere!.renderer as unknown as Renderer).view;
  return { x: v.x, z: v.z, span: v.span };
});

const pagePoint = (page: Page, g: { x: number; y: number }): Promise<{ x: number; y: number }> =>
  page.evaluate(({ x, y }) => (window as GameWindow).meadowmere!.pagePoint(x, y), g);

/** The stage's layout size, where it lands on the page, and the canvas's drawing buffer. */
const measure = (page: Page): Promise<{
  stageW: number; stageH: number; page: { x: number; y: number; w: number; h: number }; bufferWide: boolean; canvasW: number;
}> => page.evaluate(() => {
  const stage = document.getElementById('stage')!;
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const r = stage.getBoundingClientRect();
  return {
    stageW: stage.clientWidth, stageH: stage.clientHeight,
    page: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
    bufferWide: canvas.width > canvas.height, canvasW: canvas.clientWidth,
  };
});

test('the stage is landscape either way up, and turning the phone keeps the map where it was', async ({ page }) => {
  await openGame(page);
  const first = page.viewportSize()!;
  const upright = first.height > first.width;

  const check = async (vp: { width: number; height: number }): Promise<void> => {
    const m = await measure(page);
    // Laid out landscape: the long side across.
    expect(m.stageW).toBeGreaterThan(m.stageH);
    expect(m.bufferWide).toBe(true);
    expect(m.canvasW).toBe(m.stageW);
    // Turned or not, it covers the page exactly.
    expect(m.page).toEqual({ x: 0, y: 0, w: vp.width, h: vp.height });
    expect(m.stageW).toBe(Math.max(vp.width, vp.height));
    // Every toolbar button is fully on the page.
    for (const button of await page.locator('#toolbar [data-tool]').all()) {
      const box = (await button.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
      expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
    }
  };
  await check(first);
  // An upright page shows the stage turned: its interface runs down the page.
  const bar = (await page.locator('#top .stats').boundingBox())!;
  if (upright) expect(bar.height).toBeGreaterThan(bar.width);
  else expect(bar.width).toBeGreaterThan(bar.height);

  // Turn the phone (or switch rotation lock): same view, laid out again, no reload.
  const before = await view(page);
  await page.evaluate(() => { (window as unknown as { notReloaded: boolean }).notReloaded = true; });
  const turned = { width: first.height, height: first.width };
  await page.setViewportSize(turned);
  await expect.poll(async () => (await measure(page)).page).toEqual({ x: 0, y: 0, w: turned.width, h: turned.height });
  await check(turned);
  expect(await view(page)).toEqual(before);
  expect(await page.evaluate(() => (window as unknown as { notReloaded?: boolean }).notReloaded)).toBe(true);

  // And the toolbar answers where it is drawn now.
  const build = page.locator('#toolbar [data-tool="build"]');
  await build.tap();
  await expect(build).toHaveClass(/active/);
  await expect(page.locator('#cards .card').first()).toBeInViewport();
  await build.tap();
  await expect(build).not.toHaveClass(/active/);
});

test('a page position and the stage position the browser draws it at agree', async ({ page }) => {
  await openGame(page);
  // Put a marker on the stage where the renderer draws a ground point, and ask
  // the browser where that marker is on the page: the game's own mapping
  // (used for every finger) must say the same.
  const results = await page.evaluate(() => {
    const game = (window as GameWindow).meadowmere!;
    const renderer = game.renderer as unknown as Renderer & { groundToScreen(x: number, y: number): { x: number; y: number } };
    const stage = document.getElementById('stage')!;
    const marker = document.createElement('div');
    marker.style.cssText = 'position:absolute;width:10px;height:10px;margin:-5px 0 0 -5px;pointer-events:none';
    document.getElementById('ui')!.append(marker);
    const out: { expected: { x: number; y: number }; drawn: { x: number; y: number } }[] = [];
    for (const [fx, fy] of [[0.15, 0.2], [0.8, 0.25], [0.3, 0.85], [0.5, 0.5]] as const) {
      const g = renderer.screenToGround(stage.clientWidth * fx!, stage.clientHeight * fy!);
      const s = renderer.groundToScreen(g.x, g.y);
      marker.style.left = `${s.x}px`;
      marker.style.top = `${s.y}px`;
      const r = marker.getBoundingClientRect();
      out.push({ expected: game.pagePoint(g.x, g.y), drawn: { x: r.x + r.width / 2, y: r.y + r.height / 2 } });
    }
    marker.remove();
    return out;
  });
  for (const { expected, drawn } of results) {
    expect(Math.abs(expected.x - drawn.x)).toBeLessThan(0.6);
    expect(Math.abs(expected.y - drawn.y)).toBeLessThan(0.6);
  }
});

test('panning, zooming and taps land where the finger is', async ({ page }) => {
  await openGame(page);
  const spot = await findSpot(page, BUILDINGS.field.w, BUILDINGS.field.h);
  const ground = { x: spot.x + BUILDINGS.field.w / 2, y: spot.y + BUILDINGS.field.h / 2 };
  const start = spot.centres[0]!;
  expect(await pagePoint(page, ground)).toEqual(start);

  // ---- Pan: the ground under the finger follows it ----
  const move = { x: 36, y: -28 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + move.x, start.y + move.y, { steps: 8 });
  // Rest before lifting, so the map does not glide on.
  await page.waitForTimeout(150);
  await page.mouse.up();
  const panned = await pagePoint(page, ground);
  expect(Math.abs(panned.x - (start.x + move.x))).toBeLessThan(2);
  expect(Math.abs(panned.y - (start.y + move.y))).toBeLessThan(2);

  // ---- Zoom: the point under the pointer stays put ----
  // A pinch anchors the same way, but Playwright has no second finger, and
  // mobile WebKit has no mouse wheel: the wheel event is sent to the canvas.
  const spanBefore = (await view(page)).span;
  await page.evaluate(({ x, y }) => {
    document.getElementById('game')!.dispatchEvent(new WheelEvent('wheel', { clientX: x, clientY: y, deltaY: -240, cancelable: true }));
  }, panned);
  await expect.poll(async () => (await view(page)).span).toBeLessThan(spanBefore);
  const zoomed = await pagePoint(page, ground);
  expect(Math.abs(zoomed.x - panned.x)).toBeLessThan(1.5);
  expect(Math.abs(zoomed.y - panned.y)).toBeLessThan(1.5);

  // ---- Tap a building: the town hall's order board opens, and leads to the hall ----
  const hall = await page.evaluate(() => {
    const b = (window as GameWindow).meadowmere!.state.buildings.find((x) => x.kind.startsWith('townhall'))!;
    return { x: b.x + 1.5, y: b.y + 1.5 };
  });
  await tapMap(page, await pagePoint(page, hall));
  const sheet = page.locator('#sheet');
  await expect(sheet.locator('h2')).toHaveText('📋 Order board');
  await sheet.locator('[data-act="show-hall"]').tap();
  await expect(sheet).toBeHidden();
  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  await panel.locator('[data-act="close"]').tap();
  await expect(panel).toBeHidden();

  // ---- Every menu opens and closes where it is drawn ----
  for (const tool of ['build', 'seed', 'remove'] as const) {
    const button = page.locator(`#toolbar [data-tool="${tool}"]`);
    await button.tap();
    await expect(button).toHaveClass(/active/);
    if (tool !== 'remove') await expect(page.locator('#palette')).toBeInViewport();
    await button.tap();
    await expect(button).not.toHaveClass(/active/);
  }
  await page.locator('#btn-settings').tap();
  await expect(sheet.locator('h2')).toHaveText('Settings');
  await expect(sheet.locator('#sheet-card')).toBeInViewport({ ratio: 1 });
  await sheet.locator('[data-act="close"]').tap();
  await expect(sheet).toBeHidden();
});

test('installed on the home screen, the game covers the whole screen, not the page iOS shortens by the status bar', async ({ page }) => {
  // iOS gives an installed game with a see-through status bar a page shorter
  // than the screen by the bar's height; act that out, then check the stage
  // reaches the screen's far edge either way up.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { get: () => true });
    const short = Math.min(innerWidth, innerHeight);
    const long = Math.max(innerWidth, innerHeight) + 59;
    Object.defineProperty(screen, 'width', { get: () => short });
    Object.defineProperty(screen, 'height', { get: () => long });
  });
  await openGame(page);
  const size = await page.evaluate(() => {
    const r = document.getElementById('stage')!.getBoundingClientRect();
    const upright = innerHeight > innerWidth;
    return { bottom: Math.round(r.bottom), right: Math.round(r.right), upright,
      long: Math.max(screen.width, screen.height), short: Math.min(screen.width, screen.height) };
  });
  if (size.upright) expect(size.bottom).toBe(size.long);
  else expect(size.right).toBe(size.long);
});

test('when the page changes size without a resize event, the picture follows instead of stretching', async ({ page }) => {
  // On an installed iPhone the turn can be reported before the page has its
  // new size. Change the page's size with no resize event and check that the
  // drawing buffer takes the canvas's new shape.
  await openGame(page);
  const shape = await page.evaluate(async () => {
    const canvas = document.getElementById('game') as HTMLCanvasElement;
    const body = document.body;
    body.style.right = body.style.bottom = 'auto';
    body.style.width = Math.round(innerWidth * 0.7) + 'px';
    body.style.height = Math.round(innerHeight * 0.9) + 'px';
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { css: canvas.clientWidth / canvas.clientHeight, buffer: canvas.width / canvas.height };
  });
  expect(Math.abs(shape.css - shape.buffer)).toBeLessThan(0.02);
});
