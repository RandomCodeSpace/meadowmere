// The game is always landscape. On an upright screen (the phone held upright,
// or rotation lock on) the whole stage is turned a quarter clockwise, so the
// player turns the phone instead (src/ui/stage.ts). These checks run in both
// projects of playwright.config.ts: an upright iPhone (stage turned) and a
// sideways one (not turned). They make sure the picture, the interface and
// the fingers all agree, and that turning the phone mid-game keeps the map.

import { expect, type Page } from '@playwright/test';
import { BUILD_GROUPS } from '../../src/sim/categories';
import { BASE_STORAGE, BUILDINGS, CROP_ORDER, ERAS, FISH_ORDER, GREAT_WORKS, GREAT_WORK_KINDS, GREAT_WORK_STEPS, LANDMARK_KINDS, MAX_LEVEL, type BuildingKind } from '../../src/sim/defs';
import { serialize } from '../../src/sim/save';
import { insertBuilding, newGame, placementError, townHall, xpForLevel, type GameState } from '../../src/sim/state';
import { SAVE_KEY, dragRow, findSpot, openGame, openSettings, revealCard, setState, tapMap, tapTool, test, type GameWindow } from './helpers';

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
  const bar = (await page.locator('#top').boundingBox())!;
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
  await expect(page.locator('#cards .card').first()).toBeInViewport();
  await page.locator('#palette .close').tap();
  await expect(page.locator('#palette')).toBeHidden();
  await expect(build).toBeVisible();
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

test('each number along the top says where it comes from and goes, and the corners open the wishes and the map', async ({ page }) => {
  await openGame(page);
  const start = await view(page);
  const panel = page.locator('#panel');
  for (const [id, name, source] of [['coins', 'Coins', 'Cottage'], ['food', 'Food', 'Field'], ['frame', 'Wood', "Woodcutter's Lodge"], ['wall', 'Stone', 'Stone Yard']] as const) {
    await page.locator(`#stat-${id}`).tap();
    await expect(panel.locator('h2')).toHaveText(name);
    await expect(panel.locator('.from').getByRole('img', { name: source })).toBeVisible();
    await expect(panel.locator('[data-dyn="gain"]')).toHaveText(/^\+[\d.,]+\/min$/);
  }
  // Three share a limit, which the strip shows; coins have none.
  await expect(panel.locator('[data-dyn="stock"]')).toHaveText(/^\d+ \/ \d+$/);
  // A swipe down puts the strip away, as close does.
  const strip = (await panel.boundingBox())!;
  const turned = page.viewportSize()!.height > page.viewportSize()!.width;
  const from = { x: strip.x + strip.width / 2, y: strip.y + strip.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x - (turned ? 60 : 0), from.y + (turned ? 0 : 60), { steps: 6 });
  await page.mouse.up();
  await expect(panel).toBeHidden();

  await page.locator('#btn-orders').tap();
  await expect(page.locator('#panel[data-view="orders"]')).toBeVisible();
  await page.locator('#panel .close').tap();
  await page.evaluate(() => {
    const renderer = (window as GameWindow).meadowmere!.renderer as unknown as Renderer;
    renderer.view.x += 4;
  });
  // The map, and on it the way back to the town hall.
  await page.locator('#btn-town').tap();
  await page.locator('#map [data-map="hall"]').tap();
  await expect(page.locator('#map')).toBeHidden();
  await expect.poll(async () => Math.abs((await view(page)).x - start.x)).toBeLessThan(0.01);
});

