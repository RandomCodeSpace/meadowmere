// What drives on the paths: only where it can, without jumps, to the right, and stopping for villagers.
import { describe, expect, it } from 'vitest';
import { DRIVES, KEEP_RIGHT, MAX_VEHICLES, MIN_NETWORK, Traffic, wayLength, wayPoint } from '../src/render/traffic';
import { allModelKeys } from '../src/render/pack';
import { PATH_STYLES, type BuildingKind } from '../src/sim/defs';
import { LAST_AGE, merchantModel, vehicleModel } from '../src/sim/looks';
import { emptyState, insertBuilding, newGame, removeBuilding, tileIndex, type Citizen, type GameState } from '../src/sim/state';
import { readModel } from '../tools/assets.mjs';

/** A village drawn as a plan from tile (10, 10): # is a path, M a market, W a workshop, = a square of paving. */
function village(...rows: string[]): GameState {
  const state = emptyState(5);
  state.water.fill(0);
  rows.forEach((row, y) => [...row].forEach((mark, x) => {
    const kind = ({ '#': 'road', M: 'market', W: 'workshop' } as Record<string, BuildingKind | undefined>)[mark];
    if (kind) insertBuilding(state, kind, 10 + x, 10 + y);
  }));
  return state;
}

const TOWN = [
  'M.....W..   ',
  '..........  ',
  '############',
  '   #    #   ',
  '   #    #   ',
  '   ######W. ',
  '      #  .. ',
  '      ###   ',
];

