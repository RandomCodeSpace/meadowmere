// The landmarks as rules: the table of numbers, restoring one step by step, what
// each finished one gives, the goals, the villagers who walk out, and saves.
import { describe, expect, it } from 'vitest';
import {
  BASE_STORAGE, BUILDINGS, DAY_SECONDS, ERAS, FESTIVAL_HAPPINESS, FESTIVAL_ORDER, FESTIVAL_POINTS, FISH, LANDMARKS, LANDMARK_KINDS, LANDMARK_WORKERS, LANDMARK_XP, MAP_H, MAP_W, SEASON_DAYS, TECHS, TECH_ORDER, TRIP_MIN,
  type LandmarkKind,
} from '../src/sim/defs';
import {
  FINISHED, bringToLandmark, landmarkCrates, landmarkError, landmarkReason, landmarkSite, nextLandmark, openLandmarks, restored, restoringLeft,
} from '../src/sim/landmarks';
import { places } from '../src/sim/places';
import { QUESTS, checkQuests, currentQuest } from '../src/sim/quests';
import { festivity, stepFestivals } from '../src/sim/festivals';
import { shipMore } from '../src/sim/ships';
import { catchMore, fishEachSeason, happyMore, improveTime, payMore, storeMore, timeShare, yieldMore } from '../src/sim/research';
import { decodeBackup, deserialize, encodeBackupSync, serialize, type SaveData } from '../src/sim/save';
import { recompute, step, taxesPerSecond } from '../src/sim/sim';
import { emptyState, insertBuilding, limitOf, newGame, placeBuilding, refreshCapacity, type GameState } from '../src/sim/state';
import { spawnCitizen } from '../src/sim/citizens';
import { pass } from './helpers';

const FILES = import.meta.glob<string>('./fixtures/before-research-*.json', { query: '?raw', import: 'default', eager: true });
const SAVES = Object.values(FILES).map((text) => JSON.parse(text) as SaveData);

/** Bare ground in `era` with a hall and plenty of everything, every goal behind it. */
function village(era = 0): GameState {
  const state = emptyState(777, 3);
  state.owned.fill(1);
  insertBuilding(state, ERAS[era]!.hall, 45, 45);
  refreshCapacity(state);
  state.coins = 1e6;
  state.food = state.wood = state.stone = 1e5;
  state.quest = QUESTS.length;
  recompute(state);
  return state;
}

/** Brings all that the next step takes. */
function bringAll(state: GameState, kind: LandmarkKind): void {
  for (const { what } of landmarkCrates(state, kind)) expect(bringToLandmark(state, kind, what), `${kind} ${what}`).toBeGreaterThan(0);
  expect(landmarkError(state, kind)).toBe('working');
}

/** Restores all three steps of a landmark, for real. */
function restore(state: GameState, kind: LandmarkKind): void {
  for (let s = state.landmarks[kind] ?? 0; s < FINISHED; s++) {
    bringAll(state, kind);
    pass(state, LANDMARKS[kind].steps[s]!.seconds + 1);
  }
  expect(state.landmarks[kind]).toBe(FINISHED);
}

describe('the table of landmarks', () => {
  it('opens some in every age there is: two in each of the first five, one in each of the last two', () => {
    expect(ERAS.map((_, era) => LANDMARK_KINDS.filter((k) => LANDMARKS[k].age === era + 1).length)).toEqual([2, 2, 2, 2, 2, 1, 1]);
    const ages = LANDMARK_KINDS.map((k) => LANDMARKS[k].age);
    expect(ages).toEqual([...ages].sort((a, b) => a - b));
  });

  it('has short words, and steps that get dearer and take at most half an hour', () => {
    let longest = 0;
    for (const kind of LANDMARK_KINDS) {
      const { story, gift, steps } = LANDMARKS[kind];
      expect(story.split(' ').length, story).toBeLessThanOrEqual(12);
      expect(gift.short.split(' ').length, gift.short).toBeLessThanOrEqual(6);
      for (let i = 0; i < 3; i++) {
        expect(steps[i]!.seconds, kind).toBeLessThanOrEqual(30 * 60);
        if (i) expect(steps[i]!.seconds, kind).toBeGreaterThan(steps[i - 1]!.seconds);
        if (i) expect(steps[i]!.goods.food!, kind).toBeGreaterThan(steps[i - 1]!.goods.food!);
        longest = Math.max(longest, steps[i]!.seconds);
      }
    }
    expect(longest).toBe(30 * 60);
  });

  it('asks for much food, no coins, and for little of the wood and stone that the buildings of its age need', () => {
    for (const kind of LANDMARK_KINDS) {
      const { age, steps } = LANDMARKS[kind];
      const store = BASE_STORAGE + (BUILDINGS[ERAS[age - 1]!.hall].storage ?? 0);
      for (const { goods } of steps) {
        expect(Object.keys(goods), kind).toContain('food');
        for (const what of ['wood', 'stone'] as const) expect(goods[what] ?? 0, `${kind} ${what}`).toBeLessThanOrEqual(store * 0.125);
      }
    }
  });
});

