// Every tap gets an answer, whatever is in hand: a building opens, a tree in
// the way shows its label, wild land its price. And messages wait their turn.

import { expect, type Page } from '@playwright/test';
import { spawnCitizen } from '../../src/sim/citizens';
import { BUILDINGS, ERAS, LANDMARKS, LANDMARK_KINDS, MAX_LEVEL } from '../../src/sim/defs';
import { QUESTS } from '../../src/sim/quests';
import { deserialize, serialize, type SaveData } from '../../src/sim/save';
import { TOWNHALL_X, TOWNHALL_Y, insertBuilding, limitOf, newGame, placementError, refreshCapacity, removeBuilding, tileOwned, xpForLevel, type Building, type GameState } from '../../src/sim/state';
import late from '../fixtures/sky-city-23h.json' with { type: 'json' };
import { ask, askFor } from '../helpers';
import { SAVE_KEY, openGame, showAt, snapshot, tapMap, tapTool, test, type GameWindow } from './helpers';

test.use({ serviceWorkers: 'block' });

/** A cottage, an empty field and a wild tree on open ground, well apart, in a village with coins to build. */
async function openVillage(page: Page): Promise<Record<'cottage' | 'field' | 'tree', Building>> {
  const state = newGame(7);
  state.coins = 5000;
  // Open ground for all of it: what grew wild by the hall is cleared, but for one tree in front of it.
  const wild = state.buildings.filter((b) => b.id < state.wildBelow && Math.abs(b.x - TOWNHALL_X) < 12 && Math.abs(b.y - TOWNHALL_Y) < 12);
  const tree = wild.find((b) => b.kind.startsWith('tree_') && b.y > TOWNHALL_Y + 4 && tileOwned(state, b.x, b.y))!;
  for (const b of wild) if (b !== tree) removeBuilding(state, b.id);
  const put = (kind: 'cottage' | 'field', dx: number, dy: number): Building => {
    const [x, y] = [TOWNHALL_X + dx, TOWNHALL_Y + dy];
    expect(placementError(state, kind, x, y, true), kind).toBeNull();
    return insertBuilding(state, kind, x, y);
  };
  const made = { cottage: put('cottage', 5, 0), field: put('field', -4, 0), tree };
  const save = serialize(state, Date.now());
  await page.addInitScript(({ key, save }) => localStorage.setItem(key, JSON.stringify(save)), { key: SAVE_KEY, save });
  await openGame(page);
  return made;
}

/** Taps the middle of a building on the ground, brought to where no menu lies over it. */
async function tapOn(page: Page, b: { x: number; y: number; kind: Building['kind'] }): Promise<void> {
  const { w, h } = BUILDINGS[b.kind];
  // Two quick taps in one place would zoom.
  await page.waitForTimeout(500);
  await tapMap(page, await showAt(page, { x: b.x + w / 2, y: b.y + h / 2 }, 14));
}

const messages = (page: Page): Promise<string[]> => page.locator('#toasts .toast').allTextContents();

interface Talker { setPaused(paused: boolean): void; hud: { later: unknown[]; toast(text: string, kind: string): void } }

const setPaused = (page: Page, paused: boolean): Promise<void> =>
  page.evaluate((paused) => (window as unknown as { meadowmere: Talker }).meadowmere.setPaused(paused), paused);

/** Until no message stands and none waits. */
const quiet = (page: Page): Promise<unknown> => page.waitForFunction(() =>
  (window as unknown as { meadowmere: Talker }).meadowmere.hud.later.length === 0 && !document.querySelector('#toasts .toast'), null, { timeout: 45_000 });

/** Says these at once, and returns what stands there then. */
const say = (page: Page, all: [text: string, kind: 'good' | 'bad'][]): Promise<string[]> => page.evaluate((all) => {
  const { hud } = (window as unknown as { meadowmere: Talker }).meadowmere;
  for (const [text, kind] of all) hud.toast(text, kind);
  return [...document.querySelectorAll('#toasts .toast')].map((el) => el.textContent!);
}, all);

