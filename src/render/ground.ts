// What makes the ground look lived-in: grass that changes shade across the
// valley instead of a flat checkerboard, and tufts, flowers and pebbles
// scattered on every free tile. Decoration only; nothing here affects the rules.

import * as THREE from 'three';
import { BUILDINGS, MAP_H, MAP_W, isKind } from '../sim/defs';
import { hash2, smoothNoise, tileIndex, type GameState } from '../sim/state';
import { uploadFirst } from './upload';

// ---- Grass colour ---------------------------------------------------------

const CORNERS_W = MAP_W + 1;

const LUSH = new THREE.Color(0x74b84a);
const PLAIN = new THREE.Color(0x8ecb5c);
const DRY = new THREE.Color(0xa9cf62);

/**
 * Grass colour at the tile corner (x, y), written into `out`. Broad patches of
 * lush, plain and dry grass, with finer variation on top. Defined beyond the
 * map too, so the ground outside can carry the same colours on.
 */
export function grassAt(x: number, y: number, seed: number, out: THREE.Color): void {
  const broad = smoothNoise(x, y, 9, seed + 101);
  const fine = smoothNoise(x, y, 2.6, seed + 131);
  // Below 0.5 leans lush, above leans dry; most of the valley is in between.
  const t = (broad - 0.5) * 2;
  out.copy(PLAIN).lerp(t < 0 ? LUSH : DRY, Math.min(1, Math.abs(t) * 1.25));
  out.multiplyScalar(0.94 + fine * 0.12);
}

/** Grass colour at every tile corner of the map, so neighbouring tiles blend into each other. */
export function grassColors(seed: number): Float32Array {
  const color = new THREE.Color();
  const out = new Float32Array(CORNERS_W * (MAP_H + 1) * 3);
  for (let y = 0; y <= MAP_H; y++) {
    for (let x = 0; x <= MAP_W; x++) {
      grassAt(x, y, seed, color);
      out.set([color.r, color.g, color.b], (y * CORNERS_W + x) * 3);
    }
  }
  return out;
}

/** Index into `grassColors` for the corner at (x, y). */
export const cornerIndex = (x: number, y: number): number => (y * CORNERS_W + x) * 3;

// ---- Tufts, flowers, pebbles ------------------------------------------------

