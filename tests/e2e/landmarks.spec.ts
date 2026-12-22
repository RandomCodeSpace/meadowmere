// The twelve landmarks (src/sim/landmarks.ts): a tap on one, its strip, paying
// for a step, and the drawing of every step by way of the test link.

import { expect, type Page } from '@playwright/test';
import { openGame, test, waitForGame, type GameWindow } from './helpers';

interface Site { kind: string; x: number; z: number }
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
  };
};
const loaded = (page: Page): Promise<boolean> => page.evaluate(() => ((window as GameWindow).meadowmere as unknown as Game).renderer.models.hasLandmarks);

test.describe('in the game', () => {
test.use({ serviceWorkers: 'block' });

test('a new village sees its ruins, and a tap on one opens its strip, pays and sends villagers out', async ({ page }) => {
  await openGame(page);
  await expect.poll(() => loaded(page), { timeout: 30_000 }).toBe(true);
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
  const go = panel.locator('[data-act="restore"]');
  await expect(go).toBeEnabled();
  const before = await page.evaluate(() => (window as GameWindow).meadowmere!.state.coins);
  await go.click();
  await expect(panel.locator('.at-work')).toBeVisible();
  expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.coins)).toBeLessThan(before);
  // The work ends in play time, and the next step is offered.
  await page.evaluate(() => (window as GameWindow).meadowmere!.advance(150));
  await expect(panel.locator('.phase').nth(1)).toHaveClass(/now/);
  await expect(go).toBeVisible();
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
