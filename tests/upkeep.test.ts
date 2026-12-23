// Nothing left behind: the hall is raised only when every building has every
// improvement its eras have opened and the essentials stand; and improving
// takes play time, during which the building goes on as it was.

import { describe, expect, it } from 'vitest';
import {
  BASE_KIND, BUILDINGS, BUILD_LIMITS, CROPS, ERAS, GROUPS, IMPROVE_COINS, IMPROVE_SECONDS, LEVEL_OF, MAX_LEVEL, STORES, improveSeconds, isKind,
  type BuildingKind,
} from '../src/sim/defs';
import { LAST_ERA, eraNeeds, eraNeedsMet, essentials, upkeepGroup, leftBehind, regionEra, resourceInfo, upToDate } from '../src/sim/eras';
import { QUESTS, currentQuest, checkQuests } from '../src/sim/quests';
import { deserialize, serialize } from '../src/sim/save';
import { recompute, stepEconomy } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, buildLimit, cancelImprovement, emptyState, harvestCrop, insertBuilding, placeBuilding, refreshCapacity,
  refundOf, removeBuilding, townHall, upgradeBuilding, upgradeError, upgradePrice, type Building, type GameState,
} from '../src/sim/state';
import { catchUp, improve, pass, put } from './helpers';

const KINDS = Object.keys(BUILDINGS) as BuildingKind[];
const NEXT = Array.from({ length: LAST_ERA }, (_, era) => era);

/** A village in `era` with nothing but its hall, rich, happy and full of people, at the top level. */
function bare(era: number): GameState {
  const state = emptyState(5);
  state.water.fill(0);
  insertBuilding(state, ERAS[era]!.hall, TOWNHALL_X, TOWNHALL_Y);
  state.level = MAX_LEVEL;
  refreshCapacity(state);
  recompute(state);
  return content(state);
}

/** Everything the hall asks for that is not a building. */
function content(state: GameState): GameState {
  state.population = 1000;
  state.happiness = 100;
  state.coins = 1e6;
  for (const what of STORES) state[what] = 1e5;
  return state;
}

function complete(era: number): GameState {
  const state = bare(era);
  catchUp(state);
  return content(state);
}

const hallError = (state: GameState): string | null => upgradeError(state, townHall(state)!);
const of = (state: GameState, base: BuildingKind): Building => state.buildings.find((b) => isKind(b.kind, base))!;

