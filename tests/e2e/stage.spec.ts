// The game is always landscape. On an upright screen (the phone held upright,
// or rotation lock on) the whole stage is turned a quarter clockwise, so the
// player turns the phone instead (src/ui/stage.ts). These checks run in both
// projects of playwright.config.ts: an upright iPhone (stage turned) and a
// sideways one (not turned). They make sure the picture, the interface and
// the fingers all agree, and that turning the phone mid-game keeps the map.

import { expect, type Page } from '@playwright/test';
import { kindsIn } from '../../src/sim/categories';
import { BUILDINGS, CATEGORIES, CROP_ORDER, GOODS } from '../../src/sim/defs';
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

test('the tool belt and corner buttons open water, goods, orders and return to town', async ({ page }) => {
  await openGame(page);
  const start = await view(page);
  await page.locator('#btn-water').tap();
  await expect(page.locator('#tabs .active')).toHaveAttribute('data-category', 'water');
  await page.locator('#btn-water').tap();
  await expect(page.locator('#palette')).toBeHidden();
  for (const [button, heading] of [['#btn-bag', 'Storehouse'], ['#btn-orders', 'Order board']] as const) {
    await page.locator(button).tap();
    await expect(page.locator('#sheet h2')).toContainText(heading);
    await page.locator('#sheet [data-act="close"]').first().tap();
  }
  await page.evaluate(() => {
    const renderer = (window as GameWindow).meadowmere!.renderer as unknown as Renderer;
    renderer.view.x += 4;
  });
  await page.locator('#btn-town').tap();
  expect(await view(page)).toEqual(start);
});

