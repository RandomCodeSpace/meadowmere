// The five settlement eras: Hamlet, Village, Town, Market Town, City.

import { describe, expect, it } from 'vitest';
import {
  BASE_STORAGE, BUILDINGS, BUILD_LIMITS, ERAS, ERA_LOOKS, MAP_H, MAP_W, MAX_LEVEL, PLOT_COUNT, REGION_ERA, TICK, isKind, type BuildingKind, type Region,
} from '../src/sim/defs';
import { atLeast, eraForPopulation, eraNeeds, eraNeedsMet, eraOfHall, hasAtLeast, populationCap, regionEra } from '../src/sim/eras';
import { QUESTS, checkQuests, currentQuest } from '../src/sim/quests';
import { deserialize, serialize } from '../src/sim/save';
import { recompute, step } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, buildingCount, emptyState, insertBuilding, landError, newGame, placeBuilding, placementError, plotBordersOwned,
  plotRegion, refreshCapacity, removeBuilding, tileIndex, townHall, upgradeBuilding, upgradeError, type GameState,
} from '../src/sim/state';
import { modelsFor } from '../src/sim/variants';

const SEED = 2026;

function run(state: GameState, seconds: number): void {
  const steps = Math.round(seconds / TICK);
  for (let i = 0; i < steps; i++) step(state, TICK);
}

/** Puts the village in `era` by setting its hall's tier directly. */
function inEra(state: GameState, era: number): void {
  townHall(state)!.kind = ERAS[era]!.hall;
  state.rev++;
  refreshCapacity(state);
}

/** A village with what every era asks for in buildings, rich and at the top level, still a hamlet. */
function ready(): GameState {
  const state = emptyState(SEED);
  state.water.fill(0);
  insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);
  let x = 2;
  for (const kind of ['market_2', 'tavern', 'school', 'quarry', 'clock_tower', 'caravan_stop'] as BuildingKind[]) {
    insertBuilding(state, kind, x, 2);
    x += 4;
  }
  state.level = MAX_LEVEL;
  state.coins = 1e6;
  state.goods.stone = 500;
  recompute(state);
  return state;
}

