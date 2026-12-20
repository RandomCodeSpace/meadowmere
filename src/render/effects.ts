// Small visual effects drawn over the village: the animated pond surface and
// short-lived particles (harvest bursts, dust when something is built).
// Nothing here reads or changes the rules; the renderer feeds it positions.

import * as THREE from 'three';
import { MAP_H, MAP_W } from '../sim/defs';
import { tileIndex } from '../sim/state';
import { uploadFirst } from './upload';
import { WildLand } from './wild';

const TAU = Math.PI * 2;

// ---- Water -------------------------------------------------------------------

const FIELD_W = MAP_W + 1;
const FIELD_H = MAP_H + 1;
/** Height of the water surface above the ground mesh, in tiles. */
const WATER_Y = 0.012;

const WATER_VERTEX = /* glsl */ `
varying vec2 vTile;
void main() {
  vTile = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// The pond's outline comes from a tiny texture holding, for every tile corner,
// how much of its surroundings is water. Sampling it smoothly rounds off the
// square tiles; the same value gives the shore foam and the darker middle.
const WATER_FRAGMENT = /* glsl */ `
${WildLand.glsl}
uniform sampler2D uField;
uniform vec4 uPhase;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uFoam;
uniform vec3 uSand;
uniform vec3 uLight;
uniform vec2 uRain;
varying vec2 vTile;

// Rain on the pond: rings spreading from where drops land, one possible drop per
// cell of a small grid, each cell on its own beat. More cells land as it rains harder.
float rainRings(vec2 p, float time, float salt) {
  vec2 cell = floor(p);
  float h = fract(sin(dot(cell + salt, vec2(127.1, 311.7))) * 43758.5453);
  if (h > uRain.x) return 0.0;
  vec2 at = vec2(fract(h * 17.31), fract(h * 41.07)) * 0.6 + 0.2;
  float t = fract(time * 0.85 + h * 7.0);
  float d = length(fract(p) - at);
  return (1.0 - t) * smoothstep(0.05, 0.0, abs(d - t * 0.42));
}

