// A first-time player who reads nothing and only taps where the guide points:
// it must lead them from a fresh village to a built cottage, and then on to the
// next goal. Taps go through Playwright's touchscreen at the pointer's ring.

import { expect, type Page } from '@playwright/test';
import { BUILDINGS, RESOURCE_INFO } from '../../src/sim/defs';
import { QUESTS } from '../../src/sim/quests';
import { spawnCitizen } from '../../src/sim/citizens';
import { serialize } from '../../src/sim/save';
import { TOWNHALL_X, TOWNHALL_Y, insertBuilding, newGame, townHall, xpForLevel } from '../../src/sim/state';
import { SAVE_KEY, openGame, snapshot, test, type GameWindow, dragRow, askGoal, tapMap,
} from './helpers';
import { ask } from '../helpers';
import { placeNear } from './waterside';

const SEED = 2026;

test.use({ serviceWorkers: 'block' });

interface Pointer {
  x: number;
  y: number;
  /** What the hand says, or, for a button with words of its own, what that says. */
  text: string;
}

/** Where the guide's ring is, or null while it is not showing. */
function pointer(page: Page): Promise<Pointer | null> {
  return page.evaluate(() => {
    const guide = document.getElementById('guide');
    if (!guide || guide.hidden) return null;
    const r = guide.querySelector('.ring')!.getBoundingClientRect();
    const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
    return { x, y, text: guide.querySelector('.tip')!.textContent || document.elementFromPoint(x, y)?.closest('button')?.textContent?.trim() || '' };
  });
}

async function nextPointer(page: Page): Promise<Pointer> {
  await expect.poll(() => pointer(page), { message: 'the guide points at something' }).not.toBeNull();
  return (await pointer(page))!;
}

async function homeScreen(page: Page): Promise<void> {
  // iOS gives the installed game's page the screen less the status bar.
  const vp = page.viewportSize()!;
  await page.addInitScript(({ short, long }) => {
    Object.defineProperty(navigator, 'standalone', { get: () => true });
    Object.defineProperty(screen, 'width', { get: () => short });
    Object.defineProperty(screen, 'height', { get: () => long });
  }, { short: Math.min(vp.width, vp.height), long: Math.max(vp.width, vp.height) + 20 });
}

for (const installed of [false, true]) for (const part of ['tip', 'hand']) {
  test(`the mobile placement ${part} builds the cottage at the suggested spot${installed ? ' from the home screen' : ''}`, async ({ page }) => {
    if (installed) await homeScreen(page);
    await openGame(page);
    if (installed) await safeAreasLate(page);
    await page.locator('#toolbar [data-tool="build"]').tap();
    const target = page.locator(`#guide.place .${part}`);
    await expect(target).toBeVisible();
    const at = await page.evaluate(() => {
      const game = (window as GameWindow).meadowmere! as unknown as { guide: { preview(): { x: number; y: number } } };
      return game.guide.preview();
    });
    const box = (await target.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(async () => (await snapshot(page)).buildings.filter(b => b.kind === 'cottage'))
      .toMatchObject([{ x: at.x, y: at.y }]);
  });
}

test('the guide leads a new player from a fresh village to a built cottage', async ({ page }) => {
  await openGame(page);
  const start = await snapshot(page);
  expect(start.buildings.filter((b) => b.kind === 'cottage')).toHaveLength(0);

  // First sight: the goal says in words what to do, the debug meter is not there.
  await expect(page.locator('#quest .what')).toHaveText(QUESTS[0]!.text);
  await expect(page.locator('#perf')).toBeHidden();
  await page.locator('#level-badge').tap();
  const sky = page.locator('#panel[data-view="sky"]');
  await expect(sky.getByRole('img', { name: 'Level 1' })).toBeVisible();
  await expect(sky.locator('[data-dyn="left"]')).toHaveText(`${xpForLevel(2) - start.xp} to go`);
  await sky.locator('.close').tap();

  // Step 1: the pointer is on the Build button.
  const first = await nextPointer(page);
  expect(first.text).toBe('Tap Build');
  const build = await page.locator('#toolbar [data-tool="build"]').boundingBox();
  expect(first.x).toBeGreaterThan(build!.x);
  expect(first.x).toBeLessThan(build!.x + build!.width);
  await page.touchscreen.tap(first.x, first.y);
  await expect(page.locator('#palette')).toBeVisible();
  // The strip has its way out at the right end, where Build was.
  await expect(page.locator('#palette .close')).toBeVisible();
  await expect(page.locator('#toolbar')).toBeHidden();

  // Step 2: the pointer is on free ground on the map; tapping there builds the cottage.
  await expect.poll(async () => (await pointer(page))?.text).toBe('Tap here to build');
  const spot = (await pointer(page))!;
  // Safari may dispatch a click to the guide after the original map tap.
  await page.locator('#guide .tip').dispatchEvent('click');
  expect((await snapshot(page)).buildings.filter(b => b.kind === 'cottage')).toHaveLength(0);
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id, spot)).toBe('game');
  await page.touchscreen.tap(spot.x, spot.y);
  await expect.poll(async () => (await snapshot(page)).buildings.filter((b) => b.kind === 'cottage').length).toBe(1);
  const built = await snapshot(page);
  expect(built.coins).toBe(start.coins - BUILDINGS.cottage.cost + (built.quest > start.quest ? 40 : 0));

  // And on to the next goal: a well, the next card along in Homes.
  await expect.poll(async () => (await snapshot(page)).quest).toBe(1);
  await expect.poll(async () => (await pointer(page))?.text).toBe(`Pick the ${BUILDINGS.well.name}`);
});

