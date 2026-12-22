import { describe, expect, it } from 'vitest';
import { BASE_STORAGE, BUILDINGS, LEVEL_OF, MATERIALS, ROCK_STONE, TREE_REGROW_SECONDS, TREE_WOOD, builtAs, isKind } from '../src/sim/defs';
import { deserialize, serialize } from '../src/sim/save';
import { stepEconomy } from '../src/sim/sim';
import {
  buildingAt, collectProduce, emptyState, insertBuilding, markCanal, newGame, onWildLand, placeBuilding, placementError,
  refreshBonuses, removeBuilding, roomFor, tileIndex, TOWNHALL_X, TOWNHALL_Y,
} from '../src/sim/state';
import { improve, pass } from './helpers';

describe('construction supplies', () => {
  it('fills wood and stone apart, up to one limit, from a single set of producers that grow', () => {
    const state = emptyState(1);
    state.water.fill(0);
    state.level = 10;
    state.coins = 100_000;
    const lodge = insertBuilding(state, 'woodcutter_lodge', 2, 2);
    const yard = insertBuilding(state, 'stonecutter_yard', 4, 2);
    state.producers = [lodge, yard];
    state.food = state.wood = BASE_STORAGE;
    expect([roomFor(state, 'wood'), roomFor(state, 'stone')]).toEqual([0, BASE_STORAGE]);

    for (const era of [0, 1, 2, 3]) {
      if (era) {
        for (const b of [lodge, yard]) expect(improve(state, b.id)).toBeNull();
        state.era = era;
        state.wood = state.stone = 300;
        // The yard is of the second age from the start.
        for (const b of era > 1 ? [lodge, yard] : [lodge]) expect(improve(state, b.id), `${b.kind} in era ${era}`).not.toBeNull();
      }
      state.wood = state.stone = 0;
      state.time += 200;
      const [logs, stone] = [BUILDINGS[lodge.kind].produce!.amount, BUILDINGS[yard.kind].produce!.amount];
      expect(collectProduce(state, lodge.id)).toMatchObject({ gives: 'wood', amount: logs });
      expect(collectProduce(state, yard.id)).toMatchObject({ gives: 'stone', amount: stone });
      expect([state.wood, state.stone, state.food]).toEqual([logs, stone, BASE_STORAGE]);
    }
  });

  it('makes nothing from wood at a sawmill: it helps every woodcutter instead', () => {
    const state = emptyState(1);
    const lodge = insertBuilding(state, 'woodcutter_lodge', 2, 2);
    const mill = insertBuilding(state, 'sawmill', 40, 40);
    state.producers = [lodge];
    refreshBonuses(state);
    state.time += 1000;
    expect(collectProduce(state, mill.id)).toBeNull();
    const logs = BUILDINGS.woodcutter_lodge.produce!.amount * (1 + BUILDINGS.sawmill.helps!.bonus);
    expect(collectProduce(state, lodge.id)!.amount).toBe(logs);
    expect(state.wood).toBe(logs);
  });

  it('returns the same wild tree after a while, saved or not, unless its ground was built on', () => {
    const state = newGame(1234);
    const [first, second] = state.buildings.filter(b => b.kind.startsWith('tree_') && !onWildLand(state, b));
    for (const tree of [first!, second!]) expect(removeBuilding(state, tree.id)!.coins).toBe(0);
    expect(state.wood).toBe(TREE_WOOD * 2);
    const road = placeBuilding(state, 'road', second!.x, second!.y)!;
    removeBuilding(state, road.id);
    pass(state, TREE_REGROW_SECONDS / 2);
    const loaded = deserialize(serialize(state, 1), true)!;
    expect(loaded.regrowth).toHaveLength(1);
    expect(buildingAt(loaded, first!.x, first!.y)).toBeNull();
    pass(loaded, TREE_REGROW_SECONDS / 2);
    expect(buildingAt(loaded, first!.x, first!.y)).toMatchObject({ id: first!.id, kind: first!.kind });
    expect(buildingAt(loaded, second!.x, second!.y)).toBeNull();
    removeBuilding(loaded, first!.id);
    expect(loaded.wood).toBe(TREE_WOOD * 3);
  });

  it('keeps regrowth out of planned canals', () => {
    const s = emptyState(1);
    s.level = 5;
    s.era = 1;
    s.water[tileIndex(4, 5)] = 1;
    const tree = insertBuilding(s, 'tree_pine', 4, 4);
    s.wildBelow = s.nextId;
    removeBuilding(s, tree.id);
    expect(markCanal(s, 4, 4)).toBe(true);
    expect(s.regrowth).toHaveLength(0);
  });

  it('only yields materials for owned, naturally occurring trees and rocks', () => {
    const s = emptyState(1);
    const rock = insertBuilding(s, 'rock', 2, 2);
    s.wildBelow = s.nextId;
    removeBuilding(s, rock.id);
    expect(s.stone).toBe(ROCK_STONE);
    removeBuilding(s, insertBuilding(s, 'tree_oak', 4, 4).id);
    removeBuilding(s, insertBuilding(s, 'rock', 5, 4).id);
    expect(s.wood).toBe(0);
    expect(s.stone).toBe(ROCK_STONE);
    expect(s.regrowth).toHaveLength(0);
    const actual = newGame(1234);
    const wild = actual.buildings.find(b => b.kind.startsWith('tree_') && onWildLand(actual, b))!;
    expect(removeBuilding(actual, wild.id)).toBeNull();
    expect(actual.wood).toBe(0);
  });

  it('builds a lodge, a sawmill, a barn and its improvement from scratch, without a single wild tree', () => {
    const s = emptyState(1);
    s.coins = 5000;
    s.level = 5;
    const lodge = placeBuilding(s, 'woodcutter_lodge', 2, 2)!;
    const cut = (wood: number): void => {
      for (let i = 0; i < 100 && s.wood < wood; i++) {
        pass(s, BUILDINGS.woodcutter_lodge.produce!.seconds);
        collectProduce(s, lodge.id);
      }
      expect(s.wood).toBeGreaterThanOrEqual(wood);
    };
    cut(BUILDINGS.sawmill.wood!);
    const mill = placeBuilding(s, 'sawmill', 6, 2)!;
    pass(s, BUILDINGS.sawmill.buildSeconds!);
    expect(mill.kind).toBe('sawmill');
    cut(BUILDINGS.barn.wood!);
    const barn = placeBuilding(s, 'barn', 8, 2)!;
    s.era = 1;
    cut(BUILDINGS.barn_2.wood!);
    expect(improve(s, barn.id)).not.toBeNull();
  });

  it('charges once, reserves the footprint and unlocks jobs and XP only on completion', () => {
    const s = newGame(1234);
    s.level = 4;
    const x = TOWNHALL_X + 5, y = TOWNHALL_Y;
    const def = BUILDINGS.workshop;
    expect(placementError(s, 'workshop', x, y)).toBe('wood');
    s.wood = def.wood! - 1;
    expect(placeBuilding(s, 'workshop', x, y)).toBeNull();
    expect(s.wood).toBe(def.wood! - 1);
    s.wood = def.wood!;
    const before = s.coins;
    const site = placeBuilding(s, 'workshop', x, y)!;
    expect(s.coins).toBe(before - def.cost);
    expect(s.wood).toBe(0);
    expect(placementError(s, 'road', x + 1, y + 1)).toBe('occupied');
    stepEconomy(s, 30);
    const saved = serialize(s, 1);
    const loaded = deserialize(saved, true)!;
    const jobs = loaded.jobs;
    const xp = loaded.xp;
    expect(loaded.byId.get(site.id)?.construction?.kind).toBe('workshop');
    pass(loaded, 30);
    expect(loaded.byId.get(site.id)?.kind).toBe('workshop');
    expect(loaded.sites).toHaveLength(0);
    expect(loaded.jobs).toBe(jobs + def.jobs!);
    expect(loaded.xp).toBe(xp + def.xp);
    expect(loaded.stats.built).toBe(1);
    saved.b.find(b => b[0] === site.id)![9] = 'townhall';
    expect(deserialize(saved, true)).toBeNull();
  });

  it('cancels a project without resurrecting it when its timer expires', () => {
    const s = emptyState(1234);
    s.level = 4;
    s.wood = BUILDINGS.workshop.wood!;
    const before = { coins: s.coins, wood: s.wood };
    const site = placeBuilding(s, 'workshop', 4, 4)!;
    // Everything back: nothing has been built yet.
    expect(removeBuilding(s, site.id)).toEqual({ coins: BUILDINGS.workshop.cost, wood: before.wood, stone: 0 });
    expect({ coins: s.coins, wood: s.wood }).toEqual(before);
    pass(s, 120);
    expect(buildingAt(s, 4, 4)).toBeNull();
    expect(s.sites).toHaveLength(0);
    expect(s.stats.built).toBe(0);
  });

  it('keeps timed sites the right size, and never asks for more material than one maker of each sort soon brings in', () => {
    for (const def of Object.values(BUILDINGS)) {
      if (def.buildSeconds) {
        expect([def.w, def.h]).toEqual([BUILDINGS.construction_site.w, BUILDINGS.construction_site.h]);
        expect(def.buildSeconds).toBeLessThanOrEqual(1800);
      }
      if (!def.improve) continue;
      // Minutes a woodcutter, or a stone yard with a quarry, needs for it in the age before: not two hours for a hall, which is saved for all through its age.
      const era = LEVEL_OF[def.kind] - 2;
      const makers = { wood: ['woodcutter_lodge'], stone: ['stonecutter_yard', 'quarry'] } as const;
      for (const m of MATERIALS) {
        const made = makers[m].map((kind) => BUILDINGS[builtAs(kind, era)]).filter((d) => LEVEL_OF[d.kind] <= era + 1)
          .reduce((sum, d) => sum + (60 / d.produce!.seconds) * d.produce!.amount, 0);
        if (def.improve[m]) expect(def.improve[m] / made, def.kind).toBeLessThanOrEqual(isKind(def.kind, 'townhall') ? 110 : 40);
      }
    }
  });
});