void main() {
  vec4 field = texture2D(uField, (vTile + 0.5) / vec2(${FIELD_W}.0, ${FIELD_H}.0));
  float cover = field.r;
  // A soft-edged beach reaches a little way past the waterline.
  float beach = smoothstep(0.13, 0.27, cover);
  if (beach < 0.004) discard;
  float inside = smoothstep(0.455, 0.515, cover);
  float depth = smoothstep(0.35, 0.9, field.g);
  vec3 color = mix(uShallow, uDeep, depth);

  // Slow swell: two crossing waves that brighten and darken broad patches.
  vec2 p = vTile;
  float swell = sin(p.x * 0.9 + p.y * 0.5 + uPhase.x) * sin(p.y * 1.1 - p.x * 0.4 + uPhase.y);
  color *= 1.0 + swell * 0.05;

  // Glints: thin wavy bright lines, broken into short drifting dashes.
  float lineA = sin(p.y * 4.6 + sin(p.x * 1.7 + uPhase.z) * 1.1 + uPhase.x * 2.0);
  float dashA = sin(p.x * 1.3 + p.y * 0.7 - uPhase.y * 2.0);
  float lineB = sin(p.x * 3.8 - p.y * 2.2 + sin(p.y * 1.9 - uPhase.z) * 0.9 - uPhase.y);
  float dashB = sin(p.y * 1.6 - p.x * 0.5 + uPhase.x * 3.0);
  float glint = smoothstep(0.955, 0.995, lineA) * smoothstep(0.1, 0.7, dashA)
    + smoothstep(0.965, 0.998, lineB) * smoothstep(0.2, 0.8, dashB) * 0.7;
  color = mix(color, uFoam, glint * (0.35 + 0.4 * depth));

  // Foam: a bright rim on the shore, and a band that laps in and out.
  float shore = 1.0 - smoothstep(0.5, 0.74, cover);
  float lap = 0.5 + 0.5 * sin(uPhase.w + p.x * 0.8 + p.y * 0.6);
  float band = smoothstep(0.30, 0.42, shore) * (1.0 - smoothstep(0.50 + lap * 0.22, 0.60 + lap * 0.22, shore));
  float rim = smoothstep(0.80, 0.93, shore);
  color = mix(color, uFoam, clamp(band * 0.55 + rim * 0.85, 0.0, 1.0));
  if (uRain.x > 0.0) {
    float rings = rainRings(p * 1.7, uRain.y, 0.0) + rainRings(p * 1.7 + 0.5, uRain.y + 0.37, 9.0);
    color = mix(color, uFoam, clamp(rings, 0.0, 1.0) * 0.55);
  }

  // Wet sand darkens just before the water starts.
  vec3 sand = uSand * (1.0 - 0.16 * smoothstep(0.36, 0.46, cover));
  float waterAlpha = inside * mix(0.80, 0.93, depth);
  gl_FragColor = vec4(mix(sand, color, inside) * uLight, max(waterAlpha, beach * 0.88 * (1.0 - inside)));
  // On wild land the pond and its beach are muted like the ground around them.
  gl_FragColor.rgb = wildShade(gl_FragColor.rgb, vTile);
  #include <colorspace_fragment>
}`;

/** The pond surface: one small mesh over the water tiles, one draw call. */
export class Water {
  private mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;
  private fieldData = new Uint8Array(FIELD_W * FIELD_H * 4);
  private field: THREE.DataTexture;
  private phase = new THREE.Vector4();
  /** How hard it is raining on the ponds (0 to 1), and the rings' own clock. */
  private rain = new THREE.Vector2();

  constructor(scene: THREE.Scene, wild: WildLand, light: THREE.Color) {
    this.field = new THREE.DataTexture(this.fieldData, FIELD_W, FIELD_H, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.field.magFilter = this.field.minFilter = THREE.LinearFilter;
    this.field.wrapS = this.field.wrapT = THREE.ClampToEdgeWrapping;
    this.material = new THREE.ShaderMaterial({
      vertexShader: WATER_VERTEX,
      fragmentShader: WATER_FRAGMENT,
      uniforms: {
        uField: { value: this.field },
        uPhase: { value: this.phase },
        uShallow: { value: new THREE.Color(0x6cc3e8) },
        uDeep: { value: new THREE.Color(0x3b93cf) },
        uFoam: { value: new THREE.Color(0xf4fbff) },
        uSand: { value: new THREE.Color(0xe6d6a0) },
        // The pond is not lit like the rest; it takes the light of the hour from this.
        uLight: { value: light },
        uRain: { value: this.rain },
        ...wild.uniforms,
      },
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** Rebuilds the surface for a map. Call when a village is loaded, not every frame. */
  rebuild(water: Uint8Array): void {
    // Past the map's edge the water carries on as it was at the edge, so the
    // river flows off the map instead of ending in a beach along the border.
    const wet = (x: number, y: number): number =>
      water[tileIndex(Math.min(MAP_W - 1, Math.max(0, x)), Math.min(MAP_H - 1, Math.max(0, y)))]!;

    // Per corner: share of the four touching tiles that are water (the outline),
    // and share of the wider 6x6 block (how far from the shore it is).
    const data = this.fieldData;
    for (let j = 0; j < FIELD_H; j++) {
      for (let i = 0; i < FIELD_W; i++) {
        const near = wet(i - 1, j - 1) + wet(i, j - 1) + wet(i - 1, j) + wet(i, j);
        let wide = 0;
        for (let dy = -3; dy < 3; dy++) {
          for (let dx = -3; dx < 3; dx++) wide += wet(i + dx, j + dy);
        }
        const o = (j * FIELD_W + i) * 4;
        data[o] = Math.round((near / 4) * 255);
        data[o + 1] = Math.round((wide / 36) * 255);
        data[o + 2] = 0;
        data[o + 3] = 255;
      }
    }
    this.field.needsUpdate = true;

    // A quad for every tile that is water or touches water, corners included.
    const positions: number[] = [];
    const indices: number[] = [];
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        let touches = false;
        for (let dy = -1; dy <= 1 && !touches; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (wet(x + dx, y + dy)) {
              touches = true;
              break;
            }
          }
        }
        if (!touches) continue;
        const v = positions.length / 3;
        positions.push(x, WATER_Y, y, x + 1, WATER_Y, y, x + 1, WATER_Y, y + 1, x, WATER_Y, y + 1);
        indices.push(v, v + 2, v + 1, v, v + 3, v + 2);
      }
    }
    this.mesh.geometry.dispose();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    this.mesh.geometry = geometry;
    this.mesh.visible = indices.length > 0;
  }

  /** Moves the waves on. The phases wrap, so they stay exact however long the game runs. `rain` from 0 to 1. */
  update(time: number, rain: number): void {
    this.phase.set((time * 0.55) % TAU, (time * 0.4) % TAU, (time * 0.27) % TAU, (time * 1.1) % TAU);
    this.rain.set(rain * 0.9, time % 1000);
  }
}

// ---- Particles ---------------------------------------------------------------

export const MAX_PARTICLES = 512;
const GRAVITY = 7.5;

function dotTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.72, 'rgba(255,255,255,1)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Round camera-facing specks with simple physics. All of them are one draw
 * call, and nothing is drawn or computed while none are alive.
 */
export class Particles {
  private mesh: THREE.InstancedMesh;
  private alive = 0;
  private colorDirty = false;
  private x = new Float32Array(MAX_PARTICLES);
  private y = new Float32Array(MAX_PARTICLES);
  private z = new Float32Array(MAX_PARTICLES);
  private vx = new Float32Array(MAX_PARTICLES);
  private vy = new Float32Array(MAX_PARTICLES);
  private vz = new Float32Array(MAX_PARTICLES);
  private age = new Float32Array(MAX_PARTICLES);
  private life = new Float32Array(MAX_PARTICLES);
  private size = new Float32Array(MAX_PARTICLES);
  /** How strongly gravity pulls: 1 for solid bits, 0 for dust, below 0 for smoke that rises. */
  private weight = new Float32Array(MAX_PARTICLES);
  /** How quickly the air slows a speck down (per second): 0 for solid bits, a few for dust. */
  private drag = new Float32Array(MAX_PARTICLES);
  /** How much the wind carries it, from 0 (not at all) to 1 (a leaf). */
  private carry = new Float32Array(MAX_PARTICLES);
  /** How fast it tumbles over (turns per second, a leaf or a petal), or 0 for a round speck. */
  private tumble = new Float32Array(MAX_PARTICLES);
  /** The wind, along the map (tiles per second). */
  private windX = 0;
  private windZ = 0;
  readonly material: THREE.MeshBasicMaterial;
  /** Camera rotation as a 3x3 matrix, so each speck can be written without any maths objects. */
  private facing = new Float32Array(9);

  constructor(scene: THREE.Scene, cameraQuaternion: THREE.Quaternion) {
    const material = new THREE.MeshBasicMaterial({ map: dotTexture(), transparent: true, depthWrite: false });
    this.material = material;
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, MAX_PARTICLES);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 15;
    // Left visible with a count of zero: nothing is drawn, but the shader is
    // built on the first frame instead of stalling the first harvest.
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);

    const e = new THREE.Matrix4().makeRotationFromQuaternion(cameraQuaternion).elements;
    this.facing.set([e[0]!, e[1]!, e[2]!, e[4]!, e[5]!, e[6]!, e[8]!, e[9]!, e[10]!]);
  }

  get count(): number {
    return this.alive;
  }

  /** The wind that carries leaves and smoke, along the map in tiles per second. */
  setWind(x: number, z: number): void {
    this.windX = x;
    this.windZ = z;
  }

  /**
   * `carry`: how much the wind takes it along (0 to 1). `tumble`: turns per
   * second for a flat thing (a leaf) that flips over as it falls, else 0.
   */
  spawn(
    x: number, y: number, z: number, vx: number, vy: number, vz: number,
    life: number, size: number, weight: number, drag: number, color: THREE.Color, carry = 0, tumble = 0,
  ): void {
    if (this.alive >= MAX_PARTICLES) return;
    const i = this.alive++;
    this.x[i] = x; this.y[i] = y; this.z[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0; this.life[i] = life; this.size[i] = size; this.weight[i] = weight; this.drag[i] = drag;
    this.carry[i] = carry; this.tumble[i] = tumble;
    const colors = this.mesh.instanceColor!.array as Float32Array;
    colors[i * 3] = color.r; colors[i * 3 + 1] = color.g; colors[i * 3 + 2] = color.b;
    this.colorDirty = true;
  }

  update(dt: number): void {
    if (this.alive === 0) {
      this.mesh.count = 0;
      this.colorDirty = false;
      return;
    }
    const matrices = this.mesh.instanceMatrix.array as Float32Array;
    const colors = this.mesh.instanceColor!.array as Float32Array;
    const f = this.facing;
    let i = 0;
    while (i < this.alive) {
      this.age[i]! += dt;
      if (this.age[i]! >= this.life[i]!) {
        // Fill the gap with the last live speck.
        const last = --this.alive;
        if (i !== last) {
          this.x[i] = this.x[last]!; this.y[i] = this.y[last]!; this.z[i] = this.z[last]!;
          this.vx[i] = this.vx[last]!; this.vy[i] = this.vy[last]!; this.vz[i] = this.vz[last]!;
          this.age[i] = this.age[last]!; this.life[i] = this.life[last]!;
          this.size[i] = this.size[last]!; this.weight[i] = this.weight[last]!; this.drag[i] = this.drag[last]!;
          this.carry[i] = this.carry[last]!; this.tumble[i] = this.tumble[last]!;
          colors[i * 3] = colors[last * 3]!; colors[i * 3 + 1] = colors[last * 3 + 1]!; colors[i * 3 + 2] = colors[last * 3 + 2]!;
          this.colorDirty = true;
        }
        continue;
      }
      this.vy[i]! -= GRAVITY * this.weight[i]! * dt;
      // Light specks slow down in the air; heavy ones keep flying. What the
      // wind carries slows to the wind's speed instead, until it lands.
      const slow = Math.exp(-this.drag[i]! * dt);
      const carry = this.y[i]! > 0.031 ? this.carry[i]! : 0;
      const wx = this.windX * carry;
      const wz = this.windZ * carry;
      this.vx[i] = wx + (this.vx[i]! - wx) * slow;
      this.vz[i] = wz + (this.vz[i]! - wz) * slow;
      this.vy[i]! *= slow;
      this.x[i]! += this.vx[i]! * dt;
      this.y[i]! += this.vy[i]! * dt;
      this.z[i]! += this.vz[i]! * dt;
      if (this.y[i]! < 0.03) {
        this.y[i] = 0.03;
        this.vy[i] = -this.vy[i]! * 0.3;
        this.vx[i]! *= 0.6; this.vz[i]! *= 0.6;
      }
      // Grow in quickly, then shrink away over the second half of the life.
      const t = this.age[i]! / this.life[i]!;
      const s = this.size[i]! * Math.min(1, t * 8) * (t < 0.5 ? 1 : 1 - (t - 0.5) * 2);
      // A tumbling leaf shows its face, then its edge, as it turns over.
      const spin = this.tumble[i]!;
      const across = spin > 0 && this.y[i]! > 0.031 ? s * (0.25 + 0.75 * Math.abs(Math.sin(this.age[i]! * spin * Math.PI + i))) : s;
      const o = i * 16;
      matrices[o] = f[0]! * across; matrices[o + 1] = f[1]! * across; matrices[o + 2] = f[2]! * across; matrices[o + 3] = 0;
      matrices[o + 4] = f[3]! * s; matrices[o + 5] = f[4]! * s; matrices[o + 6] = f[5]! * s; matrices[o + 7] = 0;
      matrices[o + 8] = f[6]! * s; matrices[o + 9] = f[7]! * s; matrices[o + 10] = f[8]! * s; matrices[o + 11] = 0;
      matrices[o + 12] = this.x[i]!; matrices[o + 13] = this.y[i]!; matrices[o + 14] = this.z[i]!; matrices[o + 15] = 1;
      i++;
    }
    this.mesh.count = this.alive;
    if (this.alive === 0) {
      this.colorDirty = false;
      return;
    }
    // Send only the live specks to the graphics card, not the whole buffer.
    uploadFirst(this.mesh.instanceMatrix, this.alive, 16);
    if (this.colorDirty) {
      uploadFirst(this.mesh.instanceColor!, this.alive, 3);
      this.colorDirty = false;
    }
  }
}

// ---- Hearts ------------------------------------------------------------------

const MAX_HEARTS = 24;

function heartTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(size / 2, size / 2 + 4);
  ctx.beginPath();
  ctx.moveTo(0, 18);
  ctx.bezierCurveTo(-24, 2, -28, -20, -12, -22);
  ctx.bezierCurveTo(-4, -23, 0, -16, 0, -12);
  ctx.bezierCurveTo(0, -16, 4, -23, 12, -22);
  ctx.bezierCurveTo(28, -20, 24, 2, 0, 18);
  ctx.closePath();
  ctx.fillStyle = '#ff6b81';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Floating camera-facing hearts for patted animals, pets and friendly villagers. One draw call when active. */
export class Hearts {
  private mesh: THREE.InstancedMesh;
  private alive = 0;
  private x = new Float32Array(MAX_HEARTS);
  private y = new Float32Array(MAX_HEARTS);
  private z = new Float32Array(MAX_HEARTS);
  private vx = new Float32Array(MAX_HEARTS);
  private vy = new Float32Array(MAX_HEARTS);
  private vz = new Float32Array(MAX_HEARTS);
  private age = new Float32Array(MAX_HEARTS);
  private life = new Float32Array(MAX_HEARTS);
  private size = new Float32Array(MAX_HEARTS);
  private facing = new Float32Array(9);

  constructor(scene: THREE.Scene, cameraQuaternion: THREE.Quaternion) {
    const material = new THREE.MeshBasicMaterial({
      map: heartTexture(), transparent: true, depthTest: false, depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, MAX_HEARTS);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 22;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);
    const e = new THREE.Matrix4().makeRotationFromQuaternion(cameraQuaternion).elements;
    this.facing.set([e[0]!, e[1]!, e[2]!, e[4]!, e[5]!, e[6]!, e[8]!, e[9]!, e[10]!]);
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number): void {
    if (this.alive >= MAX_HEARTS) return;
    const i = this.alive++;
    this.x[i] = x; this.y[i] = y; this.z[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0; this.life[i] = life; this.size[i] = size;
  }

  update(dt: number): void {
    if (this.alive === 0) {
      this.mesh.count = 0;
      this.mesh.visible = false;
      return;
    }
    const matrices = this.mesh.instanceMatrix.array as Float32Array;
    const f = this.facing;
    let i = 0;
    while (i < this.alive) {
      this.age[i]! += dt;
      if (this.age[i]! >= this.life[i]!) {
        const last = --this.alive;
        if (i !== last) {
          this.x[i] = this.x[last]!; this.y[i] = this.y[last]!; this.z[i] = this.z[last]!;
          this.vx[i] = this.vx[last]!; this.vy[i] = this.vy[last]!; this.vz[i] = this.vz[last]!;
          this.age[i] = this.age[last]!; this.life[i] = this.life[last]!; this.size[i] = this.size[last]!;
        }
        continue;
      }
      const t = this.age[i]! / this.life[i]!;
      this.x[i]! += this.vx[i]! * dt + Math.sin(t * 9 + i) * 0.14 * dt;
      this.y[i]! += this.vy[i]! * dt;
      this.z[i]! += this.vz[i]! * dt;
      const pop = t < 0.2 ? t / 0.2 : 1;
      const fade = t > 0.65 ? 1 - (t - 0.65) / 0.35 : 1;
      const s = this.size[i]! * pop * fade;
      const o = i * 16;
      matrices[o] = f[0]! * s; matrices[o + 1] = f[1]! * s; matrices[o + 2] = f[2]! * s; matrices[o + 3] = 0;
      matrices[o + 4] = f[3]! * s; matrices[o + 5] = f[4]! * s; matrices[o + 6] = f[5]! * s; matrices[o + 7] = 0;
      matrices[o + 8] = f[6]! * s; matrices[o + 9] = f[7]! * s; matrices[o + 10] = f[8]! * s; matrices[o + 11] = 0;
      matrices[o + 12] = this.x[i]!; matrices[o + 13] = this.y[i]!; matrices[o + 14] = this.z[i]!; matrices[o + 15] = 1;
      i++;
    }
    this.mesh.count = this.alive;
    this.mesh.visible = this.alive > 0;
    if (this.alive > 0) uploadFirst(this.mesh.instanceMatrix, this.alive, 16);
  }
}

// ---- Water ripples -----------------------------------------------------------

const MAX_RIPPLES = 16;

function rippleTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  ctx.beginPath();
  ctx.arc(half, half, half - 8, 0, Math.PI * 2);
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(244, 251, 255, 0.9)';
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Expanding rings on the pond surface. One draw call when active. */
export class Ripples {
  private mesh: THREE.InstancedMesh;
  private alive = 0;
  private x = new Float32Array(MAX_RIPPLES);
  private z = new Float32Array(MAX_RIPPLES);
  private age = new Float32Array(MAX_RIPPLES);
  private life = new Float32Array(MAX_RIPPLES);
  private maxSize = new Float32Array(MAX_RIPPLES);

  constructor(scene: THREE.Scene) {
    const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({
      map: rippleTexture(), transparent: true, opacity: 0.72, depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, MAX_RIPPLES);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 14;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);
  }

  spawn(x: number, z: number, life: number, maxSize: number, delay = 0): void {
    if (this.alive >= MAX_RIPPLES) return;
    const i = this.alive++;
    this.x[i] = x; this.z[i] = z;
    this.age[i] = -delay; this.life[i] = life; this.maxSize[i] = maxSize;
  }

  update(dt: number): void {
    if (this.alive === 0) {
      this.mesh.count = 0;
      this.mesh.visible = false;
      return;
    }
    const matrices = this.mesh.instanceMatrix.array as Float32Array;
    let i = 0;
    while (i < this.alive) {
      this.age[i]! += dt;
      if (this.age[i]! >= this.life[i]!) {
        const last = --this.alive;
        if (i !== last) {
          this.x[i] = this.x[last]!; this.z[i] = this.z[last]!;
          this.age[i] = this.age[last]!; this.life[i] = this.life[last]!; this.maxSize[i] = this.maxSize[last]!;
        }
        continue;
      }
      const raw = this.age[i]! / this.life[i]!;
      const s = raw <= 0 ? 0.001 : this.maxSize[i]! * (0.2 + 0.8 * (1 - (1 - raw) * (1 - raw)));
      const o = i * 16;
      matrices[o] = s; matrices[o + 1] = 0; matrices[o + 2] = 0; matrices[o + 3] = 0;
      matrices[o + 4] = 0; matrices[o + 5] = 1; matrices[o + 6] = 0; matrices[o + 7] = 0;
      matrices[o + 8] = 0; matrices[o + 9] = 0; matrices[o + 10] = s; matrices[o + 11] = 0;
      matrices[o + 12] = this.x[i]!; matrices[o + 13] = WATER_Y + 0.01; matrices[o + 14] = this.z[i]!; matrices[o + 15] = 1;
      i++;
    }
    this.mesh.count = this.alive;
    this.mesh.visible = this.alive > 0;
    if (this.alive > 0) uploadFirst(this.mesh.instanceMatrix, this.alive, 16);
  }
}
