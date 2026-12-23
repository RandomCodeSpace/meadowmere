import { describe, expect, it } from 'vitest';
import { sightHeight, tilesInSight } from '../src/render/pick';
import { besideHall, edgePush } from '../src/render/view';
import { PLOT_COUNT } from '../src/sim/defs';
import { groundFor, isParticular, missingNeed, places } from '../src/sim/places';
import {
  TOWNHALL_X, TOWNHALL_Y, centreOf, insertBuilding, landError, newGame, placementError, plotRect, regionAt, type GameState,
} from '../src/sim/state';
import { inSea } from '../src/sim/shore';
import { regionMiddles, spread, type Box } from '../src/ui/map';
import * as THREE from 'three';

const LANDSCAPE = { w: 756, h: 352 };

describe('the village map', () => {
  it('names a region on its land, not out in the sea', () => {
    for (const seed of [1, 7, 4321]) {
      const state = newGame(seed);
      const middles = regionMiddles(state);
      for (const region of ['hills', 'river', 'forest', 'road'] as const) {
        const at = middles[region]!;
        expect(inSea(state, Math.floor(at.x), Math.floor(at.y)), `${region} of ${seed}`).toBe(false);
      }
    }
  });

  it('keeps its pins apart, off the buttons and on the screen, the first ones nearest to their place', () => {
    const button: Box = { x: 700, y: 320, w: 27, h: 27 };
    const at = [[380, 170], [384, 172], [376, 168], [380, 174], [702, 318], [2, 2]] as const;
    const pins: Box[] = at.map(([x, y]) => ({ x, y, w: 22, h: 24 }));
    spread(pins, [button], { left: 0, top: 0, right: LANDSCAPE.w, bottom: LANDSCAPE.h });
    expect(pins[0]).toMatchObject({ x: 380, y: 170 });
    for (const [i, a] of pins.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(a.w);
      expect(a.x).toBeLessThanOrEqual(LANDSCAPE.w - a.w);
      expect(a.y).toBeGreaterThanOrEqual(a.h);
      expect(a.y).toBeLessThanOrEqual(LANDSCAPE.h - a.h);
      expect(Math.hypot(a.x - at[i]![0], a.y - at[i]![1])).toBeLessThan(75);
      for (const b of [button, ...pins.slice(i + 1)]) {
        expect(Math.abs(a.x - b.x) >= a.w + b.w || Math.abs(a.y - b.y) >= a.h + b.h).toBe(true);
      }
    }
  });
});