test('with a building in hand, a tap on a house opens it and a tree in the way offers to go', async ({ page }) => {
  const { cottage, tree } = await openVillage(page);
  const panel = page.locator('#panel');
  const menu = await tapTool(page, 'build');
  await menu.locator('[data-kind="well"]').tap();
  await tapOn(page, tree);
  const clear = page.locator('#bubble [data-bubble="clear"]');
  await expect(clear).toBeVisible();
  await expect(menu).toBeVisible();
  expect((await snapshot(page)).buildings.some((b) => b.kind === 'well')).toBe(false);
  await clear.tap();
  // The well is still in hand: the same place takes it now.
  await expect.poll(async () => (await snapshot(page)).buildings.some((b) => b.id === tree.id)).toBe(false);
  await tapOn(page, tree);
  await expect.poll(async () => (await snapshot(page)).buildings.find((b) => b.kind === 'well')).toMatchObject({ x: tree.x, y: tree.y });

  await tapOn(page, cottage);
  await expect(panel.locator('h2')).toContainText('Cottage');
  await expect(menu).toBeHidden();
});

test('with seeds in hand, a tap beside the fields shows which are empty, and one on a house opens it', async ({ page }) => {
  const { cottage, field } = await openVillage(page);
  const menu = await tapTool(page, 'seed');
  await page.evaluate(() => {
    const r = (window as GameWindow).meadowmere!.renderer as unknown as { pokeBuilding(b: { id: number }, how: string): void };
    const poke = r.pokeBuilding.bind(r);
    const seen: number[] = [];
    (window as unknown as { poked: number[] }).poked = seen;
    r.pokeBuilding = (b, how) => {
      seen.push(b.id);
      poke(b, how);
    };
  });
  await tapMap(page, await showAt(page, { x: field.x + 1, y: field.y + 4 }, 14));
  await expect.poll(() => page.evaluate(() => (window as unknown as { poked: number[] }).poked)).toEqual([field.id]);
  await expect(menu).toBeVisible();
  await tapOn(page, cottage);
  await expect(page.locator('#panel h2')).toContainText('Cottage');
});

/** The village as saved for the page to open. */
async function openAs(page: Page, state: GameState): Promise<void> {
  const save = serialize(state, Date.now());
  await page.addInitScript(({ key, save }) => localStorage.setItem(key, JSON.stringify(save)), { key: SAVE_KEY, save });
  await openGame(page);
}

/** A Sky City as somebody played it. */
const skyCity = (): GameState => deserialize(late as unknown as SaveData, false)!;

/** Open ground round the hall, one home with villagers, and coins to build. */
function ground(): { state: GameState; home: Building } {
  const state = newGame(7);
  for (const b of [...state.buildings]) if (b.id < state.wildBelow && Math.abs(b.x - TOWNHALL_X) < 12 && Math.abs(b.y - TOWNHALL_Y) < 12) removeBuilding(state, b.id);
  const home = insertBuilding(state, 'cottage', TOWNHALL_X + 5, TOWNHALL_Y + 4);
  spawnCitizen(state, home);
  home.residents = 1;
  state.coins = 150;
  state.level = 3;
  state.xp = xpForLevel(3);
  // Saving for the market: the hand has time for the rest.
  state.quest = QUESTS.findIndex((q) => q.id === 'market');
  for (const slot of state.requests.slots) slot.readyAt = 1e6;
  return { state, home };
}

interface Led { guide: { current: { kind: string } | null; ground: { x: number; y: number; h: number } | null } }
/** The kind of step the hand shows, and where on the page it points at the map. */
const hand = (page: Page): Promise<{ kind: string; at: { x: number; y: number } | null } | null> => page.evaluate(() => {
  const game = (window as GameWindow).meadowmere!;
  const { current, ground } = (game as unknown as Led).guide;
  return current && { kind: current.kind, at: ground && game.pagePoint(ground.x, ground.y, ground.h) };
});

