// After an update a letter waits for a returning player, and never opens by itself; a new player gets none; Settings shows it again.

import { expect } from '@playwright/test';
import { CHANGELOG } from '../../src/ui/changelog';
import { SAVE_KEY, openGame, test, waitForGame } from './helpers';

test.use({ serviceWorkers: 'block' });

test('a returning player sees What\'s new once after an update, and can read it again in Settings', async ({ page }) => {
  // A first visit makes a village and marks every note as read.
  await openGame(page);
  const letter = page.locator('#btn-news');
  await expect(letter).toBeHidden();
  await page.evaluate(() => (window as unknown as { meadowmere: { save(): void } }).meadowmere.save());
  expect(await page.evaluate((k) => !!localStorage.getItem(k), SAVE_KEY)).toBe(true);

  // Pretend the player last saw an older version: the letter waits, visit after visit, until it is read.
  await page.evaluate(() => localStorage.setItem('meadowmere.whatsnew.seen', 'an-older-version'));
  await page.reload();
  await waitForGame(page);
  const sheet = page.locator('#panel');
  await expect(letter).toBeVisible();
  await expect(sheet).toBeHidden();
  await page.reload();
  await waitForGame(page);
  await letter.tap();
  await expect(sheet.locator('h2')).toHaveText('What’s new');
  await expect(sheet).toContainText(CHANGELOG[0]!.items[0]!.slice(3, 30));
  await sheet.locator('.close').click();
  await expect(sheet).toBeHidden();
  await expect(letter).toBeHidden();

  await page.reload();
  await waitForGame(page);
  await expect(letter).toBeHidden();

  // Settings → What's new opens it again.
  await page.locator('#btn-settings').click();
  await page.locator('#panel [data-tab="village"]').tap();
  await page.locator('[data-act="whatsnew"]').click();
  await expect(sheet.locator('h2')).toHaveText('What’s new');
});
