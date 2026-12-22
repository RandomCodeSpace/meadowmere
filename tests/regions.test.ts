// The outer ring: four regions bought plot by plot, their workplaces, stone,
// caravans and their goals, and saves made on the smaller maps.

import { lookModel } from '../src/sim/looks';
import { describe, expect, it } from 'vitest';
import {
  BUILDINGS, CARAVAN_FIRST, CARAVAN_MAX_GAP, ERAS, CARAVAN_MIN_GAP, CARAVAN_STAY, CARAVAN_VALUE, MAP_H, MAP_W, PLOT_COUNT, PLOT_SIZE,
  RING, TICK, VALLEY_MAP_SIZE, type BuildingKind, type Region,
} from '../src/sim/defs';
import { QUESTS, checkQuests, questFromSave, regionsOwned } from '../src/sim/quests';
import { deserialize, serialize } from '../src/sim/save';
import { fastForward, step } from '../src/sim/sim';
import {
  ROAD_Y, TOWNHALL_X, TOWNHALL_Y, buyPlot, collectProduce, inBounds, newGame, onWildLand, placeBuilding, placementError,
  emptyState, plotOfTile, plotRect, produceReady, refreshCapacity, refundOf, regionAt, removeBuilding, riverCentre, riverTile, tileIndex, townHall,
  townHallAt, upgradeBuilding,
  upgradeError, type GameState,
} from '../src/sim/state';
import { availableGoods, caravanHere, fillOrder, makes, orderValue, valueOf } from '../src/sim/trade';
import { allModelKeys, thumbnailKeys } from '../src/render/pack';
import { MOUNTAIN_VIEW, borderReach, fitView, groundReach, widestSpan } from '../src/render/view';

const SEED = 4321;

function run(state: GameState, seconds: number): void {
  const steps = Math.round(seconds / TICK);
  for (let i = 0; i < steps; i++) step(state, TICK);
}

/** Raises the village's town hall to `era`'s (see ERAS). */
function inEra(state: GameState, era: number): void {
  townHall(state)!.kind = ERAS[era]!.hall;
  state.rev++;
  refreshCapacity(state);
}

/** A village that owns the whole map, rich, at the top level and in the last era. */
function everywhere(seed = SEED): GameState {
  const state = newGame(seed);
  state.owned.fill(1);
  state.level = 10;
  state.coins = 1_000_000;
  inEra(state, ERAS.length - 1);
  return state;
}

/** Clears everything that grew wild on the tiles of a `w` × `h` block, so a test can build there. */
function clear(state: GameState, x: number, y: number, w: number, h: number): void {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const id = state.grid[tileIndex(x + dx, y + dy)];
      if (id && state.byId.get(id)!.kind !== 'road') removeBuilding(state, id);
    }
  }
}

