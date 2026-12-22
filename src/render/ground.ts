// What makes the ground look lived-in: grass that changes shade across the
// valley instead of a flat checkerboard, and tufts, flowers and pebbles
// scattered on every free tile. Decoration only; nothing here affects the rules.

import * as THREE from 'three';
import { BUILDINGS, MAP_H, MAP_W, RING, isKind, type BuildingKind } from '../sim/defs';
import { isDecoration } from '../sim/categories';
import { hash2, regionAt, smoothNoise, tileIndex, type GameState } from '../sim/state';
import { CHUNK, CHUNKS_X, CHUNKS_Y, chunkAt } from './instances';
import { uploadFirst } from './upload';
import { NATURE } from './visible';

// ---- Grass colour ---------------------------------------------------------

const CORNERS_W = MAP_W + 1;

const LUSH = new THREE.Color(0x74b84a);
const PLAIN = new THREE.Color(0x8ecb5c);
const DRY = new THREE.Color(0xa9cf62);

/**
 * Grass colour at the tile corner (x, y), written into `out`. Broad patches of
 * lush, plain and dry grass, with finer variation on top. Defined beyond the
 * map too, so the ground outside can carry the same colours on.
 */
export function grassAt(x: number, y: number, seed: number, out: THREE.Color): void {
  const broad = smoothNoise(x, y, 9, seed + 101);
  const fine = smoothNoise(x, y, 2.6, seed + 131);
  // Below 0.5 leans lush, above leans dry; most of the valley is in between.
  const t = (broad - 0.5) * 2;
  out.copy(PLAIN).lerp(t < 0 ? LUSH : DRY, Math.min(1, Math.abs(t) * 1.25));
  out.multiplyScalar(0.94 + fine * 0.12);
}

/** Ground of the outer regions, north, east, south, west: stony heath, riverside green, forest floor, open country. */
const HILLS = new THREE.Color(0x9ea46c);
const STONY = new THREE.Color(0xb0a58c);
const RIVERSIDE = new THREE.Color(0x6db44c);
const FOREST = new THREE.Color(0x5b9440);
const ROADSIDE = new THREE.Color(0xa6c862);
/** Tiles over which the valley's grass gives way to a region's ground. */
const BLEND = 4;

/**
 * Grass at a corner, turned towards the ground of the regions near it. Each
 * edge of the map pulls the colour towards its region as the corner nears it,
 * so regions fade in from the valley and into each other at the corners.
 */
export function groundAt(x: number, y: number, seed: number, out: THREE.Color): void {
  grassAt(x, y, seed, out);
  // Corners, so a tile's far edge counts: distance from each edge in corner units.
  const edges = [y, MAP_W - x, MAP_H - y, x];
  let sum = 0;
  let most = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  for (let e = 0; e < 4; e++) {
    const t = Math.min(1, Math.max(0, (RING + 1 - edges[e]!) / BLEND));
    if (t <= 0) continue;
    const w = t * t * (3 - 2 * t);
    let c = e === 0 ? HILLS : e === 1 ? RIVERSIDE : e === 2 ? FOREST : ROADSIDE;
    if (e === 0) {
      // Bare stone shows through the heath in patches.
      tmp.copy(HILLS).lerp(STONY, Math.max(0, smoothNoise(x, y, 3.5, seed + 151) - 0.35) * 1.6);
      c = tmp;
    }
    r += c.r * w;
    g += c.g * w;
    b += c.b * w;
    sum += w;
    most = Math.max(most, w);
  }
  if (sum === 0) return;
  const fine = 0.94 + smoothNoise(x, y, 2.6, seed + 131) * 0.12;
  mixed.setRGB((r / sum) * fine, (g / sum) * fine, (b / sum) * fine);
  out.lerp(mixed, most);
}
const tmp = new THREE.Color();
const mixed = new THREE.Color();

/** The beach along the sea, the colour of the sand round the ponds (see `uSand` in effects.ts). */
const SAND = new THREE.Color(0xe6d6a0);

/** Ground colour at every tile corner of the map, so neighbouring tiles blend into each other. `sand`: how sandy a corner is (0 to 1). */
export function grassColors(seed: number, sand: (x: number, y: number) => number = () => 0): Float32Array {
  const color = new THREE.Color();
  const out = new Float32Array(CORNERS_W * (MAP_H + 1) * 3);
  for (let y = 0; y <= MAP_H; y++) {
    for (let x = 0; x <= MAP_W; x++) {
      groundAt(x, y, seed, color);
      const beach = sand(x, y);
      if (beach > 0) color.lerp(SAND, beach);
      out.set([color.r, color.g, color.b], (y * CORNERS_W + x) * 3);
    }
  }
  return out;
}

