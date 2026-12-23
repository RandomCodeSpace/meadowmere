// The Great Works as rules: what each step takes, their places, bringing goods, the gift, that nothing waits for them, and saves.
import { describe, expect, it } from 'vitest';
import { applyLayout } from '../src/sim/arrange';
import { toPutUp } from '../src/sim/categories';
import { NO_SEA } from '../src/sim/coast';
import { ERAS, GREAT_WORKS, GREAT_WORK_KINDS, GREAT_WORK_STEPS, GREAT_WORK_XP, STORES, type GreatWorkKind } from '../src/sim/defs';
import { eraNeeds, leftBehind } from '../src/sim/eras';
import { bringToWork, openWorks, placeOfWork, workCrates, workError, workGoesOn, workReason, workStep, worksToDraw } from '../src/sim/greatworks';
import { places, roomForWork } from '../src/sim/places';
import { handStep } from '../src/ui/guide';
import { QUESTS, checkQuests, currentQuest } from '../src/sim/quests';
import { happyMore } from '../src/sim/research';
import { deserialize, serialize } from '../src/sim/save';
import { recompute, step } from '../src/sim/sim';
import { spawnCitizen } from '../src/sim/citizens';
import { openSites, siteOf, siteSpot } from '../src/sim/sites';
import {
  canPutUp, emptyState, insertBuilding, limitOf, newGame, placeBuilding, placementError, refreshCapacity, removeBuilding, type GameState,
} from '../src/sim/state';
import { pass } from './helpers';

/** Bare ground in `era` with a hall and plenty of everything, every goal behind it. */
function village(era: number, headlands = 0): GameState {
  const state = emptyState(777, 3, headlands);
  state.owned.fill(1);
  insertBuilding(state, ERAS[era]!.hall, 45, 45);
  refreshCapacity(state);
  state.level = 20;
  state.food = state.wood = state.stone = 1e6;
  state.quest = QUESTS.length;
  recompute(state);
  return state;
}
/** Dry ground near the hall for a work of three tiles. */
function ground(state: GameState, kind: 'tower_of_light' | 'sky_lift'): { x: number; y: number } {
  for (let d = 4; d < 30; d++) for (let x = 45 - d; x <= 45 + d; x++) if (placementError(state, kind, x, 45 + d, true) === null) return { x, y: 45 + d };
  throw new Error('no ground');
}
function putUp(state: GameState, kind: 'tower_of_light' | 'sky_lift'): void {
  const { x, y } = ground(state, kind);
  expect(placeBuilding(state, kind, x, y)).not.toBeNull();
}
function bringAll(state: GameState, kind: GreatWorkKind): void {
  for (const { what } of workCrates(state, kind)) expect(bringToWork(state, kind, what), `${kind} ${what}`).toBeGreaterThan(0);
  expect(workError(state, kind)).toBe('working');
}

describe('a Great Work that waits for its place', () => {
  it('has the ground nearest to the hall marked where it fits, and the hand on it', () => {
    const state = village(6);
    const { at, tiles } = roomForWork(state, 'sky_lift')!;
    expect(Math.hypot(at.x - 46.5, at.y - 46.5)).toBeLessThan(5);
    expect(tiles.length).toBeGreaterThan(20);
    for (const tile of tiles) expect(state.grid[tile]).toBe(0);
    for (const era of [state.quest, 0]) {
      state.quest = era;
      expect(handStep(state, { tool: { type: 'build', kind: 'sky_lift' }, selected: null })).toMatchObject({ kind: 'place', building: 'sky_lift', near: at });
    }
    expect(placeBuilding(state, 'sky_lift', at.x - 1.5, at.y - 1.5)).not.toBeNull();
    expect(roomForWork(state, 'sky_lift')).toBeNull();
    expect(roomForWork(state, 'cottage')).toBeNull();
  });
});

