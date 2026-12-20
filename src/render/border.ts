// The land beyond the map's edge. Not part of the game: nothing is built,
// bought or tapped there. It is only there so the camera can bring the map's
// edges and corners to the middle of the screen (see view.ts) and the world
// seems to go on: in the north hills rising into high fells, in the east river
// meadows rolling away, in the south deep forest, in the west the road winding
// off between farms; the river runs on out of the hills and into the woods.
//
// All of it is drawn with the valley's own materials, so it takes the light
// of the hour, the weather and the seasons with the rest, and fades into the
// distance with it (see wild.ts). It is built once for a village's seed, in
// blocks that are each left out when off screen (tested exactly against the
// fixed camera, see `Border.cull`):
// - the ground: a low-poly height field, one draw per block;
// - things that never move (rocks, reeds, the road, and the art's distant
//   mountains, ridges, cliffs, fields and farms when the pack has them):
//   merged into one draw per block;
// - trees: instanced and swaying like the valley's, one draw per model per
//   chunk, with their far models when zoomed far out.
// None of it casts a shadow, and nothing here runs per frame but the tests of
// what is on screen.

import * as THREE from 'three';
import { MAP_H, MAP_W } from '../sim/defs';
import { RIVER_HALF, ROAD_Y, hash2, riverCentre, riverTile, smoothNoise } from '../sim/state';
import { groundAt } from './ground';
import type { ModelLibrary } from './models';
import { borderReach } from './view';

/**
 * Tiles of scenery past each edge of the map: as far as the screen can reach
 * past an edge (see `borderReach`), and a little more for what a menu hides.
 */
export const BORDER = Math.ceil(borderReach(MAP_W, MAP_H)) + 8;

/** Tiles along a side of a chunk of border trees. */
const CHUNK = 24;
const CHUNKS = Math.ceil((Math.max(MAP_W, MAP_H) + 2 * BORDER) / CHUNK);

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
const HEATH = c(0x9ea46c);
const STONY = c(0xb0a58c);
const FELL_GRASS = c(0x87a85a);
const ROCK = c(0x8d8a92);
const ROCK_LIGHT = c(0xaaa7ab);
const SNOW = c(0xf3f6f8);
const MEADOW = c(0x6db44c);
const MEADOW_DRY = c(0xa9cf62);
const FOREST_FLOOR = c(0x4f8a3a);
const CANOPY_DARK = c(0x2f6b30);
const CANOPY = c(0x4d8f3a);
const CANOPY_LIGHT = c(0x6fa748);
const ROADSIDE = c(0xa6c862);
const HEDGE = c(0x4f7f3a);
const FIELDS = [c(0xd9b54e), c(0x7fae46), c(0xa77a4b), c(0xb7c65a), c(0x8fbf55), c(0xe2c766)];
const BED = c(0x4f8fb4);
const DIRT = c(0xc9a46a);
const DIRT_DARK = c(0xb08c58);

/** The art's distant scenery, used when the pack has it (see BORDER_MODELS in pack.ts). */
const MOUNTAINS = ['border_mountain', 'border_mountain_2', 'border_mountain_3'];
const RIDGES = ['border_ridge', 'border_ridge_2', 'border_ridge_3'];
const CLIFFS = ['border_cliff', 'border_cliff_2', 'border_cliff_3'];
const FARMLAND = ['far_farmland', 'far_farmland_2', 'far_farmland_3'];
const FARMHOUSES = ['far_farmhouse', 'far_farmhouse_2', 'far_farmhouse_3'];
const ROAD_SIGN = 'road_sign_west';

/** Trees of each side: the fells' pines, river birches and oaks, the deep wood's mix, orchards and hedgerow oaks. */
const SIDE_TREES: readonly (readonly string[])[] = [
  ['tree_pine', 'tree_pine_2'],
  ['tree_birch', 'tree_oak'],
  ['tree_oak', 'tree_pine', 'tree_oak_2'],
  ['tree_oak_2', 'tree_apple'],
];

/**
 * The shape and colour of the land past the edge, for one seed. Points are in
 * tiles, as on the map (x across, z down); anything inside the map is flat.
 */