describe('restoring a landmark', () => {
  it('goes step by step: goods brought from the stores, done in play time, one at a time', () => {
    const state = village(0);
    const before = { coins: state.coins, food: state.food, wood: state.wood, xp: state.xp };
    const [clear] = LANDMARKS.hollow_tree.steps;
    bringAll(state, 'hollow_tree');
    expect(state.coins).toBe(before.coins);
    expect(before.food - state.food).toBe(clear.goods.food);
    expect(before.wood - state.wood).toBe(clear.goods.wood);
    expect(bringToLandmark(state, 'hollow_tree', 'food')).toBe(0);
    expect(landmarkError(state, 'whale_bones')).toBe('busy');
    expect(bringToLandmark(state, 'whale_bones', 'food')).toBe(0);
    pass(state, clear.seconds - 2);
    expect(state.landmarks.hollow_tree ?? 0).toBe(0);
    expect(restoringLeft(state)).toBeCloseTo(2, 5);
    pass(state, 3);
    expect(state.landmarks.hollow_tree).toBe(1);
    expect(state.restoring).toBeNull();
    expect(state.events.filter((e) => e.type === 'landmark')).toEqual([{ type: 'landmark', kind: 'hollow_tree', step: 1 }]);
    expect(state.xp).toBe(before.xp + LANDMARK_XP);
    restore(state, 'hollow_tree');
    expect(landmarkError(state, 'hollow_tree')).toBe('finished');
    expect(restored(state)).toBe(1);
  });

  it('opens each with its era, and says in words what is in the way', () => {
    const state = village(0);
    expect(landmarkError(state, 'hot_spring')).toBe('era');
    expect(landmarkReason(state, 'hot_spring')).toBe(`Opens in the ${ERAS[2]!.name}`);
    state.food = state.wood = 3;
    expect(landmarkError(state, 'hollow_tree')).toBe('short');
    expect(landmarkReason(state, 'hollow_tree')).toMatch(/nothing to spare/);
    expect(openLandmarks(state).every((k) => LANDMARKS[k].age === 1)).toBe(true);
    expect(openLandmarks(village(ERAS.length - 1))).toHaveLength(12);
  });

  it('takes a load as soon as it is worth the way, and goes on as far as the goods reach', () => {
    const state = village(2);
    const [clear] = LANDMARKS.water_wheel.steps;
    const need = clear.goods.food!;
    const least = Math.ceil(limitOf(state, 'food') * TRIP_MIN);
    expect(need).toBeGreaterThan(least);
    state.population = 0;
    state.food = least - 1;
    expect(landmarkError(state, 'water_wheel')).toBe('short');
    state.food = least;
    expect(landmarkCrates(state, 'water_wheel')).toEqual([{ what: 'food', need, have: 0, now: least }]);
    expect(bringToLandmark(state, 'water_wheel', 'food')).toBe(least);
    expect(state.food).toBe(0);
    pass(state, clear.seconds + 1);
    expect(state.restoring!.done).toBeGreaterThanOrEqual((clear.seconds * least) / need);
    expect(state.restoring!.done).toBeLessThan((clear.seconds * least) / need + 1);
    // The last of it goes along however little it is.
    state.food = need - least;
    expect(bringToLandmark(state, 'water_wheel', 'food')).toBe(need - least);
    pass(state, clear.seconds);
    expect(state.landmarks.water_wheel).toBe(1);
  });

  it('leaves the villagers what they eat in the next minutes', () => {
    const state = village(2);
    state.population = 100;
    state.food = 2000;
    const { now } = landmarkCrates(state, 'water_wheel')[0]!;
    expect(now).toBeGreaterThan(0);
    expect(now).toBeLessThan(2000);
  });

  it('goes on with one begun before a new one', () => {
    const state = village(2);
    state.landmarks = { hot_spring: 1 };
    expect(nextLandmark(state)).toBe('hot_spring');
    bringAll(state, 'water_wheel');
    expect(nextLandmark(state)).toBe('water_wheel');
  });

  it('has a sign on the map for the next one, and none while it needs nothing', () => {
    const state = village(0);
    const [place] = places(state).landmark;
    const site = landmarkSite(state, nextLandmark(state)!)!;
    expect(place).toMatchObject({ x: site.x, y: site.z, site: site.kind });
    bringAll(state, site.kind);
    expect(places(state).landmark).toHaveLength(0);
  });
});