test('the hand points at the part of a school that shows behind the town hall, and the tap finds it', async ({ page }) => {
  const { state } = ground();
  state.buildings.find((b) => b.kind === 'townhall')!.kind = ERAS[2]!.hall;
  state.level = MAX_LEVEL;
  state.xp = xpForLevel(MAX_LEVEL);
  state.quest = QUESTS.findIndex((q) => q.id === 'ready_research_2');
  const school = insertBuilding(state, 'school_2', TOWNHALL_X - 3, TOWNHALL_Y - 2);
  refreshCapacity(state);
  Object.assign(state, { coins: 20_000, food: 500, wood: 500, stone: 500 });
  await openAs(page, state);
  // The hall hides the middle of the school.
  const middle = await showAt(page, { x: school.x + 1.5, y: school.y + 1.5 }, 14);
  const inFront = await page.evaluate(({ x, y }) => {
    const { renderer, state } = (window as GameWindow).meadowmere!;
    const at = renderer.groundToScreen(x, y, 0.3);
    return (renderer as unknown as { pickBuilding(x: number, y: number, s: unknown): { building: { kind: string } | null } }).pickBuilding(at.x, at.y, state).building?.kind;
  }, { x: school.x + 1.5, y: school.y + 1.5 });
  expect(inFront).toBe(ERAS[2]!.hall);
  await expect.poll(async () => (await hand(page))?.kind, { timeout: 15_000 }).toBe('tile');
  const { at } = (await hand(page))!;
  expect(Math.hypot(at!.x - middle.x, at!.y - middle.y)).toBeGreaterThan(4);
  await tapMap(page, at!);
  await expect(page.locator('#panel')).toHaveAttribute('data-view', 'school');
});

test('the hand passes over a fish behind a roof and takes one that shows', async ({ page }) => {
  await openAs(page, skyCity());
  const found = await page.evaluate(() => {
    const { renderer: r, state } = (window as GameWindow).meadowmere! as unknown as {
      state: GameState;
      renderer: { groundToScreen(x: number, y: number): { x: number; y: number }; pickBuilding(x: number, y: number, s: unknown): { height: number }; openWater(s: unknown, at: { x: number; y: number }[]): { x: number; y: number } | null };
    };
    const stage = document.getElementById('stage')!;
    const tiles = [...state.water.keys()].filter((i) => state.water[i]).map((i) => ({ x: (i % 96) + 0.5, y: Math.floor(i / 96) + 0.5 }))
      .filter((p) => { const at = r.groundToScreen(p.x, p.y); return at.x > 0 && at.y > 0 && at.x < stage.clientWidth && at.y < stage.clientHeight; });
    const covered = (p: { x: number; y: number }): boolean => { const at = r.groundToScreen(p.x, p.y); return r.pickBuilding(at.x, at.y, state).height > 0; };
    const hidden = tiles.find(covered)!;
    const open = tiles.find((p) => !covered(p))!;
    return { hidden, open, one: r.openWater(state, [hidden]), both: r.openWater(state, [hidden, open]) };
  });
  expect(found.hidden, 'water behind a roof').toBeTruthy();
  expect(found.one).toBeNull();
  expect(found.both).toEqual(found.open);
});

test('the hand leads to the Wind Garden before anything of it stands, and the tap there opens it', async ({ page }) => {
  const state = skyCity();
  // A goal that comes by itself, no old place left to restore, and a full store.
  state.landmarks = Object.fromEntries(LANDMARK_KINDS.map((k) => [k, LANDMARKS[k].steps.length]));
  state.quest = QUESTS.findIndex((q) => q.id === 'star_level50');
  state.food = limitOf(state, 'food');
  await openAs(page, state);
  // Out of sight at first: the goal's flag shows the way.
  await expect.poll(async () => (await hand(page))?.kind, { timeout: 20_000 }).toBe('landmark');
  if (!(await hand(page))?.at) await page.locator('#quest').tap();
  await expect.poll(async () => !!(await hand(page))?.at, { timeout: 15_000 }).toBe(true);
  await page.waitForFunction(() => !(window as GameWindow).meadowmere!.glide);
  await tapMap(page, (await hand(page))!.at!);
  await expect(page.locator('#panel')).toHaveAttribute('data-view', 'landmark');
  await expect(page.locator('#panel')).toContainText('Wind Garden');
});

test('choosing a place for the Sky Lift shows ground where it fits, from wherever the player looks', async ({ page }) => {
  await openAs(page, skyCity());
  await showAt(page, { x: 90, y: 60 }, 14);
  await page.evaluate(() => ((window as GameWindow).meadowmere! as unknown as { openSite(kind: string): void }).openSite('sky_lift'));
  await expect.poll(async () => (await hand(page))?.at && (await hand(page))?.kind, { timeout: 15_000 }).toBe('place');
  await page.waitForFunction(() => !(window as GameWindow).meadowmere!.glide);
  await tapMap(page, (await hand(page))!.at!);
  await expect.poll(async () => (await snapshot(page)).buildings.some((b) => b.kind === 'sky_lift')).toBe(true);
  await expect(page.locator('#panel')).toContainText('Sky Lift');
});

