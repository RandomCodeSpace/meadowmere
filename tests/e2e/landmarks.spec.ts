// The twelve landmarks (src/sim/landmarks.ts): a tap on one, its strip, bringing
// what a step takes, and the drawing of every step by way of the test link.

import { expect, type Locator, type Page } from '@playwright/test';
import { LANDMARKS } from '../../src/sim/defs';
import { openGame, test, waitForGame, type GameWindow } from './helpers';

interface Site { kind: string; x: number; z: number }
interface Matrix { elements: number[]; clone(): Matrix; compose(p: unknown, q: unknown, s: unknown): Matrix; multiply(m: Matrix): Matrix }
interface Object3D {
  name: string; type: string; matrixAutoUpdate: boolean; matrix: Matrix; matrixWorld: Matrix; position: unknown; quaternion: unknown; scale: unknown;
  parent: Object3D | null; traverse(each: (o: Object3D) => void): void;
}
type Game = {
  state: unknown;
  setPaused(paused: boolean): void;
  pagePoint(x: number, y: number, height?: number): { x: number; y: number };
  renderer: {
    view: { x: number; z: number; span: number };
    applyView(): void;
    renderSteady(state: unknown): void;
    testLandmarks: Record<string, number> | null;
    landmarks: { shown: { site: Site; step: number; mesh: { visible: boolean } | null }[]; far: { visible: boolean } | null };
    models: { hasLandmarks: boolean };
    icons: Map<string, { count: number }>;
    takers: { kind: string; x: number; y: number; z: number }[];
    scene: Object3D;
    camera: Object3D;
  };
};
const loaded = (page: Page): Promise<boolean> => page.evaluate(() => ((window as GameWindow).meadowmere as unknown as Game).renderer.models.hasLandmarks);

/** Looks at a place, and says how many signs of a landmark are drawn. */
const signs = (page: Page, at?: { x: number; z: number }): Promise<number> => page.evaluate(async (at) => {
  const { renderer } = (window as GameWindow).meadowmere as unknown as Game;
  if (at) {
    Object.assign(renderer.view, { ...at, span: 18 });
    renderer.applyView();
  }
  for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
  return renderer.icons.get('landmark')!.count;
}, at);

/** What stands on the screen where it no longer is: the game moves nothing by itself (`scene.matrixWorldAutoUpdate` is off). */
const stale = (page: Page): Promise<string[]> => page.evaluate(() => {
  const { scene, camera } = ((window as GameWindow).meadowmere as unknown as Game).renderer;
  const out: string[] = [];
  const check = (o: Object3D): void => {
    const own = o.matrixAutoUpdate ? o.matrix.clone().compose(o.position, o.quaternion, o.scale) : o.matrix;
    const right = o.parent ? o.parent.matrixWorld.clone().multiply(own) : own;
    if (right.elements.some((v, i) => Math.abs(v - o.matrixWorld.elements[i]!) > 1e-3)) out.push(o.name || o.type);
  };
  scene.traverse(check);
  check(camera);
  return out;
});

