// Life on the water that the rules decide and the picture shows: fish shadows
// rising in the ponds and the river, rowing boats out from a boathouse on a
// fair day, villagers swimming off a jetty on a warm one, lanterns floating on
// a lantern night, and the lamps, windows and lanterns mirrored in the water
// after dark. Each is one instanced draw, hidden while there is none, and
// written straight into its buffers each frame without making anything.

import * as THREE from 'three';
import { BUILDINGS, FISH, FISH_STAY, MAP_W, isKind, type FishKind } from '../sim/defs';
import { centreOf, hash2, inBounds, tileIndex, type Building, type GameState } from '../sim/state';
import { activeFish, type Fish } from '../sim/water';
import { placeWalker, type Gait, type Yard } from './animals';
import type { ModelLibrary } from './models';
import { drawnCover, fieldUv } from './effects';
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

// ---- Fish --------------------------------------------------------------------------

const MAX_FISH = 64;
/** How much of a fish's own colour the night takes. */
const DUSKY = 0.68;
/** The shortest time (real seconds) a fish must show for to be drawn at all. */
const SHORTEST_STAY = 2;

// Head taper and tail spread shape the silhouette. Bands range from dark (-1) to white (+1).
const FISH_LOOK: Record<FishKind, { color: THREE.Color; width: number; length: number; tail: number; head: number; bands: number }> = {
  minnow:      { color: new THREE.Color(0x62dfff), width: 0.71, length: 0.82, tail: 1.1, head: 1, bands: 0 },
  perch:       { color: new THREE.Color(0xafdb48), width: 1.12, length: 0.98, tail: 0.94, head: 1, bands: -0.82 },
  carp:        { color: new THREE.Color(0xdb8641), width: 1.29, length: 1.09, tail: 0.87, head: 1.13, bands: 0 },
  trout:       { color: new THREE.Color(0xf47797), width: 0.94, length: 1.14, tail: 1.22, head: 0.94, bands: -0.24 },
  pike:        { color: new THREE.Color(0x37b981), width: 0.78, length: 1.36, tail: 1.32, head: 0.86, bands: 0 },
  catfish:     { color: new THREE.Color(0x717ad5), width: 1.31, length: 1.19, tail: 0.64, head: 1.36, bands: 0 },
  eel:         { color: new THREE.Color(0xdce6f8), width: 0.53, length: 1.47, tail: 0.46, head: 1.04, bands: 0 },
  sunscale:    { color: new THREE.Color(0xffc11c), width: 1.38, length: 1.31, tail: 1.26, head: 1.12, bands: 0.89 },
  moonfin:     { color: new THREE.Color(0xd293ff), width: 1.22, length: 1.08, tail: 1.6, head: 0.91, bands: 0 },
  stormrunner: { color: new THREE.Color(0x4382ff), width: 0.99, length: 1.42, tail: 1.53, head: 0.85, bands: 0.5 },
  mackerel:    { color: new THREE.Color(0x3fb8c9), width: 0.8, length: 1.16, tail: 1.34, head: 0.9, bands: -0.6 },
  cod:         { color: new THREE.Color(0xb9a067), width: 1.1, length: 1.24, tail: 0.96, head: 1.18, bands: 0 },
  flounder:    { color: new THREE.Color(0xc79a6d), width: 1.55, length: 0.96, tail: 0.7, head: 0.9, bands: -0.2 },
  lanternjaw:  { color: new THREE.Color(0x7fffd0), width: 1.3, length: 1.2, tail: 1.1, head: 1.4, bands: 0.7 },
};

