// The shape of the high ground behind the map, in the north and the west:
// grass and rock rising in broad steps, and snow peaks standing on top of them
// against the sky. Only numbers and plain arrays here; border.ts makes the
// meshes and places the trees.
//
// The steps are cut, not sampled. Every point has a "rise" (roughly how many
// tiles it lies behind the edge, pushed in and out by broad noise), and each
// step begins where the rise passes a line. The triangles of a loose grid are
// sliced along those lines, so the foot of a wall, its turf and the meadow on
// top meet in clean straight edges whatever the grid, and every wall is made of
// a few large faces.

import { hash2 } from '../sim/state';

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---- Triangles ------------------------------------------------------------------

/** Numbers for each vertex: place, normal, colour, and `land`: how much sooner snow lies here (tiles), and 1 for open ground, 0 for other things, -1 for the peaks. */
const STRIDE = 11;

const PEAK_MARK = -1;

/** A growing list of flat-shaded triangles. */
export class Triangles {
  data = new Float32Array(STRIDE * 3 * 512);
  /** Vertices so far. */
  count = 0;

  private room(vertices: number): number {
    const need = (this.count + vertices) * STRIDE;
    if (need > this.data.length) {
      const bigger = new Float32Array(Math.max(need, this.data.length * 2));
      bigger.set(this.data);
      this.data = bigger;
    }
    const at = this.count * STRIDE;
    this.count += vertices;
    return at;
  }

  /** One triangle, counter-clockwise seen from outside. Each point is x, y, z, r, g, b, snow, ground. */
  add(a: ArrayLike<number>, b: ArrayLike<number>, c: ArrayLike<number>): void {
    const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!;
    const vx = c[0]! - a[0]!, vy = c[1]! - a[1]!, vz = c[2]! - a[2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    if (length < 1e-7) return;
    let o = this.room(3);
    for (const p of [a, b, c]) this.put(o, p, nx / length, ny / length, nz / length), o += STRIDE;
  }

  /** One vertex with a normal of its own (a model laid into the scenery). */
  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, r: number, g: number, b: number, snow = 0, ground = 0): void {
    const o = this.room(1);
    const d = this.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = nx; d[o + 4] = ny; d[o + 5] = nz; d[o + 6] = r; d[o + 7] = g; d[o + 8] = b; d[o + 9] = snow; d[o + 10] = ground;
  }

  private put(o: number, p: ArrayLike<number>, nx: number, ny: number, nz: number): void {
    const d = this.data;
    d[o] = p[0]!; d[o + 1] = p[1]!; d[o + 2] = p[2]!;
    d[o + 3] = nx; d[o + 4] = ny; d[o + 5] = nz;
    d[o + 6] = p[3]!; d[o + 7] = p[4]!; d[o + 8] = p[5]!; d[o + 9] = p[6]!; d[o + 10] = p[7]!;
  }

  /** One attribute as an array of its own: `from` its first number in a vertex, `size` how many. */
  take(from: number, size: number): Float32Array {
    const out = new Float32Array(this.count * size);
    for (let v = 0; v < this.count; v++) for (let k = 0; k < size; k++) out[v * size + k] = this.data[v * STRIDE + from + k]!;
    return out;
  }
}

// ---- The steps ------------------------------------------------------------------

/** What a slice of the ground is made of. */
export const Band = { Meadow: 0, Shade: 1, Scree: 2, Rock: 3, Turf: 4, Lip: 5 } as const;
export type Band = (typeof Band)[keyof typeof Band];

/** Where each step starts (rise) and the height of the meadow on top of it (tiles). */
const STEPS: readonly (readonly [at: number, top: number])[] = [[2.6, 1.0], [6.8, 2.7], [11.4, 4.7]];

/** One cut: from rise `at` the ground is at height `y`, and up to the next cut it is `band`. */
interface Cut { at: number; y: number; band: Band }

const CUTS: readonly Cut[] = (() => {
  const cuts: Cut[] = [{ at: -Infinity, y: 0, band: Band.Meadow }];
  let low = 0;
  for (const [at, top] of STEPS) {
    const wall = top - low;
    // A soft shade gathers at the foot of the wall; loose stone, then two faces of rock, then turf hanging over the edge.
    cuts.push({ at: at - 1.75, y: low, band: Band.Shade });
    cuts.push({ at: at - 0.95, y: low + 0.02, band: Band.Scree });
    cuts.push({ at: at - 0.55, y: low + wall * 0.3, band: Band.Rock });
    cuts.push({ at: at - 0.18, y: low + wall * 0.84, band: Band.Turf });
    cuts.push({ at, y: top, band: Band.Lip });
    cuts.push({ at: at + 0.7, y: top + 0.03, band: Band.Meadow });
    low = top;
  }
  return cuts;
})();

