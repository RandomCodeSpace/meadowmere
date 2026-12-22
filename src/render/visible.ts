// Which triangles of a model the camera can ever see. The camera never turns and
// looks down the same diagonal, and the models it shows only ever turn in
// quarter turns, so a triangle that faces away or lies behind others in every
// one of those few views can be left out of what the screen draws. Shadows are
// drawn from the full model, since the sun sees other sides.
//
// Works on plain arrays (no three.js) so the tests can check it.

import { BOUNDARY_CORNERS, BUILDINGS, CROP_ORDER, MODEL_VARIANTS, STAND_INS, isKind, type BuildingKind } from '../sim/defs';
import { isGreatWork } from '../sim/greatworks';
import { lookOf } from '../sim/looks';

/** Wild things and garden pieces, always drawn in quarter turns. */
export const NATURE: ReadonlySet<BuildingKind> = new Set<BuildingKind>([
  'tree_oak', 'tree_pine', 'tree_birch', 'tree_apple', 'bush', 'rock', 'flowerbed', 'haystack',
  // What grows wild in the outer regions.
  'berry_bush', 'outcrop',
]);
/**
 * Models of those, every look-alike included: the camera can never see some of
 * their triangles, which the screen then leaves out.
 */
export const LIGHTENED: ReadonlySet<string> = new Set([...NATURE]
  // A kind still drawn with a stand-in (pieces of other models) is not in the pack to be worked on.
  .filter((kind) => !STAND_INS[kind])
  .flatMap((kind) => MODEL_VARIANTS[kind] ?? [kind])
  .concat('tree_stump', 'sapling'));
/**
 * Wild things still drawn with stand-ins (see STAND_INS): not in the pack, but
 * made lighter the same way once their stand-in is put together, so the many
 * that grow in the outer regions get coarse far models too.
 */
export const LIGHTENED_STAND_INS: ReadonlySet<string> = new Set([...NATURE].filter((kind) => !!STAND_INS[kind]));

/** Crop models (always drawn facing the same way, swaying in the wind). */
const CROP_MODELS: ReadonlySet<string> = new Set([
  'sprout',
  ...CROP_ORDER.flatMap((crop) => [`${crop}_mid`, `${crop}_ripe`]),
]);

/**
 * Classifies how a model can be visibility-culled for the fixed isometric camera:
 * - `'quarter'`: wild nature / scatter models drawn in all four quarter turns
 * - `'crop'`: crop models drawn at turn 0 with wind sway
 * - `'fixed'`: buildings and decor always drawn at turn 0 (never rotated)
 * - `null`: moving parts, visitors, water-turned or boundary-turned models, or far models
 */
export function screenCullKind(key: string): 'quarter' | 'crop' | 'fixed' | null {
  if (LIGHTENED.has(key) || LIGHTENED_STAND_INS.has(key)) return 'quarter';
  if (CROP_MODELS.has(key)) return 'crop';
  if (key.includes('__') || key.endsWith('_far')) return null;
  const kind: BuildingKind | null = Object.hasOwn(BUILDINGS, key) ? key as BuildingKind : lookOf(key)?.kind ?? null;
  if (!kind) return null;
  const def = BUILDINGS[kind];
  if (def.flat || def.onWater || NATURE.has(kind) || isGreatWork(kind)) return null;
  if (BOUNDARY_CORNERS[kind] !== undefined) return null;
  if (isKind(kind, 'fishing_dock') || isKind(kind, 'boathouse') || isKind(kind, 'water_mill') || isKind(kind, 'duck_house')) return null;
  return 'fixed';
}

/** The view directions a model is seen along, in its own frame (y up): the camera's, turned by each quarter turn. */
export interface ViewSet {
  /** For each view: right (x, y, z), up (x, y, z), towards the camera (x, y, z). */
  axes: Float64Array[];
}

const S3 = 1 / Math.sqrt(3);
const S2 = Math.SQRT1_2;
const S6 = 1 / Math.sqrt(6);