/** Fish circling where they rose. Rare ones glint as they turn. */
export class FishShadows {
  private mesh: THREE.InstancedMesh;
  private fish: Fish[] = [];
  private fins = new THREE.InstancedBufferAttribute(new Float32Array(MAX_FISH * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private cachedState: GameState | null = null;
  private cachedTime = -1;
  private cachedWaterRev = -1;
  private cachedCaught = -1;
  private cachedTaken = -1;
  private cachedCount = 0;
  visible = 0;

  constructor(scene: THREE.Scene, geometry: THREE.BufferGeometry) {
    geometry.setAttribute('fins', this.fins);
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    material.onBeforeCompile = shader => {
      // The model has blue scales, deeper blue bands and orange fins. Leave the eyes and belly alone.
      shader.vertexShader = 'attribute vec4 fins;\n' + shader.vertexShader.replace('#include <color_vertex>', `
        #include <color_vertex>
        vColor.rgb = color.rgb;
        if (color.b > color.r && color.g > 0.05) {
          vColor.rgb = mix(instanceColor * (0.45 + color.g), vec3(1.0), max(0.0, color.g - 0.5));
          if (color.b > color.g * 1.4) {
            vColor.rgb = mix(vColor.rgb, vec3(step(0.0, fins.w)), abs(fins.w));
          }
        } else if (color.r > color.b * 3.0 && color.g < 0.6) {
          vColor.rgb = mix(color.rgb, instanceColor * (0.55 + color.g), smoothstep(0.12, 0.7, instanceColor.b));
        }
      `).replace('#include <begin_vertex>', `
        #include <begin_vertex>
        float tail = max(0.0, -position.z);
        float angle = fins.x * tail * 1.6;
        transformed.x *= mix(1.0, fins.z, smoothstep(0.05, 0.24, position.z));
        transformed.x *= mix(1.0, fins.y, smoothstep(0.18, 0.32, tail));
        transformed.x += tail * sin(angle);
        transformed.z += tail * (1.0 - cos(angle));
      `);
    };
    this.mesh = new THREE.InstancedMesh(geometry, material, MAX_FISH);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, FISH_LOOK.minnow.color);
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);
  }

  /** Places every fish showing at game time `state.time`, swimming by the render clock `time`. `night`, 0 to 1, takes their colour down. */
  update(state: GameState, time: number, on: boolean, shows?: (x: number, z: number, room: number) => boolean, night = 0): number {
    // With the village's clock running fast fish come and go many times a second: then they rise and sink in real time
    // still, and beyond that stay down.
    const speed = Math.max(1, state.speed);
    let total = 0;
    if (on && FISH_STAY / speed > SHORTEST_STAY) {
      const taken = state.waterside.taken.size;
      if (
        state !== this.cachedState
        || state.time !== this.cachedTime
        || state.waterRev !== this.cachedWaterRev
        || state.waterside.caught !== this.cachedCaught
        || taken !== this.cachedTaken
      ) {
        this.cachedState = state;
        this.cachedTime = state.time;
        this.cachedWaterRev = state.waterRev;
        this.cachedCaught = state.waterside.caught;
        this.cachedTaken = taken;
        this.cachedCount = Math.min(MAX_FISH, activeFish(state, this.fish));
      }
      total = this.cachedCount;
    }
    const out = this.mesh.instanceMatrix.array as Float32Array;
    let n = 0;
    for (let i = 0; i < total; i++) {
      const f = this.fish[i]!;
      if (shows && !shows(f.x + 0.5, f.y + 0.5, 1)) continue;
      const def = FISH[f.kind];
      // Circling slowly round the middle of its tile, rare fish faster.
      const turn = (def.rare ? 0.9 : 0.55) * (hash2(f.place, f.showing, 3) < 0.5 ? 1 : -1);
      const a = time * turn + f.place * 1.7;
      const look = FISH_LOOK[f.kind];
      const r = 0.2 / look.length;
      const x = f.x + 0.5 + Math.cos(a) * r;
      const z = f.y + 0.5 + Math.sin(a) * r;
      // Heading along the circle; the body points along +z of the model.
      const heading = Math.atan2(-Math.sin(a) * turn, Math.cos(a) * turn);
      // Rises and sinks away; a little wriggle as it swims.
      const fade = smooth(f.age / (1.6 * speed)) * smooth(f.left / (1.6 * speed));
      const size = (0.25 + 0.75 * fade) * smooth(Math.min(f.age, f.left) / (0.3 * speed));
      const beat = Math.sin(time * 7 + f.place);
      this.fins.setXYZW(n, beat, look.tail, look.head, look.bands);
      const yaw = heading + beat * 0.12;
      const cy = Math.cos(yaw) * size;
      const sy = Math.sin(yaw) * size;
      const o = n * 16;
      out[o] = cy * look.width; out[o + 1] = 0; out[o + 2] = -sy * look.width; out[o + 3] = 0;
      out[o + 4] = 0; out[o + 5] = size * 0.64; out[o + 6] = 0; out[o + 7] = 0;
      out[o + 8] = sy * look.length; out[o + 9] = 0; out[o + 10] = cy * look.length; out[o + 11] = 0;
      out[o + 12] = x; out[o + 13] = WATER_Y + 0.004; out[o + 14] = z; out[o + 15] = 1;
      const color = look.color;
      // A rare fish flickers as it turns in the light.
      const glint = def.rare ? 1.15 + 0.35 * Math.sin(time * 5 + f.place) : 1;
      // By night a bright scale in the blue light would be the one violet thing in the picture: most of the colour goes, a hint stays.
      const dark = night * DUSKY;
      const grey = (color.r * 0.3 + color.g * 0.59 + color.b * 0.11) * dark;
      const own = glint * (1 - dark);
      this.mesh.instanceColor!.setXYZ(n, color.r * own + grey * 0.8, color.g * own + grey * 0.86, color.b * own + grey * 0.62);
      n++;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      uploadFirst(this.mesh.instanceMatrix, n, 16);
      uploadFirst(this.mesh.instanceColor!, n, 3);
      uploadFirst(this.fins, n, 4);
    }
    this.visible = n;
    return n;
  }
}