describe('what a finished one gives', () => {
  /** One landmark finished and no other, against none. */
  const pair = (kind: LandmarkKind): [GameState, GameState] => {
    const without = village(ERAS.length - 1);
    const done = village(ERAS.length - 1);
    done.landmarks[kind] = FINISHED;
    for (const s of [without, done]) {
      refreshCapacity(s);
      s.rev++;
      recompute(s);
    }
    return [without, done];
  };

  it('is its one number, and nothing before the last step', () => {
    const cases: [LandmarkKind, (s: GameState) => number][] = [
      ['hollow_tree', (s) => yieldMore(s, 'berry_bush')], ['hollow_tree', (s) => yieldMore(s, 'forager_hut')],
      ['sunken_harbour', (s) => yieldMore(s, 'fishing_dock')], ['sunken_harbour', catchMore],
      ['water_wheel', (s) => yieldMore(s, 'woodcutter_lodge')], ['hot_spring', (s) => happyMore(s, false)],
      ['ice_cave', (s) => storeMore(s, 'food')], ['whale_bones', fishEachSeason],
      ['stone_bridge', (s) => 1 - timeShare(s, 'caravans')], ['star_watch', (s) => 1 - timeShare(s, 'research')],
      ['travellers_inn', (s) => payMore(s, 'wishes')], ['stone_circle', (s) => payMore(s, 'festivals')],
    ];
    for (const [kind, ask] of cases) {
      const [without, done] = pair(kind);
      expect(ask(without), kind).toBe(0);
      expect(ask(done), kind).toBeCloseTo(LANDMARKS[kind].gift.effect.by, 9);
      done.landmarks[kind] = FINISHED - 1;
      expect(ask(done), kind).toBe(0);
    }
  });

  it('reaches the store, the taxes and nothing it should not', () => {
    const [bare, cave] = pair('ice_cave');
    expect(limitOf(cave, 'food')).toBe(Math.round(limitOf(bare, 'food') * 1.15));
    expect(limitOf(cave, 'wood')).toBe(limitOf(bare, 'wood'));
    const [poor, gate] = pair('ancient_gate');
    poor.population = gate.population = 100;
    expect(taxesPerSecond(gate) / taxesPerSecond(poor)).toBeCloseTo(1.05, 6);
    const [, bridge] = pair('stone_bridge');
    expect(timeShare(bridge, 'trade')).toBe(1);
  });

  it('comes on top of what the school taught', () => {
    const [without, done] = pair('star_watch');
    const tech = TECH_ORDER.find((t) => TECHS[t].effect.kind === 'time' && TECHS[t].effect.on.includes('research'))!;
    without.known.add(tech);
    done.known.add(tech);
    expect(timeShare(without, 'research') - timeShare(done, 'research')).toBeCloseTo(0.1, 9);
    expect(improveTime(done, 'cottage_2')).toBe(improveTime(without, 'cottage_2'));
  });

  it('lifts homes and fills the basket of a festival by a fifth more with the stone circle', () => {
    const [without, done] = pair('stone_circle');
    const more = 1 + LANDMARKS.stone_circle.gift.effect.by;
    const [plain, gifted] = [without, done].map((state) => {
      // Every decoration is won, and the bar of the season is full: a basket comes.
      state.festivals.won = [...FESTIVAL_ORDER];
      state.festivals.bars.fill(FESTIVAL_POINTS);
      stepFestivals(state);
      const event = state.events.find((e) => e.type === 'festival');
      return { count: event?.type === 'festival' ? event.basket!.count : 0, glad: festivity(state) };
    });
    expect(gifted!.glad).toBeCloseTo(FESTIVAL_HAPPINESS * more, 9);
    expect(plain!.glad).toBe(FESTIVAL_HAPPINESS);
    expect(plain!.count).toBeGreaterThan(0);
    expect(Math.abs(gifted!.count - plain!.count * more)).toBeLessThanOrEqual(1);
  });

  it('brings ships that give more to the light of the lighthouse', () => {
    const [without, done] = pair('old_lighthouse');
    expect(shipMore(done) - shipMore(without)).toBeCloseTo(LANDMARKS.old_lighthouse.gift.effect.by, 9);
  });

  it('brings one rare fish each season into the fish book, a new kind first', () => {
    const state = village(0);
    state.landmarks.whale_bones = FINISHED;
    const food = state.food;
    pass(state, 2);
    const first = state.events.find((e) => e.type === 'guest');
    expect(first).toMatchObject({ first: true });
    if (first?.type !== 'guest') throw new Error('no guest');
    expect(FISH[first.fish].rare).toBe(true);
    expect(state.food).toBeGreaterThan(food);
    state.events.length = 0;
    pass(state, 600);
    expect(state.events.filter((e) => e.type === 'guest')).toHaveLength(0);
    state.time += SEASON_DAYS * DAY_SECONDS;
    pass(state, 2);
    const second = state.events.find((e) => e.type === 'guest');
    expect(second).toMatchObject({ first: true });
    expect(second).not.toEqual(first);
  });
});

