// The twelve landmarks (src/render/landmarks.ts). No village has them yet: then
// nothing of them is drawn or loaded. The test link shows any step of them.

import { expect, type Page } from '@playwright/test';
import { openGame, test, waitForGame, type GameWindow } from './helpers';

interface Site { kind: string; x: number; z: number }
type Game = {
  state: unknown;
  setPaused(paused: boolean): void;
  renderer: {
    view: { x: number; z: number; span: number };
    applyView(): void;
    renderSteady(state: unknown): void;
    testLandmarks: Record<string, number> | null;
    landmarks: { any: boolean; shown: { site: Site; step: number; mesh: { visible: boolean } | null }[]; far: { visible: boolean } | null };
    models: { hasLandmarks: boolean };
  };
};
const loaded = (page: Page): Promise<boolean> => page.evaluate(() => ((window as GameWindow).meadowmere as unknown as Game).renderer.models.hasLandmarks);

test.describe('in the game', () => {
test.use({ serviceWorkers: 'block' });

test('a village without landmarks draws none and does not load them', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('models-landmarks')) asked.push(r.url()); });
  await openGame(page);
  await page.waitForTimeout(1500);
  expect(asked).toEqual([]);
  expect(await page.evaluate(() => ((window as GameWindow).meadowmere as unknown as Game).renderer.landmarks.any)).toBe(false);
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
  // Only to look at: the save knows nothing of it.
  expect(await page.evaluate(() => Object.keys(((window as GameWindow).meadowmere as unknown as { state: object }).state))).not.toContain('landmarks');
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
