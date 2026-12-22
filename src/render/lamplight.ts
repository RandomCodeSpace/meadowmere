// The pools of light that lamps and lanterns throw on the ground after dark.
// One small texture over the map holds how much lamplight falls on each spot,
// and the ground's shader adds it: no lights, no draws, nothing per frame. The
// texture is only drawn again when lamps are built, cleared or change their look.

import * as THREE from 'three';
import { MAP_H, MAP_W } from '../sim/defs';

/** Texels per tile: enough for soft round pools. */
const RES = 3;
const W = MAP_W * RES;
const H = MAP_H * RES;

/** How far (tiles) a lamp lights the ground, for each tile of its glow's size, and how strongly. */
export const POOL: readonly [reach: number, strength: number] = [1.25, 0.8];
/** Lamps that light it otherwise: fires and lanterns are small lights, each with a pool of its own. */
export const POOLS: Readonly<Record<string, readonly [reach: number, strength: number]>> = { lamp_a1: [0.95, 0.42], lamp_a2: [1, 0.48] };

/** Draws the light of every pool (x, z, reach and strength) into `data`, one byte a texel. */
export function poolsInto(data: Uint8Array, spots: readonly number[]): void {
  data.fill(0);
  for (let s = 0; s < spots.length; s += 4) {
    const x = spots[s]!, z = spots[s + 1]!, reach = spots[s + 2]!, strength = spots[s + 3]!;
    const i1 = Math.min(W - 1, Math.ceil((x + reach) * RES)), j1 = Math.min(H - 1, Math.ceil((z + reach) * RES));
    for (let j = Math.max(0, Math.floor((z - reach) * RES)); j <= j1; j++) {
      const dz = (j + 0.5) / RES - z;
      for (let i = Math.max(0, Math.floor((x - reach) * RES)); i <= i1; i++) {
        const dx = (i + 0.5) / RES - x;
        const near = 1 - (dx * dx + dz * dz) / (reach * reach);
        // Where pools meet they brighten each other, but never past full light.
        if (near > 0) data[j * W + i] = 255 - (255 - data[j * W + i]!) * (1 - near * near * strength);
      }
    }
  }
}

export class LampPools {
  private data = new Uint8Array(W * H);
  private texture = new THREE.DataTexture(this.data, W, H, THREE.RedFormat, THREE.UnsignedByteType);
  readonly uniforms = { uLampPools: { value: this.texture } };

  constructor() {
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.unpackAlignment = 1;
    this.texture.needsUpdate = true;
  }

  set(spots: readonly number[]): void {
    poolsInto(this.data, spots);
    this.texture.needsUpdate = true;
  }
}

/** For the terrain's fragment shader, beside `#include <emissivemap_fragment>`; `uWindowGlow` is the light of the lamps now (sky.ts). */
export const LAMP_LIGHT = /* glsl */ `
  // The land past the map's edge has no lamps, and the texture's last row must not run on over it.
  vec2 lampAt = vWildAt / uWildSize;
  if (uLightsOn > 0.0 && lampAt == clamp(lampAt, 0.0, 1.0)) totalEmissiveRadiance += diffuseColor.rgb * uWindowGlow * texture2D(uLampPools, lampAt).r * 0.8;
`;
