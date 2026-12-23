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
import { NO_SEA, coastAt, oldRoadAt, riverAt, riverAway, type CoastVillage } from '../sim/coast';
import { MAP_H, MAP_W } from '../sim/defs';
import { RIVER_HALF, ROAD_Y, hash2, smoothNoise } from '../sim/state';
import { groundAt } from './ground';
import { LAMP } from './harbour';
import { landmarkSites, type LandmarkSite } from '../sim/landmarks';
import { woodsBy } from './landmarks';
import type { LandFile } from './landfile';
import type { ModelLibrary } from './models';
import { wear } from './shared';
import { ROAD_HALF, ROAD_PAST } from './soil';
import { Shoreline } from './shoreline';
import { Triangles } from './triangles';
import { SPARE, borderReach } from './view';
import { CANOPY_FULL, Terrain, canopyAt } from './terrain';

/**
 * Tiles of scenery past each edge of the map: as far as the screen can reach
 * past an edge (see `borderReach`), and a little more for what a menu hides.
 */
export const BORDER = Math.ceil(borderReach(MAP_W, MAP_H)) + SPARE;
/** How far south of the old road the railway runs, and over how many tiles either way its line is evened out. */
const RAIL_ASIDE = 4;
const RAIL_EASE = 12;

/** Tiles along a side of a chunk of border trees up close, and zoomed far out, when more of them show at once. */
const CHUNK = 24;
const FAR_CHUNK = 72;

/** The first row the shore is worked out for: a little past what the scenery shows. */
const FIRST_ROW = -BORDER - 12;

/** The four sides, in the order north (y < 0), east, south, west, as the regions inside them. */
const EAST = 1;
const SOUTH = 2;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const c = (hex: number): THREE.Color => new THREE.Color(hex);
const GRASS = c(0x93cb55);
const GRASS_DEEP = c(0x7fbb4c);
const ALP = c(0xacc56d);
const STONE = c(0xb3aa98);
const MEADOW = c(0x6db44c);
const MEADOW_DRY = c(0xa9cf62);
const FOREST_FLOOR = c(0x4f8a3a);
const BED = c(0xc4bb90);
const SAND = c(0xe6d6a0);
const ROAD_SIGN = 'road_sign_west';

/** How thick a wood stands at the map's edge, against one whose roof is closed: about as the trees on the map do. */
const SPARSE = 0.34;
/** How many of the trees of a closed wood stand on its roof in the south, and how much larger they are: enough to hide it. */
const CROWNS = 0.36;
const CROWN_SIZE = 1.3;

/** Trees of the lower sides: river birches and oaks, the deep wood's mix. The high ground has pines only, one kind to a chunk. */
const PINES = ['tree_pine', 'tree_pine_2'] as const;
const ROUND_TREES = ['tree_oak', 'tree_oak_2'] as const;


/**
 * The shape and colour of the land past the edge, for one seed. Points are in
 * tiles, as on the map (x across, z down); anything inside the map is flat.
 */
export class BorderLand {
  readonly seed: number;
  /** Whether there is a sea in the east. */
  readonly sea: boolean;
  private weights = [0, 0, 0, 0];
  private mix = new THREE.Color();
  /** Where the land ends in each row, from FIRST_ROW on, smoothed over a few rows so the shore is no staircase. */
  private shores: Float64Array;

  private coast: Shoreline;
  /** The landmarks of a village that has them: the ground is level under them and clear of trees. */
  readonly landmarks: readonly LandmarkSite[];

