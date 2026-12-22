// The merchant and the caravan on their way: the picture keeps to the rules' clock.
import { describe, expect, it } from 'vitest';
import { Trip, VISITOR_SPEED, Visit, driveOver, planDrives, wayIn, type Berth } from '../src/render/visitors';
import { allModelKeys } from '../src/render/pack';
import { ERAS } from '../src/sim/defs';
import { caravanModel } from '../src/sim/looks';
import { ROAD_Y, emptyState, insertBuilding, type GameState } from '../src/sim/state';
import { readModel } from '../tools/assets.mjs';

/** The old western road across the outer ring, on open ground. */
function land(road = 12): GameState {
  const state = emptyState(5);
  state.water.fill(0);
  for (let x = 0; x < road; x++) insertBuilding(state, 'road', x, ROAD_Y);
  return state;
}
const berth: Berth = { x: 7, y: ROAD_Y + 2.5, tileX: 6, tileY: ROAD_Y + 2, long: 2, aside: 0 };

describe('a way to drive', () => {
  it('goes from corner to corner in even steps, with round corners and no jumps', () => {
    const trip = new Trip([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 4 }]);
    expect(trip.length).toBeGreaterThan(8.5);
    expect(trip.length).toBeLessThan(9);
    const p = { x: 0, y: 0, dx: 0, dy: 0 };
    let lx = 0, ly = 0;
    for (let d = 0; d <= trip.length; d += 0.05) {
      trip.place(d, p);
      expect(Math.hypot(p.x - lx, p.y - ly)).toBeLessThan(0.0501);
      expect(Math.hypot(p.dx, p.dy)).toBeCloseTo(1, 5);
      lx = p.x; ly = p.y;
    }
    trip.place(99, p);
    expect([p.x, p.y]).toEqual([5, 4]);
  });
});

describe('the visitors', () => {
  it('come over the old western road from past the edge of the map, park facing east and drive on forwards', () => {
    const state = land();
    const { arrive, leave } = planDrives(state, berth);
    const p = { x: 0, y: 0, dx: 0, dy: 0 };
    arrive!.place(0, p);
    expect(p.x).toBeLessThan(-5);
    arrive!.place(arrive!.length, p);
    expect([p.x, p.y]).toEqual([berth.x, berth.y]);
    expect(p.dx).toBeGreaterThan(0.9);
    leave!.place(0.1, p);
    expect(p.x).toBeGreaterThan(berth.x);
    leave!.place(leave!.length, p);
    expect(p.x).toBeLessThan(-5);
  });

  it('keep to the middle of the road until the tile beside the stop, and only then turn in', () => {
    const state = land();
    // The stop itself stands between the road and its lane.
    insertBuilding(state, 'caravan_stop', 6, ROAD_Y + 1);
    const { arrive, leave } = planDrives(state, berth);
    const p = { x: 0, y: 0, dx: 0, dy: 0 };
    for (const [trip, turnsAt] of [[arrive!, 5.5], [leave!, 8.5]] as const) {
      for (let d = 0; d < trip.length; d += 0.05) {
        trip.place(d, p);
        if (Math.abs(p.x - turnsAt) > 0.51 && (p.x < 5 || trip === leave) && p.y < ROAD_Y + 1.5) expect(p.y).toBeCloseTo(ROAD_Y + 0.5, 2);
        // Off the road it is never further out than its lane, nor west of the place where it turns.
        if (p.y > ROAD_Y + 1.01) expect(p.x).toBeGreaterThan(5.4);
      }
    }
  });

  it('cross open ground the shortest way where no path leads on, and go round what stands there', () => {
    const state = land();
    expect(driveOver(state, { x: 0, y: ROAD_Y }, { x: 11, y: ROAD_Y })).toHaveLength(12);
    const way = wayIn(state, 30, ROAD_Y + 10)!.points;
    // To the end of the road, then one straight line.
    expect(way.filter((q) => q.y !== ROAD_Y + 0.5).length).toBeLessThanOrEqual(2);
    for (let y = 0; y < 90; y++) insertBuilding(state, 'rock', 20, y);
    const round = wayIn(state, 30, ROAD_Y + 10)!.points;
    expect(Math.max(...round.map((q) => q.y))).toBeGreaterThan(90);
  });

  it('park at the very moment the rules have them arrive, and go when the rules have them gone', () => {
    const state = land();
    const visit = new Visit();
    const at = 400;
    let came = 0, last = { x: NaN, y: NaN };
    for (let t = 0; t < at; t += 0.1) {
      visit.update(state, t, false, at, () => berth);
      if (visit.phase !== 'coming') continue;
      came ||= t;
      if (!Number.isNaN(last.x)) expect(Math.hypot(visit.place.x - last.x, visit.place.y - last.y)).toBeLessThan(VISITOR_SPEED * 0.1 + 0.01);
      last = { x: visit.place.x, y: visit.place.y };
    }
    expect(came).toBeGreaterThan(at - 60);
    expect(Math.hypot(last.x - berth.x, last.y - berth.y)).toBeLessThan(0.15);
    // The rules look once a second: it waits where it parks.
    visit.update(state, at + 0.7, false, at, () => berth);
    expect(visit.phase).toBe('coming');
    expect(visit.place.x).toBeCloseTo(berth.x, 5);
    visit.update(state, at + 0.8, true, 0, () => berth);
    expect(visit.phase).toBe('here');
    visit.update(state, 900, false, 4000, () => berth);
    expect(visit.phase).toBe('going');
    visit.update(state, 1000, false, 4000, () => berth);
    expect(visit.phase).toBe('away');
  });

  it('are simply there in a village that was loaded or is being rearranged, and never drive off out of one', () => {
    const visit = new Visit();
    const state = land();
    visit.update(state, 10, true, 0, () => berth);
    expect(visit.phase).toBe('here');
    visit.update({ ...state }, 10, false, 5000, () => berth);
    expect(visit.phase).toBe('away');
  });

  it('comes from the far end of the village\'s own paths when nothing leads in from the edge, or stays as it was', () => {
    const state = land(0);
    // A wall of rock across the whole map.
    for (let y = 0; y < 96; y++) insertBuilding(state, 'rock', 20, y);
    expect(wayIn(state, 40, 40)).toBeNull();
    for (let x = 30; x < 45; x++) insertBuilding(state, 'road', x, 42);
    const way = wayIn(state, 40, 40)!;
    expect(way.outside).toBe(false);
    expect(way.points[0]).toEqual({ x: 30.5, y: 42.5 });
    const visit = new Visit();
    visit.update(land(0), 100, false, 120, () => null);
    expect(visit.phase).toBe('away');
  });

  it('has a vehicle for the caravan in every era', () => {
    for (let era = 0; era < ERAS.length; era++) {
      expect(readModel(caravanModel(era))).not.toBeNull();
      expect(allModelKeys()).toContain(caravanModel(era));
    }
    expect(caravanModel(0)).toBe('caravan_vehicle_a3');
  });
});