export class BorderLand {
  private weights = [0, 0, 0, 0];
  private roadPhase: number;
  private tmp = new THREE.Color();
  private mix = new THREE.Color();

  /** `peaks`: the height field makes its own high peaks (when the art's mountains are not there to stand on it). */
  constructor(readonly seed: number, readonly peaks: boolean) {
    this.roadPhase = hash2(seed, 3, 811) * Math.PI * 2;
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

  /** How far a point is from the river's middle, where the river runs (past the north and south edges). */
  riverDistance(x: number, z: number): number {
    if (z >= 0 && z <= MAP_H) return Infinity;
    return Math.abs(x - riverCentre(z, this.seed));
  }

  height(x: number, z: number): number {
    if (x >= 0 && z >= 0 && x <= MAP_W && z <= MAP_H) return 0;
    this.sides(x, z);
    const w = this.weights;
    let h = 0;
    if (w[NORTH]! > 0) h += w[NORTH]! * this.north(x, z);
    if (w[EAST]! > 0) h += w[EAST]! * this.east(x, z);
    if (w[SOUTH]! > 0) h += w[SOUTH]! * this.south(x, z);
    if (w[WEST]! > 0) h += w[WEST]! * this.west(x, z);
    // The river runs level through whatever it crosses, in a valley of its own.
    const river = this.riverDistance(x, z);
    if (river < 12) h *= smooth(RIVER_HALF + 0.7, RIVER_HALF + (z < 0 ? 7 : 4), river);
    return h;
  }

  private north(x: number, z: number): number {
    // Hills from the edge, rising into fells and, far off, peaks. Anything
    // north of the map shows further up the screen the taller it is, so it
    // never hides the map, however high.
    const out = -z;
    const s = this.seed;
    const mass = smoothNoise(x, z, 12, s + 401);
    const crest = 1 - Math.abs(2 * smoothNoise(x, z, 5, s + 409) - 1);
    const fine = smoothNoise(x, z, 2.3, s + 419);
    const hills = smooth(1.5, 12, out) * (0.6 + 2.2 * fine);
    const fells = smooth(4, 22, out) * (mass * 7 + crest * crest * 4);
    const peaks = this.peaks ? smooth(18, 46, out) * crest * crest * mass * 16 : 0;
    return hills + fells + peaks;
  }

  private east(x: number, z: number): number {
    const out = x - MAP_W;
    const n = smoothNoise(x, z, 14, this.seed + 601);
    return smooth(12, 44, out) * (0.2 + 4.2 * n * n);
  }

  private south(x: number, z: number): number {
    const out = z - MAP_H;
    const s = this.seed;
    // Crowns: a lump at every corner, so the faceted canopy reads as treetops from afar.
    const crowns = 1.5 + 0.8 * smoothNoise(x, z, 2.2, s + 503) + 0.5 * smoothNoise(x, z, 6, s + 509) + (hash2(Math.round(x), Math.round(z), s + 511) - 0.5) * 0.9;
    const canopy = smooth(6.5, 10, out) * crowns;
    // Never taller than its distance from the edge, so it hides none of the map.
    return Math.min(canopy, Math.max(0, out - 4) * 0.8);
  }

  private west(x: number, z: number): number {
    const out = -x;
    // Flat farmland, with low hills on the horizon.
    return smooth(40, 56, out) * 3.5 * smoothNoise(x, z, 11, this.seed + 701);
  }

  /** True on the canopy of the deep wood (drawn as ground far out, where single trees would cost too much). */
  canopy(x: number, z: number): boolean {
    return z > MAP_H + 7 && this.sideAt(x, z) === SOUTH;
  }

  /**
   * Colour of the ground at a point of height `h` and steepness `slope`
   * (rise per tile), into `out`. At the map's edge it is the valley's own
   * ground (see groundAt), turning to each side's land within a few tiles.
   */
  color(x: number, z: number, h: number, slope: number, out: THREE.Color): void {
    groundAt(x, z, this.seed, out);
    const d = this.sides(x, z);
    const w = this.weights;
    const weights = [w[0]!, w[1]!, w[2]!, w[3]!];
    let r = 0;
    let g = 0;
    let b = 0;
    const tmp = this.tmp;
    for (let side = 0; side < 4; side++) {
      const share = weights[side]!;
      if (share <= 0) continue;
      if (side === NORTH) this.northColor(x, z, h, slope, tmp);
      else if (side === EAST) this.eastColor(x, z, h, tmp);
      else if (side === SOUTH) this.southColor(x, z, h, tmp);
      else this.westColor(x, z, tmp);
      r += tmp.r * share;
      g += tmp.g * share;
      b += tmp.b * share;
    }
    this.mix.setRGB(r, g, b);
    out.lerp(this.mix, smooth(0, 6, d));
    // The river's bed, seen through the water drawn over it.
    if (this.riverDistance(x, z) < RIVER_HALF + 1.5) {
      const xi = Math.floor(x);
      const zi = Math.floor(z);
      const wet = Number(riverTile(xi - 1, zi - 1, this.seed)) + Number(riverTile(xi, zi - 1, this.seed))
        + Number(riverTile(xi - 1, zi, this.seed)) + Number(riverTile(xi, zi, this.seed));
      out.lerp(BED, Math.min(1, (wet / 4) * 1.5));
    }
  }

  private northColor(x: number, z: number, h: number, slope: number, out: THREE.Color): void {
    const s = this.seed;
    out.copy(HEATH).lerp(STONY, Math.max(0, smoothNoise(x, z, 3.5, s + 151) - 0.35) * 1.6);
    // Grass on the gentle slopes, bare rock on the steep ones and high up, snow on top.
    out.lerp(FELL_GRASS, smooth(0.3, 1.5, h) * 0.75 * (1 - smooth(0.5, 1.2, slope)));
    const rock = smooth(1.5, 5, h) * smooth(0.45, 1.1, slope) + smooth(6, 10, h) * 0.7;
    out.lerp(this.mix.copy(ROCK).lerp(ROCK_LIGHT, smoothNoise(x, z, 2, s + 431)), Math.min(1, rock));
    const line = 9 + 3 * smoothNoise(x, z, 5, s + 433);
    out.lerp(SNOW, smooth(line, line + 1.2, h) * (1 - smooth(1.2, 2, slope)));
  }

  private eastColor(x: number, z: number, h: number, out: THREE.Color): void {
    const s = this.seed;
    out.copy(MEADOW).lerp(MEADOW_DRY, smooth(0.45, 0.75, smoothNoise(x, z, 6, s + 611)) * 0.8);
    out.multiplyScalar(1 - 0.06 * h * 0.25 + (smoothNoise(x, z, 2.4, s + 613) - 0.5) * 0.08);
  }

  private southColor(x: number, z: number, h: number, out: THREE.Color): void {
    const s = this.seed;
    out.copy(FOREST_FLOOR);
    if (h <= 0.05) return;
    // The canopy: dark under the crowns, lit on their tops.
    const n = smoothNoise(x, z, 1.7, s + 521);
    this.mix.copy(CANOPY_DARK).lerp(CANOPY, n).lerp(CANOPY_LIGHT, smooth(1.9, 2.8, h) * 0.6);
    out.lerp(this.mix, smooth(0.05, 0.8, h));
  }

  private westColor(x: number, z: number, out: THREE.Color): void {
    const s = this.seed;
    const away = -x;
    out.copy(ROADSIDE);
    if (away < 7) return;
    // A patchwork of fields with hedges between them, rows of them staggered.
    const row = Math.floor((z + 1000) / 5.5);
    const fx = (x + 1000) / 7.5 + hash2(row, 0, s + 707);
    const col = Math.floor(fx);
    const edge = Math.min(fx - col, col + 1 - fx) * 7.5;
    const fz = (z + 1000) / 5.5;
    const edgeZ = Math.min(fz - row, row + 1 - fz) * 5.5;
    const field = FIELDS[Math.floor(hash2(col, row, s + 711) * FIELDS.length)]!;
    this.mix.copy(field).lerp(HEDGE, 1 - smooth(0.35, 1.1, Math.min(edge, edgeZ)));
    out.lerp(this.mix, smooth(7, 12, away));
  }
}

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

/** The border trees of one model in one chunk, and the model drawn up close and zoomed far out. */
interface TreeMesh {
  mesh: THREE.InstancedMesh;
  near: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
}

export class Border {
  private group = new THREE.Group();
  private ground: THREE.Mesh[] = [];
  private props: THREE.Mesh[] = [];
  private trees: TreeMesh[] = [];
  private seed: number | null = null;
  private far = false;
  /** The screen: along RIGHT and UP, and along ACROSS_X and ACROSS_Z. What shows is left in, all else out (see `cull`). */
  private screen = { r0: 0, r1: 0, u0: 0, u1: 0, x0: 0, x1: 0, z0: 0, z1: 0 };
  /** The ground's own material: the valley's, with faceted shading for the hills. */
  readonly groundMaterial: THREE.MeshLambertMaterial;
  /** Triangles in what was built, for the record. */
  triangles = { ground: 0, props: 0, trees: 0 };

