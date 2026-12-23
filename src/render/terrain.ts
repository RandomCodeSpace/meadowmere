// The natural land of one village: the baked hills (land.bin, see tools/land.mjs)
// joined to what follows the village itself. The river and the road cut their
// valleys through them, and along the sea they end in a beach or a cliff
// wherever the village's own coast runs (see BorderLand in border.ts).
//
// From the finished heights come two small textures for the ground's shader
// (see soil.ts): which way each spot faces, how sheltered it is and how high;
// and how much water runs over it, how thick the woods stand and how near the
// sea is. The mesh itself only needs a corner a tile.

import * as THREE from 'three';
import { packFile } from '../assets';
import { MAP_H, MAP_W } from '../sim/defs';
import { RIVER_HALF, hash2 } from '../sim/state';
import type { BorderLand } from './border';
import { LAMP } from './harbour';
import type { LandmarkSite } from '../sim/landmarks';
import { onPad, padAt } from './landmarks';
import { LAND_BORDER, LAND_RES, readLand, type LandFile } from './landfile';
import { fetchWithPreload, gunzip } from './models';
import { isGzip } from './pack';

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Fetches the baked land. */
export async function loadLand(baseUrl: string): Promise<LandFile> {
  const file = packFile('land.bin');
  const response = await fetchWithPreload(`${baseUrl}${file}`);
  if (!response.ok) throw new Error(`${file}: ${response.status}`);
  let buffer = await response.arrayBuffer();
  if (isGzip(new Uint8Array(buffer))) buffer = await gunzip(buffer);
  return readLand(buffer);
}

/** Past this many tiles from the map the woods are no longer single trees but the land itself, raised to their crowns (see `canopyAt`). */
export const CANOPY_FROM = 21;
export const CANOPY_FULL = 27;
/** How much of a wood is drawn as raised land at a distance past the map, 0 to 1. */
export const canopyAt = (past: number): number => smooth(CANOPY_FROM, CANOPY_FULL, past);

/** How much of the ground under a wood so thick (0 to 255) is the wood's own: needles and leaves lie wide round each tree, so it is brown long before the trees close. */
const floorOf = (wood: number): number => Math.round(255 * (wood / 255) ** 0.8);

/** The highest a landmark's level ground lies above the map, in tiles. */
const PAD_TOP = 1.4;

/** Height that fills the texture's range, in tiles. */
export const LAND_TOP = 24;

export class Terrain {
  readonly width: number;
  readonly height: number;
  readonly heights: Float32Array;
  /** x and z of the way each sample faces, its shelter, its height; and flow, woods, shore. */
  readonly shape: THREE.DataTexture;
  readonly cover: THREE.DataTexture;
  private woods: Uint8Array;
  /** How near the sea each sample of the cover lies, 1 at the shore to 0 six tiles inland. */
  private shores: Float32Array;
  private coverWidth: number;