  constructor(readonly village: CoastVillage, landmarks = false) {
    this.coast = new Shoreline(village);
    this.seed = village.seed;
    this.sea = village.headlands !== NO_SEA;
    const rows = MAP_H - 2 * FIRST_ROW;
    this.shores = new Float64Array(rows);
    for (let k = 0; k < rows; k++) {
      let sum = 0;
      for (let d = -2; d <= 2; d++) sum += coastAt(village, FIRST_ROW + k + d) * (3 - Math.abs(d));
      this.shores[k] = sum / 9;
    }
    this.landmarks = landmarks ? landmarkSites(village) : [];
    // South of every bend of the road, and far smoother than it, because a train does not bend.
    const road = Float64Array.from({ length: BORDER + 2 * RAIL_EASE + 1 }, (_, k) => this.roadZ(-k));
    const at = (line: Float64Array, k: number): number => line[Math.min(line.length - 1, Math.max(0, k))]!;
    const reach = Array.from({ length: 2 * RAIL_EASE + 1 }, (_, d) => d - RAIL_EASE);
    const outer = road.map((_, k) => Math.max(...reach.map((d) => at(road, k + d))));
    const glades: { x: number; z: number; w: number; d: number }[] = [];
    for (let k = 0; k < 40 && glades.length < 3; k++) {
      const x = 8 + hash2(k, 1, this.seed + 1301) * (MAP_W - 16), d = 2.4 + hash2(k, 2, this.seed + 1303) * 1.8, z = MAP_H + 1.9 + d;
      if (this.landmarks.some((s) => Math.max(Math.abs(s.x - x) - 2.2, Math.abs(s.z - z) - d) < s.half + 1.5)) continue;
      if (glades.some((g) => Math.abs(g.x - x) < 16) || this.inland(x + 2, z) < 6 || this.riverDistance(x, z) < RIVER_HALF + 6) continue;
      glades.push({ x, z, w: 2.2, d });
    }
    this.glades = glades;
    this.rail = outer.map((_, k) => reach.reduce((sum, d) => sum + at(outer, k + d), 0) / reach.length + RAIL_ASIDE);
  }

  /**
   * Clearings in the southern woods, open meadow in every age (x and z of the middle, and how far it is open either way
   * along x and z). Later the sun panels stand there (see countryside.ts).
   */
  readonly glades: readonly { x: number; z: number; w: number; d: number }[];

  /** 0 in a clearing, rising to 1 where the woods go on. */
  glade(x: number, z: number): number {
    let k = 1;
    if (z > MAP_H) for (const g of this.glades) k *= smooth(0, 1.6, Math.max(Math.abs(x - g.x) - g.w, Math.abs(z - g.z) - g.d));
    return k;
  }

  /** The line of the railway past the western edge, a number for each tile (see countryside.ts). The ground is level along it in every age. */
  private rail: Float64Array;

  /** The middle of the railway at x (x < 0). */
  railZ(x: number): number {
    const at = Math.min(this.rail.length - 1.001, Math.max(0, -x));
    const k = Math.floor(at);
    return this.rail[k]! + (this.rail[k + 1]! - this.rail[k]!) * (at - k);
  }

  /** How far a point west of the map is from the nearer of the old road and the railway: between them the pass is level. */
  passAway(x: number, z: number): number {
    const road = this.roadZ(x);
    const rail = this.railZ(x);
    return z < road ? road - z : z > rail ? z - rail : 0;
  }

  /** The x where the land ends at height `z`, a smooth line. Infinity without a sea. */
  shore(z: number): number {
    if (!this.sea) return Infinity;
    const at = Math.min(this.shores.length - 1.001, Math.max(0, z - 0.5 - FIRST_ROW));
    const k = Math.floor(at);
    return this.shores[k]! + (this.shores[k + 1]! - this.shores[k]!) * (at - k);
  }

  /** Tiles from a point to the sea, below 0 out in it (see shoreline.ts). */
  inland(x: number, z: number): number {
    return this.coast.inland(x, z);
  }

  /** True on a tile of fresh water at a mouth, whose banks are part of the shore. */
  joins(x: number, z: number): boolean {
    return this.coast.joins(x, z);
  }

