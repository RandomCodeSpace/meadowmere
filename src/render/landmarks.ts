// Where the twelve old places stand: three each by the coast, in the mountains,
// in the forest and along the old road (docs/research.md, "Landmarks").
//
// All of them stand past the map's edge, so no village can own, build on or
// clear the ground under them, in old saves as in new ones. They follow from
// the village's land alone: nothing is saved. Nothing reads this yet.

import { MAP_H, MAP_W } from '../sim/defs';
import { RIVER_HALF, hash2 } from '../sim/state';
import type { BorderLand } from './border';
import { LAMP } from './harbour';

export const LANDMARKS = {
  coast: ['old_lighthouse', 'sunken_harbour', 'whale_bones'],
  mountains: ['hot_spring', 'star_watch', 'ice_cave'],
  forest: ['hollow_tree', 'stone_circle', 'water_wheel'],
  road: ['travellers_inn', 'stone_bridge', 'ancient_gate'],
} as const;

export type LandmarkArea = keyof typeof LANDMARKS;
export type LandmarkKind = (typeof LANDMARKS)[LandmarkArea][number];

export interface LandmarkSite {
  kind: LandmarkKind;
  area: LandmarkArea;
  /** The middle of it, in tiles. */
  x: number;
  z: number;
  /** Turned about the vertical (radians): only what stands on the road, to follow it. */
  turn: number;
}

/** How much larger than its model a landmark stands, as the lighthouse does (LAMP.size): these are the great things of the land. */
export const LANDMARK_SIZE = 1.2;
/** Half of what a landmark covers: a model of 3 x 3 tiles with what hangs over them. */
export const SITE_HALF = 1.62 * LANDMARK_SIZE;
/** How far past the map's edge the middle of a landmark stands: room for a path between it and the edge. */
const OUT = 3.2;
/**
 * The stretch of the northern and of the southern edge the landmarks spread over (tiles from the west): clear of the cape
 * and the river, and wholly inside the view from high up, which leaves out the map's corners in the north-west and south-east.
 */
const SPREAD = { mountains: [40, 81], forest: [9, 67] } as const;

/** Dry ground for a landmark: clear of the sea, the river and the old road. */
function dry(land: BorderLand, x: number, z: number): boolean {
  return land.inland(x, z) > SITE_HALF + 1.4 && land.riverDistance(x, z) > RIVER_HALF + SITE_HALF + 1
    && (x > 0 || Math.abs(z - land.roadZ(x)) > SITE_HALF + 1.2);
}

/** The place nearest to `at` between `from` and `to` that is `fit`, or null. */
function nearest(at: number, from: number, to: number, fit: (v: number) => boolean): number | null {
  for (let d = 0; d <= to - from; d += 0.5) {
    for (const v of [at + d, at - d]) if (v >= from && v <= to && fit(v)) return v;
  }
  return null;
}

/** The landmarks of a village's land, in the order of LANDMARKS. Those of the coast only where there is a sea. */
export function landmarkSites(land: BorderLand): LandmarkSite[] {
  const { seed } = land;
  const sites: LandmarkSite[] = [];
  const add = (area: LandmarkArea, kind: LandmarkKind, x: number, z: number, turn = 0): void => {
    sites.push({ kind, area, x, z, turn });
  };

  if (land.sea) {
    add('coast', 'old_lighthouse', LAMP.x, LAMP.z);
    // In the shallows east of the map, one either side of the harbour bay (where the land reaches too far out, the nearest place that is water).
    const x = MAP_W + 2.2;
    for (const [kind, from, to, salt] of [['sunken_harbour', 12, 30, 1], ['whale_bones', 54, 65, 2]] as const) {
      const z = nearest(from + 2 + hash2(seed, salt, 977) * (to - from - 4), from, to, (v) => {
        const out = -land.inland(x, v);
        return out > SITE_HALF && out < 9;
      });
      if (z !== null) add('coast', kind, x, z);
    }
  }

  // Three stretches of the edge, one landmark in each: which one stands where is the village's own.
  for (const [area, z, salt] of [['mountains', -OUT, 3], ['forest', MAP_H + OUT, 4]] as const) {
    const kinds = LANDMARKS[area];
    const first = Math.floor(hash2(seed, salt, 977) * 3);
    const way = hash2(seed, salt, 983) < 0.5 ? 1 : 2;
    const [west, east] = SPREAD[area];
    const stretch = (east - west) / 3;
    for (let k = 0; k < 3; k++) {
      const from = west + stretch * k + 3;
      const to = west + stretch * (k + 1) - 3;
      const x = nearest(from + hash2(seed, salt, 991 + k) * (to - from), from, to, (v) => dry(land, v, z));
      if (x !== null) add(area, kinds[(first + way * k) % 3]!, x, z);
    }
  }

  // Along the old road, one after the other: the inn beside it, the bridge that carries it, the gate it leaves by.
  const inn = -4.4;
  add('road', 'travellers_inn', inn, land.roadZ(inn) - SITE_HALF - 1.7);
  for (const [kind, x] of [['stone_bridge', -8.4], ['ancient_gate', -13.4]] as const) {
    add('road', kind, x, land.roadZ(x), Math.atan2(land.roadZ(x + 1) - land.roadZ(x - 1), -2) + Math.PI);
  }
  return sites;
}