describe('the chains', () => {
  it('can always be finished before the next hall: none needs a later level, era or region than the hall itself', () => {
    for (const kind of KINDS) {
      const to = BUILDINGS[kind].upgradeTo;
      if (!to || isKind(to, 'townhall')) continue;
      const era = BUILDINGS[to].era ?? 0;
      expect(era, to).toBeGreaterThanOrEqual(BUILDINGS[kind].era ?? 0);
      expect(LEVEL_OF[to]).toBe(LEVEL_OF[kind] + 1);
      expect(upkeepGroup(to), to).not.toBeNull();
      expect(upkeepGroup(to), to).toBe(upkeepGroup(BASE_KIND[kind]));
      const hall = ERAS[era + 1]?.hall;
      expect(BUILDINGS[to].level, to).toBeLessThanOrEqual(hall ? BUILDINGS[hall].level : MAX_LEVEL);
    }
  });

  it('leave little to save for at the end of an age: the hall costs no more than four homes improved', () => {
    for (let era = 1; era < ERAS.length; era++) {
      expect(BUILDINGS[ERAS[era]!.hall].improve!.coins, ERAS[era]!.name).toBeLessThanOrEqual(4 * IMPROVE_COINS[era]!);
    }
  });

  it('take their time by level, the hall by era, and never more than half an hour', () => {
    expect(IMPROVE_SECONDS).toEqual([30, 60, 120, 240, 360, 600]);
    expect(ERAS.map((era) => era.raiseSeconds)).toEqual([0, 120, 300, 600, 900, 1200, 1800]);
    for (const kind of KINDS) {
      if (BASE_KIND[kind] === kind) continue;
      const seconds = improveSeconds(kind);
      expect(seconds, kind).toBe(isKind(kind, 'townhall') ? ERAS[LEVEL_OF[kind] - 1]!.raiseSeconds : IMPROVE_SECONDS[LEVEL_OF[kind] - 2]);
      expect(seconds, kind).toBeLessThanOrEqual(30 * 60);
    }
  });

  it('ask in each era only for what that era can build, within its limits and the hall\'s level', () => {
    for (const era of NEXT) {
      const { needs, hall } = ERAS[era + 1]!;
      expect(needs.homes).toBeGreaterThan(ERAS[era]!.needs.homes);
      expect(needs.fields).toBeGreaterThan(ERAS[era]!.needs.fields);
      expect(needs.homes).toBeLessThanOrEqual(buildLimit('cottage', era)!);
      expect(needs.fields).toBeLessThanOrEqual(buildLimit('field', era)!);
      for (const kind of essentials(era + 1)) {
        const def = BUILDINGS[kind];
        expect(BASE_KIND[kind], kind).toBe(kind);
        expect(upkeepGroup(kind), kind).not.toBeNull();
        expect(def.era ?? 0, kind).toBeLessThanOrEqual(era);
        expect(def.level, kind).toBeLessThanOrEqual(BUILDINGS[hall].level);
        if (def.region) expect(regionEra(def.region), kind).toBeLessThanOrEqual(era);
        expect(buildLimit(kind, era) ?? 1, kind).toBeGreaterThanOrEqual(1);
      }
      // Beds enough for the people it asks for, once every home is up to date.
      let home: BuildingKind = 'cottage';
      while (!upToDate(home, era)) home = BUILDINGS[home].upgradeTo!;
      expect(buildLimit('cottage', era)! * BUILDINGS[home].housing!).toBeGreaterThanOrEqual(needs.population);
    }
    // An era past the end of a list keeps to its last limit.
    expect(buildLimit('cottage', 99)).toBe(BUILD_LIMITS.cottage!.at(-1));
  });

  it('are built of the materials of their age, two in each, read from one place', () => {
    expect(ERAS.map((_, era) => ['wood', 'stone'].map((m) => resourceInfo(m as 'wood', era).name))).toEqual([
      ['Wood', 'Stone'], ['Wood', 'Stone'], ['Wood', 'Stone'], ['Steel', 'Brick'], ['Steel', 'Brick'], ['Composite', 'Glass'], ['Composite', 'Glass'],
    ]);
  });
});