function geometryFrom(positions: number[], colors: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const normals = new Float32Array(positions.length);
  // Every face is lit like the ground it stands on, so cover never looks darker than the grass.
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

/**
 * A few blades of grass fanning out from one point. The camera never turns, so
 * the blades are built facing it: their width runs across the screen.
 */
function tuftGeometry(): THREE.BufferGeometry {
  const base = new THREE.Color(0x5e9f3c);
  const tip = new THREE.Color(0xa6dc6a);
  const positions: number[] = [];
  const colors: number[] = [];
  // Across the screen, and towards the camera, as map directions.
  const ax = Math.SQRT1_2;
  const az = -Math.SQRT1_2;
  const tx = Math.SQRT1_2;
  const tz = Math.SQRT1_2;
  const blades = [
    { at: -0.05, near: 0.0, lean: -0.05, height: 0.15, width: 0.022 },
    { at: 0.0, near: 0.02, lean: 0.01, height: 0.21, width: 0.026 },
    { at: 0.045, near: -0.01, lean: 0.06, height: 0.16, width: 0.022 },
    { at: 0.015, near: 0.045, lean: 0.035, height: 0.1, width: 0.02 },
  ];
  for (const blade of blades) {
    const ox = ax * blade.at + tx * blade.near;
    const oz = az * blade.at + tz * blade.near;
    positions.push(
      ox - ax * blade.width, 0, oz - az * blade.width,
      ox + ax * blade.width, 0, oz + az * blade.width,
      ox + ax * blade.lean, blade.height, oz + az * blade.lean,
    );
    colors.push(base.r, base.g, base.b, base.r, base.g, base.b, tip.r, tip.g, tip.b);
  }
  return geometryFrom(positions, colors);
}

/** A small flower: a stem and a flat blossom. The blossom is white so each one can be tinted. */
function flowerGeometry(): THREE.BufferGeometry {
  const stem = new THREE.Color(0x5e9f3c);
  const positions: number[] = [];
  const colors: number[] = [];
  positions.push(-0.012, 0, 0, 0.012, 0, 0, 0, 0.13, 0);
  colors.push(stem.r, stem.g, stem.b, stem.r, stem.g, stem.b, stem.r, stem.g, stem.b);
  // Blossom: a small square lying flat, square to the map, which the angled
  // camera shows as a diamond sitting on top of the stem.
  const r = 0.052;
  const y = 0.135;
  const quad = [-r, y, -r, -r, y, r, r, y, r, r, y, -r];
  for (const [a, b, c] of [[0, 1, 2], [0, 2, 3]] as const) {
    for (const i of [a, b, c]) {
      positions.push(quad[i * 3]!, quad[i * 3 + 1]!, quad[i * 3 + 2]!);
      colors.push(1, 1, 1);
    }
  }
  return geometryFrom(positions, colors);
}

// Room for as much cover as the map can hold (6000 and 900 on the original 48×48).
const MAX_TUFTS = Math.ceil(MAP_W * MAP_H * 2.6);
const MAX_FLOWERS = Math.ceil(MAP_W * MAP_H * 0.4);
const PETALS = [0xffffff, 0xffe27a, 0xf7a8c8, 0xc9a7f2, 0xff9d7a];

/**
 * Tufts and flowers on every tile that has nothing on it. Two draw calls for
 * the whole map. Rebuilt only when something is built or cleared.
 */
export class GroundCover {
  private tufts: THREE.InstancedMesh;
  private flowers: THREE.InstancedMesh;
  private petals = PETALS.map((hex) => new THREE.Color(hex));

  constructor(scene: THREE.Scene, material: THREE.Material) {
    const make = (geometry: THREE.BufferGeometry, capacity: number): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geometry, material, capacity);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.count = 0;
      scene.add(mesh);
      return mesh;
    };
    this.tufts = make(tuftGeometry(), MAX_TUFTS);
    this.flowers = make(flowerGeometry(), MAX_FLOWERS);
    this.flowers.setColorAt(0, this.petals[0]!);
  }

  rebuild(state: GameState): void {
    const tufts = this.tufts.instanceMatrix.array as Float32Array;
    const flowers = this.flowers.instanceMatrix.array as Float32Array;
    const tints = this.flowers.instanceColor!.array as Float32Array;
    let nTufts = 0;
    let nFlowers = 0;
    const seed = state.seed;

    const wet = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < MAP_W && y < MAP_H && state.water[tileIndex(x, y)] === 1;

    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const t = tileIndex(x, y);
        if (state.water[t]) continue;
        const id = state.grid[t]!;
        if (id) {
          // Wild trees and rocks keep the grass at their feet; everything built does not.
          const kind = state.byId.get(id)?.kind;
          if (!kind || BUILDINGS[kind].category !== null || BUILDINGS[kind].w > 1 || isKind(kind, 'townhall')) continue;
        }
        // Keep the beach around a pond bare.
        if (wet(x - 1, y) || wet(x + 1, y) || wet(x, y - 1) || wet(x, y + 1)
          || wet(x - 1, y - 1) || wet(x + 1, y - 1) || wet(x - 1, y + 1) || wet(x + 1, y + 1)) continue;

        // Meadow patches are thick with grass and flowers; elsewhere it is sparse.
        const meadow = smoothNoise(x, y, 7, seed + 211);
        const count = meadow > 0.62 ? 3 : meadow > 0.4 ? 2 : hash2(x, y, seed + 223) < 0.55 ? 1 : 0;
        for (let i = 0; i < count && nTufts < MAX_TUFTS; i++) {
          const px = x + 0.12 + hash2(x * 4 + i, y, seed + 227) * 0.76;
          const pz = y + 0.12 + hash2(x, y * 4 + i, seed + 229) * 0.76;
          const size = 0.7 + hash2(x + i * 5, y + i * 11, seed + 239) * 0.8;
          const o = nTufts++ * 16;
          tufts[o] = size; tufts[o + 1] = 0; tufts[o + 2] = 0; tufts[o + 3] = 0;
          tufts[o + 4] = 0; tufts[o + 5] = size; tufts[o + 6] = 0; tufts[o + 7] = 0;
          tufts[o + 8] = 0; tufts[o + 9] = 0; tufts[o + 10] = size; tufts[o + 11] = 0;
          tufts[o + 12] = px; tufts[o + 13] = 0; tufts[o + 14] = pz; tufts[o + 15] = 1;
        }

        const roll = hash2(x, y, seed + 241);
        if (roll < (meadow > 0.62 ? 0.5 : 0.07) && nFlowers < MAX_FLOWERS) {
          const px = x + 0.15 + hash2(x, y, seed + 251) * 0.7;
          const pz = y + 0.15 + hash2(x, y, seed + 257) * 0.7;
          const size = 0.8 + hash2(x, y, seed + 263) * 0.6;
          const o = nFlowers * 16;
          flowers[o] = size; flowers[o + 1] = 0; flowers[o + 2] = 0; flowers[o + 3] = 0;
          flowers[o + 4] = 0; flowers[o + 5] = size; flowers[o + 6] = 0; flowers[o + 7] = 0;
          flowers[o + 8] = 0; flowers[o + 9] = 0; flowers[o + 10] = size; flowers[o + 11] = 0;
          flowers[o + 12] = px; flowers[o + 13] = 0; flowers[o + 14] = pz; flowers[o + 15] = 1;
          // Flowers of one colour grow together in drifts.
          const drift = Math.floor(smoothNoise(x, y, 4, seed + 269) * this.petals.length * 0.999);
          const tint = this.petals[drift]!;
          tints[nFlowers * 3] = tint.r; tints[nFlowers * 3 + 1] = tint.g; tints[nFlowers * 3 + 2] = tint.b;
          nFlowers++;
        }
      }
    }

    this.tufts.count = nTufts;
    this.tufts.visible = nTufts > 0;
    this.flowers.count = nFlowers;
    this.flowers.visible = nFlowers > 0;
    if (nTufts > 0) uploadFirst(this.tufts.instanceMatrix, nTufts, 16);
    if (nFlowers > 0) {
      uploadFirst(this.flowers.instanceMatrix, nFlowers, 16);
      uploadFirst(this.flowers.instanceColor!, nFlowers, 3);
    }
  }
}
