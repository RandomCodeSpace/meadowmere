// The village's coast as the picture draws it: one smooth line, and how far
// every point lies from it. The rules give the sea row by row (coastAt in
// src/sim/coast.ts), and along the sides of the harbour bay one row can begin
// many tiles from the next. Here that staircase is rounded into a curve that
// stays within about a tile of the rules' own, and the beach, the cliffs, the
// woods and the water's edge all follow it. Where a brook or the river comes in,
// the curve runs a few tiles up its banks, so the mouth stays open to its full width.

import { NO_SEA, coastAt, riverAt, type CoastVillage } from '../sim/coast';
import { MAP_H, MAP_W } from '../sim/defs';
import { createWater, inBounds, tileIndex } from '../sim/state';

/** Tiles past each edge of the map the field covers. */
const MARGIN = 62;
/** Tiles the shore runs up the banks of a river or a brook from its mouth. */
const MOUTH = 6;
/**
 * How far (tiles) the middle of a tile near the shore lies on its own side of it at least: more for water, where a fish
 * needs room beside a bank that wanders a little. And how far round the tile the curve is bent for that.
 */
const KEEP_WET = 0.46;
const KEEP_DRY = 0.22;
const KEEP_REACH = 1.7;
/** Samples to a tile. */
const RES = 2;
const W = (MAP_W + 2 * MARGIN) * RES;
const H = (MAP_H + 2 * MARGIN) * RES;

/** A box blur of radius `r`, across then down, into `out` by way of `tmp`. */
function blur(from: Float32Array, out: Float32Array, tmp: Float32Array, r: number): void {
  const inv = 1 / (2 * r + 1);
  const wEnd = W - 1 - r;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    let sum = from[row]! * (r + 1);
    for (let x = 1; x <= r; x++) sum += from[row + x]!;
    for (let x = 0; x < r; x++) {
      tmp[row + x] = sum * inv;
      sum += from[row + x + r + 1]! - from[row]!;
    }
    for (let x = r; x < wEnd; x++) {
      tmp[row + x] = sum * inv;
      sum += from[row + x + r + 1]! - from[row + x - r]!;
    }
    const last = from[row + W - 1]!;
    for (let x = wEnd; x < W; x++) {
      tmp[row + x] = sum * inv;
      sum += last - from[row + x - r]!;
    }
  }
  const hEnd = H - 1 - r;
  for (let x = 0; x < W; x++) {
    let sum = tmp[x]! * (r + 1);
    for (let y = 1; y <= r; y++) sum += tmp[y * W + x]!;
    for (let y = 0; y < r; y++) {
      out[y * W + x] = sum * inv;
      sum += tmp[(y + r + 1) * W + x]! - tmp[x]!;
    }
    for (let y = r; y < hEnd; y++) {
      out[y * W + x] = sum * inv;
      sum += tmp[(y + r + 1) * W + x]! - tmp[(y - r) * W + x]!;
    }
    const last = tmp[(H - 1) * W + x]!;
    for (let y = hEnd; y < H; y++) {
      out[y * W + x] = sum * inv;
      sum += last - tmp[(y - r) * W + x]!;
    }
  }
}