describe('raising the hall', () => {
  it('is refused to a rushed village in every era, and allowed to a complete one', () => {
    for (const era of NEXT) {
      expect(hallError(bare(era)), ERAS[era]!.name).toBe('needs');
      expect(hallError(complete(era)), ERAS[era]!.name).toBeNull();
    }
  });

  it('waits for the last building of every chain that has an improvement open', () => {
    for (const era of NEXT) {
      for (const base of KINDS) {
        if (BASE_KIND[base] !== base || isKind(base, 'townhall') || (BUILDINGS[base].era ?? 0) > era || upToDate(base, era)) continue;
        const state = complete(era);
        const extra = put(state, base);
        const group = leftBehind(state).find((g) => g.group === upkeepGroup(base))!;
        expect(group.behind, `${base} in ${ERAS[era]!.name}`).toEqual([extra.id]);
        expect(group.ready).toBe(group.total - 1);
        expect(hallError(state), base).toBe('needs');
        while (!upToDate(extra.kind, era)) expect(improve(state, extra.id), extra.kind).not.toBeNull();
        content(state);
        expect(hallError(state), base).toBeNull();
      }
    }
  });

  it('is not had by clearing what is behind, nor by building next to nothing', () => {
    for (const era of NEXT) {
      for (const kind of ['cottage', 'field', ...essentials(era + 1)] as BuildingKind[]) {
        const state = complete(era);
        removeBuilding(state, of(state, kind).id);
        content(state);
        const { missing } = leftBehind(state).find((g) => g.group === upkeepGroup(kind))!;
        expect(missing, `${kind} in ${ERAS[era]!.name}`).toEqual([{ kind, count: 1 }]);
        expect(hallError(state), kind).toBe('needs');
      }
    }
  });

  it('waits for what is still being built or improved', () => {
    const state = complete(1);
    // Clear the bakery, and build it again.
    removeBuilding(state, of(state, 'bakery').id);
    const again = placeBuilding(state, 'bakery', 60, 60)!;
    expect(again.kind).toBe('construction_site');
    const work = (): { behind: number[]; missing: unknown[] } => leftBehind(state).find((g) => g.group === 'work')!;
    expect([work().behind, work().missing]).toEqual([[again.id], []]);
    expect(hallError(state)).toBe('needs');
    pass(state, BUILDINGS.bakery.buildSeconds!);
    content(state);
    expect(hallError(state)).toBeNull();

    const home = put(state, 'cottage');
    expect(upgradeBuilding(state, home.id)).not.toBeNull();
    expect(hallError(state)).toBe('needs');
    pass(state, improveSeconds('cottage_2'));
    content(state);
    expect(hallError(state)).toBeNull();
  });

  it('agrees with the list for the interface, whatever is taken away', () => {
    for (const era of NEXT) {
      const state = complete(era);
      let seed = 3;
      const random = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
      for (let i = 0; i < 60; i++) {
        const b = state.buildings[Math.floor(random() * state.buildings.length)]!;
        if (random() < 0.3) removeBuilding(state, b.id);
        else if (random() < 0.5) improve(state, b.id);
        else if (random() < 0.4) put(state, BASE_KIND[b.kind] === 'townhall' ? 'well' : BASE_KIND[b.kind]);
        else catchUp(state);
        content(state);
        if (state.era !== era) break;
        const groups = leftBehind(state);
        const clear = groups.every((g) => g.behind.length === 0 && g.missing.length === 0);
        expect(groups.every((g) => g.ready === g.total)).toBe(clear);
        for (const g of groups) expect(g.total - g.ready).toBe(g.behind.length + g.missing.reduce((n, m) => n + m.count, 0));
        expect(eraNeedsMet(state, era + 1)).toBe(clear);
        expect(hallError(state) === null).toBe(clear);
        expect(eraNeeds(state, era + 1).filter((n) => n.group && !n.met).length).toBe(groups.filter((g) => g.ready < g.total).length);
      }
    }
  });

  it('lists each group once, with the nearest to the hall first', () => {
    const state = complete(1);
    const far = insertBuilding(state, 'cottage', 80, 80);
    const near = insertBuilding(state, 'cottage', TOWNHALL_X + 6, TOWNHALL_Y);
    const groups = leftBehind(state);
    expect(groups.map((g) => g.group)).toEqual(GROUPS);
    expect(groups.find((g) => g.group === 'homes')).toMatchObject({ ready: ERAS[2]!.needs.homes, total: ERAS[2]!.needs.homes + 2, behind: [near.id, far.id], missing: [] });
    // What only grew wild or only looks pretty holds nothing up.
    insertBuilding(state, 'flowerbed' in BUILDINGS ? ('flowerbed' as BuildingKind) : 'fence', 70, 70);
    expect(leftBehind(state)).toEqual(groups);
  });

  it('leaves an older village in its era: only the next raise asks for everything', () => {
    const state = bare(3);
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 1))), true)!;
    expect(loaded.era).toBe(3);
    content(loaded);
    expect(hallError(loaded)).toBe('needs');
    catchUp(loaded);
    content(loaded);
    expect(hallError(loaded)).toBeNull();
  });
});

