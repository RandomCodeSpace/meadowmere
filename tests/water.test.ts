import { describe, expect, it } from 'vitest';
import {
  BOAT_HAPPINESS, BUILDINGS, DAY_SECONDS, FISH, FISH_CYCLE, FISH_ORDER, FISH_REACH, FISH_STAY, GOODS, LANTERN_HAPPINESS,
  ERAS, LANTERN_LEVEL, MAP_W, SWIM_HAPPINESS, type DayPhase, type WeatherKind,
} from '../src/sim/defs';
import { QUESTS, checkQuests } from '../src/sim/quests';
import { deserialize, serialize } from '../src/sim/save';
import { fastForward, stepEconomy } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, collectProduce, emptyState, inBounds, insertBuilding, newGame, placementError, produceReady,
  produceWaiting, refreshCapacity, tileIndex, townHall, type Building, type GameState,
} from '../src/sim/state';
import {
  activeFish, catchError, catchFish, collectBatch, fishAtPlace, fishKindsCaught, fishNear, fishThatBite, fishingSpot,
  lanternNight, lanternNightNumber, pickFish, stepWaterside, waterBodies, waterHappiness, type Fish,
} from '../src/sim/water';
import { spellWeather, timeOfDay, weatherAt } from '../src/sim/weather';

const SEED = 4242;

/** A village that owns all its land, at a high enough level for anything. */
function village(seed = SEED): GameState {
  const state = newGame(seed);
  state.owned.fill(1);
  state.level = 10;
  state.coins = 100000;
  return state;
}

/** The first game time from `from` on whose weather is `kind`. */
function timeWith(state: GameState, kind: WeatherKind, from = 0): number {
  for (let k = Math.floor(from / 270); k < 5000; k++) {
    if (spellWeather(state.seed, k) === kind) return k * 270 + 10;
  }
  throw new Error(`no ${kind} weather`);
}

/** Sets the hour (0 to 1) by following a clock, leaving the weather to `state.time`. */
function setHour(state: GameState, hour: number): void {
  state.localClock = 20000 + hour;
}

/** A dry free tile within `reach` tiles of (x, y), or null. */
function dryNear(state: GameState, x: number, y: number, reach: number): { x: number; y: number } | null {
  for (let r = 1; r <= reach; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = x + dx;
        const ty = y + dy;
        if (!inBounds(tx, ty) || !inBounds(tx + 1, ty + 1)) continue;
        let ok = true;
        for (let j = 0; j < 2 && ok; j++) for (let i = 0; i < 2; i++) {
          const t = tileIndex(tx + i, ty + j);
          if (state.water[t] || state.grid[t]) ok = false;
        }
        if (ok) return { x: tx, y: ty };
      }
    }
  }
  return null;
}

/** The first fish showing from `from` on, stepping the clock (without the rules) until one does. */
function firstFish(state: GameState, pond: boolean): Fish {
  const out: Fish[] = [];
  for (let i = 0; i < 400; i++) {
    const n = activeFish(state, out);
    for (let k = 0; k < n; k++) if (out[k]!.river !== pond) return { ...out[k]! };
    state.time += 3;
  }
  throw new Error('no fish');
}

describe('water bodies', () => {
  it('finds the ponds and the river, and knows which is the river', () => {
    const oldState = emptyState(SEED, 1);
    const oldBodies = waterBodies(oldState.water);
    expect(oldBodies.filter((b) => b.river)).toHaveLength(1);
    expect(oldBodies.filter((b) => !b.river)).toHaveLength(3);

    const state = village();
    const bodies = waterBodies(state.water, state.waterRev, state.coast);
    expect(bodies.filter((b) => b.river)).toHaveLength(1);
    // Two ponds by the hall, one further off, the brook and the sea.
    expect(bodies.filter((b) => !b.river).length).toBeGreaterThanOrEqual(5);
    let tiles = 0;
    for (const b of bodies) {
      tiles += b.tiles.length;
      expect(b.places).toBeGreaterThanOrEqual(1);
      for (const t of b.tiles) expect(state.water[t]).toBe(1);
    }
    expect(tiles).toBe(state.water.reduce((a, v) => a + v, 0));
    // Worked out once per water revision.
    expect(waterBodies(state.water, state.waterRev, state.coast)).toBe(bodies);
  });
});

