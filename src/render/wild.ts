// How land the village does not own yet looks: the ground and everything on it
// a little darker and greyer, fading in softly beyond the edge of owned land.
//
// One small texture covers the map, holding how "wild" each spot is. Every
// material that draws the valley (ground, grass tufts, trees, buildings, the
// pond, the scenery beyond the edge) reads it in its fragment shader, so the
// look costs no extra draw calls and nothing per frame. The texture is only
// rewritten when land is bought or something is built. It keeps two layers, before and after the
// purchase, so the darkness can lift with a short fade driven by one number.
// Its other two layers hold how worn the ground is around what is built, and how
// close a wall is (see `wearInto` in ground.ts).

import * as THREE from 'three';
import { MAP_H, MAP_W, PLOT_COUNT, PLOTS_X, PLOTS_Y } from '../sim/defs';
import { wearInto } from './ground';
import { plotColumn, plotIndex, plotOfTile, plotRect, plotRow, smoothNoise } from '../sim/state';

/** Texels per tile. Enough for a soft, slightly wavy edge. */
const RES = 4;
const TEX_W = MAP_W * RES;
const TEX_H = MAP_H * RES;
/** How far (tiles) beyond owned land the darkness takes to come in fully. */
const RAMP = 2.2;
/** How long the darkness takes to lift from a plot just bought, in seconds. */
export const LIFT_SECONDS = 0.9;

/** GLSL: turns a colour into its wild-land look, given the position on the map (tile units). */
const WILD_GLSL = /* glsl */ `
uniform sampler2D uWildMap;
uniform float uWildLift;
uniform vec2 uWildSize;
vec3 wildShade(vec3 color, vec2 at, vec4 layers) {
  float wild = mix(layers.r, layers.g, uWildLift);
  // Beyond the map the land belongs to nobody.
  vec2 outside = max(max(-at, at - uWildSize), 0.0);
  // Past the edge it is all a little muted alike, owned land beside it or not: not part of the game.
  float beyond = max(outside.x, outside.y);
  wild = max(wild * (1.0 - smoothstep(2.0, 11.0, beyond)), smoothstep(0.0, 8.0, beyond) * 0.5);
  float grey = dot(color, vec3(0.3, 0.59, 0.11));
  vec3 muted = mix(color, vec3(grey) * vec3(0.98, 1.0, 1.03), 0.45);
  vec3 shaded = mix(color, muted * 0.76, wild);
  // The scenery past the edge fades into the distance, paler, softer and a
  // little blue, so the valley stays the picture. Only ever a share of the
  // colour itself, so it darkens with the evening like everything else.
  float haze = smoothstep(3.0, 46.0, length(outside)) * 0.62;
  float lum = dot(shaded, vec3(0.3, 0.59, 0.11));
  return mix(shaded, vec3(lum) * vec3(0.9, 1.0, 1.14) * 1.12, haze);
}
vec3 wildShade(vec3 color, vec2 at) {
  return wildShade(color, at, texture2D(uWildMap, at / uWildSize));
}
`;

/**
 * The tile under every point of a model, worked out in the vertex shader. For
 * an instanced model this is the instance's own spot, so a tree or a house
 * takes the shade of the ground it stands on all the way up.
 */
const WILD_VERTEX = /* glsl */ `
  vec4 wildPos = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    wildPos = instanceMatrix * wildPos;
  #endif
  vWildAt = (modelMatrix * wildPos).xz;
`;

export class WildLand {
  readonly uniforms: {
    uWildMap: { value: THREE.DataTexture };
    uWildLift: { value: number };
    uWildSize: { value: THREE.Vector2 };
  };
  private data = new Uint8Array(TEX_W * TEX_H * 4);
  private texture: THREE.DataTexture;
  /** Which plots were owned when the texture was last drawn. */
  private drawn = new Uint8Array(PLOT_COUNT).fill(2);
  private liftStart = -1;

