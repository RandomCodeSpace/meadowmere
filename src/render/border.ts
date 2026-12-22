// The land beyond the map's edge. Not part of the game: nothing is built,
// bought or tapped there. It is only there so the camera can bring the map's
// edges and corners to the middle of the screen (see view.ts) and the world
// seems to go on: in the north and the west broad steps of grass and rock with
// snow peaks standing against the sky (see highland.ts), in the east the sea,
// with sand along the shore and cliffs in the north-east where the high ground
// ends (see coast.ts in src/sim for its line), in the south deep forest. The
// road leaves by a pass in the west. A map without a sea has river meadows in
// the east, and its river runs on north and south.
//
// It is drawn like the valley, so it takes the light of the hour, the weather
// and the seasons with the rest. It is built once for a village's seed, in
// blocks that are each left out when off screen (tested exactly against the
// fixed camera, see `Border.cull`):
// - the land and everything on it that never moves (rocks, reeds, the road):
//   one mesh, one draw per block;
// - trees: instanced and swaying like the valley's, one draw per model per
//   chunk, with their far models when zoomed far out.
// None of it casts a shadow, and nothing here runs per frame but the tests of
// what is on screen.

import * as THREE from 'three';
import { NO_SEA, RIVER_MOUTH_Y, SEA_VERSION, coastAt, riverAt, riverLine, type CoastVillage } from '../sim/coast';
import { MAP_H, MAP_W } from '../sim/defs';
import { RIVER_HALF, ROAD_Y, hash2, riverCentre, smoothNoise } from '../sim/state';
import { groundAt } from './ground';
import { Band, Triangles, addPeak, addStepped, onTread, placePeaks, stepHeight, type Paint, type Peak } from './highland';
import { LAMP } from './harbour';
import type { ModelLibrary } from './models';
import { borderReach } from './view';
import type { WildLand } from './wild';

/**
 * Tiles of scenery past each edge of the map: as far as the screen can reach
 * past an edge (see `borderReach`), and a little more for what a menu hides.
 */
export const BORDER = Math.ceil(borderReach(MAP_W, MAP_H)) + 8;

/** Tiles along a side of a chunk of border trees up close, and zoomed far out, when more of them show at once. */
const CHUNK = 24;
const FAR_CHUNK = 72;

/** The first row the shore is worked out for: a little past what the scenery shows. */
const FIRST_ROW = -BORDER - 12;

/** The four sides, in the order north (y < 0), east, south, west, as the regions inside them. */
const NORTH = 0;
const EAST = 1;
const SOUTH = 2;
const WEST = 3;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const c = (hex: number): THREE.Color => new THREE.Color(hex);
const GRASS = c(0x93cb55);
const GRASS_DEEP = c(0x7fbb4c);
const ALP = c(0xacc56d);
const STONE = c(0xb3aa98);
const TURF = c(0x6aa544);
const LIP = c(0xb2dc6e);
const SCREE = c(0xb7ab93);
const ROCK = c(0xa39b8c);
const ROCK_LIGHT = c(0xb9b1a0);
const PEAK = c(0x989289);
const PEAK_LIGHT = c(0xb5ae9f);
const MEADOW = c(0x6db44c);
const MEADOW_DRY = c(0xa9cf62);
const FOREST_FLOOR = c(0x4f8a3a);
const CANOPY = [c(0x4a9040), c(0x5aa044), c(0x6fae48), c(0x3f8240), c(0x86b84e)];
const CANOPY_LIGHT = c(0x9ccc5e);
const BED = c(0xc4bb90);
const SAND = c(0xe6d6a0);
const WET_ROCK = c(0x7d766c);
const DIRT = c(0xc9a46a);
const DIRT_DARK = c(0xb08c58);
const ROAD_SIGN = 'road_sign_west';

/** Trees of the lower sides: river birches and oaks, the deep wood's mix. The high ground has pines only, one kind to a chunk. */
const PINES = ['tree_pine', 'tree_pine_2'] as const;
const EAST_TREES = ['tree_birch', 'tree_oak'] as const;
const SOUTH_TREES = ['tree_oak', 'tree_pine', 'tree_oak_2'] as const;

/** Tiles along a side of a cell of the land past the edge: large faces, like the models'. */
const CELL = 2;

/**
 * The shape and colour of the land past the edge, for one seed. Points are in
 * tiles, as on the map (x across, z down); anything inside the map is flat.
 */
export class BorderLand {
  readonly seed: number;
  /** Whether there is a sea in the east. */
  readonly sea: boolean;
  private weights = [0, 0, 0, 0];
  private roadPhase: number;
  private mix = new THREE.Color();
  /** Where the land ends in each row, from FIRST_ROW on, smoothed over a few rows so the shore is no staircase. */
  private shores: Float64Array;

  constructor(readonly village: CoastVillage) {
    this.seed = village.seed;
    this.sea = village.headlands !== NO_SEA;
    this.roadPhase = hash2(village.seed, 3, 811) * Math.PI * 2;
    const rows = MAP_H - 2 * FIRST_ROW;
    this.shores = new Float64Array(rows);
    for (let k = 0; k < rows; k++) {
      let sum = 0;
      for (let d = -2; d <= 2; d++) sum += coastAt(village, FIRST_ROW + k + d) * (3 - Math.abs(d));
      this.shores[k] = sum / 9;
    }
  }

  /** The x where the land ends at height `z`, a smooth line. Infinity without a sea. */
  shore(z: number): number {
    if (!this.sea) return Infinity;
    const at = Math.min(this.shores.length - 1.001, Math.max(0, z - 0.5 - FIRST_ROW));
    const k = Math.floor(at);
    return this.shores[k]! + (this.shores[k + 1]! - this.shores[k]!) * (at - k);
  }