test('a building slid back onto the menu is put back, not built', async ({ page }) => {
  await openGame(page);
  await askGoal(page);
  await expect(page.locator('#cards .card[data-kind="cottage"]')).toHaveClass(/active/);
  const spot = await nextPointer(page);
  const menu = (await page.locator('#palette').boundingBox())!;
  const before = await snapshot(page);

  await page.mouse.move(spot.x, spot.y);
  await page.mouse.down();
  await page.mouse.move(spot.x + 20, spot.y - 10, { steps: 5 });
  await expect(page.locator('#place-tip')).toBeVisible();
  await page.mouse.move(menu.x + menu.width / 2, menu.y + menu.height / 2, { steps: 10 });
  await expect(page.locator('#ui')).toHaveClass(/cancelling/);
  await page.mouse.up();

  await expect(page.locator('#ui')).not.toHaveClass(/placing/);
  const after = await snapshot(page);
  expect(after.buildings).toHaveLength(before.buildings.length);
  expect(after.coins).toBe(before.coins);
});

test('the guide leads to wild land for sale and to its Buy button', async ({ page }) => {
  await openGame(page);
  await page.evaluate((goal) => {
    const s = (window as GameWindow).meadowmere!.state;
    s.quest = goal;
    s.level = 5;
    s.coins = 50_000;
  }, QUESTS.findIndex((q) => q.id === 'land1'));
  const before = await snapshot(page);
  // Asking (a tap on the goal) opens the nearest plot for sale; the pointer is on Buy.
  await askGoal(page);
  await expect(page.locator('#panel h2', { hasText: 'Wild land' })).toBeVisible();
  await expect.poll(async () => (await pointer(page))?.text).toMatch(/^Buy/);
  const buy = (await page.locator('#panel [data-act="buy"]').boundingBox())!;
  const at = (await pointer(page))!;
  expect(at.x).toBeGreaterThan(buy.x);
  expect(at.x).toBeLessThan(buy.x + buy.width);
  await page.touchscreen.tap(at.x, at.y);
  await expect(page.locator('#toasts')).toContainText('The land is yours');
  expect((await snapshot(page)).coins).toBeLessThan(before.coins);
});

test('the canal goal shows a shore tile above the menu and waits after one tap', async ({ page }) => {
  const state = newGame(101);
  townHall(state)!.kind = 'townhall_2';
  state.level = 5;
  state.xp = xpForLevel(state.level);
  state.quest = QUESTS.findIndex(q => q.id === 'canal');
  await page.addInitScript(({ key, save }) => localStorage.setItem(key, JSON.stringify(save)),
    { key: SAVE_KEY, save: serialize(state, Date.now()) });
  await openGame(page);
  await askGoal(page);
  await expect(page.locator('#toasts')).toContainText(/water.*Villagers dig/);
  await expect.poll(() => page.evaluate(() => !!(window as GameWindow).meadowmere!.glide)).toBe(false);
  await expect.poll(async () => (await pointer(page))?.text).toBe('Mark this tile');
  const tile = (await pointer(page))!;
  await page.touchscreen.tap(tile.x, tile.y);
  await expect.poll(() => page.evaluate(() => (window as GameWindow).meadowmere!.state.canals.size)).toBe(1);
  // The goal's flag makes room for the open strip.
  await askGoal(page);
  await expect(page.locator('#toasts')).toContainText('Villagers will dig');
  await expect(page.locator('#guide')).toBeHidden();
});

