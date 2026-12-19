// Draws the village with three.js: a fixed isometric camera, one instanced draw
// call per kind of model, and a shadow map that is only redrawn when something
// on the map changes.

import * as THREE from 'three';
import { BUILDINGS, MAP_H, MAP_W, NEED_ORDER, NEED_INFO, NEED_WEIGHTS, TUNIC_COLORS, CROPS, type BuildingKind, type NeedKind } from '../sim/defs';
import { cropStage, hash2, tileIndex, type Building, type Citizen, type GameState } from '../sim/state';
import { InstancePool } from './instances';
import type { ModelLibrary } from './models';

// The camera never rotates, so its axes are constants.
const ISO = new THREE.Vector3(1, 1, 1).normalize();
const FORWARD = ISO.clone().negate();
const RIGHT = new THREE.Vector3(1, 0, -1).normalize();
const UP = new THREE.Vector3().crossVectors(RIGHT, FORWARD).normalize();
const CAMERA_DISTANCE = 90;

/** Direction the sunlight comes from. Lights walls facing +z, shades walls facing +x. */
const SUN_FROM = new THREE.Vector3(-0.45, 1.0, 0.55).normalize();

export const MIN_SPAN = 5;
export const MAX_SPAN = 38;

const NATURE: ReadonlySet<BuildingKind> = new Set<BuildingKind>(['tree_oak', 'tree_pine', 'rock', 'flowerbed']);
/** Where the windmill's blades attach, relative to the building centre (y is up). */
const WINDMILL_HUB = new THREE.Vector3(0, 1.85, 0.7);
const CITIZEN_SCALE = 1.25;

export interface Ghost {
  kind: BuildingKind;
  x: number;
  y: number;
  valid: boolean;
}

export interface Quality {
  shadows: boolean;
  /** Upper limit on device pixel ratio (3 = full iPhone sharpness). */
  maxPixelRatio: number;
}

interface Drawn {
  key: string;
  cropKey: string | null;
}

const tmpMatrix = new THREE.Matrix4();
const tmpPosition = new THREE.Vector3();
const tmpQuaternion = new THREE.Quaternion();
const tmpScale = new THREE.Vector3();
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

function srgb(hex: number): THREE.Color {
  return new THREE.Color(hex);
}

function iconTexture(emoji: string, background: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 8, 0, Math.PI * 2);
  ctx.fillStyle = background;
  ctx.shadowColor = 'rgba(40, 30, 20, 0.45)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 3;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.font = '64px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(emoji, size / 2, size / 2 + 5);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Camera-facing icons floating over the map, one draw call per icon. */
class IconLayer {
  private mesh: THREE.InstancedMesh;
  private capacity = 256;
  count = 0;