describe('fish', () => {
  it('rise in the same places at the same moments for the same village, and come and go', () => {
    const a = village();
    const b = village();
    a.time = b.time = 1234;
    const fa: Fish[] = [];
    const fb: Fish[] = [];
    const na = activeFish(a, fa);
    expect(activeFish(b, fb)).toBe(na);
    expect(fa.slice(0, na)).toEqual(fb.slice(0, na));
    expect(na).toBeGreaterThan(0);
    // Every place shows a fish for FISH_STAY of every FISH_CYCLE seconds.
    let shown = 0;
    const steps = 200;
    const place = fa[0]!.place;
    for (let i = 0; i < steps; i++) {
      a.time = 1234 + (i * FISH_CYCLE) / steps;
      if (fishAtPlace(a, place)) shown++;
    }
    expect(shown / steps).toBeCloseTo(FISH_STAY / FISH_CYCLE, 1);
  });

  it('never show on water under a bridge or a jetty', () => {
    const state = village();
    const out: Fish[] = [];
    for (let t = 0; t < 2000; t += 7) {
      state.time = t;
      const n = activeFish(state, out);
      for (let i = 0; i < n; i++) {
        const f = out[i]!;
        expect(state.water[tileIndex(f.x, f.y)]).toBe(1);
        expect(state.grid[tileIndex(f.x, f.y)]).toBe(0);
      }
    }
  });

  it('bite by water, hour and weather, and the rare ones only when they should', () => {
    const phases: DayPhase[] = ['night', 'dawn', 'sunrise', 'day', 'golden', 'dusk'];
    const weathers: WeatherKind[] = ['clear', 'cloudy', 'mist', 'drizzle', 'rain', 'storm'];
    for (const river of [false, true]) {
      for (const phase of phases) {
        for (const weather of weathers) {
          const biting = fishThatBite(river, phase, weather);
          expect(biting).toContain('minnow');
          for (let roll = 0; roll < 1; roll += 0.01) expect(biting).toContain(pickFish(river, phase, weather, roll));
        }
      }
    }
    expect(fishThatBite(false, 'golden', 'clear')).toContain('sunscale');
    expect(fishThatBite(true, 'golden', 'clear')).not.toContain('sunscale');
    expect(fishThatBite(true, 'day', 'rain')).toContain('stormrunner');
    expect(fishThatBite(false, 'day', 'rain')).not.toContain('stormrunner');
    expect(fishThatBite(true, 'night', 'clear')).toContain('moonfin');
    expect(fishThatBite(true, 'night', 'cloudy')).not.toContain('moonfin');
    expect(fishThatBite(false, 'day', 'clear')).not.toContain('trout');
    // Each kind bites somewhere, sometime.
    for (const kind of FISH_ORDER) {
      expect(phases.some((p) => weathers.some((w) => [false, true].some((r) => fishThatBite(r, p, w).includes(kind) || fishThatBite(r, p, w, true).includes(kind))))).toBe(true);
    }
  });

  it('keep the kind they rose as while they show', () => {
    const state = village();
    state.time = 5000;
    const fish = firstFish(state, true);
    const rose = state.time;
    for (let dt = 1; dt < fish.left - 0.1; dt += 1) {
      state.time = rose + dt;
      expect(fishAtPlace(state, fish.place)?.kind).toBe(fish.kind);
    }
  });
});

