// The table of the buildings: one row each, with a level for every age it stands
// in (src/sim/defs.ts); and what a village from before that gets for its old levels.

import { describe, expect, it } from 'vitest';
import raw from './fixtures/buildings-before-ages.json?raw';
import {
  AGES, BASE_KIND, BUILDINGS, ERAS, IMPROVE_SECONDS, LEVEL_OF, MATERIALS, OLD_AGES, OLD_LEVELS, builtAs, improveSeconds, isKind,
  type BuildingDef, type BuildingKind,
} from '../src/sim/defs';
import { atLeast } from '../src/sim/eras';
import { deserialize, serialize } from '../src/sim/save';
import { recompute } from '../src/sim/sim';
import { TOWNHALL_X, TOWNHALL_Y, buildCost, emptyState, improvementCost, insertBuilding, paidFor, placeBuilding, tileIndex, type GameState } from '../src/sim/state';

const ALL = Object.keys(BUILDINGS) as BuildingKind[];
/** What has levels, as it is first built. */
const FIRST = ALL.filter((kind) => BASE_KIND[kind] === kind && BUILDINGS[kind].upgradeTo);
const chain = (kind: BuildingKind): BuildingKind[] => {
  const out = [kind];
  for (let to = BUILDINGS[kind].upgradeTo; to; to = BUILDINGS[to].upgradeTo) out.push(to);
  return out;
};

/** The numbers that say what a building gives. More of each is better. */
const gives = (d: BuildingDef): Record<string, number> => ({
  housing: d.housing ?? 0, jobs: d.jobs ?? 0, storage: d.storage ?? 0, beauty: d.beauty ?? 0, beautyRadius: d.beautyRadius ?? 0,
  waterRadius: d.waterRadius ?? 0, marketRadius: d.marketRadius ?? 0, leisureRadius: d.leisureRadius ?? 0,
  rent: d.rent ?? 0, crops: d.crops ?? 0, helps: d.helps?.bonus ?? 0, makes: d.produce ? d.produce.amount / d.produce.seconds : 0,
});

describe('the table of the buildings', () => {
  it('has a level for each age from the first a building stands in to the last, and the level is the age', () => {
    expect(ERAS).toHaveLength(AGES);
    expect(FIRST.length).toBeGreaterThan(25);
    for (const first of FIRST) {
      const levels = chain(first);
      expect(levels.map((kind) => LEVEL_OF[kind]), first).toEqual(Array.from({ length: AGES + 1 - LEVEL_OF[first] }, (_, i) => LEVEL_OF[first] + i));
      for (const kind of levels.slice(1)) {
        expect(kind).toBe(`${first}_${LEVEL_OF[kind]}`);
        expect(BASE_KIND[kind]).toBe(first);
        // Only the first is in the build menu; the rest open with their age.
        expect(BUILDINGS[kind].category, kind).toBeNull();
        if (first !== 'townhall') expect(BUILDINGS[kind].era, kind).toBe(LEVEL_OF[kind] - 1);
      }
    }
  });

  it('gives more with every level, and nothing less', () => {
    for (const first of FIRST) {
      for (const kind of chain(first)) {
        const { upgradeTo } = BUILDINGS[kind];
        if (!upgradeTo) continue;
        const [was, now] = [gives(BUILDINGS[kind]), gives(BUILDINGS[upgradeTo])];
        for (const what of Object.keys(was)) expect(now[what], `${upgradeTo}: ${what}`).toBeGreaterThanOrEqual(was[what]!);
        expect(Object.keys(was).some((what) => now[what]! > was[what]!), upgradeTo).toBe(true);
        expect(BUILDINGS[upgradeTo].desc, upgradeTo).not.toBe(BUILDINGS[kind].desc);
        expect(BUILDINGS[upgradeTo].name, upgradeTo).not.toBe(BUILDINGS[kind].name);
      }
    }
  });

  it('asks for more coins with every level, one material at a time, and never for more than half an hour', () => {
    for (const first of FIRST) {
      let last = 0;
      for (const kind of chain(first).slice(1)) {
        const step = BUILDINGS[kind].improve!;
        expect(step.coins, kind).toBeGreaterThan(last);
        last = step.coins;
        expect(MATERIALS.filter((m) => step[m] > 0), kind).toHaveLength(1);
        expect(improveSeconds(kind), kind).toBe(isKind(kind, 'townhall') ? ERAS[LEVEL_OF[kind] - 1]!.raiseSeconds : IMPROVE_SECONDS[LEVEL_OF[kind] - 2]);
        expect(improveSeconds(kind), kind).toBeLessThanOrEqual(30 * 60);
        expect(BUILDINGS[kind].xp, kind).toBeGreaterThan(0);
      }
    }
  });
});