/**
 * The views of a model with a fixed facing (`turn = 0`, never rotated), seen
 * by the game's camera (looking along -(1, 1, 1)).
 */
export function singleTurnViews(lean: readonly [number, number] = [0, 0], squash: readonly (readonly [number, number])[] = []): ViewSet {
  return turnViews(1, lean, squash);
}

/**
 * The views of a model turned by each quarter turn, seen by the game's camera
 * (looking along -(1, 1, 1)).
 *
 * `lean` is the largest shear (x and z per unit of height) the model is drawn
 * with, from the breeze: each view is also taken leant that far each way.
 * `squash` lists stretches (across, up) the model is also drawn with, from the
 * bounce when it is placed.
 */
export function quarterTurnViews(lean: readonly [number, number] = [0, 0], squash: readonly (readonly [number, number])[] = []): ViewSet {
  return turnViews(4, lean, squash);
}

function turnViews(turns: 1 | 4, lean: readonly [number, number], squash: readonly (readonly [number, number])[]): ViewSet {
  const axes: Float64Array[] = [];
  // World axes of the camera.
  const right = [S2, 0, -S2];
  const up = [-S6, 2 * S6, -S6];
  const toward = [S3, S3, S3];
  const [lx, lz] = lean;
  const leans = lx || lz ? [[0, 0], [lx, 0], [-lx, 0], [0, lz], [0, -lz]] : [[0, 0]];
  // Leant at rest, or squashed (a bounce is too quick for the breeze to matter).
  const shapes: [number, number, number, number][] = [
    ...leans.map(([sx, sz]) => [1, 1, sx!, sz!] as [number, number, number, number]),
    ...squash.map(([w, t]) => [w, t, 0, 0] as [number, number, number, number]),
  ];
  for (let turn = 0; turn < turns; turn++) {
    // A point p of the model is drawn at T·R·S·H·p (move, turn, stretch, lean),
    // so on-screen axis a reads, in the model's own frame, Hᵀ·S·Rᵀ·a.
    const a = -turn * (Math.PI / 2);
    const c = Math.round(Math.cos(a));
    const s = Math.round(Math.sin(a));
    for (const [w, t, sx, sz] of shapes) {
      const axis = (v: number[]): number[] => {
        const r = [(c * v[0]! + s * v[2]!) * w, v[1]! * t, (-s * v[0]! + c * v[2]!) * w];
        return [r[0]!, r[1]! + sx * r[0]! + sz * r[2]!, r[2]!];
      };
      axes.push(Float64Array.from([...axis(right), ...axis(up), ...axis(toward)]));
    }
  }
  return { axes };
}

/**
 * Exact screen-space front-face test across every view in `views`: keeps any
 * triangle that is front-facing (counter-clockwise on screen, with a tiny
 * float32 safety margin) in at least one view. Triangles dropped here are
 * discarded by WebGL's `FrontSide` hardware culler in every view, so the
 * rendered pixels are bit-identical with zero rasterisation cost.
 */