/** Height of the ground where the rise is `rise`. */
export function stepHeight(rise: number): number {
  let i = CUTS.length - 1;
  while (i > 0 && rise < CUTS[i]!.at) i--;
  const a = CUTS[i]!;
  const b = CUTS[i + 1];
  if (!b || a.at === -Infinity) return a.y;
  return a.y + (b.y - a.y) * ((rise - a.at) / (b.at - a.at));
}

/** True on a meadow, well clear of the walls above and below it: where a tree can stand. */
export function onTread(rise: number): boolean {
  for (const [at] of STEPS) if (rise > at - 1.6 && rise < at + 0.75) return false;
  return true;
}

/** Colours a point of a slice: the `band` it is in and how far through it (0 to 1), and where; writes r, g, b, snow, ground from `out[3]` on. */
export type Paint = (band: Band, share: number, x: number, y: number, z: number, face: number, out: Float64Array) => void;

const points = Array.from({ length: 16 }, () => new Float64Array(8));
const polygon = new Float64Array(3 * 12);
const clipped = new Float64Array(3 * 12);

/** Keeps the part of a polygon (x, z, rise per point) on one side of a line of equal rise. Returns how many points are left. */
function clip(from: Float64Array, n: number, at: number, above: boolean, to: Float64Array): number {
  let m = 0;
  for (let i = 0; i < n; i++) {
    const a = i * 3;
    const b = ((i + 1) % n) * 3;
    const ra = from[a + 2]!;
    const rb = from[b + 2]!;
    const inA = above ? ra >= at : ra <= at;
    const inB = above ? rb >= at : rb <= at;
    if (inA) {
      to[m * 3] = from[a]!; to[m * 3 + 1] = from[a + 1]!; to[m * 3 + 2] = ra;
      m++;
    }
    if (inA !== inB) {
      const t = (at - ra) / (rb - ra);
      to[m * 3] = from[a]! + (from[b]! - from[a]!) * t;
      to[m * 3 + 1] = from[a + 1]! + (from[b + 1]! - from[a + 1]!) * t;
      to[m * 3 + 2] = at;
      m++;
    }
  }
  return m;
}

/**
 * Adds one triangle of the ground, cut into steps. Its corners are x, z and
 * rise, in the order that faces up (see `Triangles.add`).
 */
export function addStepped(out: Triangles, corners: readonly (readonly [x: number, z: number, rise: number, ...rest: number[]])[], face: number, paint: Paint): void {
  let low = Infinity;
  let high = -Infinity;
  for (const c of corners) {
    low = Math.min(low, c[2]);
    high = Math.max(high, c[2]);
  }
  for (let i = 0; i < CUTS.length; i++) {
    const cut = CUTS[i]!;
    const next = CUTS[i + 1];
    if (cut.at >= high && i > 0) break;
    if (next && next.at <= low) continue;
    for (let k = 0; k < 9; k++) polygon[k] = corners[Math.floor(k / 3)]![k % 3]!;
    let n = 3;
    let source = polygon;
    if (cut.at > low) {
      n = clip(polygon, n, cut.at, true, clipped);
      source = clipped;
    }
    if (next && next.at < high) {
      const target = source === polygon ? clipped : polygon;
      n = clip(source, n, next.at, false, target);
      source = target;
    }
    if (n < 3) continue;
    for (let k = 0; k < n; k++) {
      const p = points[k]!;
      p[0] = source[k * 3]!;
      p[1] = stepHeight(source[k * 3 + 2]!);
      p[2] = source[k * 3 + 1]!;
      const share = next && i > 0 ? (source[k * 3 + 2]! - cut.at) / (next.at - cut.at) : 0;
      paint(cut.band, share, p[0], p[1], p[2], face, p);
    }
    for (let k = 1; k + 1 < n; k++) out.add(points[0]!, points[k]!, points[k + 1]!);
  }
}

// ---- The peaks ------------------------------------------------------------------

