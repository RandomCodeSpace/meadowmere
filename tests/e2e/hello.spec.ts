// The friendly side of a village: a new one starts quietly, newcomers say who
// they are, and open ground and boats answer a tap.

import { expect, type Page } from '@playwright/test';
import { BUILDINGS } from '../../src/sim/defs';
import { villagerName } from '../../src/sim/inspect';
import { QUESTS } from '../../src/sim/quests';
import { serialize } from '../../src/sim/save';
import { TOWNHALL_X, TOWNHALL_Y, insertBuilding, newGame, removeBuilding } from '../../src/sim/state';
import { SAVE_KEY, findSpot, openGame, showAt, tapMap, tapTool, test, waitForGame, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

/** Where every number and button stands, seen or not. */
const places = (page: Page): Promise<Record<string, string>> => page.evaluate(() => Object.fromEntries(
  [...document.querySelectorAll('#progress > *, #places .tool:not([hidden]), #toolbar .tool')].map((el) => {
    const r = el.getBoundingClientRect();
    return [el.id || (el as HTMLElement).dataset.tool!, [r.left, r.top].map(Math.round).join()];
  }),
));

test('a new village starts quietly, and each thing appears in its place when it first means something', async ({ page }) => {
  await page.goto('/');
  await waitForGame(page, true);
  for (const there of ['#stat-coins', '#quest', '#sky', '#btn-settings', '#toolbar [data-tool="build"]']) await expect(page.locator(there)).toBeVisible();
  const later = ['#stat-food', '#stat-frame', '#stat-wall', '#stat-pop', '#stat-happy', '#btn-orders', '#btn-town', '#toolbar [data-tool="seed"]'];
  for (const it of later) await expect(page.locator(it)).toBeHidden();
  const before = await places(page);

  await (await tapTool(page, 'build')).locator('[data-kind="cottage"]').tap();
  const spot = await findSpot(page, BUILDINGS.cottage.w, BUILDINGS.cottage.h);
  await tapMap(page, spot.centres[0]!);
  await expect(page.locator('#stat-pop')).toBeVisible();
  await expect(page.locator('#stat-happy')).toBeVisible();
  await expect(page.locator('#toasts')).toContainText('Villagers can move in now');
  await expect(page.locator('#stat-food')).toBeHidden();
  await page.locator('#palette .close').tap();

  await page.evaluate((quest) => {
    const s = (window as GameWindow).meadowmere!.state;
    s.quest = quest;
    s.stats.filled = 1;
    s.wood = 2;
  }, QUESTS.findIndex((q) => q.id === 'order1'));
  for (const it of ['#btn-orders', '#btn-town', '#stat-frame']) await expect(page.locator(it)).toBeVisible();
  await expect.poll(() => places(page)).toEqual(before);

  // What has appeared stays, and the rest goes on waiting.
  await page.evaluate(() => {
    const game = (window as GameWindow).meadowmere!;
    game.state.wood = 0;
    game.save();
  });
  await page.reload();
  await waitForGame(page, true);
  for (const it of ['#btn-orders', '#btn-town', '#stat-frame', '#stat-pop']) await expect(page.locator(it)).toBeVisible();
  for (const it of ['#stat-wall', '#toolbar [data-tool="seed"]']) await expect(page.locator(it)).toBeHidden();
});

test('a village from before shows everything, and its first newcomer says hello by name', async ({ page }) => {
  const state = newGame(7);
  for (const b of [...state.buildings]) {
    if (b.id < state.wildBelow && Math.abs(b.x - TOWNHALL_X) < 12 && Math.abs(b.y - TOWNHALL_Y) < 12) removeBuilding(state, b.id);
  }
  const home = insertBuilding(state, 'cottage', TOWNHALL_X + 5, TOWNHALL_Y);
  insertBuilding(state, 'well', TOWNHALL_X + 5, TOWNHALL_Y + 3);
  insertBuilding(state, 'market', TOWNHALL_X + 1, TOWNHALL_Y + 5);
  const save = serialize(state, Date.now());
  await page.addInitScript(({ key, save }) => {
    localStorage.setItem(key, JSON.stringify(save));
    // Every label over the village, written down as it comes: on a slow machine it may be gone before the test looks.
    const labels: string[] = [];
    (window as unknown as { labels: string[] }).labels = labels;
    document.addEventListener('DOMContentLoaded', () => {
      const bubble = document.getElementById('bubble')!;
      new MutationObserver(() => labels.push(bubble.textContent!)).observe(bubble, { childList: true });
    });
  }, { key: SAVE_KEY, save });
  await page.goto('/');
  await waitForGame(page, true);
  await expect(page.locator('#ui .yet')).toHaveCount(0);

  await showAt(page, { x: home.x + 1, y: home.y + 1 }, 18);
  const view = (): Promise<string> => page.evaluate(() => {
    const { x, z, span } = ((window as GameWindow).meadowmere!.renderer as unknown as { view: { x: number; z: number; span: number } }).view;
    return [x, z, span].map((n) => n.toFixed(2)).join();
  });
  const before = await view();
  // The village plays on until somebody has moved in, and then until they step out. (Drawn slowly, a minute is only seconds of play.)
  const play = (out: boolean): Promise<number> => page.evaluate(({ home, out }) => {
    const game = (window as GameWindow).meadowmere!;
    for (let tenths = 0; tenths < 3000; tenths++) {
      const first = game.state.citizens.find((c) => c.home === home);
      if (first && !(out && first.hidden)) return first.id;
      game.advance(0.1);
    }
    return 0;
  }, { home: home.id, out });
  const newcomer = await play(false);
  expect(newcomer, 'somebody moves in').toBeGreaterThan(0);
  // The game hears of it with its next picture.
  await page.waitForFunction(() => (window as GameWindow).meadowmere!.state.events.length === 0);
  expect(await play(true), 'the same villager is the first to step out').toBe(newcomer);
  const hello = `Hello, I am ${villagerName(newcomer, state.seed)}!`;
  await expect.poll(() => page.evaluate(() => (window as unknown as { labels: string[] }).labels), { timeout: 30_000 }).toContain(hello);
  expect(await view(), 'the camera stays').toBe(before);
  // It goes by itself.
  await expect(page.locator('#bubble')).toBeHidden({ timeout: 40_000 });
});

test('open ground rustles under a finger, and a ship at anchor rings its bell', async ({ page }) => {
  await openGame(page);
  await page.evaluate(() => {
    const game = (window as GameWindow).meadowmere! as unknown as { audio: { play(name: string, o?: object): void }; state: { citizens: unknown[] } };
    const heard: string[] = [];
    (window as unknown as { heard: string[] }).heard = heard;
    const play = game.audio.play.bind(game.audio);
    game.audio.play = (name, o) => {
      heard.push(name);
      play(name, o);
    };
  });
  const heard = (): Promise<string[]> => page.evaluate(() => (window as unknown as { heard: string[] }).heard);
  const spot = await findSpot(page, 3, 3);
  await tapMap(page, spot.centres[0]!);
  await expect.poll(heard).toContain('rustle');
  await expect(page.locator('#bubble')).toBeHidden();

  const ship = await page.evaluate(() => ((window as GameWindow).meadowmere!.renderer as unknown as { ships: { berths: { x: number; z: number }[] } }).ships.berths[0]!);
  const at = await showAt(page, { x: ship.x, y: ship.z }, 14);
  // Drawn there first: it is left out while off the screen.
  await page.waitForTimeout(500);
  await tapMap(page, at);
  await expect(page.locator('#bubble')).toHaveText('Ahoy!');
  expect(await heard()).toContain('bell');
});
