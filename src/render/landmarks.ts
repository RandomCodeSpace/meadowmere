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
export const padAt = (site: LandmarkSite, x: number, z: number): number => {
  const dx = x - site.x;
  const dz = z - site.z;
  return 1 - smooth(site.half * 1.15 + 0.3, site.half + 3, Math.sqrt(dx * dx + dz * dz));
};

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
    const reach = s.half + 5.4;
    if (dx > reach || dx < -reach || dz > reach || dz < -reach) continue;
    const before = (dx + dz) * Math.SQRT1_2;
    const aside = Math.abs(dx - dz) * Math.SQRT1_2;
    const round = smooth(s.half + 1.3, s.half + 2.7, Math.sqrt(dx * dx + dz * dz));
    const lane = before > 0 && before < reach ? smooth(s.half + 0.6, s.half + 1.8, aside + Math.max(0, before - s.half - 3)) : 1;
    if (round < free) free = round;
    if (lane < free) free = lane;
  }
  return free;
}