  /** Tiles from a point to the sea, below 0 out in it. */
  inland(x: number, z: number): number {
    if (!this.sea) return Infinity;
    const slope = this.shore(z + 0.5) - this.shore(z - 0.5);
    return (this.shore(z) - x) / Math.hypot(1, slope);
  }

  /** How sandy the ground is at a point: the beach along the sea, from 0 to 1. */
  sand(x: number, z: number): number {
    if (!this.sea || x < MAP_W - 24) return 0;
    const wander = (smoothNoise(x, z, 3.5, this.seed + 661) - 0.5) * 1.1;
    return 1 - smooth(1.1, 2.1, this.inland(x, z) + wander);
  }

  /**
   * How much each side (north, east, south, west) owns the point, into
   * `weights`, and how far it lies past the map. Corners are shared, so the
   * sides blend into each other there.
   */
  private sides(x: number, z: number): number {
    const n = Math.max(0, -z);
    const e = Math.max(0, x - MAP_W);
    const s = Math.max(0, z - MAP_H);
    const w = Math.max(0, -x);
    const sum = n * n + e * e + s * s + w * w;
    const out = this.weights;
    if (sum === 0) {
      out[0] = out[1] = out[2] = out[3] = 0.25;
      return 0;
    }
    out[0] = (n * n) / sum;
    out[1] = (e * e) / sum;
    out[2] = (s * s) / sum;
    out[3] = (w * w) / sum;
    return Math.hypot(Math.max(e, w), Math.max(n, s));
  }

  /** The side that owns most of a point. */
  sideAt(x: number, z: number): number {
    this.sides(x, z);
    const w = this.weights;
    let best = 0;
    for (let i = 1; i < 4; i++) if (w[i]! > w[best]!) best = i;
    return best;
  }

  /** How far a point lies past the map (0 on it). */
  distance(x: number, z: number): number {
    return Math.hypot(Math.max(0, -x, x - MAP_W), Math.max(0, -z, z - MAP_H));
  }

  /** The middle of the western road at x (x < 0): straight out of the valley, then winding away. */
  roadZ(x: number): number {
    const out = Math.max(0, -x);
    const t = smooth(0, 20, out);
    return ROAD_Y + 0.5 + t * t * (2.4 * Math.sin(out / 11 + this.roadPhase) + 1.1 * Math.sin(out / 4.7 + this.roadPhase * 2) * smooth(10, 30, out));
  }

  /** How far a point is from the river's middle, where the river runs past the map's edges. Infinity elsewhere. */
  riverDistance(x: number, z: number): number {
    if (z >= 0 && z <= MAP_H) return Infinity;
    if (this.village.waterVersion >= SEA_VERSION) return z > RIVER_MOUTH_Y ? Math.abs(x - riverLine(z, this.seed)) : Infinity;
    return Math.abs(x - riverCentre(z, this.seed));
  }

  /** How open a point is to high ground: 0 in the river's gorge, the road's pass and at the west side's southern end, up to 1. */
  open(x: number, z: number): number {
    let k = 1;
    if (z < 0) k *= smooth(RIVER_HALF + 1.4, RIVER_HALF + 9, this.riverDistance(x, z));
    if (x < 0) {
      k *= smooth(1.6, 8, Math.abs(z - this.roadZ(x)));
      k *= 1 - smooth(MAP_H - 2, MAP_H + 26, z);
    }
    return k;
  }

  /**
   * How far up the high ground's steps a point stands (see highland.ts): the
   * distance behind the north and west edges, steeper here and gentler there and
   * pushed back in bays, so walls part and run together. 0 or less where the
   * land is low.
   */
  rise(x: number, z: number): number {
    const d = Math.hypot(Math.max(0, -x), Math.max(0, -z));
    if (d === 0) return 0;
    const bay = smoothNoise(x, z, 13, this.seed + 401);
    const fine = smoothNoise(x, z, 5, this.seed + 409) - 0.5;
    const steep = 0.7 + 1.1 * smoothNoise(x, z, 19, this.seed + 419);
    const rise = ((d - 1) * steep - 6.5 * bay + fine * 5 * smooth(1, 5, d)) * this.open(x, z);
    if (!this.sea || x < MAP_W - 14 || z > 0) return rise;
    // The cape: a level headland above the sea for the lighthouse, whatever the hills do behind it.
    const cape = 8.6 * smooth(MAP_W - 12, MAP_W - 4, x) * smooth(0.5, 2.6, -z) * (1 - smooth(9, 17, -z));
    return Math.max(rise, cape * smooth(RIVER_HALF + 0.8, RIVER_HALF + 3.4, this.riverDistance(x, z)));
  }

  /** How thick the deep wood's canopy stands over a point in the south, from 0 to 1. Drawn as ground: single trees would cost too much. */
  private canopy(x: number, z: number): number {
    const out = z - MAP_H;
    if (out <= 6) return 0;
    this.sides(x, z);
    return smooth(6, 10, out) * smooth(0.25, 0.6, this.weights[SOUTH]!) * smooth(RIVER_HALF + 0.7, RIVER_HALF + 4, this.riverDistance(x, z))
      * (x < 0 ? 1 - smooth(-0.5, 1, this.rise(x, z)) : 1) * smooth(2.4, 5, this.inland(x, z));
  }

  height(x: number, z: number): number {
    if (x >= 0 && z >= 0 && x <= MAP_W && z <= MAP_H) return 0;
    if (x < 0 || z < 0) {
      const rise = this.rise(x, z);
      if (rise > 0) return stepHeight(rise);
    }
    if (z > MAP_H) {
      const thick = this.canopy(x, z);
      if (thick > 0) return thick * this.crown(x, z);
    }
    return 0;
  }