test('the three resources in store share one limit and say what each is for, and the wishes lead to the fish book', async ({ page }) => {
  await openGame(page);
  await setState(page, { food: BASE_STORAGE, wood: 12, stone: 9 });
  const panel = page.locator('#panel');
  for (const [id, stock, uses] of [['food', BASE_STORAGE, ['Villagers eat it']], ['frame', 12, ['Building', 'Upgrades']], ['wall', 9, ['Building', 'Upgrades']]] as const) {
    const stat = page.locator(`#stat-${id}`);
    await expect(stat).toHaveAttribute('aria-label', new RegExp(`: ${stock} of ${BASE_STORAGE}$`));
    // A full store shows on its bar.
    if (stock === BASE_STORAGE) await expect(stat).toHaveClass(/full/);
    else await expect(stat).not.toHaveClass(/full/);
    await stat.tap();
    await expect(panel.locator('[data-dyn="stock"]')).toHaveText(`${stock} / ${BASE_STORAGE}`);
    for (const use of uses) await expect(panel.locator('.to').getByRole('img', { name: use })).toBeVisible();
  }
  await panel.locator('.close').tap();
  await page.locator('#btn-orders').tap();
  await panel.getByRole('button', { name: 'Fish book' }).tap();
  await expect(panel.locator('.fish.unknown')).toHaveCount(FISH_ORDER.length);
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

  // ---- Tap a building: the town hall's strip opens ----
  const hall = await page.evaluate(() => {
    const b = (window as GameWindow).meadowmere!.state.buildings.find((x) => x.kind.startsWith('townhall'))!;
    return { x: b.x + 1.5, y: b.y + 1.5 };
  });
  await tapMap(page, await pagePoint(page, hall));
  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute('data-view', 'hall');
  await panel.locator('[data-act="close"]').tap();
  await expect(panel).toBeHidden();

  // ---- Every menu opens and closes where it is drawn ----
  for (const tool of ['build', 'seed'] as const) {
    await page.locator(`#toolbar [data-tool="${tool}"]`).tap();
    await expect(page.locator('#palette')).toBeInViewport({ ratio: 1 });
    await page.locator('#palette .close').tap();
    await expect(page.locator('#palette')).toBeHidden();
  }
  await page.locator('#btn-settings').tap();
  await expect(panel).toHaveAttribute('data-view', 'settings');
  await expect(panel).toBeInViewport({ ratio: 1 });
  await panel.locator('.close').tap();
  await expect(panel).toBeHidden();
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
    await expect(page.locator('#panel[data-view="settings"]')).toBeVisible();
    // The strip runs on under what iOS keeps for itself; its buttons do not.
    await expect(page.locator('#panel .close')).toBeInViewport({ ratio: 1 });
    await page.locator('#panel .close').tap();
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
    const box = rect(el);
    if (box.right <= box.left || box.bottom <= box.top) return;
    // What a row holds beyond its end is cut off there (its first and last piece keep clear, not one scrolled away).
    const view = el.closest('.strip .view');
    if (view) {
      const end = rect(view);
      if (box.right > end.right + 1 || box.left < end.left - 1) return;
    }
    boxes.push({ name, ...box });
  };
  document.querySelectorAll('#top .stat').forEach((el) => add(el.id, el));
  add('level', document.getElementById('sky'));
  add('goal', document.getElementById('quest'));
  if (document.querySelector('#ui.goal-under')) add('goal words', document.querySelector('#quest .what'));
  document.querySelectorAll('.tool').forEach((el) => add(`tool ${(el as HTMLElement).dataset.tool ?? el.id}`, el));
  // A strip runs from edge to edge; what it holds has to keep clear.
  document.querySelectorAll('.strip .tab, .strip .note .line, .strip .close, .strip .btn, #panel .name, #panel .need, #panel .flow, #panel .tale, #panel .gift').forEach((el) =>
    add((el as HTMLElement).dataset.group ?? (el as HTMLElement).dataset.act ?? (el.className || el.id), el));
  document.querySelectorAll('#toasts .toast').forEach((el, i) => add(`toast ${i}`, el));
  return { w: stage.clientWidth, h, boxes };
});

/** Text under 12 px, buttons a finger cannot hit, and pieces on top of each other. */
const problemsOf = async (page: Page, what: string): Promise<string[]> => {
  await page.waitForTimeout(250);
  const found = await page.evaluate(() => {
    const out: string[] = [];
    const shown = (el: Element): boolean => !el.closest('[hidden]') && el.getClientRects().length > 0;
    const walker = document.createTreeWalker(document.getElementById('ui')!, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const el = walker.currentNode.parentElement!;
      if (!walker.currentNode.textContent!.trim() || !shown(el) || el.closest('#guide')) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size < 12) out.push(`${el.className || el.tagName} "${el.textContent!.slice(0, 20)}" is ${size} px`);
    }
    // 20 px from its middle every way, a finger still means the button (or the edge of the screen is nearer).
    const turned = matchMedia('(orientation: portrait)').matches;
    for (const el of document.querySelectorAll<HTMLElement>('#top .stat, #sky, #quest, .tool, .strip .tab, .strip .close, .strip .btn, .strip .need, .strip .study, .strip .known, .strip .want.low, #map button')) {
      if (!shown(el)) continue;
      const r = el.getBoundingClientRect();
      const view = el.closest('.view')?.getBoundingClientRect();
      if (view && (r.left < view.left || r.right > view.right || r.top < view.top || r.bottom > view.bottom)) continue;
      const [w, h] = turned ? [r.height, r.width] : [r.width, r.height];
      if (el.matches('.close, .btn, .tool, .tab, .need') && w < 43.5) out.push(`${el.className} is ${w} px wide`);
      for (const d of [-20, 20]) {
        const x = r.left + r.width / 2 + (turned ? d : 0);
        const y = r.top + r.height / 2 + (turned ? 0 : d);
        if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
        const hit = document.elementFromPoint(x, y);
        if (!hit || !el.contains(hit)) out.push(`${el.id || el.className} (${w}×${h}) cannot be touched ${d} px from its middle, but ${hit?.id || hit?.className}`);
      }
    }
    return out;
  });
  const { boxes } = await hudBoxes(page);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      // Its words belong to the goal, wherever they stand.
      if (a.name === 'goal' && b.name === 'goal words') continue;
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) found.push(`${a.name} lies on ${b.name}`);
    }
  }
  return found.map((f) => `${what}: ${f}`);
};