// ---- Boats and swimmers -------------------------------------------------------------

function floatingMesh(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  mesh.castShadow = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(mesh);
  return mesh;
}

const BOAT_GAIT: Gait = { leg: 11, speed: 0.22, turn: 1.6, step: 0, cadence: 0, shadowW: 0, shadowL: 0, base: 0.0, float: 0.012 };
const SWIM_GAIT: Gait = { leg: 7, speed: 0.12, turn: 0.9, step: 0, cadence: 0, shadowW: 0, shadowL: 0, base: 0, float: 0.012 };
const MAX_BOATS = 24;
const MAX_SWIMMERS = 24;

/** Rowing boats out on a fair day and swimmers bobbing off the jetties on a warm one. Two draws, none while nobody is out. */
export class Boaters {
  private boats: THREE.InstancedMesh;
  private swimmers: THREE.InstancedMesh;
  private boatList: Float[] = [];
  private swimList: Float[] = [];
  /** How far out each is, from 0 (all in) to 1, easing as the weather turns. */
  private boatsOut = 0;
  private swimOut = 0;
  private first = true;
  visible = 0;

  constructor(scene: THREE.Scene, models: ModelLibrary, material: THREE.Material) {
    this.boats = floatingMesh(scene, models.get('rowing_boat'), material, MAX_BOATS);
    this.swimmers = floatingMesh(scene, models.get('swimmer'), material, MAX_SWIMMERS);
  }

  /** The rowing boats drawn now, for a finger to find (see `GameRenderer.boatUnder`). */
  get drawn(): THREE.InstancedMesh {
    return this.boats;
  }

  /** Snaps boats and swimmers to the current weather on the next update without easing. */
  reset(): void {
    this.first = true;
  }

  /** Where the boats and swimmers keep to. Called when the map changes. */
  set(boats: Float[], swimmers: Float[]): void {
    this.boatList = boats.slice(0, MAX_BOATS);
    this.swimList = swimmers.slice(0, MAX_SWIMMERS);
  }

