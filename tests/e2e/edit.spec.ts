// Rearranging the village: into edit mode from the map and from a building,
// moving, putting away, sweeping, painting, undoing, and Done or Cancel.

import { expect, type Page } from '@playwright/test';
import { BUILDINGS, MAP_W } from '../../src/sim/defs';
import { serialize } from '../../src/sim/save';
import {
  TOWNHALL_X, TOWNHALL_Y, insertBuilding, newGame, refreshCapacity, tileIndex, xpForLevel, type Building, type GameState,
} from '../../src/sim/state';
import { SAVE_KEY, openGame, savedCopy, test, waitForGame, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

type Game = NonNullable<GameWindow['meadowmere']> & { editor: { edit: { state: GameState; tray: number[] } } | null };
type Pt = { x: number; y: number };

const X = TOWNHALL_X;
const Y = TOWNHALL_Y;

/** A small village on cleared ground, with a crop, a barn and a row of path. */
async function openVillage(page: Page): Promise<Record<'cottage' | 'field' | 'barn' | 'hall', number>> {
  const s = newGame(1234);
  s.level = 6;
  s.xp = xpForLevel(6);
  s.quest = 12;
  s.time = 3000;
  for (const b of s.buildings.filter((b) => b.kind !== 'townhall' && Math.abs(b.x - X) < 14 && Math.abs(b.y - Y) < 14)) {
    s.buildings.splice(s.buildings.indexOf(b), 1);
    s.byId.delete(b.id);
    for (let v = 0; v < BUILDINGS[b.kind].h; v++) for (let u = 0; u < BUILDINGS[b.kind].w; u++) s.grid[tileIndex(b.x + u, b.y + v)] = 0;
  }
  const cottage = insertBuilding(s, 'cottage', X + 5, Y - 1);
  cottage.residents = 2;
  cottage.happiness = 80;
  const field = insertBuilding(s, 'field', X + 5, Y + 3);
  field.crop = { kind: 'pumpkin', plantedAt: 2990 };
  const barn = insertBuilding(s, 'barn', X - 4, Y + 4);
  for (let i = 0; i < 5; i++) insertBuilding(s, 'road', X + i - 1, Y + 7);
  refreshCapacity(s);
  await page.addInitScript(({ key, save }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(save));
  }, { key: SAVE_KEY, save: serialize(s, Date.now()) });
  await openGame(page);
  return { cottage: cottage.id, field: field.id, barn: barn.id, hall: s.buildings.find((b: Building) => b.kind === 'townhall')!.id };
}

/** Page position of a ground point in the village as it is shown. */
const ground = (page: Page, x: number, y: number, h = 0): Promise<Pt> =>
  page.evaluate(({ x, y, h }) => (window as GameWindow).meadowmere!.pagePoint(x, y, h), { x, y, h });
/** Where a building stands: in the draft while editing, else in the village. */
const where = (page: Page, id: number): Promise<Pt | null> => page.evaluate((id) => {
  const g = (window as GameWindow).meadowmere as unknown as Game;
  const b = (g.editor?.edit.state ?? g.state).byId.get(id);
  return b ? { x: b.x, y: b.y } : null;
}, id);
const settled = (page: Page): Promise<unknown> => page.waitForFunction(() => !(window as GameWindow).meadowmere!.glide);

async function drag(page: Page, from: Pt, to: Pt): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}

/** Drags a building so that its corner lands on tile (x, y). */
async function moveTo(page: Page, id: number, x: number, y: number): Promise<void> {
  const at = (await where(page, id))!;
  await drag(page, await ground(page, at.x + 1, at.y + 1, 0.3), await ground(page, x + 1, y + 1, 0.3));
}

async function startEditing(page: Page): Promise<void> {
  await page.locator('#btn-town').tap();
  await page.locator('#map').getByRole('button', { name: 'Edit the village' }).tap();
  await expect(page.locator('#edit-strip')).toBeVisible();
  await expect(page.locator('#toolbar')).toBeHidden();
  await settled(page);
}
const strip = (page: Page, name: string | RegExp) => page.locator('#edit-strip').getByRole('button', { name });

