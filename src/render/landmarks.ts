// The ground round the landmarks (where they stand is a rule: see
// landmarkSites in src/sim/landmarks.ts): level under them, and no trees on it
// nor before it. landmarkview.ts draws them.

import type { LandmarkSite } from '../sim/landmarks';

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