describe('places that want the player', () => {
  const village = (): GameState => {
    const s = newGame(7);
    s.level = 5;
    return s;
  };

  it('gathers ripe fields that stand together, the biggest group first', () => {
    const s = village();
    const ripe = (x: number, y: number): void => {
      const f = insertBuilding(s, 'field', x, y);
      f.crop = { kind: 'wheat', plantedAt: s.time - 1e6 };
    };
    ripe(TOWNHALL_X + 20, TOWNHALL_Y);
    ripe(TOWNHALL_X, TOWNHALL_Y + 5);
    ripe(TOWNHALL_X + 2, TOWNHALL_Y + 5);
    const { ready } = places(s);
    expect(ready.map((p) => p.count)).toEqual([2, 1]);
    expect(ready[0]!.x).toBeCloseTo(TOWNHALL_X + 2);
  });

  it('names what an unhappy home misses most, the unhappiest home first, and leaves happy homes out', () => {
    const s = village();
    const homes = [55, 20, 90].map((happiness, i) => {
      const b = insertBuilding(s, 'cottage', TOWNHALL_X + i * 3, TOWNHALL_Y + 5);
      b.happiness = happiness;
      for (const need of Object.keys(b.needs) as (keyof typeof b.needs)[]) b.needs[need] = need === 'water' ? 0 : 1;
      return b;
    });
    expect(missingNeed(homes[2]!)).toBeNull();
    const { home } = places(s);
    expect(home.map((p) => p.building)).toEqual([homes[1], homes[0]]);
    expect(home[0]).toMatchObject({ ...centreOf(homes[1]!), need: 'water' });
  });

  it('shows the land that can be bought now, and only that', () => {
    const s = village();
    s.coins = 0;
    expect(places(s).land).toEqual([]);
    s.coins = 1e6;
    const plots = places(s).land.map((p) => p.plot!);
    const buyable = Array.from({ length: PLOT_COUNT }, (_, p) => p).filter((p) => landError(s, p) === null);
    expect(buyable.length).toBeGreaterThan(0);
    expect([...plots].sort((a, b) => a - b)).toEqual(buyable);
    const r = plotRect(plots[0]!);
    expect(places(s).land[0]).toMatchObject({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  });
});

describe('ground for a building that goes only in some places', () => {
  it('is the nearest that will do, in its own region, once the village owns land there', () => {
    const s = newGame(7);
    expect(isParticular('quarry')).toBe(true);
    expect(isParticular('cottage')).toBe(false);
    expect(groundFor(s, 'quarry', 48, 48)).toBeNull();
    s.owned.fill(1);
    const at = groundFor(s, 'quarry', 48, 48)!;
    expect(regionAt(Math.floor(at.x), Math.floor(at.y))).toBe('hills');
    expect(placementError(s, 'quarry', at.x - 1, at.y - 1, true)).toBeNull();
  });

  it('prefers ground already in sight to nearer ground out of sight', () => {
    const s = newGame(7);
    s.owned.fill(1);
    const west = groundFor(s, 'quarry', 48, 0, (x) => x > 70)!;
    expect(west.x).toBeGreaterThan(70);
  });
});

describe('building up to the edge of the screen', () => {
  it('pushes only near the ends, harder the nearer', () => {
    expect(edgePush(300, 0, 756, 40)).toBe(0);
    expect(edgePush(20, 0, 756, 40)).toBeCloseTo(-0.5);
    expect(edgePush(746, 0, 756, 40)).toBeCloseTo(0.75);
    expect(edgePush(800, 0, 756, 40)).toBe(1);
  });
});

describe('what a finger touches', () => {
  const box = new THREE.BoxGeometry(2, 3, 2).translate(0, 1.5, 0);
  const inverse = new THREE.Matrix4().makeTranslation(-10, 0, -10);

  it('is the roof over the ground behind a building, not that ground', () => {
    // The top of the box is 3 up, so its middle shows over ground 3 tiles back.
    expect(sightHeight(box, inverse, 7, 7)).toBeCloseTo(3);
    expect(sightHeight(box, inverse, 5.9, 7)).toBe(-1);
    expect(sightHeight(box, inverse, 11.5, 11.5)).toBe(-1);
  });

  it('looks at the tile the building stands on, from that ground', () => {
    const seen: string[] = [];
    tilesInSight(7.5, 7.5, (x, y) => seen.push(`${x},${y}`));
    expect(seen).toContain('10,10');
    expect(seen).toContain('7,7');
  });
});

describe('where the hand leads the view', () => {
  /** Half of the free part of the screen, on a phone held sideways, and the room for the hand. */
  const [w, h] = [366, 103];
  const room = { x: 90, y: 44 };

  it('keeps the town hall as near to the middle as what it leads to allows', () => {
    // Close by: the hall itself is in the middle, and the thing beside it in sight.
    expect(besideHall(120, -40, w, h, room)).toEqual({ x: -120, y: 40 });
    // The pond that carried a whole village to the edge of the screen.
    expect(besideHall(116, 137, w, h, room)).toEqual({ x: -116, y: -59 });
    expect(besideHall(-500, 0, w, h, room)).toEqual({ x: 276, y: 0 });
    // Too far for both: then what the player is led to is in the middle.
    expect(besideHall(700, 0, w, h, room)).toEqual({ x: 0, y: 0 });
    expect(besideHall(0, -200, w, h, room)).toEqual({ x: 0, y: 0 });
  });

  it('has both in sight whenever that is possible', () => {
    for (const dx of [-640, -300, 0, 90, 555]) for (const dy of [-160, -20, 0, 137]) {
      const at = besideHall(dx, dy, w, h, room);
      expect(Math.abs(at.x)).toBeLessThanOrEqual(w - room.x);
      expect(Math.abs(at.y)).toBeLessThanOrEqual(h - room.y);
      expect(Math.abs(at.x + dx)).toBeLessThanOrEqual(w);
      expect(Math.abs(at.y + dy)).toBeLessThanOrEqual(h);
    }
  });
});