  /** Height of the treetops over a point of the deep wood, never taller than its distance from the edge, so it hides none of the map. */
  private crown(x: number, z: number): number {
    const crowns = 1.2 + 1.1 * smoothNoise(x, z, 5, this.seed + 509) + (hash2(Math.round(x * 2), Math.round(z * 2), this.seed + 511) - 0.5) * 0.7;
    return Math.min(crowns, (z - MAP_H - 4) * 0.8);
  }

  /** Colour of open, level ground at a point, into `out`: at the map's edge the valley's own (see groundAt), turning to each side's land within a few tiles. */
  meadow(x: number, z: number, h: number, out: THREE.Color): void {
    const s = this.seed;
    groundAt(x, z, s, out);
    const d = this.sides(x, z);
    const w = this.weights;
    const mix = this.mix;
    const patch = smooth(0.4, 0.62, smoothNoise(x, z, 7, s + 611));
    let r = 0;
    let g = 0;
    let b = 0;
    for (let side = 0; side < 4; side++) {
      const share = w[side]!;
      if (share <= 0) continue;
      if (side === EAST && !this.sea) mix.copy(MEADOW).lerp(MEADOW_DRY, patch * 0.8);
      else if (side === SOUTH) mix.copy(FOREST_FLOOR);
      else {
        // Greener below, paler higher up, and bare stone breaking through on the last step.
        mix.copy(GRASS).lerp(GRASS_DEEP, patch).lerp(ALP, smooth(1.5, 4.5, h) * 0.85);
        if (h > 4) mix.lerp(STONE, smooth(0.38, 0.5, smoothNoise(x, z, 5, s + 613)) * 0.9);
      }
      r += mix.r * share;
      g += mix.g * share;
      b += mix.b * share;
    }
    out.lerp(mix.setRGB(r, g, b), smooth(0, 5, d));
    if (h < 0.3) out.lerp(SAND, this.sand(x, z));
    // The river's bed, seen through the water drawn over it.
    if (this.riverDistance(x, z) < RIVER_HALF + 1.5) {
      const xi = Math.floor(x);
      const zi = Math.floor(z);
      const v = this.village;
      const wet = Number(riverAt(v, xi - 1, zi - 1)) + Number(riverAt(v, xi, zi - 1)) + Number(riverAt(v, xi - 1, zi)) + Number(riverAt(v, xi, zi));
      out.lerp(BED, Math.min(1, (wet / 4) * 1.5));
    }
  }

  /** Rocks standing in the sea off the cape: x, z and size of each. */
  stacks(): [number, number, number][] {
    if (!this.sea) return [];
    const out: [number, number, number][] = [];
    for (const [z, off] of [[-1.2, 2.2], [-7.6, 2.6], [-12.4, 1.9], [-13.6, 3.6], [-21, 2.4], [-29, 3]] as const) {
      const roll = hash2(Math.round(z * 10), 1, this.seed + 673);
      const at = z + (roll - 0.5) * 1.6;
      out.push([this.shore(at) + off + roll, at, 0.75 + hash2(Math.round(z * 10), 2, this.seed + 673) * 0.6]);
    }
    return out;
  }
}

/** How far behind the shore the land stops where it ends in a cliff, in tiles: the cliff's own rock covers the rest. */
const CLIFF_BACK = 0.95;

/** A corner of the ground: x, z, its rise, and how far inside a line it lies. */
type Corner = [number, number, number, number];

/** The part of a triangle inside the line (its fourth number above 0). */
function keepInland(tri: readonly Corner[]): Corner[] {
  const out: Corner[] = [];
  for (let k = 0; k < tri.length; k++) {
    const a = tri[k]!;
    const b = tri[(k + 1) % tri.length]!;
    if (a[3] >= 0) out.push(a);
    if (a[3] >= 0 === b[3] >= 0) continue;
    const t = a[3] / (a[3] - b[3]);
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 0]);
  }
  return out;
}

/** `aLand` of what the snow line passes by: only fresh snow lies on it. */
const NO_SNOW_LINE = -99;

/** A thing placed in the scenery: a model, where it stands, its turn about the vertical and its size. */
interface Placed {
  key: string;
  x: number;
  y: number;
  z: number;
  turn: number;
  scale: number;
}

/**
 * Ground, things that never move and far trees are drawn in blocks, each left
 * out when off screen: four by four over the map and its border, cut at the
 * map's edges and middle, so every block of the border lies wholly past the
 * map (the middle four are the map's own).
 */
const CUTS_X = [-BORDER, 0, MAP_W / 2, MAP_W, MAP_W + BORDER];
const CUTS_Z = [-BORDER, 0, MAP_H / 2, MAP_H, MAP_H + BORDER];
const BLOCKS = 4;

const cutOf = (cuts: readonly number[], v: number): number => {
  let i = 0;
  while (i < BLOCKS - 1 && v >= cuts[i + 1]!) i++;
  return i;
};

/** The block a point falls in. */
function blockOf(x: number, z: number): number {
  return cutOf(CUTS_Z, z) * BLOCKS + cutOf(CUTS_X, x);
}

// The camera never turns (see renderer.ts): across the screen, and up it.
const RIGHT = new THREE.Vector3(1, 0, -1).normalize();
const UP = new THREE.Vector3().crossVectors(RIGHT, new THREE.Vector3(-1, -1, -1).normalize()).normalize();
/**
 * Square on the ground shows as a diamond on screen: besides across and up
 * the screen, a box is tested along the screen's normals to the map's x and z
 * (see `Border.cull`), so nothing beyond a corner of the screen is drawn.
 */
