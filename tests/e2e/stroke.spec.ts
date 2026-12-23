// The hand teaches the stroke: one finger drawn over the fields takes them all
// (src/sim/stroke.ts says when, src/ui/slide.ts how it looks).

import { expect, type Locator, type Page } from '@playwright/test';
import { QUESTS } from '../../src/sim/quests';
import { serialize } from '../../src/sim/save';
import { TOWNHALL_X, TOWNHALL_Y, insertBuilding, newGame, placementError, removeBuilding, xpForLevel, type Building } from '../../src/sim/state';
import { STROKE_TAPS } from '../../src/sim/stroke';
import { SAVE_KEY, openGame, pickCrop, slide, test, waitForGame, type GameHandle } from './helpers';

test.use({ serviceWorkers: 'block' });

type Handle = GameHandle & {
  guide: { nextLesson: number; teaching: boolean; showings: number };
  renderer: { view: View; applyView(): void; screenToGround(x: number, y: number): { x: number; y: number } };
};
type View = { x: number; z: number; span: number };
type StrokeWindow = Window & { meadowmere: Handle; lifted?: View };

/** Four fields in a row on open ground, ripe or empty, in a village whose player has tapped fields one by one. */
async function openFields(page: Page, ripe: boolean): Promise<Building[]> {
  const state = newGame(7);
  for (const b of [...state.buildings]) if (b.id < state.wildBelow && Math.abs(b.x - TOWNHALL_X) < 12 && Math.abs(b.y - TOWNHALL_Y) < 12) removeBuilding(state, b.id);
  state.time = 2000;
  state.coins = 500;
  state.food = 0;
  state.level = 3;
  state.xp = xpForLevel(3);
  state.quest = QUESTS.findIndex((q) => q.id === 'market');
  for (const slot of state.requests.slots) slot.readyAt = 1e6;
  const fields = [-2, 0, 2, 4].map((dx) => {
    const [x, y] = [TOWNHALL_X + dx, TOWNHALL_Y + 5];
    expect(placementError(state, 'field', x, y, true)).toBeNull();
    return insertBuilding(state, 'field', x, y);
  });
  if (ripe) for (const f of fields) f.crop = { kind: 'wheat', plantedAt: 0 };
  const save = serialize(state, Date.now());
  // Only the first time: a reload keeps what the game has saved.
  await page.addInitScript(({ key, save }) => { if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(save)); }, { key: SAVE_KEY, save });
  await openGame(page);
  return fields;
}

/** The frame round it has no size, so it never counts as visible: its words do. */
const words = (lesson: Locator): Locator => lesson.locator('.tip');
const middle = (b: Building): { x: number; y: number } => ({ x: b.x + 1, y: b.y + 1 });
/** The count of single taps is not saved: here it is as after ten of them. */
const tapped = (page: Page): Promise<void> => page.evaluate((taps) => { (window as unknown as StrokeWindow).meadowmere.state.fieldTaps = taps; }, STROKE_TAPS);
/** No long wait for the next showing. */
const soon = (page: Page): Promise<void> => page.evaluate(() => { (window as unknown as StrokeWindow).meadowmere.guide.nextLesson = 0; });

/** Brings the row to the middle of what the interface leaves free. */
async function bring(page: Page, fields: Building[]): Promise<void> {
  await page.waitForTimeout(400);
  await page.waitForFunction(() => !(window as unknown as StrokeWindow).meadowmere.glide);
  const at = { x: (fields[0]!.x + fields[3]!.x) / 2 + 1, y: fields[0]!.y + 1 };
  await page.evaluate((at) => {
    const { renderer: r } = (window as unknown as StrokeWindow).meadowmere;
    const stage = document.getElementById('stage')!;
    const turned = matchMedia('(orientation: portrait)').matches;
    const top = (el: Element): number => { const b = el.getBoundingClientRect(); return turned ? stage.clientHeight - b.right : b.top; };
    const bottom = (el: Element): number => { const b = el.getBoundingClientRect(); return turned ? stage.clientHeight - b.left : b.bottom; };
    const menus = [...document.querySelectorAll('#palette, #palette .over > *, #toolbar')].filter((el) => el.getClientRects().length > 0 && el.getBoundingClientRect().width > 0);
    const low = Math.min(...menus.map(top));
    Object.assign(r.view, { x: at.x, z: at.y, span: 14 });
    r.applyView();
    // The hand is under its fingertip: a little higher than the middle.
    const want = r.screenToGround(stage.clientWidth * 0.55, (bottom(document.getElementById('top')!) + low) / 2 - 12);
    r.view.x += at.x - want.x;
    r.view.z += at.y - want.y;
    r.applyView();
  }, at);
}

