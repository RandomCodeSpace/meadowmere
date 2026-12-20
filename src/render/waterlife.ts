// Life on the water that the rules decide and the picture shows: fish shadows
// rising in the ponds and the river, rowing boats out from a boathouse on a
// fair day, villagers swimming off a jetty on a warm one, lanterns floating on
// a lantern night, and the lamps, windows and lanterns mirrored in the water
// after dark. Each is one instanced draw, hidden while there is none, and
// written straight into its buffers each frame without making anything.

import * as THREE from 'three';
import { BUILDINGS, FISH, MAP_W } from '../sim/defs';
import { centreOf, hash2, inBounds, tileIndex, type Building, type GameState } from '../sim/state';
import { activeFish, type Fish } from '../sim/water';
import { placeWalker, type Gait, type Yard } from './animals';
import type { ModelLibrary } from './models';
import { uploadFirst } from './upload';

/** Height of the water surface (see effects.ts). */
const WATER_Y = 0.012;

const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// ---- Where things float -------------------------------------------------------------

/** A patch of open water and who keeps to it. */
export interface Float {
  yard: Yard;
  id: number;
  i: number;
  n: number;
}

/**
 * Patches of open water near each of `from`, `size` tiles across at most,
 * each kept a little way from the shore, with `each` floating things sharing
 * it. `wet` is 1 on every tile of water. Worked out when the map changes.
 */
export function waterPatches(state: GameState, wet: Uint8Array, from: readonly Building[], size: number, each: number, reach = 7): Float[] {
  const isWet = (x: number, y: number): boolean => inBounds(x, y) && wet[tileIndex(x, y)] === 1;
  const open = (x: number, y: number): boolean => isWet(x, y) && state.grid[tileIndex(x, y)] === 0;
  /** Open water with water all round it, so nothing floats onto the bank. */
  const interior = (x: number, y: number): boolean => {
    if (!open(x, y)) return false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!isWet(x + dx, y + dy)) return false;
    return true;
  };
  const out: Float[] = [];
  for (const b of from) {
    const c = centreOf(b);
    let best = -1;
    let bestD = reach * reach;
    for (let y = Math.floor(c.y - reach); y <= c.y + reach; y++) {
      for (let x = Math.floor(c.x - reach); x <= c.x + reach; x++) {
        if (!interior(x, y)) continue;
        const d = (x + 0.5 - c.x) ** 2 + (y + 0.5 - c.y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = tileIndex(x, y);
        }
      }
    }
    if (best < 0) continue;
    let x0 = best % MAP_W;
    let x1 = x0;
    let y0 = (best - x0) / MAP_W;
    let y1 = y0;
    const column = (x: number): boolean => {
      for (let y = y0; y <= y1; y++) if (!interior(x, y)) return false;
      return true;
    };
    const row = (y: number): boolean => {
      for (let x = x0; x <= x1; x++) if (!interior(x, y)) return false;
      return true;
    };
    for (let grew = true; grew;) {
      grew = false;
      if (x1 - x0 + 1 < size && column(x1 + 1)) { x1++; grew = true; }
      if (x1 - x0 + 1 < size && column(x0 - 1)) { x0--; grew = true; }
      if (y1 - y0 + 1 < size && row(y1 + 1)) { y1++; grew = true; }
      if (y1 - y0 + 1 < size && row(y0 - 1)) { y0--; grew = true; }
    }
    const yard = { x0: x0 + 0.15, x1: x1 + 0.85, z0: y0 + 0.15, z1: y1 + 0.85 };
    for (let i = 0; i < each; i++) out.push({ yard, id: b.id * 8 + 3, i, n: each });
  }
  return out;
}

// ---- Fish shadows ------------------------------------------------------------------

function fishTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.filter = 'blur(3px)';
  ctx.fillStyle = '#ffffff';
  // A body pointing up the texture (+z on the water), and a forked tail.
  ctx.beginPath();
  ctx.ellipse(w / 2, h * 0.4, w * 0.2, h * 0.27, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(w / 2, h * 0.6);
  ctx.lineTo(w * 0.24, h * 0.9);
  ctx.lineTo(w / 2, h * 0.8);
  ctx.lineTo(w * 0.76, h * 0.9);
  ctx.closePath();
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const MAX_FISH = 64;
const SHADOW = new THREE.Color(0x163447);
const GOLD = new THREE.Color(0xffcf4a);

/** The dark shapes of fish just under the surface, circling where they rose. Rare ones glint gold. */
export class FishShadows {
  private mesh: THREE.InstancedMesh;
  private fish: Fish[] = [];
  private colors: Float32Array;
  visible = 0;

  constructor(scene: THREE.Scene) {
    const geometry = new THREE.PlaneGeometry(0.36, 0.7).rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({ map: fishTexture(), transparent: true, opacity: 0.62, depthWrite: false });
    this.mesh = new THREE.InstancedMesh(geometry, material, MAX_FISH);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, SHADOW);
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.colors = this.mesh.instanceColor!.array as Float32Array;
    scene.add(this.mesh);
  }

  /** Places every fish showing at game time `state.time`, swimming by the render clock `time`. */
  update(state: GameState, time: number, on: boolean): number {
    const n = on ? Math.min(MAX_FISH, activeFish(state, this.fish)) : 0;
    const out = this.mesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < n; i++) {
      const f = this.fish[i]!;
      const def = FISH[f.kind];
      // Circling slowly round the middle of its tile, rare fish faster.
      const turn = (def.rare ? 0.9 : 0.55) * (hash2(f.place, f.showing, 3) < 0.5 ? 1 : -1);
      const a = time * turn + f.place * 1.7;
      const r = 0.2;
      const x = f.x + 0.5 + Math.cos(a) * r;
      const z = f.y + 0.5 + Math.sin(a) * r;
      // Heading along the circle; the body points along +z of the model.
      const heading = Math.atan2(-Math.sin(a) * turn, Math.cos(a) * turn);
      // Rises and sinks away; a little wriggle as it swims.
      const fade = smooth(f.age / 1.6) * smooth(f.left / 1.6);
      const size = (def.rare ? 1.35 : def.goods > 1 ? 1.2 : f.kind === 'minnow' ? 0.65 : 1) * (0.25 + 0.75 * fade);
      const wiggle = Math.sin(time * 7 + f.place) * 0.12;
      const yaw = heading + wiggle;
      const cy = Math.cos(yaw) * size;
      const sy = Math.sin(yaw) * size;
      const o = i * 16;
      out[o] = cy; out[o + 1] = 0; out[o + 2] = -sy; out[o + 3] = 0;
      out[o + 4] = 0; out[o + 5] = 1; out[o + 6] = 0; out[o + 7] = 0;
      out[o + 8] = sy; out[o + 9] = 0; out[o + 10] = cy; out[o + 11] = 0;
      out[o + 12] = x; out[o + 13] = WATER_Y + 0.004; out[o + 14] = z; out[o + 15] = 1;
      const color = def.rare ? GOLD : SHADOW;
      // A rare fish flickers as it turns in the light.
      const glint = def.rare ? 0.75 + 0.25 * Math.sin(time * 5 + f.place) : 1;
      this.colors[i * 3] = color.r * glint;
      this.colors[i * 3 + 1] = color.g * glint;
      this.colors[i * 3 + 2] = color.b * glint;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      uploadFirst(this.mesh.instanceMatrix, n, 16);
      uploadFirst(this.mesh.instanceColor!, n, 3);
    }
    this.visible = n;
    return n;
  }
}

// ---- Boats and swimmers -------------------------------------------------------------

/** A box of flat colour, as triangles with normals and colours, moved to (x, y, z). */
function box(w: number, h: number, l: number, x: number, y: number, z: number, color: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, l).toNonIndexed();
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const count = g.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  return g;
}