describe('the map and its regions', () => {
  it('is 96 tiles a side, plots of 12, with one plot deep of regions around the valley', () => {
    expect([MAP_W, MAP_H, PLOT_SIZE, RING]).toEqual([96, 96, 12, 12]);
    expect(PLOT_COUNT).toBe(64);
    // The town hall stays in the middle of the map, 12 tiles further in than on the 72×72 map.
    expect(TOWNHALL_X).toBe(townHallAt(72) + 12);
    const counts: Record<Region, number> = { valley: 0, hills: 0, river: 0, forest: 0, road: 0 };
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) counts[regionAt(x, y)]++;
    expect(counts.valley).toBe(VALLEY_MAP_SIZE * VALLEY_MAP_SIZE);
    for (const r of ['hills', 'river', 'forest', 'road'] as const) expect(counts[r], r).toBeGreaterThan(900);
    expect(regionAt(MAP_W / 2, 0)).toBe('hills');
    expect(regionAt(MAP_W - 1, MAP_H / 2)).toBe('river');
    expect(regionAt(MAP_W / 2, MAP_H - 1)).toBe('forest');
    expect(regionAt(0, MAP_H / 2)).toBe('road');
    expect(regionAt(RING, RING)).toBe('valley');
  });

  it('ran a river from the top of the map to the bottom before the sea, only in the east, never near the valley', () => {
    for (const seed of [1, 2, 3, 77, 999]) {
      const state = emptyState(seed, 2);
      for (let y = 0; y < MAP_H; y++) {
        let wet = 0;
        for (let x = MAP_W - RING; x < MAP_W; x++) wet += state.water[tileIndex(x, y)]!;
        expect(wet, `seed ${seed} row ${y}`).toBeGreaterThanOrEqual(2);
        expect(Math.abs(riverCentre(y + 0.5, seed) - (MAP_W - RING + 6))).toBeLessThan(2.5);
      }
      for (let y = 0; y < MAP_H; y++) {
        for (let x = 0; x < MAP_W - RING + 2; x++) {
          if (regionAt(x, y) !== 'valley') expect(state.water[tileIndex(x, y)], `seed ${seed} (${x}, ${y})`).toBe(0);
        }
      }
    }
  });

  it('grows each region its own way, all of it wild and free to clear', () => {
    const state = newGame(SEED);
    const kinds = (region: Region): Map<string, number> => {
      const out = new Map<string, number>();
      for (const b of state.buildings) if (regionAt(b.x, b.y) === region) out.set(b.kind, (out.get(b.kind) ?? 0) + 1);
      return out;
    };
    const hills = kinds('hills');
    expect(hills.get('rock') ?? 0).toBeGreaterThan(60);
    expect(hills.get('outcrop') ?? 0).toBeGreaterThan(5);
    const forest = kinds('forest');
    const trees = (forest.get('tree_oak') ?? 0) + (forest.get('tree_pine') ?? 0) + (forest.get('tree_birch') ?? 0);
    expect(trees).toBeGreaterThan(250);
    expect(forest.get('berry_bush') ?? 0).toBeGreaterThan(10);
    // The western road is laid from the map's edge to the valley, along the town hall's middle row.
    expect(ROAD_Y).toBe(TOWNHALL_Y + 1);
    for (let x = 0; x < RING; x++) expect(state.byId.get(state.grid[tileIndex(x, ROAD_Y)]!)?.kind, `x ${x}`).toBe('road');
    // Everything outside the valley grew wild: clearing it pays nothing.
    for (const b of state.buildings) {
      if (regionAt(b.x, b.y) !== 'valley') {
        expect(b.id).toBeLessThan(state.wildBelow);
        expect(refundOf(state, b)).toBe(0);
      }
    }
    // A new village owns only the middle, as before.
    expect(regionsOwned(state).size).toBe(0);
  });

  it('keeps every wild thing of the ring off the water and inside the map', () => {
    const state = newGame(SEED);
    for (const b of state.buildings) {
      const def = BUILDINGS[b.kind];
      for (let dy = 0; dy < def.h; dy++) {
        for (let dx = 0; dx < def.w; dx++) {
          expect(inBounds(b.x + dx, b.y + dy)).toBe(true);
          expect(state.water[tileIndex(b.x + dx, b.y + dy)]).toBe(0);
        }
      }
    }
  });
});