export function frontFacingTriangles(positions: Float32Array, views: ViewSet): Uint8Array {
  const count = positions.length / 9;
  const keep = new Uint8Array(count);
  const axes = views.axes;
  const nViews = axes.length;
  // Exact 2D screen-space signed area is (e1 × e2) · (right × up) even under non-uniform squash and wind shear.
  const dirs = new Float64Array(nViews * 3);
  for (let v = 0; v < nViews; v++) {
    const ax = axes[v]!;
    const rx = ax[0]!, ry = ax[1]!, rz = ax[2]!;
    const ux = ax[3]!, uy = ax[4]!, uz = ax[5]!;
    const cx = ry * uz - rz * uy;
    const cy = rz * ux - rx * uz;
    const cz = rx * uy - ry * ux;
    const inv = 1 / (Math.hypot(cx, cy, cz) || 1);
    dirs[v * 3] = cx * inv;
    dirs[v * 3 + 1] = cy * inv;
    dirs[v * 3 + 2] = cz * inv;
  }
  for (let t = 0; t < count; t++) {
    const o = t * 9;
    const x0 = positions[o]!, y0 = positions[o + 1]!, z0 = positions[o + 2]!;
    const dx1 = positions[o + 3]! - x0, dy1 = positions[o + 4]! - y0, dz1 = positions[o + 5]! - z0;
    const dx2 = positions[o + 6]! - x0, dy2 = positions[o + 7]! - y0, dz2 = positions[o + 8]! - z0;
    const nx = dy1 * dz2 - dz1 * dy2;
    const ny = dz1 * dx2 - dx1 * dz2;
    const nz = dx1 * dy2 - dy1 * dx2;
    const len = Math.hypot(nx, ny, nz);
    if (len === 0) continue;
    const eps = -1e-6 * len;
    for (let v = 0; v < nViews; v++) {
      const d = v * 3;
      if (nx * dirs[d]! + ny * dirs[d + 1]! + nz * dirs[d + 2]! > eps) {
        keep[t] = 1;
        break;
      }
    }
  }
  return keep;
}

// Shared raster scratch buffers (reused within one view between yields, so
// interleaved generators never alias them and background jobs do not allocate
// ~600 KB per model).
let scratchDepth = new Float32Array(0);
let scratchOwner = new Int32Array(0);

/**
 * Marks the triangles of a triangle list (three vertices of x, y, z each) that
 * show in at least one of the views: front-facing (counter-clockwise on
 * screen) and nearest at some sample of a grid `res` samples across the model.
 * Yields after each view, so the work can be spread over several frames.
 */
