import { describe, expect, it } from 'vitest';
import { BASE_STORAGE, BUILDINGS, CROPS, MAP_H, MAP_W, MAX_OFFLINE_SECONDS, START_COINS, TICK } from '../src/sim/defs';
import { doorTile, setStressWalkers, stressWalkerCount } from '../src/sim/citizens';
import { findPath, isWalkable } from '../src/sim/path';
import { QUESTS } from '../src/sim/quests';
import { deserialize, serialize } from '../src/sim/save';
import { fastForward, happinessTarget, recompute, step } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, buildingAt, cropStage, emptyState, harvestCrop, insertBuilding, newGame,
  placeBuilding, placementError, plantCrop, removeBuilding, tileIndex, upgradeBuilding, upgradeError, upgradePrice,
  type GameState,
} from '../src/sim/state';

const SEED = 1234;

function run(state: GameState, seconds: number): void {
  const steps = Math.round(seconds / TICK);
  for (let i = 0; i < steps; i++) step(state, TICK);
}

/** A clear spot in the starting clearing, offset from the town hall. */
const spot = (dx: number, dy: number): [number, number] => [TOWNHALL_X + dx, TOWNHALL_Y + dy];

describe('new game', () => {
  it('is deterministic for a seed', () => {
    const a = newGame(SEED);
    const b = newGame(SEED);
    expect(a.buildings.map((x) => [x.kind, x.x, x.y])).toEqual(b.buildings.map((x) => [x.kind, x.x, x.y]));
  });

  it('starts with a town hall, wild trees, water, and a clearing to build in', () => {
    const state = newGame(SEED);
    expect(state.buildings.filter((b) => b.kind === 'townhall')).toHaveLength(1);
    const trees = state.buildings.filter((b) => b.kind.startsWith('tree_')).length;
    expect(state.buildings.some((b) => b.kind === 'tree_birch')).toBe(true);
    expect(trees).toBeGreaterThan(80);
    expect(trees).toBeLessThan(500);
    expect(state.water.reduce((n, w) => n + w, 0)).toBeGreaterThan(40);
    for (let dy = -4; dy < 7; dy++) {
      for (let dx = -4; dx < 7; dx++) {
        const b = buildingAt(state, TOWNHALL_X + dx, TOWNHALL_Y + dy);
        expect(b === null || b.kind === 'townhall').toBe(true);
      }
    }
  });

  it('never puts a building on water or outside the map', () => {
    const state = newGame(SEED);
    for (const b of state.buildings) {
      const def = BUILDINGS[b.kind];
      expect(b.x >= 0 && b.y >= 0 && b.x + def.w <= MAP_W && b.y + def.h <= MAP_H).toBe(true);
      expect(state.water[tileIndex(b.x, b.y)]).toBe(0);
    }
  });
});

describe('placing and removing', () => {
  it('charges coins, blocks overlaps, and refunds half on removal', () => {
    const state = newGame(SEED);
    const [x, y] = spot(4, 0);
    const cottage = placeBuilding(state, 'cottage', x, y)!;
    expect(cottage).not.toBeNull();
    expect(state.coins).toBe(START_COINS - BUILDINGS.cottage.cost);
    expect(placementError(state, 'well', x + 1, y + 1)).toBe('occupied');
    expect(removeBuilding(state, cottage.id)).toBe(BUILDINGS.cottage.cost / 2);
    expect(placementError(state, 'well', x + 1, y + 1)).toBeNull();
  });

  it('refuses water, the map edge, locked buildings, and unaffordable ones', () => {
    const state = newGame(SEED);
    const waterTile = state.water.indexOf(1);
    expect(placementError(state, 'well', waterTile % MAP_W, Math.floor(waterTile / MAP_W))).toBe('water');
    expect(placementError(state, 'cottage', MAP_W - 1, 5)).toBe('bounds');
    const [x, y] = spot(4, 0);
    expect(placementError(state, 'tavern', x, y)).toBe('level');
    state.coins = 10;
    expect(placementError(state, 'cottage', x, y)).toBe('coins');
    expect(placeBuilding(state, 'cottage', x, y)).toBeNull();
    expect(state.coins).toBe(10);
  });

  it('does not let the town hall be removed', () => {
    const state = newGame(SEED);
    const hall = state.buildings.find((b) => b.kind === 'townhall')!;
    expect(removeBuilding(state, hall.id)).toBeNull();
    expect(state.byId.has(hall.id)).toBe(true);
  });
});