test('“Show me” leads to the end of a wish: the home is marked, and the tiles by it that count', async ({ page }) => {
  const { state, home } = ground();
  const wish = askFor(state, 'seat', home);
  await openAs(page, state);
  const marks = (): Promise<number> => page.evaluate(() => {
    const { mesh } = ((window as GameWindow).meadowmere!.renderer as unknown as { spots: { mesh: { visible: boolean; count: number } } }).spots;
    return mesh.visible ? mesh.count : 0;
  });
  expect(await marks()).toBe(0);
  await page.locator('#btn-orders').tap();
  await page.locator('#panel [data-act="wish"]').tap();
  await expect(page.locator('#palette [data-kind="bench"]')).toHaveClass(/active/);
  await expect.poll(marks).toBeGreaterThan(10);
  await expect.poll(async () => (await hand(page))?.kind, { timeout: 15_000 }).toBe('place');
  const { at } = (await hand(page))!;
  await tapMap(page, at!);
  await expect.poll(async () => (await snapshot(page)).buildings.some((b) => b.kind === 'bench')).toBe(true);
  await expect.poll(() => page.evaluate((id) => (window as GameWindow).meadowmere!.state.requests.slots.some((s) => s.request?.id === id), wish)).toBe(false);
  await expect.poll(marks).toBe(0);
});

test('an old place out of sight: the hand points at the goal, which leads there, and then at the place', async ({ page }) => {
  const { state } = ground();
  state.quest = QUESTS.findIndex((q) => q.id === 'landmark1');
  // Enough for a first load, and nothing else for the hand to do.
  state.food = state.wood = state.stone = 300;
  await openAs(page, state);
  // Far in the corner: no ruin shows.
  await showAt(page, { x: TOWNHALL_X, y: TOWNHALL_Y }, 12);
  const pointed = (): Promise<string | null> => page.evaluate(() => {
    const { guide } = (window as GameWindow).meadowmere! as unknown as { guide: { current: { kind: string } | null; byGoal: boolean; ground: unknown } };
    return guide.current?.kind === 'landmark' ? (guide.byGoal ? 'goal' : guide.ground ? 'place' : null) : null;
  });
  await expect.poll(pointed, { timeout: 45_000 }).toBe('goal');
  await page.locator('#quest').tap();
  await expect.poll(pointed, { timeout: 45_000 }).toBe('place');
  const { at } = (await hand(page))!;
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id, at!)).toBe('game');
});

/** What the hand says, and every button and card (not the one it means) that its words or the hand itself lie on. */
const overOthers = (page: Page): Promise<{ words: string; on: string[] }> => page.evaluate(() => {
  const box = (el: Element): DOMRect => el.getBoundingClientRect();
  const root = document.getElementById('guide')!;
  const ring = box(root.querySelector('.ring')!);
  const tip = root.querySelector('.tip')!;
  const words = tip.textContent ?? '';
  const [cx, cy] = [ring.left + ring.width / 2, ring.top + ring.height / 2];
  const on: string[] = [];
  for (const el of document.querySelectorAll('#ui button, #ui .card, #ui .order, #ui .crate')) {
    const r = box(el);
    // The one it means, and the card that one is in.
    if (!r.width || el.closest('[hidden]') || (cx > r.left && cx < r.right && cy > r.top && cy < r.bottom)) continue;
    // Cut off by its row: only what shows of it counts.
    const row = el.closest('.view') && box(el.closest('.view')!);
    const [left, right] = row ? [Math.max(r.left, row.left), Math.min(r.right, row.right)] : [r.left, r.right];
    for (const [name, part] of [['words', tip], ['hand', root.querySelector('.hand')!]] as const) {
      const p = box(part);
      // Right at a card the hand stands before the tabs, which the player is done with; its words never do.
      if (name === 'hand' && el.matches('.tab')) continue;
      if (p.width && Math.min(p.right, right) - Math.max(p.left, left) > 2 && Math.min(p.bottom, r.bottom) - Math.max(p.top, r.top) > 2) {
        on.push(`${name} on ${(el.textContent!.trim() || el.getAttribute('aria-label') || el.className).slice(0, 40)}`);
      }
    }
  }
  return { words, on };
});

