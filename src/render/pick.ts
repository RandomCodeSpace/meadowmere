// What a finger on the screen touches: the nearest model under it, as drawn.
//
// The camera looks along -(1, 1, 1), so the point `h` above the ground that
// shows at the same place on the screen as ground point (x, y) is
// (x + h, y + h). A finger on a roof is therefore over ground some tiles behind
// the building; following the line of sight down from above finds the roof first.

import type * as THREE from 'three';

/** Higher than any roof (tiles): where the line of sight starts. */
const PICK_HEIGHT = 7;

/**
 * Calls `visit` for every tile a model that shows over ground point (gx, gy)
 * may stand on, the nearest to the viewer first. A model can lean over its own
 * tiles (eaves, sails), so the tiles beside the line of sight count too.
 */
export function tilesInSight(gx: number, gy: number, visit: (x: number, y: number) => void): void {
  for (let h = PICK_HEIGHT; h >= 0; h -= 0.5) {
    const x = Math.floor(gx + h);
    const y = Math.floor(gy + h);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) visit(x + dx, y + dy);
  }
}

/**
 * The height at which the line of sight over ground point (gx, gy) meets a
 * model placed with `inverse` (the inverse of its matrix), or -1 when it
 * passes the model by. Of several, the highest: the one nearest the viewer.
 */
export function sightHeight(geometry: THREE.BufferGeometry, inverse: THREE.Matrix4, gx: number, gy: number): number {
  const m = inverse.elements;
  // The line of sight in the model's own space: o + h * d.
  const ox = m[0]! * gx + m[8]! * gy + m[12]!;
  const oy = m[1]! * gx + m[9]! * gy + m[13]!;
  const oz = m[2]! * gx + m[10]! * gy + m[14]!;
  const dx = m[0]! + m[4]! + m[8]!;
  const dy = m[1]! + m[5]! + m[9]!;
  const dz = m[2]! + m[6]! + m[10]!;
  const position = geometry.getAttribute('position');
  const p = position.array;
  const index = geometry.index?.array;
  const count = index ? index.length : position.count;
  let best = -1;
  for (let i = 0; i + 2 < count; i += 3) {
    const a = (index ? index[i]! : i) * 3;
    const b = (index ? index[i + 1]! : i + 1) * 3;
    const c = (index ? index[i + 2]! : i + 2) * 3;
    const ax = p[a]!, ay = p[a + 1]!, az = p[a + 2]!;
    const e1x = p[b]! - ax, e1y = p[b + 1]! - ay, e1z = p[b + 2]! - az;
    const e2x = p[c]! - ax, e2y = p[c + 1]! - ay, e2z = p[c + 2]! - az;
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-9) continue;
    const tx = ox - ax, ty = oy - ay, tz = oz - az;
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (dx * qx + dy * qy + dz * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const h = (e2x * qx + e2y * qy + e2z * qz) / det;
    if (h > best) best = h;
  }
  return best;
}