const smallest = async (page: Page): Promise<void> => {
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize(width < height ? { width: 320, height: 568 } : { width: 568, height: 320 });
};

/** Of these places, those whose strip does not show the whole gift, or has a row that must be moved to see all of it. */
const cutOff = (page: Page, kinds: readonly string[]): Promise<string[]> => page.evaluate(async (kinds) => {
  const game = (window as GameWindow).meadowmere! as unknown as { openSite(kind: string): void };
  const cut: string[] = [];
  for (const kind of kinds) {
    game.openSite(kind);
    for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
    const row = document.querySelector<HTMLElement>('#panel .middle')!;
    const over = document.querySelector<HTMLElement>('#panel .over')!;
    const gift = over.querySelector<HTMLElement>('.gift')!;
    if (row.scrollWidth > row.clientWidth) cut.push(`${kind}: the row (${row.scrollWidth} in ${row.clientWidth})`);
    if (over.scrollWidth > over.clientWidth || gift.scrollWidth > gift.clientWidth) cut.push(`${kind}: ${gift.textContent}`);
  }
  return cut;
}, kinds);

test('on the smallest phone everything along the top and in the strips keeps apart, can be read and can be touched', async ({ page }) => {
  await smallest(page);
  await openGame(page);
  await setState(page, { coins: 98_765, level: 10 });

  const problems = (what: string): Promise<string[]> => problemsOf(page, what);
  expect(await problems('resting')).toEqual([]);
  await setState(page, { level: 1 });
  await expect(page.locator('#quest .what')).toBeVisible();
  expect(await problems('a new village')).toEqual([]);
  await setState(page, { level: 10 });
  for (const id of ['coins', 'food', 'frame']) {
    await page.locator(`#stat-${id}`).tap();
    expect(await problems(id)).toEqual([]);
  }
  await tapTool(page, 'seed');
  expect(await problems('plant')).toEqual([]);
  await tapTool(page, 'build');
  for (const g of BUILD_GROUPS) {
    await page.locator(`#tabs [data-group="${g.id}"]`).tap();
    expect(await problems(g.id)).toEqual([]);
  }
  await page.evaluate(() => {
    const game = (window as GameWindow).meadowmere! as unknown as { state: { buildings: { kind: string }[] }; setTool(t: { type: 'none' }): void; select(b: unknown): void };
    game.setTool({ type: 'none' });
    game.select(game.state.buildings.find((b) => b.kind.startsWith('townhall')));
  });
  expect(await problems('town hall')).toEqual([]);
  await page.locator('#panel .close').tap();
  // The school, with nothing going on, and with something being studied.
  await page.evaluate(() => {
    const game = (window as GameWindow).meadowmere! as unknown as { state: GameState; select(b: unknown): void };
    const s = game.state;
    const school = { ...s.buildings.find((b) => b.kind.startsWith('townhall'))!, id: 990_001, kind: 'school' as const };
    s.buildings.push(school);
    s.byId.set(school.id, school);
    Object.assign(s, { food: 80, wood: 60, stone: 60 });
    game.select(school);
  });
  await expect(page.locator('#panel .study.open')).toHaveCount(3);
  expect(await problems('school')).toEqual([]);
  await page.locator('#panel .study.open').first().tap();
  await expect(page.locator('#panel .study.running')).toBeVisible();
  expect(await problems('school, studying')).toEqual([]);
  await page.locator('#panel .close').tap();
  // A landmark: the crates it takes, villagers at work on it, and one of a later era with the longest name.
  const store = (food: number, wood: number): Promise<void> => page.evaluate(({ food, wood }) => {
    const game = (window as GameWindow).meadowmere! as unknown as { state: GameState; openSite(kind: string): void };
    Object.assign(game.state, { coins: 98_765, food, wood });
    game.openSite('hollow_tree');
  }, { food, wood });
  await store(BASE_STORAGE, 0);
  const crates = page.locator('#panel [data-act="bring"]');
  await expect(crates).toHaveCount(2);
  await expect(crates.first()).toBeEnabled();
  expect(await problems('landmark')).toEqual([]);
  expect(await cutOff(page, [...LANDMARK_KINDS].reverse())).toEqual([]);
  for (let trip = 0; trip < 12 && await crates.count() > 0; trip++) {
    await store(BASE_STORAGE, BASE_STORAGE);
    await page.locator('#panel [data-act="bring"]:not([aria-disabled])').first().tap();
  }
  await expect(crates).toHaveCount(0);
  await expect(page.locator('#panel .at-work')).toBeVisible();
  expect(await problems('landmark, at work')).toEqual([]);
  await page.evaluate(() => ((window as GameWindow).meadowmere! as unknown as { openSite(kind: string): void }).openSite('ancient_gate'));
  expect(await problems('landmark of a later era')).toEqual([]);
  await page.locator('#panel .close').tap();
  for (const [what, open] of [['goals', '#quest'], ['level and weather', '#sky'], ['happiness', '#stat-happy']] as const) {
    await page.locator(open).tap();
    expect(await problems(what)).toEqual([]);
    await page.locator('#panel .close').tap();
  }
  // Trade: a wish with what is short of it and one with a place to go to, a caravan's, the merchant with a deal, and the strips beside them.
  await page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    const wish = { citizen: 0, home: 0, from: 0, target: 0, what: null, tech: null, until: s.time + 600 };
    s.requests.slots[0]!.request = { ...wish, id: 901, kind: 'supper', what: 'food', need: 1240, coins: 1480, xp: 122 };
    s.requests.slots[1]!.request = { ...wish, id: 903, kind: 'harvest', need: 5, coins: 480, xp: 22 };
    s.caravan.order = { id: 902, want: 'wood', count: 480, coins: 2480, xp: 196 };
    s.caravan.leavesAt = s.time + 1000;
    Object.assign(s.merchant, { leavesAt: s.time + 900, deal: { take: 'food', takes: 1240, give: 'wood', gives: 165 }, dealsLeft: 3 });
    s.food = 200;
  });
  await page.locator('#btn-orders').tap();
  expect(await problems('orders')).toEqual([]);
  for (const name of ['Merchant', 'Fish book']) {
    await page.locator('#panel').getByRole('button', { name, exact: true }).tap();
    expect(await problems(name)).toEqual([]);
  }
  await page.locator('#panel .close').tap();
  await page.locator('#btn-town').tap();
  await expect(page.locator('#map')).toHaveClass(/here/);
  expect(await problems('map')).toEqual([]);
  await page.locator('#map .close').tap();
  await expect(page.locator('#toolbar')).toBeVisible();
  for (const tab of ['play', 'looks', 'village'] as const) {
    await openSettings(page, tab);
    expect(await problems(`settings, ${tab}`)).toEqual([]);
    if (tab === 'village') {
      for (const act of ['whatsnew', 'backup', 'restore', 'reset']) {
        await page.locator(`#panel [data-act="${act}"]`).tap();
        expect(await problems(act)).toEqual([]);
        await page.locator('#panel .close').tap();
        await openSettings(page, tab);
      }
    }
    await page.locator('#panel .close').tap();
  }
});