  constructor() {
    this.texture = new THREE.DataTexture(this.data, TEX_W, TEX_H, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.wrapS = this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;
    this.uniforms = {
      uWildMap: { value: this.texture },
      uWildLift: { value: 1 },
      uWildSize: { value: new THREE.Vector2(MAP_W, MAP_H) },
    };
  }

  /**
   * Further changes every valley material gets along with the wild-land look
   * (the weather and the time of day, see sky.ts). Set before the first frame.
   */
  also: ((shader: THREE.WebGLProgramParametersWithUniforms, snowHold: number) => void) | null = null;

  /** Adds the wild-land look to a three.js material's shaders. Call from `onBeforeCompile`. */
  patch(shader: THREE.WebGLProgramParametersWithUniforms, snowHold = 1): void {
    this.also?.(shader, snowHold);
    Object.assign(shader.uniforms, this.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWildAt;')
      .replace('#include <project_vertex>', `#include <project_vertex>\n${WILD_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vWildAt;\n${WILD_GLSL}`)
      // Read once, before anything that uses the map; the shade goes on last, over the seasons and the snow.
      .replace('#include <map_fragment>', 'vec4 wildLayers = texture2D(uWildMap, vWildAt / uWildSize);\n#include <map_fragment>')
      .replace('#include <alphamap_fragment>', 'diffuseColor.rgb = wildShade(diffuseColor.rgb, vWildAt, wildLayers);\n#include <alphamap_fragment>');
  }

  /** Gives a plain material the wild-land look. `snowHold`: how well snow stays on it (see sky.ts). */
  apply<T extends THREE.Material>(material: T, snowHold = 1): T {
    material.onBeforeCompile = (shader) => this.patch(shader, snowHold);
    material.customProgramCacheKey = () => 'wild';
    return material;
  }

  /** The GLSL function, for hand-written shaders (the pond): `wildShade(color, tile)`. */
  static readonly glsl = WILD_GLSL;

  /**
   * Redraws the texture when the owned land has changed. `fade` lifts the
   * darkness from what was just bought over a moment; otherwise (a village
   * was loaded) the new look shows at once.
   */
  sync(owned: Uint8Array, clock: number, fade: boolean): boolean {
    let same = true;
    for (let p = 0; p < PLOT_COUNT; p++) if (owned[p] !== this.drawn[p]) same = false;
    if (same) return false;
    this.drawn.set(owned);
    const data = this.data;
    // The old picture moves to the first layer, the new one is drawn into the second.
    for (let o = 0; o < data.length; o += 4) data[o] = fade ? data[o + 1]! : 0;
    for (let j = 0; j < TEX_H; j++) {
      const ty = (j + 0.5) / RES;
      for (let i = 0; i < TEX_W; i++) {
        const tx = (i + 0.5) / RES;
        const plot = plotOfTile(Math.floor(tx), Math.floor(ty));
        const px = plotColumn(plot);
        const py = plotRow(plot);
        const o = (j * TEX_W + i) * 4;
        let wild = 0;
        if (!owned[plot]) {
          // Distance to the nearest owned land. The ramp is shorter than a plot,
          // so only the eight plots around this one can be near enough to matter.
          let near = RAMP + 1;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = px + dx;
              const ny = py + dy;
              if (nx < 0 || ny < 0 || nx >= PLOTS_X || ny >= PLOTS_Y || !owned[plotIndex(nx, ny)]) continue;
              const r = plotRect(plotIndex(nx, ny));
              const ex = Math.max(r.x - tx, 0, tx - (r.x + r.w));
              const ey = Math.max(r.y - ty, 0, ty - (r.y + r.h));
              near = Math.min(near, Math.hypot(ex, ey));
            }
          }
          const wobble = (smoothNoise(tx, ty, 1.8, 977) - 0.5) * 1.1;
          const t = Math.min(1, Math.max(0, (near + wobble - 0.25) / RAMP));
          wild = t * t * (3 - 2 * t);
        }
        data[o + 1] = Math.round(wild * 255);
        if (!fade) data[o] = data[o + 1]!;
      }
    }
    this.texture.needsUpdate = true;
    this.liftStart = fade ? clock : -1;
    this.uniforms.uWildLift.value = fade ? 0 : 1;
    return true;
  }

  /** Draws how the ground around what is built is worn into the blue and alpha layers (see `wearInto` in ground.ts). */
  wear(state: Parameters<typeof wearInto>[0]): void {
    wearInto(state, this.data, TEX_W, TEX_H, RES);
    this.texture.needsUpdate = true;
  }

  /** Moves the fade on. Costs nothing once it has finished. */
  update(clock: number): void {
    if (this.liftStart < 0) return;
    const t = Math.min(1, (clock - this.liftStart) / LIFT_SECONDS);
    this.uniforms.uWildLift.value = t * t * (3 - 2 * t);
    if (t >= 1) this.liftStart = -1;
  }
}