  /**
   * `apply` gives a material the valley's look (see WildLand.apply); `still`
   * draws what never moves, `swaying` the trees.
   */
  constructor(
    scene: THREE.Scene, private models: ModelLibrary,
    apply: (material: THREE.MeshLambertMaterial) => THREE.MeshLambertMaterial,
    private still: THREE.Material, private swaying: THREE.Material,
  ) {
    this.groundMaterial = apply(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    this.group.matrixAutoUpdate = false;
    scene.add(this.group);
  }

  /** Builds the scenery for a village's seed. Does nothing when it is already built for it. */
  build(seed: number): void {
    if (seed === this.seed) return;
    this.seed = seed;
    this.clear();
    const has = (key: string): boolean => this.models.has(key);
    const land = new BorderLand(seed, !MOUNTAINS.some(has));
    const heights = this.heightGrid(land);
    this.buildGround(land, heights);
    const { props, trees } = this.place(land, heights);
    this.buildProps(land, props, heights);
    this.buildTrees(trees);
    this.setFar(this.far, true);
  }

  /** Draws the trees with their far models (zoomed far out), or as on screen up close. */
  setFar(far: boolean, force = false): void {
    if (far === this.far && !force) return;
    this.far = far;
    for (const t of this.trees) t.mesh.geometry = far ? t.far : t.near;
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
    for (const mesh of [...this.ground, ...this.props]) {
      mesh.geometry.dispose();
      this.group.remove(mesh);
    }
    for (const t of this.trees) {
      t.mesh.dispose();
      this.group.remove(t.mesh);
    }
    this.ground = [];
    this.props = [];
    this.trees = [];
    this.triangles = { ground: 0, props: 0, trees: 0 };
  }

  /** Height at every tile corner of the map and its border, row by row from (-BORDER, -BORDER). */
  private heightGrid(land: BorderLand): Float32Array {
    const W = MAP_W + 2 * BORDER + 1;
    const H = MAP_H + 2 * BORDER + 1;
    const out = new Float32Array(W * H);
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) out[j * W + i] = land.height(i - BORDER, j - BORDER);
    }
    return out;
  }