  update(time: number, dt: number, boating: boolean, swimming: boolean): number {
    if (this.first) {
      this.boatsOut = boating ? 1 : 0;
      this.swimOut = swimming ? 1 : 0;
      this.first = false;
    } else {
      this.boatsOut = Math.max(0, Math.min(1, this.boatsOut + (boating ? dt : -dt) / 3));
      this.swimOut = Math.max(0, Math.min(1, this.swimOut + (swimming ? dt : -dt) / 3));
    }
    const b = this.place(this.boats, this.boatList, BOAT_GAIT, this.boatsOut, time);
    const s = this.place(this.swimmers, this.swimList, SWIM_GAIT, this.swimOut, time);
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
uniform float uFar;      // how far out the view is, 0 to 1
varying vec2 vUv;
varying float vBright;
varying float vMirror;
varying vec2 vTile;
void main() {
  vUv = uv;
  float mirror = spot.w < 0.0 ? 1.0 : 0.0;
  float size = abs(spot.w);
  vMirror = mirror;
  vBright = 0.85 + 0.15 * sin(uTime * 6.0 + spot.x * 3.1 + spot.z * 1.7);
  // A reflection lies flat on the water, drawn out towards the viewer, and shivers with the ripples.
  vec3 p = spot.xyz + (uRight * position.x + uUp * position.y) * size;
  if (mirror > 0.5) {
    float wide = 0.62 + 0.12 * sin(uTime * 4.0 + spot.z * 5.0 + position.y * 6.0);
    p = spot.xyz + (uRight * position.x * wide - vec3(0.7071, 0.0, 0.7071) * (position.y - 0.28) * 3.4) * size * (1.0 + 0.9 * uFar);
  }
  vTile = p.xz;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const LIGHT_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColor;
uniform vec2 uStrength;  // lanterns and lamps, reflections
uniform float uTime;
uniform sampler2D uField;
uniform sampler2D uNoise;
varying vec2 vUv;
varying float vBright;
varying float vMirror;
varying vec2 vTile;
void main() {
  float bands = mix(1.0, 0.8 + 0.2 * sin(vUv.y * 26.0 - uTime * 3.0), vMirror);
  float strength = mix(uStrength.x, uStrength.y, vMirror);
  float a = texture2D(uMap, vUv).a;
  if (vMirror > 0.5) {
    // Water mirrors, sand does not: the streak ends where the drawn shore does.
    float share = texture2D(uField, ${fieldUv('vTile')}).r;
    a *= smoothstep(0.48, 0.62, ${drawnCover('share', 'vTile')});
  }
  // Warm all through, paler only at the heart of the flame.
  vec3 color = mix(uColor, vec3(1.0, 0.9, 0.62), a * a * a * (1.0 - vMirror * 0.6)) * vBright;
  gl_FragColor = vec4(color, clamp(a * strength * bands * 1.25, 0.0, 1.0));
}`;

const MAX_LIGHTS = 256;
/** Lanterns floating at once on each patch of water on a lantern night. */
const LANTERNS_PER_PATCH = 7;
const MAX_PATCHES = 16;

/**
 * Floating lanterns on a lantern night, and the reflections of every lamp,
 * lit window and lantern in the water after dark: soft warm glows over the
 * picture, the reflections drawn out and shivering. One draw for the light, one for the paper lanterns.
 */
export class WaterLights {
  private mesh: THREE.InstancedMesh;
  private spots: THREE.InstancedBufferAttribute;
  private data: Float32Array;
  /** Reflections of lights that stay put (lamps and windows by the water), four numbers each. */
  private still: number[] = [];
  private rafts: THREE.InstancedMesh;
  private lanterns: Float[] = [];
  private uniforms = {
    uRight: { value: new THREE.Vector3() },
    uUp: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uFar: { value: 0 },
    uMap: { value: glowTexture() },
    uColor: { value: new THREE.Color(1, 0.52, 0.16) },
    uStrength: { value: new THREE.Vector2() },
  };
  private lanternsOut = 0;
  private first = true;
  private stillUploaded = false;
  visible = 0;

  constructor(scene: THREE.Scene, right: THREE.Vector3, up: THREE.Vector3, models: ModelLibrary, surface: THREE.Material, shore: Record<'uField' | 'uNoise', THREE.IUniform>) {
    this.rafts = floatingMesh(scene, models.get('floating_lantern'), surface, MAX_PATCHES * LANTERNS_PER_PATCH);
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
      vertexShader: LIGHT_VERTEX, fragmentShader: LIGHT_FRAGMENT, uniforms: { ...this.uniforms, ...shore },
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
   * the water, `ships` the ships at anchor, `wet` 1 on every tile of water, `lanterns` the patches of water
   * lanterns float on. Called when the map changes.
   */
  set(lamps: readonly number[], windows: readonly Building[], ships: readonly { x: number; z: number }[], wet: Uint8Array, lanterns: Float[]): void {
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
      // Its rows of windows, one light for each that finds water below it.
      for (const h of [0.55, 1.15, 1.8]) mirror(c.x + 0.3 * def.w, h, c.y + 0.3 * def.h, 0.8);
    }
    for (const s of ships) for (const along of [-1, -0.5, 0, 0.5, 1]) mirror(s.x + along * 0.8 + 0.3, 0.4, s.z - along * 0.5 + 0.3, 0.62);
    this.still = still.slice(0, (MAX_LIGHTS - LANTERNS_PER_PATCH * MAX_PATCHES) * 4);
    this.lanterns = lanterns.slice(0, MAX_PATCHES);
    this.stillUploaded = false;
  }

  /** Snaps floating lanterns to the current weather on the next update without easing. */
  reset(): void {
    this.first = true;
  }

  /** `lights`: how lit the lamps and windows are (0 to 1); `lanternNight`: whether lanterns are out on the water; `far`: how far out the view is (0 to 1). */
  update(time: number, dt: number, lights: number, lanternNight: boolean, far: number): number {
    this.uniforms.uFar.value = far;
    if (this.first) {
      this.lanternsOut = lanternNight ? 1 : 0;
      this.first = false;
    } else {
      this.lanternsOut = Math.max(0, Math.min(1, this.lanternsOut + (lanternNight ? dt : -dt) / 4));
    }
    const lanterns = this.lanternsOut > 0.001 ? this.lanterns.length * LANTERNS_PER_PATCH : 0;
    const reflections = lights > 0.02 ? this.still.length / 4 : 0;
    this.rafts.count = 0;
    this.rafts.visible = lanterns > 0;
    const n = Math.min(MAX_LIGHTS, reflections + lanterns * 2);
    if (n === 0) {
      this.mesh.count = 0;
      this.mesh.visible = false;
      this.visible = 0;
      return 0;
    }
    const d = this.data;
    let k = 0;
    const size = smooth(this.lanternsOut);
    if (lanterns === 0) {
      k = reflections;
      if (!this.stillUploaded) {
        for (let i = 0; i < this.still.length; i++) d[i] = this.still[i]!;
        this.spots.clearUpdateRanges();
        this.spots.addUpdateRange(0, k * 4);
        this.spots.needsUpdate = true;
        this.stillUploaded = true;
      }
    } else {
      this.stillUploaded = false;
      if (reflections > 0) {
        for (let i = 0; i < this.still.length; i++) d[i] = this.still[i]!;
        k = reflections;
      }
      for (let p = 0; p < this.lanterns.length; p++) {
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
          const m = this.rafts.instanceMatrix.array;
          const i = this.rafts.count++ * 16;
          m[i] = m[i + 5] = m[i + 10] = size;
          m[i + 12] = x; m[i + 13] = WATER_Y; m[i + 14] = z;
          const o = k * 4;
          d[o] = x; d[o + 1] = h + 0.05; d[o + 2] = z; d[o + 3] = 0.6 * size;
          d[o + 4] = x + h; d[o + 5] = WATER_Y + 0.02; d[o + 6] = z + h; d[o + 7] = -0.5 * size;
          k += 2;
        }
      }
      if (this.rafts.count) uploadFirst(this.rafts.instanceMatrix, this.rafts.count, 16);
      this.spots.clearUpdateRanges();
      this.spots.addUpdateRange(0, k * 4);
      this.spots.needsUpdate = true;
    }
    this.uniforms.uTime.value = time % 1000;
    this.uniforms.uStrength.value.set(Math.max(size, lights) * 0.85, Math.max(lights * (0.7 + 0.3 * far), size * 0.65));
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
    if (def.category === null && !def.housing && !isKind(b.kind, 'townhall')) continue;
    let near = false;
    for (let y = b.y; y <= b.y + def.h + 2 && !near; y++) {
      for (let x = b.x; x <= b.x + def.w + 2; x++) {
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