test.describe('in the game', () => {
test.use({ serviceWorkers: 'block' });

test('a new village sees its ruins, and a tap on one opens its strip and takes goods, and the work is done', async ({ page }) => {
  await openGame(page);
  await expect.poll(() => loaded(page), { timeout: 30_000 }).toBe(true);
  // One sign, beside the landmark that goods can be brought to: none over the village, and on the map its pin stands for it.
  const up = await page.evaluate(() => ((window as GameWindow).meadowmere as unknown as Game).renderer.takers);
  expect(up.map((s) => s.kind)).toEqual(['hollow_tree']);
  const [sign] = up;
  expect(await signs(page)).toBe(0);
  await expect.poll(() => signs(page, sign!)).toBe(1);
  const beside = await page.evaluate(({ x, y, z }) => ((window as GameWindow).meadowmere as unknown as Game).pagePoint(x, z, y), sign!);
  await page.mouse.click(beside.x, beside.y);
  await expect(page.locator('#panel[data-view="landmark"] .tale b')).toHaveText('Hollow Tree');
  await page.locator('#panel .close').click();
  await page.locator('#btn-town').click();
  await expect(page.locator('#map')).toBeVisible();
  await expect.poll(() => signs(page)).toBe(0);
  await page.locator('#map').getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('#map')).toBeHidden();
  // Down again: until then the camera is on its way.
  await page.waitForFunction(() => !(window as GameWindow).meadowmere!.glide);

  // Into sight, then a tap on the tree itself.
  const at = await page.evaluate(() => {
    const m = (window as GameWindow).meadowmere as unknown as Game;
    const { site } = m.renderer.landmarks.shown.find((s) => s.site.kind === 'hollow_tree')!;
    Object.assign(m.renderer.view, { x: site.x, z: site.z, span: 18 });
    m.renderer.applyView();
    return m.pagePoint(site.x, site.z, 1.6);
  });
  await page.mouse.click(at.x, at.y);
  const panel = page.locator('#panel[data-view="landmark"]');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.tale b')).toHaveText('Hollow Tree');
  await expect(panel.locator('.phase')).toHaveCount(4);
  await expect(panel.locator('.gift')).toContainText('+25%');
  // Every picture is there.
  for (const pic of await panel.locator('.phase img').all()) expect(await pic.evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth))).toBeGreaterThan(0);
  // A crate for each thing it takes. There is food, and no wood yet.
  const crate = (what: string): Locator => panel.locator(`[data-act="bring"][data-what="${what}"]`);
  const { food, wood } = LANDMARKS.hollow_tree.steps[0].goods;
  await expect(crate('food')).toBeEnabled();
  // It is pale, and says why.
  await expect(crate('wood')).toHaveAttribute('aria-disabled', 'true');
  await crate('wood').click({ force: true });
  await expect(page.locator('#toasts')).toContainText('Not enough wood in your store yet');
  const had = await page.evaluate(() => { const { food, coins } = (window as GameWindow).meadowmere!.state; return { food, coins }; });
  await crate('food').click();
  await expect(crate('food')).toHaveAttribute('aria-disabled', 'true');
  const has = await page.evaluate(() => { const { food, coins } = (window as GameWindow).meadowmere!.state; return { food, coins }; });
  expect(had.food - has.food).toBeCloseTo(food!, 0);
  expect(has.coins).toBeGreaterThanOrEqual(had.coins);
  // Nothing more to bring now, so no sign.
  await expect.poll(() => signs(page)).toBe(0);
  await page.evaluate((n) => { (window as GameWindow).meadowmere!.state.wood = n; }, wood!);
  await crate('wood').click();
  await expect(crate('wood')).toHaveCount(0);
  await expect(panel.locator('.at-work')).toBeVisible();
  // The work ends in play time, and the next step takes its goods.
  await page.evaluate((s) => (window as GameWindow).meadowmere!.advance(s), LANDMARKS.hollow_tree.steps[0].seconds + 2);
  await expect(panel.locator('.phase').nth(1)).toHaveClass(/now/);
  await expect(crate('food')).toBeVisible();
});

test('the test link shows every step, each can be brought to the middle, and a step done shows itself', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/?landmarks=2');
  await waitForGame(page);
  await expect.poll(() => loaded(page), { timeout: 30_000 }).toBe(true);
  // Each stands in the middle of the screen at the usual zoom, and shows there.
  const seen = await page.evaluate(() => {
    const m = (window as GameWindow).meadowmere as unknown as Game;
    m.setPaused(true);
    const r = m.renderer;
    return r.landmarks.shown.map(({ site }, i) => {
      Object.assign(r.view, { x: site.x, z: site.z, span: 18 });
      r.applyView();
      r.renderSteady(m.state);
      const now = r.landmarks.shown[i]!;
      return { kind: site.kind, step: now.step, shows: now.mesh?.visible, off: Math.hypot(r.view.x - site.x, r.view.z - site.z) };
    });
  });
  expect(seen).toHaveLength(12);
  for (const s of seen) expect(s, s.kind).toEqual({ kind: s.kind, step: 2, shows: true, off: 0 });

  // One is finished: the camera glides there and it springs up.
  await page.evaluate(() => {
    const m = (window as GameWindow).meadowmere as unknown as Game;
    m.setPaused(false);
    m.renderer.testLandmarks = { ...m.renderer.testLandmarks, ice_cave: 3 };
  });
  await expect.poll(() => page.evaluate(() => {
    const r = ((window as GameWindow).meadowmere as unknown as Game).renderer;
    const cave = r.landmarks.shown.find((s) => s.site.kind === 'ice_cave')!;
    return { step: cave.step, near: Math.hypot(r.view.x - cave.site.x, r.view.z - cave.site.z) < 0.5 };
  }), { timeout: 15_000 }).toEqual({ step: 3, near: true });
  // While it springs up and after, with the light of its celebration: everything is drawn where it is.
  for (let look = 0; look < 6; look++) {
    expect(await stale(page)).toEqual([]);
    await page.waitForTimeout(250);
  }
  // Only to look at: the village itself has restored nothing.
  expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.landmarks)).toEqual({});
});
});

test('their pack is kept on the device: they stand there with no network', async ({ page, context }) => {
  await page.goto('/?landmarks=3');
  await waitForGame(page);
  await expect.poll(() => page.evaluate(async () => {
    const files: string[] = [];
    for (const key of await caches.keys()) for (const r of await (await caches.open(key)).keys()) files.push(r.url);
    return !!navigator.serviceWorker.controller && files.some((f) => f.includes('models-landmarks'));
  }), { timeout: 30_000 }).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await waitForGame(page);
  await expect.poll(() => loaded(page), { timeout: 15_000 }).toBe(true);
  await context.setOffline(false);
});
