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
  const n = 2 * r + 1;
  for (let y = 0; y < H; y++) {
    let sum = 0;
    const row = y * W;
    for (let x = -r; x <= r; x++) sum += from[row + Math.max(0, x)]!;
    for (let x = 0; x < W; x++) {
      tmp[row + x] = sum / n;
      sum += from[row + Math.min(W - 1, x + r + 1)]! - from[row + Math.max(0, x - r)]!;
    }
  }
  for (let x = 0; x < W; x++) {
    let sum = 0;
    for (let y = -r; y <= r; y++) sum += tmp[Math.max(0, y) * W + x]!;
    for (let y = 0; y < H; y++) {
      out[y * W + x] = sum / n;
      sum += tmp[Math.min(H - 1, y + r + 1) * W + x]! - tmp[Math.max(0, y - r) * W + x]!;
    }
  }
}

/** Distance of every sample to the nearest one where `inside` is not set, in samples, by two sweeps. */
function reach(inside: (k: number) => boolean): Float32Array {
  const d = new Float32Array(W * H);
  for (let k = 0; k < d.length; k++) d[k] = inside(k) ? 9999 : 0;
  const D = Math.SQRT2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x;
    if (d[k] === 0) continue;
    let v = d[k]!;
    if (x > 0) v = Math.min(v, d[k - 1]! + 1);
    if (y > 0) {
      v = Math.min(v, d[k - W]! + 1);
      if (x > 0) v = Math.min(v, d[k - W - 1]! + D);
      if (x < W - 1) v = Math.min(v, d[k - W + 1]! + D);
    }
    d[k] = v;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const k = y * W + x;
    if (d[k] === 0) continue;
    let v = d[k]!;
    if (x < W - 1) v = Math.min(v, d[k + 1]! + 1);
    if (y < H - 1) {
      v = Math.min(v, d[k + W]! + 1);
      if (x < W - 1) v = Math.min(v, d[k + W + 1]! + D);
      if (x > 0) v = Math.min(v, d[k + W - 1]! + D);
    }
    d[k] = v;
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
    const land = reach((k) => sea[k]! < 0.5);
    const water = reach((k) => sea[k]! >= 0.5);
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