describe('the goals', () => {
  const on = (state: GameState, id: string): void => {
    state.quest = QUESTS.findIndex((q) => q.id === id);
    state.goalUp = -1;
    checkQuests(state);
  };

  it('ask for the first in the Village, for more later on, and for the Great Works of the last three ages', () => {
    const era = (id: string): number => QUESTS.slice(0, QUESTS.findIndex((q) => q.id === id)).filter((q) => q.era !== undefined).length;
    const goals = QUESTS.filter((q) => q.landmark);
    expect(goals.map((q) => [q.id, era(q.id)])).toEqual([
      ['landmark1', 1], ['landmark3', 2], ['landmark5', 3], ['work_tower_of_light', 4], ['landmark8', 4], ['work_wind_garden', 5], ['work_sky_lift', 6], ['landmarks_all', 6],
    ]);
  });

  it('step back while the villagers are at work, and never show two at once', () => {
    const state = village(1);
    on(state, 'landmark1');
    expect(currentQuest(state)).toMatchObject({ current: 0, target: 3, quest: { id: 'landmark1' } });
    bringAll(state, 'hollow_tree');
    checkQuests(state);
    expect(currentQuest(state)!.quest.landmark).toBeUndefined();
    pass(state, LANDMARKS.hollow_tree.steps[0].seconds + 1);
    expect(currentQuest(state)).toMatchObject({ current: 1, quest: { id: 'landmark1' } });
    restore(state, 'hollow_tree');
    expect(state.goalsPaid).toContain('landmark1');
    expect(currentQuest(state)?.quest.landmark).toBeUndefined();
  });

  it('wait while the next step is out of reach', () => {
    const state = village(1);
    state.food = state.wood = state.stone = 0;
    on(state, 'landmark1');
    expect(currentQuest(state)!.quest.id).not.toBe('landmark1');
  });

  it('do not count the lighthouse that an old village always had', () => {
    const state = village(2);
    state.landmarks = { old_lighthouse: FINISHED };
    expect(restored(state)).toBe(0);
    on(state, 'landmark1');
    expect(currentQuest(state)).toMatchObject({ current: 0, target: 3 });
  });
});

describe('the villagers', () => {
  it('walk out past the edge, work there, and come home when it is done', () => {
    const state = newGame(101);
    // A home near the hall with six villagers in it.
    const hall = state.buildings.find((b) => b.kind === 'townhall')!;
    const at = [[-4, 0], [4, 0], [0, 4], [0, -4], [5, 3], [-5, 3]].map(([dx, dy]) => placeBuilding(state, 'cottage', hall.x + dx!, hall.y + dy!)).filter((b) => b !== null);
    expect(at.length).toBeGreaterThan(0);
    for (const home of at) for (let i = 0; i < 2; i++) spawnCitizen(state, home);
    recompute(state);
    state.quest = QUESTS.length;
    state.wood = state.food = 1e5;
    const kind = 'hollow_tree';
    bringAll(state, kind);
    const site = landmarkSite(state, kind)!;
    let most = 0;
    for (let t = 0; t < 1200; t++) {
      step(state, 0.1);
      most = Math.max(most, state.citizens.filter((c) => c.site === kind).length);
      // Keeps the work going until they are there.
      if (state.restoring) state.restoring.done = Math.min(state.restoring.done, 10);
      if (state.citizens.some((c) => c.working)) break;
    }
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(LANDMARK_WORKERS);
    const worker = state.citizens.find((c) => c.working)!;
    expect(worker, 'somebody is at work').toBeDefined();
    expect(worker.y).toBeGreaterThan(MAP_H);
    expect(Math.hypot(worker.x - site.x, worker.y - site.z)).toBeLessThan(site.half + 1.6);
    pass(state, LANDMARKS[kind].steps[0].seconds);
    expect(state.landmarks[kind]).toBe(1);
    for (let t = 0; t < 1500 && state.citizens.some((c) => c.site); t++) step(state, 0.1);
    expect(state.citizens.some((c) => c.site || c.working)).toBe(false);
    for (const c of state.citizens) if (!c.hidden) expect(c.x >= 0 && c.y >= 0 && c.x <= MAP_W && c.y <= MAP_H).toBe(true);
  });
});

