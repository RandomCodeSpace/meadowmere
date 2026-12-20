// Which triangles of a model the camera can ever see. The camera never turns and
// looks down the same diagonal, and the models it shows only ever turn in
// quarter turns, so a triangle that faces away or lies behind others in every
// one of those few views can be left out of what the screen draws. Shadows are
// drawn from the full model, since the sun sees other sides.
//
// Works on plain arrays (no three.js) so the tests can check it.

import { MODEL_VARIANTS, STAND_INS, type BuildingKind } from '../sim/defs';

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
  .flatMap((kind) => MODEL_VARIANTS[kind] ?? [kind]));
/**
 * Wild things still drawn with stand-ins (see STAND_INS): not in the pack, but
 * made lighter the same way once their stand-in is put together, so the many
 * that grow in the outer regions get coarse far models too.
 */
export const LIGHTENED_STAND_INS: ReadonlySet<string> = new Set([...NATURE].filter((kind) => !!STAND_INS[kind]));

/** The view directions a model is seen along, in its own frame (y up): the camera's, turned by each quarter turn. */
export interface ViewSet {
  /** For each view: right (x, y, z), up (x, y, z), towards the camera (x, y, z). */
  axes: Float64Array[];
}

const S3 = 1 / Math.sqrt(3);
const S2 = Math.SQRT1_2;
const S6 = 1 / Math.sqrt(6);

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
  for (let turn = 0; turn < 4; turn++) {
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
 * Marks the triangles of a triangle list (three vertices of x, y, z each) that
 * show in at least one of the views: front-facing (counter-clockwise on
 * screen) and nearest at some sample of a grid `res` samples across the model.
 * Yields after each view, so the work can be spread over several frames.
 */
export function* visibleTriangleSteps(positions: Float32Array, views: ViewSet, res: number): Generator<void, Uint8Array> {
  const count = positions.length / 9;
  const seen = new Uint8Array(count);
  const sx = new Float64Array(positions.length / 3);
  const sy = new Float64Array(positions.length / 3);
  const sz = new Float64Array(positions.length / 3);
  const depth = new Float32Array(res * res);
  // Depths closer than this count as a tie: either triangle may win on the GPU.
  const EPS = 1e-4;
  for (const ax of views.axes) {
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    for (let v = 0; v < sx.length; v++) {
      const x = positions[v * 3]!; const y = positions[v * 3 + 1]!; const z = positions[v * 3 + 2]!;
      sx[v] = x * ax[0]! + y * ax[1]! + z * ax[2]!;
      sy[v] = x * ax[3]! + y * ax[4]! + z * ax[5]!;
      // Larger is nearer the camera.
      sz[v] = x * ax[6]! + y * ax[7]! + z * ax[8]!;
      minX = Math.min(minX, sx[v]!); maxX = Math.max(maxX, sx[v]!);
      minY = Math.min(minY, sy[v]!); maxY = Math.max(maxY, sy[v]!);
    }
    const k = res / (Math.max(maxX - minX, maxY - minY) * 1.0001 + 1e-9);
    for (let v = 0; v < sx.length; v++) {
      sx[v] = (sx[v]! - minX) * k;
      sy[v] = (sy[v]! - minY) * k;
    }
    // Twice over: first find the nearest depth at every sample, then mark every
    // triangle that reaches it there.
    depth.fill(-Infinity);
    for (let pass = 0; pass < 2; pass++) {
      for (let t = 0; t < count; t++) {
        const a = t * 3;
        const ax0 = sx[a]!; const ay0 = sy[a]!;
        const bx = sx[a + 1]! - ax0; const by = sy[a + 1]! - ay0;
        const cx = sx[a + 2]! - ax0; const cy = sy[a + 2]! - ay0;
        const area = bx * cy - by * cx;
        // Facing away (or edge-on): the GPU never draws it, so it hides nothing either.
        if (area <= 0) continue;
        if (pass === 1 && seen[t]) continue;
        const x0 = Math.max(0, Math.ceil(Math.min(ax0, sx[a + 1]!, sx[a + 2]!) - 0.5));
        const x1 = Math.min(res - 1, Math.floor(Math.max(ax0, sx[a + 1]!, sx[a + 2]!) - 0.5));
        const y0 = Math.max(0, Math.ceil(Math.min(ay0, sy[a + 1]!, sy[a + 2]!) - 0.5));
        const y1 = Math.min(res - 1, Math.floor(Math.max(ay0, sy[a + 1]!, sy[a + 2]!) - 0.5));
        const za = sz[a]!; const zb = sz[a + 1]! - za; const zc = sz[a + 2]! - za;
        const inv = 1 / area;
        let hit = false;
        for (let py = y0; py <= y1 && !hit; py++) {
          const qy = py + 0.5 - ay0;
          for (let px = x0; px <= x1; px++) {
            const qx = px + 0.5 - ax0;
            // Barycentric weights of the second and third vertex.
            const u = (qx * cy - qy * cx) * inv;
            const w = (bx * qy - by * qx) * inv;
            if (u < 0 || w < 0 || u + w > 1) continue;
            const d = za + u * zb + w * zc;
            const i = py * res + px;
            if (pass === 0) {
              if (d > depth[i]!) depth[i] = d;
            } else if (d >= depth[i]! - EPS) {
              seen[t] = 1;
              hit = true;
              break;
            }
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
  const cells = new Map<string, number>();
  const sums: number[] = [];
  const cellOf = new Int32Array(n);
  for (let v = 0; v < n; v++) {
    const key = `${Math.floor(positions[v * 3]! / cell)},${Math.floor(positions[v * 3 + 1]! / cell)},${Math.floor(positions[v * 3 + 2]! / cell)}`;
    let c = cells.get(key);
    if (c === undefined) {
      c = cells.size;
      cells.set(key, c);
      sums.push(0, 0, 0, 0);
    }
    cellOf[v] = c;
    sums[c * 4]! += positions[v * 3]!;
    sums[c * 4 + 1]! += positions[v * 3 + 1]!;
    sums[c * 4 + 2]! += positions[v * 3 + 2]!;
    sums[c * 4 + 3]!++;
  }
  const out: number[] = [];
  const from: number[] = [];
  const faces = new Set<string>();
  for (let t = 0; t < n / 3; t++) {
    const a = cellOf[t * 3]!; const b = cellOf[t * 3 + 1]!; const c = cellOf[t * 3 + 2]!;
    if (a === b || b === c || a === c) continue;
    // The same three cells in the same turning order make the same triangle.
    const first = Math.min(a, b, c);
    const id = first === a ? `${a},${b},${c}` : first === b ? `${b},${c},${a}` : `${c},${a},${b}`;
    if (faces.has(id)) continue;
    faces.add(id);
    from.push(t);
    for (const k of [a, b, c]) out.push(sums[k * 4]! / sums[k * 4 + 3]!, sums[k * 4 + 1]! / sums[k * 4 + 3]!, sums[k * 4 + 2]! / sums[k * 4 + 3]!);
  }
  return { positions: Float32Array.from(out), from: Int32Array.from(from) };
}