/** One geometry from many: their positions, normals and colours one after another. */
function merge(pieces: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    let total = 0;
    for (const p of pieces) total += p.getAttribute(name)?.array.length ?? 0;
    const out = new Float32Array(total);
    let o = 0;
    for (const p of pieces) {
      const a = p.getAttribute(name)?.array as Float32Array | undefined;
      if (!a) continue;
      out.set(a, o);
      o += a.length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * A little rowing boat with a villager at the oars, made in code until the
 * artist's model lands (see the art list): a hull, its thwart, two oars, and
 * a villager's body and head from the pack. Its bow points along +z.
 */
export function boatGeometry(models: ModelLibrary): THREE.BufferGeometry {
  const pieces = [
    box(0.3, 0.07, 0.58, 0, 0.035, 0, 0x8a5a33),
    box(0.22, 0.09, 0.5, 0, 0.075, 0, 0x6e4526),
    box(0.34, 0.045, 0.2, 0, 0.1, -0.21, 0xa06a3c),
    box(0.34, 0.045, 0.2, 0, 0.1, 0.21, 0xa06a3c),
    box(0.24, 0.03, 0.06, 0, 0.12, 0.02, 0xc9935a),
    box(0.62, 0.018, 0.03, 0, 0.13, 0.06, 0xd9b27a),
    box(0.06, 0.01, 0.12, -0.31, 0.12, 0.06, 0xd9b27a),
    box(0.06, 0.01, 0.12, 0.31, 0.12, 0.06, 0xd9b27a),
  ];
  for (const key of ['citizen_body', 'citizen_head']) {
    if (!models.has(key)) continue;
    const g = models.get(key).clone();
    g.scale(0.62, 0.62, 0.62);
    // Facing the stern, as a rower sits.
    g.rotateY(Math.PI);
    g.translate(0, 0.07, 0.04);
    pieces.push(g);
  }
  return merge(pieces);
}

const BOAT_GAIT: Gait = { leg: 11, speed: 0.22, turn: 1.6, step: 0, cadence: 0, shadowW: 0, shadowL: 0, base: 0.0, float: 0.012 };
const MAX_BOATS = 24;
const MAX_SWIMMERS = 24;

/** Rowing boats out on a fair day and swimmers bobbing off the jetties on a warm one. Two draws, none while nobody is out. */
export class Boaters {
  private boats: THREE.InstancedMesh;
  private swimmers: THREE.InstancedMesh;
  private boatList: Float[] = [];
  private swimList: Float[] = [];
  private swimGait: Gait;
  /** How far out each is, from 0 (all in) to 1, easing as the weather turns. */
  private boatsOut = 0;
  private swimOut = 0;
  visible = 0;

  constructor(scene: THREE.Scene, models: ModelLibrary, material: THREE.Material) {
    this.boats = this.make(scene, boatGeometry(models), material, MAX_BOATS);
    // A swimmer is a head just above the water.
    const head = models.get('citizen_head');
    if (!head.boundingBox) head.computeBoundingBox();
    const bottom = head.boundingBox!.min.y;
    const top = head.boundingBox!.max.y;
    this.swimGait = { leg: 7, speed: 0.12, turn: 0.9, step: 0, cadence: 0, shadowW: 0, shadowL: 0, base: -bottom - (top - bottom) * 0.42, float: 0.018 };
    this.swimmers = this.make(scene, head, material, MAX_SWIMMERS);
  }

  private make(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    mesh.castShadow = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
    return mesh;
  }

  /** Where the boats and swimmers keep to. Called when the map changes. */
  set(boats: Float[], swimmers: Float[]): void {
    this.boatList = boats.slice(0, MAX_BOATS);
    this.swimList = swimmers.slice(0, MAX_SWIMMERS);
  }

  update(time: number, dt: number, boating: boolean, swimming: boolean): number {
    this.boatsOut = Math.max(0, Math.min(1, this.boatsOut + (boating ? dt : -dt) / 3));
    this.swimOut = Math.max(0, Math.min(1, this.swimOut + (swimming ? dt : -dt) / 3));
    const b = this.place(this.boats, this.boatList, BOAT_GAIT, this.boatsOut, time);
    const s = this.place(this.swimmers, this.swimList, this.swimGait, this.swimOut, time);
    this.visible = b + s;
    return this.visible;
  }

  private place(mesh: THREE.InstancedMesh, list: Float[], gait: Gait, out: number, time: number): number {
    const n = out > 0.001 ? list.length : 0;
    const m = mesh.instanceMatrix.array as Float32Array;
    const size = smooth(out);
    for (let i = 0; i < n; i++) {
      const f = list[i]!;
      const o = i * 16;
      placeWalker(m, o, null, 0, f.yard, gait, f.id, f.i, f.n, 0, 0, time);
      // Rowing out from (and back to) the shore: they grow from nothing as they come out.
      for (let k = 0; k < 11; k++) if (k !== 3 && k !== 7) m[o + k]! *= size;
      m[o + 13] = (m[o + 13]! - (1 - size) * 0.2);
    }
    mesh.count = n;
    mesh.visible = n > 0;
    if (n > 0) uploadFirst(mesh.instanceMatrix, n, 16);
    return n;
  }
}

// ---- Lights on the water --------------------------------------------------------------

function glowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.16, 'rgba(255,255,255,0.95)');
  gradient.addColorStop(0.3, 'rgba(255,255,255,0.4)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const LIGHT_VERTEX = /* glsl */ `
attribute vec4 spot;     // where (x, height, z), and size; a size below 0 is a reflection
uniform vec3 uRight;
uniform vec3 uUp;
uniform float uTime;
varying vec2 vUv;
varying float vBright;
varying float vMirror;
void main() {
  vUv = uv;
  float mirror = spot.w < 0.0 ? 1.0 : 0.0;
  float size = abs(spot.w);
  vMirror = mirror;
  vBright = 0.85 + 0.15 * sin(uTime * 6.0 + spot.x * 3.1 + spot.z * 1.7);
  // A reflection is drawn out down the screen and shivers with the ripples.
  float wide = mix(1.0, 0.55 + 0.12 * sin(uTime * 4.0 + spot.z * 5.0 + position.y * 6.0), mirror);
  float tall = mix(1.0, 2.1, mirror);
  vec3 p = spot.xyz + (uRight * position.x * wide + uUp * position.y * tall) * size;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const LIGHT_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColor;
uniform vec2 uStrength;  // lanterns and lamps, reflections
uniform float uTime;
varying vec2 vUv;
varying float vBright;
varying float vMirror;
void main() {
  float bands = mix(1.0, 0.55 + 0.45 * sin(vUv.y * 26.0 - uTime * 3.0), vMirror);
  float strength = mix(uStrength.x, uStrength.y, vMirror);
  float a = texture2D(uMap, vUv).a;
  // Warm all through, paler only at the heart of the flame.
  vec3 color = mix(uColor, vec3(1.0, 0.9, 0.62), a * a * a * (1.0 - vMirror * 0.6)) * vBright;
  gl_FragColor = vec4(color, clamp(a * strength * bands * 1.25, 0.0, 1.0));
}`;

const MAX_LIGHTS = 256;
/** Lanterns floating at once on each patch of water on a lantern night. */
const LANTERNS_PER_PATCH = 7;

/**
 * Floating lanterns on a lantern night, and the reflections of every lamp,
 * lit window and lantern in the water after dark: soft warm glows over the
 * picture, the reflections drawn out and shivering. One draw for all of them.
 */
export class WaterLights {
  private mesh: THREE.InstancedMesh;
  private spots: THREE.InstancedBufferAttribute;
  private data: Float32Array;
  /** Reflections of lights that stay put (lamps and windows by the water), four numbers each. */
  private still: number[] = [];
  private lanterns: Float[] = [];
  private uniforms = {
    uRight: { value: new THREE.Vector3() },
    uUp: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uMap: { value: glowTexture() },
    uColor: { value: new THREE.Color(1, 0.52, 0.16) },
    uStrength: { value: new THREE.Vector2() },
  };
  private lanternsOut = 0;
  visible = 0;

  constructor(scene: THREE.Scene, right: THREE.Vector3, up: THREE.Vector3) {
    this.uniforms.uRight.value.copy(right);
    this.uniforms.uUp.value.copy(up);
    const geometry = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(1, 1);
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setAttribute('uv', plane.getAttribute('uv'));
    geometry.setIndex(plane.getIndex());
    this.data = new Float32Array(MAX_LIGHTS * 4);
    this.spots = new THREE.InstancedBufferAttribute(this.data, 4);
    this.spots.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('spot', this.spots);
    const material = new THREE.ShaderMaterial({
      vertexShader: LIGHT_VERTEX, fragmentShader: LIGHT_FRAGMENT, uniforms: this.uniforms,
      transparent: true, depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, MAX_LIGHTS);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 16;
    this.mesh.count = 0;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /**
   * Lays out what is mirrored: `lamps` are the glows of lamps and lanterns
   * (x, height, z, size, four numbers each), `windows` the lit buildings near
   * the water, `wet` 1 on every tile of water, `lanterns` the patches of water
   * lanterns float on. Called when the map changes.
   */
  set(lamps: readonly number[], windows: readonly Building[], wet: Uint8Array, lanterns: Float[]): void {
    const still: number[] = [];
    // In the fixed camera a light at height h shows in the water at (x + h, z + h).
    const mirror = (x: number, h: number, z: number, size: number): void => {
      const gx = x + h;
      const gz = z + h;
      const tx = Math.floor(gx);
      const tz = Math.floor(gz);
      if (!inBounds(tx, tz) || !wet[tileIndex(tx, tz)]) return;
      still.push(gx, WATER_Y + 0.02, gz, -size);
    };
    for (let i = 0; i + 3 < lamps.length; i += 4) mirror(lamps[i]!, lamps[i + 1]!, lamps[i + 2]!, lamps[i + 3]! * 0.9);
    for (const b of windows) {
      const def = BUILDINGS[b.kind];
      const c = centreOf(b);
      mirror(c.x, 0.65 * Math.min(def.w, def.h), c.y, 0.55);
    }
    this.still = still.slice(0, (MAX_LIGHTS - LANTERNS_PER_PATCH * 16) * 4);
    this.lanterns = lanterns.slice(0, 16);
  }

  /** `lights`: how lit the lamps and windows are (0 to 1); `lanternNight`: whether lanterns are out on the water. */
  update(time: number, dt: number, lights: number, lanternNight: boolean): number {
    this.lanternsOut = Math.max(0, Math.min(1, this.lanternsOut + (lanternNight ? dt : -dt) / 4));
    const lanterns = this.lanternsOut > 0.001 ? this.lanterns.length * LANTERNS_PER_PATCH : 0;
    const reflections = lights > 0.02 ? this.still.length / 4 : 0;
    const n = Math.min(MAX_LIGHTS, reflections + lanterns * 2);
    if (n === 0) {
      this.mesh.count = 0;
      this.mesh.visible = false;
      this.visible = 0;
      return 0;
    }
    const d = this.data;
    let k = 0;
    if (reflections > 0) {
      for (let i = 0; i < this.still.length; i++) d[i] = this.still[i]!;
      k = reflections;
    }
    const size = smooth(this.lanternsOut);
    for (let p = 0; p < this.lanterns.length && lanterns > 0; p++) {
      const f = this.lanterns[p]!;
      const y = f.yard;
      for (let j = 0; j < LANTERNS_PER_PATCH && k + 1 < MAX_LIGHTS; j++) {
        // Each drifts slowly about its patch on its own lazy loop.
        const a = hash2(f.id, j, 11) * 6.283;
        const sx = 0.05 + hash2(f.id, j, 13) * 0.06;
        const sz = 0.04 + hash2(f.id, j, 17) * 0.06;
        const u = 0.5 + 0.5 * Math.sin(time * sx + a);
        const v = 0.5 + 0.5 * Math.sin(time * sz + a * 1.7);
        const x = y.x0 + (y.x1 - y.x0) * u;
        const z = y.z0 + (y.z1 - y.z0) * v;
        const h = 0.07 + Math.sin(time * 1.3 + a) * 0.015;
        const o = k * 4;
        d[o] = x; d[o + 1] = h + 0.05; d[o + 2] = z; d[o + 3] = 0.6 * size;
        d[o + 4] = x + h; d[o + 5] = WATER_Y + 0.02; d[o + 6] = z + h; d[o + 7] = -0.5 * size;
        k += 2;
      }
    }
    this.spots.clearUpdateRanges();
    this.spots.addUpdateRange(0, k * 4);
    this.spots.needsUpdate = true;
    this.uniforms.uTime.value = time % 1000;
    this.uniforms.uStrength.value.set(Math.max(size, lights) * 0.85, Math.max(lights * 0.7, size * 0.65));
    this.mesh.count = k;
    this.mesh.visible = true;
    this.visible = k;
    return k;
  }
}

/** Buildings whose windows light up near the water, for their reflections. */
export function windowsByWater(state: GameState, wet: Uint8Array): Building[] {
  const out: Building[] = [];
  for (const b of state.buildings) {
    const def = BUILDINGS[b.kind];
    if (!def.housing && !def.jobs) continue;
    if (def.category === null && !def.housing && b.kind !== 'townhall') continue;
    let near = false;
    for (let y = b.y - 1; y <= b.y + def.h + 1 && !near; y++) {
      for (let x = b.x - 1; x <= b.x + def.w + 1; x++) {
        if (inBounds(x, y) && wet[tileIndex(x, y)]) {
          near = true;
          break;
        }
      }
    }
    if (near) out.push(b);
  }
  return out;
}