/** Starts on `goal` in a village with villagers in one cottage, two of whom wish for wood: two of it, and four. */
async function withWishes(page: Page, goal: string, wood: number): Promise<void> {
  const s = newGame(1234);
  const home = insertBuilding(s, 'cottage', TOWNHALL_X + 6, TOWNHALL_Y);
  home.residents = 3;
  home.happiness = 80;
  for (let i = 0; i < 3; i++) spawnCitizen(s, home);
  s.quest = QUESTS.findIndex((q) => q.id === goal);
  s.level = 3;
  s.xp = xpForLevel(3);
  s.wood = wood;
  s.food = 5;
  for (const slot of s.requests.slots) slot.readyAt = 1e9;
  ask(s, 'wood', 2);
  ask(s, 'food', 100, 1);
  await page.addInitScript(({ key, save }) => localStorage.setItem(key, JSON.stringify(save)), { key: SAVE_KEY, save: serialize(s, Date.now()) });
  await openGame(page);
}

test('what a wish lacks leads to the field or to who makes it, without changing the wish', async ({ page }) => {
  await withWishes(page, 'canal', 0);
  for (const [want, kind] of [['food', 'field'], ['wood', 'woodcutter_lodge']] as const) {
    await page.locator('#btn-orders').tap();
    await page.locator('.order').locator('[data-want="' + want + '"]').tap();
    await expect(page.locator('#panel')).toBeHidden();
    await expect(page.locator('#cards .active')).toHaveAttribute('data-kind', kind);
    await expect(page.locator('#toasts')).toContainText(RESOURCE_INFO[want].from);
    await page.locator('#palette .close').tap();
  }
});

test('the guide points at the wish that can be granted, and granting it leaves the other', async ({ page }) => {
  await withWishes(page, 'order1', 2);
  await askGoal(page);
  await expect(page.locator('#panel[data-view="orders"]')).toBeVisible();
  await expect.poll(async () => (await pointer(page))?.text).toBe('Give');
  await expect(page.locator('.order .bubble .enough', { hasText: '2' })).toBeVisible();
  await expect(page.locator('#panel [data-act="fill"]')).toHaveCount(1);
  const at = (await pointer(page))!;
  await page.touchscreen.tap(at.x, at.y);
  await expect.poll(async () => (await snapshot(page)).stats.filled).toBe(1);
  await expect(page.locator('#toasts')).toContainText('Thank you!');
  await expect(page.locator('.order')).toHaveCount(1);
});

test('a wish for something to be built opens Build in place of the wishes', async ({ page }) => {
  await withWishes(page, 'canal', 0);
  await page.evaluate(() => {
    const { requests } = (window as GameWindow).meadowmere!.state;
    Object.assign(requests.slots[0]!.request!, { kind: 'seat', what: null, need: 1 });
    requests.slots[1]!.request = null;
  });
  await page.locator('#btn-orders').tap();
  await page.locator('.order [data-act="wish"]').tap();
  await expect(page.locator('#cards .active')).toHaveAttribute('data-kind', 'bench');
  await expect(page.locator('#panel')).toBeHidden();
});

test('the bubble over a villager opens the wish, and its button hands the goods over', async ({ page }) => {
  await withWishes(page, 'canal', 2);
  const at = await page.evaluate(() => {
    const g = (window as GameWindow).meadowmere! as unknown as {
      state: { requests: { slots: { request: { citizen: number } | null }[] } }; setPaused(on: boolean): void;
      renderer: { marks: { count: number; id: number[]; x: number[]; y: number[]; z: number[] } }; pagePoint(x: number, y: number, height: number): { x: number; y: number };
    };
    // Stopped, so the villager stays where the finger goes.
    g.setPaused(true);
    const { marks } = g.renderer;
    const i = marks.id.slice(0, marks.count).indexOf(-g.state.requests.slots[0]!.request!.citizen);
    return i < 0 ? null : g.pagePoint(marks.x[i]!, marks.z[i]!, marks.y[i]!);
  });
  expect(at, 'a bubble over the villager').not.toBeNull();
  await tapMap(page, at!);
  const asked = page.locator('#panel[data-view="orders"] .order').first();
  await expect(asked).toContainText('I need 2 wood for repairs.');
  await asked.getByRole('button', { name: /^Give/ }).tap();
  await expect.poll(async () => (await snapshot(page)).stats.filled).toBe(1);
  await expect(page.locator('#panel')).not.toContainText('I need 2 wood for repairs.');
});

