import { describe, expect, it } from 'vitest';
import { sightHeight, tilesInSight } from '../src/render/pick';
import { edgePush, groundOffset } from '../src/render/view';
import { MAP_H, MAP_W, PLOT_COUNT } from '../src/sim/defs';
import { groundFor, isParticular, missingNeed, places } from '../src/sim/places';
import {
  TOWNHALL_X, TOWNHALL_Y, centreOf, insertBuilding, landError, newGame, placementError, plotRect, regionAt, type GameState,
} from '../src/sim/state';
import { groupUpgrades, nextUpgrade } from '../src/ui/hud';
import { fitMap, frameSize, fromCard, toCard } from '../src/ui/map';
import * as THREE from 'three';

const LANDSCAPE = { w: 756, h: 352 };

describe('the village map', () => {
  it('lies in the middle of its card and touches the edges that limit it', () => {
    for (const [w, h] of [[400, 231], [300, 400], [600, 120]] as const) {
      const fit = fitMap(w, h);
      const west = toCard(fit, 0, MAP_H);
      const east = toCard(fit, MAP_W, 0);
      const north = toCard(fit, 0, 0);
      const south = toCard(fit, MAP_W, MAP_H);
      expect(west.x + east.x).toBeCloseTo(w);
      expect(north.y + south.y).toBeCloseTo(h);
      expect(Math.min(west.x, north.y)).toBeCloseTo(0);
      expect(Math.min(west.x, north.y)).toBeGreaterThan(-1e-9);
    }
  });

  it('a tap finds the ground drawn under it', () => {
    const fit = fitMap(400, 231);
    for (const [x, y] of [[0, 0], [48, 48], [90.5, 3.25], [7, 88]] as const) {
      const at = toCard(fit, x, y);
      const back = fromCard(fit, at.x, at.y);
      expect(back.x).toBeCloseTo(x);
      expect(back.y).toBeCloseTo(y);
    }
  });

  it('the frame marks the ground at the corners of the screen', () => {
    const fit = fitMap(400, 231);
    const span = 16;
    const size = frameSize(fit, span, LANDSCAPE.w, LANDSCAPE.h);
    const corner = groundOffset(LANDSCAPE.w / 2, LANDSCAPE.h / 2, span, LANDSCAPE.h);
    const middle = toCard(fit, 40, 50);
    const at = toCard(fit, 40 + corner.x, 50 + corner.z);
    expect(at.x - middle.x).toBeCloseTo(size.w / 2);
    expect(at.y - middle.y).toBeCloseTo(size.h / 2);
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

describe('the list of upgrades', () => {
  it('puts equal buildings together and goes round them', () => {
    const s = newGame(7);
    const a = insertBuilding(s, 'cottage', 40, 40);
    const w = insertBuilding(s, 'well', 44, 40);
    const b = insertBuilding(s, 'cottage', 40, 44);
    const ready = [a, w, b];
    expect(groupUpgrades(ready)).toEqual([[a, b], [w]]);
    expect(nextUpgrade(ready, 'cottage')).toBe(a);
    expect(nextUpgrade(ready, 'cottage', a.id)).toBe(b);
    expect(nextUpgrade(ready, 'cottage', b.id)).toBe(a);
    expect(nextUpgrade([w], 'cottage', a.id)).toBeUndefined();
  });
});