/** Index into `grassColors` for the corner at (x, y). */
export const cornerIndex = (x: number, y: number): number => (y * CORNERS_W + x) * 3;

// ---- Worn ground ------------------------------------------------------------

/** How far (tiles) the soft shade at the foot of a wall or a trunk reaches. */
const CONTACT_REACH = 0.5;

/**
 * What a building does to the ground around it: how bare the grass is worn (0 to
 * 1) and how far out (tiles), and how dark it is right at its foot.
 */
function footing(kind: BuildingKind, wild: boolean): readonly [wear: number, reach: number, contact: number] {
  const def = BUILDINGS[kind];
  if (def.onWater) return NO_FOOTING;
  if (wild || NATURE.has(kind)) return WILD_FOOTING;
  if (kind === 'road') return ROAD_FOOTING;
  if (kind === 'field') return FIELD_FOOTING;
  return isDecoration(kind) ? DECOR_FOOTING : BUILT_FOOTING;
}
const NO_FOOTING = [0, 0, 0] as const;
const WILD_FOOTING = [0, 0, 0.45] as const;
const ROAD_FOOTING = [0.85, 0.5, 0] as const;
const FIELD_FOOTING = [0.6, 0.45, 0.2] as const;
const DECOR_FOOTING = [0.4, 0.4, 0.4] as const;
const BUILT_FOOTING = [1, 1.05, 1] as const;

/**
 * Draws the ground's wear into the blue (how worn) and alpha (how close to the
 * foot of something) of a map-wide texture with `res` texels a tile. Where two
 * buildings wear the same grass it is worn barer, so alleys turn to earth. The
 * outermost texels stay clear: they run on over the scenery past the map's edge.
 */
export function wearInto(state: Pick<GameState, 'wildBelow' | 'byId' | 'buildings'>, data: Uint8Array, width: number, height: number, res: number): void {
  for (let o = 0; o < data.length; o += 4) data[o + 2] = data[o + 3] = 0;
  for (const b of state.buildings) {
    const [wear, reach, contact] = footing(b.kind, keepsGrass(state, b.id));
    const out = Math.max(reach, contact > 0 ? CONTACT_REACH : 0);
    if (out === 0) continue;
    const def = BUILDINGS[b.kind];
    // A trunk or a rock stands in the middle of its tile; anything built fills its own.
    const inset = wear === 0 ? 0.32 : 0;
    const x0 = b.x + inset, x1 = b.x + def.w - inset;
    const y0 = b.y + inset, y1 = b.y + def.h - inset;
    const i1 = Math.min(width - 1, Math.ceil((x1 + out) * res));
    const j1 = Math.min(height - 1, Math.ceil((y1 + out) * res));
    for (let j = Math.max(1, Math.floor((y0 - out) * res)); j < j1; j++) {
      const ty = (j + 0.5) / res;
      const dy = Math.max(y0 - ty, 0, ty - y1);
      for (let i = Math.max(1, Math.floor((x0 - out) * res)); i < i1; i++) {
        const tx = (i + 0.5) / res;
        const dx = Math.max(x0 - tx, 0, tx - x1);
        const d = Math.sqrt(dx * dx + dy * dy);
        const o = (j * width + i) * 4;
        if (d < reach) data[o + 2] = 255 - (255 - data[o + 2]!) * (1 - wear * (1 - d / reach));
        if (d < CONTACT_REACH) data[o + 3] = Math.max(data[o + 3]!, 255 * contact * (1 - d / CONTACT_REACH) ** 2);
      }
    }
  }
}

/**
 * The ground up close, for the terrain's fragment shader (sky.ts and wild.ts
 * give it the noise and the map): broad drifts of lighter and deeper grass,
 * grass trodden thin and then to earth around what is built, a soft shade at the
 * foot of it, and where puddles stand in the rain, mostly on worn ground.
 */