describe('the goals before each hall', () => {
  it('bring every group up to date that the era has improvements for, right before the era goal or the merchant', () => {
    for (const era of NEXT) {
      const goal = QUESTS.findIndex((q) => q.era === era + 1);
      const ready = QUESTS.map((q, i) => ({ q, i })).filter(({ q }) => q.id.endsWith(`_${era}`) && q.group);
      const open = GROUPS.filter((g) => g === 'research' || KINDS.some((k) => BASE_KIND[k] !== k && (BUILDINGS[k].era ?? 0) === era && upkeepGroup(k) === g));
      expect(ready.map(({ q }) => q.group), ERAS[era]!.name).toEqual(open);
      // Only the steps on the way to its coins stand between them and the hall.
      for (const { i } of ready) expect(QUESTS.slice(i, goal).filter((q) => q.saves === undefined).length).toBeLessThanOrEqual(ready.length + 1);
      // Whatever the hall asks to be built has had a goal of its own by then.
      const asked = new Set(QUESTS.slice(0, goal).map((q) => q.building));
      for (const kind of essentials(era + 1)) expect(asked.has(kind), kind).toBe(true);
    }
  });

  it('count what is ready, and are met just when the hall\'s list says so', () => {
    const state = complete(1);
    state.quest = QUESTS.findIndex((q) => q.id === 'ready_homes_1');
    const home = put(state, 'cottage');
    const homes = leftBehind(state).find((g) => g.group === 'homes')!;
    expect(currentQuest(state)).toMatchObject({ current: homes.total - 1, target: homes.total });
    checkQuests(state);
    expect(QUESTS[state.quest]!.id).toBe('ready_homes_1');
    improve(state, home.id);
    checkQuests(state);
    expect(QUESTS[state.quest]!.id).toBe('town');
  });
});