describe('catching fish', () => {
  it('needs somewhere to fish from within reach', () => {
    const state = village();
    state.time = 800;
    const fish = firstFish(state, true);
    // Nothing built by the ponds yet in a new village.
    expect(fishingSpot(state, fish.x, fish.y)).toBeNull();
    expect(catchError(state, fish.place)).toBe('reach');
    expect(catchFish(state, fish.place)).toBeNull();
    const spot = dryNear(state, fish.x, fish.y, 3)!;
    const house = insertBuilding(state, 'boathouse', spot.x, spot.y);
    expect(fishingSpot(state, fish.x, fish.y)).toBe(house);
    expect(catchError(state, fish.place)).toBeNull();
  });

  it('gives food, fish for the storehouse and a page in the fish book, once per showing', () => {
    const state = village();
    state.time = 900;
    const fish = firstFish(state, true);
    const spot = dryNear(state, fish.x, fish.y, 3)!;
    insertBuilding(state, 'boathouse', spot.x, spot.y);
    const food = state.food;
    const coins = state.coins;
    const xp = state.xp;
    const result = catchFish(state, fish.place)!;
    expect(result.kind).toBe(fish.kind);
    expect(result.first).toBe(true);
    const def = FISH[fish.kind];
    expect(state.food).toBe(food + def.food);
    expect(state.goods.fish).toBe(def.goods);
    expect(state.coins).toBe(coins + def.coins);
    expect(state.xp).toBe(xp + def.xp);
    expect(state.waterside.book[fish.kind]).toBe(1);
    expect(state.waterside.caught).toBe(1);
    expect(fishKindsCaught(state)).toBe(1);
    // Gone until its place shows again.
    expect(fishAtPlace(state, fish.place)).toBeNull();
    expect(catchFish(state, fish.place)).toBeNull();
    expect(catchError(state, fish.place)).toBe('gone');
    state.time += FISH_CYCLE;
    const again = fishAtPlace(state, fish.place);
    if (again && fishingSpot(state, again.x, again.y)) {
      expect(catchFish(state, fish.place)!.first).toBe(fish.kind !== again.kind);
    }
  });

  it('finds the fish nearest a tap', () => {
    const state = village();
    state.time = 1500;
    const fish = firstFish(state, false);
    expect(fishNear(state, fish.x + 0.5, fish.y + 0.5, 0.5)?.place).toBe(fish.place);
    expect(fishNear(state, -50, -50, 1)).toBeNull();
  });

  it('pays for rare fish in coins', () => {
    for (const kind of FISH_ORDER) {
      const def = FISH[kind];
      if (def.rare) {
        expect(def.coins).toBeGreaterThan(0);
        expect(def.weight).toBeLessThan(2);
      } else {
        expect(def.goods).toBeGreaterThan(0);
      }
    }
    expect(FISH_REACH).toBeGreaterThan(2);
  });

  it('lets the fishers at a dock fill the fish book too', () => {
    const state = village();
    const bank = (() => {
      for (let y = 20; y < 70; y++) {
        for (let x = MAP_W - 12; x < MAP_W - 1; x++) if (placementError(state, 'fishing_dock', x, y) === null) return { x, y };
      }
      return null;
    })()!;
    const dock = insertBuilding(state, 'fishing_dock', bank.x, bank.y);
    state.time += BUILDINGS.fishing_dock.produce!.seconds + 1;
    const result = collectBatch(state, dock.id)!;
    expect(result.fish).toBeDefined();
    expect(state.waterside.book[result.fish!]).toBe(1);
    expect(fishThatBite(true, 'day', 'clear').length).toBeGreaterThan(0);
  });
});