describe('Town Hall building limits', () => {
  it('grows a single barn with each hall and preserves the final tier through a save', () => {
    const state = ready();
    state.goods.planks = 60;
    const barn = placeBuilding(state, 'barn', 20, 20)!;
    for (let era = 1; era < ERAS.length; era++) {
      expect(placementError(state, 'barn', 24, 20)).toBe('limit');
      expect(upgradeError(state, barn)).toBe('era');
      inEra(state, era);
      const { storage, goodsCapacity } = state;
      expect(upgradeBuilding(state, barn.id)).not.toBeNull();
      expect(state.storage).toBeGreaterThan(storage);
      expect(state.goodsCapacity).toBeGreaterThan(goodsCapacity);
      expect(buildingCount(state, 'barn')).toBe(1);
    }
    expect(upgradeError(state, barn)).toBe('top');
    expect(placementError(state, 'barn', 28, 20)).toBe('limit');
    const restored = deserialize(serialize(state, 1))!;
    expect(restored.byId.get(barn.id)?.kind).toBe('barn_5');
    expect(restored.goodsCapacity).toBe(state.goodsCapacity);
    removeBuilding(state, barn.id);
    expect(placementError(state, 'barn', 28, 20)).toBeNull();
  });

  it('keeps every barn and its supplies when an older village exceeds the new limit', () => {
    const state = newGame(SEED);
    inEra(state, 2);
    for (const dx of [-4, 4]) insertBuilding(state, 'barn_2', TOWNHALL_X + dx, TOWNHALL_Y);
    refreshCapacity(state);
    state.goods.wood = state.goods.stone = state.goodsCapacity;
    const restored = deserialize(serialize(state, 1), true)!;
    expect(buildingCount(restored, 'barn')).toBe(2);
    expect(restored.goodsCapacity).toBe(state.goodsCapacity);
    expect(restored.goods.wood).toBe(state.goodsCapacity);
    expect(restored.goods.stone).toBe(state.goodsCapacity);
    restored.level = 6;
    restored.coins = 1000;
    restored.goods.planks = 8;
    expect(upgradeBuilding(restored, restored.buildings.find(b => b.kind === 'barn_2')!.id)).toBe(950);
    expect(buildingCount(restored, 'barn')).toBe(2);
    expect(restored.goodsCapacity).toBe(state.goodsCapacity + 140);
  });

  it('reserves places during construction and opens a second workshop at Town', () => {
    const state = ready();
    state.goods.wood = 50;
    const site = placeBuilding(state, 'workshop', 20, 20)!;
    expect(site.construction?.kind).toBe('workshop');
    expect(placementError(state, 'workshop', 24, 20)).toBe('limit');
    run(state, 61);
    expect(site.kind).toBe('workshop');
    inEra(state, 1);
    expect(placementError(state, 'workshop', 24, 20)).toBe('limit');
    inEra(state, 2);
    expect(placementError(state, 'workshop', 24, 20)).toBeNull();
  });

  it('counts homes of every size but keeps existing buildings and wild resources', () => {
    const state = ready();
    insertBuilding(state, 'berry_bush', 20, 10);
    state.wildBelow = state.nextId;
    expect(buildingCount(state, 'berry_bush')).toBe(0);
    for (let i = 0; i < 9; i++) insertBuilding(state, 'cottage_2', 20 + 3 * i, 20);
    expect(buildingCount(state, 'cottage')).toBe(9);
    expect(placementError(state, 'cottage', 20, 24)).toBe('limit');
    inEra(state, 1);
    expect(placementError(state, 'cottage', 20, 24)).toBeNull();
    expect(buildingCount(state, 'cottage')).toBe(9);
  });

  it('leaves paths, fences and decor free and makes each population milestone reachable', () => {
    for (const def of Object.values(BUILDINGS)) {
      if (def.category === 'paths' || def.category === 'decor') expect(BUILD_LIMITS[def.kind], def.kind).toBeUndefined();
      if (def.category && (def.produce || def.jobs || def.housing || def.storage || def.goodsStorage || def.kind === 'field')) {
        expect(BUILD_LIMITS[def.kind], def.kind).toBeDefined();
      }
    }
    for (const [i, era] of ERAS.entries()) {
      const beds = Math.max(...Object.values(BUILDINGS).filter(d => (d.era ?? 0) <= i).map(d => d.housing ?? 0));
      expect(BUILD_LIMITS.cottage![i]! * beds).toBeGreaterThanOrEqual(era.population);
    }
  });
});