test('all goods fit together and selecting wood does not sell it', async ({ page }) => {
  await openGame(page);
  await page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    s.goods.wood = 12;
    s.goods.stone = 9;
    s.goods.wheat = s.goodsCapacity;
  });
  await page.locator('#btn-bag').tap();
  const book = page.locator('#sheet-card');
  await expect(book.locator('.slot:visible')).toHaveCount(GOODS.length);
  await expect(book.locator('.slot.material')).toHaveText(['Wood12/60', 'Stone9/60', 'Planks0/60']);
  await expect(book.locator('.slot.material .art:visible')).toHaveCount(3);
  await book.locator('[data-act="inspect"][data-good="wood"]').tap();
  await expect(book.locator('.sale')).toContainText('Wood · 12/');
  await expect(book.locator('[data-act="sell"][data-count="1"]')).toBeVisible();
  expect(await book.evaluate(el => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await book.locator('[data-act="show-fishbook"]').tap();
  const next = book.locator('[data-turn="1"]');
  if (await next.isVisible()) {
    await next.tap();
    await expect(book.locator('.page-turn b')).toHaveText(/^2 \//);
    await book.locator('[data-turn="-1"]').tap();
    await expect(book.locator('.page-turn b')).toHaveText(/^1 \//);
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
  await expect(sheet.locator('h2')).toHaveText('Order board');
  await expect(sheet).toBeVisible();
  await sheet.locator('[data-act="show-hall"]').tap();
  await expect(sheet).toBeHidden();
  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  await panel.locator('[data-act="close"]').tap();
  await expect(panel).toBeHidden();

  // ---- Every menu opens and closes where it is drawn ----
  for (const tool of ['build', 'seed'] as const) {
    const button = page.locator(`#toolbar [data-tool="${tool}"]`);
    await button.tap();
    await expect(button).toHaveClass(/active/);
    await expect(page.locator('#palette')).toBeInViewport();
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
  const first = page.viewportSize()!;
  await page.addInitScript(({ width, height }) => {
    Object.defineProperty(navigator, 'standalone', { get: () => true });
    const short = Math.min(width, height);
    const long = Math.max(width, height) + 62;
    Object.defineProperty(screen, 'width', { get: () => short });
    Object.defineProperty(screen, 'height', { get: () => long });
  }, first);
  await openGame(page);
  for (const size of [first, { width: first.height, height: first.width }, first]) {
    await page.setViewportSize(size);
    const w = Math.max(first.width, first.height) + 62;
    const h = Math.min(first.width, first.height);
    await expect.poll(async () => page.evaluate(() =>
      ['html', 'body', '#stage', '#game'].map(selector => {
        const r = document.querySelector(selector)!.getBoundingClientRect();
        return [Math.round(r.right), Math.round(r.bottom)];
      }))).toEqual(Array(4).fill(size.width > size.height ? [w, h] : [h, w]));
    const m = await measure(page);
    expect([m.stageW, m.stageH, m.bufferWide]).toEqual([w, h, true]);
    const settings = page.locator('#btn-settings');
    await expect(settings).toBeInViewport({ ratio: 1 });
    await settings.tap();
    await expect(page.locator('#sheet-card h2').first()).toHaveText('Settings');
    await page.locator('#sheet-card [data-act="close"]').tap();
  }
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

// Where the phone's own things sit over the page, roughly as an iPhone with a
// Dynamic Island reports them (Playwright cannot emulate safe areas). Upright,
// the island is at the top of the page and the home indicator at the bottom;
// sideways, the island side and the far side both keep clear, and the home
// indicator runs along the bottom.
const UPRIGHT_INSETS = { top: 62, right: 0, bottom: 34, left: 0 };
const SIDEWAYS_INSETS = { top: 0, right: 62, bottom: 21, left: 62 };

interface Box { name: string; left: number; top: number; right: number; bottom: number }

/** Stage rectangles (the landscape layout, turned or not) of the interface's pieces on show. */
const hudBoxes = (page: Page): Promise<{ w: number; h: number; boxes: Box[] }> => page.evaluate(() => {
  const stage = document.getElementById('stage')!;
  const turned = matchMedia('(orientation: portrait)').matches;
  const h = stage.clientHeight;
  const rect = (el: Element): Omit<Box, 'name'> => {
    const r = el.getBoundingClientRect();
    return turned
      ? { left: r.top, top: h - r.right, right: r.bottom, bottom: h - r.left }
      : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  };
  const boxes: Box[] = [];
  const add = (name: string, el: Element | null): void => {
    if (!el || (el as HTMLElement).closest('[hidden]')) return;
    const r = el.getBoundingClientRect();
    if (r.width && r.height) boxes.push({ name, ...rect(el) });
  };
  document.querySelectorAll('#top .stat').forEach((el, i) => add(`stat ${i}`, el));
  add('settings', document.getElementById('btn-settings'));
  add('level', document.getElementById('level'));
  add('upgrades', document.getElementById('btn-upgrades'));
  add('goal', document.getElementById('quest'));
  add('orders', document.getElementById('btn-orders'));
  add('town', document.getElementById('btn-town'));
  document.querySelectorAll<HTMLElement>('#toolbar button').forEach((el) => add(`tool ${el.dataset.tool ?? el.id}`, el));
  add('menu', document.getElementById('palette'));
  add('panel', document.getElementById('panel'));
  document.querySelectorAll('#toasts .toast').forEach((el, i) => add(`toast ${i}`, el));
  return { w: stage.clientWidth, h, boxes };
});

test('level, XP and weather share one row clear of Town Hall and the stats on a short phone', async ({ page }) => {
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize(width < height ? { width: 320, height: 568 } : { width: 568, height: 320 });
  await openGame(page);
  const { boxes } = await hudBoxes(page);
  const find = (name: string): Box => boxes.find((b) => b.name === name)!;
  const level = find('level');
  const hall = find('upgrades');
  expect(level.right).toBeLessThan(hall.left);
  expect(hall.right).toBeLessThan(find('stat 0').left);
  expect(Math.max(level.bottom, hall.bottom)).toBeLessThan(find('goal').top);
  const sky = page.locator('#sky');
  expect(await sky.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(sky.locator('.bar')).toBeVisible();
  await expect(sky.locator('.ico')).toBeVisible();
  // After the first levels the target joins the clock, leaving the second row free.
  await page.evaluate(() => { (window as GameWindow).meadowmere!.state.level = 3; });
  await expect(page.locator('#ui')).not.toHaveClass(/newbie/);
  const compact = (await hudBoxes(page)).boxes;
  const target = compact.find(b => b.name === 'goal')!;
  expect(target.top).toBeGreaterThanOrEqual(level.top);
  expect(target.bottom).toBeLessThanOrEqual(level.bottom);
  expect(target.right).toBeLessThan(compact.find(b => b.name === 'stat 0')!.left);
  await expect(page.locator('#quest .art').first()).toBeVisible();
  await page.locator('#btn-upgrades').tap();
  await expect(page.locator('#sheet')).toBeVisible();
});

test('the tools leave the centre free and share the bottom edge with menus inside the safe areas', async ({ page }) => {
  const upright = page.viewportSize()!.height > page.viewportSize()!.width;
  const inset = upright ? UPRIGHT_INSETS : SIDEWAYS_INSETS;
  await openGame(page);

  // The safe areas turn with the stage: upright, its left edge is the page's
  // top (the island) and its right edge the page's bottom (the home indicator).
  const mapping = await page.evaluate(() => {
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (!(rule instanceof CSSMediaRule) || !rule.conditionText.includes('portrait')) continue;
        for (const inner of rule.cssRules) {
          if (inner instanceof CSSStyleRule && inner.selectorText === ':root') {
            const v = (name: string): string => inner.style.getPropertyValue(name).replace(/\s+/g, '');
            return { top: v('--safe-top'), right: v('--safe-right'), bottom: v('--safe-bottom'), left: v('--safe-left') };
          }
        }
      }
    }
    return null;
  });
  expect(mapping).toEqual({
    top: 'env(safe-area-inset-right,0px)', right: 'env(safe-area-inset-bottom,0px)',
    bottom: 'env(safe-area-inset-left,0px)', left: 'env(safe-area-inset-top,0px)',
  });

  // Act out the phone's safe areas, in the stage's own directions as that turn gives them.
  const s = upright
    ? { top: inset.right, right: inset.bottom, bottom: inset.left, left: inset.top }
    : inset;
  await page.addStyleTag({ content: `:root, :root:root { --safe-top: ${s.top}px !important; --safe-right: ${s.right}px !important; --safe-bottom: ${s.bottom}px !important; --safe-left: ${s.left}px !important; }` });

  const check = async (what: string): Promise<Box[]> => {
    await page.waitForTimeout(350);
    const { w, h, boxes } = await hudBoxes(page);
    // Everything clear of the island, the notch and the home indicator.
    for (const b of boxes) {
      expect(b.left, `${what}: ${b.name} clear of the left safe area`).toBeGreaterThanOrEqual(s.left - 0.5);
      expect(b.right, `${what}: ${b.name} clear of the right safe area`).toBeLessThanOrEqual(w - s.right + 0.5);
      expect(b.top, `${what}: ${b.name} clear of the top safe area`).toBeGreaterThanOrEqual(s.top - 0.5);
      expect(b.bottom, `${what}: ${b.name} clear of the bottom safe area`).toBeLessThanOrEqual(h - s.bottom + 0.5);
    }
    // All four tools stay available, with the two primary actions under the right thumb.
    const tools = boxes.filter((b) => b.name.startsWith('tool '));
    expect(tools.map((b) => b.name)).toEqual(['tool build', 'tool seed', 'tool btn-water', 'tool btn-bag']);
    for (const t of tools) {
      expect(t.left).toBeGreaterThan(w / 2);
      expect(t.right - t.left).toBeGreaterThanOrEqual(44);
      expect(t.bottom - t.top, `${what}: ${t.name} big enough for a thumb`).toBeGreaterThanOrEqual(44);
    }
    expect(w - s.right - tools[0]!.right).toBeLessThanOrEqual(16);
    expect(h - s.bottom - tools[0]!.bottom).toBeLessThanOrEqual(16);
    // No two pieces on top of each other.
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5
          && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
        expect(overlap, `${what}: ${a.name} and ${b.name} overlap`).toBe(false);
      }
    }
    return boxes;
  };

  // A fresh village: the numbers labelled, the goal, the tools, and a message.
  await page.locator('#stat-coins').tap();
  await expect(page.locator('#toasts .toast')).toHaveCount(1);
  const fresh = await check('fresh');

  // A finger between two tools, or beside the row, reaches the map.
  const gaps = await page.evaluate(() => {
    const [a, b] = [...document.querySelectorAll('#toolbar [data-tool]')].map((el) => el.getBoundingClientRect());
    const turned = matchMedia('(orientation: portrait)').matches;
    // Halfway between the first two buttons, and well to the side of the row.
    const between = turned ? { x: a!.left + a!.width / 2, y: (a!.bottom + b!.top) / 2 } : { x: (a!.right + b!.left) / 2, y: a!.top + a!.height / 2 };
    const beside = turned ? { x: between.x, y: innerHeight / 2 } : { x: innerWidth / 2, y: between.y };
    return [between, beside].map((p) => document.elementFromPoint(p.x, p.y)?.id ?? null);
  });
  expect(gaps).toEqual(['game', 'game']);

  // The build menu opens next to the tools, with no second row of controls below it.
  await page.locator('#toolbar [data-tool="build"]').tap();
  await expect(page.locator('#palette')).toBeVisible();
  const building = await check('build menu');
  const menu = building.find((b) => b.name === 'menu')!;
  const tool = building.find((b) => b.name === 'tool build')!;
  expect(menu.bottom).toBe(tool.bottom);
  expect(menu.right).toBeLessThan(tool.left);
  // Low enough that most of the map's height shows above it.
  const { h } = await hudBoxes(page);
  expect(menu.top).toBeGreaterThan(h * 0.6);
  // Its visible cards sit in one row with no horizontal scroll.
  const rows = await page.evaluate(() => new Set([...document.querySelectorAll('#cards .card:not([hidden])')].map((c) => Math.round((c as HTMLElement).offsetTop))).size);
  expect(rows).toBe(1);
  await page.locator('#toolbar [data-tool="build"]').tap();

  // A building's details, the same way.
  await page.evaluate(() => {
    const game = (window as GameWindow).meadowmere! as unknown as { state: { buildings: { kind: string }[] }; select(b: unknown): void };
    game.select(game.state.buildings.find((b) => b.kind.startsWith('townhall')));
  });
  await expect(page.locator('#panel')).toBeVisible();
  const details = await check('building panel');
  const panel = details.find((b) => b.name === 'panel')!;
  expect(panel.bottom).toBe(tool.bottom);
  expect(panel.right).toBeLessThan(tool.left);
  expect(fresh.length).toBeGreaterThan(8);
});

test('the build menu shows every description whole: cut at a line with an ellipsis, and in full when tapped', async ({ page }) => {
  await openGame(page);
  await page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    s.level = 10;
    s.coins = 1e6;
  });
  await page.locator('#toolbar [data-tool="build"]').tap();
  await expect(page.locator('#palette')).toBeVisible();

  // The cottage's on the smallest screens does not fit beside the cards: the
  // last line it has room for ends in an ellipsis, and a tap shows all of it.
  const hint = page.locator('#palette .hint');
  await expect(hint).toContainText(BUILDINGS.cottage.desc.slice(0, 20));
  const cut = await hint.evaluate((el) => el.classList.contains('more'));
  if (cut) {
    await hint.tap();
    await expect(hint).toHaveClass(/open/);
    await expect(hint).toBeVisible();
    await hint.tap();
    await expect(hint).not.toHaveClass(/open/);
  }

  // Every building: measured in the stage's own layout, which turns with it.
  const problems = await page.evaluate(async () => {
    const game = (window as GameWindow).meadowmere! as unknown as { setTool(tool: { type: 'build'; kind: string }): void };
    const wait = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 20)));
    const out: string[] = [];
    const palette = document.getElementById('palette')!;
    for (const tab of [...document.querySelectorAll<HTMLElement>('#tabs [data-category]')].map((t) => t.dataset.category!)) {
      document.querySelector<HTMLElement>(`#tabs [data-category="${tab}"]`)!.click();
      await wait();
      for (const kind of [...document.querySelectorAll<HTMLElement>('#cards .card')].map((c) => c.dataset.kind!)) {
        game.setTool({ type: 'build', kind });
        await wait();
        const hint = palette.querySelector<HTMLElement>('.hint')!;
        const desc = hint.querySelector<HTMLElement>('.desc')!;
        const padding = parseFloat(getComputedStyle(hint).paddingBottom);
        // No line, or part of one, below what the hint shows.
        const end = desc.offsetTop - hint.offsetTop + desc.offsetHeight;
        if (end > hint.clientHeight - padding + 0.5) out.push(`${kind}: the description runs ${Math.round(end - hint.clientHeight + padding)} px past the bottom`);
        if (hint.scrollHeight > hint.clientHeight + 1) out.push(`${kind}: the hint is cut off`);
        if (!hint.classList.contains('more')) continue;
        // Cut short: a tap shows it all, inside the menu.
        hint.click();
        await wait();
        if (!hint.classList.contains('open')) out.push(`${kind}: a tap does not open the description`);
        if (hint.scrollHeight > hint.clientHeight + 1) out.push(`${kind}: the opened description does not fit`);
        if (desc.scrollHeight > desc.clientHeight + 1) out.push(`${kind}: the opened description is still cut`);
        if (hint.offsetLeft < 0 || hint.offsetTop < 0 || hint.offsetLeft + hint.offsetWidth > palette.clientWidth + 0.5
          || hint.offsetTop + hint.offsetHeight > palette.clientHeight + 0.5) out.push(`${kind}: the opened description is outside the menu`);
        hint.click();
        await wait();
      }
    }
    return out;
  });
  expect(problems).toEqual([]);
});