describe('improving homes', () => {
  it('turns a cottage into a bigger home in place, keeping its villagers', () => {
    const state = newGame(SEED);
    state.coins = 5000;
    state.food = 150;
    const cottage = placeBuilding(state, 'cottage', ...spot(4, 0))!;
    placeBuilding(state, 'well', ...spot(6, 1));
    run(state, 120);
    const residents = cottage.residents;
    expect(residents).toBeGreaterThan(0);

    // Locked until the level is reached.
    expect(state.level).toBeLessThan(BUILDINGS.cottage_2.level);
    expect(upgradeError(state, cottage)).toBe('level');
    expect(upgradeBuilding(state, cottage.id)).toBeNull();

    state.level = BUILDINGS.cottage_2.level;
    const price = upgradePrice('cottage')!;
    expect(price).toBe(BUILDINGS.cottage_2.cost - BUILDINGS.cottage.cost);
    const coins = state.coins;
    const rev = state.rev;
    expect(upgradeBuilding(state, cottage.id)).toBe(price);
    expect(state.coins).toBe(coins - price);
    expect(cottage.kind).toBe('cottage_2');
    expect(cottage.residents).toBe(residents);
    expect(state.housing).toBe(BUILDINGS.cottage_2.housing);
    expect(state.rev).toBeGreaterThan(rev);
    expect(state.stats.upgraded).toBe(1);
    expect(buildingAt(state, cottage.x + 1, cottage.y + 1)).toBe(cottage);

    // More villagers move into the extra room.
    run(state, 120);
    expect(cottage.residents).toBeGreaterThan(residents);
    expect(state.citizens.filter((c) => c.home === cottage.id)).toHaveLength(cottage.residents);
  });

  it('stops at the top, refuses without coins, refunds half the full value, and survives a save', () => {
    const state = newGame(SEED);
    state.level = 10;
    state.coins = BUILDINGS.cottage.cost + upgradePrice('cottage')!;
    const cottage = placeBuilding(state, 'cottage', ...spot(4, 0))!;
    expect(upgradeBuilding(state, cottage.id)).not.toBeNull();
    expect(upgradeError(state, cottage)).toBe('coins');
    state.coins = 5000;
    expect(upgradeBuilding(state, cottage.id)).not.toBeNull();
    expect(cottage.kind).toBe('cottage_3');
    expect(upgradeError(state, cottage)).toBe('top');
    expect(upgradePrice('cottage_3')).toBeNull();

    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 1))))!;
    expect(loaded.byId.get(cottage.id)!.kind).toBe('cottage_3');
    expect(loaded.housing).toBe(BUILDINGS.cottage_3.housing);
    expect(loaded.stats.upgraded).toBe(2);

    expect(removeBuilding(state, cottage.id)).toBe(Math.floor(BUILDINGS.cottage_3.cost / 2));
  });

  it('only the first size can be built directly', () => {
    expect(BUILDINGS.cottage.category).toBe('homes');
    expect(BUILDINGS.cottage_2.category).toBeNull();
    expect(BUILDINGS.cottage_3.category).toBeNull();
  });
});

describe('needs and happiness', () => {
  it('counts a well only within its radius', () => {
    const state = newGame(SEED);
    const near = placeBuilding(state, 'cottage', ...spot(4, 0))!;
    state.coins = 1000;
    const far = insertBuilding(state, 'cottage', 2, 2);
    placeBuilding(state, 'well', ...spot(6, 1));
    recompute(state);
    expect(near.needs.water).toBe(1);
    expect(far.needs.water).toBe(0);
  });

  it('weights needs so that everything met is 100 and nothing met is 0', () => {
    expect(happinessTarget({ food: 1, water: 1, jobs: 1, market: 1, beauty: 1 })).toBe(100);
    expect(happinessTarget({ food: 0, water: 0, jobs: 0, market: 0, beauty: 0 })).toBe(0);
  });

  it('fills a comfortable cottage with villagers and keeps the head count consistent', () => {
    const state = newGame(SEED);
    const cottage = placeBuilding(state, 'cottage', ...spot(4, 0))!;
    placeBuilding(state, 'well', ...spot(6, 1));
    run(state, 120);
    expect(cottage.residents).toBe(BUILDINGS.cottage.housing);
    expect(state.population).toBe(4);
    expect(state.citizens.filter((c) => c.home === cottage.id)).toHaveLength(4);
    expect(state.happiness).toBeGreaterThan(55);
  });

  it('leaves a cottage empty when it has no water, market or greenery and no food', () => {
    const state = emptyState(SEED);
    state.food = 0;
    const cottage = insertBuilding(state, 'cottage', 20, 20);
    run(state, 120);
    expect(cottage.residents).toBe(0);
  });

  it('sends villagers away from a miserable home', () => {
    const state = emptyState(SEED);
    const cottage = insertBuilding(state, 'cottage', 20, 20);
    cottage.residents = 4;
    state.food = 0;
    recompute(state);
    run(state, 200);
    expect(cottage.residents).toBeLessThan(4);
    expect(state.population).toBe(cottage.residents);
  });

  it('removing a home removes its villagers', () => {
    const state = newGame(SEED);
    const cottage = placeBuilding(state, 'cottage', ...spot(4, 0))!;
    placeBuilding(state, 'well', ...spot(6, 1));
    run(state, 120);
    removeBuilding(state, cottage.id);
    run(state, 1);
    expect(state.population).toBe(0);
    expect(state.citizens).toHaveLength(0);
  });
});