const ACROSS_X = new THREE.Vector2(-UP.x, RIGHT.x).normalize();
const ACROSS_Z = new THREE.Vector2(-UP.z, RIGHT.z).normalize();

const matrix = new THREE.Matrix4();
const position = new THREE.Vector3();
const quaternion = new THREE.Quaternion();
const scale = new THREE.Vector3();
const Y_AXIS = new THREE.Vector3(0, 1, 0);

/**
 * The material of the land past the edge: the valley's light, weather and
 * seasons on faceted ground, drifts of lighter and deeper grass on its
 * meadows as on the valley's, and snow above the snow line of the season.
 */
export function landMaterial(wild: WildLand): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.defines = { ...material.defines, LAND: '' };
  material.onBeforeCompile = (shader) => {
    wild.patch(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aLand;\nvarying vec2 vLand;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLand = aLand;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vLand;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float drift = texture2D(uAtmoNoise, vWildAt * 0.043 + 0.31).r - 0.5;
        float fleck = texture2D(uAtmoNoise, vWildAt.yx * 0.21).r - 0.5;
        diffuseColor.rgb *= 1.0 + max(vLand.y, 0.0) * (drift * vec3(0.5, 0.26, 0.3) + fleck * 0.16);`)
      .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
        // The edge of the snow runs straight across each face and turns at the ridges.
        float white = smoothstep(0.0, 0.18, vAtmo.y + vLand.x * 1.1 - uSnowLine) * smoothstep(-0.05, 0.12, vAtmo.w);
        diffuseColor.rgb = mix(diffuseColor.rgb, uSnow.rgb * 1.12, white);`);
  };
  material.customProgramCacheKey = () => 'land';
  return material;
}


export class Border {
  private group = new THREE.Group();
  private lands: THREE.Mesh[] = [];
  /** The trees in small chunks with the models drawn up close, and in large ones with their far models. */
  private nearTrees: THREE.InstancedMesh[] = [];
  private farTrees: THREE.InstancedMesh[] = [];
  /** The village it is built for (see `build`), and its land. */
  private built = '';
  land: BorderLand | null = null;
  private far = false;
  /** The screen: along RIGHT and UP, and along ACROSS_X and ACROSS_Z. What shows is left in, all else out (see `cull`). */
  private screen = { r0: 0, r1: 0, u0: 0, u1: 0, x0: 0, x1: 0, z0: 0, z1: 0 };
  /** `ground` draws the land and what never moves on it (see `landMaterial` in sky.ts), `swaying` the trees. */
  constructor(scene: THREE.Scene, private models: ModelLibrary, private ground: THREE.Material, private swaying: THREE.Material) {
    this.group.matrixAutoUpdate = false;
    scene.add(this.group);
  }

  /** Builds the scenery round a village. Does nothing when it is already built for one with the same land. Returns its land. */
  build(village: CoastVillage): BorderLand {
    const key = `${village.seed} ${village.waterVersion} ${village.headlands}`;
    if (this.land && key === this.built) return this.land;
    this.built = key;
    this.clear();
    const land = this.land = new BorderLand({ seed: village.seed, waterVersion: village.waterVersion, headlands: village.headlands });
    const blocks = Array.from({ length: BLOCKS * BLOCKS }, () => new Triangles());
    this.layGround(land, blocks);
    const peaks = placePeaks(land.seed, BORDER, MAP_W, MAP_H, (x, z) => (land.inland(x, z) < 1 ? 0 : land.open(x, z)));
    this.raisePeaks(peaks, blocks);
    if (land.sea) this.raiseCliffs(land, blocks);
    this.layRoad(land, blocks);
    const { props, trees } = this.place(land, peaks);
    this.layProps(props, blocks);
    this.buildLand(blocks);
    this.buildTrees(trees, CHUNK, this.nearTrees, (key) => this.models.screen(key));
    this.buildTrees(trees, FAR_CHUNK, this.farTrees, (key) => this.models.handFar(key) ?? this.models.far(key));
    this.setFar(this.far, true);
    return land;
  }

  /** Draws the trees with their far models (zoomed far out), or as on screen up close. */
  setFar(far: boolean, force = false): void {
    if (far === this.far && !force) return;
    this.far = far;
    for (const mesh of this.nearTrees) mesh.visible = !far;
    for (const mesh of this.farTrees) mesh.visible = far;
  }

  /** Where the camera is and how much it shows (half the screen's width and height, world units). */
  setView(camera: THREE.Vector3, halfW: number, halfH: number): void {
    const r = camera.dot(RIGHT);
    const u = camera.dot(UP);
    const s = this.screen;
    s.r0 = r - halfW;
    s.r1 = r + halfW;
    s.u0 = u - halfH;
    s.u1 = u + halfH;
    const x = r * ACROSS_X.x + u * ACROSS_X.y;
    const xr = halfW * Math.abs(ACROSS_X.x) + halfH * Math.abs(ACROSS_X.y);
    s.x0 = x - xr;
    s.x1 = x + xr;
    const z = r * ACROSS_Z.x + u * ACROSS_Z.y;
    const zr = halfW * Math.abs(ACROSS_Z.x) + halfH * Math.abs(ACROSS_Z.y);
    s.z0 = z - zr;
    s.z1 = z + zr;
  }

