// A player who only follows the hand in a late city with full stores and no Great Work begun, by taps where the hand points
// on the screen, until all three have goods. Between two things done the hand never comes back to what it showed already.
// tests/late-hand.test.ts plays ten minutes of the same without a screen.

import { expect, type Page } from '@playwright/test';
import { GREAT_WORK_KINDS } from '../../src/sim/defs';
import save from '../fixtures/sky-city-late.json' with { type: 'json' };
import { deeds } from '../helpers';
import { SAVE_KEY, openGame, test, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

/** Village time between two taps, and how many taps the hand may need: 13 when this was written. */
const BETWEEN = 4;
const MOST_TAPS = 30;

interface Led {
  glide: unknown;
  selected: { id: number } | null;
  guide: { lastPress: number; byGoal: boolean; step: { id?: number } | null; key: string };
}

/** What the hand points at once it rests there, and the building this is about; null when it stays silent. */
const pointed = (page: Page): Promise<{ key: string; id: number; x: number; y: number } | null> => page.evaluate(async () => {
  const game = (window as unknown as { meadowmere: Led }).meadowmere;
  const { guide } = game;
  // The player has looked for long enough.
  guide.lastPress = 0;
  let last = '';
  // Until the game has drawn pictures with the hand in one place. Its place is worked out eight times a second.
  for (let still = 0, tries = 0; tries < 40; tries++) {
    await new Promise((done) => setTimeout(done, 70));
    await new Promise(requestAnimationFrame);
    const ring = document.querySelector('#guide:not([hidden]) .ring')?.getBoundingClientRect();
    const [x, y] = ring ? [ring.left + ring.width / 2, ring.top + ring.height / 2] : [0, 0];
    const key = ring && guide.step && !game.glide ? `${guide.byGoal ? 'goal' : guide.key} “${document.querySelector('#guide .tip')!.textContent}”` : '';
    const now = `${key} ${Math.round(x)} ${Math.round(y)}`;
    still = key && now === last ? still + 1 : 0;
    last = now;
    if (still >= 2) return { key, id: guide.step!.id ?? game.selected?.id ?? 0, x, y };
  }
  return null;
});

const done = (page: Page, id: number): Promise<string> => page.evaluate(`(${deeds.toString()})(window.meadowmere.state, ${id})`);

test('in a late Sky City the hand leads to all three Great Works and never goes in a circle', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'iphone-webkit', 'runs once in landscape');
  await page.addInitScript(({ key, save }) => {
    localStorage.setItem(key, JSON.stringify(save));
    // Its first picture comes sooner without these.
    localStorage.setItem('meadowmere.settings.v1', JSON.stringify({ shadows: false, sharpness: 'saver', weatherFx: false, sound: false }));
  }, { key: SAVE_KEY, save: save as unknown });
  await openGame(page);
  // From here on nothing is painted: the camera, the hand and the taps work as ever, and a large city is slow to paint here.
  await page.evaluate(() => {
    const { renderer } = (window as unknown as { meadowmere: { renderer: { renderer: { render: unknown } } } }).meadowmere;
    renderer.renderer.render = (_: unknown, camera: { updateMatrixWorld(): void }) => camera.updateMatrixWorld();
  });
  /** Shown since the last thing done. */
  const shown = new Set<string>();
  const trail: string[] = [];
  const begun = (): Promise<number> => page.evaluate((kinds) => {
    const { works } = (window as GameWindow).meadowmere!.state;
    return kinds.filter((kind) => Object.values(works[kind]?.brought ?? {}).some(Boolean)).length;
  }, GREAT_WORK_KINDS);
  while (await begun() < GREAT_WORK_KINDS.length) {
    expect(trail.length, `the hand does not find all of them:\n${trail.join('\n')}`).toBeLessThan(MOST_TAPS);
    const hand = await pointed(page);
    if (hand) {
      expect(shown.has(hand.key), `the hand comes back to ${hand.key}:\n${trail.join('\n')}`).toBe(false);
      shown.add(hand.key);
      const before = await done(page, hand.id);
      await page.touchscreen.tap(hand.x, hand.y);
      await page.waitForTimeout(200);
      const did = await done(page, hand.id) !== before;
      if (did) shown.clear();
      trail.push(`${hand.key}${did ? ' ✓' : ''}`);
    } else trail.push('…');
    await page.evaluate((seconds) => (window as GameWindow).meadowmere!.advance(seconds), BETWEEN);
  }
});
