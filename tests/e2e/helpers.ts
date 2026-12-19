// Shared pieces of the end-to-end tests: the page's game handle, a fixture that
// fails a test on any console error, and a compact snapshot of the game state.

import { expect, test as base, type Page } from '@playwright/test';
import type { BuildingKind, CropKind } from '../../src/sim/defs';
import type { GameState } from '../../src/sim/state';

/** What the page exposes as `window.meadowmere` (the running Game in src/main.ts). */
export interface GameHandle {
  state: GameState;
  advance(seconds: number): void;
  renderer: { groundToScreen(x: number, y: number, height?: number): { x: number; y: number } };
}
export type GameWindow = Window & { meadowmere?: GameHandle };

export interface Snapshot {
  time: number;
  coins: number;
  food: number;
  storage: number;
  population: number;
  quest: number;
  level: number;
  stats: { built: number; planted: number; harvested: number };
  buildings: { id: number; kind: BuildingKind; x: number; y: number; crop: CropKind | null; plantedAt: number }[];
}

/** Fails the test on any console error or uncaught exception, from load to finish. */
export const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
    });
    page.on('pageerror', (error) => errors.push(`uncaught: ${error.message}`));
    await use(errors);
    expect(errors, 'console errors or uncaught exceptions on the page').toEqual([]);
  }, { auto: true }],
});

export async function openGame(page: Page): Promise<void> {
  await page.goto('/');
  await waitForGame(page);
}

/** Waits for the loading screen to go and the game to be running. */
export async function waitForGame(page: Page): Promise<void> {
  await page.locator('#loading').waitFor({ state: 'detached', timeout: 60_000 });
  await page.waitForFunction(() => !!(window as GameWindow).meadowmere);
}

export function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const s = (window as GameWindow).meadowmere!.state;
    return {
      time: s.time, coins: s.coins, food: s.food, storage: s.storage, population: s.population,
      quest: s.quest, level: s.level, stats: { ...s.stats },
      buildings: s.buildings.map((b) => ({
        id: b.id, kind: b.kind, x: b.x, y: b.y, crop: b.crop?.kind ?? null, plantedAt: b.crop?.plantedAt ?? 0,
      })),
    };
  });
}