describe('the table of Great Works', () => {
  it('has one for each of the last three ages, in eight steps that get dearer and take at most twenty minutes', () => {
    expect(GREAT_WORK_KINDS.map((k) => GREAT_WORKS[k].age)).toEqual([5, 6, 7]);
    for (const kind of GREAT_WORK_KINDS) {
      const { steps, story, gift } = GREAT_WORKS[kind];
      expect(steps).toHaveLength(GREAT_WORK_STEPS);
      expect(story.split(' ').length, story).toBeLessThanOrEqual(12);
      expect(gift.short.split(' ').length).toBeLessThanOrEqual(6);
      for (const [i, { goods, seconds }] of steps.entries()) {
        // The next hall needs stone, so they take none before the last age.
        const takes = kind === 'sky_lift' ? STORES : STORES.filter((what) => what !== 'stone');
        expect(Object.keys(goods), kind).toEqual(takes);
        expect(seconds).toBeLessThanOrEqual(20 * 60);
        if (i) for (const what of takes) expect(goods[what]!, `${kind} ${i} ${what}`).toBeGreaterThanOrEqual(steps[i - 1]!.goods[what]!);
      }
    }
  });
});

describe('building one', () => {
  it('begins with its place: free, only in its age, and only once', () => {
    const early = village(3);
    expect(canPutUp(early, 'tower_of_light')).toBe(false);
    expect(workError(early, 'tower_of_light')).toBe('era');
    expect(workReason(early, 'tower_of_light')).toBe(`Opens in the ${ERAS[4]!.name}`);
    expect(openWorks(early)).toEqual([]);

    const state = village(4);
    expect(openWorks(state)).toEqual(['tower_of_light']);
    expect(toPutUp(state)).toEqual(['tower_of_light']);
    expect(workError(state, 'tower_of_light')).toBe('place');
    expect(bringToWork(state, 'tower_of_light', 'food')).toBe(0);
    expect(siteSpot(state, 'tower_of_light')).toBeNull();
    const before = { coins: state.coins, food: state.food, wood: state.wood, stone: state.stone };
    putUp(state, 'tower_of_light');
    expect({ coins: state.coins, food: state.food, wood: state.wood, stone: state.stone }).toEqual(before);
    expect(toPutUp(state)).toEqual([]);
    expect(workError(state, 'tower_of_light')).toBeNull();
    expect(siteSpot(state, 'tower_of_light')).not.toBeNull();
    expect(worksToDraw(state)).toMatchObject({ tower_of_light: { step: 0 } });
  });

  it('takes goods in as many trips as it needs, never coins, and goes on as far as they reach', () => {
    const state = village(4);
    putUp(state, 'tower_of_light');
    const [first] = GREAT_WORKS.tower_of_light.steps;
    const full = limitOf(state, 'food');
    expect(first!.goods.food!).toBeGreaterThan(full);
    Object.assign(state, { food: full, wood: 0, stone: 0 });
    const { coins } = state;
    expect(bringToWork(state, 'tower_of_light', 'food')).toBe(full);
    expect(workError(state, 'tower_of_light')).toBe('short');
    pass(state, first!.seconds + 1);
    // Half of what it takes is food, the other half wood: the work stands still with that share done.
    const share = full / first!.goods.food! / 2;
    expect(state.works.tower_of_light!.done / first!.seconds).toBeGreaterThanOrEqual(share);
    expect(state.works.tower_of_light!.done / first!.seconds).toBeLessThan(share + 0.02);
    state.food = state.wood = state.stone = 1e6;
    bringAll(state, 'tower_of_light');
    const { xp } = state;
    state.events.length = 0;
    pass(state, first!.seconds);
    expect(workStep(state, 'tower_of_light')).toBe(1);
    expect(state.events.filter((e) => e.type === 'work')).toEqual([{ type: 'work', kind: 'tower_of_light', step: 1 }]);
    expect(state.xp - xp).toBe(GREAT_WORK_XP * 5);
    expect(state.coins).toBeGreaterThanOrEqual(coins);
  });

  it('goes on beside a landmark and beside another work', () => {
    const state = village(6);
    putUp(state, 'tower_of_light');
    putUp(state, 'sky_lift');
    for (const kind of GREAT_WORK_KINDS) bringAll(state, kind);
    pass(state, 6 * 60 + 1);
    expect(GREAT_WORK_KINDS.map((k) => workStep(state, k))).toEqual([1, 1, 1]);
    expect(openSites(state)).toEqual(['hollow_tree', ...GREAT_WORK_KINDS]);
  });

  it('keeps what is built when it is moved, or cleared and put up again', () => {
    const state = village(4);
    putUp(state, 'tower_of_light');
    state.works.tower_of_light = { step: 3, done: 50, brought: { food: 9, wood: 8, stone: 7 } };
    const kept = JSON.stringify(state.works);
    const place = placeOfWork(state, 'tower_of_light')!;
    expect(applyLayout(state, [{ id: place.id, x: place.x + 1, y: place.y + 1 }])).toBeNull();
    expect(worksToDraw(state).tower_of_light).toEqual({ step: 3, x: place.x, y: place.y });
    expect(removeBuilding(state, place.id)).toMatchObject({ coins: 0, wood: 0, stone: 0 });
    expect(worksToDraw(state)).toEqual({});
    expect(canPutUp(state, 'tower_of_light')).toBe(true);
    putUp(state, 'tower_of_light');
    expect(JSON.stringify(state.works)).toBe(kept);
    expect(workStep(state, 'tower_of_light')).toBe(3);
  });

  it('leaves out the garden in a village without a sea', () => {
    const inland = village(6, NO_SEA);
    expect(openWorks(inland)).toEqual(['tower_of_light', 'sky_lift']);
    expect(workError(inland, 'wind_garden')).toBe('place');
    const coast = village(6);
    expect(workError(coast, 'wind_garden')).toBeNull();
    expect(siteSpot(coast, 'wind_garden')).not.toBeNull();
  });

  it('has a pin on the map while something can be brought to it', () => {
    const state = village(4);
    const pins = (): (string | undefined)[] => places(state).landmark.map((p) => p.site);
    expect(pins()).toEqual(['hollow_tree']);
    putUp(state, 'tower_of_light');
    expect(pins()).toEqual(['hollow_tree', 'tower_of_light']);
    bringAll(state, 'tower_of_light');
    expect(pins()).toEqual(['hollow_tree']);
  });
});

