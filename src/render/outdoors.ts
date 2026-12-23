// Life in the air over the valley, drawn on top of the village: rain and snow, the glow
// of lamps and lanterns after dark, fireflies, and flocks of birds passing
// over. Each is one draw (none while it is not there), worked out from a few
// numbers each frame with nothing made or thrown away per frame.

import * as THREE from 'three';
import { FOG_GLSL, type Atmosphere } from './sky';
import { uploadFirst } from './upload';

// ---- Rain ------------------------------------------------------------------------

/** Most raindrops in the air at once, in the heaviest rain. */
export const MAX_DROPS = 1500;

const RAIN_VERTEX = /* glsl */ `
attribute vec4 drop;
uniform vec3 uCentre;
uniform vec4 uFall;      // wind along x, z (tiles per second), fall speed, height of the rain
uniform vec2 uTime;      // seconds (wrapped), scale of the rain to the zoom
uniform vec3 uRight;
uniform float uSnow;     // 1 for snow: slow flakes that wander as they fall, not streaks
varying float vFade;
varying vec2 vShape;
void main() {
  float scale = uTime.y;
  vShape = vec2(position.x, position.y * 2.0 - 1.0);
  float size = 34.0 * scale;
  float height = uFall.w * scale;
  float fall = uFall.z * scale;
  float cycle = height / fall;
  float t = fract(uTime.x / cycle + drop.z);
  // Each drop belongs to a spot on the ground that stays put as the view moves,
  // wrapping round within a square that follows the view.
  vec2 spot = uCentre.xz + (fract(drop.xy - uCentre.xz / size) - 0.5) * size;
  vec2 drift = uFall.xy * cycle;
  vec3 at = vec3(spot.x - drift.x * (0.5 - t), height * (1.0 - t), spot.y - drift.y * (0.5 - t));
  vec3 along = normalize(vec3(uFall.x, -uFall.z, uFall.y));
  float streak = mix(0.45 + drop.w * 0.3, 0.07 + drop.w * 0.05, uSnow) * scale;
  float width = mix(0.034, 0.07 + drop.w * 0.05, uSnow) * scale;
  at += uRight * sin(t * 12.0 + drop.x * 40.0) * 0.35 * scale * uSnow;
  vec3 p = at - along * streak * position.y + uRight * position.x * width;
  vFade = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.92, 1.0, t)) * (0.55 + 0.45 * drop.w);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const RAIN_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform float uSnow;
varying float vFade;
varying vec2 vShape;
void main() {
  // A flake is round and soft; a drop a streak.
  float round = mix(1.0, 1.0 - smoothstep(0.55, 1.0, length(vShape)), uSnow);
  gl_FragColor = vec4(uColor, uAlpha * vFade * round);
}`;

/**
 * Rain as thin streaks in a box of air that follows the view. Every drop's
 * fall is worked out on the graphics card from its own random numbers and the
 * clock, so nothing is updated per drop; how many show is how hard it rains.
 */
export class Rain {
  private mesh: THREE.InstancedMesh;
  private uniforms = {
    uCentre: { value: new THREE.Vector3() },
    uFall: { value: new THREE.Vector4(0, 0, 14, 9) },
    uTime: { value: new THREE.Vector2() },
    uRight: { value: new THREE.Vector3() },
    uColor: { value: new THREE.Color(0xd6e4f2) },
    uAlpha: { value: 0.42 },
    uSnow: { value: 0 },
  };

