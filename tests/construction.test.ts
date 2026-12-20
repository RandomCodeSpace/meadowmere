import { describe, expect, it } from 'vitest';
import { BUILDINGS, MATERIALS, ROCK_STONE, TREE_REGROW_SECONDS, TREE_WOOD } from '../src/sim/defs';
import { deserialize, serialize } from '../src/sim/save';
import { fastForward, stepEconomy } from '../src/sim/sim';
import {
  buildingAt, collectProduce, emptyState, goodsRoom, insertBuilding, markCanal, newGame, onWildLand, placeBuilding, placementError,
  produceReady, produceWaiting, removeBuilding, tileIndex, TOWNHALL_X, TOWNHALL_Y, upgradeBuilding,
} from '../src/sim/state';

describe('construction supplies', () => {
  it('keeps wood, stone and planks independent while growing a single set of producers', () => {
    const state = emptyState(1);
    state.water.fill(0);
    state.level = 10;
    state.coins = 10000;
    const lodge = insertBuilding(state, 'woodcutter_lodge', 2, 2);
    const yard = insertBuilding(state, 'stonecutter_yard', 4, 2);
    const mill = insertBuilding(state, 'sawmill', 6, 2);
    state.goods.wheat = state.goodsCapacity;
    state.goods.wood = state.goodsCapacity;
    expect(goodsRoom(state, 'wood')).toBe(0);
    expect(goodsRoom(state, 'stone')).toBe(state.goodsCapacity);
    expect(goodsRoom(state, 'planks')).toBe(state.goodsCapacity);

    for (const [era, logs, stone, planks] of [[1, 8, 6, 3], [3, 16, 12, 4]] as const) {
      state.goods.wood = state.goods.stone = state.goods.planks = 40;
      for (const b of [lodge, yard, mill]) expect(upgradeBuilding(state, b.id)).toBeNull();
      state.era = era;
      for (const b of [lodge, yard, mill]) expect(upgradeBuilding(state, b.id)).not.toBeNull();
      state.time += 90;
      expect(collectProduce(state, lodge.id)?.goods).toBe(logs);
      expect(collectProduce(state, yard.id)?.goods).toBe(stone);
      const before = state.goods.wood;
      expect(collectProduce(state, mill.id)?.goods).toBe(planks);
      expect(state.goods.wood).toBe(before - 4);
      expect(placementError(state, 'sawmill', 10, 2)).toBe('limit');
      expect(state.goods.wheat).toBe(state.goodsCapacity);
    }
  });

  it('returns the same wild tree after a save and time away, unless its ground was built on', () => {
    const state = newGame(1234);
    const [first, second] = state.buildings.filter(b => b.kind.startsWith('tree_') && !onWildLand(state, b));
    for (const tree of [first!, second!]) expect(removeBuilding(state, tree.id)).toBe(0);
    expect(state.goods.wood).toBe(TREE_WOOD * 2);
    const road = placeBuilding(state, 'road', second!.x, second!.y)!;
    removeBuilding(state, road.id);
    fastForward(state, TREE_REGROW_SECONDS / 2);
    const loaded = deserialize(serialize(state, 1), true)!;
    expect(loaded.regrowth).toHaveLength(1);
    expect(buildingAt(loaded, first!.x, first!.y)).toBeNull();
    fastForward(loaded, TREE_REGROW_SECONDS / 2);
    expect(buildingAt(loaded, first!.x, first!.y)).toMatchObject({ id: first!.id, kind: first!.kind });
    expect(buildingAt(loaded, second!.x, second!.y)).toBeNull();
    removeBuilding(loaded, first!.id);
    expect(loaded.goods.wood).toBe(TREE_WOOD * 3);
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
    expect(s.goods.stone).toBe(ROCK_STONE);
    removeBuilding(s, insertBuilding(s, 'tree_oak', 4, 4).id);
    removeBuilding(s, insertBuilding(s, 'rock', 5, 4).id);
    expect(s.goods.wood).toBe(0);
    expect(s.goods.stone).toBe(ROCK_STONE);
    expect(s.regrowth).toHaveLength(0);
    const actual = newGame(1234);
    const wild = actual.buildings.find(b => b.kind.startsWith('tree_') && onWildLand(actual, b))!;
    expect(removeBuilding(actual, wild.id)).toBeNull();
    expect(actual.goods.wood).toBe(0);
  });

  it('supplies a sawmill and an upgrade from scratch without trees or access to the hills', () => {
    const s = emptyState(1);
    s.coins = 2000;
    s.level = 3;
    const lodge = placeBuilding(s, 'woodcutter_lodge', 2, 2)!;
    const yard = placeBuilding(s, 'stonecutter_yard', 4, 2)!;
    s.level = 5;
    fastForward(s, 90);
    collectProduce(s, lodge.id);
    collectProduce(s, yard.id);
    const mill = placeBuilding(s, 'sawmill', 6, 2)!;
    expect(s.goods.wood).toBe(0);
    expect(s.goods.stone).toBe(1);
    fastForward(s, BUILDINGS.sawmill.buildSeconds!);
    expect(mill.kind).toBe('sawmill');
    expect(produceReady(s, mill)).toBe(false);
    for (let batch = 0; batch < 2; batch++) {
      fastForward(s, BUILDINGS.sawmill.produce!.seconds);
      expect(produceWaiting(s, mill)).toBe(true);
      collectProduce(s, lodge.id);
      expect(collectProduce(s, mill.id)?.goods).toBe(2);
      expect(s.goods.wood).toBe(0);
    }
    const barn = placeBuilding(s, 'barn', 8, 2)!;
    s.era = 1;
    expect(upgradeBuilding(s, barn.id)).not.toBeNull();
    expect(s.goods.planks).toBe(0);
  });

  it('charges once, reserves the footprint and unlocks jobs and XP only on completion', () => {
    const s = newGame(1234);
    s.level = 4;
    const x = TOWNHALL_X + 5, y = TOWNHALL_Y;
    const def = BUILDINGS.workshop;
    expect(placementError(s, 'workshop', x, y)).toBe('wood');
    s.goods.wood = def.wood!;
    expect(placeBuilding(s, 'workshop', x, y)).toBeNull();
    expect(s.goods.wood).toBe(def.wood);
    s.goods.stone = def.stone!;
    const before = s.coins;
    const site = placeBuilding(s, 'workshop', x, y)!;
    expect(s.coins).toBe(before - def.cost);
    expect(s.goods.wood + s.goods.stone).toBe(0);
    expect(placementError(s, 'road', x + 1, y + 1)).toBe('occupied');
    stepEconomy(s, 30);
    const saved = serialize(s, 1);
    const loaded = deserialize(saved, true)!;
    const jobs = loaded.jobs;
    const xp = loaded.xp;
    expect(loaded.byId.get(site.id)?.construction?.kind).toBe('workshop');
    fastForward(loaded, 30);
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
    s.goods.wood = 4;
    s.goods.stone = 2;
    const site = placeBuilding(s, 'workshop', 4, 4)!;
    expect(removeBuilding(s, site.id)).toBe(180);
    fastForward(s, 120);
    expect(buildingAt(s, 4, 4)).toBeNull();
    expect(s.sites).toHaveLength(0);
    expect(s.stats.built).toBe(0);
  });

  it('keeps timed sites the right size and every material within 30 minutes of production', () => {
    for (const def of Object.values(BUILDINGS)) {
      if (def.buildSeconds) {
        expect([def.w, def.h]).toEqual([BUILDINGS.construction_site.w, BUILDINGS.construction_site.h]);
        expect(def.buildSeconds).toBeLessThanOrEqual(1800);
      }
      for (const good of MATERIALS) {
        const producer = BUILDINGS[good === 'stone' ? 'quarry' : good === 'wood' ? 'woodcutter_lodge' : 'sawmill'].produce!;
        expect(Math.ceil((def[good] ?? 0) / producer.goods) * producer.seconds).toBeLessThanOrEqual(1800);
      }
    }
  });
});
