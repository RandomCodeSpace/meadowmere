// The sounds of the world in the running game: nothing before the first tap, one
// switch in Settings, and silence with the page hidden. What they sound like is
// measured by `pnpm sounds`.
import { expect, type Page } from '@playwright/test';
import { openGame, openSettings, test } from './helpers';

interface Sounding { contexts: AudioContext[]; loops: number; types: string[] }
type SoundWindow = Window & { sounding: Sounding };

/** Counts every loop that plays, through the browser's own audio. */
async function listen(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const sounding: Sounding = { contexts: [], loops: 0, types: [] };
    (window as unknown as SoundWindow).sounding = sounding;
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      constructor() {
        super();
        sounding.contexts.push(this);
        sounding.types.push((navigator as Navigator & { audioSession?: { type: string } }).audioSession?.type ?? 'none');
      }
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.loop && this.context instanceof Real) {
        sounding.loops++;
        this.addEventListener('ended', () => { sounding.loops--; });
      }
      start.apply(this, args);
    };
  });
}

const loops = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as SoundWindow).sounding.loops);
const state = (page: Page): Promise<string> => page.evaluate(() => (window as unknown as SoundWindow).sounding.contexts[0]?.state ?? 'none');

/** As if the player went to another app, or came back. */
const show = (page: Page, visible: boolean): Promise<void> => page.evaluate((visible) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (visible ? 'visible' : 'hidden') });
  document.dispatchEvent(new Event('visibilitychange'));
}, visible);

test('the world is heard from the first tap on, follows its switch, and rests while the page is hidden', async ({ page }) => {
  await listen(page);
  await openGame(page);
  await page.waitForTimeout(1200);
  expect(await state(page)).toBe('none');

  const settings = await openSettings(page);
  await expect.poll(() => state(page)).toBe('running');
  // There is always some wind.
  await expect.poll(() => loops(page)).toBeGreaterThan(0);
  const session = await page.evaluate(() => (window as unknown as SoundWindow).sounding.types[0]);
  expect(['ambient', 'none']).toContain(session);

  const world = settings.locator('[data-act="toggle"][data-key="worldSounds"]');
  await expect(world).toHaveAttribute('aria-pressed', 'true');
  await world.tap();
  await expect(world).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => loops(page)).toBe(0);
  await world.tap();
  await expect.poll(() => loops(page)).toBeGreaterThan(0);

  // Sound off is silence altogether, and the phone does no work for it.
  const sound = settings.locator('[data-act="toggle"][data-key="sound"]');
  await sound.tap();
  await expect.poll(() => loops(page)).toBe(0);
  await expect.poll(() => state(page)).toBe('suspended');
  await sound.tap();
  await expect.poll(() => state(page)).toBe('running');
  await expect.poll(() => loops(page)).toBeGreaterThan(0);

  await show(page, false);
  await expect.poll(() => state(page)).toBe('suspended');
  await page.waitForTimeout(800);
  expect(await state(page)).toBe('suspended');
  await show(page, true);
  await expect.poll(() => state(page)).toBe('running');
  await expect.poll(() => loops(page)).toBeGreaterThan(0);

  // The choice stays.
  await world.tap();
  await page.reload();
  await page.locator('#loading').waitFor({ state: 'detached', timeout: 60_000 });
  await expect((await openSettings(page)).locator('[data-key="worldSounds"]')).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(1200);
  expect(await loops(page)).toBe(0);
});
