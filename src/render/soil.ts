// The look of natural ground, on the map and past it, in one material: grass,
// dry grass, earth, rock, sand and snow that run into each other by slope,
// height, the water that flows there and a broken edge from the detail itself.
//
// The detail is one tileable texture made when the game starts (nothing to
// download): the grain of grass in its red, of earth in its green, of rock in
// its blue and of sand in its alpha. The colours are laid over it in the
// shader, so four kinds of ground cost one texture read.

import * as THREE from 'three';
import { LAND_BORDER, LAND_RES } from './landfile';
import { CANOPY_FROM, CANOPY_FULL } from './terrain';

const GRAIN = 512;

/** A pseudo-random number source that gives the same ground every time. */
function dice(seed: number): () => number {
  let s = seed;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/** Adds one octave of soft noise that tiles: `cx` by `cy` cells across the texture. */
function octave(out: Float32Array, cx: number, cy: number, weight: number, random: () => number, ridge = false, SIZE = GRAIN): void {
  const lattice = Float32Array.from({ length: cx * cy }, random);
  for (let y = 0; y < SIZE; y++) {
    const fy = (y / SIZE) * cy, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty), r0 = y0 * cx, r1 = ((y0 + 1) % cy) * cx;
    for (let x = 0; x < SIZE; x++) {
      const fx = (x / SIZE) * cx, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % cx;
      const a = lattice[r0 + x0]!, b = lattice[r0 + x1]!, c = lattice[r1 + x0]!, d = lattice[r1 + x1]!;
      let v = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
      if (ridge) v = 1 - Math.abs(v * 2 - 1);
      out[y * SIZE + x]! += v * weight;
    }
  }
}

/** Stretches a layer to a mean of 0.5 and an even spread, as bytes into channel `c`. */
function settle(layer: Float32Array, data: Uint8Array, c: number, spread: number): void {
  let mean = 0;
  for (const v of layer) mean += v;
  mean /= layer.length;
  let dev = 0;
  for (const v of layer) dev += (v - mean) ** 2;
  const k = spread / Math.sqrt(dev / layer.length);
  for (let i = 0; i < layer.length; i++) data[i * 4 + c] = Math.min(255, Math.max(0, Math.round((0.5 + (layer[i]! - mean) * k) * 255)));
}

