// The natural land round the map, made once and kept: node tools/land.mjs
//
// Hills and snow mountains north and west of the map and low wooded hills south
// of it, worn by water: warped ridged noise, then rounds of rain that runs down
// the steepest way and cuts where much of it gathers. The land meets the map's
// edge level. It knows nothing of the coast, the river or the road: those
// follow the village (src/sim/coast.ts) and are cut in the game when it loads
// (src/render/terrain.ts), so a change there never needs a new bake.
//
// Writes public/land.bin: gzip of a small header, then the heights and the flow
// as differences from their neighbours, all low bytes, then all high bytes.

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { constants, gzipSync } from 'node:zlib';
import { LAND_BORDER, LAND_RES, LAND_SCALE } from '../src/render/landfile.ts';
import { MAP_H, MAP_W } from '../src/sim/defs.ts';

const B = LAND_BORDER, RES = LAND_RES;
const W = (MAP_W + 2 * B) * RES + 1, H = (MAP_H + 2 * B) * RES + 1, N = W * H;
const AMP = Number(process.argv[2] ?? 16);

// ---- Noise ----------------------------------------------------------------------
let seed = 5;
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const PERM = Array.from({ length: 512 }, (_, i) => i);
for (let i = 511; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [PERM[i], PERM[j]] = [PERM[j], PERM[i]]; }
const GX = [], GY = [];
for (let i = 0; i < 512; i++) { const a = random() * Math.PI * 2; GX.push(Math.cos(a)); GY.push(Math.sin(a)); }
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
function perlin(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = fade(xf), v = fade(yf);
  const g = (i, j) => { const a = PERM[(PERM[(xi + i) & 511] + yi + j) & 511]; return GX[a] * (xf - i) + GY[a] * (yf - j); };
  return (g(0, 0) * (1 - u) + g(1, 0) * u) * (1 - v) + (g(0, 1) * (1 - u) + g(1, 1) * u) * v;
}
const fbm = (x, y, s, octaves = 5, off = 0) => { let t = 0, k = 1; for (let o = 0; o < octaves; o++, k /= 2) t += perlin(x * s / k + off + o * 17, y * s / k - off) * k; return t * 1.6; };
function ridged(x, y, s, octaves, off) {
  let t = 0, w = 1, k = 1;
  for (let o = 0; o < octaves; o++, k /= 2) { const n = (1 - Math.abs(perlin(x * s / k + off + o * 9, y * s / k + off) * 1.9)) ** 2 * w; w = Math.min(1, Math.max(0, n * 1.6)); t += n * k; }
  return t / 1.9;
}
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---- The raw land ----------------------------------------------------------------
const land = new Float32Array(N);
/** How far a sample lies past the map; 0 on it. */
const past = new Float32Array(N);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const x = i / RES - B, z = j / RES - B, k = j * W + i;
  const dn = Math.max(0, -z), dw = Math.max(0, -x), ds = Math.max(0, z - MAP_H);
  const d = past[k] = Math.hypot(Math.max(dn, ds), Math.max(dw, x - MAP_W));
  if (d === 0) continue;
  const wx = 3.4 * fbm(x, z, .05, 3, 40), wz = 3.4 * fbm(x, z, .05, 3, 80);
  // Mountains round the north and west; towards the south-west they run out into the woods.
  const west = 1 - ss(MAP_H - 10, MAP_H + 34, z);
  const up = Math.max(-z + wz, (-x + wx) * west);
  const ring = ss(-7, 19, up), foot = ss(-2, 6, up);
  let h = foot * (.9 + 1.5 * fbm(x, z, .1, 5, 7)) + ring ** 1.1 * AMP * (.3 + .98 * ridged(x + wx, z + wz, .036, 6, 21));
  // Behind the peaks it falls away, so they stand against the sky.
  h *= 1 - ss(44, B, Math.max(dn, dw));
  if (ds > 0) h = Math.max(h, ss(5, 26, ds) * (1.1 + 2.2 * fbm(x, z, .06, 4, 55)));
  land[k] = Math.max(0, h) * ss(.3, 4.6, d);
}

// ---- Rain -----------------------------------------------------------------------
const flow = new Float32Array(N), order = new Uint32Array(N), avg = new Float32Array(N), to = new Int32Array(N);
const cell = 1 / RES;
for (let round = 0; round < 7; round++) {
  for (let k = 0; k < N; k++) { order[k] = k; to[k] = -1; }
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
    const k = j * W + i; let low = land[k], at = -1;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const n = k + dj * W + di; if (land[n] < low) { low = land[n]; at = n; } }
    to[k] = at;
  }
  order.sort((a, b) => land[b] - land[a]);
  flow.fill(cell * cell);
  for (const k of order) if (to[k] >= 0) flow[to[k]] += flow[k];
  const next = land.slice();
  for (let k = 0; k < N; k++) {
    if (to[k] < 0 || land[k] < .5) continue;
    const drop = land[k] - land[to[k]];
    next[k] = land[k] - Math.min(.26 * Math.sqrt(flow[k]) * Math.min(drop * 1.6, 1), drop * .8 + .01) * ss(.3, 4.6, past[k]);
  }
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const k = j * W + i; avg[k] = (next[k - 1] + next[k + 1] + next[k - W] + next[k + W]) / 4; }
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
    const k = j * W + i;
    land[k] = next[k] > .5 ? next[k] + (avg[k] - next[k]) * (.1 + .3 * ss(.18, .5, Math.abs(next[k] - avg[k]) / cell * 1.6)) : next[k];
  }
}

// ---- Packing --------------------------------------------------------------------
const heights = Uint16Array.from(land, (h) => Math.round(Math.min(65535, Math.max(0, h) * LAND_SCALE)));
// Flow at half the detail: how much water gathers, 0 to 255 over the logarithm.
const FW = (W >> 1) + 1, FH = (H >> 1) + 1, flows = new Uint16Array(FW * FH);
for (let j = 0; j < FH; j++) for (let i = 0; i < FW; i++) { const k = j * 2 * W + i * 2; flows[j * FW + i] = land[k] < .4 ? 0 : Math.round(ss(.6, 5, Math.log(flow[k])) * 31) * 8; }
/** Each value as its difference from what its left, upper and upper-left neighbours foretell, small numbers of either sign made positive. */
function foretell(v, w, h) {
  const out = new Uint16Array(v.length);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i, a = i ? v[k - 1] : 0, b = j ? v[k - w] : 0, c = i && j ? v[k - w - 1] : 0, d = v[k] - Math.max(0, a + b - c);
    out[k] = d < 0 ? -d * 2 - 1 : d * 2;
  }
  return [Uint8Array.from(out, (x) => x & 255), Uint8Array.from(out, (x) => x >> 8)];
}
const head = Buffer.from(Uint32Array.of(0x444e4c4d, W, H, FW, FH).buffer);
const raw = Buffer.concat([head, ...foretell(heights, W, H), ...foretell(flows, FW, FH)]);
const packed = gzipSync(raw, { level: 9, memLevel: 9, strategy: constants.Z_DEFAULT_STRATEGY });
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'land.bin'), packed);
let top = 0; for (const h of land) top = Math.max(top, h);
console.log(`land.bin: ${packed.length} bytes, ${W}x${H}, highest ${top.toFixed(1)}`);