  constructor(scene: THREE.Scene, emoji: string, background: string) {
    const material = new THREE.MeshBasicMaterial({
      map: iconTexture(emoji, background), transparent: true, depthTest: false, depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, this.capacity);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  begin(): void {
    this.count = 0;
  }

  push(x: number, y: number, z: number, size: number, facing: THREE.Quaternion): void {
    if (this.count >= this.capacity) return;
    tmpPosition.set(x, y, z);
    tmpScale.set(size, size, size);
    tmpMatrix.compose(tmpPosition, facing, tmpScale);
    this.mesh.setMatrixAt(this.count++, tmpMatrix);
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** All villagers: body (tinted per villager), head, and a soft ground shadow. */
class Crowd {
  private body: THREE.InstancedMesh;
  private head: THREE.InstancedMesh;
  private shadow: THREE.InstancedMesh;
  private capacity = 0;
  private yaw = new WeakMap<Citizen, number>();
  private tints = TUNIC_COLORS.map(srgb);
  private shadowGeometry: THREE.BufferGeometry;
  private shadowMaterial: THREE.Material;

  constructor(private scene: THREE.Scene, private models: ModelLibrary, private material: THREE.Material) {
    this.shadowGeometry = new THREE.CircleGeometry(0.5, 12).rotateX(-Math.PI / 2);
    this.shadowMaterial = new THREE.MeshBasicMaterial({
      color: 0x1d2a12, transparent: true, opacity: 0.28, depthWrite: false,
    });
    this.body = this.head = this.shadow = undefined as unknown as THREE.InstancedMesh;
    this.allocate(64);
  }

  private allocate(capacity: number): void {
    for (const old of [this.body, this.head, this.shadow]) {
      if (old) {
        this.scene.remove(old);
        old.dispose();
      }
    }
    const make = (geometry: THREE.BufferGeometry, material: THREE.Material): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geometry, material, capacity);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(mesh);
      return mesh;
    };
    this.body = make(this.models.get('citizen_body'), this.material);
    this.body.setColorAt(0, this.tints[0]!);
    this.body.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.head = make(this.models.get('citizen_head'), this.material);
    this.shadow = make(this.shadowGeometry, this.shadowMaterial);
    this.shadow.renderOrder = 1;
    this.capacity = capacity;
  }

  update(citizens: Citizen[], alpha: number, time: number, dt: number): number {
    if (citizens.length > this.capacity) {
      let capacity = this.capacity;
      while (capacity < citizens.length) capacity *= 2;
      this.allocate(capacity);
    }
    const bodies = this.body.instanceMatrix.array as Float32Array;
    const heads = this.head.instanceMatrix.array as Float32Array;
    const shadows = this.shadow.instanceMatrix.array as Float32Array;
    const colors = this.body.instanceColor!.array as Float32Array;
    const turn = Math.min(1, dt * 10);
    let n = 0;
    for (const c of citizens) {
      if (c.hidden) continue;
      const x = c.px + (c.x - c.px) * alpha;
      const z = c.py + (c.y - c.py) * alpha;
      const target = Math.atan2(c.dirX, c.dirY);
      let yaw = this.yaw.get(c) ?? target;
      let delta = target - yaw;
      if (delta > Math.PI) delta -= Math.PI * 2;
      else if (delta < -Math.PI) delta += Math.PI * 2;
      yaw += delta * turn;
      this.yaw.set(c, yaw);
      const bob = c.walking ? Math.abs(Math.sin(time * 9 + c.id)) * 0.045 : 0;
      const cos = Math.cos(yaw) * CITIZEN_SCALE;
      const sin = Math.sin(yaw) * CITIZEN_SCALE;

      const o = n * 16;
      bodies[o] = cos; bodies[o + 1] = 0; bodies[o + 2] = -sin; bodies[o + 3] = 0;
      bodies[o + 4] = 0; bodies[o + 5] = CITIZEN_SCALE; bodies[o + 6] = 0; bodies[o + 7] = 0;
      bodies[o + 8] = sin; bodies[o + 9] = 0; bodies[o + 10] = cos; bodies[o + 11] = 0;
      bodies[o + 12] = x; bodies[o + 13] = bob; bodies[o + 14] = z; bodies[o + 15] = 1;
      for (let k = 0; k < 16; k++) heads[o + k] = bodies[o + k]!;

      shadows[o] = 0.34; shadows[o + 1] = 0; shadows[o + 2] = 0; shadows[o + 3] = 0;
      shadows[o + 4] = 0; shadows[o + 5] = 1; shadows[o + 6] = 0; shadows[o + 7] = 0;
      shadows[o + 8] = 0; shadows[o + 9] = 0; shadows[o + 10] = 0.34; shadows[o + 11] = 0;
      shadows[o + 12] = x; shadows[o + 13] = 0.015; shadows[o + 14] = z; shadows[o + 15] = 1;

      const tint = this.tints[c.tint % this.tints.length]!;
      colors[n * 3] = tint.r; colors[n * 3 + 1] = tint.g; colors[n * 3 + 2] = tint.b;
      n++;
    }
    this.body.count = this.head.count = this.shadow.count = n;
    this.body.instanceMatrix.needsUpdate = true;
    this.head.instanceMatrix.needsUpdate = true;
    this.shadow.instanceMatrix.needsUpdate = true;
    this.body.instanceColor!.needsUpdate = true;
    return n;
  }
}

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  private sun: THREE.DirectionalLight;
  private material = new THREE.MeshLambertMaterial({ vertexColors: true });

  /** Point on the ground at the centre of the screen, and how many tiles fit across the short side. */
  view = { x: MAP_W / 2, z: MAP_H / 2, span: 13 };
  private width = 1;
  private height = 1;
  private halfW = 1;
  private halfH = 1;

  private terrain: THREE.Mesh;
  private terrainColors: Float32Array;
  private grid: THREE.LineSegments;

  private pools = new Map<string, InstancePool>();
  private drawn = new Map<number, Drawn>();
  private fields: Building[] = [];
  private homes: Building[] = [];
  private windmills: Building[] = [];
  private lastRev = -1;
  private lastState: GameState | null = null;

  private crowd: Crowd;
  private icons = new Map<string, IconLayer>();
  private iconFacing = new THREE.Quaternion();

  private ghostMesh: THREE.Mesh;
  private ghostMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false });
  private footprint: THREE.Mesh;
  private footprintMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false });
  private ring: THREE.Mesh;
  private ringMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
  private selection: Building | null = null;
  private ghost: Ghost | null = null;

  private shadowsDirty = true;
  private quality: Quality = { shadows: true, maxPixelRatio: 3 };
  pixelRatio = 1;
  visibleCitizens = 0;

  constructor(canvas: HTMLCanvasElement, private models: ModelLibrary) {
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: (window.devicePixelRatio || 1) < 2.5, powerPreference: 'high-performance', alpha: false,
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.scene.background = srgb(0x86b85a);

    this.scene.add(new THREE.HemisphereLight(0xdcefff, 0x9c8a5c, 2.1));
    this.sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
    const centre = new THREE.Vector3(MAP_W / 2, 0, MAP_H / 2);
    this.sun.position.copy(centre).addScaledVector(SUN_FROM, 90);
    this.sun.target.position.copy(centre);
    this.sun.castShadow = true;
    const reach = Math.max(MAP_W, MAP_H) * 0.75;
    const shadowCam = this.sun.shadow.camera;
    shadowCam.left = -reach; shadowCam.right = reach; shadowCam.top = reach; shadowCam.bottom = -reach;
    shadowCam.near = 20; shadowCam.far = 180;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);

    // Ground beyond the map edge, so the camera never shows empty space.
    const outer = new THREE.Mesh(
      new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: 0x6fa548 }),
    );
    outer.position.set(MAP_W / 2, -0.03, MAP_H / 2);
    this.scene.add(outer);

    const { mesh, colors } = this.buildTerrain();
    this.terrain = mesh;
    this.terrainColors = colors;
    this.scene.add(this.terrain);

    this.grid = this.buildGrid();
    this.grid.visible = false;
    this.scene.add(this.grid);

    this.crowd = new Crowd(this.scene, models, this.material);

    this.camera.position.copy(ISO).multiplyScalar(CAMERA_DISTANCE);
    this.camera.lookAt(0, 0, 0);
    this.iconFacing.copy(this.camera.quaternion);
    for (const need of NEED_ORDER) this.icons.set(need, new IconLayer(this.scene, NEED_INFO[need].emoji, '#ffffff'));
    for (const crop of Object.values(CROPS)) this.icons.set(crop.kind, new IconLayer(this.scene, crop.emoji, '#fff3c4'));

    this.ghostMesh = new THREE.Mesh(models.get('cottage'), this.ghostMaterial);
    this.ghostMesh.visible = false;
    this.ghostMesh.renderOrder = 10;
    this.footprint = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.footprintMaterial);
    this.footprint.visible = false;
    this.footprint.renderOrder = 5;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.965, 1, 72).rotateX(-Math.PI / 2), this.ringMaterial);
    this.ring.visible = false;
    this.ring.renderOrder = 6;
    this.scene.add(this.ghostMesh, this.footprint, this.ring);
  }

  // ---- Sizing and camera ---------------------------------------------------

  setQuality(quality: Quality): void {
    this.quality = quality;
    this.renderer.shadowMap.enabled = quality.shadows;
    this.sun.castShadow = quality.shadows;
    this.material.needsUpdate = true;
    this.shadowsDirty = true;
    this.resize(this.width, this.height);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    this.applyView();
  }

  /** Keeps the view inside the map and updates the camera to match it. */
  applyView(): void {
    const v = this.view;
    v.span = Math.min(MAX_SPAN, Math.max(MIN_SPAN, v.span));
    v.x = Math.min(MAP_W, Math.max(0, v.x));
    v.z = Math.min(MAP_H, Math.max(0, v.z));
    const short = Math.min(this.width, this.height);
    this.halfW = (v.span * this.width) / short / 2;
    this.halfH = (v.span * this.height) / short / 2;
    this.camera.left = -this.halfW;
    this.camera.right = this.halfW;
    this.camera.top = this.halfH;
    this.camera.bottom = -this.halfH;
    this.camera.position.set(v.x, 0, v.z).addScaledVector(ISO, CAMERA_DISTANCE);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  /** Ground position (in tile units) under a point on the screen (CSS pixels). */
  screenToGround(px: number, py: number): { x: number; y: number } {
    const nx = (px / this.width) * 2 - 1;
    const ny = 1 - (py / this.height) * 2;
    const ox = this.camera.position.x + RIGHT.x * nx * this.halfW + UP.x * ny * this.halfH;
    const oy = this.camera.position.y + RIGHT.y * nx * this.halfW + UP.y * ny * this.halfH;
    const oz = this.camera.position.z + RIGHT.z * nx * this.halfW + UP.z * ny * this.halfH;
    const t = -oy / FORWARD.y;
    return { x: ox + FORWARD.x * t, y: oz + FORWARD.z * t };
  }

  /** Screen position (CSS pixels) of a point in tile units at a given height. */
  groundToScreen(x: number, y: number, height = 0): { x: number; y: number } {
    const rx = x - this.camera.position.x;
    const ry = height - this.camera.position.y;
    const rz = y - this.camera.position.z;
    const sx = (rx * RIGHT.x + ry * RIGHT.y + rz * RIGHT.z) / this.halfW;
    const sy = (rx * UP.x + ry * UP.y + rz * UP.z) / this.halfH;
    return { x: ((sx + 1) / 2) * this.width, y: ((1 - sy) / 2) * this.height };
  }

  // ---- Terrain -------------------------------------------------------------

  private buildTerrain(): { mesh: THREE.Mesh; colors: Float32Array } {
    const tiles = MAP_W * MAP_H;
    const positions = new Float32Array(tiles * 12);
    const normals = new Float32Array(tiles * 12);
    const colors = new Float32Array(tiles * 12);
    const indices = new Uint32Array(tiles * 6);
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const t = tileIndex(x, y);
        positions.set([x, 0, y, x + 1, 0, y, x + 1, 0, y + 1, x, 0, y + 1], t * 12);
        for (let k = 0; k < 4; k++) normals[t * 12 + k * 3 + 1] = 1;
        const v = t * 4;
        indices.set([v, v + 2, v + 1, v, v + 3, v + 2], t * 6);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.receiveShadow = true;
    return { mesh, colors };
  }

  private buildGrid(): THREE.LineSegments {
    const points: number[] = [];
    for (let x = 0; x <= MAP_W; x++) points.push(x, 0.02, 0, x, 0.02, MAP_H);
    for (let y = 0; y <= MAP_H; y++) points.push(0, 0.02, y, MAP_W, 0.02, y);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.16, depthWrite: false,
    }));
  }

  setGridVisible(visible: boolean): void {
    this.grid.visible = visible;
  }

  private paintTerrain(state: GameState): void {
    const grassA = srgb(0x8ecb5c);
    const grassB = srgb(0x7fbf52);
    const sand = srgb(0xdcc98f);
    const water = srgb(0x55aede);
    const waterDeep = srgb(0x3f97cf);
    const road = srgb(0xe2cc97);
    const roadDark = srgb(0xd2b982);
    const color = new THREE.Color();
    const isWater = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < MAP_W && y < MAP_H && state.water[tileIndex(x, y)] === 1;

    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const t = tileIndex(x, y);
        const noise = hash2(x, y, state.seed + 5);
        const id = state.grid[t]!;
        const kind = id ? state.byId.get(id)?.kind : undefined;
        if (state.water[t]) {
          const inner = isWater(x - 1, y) && isWater(x + 1, y) && isWater(x, y - 1) && isWater(x, y + 1);
          color.copy(inner ? waterDeep : water).multiplyScalar(0.95 + noise * 0.1);
        } else if (kind === 'road') {
          color.copy((x + y) % 2 ? road : roadDark).multiplyScalar(0.96 + noise * 0.08);
        } else {
          color.copy((x + y) % 2 ? grassA : grassB).multiplyScalar(0.93 + noise * 0.14);
          const shore = isWater(x - 1, y) || isWater(x + 1, y) || isWater(x, y - 1) || isWater(x, y + 1);
          if (shore) color.lerp(sand, 0.6);
        }
        for (let k = 0; k < 4; k++) {
          this.terrainColors[t * 12 + k * 3] = color.r;
          this.terrainColors[t * 12 + k * 3 + 1] = color.g;
          this.terrainColors[t * 12 + k * 3 + 2] = color.b;
        }
      }
    }
    this.terrain.geometry.getAttribute('color').needsUpdate = true;
  }

  // ---- Buildings and crops -------------------------------------------------

  private pool(key: string): InstancePool {
    let pool = this.pools.get(key);
    if (!pool) {
      const flat = key === 'field';
      pool = new InstancePool(this.scene, this.models.get(key), this.material, {
        castShadow: !flat && key !== 'windmill_blades', receiveShadow: true,
      });
      this.pools.set(key, pool);
    }
    return pool;
  }

  private placeMatrix(b: Building): THREE.Matrix4 {
    const def = BUILDINGS[b.kind];
    tmpPosition.set(b.x + def.w / 2, 0, b.y + def.h / 2);
    if (NATURE.has(b.kind)) {
      // Wild things look better when no two are quite alike.
      const turn = Math.floor(hash2(b.x, b.y, 71) * 4) * (Math.PI / 2);
      const size = 0.85 + hash2(b.x, b.y, 97) * 0.3;
      tmpQuaternion.setFromAxisAngle(Y_AXIS, turn);
      tmpScale.set(size, size, size);
      tmpPosition.x += (hash2(b.x, b.y, 13) - 0.5) * 0.24;
      tmpPosition.z += (hash2(b.x, b.y, 29) - 0.5) * 0.24;
    } else {
      tmpQuaternion.identity();
      tmpScale.set(1, 1, 1);
    }
    return tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale);
  }

  private cropKey(state: GameState, b: Building): string | null {
    if (!b.crop) return null;
    const stage = cropStage(state, b);
    return stage === 1 ? 'sprout' : `${b.crop.kind}_${stage === 3 ? 'ripe' : 'mid'}`;
  }

  private syncBuildings(state: GameState): void {
    if (state !== this.lastState) {
      // A different village was loaded: start from nothing.
      for (const pool of this.pools.values()) pool.clear();
      this.drawn.clear();
      this.lastState = state;
      this.lastRev = -1;
    }
    if (state.rev === this.lastRev) return;
    this.lastRev = state.rev;

    for (const [id, drawn] of this.drawn) {
      if (state.byId.has(id)) continue;
      this.pool(drawn.key).remove(id);
      if (drawn.cropKey) this.pool(drawn.cropKey).remove(id);
      if (drawn.key === 'windmill') this.pool('windmill_blades').remove(id);
      this.drawn.delete(id);
    }

    this.fields.length = 0;
    this.homes.length = 0;
    this.windmills.length = 0;
    for (const b of state.buildings) {
      const def = BUILDINGS[b.kind];
      if (b.kind === 'field') this.fields.push(b);
      if (def.housing) this.homes.push(b);
      if (b.kind === 'windmill') this.windmills.push(b);
      if (def.flat || this.drawn.has(b.id)) continue;
      this.pool(b.kind).add(b.id, this.placeMatrix(b));
      this.drawn.set(b.id, { key: b.kind, cropKey: null });
    }

    this.paintTerrain(state);
    this.shadowsDirty = true;
  }

  private syncCrops(state: GameState): void {
    for (const field of this.fields) {
      const drawn = this.drawn.get(field.id);
      if (!drawn) continue;
      const key = this.cropKey(state, field);
      if (key === drawn.cropKey) continue;
      if (drawn.cropKey) this.pool(drawn.cropKey).remove(field.id);
      if (key) this.pool(key).add(field.id, this.placeMatrix(field));
      drawn.cropKey = key;
      this.shadowsDirty = true;
    }
  }

  private spinWindmills(time: number): void {
    if (this.windmills.length === 0) return;
    const blades = this.pool('windmill_blades');
    tmpScale.set(1, 1, 1);
    for (const mill of this.windmills) {
      tmpPosition.set(mill.x + 1 + WINDMILL_HUB.x, WINDMILL_HUB.y, mill.y + 1 + WINDMILL_HUB.z);
      tmpQuaternion.setFromAxisAngle(Z_AXIS, time * 0.9 + mill.id);
      blades.add(mill.id, tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale));
    }
  }

  // ---- Icons ---------------------------------------------------------------

  private updateIcons(state: GameState, time: number): void {
    for (const layer of this.icons.values()) layer.begin();
    // Icons keep a readable size on screen however far the camera is zoomed out.
    const size = Math.max(0.55, this.view.span * 0.055);

    for (const field of this.fields) {
      if (!field.crop || cropStage(state, field) !== 3) continue;
      const bob = Math.sin(time * 3 + field.id) * 0.08;
      this.icons.get(field.crop.kind)!.push(field.x + 1, 1.25 + bob, field.y + 1, size, this.iconFacing);
    }

    for (const home of this.homes) {
      if (home.happiness >= 60) continue;
      let worst: NeedKind | null = null;
      let worstGap = 0.01;
      for (const need of NEED_ORDER) {
        const gap = NEED_WEIGHTS[need] * (1 - home.needs[need]);
        if (gap > worstGap) {
          worstGap = gap;
          worst = need;
        }
      }
      if (!worst) continue;
      const bob = Math.sin(time * 2.2 + home.id) * 0.06;
      this.icons.get(worst)!.push(home.x + 1, 2.35 + bob, home.y + 1, size * 1.1, this.iconFacing);
    }
    for (const layer of this.icons.values()) layer.end();
  }

  // ---- Placement preview and selection --------------------------------------

  setGhost(ghost: Ghost | null): void {
    this.ghost = ghost;
  }

  setSelection(building: Building | null): void {
    this.selection = building;
  }

  private static radiusOf(kind: BuildingKind): number {
    const def = BUILDINGS[kind];
    return def.waterRadius ?? def.marketRadius ?? def.beautyRadius ?? 0;
  }

  private updateOverlays(time: number): void {
    const ghost = this.ghost;
    const selected = this.selection;
    const kind = ghost?.kind ?? selected?.kind;
    if (!kind) {
      this.ghostMesh.visible = this.footprint.visible = this.ring.visible = false;
      return;
    }
    const def = BUILDINGS[kind];
    const x = (ghost?.x ?? selected!.x) + def.w / 2;
    const z = (ghost?.y ?? selected!.y) + def.h / 2;

    this.ghostMesh.visible = !!ghost && !def.flat;
    if (ghost && !def.flat) {
      this.ghostMesh.geometry = this.models.get(kind);
      this.ghostMesh.position.set(x, 0.02, z);
      this.ghostMaterial.color.set(ghost.valid ? 0xffffff : 0xff7b6b);
    }

    this.footprint.visible = true;
    this.footprint.position.set(x, 0.035, z);
    const pulse = selected && !ghost ? 1.04 + Math.sin(time * 5) * 0.03 : 1;
    this.footprint.scale.set(def.w * pulse, 1, def.h * pulse);
    this.footprintMaterial.color.set(ghost ? (ghost.valid ? 0x9dff8a : 0xff5a4a) : 0xffffff);
    this.footprintMaterial.opacity = ghost ? 0.5 : 0.32;

    const radius = GameRenderer.radiusOf(kind);
    this.ring.visible = radius > 0;
    if (radius > 0) {
      this.ring.position.set(x, 0.04, z);
      this.ring.scale.set(radius, 1, radius);
    }
  }

  // ---- Frame ---------------------------------------------------------------

  render(state: GameState, alpha: number, time: number, dt: number): void {
    this.syncBuildings(state);
    this.syncCrops(state);
    this.spinWindmills(time);
    this.visibleCitizens = this.crowd.update(state.citizens, alpha, time, dt);
    this.updateIcons(state, time);
    this.updateOverlays(time);
    if (this.shadowsDirty && this.quality.shadows) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowsDirty = false;
    }
    this.renderer.render(this.scene, this.camera);
  }

  get drawCalls(): number {
    return this.renderer.info.render.calls;
  }

  get triangles(): number {
    return this.renderer.info.render.triangles;
  }
}