describe('the eras', () => {
  it('run Hamlet, Village, Town, Market Town, City, each with its own hall, one tier up from the last', () => {
    expect(ERAS.map((e) => e.name)).toEqual(['Hamlet', 'Village', 'Town', 'Market Town', 'City']);
    for (let i = 0; i < ERAS.length; i++) {
      const hall = ERAS[i]!.hall;
      expect(isKind(hall, 'townhall'), hall).toBe(true);
      expect(eraOfHall(hall)).toBe(i);
      if (i > 0) expect(BUILDINGS[ERAS[i - 1]!.hall].upgradeTo).toBe(hall);
    }
    expect(BUILDINGS[ERAS[ERAS.length - 1]!.hall].upgradeTo).toBeUndefined();
  });

  it('each house more villagers, store more, ask for more, and open something new', () => {
    for (let i = 1; i < ERAS.length; i++) {
      const [was, now] = [ERAS[i - 1]!, ERAS[i]!];
      expect(now.population, now.name).toBeGreaterThan(was.population);
      expect(now.needs.population, now.name).toBeGreaterThan(was.needs.population);
      expect(now.needs.happiness, now.name).toBeGreaterThan(was.needs.happiness);
      // A village can reach what the next era asks for before its limit stops it.
      expect(now.needs.population, now.name).toBeLessThanOrEqual(was.population);
      expect(BUILDINGS[now.hall].storage ?? 0, now.name).toBeGreaterThan(BUILDINGS[was.hall].storage ?? 0);
      expect(BUILDINGS[now.hall].goodsStorage ?? 0, now.name).toBeGreaterThan(BUILDINGS[was.hall].goodsStorage ?? 0);
      const opens = Object.values(BUILDINGS).filter((d) => d.era === i).length + now.regions.length;
      expect(opens, now.name).toBeGreaterThan(0);
    }
    expect(populationCap(ERAS.length - 1)).toBe(200);
    // Every region opens in some era, and what an era asks for is open by then.
    for (const region of ['hills', 'river', 'forest', 'road'] as const) expect(REGION_ERA[region]).toBeGreaterThan(0);
    ERAS.forEach((era, i) => {
      for (const need of era.needs.buildings) {
        expect(BUILDINGS[need].era ?? 0, `${era.name} needs ${need}`).toBeLessThan(i);
        const region = BUILDINGS[need].region;
        if (region) expect(REGION_ERA[region], `${era.name} needs ${need}`).toBeLessThan(i);
      }
      // Stone comes from the hills: no hall needs it before the hills are open.
      if (BUILDINGS[era.hall].stone) expect(REGION_ERA.hills).toBeLessThan(i);
    });
  });

  it('stop villagers moving in past the era\'s limit, until the hall is raised', () => {
    const state = emptyState(SEED);
    state.water.fill(0);
    insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);
    state.food = 100_000;
    state.storage = 100_000;
    const homes = [];
    for (let i = 0; i < 6; i++) homes.push(insertBuilding(state, 'cottage_3', 4 + i * 3, 30));
    for (let i = 0; i < 6; i++) insertBuilding(state, 'garden', 4 + i * 3, 33);
    insertBuilding(state, 'well_2', 10, 28);
    insertBuilding(state, 'market_2', 12, 26);
    for (let i = 0; i < 6; i++) insertBuilding(state, 'bakery_2', 4 + i * 3, 36);
    recompute(state);
    run(state, 600);
    expect(state.population).toBe(populationCap(0));
    expect(state.housing).toBeGreaterThan(populationCap(0));
    inEra(state, 1);
    run(state, 600);
    expect(state.population).toBe(Math.min(state.housing, populationCap(1)));
    expect(state.citizens).toHaveLength(state.population);
    let peak = 0;
    for (let i = 0; i < 300; i++) {
      step(state, TICK);
      for (const home of homes) {
        const out = state.citizens.filter(c => c.home === home.id && !c.hidden);
        peak = Math.max(peak, out.length);
      }
    }
    expect(peak).toBe(2);
  });

  it('are raised by improving the town hall once the village meets the needs, with a celebration to announce it', () => {
    const state = ready();
    const hall = townHall(state)!;
    state.population = 0;
    state.happiness = 100;
    expect(upgradeError(state, hall)).toBe('needs');
    expect(eraNeeds(state, 1).find((n) => n.kind === 'population')).toMatchObject({ have: 0, need: ERAS[1]!.needs.population, met: false });
    state.population = ERAS[1]!.needs.population;
    expect(eraNeedsMet(state, 1)).toBe(true);
    expect(upgradeError(state, hall)).toBeNull();
    state.events.length = 0;
    expect(upgradeBuilding(state, hall.id)).not.toBeNull();
    expect(state.era).toBe(1);
    expect(state.events).toContainEqual({ type: 'era', era: 1 });
    expect(state.storage).toBe(BASE_STORAGE + BUILDINGS.townhall_2.storage! + (BUILDINGS.market_2.storage ?? 0));
    // Unhappy, the next era waits.
    state.population = 1000;
    state.happiness = ERAS[2]!.needs.happiness - 1;
    expect(upgradeError(state, hall)).toBe('needs');
    state.happiness = 100;
    for (let era = 2; era < ERAS.length; era++) {
      expect(upgradeBuilding(state, hall.id), ERAS[era]!.name).not.toBeNull();
      expect(state.era).toBe(era);
    }
    expect(upgradeError(state, hall)).toBe('top');
  });

  it('ask for buildings by kind, counting what something improves into but not the other way round', () => {
    expect(atLeast('market_2', 'market')).toBe(true);
    expect(atLeast('market', 'market_2')).toBe(false);
    expect(atLeast('tavern_2', 'market')).toBe(false);
    const state = emptyState(SEED);
    insertBuilding(state, 'market', 10, 10);
    expect(hasAtLeast(state, 'market')).toBe(true);
    expect(hasAtLeast(state, 'market_2')).toBe(false);
    const needs = eraNeeds(state, 3);
    expect(needs.find((n) => n.building === 'market_2')?.met).toBe(false);
    expect(needs.map((n) => n.kind)).toEqual(['population', 'happiness', 'building', 'building', 'level', 'stone', 'coins']);
  });

  it('open buildings and improvements only in their era', () => {
    const state = ready();
    removeBuilding(state, state.buildings.find(b => b.kind === 'school')!.id);
    const school = BUILDINGS.school;
    expect(placementError(state, 'school', 40, 40)).toBe('era');
    inEra(state, school.era!);
    expect(placementError(state, 'school', 40, 40)).toBeNull();
    placeBuilding(state, 'school', 40, 40);
    expect(placementError(state, 'school', 45, 40)).toBe('limit');
    const cottage = placeBuilding(state, 'cottage', 50, 40)!;
    inEra(state, 0);
    expect(upgradeBuilding(state, cottage.id)).not.toBeNull();
    expect(upgradeError(state, cottage)).toBe('era');
    inEra(state, BUILDINGS.cottage_3.era!);
    expect(upgradeBuilding(state, cottage.id)).not.toBeNull();
    expect(cottage.kind).toBe('cottage_3');
    expect(placementError(state, 'statue', 40, 50)).toBe('era');
    inEra(state, ERAS.length - 1);
    expect(placementError(state, 'statue', 40, 50)).toBeNull();
  });

  it('open the water buildings with the village (the ponds\' trades) and the town (the boathouse and the water mill)', () => {
    const opens: [BuildingKind, number][] = [
      ['fish_pond', 1], ['duck_house', 1], ['basket_weaver', 1], ['boathouse', 2], ['water_mill', 2],
    ];
    const state = ready();
    // Streams every eighth column, so there is a bank in every region.
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x += 8) state.water[y * MAP_W + x] = 1;
    state.owned.fill(1);
    for (const [kind, era] of opens) {
      const def = BUILDINGS[kind];
      expect(def.era, kind).toBe(era);
      // Never before its region opens.
      if (def.region) expect(def.era, kind).toBeGreaterThanOrEqual(REGION_ERA[def.region]);
      inEra(state, ERAS.length - 1);
      let spot: { x: number; y: number } | null = null;
      for (let y = 0; y < MAP_H && !spot; y++) {
        for (let x = 0; x < MAP_W && !spot; x++) if (placementError(state, kind, x, y) === null) spot = { x, y };
      }
      expect(spot, kind).not.toBeNull();
      for (let e = 0; e < ERAS.length; e++) {
        inEra(state, e);
        expect(placementError(state, kind, spot!.x, spot!.y), `${kind} in era ${e}`).toBe(e >= era ? null : 'era');
      }
    }
  });

  it('never set a goal for a building the village cannot build yet in the era it reaches that goal in', () => {
    let era = 0;
    for (const quest of QUESTS) {
      // An era goal is done once the hall is raised: what comes after it is in that era.
      if (quest.era !== undefined) {
        expect(quest.era, quest.id).toBe(era + 1);
        era = quest.era;
        continue;
      }
      const kind = quest.building;
      if (!kind) continue;
      const def = BUILDINGS[kind];
      expect(def.era ?? 0, `${quest.id} (${kind}) needs ${ERAS[def.era ?? 0]!.name}, reached ${ERAS[era]!.name}`).toBeLessThanOrEqual(era);
      if (def.region) expect(regionEra(def.region), `${quest.id} is in the ${def.region}`).toBeLessThanOrEqual(era);
    }
    // The goals that ask for a building say which.
    const ids = (kinds: string[]): string[] => QUESTS.filter((q) => q.building && kinds.includes(q.building)).map((q) => q.id);
    expect(ids(['duck_house', 'boathouse', 'water_mill'])).toEqual(['duckhouse', 'boathouse', 'watermill']);
    // The boathouse and the water mill, which open with the town, come right after the Town goal.
    const order = QUESTS.map((q) => q.id);
    expect(order.slice(order.indexOf('town'), order.indexOf('town') + 3)).toEqual(['town', 'boathouse', 'watermill']);
  });

  it('get every building goal done by building its building', () => {
    for (const quest of QUESTS) {
      if (!quest.building) continue;
      const state = emptyState(SEED);
      state.owned.fill(1);
      insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);
      recompute(state);
      expect(quest.progress(state)[0], quest.id).toBe(0);
      if (quest.building === 'canal') {
        const tx = TOWNHALL_X + 3;
        const ty = TOWNHALL_Y;
        state.water[tileIndex(tx - 1, ty)] = 1;
        state.canals.set(tileIndex(tx, ty), { phase: 'filled', progress: 8, worker: 0 });
        state.water[tileIndex(tx, ty)] = 1;
        state.waterRev++;
      } else {
        insertBuilding(state, quest.building, 60, 60);
      }
      recompute(state);
      const [after, target] = quest.progress(state);
      expect(after, quest.id).toBe(target);
    }
  });

  it('open the outer regions one era at a time', () => {
    const state = newGame(SEED);
    state.level = MAX_LEVEL;
    state.coins = 1e7;
    // Own the whole valley, so every ring plot borders owned land.
    for (let plot = 0; plot < PLOT_COUNT; plot++) if (plotRegion(plot) === 'valley') state.owned[plot] = 1;
    const ringPlot = (region: Region): number => {
      for (let plot = 0; plot < PLOT_COUNT; plot++) if (plotRegion(plot) === region && plotBordersOwned(state, plot)) return plot;
      throw new Error(region);
    };
    for (let era = 0; era < ERAS.length; era++) {
      inEra(state, era);
      for (const region of ['hills', 'river', 'forest', 'road'] as const) {
        expect(landError(state, ringPlot(region)), `${region} in era ${era}`).toBe(era >= regionEra(region) ? null : 'era');
      }
    }
  });

  it('come with goals of their own, each done when the hall is raised', () => {
    const ids = QUESTS.map((q) => q.id);
    for (const id of ['village', 'town', 'market_town', 'city']) expect(ids).toContain(id);
    expect(ids.indexOf('village')).toBeLessThan(ids.indexOf('happy90'));
    expect(ids.indexOf('town')).toBeLessThan(ids.indexOf('quarry'));
    expect(ids.indexOf('market_town')).toBeLessThan(ids.indexOf('caravan'));
    expect(ids.indexOf('market_town')).toBeLessThan(ids.indexOf('mine'));
    const state = ready();
    state.quest = ids.indexOf('village');
    expect(currentQuest(state)).toMatchObject({ current: 0, target: 1 });
    state.population = 100;
    state.happiness = 100;
    upgradeBuilding(state, townHall(state)!.id);
    checkQuests(state);
    expect(ids[state.quest]).not.toBe('village');
  });

  it('draw each kind in its era\'s style when the art has it, else the last earlier style, else as today', () => {
    const has = (names: string[]) => (name: string): boolean => names.includes(name);
    expect(modelsFor('cottage', 0)).toEqual(['cottage']);
    expect(modelsFor('cottage', 1)).toEqual(['cottage_timber', 'cottage']);
    expect(modelsFor('cottage', 3)).toEqual(['cottage_brick', 'cottage_stone', 'cottage_timber', 'cottage']);
    // A kind with no era looks is always itself.
    expect(modelsFor('field', 4)).toEqual(['field']);
    // Only styles listed for the kind are named: the Inn has no timber look.
    expect(modelsFor('tavern_2', 2)).toEqual(['tavern_2_stone', 'tavern_2']);
    expect(modelsFor('tavern_2', 1)).toEqual(['tavern_2']);
    // The renderer draws the first the model library has.
    const first = (kind: BuildingKind, era: number, library: (n: string) => boolean): string =>
      modelsFor(kind, era).find(library) ?? kind;
    expect(first('cottage', 4, has(['cottage', 'cottage_stone']))).toBe('cottage_stone');
    expect(first('cottage', 4, has(['cottage']))).toBe('cottage');
    for (const [kind, styles] of Object.entries(ERA_LOOKS)) {
      expect(styles!.length, kind).toBeGreaterThan(0);
      expect(new Set(styles).size, kind).toBe(styles!.length);
    }
  });
});