test('pointing at a tab of the build menu, the hand and its label stay off the goal', async ({ page }) => {
  await openGame(page);
  await page.locator('#toolbar [data-tool="build"]').tap();
  await expect(page.locator('#palette')).toBeVisible();

  /** Whether the hand or its label touches the goal (or the level above it), or the hand the tab, over a few bobs. */
  const clear = (tab: string): Promise<string[]> => page.evaluate(async (group) => {
    const box = (el: Element): DOMRect => el.getBoundingClientRect();
    const hit = (a: DOMRect, b: DOMRect): boolean => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5
      && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const found = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const hand = box(document.querySelector('#guide .hand')!);
      const tip = box(document.querySelector('#guide .tip')!);
      const goal = box(document.getElementById('progress')!);
      if (hit(hand, goal)) found.add('hand on the goal');
      if (hit(tip, goal)) found.add('label on the goal');
      if (hit(hand, box(document.querySelector(`#tabs [data-group="${group}"]`)!))) found.add('hand on the group');
      await new Promise((done) => setTimeout(done, 80));
    }
    return [...found];
  }, tab);

  // The cottage goal with the farm open: back to the leftmost tab, under the goal.
  await page.locator('#tabs [data-group="farm"]').tap();
  await expect.poll(async () => (await pointer(page))?.text).toBe('Open Homes');
  expect(await clear('homes')).toEqual([]);

  // The field goal with the homes open: the next tab along.
  await page.locator('#tabs [data-group="homes"]').tap();
  await page.evaluate((goal) => {
    const s = (window as GameWindow).meadowmere!.state;
    s.quest = goal;
    s.rev++;
  }, QUESTS.findIndex((q) => q.id === 'field'));
  await expect.poll(async () => (await pointer(page))?.text).toBe('Open Farm');
  expect(await clear('farm')).toEqual([]);
});

// Where an iPhone with a Dynamic Island keeps clear, in the stage's own directions
// (as tests/e2e/stage.spec.ts acts them out): sideways the island side, the far
// side and the home indicator along the bottom; upright, turned with the stage.
const SIDEWAYS = { top: 0, right: 62, bottom: 21, left: 62 };
const UPRIGHT_TURNED = { top: 0, right: 34, bottom: 0, left: 62 };

/** The phone's safe areas, arriving after the game has started (as an installed app's can). */
async function safeAreasLate(page: Page): Promise<void> {
  const upright = page.viewportSize()!.height > page.viewportSize()!.width;
  const s = upright ? UPRIGHT_TURNED : SIDEWAYS;
  await page.addStyleTag({ content: `:root, :root:root { --safe-top: ${s.top}px !important; --safe-right: ${s.right}px !important; --safe-bottom: ${s.bottom}px !important; --safe-left: ${s.left}px !important; }` });
}

/** How far the ring is from fitting round `button` (it stands 4 px out all round); null when it fits. */
function ringOff(page: Page, button: string): Promise<string | null> {
  return page.evaluate((selector) => {
    const guide = document.getElementById('guide');
    if (!guide || guide.hidden) return 'no ring';
    const ring = guide.querySelector('.ring')!.getBoundingClientRect();
    const target = [...document.querySelectorAll(selector)].filter((el) => el.getBoundingClientRect().width > 0).pop();
    if (!target) return `no ${selector}`;
    const b = target.getBoundingClientRect();
    const off = Math.max(
      Math.abs(ring.left - (b.left - 4)), Math.abs(ring.top - (b.top - 4)),
      Math.abs(ring.right - (b.right + 4)), Math.abs(ring.bottom - (b.bottom + 4)),
    );
    return off <= 2 ? null : `ring ${[ring.left, ring.top, ring.right, ring.bottom].map(Math.round)} round button ${[b.left, b.top, b.right, b.bottom].map(Math.round)}`;
  }, button);
}

