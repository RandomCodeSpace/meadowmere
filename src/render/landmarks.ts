// Where the twelve old places stand: three each by the coast, in the mountains,
// in the forest and along the old road (docs/research.md, "Landmarks").
//
// All of them stand past the map's edge, so no village can own, build on or
// clear the ground under them, in old saves as in new ones. They follow from
// the village's land alone: nothing is saved. landmarkview.ts draws them, the
// ground is made level for them in terrain.ts and kept clear in border.ts.

import { LIGHTHOUSE } from '../sim/coast';
import { MAP_H, MAP_W } from '../sim/defs';
import { RIVER_HALF, hash2 } from '../sim/state';
import type { BorderLand } from './border';
import { LANDMARKS, type LandmarkArea, type LandmarkKind } from './pack';

/** How far each landmark's restoring has come: 0 a ruin, 1 cleared, 2 being built, 3 finished. One not named is a ruin. */
export type LandmarkSteps = Readonly<Partial<Record<LandmarkKind, number>>>;
export const FINISHED = 3;

export interface LandmarkSite {
  kind: LandmarkKind;
  area: LandmarkArea;
  /** The middle of it, in tiles. */
  x: number;
  z: number;
  /** Turned about the vertical (radians): only what stands on the road, to follow it. */
  turn: number;
  /** How much larger than its model it stands: these are the great things of the land. */
  size: number;
  /** Half of what it covers. */
  half: number;
  /** Whether it stands in the sea. */
  wet: boolean;
}

/** The lighthouse is as large as the one on the cape was before there were landmarks (LAMP.size), so its lamp keeps its place. */
const SIZE: Partial<Record<LandmarkKind, number>> = {
  old_lighthouse: 1.15, hollow_tree: 1.45, star_watch: 1.45, ancient_gate: 1.45, stone_circle: 1.4, whale_bones: 1.45,
};
const USUAL_SIZE = 1.2;
/** Half of a model of 3 x 3 tiles with what hangs over them. */
const MODEL_HALF = 1.62;
const halfOf = (kind: LandmarkKind): number => (SIZE[kind] ?? USUAL_SIZE) * MODEL_HALF;
/** Half of the largest: any landmark fits where this much room is. */
const WIDEST = 1.45 * MODEL_HALF;
/** How far past the map's edge the middle of a landmark stands: room for a path between it and the edge. */
const OUT = 3.2;
/**
 * The stretch of the northern and of the southern edge the landmarks spread over (tiles from the west): clear of the cape
 * and the river, and wholly inside the view from high up, which leaves out the map's corners in the north-west and south-east.
 */
const SPREAD = { mountains: [40, 81], forest: [9, 67] } as const;

/** Dry ground for a landmark: clear of the sea, the river and the old road. */
function dry(land: BorderLand, x: number, z: number): boolean {
  return land.inland(x, z) > WIDEST + 0.8 && land.riverDistance(x, z) > RIVER_HALF + WIDEST + 0.6
    && (x > 0 || Math.abs(z - land.roadZ(x)) > WIDEST + 0.8);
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
    sites.push({ kind, area, x, z, turn, size: SIZE[kind] ?? USUAL_SIZE, half: halfOf(kind), wet: kind === 'sunken_harbour' || kind === 'whale_bones' });
  };

  if (land.sea) {
    // Where the lighthouse stands today (LAMP in harbour.ts).
    add('coast', 'old_lighthouse', LIGHTHOUSE.x, LIGHTHOUSE.y + 0.5);
    // In the shallows east of the map, one either side of the harbour bay (where the land reaches too far out, the nearest place that is water).
    for (const [kind, from, to, salt] of [['sunken_harbour', 12, 30, 1], ['whale_bones', 54, 65, 2]] as const) {
      const x = MAP_W + halfOf(kind) + 0.35;
      const z = nearest(from + 2 + hash2(seed, salt, 977) * (to - from - 4), from, to, (v) => {
        const out = -land.inland(x, v);
        return out > halfOf(kind) && out < 9;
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

  // Along the old road: the gate at the valley's entrance; the inn up the road's bank, so far aside that the gate does not
  // hide it; and further out than anyone who drives in comes into sight, for they keep to the level ground, the bridge.
  const inn = -4.4;
  add('road', 'travellers_inn', inn, land.roadZ(inn) - 5.3);
  for (const [kind, x] of [['stone_bridge', -11.4], ['ancient_gate', -4.6]] as const) {
    add('road', kind, x, land.roadZ(x), Math.atan2(land.roadZ(x + 1) - land.roadZ(x - 1), -2) + Math.PI);
  }
  return sites;
}

/** Whether the ground is made level for a landmark: not in the sea, nor on the cape, which is level already. */
export const onPad = (site: LandmarkSite): boolean => !site.wet && site.kind !== 'old_lighthouse';

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How much of the level ground round a landmark lies at a point: 1 under it, 0 a little way off. */
export const padAt = (site: LandmarkSite, x: number, z: number): number =>
  1 - smooth(site.half * 1.15 + 0.3, site.half + 3, Math.hypot(x - site.x, z - site.z));

/**
 * How freely the woods may grow at a point, 0 to 1: not on a landmark, nor for some way before it towards the camera,
 * which looks along -(1, 1), or trees would stand in front of it.
 */
export function woodsBy(sites: readonly LandmarkSite[], x: number, z: number): number {
  let free = 1;
  for (const s of sites) {
    if (!onPad(s)) continue;
    const dx = x - s.x;
    const dz = z - s.z;
    const before = (dx + dz) / Math.SQRT2;
    const aside = Math.abs(dx - dz) / Math.SQRT2;
    const round = smooth(s.half + 1.3, s.half + 2.7, Math.hypot(dx, dz));
    const lane = before > 0 && before < s.half + 5.4 ? smooth(s.half + 0.6, s.half + 1.8, aside + Math.max(0, before - s.half - 3)) : 1;
    free = Math.min(free, round, lane);
  }
  return free;
}