interface Asked { guide: { ask(): void }; openSite(kind: string): void; setTool(tool: unknown): void; select(b: null): void; hud: { closeSheet(): void } }
const openThen = (page: Page, act: 'wishes' | 'crate' | 'card' | 'close'): Promise<void> => page.evaluate((act) => {
  const game = (window as GameWindow).meadowmere! as unknown as Asked;
  game.setTool({ type: 'none' });
  game.select(null);
  game.hud.closeSheet();
  if (act === 'wishes') document.getElementById('btn-orders')!.click();
  if (act === 'crate') game.openSite('hollow_tree');
  if (act === 'card') game.setTool({ type: 'build', kind: 'well' });
  if (act === 'close') document.getElementById('btn-settings')!.click();
  game.guide.ask();
}, act);

for (const [width, height] of [[756, 352], [568, 320]] as const) {
  test(`the hand’s words lie on no other button or card, and a button with words of its own gets none (${width}×${height})`, async ({ page }, info) => {
    test.skip(info.project.name !== 'iphone-webkit-landscape', 'the sizes are of a phone held sideways');
    await page.setViewportSize({ width, height });
    const { state, home } = ground();
    // Two wishes side by side, the first ready: its button is the last in its card, and the next card follows.
    state.wood = 40;
    state.food = limitOf(state, 'food');
    state.coins = 400;
    state.stats.filled = 1;
    spawnCitizen(state, home);
    home.residents = 2;
    ask(state, 'wood', 5);
    askFor(state, 'seat', home, 1);
    await openAs(page, state);
    const says = async (): Promise<string> => {
      await expect.poll(async () => !!(await hand(page)), { timeout: 15_000 }).toBe(true);
      // The hand bobs: looked at a few times.
      for (let i = 0; i < 4; i++) {
        expect((await overOthers(page)).on).toEqual([]);
        await page.waitForTimeout(150);
      }
      return (await overOthers(page)).words;
    };
    await openThen(page, 'wishes');
    await expect(page.locator('#panel .order')).toHaveCount(2);
    await expect.poll(async () => (await hand(page))?.kind, { timeout: 15_000 }).toBe('sheet');
    // The hand is a picture that is there: a longer sheet of pictures once left it empty.
    expect(await page.evaluate(async () => {
      const style = getComputedStyle(document.querySelector('#guide .hand .art')!);
      const image = new Image();
      image.src = /url\("(.*)"\)/.exec(style.backgroundImage)![1]!;
      await image.decode();
      const [across, down] = style.backgroundPosition.split(' ').map((v) => parseFloat(v) / 100);
      const size = image.naturalWidth / 10;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const c = canvas.getContext('2d')!;
      c.drawImage(image, across! * (image.naturalWidth - size), down! * (image.naturalHeight - size), size, size, 0, 0, size, size);
      return c.getImageData(0, 0, size, size).data.filter((v, i) => i % 4 === 3 && v > 128).length / size ** 2;
    }), 'how much of the tile the hand fills').toBeGreaterThan(0.1);
    expect(await says()).toBe('');
    await page.screenshot({ path: `test-results/hand-words/wishes-${width}.png` });
    await openThen(page, 'crate');
    await expect.poll(async () => (await overOthers(page)).words, { timeout: 15_000 }).toBe('Tap to bring it');
    expect(await says()).toBe('Tap to bring it');
    await page.screenshot({ path: `test-results/hand-words/crate-${width}.png` });
    await openThen(page, 'card');
    await expect.poll(async () => (await hand(page))?.kind, { timeout: 15_000 }).toBe('card');
    expect(await says()).toMatch(/^Pick the /);
    await page.screenshot({ path: `test-results/hand-words/card-${width}.png` });
    await openThen(page, 'close');
    await expect.poll(async () => (await hand(page))?.kind, { timeout: 15_000 }).toBe('close');
    expect(await says()).toBe('Tap to close');
    await page.screenshot({ path: `test-results/hand-words/close-${width}.png` });
  });
}