describe('region workplaces', () => {
  it('are built only in their own region, on land the player owns', () => {
    const state = everywhere();
    const valley: [number, number] = [TOWNHALL_X + 5, TOWNHALL_Y];
    for (const kind of ['quarry', 'forager_hut', 'beehive', 'berry_bush', 'fishing_dock', 'caravan_stop'] as BuildingKind[]) {
      expect(placementError(state, kind, ...valley), kind).toBe('region');
    }
    // On wild land, the land comes first.
    const fresh = newGame(SEED);
    fresh.level = 10;
    fresh.coins = 1e6;
    expect(placementError(fresh, 'quarry', MAP_W / 2, 3)).toBe('wild');
  });

  it('puts a quarry in the hills that makes stone, which pays for a Grand House and a mine', () => {
    const state = everywhere();
    clear(state, 40, 3, 2, 2);
    const quarry = placeBuilding(state, 'quarry', 40, 3)!;
    expect(quarry).not.toBeNull();
    expect(regionAt(40, 3)).toBe('hills');
    // A mine needs stone as well as coins.
    clear(state, 50, 3, 2, 2);
    expect(placementError(state, 'mine', 50, 3)).toBe('stone');
    run(state, BUILDINGS.quarry.produce!.seconds + 1);
    expect(produceReady(state, quarry)).toBe(true);
    const got = collectProduce(state, quarry.id)!;
    expect(got.goods).toBe(BUILDINGS.quarry.produce!.goods);
    expect(state.goods.stone).toBe(BUILDINGS.quarry.produce!.goods);
    state.goods.stone = BUILDINGS.mine.stone!;
    const coins = state.coins;
    expect(placeBuilding(state, 'mine', 50, 3)).not.toBeNull();
    expect(state.goods.stone).toBe(0);
    expect(state.coins).toBe(coins - BUILDINGS.mine.cost);
    expect(makes(state, 'gems')).toBe(true);
    expect(availableGoods(state).map((g) => g.kind)).toEqual(expect.arrayContaining(['stone', 'gems']));
  });

  it('puts a fishing dock only on the river bank, beside open water', () => {
    const state = everywhere();
    let bank: { x: number; y: number } | null = null;
    let inland: { x: number; y: number } | null = null;
    for (let y = 20; y < 70 && (!bank || !inland); y++) {
      for (let x = MAP_W - RING; x < MAP_W - 1; x++) {
        if (regionAt(x, y) !== 'river' || regionAt(x + 1, y + 1) !== 'river') continue;
        clear(state, x, y, 2, 2);
        const error = placementError(state, 'fishing_dock', x, y);
        if (!bank && error === null) bank = { x, y };
        if (!inland && error === 'beside') inland = { x, y };
      }
    }
    expect(bank).not.toBeNull();
    expect(inland).not.toBeNull();
    const dock = placeBuilding(state, 'fishing_dock', bank!.x, bank!.y)!;
    // Collect at the ready time, before the upgraded town's carters arrive.
    state.time += BUILDINGS.fishing_dock.produce!.seconds;
    const food = state.food;
    collectProduce(state, dock.id);
    expect(state.goods.fish).toBe(BUILDINGS.fishing_dock.produce!.goods);
    expect(state.food).toBeGreaterThan(food);
  });

  it('puts a caravan stop only beside a path in the west', () => {
    const state = everywhere();
    clear(state, 3, ROAD_Y + 1, 2, 2);
    clear(state, 3, ROAD_Y + 4, 2, 2);
    expect(placementError(state, 'caravan_stop', 3, ROAD_Y + 1)).toBeNull();
    expect(placementError(state, 'caravan_stop', 3, ROAD_Y + 4)).toBe('beside');
  });

  it('lets wild berries be picked only once their land is bought, and counts them as made then', () => {
    const state = newGame(SEED);
    state.level = 10;
    state.coins = 1e6;
    const bush = state.buildings.find((b) => b.kind === 'berry_bush')!;
    run(state, BUILDINGS.berry_bush.produce!.seconds + 1);
    expect(onWildLand(state, bush)).toBe(true);
    expect(produceReady(state, bush)).toBe(false);
    expect(collectProduce(state, bush.id)).toBeNull();
    expect(makes(state, 'berries')).toBe(false);
    expect(availableGoods(state).some((g) => g.kind === 'berries')).toBe(false);
    state.owned[plotOfTile(bush.x, bush.y)] = 1;
    expect(produceReady(state, bush)).toBe(true);
    expect(collectProduce(state, bush.id)!.goods).toBe(BUILDINGS.berry_bush.produce!.goods);
    expect(makes(state, 'berries')).toBe(true);
    // It grew wild: clearing it pays nothing.
    expect(refundOf(state, bush)).toBe(0);
  });

  it('makes the Guildhall, the City Hall, the Inn and the mine need stone, never a home or a workplace that gives jobs early', () => {
    for (const def of Object.values(BUILDINGS)) if (def.housing) expect(def.stone, def.kind).toBeUndefined();
    expect(BUILDINGS.workshop_2.stone).toBeUndefined();
    expect(BUILDINGS.bakery_2.stone).toBeUndefined();
    for (const kind of ['townhall_4', 'townhall_5', 'tavern_2', 'mine'] as BuildingKind[]) {
      expect(BUILDINGS[kind].stone, kind).toBeGreaterThan(0);
    }
    // The halls before them do not: the hills open only once the village is a town.
    for (const kind of ['townhall_2', 'townhall_3'] as BuildingKind[]) expect(BUILDINGS[kind].stone, kind).toBeUndefined();
  });

  it('makes the Guildhall need stone from the hills', () => {
    const state = everywhere();
    inEra(state, 2);
    const hall = townHall(state)!;
    clear(state, 40, 3, 2, 2);
    placeBuilding(state, 'quarry', 40, 3);
    clear(state, TOWNHALL_X + 5, TOWNHALL_Y, 2, 2);
    const market = placeBuilding(state, 'market', TOWNHALL_X + 5, TOWNHALL_Y)!;
    upgradeBuilding(state, market.id);
    state.population = 500;
    state.happiness = 100;
    expect(upgradeError(state, hall)).toBe('stone');
    state.goods.stone = BUILDINGS.townhall_4.stone!;
    expect(upgradeBuilding(state, hall.id)).not.toBeNull();
    expect(hall.kind).toBe('townhall_4');
    expect(state.goods.stone).toBe(0);
  });
});