test('move buildings with all they hold, undo, and keep the new layout only after Done', async ({ page }) => {
  const ids = await openVillage(page);
  const before = await savedCopy(page);
  await startEditing(page);

  // The strip is slim, inside the screen, and every button is big enough and named.
  const box = await page.locator('#edit-strip').evaluate((el) => ({ h: (el as HTMLElement).offsetHeight, stage: document.getElementById('stage')!.clientHeight }));
  expect(box.h).toBeLessThan(box.stage * 0.22);
  for (const b of await page.locator('#edit-strip button:visible').all()) {
    expect(await b.getAttribute('aria-label')).toBeTruthy();
    expect(await b.evaluate((el) => Math.min((el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight))).toBeGreaterThanOrEqual(44);
  }

  // Time stands still.
  const time = await page.evaluate(() => (window as GameWindow).meadowmere!.state.time);
  await moveTo(page, ids.field, X + 1, Y + 9);
  expect(await where(page, ids.field)).toEqual({ x: X + 1, y: Y + 9 });
  await moveTo(page, ids.cottage, X - 4, Y);
  expect(await where(page, ids.cottage)).toEqual({ x: X - 4, y: Y });
  await moveTo(page, ids.hall, X, Y - 1);
  // On top of the barn: back where it was, with the reason.
  await moveTo(page, ids.cottage, X - 4, Y + 4);
  await expect(page.locator('#toasts')).toContainText('in the way');
  expect(await where(page, ids.cottage)).toEqual({ x: X - 4, y: Y });
  // One step back: the hall.
  await strip(page, 'Undo').tap();
  expect(await where(page, ids.hall)).toEqual({ x: X, y: Y });
  expect(await page.evaluate(() => (window as GameWindow).meadowmere!.state.time)).toBe(time);

  // A save made now is still the old village.
  let saved = await savedCopy(page);
  expect(saved.byId.get(ids.cottage)).toMatchObject({ x: X + 5, y: Y - 1 });

  await strip(page, 'Done').tap();
  await expect(page.locator('#edit-strip')).toHaveCount(0);
  await expect(page.locator('#toolbar')).toBeVisible();
  saved = await savedCopy(page);
  expect(saved.byId.get(ids.cottage)).toMatchObject({ x: X - 4, y: Y, residents: 2 });
  expect(saved.byId.get(ids.field)).toMatchObject({ x: X + 1, y: Y + 9, crop: { kind: 'pumpkin' } });
  expect(saved.stats).toEqual(before.stats);
  expect(saved.xp).toBe(before.xp);
  expect(saved.buildings).toHaveLength(before.buildings.length);
  await page.reload();
  await waitForGame(page);
  expect(await where(page, ids.cottage)).toEqual({ x: X - 4, y: Y });
  // Time runs again.
  await expect.poll(() => page.evaluate(() => (window as GameWindow).meadowmere!.state.time)).toBeGreaterThan(time);
});

test('Cancel and a reload both bring the old village back', async ({ page }) => {
  const ids = await openVillage(page);
  await startEditing(page);
  await moveTo(page, ids.barn, X - 6, Y + 1);
  expect(await where(page, ids.barn)).toEqual({ x: X - 6, y: Y + 1 });
  await strip(page, 'Cancel').tap();
  await expect(page.locator('#toasts')).toContainText('Tap Cancel again');
  await expect(page.locator('#edit-strip')).toBeVisible();
  await strip(page, 'Cancel').tap();
  await expect(page.locator('#edit-strip')).toHaveCount(0);
  expect(await where(page, ids.barn)).toEqual({ x: X - 4, y: Y + 4 });

  await startEditing(page);
  await moveTo(page, ids.barn, X - 6, Y + 1);
  await page.evaluate(() => (window as GameWindow).meadowmere!.save());
  await page.reload();
  await waitForGame(page);
  expect(await where(page, ids.barn)).toEqual({ x: X - 4, y: Y + 4 });
  // Nothing done: Cancel leaves at once.
  await startEditing(page);
  await strip(page, 'Cancel').tap();
  await expect(page.locator('#edit-strip')).toHaveCount(0);
});

test('put a building away and place it again, sweep up a path and paint it elsewhere', async ({ page }) => {
  const ids = await openVillage(page);
  await startEditing(page);

  // A tap picks the building and offers to put it away.
  const roof = (await where(page, ids.barn))!;
  const at = await ground(page, roof.x + 1, roof.y + 1, 0.8);
  await page.touchscreen.tap(at.x, at.y);
  await page.locator('#edit-strip').getByRole('button', { name: 'Put away' }).tap();
  expect(await where(page, ids.barn)).toBeNull();
  await strip(page, 'Done').tap();
  await expect(page.locator('#toasts')).toContainText('1 still put away');
  await expect(page.locator('#edit-strip')).toBeVisible();
  // A tap on it in the tray finds it room.
  await strip(page, /^Barn: 1/).tap();
  await expect.poll(() => where(page, ids.barn)).not.toBeNull();

  // Dragged onto the strip, it goes away too; dragged off it, it lands under the finger.
  const again = (await where(page, ids.barn))!;
  const done = (await strip(page, 'Undo').boundingBox())!;
  await drag(page, await ground(page, again.x + 1, again.y + 1, 0.3), { x: done.x + done.width / 2, y: done.y + done.height / 2 });
  expect(await where(page, ids.barn)).toBeNull();
  const piece = (await strip(page, /^Barn: 1/).boundingBox())!;
  await drag(page, { x: piece.x + piece.width / 2, y: piece.y + piece.height / 2 }, await ground(page, X - 5, Y + 1));
  expect(await where(page, ids.barn)).toEqual({ x: X - 6, y: Y });

  // One sweep takes up the whole path, and one Undo would lay it again.
  const roads = (): Promise<string[]> => page.evaluate(() => {
    const g = (window as GameWindow).meadowmere as unknown as Game;
    return (g.editor?.edit.state ?? g.state).buildings.filter((b) => b.kind === 'road' && b.x > 24).map((b) => `${b.x},${b.y}`).sort();
  });
  const path = await roads();
  expect(path).toHaveLength(5);
  await strip(page, /^Sweep/).tap();
  await expect(strip(page, /^Sweep/)).toHaveAttribute('aria-pressed', 'true');
  await drag(page, await ground(page, X - 0.5, Y + 7.5), await ground(page, X + 3.5, Y + 7.5));
  expect(await roads()).toEqual([]);
  await strip(page, 'Undo').tap();
  expect(await roads()).toEqual(path);
  await drag(page, await ground(page, X - 0.5, Y + 7.5), await ground(page, X + 3.5, Y + 7.5));

  // Painted from the tray in a new row; the tray empties and Done takes it.
  await strip(page, /^Path: 5/).tap();
  await drag(page, await ground(page, X + 5.5, Y + 6.5), await ground(page, X + 5.5, Y + 10.5));
  await expect.poll(roads).toEqual([6, 7, 8, 9, 10].map((d) => `${X + 5},${Y + d}`).sort());
  await strip(page, 'Done').tap();
  await expect(page.locator('#edit-strip')).toHaveCount(0);
  expect(await roads()).toHaveLength(5);
});

test('Move on a building\'s panel picks it up; open ground still moves the map', async ({ page }) => {
  const ids = await openVillage(page);
  const home = await ground(page, X + 6, Y, 0.8);
  await page.touchscreen.tap(home.x, home.y);
  await expect(page.locator('#panel')).toBeVisible();
  await settled(page);
  await page.locator('#panel').getByRole('button', { name: 'Move' }).tap();
  await expect(page.locator('#edit-strip')).toBeVisible();
  // In the air: a tap on open ground sets it down there.
  expect(await where(page, ids.cottage)).toBeNull();
  await settled(page);
  const to = await ground(page, X + 9, Y + 3);
  await page.touchscreen.tap(to.x, to.y);
  expect(await where(page, ids.cottage)).toEqual({ x: X + 8, y: Y + 2 });

  const view = (): Promise<{ x: number; z: number }> => page.evaluate(() => {
    const v = ((window as GameWindow).meadowmere!.renderer as unknown as { view: { x: number; z: number } }).view;
    return { x: v.x, z: v.z };
  });
  const was = await view();
  const from = await ground(page, X + 1.5, Y + 5.5);
  await drag(page, from, { x: from.x + 40, y: from.y + 40 });
  const now = await view();
  expect(Math.hypot(now.x - was.x, now.z - was.z)).toBeGreaterThan(1);
  expect(await where(page, ids.cottage)).toEqual({ x: X + 8, y: Y + 2 });
  await strip(page, 'Done').tap();
  await expect(page.locator('#edit-strip')).toHaveCount(0);
  expect((await savedCopy(page)).grid[(Y + 2) * MAP_W + X + 8]).toBe(ids.cottage);
});