/** One quick stroke from the first field to the last. Returns the map's view before it, and as the finger lifts. */
async function stroke(page: Page, fields: Building[]): Promise<[View, View]> {
  const [before, from, to] = await page.evaluate((spots) => {
    const w = window as unknown as StrokeWindow;
    const game = w.meadowmere;
    window.addEventListener('pointerup', () => { w.lifted = { ...game.renderer.view }; }, { capture: true, once: true });
    const [from, to] = spots.map((s) => game.pagePoint(s.x, s.y));
    return [{ ...game.renderer.view }, from!, to!] as const;
  }, [middle(fields[0]!), middle(fields[3]!)]);
  // The finger tells of its beginning and its end only: two fields lie between.
  await slide(page, from, to, 1);
  return [before, await page.evaluate(() => (window as unknown as StrokeWindow).lifted!)];
}

const cropsOf = (page: Page, fields: Building[]): Promise<boolean[]> => page.evaluate((ids) => ids.map((id) => !!(window as unknown as StrokeWindow).meadowmere.state.byId.get(id)!.crop), fields.map((f) => f.id));

interface Watched {
  /** How near (pixels) the pressed finger came to the middle of each field, and how often it came to the last. */
  near: number[];
  slides: number;
  words: string;
  /** Buttons that the words or the hand lay on. */
  on: string[];
  /** The pointing hand was there at the same time. */
  two: boolean;
}

/** Watches one showing from its beginning to its end. */
const watch = (page: Page, fields: Building[]): Promise<Watched> => page.evaluate((spots) => new Promise<Watched>((done) => {
  const game = (window as unknown as StrokeWindow).meadowmere;
  const root = document.getElementById('slide')!;
  const out: Watched = { near: spots.map(() => Infinity), slides: 0, words: root.querySelector('.tip')!.textContent!, on: [], two: false };
  const box = (el: Element): DOMRect => el.getBoundingClientRect();
  let there = false;
  const look = (): void => {
    if (root.hidden) {
      done(out);
      return;
    }
    const finger = root.querySelector<HTMLElement>('.finger')!;
    const ring = box(root.querySelector('.ring')!);
    const [x, y] = [ring.left + ring.width / 2, ring.top + ring.height / 2];
    if (parseFloat(finger.style.opacity) > 0.9) {
      spots.forEach((s, i) => {
        const p = game.pagePoint(s.x, s.y);
        out.near[i] = Math.min(out.near[i]!, Math.hypot(p.x - x, p.y - y));
      });
      const last = game.pagePoint(spots.at(-1)!.x, spots.at(-1)!.y);
      const now = Math.hypot(last.x - x, last.y - y) < 4;
      if (now && !there) out.slides++;
      there = now;
    } else there = false;
    if (!document.getElementById('guide')!.hidden) out.two = true;
    for (const el of document.querySelectorAll('#ui button')) {
      const r = box(el);
      if (!r.width || el.closest('[hidden]')) continue;
      for (const part of ['.tip', '.hand']) {
        const p = box(root.querySelector(part)!);
        const name = `${part} on ${el.id || el.getAttribute('aria-label') || el.className}`;
        if (Math.min(p.right, r.right) - Math.max(p.left, r.left) > 2 && Math.min(p.bottom, r.bottom) - Math.max(p.top, r.top) > 2 && !out.on.includes(name)) out.on.push(name);
      }
    }
    requestAnimationFrame(look);
  };
  look();
}), fields.map(middle));