describe('water buildings', () => {
  it('have one entry per good: the fish pond makes the same fish as the dock', () => {
    expect(GOODS.filter((g) => g.kind === 'fish')).toHaveLength(1);
    for (const good of ['duck_eggs', 'baskets', 'flour'] as const) expect(GOODS.filter((g) => g.kind === good)).toHaveLength(1);
  });

  it('stand by the water where they must', () => {
    const state = village();
    // A town, which has every water building open.
    townHall(state)!.kind = ERAS[2]!.hall;
    refreshCapacity(state);
    const hall = { x: TOWNHALL_X, y: TOWNHALL_Y };
    expect(placementError(state, 'duck_house', hall.x + 5, hall.y + 5)).toBe('beside');
    expect(placementError(state, 'boathouse', hall.x + 5, hall.y + 5)).toBe('beside');
    expect(placementError(state, 'basket_weaver', hall.x + 5, hall.y + 5)).toBe('beside');
    expect(placementError(state, 'water_mill', hall.x + 5, hall.y + 5)).toBe('region');
    expect(placementError(state, 'fish_pond', hall.x + 5, hall.y + 5)).toBeNull();
  });

  it('grind wheat into flour at the water mill, and wait for wheat when there is none', () => {
    const state = village();
    const mill = insertBuilding(state, 'water_mill', MAP_W - 3, 40);
    const p = BUILDINGS.water_mill.produce!;
    state.time += p.seconds + 1;
    expect(produceReady(state, mill)).toBe(false);
    expect(produceWaiting(state, mill)).toBe(true);
    expect(collectProduce(state, mill.id)).toBeNull();
    state.goods.wheat = p.input!.count + 2;
    expect(produceReady(state, mill)).toBe(true);
    expect(produceWaiting(state, mill)).toBe(false);
    const result = collectProduce(state, mill.id)!;
    expect(result.goods).toBe(p.goods);
    expect(state.goods.wheat).toBe(2);
    expect(state.goods.flour).toBe(p.goods);
  });

  it('collect duck eggs, baskets and pond fish like any batch', () => {
    const state = village();
    for (const kind of ['duck_house', 'basket_weaver', 'fish_pond'] as const) {
      const b = insertBuilding(state, kind, 10, 40 + Object.keys(BUILDINGS).indexOf(kind) % 5 * 3);
      state.time += BUILDINGS[kind].produce!.seconds;
      const good = BUILDINGS[kind].produce!.good;
      const before = state.goods[good];
      expect(collectProduce(state, b.id)).not.toBeNull();
      expect(state.goods[good]).toBe(before + BUILDINGS[kind].produce!.goods);
    }
  });
});

describe('leisure on the water', () => {
  function withHomeAnd(kind: 'jetty' | 'boathouse'): { state: GameState; home: Building } {
    const state = village();
    const home = insertBuilding(state, 'cottage', TOWNHALL_X + 6, TOWNHALL_Y);
    insertBuilding(state, kind, TOWNHALL_X + 9, TOWNHALL_Y);
    return { state, home };
  }

  it('lets homes near a jetty swim on warm clear days only', () => {
    const { state, home } = withHomeAnd('jetty');
    state.time = timeWith(state, 'clear');
    setHour(state, 0.5);
    expect(weatherAt(state)).toBe('clear');
    expect(waterHappiness(state, home)).toBe(SWIM_HAPPINESS);
    setHour(state, 0.29);
    expect(waterHappiness(state, home)).toBe(0);
    state.time = timeWith(state, 'rain');
    setHour(state, 0.5);
    expect(waterHappiness(state, home)).toBe(0);
  });

  it('lets homes near a boathouse go boating on fair days', () => {
    const { state, home } = withHomeAnd('boathouse');
    state.time = timeWith(state, 'cloudy');
    setHour(state, 0.5);
    expect(waterHappiness(state, home)).toBe(BOAT_HAPPINESS);
    const far = insertBuilding(state, 'cottage', TOWNHALL_X - 20, TOWNHALL_Y - 20);
    expect(waterHappiness(state, far)).toBe(0);
  });

  it('holds lantern nights on some dry nights, counted once each, for the whole village', () => {
    const state = village();
    insertBuilding(state, 'jetty', TOWNHALL_X + 9, TOWNHALL_Y);
    const home = insertBuilding(state, 'cottage', TOWNHALL_X - 20, TOWNHALL_Y - 20);
    let nights = 0;
    let found = -1;
    for (let night = 0; night < 60; night++) {
      state.localClock = night + 0.9;
      state.time = night * 270;
      if (lanternNight(state)) {
        nights++;
        if (found < 0) found = night;
      }
    }
    expect(nights).toBeGreaterThan(3);
    expect(nights).toBeLessThan(50);
    state.localClock = found + 0.9;
    state.time = found * 270;
    expect(lanternNightNumber(state)).toBe(found);
    // The small hours belong to the night before.
    expect(lanternNightNumber({ time: 0, localClock: found + 1.1 })).toBe(found);
    expect(waterHappiness(state, home)).toBe(LANTERN_HAPPINESS);
    stepWaterside(state);
    stepWaterside(state);
    expect(state.waterside.lanternNights).toBe(1);
    expect(state.events.filter((e) => e.type === 'lanterns')).toHaveLength(1);
    // Not by day, not below the level, not without a jetty or boathouse.
    state.localClock = found + 0.5;
    expect(lanternNight(state)).toBe(false);
    state.localClock = found + 0.9;
    state.level = LANTERN_LEVEL - 1;
    expect(lanternNight(state)).toBe(false);
    const bare = village();
    bare.localClock = found + 0.9;
    bare.time = state.time;
    expect(lanternNight(bare)).toBe(false);
  });

  it('keeps lantern nights out of the news after time away', () => {
    const state = village();
    insertBuilding(state, 'jetty', TOWNHALL_X + 9, TOWNHALL_Y);
    fastForward(state, 2 * 3600);
    expect(state.events.some((e) => e.type === 'lanterns')).toBe(false);
    expect(state.waterside.lanternNights).toBeGreaterThan(0);
  });
});

