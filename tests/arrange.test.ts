import { describe, expect, it } from 'vitest';
import {
  applyLayout, canUndo, drop, fixedBy, freeSpot, isSmall, layoutProblem, lift, newStep, putAway, spotError, spotsOf, startEdit, undo,
  type Edit, type Spot,
} from '../src/sim/arrange';
import { BUILDINGS, MAP_H, MAP_W, type BuildingKind } from '../src/sim/defs';
import { deserialize, serialize, type SaveData } from '../src/sim/save';
import { step } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, centreOf, insertBuilding, markCanal, newGame, placementError, refreshCapacity, regionAt, removeBuilding, tileIndex,
  townHall, xpForLevel, type Building, type GameState,
} from '../src/sim/state';
import { spawnCitizen } from '../src/sim/citizens';

/** Clears what grew wild and lays a building there. */
function put(s: GameState, kind: BuildingKind, x: number, y: number): Building {
  const def = BUILDINGS[kind];
  for (let v = 0; v < def.h; v++) {
    for (let u = 0; u < def.w; u++) {
      const id = s.grid[tileIndex(x + u, y + v)];
      if (!id) continue;
      const b = s.byId.get(id)!;
      const d = BUILDINGS[b.kind];
      for (let j = 0; j < d.h; j++) for (let i = 0; i < d.w; i++) s.grid[tileIndex(b.x + i, b.y + j)] = 0;
      s.byId.delete(id);
      s.buildings.splice(s.buildings.indexOf(b), 1);
    }
  }
  return insertBuilding(s, kind, x, y);
}

/** Where `kind` can go, nearest the hall first. */
function place(s: GameState, kind: BuildingKind): Building {
  let best: Spot | null = null;
  let bestD = Infinity;
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const d = Math.hypot(x - TOWNHALL_X, y - TOWNHALL_Y);
      if (d < bestD && placementError(s, kind, x, y, true) === null) {
        best = { id: 0, x, y };
        bestD = d;
      }
    }
  }
  expect(best, `room for a ${kind}`).not.toBeNull();
  return insertBuilding(s, kind, best!.x, best!.y);
}

/** A village with something of every kind that has a rule of its own, and everything that must survive a move. */
function village(seed = 7): GameState {
  const s = newGame(seed);
  s.owned.fill(1);
  s.level = 10;
  s.xp = xpForLevel(10);
  s.coins = 5000;
  s.time = 5000;
  const home = place(s, 'cottage');
  home.residents = 3;
  home.happiness = 71;
  for (let i = 0; i < 3; i++) spawnCitizen(s, home);
  const field = place(s, 'field');
  field.crop = { kind: 'corn', plantedAt: 4321 };
  field.assign = 'corn';
  const coop = place(s, 'coop');
  coop.batchStart = 4900;
  const site = place(s, 'construction_site');
  site.construction = { kind: 'bakery', startedAt: 4990 };
  s.sites.push(site);
  for (const kind of ['barn', 'well', 'market', 'jetty', 'bridge', 'quarry', 'fishing_dock', 'water_mill', 'fence', 'fence', 'bench'] as const) place(s, kind);
  // A stretch of path in the western region, for the caravan stop to stand by.
  for (let y = 44; y < 49; y++) put(s, 'road', 6, y);
  put(s, 'caravan_stop', 7, 45);
  // Being improved while it is moved.
  const barn = one(s, 'barn');
  barn.improvement = { to: 'barn_2', startedAt: 4980 };
  s.sites.push(barn);
  refreshCapacity(s);
  return s;
}

/** The village's own building of a kind. */
const one = (s: GameState, kind: BuildingKind): Building => s.buildings.find((b) => b.kind === kind && b.id >= s.wildBelow)!;

/** The whole save without where things stand. */
function besidesPlaces(s: GameState): Omit<SaveData, 'b' | 'trees'> & { b: unknown[] } {
  const { b, trees: _, ...rest } = serialize(s, 0);
  return { ...rest, b: b.map(([id, kind, , , ...more]) => [id, kind, ...more]) };
}
const places = (s: GameState): string[] => s.buildings.map((b) => `${b.id}@${b.x},${b.y}`).sort();

/** The grid says exactly what the buildings say. */
function expectSound(s: GameState): void {
  const grid = new Int32Array(MAP_W * MAP_H);
  for (const b of s.buildings) {
    const def = BUILDINGS[b.kind];
    for (let v = 0; v < def.h; v++) {
      for (let u = 0; u < def.w; u++) {
        expect(grid[tileIndex(b.x + u, b.y + v)], 'nothing stands on anything else').toBe(0);
        grid[tileIndex(b.x + u, b.y + v)] = b.id;
      }
    }
  }
  expect(s.grid).toEqual(grid);
}