  /** Height between tile corners, from the grid. */
  private heightAt(heights: Float32Array, x: number, z: number): number {
    const W = MAP_W + 2 * BORDER + 1;
    const gx = Math.min(W - 1.001, Math.max(0, x + BORDER));
    const gz = Math.min(MAP_H + 2 * BORDER - 0.001, Math.max(0, z + BORDER));
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    const a = heights[j * W + i]!;
    const b = heights[j * W + i + 1]!;
    const c2 = heights[(j + 1) * W + i]!;
    const d = heights[(j + 1) * W + i + 1]!;
    return (a * (1 - fx) + b * fx) * (1 - fz) + (c2 * (1 - fx) + d * fx) * fz;
  }

  private buildGround(land: BorderLand, heights: Float32Array): void {
    const W = MAP_W + 2 * BORDER + 1;
    const color = new THREE.Color();
    const outside = (x: number, z: number): boolean => x < 0 || z < 0 || x >= MAP_W || z >= MAP_H;
    for (let block = 0; block < BLOCKS * BLOCKS; block++) {
      const x0 = CUTS_X[block % BLOCKS]!;
      const x1 = CUTS_X[(block % BLOCKS) + 1]!;
      const z0 = CUTS_Z[Math.floor(block / BLOCKS)]!;
      const z1 = CUTS_Z[Math.floor(block / BLOCKS) + 1]!;
      const cols = x1 - x0 + 1;
      const rows = z1 - z0 + 1;
      // Only the tiles past the map: the map draws its own ground.
      let quads = 0;
      for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) if (outside(x, z)) quads++;
      if (quads === 0) continue;
      const positions = new Float32Array(cols * rows * 3);
      const colors = new Float32Array(cols * rows * 3);
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const x = x0 + i;
          const z = z0 + j;
          const g = (z + BORDER) * W + (x + BORDER);
          const h = heights[g]!;
          const east = heights[g + (x + BORDER < W - 1 ? 1 : 0)]!;
          const west = heights[g - (x + BORDER > 0 ? 1 : 0)]!;
          const south = heights[Math.min(heights.length - 1, g + W)]!;
          const north = heights[Math.max(0, g - W)]!;
          land.color(x, z, h, Math.hypot((east - west) / 2, (south - north) / 2), color);
          // A little light on crests and shade in hollows, so the shape of the land reads from afar.
          color.multiplyScalar(Math.min(1.18, Math.max(0.78, 1 + (h - (east + west + south + north) / 4) * 0.35)));
          const o = (j * cols + i) * 3;
          positions[o] = x;
          positions[o + 1] = h;
          positions[o + 2] = z;
          colors[o] = color.r;
          colors[o + 1] = color.g;
          colors[o + 2] = color.b;
        }
      }
      const index = new Uint32Array(quads * 6);
      let k = 0;
      for (let j = 0; j < rows - 1; j++) {
        for (let i = 0; i < cols - 1; i++) {
          if (!outside(x0 + i, z0 + j)) continue;
          const v = j * cols + i;
          // Split each quad along the diagonal that follows the land best.
          const a = positions[v * 3 + 1]!;
          const b = positions[(v + 1) * 3 + 1]!;
          const c2 = positions[(v + cols) * 3 + 1]!;
          const d = positions[(v + cols + 1) * 3 + 1]!;
          if (Math.abs(a - d) < Math.abs(b - c2)) {
            index.set([v, v + cols + 1, v + 1, v, v + cols, v + cols + 1], k);
          } else {
            index.set([v, v + cols, v + 1, v + 1, v + cols, v + cols + 1], k);
          }
          k += 6;
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geometry.setIndex(new THREE.BufferAttribute(index, 1));
      // Shading is faceted (from the triangles); these only say how much each
      // point faces up, for rain, frost and snow lying on it (see sky.ts).
      geometry.computeVertexNormals();
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      this.triangles.ground += index.length / 3;
      const mesh = new THREE.Mesh(geometry, this.groundMaterial);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.cull(mesh, geometry.boundingBox!);
      this.ground.push(mesh);
      this.group.add(mesh);
    }
  }

  /** Decides what stands where, from the seed: trees, and things that never move. */
  private place(land: BorderLand, heights: Float32Array): { props: Placed[]; trees: Placed[] } {
    const s = land.seed;
    const has = (key: string): boolean => this.models.has(key);
    const props: Placed[] = [];
    const trees: Placed[] = [];
    const ground = (x: number, z: number): number => this.heightAt(heights, x, z);
    const tree = (key: string, x: number, z: number, i: number, j: number, sink = 0): void => {
      if (!has(key)) return;
      // Quarter turns only: the trees' lighter models are made for those (see visible.ts).
      const turn = Math.floor(hash2(i, j, s + 71) * 4) * (Math.PI / 2);
      const size = 0.85 + hash2(i, j, s + 97) * 0.3;
      trees.push({ key, x, y: ground(x, z) - sink, z, turn, scale: size * (sink ? 1.3 : 1) });
    };
    const prop = (key: string, x: number, z: number, turn: number, size: number, sink = 0): void => {
      if (has(key)) props.push({ key, x, y: ground(x, z) - sink, z, turn, scale: size });
    };
    const pick = (keys: readonly string[], roll: number): string => keys[Math.floor(roll * keys.length) % keys.length]!;

    // Tile by tile: trees, rocks and reeds.
    for (let j = -BORDER; j < MAP_H + BORDER; j++) {
      for (let i = -BORDER; i < MAP_W + BORDER; i++) {
        if (i >= 0 && j >= 0 && i < MAP_W && j < MAP_H) continue;
        const x = i + 0.5 + (hash2(i, j, s + 13) - 0.5) * 0.3;
        const z = j + 0.5 + (hash2(i, j, s + 17) - 0.5) * 0.3;
        const d = land.distance(x, z);
        if (d < 1) continue;
        // Corners mix two sides' things, by how much each side owns the spot.
        const roll = hash2(i, j, s + 23);
        const side = land.sideAt(x + (hash2(i, j, s + 29) - 0.5) * 8, z + (hash2(i, j, s + 31) - 0.5) * 8);
        const out = side === NORTH ? -z : side === EAST ? x - MAP_W : side === SOUTH ? z - MAP_H : -x;
        const river = land.riverDistance(x, z);
        if (river < RIVER_HALF + 0.4) continue;
        if (river < RIVER_HALF + 1.3) {
          if (roll < 0.3) prop('river_reeds', x, z, hash2(i, j, s + 37) * Math.PI * 2, 0.8 + roll);
          continue;
        }
        const h = ground(x, z);
        const trees3 = SIDE_TREES[side]!;
        if (side === NORTH) {
          if (river < RIVER_HALF + 3) continue;
          const woods = smoothNoise(x, z, 5, s + 71);
          if (h < 6 && out > 2 && roll < 0.03 + 0.16 * smooth(0.45, 0.7, woods) * (1 - smooth(3, 6, h))) {
            tree(pick(trees3, hash2(i, j, s + 41)), x, z, i, j);
          } else if (roll > 0.985 && out < 24) {
            prop(pick(['outcrop_far', 'outcrop_2_far', 'outcrop_3_far'], hash2(i, j, s + 43)), x, z, hash2(i, j, s + 47) * 6.3, 1 + hash2(i, j, s + 53) * 0.6, 0.1);
          } else if (roll > 0.955 && out < 30) {
            prop(pick(['rock_far', 'rock_2_far', 'rock_3_far'], hash2(i, j, s + 43)), x, z, hash2(i, j, s + 47) * 6.3, 0.9 + hash2(i, j, s + 53) * 0.8, 0.05);
          }
        } else if (side === SOUTH) {
          // The deep wood: thick near the edge (its canopy is ground further out).
          if (out < 2.6 || out > 10.5 || river < RIVER_HALF + 2.5) {
            if (out >= 1 && out < 2.6 && roll < 0.08) prop('bush_far', x, z, hash2(i, j, s + 47) * 6.3, 0.9);
            // Here and there a tall pine stands out of the canopy.
            else if (out > 10.5 && out < 36 && river > RIVER_HALF + 2.5 && roll < 0.05) tree(pick(['tree_pine', 'tree_pine_2'], hash2(i, j, s + 41)), x, z, i, j, 0.9);
            continue;
          }
          const thick = 0.3 + 0.35 * smooth(2.6, 7, out);
          if (roll < thick) tree(pick(trees3, smoothNoise(x, z, 6, s + 79) * 0.99), x, z, i, j);
        } else if (side === EAST) {
          if (out < 2.6) continue;
          const grove = smooth(0.6, 0.75, smoothNoise(x, z, 7, s + 83));
          if (roll < 0.025 + 0.3 * grove) tree(pick(trees3, hash2(i, j, s + 41)), x, z, i, j);
          else if (roll > 0.994) prop('rock_far', x, z, hash2(i, j, s + 47) * 6.3, 0.9);
          else if (roll > 0.975) prop('bush_far', x, z, hash2(i, j, s + 47) * 6.3, 1);
        } else {
          // The west: keep the road and its verges clear.
          if (Math.abs(z - land.roadZ(x)) < 2.2) continue;
          if (out < 2.6) continue;
          const rowZ = ((z + 1000) / 5.5) % 1;
          const hedge = Math.min(rowZ, 1 - rowZ) * 5.5 < 0.6;
          if (out < 9 ? roll < 0.05 : hedge && roll < 0.16) tree(pick(trees3, hash2(i, j, s + 41)), x, z, i, j);
          else if (out > 9 && roll > 0.993 && !hedge) prop('haystack', x, z, hash2(i, j, s + 47) * 6.3, 0.9);
        }
      }
    }

    // The art's distant scenery, where the pack has it.
    const mountains = MOUNTAINS.filter(has);
    const ridges = RIDGES.filter(has);
    const cliffs = CLIFFS.filter(has);
    const farmland = FARMLAND.filter(has);
    const farmhouses = FARMHOUSES.filter(has);
    if (mountains.length) {
      for (let gz = -BORDER + 4; gz < -18; gz += 9) {
        for (let gx = -BORDER + 2; gx < MAP_W + BORDER; gx += 9) {
          const x = gx + hash2(gx, gz, s + 201) * 6;
          const z = gz + hash2(gx, gz, s + 203) * 6;
          if (land.sideAt(x, z) !== NORTH || land.riverDistance(x, z) < 12 || hash2(gx, gz, s + 205) > 0.75) continue;
          const size = 1.5 + hash2(gx, gz, s + 207) * 1.2 + smooth(18, BORDER, -z) * 0.6;
          prop(pick(mountains, hash2(gx, gz, s + 209)), x, z, hash2(gx, gz, s + 211) * 6.3, size, 0.5);
        }
      }
    }
    if (ridges.length) {
      for (let gz = -18; gz < -4; gz += 6) {
        for (let gx = -BORDER + 3; gx < MAP_W + BORDER; gx += 7) {
          const x = gx + hash2(gx, gz, s + 221) * 4;
          const z = gz + hash2(gx, gz, s + 223) * 3;
          if (land.sideAt(x, z) !== NORTH || land.riverDistance(x, z) < 7 || hash2(gx, gz, s + 225) > 0.45) continue;
          prop(pick(ridges, hash2(gx, gz, s + 227)), x, z, (hash2(gx, gz, s + 229) - 0.5) * 0.9, 1.1 + hash2(gx, gz, s + 231) * 0.5, 0.2);
        }
      }
    }
    if (cliffs.length) {
      // Short runs of crag a little way into the hills, each piece meeting the next.
      for (let gx = -BORDER + 2; gx < MAP_W + BORDER - 12; gx += 16) {
        if (hash2(gx, 0, s + 241) > 0.5) continue;
        const z = -5 - hash2(gx, 1, s + 243) * 3;
        const pieces = 2 + Math.floor(hash2(gx, 2, s + 245) * 2);
        for (let k = 0; k < pieces; k++) {
          const x = gx + 2 + k * 4;
          if (land.sideAt(x, z) !== NORTH || land.riverDistance(x, z) < 6) continue;
          prop(pick(cliffs, hash2(gx, k, s + 247)), x, z, 0, 1, 0.1);
        }
      }
    }
    if (farmland.length) {
      for (let gz = -BORDER; gz < MAP_H + BORDER; gz += 6) {
        for (let gx = -BORDER; gx < -9; gx += 6) {
          const x = gx + 3;
          const z = gz + 3;
          if (land.sideAt(x, z) !== WEST || Math.abs(z - land.roadZ(x)) < 5.5 || -x > 40 || hash2(gx, gz, s + 251) > 0.7) continue;
          prop(pick(farmland, hash2(gx, gz, s + 253)), x, z, Math.floor(hash2(gx, gz, s + 255) * 4) * (Math.PI / 2), 1, 0);
        }
      }
    }
    if (farmhouses.length) {
      for (let k = 0; k < 4; k++) {
        const x = -10 - k * 10 - hash2(k, 0, s + 261) * 6;
        const z = land.roadZ(x) + (hash2(k, 1, s + 263) < 0.5 ? -3 : 3.2);
        prop(pick(farmhouses, hash2(k, 2, s + 265)), x, z, Math.floor(hash2(k, 3, s + 267) * 4) * (Math.PI / 2), 1);
      }
    }
    prop(ROAD_SIGN, -1.6, ROAD_Y - 0.4, 0, 1);
    return { props, trees };
  }

  /** Merges everything that never moves into one mesh per side, with the road laid in the west. */
  private buildProps(land: BorderLand, placed: Placed[], heights: Float32Array): void {
    const perBlock: Placed[][] = [];
    for (let b = 0; b < BLOCKS * BLOCKS; b++) perBlock.push([]);
    for (const p of placed) perBlock[blockOf(p.x, p.z)]!.push(p);
    const roadBlocks = new Map<number, number[]>();
    for (let k = 0; k < BORDER; k++) {
      const b = blockOf(-k - 0.5, land.roadZ(-k - 0.5));
      if (!roadBlocks.has(b)) roadBlocks.set(b, []);
      roadBlocks.get(b)!.push(k);
    }
    const normal = new THREE.Matrix3();
    const v = new THREE.Vector3();
    for (let block = 0; block < BLOCKS * BLOCKS; block++) {
      const list = perBlock[block]!;
      let count = 0;
      for (const p of list) count += this.models.get(p.key).getAttribute('position').count;
      const road = roadBlocks.get(block) ?? [];
      count += road.length * 6;
      if (count === 0) continue;
      const positions = new Float32Array(count * 3);
      const normals = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      let o = 0;
      for (const p of list) {
        const g = this.models.get(p.key);
        const pos = g.getAttribute('position');
        const nor = g.getAttribute('normal');
        const col = g.getAttribute('color');
        quaternion.setFromAxisAngle(Y_AXIS, p.turn);
        matrix.compose(position.set(p.x, p.y, p.z), quaternion, scale.setScalar(p.scale));
        normal.getNormalMatrix(matrix);
        for (let k = 0; k < pos.count; k++) {
          v.fromBufferAttribute(pos, k).applyMatrix4(matrix);
          positions[o] = v.x;
          positions[o + 1] = v.y;
          positions[o + 2] = v.z;
          v.fromBufferAttribute(nor, k).applyMatrix3(normal).normalize();
          normals[o] = v.x;
          normals[o + 1] = v.y;
          normals[o + 2] = v.z;
          colors[o] = col ? col.getX(k) : 1;
          colors[o + 1] = col ? col.getY(k) : 1;
          colors[o + 2] = col ? col.getZ(k) : 1;
          o += 3;
        }
      }
      // The road west: a track of packed earth on from where the valley's road ends.
      const dirt = new THREE.Color();
      for (const k of road) {
        const xa = -k;
        const xb = -k - 1;
        const za = land.roadZ(xa);
        const zb = land.roadZ(xb);
        const ya = this.heightAt(heights, xa, za) + 0.015;
        const yb = this.heightAt(heights, xb, zb) + 0.015;
        const quad = [xa, ya, za - 0.5, xb, yb, zb - 0.5, xb, yb, zb + 0.5, xa, ya, za - 0.5, xb, yb, zb + 0.5, xa, ya, za + 0.5];
        dirt.copy(DIRT).lerp(DIRT_DARK, hash2(k, 0, land.seed + 271) * 0.5);
        for (let q = 0; q < 6; q++) {
          positions[o] = quad[q * 3]!;
          positions[o + 1] = quad[q * 3 + 1]!;
          positions[o + 2] = quad[q * 3 + 2]!;
          normals[o + 1] = 1;
          colors[o] = dirt.r;
          colors[o + 1] = dirt.g;
          colors[o + 2] = dirt.b;
          o += 3;
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      this.triangles.props += count / 3;
      const mesh = new THREE.Mesh(geometry, this.still);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.cull(mesh, geometry.boundingBox!);
      this.props.push(mesh);
      this.group.add(mesh);
    }
  }

  /** Instanced trees: per model, one mesh per chunk, drawn with the far model when zoomed far out. */
  private buildTrees(placed: Placed[]): void {
    const groups = new Map<string, Placed[]>();
    for (const p of placed) {
      const chunk = Math.floor((p.z + BORDER) / CHUNK) * CHUNKS + Math.floor((p.x + BORDER) / CHUNK);
      const id = `${p.key}|${chunk}`;
      let list = groups.get(id);
      if (!list) groups.set(id, (list = []));
      list.push(p);
    }
    for (const [id, list] of groups) {
      const key = id.split('|')[0]!;
      const near = this.models.screen(key);
      const far = this.models.handFar(key) ?? this.models.far(key);
      const mesh = new THREE.InstancedMesh(this.far ? far : near, this.swaying, list.length);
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
      this.triangles.trees += list.length * (near.getAttribute('position').count / 3);
      this.trees.push({ mesh, near, far });
      this.group.add(mesh);
    }
  }
}