  /**
   * Leaves a mesh out unless the box round it shows on screen. Exact for the
   * fixed camera, where three.js's own test passes long boxes that lie across
   * the screen's corners; costs four comparisons a frame.
   */
  private cull(mesh: THREE.Mesh, box: THREE.Box3): void {
    let r0 = Infinity;
    let r1 = -Infinity;
    let u0 = Infinity;
    let u1 = -Infinity;
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let k = 0; k < 8; k++) {
      position.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z);
      const r = position.dot(RIGHT);
      const u = position.dot(UP);
      const x = r * ACROSS_X.x + u * ACROSS_X.y;
      const z = r * ACROSS_Z.x + u * ACROSS_Z.y;
      r0 = Math.min(r0, r);
      r1 = Math.max(r1, r);
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    const s = this.screen;
    // Only touching the screen's edge (as the map's edge does, zoomed fully out over its middle) is not showing.
    const e = 0.02;
    mesh.intersectsFrustum = () => r1 > s.r0 + e && r0 < s.r1 - e && u1 > s.u0 + e && u0 < s.u1 - e
      && x1 > s.x0 + e && x0 < s.x1 - e && z1 > s.z0 + e && z0 < s.z1 - e;
  }

  private clear(): void {
    for (const mesh of this.lands) {
      mesh.geometry.dispose();
      this.group.remove(mesh);
    }
    for (const mesh of [...this.nearTrees, ...this.farTrees]) {
      mesh.dispose();
      this.group.remove(mesh);
    }
    this.lands = [];
    this.nearTrees = [];
    this.farTrees = [];
  }

  /** The land itself, cell by cell: a loose grid of large faces, cut into steps where it rises, lumpy with treetops in the deep south. */
  private layGround(land: BorderLand, blocks: Triangles[]): void {
    const s = land.seed;
    const color = new THREE.Color();
    const paint: Paint = (band, share, x, y, z, face, out) => {
      const tone = 0.94 + hash2(face, 1, s + 431) * 0.12;
      if (band === Band.Meadow || band === Band.Shade || band === Band.Lip) {
        land.meadow(x, z, y, color);
        if (band === Band.Shade) color.multiplyScalar(1 - 0.3 * share);
        else if (band === Band.Lip) color.lerp(LIP, 0.75 * (1 - share));
      } else if (band === Band.Scree) color.copy(SCREE).multiplyScalar(tone * 0.92);
      else if (band === Band.Rock) color.copy(ROCK).lerp(ROCK_LIGHT, hash2(face, 2, s + 433)).multiplyScalar(tone);
      else color.copy(TURF).multiplyScalar(tone);
      out[3] = color.r;
      out[4] = color.g;
      out[5] = color.b;
      out[6] = 0;
      out[7] = band === Band.Meadow ? 1 : 0;
    };
    /** A corner of the grid, moved about a little so no row of faces shows; on the map's edge it stays put. */
    const corner = (i: number, j: number): [number, number, number] => {
      let x = i * CELL;
      let z = j * CELL;
      const edge = x >= 0 && x <= MAP_W && z >= 0 && z <= MAP_H;
      if (!edge && x > -BORDER && z > -BORDER && x < MAP_W + BORDER && z < MAP_H + BORDER) {
        x += (hash2(i, j, s + 439) - 0.5) * CELL * 0.62;
        z += (hash2(i, j, s + 443) - 0.5) * CELL * 0.62;
      }
      return [x, z, x < 0 || z < 0 ? land.rise(x, z) : 0];
    };
    const at = [0, 1, 2, 3, 4].map(() => new Float64Array(8));
    const cols = (MAP_W + 2 * BORDER) / CELL;
    const rows = (MAP_H + 2 * BORDER) / CELL;
    const first = -BORDER / CELL;
    for (let j = first; j < first + rows; j++) {
      for (let i = first; i < first + cols; i++) {
        if (i >= 0 && j >= 0 && i < MAP_W / CELL && j < MAP_H / CELL) continue;
        const out = blocks[blockOf((i + 0.5) * CELL, (j + 0.5) * CELL)]!;
        const a = corner(i, j);
        const b = corner(i, j + 1);
        const c = corner(i + 1, j);
        const d = corner(i + 1, j + 1);
        const face = (j + 500) * 4000 + i * 4;
        const high = Math.max(a[2], b[2], c[2], d[2]) > 1;
        // The land runs on a little way under the sea; under a cliff it stops short of the rock (see `raiseCliffs`).
        const inland = [a, b, c, d].map((p) => land.inland(p[0], p[1]));
        if (Math.max(...inland) < (high ? CLIFF_BACK : -2)) continue;
        if (high && Math.min(...inland) < CLIFF_BACK) {
          const at = (p: [number, number, number], k: number): Corner => [p[0], p[1], p[2], inland[k]! - CLIFF_BACK];
          for (const [k, tri] of [[at(a, 0), at(b, 1), at(c, 2)], [at(c, 2), at(b, 1), at(d, 3)]].entries()) {
            const cut = keepInland(tri);
            for (let n = 1; n + 1 < cut.length; n++) addStepped(out, [cut[0]!, cut[n]!, cut[n + 1]!], face + k, paint);
          }
          continue;
        }
        if (high) {
          if (hash2(i, j, s + 449) < 0.5) {
            addStepped(out, [a, b, c], face, paint);
            addStepped(out, [c, b, d], face + 1, paint);
          } else {
            addStepped(out, [a, b, d], face, paint);
            addStepped(out, [a, d, c], face + 1, paint);
          }
          continue;
        }
        let top = 0;
        for (const [k, p] of [a, b, d, c].entries()) {
          const q = at[k]!;
          q[0] = p[0];
          q[1] = land.height(p[0], p[1]) * 0.78;
          q[2] = p[1];
          top = Math.max(top, q[1]);
          land.meadow(p[0], p[1], 0, color);
          q[3] = color.r;
          q[4] = color.g;
          q[5] = color.b;
          q[6] = 0;
          q[7] = 1;
        }
        if (top < 0.05) {
          out.add(at[0]!, at[1]!, at[3]!);
          out.add(at[3]!, at[1]!, at[2]!);
          continue;
        }
        // Under the canopy: a dark floor, and on it one broad round treetop.
        const crown = CANOPY[Math.floor(hash2(i, j, s + 457) * CANOPY.length)]!;
        for (let k = 0; k < 4; k++) {
          const p = at[k]!;
          color.setRGB(p[3]!, p[4]!, p[5]!).multiplyScalar(1 - 0.35 * Math.min(1, p[1]! / 0.7));
          p[1]! *= 0.5;
          p[3] = color.r;
          p[4] = color.g;
          p[5] = color.b;
          p[7] = 0;
        }
        out.add(at[0]!, at[1]!, at[3]!);
        out.add(at[3]!, at[1]!, at[2]!);
        const height = top * (1.5 + hash2(i, j, s + 467) * 0.6);
        if (height < 0.9) continue;
        const cx = (i + 0.5 + (hash2(i, j, s + 461) - 0.5) * 0.7) * CELL;
        const cz = (j + 0.5 + (hash2(i, j, s + 463) - 0.5) * 0.7) * CELL;
        const wide = 1.15 + hash2(i, j, s + 469) * 0.45;
        const spin = hash2(i, j, s + 471);
        /** A point of the treetop: ring 0 round its foot, 1 round its shoulder, 2 the top. */
        const leaf = (ring: number, k: number, q: Float64Array): void => {
          const a = ((k + spin + ring * 0.5) / 6) * Math.PI * 2;
          const r = ring === 0 ? wide : ring === 1 ? wide * 0.72 : 0;
          q[0] = cx + Math.cos(a) * r;
          q[1] = height * (ring === 0 ? 0.3 : ring === 1 ? 0.8 : 1);
          q[2] = cz + Math.sin(a) * r;
          color.copy(crown).lerp(CANOPY_LIGHT, ring * 0.24).multiplyScalar(ring === 0 ? 0.72 : 1);
          q[3] = color.r;
          q[4] = color.g;
          q[5] = color.b;
          q[6] = -0.4;
          q[7] = 0;
        };
        for (let k = 0; k < 6; k++) {
          leaf(0, k, at[0]!);
          leaf(0, k + 1, at[1]!);
          leaf(1, k, at[2]!);
          leaf(1, k + 1, at[3]!);
          leaf(2, 0, at[4]!);
          out.add(at[0]!, at[2]!, at[1]!);
          out.add(at[1]!, at[2]!, at[3]!);
          out.add(at[2]!, at[4]!, at[3]!);
        }
      }
    }
  }

  /** The snow peaks along the back of the high ground. */
  private raisePeaks(peaks: readonly Peak[], blocks: Triangles[]): void {
    const color = new THREE.Color();
    for (const peak of peaks) {
      const seed = Math.round(peak.roll * 9973);
      addPeak(blocks[blockOf(peak.x, peak.z)]!, peak, (face, share, out) => {
        color.copy(PEAK).lerp(PEAK_LIGHT, hash2(face, seed, 5)).multiplyScalar(0.96 + hash2(face, seed, 9) * 0.1);
        // The foot takes a little of the grass it stands in.
        color.lerp(TURF, 0.3 * (1 - smooth(0.05, 0.3, share)));
        out[3] = color.r;
        out[4] = color.g;
        out[5] = color.b;
      });
    }
  }

  /**
   * The cliffs where the high ground meets the sea: a ribbon of rock along the
   * shore, as high as the land behind it, in uneven buttresses, with turf over
   * its edge like the walls inland and dark wet rock at the waterline.
   */
  private raiseCliffs(land: BorderLand, blocks: Triangles[]): void {
    const s = land.seed;
    interface Post { x: number; z: number; nx: number; nz: number; h: number }
    const posts: Post[] = [];
    for (let k = 0, z = 1.2; z > -BORDER - 6; k++, z -= 1.25 + hash2(k, 3, s + 683) * 0.7) {
      const slope = land.shore(z + 0.8) - land.shore(z - 0.8);
      const length = Math.hypot(1.6, slope);
      // Seaward: across the shore line.
      const nx = 1.6 / length;
      const nz = -slope / length;
      const x = land.shore(z);
      let h = 0;
      for (const d of [-1, -0.4, 0.4, 1]) h = Math.max(h, stepHeight(land.rise(x - nx * 1.4 + nz * d, z - nz * 1.4 - nx * d)));
      posts.push({ x, z, nx, nz, h });
    }
    const color = new THREE.Color();
    const points = Array.from({ length: 2 }, () => Array.from({ length: 7 }, () => new Float64Array(8)));
    /** The points down the cliff at a post, from under the turf behind it to below the water. */
    const profile = (p: Post, k: number, to: Float64Array[]): void => {
      const j = (salt: number): number => hash2(k, salt, s + 691) - 0.5;
      const bulge = 0.35 * j(1) + (k % 2 ? 0.16 : -0.12);
      const at = [
        [-1.75, p.h - 0.5], [-1.2, p.h + 0.05], [-0.72 + bulge * 0.5, p.h + 0.03], [-0.66 + bulge * 0.5, p.h * 0.88 - 0.06],
        [-0.36 + bulge + j(2) * 0.3, p.h * (0.5 + j(3) * 0.16)], [0.1 + bulge + j(4) * 0.3, 0.3], [0.3 + bulge, -0.5],
      ] as const;
      for (let i = 0; i < at.length; i++) {
        const q = to[i]!;
        q[0] = p.x + p.nx * at[i]![0];
        q[1] = at[i]![1];
        q[2] = p.z + p.nz * at[i]![0];
        q[6] = 0;
        q[7] = 0;
      }
    };
    for (let k = 0; k + 1 < posts.length; k++) {
      const a = posts[k]!;
      const b = posts[k + 1]!;
      if (Math.max(a.h, b.h) < 0.4) continue;
      const out = blocks[blockOf(a.x, a.z)]!;
      profile(a, k, points[0]!);
      profile(b, k + 1, points[1]!);
      for (let i = 0; i < 6; i++) {
        const tone = 0.93 + hash2(k, i, s + 701) * 0.14;
        if (i < 2) {
          land.meadow(a.x - a.nx, a.z - a.nz, a.h, color);
          if (i === 1) color.lerp(LIP, 0.6);
        } else if (i === 2) color.copy(TURF).multiplyScalar(tone);
        else if (i === 5) color.copy(WET_ROCK).multiplyScalar(tone);
        else color.copy(ROCK).lerp(ROCK_LIGHT, i === 3 ? 0.4 + hash2(k, i, s + 703) * 0.6 : hash2(k, i, s + 703) * 0.4).multiplyScalar(tone);
        const [p, q, r, t] = [points[0]![i]!, points[0]![i + 1]!, points[1]![i]!, points[1]![i + 1]!];
        for (const v of [p, q, r, t]) {
          v[3] = color.r;
          v[4] = color.g;
          v[5] = color.b;
        }
        if (k % 2) {
          out.add(p, q, r);
          out.add(r, q, t);
        } else {
          out.add(p, q, t);
          out.add(p, t, r);
        }
      }
    }
  }

  /** The road west: a track of packed earth on from where the valley's road ends, out through the pass. */
  private layRoad(land: BorderLand, blocks: Triangles[]): void {
    const dirt = new THREE.Color();
    for (let k = 0; k < BORDER; k++) {
      const za = land.roadZ(-k);
      const zb = land.roadZ(-k - 1);
      const out = blocks[blockOf(-k - 0.5, za)]!;
      dirt.copy(DIRT).lerp(DIRT_DARK, hash2(k, 0, land.seed + 271) * 0.5);
      for (const [x, z] of [[-k, za - 0.5], [-k - 1, zb - 0.5], [-k - 1, zb + 0.5], [-k, za - 0.5], [-k - 1, zb + 0.5], [-k, za + 0.5]] as const) {
        out.vertex(x, 0.015, z, 0, 1, 0, dirt.r, dirt.g, dirt.b);
      }
    }
  }

  /** Decides what stands where, from the seed: trees, and things that never move. */
  private place(land: BorderLand, peaks: readonly Peak[]): { props: Placed[]; trees: Placed[] } {
    const s = land.seed;
    const has = (key: string): boolean => this.models.has(key);
    const props: Placed[] = [];
    const trees: Placed[] = [];
    const tree = (key: string, x: number, y: number, z: number, i: number, j: number, grow = 1): void => {
      if (!has(key)) return;
      // Quarter turns only: the trees' lighter models are made for those (see visible.ts).
      const turn = Math.floor(hash2(i, j, s + 71) * 4) * (Math.PI / 2);
      trees.push({ key, x, y, z, turn, scale: (0.85 + hash2(i, j, s + 97) * 0.3) * grow });
    };
    const prop = (key: string, x: number, y: number, z: number, turn: number, size: number, sink = 0): void => {
      if (has(key)) props.push({ key, x, y: y - sink, z, turn, scale: size });
    };
    const pick = (keys: readonly string[], roll: number): string => keys[Math.floor(roll * keys.length) % keys.length]!;

    for (let j = -BORDER; j < MAP_H + BORDER; j++) {
      for (let i = -BORDER; i < MAP_W + BORDER; i++) {
        if (i >= 0 && j >= 0 && i < MAP_W && j < MAP_H) continue;
        const x = i + 0.5 + (hash2(i, j, s + 13) - 0.5) * 0.4;
        const z = j + 0.5 + (hash2(i, j, s + 17) - 0.5) * 0.4;
        if (land.distance(x, z) < 1) continue;
        const inland = land.inland(x, z);
        if (inland < 1.6) continue;
        const roll = hash2(i, j, s + 23);
        const turn = hash2(i, j, s + 47) * 6.3;
        const river = land.riverDistance(x, z);
        if (river < RIVER_HALF + 0.4) continue;
        if (river < RIVER_HALF + 1.3) {
          if (roll < 0.3) prop('river_reeds', x, 0, z, turn, 0.8 + roll);
          continue;
        }
        if (x < 0 && Math.abs(z - land.roadZ(x)) < 1.8) continue;
        const side = land.sideAt(x + (hash2(i, j, s + 29) - 0.5) * 8, z + (hash2(i, j, s + 31) - 0.5) * 8);
        if ((x < 0 || z < 0) && (side === NORTH || side === WEST || land.sea)) {
          // The high ground: pines in groves on the meadows between the walls, thinning out upwards; a few stones.
          const rise = land.rise(x, z);
          if (!onTread(rise) || river < RIVER_HALF + 2.5 || land.distance(x, z) > 20) continue;
          // The lighthouse stands clear, and nothing leans over a cliff.
          if (inland < 2.6 || Math.hypot(x - LAMP.x, z - LAMP.z) < 3) continue;
          // Nor does anything grow out of a mountain's side.
          if (peaks.some((p) => Math.hypot(x - p.x, z - p.z) < p.radius * 0.95)) continue;
          const y = stepHeight(rise);
          const grove = smooth(0.5, 0.72, smoothNoise(x, z, 6, s + 71));
          const kind = PINES[Math.floor(hash2(Math.floor((x + BORDER) / CHUNK), Math.floor((z + BORDER) / CHUNK), s + 73) * PINES.length)]!;
          if (roll < (0.035 + 0.34 * grove) * (1 - 0.6 * smooth(2, 5, y))) tree(kind, x, y, z, i, j, 1.1);
          else if (roll > 0.992) prop(pick(['outcrop_far', 'outcrop_2_far', 'outcrop_3_far'], hash2(i, j, s + 43)), x, y, z, turn, 0.8 + hash2(i, j, s + 53) * 0.5, 0.1);
          else if (roll > 0.966) prop(pick(['rock_far', 'rock_2_far', 'rock_3_far'], hash2(i, j, s + 43)), x, y, z, turn, 0.9 + hash2(i, j, s + 53) * 0.8, 0.05);
        } else if (side === SOUTH) {
          // The deep wood: single trees near the edge, a canopy drawn as ground further out.
          const out = z - MAP_H;
          if (out < 1.4 || river < RIVER_HALF + 2.5) continue;
          if (out < 10) {
            const thick = 0.12 + 0.42 * smooth(1.4, 5, out);
            if (roll < thick) tree(pick(SOUTH_TREES, smoothNoise(x, z, 6, s + 79) * 0.99), x, 0, z, i, j);
            else if (roll > 0.96) prop('bush_far', x, 0, z, turn, 0.9);
          } else if (roll < 0.05 && out < 40) tree(pick(PINES, hash2(i, j, s + 41)), x, Math.max(0, land.height(x, z) - 0.9), z, i, j, 1.3);
        } else if (side === EAST) {
          if (x - MAP_W < 2.6) continue;
          const grove = smooth(0.6, 0.75, smoothNoise(x, z, 7, s + 83));
          if (roll < 0.025 + 0.3 * grove) tree(pick(EAST_TREES, hash2(i, j, s + 41)), x, 0, z, i, j);
          else if (roll > 0.994) prop('rock_far', x, 0, z, turn, 0.9);
          else if (roll > 0.975) prop('bush_far', x, 0, z, turn, 1);
        }
      }
    }
    if (land.sea) prop('lighthouse', LAMP.x, land.height(LAMP.x, LAMP.z), LAMP.z, 0, LAMP.size);
    prop(ROAD_SIGN, -1.6, 0, ROAD_Y - 0.4, 0, 1);
    for (const [k, [x, z, size]] of land.stacks().entries()) prop(pick(['outcrop_far', 'outcrop_2_far', 'outcrop_3_far'], hash2(k, 5, s + 673)), x, 0, z, k * 1.7, size, 0.25);
    return { props, trees };
  }

  /** Lays the models that never move into the land's own meshes. */
  private layProps(placed: Placed[], blocks: Triangles[]): void {
    const normal = new THREE.Matrix3();
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (const p of placed) {
      const out = blocks[blockOf(p.x, p.z)]!;
      const g = this.models.get(p.key);
      const pos = g.getAttribute('position');
      const nor = g.getAttribute('normal');
      const col = g.getAttribute('color');
      quaternion.setFromAxisAngle(Y_AXIS, p.turn);
      matrix.compose(position.set(p.x, p.y, p.z), quaternion, scale.setScalar(p.scale));
      normal.getNormalMatrix(matrix);
      for (let k = 0; k < pos.count; k++) {
        v.fromBufferAttribute(pos, k).applyMatrix4(matrix);
        n.fromBufferAttribute(nor, k).applyMatrix3(normal).normalize();
        out.vertex(v.x, v.y, v.z, n.x, n.y, n.z, col ? col.getX(k) : 1, col ? col.getY(k) : 1, col ? col.getZ(k) : 1, p.key === 'lighthouse' ? NO_SNOW_LINE : 0);
      }
    }
  }

  /** One mesh for each block that has anything in it. */
  private buildLand(blocks: readonly Triangles[]): void {
    for (const block of blocks) {
      if (block.count === 0) continue;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(block.take(0, 3), 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(block.take(3, 3), 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(block.take(6, 3), 3));
      geometry.setAttribute('aLand', new THREE.BufferAttribute(block.take(9, 2), 2));
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, this.ground);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.cull(mesh, geometry.boundingBox!);
      this.lands.push(mesh);
      this.group.add(mesh);
    }
  }

  /** Instanced trees: per model, one mesh per chunk of `size` tiles, drawn as `shape` gives. */
  private buildTrees(placed: readonly Placed[], size: number, into: THREE.InstancedMesh[], shape: (key: string) => THREE.BufferGeometry): void {
    const groups = new Map<string, Placed[]>();
    for (const p of placed) {
      const chunk = Math.floor((p.z + BORDER) / size) * 1000 + Math.floor((p.x + BORDER) / size);
      const id = `${p.key}|${chunk}`;
      let list = groups.get(id);
      if (!list) groups.set(id, (list = []));
      list.push(p);
    }
    for (const [id, list] of groups) {
      const key = id.split('|')[0]!;
      const mesh = new THREE.InstancedMesh(shape(key), this.swaying, list.length);
      const box = new THREE.Box3();
      const model = this.models.get(key);
      if (!model.boundingBox) model.computeBoundingBox();
      const lean = model.boundingBox!.max.y * 0.15;
      for (let k = 0; k < list.length; k++) {
        const p = list[k]!;
        quaternion.setFromAxisAngle(Y_AXIS, p.turn);
        matrix.compose(position.set(p.x, p.y, p.z), quaternion, scale.setScalar(p.scale));
        mesh.setMatrixAt(k, matrix);
        const r = 0.8 * p.scale + lean;
        box.expandByPoint(position.set(p.x - r, p.y - 0.1, p.z - r));
        box.expandByPoint(position.set(p.x + r, p.y + model.boundingBox!.max.y * p.scale + 0.2, p.z + r));
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.cull(mesh, box);
      into.push(mesh);
      this.group.add(mesh);
    }
  }
}