describe('caravans', () => {
  /** A village with a caravan stop, a quarry and a forager's hut, with goods to give. */
  function withStop(): GameState {
    const state = everywhere();
    clear(state, 3, ROAD_Y + 1, 2, 2);
    placeBuilding(state, 'caravan_stop', 3, ROAD_Y + 1);
    clear(state, 40, 3, 2, 2);
    placeBuilding(state, 'quarry', 40, 3);
    return state;
  }

  it('never come without a stop', () => {
    const state = everywhere();
    run(state, CARAVAN_FIRST + CARAVAN_MAX_GAP + 10);
    expect(caravanHere(state)).toBe(false);
    expect(state.caravan.nextAt).toBe(0);
  });

  it('come to the stop with one big order, which pays well and is counted', () => {
    const state = withStop();
    run(state, CARAVAN_FIRST + 3);
    expect(caravanHere(state)).toBe(true);
    expect(state.events.some((e) => e.type === 'caravan' && e.arrived)).toBe(true);
    const order = state.caravan.order!;
    const value = valueOf(order.items);
    expect(order.items.length).toBeGreaterThanOrEqual(2);
    expect(value).toBeGreaterThan(orderValue(state.level) * CARAVAN_VALUE * 0.4);
    expect(order.coins).toBeGreaterThan(value * 2);
    // Only goods the village can make; a region good among them.
    const can = new Set(availableGoods(state).map((g) => g.kind));
    for (const item of order.items) expect(can.has(item.good)).toBe(true);
    expect(fillOrder(state, order.id)).toBeNull();
    for (const item of order.items) state.goods[item.good] = item.count;
    const coins = state.coins;
    expect(fillOrder(state, order.id)).toBe(order);
    expect(state.coins).toBe(coins + order.coins);
    expect(state.stats.caravans).toBe(1);
    expect(caravanHere(state)).toBe(false);
    // The next one comes 45 to 75 minutes later.
    expect(state.caravan.nextAt - state.time).toBeGreaterThanOrEqual(CARAVAN_MIN_GAP - 1);
    expect(state.caravan.nextAt - state.time).toBeLessThanOrEqual(CARAVAN_MAX_GAP + 1);
    // A goal is paid for it.
    state.quest = QUESTS.findIndex((q) => q.id === 'caravan1');
    checkQuests(state);
    expect(QUESTS[state.quest]!.id).toBe('mine');
  });

  it('leave unfilled after their stay, and are saved and loaded while waiting', () => {
    const state = withStop();
    run(state, CARAVAN_FIRST + 3);
    const order = state.caravan.order!;
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 1))))!;
    expect(loaded.caravan.order).toEqual(order);
    expect(loaded.caravan.leavesAt).toBe(state.caravan.leavesAt);
    // A strict backup reads it too.
    expect(deserialize(JSON.parse(JSON.stringify(serialize(state, 1))), true)!.caravan.order).toEqual(order);
    // Time away is caught up two hours at most at once; the caravan is still there after the first.
    expect(fastForward(loaded, CARAVAN_STAY / 2).caravan).toBe(true);
    const summary = fastForward(loaded, CARAVAN_STAY / 2 + 5);
    expect(caravanHere(loaded)).toBe(false);
    expect(loaded.events.some((e) => e.type === 'caravan')).toBe(false);
    expect(summary.caravan).toBe(false);
  });

  it('stop coming when the stop is cleared', () => {
    const state = withStop();
    run(state, CARAVAN_FIRST + 3);
    const stop = state.buildings.find((b) => b.kind === 'caravan_stop')!;
    removeBuilding(state, stop.id);
    run(state, 2);
    expect(caravanHere(state)).toBe(false);
    expect(state.caravan.nextAt).toBe(0);
  });
});

