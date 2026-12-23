// Offline support: the production build's service worker on a first visit,
// with a fresh browser context (no cache, no save from an earlier run).

import { expect } from '@playwright/test';
import { BUILD_GROUPS } from '../../src/sim/categories';
import { LAST_AGE, lookModel, lookOf } from '../../src/sim/looks';
import { serialize } from '../../src/sim/save';
import { insertBuilding, newGame, TOWNHALL_X, TOWNHALL_Y } from '../../src/sim/state';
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
  }), { timeout: 30_000 }).toEqual([...Array.from({ length: LAST_AGE }, (_, i) => `models-a${i + 1}.bin`), 'models-base.bin']);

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

  // Start as a Hamlet (age 1) with a hall, cottage with residents, street pieces and an L-shaped fence corner.
  const hamlet = newGame(20261222);
  const clearAndPut = (kind: Parameters<typeof insertBuilding>[1], x: number, y: number): number => {
    const def = hamlet.byId.get(hamlet.grid[y * 96 + x]!) ?? null;
    if (def) {
      hamlet.buildings = hamlet.buildings.filter((b) => b.id !== def.id);
      hamlet.byId.delete(def.id);
      for (let i = 0; i < hamlet.grid.length; i++) if (hamlet.grid[i] === def.id) hamlet.grid[i] = 0;
    }
    return insertBuilding(hamlet, kind, x, y).id;
  };
  const fenceCornerId = clearAndPut('fence', TOWNHALL_X - 3, TOWNHALL_Y + 3);
  const fenceStraightId = clearAndPut('fence', TOWNHALL_X - 4, TOWNHALL_Y + 3);
  clearAndPut('fence', TOWNHALL_X - 3, TOWNHALL_Y + 2);
  const lampId = clearAndPut('lamp', TOWNHALL_X - 2, TOWNHALL_Y + 3);
  const cartId = clearAndPut('cart', TOWNHALL_X - 1, TOWNHALL_Y + 3);
  const benchId = clearAndPut('bench', TOWNHALL_X, TOWNHALL_Y + 3);
  await page.addInitScript(({ key, data }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data));
  }, { key: SAVE_KEY, data: serialize(hamlet, Date.now()) });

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

  // While age 2 is still loading, no building, fence, street piece or villager uses a placeholder: all fall back to age 1.
  const ids = { fenceCornerId, fenceStraightId, lampId, cartId, benchId };
  const whileLoading = await page.evaluate((ref) => {
    const g = (window as GameWindow).meadowmere!;
    const r = g.renderer as unknown as {
      buildingModel(id: number): string | undefined;
      citizenAge: number;
      models: { has(key: string): boolean; hasAge(age: number): boolean; placeholderKeys: readonly string[] };
    };
    return {
      hasAge2: r.models.hasAge(2),
      placeholders: r.models.placeholderKeys,
      hall: r.buildingModel(g.state.buildings.find((b) => b.kind === 'townhall_2')!.id),
      fenceCorner: r.buildingModel(ref.fenceCornerId),
      fenceStraight: r.buildingModel(ref.fenceStraightId),
      lamp: r.buildingModel(ref.lampId),
      cart: r.buildingModel(ref.cartId),
      bench: r.buildingModel(ref.benchId),
      citizenAge: r.citizenAge,
      missing: g.state.buildings.filter((b) => {
        const key = r.buildingModel(b.id);
        return key !== undefined && !r.models.has(key);
      }).length,
    };
  }, ids);
  expect(whileLoading).toEqual({
    hasAge2: false,
    placeholders: [],
    hall: 'townhall_a1',
    fenceCorner: 'fence_corner_a1',
    fenceStraight: 'fence_a1',
    lamp: 'lamp_a1',
    cart: 'cart_a1',
    bench: 'bench_a1',
    citizenAge: 1,
    missing: 0,
  });

  // Release models-a2.bin and verify every building, fence, street piece and villager swaps seamlessly to age 2.
  releaseAge2();
  await expect.poll(() => page.evaluate((ref) => {
    const g = (window as GameWindow).meadowmere!;
    const r = g.renderer as unknown as {
      buildingModel(id: number): string | undefined;
      citizenAge: number;
      models: { has(key: string): boolean; hasAge(age: number): boolean; placeholderKeys: readonly string[] };
    };
    const hall = g.state.buildings.find((b) => b.kind === 'townhall_2')!;
    return {
      hasAge2: r.models.hasAge(2),
      placeholders: r.models.placeholderKeys,
      hall: r.buildingModel(hall.id),
      fenceCorner: r.buildingModel(ref.fenceCornerId),
      fenceStraight: r.buildingModel(ref.fenceStraightId),
      lamp: r.buildingModel(ref.lampId),
      cart: r.buildingModel(ref.cartId),
      bench: r.buildingModel(ref.benchId),
      citizenAge: r.citizenAge,
    };
  }, ids), { timeout: 15_000 }).toEqual({
    hasAge2: true,
    placeholders: [],
    hall: 'townhall_a2',
    fenceCorner: 'fence_corner_a2',
    fenceStraight: 'fence_a2',
    lamp: 'lamp_a2',
    cart: 'cart_a2',
    bench: 'bench_a2',
    citizenAge: 2,
  });

  expect(errors).toEqual([]);
  await context.close();
});

test('offline 8 seconds after the first visit, every picture on the first tab of Build is there, and an uncached picture stays quiet and recovers online', async ({ page, context }) => {
  const began = Date.now();
  await openGame(page);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15_000 });
  const left = 8_000 - (Date.now() - began);
  if (left > 0) await page.waitForTimeout(left);

  await context.setOffline(true);
  await page.locator('#toolbar [data-tool="build"]').tap();
  await expect(page.locator('#palette')).toBeVisible();

  // Every picture on the first tab of Build (including opening-age cards such as tavern/bakery) is a real 160 px thumbnail.
  const firstTabCount = BUILD_GROUPS[0]!.kinds.length;
  await expect.poll(() => page.evaluate(() => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>('#cards img.pic')];
    return { count: imgs.length, missing: imgs.filter((i) => !i.complete || i.naturalWidth < 100).map((i) => i.getAttribute('src')) };
  })).toEqual({ count: firstTabCount, missing: [] });

  // Drop one picture from the Work tab out of the SW cache while offline: it shows a quiet 1x1 empty tile with no console error,
  // then loads cleanly once the network is back.
  await page.evaluate(async () => {
    const keys = await caches.keys();
    for (const k of keys) {
      const cache = await caches.open(k);
      for (const req of await cache.keys()) {
        if (/\/thumbs\/mine_a4\.[0-9a-f]+\.png$/.test(new URL(req.url).pathname)) await cache.delete(req);
      }
    }
  });
  await page.locator('#palette [data-group="work"]').tap();
  const mineImg = page.locator('#cards [data-kind="mine"] img.pic');
  await expect(mineImg).toBeVisible();
  await expect.poll(() => mineImg.evaluate((el) => ({ complete: (el as HTMLImageElement).complete, w: (el as HTMLImageElement).naturalWidth })))
    .toEqual({ complete: true, w: 1 });

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => mineImg.evaluate((el) => (el as HTMLImageElement).naturalWidth >= 100)).toBe(true);
});
