// On a computer, a right click on the map (or Escape) puts Build, Plant or
// Clear away, and with no tool out closes what is open.

import { expect } from '@playwright/test';
import { expectMapAt, openGame, test } from './helpers';

test.use({ serviceWorkers: 'block' });

test('a right click or Escape puts the Build, Plant or Clear tool away', async ({ page }) => {
  await openGame(page);
  const box = (await page.locator('#game').boundingBox())!;
  // A spot in the middle of the map, clear of the interface.
  const mid = { x: box.x + box.width / 2, y: box.y + box.height * 0.4 };
  await expectMapAt(page, mid);

  for (const tool of ['build', 'seed', 'remove'] as const) {
    const button = page.locator(`#toolbar [data-tool="${tool}"]`);
    await button.click();
    await expect(button).toHaveClass(/active/);
    await page.mouse.click(mid.x, mid.y, { button: 'right' });
    await expect(button).not.toHaveClass(/active/);
    await expect(page.locator('#palette')).toBeHidden();
  }

  const build = page.locator('#toolbar [data-tool="build"]');
  await build.click();
  await expect(build).toHaveClass(/active/);
  await page.keyboard.press('Escape');
  await expect(build).not.toHaveClass(/active/);
  await expect(page.locator('#palette')).toBeHidden();
});
