// Offline support: the production build's service worker on a first visit,
// with a fresh browser context (no cache, no save from an earlier run).

import { expect } from '@playwright/test';
import { lookModel, lookOf } from '../../src/sim/looks';
import { serialize } from '../../src/sim/save';
import { buildBenchmarkVillage, BENCH_SEED } from '../../tools/perf/village';
import { SAVE_KEY, openGame, snapshot, test, waitForGame, type GameWindow } from './helpers';

test('a first visit installs offline support, and the game then starts with no network', async ({ page, context }) => {
  await openGame(page);
  const before = await snapshot(page);

  // The worker installs, takes over the page, and has stored the game.
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30_000 });

  await context.setOffline(true);
  await page.reload();
  await waitForGame(page);
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // The same village came back (saved on the way out), drawn from stored files.
  const after = await snapshot(page);
  expect(after.buildings.map((b) => `${b.id}:${b.kind}@${b.x},${b.y}`))
    .toEqual(before.buildings.map((b) => `${b.id}:${b.kind}@${b.x},${b.y}`));
  await expect(page.locator('#toolbar [data-tool="build"]')).toBeVisible();
  await context.setOffline(false);
});

test('a grown village starts offline after the first visit with every building in its age look', async ({ page, context }) => {
  const grown = buildBenchmarkVillage(BENCH_SEED);
  const save = serialize(grown, Date.now());
  await page.addInitScript(({ key, data }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data));
  }, { key: SAVE_KEY, data: save });

  await openGame(page);
  const before = await snapshot(page);

  // Wait for the service worker to take control and finish caching the game,
  // including the ages not needed at startup in the background.
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30_000 });
  await expect.poll(() => page.evaluate(async () => {
    const keys = await caches.keys();
    if (!keys.length) return [];
    const cache = await caches.open(keys[0]!);
    const reqs = await cache.keys();
    return reqs
      .map((r) => new URL(r.url).pathname.split('/').pop()!)
      .filter((f) => /^models-(?:base|a[1-7])(?:\.[0-9a-f]+)?\.bin$/.test(f))
      .map((f) => f.replace(/\.[0-9a-f]+\.bin$/, '.bin'))
      .sort();
  }), { timeout: 30_000 }).toEqual(['models-a1.bin', 'models-a2.bin', 'models-a3.bin', 'models-a4.bin', 'models-a5.bin', 'models-base.bin']);

  await context.setOffline(true);
  await page.reload();
  await waitForGame(page);
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  const after = await snapshot(page);
  expect(after.buildings.length).toBe(before.buildings.length);

  // Every look-bearing building wears its exact loaded age model (no placeholders or fallbacks).
  const check = await page.evaluate(() => {
    const g = (window as GameWindow).meadowmere!;
    const r = g.renderer as unknown as {
      buildingModel(id: number): string | undefined;
      models: { has(key: string): boolean };
    };
    return {
      era: g.state.era,
      buildings: g.state.buildings.map((b) => {
        const drawn = r.buildingModel(b.id);
        return { kind: b.kind, drawn, loaded: drawn ? r.models.has(drawn) : true };
      }),
    };
  });
  expect(check.era).toBe(grown.era);
  const wrong = check.buildings.filter((b) => {
    const want = lookModel(b.kind, check.era);
    if (!want) return false;
    const expectedLook = lookOf(want);
    const drawnLook = b.drawn ? lookOf(b.drawn) : null;
    return !b.loaded || !drawnLook || drawnLook.kind !== expectedLook?.kind || drawnLook.age !== expectedLook.age;
  });
  expect(wrong, 'every building wears its loaded age model offline').toEqual([]);
  await expect(page.locator('#toolbar [data-tool="build"]')).toBeVisible();
  await context.setOffline(false);
});

// On a first visit there is nothing to update to, so the "New version ready"
// prompt must not appear. It used to, about one visit in ten: the first copy
// could take over the page before its "installed" event was handled.
test('a first visit does not offer an update', async ({ page }) => {
  await openGame(page);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30_000 });
  await page.waitForTimeout(2_000);
  await expect(page.locator('#update')).toHaveCount(0);
});

test('a village keeps drawing its newest loaded looks while the next age is still loading, then swaps when it arrives', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  let releaseAge2!: () => void;
  const age2Gate = new Promise<void>((resolve) => { releaseAge2 = resolve; });
  await page.route('**/models-a2*.bin', async (route) => {
    await age2Gate;
    await route.continue();
  });

  // Start as a Hamlet (age 1) with a town hall and a field ready to step into Village (age 2).
  await openGame(page);

  // Move the village to era 1 (Village -> age 2) while models-a2.bin is still held in flight.
  await page.evaluate(() => {
    const g = (window as GameWindow).meadowmere!;
    const hall = g.state.buildings.find((b) => b.kind === 'townhall')!;
    hall.kind = 'townhall_2';
    g.state.era = 1;
    g.state.rev++;
  });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

  // While age 2 is still loading, no building is missing or a placeholder: every look falls back to age 1.
  const whileLoading = await page.evaluate(() => {
    const g = (window as GameWindow).meadowmere!;
    const r = g.renderer as unknown as {
      buildingModel(id: number): string | undefined;
      models: { has(key: string): boolean; hasAge(age: number): boolean };
    };
    return {
      hasAge2: r.models.hasAge(2),
      hall: r.buildingModel(g.state.buildings.find((b) => b.kind === 'townhall_2')!.id),
      missing: g.state.buildings.filter((b) => {
        const key = r.buildingModel(b.id);
        return key !== undefined && !r.models.has(key);
      }).length,
    };
  });
  expect(whileLoading.hasAge2).toBe(false);
  expect(whileLoading.hall).toBe('townhall_a1');
  expect(whileLoading.missing).toBe(0);

  // Release models-a2.bin and verify the hall swaps seamlessly to townhall_a2 with zero errors.
  releaseAge2();
  await expect.poll(() => page.evaluate(() => {
    const g = (window as GameWindow).meadowmere!;
    const r = g.renderer as unknown as {
      buildingModel(id: number): string | undefined;
      models: { has(key: string): boolean; hasAge(age: number): boolean };
    };
    const hall = g.state.buildings.find((b) => b.kind === 'townhall_2')!;
    const key = r.buildingModel(hall.id);
    return { hasAge2: r.models.hasAge(2), key, loaded: key ? r.models.has(key) : false };
  }), { timeout: 15_000 }).toEqual({ hasAge2: true, key: 'townhall_a2', loaded: true });

  expect(errors).toEqual([]);
  await context.close();
});