describe('a building put up in a later age', () => {
  const village = (era: number): GameState => {
    const state = emptyState(3);
    state.water.fill(0);
    state.owned.fill(1);
    insertBuilding(state, ERAS[era]!.hall, TOWNHALL_X, TOWNHALL_Y);
    state.level = 50;
    state.coins = 1e7;
    recompute(state);
    state.wood = state.stone = state.storage;
    return state;
  };

  it('is of the level of that age at once, at the price of all its levels', () => {
    for (let era = 0; era < AGES; era++) {
      const state = village(era);
      const { coins, wood, stone } = state;
      const home = placeBuilding(state, 'cottage', 20, 20)!;
      expect(home.kind).toBe(era ? `cottage_${era + 1}` : 'cottage');
      expect({ coins: coins - state.coins, wood: wood - state.wood, stone: stone - state.stone }).toEqual(buildCost(home.kind));
      // Neither level is ahead of its age, but for what has no lower one.
      for (const first of FIRST) if (first !== 'townhall') expect(LEVEL_OF[builtAs(first, era)], first).toBe(Math.max(era + 1, LEVEL_OF[first]));
    }
  });

  it('never costs less than building the first and improving it step by step', () => {
    const state = village(AGES - 1);
    for (const kind of ALL) {
      const once = buildCost(kind);
      const steps = paidFor(state, kind);
      const first = buildCost(BASE_KIND[kind]);
      let coins = first.coins;
      let material = first.wood + first.stone;
      for (let k = BASE_KIND[kind]; k !== kind; k = BUILDINGS[k].upgradeTo!) {
        const step = improvementCost(state, k);
        coins += step.coins;
        material += step.wood + step.stone;
      }
      expect(steps.coins, kind).toBe(coins);
      expect(once.coins, kind).toBeGreaterThanOrEqual(coins);
      expect(once.wood + once.stone, kind).toBeGreaterThanOrEqual(material);
    }
  });
});

/** Every building as it was when there were five ages, and up to five levels that were no ages. */
const old = JSON.parse(raw) as Record<string, BuildingDef & { base: BuildingKind; tier: number }>;