test('on the smallest phone the strips of the Great Works keep apart and show all they hold', async ({ page }) => {
  await smallest(page);
  const s = newGame(1234);
  const hall = townHall(s)!;
  hall.kind = ERAS[ERAS.length - 1]!.hall;
  s.level = MAX_LEVEL;
  s.xp = xpForLevel(MAX_LEVEL);
  s.coins = 98_765;
  for (const kind of ['tower_of_light', 'sky_lift'] as const) {
    let stands = false;
    for (let d = 4; d < 16 && !stands; d++) for (let x = hall.x - d; x <= hall.x + d && !stands; x++) if (placementError(s, kind, x, hall.y + d, true) === null) stands = !!insertBuilding(s, kind, x, hall.y + d);
    expect(stands, kind).toBe(true);
  }
  // The step that takes the most, half brought; the garden and the lift with nothing there yet.
  const { goods } = GREAT_WORKS.tower_of_light.steps[GREAT_WORK_STEPS - 1]!;
  s.works.tower_of_light = { step: GREAT_WORK_STEPS - 1, done: 0, brought: { food: Math.floor(goods.food! / 2), wood: Math.floor((goods.wood ?? 0) / 2), stone: Math.floor((goods.stone ?? 0) / 2) } };
  s.food = s.wood = s.stone = BASE_STORAGE;
  await page.addInitScript(({ key, save }) => localStorage.setItem(key, JSON.stringify(save)), { key: SAVE_KEY, save: serialize(s, Date.now()) });
  await openGame(page);
  for (const kind of GREAT_WORK_KINDS) {
    await page.evaluate((kind) => ((window as GameWindow).meadowmere! as unknown as { openSite(kind: string): void }).openSite(kind), kind);
    await expect(page.locator('#panel[data-view="landmark"] .tale b')).toContainText(GREAT_WORKS[kind].name);
    expect(await problemsOf(page, kind)).toEqual([]);
  }
  expect(await cutOff(page, GREAT_WORK_KINDS)).toEqual([]);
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
    // The menus learn of a new width with the next frame, which a slow machine takes its time over.
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    const { w, h, boxes } = await hudBoxes(page);
    // Everything clear of the island, the notch and the home indicator.
    for (const b of boxes) {
      expect(b.left, `${what}: ${b.name} clear of the left safe area`).toBeGreaterThanOrEqual(s.left - 0.5);
      expect(b.right, `${what}: ${b.name} clear of the right safe area`).toBeLessThanOrEqual(w - s.right + 0.5);
      expect(b.top, `${what}: ${b.name} clear of the top safe area`).toBeGreaterThanOrEqual(s.top - 0.5);
      expect(b.bottom, `${what}: ${b.name} clear of the bottom safe area`).toBeLessThanOrEqual(h - s.bottom + 0.5);
    }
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

  // A fresh village: the numbers, the goal, the tools, and a message.
  await page.evaluate(() => {
    ((window as GameWindow).meadowmere! as unknown as { hud: { toast(text: string): void } }).hud.toast('A short message');
  });
  await expect(page.locator('#toasts .toast')).toHaveCount(1);
  const fresh = await check('fresh');
  // The tools stand in the bottom corners, Build under the right thumb and the wishes under the left.
  const { w, h } = await hudBoxes(page);
  const tools = fresh.filter((b) => b.name.startsWith('tool '));
  expect(tools.map((b) => b.name)).toEqual(['tool btn-orders', 'tool btn-town', 'tool seed', 'tool build']);
  for (const [i, tool] of tools.entries()) {
    if (i < 2) expect(tool.right).toBeLessThan(w / 2);
    else expect(tool.left).toBeGreaterThan(w / 2);
    expect(tool.right - tool.left).toBeGreaterThanOrEqual(44);
    expect(tool.bottom - tool.top, `${tool.name} big enough for a thumb`).toBeGreaterThanOrEqual(44);
    expect(h - s.bottom - tool.bottom).toBeLessThanOrEqual(16);
  }
  expect(tools[0]!.left - s.left).toBeLessThanOrEqual(16);
  expect(w - s.right - tools[3]!.right).toBeLessThanOrEqual(16);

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

  // A menu is a strip along the bottom, close at its right end where Build was, and most of the village shows above it.
  await page.locator('#toolbar [data-tool="build"]').tap();
  await expect(page.locator('#palette')).toBeVisible();
  const building = await check('build menu');
  expect(building.filter((b) => b.name.startsWith('tool '))).toEqual([]);
  const lowest = (boxes: Box[]): void => {
    const close = boxes.find((b) => b.name === 'close')!;
    expect(w - s.right - close.right).toBeLessThanOrEqual(16);
    expect(close.top).toBeGreaterThan(h * 0.7);
    // With what stands over it, at most a third of the screen, the home indicator's own strip aside.
    expect(Math.min(...boxes.filter((b) => b.top > h / 2).map((b) => b.top))).toBeGreaterThan((h - s.bottom) * 0.66);
  };
  lowest(building);
  // Its cards sit in one row.
  const rows = await page.evaluate(() => new Set([...document.querySelectorAll('#cards .card')].map((c) => Math.round((c as HTMLElement).offsetTop))).size);
  expect(rows).toBe(1);
  await page.locator('#palette .close').tap();

  // A building's details, the same way.
  await page.evaluate(() => {
    const game = (window as GameWindow).meadowmere! as unknown as { state: { buildings: { kind: string }[] }; select(b: unknown): void };
    game.select(game.state.buildings.find((b) => b.kind.startsWith('townhall')));
  });
  await expect(page.locator('#panel')).toBeVisible();
  lowest(await check('building panel'));

  // The village can be moved while the strip is open, and the strip stays.
  const before = await view(page);
  const from = await pagePoint(page, { x: before.x, y: before.z });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 30, { steps: 6 });
  await page.mouse.up();
  expect(await view(page)).not.toEqual(before);
  await expect(page.locator('#panel')).toBeVisible();
  // A tap on open ground closes it.
  const open = await page.evaluate(() => {
    const game = (window as GameWindow).meadowmere!;
    const r = game.renderer as unknown as Renderer & { pickBuilding(x: number, y: number, state: unknown): { building: unknown; cart: boolean } };
    const stage = document.getElementById('stage')!;
    for (let y = stage.clientHeight * 0.3; y < stage.clientHeight * 0.65; y += 12) {
      for (let x = stage.clientWidth * 0.3; x < stage.clientWidth * 0.7; x += 12) {
        const g = r.screenToGround(x, y);
        const p = game.pagePoint(g.x, g.y);
        const touched = r.pickBuilding(x, y, game.state);
        if (!touched.building && !touched.cart && document.elementFromPoint(p.x, p.y)?.id === 'game') return p;
      }
    }
    return null;
  });
  expect(open, 'open ground in sight').not.toBeNull();
  await page.touchscreen.tap(open!.x, open!.y);
  await expect(page.locator('#panel[data-view="hall"]')).toBeHidden();
});