/** Somewhere else a building fits: the `skip`th such place, going round. */
function free(s: GameState, id: number, skip = 0, where: (x: number, y: number) => boolean = () => true): Spot {
  const b = s.byId.get(id)!;
  const e = startEdit(s);
  lift(e, id);
  const spots: Spot[] = [];
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      if ((x !== b.x || y !== b.y) && where(x, y) && !spotError(e, id, x, y)) spots.push({ id, x, y });
    }
  }
  expect(spots.length).toBeGreaterThan(0);
  return spots[skip % spots.length]!;
}

describe('taking over a new layout', () => {
  it('moves a building with all it holds, and nothing else changes', () => {
    const s = village();
    const before = besidesPlaces(s);
    const events = s.events.length;
    for (const kind of ['cottage', 'field', 'coop', 'construction_site', 'barn', 'townhall'] as const) {
      const b = one(s, kind) ?? townHall(s)!;
      const spot = free(s, b.id, 40);
      expect(applyLayout(s, [spot])).toBeNull();
      expect({ x: b.x, y: b.y }).toEqual({ x: spot.x, y: spot.y });
      expectSound(s);
    }
    expect(besidesPlaces(s)).toEqual(before);
    expect(s.events).toHaveLength(events);
  });

  it('is all or nothing', () => {
    const s = village();
    const barn = one(s, 'barn');
    const well = one(s, 'well');
    const was = places(s);
    const rev = s.rev;
    const problem = applyLayout(s, [free(s, barn.id), { id: well.id, x: -1, y: 4 }]);
    expect(problem).toEqual({ id: well.id, error: 'bounds' });
    expect(places(s)).toEqual(was);
    expect(s.rev).toBe(rev);
    expectSound(s);
  });

  it('lets two buildings change places, and refuses two on the same ground', () => {
    const s = village();
    const a = one(s, 'cottage');
    const b = one(s, 'field');
    const [pa, pb] = [{ x: a.x, y: a.y }, { x: b.x, y: b.y }];
    expect(applyLayout(s, [{ id: a.id, ...pb }, { id: b.id, ...pa }])).toBeNull();
    expect({ x: a.x, y: a.y }).toEqual(pb);
    expectSound(s);
    const spot = free(s, a.id);
    expect(applyLayout(s, [spot, { ...spot, id: b.id }])?.error).toBe('occupied');
    expectSound(s);
  });

  it('holds every rule of building: land, water, region, bank, path and shore', () => {
    const s = village();
    const refused = (kind: BuildingKind, x: number, y: number): string | undefined => {
      const b = one(s, kind);
      const e = startEdit(s);
      lift(e, b.id);
      const error = placementError(e.state, kind, x, y, true);
      expect(error).not.toBeNull();
      const problem = applyLayout(s, [{ id: b.id, x, y }]);
      expect(problem?.id).toBe(b.id);
      return problem?.error;
    };
    const dry = free(s, one(s, 'barn').id, 0, (x, y) => regionAt(x, y) === 'valley');
    expect(refused('quarry', dry.x, dry.y)).toBe('region');
    expect(refused('jetty', dry.x, dry.y)).toBe('shore');
    const pond = s.water.findIndex((w, i) => w === 1 && s.water[i + 1] === 1 && regionAt(i % MAP_W, Math.floor(i / MAP_W)) === 'valley');
    expect(refused('barn', pond % MAP_W, Math.floor(pond / MAP_W))).toBe('water');
    const plot = 9;
    s.owned[plot] = 0;
    expect(refused('well', 12 + 5, 12 + 5)).toBe('wild');
  });

  it('refuses to take the path from under a caravan stop, unless both go', () => {
    const s = village();
    const stop = one(s, 'caravan_stop');
    const touches = (r: Building): boolean => r.x >= stop.x - 1 && r.x <= stop.x + 2 && r.y >= stop.y - 1 && r.y <= stop.y + 2;
    const beside = s.buildings.filter((b) => b.kind === 'road' && touches(b));
    expect(beside.length).toBeGreaterThan(1);
    const away = beside.map((r, i) => free(s, r.id, i, (x) => x > 40));
    expect(applyLayout(s, away)).toEqual({ id: stop.id, error: 'beside' });
    // One of them left beside it is enough.
    expect(applyLayout(s, away.slice(1))).toBeNull();
    // Moved together, the stop and its path are fine wherever that is allowed.
    const path = beside[0]!;
    let near: Spot | null = null;
    for (let i = 0; i < 60 && !near; i++) {
      const to = free(s, path.id, i * 7, (x, y) => regionAt(x, y) === 'road' && y > 52);
      const e = startEdit(s);
      drop(e, path.id, lift(e, path.id), to.x, to.y);
      const from = lift(e, stop.id)!;
      near = freeSpot(e, stop.id, to.x, to.y, (x, y) => Math.hypot(x - to.x, y - to.y) < 4);
      if (!near) continue;
      expect(drop(e, stop.id, from, near.x, near.y)).toBeNull();
      expect(applyLayout(s, spotsOf(e, s))).toBeNull();
      expect(stop).toMatchObject({ x: near.x, y: near.y });
      expectSound(s);
    }
    expect(near, 'somewhere with room for both').not.toBeNull();
  });

  it('leaves alone what was already against a rule, but not where it is moved', () => {
    const s = village();
    const stop = one(s, 'caravan_stop');
    for (const r of s.buildings.filter((b) => b.kind === 'road')) removeBuilding(s, r.id);
    expect(applyLayout(s, [free(s, one(s, 'barn').id)])).toBeNull();
    expect(layoutProblem(s, [{ id: stop.id, x: stop.x, y: stop.y + 3 }])).toMatchObject({ id: stop.id });
    // Nor may anything be laid on top of it.
    expect(layoutProblem(s, [{ id: one(s, 'well').id, x: stop.x, y: stop.y }])).not.toBeNull();
  });

  it('moves neither what grew wild, nor what stands on land that is not the village\'s, nor anything twice', () => {
    const s = village();
    const tree = s.buildings.find((b) => b.id < s.wildBelow && b.kind.startsWith('tree_'))!;
    expect(fixedBy(s, tree)).toBe('wild');
    expect(applyLayout(s, [{ id: tree.id, x: tree.x + 1, y: tree.y }])).not.toBeNull();
    const barn = one(s, 'barn');
    const spot = free(s, barn.id);
    expect(applyLayout(s, [spot, spot])).not.toBeNull();
    expect(applyLayout(s, [{ id: 999_999, x: 1, y: 1 }])).not.toBeNull();
    expect(applyLayout(s, [{ ...spot, x: spot.x + 0.5 }])?.error).toBe('bounds');
  });

  it('leaves canals dug, and a tree felled under a moved building does not grow back into it', () => {
    const s = village();
    const barn = one(s, 'barn');
    const tree = s.buildings.find((b) => b.kind === 'tree_oak' && b.id < s.wildBelow
      && !placementError({ ...s, grid: s.grid.map((id) => (id === b.id ? 0 : id)) }, 'barn', b.x, b.y, true))!;
    removeBuilding(s, tree.id);
    expect(s.regrowth).toHaveLength(1);
    const canals = [...s.canals];
    expect(applyLayout(s, [{ id: barn.id, x: tree.x, y: tree.y }])).toBeNull();
    expect(s.regrowth).toHaveLength(0);
    expect([...s.canals]).toEqual(canals);
    expect(deserialize(serialize(s, 0), true)).not.toBeNull();
  });
});