describe('a village from before there was a level for every age', () => {
  /** That village as it was saved then: these buildings beside a hall of this level. */
  const ground = emptyState(4);
  /** Dry places for them, clear of the hall. */
  const SPOTS = Array.from({ length: 23 * 23 }, (_, i) => ({ x: 4 * (i % 23), y: 4 * Math.floor(i / 23) }))
    .filter(({ x, y }) => Math.abs(x - TOWNHALL_X) > 4 || Math.abs(y - TOWNHALL_Y) > 4)
    .filter(({ x, y }) => [0, 1, 2, 3].every((dy) => [0, 1, 2, 3].every((dx) => !ground.water[tileIndex(x + dx, y + dy)])));
  const save = (hall: string, kinds: string[], more: object = {}): unknown => ({
    ...JSON.parse(JSON.stringify(serialize(ground, 1))),
    ag: undefined, ia: undefined, xb: {}, level: 10, nextId: 500, wb: 1,
    b: [hall, ...kinds].map((kind, i) => (i === 0
      ? [1, kind, TOWNHALL_X, TOWNHALL_Y, 0, 50, 0, 0]
      : [i + 1, kind, SPOTS[i - 1]!.x, SPOTS[i - 1]!.y, old[kind]!.housing ?? 0, 50, 0, 0])),
    ...more,
  });
  const STANDS = Object.keys(old).filter((kind) => old[kind]!.category !== undefined && !kind.startsWith('townhall') && !['construction_site', 'canal'].includes(kind));

  it('names every old level, and no other', () => {
    for (const kind of Object.keys(old)) {
      const { base, tier } = old[kind]!;
      if (base === 'townhall' || tier === 1) continue;
      expect(OLD_LEVELS[base]?.length, kind).toBeGreaterThanOrEqual(tier);
    }
    for (const [base, eras] of Object.entries(OLD_LEVELS)) {
      eras.forEach((era, i) => expect(old[i ? `${base}_${i + 1}` : base]?.era ?? 0, `${base} level ${i + 1}`).toBe(era));
      expect(old[`${base}_${eras.length + 1}`]).toBeUndefined();
    }
  });

  it('keeps every building where it stood, of its sort, in its age, and none gives less than it gave', () => {
    for (let era = 0; era < OLD_AGES; era++) {
      const hall = era ? `townhall_${era + 1}` : 'townhall';
      for (const strict of [false, true]) {
        const state = deserialize(save(hall, STANDS), strict)!;
        expect(state, hall).not.toBeNull();
        expect(state.era).toBe(era);
        STANDS.forEach((kind, i) => {
          const b = state.byId.get(i + 2)!;
          const was = old[kind]!;
          expect(BASE_KIND[b.kind], kind).toBe(was.base);
          expect([b.x, b.y], kind).toEqual([SPOTS[i]!.x, SPOTS[i]!.y]);
          expect(b.residents, kind).toBe(was.housing ?? 0);
          const [then, now] = [gives(was), gives(BUILDINGS[b.kind])];
          // (What wood, stone and food are for did not change; what sells for coins pays more, and so does the mine.)
          for (const what of Object.keys(then)) expect(now[what], `${kind} in ${ERAS[era]!.name}, now ${b.kind}: ${what}`).toBeGreaterThanOrEqual(then[what]!);
        });
      }
    }
  });

  it('gives a building the level its look had: up to date it wears its age, behind it one age less for each level', () => {
    const at = (hall: string, kind: string): string => deserialize(save(hall, [kind]))!.byId.get(2)!.kind;
    // In the old City everything at its best was drawn as of the fifth age.
    expect(['cottage_3', 'well_2', 'market_2', 'barn_5', 'school_5', 'workshop_3', 'windmill', 'mine'].map((kind) => at('townhall_5', kind)))
      .toEqual(['cottage_5', 'well_5', 'market_5', 'barn_5', 'school_5', 'workshop_5', 'windmill_5', 'mine_5']);
    // One level behind, one age less; two behind, two less.
    expect([at('townhall_5', 'cottage_2'), at('townhall_5', 'cottage')]).toEqual(['cottage_4', 'cottage_3']);
    // In the old Hamlet and Village two levels were open: nobody loses the second.
    expect([at('townhall', 'cottage'), at('townhall', 'cottage_2'), at('townhall_2', 'cottage_3')]).toEqual(['cottage', 'cottage_2', 'cottage_3']);
  });

  it('goes on with what it was improving, into the same thing as before or better', () => {
    const state = deserialize(save('townhall_3', ['cottage_2', 'workshop'], { time: 100, im: [[2, 'cottage_3', 60], [3, 'workshop_2', 90]] }), true)!;
    for (const [id, base] of [[2, 'cottage'], [3, 'workshop']] as const) {
      const b = state.byId.get(id)!;
      expect(atLeast(b.improvement?.to ?? b.kind, base === 'cottage' ? 'cottage_3' : 'workshop_3'), `${b.kind} to ${b.improvement?.to}`).toBe(true);
      expect(isKind(b.kind, base)).toBe(true);
    }
  });

  it('is given its levels once: saved and loaded again, all stays as it is', () => {
    const once = serialize(deserialize(save('townhall_4', STANDS))!, 1);
    expect(once.ag).toBe(AGES);
    const again = serialize(deserialize(JSON.parse(JSON.stringify(once)), true)!, 1);
    expect(again.b.map((b) => [b[0], b[1]])).toEqual(once.b.map((b) => [b[0], b[1]]));
  });
});