for (const [width, height, layout] of [[756, 352, 'goal-under'], [568, 320, 'narrow']] as const) {
  test(`the hand at a goal of three lines stands below its words (${width}×${height})`, async ({ page }, info) => {
    const upright = info.project.name === 'iphone-webkit';
    await page.setViewportSize(upright ? { width: height, height: width } : { width, height });
    // A late city has the big numbers that push the goal's words under its flag. The Wind Garden is out of sight: the hand points at the goal.
    const state = skyCity();
    state.landmarks = Object.fromEntries(LANDMARK_KINDS.map((k) => [k, LANDMARKS[k].steps.length]));
    state.quest = QUESTS.findIndex((q) => q.id === 'star_level50');
    state.food = limitOf(state, 'food');
    await openAs(page, state);
    await expect(page.locator('#ui')).toHaveClass(new RegExp(`(^| )${layout}( |$)`));
    const look = (): Promise<{ byGoal: boolean; says: string; lines: number; on: string[] }> => page.evaluate(() => {
      const what = document.querySelector('#quest .what')!;
      const long = 'Become a Steam Town: raise the Guildhall';
      if (what.textContent !== long) what.textContent = long;
      const { guide } = (window as GameWindow).meadowmere! as unknown as { guide: { current: unknown; byGoal: boolean } };
      const words = what.getBoundingClientRect();
      const on = ['.hand', '.tip'].filter((part) => {
        const p = document.querySelector(`#guide ${part}`)!.getBoundingClientRect();
        return Math.min(p.right, words.right) - Math.max(p.left, words.left) > 2 && Math.min(p.bottom, words.bottom) - Math.max(p.top, words.top) > 2;
      });
      const high = (what as HTMLElement).offsetHeight / parseFloat(getComputedStyle(what).lineHeight);
      return { byGoal: !!guide.current && guide.byGoal, says: document.querySelector('#guide .tip')!.textContent!, lines: Math.round(high), on };
    });
    await expect.poll(async () => (await look()).byGoal, { timeout: 45_000 }).toBe(true);
    // The hand is where the new words put it with its next look, and it bobs: looked at a few times.
    await page.waitForTimeout(500);
    for (let i = 0; i < 6; i++) {
      expect(await look()).toMatchObject({ byGoal: true, says: 'Show me', on: [] });
      await page.waitForTimeout(150);
    }
    expect((await look()).lines).toBeGreaterThanOrEqual(layout === 'goal-under' ? 3 : 2);
    await page.screenshot({ path: `test-results/hand-words/goal-${upright ? 'upright-' : ''}${width}.png` });
  });
}

test('a label goes when a strip opens', async ({ page }) => {
  const { tree } = await openVillage(page);
  await tapOn(page, tree);
  await expect(page.locator('#bubble')).toBeVisible();
  await page.locator('#btn-settings').tap();
  await expect(page.locator('#panel')).toBeVisible();
  await expect(page.locator('#bubble')).toBeHidden();
});

test('messages wait their turn, and why something cannot be done comes at once', async ({ page }) => {
  await openVillage(page);
  // The goals this village has done already are paid, and the game says so with its next picture.
  await page.evaluate(() => (window as GameWindow).meadowmere!.advance(5));
  await page.waitForFunction(() => {
    const { goalsPaid, events } = (window as GameWindow).meadowmere!.state;
    return goalsPaid.length > 0 && events.length === 0;
  });
  // From here the village stands still, so that it has no news of its own; messages go on, until nothing more waits to be said.
  await setPaused(page, true);
  await quiet(page);
  // Said and read in one go: on a slow machine a message could end between two looks.
  expect(await say(page, [['One', 'good'], ['Two', 'good'], ['Three', 'good'], ['Three', 'good']])).toEqual(['One', 'Two']);
  expect(await say(page, [['No room here', 'bad'], ['No room there', 'bad']])).toContain('No room there');
  expect(await messages(page)).not.toContain('No room here');
  // The third waited its turn, and came once.
  await expect(page.locator('#toasts .toast', { hasText: 'Three' })).toHaveCount(1);
  await quiet(page);

  // Over the map one stands at a time, where no sign or pin is.
  await setPaused(page, false);
  await page.locator('#btn-town').tap();
  await expect(page.locator('#map')).toHaveClass(/here/);
  await setPaused(page, true);
  await quiet(page);
  expect(await say(page, [['A caravan is here with a big order', 'good'], ['Later', 'good']])).toEqual(['A caravan is here with a big order']);
  const covered = await page.evaluate(() => {
    const box = document.querySelector('#toasts .toast')!.getBoundingClientRect();
    return [...document.querySelectorAll('#map button:not([hidden])')].filter((button) => {
      const b = button.getBoundingClientRect();
      return b.width > 0 && b.left < box.right && box.left < b.right && b.top < box.bottom && box.top < b.bottom;
    }).map((button) => button.getAttribute('aria-label'));
  });
  expect(covered, 'what the message lies on').toEqual([]);
});