test('the line on the picked building opens to its description, whole and on the screen, for every building', async ({ page }) => {
  await openGame(page);
  await setState(page, { level: 10, coins: 1e6 });
  await tapTool(page, 'build');
  const note = page.locator('#palette .note');
  await expect(note).toContainText('Cottage');
  await expect(note.locator('.about')).toBeHidden();
  await note.tap();
  await expect(note).toHaveAttribute('aria-expanded', 'true');
  await expect(note.locator('.about')).toHaveText(BUILDINGS.cottage.desc);
  await note.tap();
  await expect(note).toHaveAttribute('aria-expanded', 'false');

  // Picking and opening write the page at once: read the layout without waiting for a WebGL frame each.
  const problems = await page.evaluate((groups) => {
    const game = (window as GameWindow).meadowmere! as unknown as { setTool(tool: { type: 'build'; kind: string }): void };
    const out: string[] = [];
    const note = document.querySelector<HTMLElement>('#palette .note')!;
    const top = document.getElementById('top')!.getBoundingClientRect();
    const hits = (a: DOMRect, b: DOMRect): boolean => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    for (const kinds of groups) {
      for (const kind of kinds) {
        game.setTool({ type: 'build', kind });
        const line = note.querySelector('.line')!.getBoundingClientRect();
        for (const tab of document.querySelectorAll('#tabs .tab')) if (hits(line, tab.getBoundingClientRect())) out.push(`${kind}: its line lies on the groups`);
        note.click();
        const about = note.querySelector<HTMLElement>('.about')!;
        const r = about.getBoundingClientRect();
        if (!r.width) out.push(`${kind}: no description`);
        if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) out.push(`${kind}: the description runs off the screen`);
        if (hits(r, top)) out.push(`${kind}: the description lies on the numbers`);
        note.click();
      }
    }
    return [...new Set(out)];
  }, BUILD_GROUPS.map((g) => [...g.kinds]));
  expect(problems).toEqual([]);
});

