// The phone check behind the five taps on the version: it flies over the
// village by itself, changes nothing in it, and ends with a report to copy.

import { expect, type Page } from '@playwright/test';
import { openSettings, SAVE_KEY, test, waitForGame, type GameHandle } from './helpers';

test.use({ serviceWorkers: 'block' });

type Handle = GameHandle & {
  check: unknown;
  startCheck(pace?: number): void;
  stopCheck(done?: boolean): void;
  map: { isOpen: boolean };
  renderer: { view: { x: number; z: number; span: number } };
};
type CheckWindow = Window & { meadowmere: Handle; seen: { before: string; after: string; saves: number; map: boolean; from: { x: number; z: number; span: number } }; copied: string[] };

/** Watches the next check: the village as it would be saved right before and right after it, and every save in between. */
async function watch(page: Page): Promise<void> {
  await page.evaluate((key) => {
    const w = window as unknown as CheckWindow;
    const game = w.meadowmere;
    const village = (): string => {
      game.save();
      return JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!) as object, savedAt: 0 });
    };
    w.seen = { before: '', after: '', saves: 0, map: false, from: { x: 0, z: 0, span: 0 } };
    const [start, stop, save] = [game.startCheck.bind(game), game.stopCheck.bind(game), game.save.bind(game)];
    game.startCheck = (pace) => {
      w.seen.before = village();
      start(pace);
      w.seen.from = { ...(game as unknown as { checkFrom: { x: number; z: number; span: number } }).checkFrom };
    };
    game.stopCheck = (done) => {
      const ran = !!game.check;
      stop(done);
      if (ran) w.seen.after = village();
    };
    game.save = () => {
      if (game.check) w.seen.saves++;
      save();
    };
    const look = (): void => {
      if (game.check && game.map.isOpen) w.seen.map = true;
      requestAnimationFrame(look);
    };
    look();
  }, SAVE_KEY);
}

const seen = (page: Page): Promise<CheckWindow['seen']> => page.evaluate(() => (window as unknown as CheckWindow).seen);

/** The camera is back where it was before the check. */
async function expectBack(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => {
    const w = window as unknown as CheckWindow;
    const { view } = w.meadowmere.renderer;
    const { from } = w.seen;
    return Math.max(Math.abs(view.x - from.x), Math.abs(view.z - from.z), Math.abs(view.span - from.span));
  })).toBeLessThan(0.5);
}

test('a tap anywhere ends the phone check, and the village has not changed', async ({ page }) => {
  await page.goto('./');
  await waitForGame(page);
  await watch(page);
  const settings = await openSettings(page, 'looks');
  await settings.locator('[data-act="version"]').evaluate((el) => {
    for (let i = 0; i < 5; i++) (el as HTMLElement).click();
  });
  await settings.locator('[data-act="phone-check"]').tap();
  const line = page.locator('#phone-check');
  await expect(line).toHaveText(/^Phone check: \d\d s\. Tap to stop$/);
  await expect(page.locator('#panel')).toBeHidden();
  // The line comes with a short calm, so that a double tap on the card does not end it.
  await page.waitForTimeout(700);
  await line.tap();
  await expect(line).toHaveCount(0);
  await expect(page.locator('#toasts')).toContainText('Phone check stopped');
  await expect(page.locator('#panel')).toBeHidden();
  const { before, after, saves } = await seen(page);
  expect(after).toBe(before);
  expect(saves).toBe(0);
  await expectBack(page);
  // Its time runs on.
  const time = await page.evaluate(() => (window as unknown as CheckWindow).meadowmere.state.time);
  await expect.poll(() => page.evaluate(() => (window as unknown as CheckWindow).meadowmere.state.time)).toBeGreaterThan(time);
});

test('the phone check ends with a word and a report to copy, and the village has not changed', async ({ page }) => {
  await page.goto('./');
  await waitForGame(page);
  await watch(page);
  await page.evaluate(() => {
    const w = window as unknown as CheckWindow;
    w.copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (text: string) => (w.copied.push(text) === 1 ? Promise.resolve() : Promise.reject(new Error('refused'))) },
    });
    // Two seconds and a bit for each part.
    w.meadowmere.startCheck(0.15);
  });
  const strip = page.locator('#panel[data-view="phone-check"]');
  await expect(strip).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#phone-check')).toHaveCount(0);
  await expect(strip.locator('h2')).toHaveText(/^(Smooth|Some hitches|Slow|Held at 30)$/);
  const { before, after, saves, map } = await seen(page);
  expect(after).toBe(before);
  expect(saves).toBe(0);
  expect(map, 'the map was one of the parts').toBe(true);

  const copy = strip.locator('[data-act="copy"]');
  await copy.tap();
  await expect(page.locator('#toasts')).toContainText('Copied');
  const text = await page.evaluate(() => (window as unknown as CheckWindow).copied[0]!);
  expect(text).toMatch(/^Meadowmere phone check: /);
  for (const part of ['Normal view', 'Close', 'From high up', 'Map', 'Normal again']) {
    expect(text).toMatch(new RegExp(`^${part}: \\d+ frames a second, slowest 5% \\d+, longest \\d+ ms, [1-9]\\d* draws, \\d+k triangles$`, 'm'));
  }
  // Refused by the phone: the text itself stands there to be copied by hand.
  await copy.tap();
  await expect(strip.locator('textarea')).toHaveValue(text);

  await strip.locator('.close').tap();
  await expect(strip).toBeHidden();
  await expectBack(page);
});