/** The grain of grass, earth, rock and sand. */
export function grainTexture(): THREE.DataTexture {
  const random = dice(77);
  const data = new Uint8Array(GRAIN * GRAIN * 4);
  const layer = (): Float32Array => new Float32Array(GRAIN * GRAIN);
  // Grass: clumps, and short blades that stand up the screen.
  const grass = layer();
  octave(grass, 8, 8, 0.5, random);
  octave(grass, 24, 24, 0.5, random);
  octave(grass, 90, 90, 0.35, random);
  for (let n = 0; n < 15000; n++) {
    let x = random() * GRAIN, y = random() * GRAIN;
    const lean = (random() - 0.5) * 0.9, length = 5 + random() * 9, light = (random() - 0.42) * 0.9;
    for (let k = 0; k < length; k++) {
      const i = (Math.floor(y) & (GRAIN - 1)) * GRAIN + (Math.floor(x) & (GRAIN - 1));
      grass[i]! += light * (0.35 + 0.65 * (k / length));
      x -= 0.707 + lean * 0.5;
      y -= 0.707 - lean * 0.5;
    }
  }
  settle(grass, data, 0, 0.17);
  // Earth: soft lumps and small stones.
  const earth = layer();
  octave(earth, 10, 10, 0.7, random);
  octave(earth, 40, 40, 0.5, random);
  octave(earth, 160, 160, 0.4, random);
  for (let n = 0; n < 1100; n++) {
    const x = random() * GRAIN, y = random() * GRAIN, r = 1.2 + random() ** 3 * 5, light = 0.3 + random() * 0.5;
    for (let j = -Math.ceil(r); j <= r; j++) for (let i = -Math.ceil(r); i <= r; i++) {
      const d = Math.hypot(i, j) / r;
      if (d < 1) earth[((Math.floor(y) + j) & (GRAIN - 1)) * GRAIN + ((Math.floor(x) + i) & (GRAIN - 1))]! += light * (1 - d * d) - (i + j > r * 0.7 ? 0.35 : 0);
    }
  }
  settle(earth, data, 1, 0.17);
  // Rock: beds lying across it, cracked.
  const rock = layer();
  octave(rock, 3, 14, 0.8, random);
  octave(rock, 7, 38, 0.6, random);
  octave(rock, 30, 60, 0.35, random);
  octave(rock, 14, 10, 0.7, random, true);
  octave(rock, 120, 160, 0.25, random);
  settle(rock, data, 2, 0.19);
  // Sand: fine grain and faint ripples.
  const sand = layer();
  octave(sand, 9, 9, 0.4, random);
  octave(sand, 16, 52, 0.35, random);
  octave(sand, 250, 250, 0.6, random);
  settle(sand, data, 3, 0.15);
  const t = new THREE.DataTexture(data, GRAIN, GRAIN, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 2;
  t.needsUpdate = true;
  return t;
}

/** Waves for the water: how they tip the surface, tileable. */
export function waveTexture(): THREE.DataTexture {
  const S = 256;
  const h = new Float32Array(S * S);
  const random = dice(19);
  // Noise drawn out across the wind, from long backs to chop: no two alike, so no weave shows from high up.
  for (const [across, along, weight] of [[5, 9, 1], [11, 19, 0.75], [23, 41, 0.42], [52, 90, 0.2]] as const) octave(h, across, along, weight, random, false, S);
  const data = new Uint8Array(S * S * 4);
  const at = (x: number, y: number): number => h[(y & (S - 1)) * S + (x & (S - 1))]!;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = (y * S + x) * 4;
    data[o] = Math.min(255, Math.max(0, 127.5 + (at(x - 1, y) - at(x + 1, y)) * 900));
    data[o + 1] = Math.min(255, Math.max(0, 127.5 + (at(x, y - 1) - at(x, y + 1)) * 900));
    data[o + 2] = Math.min(255, Math.max(0, at(x, y) * 100));
    data[o + 3] = 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const c = (hex: number): string => {
  const k = new THREE.Color(hex);
  return `vec3(${k.r.toFixed(4)}, ${k.g.toFixed(4)}, ${k.b.toFixed(4)})`;
};

/** Declarations for the ground's fragment shader. */
export const SOIL_PARS = /* glsl */ `
uniform sampler2D uGrain;
uniform sampler2D uShape;   // the way the land faces (x, z), its shelter, its height (see terrain.ts)
uniform sampler2D uCover;   // the water that runs over it, woods, shore
vec3 soilNormal = vec3(0.0, 1.0, 0.0);
float soilShade = 1.0;
float soilSnow = 0.0;
float soilOn = 0.0;         // 1 where the ground itself shows, 0 on paths, beds and things laid into the land
vec2 soilUv(vec2 at) { return ((at + ${LAND_BORDER}.0) * ${LAND_RES}.0 + 0.5) / vec2(textureSize(uShape, 0)); }
vec2 coverUv(vec2 at) { return ((at + ${LAND_BORDER}.0) * ${LAND_RES}.0 * 0.5 + 0.5) / vec2(textureSize(uCover, 0)); }
`;

/**
 * Works out the ground's colour into `diffuseColor`, and which way it faces.
 * Uses `vAtmo` (where it is) and `wildLayers.ba` (how worn the ground is
 * around what is built, and how close to the foot of something).
 */
export const SOIL_COLOR = /* glsl */ `
  vec4 lay = texture2D(uShape, soilUv(vAtmo.xz));
  vec4 cover = texture2D(uCover, coverUv(vAtmo.xz));
  soilNormal.xz = lay.xy * 2.0 - 1.0;
  soilNormal.y = sqrt(max(0.02, 1.0 - dot(soilNormal.xz, soilNormal.xz)));
  float high = vAtmo.y;
  // Grain up close, and the same grain far larger and turned, so that no repeat shows from high up.
  vec4 grain = texture2D(uGrain, vAtmo.xz * 0.23);
  vec4 wide = texture2D(uGrain, vec2(vAtmo.x * 0.031 - vAtmo.z * 0.022, vAtmo.x * 0.022 + vAtmo.z * 0.031));
  float big = texture2D(uAtmoNoise, vAtmo.xz * 0.0137 + 0.31).r;
  float mid = texture2D(uAtmoNoise, vAtmo.zx * 0.067).r;
  float ragged = (grain.g - 0.5) * 0.5 + (mid - 0.5) * 0.9 + (wide.b - 0.5) * 0.3;
  // Large soft changes of tone, dry patches in the open, and the blades themselves.
  vec3 grass = mix(${c(0x7f9758)}, ${c(0x9cb272)}, smoothstep(0.34, 0.66, big + (mid - 0.5) * 0.35));
  grass = mix(grass, ${c(0xb6b880)}, 0.5 * smoothstep(0.52, 0.74, mid + (wide.r - 0.5) * 0.3));
  grass *= 0.82 + 0.36 * grain.r + 0.2 * (wide.r - 0.5);
  // Under trees that stand close: fallen needles and leaves, dark between the trunks, mossy at the rim.
  float wood = cover.g;
  vec3 litter = mix(${c(0x54492f)}, ${c(0x7a6a45)}, smoothstep(0.3, 0.75, grain.g * 0.6 + mid * 0.5)) * (0.72 + 0.5 * grain.r);
  grass = mix(grass, ${c(0x566f3a)} * (0.76 + 0.48 * grain.r), smoothstep(0.08, 0.5, wood + ragged * 0.2) * 0.8);
  grass = mix(grass, litter, smoothstep(0.42, 0.85, wood + ragged * 0.35) * 0.72);
  vec3 earth = mix(${c(0x8d7350)}, ${c(0xb39a72)}, smoothstep(0.25, 0.75, grain.g)) * (0.9 + 0.2 * wide.g);
  // Rock is read from its two sides by height, so its beds lie level round the mountain and tip a little.
  // A second noise breaks the beds up and washes them out here and there.
  float tip = high * 0.21 + vAtmo.x * 0.018 - vAtmo.z * 0.012 + (mid - 0.5) * 0.16;
  vec4 beds = mix(texture2D(uGrain, vec2(vAtmo.z * 0.09, tip)), texture2D(uGrain, vec2(vAtmo.x * 0.09 + 0.5, tip)), smoothstep(-0.12, 0.12, abs(soilNormal.z) - abs(soilNormal.x)));
  float layers = mix(0.5, beds.b, 0.3 + 0.55 * smoothstep(0.35, 0.65, big + (wide.g - 0.5) * 0.5));
  vec3 rock = mix(${c(0x85817a)}, ${c(0xb9b3a8)}, smoothstep(0.14, 0.86, layers * 0.55 + wide.b * 0.25 + grain.g * 0.2));
  rock = mix(rock, ${c(0x978d7a)}, 0.45 * smoothstep(0.42, 0.66, mid));
  vec3 sand = mix(${c(0xcdbf98)}, ${c(0xe6dcbe)}, smoothstep(0.2, 0.8, grain.a * 0.7 + wide.a * 0.3));
  float worn = wildLayers.b;
  vec3 soil = mix(grass, earth, smoothstep(0.42, 0.66, worn * 1.05 + ragged * 0.34));
  // Where water runs the grass thins to stones and earth; where it is steep the rock comes through.
  soil = mix(soil, earth * vec3(1.02, 1.0, 0.96), 0.55 * smoothstep(0.4, 0.95, cover.r + ragged * 0.3) * step(0.3, high));
  float steep = 1.0 - soilNormal.y;
  float hills = (1.0 - smoothstep(3.0, 13.0, vAtmo.z)) * step(-1.0, vAtmo.z);
  float bare = smoothstep(0.17, 0.33, steep + ragged * 0.17 + 0.05 * smoothstep(4.0, 9.0, high) + hills * 0.17 * smoothstep(0.5, 0.62, mid + (wide.g - 0.5) * 0.4));
  soil = mix(soil, rock, bare);
  // Round rocks and outcrops the grass gives way to stones and gravel that came off them.
  float stony = cover.a;
  vec3 gravel = mix(earth, rock, 0.45 + 0.4 * smoothstep(0.45, 0.62, grain.g)) * (0.84 + 0.34 * grain.g);
  soil = mix(soil, gravel, smoothstep(0.2, 0.56, stony + ragged * 0.42) * 0.86);
  // Far past the map a wood is one roof of leaves: crowns lit from above, dark between them.
  float past = max(max(-vAtmo.x, vAtmo.x - 96.0), max(-vAtmo.z, vAtmo.z - 96.0));
  float roof = smoothstep(${CANOPY_FROM}.0, ${CANOPY_FULL}.0, past) * smoothstep(0.3, 0.6, wood);
  if (roof > 0.0) {
    vec4 crowns = texture2D(uGrain, vAtmo.xz * 0.043 + high * 0.02);
    vec3 leaves = mix(${c(0x2f5231)}, ${c(0x6b8a42)}, smoothstep(0.3, 0.72, crowns.g * 0.65 + mid * 0.35)) * (0.62 + 0.75 * smoothstep(0.25, 0.8, crowns.r * 0.4 + crowns.g * 0.6));
    soil = mix(soil, leaves, roof);
  }
  soil = mix(soil, sand, smoothstep(0.7, 0.86, cover.b + ragged * 0.12) * (1.0 - smoothstep(0.25, 0.7, high + ragged * 0.3)));
  soilShade = mix(0.42, 1.0, lay.b / 0.86);
  soilOn = 1.0;
  diffuseColor.rgb = soil * (1.0 - 0.34 * wildLayers.a);
  // Snow lies where it can hold, with a ragged lower edge.
  float white = smoothstep(-1.0, 1.0, high - uSnowLine + (mid - 0.5) * 4.5 + (wide.r - 0.5) * 1.5) * smoothstep(0.42, 0.7, soilNormal.y + (grain.g - 0.5) * 0.22);
  soilSnow = white;
`;


/** The uniforms the ground shares: the grain, and the shape and cover of the village's land (set when it loads). */
export function soilUniforms(): Record<'uGrain' | 'uShape' | 'uCover', THREE.IUniform> {
  return { uGrain: { value: grainTexture() }, uShape: { value: null }, uCover: { value: null } };
}

/** Lays natural ground into a Lambert material that already has the valley's weather (see wild.ts). Where `vPathShade` is not 0 the vertex colours stay. */
export function patchSoil(shader: THREE.WebGLProgramParametersWithUniforms, uniforms: Record<string, THREE.IUniform>): void {
  Object.assign(shader.uniforms, uniforms);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#define SOIL\n#include <common>\n${SOIL_PARS}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\nif (vPathShade == 0.0) {\n${SOIL_COLOR}\n}`)
    .replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uSnow.rgb * 1.25, soilSnow);')
    .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nif (soilOn > 0.5) normal = normalize((viewMatrix * vec4(soilNormal, 0.0)).xyz);')
    .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= soilShade;\nreflectedLight.directDiffuse *= 0.45 + 0.55 * soilShade;');
}
