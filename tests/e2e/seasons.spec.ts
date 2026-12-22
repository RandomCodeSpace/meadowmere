// The seasons on screen: the chip shows the season beside the weather, a tap
// lists what the season and the weather are doing for the farm, a new season
// is announced, and the seed cards say which crops are in season. Every
// season and snow are drawn for a moment with no console errors.

import { expect, type Page } from '@playwright/test';
import { DAY_SECONDS, DAY_START, SEASON_DAYS, WEATHER_SPELL_SECONDS, type Season, type WeatherKind } from '../../src/sim/defs';
import { seasonAt, spellAt, spellWeather } from '../../src/sim/weather';
import { openGame, pickCrop, setState, snapshot, tapTool, test, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

const SEASON_SECONDS = SEASON_DAYS * DAY_SECONDS;

/** Game time a little into the first spell of `kind` in `season`, by day, from year `year` on. (Some villages wait years for one.) */
function timeOf(seed: number, season: Season, kind: WeatherKind, year = 1): number {
  const yearStart = year * 4 * SEASON_SECONDS - DAY_START * DAY_SECONDS;
  for (let k = spellAt(yearStart); k < spellAt(yearStart) + 2000; k++) {
    const time = k * WEATHER_SPELL_SECONDS + 30;
    if (seasonAt({ time }) !== season || spellWeather(seed, k) !== kind) continue;
    const day = (time / DAY_SECONDS + DAY_START) % 1;
    if (day > 0.36 && day < 0.62) return time;
  }
  throw new Error(`no ${kind} by day in ${season}`);
}

async function jumpTo(page: Page, time: number): Promise<void> {
  await page.evaluate((t) => {
    const game = (window as GameWindow).meadowmere!;
    game.state.time = t;
    game.advance(1);
  }, time);
  await page.waitForTimeout(400);
}

test('the chip shows the season, and a tap lists what the season and the weather do for the farm', async ({ page }) => {
  await openGame(page);
  await setState(page, { level: 5 });
  const chip = page.locator('#sky');
  await expect(chip).toHaveAttribute('aria-label', /Spring/);
  await chip.tap();
  const toasts = page.locator('#toasts');
  const panel = page.locator('#panel[data-view="sky"]');
  await expect(panel.locator('h2')).toHaveText('Spring 1/3');
  await expect(panel.getByRole('group', { name: 'Faster now' }).getByRole('img', { name: /^Potatoes \+\d+%$/ })).toBeVisible();
  await panel.locator('.close').tap();

  // Rain in autumn: the new season is announced, and the chip's list says what the rain does.
  const { seed } = await snapshot(page);
  await jumpTo(page, timeOf(seed, 'autumn', 'rain'));
  await expect(chip).toHaveAttribute('aria-label', /Autumn, rain/);
  await expect(toasts).toContainText('Autumn has come');
  await chip.tap();
  await expect(panel.getByRole('img', { name: 'Rain now' })).toBeVisible();
  // The rain waters every crop. Of the goods, only what the village makes shows.
  const faster = panel.getByRole('group', { name: 'Faster now' });
  await expect(faster.getByRole('img', { name: /^Wheat \+/ })).toBeVisible();
  await expect(faster.getByRole('img', { name: /^Mushrooms/ })).toHaveCount(0);
});

test('the seed cards say which crops are in season and which grow slowly', async ({ page }) => {
  await openGame(page);
  await setState(page, { level: 10, coins: 5000 });
  const { seed } = await snapshot(page);
  await jumpTo(page, timeOf(seed, 'autumn', 'cloudy'));
  await tapTool(page, 'seed');
  const card = (crop: string) => page.locator(`#cards .card[data-crop="${crop}"]`);
  await expect(card('pumpkin').locator('.season')).toHaveClass(/good/);
  await expect(card('pumpkin')).toHaveAttribute('aria-label', /, in season$/);
  for (const crop of ['potato', 'corn']) await expect(card(crop).locator('.season')).toHaveCount(0);
  // Picked, a crop says so in words too.
  await pickCrop(page, 'pumpkin');
  await expect(page.locator('#palette .note')).toContainText('In season');
  // Spring the next year: the cards change with it.
  await jumpTo(page, timeOf(seed, 'spring', 'clear', 2));
  await expect(card('potato').locator('.season')).toHaveClass(/good/);
  await expect(card('potato')).toHaveAttribute('aria-label', /, in season$/);
  await expect(card('pumpkin').locator('.season')).toHaveClass(/slow/);
  await expect(card('pumpkin')).toHaveAttribute('aria-label', /, slow now$/);
});

test('every season and snow are drawn with nothing going wrong', async ({ page }) => {
  await openGame(page);
  const { seed } = await snapshot(page);
  for (const [season, kind] of [['summer', 'clear'], ['autumn', 'cloudy'], ['winter', 'snow'], ['winter', 'cloudy'], ['spring', 'rain']] as const) {
    await jumpTo(page, timeOf(seed, season, kind));
    await expect(page.locator('#sky')).toHaveAttribute('aria-label', new RegExp(season, 'i'));
    await page.evaluate(() => (window as GameWindow).meadowmere!.advance(3));
    await page.waitForTimeout(300);
  }
});