  constructor(scene: THREE.Scene, right: THREE.Vector3) {
    const geometry = new THREE.InstancedBufferGeometry();
    // A thin quad: across (x) from -1 to 1, along the fall (y) from 0 to 1.
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const drops = new Float32Array(MAX_DROPS * 4);
    for (let i = 0; i < drops.length; i++) drops[i] = Math.random();
    geometry.setAttribute('drop', new THREE.InstancedBufferAttribute(drops, 4));
    geometry.instanceCount = MAX_DROPS;
    this.uniforms.uRight.value.copy(right);
    const material = new THREE.ShaderMaterial({
      vertexShader: RAIN_VERTEX, fragmentShader: RAIN_FRAGMENT, uniforms: this.uniforms,
      transparent: true, depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, MAX_DROPS);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 16;
    this.mesh.count = 0;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /**
   * How hard it rains and snows, 0 to 1, the wind along the map (tiles per
   * second), the point on the ground at the middle of the view and the zoom
   * (tiles across), and the light. Snow is the same drops, falling slowly as
   * flakes; whichever is heavier shows.
   */
  update(
    amount: number, snow: number, windX: number, windZ: number, x: number, z: number, span: number, time: number, light: THREE.Color,
  ): void {
    const snowing = snow > amount;
    const count = Math.round(MAX_DROPS * Math.min(1, snowing ? snow * 0.8 : amount));
    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (count === 0) return;
    const scale = span / 16;
    const u = this.uniforms;
    // The view looks at the ground point; drops high up show over ground further back.
    u.uCentre.value.set(x - 2.5 * scale, 0, z - 2.5 * scale);
    u.uSnow.value = snowing ? 1 : 0;
    // Flakes drift down slowly and go with the wind more than rain does.
    if (snowing) u.uFall.value.set(windX * 0.9, windZ * 0.9, 1.6, 9);
    else u.uFall.value.set(windX * 1.6, windZ * 1.6, 14, 9);
    u.uTime.value.set(time % 600, scale);
    u.uColor.value.setRGB(snowing ? 1 : 0.9, snowing ? 1 : 0.94, 1).multiply(light);
    u.uAlpha.value = snowing ? 0.85 : 0.42 + 0.25 * amount;
  }
}

// ---- Curls of wind ----------------------------------------------------------------

const CURLS = 5;
const CURL_STEPS = 44;

const CURL_VERTEX = /* glsl */ `
attribute vec2 along;    // how far along the curl (0 to 1), and which side of it
attribute vec4 curl;     // where it starts (x, height, z), and its age (0 to 1; below 0: none)
attribute vec2 shape;    // its size, and a number of its own
uniform vec3 uAlong;     // the way the wind blows across the screen, and the way the curl turns up from it
uniform vec3 uTurn;
varying float vFade;
// A long easy wave that ends in one turn of a curl, drawn flat on the picture so it reads whichever way the wind blows.
vec3 path(float t) {
  float run = min(t, 0.72) / 0.72;
  float turn = max(t - 0.72, 0.0) / 0.28;
  vec2 p = vec2(run * 5.0, sin(run * 6.0 + shape.y * 6.28) * 0.22 * run);
  float a = turn * 4.6;
  float r = 0.62 * (1.0 - 0.55 * turn);
  if (turn > 0.0) p += vec2(sin(a) * r, 0.62 - cos(a) * r);
  return curl.xyz + shape.x * (uAlong * p.x + uTurn * p.y);
}
void main() {
  if (curl.w < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 p = path(along.x);
  vec3 ahead = path(along.x + 0.01) - p;
  vec3 across = normalize(cross(ahead, cross(uAlong, uTurn)));
  // It is drawn from its tail to its head, then goes the same way.
  float head = curl.w * 1.7;
  float show = smoothstep(head, head - 0.18, along.x) * smoothstep(head - 0.95, head - 0.55, along.x);
  vFade = show * smoothstep(0.0, 0.1, along.x);
  p += across * along.y * 0.05 * shape.x * (0.35 + 0.65 * sin(min(1.0, along.x * 1.15) * 3.1416));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const CURL_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uStrength;
varying float vFade;
void main() {
  gl_FragColor = vec4(uColor, vFade * uStrength);
  #include <colorspace_fragment>
}`;

/** A few soft curls drawn on the air in a strong wind. One draw, none otherwise. */
export class WindCurls {
  private mesh: THREE.InstancedMesh;
  private at = new THREE.InstancedBufferAttribute(new Float32Array(CURLS * 4).fill(-1), 4).setUsage(THREE.DynamicDrawUsage);
  private shape = new THREE.InstancedBufferAttribute(new Float32Array(CURLS * 2), 2).setUsage(THREE.DynamicDrawUsage);
  private wait = new Float32Array(CURLS);
  private uniforms = { uAlong: { value: new THREE.Vector3(1, 0, 0) }, uTurn: { value: new THREE.Vector3(0, 1, 0) }, uColor: { value: new THREE.Color(1, 1, 1) }, uStrength: { value: 0 } };

  constructor(scene: THREE.Scene, private right: THREE.Vector3, private up: THREE.Vector3) {
    const along: number[] = [];
    const index: number[] = [];
    for (let k = 0; k <= CURL_STEPS; k++) {
      along.push(k / CURL_STEPS, -1, k / CURL_STEPS, 1);
      if (k < CURL_STEPS) index.push(k * 2, k * 2 + 1, k * 2 + 3, k * 2, k * 2 + 3, k * 2 + 2);
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((CURL_STEPS + 1) * 6), 3));
    geometry.setAttribute('along', new THREE.Float32BufferAttribute(along, 2));
    geometry.setAttribute('curl', this.at);
    geometry.setAttribute('shape', this.shape);
    geometry.setIndex(index);
    this.mesh = new THREE.InstancedMesh(geometry, new THREE.ShaderMaterial({
      vertexShader: CURL_VERTEX, fragmentShader: CURL_FRAGMENT, uniforms: this.uniforms, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    }), CURLS);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 16;
    this.mesh.visible = false;
    for (let i = 0; i < CURLS; i++) this.wait[i] = i * 0.55;
    scene.add(this.mesh);
  }

  /** `strength` 0 (none) to 1, the way the wind blows (radians), the view's middle and zoom, and the light. */
  update(strength: number, dt: number, angle: number, x: number, z: number, span: number, light: THREE.Color): void {
    const on = strength > 0.05;
    this.mesh.visible = on;
    if (!on) return;
    const at = this.at.array as Float32Array;
    const shape = this.shape.array as Float32Array;
    const size = Math.max(0.8, span / 17);
    for (let i = 0; i < CURLS; i++) {
      const o = i * 4;
      if (at[o + 3]! >= 0) {
        at[o + 3]! += dt / 2.6;
        if (at[o + 3]! < 1) continue;
        at[o + 3] = -1;
        this.wait[i] = 0.4 + Math.random() * 2.2;
      }
      this.wait[i]! -= dt * strength;
      if (this.wait[i]! > 0) continue;
      // Somewhere in view, a little upwind, above the roofs.
      const reach = span * 0.85;
      at[o] = x + (Math.random() - 0.5) * 2 * reach - Math.cos(angle) * size * 3;
      at[o + 1] = 2 + Math.random() * 1.5;
      at[o + 2] = z + (Math.random() - 0.5) * 2 * reach - Math.sin(angle) * size * 3;
      at[o + 3] = 0;
      shape[i * 2] = size * (0.8 + Math.random() * 0.5);
      shape[i * 2 + 1] = Math.random();
    }
    this.at.needsUpdate = true;
    this.shape.needsUpdate = true;
    // The wind as the screen shows it, never quite straight up or down, where a curl would look like a scratch.
    const wx = Math.cos(angle);
    const wz = Math.sin(angle);
    let a = wx * this.right.x + wz * this.right.z;
    const b = (wx * this.up.x + wz * this.up.z) * 0.6;
    a = (a < 0 ? -1 : 1) * Math.max(0.35, Math.abs(a));
    const n = Math.hypot(a, b);
    const side = a < 0 ? -1 : 1;
    this.uniforms.uAlong.value.copy(this.right).multiplyScalar(a / n).addScaledVector(this.up, b / n);
    this.uniforms.uTurn.value.copy(this.right).multiplyScalar((-b / n) * side).addScaledVector(this.up, (a / n) * side);
    this.uniforms.uColor.value.copy(light);
    this.uniforms.uStrength.value = strength * 0.7;
  }
}

// ---- Fog banks -------------------------------------------------------------------

const MAX_BANKS = 20;

const BANK_VERTEX = /* glsl */ `
attribute vec4 bank;     // its spot (0 to 1 twice), its size, its height
uniform vec3 uCentre;    // the ground at the middle of the view (x, z), and how far the banks spread about it
uniform vec4 uFog;       // thickness, how far west it has come (x), drift (see sky.ts)
uniform vec3 uRight;
uniform vec3 uUp;
varying vec2 vUv;
varying float vThick;
void main() {
  vUv = position.xy;
  float spread = uCentre.z;
  // Each bank belongs to a spot on the map that drifts west; it wraps round, unseen, at the ends of a square that follows the view.
  vec2 at = fract(bank.xy - uFog.zw * vec2(9.0, -4.0) - uCentre.xy / spread) - 0.5;
  vec2 spot = uCentre.xy + at * spread;
  float edge = max(abs(at.x), abs(at.y));
  float ashore = smoothstep(uFog.y + 4.0, uFog.y + 40.0, spot.x);
  vThick = uFog.x * ashore * smoothstep(0.5, 0.4, edge);
  float size = 7.0 + bank.z * 8.0;
  vec3 p = vec3(spot.x, 1.0 + bank.w * 2.0, spot.y) + uRight * position.x * size + uUp * position.y * size * 0.42;
  gl_Position = vThick > 0.002 ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const BANK_FRAGMENT = /* glsl */ `
uniform sampler2D uNoise;
uniform vec4 uFog;
uniform vec3 uMistColor;
uniform vec2 uSkyScreen;
uniform float uClear;
varying vec2 vUv;
varying float vThick;
${FOG_GLSL}
void main() {
  float d = length(vUv);
  if (d > 1.0) discard;
  float wisp = texture2D(uNoise, vUv * vec2(0.23, 0.1) + uFog.zw * 3.0 + vThick).r;
  float soft = (1.0 - d * d) * (1.0 - d * d);
  // Clear in the middle of the screen, where the player looks and taps.
  float middle = smoothstep(0.2, 0.9, length((gl_FragCoord.xy / uSkyScreen - 0.5) * vec2(1.6, 2.0)));
  gl_FragColor = vec4(uMistColor * 1.04, vThick * soft * smoothstep(0.2, 0.75, wisp) * middle * fogCorner() * 0.75);
  #include <colorspace_fragment>
}`;

/**
 * Banks of the sea's fog rolling in over the shore, above the low mist that
 * lies on the ground and the water (see sky.ts). One draw, none in clear air;
 * the banks move in the shader, so nothing is updated per bank.
 */
export class FogBanks {
  private mesh: THREE.InstancedMesh;
  private centre = new THREE.Vector3();

  constructor(scene: THREE.Scene, right: THREE.Vector3, up: THREE.Vector3, private air: Atmosphere['uniforms']) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const banks = new Float32Array(MAX_BANKS * 4);
    // Spread evenly, not at random, so they never all gather in one place.
    for (let i = 0; i < MAX_BANKS; i++) banks.set([(i * 0.618) % 1, (i * 0.7549) % 1, (i * 0.382) % 1, (i * 0.271) % 1], i * 4);
    geometry.setAttribute('bank', new THREE.InstancedBufferAttribute(banks, 4));
    this.mesh = new THREE.InstancedMesh(geometry, new THREE.ShaderMaterial({
      vertexShader: BANK_VERTEX, fragmentShader: BANK_FRAGMENT,
      uniforms: {
        uCentre: { value: this.centre }, uRight: { value: right }, uUp: { value: up }, uNoise: air.uAtmoNoise,
        uFog: air.uFog, uClear: air.uClear, uMistColor: air.uMistColor, uSkyScreen: air.uSkyScreen,
      },
      // Over the picture, not in it: a bank would cut a hard line where it meets a roof.
      transparent: true, depthWrite: false, depthTest: false,
    }), MAX_BANKS);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 16;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** The middle of the view on the ground, and how far the screen reaches from it (tiles). */
  update(x: number, z: number, reach: number): void {
    this.mesh.visible = this.air.uFog.value.x > 0.01 && x + reach > this.air.uFog.value.y;
    this.centre.set(x, z, Math.max(48, reach * 2.2));
  }
}

// ---- Glows -----------------------------------------------------------------------

let sharedGlowTexture: THREE.CanvasTexture | null = null;

function glowTexture(): THREE.CanvasTexture {
  if (sharedGlowTexture) return sharedGlowTexture;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  gradient.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  sharedGlowTexture = texture;
  return texture;
}

const GLOW_VERTEX = /* glsl */ `
attribute vec4 glow;    // where (x, height, z) and how big; below 0 it is the faint light round a house, not a lamp
attribute float street; // 1 for a lamp of the streets, which has the light of its age
uniform vec3 uColor;
uniform vec3 uStreet;
uniform vec3 uRight;
uniform vec3 uUp;
uniform float uTime;
uniform float uFar;     // how far out the view is, 0 to 1
varying vec2 vUv;
varying vec3 vGlow;
void main() {
  vUv = uv;
  // A candle-like flicker, each lamp on its own.
  float bright = 0.88 + 0.12 * sin(uTime * 7.0 + glow.x * 3.1 + glow.z * 1.7) * sin(uTime * 3.3 + glow.z);
  // From far out each lamp is a point of light along its street, and the houses keep a breath of theirs: never one haze over the town.
  bright *= glow.w < 0.0 ? 0.2 - 0.03 * uFar : 1.0 + 0.5 * uFar;
  vGlow = mix(uColor, uStreet, street) * bright;
  vec3 p = glow.xyz + (uRight * position.x + uUp * position.y) * abs(glow.w) * (1.0 - (glow.w < 0.0 ? 0.15 : 0.1) * uFar);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const GLOW_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
varying vec3 vGlow;
void main() {
  gl_FragColor = vec4(vGlow, 1.0) * texture2D(uMap, vUv);
}`;

/**
 * Soft light around every lamp and lantern after dark: a camera-facing glow,
 * added over the picture. Not real lights: one draw for all of them, laid out
 * only when the lamps change.
 */
export class LampGlows {
  private mesh: THREE.InstancedMesh;
  private geometry: THREE.InstancedBufferGeometry;
  private spots: THREE.InstancedBufferAttribute;
  private capacity = 64;
  private street = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity), 1);
  private uniforms = {
    uRight: { value: new THREE.Vector3() },
    uUp: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uFar: { value: 0 },
    uMap: { value: glowTexture() },
    uColor: { value: new THREE.Color() },
    uStreet: { value: new THREE.Color() },
  };
  private count = 0;

  constructor(scene: THREE.Scene, right: THREE.Vector3, up: THREE.Vector3) {
    this.uniforms.uRight.value.copy(right);
    this.uniforms.uUp.value.copy(up);
    this.geometry = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(1, 1);
    this.geometry.setAttribute('position', plane.getAttribute('position'));
    this.geometry.setAttribute('uv', plane.getAttribute('uv'));
    this.geometry.setIndex(plane.getIndex());
    this.spots = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);
    this.geometry.setAttribute('glow', this.spots);
    this.geometry.setAttribute('street', this.street);
    const material = new THREE.ShaderMaterial({
      vertexShader: GLOW_VERTEX, fragmentShader: GLOW_FRAGMENT, uniforms: this.uniforms,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.InstancedMesh(this.geometry, material, this.capacity);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 17;
    this.mesh.count = 0;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** Lays the glows out again: x, height, z and size of each, four numbers apiece; the first `lamps` of them stand in the streets. */
  set(spots: readonly number[], lamps: number): void {
    const count = spots.length / 4;
    if (count > this.capacity) {
      while (this.capacity < count) this.capacity *= 2;
      this.spots = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);
      this.street = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity), 1);
      this.geometry.setAttribute('glow', this.spots);
      this.geometry.setAttribute('street', this.street);
    }
    (this.spots.array as Float32Array).set(spots);
    this.spots.needsUpdate = true;
    (this.street.array as Float32Array).fill(1, 0, lamps).fill(0, lamps);
    this.street.needsUpdate = true;
    this.count = count;
  }

  /** `strength` 0 (off) to 1 (full night); `far` 0 (close) to 1 (from high up); `street` the light of the lamps of this age. */
  update(strength: number, time: number, far: number, street: THREE.Color): void {
    const on = strength > 0.01 && this.count > 0;
    this.mesh.visible = on;
    this.mesh.count = on ? this.count : 0;
    if (!on) return;
    this.uniforms.uTime.value = time % 1000;
    this.uniforms.uFar.value = far;
    this.uniforms.uColor.value.setRGB(1, 0.66, 0.3).multiplyScalar(strength);
    this.uniforms.uStreet.value.copy(street).multiplyScalar(strength);
  }
}

// ---- Fireflies --------------------------------------------------------------------

export const MAX_FIREFLIES = 48;

/**
 * Fireflies over the grass and the ponds on a dry night: small glows that
 * wander about a spot and blink. The renderer gives each its spot.
 */
export class Fireflies {
  private mesh: THREE.InstancedMesh;
  private spots: THREE.InstancedBufferAttribute;
  private home = new Float32Array(MAX_FIREFLIES * 3);
  private uniforms = {
    uRight: { value: new THREE.Vector3() },
    uUp: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uFar: { value: 0 },
    uMap: { value: glowTexture() },
    uColor: { value: new THREE.Color(0.75, 1, 0.45) },
  };
  /** How many are out. */
  count = 0;

  constructor(scene: THREE.Scene, right: THREE.Vector3, up: THREE.Vector3) {
    this.uniforms.uRight.value.copy(right);
    this.uniforms.uUp.value.copy(up);
    const geometry = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(1, 1);
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setAttribute('uv', plane.getAttribute('uv'));
    geometry.setIndex(plane.getIndex());
    this.spots = new THREE.InstancedBufferAttribute(new Float32Array(MAX_FIREFLIES * 4), 4);
    this.spots.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('glow', this.spots);
    const material = new THREE.ShaderMaterial({
      vertexShader: GLOW_VERTEX, fragmentShader: GLOW_FRAGMENT, uniforms: this.uniforms,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, MAX_FIREFLIES);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 18;
    this.mesh.count = 0;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** The spot firefly `i` wanders about. */
  place(i: number, x: number, y: number, z: number): void {
    this.home[i * 3] = x;
    this.home[i * 3 + 1] = y;
    this.home[i * 3 + 2] = z;
  }

  /** Where firefly `i` wanders about, along the map (x then z). */
  homeX(i: number): number {
    return this.home[i * 3]!;
  }

  homeZ(i: number): number {
    return this.home[i * 3 + 2]!;
  }

  update(count: number, time: number, scale: number): void {
    this.count = count;
    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (count === 0) return;
    const spots = this.spots.array as Float32Array;
    const h = this.home;
    for (let i = 0; i < count; i++) {
      const k = i * 1.618;
      const blink = Math.max(0, Math.sin(time * 1.7 + k * 5.3));
      const o = i * 4;
      spots[o] = h[i * 3]! + Math.sin(time * 0.53 + k) * 0.7 + Math.sin(time * 1.31 + k * 2.1) * 0.18;
      spots[o + 1] = h[i * 3 + 1]! + Math.sin(time * 0.9 + k * 3.7) * 0.22;
      spots[o + 2] = h[i * 3 + 2]! + Math.cos(time * 0.47 + k * 1.3) * 0.7 + Math.cos(time * 1.13 + k) * 0.18;
      spots[o + 3] = (0.1 + 0.32 * blink * blink) * scale;
    }
    uploadFirst(this.spots, count, 4);
    this.uniforms.uTime.value = time % 1000;
  }
}

// ---- Birds -----------------------------------------------------------------------

const FLOCK = 9;

/**
 * A flock of birds crossing the sky in a loose V on a fair day: dark little
 * wings, beating and gliding by turns. One draw while a flock is in view.
 */
export class Birds {
  readonly mesh: THREE.InstancedMesh;
  private matrix = new THREE.Matrix4();
  private position = new THREE.Vector3();
  private scale = new THREE.Vector3();
  private turn = new THREE.Quaternion();
  private flock = { active: false, x: 0, z: 0, dx: 0, dz: 0, age: 0, size: 0, wait: 6 };
  private flap = new THREE.InstancedBufferAttribute(new Float32Array(FLOCK), 1).setUsage(THREE.DynamicDrawUsage);

  constructor(scene: THREE.Scene, geometry: THREE.BufferGeometry) {
    geometry.setAttribute('flap', this.flap);
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    material.onBeforeCompile = shader => {
      // Hinge the wings just beyond the breast. The split tail stays level.
      shader.vertexShader = 'attribute float flap;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        float reach = abs(position.x) - 0.09;
        if (reach > 0.0 && position.z > -0.13) {
          float angle = flap * (0.75 + reach * 0.7);
          transformed.x = sign(position.x) * (0.09 + reach * cos(angle));
          transformed.y += reach * sin(angle);
        }
      `);
    };
    this.mesh = new THREE.InstancedMesh(geometry, material, FLOCK);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);
  }

  /**
   * `fair` 0 to 1 (birds only fly over on a fair day), the view's middle and
   * zoom, and the wind they fly with.
   */
  update(fair: boolean, dt: number, time: number, x: number, z: number, span: number, windX: number, windZ: number): void {
    const f = this.flock;
    if (!f.active) {
      this.mesh.visible = false;
      this.mesh.count = 0;
      if (!fair) return;
      f.wait -= dt;
      if (f.wait > 0) return;
      // Start off one side of the view and cross it, roughly with the wind.
      const angle = Math.atan2(windZ, windX) + (Math.random() - 0.5) * 1.2;
      f.dx = Math.cos(angle);
      f.dz = Math.sin(angle);
      const reach = span * 1.3 + 8;
      f.x = x - f.dx * reach + (Math.random() - 0.5) * span * 0.6;
      f.z = z - f.dz * reach + (Math.random() - 0.5) * span * 0.6;
      f.age = 0;
      f.size = 5 + Math.floor(Math.random() * (FLOCK - 4));
      f.active = true;
    }
    const speed = 3.2 + Math.hypot(windX, windZ) * 0.5;
    f.x += f.dx * speed * dt;
    f.z += f.dz * speed * dt;
    f.age += dt;
    if (f.age * speed > span * 2.6 + 16) {
      f.active = false;
      f.wait = 25 + Math.random() * 40;
      return;
    }
    this.turn.setFromAxisAngle(Y, Math.atan2(f.dx, f.dz));
    const bird = Math.max(0.9, span / 14);
    this.scale.setScalar(bird * 0.55);
    for (let i = 0; i < f.size; i++) {
      // A V: the leader in front, the others behind to either side.
      const rank = Math.ceil(i / 2);
      const side = i % 2 === 0 ? 1 : -1;
      const back = rank * bird;
      const across = rank * 0.9 * side * bird;
      const wobble = Math.sin(time * 1.3 + i * 2.1) * 0.12;
      this.position.set(
        f.x - f.dx * back + f.dz * across + wobble, 7.5 + Math.sin(time * 0.8 + i) * 0.25, f.z - f.dz * back - f.dx * across,
      );
      // Beat the wings a few times, then glide.
      const beat = Math.sin(time * 11 + i * 0.7);
      const gliding = Math.sin(time * 0.9 + i * 0.4) > 0.3;
      this.flap.setX(i, gliding ? 0.08 : beat * 0.82);
      this.matrix.compose(this.position, this.turn, this.scale);
      this.mesh.setMatrixAt(i, this.matrix);
    }
    this.mesh.count = f.size;
    this.mesh.visible = true;
    uploadFirst(this.mesh.instanceMatrix, f.size, 16);
    uploadFirst(this.flap, f.size, 1);
  }

  /** Something has startled them: a flock flies up over a point, whatever the weather, and away to the upper right of the screen. */
  start(x: number, z: number): void {
    Object.assign(this.flock, { active: true, x: x - 4, z: z + 1, dx: 0.8, dz: -0.6, age: 0, size: FLOCK });
  }

  /** Sends the flock away at once (weather effects were turned off). */
  clear(): void {
    this.flock.active = false;
    this.mesh.visible = false;
    this.mesh.count = 0;
  }
}

const Y = new THREE.Vector3(0, 1, 0);
