// A first-time player who reads nothing and only taps where the guide points:
// it must lead them from a fresh village to a built cottage, and then on to the
// next goal. Taps go through Playwright's touchscreen at the pointer's ring.

import { expect, type Page } from '@playwright/test';
import { BUILDINGS } from '../../src/sim/defs';
import { QUESTS } from '../../src/sim/quests';
import { openGame, snapshot, test, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

interface Pointer {
  x: number;
  y: number;
  text: string;
}

/** Where the guide's ring is, or null while it is not showing. */
function pointer(page: Page): Promise<Pointer | null> {
  return page.evaluate(() => {
    const guide = document.getElementById('guide');
    if (!guide || guide.hidden) return null;
    const r = guide.querySelector('.ring')!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, text: guide.querySelector('.tip')!.textContent ?? '' };
  });
}

async function nextPointer(page: Page): Promise<Pointer> {
  await expect.poll(() => pointer(page), { message: 'the guide points at something' }).not.toBeNull();
  return (await pointer(page))!;
}

test('the guide leads a new player from a fresh village to a built cottage', async ({ page }) => {
  await openGame(page);
  const start = await snapshot(page);
  expect(start.buildings.filter((b) => b.kind === 'cottage')).toHaveLength(0);

  // First sight: the numbers say what they are, the debug meter is not there.
  await expect(page.locator('#ui')).toHaveClass(/newbie/);
  await expect(page.locator('#perf')).toBeHidden();
  await expect(page.locator('#xp-text')).toHaveText(/XP to level 2/);

  // Step 1: the pointer is on the Build button.
  const first = await nextPointer(page);
  expect(first.text).toBe('Tap Build');
  const build = await page.locator('#toolbar [data-tool="build"]').boundingBox();
  expect(first.x).toBeGreaterThan(build!.x);
  expect(first.x).toBeLessThan(build!.x + build!.width);
  await page.touchscreen.tap(first.x, first.y);
  await expect(page.locator('#palette')).toBeVisible();
  // The open tool shows its own way out.
  await expect(page.locator('#toolbar [data-tool="build"]')).toHaveText(/Done/);

  // Step 2: the pointer is on free ground on the map; tapping there builds the cottage.
  await expect.poll(async () => (await pointer(page))?.text).toBe('Tap here to build');
  const spot = (await pointer(page))!;
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id, spot)).toBe('game');
  await page.touchscreen.tap(spot.x, spot.y);
  await expect.poll(async () => (await snapshot(page)).buildings.filter((b) => b.kind === 'cottage').length).toBe(1);
  const built = await snapshot(page);
  expect(built.coins).toBe(start.coins - BUILDINGS.cottage.cost + (built.quest > start.quest ? 40 : 0));

  // And on to the next goal: a well, which lives in another part of the menu.
  await expect.poll(async () => (await snapshot(page)).quest).toBe(1);
  await expect.poll(async () => (await pointer(page))?.text).toBe('Open Village');
});

test('a building slid back onto the menu is put back, not built', async ({ page }) => {
  await openGame(page);
  await page.locator('#quest').tap();
  await expect(page.locator('#cards .card[data-kind="cottage"]')).toHaveClass(/active/);
  const spot = await nextPointer(page);
  const menu = (await page.locator('#palette').boundingBox())!;
  const before = await snapshot(page);

  await page.mouse.move(spot.x, spot.y);
  await page.mouse.down();
  await page.mouse.move(spot.x + 20, spot.y - 10, { steps: 5 });
  await expect(page.locator('#place-tip')).toBeVisible();
  await page.mouse.move(menu.x + menu.width / 2, menu.y + menu.height / 2, { steps: 10 });
  await expect(page.locator('#ui')).toHaveClass(/cancelling/);
  await page.mouse.up();

  await expect(page.locator('#ui')).not.toHaveClass(/placing/);
  const after = await snapshot(page);
  expect(after.buildings).toHaveLength(before.buildings.length);
  expect(after.coins).toBe(before.coins);
});