export interface Peak {
  x: number;
  z: number;
  /** Height of its foot and of its top (tiles). */
  foot: number;
  top: number;
  radius: number;
  /** For its shape. */
  roll: number;
  /** How much further down than elsewhere the snow comes on it (tiles). */
  snow: number;
}

/** Heights (share of the way up) and widths (share of the foot) of the rings of a peak, foot to shoulder to top. */
const RINGS: readonly (readonly [number, number])[] = [[0, 1], [0.2, 0.74], [0.43, 0.47], [0.68, 0.25], [0.88, 0.09]];

/**
 * Adds a mountain: ridges run down from the top with a gully between each two,
 * so it is made of a few long faces, half of them in the light. `paint` gives a
 * face's colour from its height share; snow comes down lower in the gullies.
 */
export function addPeak(out: Triangles, p: Peak, paint: (face: number, share: number, rgb: Float64Array) => void): void {
  const great = p.snow > 0;
  const n = !great && p.radius > 6 ? 10 : 8;
  const h = p.top - p.foot;
  const ring = (r: number, i: number, at: Float64Array): void => {
    const k = ((i % n) + n) % n;
    const [up, wide] = RINGS[r]!;
    const ridge = k % 2 === 0;
    const j = (s: number): number => hash2(k + r * 17, Math.round(p.roll * 9973), s) - 0.5;
    const angle = ((k + j(3) * 0.5) / n) * Math.PI * 2 + p.roll * 6.283 + r * 0.05;
    // Ridges stand out and gullies cut in; each ridge has a reach of its own all the way down.
    const own = hash2(k, Math.round(p.roll * 9973), 23) - 0.5;
    const reach = p.radius * wide * (ridge ? 1.16 + own * 0.5 + j(5) * 0.12 : 0.8 + own * 0.2 + j(7) * 0.1) * (great && !ridge ? 0.86 : 1);
    // Its middle wanders on the way up, so no side is a straight line.
    const kink = great && r > 0 ? p.radius * 0.24 * (1 - up) : 0;
    const bendX = tipX * up + (hash2(r, Math.round(p.roll * 9973), 29) - 0.5) * kink;
    const bendZ = tipZ * up + (hash2(r, Math.round(p.roll * 9973), 31) - 0.5) * kink;
    at[0] = p.x + Math.cos(angle) * reach + bendX;
    at[1] = p.foot + h * (up + (r === 0 ? 0 : (ridge ? 0.045 : -0.045) + j(11) * 0.09));
    at[2] = p.z + Math.sin(angle) * reach + bendZ;
    at[6] = p.snow + (ridge ? -0.75 : 0.95) * (great ? 1.7 : 1) + j(13);
  };
  const tipX = (hash2(1, Math.round(p.roll * 9973), 19) - 0.5) * p.radius * (great ? 0.5 : 0.3);
  const tipZ = (hash2(2, Math.round(p.roll * 9973), 19) - 0.5) * p.radius * (great ? 0.5 : 0.3);
  const [a, b, c, d] = [points[0]!, points[1]!, points[2]!, points[3]!];
  const tint = (face: number, share: number, ...of: Float64Array[]): void => {
    for (const q of of) {
      paint(face, share, q);
      q[7] = PEAK_MARK;
    }
  };
  for (let i = 0; i < n; i++) {
    for (let r = 0; r + 1 < RINGS.length; r++) {
      ring(r, i, a);
      ring(r, i + 1, b);
      ring(r + 1, i, c);
      ring(r + 1, i + 1, d);
      const share = (RINGS[r]![0] + RINGS[r + 1]![0]) / 2;
      const face = i * 8 + r * 2;
      // Fold each face along the line that keeps the ridge sharp.
      if (i % 2 === 0) {
        tint(face, share, a, c, b);
        out.add(a, c, b);
        tint(face + 1, share, b, c, d);
        out.add(b, c, d);
      } else {
        tint(face, share, a, c, d);
        out.add(a, c, d);
        tint(face + 1, share, a, d, b);
        out.add(a, d, b);
      }
    }
    ring(RINGS.length - 1, i, a);
    ring(RINGS.length - 1, i + 1, b);
    c[0] = p.x + tipX;
    c[1] = p.top;
    c[2] = p.z + tipZ;
    c[6] = p.snow + 0.6;
    tint(i * 8 + 7, 0.93, a, c, b);
    out.add(a, c, b);
  }
}