describe('crops', () => {
  it('grows through its stages and pays out on harvest', () => {
    const state = newGame(SEED);
    const field = placeBuilding(state, 'field', ...spot(4, 0))!;
    expect(harvestCrop(state, field.id)).toBeNull();
    const coins = state.coins;
    expect(plantCrop(state, field.id, 'wheat')).toBe(true);
    expect(state.coins).toBe(coins - CROPS.wheat.cost);
    expect(plantCrop(state, field.id, 'wheat')).toBe(false);
    expect(cropStage(state, field)).toBe(1);
    run(state, CROPS.wheat.growTime / 2);
    expect(cropStage(state, field)).toBe(2);
    expect(harvestCrop(state, field.id)).toBeNull();
    run(state, CROPS.wheat.growTime / 2 + 1);
    expect(cropStage(state, field)).toBe(3);

    const food = state.food;
    const result = harvestCrop(state, field.id)!;
    expect(result.food).toBe(CROPS.wheat.food);
    expect(state.food).toBe(food + CROPS.wheat.food);
    expect(field.crop).toBeNull();
    expect(state.stats.harvested).toBe(1);
  });

  it('sells what does not fit in storage', () => {
    const state = newGame(SEED);
    const field = placeBuilding(state, 'field', ...spot(4, 0))!;
    plantCrop(state, field.id, 'wheat');
    run(state, CROPS.wheat.growTime + 1);
    state.food = BASE_STORAGE;
    const coins = state.coins;
    const result = harvestCrop(state, field.id)!;
    expect(state.food).toBe(BASE_STORAGE);
    expect(result.coins).toBeGreaterThan(CROPS.wheat.coins);
    expect(state.coins).toBe(coins + result.coins);
  });

  it('counts a windmill or barn built a moment before the harvest', () => {
    const state = newGame(SEED);
    state.coins = 5000;
    state.level = 5;
    const field = placeBuilding(state, 'field', ...spot(4, 0))!;
    plantCrop(state, field.id, 'wheat');
    run(state, 31);
    placeBuilding(state, 'windmill', ...spot(4, 3));
    // No simulation step in between: the bonus must already apply.
    const result = harvestCrop(state, field.id)!;
    expect(result.food).toBe(Math.round(CROPS.wheat.food * 1.25));

    const barn = placeBuilding(state, 'barn', ...spot(7, 0))!;
    expect(state.storage).toBe(BASE_STORAGE + BUILDINGS.barn.storage!);
    state.food = state.storage;
    const coins = state.coins;
    const refund = removeBuilding(state, barn.id)!;
    expect(state.storage).toBe(BASE_STORAGE);
    // What no longer fits is sold rather than left over the limit.
    expect(state.food).toBe(BASE_STORAGE);
    expect(state.coins).toBeGreaterThan(coins + refund);
  });

  it('locks crops behind levels', () => {
    const state = newGame(SEED);
    const field = placeBuilding(state, 'field', ...spot(4, 0))!;
    expect(plantCrop(state, field.id, 'pumpkin')).toBe(false);
  });
});