describe('a village saved before eras', () => {
  /** A save as the game wrote it before eras: a hall of some tier and homes full of villagers. */
  function oldSave(hall: BuildingKind, residents: number, q = 'pop24'): unknown {
    const b: unknown[] = [[1, hall, TOWNHALL_X, TOWNHALL_Y, 0, 50, 0, 0]];
    let id = 2;
    for (let left = residents, i = 0; left > 0; i++) {
      const n = Math.min(9, left);
      b.push([id++, 'cottage_3', 2 + (i % 20) * 3, 2 + Math.floor(i / 20) * 3, n, 80, 0, 0]);
      left -= n;
    }
    // Made since trading and the regions came: the stats say so.
    const stats = { planted: 1, harvested: 1, built: 1, upgraded: 1, collected: 1, filled: 1, traded: 1, caravans: 0 };
    return { v: 1, seed: SEED, rng: 1, time: 5000, coins: 100, food: 100, xp: 0, level: 6, nextId: 100, quest: 0, q, stats, savedAt: 1, b };
  }

  it('admits the 200th City resident and leaves the remaining beds vacant', () => {
    const state = deserialize(oldSave('townhall_5', 199))!;
    expect(state.housing).toBeGreaterThan(200);
    const home = state.buildings.find(b => b.kind === 'cottage_3' && b.residents < 9)!;
    home.moveTimer = 14;
    run(state, 2);
    expect(state.population).toBe(200);
    home.moveTimer = 14;
    run(state, 2);
    expect(state.population).toBe(200);
    expect(state.citizens).toHaveLength(200);
  });

  it('restores the hall using the original population thresholds', () => {
    const cases: [BuildingKind, number, number][] = [
      ['townhall', 10, 0], ['townhall', 32, 0], ['townhall', 33, 1], ['townhall', 100, 2],
      ['townhall_2', 10, 1], ['townhall_2', 200, 3], ['townhall_4', 211, 3], ['townhall_3', 5, 2], ['townhall', 300, 4],
    ];
    for (const [hall, residents, era] of cases) {
      for (const strict of [false, true]) {
        const state = deserialize(oldSave(hall, residents), strict)!;
        expect(state, `${hall} ${residents}`).not.toBeNull();
        expect(state.population).toBe(residents);
        expect(state.era, `${hall} with ${residents}`).toBe(era);
        expect(townHall(state)!.kind).toBe(ERAS[era]!.hall);
        expect(eraForPopulation(residents)).toBeLessThanOrEqual(era);
      }
    }
  });

  it('keeps every resident across saves, even above the new limits', () => {
    for (const residents of [1, 33, 81, 151, 211, 241, 500]) {
      const state = deserialize(oldSave('townhall', residents))!;
      expect(state.population).toBe(residents);
      expect(deserialize(serialize(state, 1))!.population).toBe(residents);
    }
  });

  it('keeps its era through a save and a load', () => {
    const state = deserialize(oldSave('townhall', 100))!;
    const again = deserialize(JSON.parse(JSON.stringify(serialize(state, 1))))!;
    expect(again.era).toBe(state.era);
    expect(townHall(again)!.kind).toBe(townHall(state)!.kind);
  });

  it('goes on from the goal after the last it finished when saved on a water goal that now comes after the Town goal', () => {
    for (const strict of [false, true]) {
      // Saved on the boathouse goal, which came after the fish book: the lantern goal is next.
      expect(QUESTS[deserialize(oldSave('townhall_2', 30, 'boathouse'), strict)!.quest]!.id).toBe('lanterns');
      // Saved on the water mill goal, which came after the fishing dock: the Town goal is next.
      expect(QUESTS[deserialize(oldSave('townhall_2', 30, 'watermill'), strict)!.quest]!.id).toBe('town');
      // A town reached them in today's order, and stays on them.
      expect(QUESTS[deserialize(oldSave('townhall_3', 60, 'boathouse'), strict)!.quest]!.id).toBe('boathouse');
      expect(QUESTS[deserialize(oldSave('townhall_3', 60, 'watermill'), strict)!.quest]!.id).toBe('watermill');
    }
  });

  it('is paid for the boathouse goal once, saved on either side of where that goal used to come', () => {
    const boathouse = QUESTS.findIndex((q) => q.id === 'boathouse');
    const withBoathouse = (q: string): GameState => {
      const save = oldSave('townhall_2', 30, q) as { b: unknown[] };
      save.b.push([99, 'boathouse', 70, 70, 0, 50, 0, 0]);
      return deserialize(save)!;
    };
    // Saved after it in the old list (lanterns, the water mill goal): it was paid, and is not paid again.
    for (const q of ['lanterns', 'fishing', 'watermill']) {
      const state = withBoathouse(q);
      expect(state.goalsPaid, q).toContain('boathouse');
      state.quest = boathouse;
      const coins = state.coins;
      const xp = state.xp;
      state.events.length = 0;
      checkQuests(state);
      expect(QUESTS[state.quest]!.id, q).toBe('watermill');
      expect(state.coins, q).toBe(coins);
      expect(state.xp, q).toBe(xp);
      expect(state.events).toContainEqual({ type: 'quest', text: QUESTS[boathouse]!.text, reward: 0 });
    }
    // Saved on it, or before it: not paid yet, so paid when it comes.
    for (const q of ['boathouse', 'fishbook4']) {
      const state = withBoathouse(q);
      expect(state.goalsPaid, q).not.toContain('boathouse');
      state.quest = boathouse;
      const coins = state.coins;
      checkQuests(state);
      expect(state.coins, q).toBe(coins + QUESTS[boathouse]!.reward);
    }
  });

  it('goes on to the city goal if it had finished every goal', () => {
    const state = deserialize(oldSave('townhall_3', 40, 'done'))!;
    expect(QUESTS[state.quest]!.id).toBe('city');
    const city = deserialize(oldSave('townhall', 400, 'done'))!;
    expect(city.era).toBe(ERAS.length - 1);
    expect(city.quest).toBe(QUESTS.length);
  });
});