describe('goals of the outer regions', () => {
  it('come after the valley goals, before the merchant, and pull the player out one region at a time, era by era', () => {
    const ids = QUESTS.map((q) => q.id);
    const at = (id: string): number => ids.indexOf(id);
    expect(at('happy90')).toBeLessThan(at('wilds'));
    expect(ids.slice(at('wilds'), at('merchant'))).toEqual([
      'wilds', 'forager', 'fishing', 'town', 'boathouse', 'watermill', 'autocollect', 'quarry', 'market_town', 'caravan', 'caravan1', 'mine', 'regions4',
    ]);
    expect(ids.slice(-2)).toEqual(['merchant', 'city']);
  });

  it('count land in a region bought plot by plot', () => {
    const state = newGame(SEED);
    state.level = 10;
    state.coins = 1e7;
    inEra(state, 1);
    state.quest = QUESTS.findIndex((q) => q.id === 'wilds');
    // Out from the middle to the forest: two plots of valley, then the forest.
    const col = Math.floor(TOWNHALL_X / PLOT_SIZE);
    for (let row = Math.floor(TOWNHALL_Y / PLOT_SIZE) + 2; row < MAP_H / PLOT_SIZE; row++) {
      expect(buyPlot(state, row * (MAP_W / PLOT_SIZE) + col), `row ${row}`).not.toBeNull();
    }
    expect([...regionsOwned(state)]).toEqual(['forest']);
    checkQuests(state);
    expect(QUESTS[state.quest]!.id).toBe('forager');
  });

  it('start a village saved on the merchant goal before the regions on the region goals instead', () => {
    const wilds = QUESTS.findIndex((q) => q.id === 'wilds');
    expect(questFromSave('merchant', 0, { upgraded: 1, collected: 1, filled: 5 })).toBe(wilds);
    // Saved since: it stays on the merchant.
    expect(QUESTS[questFromSave('merchant', 0, { filled: 5, caravans: 0 })]!.id).toBe('merchant');
    // One that had finished every goal stays finished: nothing it did comes round again.
    expect(questFromSave('done', 0, { upgraded: 1, collected: 1, filled: 5 })).toBe(QUESTS.length);
  });
});