test('every card of Build and Plant can be brought into sight, its price whole and clear of its neighbours', async ({ page }) => {
  await openGame(page);
  await page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    s.level = 10;
    s.coins = 1e6;
    s.wood = s.stone = 99;
    s.owned.fill(1);
    // The last age has the highest prices.
    s.buildings.find((b) => b.kind === 'townhall')!.kind = 'townhall_7';
    s.rev++;
  });
  const upright = page.viewportSize()!.height > page.viewportSize()!.width;
  const s = upright
    ? { top: UPRIGHT_INSETS.right, right: UPRIGHT_INSETS.bottom, bottom: UPRIGHT_INSETS.left, left: UPRIGHT_INSETS.top }
    : SIDEWAYS_INSETS;
  await page.addStyleTag({ content: `:root, :root:root { --safe-top: ${s.top}px !important; --safe-right: ${s.right}px !important; --safe-bottom: ${s.bottom}px !important; --safe-left: ${s.left}px !important; }` });

  /** The cards wholly in sight, and price tags that touch, are cut or leave their card. */
  const look = (): Promise<{ seen: string[]; problems: string[] }> => page.evaluate(() => {
    const turned = matchMedia('(orientation: portrait)').matches;
    const side = (el: Element): [number, number] => {
      const r = el.getBoundingClientRect();
      return turned ? [r.top, r.bottom] : [r.left, r.right];
    };
    const [from, to] = side(document.querySelector('#palette .view')!);
    if (to > side(document.querySelector('#palette .close')!)[0]) return { seen: [], problems: ['the row runs under close'] };
    const seen: string[] = [];
    const problems: string[] = [];
    let last = -Infinity;
    for (const card of document.querySelectorAll<HTMLElement>('#cards .card')) {
      const name = (card.dataset.kind ?? card.dataset.crop)!;
      const tag = card.querySelector<HTMLElement>('.tag')!;
      const [a, b] = side(tag);
      if (a - last < 2) problems.push(`${name}: its tag touches the one before`);
      last = b;
      if (tag.scrollWidth > tag.clientWidth + 1) problems.push(`${name}: its price is cut`);
      const [left, right] = side(card);
      if (a < left - 1 || b > right + 1) problems.push(`${name}: its tag is wider than the card`);
      if (left >= from - 1 && right <= to + 1) seen.push(name);
    }
    return { seen, problems };
  });
  await tapTool(page, 'build');
  await expect(page.locator('#tabs [data-group]')).toHaveCount(BUILD_GROUPS.length);
  for (const g of BUILD_GROUPS) {
    await page.locator(`#tabs [data-group="${g.id}"]`).tap();
    // The Great Works of the last age wait for their place: the first cards of Pretty.
    const kinds: readonly BuildingKind[] = g.id === 'pretty' ? ['tower_of_light', 'sky_lift', ...g.kinds] : g.kinds;
    await expect(page.locator('#cards .card')).toHaveCount(kinds.length);
    const seen = new Set<string>();
    for (let i = 0; i < 20 && seen.size < kinds.length; i++) {
      const now = await look();
      expect(now.problems, g.id).toEqual([]);
      now.seen.forEach((k) => seen.add(k));
      if (seen.size < kinds.length) await dragRow(page, 320);
    }
    expect(seen, g.id).toEqual(new Set(kinds));
  }
  // What the village has all it may of says so, readable to the end of the row.
  await page.evaluate(() => {
    const game = (window as GameWindow).meadowmere!;
    const b = game.state.buildings.find((x) => x.kind.startsWith('tree_'))!;
    b.kind = 'barn';
    // One the player built, not one that grew there.
    game.state.wildBelow = b.id;
    game.state.rev++;
  });
  await page.locator('#tabs [data-group="farm"]').tap();
  const barn = page.locator('#cards .card[data-kind="barn"]');
  await expect(barn).toHaveClass(/full/);
  await revealCard(page, barn);
  await expect(barn.locator('.quota')).toHaveText('1/1');
  expect((await look()).problems).toEqual([]);

  await tapTool(page, 'seed');
  await expect(page.locator('#cards [data-crop]')).toHaveCount(CROP_ORDER.length);
  const crops = new Set<string>();
  for (let i = 0; i < 8 && crops.size < CROP_ORDER.length; i++) {
    const now = await look();
    expect(now.problems, 'plant').toEqual([]);
    now.seen.forEach((k) => crops.add(k));
    if (crops.size < CROP_ORDER.length) await dragRow(page, 320);
  }
  expect(crops).toEqual(new Set(CROP_ORDER));
  for (const crop of CROP_ORDER) await expect(page.locator(`#cards [data-crop="${crop}"] > .art`)).toHaveCount(1);
  await page.locator('#palette .close').tap();
});