describe('goal rewards', () => {
  /** A hamlet on the barn goal, which it has just built. */
  function onBarn(): GameState {
    const state = ready();
    state.owned.fill(1);
    insertBuilding(state, 'barn', 60, 60);
    recompute(state);
    state.quest = QUESTS.findIndex((q) => q.id === 'barn');
    return state;
  }

  it('are paid once: a goal that comes round again is passed over without paying', () => {
    const state = onBarn();
    const coins = state.coins;
    checkQuests(state);
    const reward = QUESTS.find((q) => q.id === 'barn')!.reward;
    expect(state.coins).toBe(coins + reward);
    expect(state.goalsPaid).toEqual(['barn']);
    // The goal comes round again (as when the list is reordered under a saved village).
    state.quest = QUESTS.findIndex((q) => q.id === 'barn');
    const xp = state.xp;
    checkQuests(state);
    expect(state.coins).toBe(coins + reward);
    expect(state.xp).toBe(xp);
    expect(state.goalsPaid).toEqual(['barn']);
    expect(QUESTS[state.quest]!.id).not.toBe('barn');
  });

  it('are remembered through a save and a load: those paid ahead of the current goal are saved by id', () => {
    const state = onBarn();
    checkQuests(state);
    const now = state.quest;
    // Back before the barn goal, as a reordered list could put it.
    state.quest = QUESTS.findIndex((q) => q.id === 'collect5');
    const save = JSON.parse(JSON.stringify(serialize(state, 1)));
    expect(save.gp).toEqual(['barn']);
    for (const strict of [false, true]) {
      const again = deserialize(save, strict)!;
      expect(again.goalsPaid).toContain('barn');
      expect(again.goalsPaid).toContain('cottage');
      expect(again.goalsPaid).not.toContain('collect5');
      again.quest = QUESTS.findIndex((q) => q.id === 'barn');
      const coins = again.coins;
      checkQuests(again);
      expect(again.coins).toBe(coins);
    }
    // Every goal before the current one counts as paid, so nothing more is saved.
    state.quest = now;
    expect(serialize(state, 1).gp).toEqual([]);
  });

  it('are read from a save only as ids of goals: a strict load refuses anything else', () => {
    const save = JSON.parse(JSON.stringify(serialize(onBarn(), 1)));
    for (const gp of [['nonsense'], [3], 'barn', ['barn', 'barn']]) {
      expect(deserialize({ ...save, gp }, true), JSON.stringify(gp)).toBeNull();
      const loose = deserialize({ ...save, gp });
      if (Array.isArray(gp)) expect(loose!.goalsPaid.filter((id) => id === 'barn').length).toBeLessThanOrEqual(1);
      else expect(loose).toBeNull();
    }
  });
});