  constructor(readonly file: LandFile, readonly land: BorderLand, wood: (x: number, z: number, h: number, slope: number) => number) {
    const W = (this.width = file.width);
    const H = (this.height = file.height);
    const h = (this.heights = file.heights.slice());
    // How high the level ground of each landmark lies: as the land there, but never far above the map.
    for (const site of land.landmarks) {
      if (!onPad(site)) continue;
      const i = Math.round((site.x + LAND_BORDER) * LAND_RES);
      const j = Math.round((site.z + LAND_BORDER) * LAND_RES);
      this.pads.push({ site, y: Math.min(PAD_TOP, Math.max(0, this.shaped(site.x, site.z, h[j * W + i]!))) });
    }
    for (let j = 0; j < H; j++) {
      const z = j / LAND_RES - LAND_BORDER;
      const row = j * W;
      for (let i = 0; i < W; i++) h[row + i] = this.shaped(i / LAND_RES - LAND_BORDER, z, h[row + i]!);
    }
    // Apply landmark levelling only inside each pad's bounding box instead of scanning all 440×440 samples per pad.
    for (const { site, y } of this.pads) {
      const r = site.half + 3;
      const i0 = Math.max(0, Math.floor((site.x - r + LAND_BORDER) * LAND_RES));
      const i1 = Math.min(W - 1, Math.ceil((site.x + r + LAND_BORDER) * LAND_RES));
      const j0 = Math.max(0, Math.floor((site.z - r + LAND_BORDER) * LAND_RES));
      const j1 = Math.min(H - 1, Math.ceil((site.z + r + LAND_BORDER) * LAND_RES));
      for (let j = j0; j <= j1; j++) {
        const z = j / LAND_RES - LAND_BORDER;
        const row = j * W;
        for (let i = i0; i <= i1; i++) {
          const x = i / LAND_RES - LAND_BORDER;
          if (x >= 0 && z >= 0 && x <= MAP_W && z <= MAP_H) continue;
          const k = row + i;
          h[k] = h[k]! + (y - h[k]!) * padAt(site, x, z);
        }
      }
    }
    const shelter = this.shelter();
    const shape = new Uint8Array(W * H * 4);
    const slopes = new Float32Array(W * H);
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const k = j * W + i;
        const dx = ((h[k + (i < W - 1 ? 1 : 0)]! - h[k - (i ? 1 : 0)]!) * LAND_RES) / 2;
        const dz = ((h[k + (j < H - 1 ? W : 0)]! - h[k - (j ? W : 0)]!) * LAND_RES) / 2;
        const n = Math.hypot(dx, dz, 1);
        slopes[k] = Math.hypot(dx, dz);
        shape[k * 4] = Math.round((-dx / n) * 127.5 + 127.5);
        shape[k * 4 + 1] = Math.round((-dz / n) * 127.5 + 127.5);
        shape[k * 4 + 2] = Math.round(shelter[k]! * 255);
        shape[k * 4 + 3] = Math.round((Math.min(LAND_TOP, Math.max(0, h[k]!)) / LAND_TOP) * 255);
      }
    }
    this.shape = texture(shape, W, H);
    const CW = (this.coverWidth = file.flowWidth);
    const CH = file.flow.length / CW;
    const cover = new Uint8Array(CW * CH * 4);
    this.woods = new Uint8Array(CW * CH);
    this.shores = new Float32Array(CW * CH);
    for (let j = 0; j < CH; j++) {
      for (let i = 0; i < CW; i++) {
        const k = j * CW + i;
        const x = (i * 2) / LAND_RES - LAND_BORDER;
        const z = (j * 2) / LAND_RES - LAND_BORDER;
        const f = Math.min(H - 1, j * 2) * W + Math.min(W - 1, i * 2);
        const outside = x < 0 || z < 0 || x > MAP_W || z > MAP_H;
        const inland = land.inland(x, z);
        this.woods[k] = outside && inland > 1.5 ? Math.round(255 * wood(x, z, h[f]!, slopes[f]!)) : 0;
        cover[k * 4] = file.flow[k]!;
        cover[k * 4 + 1] = floorOf(this.woods[k]!);
        // The shore: 255 at the water, falling to 0 six tiles inland.
        this.shores[k] = land.sea ? Math.min(1, Math.max(0, 1 - inland / 6)) : 0;
        cover[k * 4 + 2] = Math.round(255 * this.shores[k]!);
        cover[k * 4 + 3] = 0;
      }
    }
    // Far out the woods are part of the land: raised to the height of their crowns, a lump here and there.
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const x = i / LAND_RES - LAND_BORDER;
        const z = j / LAND_RES - LAND_BORDER;
        const past = Math.max(-x, x - MAP_W, -z, z - MAP_H);
        if (past <= CANOPY_FROM) continue;
        const roof = canopyAt(past) * smooth(0.25, 0.65, this.woodAt(x, z));
        if (roof > 0) h[j * W + i]! += roof * (0.9 + 0.75 * hash2(i, j, 907));
      }
    }
    this.coverData = cover;
    this.cover = texture(cover, CW, CH);
  }

  /**
   * Fits the ground on the map to what stands on it: brown and dark where trees
   * stand close, stony where rocks lie, sand on the bed and the banks of all
   * water. `each` calls back with the middle of every tree and rock on the map,
   * `wet` says which tiles are water. Called when the map changes.
   */
  settle(each: (tree: (x: number, z: number, leafy: boolean) => void, rock: (x: number, z: number, size: number) => void) => void, wet: (x: number, y: number) => boolean): void {
    const W = this.coverWidth;
    const step = 2 / LAND_RES;
    const first = LAND_BORDER / step;
    const across = MAP_W / step;
    const down = MAP_H / step;
    const sums = this.sums;
    sums.fill(0);
    /** Adds a soft round patch to one of the three layers. */
    const patch = (layer: number, x: number, z: number, radius: number, weight: number): void => {
      const r = Math.ceil(radius / step);
      const ci = Math.round(x / step);
      const cj = Math.round(z / step);
      for (let j = Math.max(0, cj - r); j <= Math.min(down, cj + r); j++) {
        for (let i = Math.max(0, ci - r); i <= Math.min(across, ci + r); i++) {
          const d = Math.hypot(i * step - x, j * step - z) / radius;
          if (d < 1) sums[(j * (across + 1) + i) * 3 + layer]! += weight * (1 - d * d) * (1 - d * d);
        }
      }
    };
    each((x, z, leafy) => {
      patch(0, x, z, 2.3, 0.42);
      if (leafy) patch(2, x, z, 2, 0.6);
    }, (x, z, size) => patch(1, x, z, 0.95 + size * 0.62, 0.95));
    for (let j = 0; j <= down; j++) {
      for (let i = 0; i <= across; i++) {
        const o = ((j + first) * W + i + first) * 4;
        // Next to the map's edge the woods past it reach over.
        const edge = i === 0 || j === 0 || i === across || j === down ? floorOf(this.woods[(j + first) * W + i + first]!) : 0;
        this.coverData[o + 1] = Math.max(edge, Math.min(255, Math.round(sums[(j * (across + 1) + i) * 3]! * 255)));
        this.coverData[o + 3] = Math.min(255, Math.round(sums[(j * (across + 1) + i) * 3 + 1]! * 255));
        // No water runs over the level map: there the first layer says how many leaves fall.
        this.coverData[o] = Math.min(255, Math.round(sums[(j * (across + 1) + i) * 3 + 2]! * 255));
        let near = 0;
        let wide = 0;
        for (let dy = -2; dy < 2; dy++) for (let dx = -2; dx < 2; dx++) if (wet(i * step + dx, j * step + dy)) {
          wide++;
          if (dx >= -1 && dx < 1 && dy >= -1 && dy < 1) near++;
        }
        const bank = near > 0 ? 0.84 + near * 0.04 : wide > 0 ? 0.52 + wide * 0.015 : 0;
        this.coverData[o + 2] = Math.round(255 * Math.max(bank, this.shores[(j + first) * W + i + first]!));
      }
    }
    this.cover.needsUpdate = true;
  }

  private coverData: Uint8Array;
  private pads: { site: LandmarkSite; y: number }[] = [];
  private sums = new Float32Array((MAP_W * LAND_RES / 2 + 1) * (MAP_H * LAND_RES / 2 + 1) * 3);

  /** The baked height at a point, cut by the village's river, road and coast. */
  private shaped(x: number, z: number, baked: number): number {
    if (x >= 0 && z >= 0 && x <= MAP_W && z <= MAP_H) return 0;
    const land = this.land;
    let h = baked;
    if (x < 0) h *= smooth(1.3, 10, land.passAway(x, z));
    const river = land.riverDistance(x, z);
    if (river < 12) h *= smooth(RIVER_HALF + 0.7, RIVER_HALF + 9, river);
    if (!land.sea || x < MAP_W - 26) return h;
    // The cape stands above the sea for the lighthouse, level where the tower is.
    if (z < 0 && z > -20) {
      const cape = 3 * smooth(MAP_W - 14, MAP_W - 3, x) * smooth(0.2, 4, -z) * (1 - smooth(8, 18, -z)) * smooth(RIVER_HALF + 0.8, RIVER_HALF + 3.6, river);
      h = Math.max(h, cape);
      h += (3 - h) * smooth(3.4, 1.6, Math.hypot(x - LAMP.x, z - LAMP.z));
    }
    const inland = land.inland(x, z);
    // High ground breaks off in a cliff, low ground runs out over the beach, and both go on a little way under the sea.
    return inland > 0 ? h * smooth(0.1, 1.9, inland) : Math.max(-1.5, inland * 0.5);
  }

  /** How open to the sky each sample is, 1 on ridges and plains to about 0.4 deep in a gully: from how much higher the land round it stands. */
  private shelter(): Float32Array {
    const { width: W, height: H, heights: h } = this;
    const len = W * H;
    const out = new Float32Array(len).fill(1);
    const tmp = new Float32Array(len);
    const mean = new Float32Array(len);
    const blur = (r: number): void => {
      const inv = 1 / (2 * r + 1);
      const wEnd = W - 1 - r;
      for (let y = 0; y < H; y++) {
        const row = y * W;
        let sum = h[row]! * (r + 1);
        for (let x = 1; x <= r; x++) sum += h[row + x]!;
        for (let x = 0; x < r; x++) {
          tmp[row + x] = sum * inv;
          sum += h[row + x + r + 1]! - h[row]!;
        }
        for (let x = r; x < wEnd; x++) {
          tmp[row + x] = sum * inv;
          sum += h[row + x + r + 1]! - h[row + x - r]!;
        }
        const last = h[row + W - 1]!;
        for (let x = wEnd; x < W; x++) {
          tmp[row + x] = sum * inv;
          sum += last - h[row + x - r]!;
        }
      }
      const hEnd = H - 1 - r;
      for (let x = 0; x < W; x++) {
        let sum = tmp[x]! * (r + 1);
        for (let y = 1; y <= r; y++) sum += tmp[y * W + x]!;
        for (let y = 0; y < r; y++) {
          mean[y * W + x] = sum * inv;
          sum += tmp[(y + r + 1) * W + x]! - tmp[x]!;
        }
        for (let y = r; y < hEnd; y++) {
          mean[y * W + x] = sum * inv;
          sum += tmp[(y + r + 1) * W + x]! - tmp[(y - r) * W + x]!;
        }
        const last = tmp[(H - 1) * W + x]!;
        for (let y = hEnd; y < H; y++) {
          mean[y * W + x] = sum * inv;
          sum += last - tmp[(y - r) * W + x]!;
        }
      }
    };
    for (const [r, strength] of [[1, 0.9], [3, 0.42], [8, 0.13]] as const) {
      blur(r);
      for (let k = 0; k < len; k++) {
        let d = (mean[k]! - h[k]!) * strength;
        if (d > 0.5) d = 0.5;
        else if (d < -0.12) d = -0.12;
        out[k] = out[k]! * (1 - d);
      }
    }
    for (let k = 0; k < len; k++) {
      const v = out[k]! * 0.86;
      out[k] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
    return out;
  }

  /** Height of the ground at a point. */
  heightAt(x: number, z: number): number {
    const gx = Math.min(this.width - 1.001, Math.max(0, (x + LAND_BORDER) * LAND_RES));
    const gz = Math.min(this.height - 1.001, Math.max(0, (z + LAND_BORDER) * LAND_RES));
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, k = j * this.width + i, h = this.heights;
    return (h[k]! * (1 - fx) + h[k + 1]! * fx) * (1 - fz) + (h[k + this.width]! * (1 - fx) + h[k + this.width + 1]! * fx) * fz;
  }

  /** How thick the woods stand at a point, 0 to 1. */
  woodAt(x: number, z: number): number {
    const CH = this.woods.length / this.coverWidth;
    const i = Math.min(this.coverWidth - 1, Math.max(0, Math.round(((x + LAND_BORDER) * LAND_RES) / 2)));
    const j = Math.min(CH - 1, Math.max(0, Math.round(((z + LAND_BORDER) * LAND_RES) / 2)));
    return this.woods[j * this.coverWidth + i]! / 255;
  }

  dispose(): void {
    this.shape.dispose();
    this.cover.dispose();
  }
}

function texture(data: Uint8Array, width: number, height: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