describe('an improvement', () => {
  it('takes its time while the building goes on as it was', () => {
    const state = complete(1);
    const home = put(state, 'cottage');
    home.residents = 4;
    refreshCapacity(state);
    const { housing, storage, jobs, rev } = state;
    state.events.length = 0;
    const paid = upgradePrice(state, 'cottage')!;
    const before = state.coins;
    expect(upgradeBuilding(state, home.id)).toBe(paid);
    expect(state.coins).toBe(before - paid);
    expect(state.rev).toBeGreaterThan(rev);
    expect([home.kind, home.residents, state.housing, state.storage, state.jobs]).toEqual(['cottage', 4, housing, storage, jobs]);
    expect(upgradeError(state, home)).toBe('busy');
    expect(upgradeBuilding(state, home.id)).toBeNull();
    pass(state, improveSeconds('cottage_2') - 1);
    expect([home.kind, state.stats.upgraded]).toEqual(['cottage', 0]);
    pass(state, 1);
    expect([home.kind, home.improvement, state.sites.length, state.stats.upgraded]).toEqual(['cottage_2', undefined, 0, 1]);
    expect(home.residents).toBeGreaterThanOrEqual(4);
    expect(state.housing).toBe(housing + BUILDINGS.cottage_2.housing! - BUILDINGS.cottage.housing!);
    expect(state.events.filter((e) => e.type === 'improved')).toEqual([{ type: 'improved', building: home.id }]);
  });

  it('goes on in any number of places at once, and keeps a crop or a batch going', () => {
    const state = complete(1);
    const homes = [put(state, 'cottage'), put(state, 'cottage'), put(state, 'cottage')];
    const coop = put(state, 'coop');
    coop.batchStart = state.time;
    recompute(state);
    for (const b of [...homes, coop]) expect(upgradeBuilding(state, b.id), b.kind).not.toBeNull();
    expect(state.sites).toHaveLength(4);
    const seconds = improveSeconds('coop_2');
    pass(state, seconds);
    expect(homes.map((b) => b.kind)).toEqual(['cottage_2', 'cottage_2', 'cottage_2']);
    expect(coop.kind).toBe('coop_2');
    expect(state.sites).toHaveLength(0);
    // The eggs laid so far are still there: a part of the bigger batch.
    expect(state.time - coop.batchStart).toBeGreaterThan(0);

    const field = put(state, 'field');
    field.crop = { kind: 'wheat', plantedAt: state.time - CROPS.wheat.growTime };
    state.food = 0;
    recompute(state);
    expect(harvestCrop(state, field.id)).not.toBeNull();
  });

  it('gives back everything when it is stopped, and half of what is finished when the building is cleared', () => {
    const state = complete(1);
    const home = put(state, 'cottage');
    const had = [state.coins, state.wood, state.stone];
    const plain = refundOf(state, home);
    upgradeBuilding(state, home.id);
    const step = BUILDINGS.cottage_2.improve!;
    expect(refundOf(state, home)).toEqual({ coins: plain.coins + step.coins, wood: plain.wood + step.wood, stone: plain.stone });
    expect(cancelImprovement(state, home.id)).toEqual(step);
    expect([state.coins, state.wood, state.stone]).toEqual(had);
    expect(cancelImprovement(state, home.id)).toBeNull();
    expect(state.sites).toHaveLength(0);
    pass(state, improveSeconds('cottage_2') + 5);
    expect(home.kind).toBe('cottage');

    upgradeBuilding(state, home.id);
    removeBuilding(state, home.id);
    expect([state.sites.length, state.wood - had[1]!]).toEqual([0, plain.wood]);
  });

  it('raises the hall only when the work is done, and the era with it', () => {
    const state = complete(0);
    const hall = townHall(state)!;
    state.events.length = 0;
    expect(upgradeBuilding(state, hall.id)).not.toBeNull();
    pass(state, ERAS[1]!.raiseSeconds - 1);
    expect([state.era, hall.kind]).toEqual([0, 'townhall']);
    expect(state.events.some((e) => e.type === 'era')).toBe(false);
    pass(state, 1);
    expect([state.era, hall.kind]).toEqual([1, 'townhall_2']);
    expect(state.events.filter((e) => e.type === 'era' || e.type === 'improved')).toEqual([{ type: 'era', era: 1 }]);
  });

  it('goes on after saving and loading, from where it was', () => {
    const state = complete(1);
    const hall = townHall(state)!;
    expect(upgradeBuilding(state, hall.id)).not.toBeNull();
    pass(state, 10);
    const home = put(state, 'cottage');
    expect(upgradeBuilding(state, home.id)).not.toBeNull();
    pass(state, 7);
    const save = JSON.parse(JSON.stringify(serialize(state, 1)));
    for (const strict of [false, true]) {
      const loaded = deserialize(save, strict)!;
      expect(loaded.byId.get(home.id)!.improvement).toEqual(home.improvement);
      expect(loaded.sites.map((b) => b.id).sort()).toEqual([home.id, hall.id].sort());
      expect(serialize(loaded, 1).im).toEqual(save.im);
      // A day with the game closed is no time at all.
      stepEconomy(loaded, 1);
      expect(loaded.byId.get(home.id)!.kind).toBe('cottage');
      pass(loaded, improveSeconds('cottage_2') - 8);
      expect(loaded.byId.get(home.id)!.kind).toBe('cottage_2');
      pass(loaded, ERAS[2]!.raiseSeconds);
      expect(loaded.era).toBe(2);
    }
    // Broken records are refused, not guessed at.
    for (const im of [[[home.id, 'cottage_3', 0]], [[home.id, 'cottage_2', 1e9]], [[99999, 'cottage_2', 0]], [[home.id, 'cottage_2', 0], [home.id, 'cottage_2', 0]], 'x']) {
      expect(deserialize({ ...save, im }, true), JSON.stringify(im)).toBeNull();
    }
  });
});