/** Distance of every sample to the nearest one where the threshold test fails, in samples, by two sweeps. */
function reach(sea: Float32Array, below: boolean): Float32Array {
  const len = W * H;
  const d = new Float32Array(len);
  if (below) {
    for (let k = 0; k < len; k++) d[k] = sea[k]! < 0.5 ? 9999 : 0;
  } else {
    for (let k = 0; k < len; k++) d[k] = sea[k]! >= 0.5 ? 9999 : 0;
  }
  const D = Math.SQRT2;
  // Row 0
  for (let x = 1; x < W; x++) {
    if (d[x] !== 0) {
      const v = d[x - 1]! + 1;
      if (v < d[x]!) d[x] = v;
    }
  }
  // Rows 1..H-1
  for (let y = 1; y < H; y++) {
    const row = y * W;
    const prev = row - W;
    // x = 0
    if (d[row] !== 0) {
      let v = d[row]!;
      const up = d[prev]! + 1; if (up < v) v = up;
      const ur = d[prev + 1]! + D; if (ur < v) v = ur;
      d[row] = v;
    }
    // Interior x = 1..W-2
    for (let x = 1; x < W - 1; x++) {
      const k = row + x;
      let v = d[k]!;
      if (v === 0) continue;
      const l = d[k - 1]! + 1; if (l < v) v = l;
      const pk = prev + x;
      const u = d[pk]! + 1; if (u < v) v = u;
      const ul = d[pk - 1]! + D; if (ul < v) v = ul;
      const ur = d[pk + 1]! + D; if (ur < v) v = ur;
      d[k] = v;
    }
    // x = W - 1
    const last = row + W - 1;
    if (d[last] !== 0) {
      let v = d[last]!;
      const l = d[last - 1]! + 1; if (l < v) v = l;
      const pk = prev + W - 1;
      const u = d[pk]! + 1; if (u < v) v = u;
      const ul = d[pk - 1]! + D; if (ul < v) v = ul;
      d[last] = v;
    }
  }
  // Backward sweep: Row H-1
  const lastRow = (H - 1) * W;
  for (let x = W - 2; x >= 0; x--) {
    const k = lastRow + x;
    if (d[k] !== 0) {
      const v = d[k + 1]! + 1;
      if (v < d[k]!) d[k] = v;
    }
  }
  // Rows H-2..0
  for (let y = H - 2; y >= 0; y--) {
    const row = y * W;
    const next = row + W;
    // x = W - 1
    const last = row + W - 1;
    if (d[last] !== 0) {
      let v = d[last]!;
      const dn = d[next + W - 1]! + 1; if (dn < v) v = dn;
      const dl = d[next + W - 2]! + D; if (dl < v) v = dl;
      d[last] = v;
    }
    // Interior x = W-2..1
    for (let x = W - 2; x >= 1; x--) {
      const k = row + x;
      let v = d[k]!;
      if (v === 0) continue;
      const r = d[k + 1]! + 1; if (r < v) v = r;
      const nk = next + x;
      const dn = d[nk]! + 1; if (dn < v) v = dn;
      const dr = d[nk + 1]! + D; if (dr < v) v = dr;
      const dl = d[nk - 1]! + D; if (dl < v) v = dl;
      d[k] = v;
    }
    // x = 0
    if (d[row] !== 0) {
      let v = d[row]!;
      const r = d[row + 1]! + 1; if (r < v) v = r;
      const dn = d[next]! + 1; if (dn < v) v = dn;
      const dr = d[next + 1]! + D; if (dr < v) v = dr;
      d[row] = v;
    }
  }
  return d;
}

const tileId = (x: number, y: number): number => (y + 500) * 2000 + x + 500;

export class Shoreline {
  /** Tiles inland of the shore at every sample, below 0 out at sea; null without a sea. */
  private field: Float32Array | null = null;