describe('saves from the smaller maps', () => {
  const hall72 = townHallAt(72);
  /** A save made on the 72×72 map: a wild tree at its corner, a cottage and the land it bought. */
  const save72 = (): Record<string, unknown> => ({
    v: 1, seed: SEED, rng: 5, time: 900, coins: 700, food: 60, xp: 200, level: 3, nextId: 50, quest: 4, q: 'harvest1', wb: 3,
    stats: { planted: 3, harvested: 2, built: 4, upgraded: 0, collected: 0, filled: 0, traded: 0 }, savedAt: 1,
    mw: 72, mh: 72,
    land: [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0], [-2, 0]],
    b: [
      [1, 'townhall', hall72, hall72, 0, 50, 0, 0],
      [2, 'tree_oak', 0, 0, 0, 50, 0, 0],
      [10, 'cottage', hall72 + 4, hall72, 2, 70, 0, 0],
    ],
  });

  it('move a 72×72 village 12 tiles in, with its land, and grow the regions around it', () => {
    const state = deserialize(save72())!;
    expect(state).not.toBeNull();
    const hall = state.buildings.find((b) => b.kind === 'townhall')!;
    expect([hall.x, hall.y]).toEqual([TOWNHALL_X, TOWNHALL_Y]);
    expect([hall.x - hall72, hall.y - hall72]).toEqual([12, 12]);
    const cottage = state.buildings.find((b) => b.kind === 'cottage')!;
    expect([cottage.x, cottage.y]).toEqual([hall72 + 4 + 12, hall72 + 12]);
    const tree = state.buildings.find((b) => b.kind === 'tree_oak' && b.x === 12 && b.y === 12)!;
    expect(tree).toBeDefined();
    expect(refundOf(state, tree)).toBe(0);
    // The land it bought, counted from the middle, is still the land beside its town hall.
    expect(state.owned[plotOfTile(TOWNHALL_X - PLOT_SIZE, TOWNHALL_Y)]).toBe(1);
    expect(state.owned[plotOfTile(TOWNHALL_X - 2 * PLOT_SIZE, TOWNHALL_Y)]).toBe(1);
    expect(regionsOwned(state).size).toBe(0);
    // The ring grew wild around it: the river, the road, berries in the forest.
    let river = 0;
    for (let y = 0; y < MAP_H; y++) for (let x = MAP_W - RING; x < MAP_W; x++) river += state.water[tileIndex(x, y)]!;
    expect(river).toBeGreaterThan(MAP_H * 2);
    expect(state.byId.get(state.grid[tileIndex(0, ROAD_Y)]!)?.kind).toBe('road');
    expect(state.buildings.some((b) => b.kind === 'berry_bush')).toBe(true);
    for (const b of state.buildings) if (regionAt(b.x, b.y) !== 'valley') expect(refundOf(state, b)).toBe(0);
    // Ids stay unique, and it is saved on today's map and not moved again.
    const ids = state.buildings.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    const again = deserialize(JSON.parse(JSON.stringify(serialize(state, 2))))!;
    expect(again.buildings.map((b) => [b.id, b.kind, b.x, b.y])).toEqual(state.buildings.map((b) => [b.id, b.kind, b.x, b.y]));
  });

  it('move a 48×48 village 24 tiles in', () => {
    const hall48 = townHallAt(48);
    const state = deserialize({
      v: 1, seed: SEED, quest: 0, level: 1, coins: 100, b: [[1, 'townhall', hall48, hall48, 0, 50, 0, 0], [5, 'well', hall48 + 4, hall48, 0, 50, 0, 0]],
    })!;
    const well = state.buildings.find((b) => b.kind === 'well')!;
    expect([well.x - hall48 - 4, well.y - hall48]).toEqual([24, 24]);
  });
});

describe('region art', () => {
  it('packs every region model and a thumbnail for each build card', () => {
    const models = allModelKeys();
    const thumbs = thumbnailKeys();
    for (const kind of ['berry_bush', 'forager_hut', 'beehive', 'fishing_dock', 'quarry', 'mine', 'caravan_stop'] as const) {
      const key = lookModel(kind, 4) ?? kind;
      expect(models).toContain(key);
      expect(thumbs).toContain(key);
    }
    expect(models).toContain('outcrop');
    expect(thumbs).not.toContain('outcrop');
  });
});