describe('a save', () => {
  it('from before the landmarks keeps its light, and all else is a ruin to it', () => {
    expect(SAVES.length).toBeGreaterThan(0);
    for (const save of SAVES) {
      for (const strict of [false, true]) {
        const state = deserialize(JSON.parse(JSON.stringify(save)), strict)!;
        expect(state.landmarks).toEqual({ old_lighthouse: FINISHED });
        expect(state.restoring).toBeNull();
      }
    }
    expect(newGame(5).landmarks).toEqual({});
  });

  it('keeps every step, the work and its seconds, and a backup too', () => {
    const state = village(3);
    state.landmarks = { hollow_tree: 3, ice_cave: 1, water_wheel: 2 };
    state.fishSeason = 4;
    expect(bringToLandmark(state, 'ice_cave', 'food')).toBeGreaterThan(0);
    pass(state, 100);
    const again = deserialize(JSON.parse(JSON.stringify(serialize(state, 1))), true)!;
    expect(again.landmarks).toEqual(state.landmarks);
    expect(again.restoring).toEqual({ kind: 'ice_cave', done: state.restoring!.done, brought: state.restoring!.brought });
    expect(again.fishSeason).toBe(4);
    const backup = decodeBackup(encodeBackupSync(state, 1));
    return Promise.resolve(backup).then((b) => { expect(b.ok && b.state.landmarks).toEqual(state.landmarks); });
  });

  it('that is broken is refused, and an unknown landmark is dropped', () => {
    const good = serialize(village(0), 1);
    const load = (lm: unknown, strict = false): GameState | null => deserialize({ ...JSON.parse(JSON.stringify(good)), lm }, strict);
    for (const bad of [[], [{}, 0, 0], [{ hollow_tree: 4 }, 0, 0, -1], [{ hollow_tree: -1 }, 0, 0, -1], [{}, 5, 0, -1], [{}, 0, -3, -1], [{}, 0, 0, -2], [null, 0, 0, 0], [{}, 0, 0, -1, 0]]) expect(load(bad), JSON.stringify(bad)).toBeNull();
    expect(load([{ atlantis: 2, hollow_tree: 1 }, 0, 0, -1])!.landmarks).toEqual({ hollow_tree: 1 });
    expect(load([{ atlantis: 2 }, 0, 0, -1], true)).toBeNull();
    // Work on one that is finished is not work.
    expect(load([{ hollow_tree: 3 }, 'hollow_tree', 5, -1])!.restoring).toBeNull();
  });

  it('from the first version of landmarks has paid for its step, and that version reads a save of today', () => {
    const state = village(3);
    expect(bringToLandmark(state, 'ice_cave', 'food')).toBeGreaterThan(0);
    const save = JSON.parse(JSON.stringify(serialize(state, 1)));
    // That version takes four things in `lm`, and does not look at `lb`.
    expect(save.lm).toHaveLength(4);
    expect(save.lb).toEqual([state.restoring!.brought.food, 0, 0]);
    for (const bad of [[1, 2], [1, 2, -3], 'food']) expect(deserialize({ ...save, lb: bad }), JSON.stringify(bad)).toBeNull();
    delete save.lb;
    const paid = deserialize(save, true)!;
    expect(paid.restoring!.brought).toEqual({ food: 0, wood: 0, stone: 0, ...LANDMARKS.ice_cave.steps[0]!.goods });
    pass(paid, LANDMARKS.ice_cave.steps[0]!.seconds + 1);
    expect(paid.landmarks.ice_cave).toBe(1);
  });
});