describe('time away', () => {
  it('ripens crops and pays taxes, up to the cap', () => {
    const state = newGame(SEED);
    placeBuilding(state, 'cottage', ...spot(4, 0));
    placeBuilding(state, 'well', ...spot(6, 1));
    const field = placeBuilding(state, 'field', ...spot(4, 3))!;
    run(state, 120);
    plantCrop(state, field.id, 'wheat');
    const before = state.time;
    const summary = fastForward(state, 10 * 3600);
    expect(summary.seconds).toBe(MAX_OFFLINE_SECONDS);
    expect(state.time - before).toBeCloseTo(MAX_OFFLINE_SECONDS, 3);
    expect(summary.ripe).toBe(1);
    expect(summary.coins).toBeGreaterThan(0);
    expect(state.food).toBeGreaterThanOrEqual(0);
  });

  it('keeps goals and level-ups to announce, drops comings and goings, and counts taxes apart from rewards', () => {
    const state = newGame(SEED);
    placeBuilding(state, 'cottage', ...spot(4, 0));
    placeBuilding(state, 'well', ...spot(6, 1));
    const field = placeBuilding(state, 'field', ...spot(4, 3))!;
    plantCrop(state, field.id, 'wheat');
    run(state, 31);
    harvestCrop(state, field.id);
    run(state, 1.1);
    // The next goal is "Welcome 4 villagers"; put the player just short of a level.
    expect(QUESTS[state.quest]!.text).toBe('Welcome 4 villagers');
    state.level = 2;
    state.xp = 55;
    state.events.length = 0;
    const coins = state.coins;

    const summary = fastForward(state, 120);
    expect(summary.goals).toBeGreaterThanOrEqual(1);
    expect(summary.goalCoins).toBeGreaterThanOrEqual(80);
    expect(summary.levels).toBe(state.level - 2);
    expect(summary.levels).toBeGreaterThanOrEqual(1);
    expect(summary.coins).toBe(state.coins - coins - summary.goalCoins);
    expect(state.events.filter((e) => e.type === 'quest')).toHaveLength(summary.goals);
    expect(state.events.some((e) => e.type === 'levelup')).toBe(true);
    expect(state.events.some((e) => e.type === 'movein' || e.type === 'leave')).toBe(false);
  });

  it('treats a nonsense duration as no time at all', () => {
    const state = newGame(SEED);
    const summary = fastForward(state, Number.NaN);
    expect(summary.seconds).toBe(0);
    expect(state.time).toBe(0);
  });
});

describe('save and load', () => {
  it('round-trips the village', () => {
    const state = newGame(SEED);
    placeBuilding(state, 'cottage', ...spot(4, 0));
    placeBuilding(state, 'well', ...spot(6, 1));
    const field = placeBuilding(state, 'field', ...spot(4, 3))!;
    plantCrop(state, field.id, 'wheat');
    run(state, 90);

    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 5000))))!;
    expect(loaded).not.toBeNull();
    expect(loaded.coins).toBe(state.coins);
    expect(loaded.time).toBe(state.time);
    expect(loaded.population).toBe(state.population);
    expect(loaded.citizens).toHaveLength(state.population);
    expect(loaded.buildings.map((b) => [b.id, b.kind, b.x, b.y, b.residents]))
      .toEqual(state.buildings.map((b) => [b.id, b.kind, b.x, b.y, b.residents]));
    expect(loaded.byId.get(field.id)!.crop).toEqual(field.crop);
    expect(Array.from(loaded.grid)).toEqual(Array.from(state.grid));
    expect(loaded.quest).toBe(state.quest);
    // New ids must not collide with loaded ones.
    const added = insertBuilding(loaded, 'well', 2, 2);
    expect(state.byId.has(added.id)).toBe(false);
  });

  it('restores happiness and needs at once, without disturbing the random sequence', () => {
    const state = newGame(SEED);
    state.coins = 5000;
    state.level = 5;
    state.food = 150;
    const cottage = placeBuilding(state, 'cottage', ...spot(4, 0))!;
    placeBuilding(state, 'well', ...spot(6, 1));
    placeBuilding(state, 'market', ...spot(4, 3));
    placeBuilding(state, 'garden', ...spot(6, -2));
    run(state, 120);
    expect(state.population).toBeGreaterThan(0);

    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 1000))))!;
    const home = loaded.byId.get(cottage.id)!;
    expect(loaded.happiness).toBeCloseTo(state.happiness, 0);
    expect(home.needs.food).toBe(cottage.needs.food);
    expect(home.needs.jobs).toBe(cottage.needs.jobs);
    expect(home.needs.water).toBe(1);
    expect(loaded.rng).toBe(state.rng);
    expect(loaded.storage).toBe(state.storage);
  });

  it('rejects data it does not understand', () => {
    expect(deserialize(null)).toBeNull();
    expect(deserialize({ v: 999, b: [] })).toBeNull();
    expect(deserialize('nope')).toBeNull();
  });
});