describe('the camera', () => {
  // Screens the game is laid out on: always landscape (an upright phone turns the stage).
  const SCREENS: [number, number][] = [[874, 402], [844, 390], [1280, 720], [1024, 768], [2000, 900]];

  it('can bring any tile to the middle of the screen, at any zoom, and never shows more than the border beyond the map', () => {
    const border = borderReach(MAP_W, MAP_H);
    for (const [w, h] of SCREENS) {
      for (const [x, z] of [[0.5, 0.5], [MAP_W - 0.5, 0.5], [0.5, MAP_H - 0.5], [MAP_W - 0.5, MAP_H - 0.5], [MAP_W / 2, 0.5], [MAP_W - 0.5, MAP_H / 2]] as [number, number][]) {
        for (const span of [5, 16, 30, 999]) {
          const view = { x, z, span };
          fitView(view, w, h, MAP_W, MAP_H, 5, 77);
          // The tile stays where it was asked to be: in the middle of the screen.
          expect(view.x, `${w}×${h} span ${span}`).toBeCloseTo(x, 9);
          expect(view.z).toBeCloseTo(z, 9);
        }
      }
      for (const [x, z] of [[-50, -50], [MAP_W / 2, MAP_H / 2], [MAP_W + 50, 3], [2, MAP_H + 9]] as [number, number][]) {
        for (const span of [5, 16, 30, 999]) {
          const view = { x, z, span };
          fitView(view, w, h, MAP_W, MAP_H, 5, 77);
          const reach = groundReach(view.span, w, h);
          // The middle stays on the map or a little past it towards the mountains, and the screen within the border round it (behind the mountains is the sky).
          expect(view.x).toBeGreaterThanOrEqual(-MOUNTAIN_VIEW);
          expect(view.x).toBeLessThanOrEqual(MAP_W);
          expect(view.z).toBeGreaterThanOrEqual(-MOUNTAIN_VIEW);
          expect(view.z).toBeLessThanOrEqual(MAP_H);
          expect(view.x - reach, `${w}×${h} span ${span}`).toBeGreaterThanOrEqual(-border - MOUNTAIN_VIEW - 1e-9);
          expect(view.x + reach).toBeLessThanOrEqual(MAP_W + border + 1e-9);
          expect(view.z - reach).toBeGreaterThanOrEqual(-border - MOUNTAIN_VIEW - 1e-9);
          expect(view.z + reach).toBeLessThanOrEqual(MAP_H + border + 1e-9);
        }
      }
      // Zoomed fully out in the middle, the screen just fits: its corners touch the map's edges.
      const view = { x: MAP_W / 2, z: MAP_H / 2, span: 999 };
      fitView(view, w, h, MAP_W, MAP_H, 5, 999);
      expect(view.span).toBeCloseTo(widestSpan(MAP_W, MAP_H, w, h));
      expect(groundReach(view.span, w, h)).toBeCloseTo(border);
    }
  });

  it('with a menu over the bottom, brings the map\'s lower edges to the middle of what shows above it', () => {
    for (const [w, h] of SCREENS) {
      for (const cover of [0, 120, 205]) {
        for (const span of [5, 14, 30]) {
          const view = { x: MAP_W + 50, z: MAP_H + 50, span };
          fitView(view, w, h, MAP_W, MAP_H, 5, 77, cover);
          // The part of the screen above the menu has its middle higher up the
          // screen by half the menu, which is back along -x and -z.
          const short = Math.min(w, h);
          const up = (Math.sqrt(3) * ((cover / 2) * view.span) / short) / Math.SQRT2;
          expect(view.x - up, `${w}×${h} cover ${cover} span ${span}`).toBeCloseTo(MAP_W, 6);
          expect(view.z - up).toBeCloseTo(MAP_H, 6);
          // The top and left edges stay as they were.
          const low = { x: -50, z: -50, span };
          fitView(low, w, h, MAP_W, MAP_H, 5, 77, cover);
          expect(low.x).toBe(-MOUNTAIN_VIEW);
          expect(low.z).toBe(-MOUNTAIN_VIEW);
        }
      }
    }
  });

  it('measures the screen on the ground as the camera sees it', () => {
    // At span s on a square screen, half the screen is s/2 across and s/2 up;
    // up the screen is √3 longer on the ground, and both run at 45° to x and z.
    expect(groundReach(2, 100, 100)).toBeCloseTo((1 + Math.sqrt(3)) / Math.SQRT2);
  });
});