export const GROUND_COLOR = /* glsl */ `
  float broad = texture2D(uAtmoNoise, vWildAt * 0.043 + 0.31).r - 0.5;
  float fine = texture2D(uAtmoNoise, vWildAt.yx * 0.21).r - 0.5;
  float worn = wildLayers.b;
  if (vPathShade == 0.0) {
    diffuseColor.rgb *= 1.0 + broad * vec3(0.5, 0.26, 0.3) + fine * 0.16;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.18, 0.9, 0.85), smoothstep(0.05, 0.4, worn + fine * 0.35));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.54, 0.38, 0.2) * (1.0 + fine * 0.5), 0.88 * smoothstep(0.36, 0.62, worn + fine * 0.7));
  }
  diffuseColor.rgb *= 1.0 - 0.38 * wildLayers.a;
  if (uWet > 0.0) {
    float pool = broad * 0.75 + fine * 0.55 + worn * 0.07 - 0.2 + (1.0 - uWet) * 0.12;
    atmoPuddle = smoothstep(0.0, 0.035, pool) * 0.62 * uWet;
    // The rim is soaked darker before the water starts.
    diffuseColor.rgb *= 1.0 - 0.22 * smoothstep(-0.05, 0.0, pool);
  }
`;

// ---- Tufts, flowers, pebbles ------------------------------------------------

