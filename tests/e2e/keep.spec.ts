// A save the game cannot read as a whole opens all the same, and stays on the device as it was.
import { expect } from '@playwright/test';
import { serialize } from '../../src/sim/save';
import { TOWNHALL_X, TOWNHALL_Y, insertBuilding, newGame } from '../../src/sim/state';
import { SAVE_KEY, test, waitForGame, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

test('a village with a damaged part opens with all its buildings, says so, and is saved whole again', async ({ page }) => {
  const state = newGame(7);
  insertBuilding(state, 'cottage', TOWNHALL_X + 5, TOWNHALL_Y);
  const damaged = JSON.stringify({ ...serialize(state, Date.now()), fe: [[1e6, 0, 0, 0], -1, [], 0, 0, 0, 0] });
  await page.addInitScript(({ key, damaged }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, damaged);
  }, { key: SAVE_KEY, damaged });
  await page.goto('/');
  await waitForGame(page, true);
  await expect(page.locator('#toasts')).toContainText('A small part of your village could not be read');
  const buildings = (): Promise<number> => page.evaluate(() => (window as GameWindow).meadowmere!.state.buildings.length);
  expect(await buildings()).toBe(state.buildings.length);
  expect(await page.evaluate(() => localStorage.getItem('meadowmere.save.kept'))).toBe(damaged);

  await page.evaluate(() => (window as GameWindow).meadowmere!.save());
  await page.reload();
  await waitForGame(page, true);
  expect(await buildings()).toBe(state.buildings.length);
  await expect(page.locator('#toasts')).not.toContainText('could not be read');
});