  constructor(village: CoastVillage) {
    if (village.headlands === NO_SEA) return;
    const sea = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      const from = (coastAt(village, Math.floor(y / RES) - MARGIN) + MARGIN) * RES;
      sea.fill(1, y * W + Math.min(W, Math.max(0, from)), (y + 1) * W);
    }
    this.openMouths(village, sea);
    // Rounded: the line lies where half of what is round a spot is sea.
    const soft = new Float32Array(W * H);
    const tmp = new Float32Array(W * H);
    blur(sea, soft, tmp, 2);
    blur(soft, sea, tmp, 2);
    const land = reach(sea, true);
    const water = reach(sea, false);
    for (let k = 0; k < soft.length; k++) soft[k] = (land[k]! - water[k]! + (land[k]! > 0 ? -0.5 : 0.5)) / RES;
    this.field = new Float32Array(W * H);
    blur(soft, this.field, tmp, 1);
    this.keepTiles(village);
  }

  /**
   * Bends the curve back where rounding took it over the middle of a tile: water
   * must show where fish swim, and dry ground where a house may stand.
   */
  private keepTiles(village: CoastVillage): void {
    const f = this.field!;
    const reach = KEEP_REACH * RES;
    for (let pass = 0; pass < 4; pass++) {
      for (let y = 2 - MARGIN; y < MAP_H + MARGIN - 2; y++) {
        const coast = coastAt(village, y);
        // Only the tiles near the shore of this row or its neighbours can be wrong.
        const from = Math.min(coast, coastAt(village, y - 1), coastAt(village, y + 1), this.westmost.get(y - 1) ?? coast, this.westmost.get(y) ?? coast, this.westmost.get(y + 1) ?? coast) - 2;
        const to = Math.max(coast, coastAt(village, y - 1), coastAt(village, y + 1)) + 2;
        for (let x = Math.max(2 - MARGIN, from); x < Math.min(MAP_W + MARGIN - 2, to); x++) {
          const wet = x >= coast || this.joins(x, y);
          if (!wet && this.fresh(village, x, y)) continue;
          const at = this.inland(x + 0.5, y + 0.5);
          const push = wet ? Math.min(0, -KEEP_WET - at) : Math.max(0, KEEP_DRY - at);
          if (push === 0) continue;
          const cx = (x + 0.5 + MARGIN) * RES - 0.5;
          const cy = (y + 0.5 + MARGIN) * RES - 0.5;
          for (let j = Math.ceil(cy - reach); j <= cy + reach; j++) {
            for (let i = Math.ceil(cx - reach); i <= cx + reach; i++) {
              const d = Math.hypot(i - cx, j - cy) / reach;
              if (d < 1 && i >= 0 && j >= 0 && i < W && j < H) f[j * W + i]! += push * 1.15 * (1 - d * d) ** 2;
            }
          }
        }
      }
    }
  }

  /** True on a tile of fresh water at a mouth, whose banks this curve already follows. */
  joins(x: number, y: number): boolean {
    return this.mouths.has(tileId(x, y));
  }

  private mouths = new Set<number>();
  /** The first such tile of each row that has one. */
  private westmost = new Map<number, number>();
  private water: Uint8Array | null = null;

  private fresh(village: CoastVillage, x: number, y: number): boolean {
    return (inBounds(x, y) ? this.water![tileIndex(x, y)] === 1 : riverAt(village, x, y)) && x < coastAt(village, y);
  }

  /** Adds the fresh water that meets the sea to it, as far as MOUTH tiles up. */
  private openMouths(village: CoastVillage, sea: Float32Array): void {
    this.water = createWater(village.seed, village.waterVersion, village.headlands);
    let edge: [number, number][] = [];
    const seen = this.mouths;
    const visit = (x: number, y: number, next: [number, number][]): void => {
      const id = tileId(x, y);
      if (seen.has(id) || !this.fresh(village, x, y)) return;
      seen.add(id);
      this.westmost.set(y, Math.min(x, this.westmost.get(y) ?? x));
      next.push([x, y]);
      for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) sea[((y + MARGIN) * RES + j) * W + (x + MARGIN) * RES + i] = 1;
    };
    for (let y = 1 - MARGIN; y < MAP_H + MARGIN - 1; y++) {
      const from = coastAt(village, y);
      visit(from - 1, y, edge);
      // Along the sides of the bay the sea lies above or below a brook, not beside it.
      for (const near of [coastAt(village, y - 1), coastAt(village, y + 1)]) for (let x = near; x < from; x++) visit(x, y, edge);
    }
    for (let step = 1; step < MOUTH; step++) {
      const next: [number, number][] = [];
      for (const [x, y] of edge) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) visit(x + dx, y + dy, next);
      edge = next;
    }
  }

  /** Tiles from a point to the shore: above 0 on land, below 0 at sea, Infinity without a sea. */
  inland(x: number, z: number): number {
    const f = this.field;
    if (!f) return Infinity;
    const gx = Math.min(W - 1.001, Math.max(0, (x + MARGIN) * RES - 0.5));
    const gz = Math.min(H - 1.001, Math.max(0, (z + MARGIN) * RES - 0.5));
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, k = j * W + i;
    return (f[k]! * (1 - fx) + f[k + 1]! * fx) * (1 - fz) + (f[k + W]! * (1 - fx) + f[k + W + 1]! * fx) * fz;
  }
}