describe('what it gives', () => {
  it('is happiness, once all eight steps are done', () => {
    const state = village(4);
    putUp(state, 'tower_of_light');
    state.works.tower_of_light = { step: GREAT_WORK_STEPS - 1, done: 0, brought: { food: 0, wood: 0, stone: 0 } };
    state.techRev++;
    expect(happyMore(state, false)).toBe(0);
    bringAll(state, 'tower_of_light');
    pass(state, 20 * 60 + 1);
    expect(workStep(state, 'tower_of_light')).toBe(GREAT_WORK_STEPS);
    expect(workError(state, 'tower_of_light')).toBe('finished');
    expect(happyMore(state, false)).toBe(GREAT_WORKS.tower_of_light.gift.effect.by);
    expect(siteOf(state, 'tower_of_light')).toMatchObject({ at: 8, steps: 8, crates: [], why: 'finished' });
    expect(openWorks(state)).toEqual([]);
    pass(state, 60);
    expect(workStep(state, 'tower_of_light')).toBe(GREAT_WORK_STEPS);
  });

  it('is nothing that the next hall asks for, and no goal is held up by one', () => {
    for (const era of [4, 5]) {
      const state = village(era);
      const words = JSON.stringify([eraNeeds(state, era + 1), leftBehind(state)]);
      for (const kind of GREAT_WORK_KINDS) expect(words).not.toContain(GREAT_WORKS[kind].name);
    }
    const state = village(4);
    putUp(state, 'tower_of_light');
    state.quest = QUESTS.findIndex((q) => q.work === 'tower_of_light');
    state.goalUp = -1;
    checkQuests(state);
    expect(currentQuest(state)!.quest.work).toBe('tower_of_light');
    // Nothing to bring: the goals after it come up.
    state.food = state.wood = state.stone = 0;
    state.goalUp = -1;
    checkQuests(state);
    expect(currentQuest(state)!.quest.landmark).toBeUndefined();
  });
});

