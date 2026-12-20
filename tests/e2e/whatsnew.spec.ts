// After an update, a returning player sees what changed; a new player does not; Settings shows it again.

import { expect } from '@playwright/test';
import { CHANGELOG } from '../../src/ui/changelog';
import { SAVE_KEY, openGame, test, waitForGame } from './helpers';

test.use({ serviceWorkers: 'block' });

test('a returning player sees What\'s new once after an update, and can read it again in Settings', async ({ page }) => {
  // A first visit makes a village and marks every note as read.
  await openGame(page);
  await expect(page.locator('#sheet h2', { hasText: "What's new" })).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { meadowmere: { save(): void } }).meadowmere.save());
  expect(await page.evaluate((k) => !!localStorage.getItem(k), SAVE_KEY)).toBe(true);

  // Pretend the player last saw an older version: the note shows once.
  await page.evaluate(() => localStorage.setItem('meadowmere.whatsnew.seen', 'an-older-version'));
  await page.reload();
  await waitForGame(page);
  const sheet = page.locator('#sheet');
  await expect(sheet.locator('h2')).toHaveText("What's new");
  await expect(sheet).toContainText(CHANGELOG[0]!.items[0]!.slice(3, 30));
  await sheet.locator('[data-act="close"]').last().click();
  await expect(sheet).toBeHidden();

  await page.reload();
  await waitForGame(page);
  await expect(page.locator('#sheet h2', { hasText: "What's new" })).toHaveCount(0);

  // Settings → What's new opens it again.
  await page.locator('#btn-settings').click();
  await page.locator('[data-settings="Village"]').tap();
  await page.locator('[data-act="whatsnew"]').click();
  await expect(sheet.locator('h2')).toHaveText("What's new");
});