/** A village with a cottage, a well and an empty field, saved where the game will find it on opening. */
async function openVillage(page: Page): Promise<void> {
  const state = newGame(SEED);
  state.coins = 5000;
  state.level = 3;
  state.xp = xpForLevel(3);
  for (const kind of ['cottage', 'well', 'field'] as const) placeNear(state, kind, TOWNHALL_X + 6, TOWNHALL_Y + 4);
  state.quest = QUESTS.findIndex((q) => q.id === 'coop');
  const save = serialize(state, Date.now());
  await page.addInitScript(({ key, save }) => {
    if (sessionStorage.getItem('e2e.seeded')) return;
    sessionStorage.setItem('e2e.seeded', '1');
    localStorage.setItem(key, JSON.stringify(save));
  }, { key: SAVE_KEY, save });
  await openGame(page);
}

/** Sets the goal being worked on, and anything else the step needs. */
function setGoal(page: Page, id: string): Promise<void> {
  return page.evaluate(([at, id]) => {
    const s = (window as GameWindow).meadowmere!.state;
    s.quest = at;
    // One that is paid is passed over.
    s.goalsPaid = s.goalsPaid.filter((paid) => paid !== id);
    s.rev++;
  }, [QUESTS.findIndex((q) => q.id === id), id] as const);
}

for (const installed of [false, true]) {
  test(`the ring fits round the button it points at, with the safe areas arriving late${installed ? ', installed on the home screen' : ''}`, async ({ page }) => {
    if (installed) await homeScreen(page);
    await openVillage(page);
    const ringFits = async (text: string, button: string): Promise<void> => {
      await expect.poll(async () => (await pointer(page))?.text, { message: `the guide says "${text}"`, timeout: 20_000 }).toMatch(text);
      await expect.poll(() => ringOff(page, button), { message: `the ring on "${text}"` }).toBeNull();
    };

    // A tool along the bottom, measured before the safe areas come. Past the
    // first goals the guide shows once the player pauses (asking would open the menu itself).
    await expect.poll(async () => (await pointer(page))?.text, { timeout: 20_000 }).toBe('Tap Build');
    await safeAreasLate(page);
    await ringFits('Tap Build', '#toolbar [data-tool="build"]');

    // A tab of the build menu, then a card in it.
    await page.locator('#toolbar [data-tool="build"]').tap();
    await ringFits('Open Farm', '#tabs [data-group="farm"]');
    await page.locator('#tabs [data-group="farm"]').tap();
    await ringFits(`Pick the ${BUILDINGS.coop.name}`, '#cards [data-kind="coop"]');
    // Even if the player scrolls the row away, the guide brings its target back into sight.
    await dragRow(page, 260);
    await ringFits(`Pick the ${BUILDINGS.coop.name}`, '#cards [data-kind="coop"]');
    await expect.poll(() => page.locator('#cards [data-kind="coop"]').evaluate((el) => {
      const a = el.getBoundingClientRect();
      const b = document.querySelector('#palette .view')!.getBoundingClientRect();
      return a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
    })).toBe(true);
    await page.locator('#palette .close').tap();

    // The Plant tool, for the empty field.
    await setGoal(page, 'plant');
    await ringFits('Tap Plant', '#toolbar [data-tool="seed"]');

    // A button in a building's details: buying wild land.
    await page.evaluate(() => {
      (window as GameWindow).meadowmere!.state.level = 5;
    });
    await setGoal(page, 'land1');
    await askGoal(page);
    await expect(page.locator('#panel h2', { hasText: 'Wild land' })).toBeVisible();
    await ringFits('Buy', '#panel [data-act="buy"]');
    await page.evaluate(() => ((window as GameWindow).meadowmere! as unknown as { select(b: unknown): void }).select(null));
    await expect(page.locator('#panel')).toBeHidden();

    // A button of the wishes: granting one.
    await setGoal(page, 'order1');
    await page.evaluate(() => {
      const s = (window as GameWindow).meadowmere!.state;
      s.wood = 2;
      const { id, home } = s.citizens[0] ?? { id: 0, home: 0 };
      s.requests.slots[0] = { readyAt: 0, was: null, request: {
        id: s.nextOrderId++, kind: 'repairs', citizen: id, home, need: 2, from: 0, target: 0, what: 'wood', tech: null, until: 1e9, coins: 30, xp: 3,
      } };
      // With the clock stopped it stays, though nobody lives here to have it.
      ((window as GameWindow).meadowmere! as unknown as { setPaused(on: boolean): void }).setPaused(true);
    });
    await askGoal(page);
    await expect(page.locator('#panel[data-view="orders"]')).toBeVisible();
    await ringFits('Give', '#panel [data-act="fill"]:not([disabled])');
  });
}