describe('villagers after a move', () => {
  it('are at home where it now stands, forget old routes, and walk on without getting stuck', () => {
    const s = village();
    for (let i = 0; i < 400; i++) step(s, 0.1);
    const home = one(s, 'cottage');
    const out = s.citizens.find((c) => !c.hidden) ?? s.citizens[0]!;
    out.state = 'going';
    out.hidden = false;
    out.path = [tileIndex(3, 3)];
    const rng = s.rng;
    expect(applyLayout(s, [free(s, home.id, 60)])).toBeNull();
    expect(s.rng).toBe(rng);
    expect(out.path).toEqual([]);
    for (const c of s.citizens) if (c.state === 'home') expect({ x: c.x, y: c.y }).toEqual(centreOf(home));
    for (let i = 0; i < 3000; i++) step(s, 0.1);
    expect(s.citizens.filter((c) => c.home === home.id)).toHaveLength(home.residents);
    expectSound(s);
  });
});

describe('the draft', () => {
  const everything = (s: GameState): string => JSON.stringify([serialize(s, 0), s.rev, s.citizens, [...s.grid]]);

  it('never touches the village until it is taken over', () => {
    const s = village();
    const was = everything(s);
    const e = startEdit(s);
    const barn = one(s, 'barn');
    const spot = free(s, barn.id);
    expect(drop(e, barn.id, lift(e, barn.id), spot.x, spot.y)).toBeNull();
    putAway(e, one(s, 'fence').id);
    expect(everything(s)).toBe(was);
    expect(spotsOf(e, s)).toEqual([spot]);
  });

  it('puts a piece back where it was when it does not fit, and says why', () => {
    const s = village();
    const e = startEdit(s);
    const barn = one(s, 'barn');
    const hall = townHall(s)!;
    expect(drop(e, barn.id, lift(e, barn.id), hall.x, hall.y)).toBe('occupied');
    expect(e.state.byId.get(barn.id)).toMatchObject({ x: barn.x, y: barn.y });
    expect(canUndo(e)).toBe(false);
    expectSound(e.state);
  });

  it('undoes a step at a time, a whole sweep at once, back to the start', () => {
    const s = village();
    const e = startEdit(s);
    const was = places(s);
    const barn = one(s, 'barn');
    newStep(e);
    const spot = free(s, barn.id);
    drop(e, barn.id, lift(e, barn.id), spot.x, spot.y);
    const after = places(e.state);
    newStep(e);
    const small = [...e.pieces.values()].filter((b) => isSmall(b.kind) && b.kind !== 'road').map((b) => b.id);
    expect(small.length).toBeGreaterThan(2);
    for (const id of small) expect(putAway(e, id)).toBe(true);
    expect(e.tray).toEqual(small);
    newStep(e);
    const again = freeSpot(e, small[0]!, TOWNHALL_X, TOWNHALL_Y, () => true)!;
    drop(e, small[0]!, null, again.x, again.y);
    expect(e.tray).not.toContain(small[0]);
    undo(e);
    expect(e.tray).toContain(small[0]);
    undo(e);
    expect(e.tray).toEqual([]);
    expect(places(e.state)).toEqual(after);
    undo(e);
    expect(places(e.state)).toEqual(was);
    expect(undo(e)).toBe(false);
    expect(spotsOf(e, s)).toEqual([]);
    expectSound(e.state);
  });
});