/**
 * Where the peaks stand along the back of the land: great ones close behind
 * the first steps, far enough apart to leave the steps in sight and near
 * enough together that one with its snow is in the picture whenever the camera
 * looks north or west at play's zoom; small ones between them, and a range
 * behind, each leaning on a lower shoulder. `open`: how much high ground a
 * place has room for (0 to 1).
 */
export function placePeaks(seed: number, border: number, mapW: number, mapH: number, open: (x: number, z: number) => number): Peak[] {
  const peaks: Peak[] = [];
  const roll = (k: number, salt: number): number => hash2(k, salt, seed + 881);
  const add = (x: number, z: number, foot: number, tall: number, wide: number, turn: number, snow = 0): void => {
    // The foot goes down below the lowest meadow, so it stands firm wherever a step ends under it.
    if (tall > 2) peaks.push({ x, z, foot: -0.6, top: foot + tall, radius: (tall + foot) * wide + 0.8, roll: turn, snow });
  };
  // Round the corner a row bends instead of meeting in a point.
  const spot = (along: number, back: number): [number, number] => [
    along < 0 ? -back : along - back * (1 - smooth(0, back, along)), along < 0 ? -along - back * (1 - smooth(0, back, -along)) : -back,
  ];
  const place = (along: number, back: number, height: number, k: number): void => {
    const [x, z] = spot(along, back);
    if (front.some((p) => Math.hypot(p.x - x, p.z - z) < (height < 9 ? p.radius + 1 : 8))) return;
    // Room all round, so no mountain stands in the river's gorge or the road's pass.
    const r = height * 0.75;
    const room = Math.min(open(x, z), open(x + r, z), open(x - r, z), open(x, z + r), open(x, z - r));
    if (room < 0.45) return;
    const tall = height * room;
    const foot = 2.2;
    add(x, z, foot, tall, 0.72 + roll(k, 5) * 0.16, roll(k, 7));
    if (height < 9) return;
    const side = roll(k, 8) < 0.5 ? 1 : -1;
    const away = tall * 0.5;
    const sx = x + (along < 0 ? away * 0.45 : side * away);
    const sz = z + (along < 0 ? side * away : away * 0.45);
    if (open(sx, sz) >= 0.6) add(sx, sz, foot, tall * (0.5 + roll(k, 9) * 0.16), 0.74, roll(k, 10));
  };
  // Along the back: from the south end of the west side up to the corner, then east along the north side.
  const west = mapH + 18;
  const north = mapW + border;
  let k = 0;
  // The great ones in front: steep, their snow well down, and their feet clear of the map.
  for (let s = -(mapH - 6); s < mapW - 6; s += 16 + roll(k, 1) * 4) {
    k++;
    const [x, z] = spot(s, 13 + roll(k, 4) * 1.5);
    const r = 9.5;
    if (Math.min(open(x, z), open(x + r, z), open(x - r, z), open(x, z + r), open(x, z - r)) < 0.3) continue;
    const tall = 16.5 + roll(k, 6) * 5;
    add(x, z, 0, tall, (r - 0.8) / tall, roll(k, 7), 2.7);
    // Two lower shoulders grown onto it along the range, one higher than the other, the second further back.
    const side = roll(k, 8) < 0.5 ? 1 : -1;
    for (const [n, way, share, back] of [[1, side, 0.62, 1.5], [2, -side, 0.42, -0.5]] as const) {
      const away = r * (0.62 + roll(k, 10 + n) * 0.16) * way;
      const [ax, az] = s < 0 ? [x - back, z + away] : [x + away, z - back];
      if (open(ax, az) >= 0.6) add(ax, az, 0, tall * (share + roll(k, 12 + n) * 0.1), (n === 1 ? 0.6 : 0.68), roll(k, 14 + n), 2);
    }
  }
  const front = [...peaks];
  for (let s = -west; s < north; s += 9 + roll(k, 1) * 6) {
    k++;
    if (roll(k, 2) < 0.7) place(s + roll(k, 3) * 3, 15.5 + roll(k, 4) * 3, 5 + roll(k, 6) * 2.5, k);
  }
  for (let s = -west; s < north; s += 9 + roll(k, 1) * 4.5) {
    k++;
    const corner = 1 - Math.min(1, Math.abs(s) / 30);
    place(s, 22 + roll(k, 4) * 5, 11 + roll(k, 6) * 5 + corner * 2.5, k);
  }
  return peaks;
}