for (const [width, height] of [[756, 352], [568, 320]] as const) {
  const sized = async (page: Page, project: string): Promise<string> => {
    const upright = project === 'iphone-webkit';
    await page.setViewportSize(upright ? { width: height, height: width } : { width, height });
    return `${upright ? 'upright-' : ''}${width}`;
  };

  test(`the hand slides over ripe fields twice, and the player’s own stroke takes them all (${width}×${height})`, async ({ page }, info) => {
    const name = await sized(page, info.project.name);
    const fields = await openFields(page, true);
    await bring(page, fields);
    const lesson = page.locator('#slide');
    // Not to a player who has hardly tapped a field yet.
    await page.waitForTimeout(2500);
    await expect(lesson).toHaveCount(0);
    await tapped(page);
    await expect(words(lesson)).toBeVisible({ timeout: 15_000 });
    const seen = await watch(page, fields);
    expect(seen).toMatchObject({ words: 'Slide over the fields', slides: 2, on: [], two: false });
    for (const near of seen.near) expect(near).toBeLessThan(12);

    // The next time the player does it, while the hand still shows it.
    await soon(page);
    await expect(words(lesson)).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `test-results/stroke/harvest-${name}.png` });
    const [before, lifted] = await stroke(page, fields);
    expect(lifted, 'the stroke does not move the map').toEqual(before);
    await expect(words(lesson)).toBeHidden();
    await expect.poll(() => cropsOf(page, fields)).toEqual([false, false, false, false]);
    await expect(page.locator('#toasts')).toContainText('All in one stroke!', { timeout: 30_000 });
    await page.screenshot({ path: `test-results/stroke/done-${name}.png` });

    // Never again, also after a reload.
    await page.evaluate(() => (window as unknown as StrokeWindow).meadowmere.save());
    await page.reload();
    await waitForGame(page);
    expect(await page.evaluate(() => (window as unknown as StrokeWindow).meadowmere.state.strokeKnown)).toBe(true);
  });

  test(`with a seed in hand it slides over empty fields, and the stroke sows them all (${width}×${height})`, async ({ page }, info) => {
    const name = await sized(page, info.project.name);
    const fields = await openFields(page, false);
    await pickCrop(page, 'wheat');
    await bring(page, fields);
    await tapped(page);
    const lesson = page.locator('#slide');
    await expect(words(lesson)).toBeVisible({ timeout: 15_000 });
    await expect(lesson.locator('.tip')).toHaveText('Slide to sow');
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `test-results/stroke/sow-${name}.png` });
    expect((await watch(page, fields)).on).toEqual([]);
    const [before, lifted] = await stroke(page, fields);
    expect(lifted, 'the stroke does not move the map').toEqual(before);
    await expect.poll(() => cropsOf(page, fields)).toEqual([true, true, true, true]);
  });
}

test('for less motion it is a still picture with an arrow, and after three showings it never comes again', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const name = await (async () => {
    const upright = info.project.name === 'iphone-webkit';
    await page.setViewportSize(upright ? { width: 352, height: 756 } : { width: 756, height: 352 });
    return upright ? 'upright-756' : '756';
  })();
  const fields = await openFields(page, true);
  await bring(page, fields);
  await tapped(page);
  const lesson = page.locator('#slide');
  for (let i = 1; i <= 3; i++) {
    await soon(page);
    await expect(words(lesson)).toBeVisible({ timeout: 15_000 });
    await expect(lesson).toHaveClass('still');
    await expect(lesson.locator('.arrow')).toHaveAttribute('points', /\d/);
    if (i === 1) await page.screenshot({ path: `test-results/stroke/still-${name}.png` });
    const { near, on } = await watch(page, fields);
    expect(near[0]).toBeLessThan(12);
    expect(near[3], 'it stays on the first').toBeGreaterThan(30);
    expect(on).toEqual([]);
    expect(await page.evaluate(() => (window as unknown as StrokeWindow).meadowmere.state.strokeKnown)).toBe(i === 3);
  }
  await soon(page);
  await page.waitForTimeout(3000);
  await expect(words(lesson)).toBeHidden();
  expect(await cropsOf(page, fields)).toEqual([true, true, true, true]);
});
