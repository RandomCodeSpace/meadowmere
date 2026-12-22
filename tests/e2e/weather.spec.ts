// Day, night and weather: the village runs on to dusk, through the night and
// through every kind of weather with no console errors; the weather chip tells
// the hour and the forecast, and both weather settings switch.

import { expect, type Page } from '@playwright/test';
import { DAY_SECONDS, DAY_START, WEATHER_SPELL_SECONDS, type WeatherKind } from '../../src/sim/defs';
import { spellAt, spellWeather, timeOfDay } from '../../src/sim/weather';
import { openGame, snapshot, test, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

/** Runs the village on (the rules, then a few drawn frames). */
async function runOn(page: Page, seconds: number): Promise<void> {
  await page.evaluate((s) => (window as GameWindow).meadowmere!.advance(s), seconds);
  await page.waitForTimeout(400);
}

/** Moves the game clock to the next moment from `from` with this weather, a little into its spell. */
function nextSpell(seed: number, kind: WeatherKind, from: number): number {
  for (let k = spellAt(from) + 1; k < spellAt(from) + 3000; k++) {
    if (spellWeather(seed, k) === kind) return k * WEATHER_SPELL_SECONDS + 30;
  }
  throw new Error(`no ${kind} ahead`);
}

test('time runs on to night and the weather changes, with nothing going wrong', async ({ page }) => {
  await openGame(page);
  const start = await snapshot(page);
  const chip = page.locator('#sky');
  await expect(chip).toBeVisible();
  const label = async (): Promise<string> => (await chip.getAttribute('aria-label'))!;
  const morning = await label();
  expect(morning).toMatch(/Spring, \w+, \d+:\d\d/);

  // On to the night: the hour on the chip moves on and the night look shows.
  const toNight = ((0.9 - DAY_START + 1) % 1) * DAY_SECONDS;
  await runOn(page, toNight);
  const night = await snapshot(page);
  expect(timeOfDay({ time: night.time, localClock: null })).toBeGreaterThan(0.85);
  await expect(chip).toHaveAttribute('aria-label', /(8|9|10|11):\d\d.?PM/);
  expect(await label()).not.toBe(morning);

  // Through every kind of weather, by day and by night, drawn for a moment each.
  let time = night.time;
  for (const kind of ['rain', 'storm', 'drizzle', 'cloudy', 'clear'] as const) {
    time = nextSpell(start.seed, kind, time);
    await page.evaluate((t) => { (window as GameWindow).meadowmere!.state.time = t; }, time);
    await runOn(page, 5);
  }

  // A tap on the chip tells the weather, the hour and what is coming.
  await chip.tap();
  await expect(page.locator('.forecast')).toContainText(/In \d+ min|No change ahead/);
  await expect(page.locator('.sky-xp')).toContainText('XP');
  await expect(page.locator('#guide')).toBeHidden();
  await page.locator('#sheet-card .close').tap();
  await page.locator('#btn-settings').tap();
  await expect(page.locator('.forecast')).toHaveCount(0);
  await expect(page.locator('#toasts')).not.toContainText('XP to level');
});

test('weather effects and the phone clock can be switched in Settings', async ({ page }) => {
  await openGame(page);
  await page.locator('#btn-settings').tap();
  const effects = page.locator('[data-act="toggle"][data-key="weatherFx"]');
  const clock = page.locator('[data-act="toggle"][data-key="followClock"]');
  await expect(effects).toHaveClass(/on/);
  await expect(clock).not.toHaveClass(/on/);
  await effects.tap();
  await clock.tap();
  await expect(page.locator('[data-act="toggle"][data-key="weatherFx"]')).not.toHaveClass(/on/);
  await expect(page.locator('[data-act="toggle"][data-key="followClock"]')).toHaveClass(/on/);
  // The day now follows the phone: the game's state carries its clock.
  await expect.poll(() => page.evaluate(() => (window as GameWindow).meadowmere!.state.localClock)).not.toBeNull();
  const shown = await page.evaluate(() => {
    const now = new Date();
    return { hours: now.getHours(), minutes: now.getMinutes() };
  });
  const day = await page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    return s.localClock! - Math.floor(s.localClock!);
  });
  expect(Math.abs(day * 1440 - (shown.hours * 60 + shown.minutes))).toBeLessThan(2);
  // Both stay set after a reload.
  await page.reload();
  await page.locator('#loading').waitFor({ state: 'detached', timeout: 60_000 });
  await page.locator('#btn-settings').tap();
  await expect(page.locator('[data-act="toggle"][data-key="weatherFx"]')).not.toHaveClass(/on/);
  await expect(page.locator('[data-act="toggle"][data-key="followClock"]')).toHaveClass(/on/);
});