describe('the scenery past the edge', () => {
  it('is deep enough for anything the screen can show, flat where it meets the map, and never hides the map', async () => {
    const { BORDER, BorderLand } = await import('../src/render/border');
    expect(BORDER).toBeGreaterThanOrEqual(borderReach(MAP_W, MAP_H));
    // A bare map without a sea, a village from before the sea, and one made by it.
    for (const village of [{ seed: SEED, waterVersion: 2, headlands: -1 }, { seed: SEED, waterVersion: 2, headlands: 0b100 }, { seed: SEED + 1, waterVersion: 3, headlands: 0 }]) {
      const land = new BorderLand(village);
      for (let k = 0; k <= MAP_W; k += 3) {
        // Level with the map all round its edge.
        for (const [x, z] of [[k, 0], [k, MAP_H], [0, k], [MAP_W, k]]) expect(land.height(x!, z!)).toBeCloseTo(0, 6);
        for (let d = 1; d <= BORDER; d += 1.5) {
          // South and east of the map the camera looks over the land at the map, so
          // nothing there may stand taller than it is far from the edge.
          expect(land.height(k, MAP_H + d), `south ${k} ${d}`).toBeLessThan(Math.max(0.01, d - 1));
          expect(land.height(MAP_W + d, k), `east ${k} ${d}`).toBeLessThan(Math.max(0.01, d - 1));
        }
      }
    }
  });

  it('carries the river from before the sea on past the north and south edges where it leaves the map', () => {
    const state = emptyState(SEED, 2);
    for (const [y, beyond] of [[0, -1], [MAP_H - 1, MAP_H]] as [number, number][]) {
      for (let x = MAP_W - RING; x < MAP_W; x++) {
        if (state.water[tileIndex(x, y)]) expect(riverTile(x, beyond, SEED) || riverTile(x - 1, beyond, SEED) || riverTile(x + 1, beyond, SEED)).toBe(true);
      }
    }
  });
});

describe('the guide out to the regions', () => {
  it('leads to land towards the region a goal needs, then to its building there', async () => {
    const { guideStep } = await import('../src/ui/guide');
    const state = newGame(SEED);
    state.level = 10;
    state.coins = 1e6;
    state.quest = QUESTS.findIndex((q) => q.id === 'forager');
    const none = { tool: { type: 'none' as const }, selected: null };
    const step = guideStep(state, none);
    expect(step?.kind).toBe('plot');
    // The first plot it offers lies towards the forest (south, larger y) of the middle.
    const first = plotRect((step as { plots: number[] }).plots[0]!);
    expect(first.y).toBeGreaterThan(TOWNHALL_Y);
    if (step?.kind === 'plot') {
      expect(guideStep(state, { ...none, plot: step.plots[0] })).toMatchObject({ kind: 'panel', text: 'Toward the Southern Forest' });
    }
    // Owning forest land, it opens the build menu for the hut.
    for (let p = 0; p < PLOT_COUNT; p++) {
      const r = plotRect(p);
      if (regionAt(r.x + 6, r.y + 6) === 'forest') state.owned[p] = 1;
    }
    expect(guideStep(state, none)).toEqual({ kind: 'tool', tool: 'build', building: 'forager_hut', text: 'Tap Build' });
  });
});