function geometryFrom(positions: number[], colors: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const normals = new Float32Array(positions.length);
  // Every face is lit like the ground it stands on, so cover never looks darker than the grass.
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

/**
 * A few blades of grass fanning out from one point. The camera never turns, so
 * the blades are built facing it: their width runs across the screen.
 */
function tuftGeometry(): THREE.BufferGeometry {
  const base = new THREE.Color(0x5e9f3c);
  const tip = new THREE.Color(0xa6dc6a);
  const positions: number[] = [];
  const colors: number[] = [];
  // Across the screen, and towards the camera, as map directions.
  const ax = Math.SQRT1_2;
  const az = -Math.SQRT1_2;
  const tx = Math.SQRT1_2;
  const tz = Math.SQRT1_2;
  const blades = [
    { at: -0.05, near: 0.0, lean: -0.05, height: 0.15, width: 0.022 },
    { at: 0.0, near: 0.02, lean: 0.01, height: 0.21, width: 0.026 },
    { at: 0.045, near: -0.01, lean: 0.06, height: 0.16, width: 0.022 },
    { at: 0.015, near: 0.045, lean: 0.035, height: 0.1, width: 0.02 },
  ];
  for (const blade of blades) {
    const ox = ax * blade.at + tx * blade.near;
    const oz = az * blade.at + tz * blade.near;
    positions.push(
      ox - ax * blade.width, 0, oz - az * blade.width,
      ox + ax * blade.width, 0, oz + az * blade.width,
      ox + ax * blade.lean, blade.height, oz + az * blade.lean,
    );
    colors.push(base.r, base.g, base.b, base.r, base.g, base.b, tip.r, tip.g, tip.b);
  }
  return geometryFrom(positions, colors);
}

/** A small flower: a stem and a flat blossom. The blossom is white so each one can be tinted. */
function flowerGeometry(): THREE.BufferGeometry {
  const stem = new THREE.Color(0x5e9f3c);
  const positions: number[] = [];
  const colors: number[] = [];
  positions.push(-0.012, 0, 0, 0.012, 0, 0, 0, 0.13, 0);
  colors.push(stem.r, stem.g, stem.b, stem.r, stem.g, stem.b, stem.r, stem.g, stem.b);
  // Blossom: a small square lying flat, square to the map, which the angled
  // camera shows as a diamond sitting on top of the stem.
  const r = 0.052;
  const y = 0.135;
  const quad = [-r, y, -r, -r, y, r, r, y, r, r, y, -r];
  for (const [a, b, c] of [[0, 1, 2], [0, 2, 3]] as const) {
    for (const i of [a, b, c]) {
      positions.push(quad[i * 3]!, quad[i * 3 + 1]!, quad[i * 3 + 2]!);
      colors.push(1, 1, 1);
    }
  }
  return geometryFrom(positions, colors);
}

// Room for as much cover as the map can hold: the whole-map copy has at most one tuft a tile.
const MAX_TUFTS = MAP_W * MAP_H;
const MAX_FLOWERS = Math.ceil(MAP_W * MAP_H * 0.4);
const PETALS = [0xffffff, 0xffe27a, 0xf7a8c8, 0xc9a7f2, 0xff9d7a];

/** Most tufts one chunk can hold: three tufts a tile. */
const TUFTS_PER_CHUNK = CHUNK * CHUNK * 3;
/** Height of the tallest tuft or flower, with room to spare. */
const COVER_HEIGHT = 0.4;
/** How far a tuft or flower near the edge of its chunk can reach past it, with room to spare. */
const COVER_REACH = 0.3;

/** Writes a matrix that scales by `size` and moves to (px, 0, pz) at instance `i`. */
function put(array: Float32Array, i: number, size: number, px: number, pz: number): void {
  const o = i * 16;
  array[o] = size; array[o + 1] = 0; array[o + 2] = 0; array[o + 3] = 0;
  array[o + 4] = 0; array[o + 5] = size; array[o + 6] = 0; array[o + 7] = 0;
  array[o + 8] = 0; array[o + 9] = 0; array[o + 10] = size; array[o + 11] = 0;
  array[o + 12] = px; array[o + 13] = 0; array[o + 14] = pz; array[o + 15] = 1;
}

/**
 * Tufts and flowers on every tile that has nothing on it. Rebuilt only when
 * something is built or cleared. Tufts draw per chunk up close (three per
 * lush tile) and as one whole-map draw zoomed out; flowers are only three
 * triangles apiece, so one whole-map instanced draw covers every zoom level.
 */
/**
 * Whether grass grows on a tile that holds building `id` (0 for none): bare
 * land and wild trees and rocks (whatever grew when the valley was made) keep
 * the grass at their feet; everything built does not. The town hall stands
 * from the start, so its id is below `wildBelow` too, but it was built.
 */
export function keepsGrass(state: Pick<GameState, 'wildBelow' | 'byId'>, id: number): boolean {
  if (id === 0) return true;
  const b = state.byId.get(id);
  return !!b && id < state.wildBelow && !isKind(b.kind, 'townhall');
}

export class GroundCover {
  private tufts: THREE.InstancedMesh;
  private flowers: THREE.InstancedMesh;
  private chunkGroup = new THREE.Group();
  private chunkTufts: (THREE.InstancedMesh | null)[] = new Array(CHUNKS_X * CHUNKS_Y).fill(null);
  private chunkBoxes: THREE.Box3[] = [];
  private tuftGeo: THREE.BufferGeometry;
  private tuftCounts = new Int32Array(CHUNKS_X * CHUNKS_Y);
  private petals = PETALS.map((hex) => new THREE.Color(hex));
  private wide = false;
  private bloom = true;

  constructor(scene: THREE.Scene, private material: THREE.Material) {
    this.chunkGroup.matrixAutoUpdate = false;
    scene.add(this.chunkGroup);
    this.tuftGeo = tuftGeometry();
    this.tufts = this.makeMesh(scene, this.tuftGeo, MAX_TUFTS, null);
    this.flowers = this.makeMesh(scene, flowerGeometry(), MAX_FLOWERS, null);
    this.flowers.setColorAt(0, this.petals[0]!);
    for (let cz = 0; cz < CHUNKS_Y; cz++) {
      for (let cx = 0; cx < CHUNKS_X; cx++) {
        this.chunkBoxes.push(new THREE.Box3(
          new THREE.Vector3(cx * CHUNK - COVER_REACH, 0, cz * CHUNK - COVER_REACH),
          new THREE.Vector3(Math.min(MAP_W, (cx + 1) * CHUNK) + COVER_REACH, COVER_HEIGHT, Math.min(MAP_H, (cz + 1) * CHUNK) + COVER_REACH),
        ));
      }
    }
  }

  private makeMesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, capacity: number, box: THREE.Box3 | null): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, this.material, capacity);
    if (box) mesh.intersectsFrustum = (frustum: THREE.Frustum) => frustum.intersectsBox(box);
    else mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.visible = false;
    parent.add(mesh);
    return mesh;
  }

  private ensureChunkTuft(c: number): THREE.InstancedMesh {
    let mesh = this.chunkTufts[c];
    if (!mesh) {
      mesh = this.makeMesh(this.chunkGroup, this.tuftGeo, TUFTS_PER_CHUNK, this.chunkBoxes[c]!);
      this.chunkTufts[c] = mesh;
    }
    return mesh;
  }

  /** Draw one mesh of tufts for the whole map (zoomed far out), or one per chunk on screen. */
  setWide(wide: boolean): void {
    if (wide === this.wide) return;
    this.wide = wide;
    this.updateVisible();
  }

  /** Whether flowers are out: none in the snow. */
  setBloom(bloom: boolean): void {
    if (bloom === this.bloom) return;
    this.bloom = bloom;
    this.updateVisible();
  }

  private updateVisible(): void {
    const wide = this.wide;
    this.tufts.visible = wide && this.tufts.count > 0;
    this.flowers.visible = this.bloom && this.flowers.count > 0;
    this.chunkGroup.visible = !wide;
    for (let c = 0; c < this.chunkTufts.length; c++) {
      const t = this.chunkTufts[c];
      if (t) t.visible = !wide && this.tuftCounts[c]! > 0;
    }
  }

  rebuild(state: GameState): void {
    const tufts = this.tufts.instanceMatrix.array as Float32Array;
    const flowers = this.flowers.instanceMatrix.array as Float32Array;
    const tints = this.flowers.instanceColor!.array as Float32Array;
    const tuftCounts = this.tuftCounts;
    tuftCounts.fill(0);
    let nTufts = 0;
    let nFlowers = 0;
    const seed = state.seed;

    const wet = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < MAP_W && y < MAP_H && state.water[tileIndex(x, y)] === 1;

    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const t = tileIndex(x, y);
        if (state.water[t]) continue;
        if (!keepsGrass(state, state.grid[t]!)) continue;
        // Keep the beach around a pond bare.
        if (wet(x - 1, y) || wet(x + 1, y) || wet(x, y - 1) || wet(x, y + 1)
          || wet(x - 1, y - 1) || wet(x + 1, y - 1) || wet(x - 1, y + 1) || wet(x + 1, y + 1)) continue;

        const c = chunkAt(x, y);
        // Meadow patches are thick with grass and flowers; elsewhere it is sparse.
        // The stony hills and the shade of the forest grow little of either.
        const region = regionAt(x, y);
        const bare = region === 'hills' || region === 'forest';
        const meadow = bare ? 0 : smoothNoise(x, y, 7, seed + 211);
        const count = meadow > 0.62 ? 3 : meadow > 0.4 ? 2 : hash2(x, y, seed + 223) < (bare ? 0.3 : 0.55) ? 1 : 0;
        if (count > 0) {
          const chunkTufts = this.ensureChunkTuft(c).instanceMatrix.array as Float32Array;
          for (let i = 0; i < count; i++) {
            const px = x + 0.12 + hash2(x * 4 + i, y, seed + 227) * 0.76;
            const pz = y + 0.12 + hash2(x, y * 4 + i, seed + 229) * 0.76;
            const size = 0.7 + hash2(x + i * 5, y + i * 11, seed + 239) * 0.8;
            // Zoomed out (the whole-map copy) a tuft is a pixel or two: one a little
            // larger stands for the tile's few, so the bigger map costs no more to draw.
            if (i === 0) put(tufts, nTufts++, size * 1.25, px, pz);
            put(chunkTufts, tuftCounts[c]!++, size, px, pz);
          }
        }

        const roll = hash2(x, y, seed + 241);
        if (roll < (meadow > 0.62 ? 0.5 : 0.07) && nFlowers < MAX_FLOWERS) {
          const px = x + 0.15 + hash2(x, y, seed + 251) * 0.7;
          const pz = y + 0.15 + hash2(x, y, seed + 257) * 0.7;
          const size = 0.8 + hash2(x, y, seed + 263) * 0.6;
          // Flowers of one colour grow together in drifts.
          const drift = Math.floor(smoothNoise(x, y, 4, seed + 269) * this.petals.length * 0.999);
          const tint = this.petals[drift]!;
          put(flowers, nFlowers, size, px, pz);
          tints[nFlowers * 3] = tint.r;
          tints[nFlowers * 3 + 1] = tint.g;
          tints[nFlowers * 3 + 2] = tint.b;
          nFlowers++;
        }
      }
    }

    this.tufts.count = nTufts;
    this.flowers.count = nFlowers;
    if (nTufts > 0) uploadFirst(this.tufts.instanceMatrix, nTufts, 16);
    if (nFlowers > 0) {
      uploadFirst(this.flowers.instanceMatrix, nFlowers, 16);
      uploadFirst(this.flowers.instanceColor!, nFlowers, 3);
    }
    for (let c = 0; c < this.chunkTufts.length; c++) {
      const chunkTufts = this.chunkTufts[c];
      if (chunkTufts) {
        chunkTufts.count = tuftCounts[c]!;
        if (tuftCounts[c]! > 0) uploadFirst(chunkTufts.instanceMatrix, tuftCounts[c]!, 16);
      }
    }
    this.updateVisible();
  }
}
