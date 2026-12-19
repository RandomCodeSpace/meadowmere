// A first-time player who reads nothing and only taps where the guide points:
// it must lead them from a fresh village to a built cottage, and then on to the
// next goal. Taps go through Playwright's touchscreen at the pointer's ring.

import { expect, type Page } from '@playwright/test';
import { BUILDINGS } from '../../src/sim/defs';
import { openGame, snapshot, test } from './helpers';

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