describe('paths', () => {
  it('walks around a wall and reports when there is no way through', () => {
    const state = emptyState(SEED);
    state.water.fill(0);
    // A wall of rocks across the map with one gap.
    for (let y = 0; y < MAP_H; y++) if (y !== 30) insertBuilding(state, 'rock', 10, y);
    const goal = { x: 15, y: 5, w: 1, h: 1 };
    const path = findPath(state, 5, 5, goal, 100000)!;
    expect(path).not.toBeNull();
    expect(path.some((t) => t === tileIndex(10, 30))).toBe(true);
    for (const t of path) expect(isWalkable(state, t % MAP_W, Math.floor(t / MAP_W))).toBe(true);

    insertBuilding(state, 'rock', 10, 30);
    expect(findPath(state, 5, 5, goal, 100000)).toBeNull();
  });

  it('prefers paths over grass', () => {
    const state = emptyState(SEED);
    state.water.fill(0);
    for (let x = 5; x <= 25; x++) insertBuilding(state, 'road', x, 11);
    const path = findPath(state, 5, 10, { x: 26, y: 10, w: 1, h: 1 })!;
    const onRoad = path.filter((t) => Math.floor(t / MAP_W) === 11).length;
    expect(onRoad).toBeGreaterThan(path.length / 2);
  });

  it('finds the door side of a building', () => {
    const state = emptyState(SEED);
    state.water.fill(0);
    const cottage = insertBuilding(state, 'cottage', 20, 20);
    expect(doorTile(state, cottage)).toBe(tileIndex(21, 22));
  });
});

describe('villagers', () => {
  it('walk about without ever standing on a building or water', () => {
    const state = newGame(SEED);
    state.coins = 5000;
    state.food = 5000;
    placeBuilding(state, 'cottage', ...spot(4, 0));
    placeBuilding(state, 'cottage', ...spot(4, -3));
    placeBuilding(state, 'well', ...spot(6, 1));
    placeBuilding(state, 'field', ...spot(4, 3));
    let seenWalking = false;
    for (let i = 0; i < 3000; i++) {
      step(state, TICK);
      // Build in their way now and then.
      if (i === 1500) placeBuilding(state, 'field', ...spot(0, 4));
      for (const c of state.citizens) {
        if (c.hidden) continue;
        seenWalking ||= c.walking;
        expect(isWalkable(state, Math.floor(c.x), Math.floor(c.y))).toBe(true);
      }
    }
    expect(state.population).toBe(8);
    expect(seenWalking).toBe(true);
  });

  it('adds and removes stress-test walkers', () => {
    const state = newGame(SEED);
    setStressWalkers(state, 200);
    expect(stressWalkerCount(state)).toBe(200);
    run(state, 20);
    expect(state.citizens.some((c) => c.home === 0 && c.walking)).toBe(true);
    setStressWalkers(state, 50);
    expect(stressWalkerCount(state)).toBe(50);
    setStressWalkers(state, 0);
    expect(state.citizens).toHaveLength(0);
  });
});

describe('goals', () => {
  it('pays the reward and moves to the next goal', () => {
    const state = newGame(SEED);
    placeBuilding(state, 'cottage', ...spot(4, 0));
    const coins = state.coins;
    run(state, 1.1);
    expect(state.quest).toBe(1);
    expect(state.coins).toBe(coins + QUESTS[0]!.reward);
    expect(state.events.some((e) => e.type === 'quest')).toBe(true);
  });

  it('counts only planted fields as growing', () => {
    const state = newGame(SEED);
    state.coins = 5000;
    state.quest = QUESTS.findIndex((q) => q.text === 'Have 4 fields growing');
    const fields = [[4, 4], [6, 4], [4, 6], [6, 6]].map(([dx, dy]) => placeBuilding(state, 'field', ...spot(dx!, dy!))!);
    expect(QUESTS[state.quest]!.progress(state)).toEqual([0, 4]);
    for (const field of fields) plantCrop(state, field.id, 'wheat');
    expect(QUESTS[state.quest]!.progress(state)).toEqual([4, 4]);
  });

  it('levels up from experience', () => {
    const state = newGame(SEED);
    state.coins = 100000;
    for (let i = 0; i < 6; i++) placeBuilding(state, 'cottage', 4 + i * 3, 4);
    expect(state.level).toBeGreaterThan(1);
    expect(state.events.some((e) => e.type === 'levelup')).toBe(true);
  });
});