describe('no sequence of edits changes anything but places', () => {
  it.each([1, 2, 3, 4, 5, 6])('seed %i: three hundred random moves, put aways and undos, then Done', (seed) => {
    const s = village(seed);
    const start = places(s);
    markCanal(s, ...canalSpot(s));
    const before = besidesPlaces(s);
    const totals = { population: s.population, rng: s.rng, next: s.nextId, coins: s.coins, storage: s.storage, stored: [s.food, s.wood, s.stone] };
    let r = seed * 7919;
    const rand = (n: number): number => {
      r = (Math.imul(r, 1103515245) + 12345) & 0x7fffffff;
      return r % n;
    };
    const e: Edit = startEdit(s);
    const ids = [...e.pieces.keys()];
    for (let i = 0; i < 300; i++) {
      newStep(e);
      const id = ids[rand(ids.length)]!;
      const roll = rand(10);
      if (roll < 5) {
        const from = lift(e, id);
        if (from) drop(e, id, from, from.x + rand(25) - 12, from.y + rand(25) - 12);
      } else if (roll < 7) putAway(e, id);
      else if (roll < 8) undo(e);
      else if (e.tray.length) {
        const t = e.tray[rand(e.tray.length)]!;
        const spot = freeSpot(e, t, rand(MAP_W), rand(MAP_H), () => true);
        if (spot) drop(e, t, null, spot.x, spot.y);
      }
      expect(e.tray.length + e.state.buildings.length).toBe(s.buildings.length);
    }
    expectSound(e.state);
    for (const t of [...e.tray]) {
      const spot = freeSpot(e, t, TOWNHALL_X, TOWNHALL_Y, () => true);
      if (spot) drop(e, t, null, spot.x, spot.y);
    }
    if (e.tray.length === 0) {
      const spots = spotsOf(e, s);
      const problem = applyLayout(s, spots);
      if (!problem) expect(places(s)).toEqual(places(e.state));
      else expect(['beside', 'shore']).toContain(problem.error);
    }
    expectSound(s);
    expect(besidesPlaces(s)).toEqual(before);
    refreshCapacity(s);
    expect({ population: s.population, rng: s.rng, next: s.nextId, coins: s.coins, storage: s.storage, stored: [s.food, s.wood, s.stone] }).toEqual(totals);
    // Undone to the end, the draft is the village it began as.
    while (undo(e));
    expect(places(e.state)).toEqual(start);
    expect(e.tray).toEqual([]);
    expectSound(e.state);
    // The save loads as it would from a stranger's backup code.
    expect(deserialize(serialize(s, 0), true)).not.toBeNull();
  });
});

function canalSpot(s: GameState): [number, number] {
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) if (!placementError(s, 'canal', x, y, true)) return [x, y];
  throw new Error('no bank');
}