function seeded(seed: number): () => number {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

const walker = (x: number, y: number, dirX: number, dirY: number, walking: boolean): Citizen => ({ x, y, px: x, py: y, dirX, dirY, walking, hidden: false }) as Citizen;

describe('the way through a tile', () => {
  it('starts and ends where the next tile takes over, facing the same way, on the right-hand side', () => {
    const a = { x: 0, y: 0, dx: 0, dy: 0 };
    const b = { x: 0, y: 0, dx: 0, dy: 0 };
    const step = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
    for (const keep of [0, KEEP_RIGHT]) {
      for (let from = 0; from < 4; from++) {
        for (let to = 0; to < 4; to++) {
          const length = wayLength(from, to, keep);
          wayPoint(5, 5, from, to, length, keep, a);
          const next = [5 + step[to]![0], 5 + step[to]![1]] as const;
          wayPoint(next[0], next[1], (to + 2) & 3, to, 0, keep, b);
          expect(a.x).toBeCloseTo(b.x, 6);
          expect(a.y).toBeCloseTo(b.y, 6);
          // A tram that goes back keeps facing the way it came.
          const same = keep === 0 && from === to ? -1 : 1;
          expect(a.dx * same).toBeCloseTo(b.dx, 6);
          expect(a.dy * same).toBeCloseTo(b.dy, 6);
          // No jump and no stop on the way.
          let px = NaN, py = NaN;
          for (let i = 0; i <= 200; i++) {
            wayPoint(5, 5, from, to, (length * i) / 200, keep, a);
            if (i) expect(Math.hypot(a.x - px, a.y - py)).toBeLessThan((length / 200) * 1.01 + 1e-9);
            expect(Math.hypot(a.dx, a.dy)).toBeCloseTo(1, 6);
            px = a.x; py = a.y;
          }
        }
      }
    }
  });
});

describe('traffic', () => {
  it('needs paths that hang together for six tiles', () => {
    expect(MIN_NETWORK).toBe(6);
    for (const [rows, tiles] of [[['M.'], 0], [['#####'], 0], [['###', '   ', '###'], 0], [['######'], 6]] as [string[], number][]) {
      const traffic = new Traffic(seeded(3));
      traffic.read(village(...rows), 1);
      expect(traffic.tiles).toHaveLength(tiles);
      for (let i = 0; i < 600; i++) traffic.update([], 0.1, false);
      expect(traffic.vehicles.length > 0).toBe(tiles > 0);
    }
  });

  it('leaves the old road over wild land alone: a new village has no traffic', () => {
    const state = newGame(20261221);
    const wild = state.buildings.filter((b) => b.kind === 'road');
    expect(wild.length).toBeGreaterThanOrEqual(MIN_NETWORK);
    const traffic = new Traffic(seeded(3));
    traffic.read(state, 1);
    expect(traffic.tiles).toHaveLength(0);
    expect(traffic.capacity(false)).toBe(0);
  });

  it('fills the streets even when the only workplaces are two side by side on a road of their own', () => {
    const state = village(
      '############################',
      '                            ',
      '                            ',
      'W.                          ',
      '..                          ',
      '########                    ',
      '  W.                        ',
      '  ..                        ',
    );
    for (const age of [1, 2, 3, 5]) {
      const traffic = new Traffic(seeded(age * 13));
      traffic.read(state, age);
      const streets = new Set<number>();
      let sum = 0;
      for (let i = 0; i < 6000; i++) {
        traffic.update([], 0.05, false);
        if (i < 1200) continue;
        sum += traffic.vehicles.length;
        for (const v of traffic.vehicles) streets.add(traffic.network[v.tile]!);
      }
      expect(streets.size, `age ${age}`).toBe(2);
      expect(sum / 4800, `age ${age}`).toBeGreaterThan(traffic.capacity(false) * 0.6);
    }
  });

  it('drives on undisturbed while things change that are no matter to the streets', () => {
    const state = village(...TOWN);
    const traffic = new Traffic(seeded(8));
    traffic.read(state, 2);
    let v = traffic.vehicles[0];
    while (!v) {
      traffic.update([], 0.05, false);
      v = traffic.vehicles.find((q) => q.route.length > 1);
    }
    const route = [...v.route];
    insertBuilding(state, 'tree_oak', 40, 40);
    traffic.read(state, 2);
    expect(v.route).toEqual(route);
    insertBuilding(state, 'road', 40, 41);
    traffic.read(state, 2);
    expect(v.route).toHaveLength(0);
  });

  it('drives every age about the village for five minutes: on its paths, without jumps, never too many, never through each other', () => {
    const state = village(...TOWN);
    for (let age = 1; age <= DRIVES.length; age++) {
      const traffic = new Traffic(seeded(age * 77));
      traffic.read(state, age);
      const last = new Map<number, { x: number; y: number }>();
      let most = 0, trips = 0, close = 0, moving = 0;
      for (let i = 0; i < 9000; i++) {
        traffic.update([], 1 / 30, false);
        most = Math.max(most, traffic.vehicles.length);
        for (const v of traffic.vehicles) {
          const p = last.get(v.id);
          if (p) {
            const gone = Math.hypot(v.x - p.x, v.y - p.y);
            expect(gone, `age ${age}`).toBeLessThan(DRIVES[age - 1]!.speed / 30 + 0.03);
            if (gone > 1e-4) moving++;
          } else trips++;
          last.set(v.id, { x: v.x, y: v.y });
          expect(traffic.links[tileIndex(Math.floor(v.x - v.dx * 0.01), Math.floor(v.y - v.dy * 0.01))], `age ${age}`).not.toBe(0);
          for (const o of traffic.vehicles) if (o.id < v.id && o.size === 1 && v.size === 1 && Math.hypot(o.x - v.x, o.y - v.y) < 0.3) close++;
        }
      }
      expect(most, `age ${age}`).toBeLessThanOrEqual(Math.min(MAX_VEHICLES, traffic.capacity(false)));
      expect(most, `age ${age}`).toBeGreaterThan(0);
      expect(trips, `age ${age}`).toBeGreaterThan(1);
      expect(moving, `age ${age}`).toBeGreaterThan(2000);
      expect(close, `age ${age}: frames in which two are on one spot`).toBeLessThan(30);
    }
  });

  it('keeps the tram on the rails: one to a line, and none where a square has no rails', () => {
    const traffic = new Traffic(seeded(9));
    traffic.read(village('##########', '    ##    '), PATH_STYLES.indexOf('setts') + 1);
    expect(DRIVES[PATH_STYLES.indexOf('setts')]!.rails).toBe(true);
    // The square in the middle cuts the line in two, each too short.
    expect(traffic.tiles).toHaveLength(0);
    traffic.read(village('##########'), 4);
    expect(traffic.capacity(false)).toBe(1);
    for (let i = 0; i < 1200; i++) traffic.update([], 0.05, false);
    for (const v of traffic.vehicles) expect(v.y).toBeCloseTo(10.5, 6);
  });

  it('stops for a villager in its way, goes on when they have gone, and passes one who comes the other way', () => {
    const state = village('####################');
    const drive = (citizens: Citizen[]): number => {
      const traffic = new Traffic(seeded(21));
      traffic.read(state, 5);
      while (traffic.vehicles.length === 0) traffic.update([], 0.05, false);
      const v = traffic.vehicles[0]!;
      traffic.vehicles.length = 1;
      Object.assign(v, { tile: tileIndex(12, 10), from: 3, to: 1, d: 0, route: [1, 1, 1, 1, 1, 1, 1, 1], rest: 0, speed: 1, size: 1, trips: 3, id: 1 });
      for (let i = 0; i < 80; i++) { traffic.update(citizens, 0.05, false); traffic.vehicles.length = 1; }
      return v.x;
    };
    const free = drive([]);
    expect(free).toBeGreaterThan(16.5);
    const stopped = drive([walker(15.5, 10.5, 0, 1, false)]);
    expect(stopped).toBeLessThan(15.2);
    expect(stopped).toBeGreaterThan(13.5);
    expect(drive([walker(15.5, 10.5, -1, 0, true)])).toBeCloseTo(free, 5);
  });

  it('draws villagers to the right of the path, and beside a vehicle instead of in it', () => {
    const traffic = new Traffic(seeded(21));
    traffic.read(village('####################'), 1);
    const out = { x: 0, y: 0 };
    expect(traffic.stepAside(walker(15.5, 10.5, 1, 0, true), out)).toEqual({ x: -0, y: KEEP_RIGHT });
    expect(traffic.stepAside(walker(15.5, 14.5, 1, 0, true), out)).toEqual({ x: -0, y: 0 });
    while (traffic.vehicles.length === 0) traffic.update([], 0.05, false);
    const v = Object.assign(traffic.vehicles[0]!, { x: 15.5, y: 10.7, dx: 1, dy: 0, size: 1 });
    traffic.vehicles.length = 1;
    for (let x = 14; x <= 17; x += 0.05) {
      for (const dirX of [1, -1]) {
        const c = walker(x, 10.5, dirX, 0, true);
        traffic.stepAside(c, out);
        const along = Math.abs(x + out.x - v.x);
        if (along < DRIVES[0]!.length / 2) expect(Math.abs(c.y + out.y - v.y)).toBeGreaterThan(0.33);
      }
    }
  });

  it('leaves a path that is taken up, and has fewer vehicles at night', () => {
    const state = village(...TOWN);
    const traffic = new Traffic(seeded(4));
    traffic.read(state, 2);
    let most = 0;
    for (let i = 0; i < 4000; i++) {
      traffic.update([], 0.05, false);
      most = Math.max(most, traffic.vehicles.length);
    }
    expect(most).toBeGreaterThan(1);
    expect(traffic.capacity(true)).toBeLessThan(traffic.capacity(false));
    for (const b of [...state.buildings]) if (b.kind === 'road') removeBuilding(state, b.id);
    traffic.read(state, 2);
    expect(traffic.vehicles).toHaveLength(0);
    expect(traffic.capacity(false)).toBe(0);
  });

  it('has a model for what drives and for the merchant in every age, and packs those the game can reach', () => {
    const packed = allModelKeys();
    for (let age = 1; age <= 7; age++) {
      for (const key of [vehicleModel(age), merchantModel(age)]) {
        expect(readModel(key), key).not.toBeNull();
        expect(packed.includes(key), key).toBe(age <= LAST_AGE);
      }
    }
  });
});