describe('a save', () => {
  it('keeps how far each is, with the goods and the seconds of its step', () => {
    const state = village(6);
    putUp(state, 'sky_lift');
    state.works = { sky_lift: { step: 2, done: 77, brought: { food: 5000, wood: 60, stone: 0 } }, wind_garden: { step: 8, done: 0, brought: { food: 0, wood: 0, stone: 0 } } };
    const again = deserialize(JSON.parse(JSON.stringify(serialize(state, 1))), true)!;
    expect(again.works).toEqual(state.works);
    expect(placeOfWork(again, 'sky_lift')).toMatchObject({ x: placeOfWork(state, 'sky_lift')!.x });
    expect(serialize(newGame(5), 1).gw).toBeUndefined();
    expect(deserialize(serialize(newGame(5), 1))!.works).toEqual({});
  });

  it('that is broken is refused, and an unknown work is dropped', () => {
    const good = serialize(village(6), 1);
    const load = (gw: unknown, strict = false): GameState | null => deserialize({ ...JSON.parse(JSON.stringify(good)), gw }, strict);
    for (const bad of [[], 5, { sky_lift: 3 }, { sky_lift: [9, 0, 0, 0, 0] }, { sky_lift: [1, -1, 0, 0, 0] }, { sky_lift: [1, 0, 0, 0] }, { sky_lift: [1, 0, 0, -4, 0] }]) {
      expect(load(bad), JSON.stringify(bad)).toBeNull();
    }
    expect(load({ moon_bridge: [1, 0, 0, 0, 0], sky_lift: [1, 0, 0, 0, 0] })!.works).toEqual({ sky_lift: { step: 1, done: 0, brought: { food: 0, wood: 0, stone: 0 } } });
    expect(load({ moon_bridge: [1, 0, 0, 0, 0] }, true)).toBeNull();
  });
});

describe('the villagers', () => {
  it('come to work at the tower while there is something to do, and only then', () => {
    const state = village(4);
    // The first home is shut in: nobody from there finds a way.
    for (let x = 60; x < 64; x++) for (let y = 60; y < 64; y++) if (x === 60 || x === 63 || y === 60 || y === 63) insertBuilding(state, 'fence', x, y);
    for (const [x, y] of [[61, 61], [41, 41], [44, 41], [47, 41], [50, 41]] as const) {
      const home = insertBuilding(state, 'cottage', x, y);
      for (let i = 0; i < 3; i++) spawnCitizen(state, home);
    }
    recompute(state);
    putUp(state, 'tower_of_light');
    const place = placeOfWork(state, 'tower_of_light')!;
    const busy = (): number => state.citizens.filter((c) => c.working).length;
    const watch = (seconds: number, each: () => void = () => {}): number => {
      let most = 0;
      for (let t = 0; t < seconds * 10; t++) {
        // Nobody goes out on their own, only those who are called.
        for (const c of state.citizens) if (c.state === 'home') c.timer = 1e6;
        step(state, 0.1);
        each();
        most = Math.max(most, busy());
      }
      return most;
    };
    expect(watch(60)).toBe(0);
    bringAll(state, 'tower_of_light');
    expect(workGoesOn(state, 'tower_of_light')).toBe(true);
    // Keeps the work going, however long they need to get there.
    const most = watch(120, () => { state.works.tower_of_light!.done = Math.min(state.works.tower_of_light!.done, 10); });
    expect(most).toBeGreaterThan(1);
    for (const c of state.citizens) if (c.working) expect(Math.hypot(c.x - place.x - 1.5, c.y - place.y - 1.5)).toBeLessThan(3.2);
    pass(state, GREAT_WORKS.tower_of_light.steps[0]!.seconds);
    expect(workStep(state, 'tower_of_light')).toBe(1);
    expect(workGoesOn(state, 'tower_of_light')).toBe(false);
    watch(60);
    expect(busy()).toBe(0);
  });
});