export function* visibleTriangleSteps(positions: Float32Array, views: ViewSet, res: number): Generator<void, Uint8Array> {
  const count = positions.length / 9;
  const seen = new Uint8Array(count);
  const verts = positions.length / 3;
  const sx = new Float64Array(verts);
  const sy = new Float64Array(verts);
  const sz = new Float64Array(verts);
  const pixels = res * res;
  // Depths closer than this count as a tie: either triangle may win on the GPU.
  const EPS = 1e-4;
  for (const ax of views.axes) {
    if (scratchDepth.length < pixels) {
      scratchDepth = new Float32Array(pixels);
      scratchOwner = new Int32Array(pixels);
    }
    const depth = scratchDepth;
    const owner = scratchOwner;
    const a0 = ax[0]!, a1 = ax[1]!, a2 = ax[2]!;
    const a3 = ax[3]!, a4 = ax[4]!, a5 = ax[5]!;
    const a6 = ax[6]!, a7 = ax[7]!, a8 = ax[8]!;
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    for (let v = 0; v < verts; v++) {
      const o = v * 3;
      const x = positions[o]!; const y = positions[o + 1]!; const z = positions[o + 2]!;
      const px = x * a0 + y * a1 + z * a2;
      const py = x * a3 + y * a4 + z * a5;
      sx[v] = px;
      sy[v] = py;
      // Larger is nearer the camera.
      sz[v] = x * a6 + y * a7 + z * a8;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const k = res / (Math.max(maxX - minX, maxY - minY) * 1.0001 + 1e-9);
    for (let v = 0; v < verts; v++) {
      sx[v] = (sx[v]! - minX) * k;
      sy[v] = (sy[v]! - minY) * k;
    }
    // Pass 0: build the depth buffer and record the winning triangle per pixel.
    depth.fill(-Infinity, 0, pixels);
    owner.fill(-1, 0, pixels);
    for (let t = 0; t < count; t++) {
      const a = t * 3;
      const ax0 = sx[a]!; const ay0 = sy[a]!;
      const ax1 = sx[a + 1]!; const ay1 = sy[a + 1]!;
      const ax2 = sx[a + 2]!; const ay2 = sy[a + 2]!;
      const bx = ax1 - ax0; const by = ay1 - ay0;
      const cx = ax2 - ax0; const cy = ay2 - ay0;
      const area = bx * cy - by * cx;
      // Facing away (or edge-on): the GPU never draws it, so it hides nothing either.
      if (area <= 0) continue;
      const x0 = Math.max(0, Math.ceil((ax0 < ax1 ? (ax0 < ax2 ? ax0 : ax2) : (ax1 < ax2 ? ax1 : ax2)) - 0.5));
      const x1 = Math.min(res - 1, Math.floor((ax0 > ax1 ? (ax0 > ax2 ? ax0 : ax2) : (ax1 > ax2 ? ax1 : ax2)) - 0.5));
      const y0 = Math.max(0, Math.ceil((ay0 < ay1 ? (ay0 < ay2 ? ay0 : ay2) : (ay1 < ay2 ? ay1 : ay2)) - 0.5));
      const y1 = Math.min(res - 1, Math.floor((ay0 > ay1 ? (ay0 > ay2 ? ay0 : ay2) : (ay1 > ay2 ? ay1 : ay2)) - 0.5));
      if (x0 > x1 || y0 > y1) continue;
      const za = sz[a]!; const zb = sz[a + 1]! - za; const zc = sz[a + 2]! - za;
      const inv = 1 / area;
      const du = cy * inv;
      const dw = -by * inv;
      const qxStart = x0 + 0.5 - ax0;
      for (let py = y0; py <= y1; py++) {
        const qy = py + 0.5 - ay0;
        let u = (qxStart * cy - qy * cx) * inv;
        let w = (bx * qy - by * qxStart) * inv;
        let i = py * res + x0;
        for (let px = x0; px <= x1; px++, i++, u += du, w += dw) {
          if (u < 0 || w < 0 || u + w > 1) continue;
          const d = za + u * zb + w * zc;
          if (d > depth[i]!) {
            depth[i] = d;
            owner[i] = t;
          }
        }
      }
    }
    // Every triangle owning a pixel is guaranteed visible; mark them before pass 1
    // so pass 1 only checks remaining tie-case candidates.
    for (let i = 0; i < pixels; i++) {
      const t = owner[i]!;
      if (t >= 0) seen[t] = 1;
    }
    // Pass 1: check only unseen front-facing triangles for depth ties within EPS.
    for (let t = 0; t < count; t++) {
      if (seen[t]) continue;
      const a = t * 3;
      const ax0 = sx[a]!; const ay0 = sy[a]!;
      const ax1 = sx[a + 1]!; const ay1 = sy[a + 1]!;
      const ax2 = sx[a + 2]!; const ay2 = sy[a + 2]!;
      const bx = ax1 - ax0; const by = ay1 - ay0;
      const cx = ax2 - ax0; const cy = ay2 - ay0;
      const area = bx * cy - by * cx;
      if (area <= 0) continue;
      const x0 = Math.max(0, Math.ceil((ax0 < ax1 ? (ax0 < ax2 ? ax0 : ax2) : (ax1 < ax2 ? ax1 : ax2)) - 0.5));
      const x1 = Math.min(res - 1, Math.floor((ax0 > ax1 ? (ax0 > ax2 ? ax0 : ax2) : (ax1 > ax2 ? ax1 : ax2)) - 0.5));
      const y0 = Math.max(0, Math.ceil((ay0 < ay1 ? (ay0 < ay2 ? ay0 : ay2) : (ay1 < ay2 ? ay1 : ay2)) - 0.5));
      const y1 = Math.min(res - 1, Math.floor((ay0 > ay1 ? (ay0 > ay2 ? ay0 : ay2) : (ay1 > ay2 ? ay1 : ay2)) - 0.5));
      if (x0 > x1 || y0 > y1) continue;
      const za = sz[a]!; const zb = sz[a + 1]! - za; const zc = sz[a + 2]! - za;
      const inv = 1 / area;
      const du = cy * inv;
      const dw = -by * inv;
      const qxStart = x0 + 0.5 - ax0;
      let hit = false;
      for (let py = y0; py <= y1 && !hit; py++) {
        const qy = py + 0.5 - ay0;
        let u = (qxStart * cy - qy * cx) * inv;
        let w = (bx * qy - by * qxStart) * inv;
        let i = py * res + x0;
        for (let px = x0; px <= x1; px++, i++, u += du, w += dw) {
          if (u < 0 || w < 0 || u + w > 1) continue;
          const d = za + u * zb + w * zc;
          if (d >= depth[i]! - EPS) {
            seen[t] = 1;
            hit = true;
            break;
          }
        }
      }
    }
    yield;
  }
  return seen;
}

/** All of `visibleTriangleSteps` at once. */
export function visibleTriangles(positions: Float32Array, views: ViewSet, res: number): Uint8Array {
  const steps = visibleTriangleSteps(positions, views, res);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/**
 * A coarser model for when it is small on screen: every vertex moves to the
 * middle of the vertices sharing its cell of a grid `cell` units wide, and the
 * triangles that collapse (or come out the same as another) are dropped.
 * Returns the new positions of the triangles kept and which triangle of the
 * original each one was, for its colour and normal.
 */
export function clusterTriangles(positions: Float32Array, cell: number): { positions: Float32Array; from: Int32Array } {
  const n = positions.length / 3;
  const invCell = 1 / cell;
  const cells = new Map<number, number>();
  const sums: number[] = [];
  const cellOf = new Int32Array(n);
  for (let v = 0; v < n; v++) {
    const o = v * 3;
    const gx = Math.floor(positions[o]! * invCell) + 512;
    const gy = Math.floor(positions[o + 1]! * invCell) + 512;
    const gz = Math.floor(positions[o + 2]! * invCell) + 512;
    const key = ((gx & 1023) << 20) | ((gy & 1023) << 10) | (gz & 1023);
    let c = cells.get(key);
    if (c === undefined) {
      c = cells.size;
      cells.set(key, c);
      sums.push(0, 0, 0, 0);
    }
    cellOf[v] = c;
    const s = c * 4;
    sums[s]! += positions[o]!;
    sums[s + 1]! += positions[o + 1]!;
    sums[s + 2]! += positions[o + 2]!;
    sums[s + 3]!++;
  }
  const cellCount = cells.size;
  const avg = new Float32Array(cellCount * 3);
  for (let c = 0; c < cellCount; c++) {
    const inv = 1 / sums[c * 4 + 3]!;
    avg[c * 3] = sums[c * 4]! * inv;
    avg[c * 3 + 1] = sums[c * 4 + 1]! * inv;
    avg[c * 3 + 2] = sums[c * 4 + 2]! * inv;
  }
  const out: number[] = [];
  const from: number[] = [];
  const faces = new Set<number>();
  const stride = Math.max(1, cellCount);
  const stride2 = stride * stride;
  for (let t = 0; t < n / 3; t++) {
    const a = cellOf[t * 3]!; const b = cellOf[t * 3 + 1]!; const c = cellOf[t * 3 + 2]!;
    if (a === b || b === c || a === c) continue;
    // The same three cells in the same turning order make the same triangle.
    let id: number;
    if (a < b && a < c) id = a * stride2 + b * stride + c;
    else if (b < a && b < c) id = b * stride2 + c * stride + a;
    else id = c * stride2 + a * stride + b;
    if (faces.has(id)) continue;
    faces.add(id);
    from.push(t);
    out.push(
      avg[a * 3]!, avg[a * 3 + 1]!, avg[a * 3 + 2]!,
      avg[b * 3]!, avg[b * 3 + 1]!, avg[b * 3 + 2]!,
      avg[c * 3]!, avg[c * 3 + 1]!, avg[c * 3 + 2]!,
    );
  }
  return { positions: Float32Array.from(out), from: Int32Array.from(from) };
}