test('the guide leads to wild land for sale and to its Buy button', async ({ page }) => {
  await openGame(page);
  await page.evaluate((goal) => {
    const s = (window as GameWindow).meadowmere!.state;
    s.quest = goal;
    s.level = 5;
    s.coins = 50_000;
  }, QUESTS.findIndex((q) => q.id === 'land1'));
  const before = await snapshot(page);
  // Asking (a tap on the goal) opens the nearest plot for sale; the pointer is on Buy.
  await page.locator('#quest').tap();
  await expect(page.locator('#panel h2', { hasText: 'Wild land' })).toBeVisible();
  await expect.poll(async () => (await pointer(page))?.text).toBe('Tap to buy');
  const buy = (await page.locator('#panel [data-act="buy"]').boundingBox())!;
  const at = (await pointer(page))!;
  expect(at.x).toBeGreaterThan(buy.x);
  expect(at.x).toBeLessThan(buy.x + buy.width);
  await page.touchscreen.tap(at.x, at.y);
  await expect(page.locator('#toasts')).toContainText('The land is yours');
  expect((await snapshot(page)).coins).toBeLessThan(before.coins);
});

test('the guide opens the order board and points at Fill inside it', async ({ page }) => {
  await openGame(page);
  await page.evaluate((goal) => {
    const s = (window as GameWindow).meadowmere!.state;
    s.quest = goal;
    s.level = 3;
    for (const slot of s.orders) {
      slot.order = null;
      slot.readyAt = 1e9;
    }
    s.orders[0] = { order: { id: s.nextOrderId++, items: [{ good: 'wheat', count: 2 }], coins: 30, xp: 3 }, readyAt: 0 };
    s.goods.wheat = 2;
  }, QUESTS.findIndex((q) => q.id === 'order1'));
  await page.locator('#quest').tap();
  await expect(page.locator('#sheet-card h2', { hasText: 'Order board' })).toBeVisible();
  await expect.poll(async () => (await pointer(page))?.text).toBe('Tap Fill');
  // The board ignores taps for a moment after it opens.
  await page.waitForTimeout(500);
  const at = (await pointer(page))!;
  await page.touchscreen.tap(at.x, at.y);
  await expect.poll(async () => (await snapshot(page)).stats.filled).toBe(1);
});

test('pointing at a tab of the build menu, the hand and its label stay off the goal', async ({ page }) => {
  await openGame(page);
  await page.locator('#toolbar [data-tool="build"]').tap();
  await expect(page.locator('#palette')).toBeVisible();

  /** Whether the hand or its label touches the goal (or the level above it), or the hand the tab, over a few bobs. */
  const clear = (tab: string): Promise<string[]> => page.evaluate(async (category) => {
    const box = (el: Element): DOMRect => el.getBoundingClientRect();
    const hit = (a: DOMRect, b: DOMRect): boolean => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5
      && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const found = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const hand = box(document.querySelector('#guide .hand')!);
      const tip = box(document.querySelector('#guide .tip')!);
      const goal = box(document.getElementById('progress')!);
      if (hit(hand, goal)) found.add('hand on the goal');
      if (hit(tip, goal)) found.add('label on the goal');
      if (hit(hand, box(document.querySelector(`#tabs [data-category="${category}"]`)!))) found.add('hand on the tab');
      await new Promise((done) => setTimeout(done, 80));
    }
    return [...found];
  }, tab);

  // The cottage goal with the farm open: back to the leftmost tab, under the goal.
  await page.locator('#tabs [data-category="farm"]').tap();
  await expect.poll(async () => (await pointer(page))?.text).toBe('Open Homes');
  expect(await clear('homes')).toEqual([]);

  // The field goal with the homes open: the next tab along.
  await page.locator('#tabs [data-category="homes"]').tap();
  await page.evaluate((goal) => {
    const s = (window as GameWindow).meadowmere!.state;
    s.quest = goal;
    s.rev++;
  }, QUESTS.findIndex((q) => q.id === 'field'));
  await expect.poll(async () => (await pointer(page))?.text).toBe('Open Farm');
  expect(await clear('farm')).toEqual([]);
});