test('the palette fits all build tabs without scrolling and pages cards with arrows, indicator and zero clipping', async ({ page }) => {
  await openGame(page);
  await page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    s.level = 10;
    s.coins = 1e6;
    s.owned.fill(1);
    s.buildings.find((b) => b.kind === 'townhall')!.kind = 'townhall_5';
    s.rev++;
  });

  // Also test with Dynamic Island / home indicator safe areas active.
  const upright = page.viewportSize()!.height > page.viewportSize()!.width;
  const s = upright
    ? { top: UPRIGHT_INSETS.right, right: UPRIGHT_INSETS.bottom, bottom: UPRIGHT_INSETS.left, left: UPRIGHT_INSETS.top }
    : SIDEWAYS_INSETS;
  await page.addStyleTag({ content: `:root, :root:root { --safe-top: ${s.top}px !important; --safe-right: ${s.right}px !important; --safe-bottom: ${s.bottom}px !important; --safe-left: ${s.left}px !important; }` });

  await page.locator('#toolbar [data-tool="build"]').tap();
  await expect(page.locator('#palette')).toBeVisible();

  // All tabs fit in one row inside #palette with no scrolling or clipped labels.
  await expect(page.locator('#tabs [data-category]')).toHaveCount(CATEGORIES.length);
  await expect(page.locator('#cards [data-kind="cottage"] .quota')).toHaveText('0/23');
  const tabProblems = await page.evaluate(() => {
    const out: string[] = [];
    const tabs = document.getElementById('tabs')!;
    if (tabs.scrollWidth > tabs.clientWidth + 1) out.push(`#tabs scrolls horizontally (${tabs.scrollWidth} > ${tabs.clientWidth})`);
    const buttons = [...tabs.querySelectorAll<HTMLElement>('button[data-category]')];
    const tops = new Set(buttons.map((b) => Math.round(b.offsetTop)));
    if (tops.size !== 1) out.push(`tabs wrapped onto ${tops.size} rows`);
    for (const b of buttons) {
      if (b.offsetLeft < 0 || b.offsetLeft + b.offsetWidth > tabs.clientWidth + 0.5) out.push(`tab ${b.dataset.category} overflows #tabs`);
      const lbl = b.querySelector<HTMLElement>('.lbl')!;
      if (lbl.scrollWidth > lbl.clientWidth + 1) out.push(`tab ${b.dataset.category} label clips (${lbl.scrollWidth} > ${lbl.clientWidth})`);
    }
    return out;
  });
  expect(tabProblems).toEqual([]);

  // Single-page category (Homes: 2 cards): no arrows or page indicator.
  await expect(page.locator('#cards-row [data-page="prev"]')).toBeHidden();
  await expect(page.locator('#cards-row [data-page="next"]')).toBeHidden();
  await expect(page.locator('#cards-pager')).toBeHidden();

  // Multi-page category (Decor): arrows + page indicator, tap through every page, no scrolling or clipping.
  await page.locator('#tabs [data-category="decor"]').tap();
  const prev = page.locator('#cards-row [data-page="prev"]');
  const next = page.locator('#cards-row [data-page="next"]');
  const pager = page.locator('#cards-pager');
  await expect(prev).toBeVisible();
  await expect(next).toBeVisible();
  await expect(pager).toBeVisible();
  await expect(prev).toBeDisabled();
  await expect(next).toBeEnabled();
  await expect(pager.locator('.pager-count')).toHaveText(/^1\/\d+$/);

  const seen = new Set<string>();
  const totalPages = await pager.locator('.pager-dot').count();
  expect(totalPages).toBeGreaterThan(1);
  for (let p = 0; p < totalPages; p++) {
    await expect(pager.locator('.pager-count')).toHaveText(`${p + 1}/${totalPages}`);
    const pageCheck = await page.evaluate(() => {
      const palette = document.getElementById('palette')!;
      const cards = document.getElementById('cards')!;
      const problems: string[] = [];
      if (cards.scrollWidth > cards.clientWidth + 1) problems.push(`#cards scrolls (${cards.scrollWidth} > ${cards.clientWidth})`);
      const visible = [...cards.querySelectorAll<HTMLElement>('.card:not([hidden])')];
      const rows = new Set(visible.map((c) => Math.round(c.offsetTop)));
      if (rows.size !== 1) problems.push(`visible cards wrapped onto ${rows.size} rows`);
      for (const c of visible) {
        if (c.offsetLeft - cards.offsetLeft + c.offsetWidth > cards.clientWidth + 1) problems.push(`${c.dataset.kind} overflows #cards`);
        const name = c.querySelector<HTMLElement>('.name');
        if (name && name.scrollWidth > name.clientWidth + 1) problems.push(`${c.dataset.kind} name clips (${name.scrollWidth} > ${name.clientWidth})`);
      }
      if (palette.scrollWidth > palette.clientWidth + 1) problems.push(`#palette scrolls horizontally`);
      return { problems, kinds: visible.map((c) => c.dataset.kind!) };
    });
    expect(pageCheck.problems).toEqual([]);
    for (const k of pageCheck.kinds) seen.add(k);
    if (p < totalPages - 1) await next.tap();
  }
  await expect(next).toBeDisabled();
  await expect(prev).toBeEnabled();
  expect(seen).toEqual(new Set(kindsIn('decor')));

  // Tapping Prev steps back to the previous page.
  await prev.tap();
  await expect(pager.locator('.pager-count')).toHaveText(`${totalPages - 1}/${totalPages}`);

  // Selecting a building on the first page jumps back so the selected card is visible.
  await page.evaluate(() => {
    ((window as GameWindow).meadowmere! as unknown as { setTool(t: { type: 'build'; kind: string }): void }).setTool({ type: 'build', kind: 'tree_oak' });
  });
  await expect(page.locator('#cards .card[data-kind="tree_oak"]')).toBeVisible();
  await expect(pager.locator('.pager-count')).toHaveText(`1/${totalPages}`);

  // Check every build tab (including crafts with Woodcutter's Lodge, water, wilds) and Plant (all crops) for zero scroll/clip and readable hints.
  const allProblems = await page.evaluate(async () => {
    const wait = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 20)));
    const out: string[] = [];
    const palette = document.getElementById('palette')!;
    const cards = document.getElementById('cards')!;
    const checkCurrent = (label: string): void => {
      if (cards.scrollWidth > cards.clientWidth + 1) out.push(`${label}: #cards scrolls`);
      for (const c of cards.querySelectorAll<HTMLElement>('.card:not([hidden])')) {
        const name = c.querySelector<HTMLElement>('.name');
        if (name && name.scrollWidth > name.clientWidth + 1) out.push(`${label}/${c.dataset.kind ?? c.dataset.crop}: name clips (${name.scrollWidth} > ${name.clientWidth})`);
      }
    };
    for (const tab of [...document.querySelectorAll<HTMLElement>('#tabs [data-category]')].map((t) => t.dataset.category!)) {
      document.querySelector<HTMLElement>(`#tabs [data-category="${tab}"]`)!.click();
      await wait();
      const nextBtn = document.querySelector<HTMLButtonElement>('#cards-row [data-page="next"]')!;
      checkCurrent(tab);
      while (!nextBtn.hidden && !nextBtn.disabled) {
        nextBtn.click();
        await wait();
        checkCurrent(tab);
      }
    }
    // No paging or instructions take space away from the crop pictures.
    document.querySelector<HTMLElement>('#toolbar [data-tool="seed"]')!.click();
    await wait();
    checkCurrent('seed');
    if (palette.querySelector('.hint, .card .name')) out.push('Plant shows text instead of icons');
    for (const c of cards.querySelectorAll<HTMLElement>('.card')) {
      if (c.offsetWidth < 44 || !c.querySelector(':scope > .art') || !c.getAttribute('aria-label')) {
        out.push(`Missing or small seed icon for ${c.dataset.crop}`);
      }
    }
    return out;
  });
  expect(allProblems).toEqual([]);
  await expect(page.locator('#cards [data-crop]:visible')).toHaveCount(CROP_ORDER.length);
  await page.locator('#btn-settings').tap();
  await page.locator('[data-settings="Guide"]').tap();
  await expect(page.locator('.crop-guide button:visible')).toHaveCount(CROP_ORDER.length);
  await page.locator('[data-guide-crop="strawberry"]').tap();
  await expect(page.locator('.crop-notes')).toContainText('Strawberries');
  await expect(page.locator('.icon-key')).toContainText('Automation');
  expect(await page.locator('#sheet-card').evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
});