describe('water goals', () => {
  it('ask for a fish, then a duck house, a fuller fish book, a boathouse, lanterns and a water mill', () => {
    const ids = QUESTS.map((q) => q.id);
    for (const id of ['fish1', 'duckhouse', 'fishbook4', 'boathouse', 'lanterns', 'watermill']) expect(ids).toContain(id);
    expect(ids.indexOf('fish1')).toBeLessThan(ids.indexOf('duckhouse'));
    expect(ids.indexOf('duckhouse')).toBeLessThan(ids.indexOf('fishbook4'));
    expect(ids.indexOf('fishing')).toBeLessThan(ids.indexOf('watermill'));
    // Each building goal asks for a building the player can build by then.
    expect(BUILDINGS.jetty.level).toBeLessThanOrEqual(3);
  });

  it('pays for the first fish', () => {
    const state = village();
    state.quest = QUESTS.findIndex((q) => q.id === 'fish1');
    state.time = 600;
    const fish = firstFish(state, true);
    const spot = dryNear(state, fish.x, fish.y, 3)!;
    insertBuilding(state, 'boathouse', spot.x, spot.y);
    const coins = state.coins;
    catchFish(state, fish.place);
    const fishCoins = state.coins - coins;
    checkQuests(state);
    expect(QUESTS[state.quest]!.id).not.toBe('fish1');
    expect(state.coins - coins - fishCoins).toBe(QUESTS.find((q) => q.id === 'fish1')!.reward);
  });
});

describe('saving life on the water', () => {
  it('keeps the fish book, the catches and the lantern nights', () => {
    const state = village();
    state.waterside.book = { minnow: 3, moonfin: 1 };
    state.waterside.caught = 4;
    state.waterside.taken.set(17, 99);
    state.waterside.lanternNights = 2;
    state.waterside.lastLanternNight = 12;
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 1))), true)!;
    expect(loaded.waterside.book).toEqual({ minnow: 3, moonfin: 1 });
    expect(loaded.waterside.caught).toBe(4);
    expect(loaded.waterside.taken.get(17)).toBe(99);
    expect(loaded.waterside.lanternNights).toBe(2);
    expect(loaded.waterside.lastLanternNight).toBe(12);
  });

  it('starts an older save with an empty fish book, and refuses a broken one', () => {
    const state = village();
    const data = serialize(state, 1) as unknown as Record<string, unknown>;
    delete data.w;
    const loaded = deserialize(data)!;
    expect(loaded.waterside.caught).toBe(0);
    expect(loaded.waterside.book).toEqual({});
    expect(deserialize({ ...data, w: { b: {}, c: -1, t: [], n: 0, l: -1 } })).toBeNull();
    expect(deserialize({ ...data, w: { b: { shark: 1 }, c: 0, t: [], n: 0, l: -1 } }, true)).toBeNull();
    expect(deserialize({ ...data, w: { b: { shark: 1 }, c: 0, t: [], n: 0, l: -1 } })).not.toBeNull();
  });

  it('runs the rules with fish about without changing anything it should not', () => {
    const state = village();
    const before = JSON.stringify(serialize(state, 1).g);
    stepEconomy(state, 60);
    expect(JSON.stringify(serialize(state, 1).g)).toBe(before);
    expect(timeOfDay(state)).toBeGreaterThan(0);
    expect(DAY_SECONDS).toBeGreaterThan(0);
  });
});
