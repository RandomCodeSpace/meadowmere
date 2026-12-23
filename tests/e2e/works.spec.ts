// A Great Work (src/sim/greatworks.ts) in the game: its card in Build, its place, goods from the stores, and its first step.

import { expect } from '@playwright/test';
import { GREAT_WORKS, GREAT_WORK_STEPS, MAX_LEVEL } from '../../src/sim/defs';
import { serialize } from '../../src/sim/save';
import { newGame, placementError, townHall, xpForLevel } from '../../src/sim/state';
import { SAVE_KEY, openGame, pickBuilding, showAt, tapMap, test, waitForGame, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

type Works = { works: { drawn(kind: string): number }; buildingModel(id: number): string | undefined };

test('an Electric City chooses a place for the Tower of Light, fills it from its stores, and sees its first step', async ({ page }) => {
  const s = newGame(1234);
  townHall(s)!.kind = 'townhall_5';
  s.level = MAX_LEVEL;
  s.xp = xpForLevel(MAX_LEVEL);
  const hall = townHall(s)!;
  // Open ground near the hall.
  let at: { x: number; y: number } | null = null;
  for (let d = 4; d < 14 && !at; d++) for (let x = hall.x - d; x <= hall.x + d && !at; x++) if (placementError(s, 'tower_of_light', x, hall.y + d, true) === null) at = { x, y: hall.y + d };
  await page.addInitScript(({ key, save }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(save));
  }, { key: SAVE_KEY, save: serialize(s, Date.now()) });
  await openGame(page);

  // It waits for its place: Pretty opens on its card, the first of the row.
  await page.locator('#toolbar [data-tool="build"]').tap();
  await page.locator('#tabs [data-group="pretty"]').tap();
  await expect(page.locator('#cards .active')).toHaveAttribute('data-kind', 'tower_of_light');
  await expect(page.locator('#cards .active')).toBeInViewport();
  await page.locator('#palette .close').tap();
  const card = await pickBuilding(page, 'tower_of_light');
  await expect(card).toHaveAttribute('aria-label', 'Tower of Light, yours to put up');
  await tapMap(page, await showAt(page, { x: at!.x + 1.5, y: at!.y + 1.5 }, 14));
  // Its strip opens at once: how it will begin and end, its gift, and a crate for each thing it takes.
  const panel = page.locator('#panel[data-view="landmark"]');
  await expect(panel.locator('.tale b')).toHaveText(`Tower of Light 0/${GREAT_WORK_STEPS}`);
  await expect(panel.locator('.gift')).toContainText(GREAT_WORKS.tower_of_light.gift.short);
  await expect(panel.locator('.phase')).toHaveCount(2);
  for (const pic of await panel.locator('.phase img').all()) expect(await pic.evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth))).toBeGreaterThan(0);
  const [first] = GREAT_WORKS.tower_of_light.steps;
  const place = await page.evaluate(() => (window as GameWindow).meadowmere!.state.buildings.find((b) => b.kind === 'tower_of_light')!.id);

  for (const what of ['food', 'wood'] as const) {
    const crate = panel.locator(`[data-act="bring"][data-what="${what}"]`);
    // The store is far smaller than what the step takes: more than one trip.
    for (let trip = 0; trip < 60 && await crate.count(); trip++) {
      const left = await page.evaluate(({ what, need }) => {
        const { state } = (window as GameWindow).meadowmere!;
        state[what] = what === 'food' ? state.storage : 1000;
        return need - (state.works.tower_of_light?.brought[what] ?? 0);
      }, { what, need: first!.goods[what]! });
      if (left <= 0) break;
      await expect(crate).toBeEnabled();
      await crate.tap();
    }
  }
  await expect(panel.locator('[data-act="bring"]')).toHaveCount(0);
  await expect(panel.locator('.at-work')).toBeVisible();

  await page.evaluate((seconds) => (window as GameWindow).meadowmere!.advance(seconds), first!.seconds + 2);
  await expect(panel.locator('.tale b')).toHaveText(`Tower of Light 1/${GREAT_WORK_STEPS}`);
  // What stood for its place makes way for the step itself.
  const drawn = (): Promise<unknown> => page.evaluate((id) => {
    const r = (window as GameWindow).meadowmere!.renderer as unknown as Works;
    return [r.works.drawn('tower_of_light'), r.buildingModel(id) ?? null];
  }, place);
  await expect.poll(drawn, { timeout: 30_000 }).toEqual([1, null]);

  // It stands: Pretty opens on something else that can be built.
  await panel.locator('.close').tap();
  await page.locator('#toolbar [data-tool="build"]').tap();
  await expect(page.locator('#cards .active')).toHaveCount(1);
  await expect(page.locator('#cards [data-kind="tower_of_light"]')).toHaveCount(0);
  await page.locator('#palette .close').tap();

  await page.evaluate(() => (window as GameWindow).meadowmere!.save());
  await page.reload();
  await waitForGame(page);
  await expect.poll(drawn, { timeout: 30_000 }).toEqual([1, null]);
});