  /** How sandy the ground is at a point: the beach along the sea, from 0 to 1. */
  sand(x: number, z: number): number {
    if (!this.sea) return 0;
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

  /** The middle of the western road at x (x < 0). */
  roadZ(x: number): number {
    return oldRoadAt(this.seed, x);
  }

  /** How far a point is from the river's middle, where the river runs past the map's edges. Infinity elsewhere. */
  riverDistance(x: number, z: number): number {
    return riverAway(this.village, x, z);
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

  /**
   * How far the woods have closed at a point `d` tiles past the map. The trees on the map stand apart, as the rules grow
   * them; from there the wood thickens over some eight tiles, in bays that reach out here and draw back there, so that no
   * line shows where the map ends. At first as thin as on the map (`SPARSE`). Where the ground rises the wood begins at
   * once: there the foot of the hill is the line.
   */
  private closing(x: number, z: number, h: number, d: number): number {
    const bays = smoothNoise(x, z, 9, this.seed + 74) * 0.7 + smoothNoise(x, z, 4, this.seed + 75) * 0.3;
    const closed = Math.max(smooth(0, 5.5, d - 0.5 - 6.5 * smooth(0.25, 0.75, bays)), smooth(0.5, 1.3, h));
    // Nor does it begin at one distance: the ground under it is darker, and would draw the line the trees no longer do.
    const begins = 3.2 * smooth(0.3, 0.7, smoothNoise(x, z, 3.5, this.seed + 76));
    return smooth(0.1, 1.3, d - begins) * (SPARSE + (1 - SPARSE) * closed);
  }

  /** How thick the woods stand at a point of height `h` and steepness `slope`: dense, with clearings, up to where the snow begins. */
  wood(x: number, z: number, h: number, slope: number): number {
    const south = smooth(MAP_H - 2, MAP_H + 8, z);
    const n = smoothNoise(x, z, 15, this.seed + 71) * 0.62 + smoothNoise(x, z, 6, this.seed + 72) * 0.38 + south * 0.13;
    const d = this.distance(x, z);
    return smooth(0.485, 0.525, n) * smooth(9, 6, h) * smooth(1.1, 0.7, slope) * this.closing(x, z, h, d) * smooth(1.5, 4, this.inland(x, z))
      * smooth(RIVER_HALF + 1, RIVER_HALF + 3, this.riverDistance(x, z)) * (x < 0 ? smooth(1.8, 4, Math.abs(z - this.roadZ(x))) * smooth(1.6, 3.2, Math.abs(z - this.railZ(x))) : 1)
      * woodsBy(this.landmarks, x, z) * this.glade(x, z);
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

export class Border {
  private group = new THREE.Group();
  private lands: THREE.Mesh[] = [];
  /** The trees in small chunks with the models drawn up close, and in large ones with their far models. */
  private nearTrees: THREE.InstancedMesh[] = [];
  private farTrees: THREE.InstancedMesh[] = [];
  /** The village it is built for (see `build`), and its land. */
  private built = '';
  land: BorderLand | null = null;
  terrain: Terrain | null = null;
  /** Where every tree and thing past the map's edge stands: x and z of each. */
  stands = new Float32Array(0);
  private far = false;
  /** The screen: along RIGHT and UP, and along ACROSS_X and ACROSS_Z. What shows is left in, all else out (see `cull`). */
  private screen = { r0: 0, r1: 0, u0: 0, u1: 0, x0: 0, x1: 0, z0: 0, z1: 0 };
  /** `ground` draws the land and what never moves on it (see `landMaterial` in sky.ts), `swaying` the trees. */
  constructor(
    scene: THREE.Scene, private models: ModelLibrary, private ground: THREE.Material, private swaying: THREE.Material,
    private soil: Record<string, THREE.IUniform>, private file: LandFile,
  ) {
    this.group.matrixAutoUpdate = false;
    scene.add(this.group);
  }

  /** Builds the scenery round a village, with room for its landmarks when it has them. Does nothing when it is already built for one with the same land. Returns its land. */
  build(village: CoastVillage, landmarks = false): BorderLand {
    const key = `${village.seed} ${village.waterVersion} ${village.headlands} ${landmarks}`;
    if (this.land && key === this.built) return this.land;
    this.built = key;
    this.clear();
    const land = this.land = new BorderLand({ seed: village.seed, waterVersion: village.waterVersion, headlands: village.headlands }, landmarks);
    this.terrain?.dispose();
    const terrain = this.terrain = new Terrain(this.file, land, (x, z, h, slope) => land.wood(x, z, h, slope));
    this.soil.uShape!.value = terrain.shape;
    this.soil.uCover!.value = terrain.cover;
    const blocks = Array.from({ length: BLOCKS * BLOCKS }, () => new Triangles());
    this.layRoad(land, blocks);
    const { props, trees } = this.place(land, terrain);
    this.stands = Float32Array.from([...trees, ...props].flatMap((p) => [p.x, p.z]));
    this.layProps(props, blocks);
    this.buildLand(blocks, terrain, land);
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

  /** The land itself: a corner a tile, bent to the finished heights; the shader does the rest (see soil.ts). */
  private layLand(terrain: Terrain, land: BorderLand, block: number): { positions: number[]; normals: number[]; index: number[] } {
    const x0 = CUTS_X[block % BLOCKS]!, x1 = CUTS_X[(block % BLOCKS) + 1]!;
    const z0 = CUTS_Z[Math.floor(block / BLOCKS)]!, z1 = CUTS_Z[Math.floor(block / BLOCKS) + 1]!;
    const positions: number[] = [];
    const normals: number[] = [];
    const index: number[] = [];
    const gw = x1 - x0 + 1;
    const slots = new Int32Array(gw * (z1 - z0 + 1)).fill(-1);
    const corner = (x: number, z: number): number => {
      const id = (z - z0) * gw + (x - x0);
      let at = slots[id]!;
      if (at >= 0) return at;
      at = positions.length / 3;
      slots[id] = at;
      const h = terrain.heightAt(x, z);
      const dx = (terrain.heightAt(x + 0.5, z) - terrain.heightAt(x - 0.5, z));
      const dz = (terrain.heightAt(x, z + 0.5) - terrain.heightAt(x, z - 0.5));
      const n = Math.hypot(dx, dz, 1);
      positions.push(x, h, z);
      normals.push(-dx / n, 1 / n, -dz / n);
      return at;
    };
    for (let z = z0; z < z1; z++) {
      for (let x = x0; x < x1; x++) {
        if (x >= 0 && z >= 0 && x < MAP_W && z < MAP_H) continue;
        if (Math.max(land.inland(x, z), land.inland(x + 1, z), land.inland(x, z + 1), land.inland(x + 1, z + 1)) < -4) continue;
        const a = corner(x, z), b = corner(x, z + 1), c2 = corner(x + 1, z), d = corner(x + 1, z + 1);
        // Split along the line that follows the land.
        const h = positions;
        if (Math.abs(h[a * 3 + 1]! - h[d * 3 + 1]!) < Math.abs(h[b * 3 + 1]! - h[c2 * 3 + 1]!)) index.push(a, b, d, a, d, c2);
        else index.push(a, b, c2, c2, b, d);
      }
    }
    return { positions, normals, index };
  }

  /** The old road on past the map's western edge, out through the pass: a ribbon over the land that the ground's shader paints as a path. */
  private layRoad(land: BorderLand, blocks: Triangles[]): void {
    for (let k = 0; k < BORDER; k++) {
      const za = land.roadZ(-k);
      const zb = land.roadZ(-k - 1);
      const out = blocks[blockOf(-k - 0.5, za)]!;
      for (const [x, z, side] of [[-k, za, -1], [-k - 1, zb, -1], [-k - 1, zb, 1], [-k, za, -1], [-k - 1, zb, 1], [-k, za, 1]] as const) {
        out.vertex(x, 0.015, z + side * ROAD_HALF, 0, 1, 0, 1, 1, 1, ROAD_PAST + (side + 1) / 2);
      }
    }
  }

  /** Decides what stands where, from the seed: trees, and things that never move. */
  private place(land: BorderLand, terrain: Terrain): { props: Placed[]; trees: Placed[] } {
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

    // A loose lattice, closer than a tile, so a wood can close its roof.
    const lattice = 0.84;
    for (let j = Math.floor(-BORDER / lattice); j * lattice < MAP_H + BORDER; j++) {
      for (let i = Math.floor(-BORDER / lattice); i * lattice < MAP_W + BORDER; i++) {
        const x = (i + 0.5 + (hash2(i, j, s + 13) - 0.5) * 0.7) * lattice;
        const z = (j + 0.5 + (hash2(i, j, s + 17) - 0.5) * 0.7) * lattice;
        if (x >= 0 && z >= 0 && x < MAP_W && z < MAP_H) continue;
        // Out where the woods turn into raised land the last trees stand between its crowns. In the south that land lies
        // nearest to the viewer, lower down the screen than all else, and shows as what it is: there trees stand on it to the end.
        const past = Math.max(-x, x - MAP_W, -z, z - MAP_H);
        const front = z > MAP_H;
        if (past > CANOPY_FULL && !front) continue;
        if (land.distance(x, z) < 0.7) continue;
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
        if (x < 0 && (Math.abs(z - land.roadZ(x)) < 1.8 || Math.abs(z - land.railZ(x)) < 1.5)) continue;
        if (Math.hypot(x - LAMP.x, z - LAMP.z) < 2.4 || woodsBy(land.landmarks, x, z) < 0.55 || land.glade(x, z) < 0.5) continue;
        const y = terrain.heightAt(x, z);
        const wood = terrain.woodAt(x, z);
        if (y > 9) continue;
        const slope = Math.hypot(terrain.heightAt(x + 0.5, z) - terrain.heightAt(x - 0.5, z), terrain.heightAt(x, z + 0.5) - terrain.heightAt(x, z - 0.5));
        const chunk = hash2(Math.floor((x + BORDER) / CHUNK), Math.floor((z + BORDER) / CHUNK), s + 73);
        const roof = canopyAt(past);
        if ((slope < 1.1 || (front && roof > 0)) && roll < Math.max(wood * 0.9 * (1 - (front ? 1 - CROWNS : 0.8) * roof), y < 5 ? 0.006 : 0.002)) {
          const pines = 0.12 + 0.2 * y + 0.5 * smooth(0.42, 0.6, smoothNoise(x, z, 14, s + 79));
          const pine = hash2(i, j, s + 41) < pines;
          tree(pine ? PINES[Math.floor(chunk * 2)]! : ROUND_TREES[Math.floor(chunk * 7.3) % ROUND_TREES.length]!, x, y - 0.05 - (front ? 0.7 * roof : 0), z, i, j, (0.78 + 0.42 * hash2(i, j, s + 43)) * (front ? 1 + (CROWN_SIZE - 1) * roof : y < 4 ? 1 : 0.82));
        } else if (y < 4.5 && slope > 0.3 && slope < 0.95 && hash2(i, j, s + 33) > 0.986) {
          // What the mountain let fall: one boulder with smaller ones about it, all half in the ground.
          const n = 3 + Math.floor(hash2(i, j, s + 43) * 4);
          for (let k = 0; k < n; k++) {
            const a = hash2(i + k, j, s + 47) * Math.PI * 2;
            const away = k === 0 ? 0 : 0.7 + hash2(i, j + k, s + 53) * 0.8;
            const px = x + Math.cos(a) * away;
            const pz = z + Math.sin(a) * away;
            const size = k === 0 ? 0.95 + hash2(i, j, s + 57) * 0.45 : 0.32 + hash2(i + k, j + k, s + 59) * 0.4;
            prop(pick(k === 0 ? ['rock', 'rock_2', 'rock_3'] : ['rock_far', 'rock_2_far', 'rock_3_far'], hash2(i + k, j - k, s + 61)), px, terrain.heightAt(px, pz), pz, a * 1.7, size, 0.16 * size + slope * 0.14);
          }
        }
      }
    }
    // With landmarks the lighthouse is one of them (see landmarkview.ts).
    if (land.sea && land.landmarks.length === 0) prop('lighthouse', LAMP.x, terrain.heightAt(LAMP.x, LAMP.z), LAMP.z, 0, LAMP.size);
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
        out.vertex(v.x, v.y, v.z, n.x, n.y, n.z, col ? col.getX(k) : 1, col ? col.getY(k) : 1, col ? col.getZ(k) : 1);
      }
    }
  }

  /** One mesh for each block that has anything in it: the land, and after it what is laid on it. */
  private buildLand(blocks: readonly Triangles[], terrain: Terrain, land: BorderLand): void {
    for (let k = 0; k < blocks.length; k++) {
      const { positions, normals, index } = this.layLand(terrain, land, k);
      const laid = blocks[k]!;
      const first = positions.length / 3;
      const count = first + laid.count;
      if (count === 0) continue;
      const position = new Float32Array(count * 3);
      const normal = new Float32Array(count * 3);
      const color = new Float32Array(count * 3);
      // Open ground, then what keeps its own colours (see `aPath` in soil.ts), with the road among it.
      const own = new Float32Array(count);
      own.set(laid.take(9, 1), first);
      position.set(positions);
      normal.set(normals);
      position.set(laid.take(0, 3), first * 3);
      normal.set(laid.take(3, 3), first * 3);
      color.set(laid.take(6, 3), first * 3);
      for (let v = 0; v < laid.count; v++) index.push(first + v);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
      geometry.setAttribute('aPath', new THREE.BufferAttribute(own, 1));
      geometry.setIndex(index);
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
      const geometry = shape(key);
      const mesh = new THREE.InstancedMesh(geometry, this.swaying, list.length);
      wear(mesh, geometry);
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
