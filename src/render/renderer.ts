// Draws the village with three.js: a fixed isometric camera, one instanced draw
// call per kind of model in each map chunk on screen (one per kind for the whole
// map when zoomed far out), and a shadow map that is only redrawn when
// something on the map changes.

import * as THREE from 'three';
import { ICONS_FILE, ICON_COLUMNS, iconIndex } from '../icons';
import {
  BUILDINGS, CANAL_DIG_SECONDS, CITIZEN_BODIES, CITIZEN_CHILD_HEAD, CHILD_SIZE, CITIZEN_HEADS, CITIZEN_JOB_HEADS, MAP_H, MAP_W,
  TREE_REGROW_SECONDS, NEED_ORDER, NEED_INFO, CLOTH_COLORS, CROPS, ERAS, BASE_KIND, LEVEL_OF, PATH_STYLES, SHIPS,
  isKind, GREAT_WORK_STEPS, GREAT_WORK_TILES, type GreatWorkKind, type LandmarkKind, type BuildingKind, type CropKind, type Trade, PLOT_COUNT,
} from '../sim/defs';
import {
  buildingAt, cropStage, hallStars, hash2, inBounds, landError, landLevel, landPrice, onWildLand, plotRect, plotsBought, isReady,
  ROAD_Y, townHall as townHallOf, regionAt, ringPlotsBought, ringPriceFor, riverCentre, tileIndex,
  type Building, type CanalPhase, type Citizen, type GameState,
} from '../sim/state';
import { NO_SEA, SEA_VERSION, riverAt, riverLine, seaAt, type CoastVillage } from '../sim/coast';
import { animalModel, petOf, citizenBody, citizenHead, homeTrades, isChild, modelFor, wearsJobHead } from '../sim/variants';
import { LAST_AGE, caravanModel, citizenModel, hallStarsModel, lookAge, lookModel, merchantModel, neededAges, nextAgeFor, vehicleModel } from '../sim/looks';
import { motionOf } from './motion';
import { packAgeOf } from './pack';
import { WAGON_H, WAGON_W, caravanHere, cartSpot, merchantHere, onWagon } from '../sim/trade';
import { Herd, type WalkerPose } from './animals';
import { boundaryLook } from './boundaries';
import { HEARTHS, HEARTH_POOL, LAMP_LIGHT, LampPools, POOL, POOLS, lampColor } from './lamplight';
import { PATH, PATH_LIGHT, PATH_PAINT_GLSL, YARD, pathAt, pathCode } from './paths';
import { YARD_ERA, layYards, pavedAt } from './yards';
import { Countryside } from './countryside';
import type { View } from '../moment';
import { Hearts, MAX_PARTICLES, POST, Particles, RIVER, Ripples, SEA, TREE_ROOTS, WET, Water, type Shores } from './effects';
import { Boaters, FishShadows, WaterLights, waterPatches, windowsByWater } from './waterlife';
import { boatingWeather, lanternNight, swimmingWeather } from '../sim/water';
import { Critters, POND_Y, petYards, pondDecor, type Spot } from './life';
import { GroundCover, cornerIndex, grassColors } from './ground';
import { Detail, ModelPool, SHADOW_LAYER, type PoolParents } from './instances';
import { Birds, Fireflies, FogBanks, LampGlows, MAX_FIREFLIES, Rain, WindCurls } from './outdoors';
import { Atmosphere, skyBackdrop, type SwayShape } from './sky';
import { emptySky, isNight, skyAt, type Sky } from '../sim/weather';
import { automated } from '../sim/hands';
import { shipError, shipPicture } from '../sim/ships';
import { requestPicture, type WishSpots } from '../sim/requests';
import { buildTime, reachMore } from '../sim/research';
import { seaFog } from '../sim/vista';
import { Signs, type Sign, type SiteSign } from './signs';
import { Spots } from './spots';
import { sightHeight, tilesInSight } from './pick';
import { KEEP_RIGHT, Vehicles, type Traffic } from './traffic';
import { Visit, VisitorMesh, clockAt, type Berth } from './visitors';
import { uploadFirst } from './upload';
import { LIGHTENED, LIGHTENED_STAND_INS, NATURE, quarterTurnViews, screenCullKind, singleTurnViews } from './visible';
import { WildLand } from './wild';
import { LANDMARK_VIEW, WORLD_SPAN, fitView, fitWorld } from './view';
import { BORDER, Border } from './border';
import type { LandFile } from './landfile';
import { OWN_COLOR, patchSoil, soilUniforms } from './soil';
import { LighthouseLight, Ships } from './harbour';
import { Landmarks } from './landmarkview';
import { FINISHED, type LandmarkSteps } from '../sim/landmarks';
import { GreatWorksView, worksToLookAt } from './greatworkview';
import { GARDEN_HALF, isGreatWork, openWorks, worksToDraw, type GreatWorks } from '../sim/greatworks';
import { isWork, openSites, siteOf, siteSpot, type SiteKind } from '../sim/sites';
import { UNMARK_VERTEX, type ModelLibrary } from './models';
import { POSE, choosePose, deckHeights, poseCloth, posedBody, posedHead, toWater, writeCloth, type Pose } from './poses';
import { shadeMaterial } from './shade';
import { Grove } from './shared';
import type { Happening } from '../world-mix';

// The camera never rotates, so its axes are constants.
const ISO = new THREE.Vector3(1, 1, 1).normalize();
const FORWARD = ISO.clone().negate();
const RIGHT = new THREE.Vector3(1, 0, -1).normalize();
const UP = new THREE.Vector3().crossVectors(RIGHT, FORWARD).normalize();
const CAMERA_DISTANCE = 90;


const hasWaterChannel = (kind: BuildingKind): boolean => isKind(kind, 'fishing_dock') || isKind(kind, 'boathouse') || isKind(kind, 'water_mill');

export const MIN_SPAN = 5;
/**
 * The furthest zoom out, before the screen's own limit: zoomed out, the camera
 * stops where the screen's corners reach the map's edge (see view.ts), which
 * on a phone held sideways is well before this.
 */
export const MAX_SPAN = Math.round(Math.max(MAP_W, MAP_H) * 0.8);

/**
 * The wind in the trees, as the largest lean per unit of height across x and z
 * (see sky.ts): `TREE_SWAY.lean`, a little more for a tree scaled down.
 */
const SWAY_LEAN: [number, number] = [0.27, 0.27];
/** How trees and bushes, crops, and grass and flowers sway in the wind (see `SwayShape`). */
const TREE_SWAY: SwayShape = { from: 0.3, lean: 0.26 };
/** What stands on roots, which the drawn edge of the water keeps off. */
const ROOTED = /^(tree_|bush$)/;
const CROP_SWAY: SwayShape = { from: 0, lean: 0.24 };
const GRASS_SWAY: SwayShape = { from: 0, lean: 0.7, sinks: 0.24 };
/** How a model is stretched while it bounces into place, at its most (across, up). */
const POP_SQUASH: [number, number][] = [[0.72, 0.3], [0.85, 0.65]];
/** Samples across a model when finding what the camera sees: about one per screen pixel fully zoomed in. */
const VISIBILITY_RES = 384;
const QUARTER_VIEWS = quarterTurnViews(SWAY_LEAN, POP_SQUASH);
const CROP_VIEWS = singleTurnViews([0.26, 0.26], POP_SQUASH);
const FIXED_VIEWS = singleTurnViews([0, 0], POP_SQUASH);

/**
 * Zoomed out to this span (tiles across the short side of the screen), most
 * chunks are on screen anyway, so every model is drawn with one draw for the
 * whole map instead of one per chunk; from the second, trees and rocks are
 * drawn with their coarser far models. Each switches back a little below
 * where it switched, so a pinch that rests near the line does not flicker.
 */
const WHOLE_FROM = 20;
const FAR_FROM = 28;
const DETAIL_MARGIN = 2;
/** Vertices of a far model closer than this (tiles) are merged. */
const FAR_CELL = 0.24;
/** Samples across a far model when finding what the camera sees. */
const FAR_RES = 160;

const CITIZEN_SCALE = 1.25;
/** The signpost on wild land for sale, a little larger than life so it reads from far out. */
const LAND_SIGN = 'land_sign';
const SIGN_SCALE = 1.5;

/** Instance id of the merchant's wagon, and of the crates beside it, in their pools. Buildings have ids from 1 up. */
const CART_ID = -1;
/** A villager's marker (their wish) is listed under minus their id, which is never as low as the wagon's. */
const markOfCitizen = (id: number): number => -id;
/** The sign over a ship at anchor, by its place, and the mark on a place it is looking for: listed above every building's id. */
const SHIP_ID = 1e9;
const CHART_ID = SHIP_ID + 100;
/** Display crates, in the order they stand in a row: beside a market while there is food in store, and in front of the merchant's wagon. */
const CRATES: readonly string[] = ['produce_crate_wheat', 'produce_crate_eggs', 'produce_crate_wool'];
/** The middle of the lane in front of a caravan stop, from the stop's own middle, and how high the lane lies by age (art/build_vehicles.py). */
const CARAVAN_LANE = 0.48;
const CARAVAN_LIFT: Readonly<Record<number, number>> = { 3: 0.07, 4: 0.088, 5: 0.084, 6: 0.07 };
/** How far into the tile row in front of a market or wagon the crates stand, from its edge. */
const CRATE_DEPTH = 0.24;
/** Every model on the ponds that only stands there. */
const LILY = 'lily_pads';
const REEDS = 'reeds';

/** How long a newly placed building takes to spring up, in seconds. */
const POP_SECONDS = 0.42;
/** Crops changing growth stage give a smaller, quicker bounce. */
const CROP_POP_SECONDS = 0.3;
/** Shortest real time between crop-only shadow-map redraws, in seconds. */
const CROP_SHADOW_SECONDS = 1.0;

/** Colours of the bits that fly off a harvested field (sRGB hex): the crop, then its leaves. */
const CROP_COLORS: Record<CropKind, [number, number]> = {
  wheat: [0xe6c24a, 0xf4dc7c],
  corn: [0xf2d13c, 0x6fae3e],
  pumpkin: [0xe9762b, 0x4f9440],
  potato: [0xc9a066, 0x5f9e3f],
};
/** Model names for each crop: half grown, then ripe. */
const CROP_MODELS = Object.fromEntries(
  (Object.keys(CROPS) as CropKind[]).map((kind) => [kind, [`${kind}_mid`, `${kind}_ripe`]]),
) as Record<CropKind, [string, string]>;
/** Every crop model, which sways in the wind. */
const RIPE_WHEAT_MODEL = 'wheat_ripe';
const CROP_KEYS: ReadonlySet<string> = new Set(['sprout', ...Object.values(CROP_MODELS).flat()]);
/** Colours of the bits that fly out of a pen of any level when it is collected (sRGB hex): the product, then a second shade. */
const PRODUCT_COLORS: Partial<Record<BuildingKind, [number, number]>> = {
  coop: [0xf7ecd6, 0xd9a86a],
  sheep_pen: [0xfbf8f1, 0xe3d9c6],
  cow_pen: [0xffffff, 0xcfe4f2],
  berry_bush: [0x4a5fc1, 0xc2384f],
  forager_hut: [0xc99a6b, 0xf1e3c8],
  beehive: [0xf2b53a, 0xffe08a],
  fishing_dock: [0x9fc3d6, 0xdfeef5],
  quarry: [0xb8b2a6, 0x8d8679],
  mine: [0x6fd3e8, 0xc57be0],
};
const DUST_COLOR = 0xe9dcbb;
const SMOKE_COLOR = 0xf4f1ea;
const STEAM_COLOR = 0xffffff;
/** What is heard while an age shows what it brings (see `animateScene`). */
export type SceneCue = 'fire' | 'bell' | 'whistle' | 'light' | 'wind' | 'rise';
/** The age whose works run on steam. */
const STEAM_AGE = 4;
/** Where smoke or steam leaves each look with a chimney, relative to its centre (x, height, z). */
const CHIMNEYS: Readonly<Record<string, readonly [number, number, number]>> = {
  cottage_a1: [0, 1.64, -0.05], cottage_a2: [0.65, 1.95, -0.29], cottage_a3: [0.43, 2.18, -0.59], cottage_a4: [0.27, 2.83, -0.48], cottage_a5: [-0.52, 2.55, -0.5],
  cottage_a2_2: [-0.4, 2.25, -0.5], cottage_a2_3: [-0.4, 1.93, 0.69], cottage_a3_2: [0.63, 1.85, -0.59], cottage_a3_3: [-0.48, 2.58, -0.02],
  cottage_a4_2: [-0.38, 3, 0.23], cottage_a4_3: [-0.4, 2.76, -0.4], cottage_a5_2: [-0.69, 2.93, -0.48],
  tavern_a2: [-0.2, 1.97, -0.6], tavern_a3: [-0.4, 2.65, -0.35], bakery_a2: [-0.38, 1.58, -0.32], bakery_a3: [0, 2.43, -0.05], bakery_a4: [-0.23, 2.15, -0.35],
  woodcutter_lodge_a4: [-0.6, 2.56, -0.58], stonecutter_yard_a4: [-0.38, 2.32, -0.28], workshop_a3: [0, 2.2, -0.36], sheep_pen_a4: [1, 2.21, -1.13],
  cow_pen_a4: [0.745, 1.66, -0.8], water_mill_a4: [-0.72, 2.79, -0.66], workshop_a4: [-0.59, 1.86, -0.71], mine_a4: [0.74, 2.05, -0.81],
  basket_weaver_a4: [-0.61, 2.21, -0.82], coop_a4: [0.4, 1.19, -0.63],
};
const SMOKY: ReadonlySet<BuildingKind> = new Set(Object.keys(CHIMNEYS).map((key) => key.replace(/_a\d(_\d)?$/, '') as BuildingKind));
/** Parts that go right round, so that their boxes never need measuring again. */
const SPINS: ReadonlySet<string | undefined> = new Set(['wind', 'river', 'turn']);
/** Seconds between smoke rounds; each chimney puffs every third round. */
const SMOKE_STEP = 0.24;

/**
 * Where lamps and lanterns glow after dark, by model, relative to the middle of
 * their tile before any turn: x, height, z and the size of the glow. Each also
 * lights the ground about it (see lamplight.ts).
 */
const GLOWS: Readonly<Record<string, readonly (readonly [number, number, number, number])[]>> = {
  lamp_a1: [[0, 0.87, 0, 1.5]],
  lamp_a2: [[0.16, 0.79, 0, 1.5]],
  lamp_a3: [[0, 0.85, 0, 1.5]],
  lamp_a4: [[0, 1.14, 0, 1.6]],
  lamp_a5: [[0, 1.16, 0, 1.8]],
  lamp_a6: [[0, 1.11, 0.23, 1.6]],
  lamp_a7: [[0, 0.8, 0, 1.7]],
  lantern_post: [[0, 0.6, 0, 1.2]],
  lantern_string: [[-0.308, 0.8, 0, 0.7], [0, 0.74, 0, 0.7], [0.308, 0.8, 0, 0.7]],
  // The later looks of the church, the bandstand and the fair (art/build_ages_leisure.py).
  chapel_a3: [[-0.38, 0.8, 1.15, 0.9], [0.38, 0.8, 1.15, 0.9]], chapel_a5: [[-0.74, 0.76, 1.26, 0.9], [0.74, 0.76, 1.26, 0.9]], chapel_a6: [[0.1, 0.12, 1.16, 0.9]],
  bandstand_a3: [[0, 1.1, 0, 1.7]], bandstand_a5: [[0, 1, 0.5, 1.9]], bandstand_a6: [[0, 1.6, -0.29, 1.9]],
  festival_tent_a3: [[0, 1.2, 0, 1.9]], festival_tent_a5: [[0, 1.37, -0.27, 2.4], [0.4, 0.46, 0.69, 0.8]], festival_tent_a6: [[0, 1.55, 0, 1.9]],
  // The lamps that hang on what is there for show (`lamp` in art/build_buildings.py).
  paper_lantern: [[0, 0.3, 0, 0.8]], garden: [[0.66, 0.75, -0.34, 1]], bandstand: [[0, 1.1, 0, 1.7]],
  chapel: [[-0.61, 0.85, 1.17, 0.9], [0.61, 0.85, 1.17, 0.9]], festival_tent: [[-0.47, 0.9, 0.86, 0.9], [0.47, 0.9, 0.86, 0.9]],
};
/** The quickest the weather may change on screen (share of its range a second) and the wind come round (radians a second). */
const WEATHER_PACE = 0.7;
const WIND_TURN_PACE = 0.025;
const towards = (from: number, to: number, step: number): number => (Math.abs(to - from) <= step ? to : from + Math.sign(to - from) * step);
/** Wind strength (0 to 1) as tiles per second, for what it carries. */
const WIND_SPEED = 2.2;
/** Ambient bits (leaves, splashes, dust) only while fewer specks than this are alive, so bursts always have room. */
const AMBIENT_CAP = MAX_PARTICLES * 0.4;
/** Leaves and petals the wind blows off the trees. */
const WIND_LEAF_COLORS = [0x6fae3e, 0x8cc752, 0xc9c24a, 0xe0a33a, 0xf6a6c1, 0xfff6e8];
/** Autumn leaves, falling far more often (see sky.ts `autumn`). */
const AUTUMN_LEAF_COLORS = [0xe0a33a, 0xd9702c, 0xc4472a, 0xe8c24a, 0xa8562a, 0xf0b040];
/** Blossom on the spring wind. */
const SPRING_PETAL_COLORS = [0xf6a6c1, 0xfff6e8, 0xf9c8d8, 0x8cc752];
const RAIN_SPLASH_COLOR = 0xdfeaf4;

/**
 * The shared model material with the wind added: the higher a point is on the
 * model, the further it leans (see sky.ts). Only the picture moves; shadows on
 * the ground stay put, which at this size reads as stillness under a swaying crown.
 */
function swayMaterial(wild: WildLand, atmosphere: Atmosphere, shape: SwayShape, snowHold = 1, ripe = false): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    wild.patch(shader, snowHold);
    atmosphere.patchSway(shader, shape);
    if (ripe) shader.uniforms.uRipe = { value: 1 };
  };
  material.customProgramCacheKey = () => 'sway-wild';
  return material;
}

const SPARKLE_COLOR = 0xfff7c9;
/** Colours of the leaves and petals thrown up when a plot of land is bought (sRGB hex). */
const LAND_COLORS = [0x8ed45e, 0xb5e07a, 0xffe08a, 0xf6a6c1];
/** Confetti and firework colours for a new era (sRGB hex). */
const FESTIVE_COLORS = [0xff6b6b, 0xffd166, 0x6bd0ff, 0x8ef0a0, 0xd59bff, 0xffffff];
/** Firework shells over the town hall when the village reaches a new era, and how far apart they go off (seconds). */
const ERA_SHELLS = 7;
const ERA_SHELL_GAP = 0.42;
/** Sparks in each shell. */
const SHELL_SPARKS = 34;
/** Era transformation timing (seconds) and ground-wave band width (tiles). */
const ERA_HALL_SWAP = 0.28;
const ERA_HALL_POP = 0.56;
const ERA_BEAM_SECONDS = 1.05;
const ERA_WAVE_START = 0.3;
const ERA_MIN_WAVE = 1.85;
const ERA_MAX_WAVE = 3.0;
const ERA_OUTER_WAVE = 0.4;
const ERA_SQUASH_SEC = 0.16;
const ERA_POP_SEC = 0.42;
const ERA_HOP_SEC = 0.5;
const ERA_WAVE_FEATHER = 2.4;
const ERA_RING_BAND = 3.2;
const ERA_SHADOW_STEP = 0.2;
/** Quiet-frame shader and next-age VBO warmup starts strictly after the first 10 seconds of play. */
const WARMUP_AFTER_SECONDS = 10;

const ERA_WAVE_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec2 vLocal;
void main() {
  vUv = uv;
  vLocal = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const ERA_WAVE_FRAGMENT = /* glsl */ `
uniform float uOpacity;
uniform float uTime;
uniform float uRadius;
uniform float uOuter;
uniform float uBand;
varying vec2 vUv;
varying vec2 vLocal;
void main() {
  if (uOuter <= 0.0) {
    float fadeY = pow(1.0 - vUv.y, 1.65);
    float shimmer = 0.8 + 0.2 * sin(vUv.x * 37.699 + uTime * 3.5);
    float base = smoothstep(0.0, 0.12, vUv.y) * 0.55 + 0.45;
    vec3 color = mix(vec3(1.0, 0.96, 0.8), vec3(1.0, 0.84, 0.4), vUv.y);
    gl_FragColor = vec4(color, fadeY * shimmer * base * uOpacity);
  } else {
    float d = length(vLocal) * uOuter;
    float diff = d - uRadius;
    float crest = exp(-(diff * diff) / (0.28 * uBand * uBand));
    float trail = smoothstep(-uBand, 0.0, diff) * step(diff, 0.25) * 0.35;
    vec3 color = mix(vec3(1.0, 0.78, 0.25), vec3(1.0, 0.94, 0.62), crest);
    gl_FragColor = vec4(color, clamp(crest * 0.85 + trail, 0.0, 1.0) * uOpacity);
  }
}`;

interface EraItem {
  building: Building;
  oldKey: string;
  newKey: string;
  turns: number;
  extraKey: string | null;
  extraTurns: number;
  delay: number;
  /** 0 waiting in old model, 1 squashing old model, 2 popping new model, 3 settled in new model. */
  phase: 0 | 1 | 2 | 3;
  isHall: boolean;
  cx: number;
  cy: number;
  w: number;
  h: number;
  roof: number;
}

interface EraTransition {
  originX: number;
  originZ: number;
  fromEra: number;
  toEra: number;
  start: number;
  /** Seconds of the light on its way: over the town, and in all; and how far each reaches. */
  waveDur: number;
  townDur: number;
  townRadius: number;
  maxRadius: number;
  settleAt: number;
  shadowAt: number;
}

/** Eases from 0 to 1, overshooting a little before it settles. */
function springOut(t: number): number {
  const u = Math.min(1, Math.max(0, t)) - 1;
  return 1 + 2.9 * u * u * u + 1.9 * u * u;
}

export interface Ghost {
  kind: BuildingKind;
  x: number;
  y: number;
  valid: boolean;
  /** Only a suggestion of where it could go (drawn fainter than one under a finger). */
  faint?: boolean;
  /** Held up off the ground, being moved. */
  lifted?: boolean;
  /** The crop on a field being moved, as drawn. */
  crop?: string | null;
}

export interface Quality {
  shadows: boolean;
  /** Upper limit on device pixel ratio (3 = full iPhone sharpness). */
  maxPixelRatio: number;
}

interface PartMotion extends WalkerPose {
  start: number;
  pool?: ModelPool;
  leaf: THREE.Mesh;
  axis: THREE.Vector3;
  kind: 'swing' | 'shake' | 'spin';
  angle: number;
}

interface Drawn {
  kind: BuildingKind;
  constructing: boolean;
  key: string;
  /** The tile it was drawn on: buildings move when the village is rearranged. */
  x: number;
  y: number;
  /** Quarter turns of the model (fences and walls that follow their row). */
  turns: number;
  /** A second model laid over the first where a fence or wall meets three or four others; drawn with id -id. */
  extraKey: string | null;
  extraTurns: number;
  cropKey: string | null;
  /** True when water runs through it (see `hasWaterChannel`): the pond's surface is made again when it goes. */
  channel: boolean;
  /** False until the field's crop has been drawn once, so loading a village does not bounce every crop. */
  cropSeen: boolean;
}

/** A model that is still bouncing into place. */
interface Pop {
  building: Building;
  /** True when the crop on a field is bouncing, false for the building itself. */
  crop: boolean;
  start: number;
}

export type WiggleMode = 'bounce' | 'sway' | 'shake';

/** A tapped building, tree, rock, decor piece or crop doing a quick reaction wiggle. */
interface Wiggle {
  building: Building | null; // null for the merchant's wagon
  mode: WiggleMode;
  crop: boolean;
  start: number;
}

const WIGGLE_SECONDS = 0.4;
const LEAF_COLORS = [0x6bb847, 0x8ed45e, 0xc3e069];
const APPLE_COLOR = 0xe8483c;
const ROCK_DUST_COLORS = [0xb9b0a1, 0xd8d1c5];
const SPLASH_COLOR = 0xdff5ff;

export type PickedEntity =
  | { type: 'citizen'; id: number; x: number; y: number }
  | { type: 'animal'; penId: number; index: number; animal: 'chicken' | 'sheep' | 'cow'; x: number; y: number }
  | { type: 'pet'; homeId: number; model: 'dog' | 'cat'; x: number; y: number }
  | { type: 'duck'; id: number; x: number; y: number };

const pickPt = { x: 0, y: 0 };
// Finger-sized screen-space hit radii (CSS px), sized to each creature so pets
// and pen animals do not steal taps meant for the building beside/behind them.
const PICK_CITIZEN_PX = 18;
const PICK_ANIMAL_PX = 11;
const PICK_PET_PX = 13;
const PICK_DUCK_PX = 18;
/** How far from the middle of a floating marker (about 10 px in radius) a finger on open ground still means it. */
const PICK_MARKER_PX = 16;
/** How far off a small thing a finger may land and still mean it. */
const PICK_SLACK_PX = 6;
interface Words { left: number; top: number; right: number; bottom: number }
/** Where on a building to look for a point that shows, in parts of its width and depth: the middle first, then towards the viewer and to the sides. */
const POINTS_ON: readonly (readonly [number, number])[] = [[0.5, 0.5], [0.7, 0.7], [0.85, 0.5], [0.5, 0.85], [0.3, 0.6], [0.6, 0.3], [0.2, 0.2]];
/** Ground nearer to the top of the screen than this (pixels) has no sign. */
const SIGN_TOP = 88;
/** How far the largest sign, a wish's bubble, reaches to a side and up from the ground it belongs to (pixels). */
const SIGN_HALF = 24;
const SIGN_UP = 64;
/** The bubble of a wish is this much larger than the other signs. */
const WISH_SIZE = 2;
/** Markers float over everything: higher than any model. */
const PICK_MARKER_HEIGHT = 99;
/** How high over the water the sign of a ship floats, and how near its middle a finger means the ship (tiles). */
const SHIP_SIGN_HEIGHT = 3.4;
const SHIP_REACH = 1.6;
/** How much nearer the viewer (tiles along x + y + height) a model must be to hide a creature, whose own body is not flat. */
const PICK_HIDDEN = 1.5;

/** What a finger on the map touched. `height` is how far above the ground, 0 for the ground itself and what lies flat on it. */
export interface Touched {
  building: Building | null;
  height: number;
  /** The merchant's wagon. */
  cart: boolean;
  /** A picture floating over it was touched, not the thing itself. */
  marker?: boolean;
  /** The villager whose wish floats there. */
  citizen?: number;
  /** The ship at anchor whose sign it is, from 0. */
  ship?: number;
  /** The place on a map from the sea. */
  chart?: { x: number; y: number };
}

const tmpMatrix = new THREE.Matrix4();
const tmpTiltMatrix = new THREE.Matrix4();
const tmpPosition = new THREE.Vector3();
const tmpQuaternion = new THREE.Quaternion();
const tmpScale = new THREE.Vector3();
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
/**
 * The second piece of a fence or wall junction is drawn this much larger, so
 * where it lies along the first the two never share a surface (which would
 * flicker).
 */
const EXTRA_PIECE_SCALE = 1.02;
/** The town hall that wears the stars it earns. */
const LAST_HALL = `townhall_a${LAST_AGE}`;
/** Tiles a piece being moved is brought towards the viewer: more than any roof is high. */
const HELD_IN_FRONT = 8;

/** The sea and the river of a village, on the map and past it, for the water's surface. `stacks`: rocks standing in the sea. */
function shoresOf(coast: CoastVillage, stacks: readonly (readonly number[])[], land: Pick<Shores, 'inland' | 'joins'>): Shores {
  const rocks = new Set(stacks.map(([x, z]) => `${Math.floor(x!)} ${Math.floor(z!)}`));
  // The old river runs down the map; the river of a village made by the sea runs up it and out.
  const down = coast.waterVersion < SEA_VERSION;
  return {
    key: `${coast.seed} ${coast.waterVersion} ${coast.headlands}`,
    inland: (x, z) => land.inland(x, z),
    joins: (x, y) => land.joins(x, y),
    tile: (x, y) => {
      if (seaAt(coast, x, y)) return WET | SEA | (rocks.has(`${x} ${y}`) ? POST : 0);
      return (y < 0 || y >= MAP_H) && riverAt(coast, x, y) ? WET | RIVER : 0;
    },
    flow: (y, out) => {
      const line = down ? riverCentre : riverLine;
      const slope = line(y + 0.5, coast.seed) - line(y - 0.5, coast.seed);
      const length = Math.hypot(slope, 1) * (down ? 1 : -1);
      out.x = slope / length;
      out.y = 1 / length;
    },
  };
}

function srgb(hex: number): THREE.Color {
  return new THREE.Color(hex);
}

/** Lines round every tile of the map, or of the plots in `owned` only. */
function gridGeometry(owned?: Uint8Array): THREE.BufferGeometry {
  const points: number[] = [];
  const lines = (x: number, y: number, w: number, h: number): void => {
    for (let i = 0; i <= w; i++) points.push(x + i, 0.02, y, x + i, 0.02, y + h);
    for (let i = 0; i <= h; i++) points.push(x, 0.02, y + i, x + w, 0.02, y + i);
  };
  if (!owned) lines(0, 0, MAP_W, MAP_H);
  else {
    for (let plot = 0; plot < PLOT_COUNT; plot++) {
      const r = plotRect(plot);
      if (owned[plot]) lines(r.x, r.y, r.w, r.h);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return geometry;
}

let atlas: HTMLImageElement | undefined;

/** A picture on a round spot of `background`, or with '' the picture alone. */
function iconTexture(emoji: string, background: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  if (background) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 8, 0, Math.PI * 2);
    ctx.fillStyle = background;
    ctx.shadowColor = 'rgba(40, 30, 20, 0.45)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 3;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#fffdf4';
    ctx.lineWidth = 7;
    ctx.stroke();
  }
  const edge = background ? 22 : 4;
  const texture = new THREE.CanvasTexture(canvas);
  if (!atlas) {
    atlas = new Image();
    atlas.src = import.meta.env.BASE_URL + ICONS_FILE;
  }
  const image = atlas;
  const tile = iconIndex(emoji);
  const draw = () => {
    const side = image.naturalWidth / ICON_COLUMNS;
    ctx.drawImage(image, (tile % ICON_COLUMNS) * side, Math.floor(tile / ICON_COLUMNS) * side, side, side, edge, edge, size - 2 * edge, size - 2 * edge);
    texture.needsUpdate = true;
  };
  if (image.complete && image.naturalWidth) draw();
  else image.addEventListener('load', draw, { once: true });
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** The bubble of a wish: warm, with a white edge, and its tail to the villager's head. The picture of the wish goes into it. */
function bubbleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  ctx.beginPath();
  ctx.moveTo(62, 116);
  ctx.lineTo(80, BUBBLE_TIP);
  ctx.lineTo(98, 116);
  ctx.roundRect(12, 10, 136, 108, 34);
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(40, 30, 20, 0.45)';
  ctx.shadowBlur = 7;
  ctx.shadowOffsetY = 3;
  ctx.strokeStyle = '#fffdf4';
  ctx.lineWidth = 12;
  ctx.stroke();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#ffd36e';
  ctx.fill('nonzero');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
/** Where its tail ends and where its middle is, down the 160 pixels of the picture. */
const BUBBLE_TIP = 146;
const BUBBLE_MIDDLE = 64;

/** A green tick: what the villager wishes for is there and can be given. */
function tickTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.beginPath();
  ctx.arc(32, 32, 25, 0, Math.PI * 2);
  ctx.fillStyle = '#5a9a2f';
  ctx.fill();
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = '#fffdf4';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(20, 33);
  ctx.lineTo(29, 42);
  ctx.lineTo(45, 23);
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Shared quad geometry for every floating icon layer. */
let iconQuad: THREE.PlaneGeometry | null = null;

/** Camera-facing icons floating over the map, one draw call per icon. Lazily initialised on first use. */
class IconLayer {
  private mesh: THREE.InstancedMesh | null = null;
  private capacity = 64;
  private material: THREE.MeshBasicMaterial | null = null;
  private hadAny = false;
  count = 0;

  constructor(private scene: THREE.Scene, private picture: () => THREE.Texture, private order = 20) {}

  private ensureMesh(): THREE.InstancedMesh {
    if (!this.mesh) {
      iconQuad ??= new THREE.PlaneGeometry(1, 1);
      this.material = new THREE.MeshBasicMaterial({
        map: this.picture(), transparent: true, depthTest: false, depthWrite: false,
      });
      this.mesh = this.make(this.capacity);
    }
    return this.mesh;
  }

  private make(capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(iconQuad!, this.material!, capacity);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = this.order;
    mesh.count = 0;
    mesh.visible = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(mesh);
    return mesh;
  }

  begin(): void {
    this.count = 0;
  }

  push(x: number, y: number, z: number, size: number, facing: THREE.Quaternion): void {
    let mesh = this.ensureMesh();
    if (this.count >= this.capacity) {
      // A big village can have more of one icon than fit: make room, keeping what is already placed.
      const old = mesh;
      this.capacity *= 2;
      mesh = this.make(this.capacity);
      this.mesh = mesh;
      (mesh.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
      this.scene.remove(old);
      old.dispose();
    }
    tmpPosition.set(x, y, z);
    tmpScale.set(size, size, size);
    tmpMatrix.compose(tmpPosition, facing, tmpScale);
    mesh.setMatrixAt(this.count++, tmpMatrix);
  }

  end(): void {
    if (!this.mesh) return;
    if (this.count === 0) {
      if (this.hadAny) {
        this.mesh.count = 0;
        this.mesh.visible = false;
        this.hadAny = false;
      }
      return;
    }
    this.hadAny = true;
    this.mesh.count = this.count;
    this.mesh.visible = true;
    uploadFirst(this.mesh.instanceMatrix, this.count, 16);
  }
}

/** Every head a villager can wear: the usual ones, then one per trade, then the child's. */
const HEADS: readonly string[] = [...CITIZEN_HEADS, ...Object.values(CITIZEN_JOB_HEADS), CITIZEN_CHILD_HEAD];
const CROWD_MODELS: readonly string[] = [...CITIZEN_BODIES, ...HEADS];
const JOB_HEAD_INDEX = Object.fromEntries(
  (Object.keys(CITIZEN_JOB_HEADS) as Trade[]).map((trade) => [trade, HEADS.indexOf(CITIZEN_JOB_HEADS[trade])]),
) as Record<Trade, number>;
const CHILD_HEAD_INDEX = HEADS.length - 1;
/** Appends an axis-aligned box with flat vertex colors to non-indexed arrays. */
function pushBox(
  pos: number[], norm: number[], col: number[],
  cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, rgb: THREE.Color,
): void {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.translate(cx, cy, cz);
  const ni = g.toNonIndexed();
  const p = ni.getAttribute('position');
  const n = ni.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    pos.push(p.getX(i), p.getY(i), p.getZ(i));
    norm.push(n.getX(i), n.getY(i), n.getZ(i));
    col.push(rgb.r, rgb.g, rgb.b);
  }
  g.dispose();
  ni.dispose();
}

function buildVertexColored(pos: number[], norm: number[], col: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Procedural fallback shovel until art/models/tool_shovel.glb lands. */
function proceduralShovelGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];
  const wood = srgb(0x8c5a32);
  const steel = srgb(0xa8b0b8);
  pushBox(pos, norm, col, 0, 0.34, 0, 0.045, 0.56, 0.045, wood);
  pushBox(pos, norm, col, 0, 0.62, 0, 0.14, 0.045, 0.045, wood);
  pushBox(pos, norm, col, 0, 0.07, 0, 0.18, 0.2, 0.03, steel);
  return buildVertexColored(pos, norm, col);
}

/** Procedural fallback dirt mound until art/models/dirt_mound.glb lands. */
function proceduralDirtMoundGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];
  const earth = srgb(0x7c5838);
  const top = srgb(0x946b44);
  pushBox(pos, norm, col, 0, 0.06, 0, 0.58, 0.12, 0.52, earth);
  pushBox(pos, norm, col, 0.03, 0.14, -0.02, 0.38, 0.09, 0.34, top);
  return buildVertexColored(pos, norm, col);
}

/** Four corner stakes with bright twine flags marking a planned canal tile. */
function proceduralStakeGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];
  const wood = srgb(0x9d6b3c);
  const flag = srgb(0x52c8f5);
  const o = 0.42;
  for (const [sx, sz] of [[-o, -o], [o, -o], [-o, o], [o, o]] as const) {
    pushBox(pos, norm, col, sx, 0.16, sz, 0.055, 0.32, 0.055, wood);
  }
  pushBox(pos, norm, col, 0, 0.24, -o, o * 2, 0.025, 0.025, flag);
  pushBox(pos, norm, col, 0, 0.24, o, o * 2, 0.025, 0.025, flag);
  pushBox(pos, norm, col, -o, 0.24, 0, 0.025, 0.025, o * 2, flag);
  pushBox(pos, norm, col, o, 0.24, 0, 0.025, 0.025, o * 2, flag);
  return buildVertexColored(pos, norm, col);
}

/** Flat wooden plank footway where a path crosses a filled canal tile. */
function proceduralPlankCrossingGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];
  const plankA = srgb(0xc89a60);
  const plankB = srgb(0xb58750);
  const rail = srgb(0x7c532c);
  for (let i = 0; i < 4; i++) {
    pushBox(pos, norm, col, 0, 0.035, -0.36 + i * 0.24, 0.94, 0.04, 0.19, i % 2 ? plankB : plankA);
  }
  pushBox(pos, norm, col, -0.42, 0.06, 0, 0.06, 0.05, 0.96, rail);
  pushBox(pos, norm, col, 0.42, 0.06, 0, 0.06, 0.05, 0.96, rail);
  return buildVertexColored(pos, norm, col);
}

/** Where a villager sits on a bench: to the left or right of its middle, how far in front of it, and how high (tiles). */
const SEAT_SIDE = 0.2;
const SEAT_FRONT = 0.06;
const SEAT_HIGH = 0.17;
/** How far from the middle of a tile they stand who have something to do there. */
const CORNER = 0.21;
/** How often a villager with a wish waves, and for how long (seconds). */
const WISH_WAVE_EVERY = 7;
const WISH_WAVE_SECONDS = 2.4;

/** What the picture remembers of a villager. */
interface Bearing {
  yaw: number;
  /** How far they are drawn from where the rules have them. */
  x: number;
  y: number;
  /** The building they have stopped at, 0 for none, and the pose they take there. */
  doing: number;
  pose: Pose;
  /** The pose the body shows, and how far it has come (0 to 1). */
  shown: Pose;
  coming: number;
  /** The way they turn for it. */
  face: number;
  seat: number;
  seatX: number;
  seatY: number;
  /** How high the boards under them lie, on a jetty or a bridge. */
  deck: number;
}

/**
 * All villagers: a body (its cloth tinted per villager) and a head, each picked
 * per villager from the variants, in the clothes of the village's age, and a
 * soft ground shadow. One instanced draw per body or head model that is in use,
 * and one for the shadows.
 */
class Crowd {
  private bodies: THREE.InstancedMesh[] = [];
  private heads: THREE.InstancedMesh[] = [];
  private shovels!: THREE.InstancedMesh;
  private shovelGeometry: THREE.BufferGeometry;
  private shadow: THREE.InstancedMesh;
  private bodyCounts = new Int32Array(CITIZEN_BODIES.length);
  private headCounts = new Int32Array(HEADS.length);
  private capacity = 0;
  private drawn = new WeakMap<Citizen, Bearing>();
  private step = { x: 0, y: 0 };
  /** Seconds each still has to wave, counted while they can be seen. */
  private waves = new Map<number, number>();
  /** Who has which spot: the halves of a bench (its id * 2, and 1 more), and the corners of a tile (below 0, see `spot`). */
  private seats = new Map<number, Citizen>();
  /** Tiles with boards over the water, and how high those lie. */
  private decks: ReadonlyMap<number, number> = new Map();
  private decksRev = -1;
  private decksAge = 0;
  private decksOf: GameState | null = null;
  /** Bodies and heads as they are drawn: with arms and hands that move, and tools. */
  private posed = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
  private pokes = new Map<number, number>();
  /** The age whose clothes they wear, and its colours (0 until first dressed). */
  private age = 0;
  private targetAge = 0;
  private modelsVersion = -1;
  private hadReal = false;
  private tints = CLOTH_COLORS[0]!.map(srgb);
  private emptyGeometry = new THREE.BufferGeometry();
  private shadowGeometry: THREE.BufferGeometry;
  private shadowMaterial: THREE.Material;

  get drawnAge(): number {
    return this.age;
  }

  constructor(private scene: THREE.Scene, private models: ModelLibrary, private material: THREE.Material, private cloth: THREE.Material) {
    this.shadowGeometry = new THREE.CircleGeometry(0.5, 12).rotateX(-Math.PI / 2);
    this.shadowMaterial = shadeMaterial(0.28);
    // Prefer the artist's tool_shovel model, then tool_pickaxe stand-in, then procedural fallback.
    this.shovelGeometry = models.has('tool_shovel')
      ? models.get('tool_shovel')
      : models.has('tool_pickaxe')
        ? models.get('tool_pickaxe')
        : proceduralShovelGeometry();
    this.shadow = undefined as unknown as THREE.InstancedMesh;
    this.allocate(64);
  }

  private allocate(capacity: number): void {
    for (const old of [...this.bodies, ...this.heads, this.shovels, this.shadow]) {
      if (old) {
        this.scene.remove(old);
        old.dispose();
      }
    }
    const make = (geometry: THREE.BufferGeometry, material: THREE.Material): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geometry, material, capacity);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.count = 0;
      mesh.visible = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(mesh);
      return mesh;
    };
    const geomFor = (key: string): THREE.BufferGeometry =>
      this.age > 0 ? this.models.get(this.models.resolve(citizenModel(key, this.age))) : this.emptyGeometry;
    const colored = (geometry: THREE.BufferGeometry): THREE.InstancedMesh => {
      const mesh = make(geometry, this.cloth);
      mesh.setColorAt(0, this.tints[0]!);
      mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      return mesh;
    };
    // Every villager could have the same body, so each mesh holds them all.
    this.bodies = CITIZEN_BODIES.map((key) => colored(this.pose(geomFor(key))));
    this.heads = HEADS.map((key, i) => colored(this.pose(geomFor(key), i)));
    this.shovels = make(this.shovelGeometry, this.material);
    this.shadow = make(this.shadowGeometry, this.shadowMaterial);
    this.shadow.renderOrder = 1;
    this.capacity = capacity;
  }

  /**
   * Puts everyone in the clothes of an age (1 is the first), resolving bodies
   * and heads together to one loaded age so a villager never mixes ages.
   * Re-checks when a new age pack finishes loading. Zero work per steady frame.
   */
  dress(age: number): void {
    if (age === this.targetAge && this.modelsVersion === this.models.version) return;
    this.targetAge = age;
    this.modelsVersion = this.models.version;
    const drawn = this.models.resolveAge(age, CROWD_MODELS);
    const real = this.models.has(citizenModel(CITIZEN_BODIES[0]!, drawn));
    if (drawn === this.age && (this.hadReal || !real)) return;
    this.age = drawn;
    this.hadReal = real;
    this.tints = CLOTH_COLORS[drawn - 1]!.map(srgb);
    for (let i = 0; i < this.bodies.length; i++) {
      this.bodies[i]!.geometry = this.pose(this.models.get(this.models.resolve(citizenModel(CITIZEN_BODIES[i]!, drawn))));
    }
    for (let i = 0; i < this.heads.length; i++) {
      this.heads[i]!.geometry = this.pose(this.models.get(this.models.resolve(citizenModel(HEADS[i]!, drawn))), i);
    }
  }

  /** Pre-builds and returns posed body/head geometries for `age` when loaded, for quiet-frame warmup. */
  warmGeometries(age: number): THREE.BufferGeometry[] {
    if (!this.models.hasAge(age)) return [];
    const out: THREE.BufferGeometry[] = [];
    for (let i = 0; i < CITIZEN_BODIES.length; i++) {
      const key = this.models.resolve(citizenModel(CITIZEN_BODIES[i]!, age));
      if (this.models.has(key)) out.push(this.pose(this.models.get(key)));
    }
    for (let i = 0; i < HEADS.length; i++) {
      const key = this.models.resolve(citizenModel(HEADS[i]!, age));
      if (this.models.has(key)) out.push(this.pose(this.models.get(key), i));
    }
    return out;
  }

  /** A body, or the head with this number, as it is drawn. */
  private pose(geometry: THREE.BufferGeometry, head = -1): THREE.BufferGeometry {
    let body = this.posed.get(geometry);
    if (!body) this.posed.set(geometry, body = head < 0 ? posedBody(geometry) : posedHead(geometry, head === CHILD_HEAD_INDEX));
    return body;
  }

  /** Lets one villager wave for this many seconds, from when they are next out of doors. */
  wave(id: number, seconds: number): void {
    this.waves.set(id, Math.max(seconds, this.waves.get(id) ?? 0));
  }

  /** What a villager who has just stopped does there, and which way they turn for it. Asked once for each stop. */
  private settle(state: GameState, c: Citizen, d: Bearing): void {
    d.pose = POSE.none;
    if (d.seat) this.seats.delete(d.seat);
    d.seat = d.seatX = d.seatY = 0;
    const at = d.doing ? state.byId.get(d.doing) : undefined;
    const pose = choosePose(c, at);
    if (!at || pose === POSE.none) return;
    const def = BUILDINGS[at.kind];
    if (pose === POSE.fish) {
      if (!toWater(state, c.x, c.y, this.step)) return;
      d.face = Math.atan2(this.step.x, this.step.y);
    } else if (pose === POSE.sit) {
      const seat = this.spot(state, c, at.id * 2, 2);
      if (seat === 0) return;
      d.seat = seat;
      d.seatX = at.x + 0.5 + (seat % 2 ? SEAT_SIDE : -SEAT_SIDE) - c.x;
      d.seatY = at.y + 0.5 + SEAT_FRONT - c.y;
      d.face = 0;
    } else {
      // To the nearest side of the building, not its middle: that may lie far to the left or right.
      const x = Math.min(at.x + def.w - 0.5, Math.max(at.x + 0.5, c.x)), y = Math.min(at.y + def.h - 0.5, Math.max(at.y + 0.5, c.y));
      d.face = Math.atan2(x - c.x, y - c.y);
    }
    if (pose !== POSE.sit) {
      // Several may stop on one tile: each takes a corner of it, so that nobody stands in another.
      d.seat = this.spot(state, c, -4 * (Math.floor(c.y) * MAP_W + Math.floor(c.x) + 1), 4);
      if (d.seat) {
        d.seatX = d.seat & 1 ? CORNER : -CORNER;
        d.seatY = d.seat & 2 ? CORNER : -CORNER;
      }
    }
    d.pose = pose;
  }

  /** Takes the first free one of `count` spots from `first` on, or gives 0. */
  private spot(state: GameState, c: Citizen, first: number, count: number): number {
    for (let key = first; key < first + count; key++) {
      const who = this.seats.get(key);
      if (who && who !== c && who.state === 'visiting' && who.dest && this.drawn.get(who)?.seat === key && state.citizens.includes(who)) continue;
      this.seats.set(key, c);
      return key;
    }
    return 0;
  }

  /** Makes one villager do a quick friendly hop and squash-and-stretch. */
  poke(id: number, time: number): void {
    this.pokes.set(id, time);
  }

  /** `trades`: the trade of each home near a workplace (see `homeTrades`); some of its villagers wear its hat. */
  update(state: GameState, trades: ReadonlyMap<number, Trade>, alpha: number, time: number, dt: number, traffic: Traffic): number {
    const citizens = state.citizens;
    if (state !== this.decksOf || state.rev !== this.decksRev || this.age !== this.decksAge) {
      // Another village: its people have taken no seat yet.
      if (state !== this.decksOf) this.seats.clear();
      this.decksOf = state;
      this.decksRev = state.rev;
      this.decksAge = this.age;
      this.decks = deckHeights(state, this.age);
    }
    if (citizens.length > this.capacity) {
      let capacity = this.capacity;
      while (capacity < citizens.length) capacity *= 2;
      this.allocate(capacity);
    }
    const shadows = this.shadow.instanceMatrix.array as Float32Array;
    const bodyCounts = this.bodyCounts;
    const headCounts = this.headCounts;
    bodyCounts.fill(0);
    headCounts.fill(0);
    const turn = Math.min(1, dt * 10);
    const shovelMats = this.shovels.instanceMatrix.array as Float32Array;
    let shovelCount = 0;
    let n = 0;
    for (const c of citizens) {
      if (c.hidden) continue;
      // They keep to the right on a path with traffic, and step out of the way of vehicles.
      traffic.stepAside(c, this.step);
      let stepX = this.step.x, stepY = this.step.y;
      let d = this.drawn.get(c);
      if (!d) this.drawn.set(c, d = { yaw: Math.atan2(c.dirX, c.dirY), x: 0, y: 0, doing: 0, pose: POSE.none, shown: POSE.none, coming: 0, face: 0, seat: 0, seatX: 0, seatY: 0, deck: 0 });
      const doing = c.state === 'visiting' && !c.walking ? c.dest : 0;
      if (doing !== d.doing) {
        d.doing = doing;
        this.settle(state, c, d);
      }
      // At a landmark, past the map's edge, they already face what they build.
      const beyond = c.state === 'beyond';
      let pose = beyond && c.working ? POSE.hammer : d.pose;
      if ((c.greetTimer ?? 0) > 0) pose = POSE.wave;
      else if (this.waves.size > 0) {
        const left = this.waves.get(c.id);
        if (left !== undefined) {
          pose = POSE.wave;
          if (left > dt) this.waves.set(c.id, left - dt);
          else this.waves.delete(c.id);
        }
      }
      // One pose goes before the next comes.
      d.coming = pose !== POSE.none && pose === d.shown ? Math.min(1, d.coming + dt * 4) : Math.max(0, d.coming - dt * 5);
      if (d.coming === 0) d.shown = pose;
      const sitting = d.shown === POSE.sit ? d.coming : 0;
      if (d.pose !== POSE.none) { stepX = d.seatX; stepY = d.seatY; }
      d.x += (stepX - d.x) * Math.min(1, dt * 7);
      d.y += (stepY - d.y) * Math.min(1, dt * 7);
      const x = c.px + (c.x - c.px) * alpha + d.x;
      const z = c.py + (c.y - c.py) * alpha + d.y;
      // Whoever waves turns to the player, whoever plays looks about.
      const target = pose === POSE.none || (beyond && pose === POSE.hammer) ? Math.atan2(c.dirX, c.dirY) : pose === POSE.wave ? (c.walking ? Math.atan2(c.dirX, c.dirY) : Math.PI / 4)
        : pose === POSE.play ? d.face + Math.sin(time * 1.7 + c.id) * 1.4 : d.face;
      let yaw = d.yaw;
      let delta = target - yaw;
      if (delta > Math.PI) delta -= Math.PI * 2;
      else if (delta < -Math.PI) delta += Math.PI * 2;
      yaw += delta * turn;
      d.yaw = yaw;
      const child = isChild(c);
      const digging = c.state === 'digging';
      // Children take quicker, smaller steps; diggers bob steadily with each shovel scoop.
      let bob = c.walking || (d.shown === POSE.play && d.coming > 0.5)
        ? Math.abs(Math.sin(time * (child ? 13 : 9) + c.id)) * (child ? 0.035 : 0.045)
        : digging
          ? Math.max(0, Math.sin(time * 5.2 + c.id)) * 0.055
          : sitting * SEAT_HIGH;
      if (this.decks.size > 0) {
        // Past the map's edge, at a landmark, there are no boards.
        const deck = c.state === 'beyond' ? 0 : this.decks.get(Math.floor(c.y) * MAP_W + Math.floor(c.x)) ?? 0;
        d.deck += (deck - d.deck) * Math.min(1, dt * 9);
        bob += d.deck;
      }
      let wide = CITIZEN_SCALE;
      let tall = CITIZEN_SCALE;
      const pokedAt = this.pokes.get(c.id);
      if (pokedAt !== undefined) {
        const age = time - pokedAt;
        if (age >= WIGGLE_SECONDS) {
          this.pokes.delete(c.id);
        } else if (age >= 0) {
          const p = age / WIGGLE_SECONDS;
          const wave = Math.sin(p * Math.PI * 2.5) * (1 - p);
          wide *= 1 - wave * 0.16;
          tall *= 1 + wave * 0.24;
          bob += Math.max(0, Math.sin(p * Math.PI)) * 0.14;
        }
      }
      const cos = Math.cos(yaw) * wide;
      const sin = Math.sin(yaw) * wide;

      // A child wears the same clothes, smaller; its head has its own size.
      const size = child ? CHILD_SIZE : 1;
      const bi = citizenBody(c.id);
      const body = this.bodies[bi]!;
      const bodies = body.instanceMatrix.array as Float32Array;
      const bn = bodyCounts[bi]!++;
      const o = bn * 16;
      bodies[o] = cos * size; bodies[o + 1] = 0; bodies[o + 2] = -sin * size; bodies[o + 3] = 0;
      bodies[o + 4] = 0; bodies[o + 5] = tall * size; bodies[o + 6] = 0; bodies[o + 7] = 0;
      bodies[o + 8] = sin * size; bodies[o + 9] = 0; bodies[o + 10] = cos * size; bodies[o + 11] = 0;
      bodies[o + 12] = x; bodies[o + 13] = bob; bodies[o + 14] = z; bodies[o + 15] = 1;
      const tint = this.tints[c.tint % this.tints.length]!;
      const colors = body.instanceColor!.array as Float32Array;
      writeCloth(colors, bn * 3, tint, d.shown, d.coming, c.id);

      const trade = trades.get(c.home);
      const hi = child ? CHILD_HEAD_INDEX : trade && wearsJobHead(c.id) ? JOB_HEAD_INDEX[trade] : citizenHead(c.id);
      const head = this.heads[hi]!;
      const heads = head.instanceMatrix.array as Float32Array;
      const hn = headCounts[hi]!++;
      const ho = hn * 16;
      writeCloth(head.instanceColor!.array as Float32Array, hn * 3, tint, d.shown, d.coming, c.id);
      heads[ho] = cos; heads[ho + 1] = 0; heads[ho + 2] = -sin; heads[ho + 3] = 0;
      heads[ho + 4] = 0; heads[ho + 5] = tall; heads[ho + 6] = 0; heads[ho + 7] = 0;
      heads[ho + 8] = sin; heads[ho + 9] = 0; heads[ho + 10] = cos; heads[ho + 11] = 0;
      heads[ho + 12] = x; heads[ho + 13] = bob; heads[ho + 14] = z; heads[ho + 15] = 1;

      if (digging) {
        const swing = Math.sin(time * 5.2 + c.id);
        const reach = 0.28 + Math.max(0, swing) * 0.1;
        const sx = x + Math.sin(yaw) * reach;
        const sz = z + Math.cos(yaw) * reach;
        const sy = 0.12 + Math.max(0, -swing) * 0.14;
        const pitch = 0.45 + swing * 0.55;
        const cy = Math.cos(yaw);
        const sny = Math.sin(yaw);
        const cp = Math.cos(pitch);
        const sp = Math.sin(pitch);
        const sho = shovelCount++ * 16;
        // R = Ry(yaw) * Rx(pitch), written directly to avoid allocations.
        shovelMats[sho] = cy; shovelMats[sho + 1] = 0; shovelMats[sho + 2] = -sny; shovelMats[sho + 3] = 0;
        shovelMats[sho + 4] = sny * sp; shovelMats[sho + 5] = cp; shovelMats[sho + 6] = cy * sp; shovelMats[sho + 7] = 0;
        shovelMats[sho + 8] = sny * cp; shovelMats[sho + 9] = -sp; shovelMats[sho + 10] = cy * cp; shovelMats[sho + 11] = 0;
        shovelMats[sho + 12] = sx; shovelMats[sho + 13] = sy; shovelMats[sho + 14] = sz; shovelMats[sho + 15] = 1;
      }

      const so = n * 16;
      const shade = child ? 0.26 : 0.34;
      shadows[so] = shade; shadows[so + 1] = 0; shadows[so + 2] = 0; shadows[so + 3] = 0;
      shadows[so + 4] = 0; shadows[so + 5] = 1; shadows[so + 6] = 0; shadows[so + 7] = 0;
      shadows[so + 8] = 0; shadows[so + 9] = 0; shadows[so + 10] = shade; shadows[so + 11] = 0;
      shadows[so + 12] = x; shadows[so + 13] = 0.015 + d.deck; shadows[so + 14] = z; shadows[so + 15] = 1;
      n++;
    }
    // Upload only the villagers in use, not the whole (possibly much larger) buffers,
    // and leave out the meshes nobody is wearing.
    for (let i = 0; i < this.bodies.length; i++) {
      const mesh = this.bodies[i]!;
      const count = bodyCounts[i]!;
      mesh.count = count;
      mesh.visible = count > 0;
      if (count === 0) continue;
      uploadFirst(mesh.instanceMatrix, count, 16);
      uploadFirst(mesh.instanceColor!, count, 3);
    }
    for (let i = 0; i < this.heads.length; i++) {
      const mesh = this.heads[i]!;
      const count = headCounts[i]!;
      mesh.count = count;
      mesh.visible = count > 0;
      if (count === 0) continue;
      uploadFirst(mesh.instanceMatrix, count, 16);
      uploadFirst(mesh.instanceColor!, count, 3);
    }
    this.shovels.count = shovelCount;
    this.shovels.visible = shovelCount > 0;
    if (shovelCount > 0) uploadFirst(this.shovels.instanceMatrix, shovelCount, 16);
    this.shadow.count = n;
    this.shadow.visible = n > 0;
    if (n > 0) uploadFirst(this.shadow.instanceMatrix, n, 16);
    return n;
  }
}

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  private sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
  private hemi = new THREE.HemisphereLight(0xdcefff, 0x9c8a5c, 2.1);
  /** The time of day and the weather, in every material that draws the valley. */
  private atmosphere = new Atmosphere(this.sun, this.hemi, new THREE.Vector3(MAP_W / 2, 0, MAP_H / 2));
  private sky = emptySky();
  /** Darkens land the village does not own yet, in every material that draws the valley. */
  private wild = new WildLand();
  private material = this.wild.apply(new THREE.MeshLambertMaterial({ vertexColors: true }));
  /** The same, for people and animals: no snow lies on them. */
  private moving = this.wild.apply(new THREE.MeshLambertMaterial({ vertexColors: true }), 0);
  /** What villagers wear: only the cloth takes their own colour. */
  /** The seconds the hands of the villagers move by (poses.ts). */
  private poseTime = { value: 0 };
  private cloth = poseCloth(this.wild.apply(new THREE.MeshLambertMaterial({ vertexColors: true }), 0), this.poseTime);
  private swaying = swayMaterial(this.wild, this.atmosphere, TREE_SWAY);
  private cropSway = swayMaterial(this.wild, this.atmosphere, CROP_SWAY, 1.2);
  /** The same for ripe wheat, which has colours of its own (RIPE_WHEAT in sky.ts): one number more, the same program. */
  private wheatSway = swayMaterial(this.wild, this.atmosphere, CROP_SWAY, 1.2, true);
  private grassSway = swayMaterial(this.wild, this.atmosphere, GRASS_SWAY, 0);
  /** Rain, birds and fireflies, leaves and dust; off for low-power play. */
  private effects = true;
  private rain: Rain;
  private lampGlows: LampGlows;
  private lampPools = new LampPools();
  private poolSpots: number[] = [];
  private fireflies: Fireflies;
  private birds: Birds;
  /** True when lamp glows, light pools and water-life spots need laying out again. */
  private glowsDirty = true;
  private glowSpots: number[] = [];
  /** Trees and bushes, which lose leaves in the wind, and road tiles, which raise dust. */
  private trees: Building[] = [];
  private roads: Building[] = [];
  private windLeafColors = WIND_LEAF_COLORS.map(srgb);
  private autumnLeafColors = AUTUMN_LEAF_COLORS.map(srgb);
  private springPetalColors = SPRING_PETAL_COLORS.map(srgb);
  private rainSplashColor = srgb(RAIN_SPLASH_COLOR);
  /** Fractions of a leaf, a splash and a puff of dust owed, carried from frame to frame. */
  private leafDue = 0;
  private splashDue = 0;
  private dustDue = 0;
  /** How far the windmill sails have turned, and the phase flags flap at. */
  private sailAngle = 0;
  private flagPhase = 0;

  /** Point on the ground at the centre of the screen, and how many tiles fit across the short side. */
  view = { x: MAP_W / 2, z: MAP_H / 2, span: 13 };
  private width = 1;
  private height = 1;
  private halfW = 1;
  private halfH = 1;

  /** Where the village's land ends (see coast.ts in src/sim), and the water that follows from it. */
  private coast: CoastVillage = { seed: 0, waterVersion: 1, headlands: NO_SEA };
  private shores: Shores | null = null;
  /** The ground's grain, and the shape and cover of the village's land (see soil.ts). */
  private soil = soilUniforms();
  private lighthouse: LighthouseLight;
  private ships: Ships;
  private fogBanks: FogBanks;
  private curls: WindCurls;
  /** The scenery past the map's edge (see border.ts). */
  private border: Border;
  private terrain: THREE.Mesh;
  private terrainColors: Float32Array;
  /** 1 for each tile that is paved ground between buildings (see yards.ts). */
  private yards = new Uint8Array(MAP_W * MAP_H);
  /** How each path tile meets its neighbours, four corners alike (see paths.ts). */
  private terrainPaths: Float32Array;
  private grid: THREE.LineSegments;

  private pools = new Map<string, ModelPool>();
  /** How models are drawn at the present zoom: per chunk, for the whole map, or far models for the whole map. */
  private detail: Detail = Detail.Chunks;
  private drawn = new Map<number, Drawn>();
  private fields: Building[] = [];
  private homes: Building[] = [];
  private animated: ModelPool[] = [];
  private motion: PartMotion | null = null;
  /** Buildings with animals in them. */
  private pens: Building[] = [];
  private herd: Herd;
  private productColors = new Map<BuildingKind, [THREE.Color, THREE.Color]>();
  visibleAnimals = 0;
  private lastRev = -1;
  /** Incremented only when buildings are added, removed or moved (not on in-place level upgrades). */
  private layoutRev = 0;
  private lastBuildingCount = -1;
  private lastRegrowthKey = -1;
  private flatIds = new Map<number, number>();
  private deferShadowFrame = false;
  private herdRev = 0;
  private cropState: GameState | null = null;
  private cropRev = -1;
  private cropPlanted = -1;
  private cropHarvested = -1;
  private lastCropTime = -1;
  private nextCropAt = 0;
  private lastRainCropSec = -1;
  private landStatsDirty = true;
  private cachedBought = 0;
  private cachedLandLevel = 0;
  private cachedLandPrice = 0;
  private cachedRingPrice = 0;
  private roofHeights = new Map<string, number>();
  private lastPaths = 0;
  private lastWaterRev = -1;
  private groundKey = 0;
  private groundDue = false;
  private groundAt = -1;
  private lastState: GameState | null = null;

  private crowd: Crowd;
  private water: Water;
  /** Every tile of water as the picture shows it: the ponds, the river, filled canals and dug fish ponds. */
  private wet = new Uint8Array(MAP_W * MAP_H);
  private river = new Uint8Array(MAP_W * MAP_H);
  private posts = new Uint8Array(MAP_W * MAP_H);
  /** What the water surface was last built for (waterRev, fish ponds, posts and rocks in it). */
  private waterKey = -1;
  /** Canal overlays: stakes on planned tiles, dirt mounds, plank crossings where paths cross canals. */
  private stakeMesh: THREE.InstancedMesh;
  private moundMesh: THREE.InstancedMesh;
  private crossingMesh: THREE.InstancedMesh;
  private canalPhases = new Map<number, CanalPhase>();
  private digPuffAt = 0;
  private dirtColors = [srgb(0x8c6239), srgb(0x6b4728), srgb(0xb08454)];
  private fishShadows: FishShadows;
  private boaters: Boaters;
  private waterLights: WaterLights;
  /** How far the water mill's wheel has turned. */
  private wheelAngle = 0;
  visibleWaterLife = 0;
  private ground: GroundCover;
  private grass: Float32Array | null = null;
  private particles: Particles;
  private hearts: Hearts;
  private ripples: Ripples;
  private pops: Pop[] = [];
  private wiggles: Wiggle[] = [];
  private leafColors = LEAF_COLORS.map(srgb);
  private appleColor = srgb(APPLE_COLOR);
  private rockDustColors = ROCK_DUST_COLORS.map(srgb);
  private splashColor = srgb(SPLASH_COLOR);
  private clock = 0;
  private smokers: Building[] = [];
  /** The workplaces of Steam Town, whose engines blow off thick white steam. */
  private engines: Building[] = [];
  private smokeClock = 0;
  private smokeRound = 0;
  private smokeColor = srgb(SMOKE_COLOR);
  private steamColor = srgb(STEAM_COLOR);
  private lampColor = srgb(0xfff0b0);
  private leafWhite = srgb(0xfdfaf0);
  private mistColor = srgb(0xdcf3ff);
  private cropColors = new Map<CropKind, [THREE.Color, THREE.Color]>();
  private dustColor = srgb(DUST_COLOR);
  private sparkleColor = srgb(SPARKLE_COLOR);
  private icons = new Map<string, IconLayer>();
  private wishIcon: IconLayer;
  private merchantIcon: IconLayer;
  private chartIcon: IconLayer;
  private caravanIcon: IconLayer;
  /** A small gear over a selected building that looks after itself, and a crate over what waits for room in the store. */
  private autoIcon: IconLayer;
  private fullIcon: IconLayer;
  /** A hammer over a building that is being improved. */
  private workIcon: IconLayer;
  private behindIcon: IconLayer;
  private landmarkIcon: IconLayer;
  /** The buildings marked as behind the village's age, while the town hall's strip is open. */
  private behind: Building[] = [];
  private hall: Building | null = null;
  /** The village's caravan stop, if it has one. */
  private stop: Building | null = null;
  private markets: Building[] = [];
  /** The merchant's wagon: where it stands (null while he is away), and what that was worked out from. */
  private cart: { x: number; y: number } | null = null;
  /** True when the row in front of the wagon is clear, so its crates stand there. */
  private cartCrates = false;
  private cartRev = -2;
  private cartState: GameState | null = null;
  /** What the crates beside the markets were last laid out for: the map, and whether there was food in store. */
  private cratesRev = -1;
  private cratesHeld = -1;
  private cratesState: GameState | null = null;
  /** Markets with crates laid out in front of them. */
  private crateIds: number[] = [];
  /** The trade of each home near a workplace, for the hats its villagers wear. */
  private trades = new Map<number, Trade>();
  private critters: Critters;
  visibleCritters = 0;
  private iconFacing = new THREE.Quaternion();
  private signs: ModelPool;
  /** What the signs were last laid out for (see `placeSigns`); -1 while none show. */
  private signKey = NaN;
  private landColors = LAND_COLORS.map(srgb);
  private festiveColors = FESTIVE_COLORS.map(srgb);
  /** Firework shells still to burst: x, height, z and seconds left, ERA_SHELLS at most. Allocated once. */
  private shells = new Float32Array(ERA_SHELLS * 4);
  private shellCount = 0;
  /** The era whose paths the ground was last painted for. */
  private pathEra = -1;
  /** Era currently shown by building models and paths. */
  private shownEra = -1;
  /** The age it stands for, 1 for the first. */
  private get shownAge(): number {
    return Math.max(0, Math.min(this.shownEra, ERAS.length - 1)) + 1;
  }
  private vehicles: Vehicles;
  /** The merchant and the caravan on their way in and out (see visitors.ts). */
  private merchantVisit = new Visit();
  private caravanVisit = new Visit();
  private merchantMesh: VisitorMesh;
  private caravanMesh: VisitorMesh;
  /** The caravan's vehicle as it stands at the stop: its model, or '' while it is away. */
  private parkedCaravan = '';
  /** What the caravan comes with in this age ('' until the village has a stop). */
  private caravan = '';
  private caravanX = 0;
  private caravanY = 0;
  /** Vehicles on the paths in the last frame. */
  visibleVehicles = 0;
  /** The merchant's vehicle, by age ('' until it is first asked for). */
  private wagon = '';
  private pendingEraStart: { from: number; to: number } | null = null;
  private eraTransition: EraTransition | null = null;
  private eraItems: EraItem[] = [];
  /** Houses that only hop as the light passes, and when. */
  private eraHops: { building: Building; delay: number }[] = [];
  private eraBeam: THREE.Mesh | null = null;
  private eraBeamMat: THREE.ShaderMaterial | null = null;
  private eraRing: THREE.Mesh | null = null;
  private eraRingMat: THREE.ShaderMaterial | null = null;
  private eraShaderWarmed = false;
  private eraRingWarmed = false;
  private birdsShaderWarmed = false;
  private pruneDue = false;
  private prepareTargetAge = 0;
  private warmupGeo = new THREE.BufferGeometry();
  private warmupMesh: THREE.InstancedMesh;
  private warmedGeos = new WeakSet<THREE.BufferGeometry>();
  private warmQueue: THREE.BufferGeometry[] = [];
  private warmAgeQueued = 0;
  private eraWaveUniforms = {
    uEraWave: { value: new THREE.Vector4(0, 0, -1, ERA_WAVE_FEATHER) },
    /** The path style of the era shown, and of the one before while a new era spreads. */
    uPath: { value: new THREE.Vector2() },
  };
  private eraWavePopCount = 0;
  private eraCompleted: number | null = null;
  private eraScaffoldColor = srgb(0xffe08a);
  private eraDustColor = srgb(0xf2e6c8);
  private selectedPlot: number | null = null;
  private modelsVersion = 0;
  private placeholderPools = new Set<string>();

  private ghostMesh: THREE.Mesh;
  private ghostCrop = new THREE.Mesh();
  private ghostMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false });
  private footprint: THREE.Mesh;
  private footprintMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false });
  private ring: THREE.Mesh;
  private ringMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
  private spots = new Spots();
  private selection: Building | null = null;
  private ghost: Ghost | null = null;

  private shadowsDirty = true;
  private cropShadowsDirty = false;
  private cropShadowAt = -Infinity;
  private chunksGroup = new THREE.Group();
  private wholeGroup = new THREE.Group();
  private alwaysWholeGroup = new THREE.Group();
  private farGroup = new THREE.Group();
  private shadowGroup = new THREE.Group();
  private poolParents: PoolParents = {
    chunks: this.chunksGroup,
    whole: this.wholeGroup,
    alwaysWhole: this.alwaysWholeGroup,
    far: this.farGroup,
    shadow: this.shadowGroup,
  };
  private quality: Quality = { shadows: true, maxPixelRatio: 3 };
  pixelRatio = 1;
  visibleCitizens = 0;

  constructor(canvas: HTMLCanvasElement, readonly models: ModelLibrary, landFile: LandFile) {
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: (window.devicePixelRatio || 1) < 2.5, powerPreference: 'high-performance', alpha: false,
    });
    if (import.meta.env.PROD) this.renderer.debug.checkShaderErrors = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.scene.matrixWorldAutoUpdate = false;
    for (const group of [this.chunksGroup, this.wholeGroup, this.alwaysWholeGroup, this.farGroup, this.shadowGroup]) {
      group.matrixAutoUpdate = false;
      this.scene.add(group);
    }
    this.syncDetailGroups();
    this.shadowGroup.visible = false;

    // Every valley material gets the weather and the time of day along with the wild-land look.
    this.wild.also = (shader, snowHold) => this.atmosphere.patch(shader, snowHold);
    this.scene.add(this.hemi);
    const centre = new THREE.Vector3(MAP_W / 2, 0, MAP_H / 2);
    // The sun moves through the day (see sky.ts); its first place is set on the first frame.
    this.sun.position.copy(centre).add(new THREE.Vector3(-0.45, 1, 0.55).normalize().multiplyScalar(90));
    this.sun.target.position.copy(centre);
    this.sun.updateMatrixWorld();
    this.sun.target.updateMatrixWorld();
    // Its direction, from the sky down, is read from its place in the world too.
    this.hemi.updateMatrixWorld();
    this.sun.castShadow = true;
    const reach = Math.max(MAP_W, MAP_H) * 0.75;
    const shadowCam = this.sun.shadow.camera;
    shadowCam.left = -reach; shadowCam.right = reach; shadowCam.top = reach; shadowCam.bottom = -reach;
    // Deep enough for the whole map whichever way the light comes from.
    const corner = Math.hypot(MAP_W, MAP_H) / 2 + 12;
    shadowCam.near = Math.max(1, 90 - corner); shadowCam.far = 90 + corner;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    // The sun's camera draws the whole-map copies of the models, the screen's camera the chunks (see instances.ts).
    shadowCam.layers.set(SHADOW_LAYER);
    this.scene.add(this.sun, this.sun.target);

    // Where the land ends the sky shows (see border.ts).
    this.scene.add(skyBackdrop(this.atmosphere.uniforms));

    const { mesh, colors, paths } = this.buildTerrain();
    this.terrain = mesh;
    this.terrain.matrixAutoUpdate = false;
    this.terrainColors = colors;
    this.terrainPaths = paths;
    this.scene.add(this.terrain);
    this.border = new Border(this.scene, models, this.terrain.material as THREE.Material, this.swaying, this.soil, landFile);

    this.grid = this.buildGrid();
    this.grid.matrixAutoUpdate = false;
    this.grid.visible = false;
    this.scene.add(this.grid);

    this.crowd = new Crowd(this.scene, models, this.moving, this.cloth);
    this.herd = new Herd(this.scene, models, this.moving);
    this.vehicles = new Vehicles(this.scene, models, this.moving);
    this.merchantMesh = new VisitorMesh(this.scene, models, this.moving, Math.PI / 2);
    this.caravanMesh = new VisitorMesh(this.scene, models, this.moving, 0);
    this.critters = new Critters(this.scene, models, this.moving);
    this.lighthouse = new LighthouseLight(this.scene, RIGHT, UP);
    this.ships = new Ships(this.scene, models, (shader) => this.wild.patch(shader));
    this.water = new Water(this.scene, this.wild, this.atmosphere, this.lighthouse.onWater, this.ships.wakes);
    this.country = new Countryside(this.scene, models, this.moving);
    this.landmarks = new Landmarks(this.scene, models, this.material);
    this.landmarks.onShow = (site, y, step) => {
      this.raisedBurst(site.x, y, site.z, site.half, step === FINISHED);
      this.onRaised?.(step === FINISHED);
    };
    this.works = new GreatWorksView(this.scene, models, this.material);
    this.works.onShow = (site, step) => {
      this.raisedBurst(site.x, site.y, site.z, site.half, step === GREAT_WORK_STEPS);
      this.onRaised?.(step === GREAT_WORK_STEPS);
    };
    const makeOverlay = (geo: THREE.BufferGeometry, cap: number): THREE.InstancedMesh => {
      const m = new THREE.InstancedMesh(geo, this.material, cap);
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      m.count = 0;
      m.visible = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(m);
      return m;
    };
    this.stakeMesh = makeOverlay(proceduralStakeGeometry(), 512);
    this.moundMesh = makeOverlay(models.has('dirt_mound') ? models.get('dirt_mound') : proceduralDirtMoundGeometry(), 512);
    this.crossingMesh = makeOverlay(proceduralPlankCrossingGeometry(), 256);
    this.fishShadows = new FishShadows(this.scene, models.get('pond_fish'));
    this.boaters = new Boaters(this.scene, models, this.material);
    this.ground = new GroundCover(this.scene, this.grassSway);
    // Lighten the trees and rocks in the background; they look the same before and after.
    models.lighten([...LIGHTENED, ...LIGHTENED_STAND_INS], QUARTER_VIEWS, VISIBILITY_RES, FAR_CELL, FAR_RES);

    this.camera.position.copy(ISO).multiplyScalar(CAMERA_DISTANCE);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
    this.iconFacing.copy(this.camera.quaternion);
    this.particles = new Particles(this.scene, this.camera.quaternion);
    this.hearts = new Hearts(this.scene, this.camera.quaternion);
    this.ripples = new Ripples(this.scene);
    this.rain = new Rain(this.scene, RIGHT);
    this.curls = new WindCurls(this.scene, RIGHT, UP);
    this.fogBanks = new FogBanks(this.scene, RIGHT, UP, this.atmosphere.uniforms);
    this.lampGlows = new LampGlows(this.scene, RIGHT, UP);
    this.waterLights = new WaterLights(this.scene, RIGHT, UP, models, this.material, this.water.shore);
    this.fireflies = new Fireflies(this.scene, RIGHT, UP);
    this.birds = new Birds(this.scene, models.get('swallow'));
    for (const kind of Object.keys(CROP_COLORS) as CropKind[]) {
      this.cropColors.set(kind, [srgb(CROP_COLORS[kind][0]), srgb(CROP_COLORS[kind][1])]);
    }
    for (const need of NEED_ORDER) this.icons.set(need, new IconLayer(this.scene, () => iconTexture(NEED_INFO[need].emoji, '#ffffff')));
    this.wishIcon = new IconLayer(this.scene, bubbleTexture, 21);
    this.icons.set('tick', new IconLayer(this.scene, tickTexture, 23));
    this.merchantIcon = new IconLayer(this.scene, () => iconTexture('🧳', '#fff3c4'));
    this.icons.set('wish', this.wishIcon);
    this.icons.set('merchant', this.merchantIcon);
    this.chartIcon = new IconLayer(this.scene, () => iconTexture('🧭', '#fff3c4'));
    this.icons.set('chart', this.chartIcon);
    this.caravanIcon = new IconLayer(this.scene, () => iconTexture('🐫', '#fff3c4'));
    this.icons.set('caravan', this.caravanIcon);
    this.autoIcon = new IconLayer(this.scene, () => iconTexture('⚙️', '#e9f8d6'));
    this.fullIcon = new IconLayer(this.scene, () => iconTexture('📦', '#f0785a'));
    this.behindIcon = new IconLayer(this.scene, () => iconTexture('⬆️', '#fffbef'));
    this.icons.set('auto', this.autoIcon);
    this.icons.set('full', this.fullIcon);
    this.workIcon = new IconLayer(this.scene, () => iconTexture('🔨', '#d9ecff'));
    this.icons.set('work', this.workIcon);
    this.icons.set('behind', this.behindIcon);
    this.landmarkIcon = new IconLayer(this.scene, () => iconTexture('🚧', '#fff3c4'));
    this.icons.set('landmark', this.landmarkIcon);
    for (const crop of Object.values(CROPS)) this.icons.set(crop.kind, new IconLayer(this.scene, () => iconTexture(crop.emoji, '#fff3c4')));
    for (const def of Object.values(BUILDINGS)) {
      if (!def.produce) continue;
      const { emoji } = def.produce;
      this.icons.set(def.kind, new IconLayer(this.scene, () => iconTexture(emoji, '#fff3c4')));
      const colors = PRODUCT_COLORS[BASE_KIND[def.kind]] ?? [SPARKLE_COLOR, DUST_COLOR];
      this.productColors.set(def.kind, [srgb(colors[0]), srgb(colors[1])]);
    }

    // A signpost on wild land that can be bought now, in its own colours: the
    // wild land under it is drawn darker, the sign that invites a tap is not.
    const sign = models.get(LAND_SIGN);
    this.signs = new ModelPool(this.poolParents, {
      near: sign, far: sign, shadow: sign, material: new THREE.MeshLambertMaterial({ vertexColors: true }),
    });
    this.signs.setDetail(this.detail);

    this.modelsVersion = models.version;
    this.ghostMaterial.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>\n${UNMARK_VERTEX}`);
    };
    this.ghostMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.ghostMaterial);
    this.ghostMesh.visible = false;
    this.ghostMesh.renderOrder = 10;
    this.ghostCrop.material = this.ghostMaterial;
    this.ghostCrop.renderOrder = 11;
    this.ghostMesh.add(this.ghostCrop);
    this.footprint = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.footprintMaterial);
    this.footprint.visible = false;
    this.footprint.renderOrder = 5;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.965, 1, 72).rotateX(-Math.PI / 2), this.ringMaterial);
    this.ring.visible = false;
    this.ring.renderOrder = 6;
    this.warmupMesh = new THREE.InstancedMesh(this.warmupGeo, this.material, 1);
    this.warmupMesh.setMatrixAt(0, tmpMatrix.makeScale(0, 0, 0));
    this.warmupMesh.frustumCulled = false;
    this.warmupMesh.matrixAutoUpdate = false;
    this.warmupMesh.receiveShadow = true;
    this.warmupMesh.visible = false;
    this.scene.add(this.ghostMesh, this.footprint, this.ring, this.spots.mesh, this.warmupMesh);
  }

  // ---- Sizing and camera ---------------------------------------------------

  setQuality(quality: Quality): void {
    this.quality = quality;
    this.renderer.shadowMap.enabled = quality.shadows;
    this.sun.castShadow = quality.shadows;
    for (const material of [this.material, this.moving, this.cloth, this.swaying, this.cropSway, this.grassSway, this.terrain.material as THREE.Material]) material.needsUpdate = true;
    this.shadowsDirty = true;
    this.resize(this.width, this.height);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    this.water.setScreen(this.width * this.pixelRatio, this.height * this.pixelRatio);
    this.atmosphere.uniforms.uSkyScreen.value.set(this.width * this.pixelRatio, this.height * this.pixelRatio);
    this.applyView();
  }

  /**
   * Pixels at the bottom of the screen hidden by an open menu: the view may go
   * that much further down the map, so its lower edges can be brought above it.
   */
  coverBottom = 0;

  /** The most tiles across that this screen shows in play. */
  widest(): number {
    const out = { x: MAP_W / 2, z: MAP_H / 2, span: MAX_SPAN };
    fitView(out, this.width, this.height, MAP_W, MAP_H, MIN_SPAN, MAX_SPAN, 0, this.landmarks.any ? LANDMARK_VIEW : 0);
    return out.span;
  }

  /** Where the view would be kept with `cover` pixels hidden at the bottom, written into `out`; the view itself stays. */
  fittedView(cover: number, out: { x: number; z: number; span: number }): { x: number; z: number; span: number } {
    out.x = this.view.x;
    out.z = this.view.z;
    out.span = this.view.span;
    fitView(out, this.width, this.height, MAP_W, MAP_H, MIN_SPAN, MAX_SPAN, cover, this.landmarks.any ? LANDMARK_VIEW : 0);
    return out;
  }

  /**
   * The camera is high up over the whole world, for the map, or on its way there or back: the view is let out past
   * what play allows, and the markers over buildings rest (the map's pins stand for them, see src/ui/map.ts).
   */
  world = false;

  /** Where the view from high up over the whole world stands, written into `out` (see `fitWorld` in view.ts). */
  worldView(out: { x: number; z: number; span: number }): { x: number; z: number; span: number } {
    out.x = MAP_W / 2;
    out.z = MAP_H / 2;
    out.span = WORLD_SPAN;
    fitWorld(out, this.width, this.height, MAP_W, MAP_H, BORDER);
    return out;
  }

  /** Keeps the screen on the map and its scenery (see view.ts) and updates the camera to match the view. */
  applyView(): void {
    const v = this.view;
    // A flight between two views within their limits stays within them too.
    if (!this.world) fitView(v, this.width, this.height, MAP_W, MAP_H, MIN_SPAN, MAX_SPAN, this.coverBottom, this.landmarks.any ? LANDMARK_VIEW : 0);
    const short = Math.min(this.width, this.height);
    this.halfW = (v.span * this.width) / short / 2;
    this.halfH = (v.span * this.height) / short / 2;
    this.camera.left = -this.halfW;
    this.camera.right = this.halfW;
    this.camera.top = this.halfH;
    this.camera.bottom = -this.halfH;
    this.camera.position.set(v.x, 0, v.z).addScaledVector(ISO, CAMERA_DISTANCE);
    this.border.setView(this.camera.position, this.halfW, this.halfH);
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

  /**
   * Screen position (CSS pixels) of a point in tile units at a given height.
   * Pass `out` to have it filled instead of a new object (for per-frame use).
   */
  groundToScreen(x: number, y: number, height = 0, out?: { x: number; y: number }): { x: number; y: number } {
    const rx = x - this.camera.position.x;
    const ry = height - this.camera.position.y;
    const rz = y - this.camera.position.z;
    const sx = (rx * RIGHT.x + ry * RIGHT.y + rz * RIGHT.z) / this.halfW;
    const sy = (rx * UP.x + ry * UP.y + rz * UP.z) / this.halfH;
    const px = ((sx + 1) / 2) * this.width;
    const py = ((1 - sy) / 2) * this.height;
    if (!out) return { x: px, y: py };
    out.x = px;
    out.y = py;
    return out;
  }

  // ---- Terrain -------------------------------------------------------------

  private buildTerrain(): { mesh: THREE.Mesh; colors: Float32Array; paths: Float32Array } {
    const tiles = MAP_W * MAP_H;
    const positions = new Float32Array(tiles * 12);
    const normals = new Float32Array(tiles * 12);
    const colors = new Float32Array(tiles * 12);
    const paths = new Float32Array(tiles * 4);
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
    geometry.setAttribute('aPath', new THREE.BufferAttribute(paths, 1));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    const waveUniforms = this.eraWaveUniforms;
    material.onBeforeCompile = (shader) => {
      this.wild.patch(shader);
      Object.assign(shader.uniforms, waveUniforms, this.lampPools.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aPath;\nvarying float vPath;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPath = aPath;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform vec4 uEraWave;\nuniform vec2 uPath;\nuniform sampler2D uLampPools;\nuniform vec3 uLampColor;\nvarying float vPath;\n${PATH_PAINT_GLSL}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${PATH_LIGHT}\n${LAMP_LIGHT}`);
      patchSoil(shader, this.soil);
    };
    material.customProgramCacheKey = () => 'wild-terrain';
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    return { mesh, colors, paths };
  }

  private buildGrid(): THREE.LineSegments {
    return new THREE.LineSegments(gridGeometry(), new THREE.LineBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.16, depthWrite: false,
    }));
  }

  setGridVisible(visible: boolean): void {
    this.grid.visible = visible;
  }

  private paintTerrain(state: GameState, era = state.era): void {
    const ditchA = srgb(0x6a4e32);
    const ditchB = srgb(0x5d432b);
    const plannedTint = srgb(0x8c7b4f);
    // Paths are laid with what the era paves them with; the shader paints them over the grass (see paths.ts).
    this.eraWaveUniforms.uPath.value.x = GameRenderer.pathStyle(era);
    // The old road runs on past the map's western edge (see border.ts), so its last tile here is no end.
    const isPath = (x: number, y: number): boolean => pathAt(state, x < 0 && y === ROAD_Y ? 0 : x, y);
    const isPaved = (x: number, y: number): boolean => pavedAt(state, this.yards, x, y);
    const color = new THREE.Color();
    const grass = this.grass!;
    const colors = this.terrainColors;
    const paths = this.terrainPaths;

    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const t = tileIndex(x, y);
        const id = state.grid[t]!;
        const kind = id ? state.byId.get(id)?.kind : undefined;
        const canal = state.canals.get(t);
        const o = t * 12;
        const po = t * 4;
        const wet = state.water[t] || (kind && isKind(kind, 'fish_pond'));
        const code = wet || canal ? 0 : kind === 'road' ? pathCode(isPath, x, y) : this.yards[t] ? pathCode(isPaved, x, y) - PATH + YARD : 0;
        // A dug or planned canal keeps its own colour; under all water the ground runs on as its sandy bed (see soil.ts).
        const own = canal && !wet;
        for (let k = 0; k < 4; k++) paths[po + k] = own ? OWN_COLOR : code;
        if (!own) {
          // Grass takes its colour corner by corner, so it blends from tile to
          // tile. A whisper of checkerboard keeps the tiles countable.
          const shade = (x + y) % 2 ? 1.012 : 0.988;
          for (let k = 0; k < 4; k++) {
            const c = cornerIndex(x + (k === 1 || k === 2 ? 1 : 0), y + (k >= 2 ? 1 : 0));
            colors[o + k * 3] = grass[c]! * shade;
            colors[o + k * 3 + 1] = grass[c + 1]! * shade;
            colors[o + k * 3 + 2] = grass[c + 2]! * shade;
          }
          continue;
        }
        color.copy(canal!.phase === 'dug' ? ((x + y) % 2 ? ditchA : ditchB) : plannedTint);
        for (let k = 0; k < 4; k++) {
          colors[o + k * 3] = color.r;
          colors[o + k * 3 + 1] = color.g;
          colors[o + k * 3 + 2] = color.b;
        }
      }
    }
    this.terrain.geometry.getAttribute('color').needsUpdate = true;
    this.terrain.geometry.getAttribute('aPath').needsUpdate = true;
  }

  /** The place in `PATH_STYLES` of what an era paves its paths with. */
  private static pathStyle(era: number): number {
    return PATH_STYLES.indexOf(ERAS[Math.max(0, Math.min(era, ERAS.length - 1))]!.path);
  }

  // ---- Buildings and crops -------------------------------------------------

  /** The look of its age (see looks.ts), resolved to the newest loaded look, or the look-alike its tile picks. */
  private modelOf(kind: BuildingKind, x: number, y: number, seed: number, era: number): string {
    // The place of a Great Work before its first step: from then on it is drawn apart (see greatworkview.ts).
    if (isGreatWork(kind)) return 'construction_site';
    const look = lookModel(kind, era, hash2(x, y, seed + 461));
    return this.models.resolve(look ?? modelFor(kind, x, y, seed));
  }

  private pool(key: string): ModelPool {
    let pool = this.pools.get(key);
    if (!pool) {
      const partOnly = key.includes('__');
      const cull = screenCullKind(key);
      if (!this.models.has(key)) this.placeholderPools.add(key);
      else if (cull === 'crop') this.models.cullBackfaces(key, CROP_VIEWS);
      else if (cull === 'fixed') this.models.cullBackfaces(key, FIXED_VIEWS);
      else if (cull === 'quarter') this.models.lighten([key], QUARTER_VIEWS, VISIBILITY_RES, FAR_CELL, FAR_RES);
      const screen = cull === 'quarter' ? this.models.screen(key) : this.models.get(key);
      const nearStretch = cull === 'crop' || cull === 'fixed' ? this.models.nearStretch(key) : undefined;
      const chunkStretch = cull === 'crop' || cull === 'fixed' ? this.models.stillStretch(key) : undefined;
      const chunkGeo = chunkStretch ? undefined : this.models.still.get(key);
      const isCrop = CROP_KEYS.has(key);
      pool = new ModelPool(this.poolParents, {
        near: screen,
        nearStretch,
        chunk: chunkGeo,
        chunkStretch,
        chunksOnly: partOnly,
        // Zoomed far out: the artist's distance model where there is one, else a coarser copy made in code.
        far: cull === 'quarter' ? this.models.handFar(key) ?? this.models.far(key) : screen,
        shadow: key.startsWith('field_a') || partOnly || key === LILY ? null : this.models.get(key),
        material: key.startsWith('tree_') || key === 'bush' ? this.swaying : key === RIPE_WHEAT_MODEL ? this.wheatSway : isCrop ? this.cropSway : this.material,
        spins: SPINS.has(motionOf(key)?.way),
        // Keep crops chunked so growth bounces animate only the on-screen chunk while shadows stay at resting scale.
        // Merge sparse pools (<= 2 instances or < 20k tris, including rocks, decor and drones) into one whole-map draw.
        minChunkTris: isCrop ? 0 : 20000,
        minChunkInstances: isCrop ? 1 : 3,
      });
      pool.setDetail(this.detail);
      this.pools.set(key, pool);
      if (this.models.still.has(key)) {
        for (const part of this.models.parts.get(key)!) {
          if (part.idle) pool.attach(part, this.pool(part.key));
        }
        this.animated.push(pool);
      }
    }
    return pool;
  }

  /** Swaps fallback or placeholder building models in place when a new age pack finishes loading. */
  private refreshLoadedModels(state: GameState): void {
    this.modelsVersion = this.models.version;
    this.roofHeights.clear();
    const replaced = new Set<string>();
    for (const key of this.placeholderPools) {
      if (!this.models.has(key)) continue;
      const old = this.pools.get(key);
      if (old) {
        old.dispose();
        this.pools.delete(key);
        const animIdx = this.animated.indexOf(old);
        if (animIdx >= 0) this.animated.splice(animIdx, 1);
      }
      this.placeholderPools.delete(key);
      replaced.add(key);
    }
    // A parked visitor stood in a pool that is gone: let it be put down again.
    if (replaced.has(this.wagon)) this.cartRev = -2;
    if (replaced.has(this.parkedCaravan)) this.parkedCaravan = '';
    const displayEra = state.era;
    let changed = replaced.size > 0;

    // Update any buildings mid-era-wave so they settle in the newly loaded model.
    const inWave = this.eraItems.length > 0 ? new Set<number>() : null;
    if (inWave) {
      for (let i = 0; i < this.eraItems.length; i++) {
        const item = this.eraItems[i]!;
        if (item.phase === 3) continue;
        inWave.add(item.building.id);
        const look = boundaryLook(state, item.building.kind, item.building.x, item.building.y, displayEra);
        const key = look
          ? this.models.resolve(look.main.model)
          : this.modelOf(item.building.kind, item.building.x, item.building.y, state.seed, displayEra);
        const extraKey = this.extraOf(key, look);
        if (item.newKey !== key || item.extraKey !== extraKey || replaced.has(item.newKey)
            || (item.extraKey !== null && replaced.has(item.extraKey))) {
          if (item.phase === 2) {
            if (!replaced.has(item.newKey)) this.pool(item.newKey).remove(item.building.id);
            if (item.extraKey && !replaced.has(item.extraKey)) this.pool(item.extraKey).remove(-item.building.id);
            const drawn = this.drawn.get(item.building.id);
            if (drawn) {
              drawn.key = key;
              drawn.extraKey = extraKey;
            }
            this.pool(key).add(item.building.id, this.placeMatrix(item.building, 1, 1, item.turns));
            if (extraKey) this.pool(extraKey).add(-item.building.id, this.placeMatrix(item.building, 1, 1, item.extraTurns, EXTRA_PIECE_SCALE));
          }
          item.newKey = key;
          item.extraKey = extraKey;
          changed = true;
        }
      }
    }

    for (const [id, drawn] of this.drawn) {
      if (inWave?.has(id)) continue;
      const b = state.byId.get(id);
      if (!b || BUILDINGS[b.kind].flat) continue;
      const look = boundaryLook(state, b.kind, b.x, b.y, displayEra);
      const frame = b.construction && state.time - b.construction.startedAt >= BUILDINGS[b.construction.kind].buildSeconds! / 2;
      const key = frame ? 'construction_frame' : look ? this.models.resolve(look.main.model) : this.modelOf(b.kind, b.x, b.y, state.seed, displayEra);
      const extraKey = frame ? null : this.extraOf(key, look);
      if (drawn.key === key && drawn.extraKey === extraKey && !replaced.has(drawn.key)
          && (!drawn.extraKey || !replaced.has(drawn.extraKey))) continue;
      if (!replaced.has(drawn.key)) this.pool(drawn.key).remove(id);
      if (drawn.extraKey && !replaced.has(drawn.extraKey)) this.pool(drawn.extraKey).remove(-id);
      drawn.key = key;
      drawn.extraKey = extraKey;
      this.drawPieces(b, drawn);
      changed = true;
    }
    if (changed) {
      this.shadowsDirty = true;
      this.glowsDirty = true;
    }
    if (!this.eraAnimating) this.pruneUnused(state);
  }

  /**
   * Disposes empty pools and releases loaded age packs that no building,
   * visitor, villager, ship or one-age grace window needs anymore.
   */
  private pruneUnused(state: GameState): void {
    const keepPools = new Set<string>();
    for (const [key, pool] of this.pools) {
      if (pool.count > 0 || pool === this.motion?.pool) {
        keepPools.add(key);
        if (this.models.still.has(key)) {
          for (const part of this.models.parts.get(key) ?? []) {
            if (part.idle) keepPools.add(part.key);
          }
        }
      }
    }
    if (this.cart && this.wagon) keepPools.add(this.wagon);
    if (this.parkedCaravan) keepPools.add(this.parkedCaravan);

    for (const [key, pool] of [...this.pools]) {
      if (pool.count > 0 || keepPools.has(key)) continue;
      pool.dispose();
      this.pools.delete(key);
      this.placeholderPools.delete(key);
      const animIdx = this.animated.indexOf(pool);
      if (animIdx >= 0) this.animated.splice(animIdx, 1);
    }

    const currentAge = Math.max(1, Math.min(LAST_AGE, state.era + 1));
    const keepAges = new Set<number>([currentAge]);
    // One-age grace window for older villages with buildings still upgrading.
    if (currentAge > 1) keepAges.add(currentAge - 1);
    const nextAge = nextAgeFor(state.era);
    if (nextAge) keepAges.add(nextAge);
    for (const age of neededAges(state)) keepAges.add(age);
    if (this.crowd.drawnAge > 0) keepAges.add(this.crowd.drawnAge);
    for (const key of [this.wagon, this.parkedCaravan, this.ships.modelKey, ...this.pools.keys()]) {
      const age = key ? packAgeOf(key) : 0;
      if (age > 0) keepAges.add(age);
    }

    const released = this.models.releaseAges(keepAges);
    if (released.length > 0) {
      for (const key of released) this.roofHeights.delete(key);
      if (this.warmAgeQueued > 0 && !keepAges.has(this.warmAgeQueued)) {
        this.warmAgeQueued = 0;
        this.warmQueue.length = 0;
      }
    }
  }

  /**
   * Play one short reaction at a time. Use the manifest suffix (e.g. door_left or canopy).
   * For a head use the pen id and animal index, or the pet's home id. The wagon uses -1.
   * A duck uses its pond wanderer id and duck_head, since those ids overlap building ids.
   */
  animatePart(id: number, name: string, kind: PartMotion['kind'] = 'swing', index = 0): boolean {
    if (this.detail !== Detail.Chunks) return false;
    const b = this.lastState?.byId.get(id);
    let key = id === CART_ID ? this.wagon : this.drawn.get(id)?.key;
    const walker = (name === 'head' && id !== CART_ID) || name === 'duck_head';
    if (name === 'duck_head') {
      key = 'duck';
      name = 'head';
    } else if (walker && b) {
      const pen = BUILDINGS[b.kind].produce;
      key = pen?.animal && index >= 0 && index < pen.count ? animalModel(pen.animal, id, index) : petOf(b) ?? undefined;
    }
    if (!key) return false;
    const parts = this.models.parts.get(key);
    const target = parts?.find((p) => p.key === `${key}__${name}`);
    if (!parts || !target) return false;
    const pool = walker ? undefined : this.pool(target.idle ? target.key : key);
    if (pool && !pool.has(id)) return false;
    this.endPartMotion();
    // The idle parts already have their own draws. Leave those running while a door swings.
    const mesh = new THREE.Group();
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    const leaf = new THREE.Mesh(this.models.get(target.key), this.material);
    mesh.add(leaf);
    if (!target.idle) {
      mesh.add(new THREE.Mesh(this.models.bases.get(key)!, this.material));
      for (const part of parts) {
        if (part.idle) continue;
        const child = part === target ? leaf : new THREE.Mesh(this.models.get(part.key), this.material);
        child.position.setFromMatrixPosition(part.rest);
        if (child !== leaf) mesh.add(child);
      }
    }
    for (const child of mesh.children) child.receiveShadow = true;
    mesh.updateMatrixWorld(true);
    this.scene.add(mesh);
    const angle = name === 'door_right' ? 1 : name.startsWith('door') || name === 'gate' ? -1 : -0.34;
    this.motion = { id, key, index, start: this.clock, mesh, pool, leaf, kind, angle, axis: target.axis };
    return true;
  }

  private endPartMotion(): void {
    const m = this.motion;
    if (!m) return;
    m.pool?.replaceChunk(m.id, null);
    this.scene.remove(m.mesh);
    this.motion = null;
  }

  private updatePartMotion(): WalkerPose | undefined {
    const m = this.motion;
    if (!m) return;
    const t = (this.clock - m.start) / 0.8;
    if (t >= 1 || this.detail !== Detail.Chunks || (m.pool && !m.pool.has(m.id))) {
      this.endPartMotion();
      return;
    }
    const angle = m.kind === 'spin' ? Math.PI * 2 * t :
      m.kind === 'shake' ? 0.16 * Math.sin(t * 6 * Math.PI) * (1 - t) : m.angle * Math.sin(t * Math.PI);
    m.leaf.quaternion.setFromAxisAngle(m.axis, angle);
    m.mesh.visible = !!m.pool;
    if (!m.pool) {
      m.leaf.updateMatrixWorld();
      return m;
    }
    m.pool.replaceChunk(m.id, m.mesh);
  }

  /** Shows only the pool groups used by the active detail level so three.js skips hidden meshes in one check. */
  private syncDetailGroups(): void {
    this.chunksGroup.visible = this.detail === Detail.Chunks;
    this.wholeGroup.visible = this.detail !== Detail.Chunks;
    this.farGroup.visible = this.detail === Detail.Far;
  }

  /** Picks how every model is drawn (see `Detail`) by how far the camera is zoomed out. */
  private updateDetail(): void {
    const span = this.view.span;
    const now = this.detail;
    // Leaving a level takes going a margin past its line; entering it, only reaching the line.
    const whole = now === Detail.Chunks ? span >= WHOLE_FROM : span > WHOLE_FROM - DETAIL_MARGIN;
    const far = now === Detail.Far ? span > FAR_FROM - DETAIL_MARGIN : span >= FAR_FROM;
    const detail = far ? Detail.Far : whole ? Detail.Whole : Detail.Chunks;
    if (detail === now) return;
    this.detail = detail;
    this.syncDetailGroups();
    for (const pool of this.pools.values()) pool.setDetail(detail);
    this.signs.setDetail(detail);
    this.ground.setWide(detail !== Detail.Chunks);
    this.border.setFar(detail !== Detail.Chunks);
  }

  /**
   * Wild things look better when no two are quite alike: turns, resizes and
   * nudges whatever is being placed on tile (x, y). Works on the scratch
   * position, rotation and scale.
   */
  private scatter(x: number, y: number): void {
    const turn = Math.floor(hash2(x, y, 71) * 4) * (Math.PI / 2);
    const size = 0.85 + hash2(x, y, 97) * 0.3;
    tmpQuaternion.setFromAxisAngle(Y_AXIS, turn);
    tmpScale.set(size, size, size);
    tmpPosition.x += (hash2(x, y, 13) - 0.5) * 0.24;
    tmpPosition.z += (hash2(x, y, 29) - 0.5) * 0.24;
  }

  /**
   * Where a building's model goes. `wide` and `tall` stretch it while it
   * bounces into place; `turns` turns it in quarter turns and `size` scales it
   * (the pieces of a fence or wall).
   */
  private placeMatrix(b: Building, wide = 1, tall = 1, turns = 0, size = 1): THREE.Matrix4 {
    const def = BUILDINGS[b.kind];
    tmpPosition.set(b.x + def.w / 2, 0, b.y + def.h / 2);
    if (NATURE.has(b.kind)) {
      this.scatter(b.x, b.y);
    } else {
      if (turns) tmpQuaternion.setFromAxisAngle(Y_AXIS, turns * (Math.PI / 2));
      else tmpQuaternion.identity();
      tmpScale.set(size, size, size);
    }
    tmpScale.x *= wide;
    tmpScale.y *= tall;
    tmpScale.z *= wide;
    return tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale);
  }

  /** Puts a building's model, and the second piece of a fence junction, in their pools. */
  private drawPieces(b: Building, drawn: Drawn, wide = 1, tall = 1): void {
    this.pool(drawn.key).add(b.id, this.placeMatrix(b, wide, tall, drawn.turns));
    if (drawn.extraKey) {
      this.pool(drawn.extraKey).add(-b.id, this.placeMatrix(b, wide, tall, drawn.extraTurns, EXTRA_PIECE_SCALE));
    }
  }

  /**
   * Quarter turns of a jetty: the model runs from the shore at its north end
   * (smaller y) out over the water, so one with its shore end to the south is
   * turned right round. Slips, ramps and mill wheels face the longest wet edge.
   */
  private static waterTurns(state: GameState, kind: BuildingKind, x: number, y: number): number {
    const duck = isKind(kind, 'duck_house');
    if (hasWaterChannel(kind) || duck) {
      const wet = (u: number, v: number): number => {
        const i = tileIndex(u, v);
        return inBounds(u, v) && state.water[i] && !state.grid[i] ? 1 : 0;
      };
      const edges = duck ? [
        wet(x, y + 1), wet(x + 1, y), wet(x, y - 1), wet(x - 1, y),
      ] : [
        wet(x, y + 2) + wet(x + 1, y + 2), wet(x + 2, y) + wet(x + 2, y + 1),
        wet(x, y - 1) + wet(x + 1, y - 1), wet(x - 1, y) + wet(x - 1, y + 1),
      ];
      const turn = edges.indexOf(Math.max(...edges));
      // The wheel is on +X, a quarter turn ahead of the slips on +Z.
      return isKind(kind, 'water_mill') ? (turn + 3) % 4 : turn;
    }
    if (BUILDINGS[kind].onWater !== 'jetty') return 0;
    const i = tileIndex(x, y);
    return inBounds(x, y) && !state.water[i] ? 0 : 2;
  }

  /** The model of what grows on a field now, or null. */
  cropKey(state: GameState, b: Building): string | null {
    if (!b.crop) return null;
    const stage = cropStage(state, b);
    // Looked up, not built, because this runs for every field every frame.
    return stage === 1 ? 'sprout' : CROP_MODELS[b.crop.kind][stage === 3 ? 1 : 0];
  }

  /**
   * The same village under another state object: its draft while the player
   * rearranges it, or the village itself again. Only what differs is redrawn.
   */
  continueWith(state: GameState): void {
    if (!this.lastState) return;
    this.lastState = state;
    this.lastRev = -2;
  }

  /** While the village is being rearranged: no markers or signposts, and the grid only on the village's own land. */
  setArranging(state: GameState | null): void {
    this.arranging = !!state;
    this.grid.geometry.dispose();
    this.grid.geometry = gridGeometry(state?.owned);
    this.grid.visible = !!state;
    this.signs.clear();
    this.signKey = NaN;
  }

  private arranging = false;

  /** The landmarks (see landmarkview.ts), and the steps the test link gives them in place of the village's own. */
  readonly landmarks: Landmarks;
  /** Railway, wires, turbines and gardens in the air on the land past the map's edge, by age. */
  readonly country: Countryside;
  private countryDue = false;
  private countryAge = 0;
  testLandmarks: LandmarkSteps | null = null;
  /** The landmark and the Great Works that goods can be brought to now, with where a sign stands beside them. One of them has it (see signs.ts); on the map their pins stand for them. */
  private takers: SiteSign[] = [];

  private findTakers(state: GameState): void {
    this.takers.length = 0;
    if (this.testLandmarks || this.testWorks) return;
    for (const kind of openSites(state)) {
      if (siteOf(state, kind).why !== null) continue;
      if (!isWork(kind)) {
        const at = this.landmarks.beside(kind);
        if (at) this.takers.push({ kind, ...at });
        continue;
      }
      const spot = siteSpot(state, kind);
      const off = ((kind === 'wind_garden' ? GARDEN_HALF : GREAT_WORK_TILES / 2) + 0.7) * Math.SQRT1_2;
      if (spot) this.takers.push({ kind, x: spot.x + off, y: 0.9, z: spot.y - off });
    }
  }

  /** The place whose sign is under a finger, or null. Like every floating marker it is drawn over all else, so it comes first. */
  pickSign(sx: number, sy: number): SiteKind | null {
    const sign = this.world || this.arranging || this.hushed || this.behind.length ? null : this.asking.shown.find((s) => s.site)?.site;
    if (!sign) return null;
    const reach = Math.max(PICK_MARKER_PX, (this.markerSize() * this.width) / 4 / this.halfW);
    const p = this.groundToScreen(sign.x, sign.z, sign.y);
    return Math.hypot(p.x - sx, p.y - sy) < reach ? sign.kind : null;
  }

  /** The landmark under a finger, or null (see `pickBuilding`). */
  pickLandmark(sx: number, sy: number): LandmarkKind | null {
    return this.landmarks.pick(sx, sy, this.width / 2 / this.halfW, (x, y, height) => this.groundToScreen(x, y, height));
  }

  /** The Great Works (see greatworkview.ts), and the steps the test link shows some at. */
  readonly works: GreatWorksView;
  testWorks: Partial<Record<GreatWorkKind, number>> | null = null;
  private worksShown: GreatWorks | undefined;
  /** The Great Work under a finger, or null (see `pickBuilding`). */
  pickWork(sx: number, sy: number): GreatWorkKind | null {
    return this.works.pick(sx, sy, this.width / 2 / this.halfW, (x, y, height) => this.groundToScreen(x, y, height));
  }

  /** Told when a step of a landmark or a Great Work, done while the village runs, springs up. */
  onRaised: ((finished: boolean) => void) | null = null;

  /** Stars the town hall wears, and how many goals had been paid when they were counted. */
  private hallStars = 0;
  private paidGoals = -1;

  /** The second model laid over a building: where fences meet, and the stars of the last town hall. */
  private extraOf(key: string, look: ReturnType<typeof boundaryLook>): string | null {
    if (key === LAST_HALL) {
      const stars = hallStarsModel(this.hallStars);
      return stars && this.models.has(stars) ? stars : null;
    }
    return look?.extra ? this.models.resolve(look.extra.model) : null;
  }

  private syncBuildings(state: GameState): void {
    const landmarks = this.testLandmarks ?? state.landmarks;
    if (state !== this.lastState) {
      // A different village was loaded: start from nothing.
      this.endPartMotion();
      this.clearEraTransition();
      for (const pool of this.pools.values()) pool.clear();
      this.parkedCaravan = '';
      this.drawn.clear();
      this.flatIds.clear();
      this.lastBuildingCount = -1;
      this.lastRegrowthKey = -1;
      this.layoutRev++;
      // The signposts' key (rev and plots bought) can repeat in another village.
      this.signs.clear();
      this.signKey = NaN;
      this.pops.length = 0;
      this.wiggles.length = 0;
      this.cropShadowsDirty = false;
      this.cropShadowAt = -Infinity;
      this.waterKey = -1;
      this.lastWaterRev = -1;
      this.canalPhases.clear();
      this.coast = { seed: state.seed, waterVersion: state.waterVersion, headlands: state.headlands };
      const land = this.border.build(this.coast, true);
      this.landmarks.place(land, this.border.terrain!);
      this.grass = grassColors(state.seed, (x, y) => land.sand(x, y));
      this.landmarkRev = this.workRev = -1;
      this.works.place(state);
      this.worksShown = this.testWorks ? worksToLookAt(this.testWorks, state) : undefined;
      this.ships.chart(land);
      this.countryDue = true;
      this.shores = shoresOf(this.coast, land.stacks(), land);
      // A village was loaded: its land shows as it is, without a fade, under its own sky.
      this.wild.sync(state.owned, this.clock, false);
      this.landStatsDirty = true;
      this.atmosphere.reset();
      this.skyFirst = true;
      this.boaters.reset();
      this.waterLights.reset();
      this.lastState = state;
      this.lastRev = -1;
      this.shownEra = state.era;
    }
    this.syncLandmarks(landmarks);
    this.syncWorks(this.worksShown ?? this.worksOf(state));
    if (this.models.version !== this.modelsVersion && this.lastRev !== -1) {
      this.refreshLoadedModels(state);
    }
    if (state.goalsPaid.length !== this.paidGoals) {
      this.paidGoals = state.goalsPaid.length;
      const stars = hallStars(state);
      // A new star: the hall is drawn again with it, and springs up as if just raised.
      if (stars !== this.hallStars && this.lastRev !== -1) this.lastRev = -2;
      this.hallStars = stars;
    }
    if (state.rev === this.lastRev && !this.pendingEraStart) return;
    // Buildings that were already there when the village loaded just appear;
    // ones placed afterwards spring up.
    const loading = this.lastRev === -1;
    const fullSync = this.lastRev === -2;
    const pending = !loading ? this.pendingEraStart : null;
    if (pending) {
      this.pendingEraStart = null;
      if (this.eraTransition) this.finishEraTransition(false);
    }
    const displayEra = pending ? pending.to : state.era;
    this.lastRev = state.rev;
    let regrowthKey = state.regrowth.length;
    for (let i = 0; i < state.regrowth.length; i++) {
      const tree = state.regrowth[i]!;
      regrowthKey = (regrowthKey * 31 + tree.id * 2 + (state.time - tree.cutAt < TREE_REGROW_SECONDS / 2 ? 0 : 1)) | 0;
    }

    // Fast path for in-place level upgrades (e.g. cottage_6 -> cottage_7):
    // updates only the changed building(s) without rescanning water, canals, terrain, life, crates or signs.
    if (
      !loading
      && !fullSync
      && !pending
      && displayEra === this.shownEra
      && state.waterRev === this.lastWaterRev
      && state.buildings.length === this.lastBuildingCount
      && regrowthKey === this.lastRegrowthKey
    ) {
      let inPlace = true;
      let upgraded: Building[] | null = null;
      for (let i = 0; i < state.buildings.length; i++) {
        const b = state.buildings[i]!;
        if (BUILDINGS[b.kind].flat || (isGreatWork(b.kind) && this.works.drawn(b.kind) > 0)) {
          if (this.flatIds.get(b.id) !== tileIndex(b.x, b.y)) {
            inPlace = false;
            break;
          }
          continue;
        }
        const d = this.drawn.get(b.id);
        if (!d || d.x !== b.x || d.y !== b.y || BASE_KIND[d.kind] !== BASE_KIND[b.kind]) {
          inPlace = false;
          break;
        }
        if (d.kind !== b.kind || Boolean(b.construction) !== d.constructing || d.constructing) {
          const base = BASE_KIND[b.kind] ?? b.kind;
          if (SMOKY.has(base) && !BUILDINGS[b.kind].housing && (LEVEL_OF[d.kind] === STEAM_AGE) !== (LEVEL_OF[b.kind] === STEAM_AGE)) {
            inPlace = false;
            break;
          }
          (upgraded ??= []).push(b);
        }
      }
      if (inPlace) {
        let shadowTouched = false;
        let glowTouched = false;
        let animalTouched = false;
        if (upgraded) {
          for (let i = 0; i < upgraded.length; i++) {
            const b = upgraded[i]!;
            const d = this.drawn.get(b.id)!;
            const look = boundaryLook(state, b.kind, b.x, b.y, displayEra);
            const frame = b.construction && state.time - b.construction.startedAt >= buildTime(state, b.construction.kind) / 2;
            const key = frame ? 'construction_frame' : look ? this.models.resolve(look.main.model) : this.modelOf(b.kind, b.x, b.y, state.seed, displayEra);
            const turns = look ? look.main.turns : GameRenderer.waterTurns(state, b.kind, b.x, b.y);
            const extraKey = frame ? null : this.extraOf(key, look);
            const extraTurns = look?.extra?.turns ?? 0;
            d.kind = b.kind;
            d.constructing = Boolean(b.construction);
            if (d.key === key && d.turns === turns && d.extraKey === extraKey && d.extraTurns === extraTurns) continue;
            if (this.eraItems.length > 0) {
              for (let j = 0; j < this.eraItems.length; j++) {
                if (this.eraItems[j]!.building.id === b.id) this.eraItems[j]!.phase = 3;
              }
            }
            const prevKey = d.key;
            const oldPool = this.pool(prevKey);
            oldPool.remove(b.id);
            if (d.extraKey) this.pool(d.extraKey).remove(-b.id);
            d.key = key;
            d.turns = turns;
            d.extraKey = extraKey;
            d.extraTurns = extraTurns;
            this.drawPieces(b, d);
            const newPool = this.pool(key);
            if (oldPool.castsShadow || newPool.castsShadow) shadowTouched = true;
            if (GLOWS[prevKey] || GLOWS[key] || HEARTHS[prevKey] || HEARTHS[key] || prevKey === 'construction_frame' || prevKey === 'construction') glowTouched = true;
            if (BUILDINGS[b.kind].produce?.animal) animalTouched = true;
            if (!look) this.pops.push({ building: b, crop: false, start: this.clock });
          }
        }
        if (animalTouched) this.herdRev++;
        if (glowTouched) this.glowsDirty = true;
        if (shadowTouched) {
          this.shadowsDirty = true;
          this.deferShadowFrame = true;
        }
        if (upgraded && !this.eraAnimating) this.pruneDue = true;
        return;
      }
    }

    this.lastBuildingCount = state.buildings.length;
    this.lastRegrowthKey = regrowthKey;
    let waterChanged = loading;
    let changedOutsideWave = loading;
    let glowChanged = loading;
    this.herdRev++;

    for (const [id, drawn] of this.drawn) {
      const b = state.byId.get(id);
      if (b && !(isGreatWork(b.kind) && this.works.drawn(b.kind) > 0)) continue;
      changedOutsideWave = true;
      glowChanged = true;
      if (drawn.channel) waterChanged = true;
      this.pool(drawn.key).remove(id);
      if (drawn.extraKey) this.pool(drawn.extraKey).remove(-id);
      if (drawn.cropKey) this.pool(drawn.cropKey).remove(id);
      this.drawn.delete(id);
      if (this.eraItems.length > 0) {
        for (let i = 0; i < this.eraItems.length; i++) {
          if (this.eraItems[i]!.building.id === id) this.eraItems[i]!.phase = 3;
        }
      }
    }

    // Stumps and young trees leave the ground free for building.
    this.pools.get('tree_stump')?.clear();
    this.pools.get('sapling')?.clear();
    for (const tree of state.regrowth) {
      const key = state.time - tree.cutAt < TREE_REGROW_SECONDS / 2 ? 'tree_stump' : 'sapling';
      this.pool(key).add(tree.id, tmpMatrix.makeTranslation(tree.x + 0.5, 0, tree.y + 0.5));
    }
    this.fields.length = 0;
    this.homes.length = 0;
    this.pens.length = 0;
    this.smokers.length = this.engines.length = 0;
    this.trees.length = 0;
    this.roads.length = 0;
    this.markets.length = 0;
    this.flatIds.clear();
    this.hall = null;
    this.stop = null;
    let paths = 0;
    let occupied = 0;
    for (const b of state.buildings) {
      const def = BUILDINGS[b.kind];
      // Ids are never reused, so these sums change whenever something is laid, lifted or moved,
      // and stay the same when a building is only improved in place.
      const mark = b.id * (tileIndex(b.x, b.y) + 1);
      if (def.flat || isKind(b.kind, 'fish_pond')) paths += mark;
      occupied += mark;
      if (isKind(b.kind, 'field')) this.fields.push(b);
      if (def.housing) this.homes.push(b);
      if (def.produce) this.pens.push(b);
      if (SMOKY.has(BASE_KIND[b.kind] ?? b.kind)) (LEVEL_OF[b.kind] === STEAM_AGE && !BUILDINGS[b.kind].housing ? this.engines : this.smokers).push(b);
      if (b.kind.startsWith('tree_') || b.kind === 'bush') this.trees.push(b);
      else if (b.kind === 'road') this.roads.push(b);
      if (isKind(b.kind, 'townhall')) this.hall = b;
      if (isKind(b.kind, 'caravan_stop')) this.stop ??= b;
      if (isKind(b.kind, 'market')) this.markets.push(b);
      if (def.flat || (isGreatWork(b.kind) && this.works.drawn(b.kind) > 0)) {
        this.flatIds.set(b.id, tileIndex(b.x, b.y));
        continue;
      }
      // Fences and walls follow their row: straight, turned or a corner, from
      // their neighbours. Homes, trees and rocks are drawn with one of a few
      // look-alikes, chosen by their tile.
      const look = boundaryLook(state, b.kind, b.x, b.y, displayEra);
      const frame = b.construction && state.time - b.construction.startedAt >= buildTime(state, b.construction.kind) / 2;
      const key = frame ? 'construction_frame' : look ? this.models.resolve(look.main.model) : this.modelOf(b.kind, b.x, b.y, state.seed, displayEra);
      const turns = look ? look.main.turns : GameRenderer.waterTurns(state, b.kind, b.x, b.y);
      const extraKey = frame ? null : this.extraOf(key, look);
      const extraTurns = look?.extra?.turns ?? 0;
      let drawn = this.drawn.get(b.id);
      let pop = !loading;
      if (drawn) {
        const moved = drawn.x !== b.x || drawn.y !== b.y;
        if (!moved && drawn.key === key && drawn.turns === turns && drawn.extraKey === extraKey && drawn.extraTurns === extraTurns) continue;
        // During an era transformation, keep each changing building in its old model until the wave reaches it.
        if (pending) {
          this.dropPopAndWiggle(b.id);
          const isHall = isKind(b.kind, 'townhall');
          const roof = Math.max(this.roofTop(drawn.key, 1.4), this.roofTop(key, 1.4));
          this.eraItems.push({
            building: b, oldKey: drawn.key, newKey: key, turns, extraKey, extraTurns,
            delay: 0, phase: 0, isHall, cx: b.x + def.w / 2, cy: b.y + def.h / 2, w: def.w, h: def.h, roof,
          });
          if (hasWaterChannel(b.kind)) waterChanged = true;
          continue;
        }
        // Improved into another kind, or a fence whose neighbours changed: swap its model.
        // Only an improvement bounces; a row being drawn should not shake the pieces already laid.
        if (this.eraItems.length > 0) {
          for (let i = 0; i < this.eraItems.length; i++) {
            if (this.eraItems[i]!.building.id === b.id) this.eraItems[i]!.phase = 3;
          }
        }
        pop &&= !look;
        this.pool(drawn.key).remove(b.id);
        if (drawn.extraKey) this.pool(drawn.extraKey).remove(-b.id);
        if (moved && drawn.cropKey) {
          // Its crop goes along: drawn again where the field now is.
          this.pool(drawn.cropKey).remove(b.id);
          drawn.cropKey = null;
          drawn.cropSeen = false;
        }
        const prevKey = drawn.key;
        drawn.kind = b.kind;
        drawn.constructing = Boolean(b.construction);
        drawn.x = b.x;
        drawn.y = b.y;
        drawn.key = key;
        drawn.turns = turns;
        drawn.extraKey = extraKey;
        drawn.extraTurns = extraTurns;
        if (moved || GLOWS[prevKey] || GLOWS[key] || HEARTHS[prevKey] || HEARTHS[key] || prevKey === 'construction_frame' || prevKey === 'construction') {
          glowChanged = true;
        }
      } else {
        drawn = { kind: b.kind, constructing: Boolean(b.construction), key, x: b.x, y: b.y, turns, extraKey, extraTurns, cropKey: null, cropSeen: !loading, channel: hasWaterChannel(b.kind) };
        this.drawn.set(b.id, drawn);
        glowChanged = true;
      }
      if (hasWaterChannel(b.kind)) waterChanged = true;
      changedOutsideWave = true;
      this.drawPieces(b, drawn);
      if (pop) this.pops.push({ building: b, crop: false, start: this.clock });
    }

    if (pending) {
      this.beginEraWave(pending.from, pending.to);
    }

    const canalChanged = state.waterRev !== this.lastWaterRev;
    if (waterChanged || canalChanged) this.waterKey = -1;
    this.syncWater(state);
    if (loading || canalChanged || paths !== this.lastPaths) {
      this.syncCanals(state, loading);
    }
    // The ground geometry only changes when paths, canals or water change;
    // an era change alone updates the shader's path-style uniform without re-uploading 9,216 tiles.
    if (loading || paths !== this.lastPaths || canalChanged) {
      if (loading) layYards(state, displayEra, this.yards);
      else if (Math.max(displayEra, this.pathEra) >= YARD_ERA) this.groundDue = true;
      this.lastPaths = paths;
      this.pathEra = displayEra;
      this.lastWaterRev = state.waterRev;
      this.paintTerrain(state, displayEra);
    } else if (displayEra !== this.pathEra) {
      const prevEra = this.pathEra;
      this.pathEra = displayEra;
      this.eraWaveUniforms.uPath.value.x = GameRenderer.pathStyle(displayEra);
      if (Math.max(displayEra, prevEra) >= YARD_ERA) this.groundDue = true;
    }
    if (!pending && this.eraItems.length === 0) this.shownEra = displayEra;
    if (loading) {
      this.ground.rebuild(state, this.yards);
      this.wild.wear(state);
      this.settleGround(state);
      this.groundKey = occupied;
      this.groundDue = false;
      this.layoutRev++;
      this.syncLife(state);
    } else if (occupied !== this.groundKey || canalChanged) {
      this.groundKey = occupied;
      this.groundDue = true;
      this.layoutRev++;
      glowChanged = true;
      this.syncLife(state);
    }
    if (glowChanged || waterChanged || canalChanged) this.glowsDirty = true;
    if (!pending || changedOutsideWave || waterChanged || canalChanged) this.shadowsDirty = true;
    if (!pending && !this.eraAnimating) this.pruneUnused(state);
  }

  /**
   * The water surface, built again when what stands in the water changes: a
   * fish pond dug, a jetty or bridge laid (their posts make foam), a rock on
   * the bank cleared.
   */
  private syncWater(state: GameState): void {
    let key = state.waterRev * 100003;
    for (const b of state.buildings) {
      const def = BUILDINGS[b.kind];
      const mark = b.id * (tileIndex(b.x, b.y) + 1);
      if (isKind(b.kind, 'fish_pond') || def.onWater) key += mark;
      else if (b.kind === 'road' && state.water[tileIndex(b.x, b.y)]) key += mark;
      else if (hasWaterChannel(b.kind)) {
        // What is built on the beach before its slip closes that beach again (see below).
        for (let turn = 0; turn < 4; turn++) if (this.slipFront(state, b, turn)) key += mark * (turn + 2);
      }
      else if ((b.kind === 'rock' || b.kind === 'outcrop') && this.byWater(state, b)) key += mark;
      else if (ROOTED.test(b.kind) && this.byWater(state, b)) key += mark * 7;
    }
    if (key === this.waterKey) return;
    this.waterKey = key;
    const wet = this.wet;
    wet.set(state.water);
    const river = this.river;
    river.fill(0);
    const posts = this.posts;
    posts.fill(0);
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) if (state.water[tileIndex(x, y)] && regionAt(x, y) === 'river' && !seaAt(this.coast, x, y)) river[tileIndex(x, y)] = 1;
    }
    for (const b of state.buildings) {
      const def = BUILDINGS[b.kind];
      const dug = isKind(b.kind, 'fish_pond');
      const stands = !!def.onWater
        || (b.kind === 'road' && state.water[tileIndex(b.x, b.y)] === 1)
        || ((b.kind === 'rock' || b.kind === 'outcrop') && this.byWater(state, b));
      if (ROOTED.test(b.kind) && this.byWater(state, b)) posts[tileIndex(b.x, b.y)] = TREE_ROOTS;
      if (!dug && !stands) continue;
      for (let dy = 0; dy < def.h; dy++) {
        for (let dx = 0; dx < def.w; dx++) {
          const t = tileIndex(b.x + dx, b.y + dy);
          if (dug) wet[t] = 1;
          else posts[t] = 1;
        }
      }
    }
    // Extend the surface into the slip or under the wheel. These tiles stay land for placement.
    for (const b of state.buildings) {
      if (!hasWaterChannel(b.kind)) continue;
      const turns = this.drawn.get(b.id)?.turns ?? 0;
      const turn = isKind(b.kind, 'water_mill') ? (turns + 1) % 4 : turns;
      const start = tileIndex(b.x + (turn === 1 ? 1 : 0), b.y + (turn === 0 ? 1 : 0));
      wet[start] = wet[start + (turn % 2 ? MAP_W : 1)] = 1;
      // By the sea the shore may run aslant past the slip: the water comes up to its whole front, over a free tile of beach.
      const ahead = this.slipFront(state, b, turn);
      if (ahead) for (const i of ahead) wet[i] = 1;
      if (regionAt(b.x, b.y) === 'river' && !ahead) river[start] = river[start + (turn % 2 ? MAP_W : 1)] = 1;
    }
    this.water.rebuild(wet, river, posts, this.shores!);
  }

  /** The two tiles before a slip that opens towards `turn` (0 south, 1 east, 2 north, 3 west), if it opens to the sea and nothing is built there. */
  private slipFront(state: GameState, b: Building, turn: number): [number, number] | null {
    const x = b.x + (turn === 1 ? 2 : turn === 3 ? -1 : 0);
    const y = b.y + (turn === 0 ? 2 : turn === 2 ? -1 : 0);
    const x2 = x + (turn % 2 ? 0 : 1);
    const y2 = y + (turn % 2 ? 1 : 0);
    if (!inBounds(x, y) || !inBounds(x2, y2)) return null;
    const a = tileIndex(x, y);
    const c = tileIndex(x2, y2);
    if (state.grid[a] || state.grid[c] || !(seaAt(this.coast, x, y) || seaAt(this.coast, x2, y2))) return null;
    return [a, c];
  }

  /** Draws stakes on planned canal tiles, dirt mounds while digging, and plank crossings where paths cross canals. */
  private syncCanals(state: GameState, loading: boolean): void {
    const stakes = this.stakeMesh.instanceMatrix.array as Float32Array;
    const mounds = this.moundMesh.instanceMatrix.array as Float32Array;
    const crossings = this.crossingMesh.instanceMatrix.array as Float32Array;
    let ns = 0;
    let nm = 0;
    let nc = 0;
    const maxS = this.stakeMesh.count >= 0 ? stakes.length / 16 : 0;
    const maxM = mounds.length / 16;
    const maxC = crossings.length / 16;
    const write = (arr: Float32Array, idx: number, x: number, y: number, z: number, sx: number, sy: number, sz: number): void => {
      const o = idx * 16;
      arr[o] = sx; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
      arr[o + 4] = 0; arr[o + 5] = sy; arr[o + 6] = 0; arr[o + 7] = 0;
      arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = sz; arr[o + 11] = 0;
      arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
    };

    for (const [i, canal] of state.canals) {
      const x = i % MAP_W;
      const y = (i / MAP_W) | 0;
      const prev = this.canalPhases.get(i);
      if (!loading && prev !== canal.phase) {
        if (canal.phase === 'dug') this.digBurst(x + 0.5, y + 0.5);
        else if (canal.phase === 'filled') this.rippleBurst(x + 0.5, y + 0.5, true);
      }
      if (canal.phase === 'planned' && ns < maxS) {
        write(stakes, ns++, x + 0.5, 0, y + 0.5, 1, 1, 1);
      }
      if ((canal.phase === 'dug' || (canal.phase === 'planned' && canal.progress > 0)) && nm < maxM) {
        const s = canal.phase === 'dug' ? 1 : 0.45 + 0.45 * Math.min(1, canal.progress / CANAL_DIG_SECONDS);
        write(mounds, nm++, x + 0.5, 0, y + 0.5, s, s, s);
      }
      if (canal.phase === 'filled' && state.grid[i] !== 0 && nc < maxC) {
        const b = state.byId.get(state.grid[i]!);
        if (b?.kind === 'road') {
          const ew = (x > 0 && state.water[i - 1]) || (x < MAP_W - 1 && state.water[i + 1]);
          const ns = (y > 0 && state.water[i - MAP_W]) || (y < MAP_H - 1 && state.water[i + MAP_W]);
          const o = nc++ * 16;
          if (!ew && ns) {
            // Rotate 90° so planks run perpendicular to a north-south canal.
            crossings[o] = 0; crossings[o + 1] = 0; crossings[o + 2] = -1; crossings[o + 3] = 0;
            crossings[o + 4] = 0; crossings[o + 5] = 1; crossings[o + 6] = 0; crossings[o + 7] = 0;
            crossings[o + 8] = 1; crossings[o + 9] = 0; crossings[o + 10] = 0; crossings[o + 11] = 0;
            crossings[o + 12] = x + 0.5; crossings[o + 13] = 0; crossings[o + 14] = y + 0.5; crossings[o + 15] = 1;
          } else {
            write(crossings, nc - 1, x + 0.5, 0, y + 0.5, 1, 1, 1);
          }
        }
      }
    }
    this.canalPhases.clear();
    for (const [i, canal] of state.canals) this.canalPhases.set(i, canal.phase);

    this.stakeMesh.count = ns;
    this.stakeMesh.visible = ns > 0;
    if (ns > 0) uploadFirst(this.stakeMesh.instanceMatrix, ns, 16);
    this.moundMesh.count = nm;
    this.moundMesh.visible = nm > 0;
    if (nm > 0) uploadFirst(this.moundMesh.instanceMatrix, nm, 16);
    this.crossingMesh.count = nc;
    this.crossingMesh.visible = nc > 0;
    if (nc > 0) uploadFirst(this.crossingMesh.instanceMatrix, nc, 16);
  }

  /** True when water touches a building's side. */
  private byWater(state: GameState, b: Building): boolean {
    const def = BUILDINGS[b.kind];
    for (let y = b.y - 1; y <= b.y + def.h; y++) {
      for (let x = b.x - 1; x <= b.x + def.w; x++) if (inBounds(x, y) && state.water[tileIndex(x, y)]) return true;
    }
    return false;
  }

  /**
   * Who is out on the water, laid out again when something is built or
   * cleared: boats by each boathouse, swimmers off each jetty, the patches
   * lanterns float on, and the lights mirrored in the water.
   */
  private layoutWaterLife(state: GameState): void {
    const boathouses: Building[] = [];
    const jetties: Building[] = [];
    for (const b of state.buildings) {
      const leisure = BUILDINGS[b.kind].leisure;
      if (!leisure || onWildLand(state, b)) continue;
      (leisure === 'boat' ? boathouses : jetties).push(b);
    }
    const hall = townHallOf(state);
    if (hall && this.border.land) this.ships.moor(state, this.border.land, hall.x + 1.5, hall.y + 1.5);
    const wet = this.wet;
    this.boaters.set(waterPatches(state, wet, boathouses, 5, 2), waterPatches(state, wet, jetties, 3, 3, 4));
    this.waterLights.set(this.glowSpots, windowsByWater(state, wet), this.ships.berths, wet, waterPatches(state, wet, [...jetties, ...boathouses], 5, 1, 8));
  }

  /** Fits the ground to the trees and rocks on it (see `Terrain.settle`). */
  private settleGround(state: GameState): void {
    this.border.terrain?.settle((tree, rock) => {
      for (const b of state.buildings) {
        if (!NATURE.has(b.kind)) continue;
        const def = BUILDINGS[b.kind];
        if (b.kind.startsWith('tree')) tree(b.x + 0.5, b.y + 0.5, b.kind !== 'tree_pine');
        else if (b.kind === 'rock' || b.kind === 'outcrop') rock(b.x + def.w / 2, b.y + def.h / 2, def.w);
      }
    }, (x, y) => inBounds(x, y) && this.wet[tileIndex(x, y)] === 1);
  }

  /**
   * What lives about the village only in the picture, laid out again when
   * something is built or cleared: the hats villagers wear for the workplace
   * nearest home, lily pads, reeds and ducks on the ponds, and pets at homes.
   */
  private syncLife(state: GameState): void {
    this.trades = homeTrades(state);
    const pond = pondDecor(state, (x, y) => seaAt(this.coast, x, y));
    this.placeStill(LILY, pond.lilies, POND_Y);
    this.placeStill(REEDS, pond.reeds, 0);
    this.placeStill('river_reeds', pond.riverReeds, 0);
    this.placeStill('river_rocks', pond.riverRocks, 0);
    this.critters.set([...pond.ducks, ...petYards(state)]);
  }

  /** Lays out every model of one still kind, replacing the last layout. */
  private placeStill(key: string, spots: Spot[], y: number): void {
    const pool = this.pool(key);
    pool.clear();
    for (let i = 0; i < spots.length; i++) {
      const spot = spots[i]!;
      tmpPosition.set(spot.x, y, spot.z);
      tmpQuaternion.setFromAxisAngle(Y_AXIS, spot.turn);
      tmpScale.set(spot.size, spot.size, spot.size);
      pool.add(i + 1, tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale));
    }
  }

  /**
   * Regrows the grass and flowers after something was built or cleared. While
   * a finger is painting a row this happens a few times a second, not once
   * per piece.
   */
  private syncGround(state: GameState): void {
    if (!this.groundDue || this.clock - this.groundAt < 0.2) return;
    this.groundDue = false;
    this.groundAt = this.clock;
    if (layYards(state, this.pathEra, this.yards)) this.paintTerrain(state, this.pathEra);
    this.ground.rebuild(state, this.yards);
    this.wild.wear(state);
    this.settleGround(state);
  }

  private syncCrops(state: GameState): void {
    const rainSec = this.sky.rain > 0 ? Math.floor(state.time) : -1;
    if (
      state === this.cropState
      && state.rev === this.cropRev
      && state.stats.planted === this.cropPlanted
      && state.stats.harvested === this.cropHarvested
      && state.time >= this.lastCropTime
      && state.time < this.nextCropAt
      && (rainSec < 0 || rainSec === this.lastRainCropSec)
    ) {
      return;
    }
    this.cropState = state;
    this.cropRev = state.rev;
    this.cropPlanted = state.stats.planted;
    this.cropHarvested = state.stats.harvested;
    this.lastCropTime = state.time;
    this.lastRainCropSec = rainSec;
    let nextAt = Infinity;
    for (const field of this.fields) {
      const drawn = this.drawn.get(field.id);
      if (!drawn) continue;
      const key = this.cropKey(state, field);
      if (key !== drawn.cropKey) {
        if (drawn.cropKey) this.pool(drawn.cropKey).remove(field.id);
        if (key) this.pool(key).add(field.id, this.placeMatrix(field));
        if (key && drawn.cropSeen) this.pops.push({ building: field, crop: true, start: this.clock });
        drawn.cropKey = key;
        this.cropShadowsDirty = true;
      }
      drawn.cropSeen = true;
      if (field.crop) {
        const grow = CROPS[field.crop.kind].growTime;
        const midAt = field.crop.plantedAt + grow * 0.3;
        const ripeAt = field.crop.plantedAt + grow;
        if (state.time < midAt && midAt < nextAt) nextAt = midAt;
        else if (state.time < ripeAt && ripeAt < nextAt) nextAt = ripeAt;
      }
    }
    this.nextCropAt = nextAt;
  }

  private landmarkRev = -1;

  private syncLandmarks(steps: LandmarkSteps): void {
    const marks = this.landmarks;
    marks.sync(steps, this.clock, !this.testLandmarks);
    if (marks.rev === this.landmarkRev) return;
    this.landmarkRev = marks.rev;
    this.glowsDirty = true;
    this.shadowsDirty = true;
    this.lighthouse.place(marks.lamp);
  }

  private workRev = -1;
  private worksKey = -1;
  private worksNow: GreatWorks = {};

  /** The village's own works, looked up again when a building or a step changed. */
  private worksOf(state: GameState): GreatWorks {
    if (state.rev !== this.worksKey || this.lastRev < 0) {
      this.worksKey = state.rev;
      this.worksNow = worksToDraw(state);
      this.works.gardenOpen = openWorks(state).includes('wind_garden');
    }
    return this.worksNow;
  }

  private syncWorks(works: GreatWorks | undefined): void {
    this.works.sync(works, this.clock);
    if (this.works.rev === this.workRev) return;
    this.workRev = this.works.rev;
    // The place it was makes way for its first step.
    if (this.lastRev !== -1) this.lastRev = -2;
    this.glowsDirty = true;
    this.shadowsDirty = true;
  }

  /** A step of a landmark or a Great Work is done: dust from its foot and a shower of light, and fireworks once it is whole. */
  private raisedBurst(x: number, y: number, z: number, half: number, finished: boolean): void {
    const p = this.particles;
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2;
      p.spawn(
        x + Math.cos(a) * half * 0.8, y + 0.15, z + Math.sin(a) * half * 0.8, Math.cos(a) * 1.5, 0.35 + Math.random() * 0.4, Math.sin(a) * 1.5,
        1.1 + Math.random() * 0.5, 0.42 + Math.random() * 0.3, -0.02, 2.2, this.dustColor, 0.3, 0, 0.6,
      );
    }
    for (let i = 0; i < 46; i++) {
      const a = i * 2.39996;
      const r = half * Math.sqrt((i + 0.5) / 46);
      p.spawn(
        x + Math.cos(a) * r, y + 0.3 + Math.random() * 1.6, z + Math.sin(a) * r, Math.cos(a) * 0.3, 1.7 + Math.random() * 1.7, Math.sin(a) * 0.3,
        1.2 + Math.random() * 0.8, 0.14 + Math.random() * 0.1, -0.04, 1.1, this.sparkleColor,
      );
    }
    if (finished) this.eraBurst(x, z);
  }

  /** Steam from the hot spring, cold mist that rolls out of the ice cave, smoke from the inn. */
  private puffLandmarks(cap: number, reach: number): void {
    const vents = this.landmarks.vents;
    for (let i = 0; i < vents.length && this.particles.count < cap; i++) {
      const v = vents[i]!;
      if ((i + this.smokeRound) % v.every !== 0 || Math.abs(v.x - this.view.x) > reach || Math.abs(v.z - this.view.z) > reach) continue;
      const wide = (Math.random() - 0.5) * 0.5;
      if (v.cold) {
        this.particles.spawn(
          v.x + wide, v.y, v.z - wide, 0.3 + Math.random() * 0.14, 0.02, 0.3 + Math.random() * 0.14,
          3 + Math.random() * 0.9, 0.85 + Math.random() * 0.4, 0.004, 0.45, this.mistColor, 0.12, 0, 0.9,
        );
      } else {
        this.particles.spawn(
          v.x + wide, v.y, v.z - wide, 0.05, 0.34 + Math.random() * 0.16, -0.05,
          2.6 + Math.random() * 0.9, 0.55 + Math.random() * 0.3, -0.06, 0.7, this.smokeColor, 0.4, 0, 0.7,
        );
      }
    }
  }

  /** A puff of steam from an engine: white, thick, and longer in the air than smoke. */
  private puffSteam(x: number, y: number, z: number, big: number): void {
    this.particles.spawn(
      x + (Math.random() - 0.5) * 0.06, y, z + (Math.random() - 0.5) * 0.06, 0.08 + Math.random() * 0.05, 0.5 + Math.random() * 0.2, -0.04 - Math.random() * 0.05,
      (3 + Math.random() * 0.8) * (0.5 + 0.5 * big), (1 + Math.random() * 0.4) * big, -0.07, 0.6, this.steamColor, 0.5, 0, 1,
    );
  }

  /** Smoke from the chimneys of lived-in homes and the tavern, and the steam of Steam Town: its works, its trams and its cars. */
  private puffSmoke(dt: number): void {
    this.smokeClock += dt;
    if (this.smokeClock < SMOKE_STEP) return;
    this.smokeClock %= SMOKE_STEP;
    this.smokeRound++;
    // Only chimneys near what is on screen; smoke far away would never be seen.
    // Leave at least half the particle slots for harvest, collect and dust bursts.
    const smokeCap = MAX_PARTICLES >> 1;
    if (this.particles.count >= smokeCap) return;
    const reach = this.view.span * 1.7 + 4;
    this.puffLandmarks(smokeCap, reach);
    if (this.country.funnel.on) this.puffSteam(this.country.funnel.x, this.country.funnel.y, this.country.funnel.z, 1);
    for (const v of this.vehicles.traffic.vehicles) {
      if (!v.drive.steam || v.size < 1 || (v.id + this.smokeRound) % 2 !== 0) continue;
      this.puffSteam(v.x - v.dx * v.drive.steam[1], v.drive.steam[0], v.y - v.dy * v.drive.steam[1], 0.45);
    }
    for (const b of this.engines) {
      if (this.particles.count >= smokeCap || (b.id + this.smokeRound) % 3 !== 0) continue;
      const def = BUILDINGS[b.kind], x = b.x + def.w / 2, z = b.y + def.h / 2;
      const at = CHIMNEYS[this.drawn.get(b.id)?.key ?? ''];
      if (at && Math.abs(x - this.view.x) <= reach && Math.abs(z - this.view.z) <= reach) this.puffSteam(x + at[0], at[1], z + at[2], 1);
    }
    // Among engines the many chimneys of the homes smoke less, and leave them room.
    const busy = this.engines.length > 0;
    const turns = busy ? 6 : 3;
    const most = busy ? smokeCap >> 1 : smokeCap;
    for (const b of this.smokers) {
      if (this.particles.count >= most) break;
      if ((b.id + this.smokeRound) % turns !== 0) continue;
      const def = BUILDINGS[b.kind];
      if (def.housing && b.residents === 0) continue;
      const x = b.x + def.w / 2;
      const z = b.y + def.h / 2;
      if (Math.abs(x - this.view.x) > reach || Math.abs(z - this.view.z) > reach) continue;
      const at = CHIMNEYS[this.drawn.get(b.id)?.key ?? ''];
      if (!at) continue;
      // A breath of drift even when calm; the wind carries it off as it rises.
      this.particles.spawn(
        x + at[0] + (Math.random() - 0.5) * 0.06, at[1], z + at[2] + (Math.random() - 0.5) * 0.06,
        0.1 + Math.random() * 0.06, 0.3 + Math.random() * 0.15, -0.05 - Math.random() * 0.06,
        2.4 + Math.random() * 0.8, 0.44 + Math.random() * 0.22, -0.06, 0.7, this.smokeColor, 0.45, 0, 0.85,
      );
    }
  }

  /** Bounces newly placed buildings and newly grown crops into place. */
  private animatePops(): void {
    const pops = this.pops;
    if (pops.length === 0) return;
    let settled = false;
    for (let i = pops.length - 1; i >= 0; i--) {
      const pop = pops[i]!;
      const drawn = this.drawn.get(pop.building.id);
      const key = drawn ? (pop.crop ? drawn.cropKey : drawn.key) : null;
      const t = (this.clock - pop.start) / (pop.crop ? CROP_POP_SECONDS : POP_SECONDS);
      if (key) {
        // Squash and stretch: it shoots up thin, then settles wide.
        const from = pop.crop ? 0.55 : 0.3;
        const tall = t >= 1 ? 1 : from + (1 - from) * springOut(t);
        const wide = t >= 1 ? 1 : 0.72 + 0.28 * springOut(t * 1.35);
        const pool = this.pool(key);
        if (pop.crop) {
          const m = this.placeMatrix(pop.building, wide, tall);
          if (!pool.setChunkMatrix(pop.building.id, m)) pool.add(pop.building.id, m);
        } else {
          if (t < 1 && !drawn!.extraKey) {
            const m = this.placeMatrix(pop.building, wide, tall, drawn!.turns);
            if (!pool.setChunkMatrix(pop.building.id, m)) this.drawPieces(pop.building, drawn!, wide, tall);
          } else {
            this.drawPieces(pop.building, drawn!, wide, tall);
          }
          if (pool.castsShadow && t >= 1) settled = true;
        }
      }
      if (t >= 1 || !key) {
        pops[i] = pops[pops.length - 1]!;
        pops.pop();
      }
    }
    // Redraw the shadow map once the bouncing building settles instead of every 80 ms during a 0.4 s spring.
    if (settled) this.shadowsDirty = true;
  }

  /** Animates quick squash-and-stretch/shake reactions on tapped items without dirtying shadows. */
  private animateWiggles(): void {
    const wiggles = this.wiggles;
    if (wiggles.length === 0) return;
    for (let i = wiggles.length - 1; i >= 0; i--) {
      const w = wiggles[i]!;
      const t = (this.clock - w.start) / WIGGLE_SECONDS;
      const done = t >= 1;
      const p = done ? 1 : Math.max(0, t);
      const decay = 1 - p;
      const wave = done ? 0 : Math.sin(p * Math.PI * 3) * decay;
      const wide = w.mode === 'shake' ? 1 - wave * 0.08 : 1 - wave * 0.14;
      const tall = w.mode === 'shake' ? 1 + wave * 0.08 : 1 + wave * 0.2;
      const tilt = done ? 0 : w.mode === 'sway' ? Math.sin(p * Math.PI * 4) * decay * 0.12 : w.mode === 'shake' ? Math.sin(p * Math.PI * 6) * decay * 0.09 : 0;

      if (!w.building) {
        if (this.cart) {
          tmpPosition.set(this.cart.x + WAGON_W / 2, 0, this.cart.y + WAGON_H / 2);
          tmpQuaternion.identity();
          tmpScale.set(wide, tall, wide);
          this.pool(this.wagon).add(CART_ID, tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale));
        }
        if (done) {
          wiggles[i] = wiggles[wiggles.length - 1]!;
          wiggles.pop();
        }
        continue;
      }

      const drawn = this.drawn.get(w.building.id);
      const key = drawn ? (w.crop ? drawn.cropKey : drawn.key) : null;
      if (!key || !drawn) {
        wiggles[i] = wiggles[wiggles.length - 1]!;
        wiggles.pop();
        continue;
      }
      const m = this.placeMatrix(w.building, wide, tall, w.crop ? 0 : drawn.turns);
      if (tilt !== 0) {
        tmpQuaternion.setFromAxisAngle(Z_AXIS, tilt);
        // Apply tilt in local space without overwriting `m` (which aliases `tmpMatrix`).
        m.multiply(tmpTiltMatrix.makeRotationFromQuaternion(tmpQuaternion));
      }
      if (w.crop) {
        this.pool(key).add(w.building.id, m);
      } else {
        this.pool(drawn.key).add(w.building.id, m);
        if (drawn.extraKey) {
          this.pool(drawn.extraKey).add(-w.building.id, this.placeMatrix(w.building, wide, tall, drawn.extraTurns, EXTRA_PIECE_SCALE));
        }
      }
      if (done) {
        wiggles[i] = wiggles[wiggles.length - 1]!;
        wiggles.pop();
      }
    }
  }
  /** True when tile (x, y) is dry and nothing but a path stands on it: room for a crate. */
  private static clear(state: GameState, x: number, y: number): boolean {
    if (!inBounds(x, y)) return false;
    const i = tileIndex(x, y);
    if (state.water[i]) return false;
    const id = state.grid[i]!;
    return id === 0 || BUILDINGS[state.byId.get(id)?.kind ?? 'road'].flat === true;
  }

  /** Puts each crate whose bit is set in `held` in a row just in front of the tiles from (x, y) to (x + 1, y). */
  private placeCrates(id: number, x: number, y: number, held: number): void {
    for (let k = 0; k < CRATES.length; k++) {
      const pool = this.pool(CRATES[k]!);
      if (!(held & (1 << k))) {
        pool.remove(id);
        continue;
      }
      tmpPosition.set(x + 0.4 + k * 0.6, 0, y + CRATE_DEPTH);
      tmpQuaternion.setFromAxisAngle(Y_AXIS, (hash2(id, k, 457) - 0.5) * 0.5);
      tmpScale.set(1, 1, 1);
      pool.add(id, tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale));
    }
  }

  /**
   * Parks the merchant's wagon beside the town hall while he is in the valley,
   * with his crates on the ground in front of it when there is room. Its spot
   * is only worked out again when he comes or goes or something is built or
   * cleared, never every frame.
   */
  private syncCart(state: GameState): void {
    const rev = merchantHere(state) ? this.layoutRev : -1;
    const wagon = this.models.resolve(merchantModel(this.shownAge));
    if (rev === this.cartRev && state === this.cartState && wagon === this.wagon) return;
    if (this.wagon && wagon !== this.wagon) this.pool(this.wagon).remove(CART_ID);
    this.wagon = wagon;
    this.cartRev = rev;
    this.cartState = state;
    this.cart = rev === -1 ? null : cartSpot(state);
    const pool = this.pool(wagon);
    const cart = this.cart;
    this.cartCrates = !!cart && GameRenderer.clear(state, cart.x, cart.y + WAGON_H) && GameRenderer.clear(state, cart.x + 1, cart.y + WAGON_H);
    if (cart) {
      tmpPosition.set(cart.x + WAGON_W / 2, 0, cart.y + WAGON_H / 2);
      tmpQuaternion.identity();
      tmpScale.set(1, 1, 1);
      pool.add(CART_ID, tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale));
    } else {
      pool.remove(CART_ID);
    }
    this.placeCrates(CART_ID, cart?.x ?? 0, (cart?.y ?? 0) + WAGON_H, this.cartCrates ? 0b111 : 0);
    this.shadowsDirty = true;
  }

  /** Where the merchant's wagon parks, or null when there is no room by the hall. */
  private merchantBerth = (): Berth | null => {
    const at = this.lastState && cartSpot(this.lastState);
    return at ? { x: at.x + WAGON_W / 2, y: at.y + WAGON_H / 2, tileX: at.x, tileY: at.y, long: WAGON_W, aside: KEEP_RIGHT } : null;
  };

  /** The lane in front of the caravan stop. */
  private caravanBerth = (): Berth | null => {
    const stop = this.stop;
    return stop ? { x: stop.x + 1, y: stop.y + 1 + CARAVAN_LANE, tileX: stop.x, tileY: stop.y + 1, long: 2, aside: 0 } : null;
  };

  /** Drives the merchant and the caravan in and out, and stands the caravan's vehicle at its stop while it is here. */
  private updateVisitors(state: GameState, alpha: number, time: number, dt: number): void {
    const clock = clockAt(state, alpha);
    const on = !this.arranging;
    this.merchantVisit.update(state, clock, state.speed, dt, merchantHere(state), state.merchant.nextAt, this.merchantBerth);
    this.caravanVisit.update(state, clock, state.speed, dt, !!this.stop && caravanHere(state), this.stop ? state.caravan.nextAt : 0, this.caravanBerth);
    // Only a village with a stop asks for it: its first look is the Town's, and asking loads that age's models.
    if (this.stop) this.caravan = this.models.resolve(caravanModel(this.shownAge - 1));
    this.merchantMesh.update(this.merchantVisit, merchantModel(this.shownAge), dt, time, on);
    this.caravanMesh.update(this.caravanVisit, this.caravan, dt, time, on);
    const guests = this.vehicles.traffic.guests;
    guests.length = 0;
    if (on && this.merchantVisit.driving) guests.push(this.merchantVisit.place);
    if (on && this.caravanVisit.driving) guests.push(this.caravanVisit.place);

    const stop = this.stop;
    const parked = stop && this.caravanVisit.phase === 'here' ? this.caravan : '';
    if (parked === this.parkedCaravan && (!parked || (stop!.x === this.caravanX && stop!.y === this.caravanY))) return;
    if (this.parkedCaravan) this.pool(this.parkedCaravan).remove(CART_ID);
    this.parkedCaravan = parked;
    if (parked) {
      this.caravanX = stop!.x;
      this.caravanY = stop!.y;
      tmpPosition.set(stop!.x + 1, CARAVAN_LIFT[lookAge('caravan_stop', this.shownAge - 1)] ?? 0, stop!.y + 1 + CARAVAN_LANE);
      tmpQuaternion.setFromAxisAngle(Y_AXIS, Math.PI / 2);
      this.pool(parked).add(CART_ID, tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale.set(1, 1, 1)));
    }
    this.shadowsDirty = true;
  }

  /**
   * Crates of wheat, eggs and wool in front of every market while there is food
   * in store. Laid out again only when the map or that changes.
   */
  private syncMarketCrates(state: GameState): void {
    const held = state.food > 0 ? (1 << CRATES.length) - 1 : 0;
    if (held === this.cratesHeld && this.layoutRev === this.cratesRev && state === this.cratesState) return;
    this.cratesState = state;
    this.cratesHeld = held;
    this.cratesRev = this.layoutRev;
    for (const id of this.crateIds) for (const crate of CRATES) this.pool(crate).remove(id);
    this.crateIds.length = 0;
    for (const market of this.markets) {
      const def = BUILDINGS[market.kind];
      // In front if both tiles there are clear: crates never stand inside another building.
      let room = true;
      for (let i = 0; i < def.w; i++) room &&= GameRenderer.clear(state, market.x + i, market.y + def.h);
      if (!room) continue;
      this.placeCrates(market.id, market.x, market.y + def.h, held);
      this.crateIds.push(market.id);
    }
    this.shadowsDirty = true;
  }

  /** True when tile (x, y) is under the merchant's wagon or its crates. Only while he is here. */
  onCart(x: number, y: number): boolean {
    const cart = this.cart;
    if (!cart) return false;
    return onWagon(cart, x, y) || (this.cartCrates && onWagon({ x: cart.x, y: cart.y + WAGON_H }, x, y));
  }

  /** The western tile the merchant's wagon stands on, or null while he is away. */
  get cartTile(): { x: number; y: number } | null {
    return this.cart;
  }

  // ---- Icons ---------------------------------------------------------------

  private roofTop(key: string, fallback: number): number {
    const resolved = this.models.resolve(key);
    let top = this.roofHeights.get(resolved);
    if (top === undefined) {
      top = this.models.get(resolved).boundingBox?.max.y ?? fallback;
      this.roofHeights.set(resolved, top);
    }
    return top;
  }

  /** Where the floating markers are and whose, for taps on them. The arrays only grow. */
  private marks = { count: 0, id: [] as number[], x: [] as number[], y: [] as number[], z: [] as number[] };

  private mark(id: number, x: number, y: number, z: number): void {
    const m = this.marks;
    const i = m.count++;
    m.id[i] = id;
    m.x[i] = x;
    m.y[i] = y;
    m.z[i] = z;
  }

  /** Where the ships that want something lie, for the map and the camera. */
  shipPlaces(state: GameState): { x: number; y: number; count: number }[] {
    return state.ships.slots.flatMap(({ ship }, i) => {
      const berth = this.ships.berths[i];
      return ship && berth ? [{ x: berth.x, y: berth.z, count: 1 }] : [];
    });
  }

  /** Tiles across a floating marker, which keeps a readable size on screen however far the camera is zoomed out. */
  private markerSize(): number {
    return Math.max(0.55, this.view.span * 0.055);
  }

  /** Marks buildings as behind the village's age, or none. */
  setBehind(ids: readonly number[] | null): void {
    this.behind = (ids ?? []).flatMap((id) => this.lastState?.byId.get(id) ?? []);
  }

  /** What asks something of the player (see signs.ts), chosen a few times a second and when something was just done. */
  private asking = new Signs();
  private askedAt = -Infinity;
  private askedKey = '';
  private asked: GameState | null = null;
  private sight = {
    x: 0, y: 0, span: 0, wagon: null as { x: number; y: number } | null, caravan: null as Building | null, sites: this.takers,
    // What stands so high up the screen that its sign would lie under the numbers does not count.
    sees: (x: number, y: number): boolean => {
      const p = this.groundToScreen(x, y, 0, this.sightPt);
      const { goal } = this.words;
      // Nor what would have its sign on the goal's words, which can stand in two lines under the flag.
      if (goal && p.x < goal.right + SIGN_HALF && p.y - SIGN_UP < goal.bottom) return false;
      return p.x > 12 && p.x < this.width - 12 && p.y > SIGN_TOP && p.y < this.height - this.coverBottom;
    },
  };
  private sightPt = { x: 0, y: 0 };

  private chooseSigns(state: GameState, time: number): void {
    const { stats } = state;
    const key = `${state.rev}|${stats.harvested}|${stats.collected}|${stats.filled}`;
    if (state === this.asked && key === this.askedKey && time - this.askedAt < 0.25 && time >= this.askedAt) return;
    this.asked = state;
    this.askedKey = key;
    this.askedAt = time;
    const { sight } = this;
    sight.x = this.view.x;
    sight.y = this.view.z;
    sight.span = this.view.span;
    sight.wagon = this.cart && { x: this.cart.x + WAGON_W / 2, y: this.cart.y + WAGON_H / 2 };
    sight.caravan = this.stop && caravanHere(state) ? this.stop : null;
    this.findTakers(state);
    this.asking.choose(state, sight);
  }

  private drawSigns(state: GameState, alpha: number, time: number, size: number): void {
    this.chooseSigns(state, time);
    this.bubbles.length = 0;
    for (const sign of this.asking.shown) {
      const { cause, building: b, citizen: c, site } = sign;
      if (c) {
        this.drawWish(sign, state, alpha, time, size);
      } else if (site) {
        if (!this.underWords(site.x, site.y, site.z, 0, 12)) this.landmarkIcon.push(site.x, site.y + Math.sin(time * 2.2) * 0.06, site.z, size, this.iconFacing);
      } else if (!b) {
        const top = this.roofTop(this.wagon, 1.2) + 0.6;
        if (this.cart) this.drawSign('merchant', CART_ID, this.cart.x + WAGON_W / 2, top, this.cart.y + WAGON_H / 2, size * 1.1, Math.sin(time * 2.6 + 1.7) * 0.08);
      } else if (state.byId.has(b.id)) {
        const def = BUILDINGS[b.kind];
        const x = b.x + def.w / 2;
        const z = b.y + def.h / 2;
        const bob = Math.sin(time * 2.6 + b.id) * 0.08;
        // Taller buildings carry the sign higher, clear of the roof.
        const roof = (fallback: number): number => this.roofTop(this.drawn.get(b.id)?.key ?? b.kind, fallback);
        if (cause === 'crop') {
          if (b.crop) this.drawSign(b.crop.kind, b.id, x, 1.25, z, size, bob);
        } else if (cause === 'goods') this.drawSign(b.kind, b.id, x, 1.35, z, size, bob);
        else if (cause === 'caravan') this.drawSign('caravan', b.id, x, roof(1.8) + 0.5, z, size * 1.15, bob);
        else if (cause === 'full') this.drawSign('full', b.id, x, roof(1.8) + 0.6, z, size * 1.5, bob);
        // Being improved: a hammer low on its corner, clear of what the building itself says.
        else if (cause === 'work') this.workIcon.push(b.x + def.w - 0.2, 0.9, b.y + def.h - 0.2, size * 0.8, this.iconFacing);
        else this.drawSign(cause, b.id, x, roof(1.9) + 0.45, z, size * 1.1, bob);
      }
    }
  }

  /** Where words stand over the village (pixels), a label's and the hand's: a sign under them would show through. */
  readonly words: { label: Words | null; hand: Words | null; goal: Words | null } = { label: null, hand: null, goal: null };

  /** True for a sign `half` its width across whose middle, `up` pixels above this point, lies under words. */
  private underWords(x: number, y: number, z: number, up: number, half: number): boolean {
    const { label, hand, goal } = this.words;
    if (!label && !hand && !goal) return false;
    const p = this.groundToScreen(x, z, y, this.labelPt);
    const under = (r: Words | null): boolean => !!r && p.x > r.left - half && p.x < r.right + half && p.y - up > r.top - half && p.y - up < r.bottom + half;
    return under(label) || under(hand) || under(goal);
  }

  private labelPt = { x: 0, y: 0 };

  /** One round sign, and where a finger finds it. */
  private drawSign(icon: string, id: number, x: number, y: number, z: number, size: number, bob: number): void {
    if (this.underWords(x, y, z, 0, 12)) return;
    this.icons.get(icon)!.push(x, y + bob, z, size, this.iconFacing);
    this.mark(id, x, y, z);
  }

  /** A villager with a wish: a bubble over their head, or over the roof while they are indoors, with what it is about. A tick when it can be given now. */
  private drawWish({ citizen, request, ready }: Sign, state: GameState, alpha: number, time: number, size: number): void {
    const c = citizen!;
    let x = c.px + (c.x - c.px) * alpha;
    let z = c.py + (c.y - c.py) * alpha;
    let top = c.hidden ? this.roofTop(this.drawn.get(c.home)?.key ?? 'cottage_a1', 1.9) + 0.1 : 0.95;
    // Two of one house, or two who walk together: their bubbles stand side by side.
    const { bubbles } = this;
    const up = x * UP.x + top * UP.y + z * UP.z;
    const from = x * RIGHT.x + z * RIGHT.z;
    let across = from;
    for (let i = 0; i < bubbles.length; i += 2) {
      if (Math.abs(across - bubbles[i]!) < size * WISH_SIZE * 0.88 && Math.abs(up - bubbles[i + 1]!) < size * WISH_SIZE * 0.75) across = bubbles[i]! + size * WISH_SIZE * 0.9;
    }
    bubbles.push(across, up);
    x += RIGHT.x * (across - from);
    z += RIGHT.z * (across - from);
    top += Math.sin(time * 2.2 + c.id) * 0.05;
    this.drawBubble(markOfCitizen(c.id), x, top, z, requestPicture(state, request!), ready, time * 4 + c.id, size);
  }

  /** A bubble whose tail ends at (x, top, z), with a picture in it: what a villager or a ship wants. A tick, and a little life, when it can be given now. */
  private drawBubble(id: number, x: number, top: number, z: number, picture: string, ready: boolean, beat: number, size: number): void {
    if (this.underWords(x, top, z, 30, 20)) return;
    const wide = size * WISH_SIZE * (ready ? 1 + Math.sin(beat) * 0.045 : 1);
    /** Puts a picture `up` and `right` of the tail's tip, in parts of the bubble. */
    const at = (layer: IconLayer, up: number, right: number, scale: number): void =>
      layer.push(x + (UP.x * up + RIGHT.x * right) * wide, top + UP.y * up * wide, z + (UP.z * up + RIGHT.z * right) * wide, wide * scale, this.iconFacing);
    at(this.wishIcon, (BUBBLE_TIP - 80) / 160, 0, 1);
    const middle = (BUBBLE_TIP - BUBBLE_MIDDLE) / 160;
    at(this.pictureLayer(picture), middle, 0, 0.56);
    if (ready) at(this.icons.get('tick')!, middle + 0.27, 0.4, 0.36);
    this.mark(id, x + UP.x * middle * wide, top + UP.y * middle * wide, z + UP.z * middle * wide);
  }

  /** Where the bubbles of this picture stand, across and up the screen: two numbers each, for the three wishes there can be. */
  private bubbles: number[] = [];

  /** The layer of a picture without a spot behind it, made when it is first needed. */
  private pictureLayer(emoji: string): IconLayer {
    const key = `picture:${emoji}`;
    let layer = this.icons.get(key);
    if (!layer) {
      layer = new IconLayer(this.scene, () => iconTexture(emoji, ''), 22);
      this.icons.set(key, layer);
      layer.begin();
    }
    return layer;
  }

  private updateIcons(state: GameState, alpha: number, time: number): void {
    for (const layer of this.icons.values()) layer.begin();
    this.marks.count = 0;
    if (this.arranging || this.world || this.hushed) {
      for (const layer of this.icons.values()) layer.end();
      return;
    }
    const size = this.markerSize();

    // While the town hall's strip shows what is behind the village's age: a small, still mark on each, and nothing else.
    for (const b of this.behind) {
      if (!state.byId.has(b.id)) continue;
      const def = BUILDINGS[b.kind];
      this.behindIcon.push(b.x + def.w / 2, this.roofTop(b.kind, isKind(b.kind, 'field') ? 0.4 : 1.6) + 0.3, b.y + def.h / 2, size * 0.6, this.iconFacing);
    }
    if (this.behind.length === 0) this.drawSigns(state, alpha, time, size);
    // Looking after itself: a small gear low over the corner, only over the building that is selected. It needs
    // nothing from the player, so the village at rest does not show it.
    const own = this.selection;
    if (own && state.byId.has(own.id) && automated(state, own) && !isReady(state, own)) {
      const { w, h } = BUILDINGS[own.kind];
      const low = own.kind === 'field';
      this.autoIcon.push(own.x + w - (low ? 0.4 : 0.3), low ? 0.55 : 0.75, own.y + h - (low ? 0.4 : 0.3), size * 0.5, this.iconFacing);
    }
    // A ship that wants something: a bubble over it, as over a villager. And the place on a map from the sea, on the ground.
    for (let i = 0; i < state.ships.slots.length; i++) {
      const { ship } = state.ships.slots[i]!;
      if (!ship) continue;
      const bob = Math.sin(time * 2.6 + i * 2 + 0.4) * 0.08;
      const berth = this.ships.berths[i];
      if (berth) {
        this.drawBubble(SHIP_ID + i, berth.x, SHIP_SIGN_HEIGHT + bob, berth.z, shipPicture(state, ship), shipError(state, ship) === null, time * 4 + i, size);
      }
      if (SHIPS[ship.kind].ask.do !== 'find') continue;
      this.chartIcon.push(ship.x + 0.5, 0.8 + bob, ship.y + 0.5, size, this.iconFacing);
      this.mark(CHART_ID + i, ship.x + 0.5, 0.8, ship.y + 0.5);
    }
    for (const layer of this.icons.values()) layer.end();

    // A signpost on every plot of wild land that can be bought right now. Laid
    // out again only when that changes: land bought, the map changed, or the
    // purse or level crossing what the next plot needs (valley and ring plots have prices of their own).
    if (this.landStatsDirty) {
      this.landStatsDirty = false;
      this.cachedBought = plotsBought(state);
      this.cachedLandLevel = landLevel(state);
      this.cachedLandPrice = landPrice(state);
      this.cachedRingPrice = ringPriceFor(ringPlotsBought(state));
    }
    const valley = state.level >= this.cachedLandLevel && state.coins >= this.cachedLandPrice;
    const ring = state.coins >= this.cachedRingPrice;
    const signKey = valley || ring ? (this.layoutRev * 64 + this.cachedBought) * 4 + (valley ? 1 : 0) + (ring ? 2 : 0) : -1;
    if (signKey !== this.signKey && !this.eraAnimating) {
      this.signKey = signKey;
      this.placeSigns(state, signKey >= 0);
    }
  }

  /**
   * Puts a signpost on every plot that can be bought, on the free tile nearest
   * its middle, so it never stands inside a tree or a rock.
   */
  private placeSigns(state: GameState, buyable: boolean): void {
    const pool = this.signs;
    pool.clear();
    if (!buyable) return;
    for (let plot = 0; plot < PLOT_COUNT; plot++) {
      if (landError(state, plot) !== null) continue;
      const r = plotRect(plot);
      const cx = r.x + Math.floor(r.w / 2);
      const cy = r.y + Math.floor(r.h / 2);
      let sx = cx;
      let sy = cy;
      search: for (let ring = 0; ring < Math.max(r.w, r.h); ring++) {
        for (let y = cy - ring; y <= cy + ring; y++) {
          for (let x = cx - ring; x <= cx + ring; x++) {
            if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== ring) continue;
            if (x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h) continue;
            const i = tileIndex(x, y);
            if (state.grid[i] || state.water[i]) continue;
            sx = x;
            sy = y;
            break search;
          }
        }
      }
      tmpPosition.set(sx + 0.5, 0, sy + 0.5);
      tmpQuaternion.identity();
      tmpScale.set(SIGN_SCALE, SIGN_SCALE, SIGN_SCALE);
      pool.add(plot + 1, tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale));
    }
    this.shadowsDirty = true;
  }

  // ---- Placement preview and selection --------------------------------------

  setGhost(ghost: Ghost | null): void {
    this.ghost = ghost;
  }

  setSelection(building: Building | null): void {
    this.selection = building;
  }

  /** Marks the home a wish is for and the tiles by it that count, or nothing. */
  setWishSpots(spots: WishSpots | null): void {
    this.spots.show(spots);
  }

  /** Outlines a plot of land while its panel is open, or nothing. */
  setPlotSelection(plot: number | null): void {
    this.selectedPlot = plot;
  }

  private static radiusOf(state: GameState, kind: BuildingKind): number {
    const def = BUILDINGS[kind];
    const radius = def.waterRadius ?? def.marketRadius ?? def.beautyRadius ?? 0;
    return radius && Math.min(MAP_W + MAP_H, radius + reachMore(state, kind));
  }

  private updateOverlays(state: GameState, time: number): void {
    this.spots.update(time, this.hushed);
    const ghost = this.ghost;
    const selected = this.selection;
    const kind = ghost?.kind ?? selected?.kind;
    if (!kind) {
      this.ghostMesh.visible = this.ring.visible = false;
      const plot = this.selectedPlot;
      this.footprint.visible = plot !== null;
      if (plot !== null) {
        // A selected plot: a soft pulsing sheet over all of it.
        const r = plotRect(plot);
        const pulse = 1 + Math.sin(time * 4) * 0.008;
        this.footprint.position.set(r.x + r.w / 2, 0.035, r.y + r.h / 2);
        this.footprint.scale.set(r.w * pulse, 1, r.h * pulse);
        this.footprint.updateMatrixWorld();
        this.footprintMaterial.color.set(0xfff3c4);
        this.footprintMaterial.opacity = 0.2 + Math.sin(time * 4) * 0.05;
      }
      return;
    }
    const def = BUILDINGS[kind];
    const x = (ghost?.x ?? selected!.x) + def.w / 2;
    const z = (ghost?.y ?? selected!.y) + def.h / 2;
    // Moved towards the viewer along the line of sight, what is held shows in the same place but in front of every roof.
    const front = ghost?.lifted ? HELD_IN_FRONT : 0;

    this.ghostMesh.visible = !!ghost && !def.flat;
    if (ghost && !def.flat) {
      // A fence or wall shows the piece it would be, joined to the row it is added to.
      const look = this.lastState ? boundaryLook(this.lastState, kind, ghost.x, ghost.y) : null;
      const key = look ? this.models.resolve(look.main.model) : this.modelOf(kind, ghost.x, ghost.y, this.lastState?.seed ?? 0, this.lastState?.era ?? 0);
      this.ghostMesh.geometry = this.models.get(key);
      const turns = look ? look.main.turns : this.lastState ? GameRenderer.waterTurns(this.lastState, kind, ghost.x, ghost.y) : 0;
      this.ghostMesh.rotation.y = turns * (Math.PI / 2);
      const up = ghost.lifted ? 0.42 + Math.sin(time * 5) * 0.04 : 0.02;
      this.ghostMesh.position.set(x + front, up + front, z + front);
      this.ghostMesh.updateMatrixWorld(true);
      this.ghostMaterial.depthWrite = !!ghost.lifted;
      this.ghostMaterial.color.set(ghost.valid ? 0xffffff : 0xff7b6b);
      this.ghostMaterial.opacity = ghost.faint ? 0.5 : ghost.lifted ? 0.94 : 0.8;
      this.ghostCrop.visible = !!ghost.crop;
      if (ghost.crop) this.ghostCrop.geometry = this.models.get(ghost.crop);
    }

    this.footprint.visible = true;
    this.footprint.position.set(x + front, 0.035 + front, z + front);
    const pulse = selected && !ghost ? 1.04 + Math.sin(time * 5) * 0.03 : 1;
    this.footprint.scale.set(def.w * pulse, 1, def.h * pulse);
    this.footprint.updateMatrixWorld();
    const validColor = kind === 'canal' ? 0x58d4ff : 0x9dff8a;
    this.footprintMaterial.color.set(ghost ? (ghost.valid ? validColor : 0xff5a4a) : 0xffffff);
    this.footprintMaterial.opacity = ghost ? 0.5 : 0.32;

    const radius = GameRenderer.radiusOf(state, kind);
    this.ring.visible = radius > 0;
    if (radius > 0) {
      this.ring.position.set(x, 0.04, z);
      this.ring.scale.set(radius, 1, radius);
      this.ring.updateMatrixWorld();
    }
  }

  // ---- Effects --------------------------------------------------------------

  /** Bits of crop and a few sparkles flying off a harvested field centred at (x, y). */
  harvestBurst(x: number, y: number, crop: CropKind): void {
    const colors = this.cropColors.get(crop);
    if (!colors) return;
    for (let i = 0; i < 12; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.7 + Math.random() * 1.5;
      this.particles.spawn(
        x + Math.cos(angle) * 0.45, 0.25 + Math.random() * 0.3, y + Math.sin(angle) * 0.45,
        Math.cos(angle) * speed, 2.6 + Math.random() * 1.8, Math.sin(angle) * speed,
        0.6 + Math.random() * 0.3, 0.13 + Math.random() * 0.09, 1, 0, colors[i % 3 === 2 ? 1 : 0],
      );
    }
    for (let i = 0; i < 5; i++) {
      const angle = Math.random() * Math.PI * 2;
      this.particles.spawn(
        x + Math.cos(angle) * 0.6, 0.5 + Math.random() * 0.5, y + Math.sin(angle) * 0.6,
        Math.cos(angle) * 0.5, 1.2 + Math.random() * 0.8, Math.sin(angle) * 0.5,
        0.5 + Math.random() * 0.3, 0.1 + Math.random() * 0.06, 0.1, 3.2, this.sparkleColor,
      );
    }
  }

  /** Bits of the product and a few sparkles flying out of a pen centred at (x, y) when it is collected. */
  collectBurst(x: number, y: number, kind: BuildingKind): void {
    const colors = this.productColors.get(kind);
    if (!colors) return;
    for (let i = 0; i < 10; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.6 + Math.random() * 1.2;
      this.particles.spawn(
        x + Math.cos(angle) * 0.35, 0.35 + Math.random() * 0.3, y + Math.sin(angle) * 0.35,
        Math.cos(angle) * speed, 2.4 + Math.random() * 1.6, Math.sin(angle) * speed,
        0.6 + Math.random() * 0.3, 0.12 + Math.random() * 0.08, 1, 0, colors[i % 3 === 2 ? 1 : 0],
      );
    }
    for (let i = 0; i < 6; i++) {
      const angle = Math.random() * Math.PI * 2;
      this.particles.spawn(
        x + Math.cos(angle) * 0.6, 0.5 + Math.random() * 0.5, y + Math.sin(angle) * 0.6,
        Math.cos(angle) * 0.5, 1.2 + Math.random() * 0.8, Math.sin(angle) * 0.5,
        0.5 + Math.random() * 0.3, 0.1 + Math.random() * 0.06, 0.1, 3.2, this.sparkleColor,
      );
    }
  }

  /**
   * A plot of land has just been bought: leaves and petals spring up all over
   * it and sparkles drift up from the middle, while the darkness lifts.
   */
  landBurst(plot: number): void {
    const r = plotRect(plot);
    for (let i = 0; i < 130; i++) {
      const x = r.x + Math.random() * r.w;
      const z = r.y + Math.random() * r.h;
      this.particles.spawn(
        x, 0.1 + Math.random() * 0.3, z,
        (Math.random() - 0.5) * 0.8, 2.2 + Math.random() * 2.2, (Math.random() - 0.5) * 0.8,
        1.0 + Math.random() * 0.7, 0.26 + Math.random() * 0.2, 0.8, 0.4, this.landColors[i % this.landColors.length]!,
      );
    }
    for (let i = 0; i < 40; i++) {
      const angle = Math.random() * Math.PI * 2;
      const reach = Math.random() * Math.min(r.w, r.h) * 0.45;
      this.particles.spawn(
        r.x + r.w / 2 + Math.cos(angle) * reach, 0.4 + Math.random() * 1.2, r.y + r.h / 2 + Math.sin(angle) * reach,
        Math.cos(angle) * 0.4, 1.0 + Math.random() * 1.2, Math.sin(angle) * 0.4,
        1.2 + Math.random() * 0.8, 0.2 + Math.random() * 0.14, -0.05, 1.5, this.sparkleColor,
      );
    }
  }

  /**
   * The village has reached a new era: confetti thrown up from the town hall
   * centred at (x, y), and a run of firework shells bursting over it. All of it
   * from the one pool of particles; nothing is allocated.
   */
  eraBurst(x: number, y: number): void {
    const colors = this.festiveColors;
    for (let i = 0; i < 110; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.6 + Math.random() * 1.6;
      this.particles.spawn(
        x + Math.cos(angle) * 1.2, 1.2 + Math.random() * 0.8, y + Math.sin(angle) * 1.2,
        Math.cos(angle) * speed, 3.2 + Math.random() * 2.6, Math.sin(angle) * speed,
        1.6 + Math.random() * 0.9, 0.14 + Math.random() * 0.08, 0.35, 0.9, colors[i % colors.length]!, 0.6, 1.5 + Math.random() * 2,
      );
    }
    this.shellCount = 0;
    for (let i = 0; i < ERA_SHELLS; i++) {
      const o = i * 4;
      this.shells[o] = x + (Math.random() - 0.5) * 7;
      this.shells[o + 1] = 6.5 + Math.random() * 2.5;
      this.shells[o + 2] = y + (Math.random() - 0.5) * 7;
      this.shells[o + 3] = 0.25 + i * ERA_SHELL_GAP;
      this.shellCount++;
    }
  }

  /** Bursts the firework shells whose time has come. */
  private burstShells(dt: number): void {
    if (this.shellCount === 0) return;
    let live = 0;
    for (let i = 0; i < ERA_SHELLS; i++) {
      const o = i * 4;
      const left = this.shells[o + 3]!;
      if (left <= 0) continue;
      const now = left - dt;
      this.shells[o + 3] = now;
      if (now > 0) {
        live++;
        continue;
      }
      const color = this.festiveColors[i % this.festiveColors.length]!;
      for (let k = 0; k < SHELL_SPARKS; k++) {
        // Evenly round a sphere, so the burst reads as a firework.
        const up = 1 - (2 * (k + 0.5)) / SHELL_SPARKS;
        const ring = Math.sqrt(1 - up * up);
        const turn = k * 2.39996;
        const speed = 2.6 + Math.random() * 0.5;
        this.particles.spawn(
          this.shells[o]!, this.shells[o + 1]!, this.shells[o + 2]!,
          Math.cos(turn) * ring * speed, up * speed + 0.6, Math.sin(turn) * ring * speed,
          1.2 + Math.random() * 0.5, 0.26 + Math.random() * 0.1, 0.22, 1.5, k % 5 === 0 ? this.sparkleColor : color,
        );
      }
    }
    this.shellCount = live;
  }

  /** Earthy dirt clods flying up when a canal tile is dug or filled in. */
  digBurst(x: number, y: number, count = 10): void {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.6;
      const speed = 0.55 + Math.random() * 0.95;
      this.particles.spawn(
        x + Math.cos(angle) * 0.22, 0.08 + Math.random() * 0.12, y + Math.sin(angle) * 0.22,
        Math.cos(angle) * speed, 1.3 + Math.random() * 1.1, Math.sin(angle) * speed,
        0.48 + Math.random() * 0.28, 0.13 + Math.random() * 0.08, 1, 1.2,
        this.dirtColors[i % this.dirtColors.length]!,
      );
    }
  }

  // ---- What an age brings, seen for the first time ---------------------------

  /** The scene of an age that begins (see src/moment.ts): the age, and when it was raised (null while it waits). */
  private act: { age: number; since: number | null; next: number; strokes: number } | null = null;
  /** What is to be heard of it now. */
  private cues: SceneCue[] = [];
  /** No signs over the village: nothing asks for anything while an age begins. */
  hushed = false;

  /** An age is about to begin (from 1): what it brings waits for its cue. */
  stageAge(age: number): void {
    this.act = { age, since: null, next: 0, strokes: 0 };
    this.cues.length = 0;
    this.country.stage(age);
  }

  /** Where to look for it, or null when there is nothing to see. The first ages have something small in the village itself. */
  ageScene(): View | null {
    const age = this.act?.age;
    if (!age) return null;
    if (age >= 4) return this.country.outlook();
    const b = age === 2 ? this.sceneMarket() : this.hall;
    if (!b) return null;
    const def = BUILDINGS[b.kind], high = age === 2 ? 2.4 : 4;
    return { x: b.x + def.w / 2 - high / 2, z: b.y + def.h / 2 - high / 2, span: age === 2 ? 7.5 : 9 };
  }

  private sceneMarket(): Building | undefined {
    return this.lastState?.buildings.find((b) => isKind(b.kind, 'market') && !b.construction);
  }

  /** Its cue. */
  raiseScene(): void {
    if (!this.act) return;
    this.act.since = this.clock;
    this.country.raise();
  }

  /** It is over or was cut short. */
  endScene(): void {
    this.act = null;
    this.cues.length = 0;
    this.country.release();
  }

  /** What is to be heard now, once each, or null. */
  consumeCue(): SceneCue | null {
    return this.cues.shift() ?? null;
  }

  private animateScene(): void {
    const { act, country } = this;
    if (!act || act.since === null) return;
    const t = this.clock - act.since;
    for (const cue of country.cues.splice(0)) {
      this.cues.push(cue);
      const { x, y, z } = cue === 'light' ? country.spark : cue === 'whistle' ? country.funnel : { x: 0, y: 0, z: 0 };
      if (cue === 'light') this.spawnEraSparkles(x, z, y - 0.3, 0.3, 16);
      if (cue === 'whistle') for (let i = 0; i < 5; i++) this.puffSteam(x + (Math.random() - 0.5) * 0.5, y + Math.random() * 0.4, z + (Math.random() - 0.5) * 0.5, 1.5);
    }
    if (t < act.next) return;
    act.next = t + 0.12;
    const b = act.age === 2 ? this.sceneMarket() : this.hall;
    if (act.age === 2 && b) {
      // The first fires: thick smoke, and a few sparks with it.
      const def = BUILDINGS[b.kind];
      act.next = t + 0.3;
      this.particles.spawn(
        b.x + def.w / 2 - 0.3 + (Math.random() - 0.5) * 0.3, 1.4, b.y + def.h / 2 - 0.3 + (Math.random() - 0.5) * 0.3, 0.22 + Math.random() * 0.12, 0.42 + Math.random() * 0.15, -0.2 - Math.random() * 0.1,
        3.2 + Math.random() * 0.8, 0.8 + Math.random() * 0.4, -0.05, 0.4, this.smokeColor, 0.6, 0, 0.6,
      );
      if (act.strokes++ % 4 === 0) this.spawnEraSparkles(b.x + def.w / 2, b.y + def.h / 2, 1.4, 0.7, 4);
      if (act.strokes === 1) this.cues.push('fire');
    } else if (act.age === 3 && b && t > 0.5 + act.strokes * 1.05 && act.strokes < 4) {
      // The bells: at each stroke a ring of gold from the tower, at the first the birds fly up.
      const def = BUILDINGS[b.kind], x = b.x + def.w / 2, z = b.y + def.h / 2;
      if (act.strokes++ === 0) this.birds.start(x - 1, z + 3);
      this.cues.push('bell');
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        this.particles.spawn(x + Math.cos(a) * 0.5, 3.4, z + Math.sin(a) * 0.5, Math.cos(a) * 2.3, 0.25, Math.sin(a) * 2.3, 0.9, 0.15, -0.02, 1.6, this.sparkleColor);
      }
    } else if (act.age === 4) {
      if (country.funnel.on) this.puffSteam(country.funnel.x, country.funnel.y, country.funnel.z, 0.8);
    } else if (act.age === 5) {
      const { spark } = country;
      country.eachLight((x, y, z) => this.particles.spawn(x + 0.4, y + 0.4, z + 0.4, 0, 0, 0, 0.5, 2.3, 0, 0, this.lampColor, 0, 0, 1));
      if (spark.on) {
        this.particles.spawn(spark.x + 0.4, spark.y + 0.4, spark.z + 0.4, 0, 0, 0, 0.35, 1.5, 0, 0, this.lampColor, 0, 0, 1);
        this.spawnEraSparkles(spark.x, spark.z, spark.y - 0.2, 0.15, 3);
      }
    } else if (act.age === 6) {
      // What the first wind takes along.
      const v = this.view;
      for (let i = 0; i < 2; i++) {
        this.particles.spawn(
          v.x - 5 + Math.random() * 12, 2.5 + Math.random() * 3.5, v.z - 5 + Math.random() * 12, 3 + Math.random(), 0.1, -1.4 - Math.random(),
          1.6, 0.13 + Math.random() * 0.06, 0.02, 0.1, i ? this.leafWhite : this.sparkleColor, 0, 1 + Math.random(),
        );
      }
    } else if (act.age === 7 && t > 0.8 && t < 2.2) {
      const f = country.airfield;
      if (f) this.spawnEraDust(f.x, f.z, 2.2, 2.2, 6);
    }
  }

  // ---- Era transition wave -------------------------------------------------

  /** Era currently shown by building models and paths. */
  get currentEra(): number {
    return this.shownEra;
  }

  /** True while an era transformation wave is running or queued. */
  get eraAnimating(): boolean {
    return this.eraTransition !== null || this.pendingEraStart !== null;
  }

  /** True while a building bounce, tap wiggle, part reaction, or era wave needs full frame rate. */
  get animating(): boolean {
    return this.pops.some((p) => !p.crop) || this.wiggles.length > 0 || this.motion !== null || this.eraAnimating;
  }

  /** Progress of the current era transformation (0..1), or 1 when idle. */
  get eraProgress(): number {
    const tr = this.eraTransition;
    if (!tr) return this.pendingEraStart ? 0 : 1;
    return Math.min(1, Math.max(0, (this.clock - tr.start) / tr.settleAt));
  }

  /** Number of buildings that have popped into their new era model so far in the current/last wave. */
  get eraPops(): number {
    return this.eraWavePopCount;
  }

  /** Drawn model key for a building id (used by automated tests). */
  buildingModel(id: number): string | undefined {
    return this.drawn.get(id)?.key;
  }

  /** The age currently drawn on villagers' bodies and heads together, for tests. */
  get citizenAge(): number {
    return this.crowd.drawnAge;
  }

  /** Drawn ship model key (for tests). */
  get shipModel(): string {
    return this.ships.modelKey;
  }

  /** Queues an era transformation wave from `fromEra` to `toEra`, starting on the next render frame. */
  startEraTransition(fromEra: number, toEra: number): void {
    const from = Math.max(0, Math.min(ERAS.length - 1, fromEra));
    const to = Math.max(0, Math.min(ERAS.length - 1, toEra));
    this.eraCompleted = null;
    this.eraWavePopCount = 0;
    this.pendingEraStart = { from, to };
  }

  /** Returns the era that just finished animating naturally (once), or null. */
  consumeEraFinished(): number | null {
    const done = this.eraCompleted;
    this.eraCompleted = null;
    return done;
  }

  /** Jumps an active or queued era transition straight to its final state. Returns true if one was active. */
  skipEraTransition(): boolean {
    if (!this.eraTransition && !this.pendingEraStart) return false;
    if (this.pendingEraStart) {
      const to = this.pendingEraStart.to;
      this.pendingEraStart = null;
      this.shownEra = to;
      if (this.lastState) {
        this.lastRev = -1;
        this.syncBuildings(this.lastState);
      }
      return true;
    }
    this.finishEraTransition(false);
    return true;
  }

  private clearEraTransition(): void {
    this.eraHops.length = 0;
    this.pendingEraStart = null;
    this.eraTransition = null;
    this.eraItems.length = 0;
    this.eraCompleted = null;
    this.eraWavePopCount = 0;
    this.eraWaveUniforms.uEraWave.value.z = -1;
    if (this.eraBeam) this.eraBeam.visible = false;
    if (this.eraRing) this.eraRing.visible = false;
  }

  private dropPopAndWiggle(id: number): void {
    for (let i = this.pops.length - 1; i >= 0; i--) {
      if (this.pops[i]!.building.id === id) {
        this.pops[i] = this.pops[this.pops.length - 1]!;
        this.pops.pop();
      }
    }
    for (let i = this.wiggles.length - 1; i >= 0; i--) {
      if (this.wiggles[i]!.building?.id === id) {
        this.wiggles[i] = this.wiggles[this.wiggles.length - 1]!;
        this.wiggles.pop();
      }
    }
  }

  private ensureEraMeshes(): void {
    if (!this.eraBeam) {
      const beamGeo = new THREE.CylinderGeometry(0.95, 1.65, 7.5, 24, 1, true);
      beamGeo.translate(0, 3.75, 0);
      this.eraBeamMat = new THREE.ShaderMaterial({
        vertexShader: ERA_WAVE_VERTEX,
        fragmentShader: ERA_WAVE_FRAGMENT,
        uniforms: {
          uOpacity: { value: 0 },
          uTime: { value: 0 },
          uRadius: { value: 0 },
          uOuter: { value: 0 },
          uBand: { value: ERA_RING_BAND },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      this.eraBeamMat.customProgramCacheKey = () => 'era-wave';
      this.eraBeam = new THREE.Mesh(beamGeo, this.eraBeamMat);
      this.eraBeam.matrixAutoUpdate = false;
      this.eraBeam.frustumCulled = false;
      this.eraBeam.renderOrder = 16;
      this.eraBeam.visible = false;
      this.scene.add(this.eraBeam);
    }
    if (!this.eraRing) {
      const ringGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
      this.eraRingMat = new THREE.ShaderMaterial({
        vertexShader: ERA_WAVE_VERTEX,
        fragmentShader: ERA_WAVE_FRAGMENT,
        uniforms: {
          uOpacity: { value: 0 },
          uTime: { value: 0 },
          uRadius: { value: 0 },
          uOuter: { value: 1 },
          uBand: { value: ERA_RING_BAND },
        },
        transparent: true,
        // Laid over the ground, not added to it: on water and sand added light goes white.
        depthWrite: false,
      });
      this.eraRingMat.customProgramCacheKey = () => 'era-wave';
      this.eraRing = new THREE.Mesh(ringGeo, this.eraRingMat);
      this.eraRing.matrixAutoUpdate = false;
      this.eraRing.frustumCulled = false;
      this.eraRing.renderOrder = 7;
      this.eraRing.visible = false;
      this.scene.add(this.eraRing);
    }
  }

  /** Queues next-age geometries so their GPU VBOs upload one per quiet frame before an age wave starts. */
  private enqueueAgeWarmup(state: GameState, nextAge: number): void {
    const nextEra = nextAge - 1;
    const seen = new Set<string>();
    const addKey = (key: string | null): void => {
      if (!key || seen.has(key) || packAgeOf(key) !== nextAge || !this.models.has(key)) return;
      seen.add(key);
      const geo = this.models.get(key);
      if (!this.warmedGeos.has(geo)) this.warmQueue.push(geo);
      for (const part of this.models.parts.get(key) ?? []) {
        if (!part.idle) continue;
        const pGeo = this.models.get(part.key);
        if (!this.warmedGeos.has(pGeo)) this.warmQueue.push(pGeo);
      }
    };
    for (const b of state.buildings) {
      if (BUILDINGS[b.kind].flat) continue;
      if (isKind(b.kind, 'townhall') && BUILDINGS[b.kind].upgradeTo) {
        addKey(lookModel(BUILDINGS[b.kind].upgradeTo!, nextEra));
      }
      const look = boundaryLook(state, b.kind, b.x, b.y, nextEra);
      if (look) {
        addKey(this.models.resolve(look.main.model));
        if (look.extra) addKey(this.models.resolve(look.extra.model));
      } else {
        addKey(lookModel(b.kind, nextEra, hash2(b.x, b.y, state.seed + 461)));
      }
    }
    for (const geo of this.crowd.warmGeometries(nextAge)) {
      if (!this.warmedGeos.has(geo)) this.warmQueue.push(geo);
    }
    addKey(vehicleModel(nextAge));
    addKey(merchantModel(nextAge));
    if (this.stop) addKey(caravanModel(nextEra));
    addKey(`ship_a${nextAge}`);
    // Also queue any remaining loaded models of this age (e.g. new era landmarks, trains, turbines).
    for (const key of this.models.keysForAge(nextAge)) addKey(key);
  }

  /**
   * Prepares shaders and GPU vertex buffers for `age` (1..LAST_AGE) over quiet
   * frames ahead of an age change (for example while the town hall is being
   * raised), so the wave and any post-wave camera tour never stall on uploads.
   */
  prepareAge(age: number): void {
    const target = Math.max(0, Math.min(LAST_AGE, Math.floor(age)));
    if (target < 1) return;
    this.prepareTargetAge = target;
    void this.models.ensureAge(target, undefined, true);
  }

  /**
   * Compiles the shared era-wave shader asynchronously and uploads next-age
   * model VBOs one per quiet frame, strictly after the first 10 seconds of play
   * (or as soon as `prepareAge` is called / the town hall begins raising).
   */
  private stepWarmup(state: GameState, dt: number): void {
    if (dt <= 0 || this.eraAnimating || this.animating || this.act !== null) return;
    const requested = this.prepareTargetAge;
    if (this.clock <= WARMUP_AFTER_SECONDS && !this.hall?.improvement && requested === 0) return;
    if (!this.eraShaderWarmed) {
      this.eraShaderWarmed = true;
      this.ensureEraMeshes();
      void this.renderer.compileAsync(this.eraBeam!, this.camera, this.scene);
      void this.renderer.compileAsync(this.eraRing!, this.camera, this.scene);
      // Issue one zero-scale draw so ANGLE/Metal finalizes the pipeline and uploads VBOs off the era frame.
      this.eraBeam!.scale.set(0, 0, 0);
      this.eraBeam!.updateMatrixWorld();
      this.eraBeamMat!.uniforms.uOpacity!.value = 0;
      this.eraBeam!.visible = true;
      return;
    }
    if (!this.eraRingWarmed) {
      this.eraRingWarmed = true;
      this.ensureEraMeshes();
      this.eraRing!.scale.set(0, 0, 0);
      this.eraRing!.updateMatrixWorld();
      this.eraRingMat!.uniforms.uOpacity!.value = 0;
      this.eraRing!.visible = true;
      return;
    }
    if (!this.birdsShaderWarmed) {
      this.birdsShaderWarmed = true;
      void this.renderer.compileAsync(this.birds.mesh, this.camera, this.scene);
      return;
    }
    const targetAge = requested || nextAgeFor(state.era);
    if (targetAge > 0 && this.models.hasAge(targetAge) && this.warmAgeQueued !== targetAge) {
      this.warmAgeQueued = targetAge;
      this.enqueueAgeWarmup(state, targetAge);
    }
    while (this.warmQueue.length > 0) {
      const geo = this.warmQueue.shift()!;
      if (this.warmedGeos.has(geo)) continue;
      const pos = geo.getAttribute('position');
      if (!pos || pos.count === 0) continue;
      this.warmedGeos.add(geo);
      this.warmupMesh.geometry = geo;
      this.warmupMesh.visible = true;
      break;
    }
    if (this.warmQueue.length === 0 && this.warmAgeQueued === requested) this.prepareTargetAge = 0;
  }

  private beginEraWave(fromEra: number, toEra: number): void {
    this.endPartMotion();
    const hall = this.hall;
    const originX = hall ? hall.x + BUILDINGS[hall.kind].w / 2 : MAP_W / 2;
    const originZ = hall ? hall.y + BUILDINGS[hall.kind].h / 2 : MAP_H / 2;
    let maxDist = 0;
    const far: number[] = [];
    for (const b of this.lastState?.buildings ?? []) {
      const def = BUILDINGS[b.kind];
      // What grew wild and the rocks are no part of the town, on bought land either.
      if (def.w > 1 && this.lastState && b.id >= this.lastState.wildBelow) far.push(Math.hypot(b.x + def.w / 2 - originX, b.y + def.h / 2 - originZ));
    }
    for (let i = 0; i < this.eraItems.length; i++) {
      const item = this.eraItems[i]!;
      if (item.isHall) continue;
      const d = Math.hypot(item.cx - originX, item.cy - originZ);
      if (d > maxDist) maxDist = d;
    }
    for (let i = 0; i < this.roads.length; i++) {
      const r = this.roads[i]!;
      // The old road out to the edge of the map is no part of the town: the light would race over it to get there.
      if (this.lastState && onWildLand(this.lastState, r)) continue;
      const d = Math.hypot(r.x + 0.5 - originX, r.y + 0.5 - originZ);
      if (d > maxDist) maxDist = d;
    }
    const maxRadius = Math.max(12, maxDist + 2.5);
    // The light takes its time over the town, where nearly every house stands, and hurries on to what lies far out.
    const townRadius = Math.min(maxRadius, Math.max(9, (far.sort((a, b) => a - b)[Math.floor(far.length * 0.75)] ?? 0) + 3));
    const townDur = Math.min(ERA_MAX_WAVE, Math.max(ERA_MIN_WAVE, 1.5 + townRadius * 0.045));
    const waveDur = townDur + (maxRadius > townRadius ? ERA_OUTER_WAVE : 0);
    const reaches = (d: number): number => ERA_WAVE_START + (d <= townRadius ? (d / townRadius) * townDur : townDur + ((d - townRadius) / (maxRadius - townRadius)) * ERA_OUTER_WAVE);
    for (let i = 0; i < this.eraItems.length; i++) {
      const item = this.eraItems[i]!;
      if (item.isHall) {
        item.delay = 0;
      } else {
        const d = Math.hypot(item.cx - originX, item.cy - originZ);
        item.delay = reaches(d);
      }
    }
    // Houses that keep the look of their own level answer the light too: each hops as it passes.
    this.eraHops.length = 0;
    const waveIds = new Set<number>();
    for (let i = 0; i < this.eraItems.length; i++) waveIds.add(this.eraItems[i]!.building.id);
    for (const b of this.lastState?.buildings ?? []) {
      const def = BUILDINGS[b.kind];
      if (def.w < 2 || def.flat || def.onWater || b.id === hall?.id || !this.lastState || b.id < this.lastState.wildBelow || waveIds.has(b.id)) continue;
      const d = Math.hypot(b.x + def.w / 2 - originX, b.y + def.h / 2 - originZ);
      if (d <= maxRadius) this.eraHops.push({ building: b, delay: reaches(d) });
    }
    const settleAt = Math.max(ERA_BEAM_SECONDS, ERA_HALL_SWAP + ERA_HALL_POP, ERA_WAVE_START + waveDur + ERA_POP_SEC);
    this.eraTransition = {
      originX, originZ, fromEra, toEra, start: this.clock, waveDur, townDur, townRadius, maxRadius, settleAt, shadowAt: this.clock,
    };
    this.eraWaveUniforms.uPath.value.y = GameRenderer.pathStyle(fromEra);
    this.eraWaveUniforms.uEraWave.value.set(originX, originZ, 0, ERA_WAVE_FEATHER);
    this.shownEra = toEra;
    this.ensureEraMeshes();
    this.eraBeam!.position.set(originX, 0.02, originZ);
    this.eraBeam!.updateMatrixWorld();
    this.eraBeam!.visible = true;
    this.eraRing!.position.set(originX, 0.045, originZ);
    this.eraRing!.updateMatrixWorld();
    this.eraRing!.visible = false;
  }

  private spawnEraDust(x: number, y: number, w: number, h: number, count: number): void {
    const budget = MAX_PARTICLES - 18 - this.particles.count;
    const n = Math.min(count, budget);
    if (n <= 0) return;
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 2 + Math.random() * 0.6;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const speed = 0.7 + Math.random() * 0.75;
      this.particles.spawn(
        x + cos * w * 0.48, 0.06 + Math.random() * 0.12, y + sin * h * 0.48,
        cos * speed, 0.45 + Math.random() * 0.6, sin * speed,
        0.4 + Math.random() * 0.22, 0.2 + Math.random() * 0.14, 0, 3.2, this.eraDustColor,
      );
    }
  }

  private spawnEraSparkles(x: number, y: number, height: number, spread: number, count: number): void {
    const budget = MAX_PARTICLES - 6 - this.particles.count;
    const n = Math.min(count, budget);
    if (n <= 0) return;
    for (let i = 0; i < n; i++) {
      const angle = Math.random() * Math.PI * 2;
      const r = Math.random() * spread;
      this.particles.spawn(
        x + Math.cos(angle) * r, height + Math.random() * 0.5, y + Math.sin(angle) * r,
        Math.cos(angle) * (0.35 + Math.random() * 0.5), 1.0 + Math.random() * 1.1, Math.sin(angle) * (0.35 + Math.random() * 0.5),
        0.55 + Math.random() * 0.3, 0.13 + Math.random() * 0.07, -0.05, 2.2,
        i % 3 === 0 ? this.eraScaffoldColor : this.sparkleColor,
      );
    }
  }

  private animateEraTransition(): void {
    const tr = this.eraTransition;
    if (!tr) return;
    const elapsed = Math.max(0, this.clock - tr.start);

    // Town hall vertical beam
    if (this.eraBeam && this.eraBeamMat) {
      if (elapsed < ERA_BEAM_SECONDS) {
        const bt = elapsed / ERA_BEAM_SECONDS;
        const fadeIn = Math.min(1, bt / 0.14);
        const fadeOut = bt < 0.36 ? 1 : Math.max(0, 1 - (bt - 0.36) / 0.64);
        const pulse = 0.92 + 0.14 * Math.sin(bt * Math.PI * 2);
        this.eraBeam.visible = true;
        this.eraBeam.scale.set(pulse * (0.9 + bt * 0.45), 1, pulse * (0.9 + bt * 0.45));
        this.eraBeam.updateMatrixWorld();
        this.eraBeamMat.uniforms.uOpacity!.value = fadeIn * fadeOut * fadeOut * 0.54;
        this.eraBeamMat.uniforms.uTime!.value = this.clock;
      } else {
        this.eraBeam.visible = false;
      }
    }

    // Expanding ground wave ring + terrain path colour uniform
    if (elapsed >= ERA_WAVE_START) {
      const wt = Math.min(1, (elapsed - ERA_WAVE_START) / tr.waveDur);
      const run = elapsed - ERA_WAVE_START;
      const radius = run <= tr.townDur ? (run / tr.townDur) * tr.townRadius
        : tr.townRadius + Math.min(1, (run - tr.townDur) / ERA_OUTER_WAVE) * (tr.maxRadius - tr.townRadius);
      this.eraWaveUniforms.uEraWave.value.set(tr.originX, tr.originZ, radius, ERA_WAVE_FEATHER);
      if (this.eraRing && this.eraRingMat) {
        const outer = radius + ERA_RING_BAND * 1.4;
        this.eraRing.visible = wt < 1;
        this.eraRing.scale.set(outer, 1, outer);
        this.eraRing.updateMatrixWorld();
        this.eraRingMat.uniforms.uRadius!.value = radius;
        this.eraRingMat.uniforms.uOuter!.value = outer;
        const fadeIn = Math.min(1, (elapsed - ERA_WAVE_START) / 0.16);
        const fadeOut = wt < 0.72 ? 1 : Math.max(0, (1 - wt) / 0.28);
        this.eraRingMat.uniforms.uOpacity!.value = fadeIn * fadeOut * 0.62;
      }
    }

    for (let i = this.eraHops.length - 1; i >= 0; i--) {
      const { building, delay } = this.eraHops[i]!;
      const p = (elapsed - delay) / ERA_HOP_SEC;
      if (p < 0) continue;
      const drawn = this.drawn.get(building.id);
      if (drawn) {
        const up = p < 1 ? Math.sin(p * Math.PI) * (1 - p * 0.4) : 0;
        this.pool(drawn.key).add(building.id, this.placeMatrix(building, 1 - 0.07 * up, 1 + 0.17 * up, drawn.turns));
      }
      if (p < 1 && drawn) continue;
      this.eraHops[i] = this.eraHops[this.eraHops.length - 1]!;
      this.eraHops.pop();
    }

    // Staggered building transformations
    let anyPending = false;
    let casting = false;
    let settled = false;
    const state = this.lastState;
    for (let i = 0; i < this.eraItems.length; i++) {
      const item = this.eraItems[i]!;
      if (item.phase === 3) continue;
      if (state && !state.byId.has(item.building.id)) {
        item.phase = 3;
        continue;
      }
      const squashDur = item.isHall ? ERA_HALL_SWAP : ERA_SQUASH_SEC;
      const popDur = item.isHall ? ERA_HALL_POP : ERA_POP_SEC;
      const local = elapsed - item.delay;
      if (local < 0) {
        anyPending = true;
        continue;
      }
      if (local < squashDur) {
        if (item.phase === 0) {
          item.phase = 1;
          this.spawnEraDust(item.cx, item.cy, item.w, item.h, item.isHall ? 14 : 4);
          this.spawnEraSparkles(item.cx, item.cy, item.roof * 0.45, Math.max(item.w, item.h) * 0.55, item.isHall ? 16 : 2);
        }
        const p = local / squashDur;
        const wide = 1 + (item.isHall ? 0.18 : 0.16) * p * p;
        const tall = 1 - (item.isHall ? 0.56 : 0.55) * p * p;
        this.pool(item.oldKey).add(item.building.id, this.placeMatrix(item.building, wide, tall, item.turns));
        anyPending = true;
        casting = true;
        continue;
      }
      if (item.phase < 2) {
        item.phase = 2;
        this.pool(item.oldKey).remove(item.building.id);
        const drawn = this.drawn.get(item.building.id);
        if (drawn) this.wearNewEra(item, drawn);
        this.eraWavePopCount++;
        this.spawnEraSparkles(item.cx, item.cy, item.roof * 0.65, Math.max(item.w, item.h) * 0.6, item.isHall ? 24 : 4);
      }
      const pt = (local - squashDur) / popDur;
      if (pt < 1) {
        const from = item.isHall ? 0.3 : 0.32;
        const tall = from + (1 - from) * springOut(pt);
        const wide = 0.72 + 0.28 * springOut(pt * 1.32);
        const pool = this.pool(item.newKey);
        pool.add(item.building.id, this.placeMatrix(item.building, wide, tall, item.turns));
        if (item.extraKey) {
          this.pool(item.extraKey).add(-item.building.id, this.placeMatrix(item.building, wide, tall, item.extraTurns, EXTRA_PIECE_SCALE));
        }
        anyPending = true;
        casting = true;
      } else {
        this.pool(item.newKey).add(item.building.id, this.placeMatrix(item.building, 1, 1, item.turns));
        if (item.extraKey) {
          this.pool(item.extraKey).add(-item.building.id, this.placeMatrix(item.building, 1, 1, item.extraTurns, EXTRA_PIECE_SCALE));
        }
        item.phase = 3;
        settled = true;
      }
    }

    if ((settled || casting) && this.clock - tr.shadowAt >= ERA_SHADOW_STEP) {
      tr.shadowAt = this.clock;
      this.shadowsDirty = true;
    }

    if (!anyPending && elapsed >= tr.settleAt) {
      this.finishEraTransition(true);
    }
  }

  /** Notes that a building the new era has reached is drawn with its new model; the caller puts that in place. */
  private wearNewEra(item: EraItem, drawn: Drawn): void {
    if (drawn.extraKey) this.pool(drawn.extraKey).remove(-item.building.id);
    drawn.key = item.newKey;
    drawn.turns = item.turns;
    drawn.extraKey = item.extraKey;
    drawn.extraTurns = item.extraTurns;
    if (GLOWS[item.newKey]) this.glowsDirty = true;
  }

  private finishEraTransition(notify: boolean): void {
    const tr = this.eraTransition;
    const state = this.lastState;
    for (let i = 0; i < this.eraItems.length; i++) {
      const item = this.eraItems[i]!;
      if (item.phase === 3) continue;
      if (state && !state.byId.has(item.building.id)) {
        item.phase = 3;
        continue;
      }
      if (item.phase < 2) {
        this.pool(item.oldKey).remove(item.building.id);
        const drawn = this.drawn.get(item.building.id);
        if (drawn) this.wearNewEra(item, drawn);
      }
      this.pool(item.newKey).add(item.building.id, this.placeMatrix(item.building, 1, 1, item.turns));
      if (item.extraKey) {
        this.pool(item.extraKey).add(-item.building.id, this.placeMatrix(item.building, 1, 1, item.extraTurns, EXTRA_PIECE_SCALE));
      }
      item.phase = 3;
    }
    for (const { building } of this.eraHops) {
      const drawn = this.drawn.get(building.id);
      if (drawn) this.pool(drawn.key).add(building.id, this.placeMatrix(building, 1, 1, drawn.turns));
    }
    this.eraHops.length = 0;
    this.eraItems.length = 0;
    this.eraTransition = null;
    this.eraWaveUniforms.uEraWave.value.z = -1;
    if (this.eraBeam) this.eraBeam.visible = false;
    if (this.eraRing) this.eraRing.visible = false;
    this.shadowsDirty = true;
    this.pruneDue = true;
    if (notify && tr) this.eraCompleted = tr.toEra;
  }

  /** A ring of dust puffs around a footprint of `w` by `h` tiles centred at (x, y). */
  dustBurst(x: number, y: number, w: number, h: number): void {
    const count = Math.min(18, 6 + Math.round((w + h) * 2));
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const speed = 0.9 + Math.random() * 0.9;
      this.particles.spawn(
        x + cos * w * 0.48, 0.06 + Math.random() * 0.1, y + sin * h * 0.48,
        cos * speed, 0.5 + Math.random() * 0.7, sin * speed,
        0.45 + Math.random() * 0.25, 0.22 + Math.random() * 0.16, 0, 3.5, this.dustColor,
      );
    }
  }

  /** Fluttering leaves falling from a tapped tree, bush or growing crop. */
  leafBurst(x: number, y: number, apple = false, height = 1.0): void {
    for (let i = 0; i < 8; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.45 + Math.random() * 0.95;
      const color = apple && i === 0 ? this.appleColor : this.leafColors[i % this.leafColors.length]!;
      this.particles.spawn(
        x + Math.cos(angle) * 0.28, height + Math.random() * 0.45, y + Math.sin(angle) * 0.28,
        Math.cos(angle) * speed, 0.8 + Math.random() * 0.9, Math.sin(angle) * speed,
        0.85 + Math.random() * 0.45, 0.12 + Math.random() * 0.06, 0.28, 1.8, color,
      );
    }
  }

  /** A few blades of grass (or a little snow) fly up where a finger brushed the open ground. */
  grassBurst(x: number, y: number): void {
    const snow = this.atmosphere.uniforms.uSnow.value.w > 0.4;
    for (let i = 0; i < 5; i++) {
      const angle = (i + Math.random()) * Math.PI * 0.4;
      const speed = 0.2 + Math.random() * 0.4;
      this.particles.spawn(
        x + Math.cos(angle) * 0.12, 0.06, y + Math.sin(angle) * 0.12,
        Math.cos(angle) * speed, 0.7 + Math.random() * 0.5, Math.sin(angle) * speed,
        0.5 + Math.random() * 0.2, 0.07 + Math.random() * 0.03, 0.4, 2.2, snow ? this.splashColor : this.leafColors[i % 2]!,
      );
    }
  }

  /** The ship or rowing boat under a finger: where it floats, or null. */
  boatUnder(sx: number, sy: number): { x: number; y: number; ship: boolean } | null {
    const tile = Math.min(this.width, this.height) / this.view.span;
    const look = (mesh: THREE.InstancedMesh | null, height: number, reach: number, ship: boolean): { x: number; y: number; ship: boolean } | null => {
      if (!mesh?.visible) return null;
      const m = mesh.instanceMatrix.array;
      for (let i = 0; i < mesh.count; i++) {
        const x = m[i * 16 + 12]!;
        const y = m[i * 16 + 14]!;
        const p = this.groundToScreen(x, y, height, this.boatPt);
        if (Math.hypot(p.x - sx, p.y - sy) < Math.max(22, reach * tile)) return { x, y, ship };
      }
      return null;
    };
    return look(this.boaters.drawn, 0.2, 0.7, false) ?? look(this.ships.drawn, 0.9, 1.5, true);
  }

  private boatPt = { x: 0, y: 0 };

  /** Those aboard answer a greeting: the ship rocks, and rings go out over the water. */
  hailBoat(x: number, y: number): void {
    this.ships.hail(x, y, this.clock);
    this.ripples.spawn(x, y, 1.1, 2.2, 0);
    this.ripples.spawn(x, y, 1.2, 2.8, 0.3);
  }

  /** Soft stone dust puff when a rock is tapped. */
  rockDustBurst(x: number, y: number): void {
    for (let i = 0; i < 8; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.5 + Math.random() * 0.8;
      this.particles.spawn(
        x + Math.cos(angle) * 0.25, 0.15 + Math.random() * 0.2, y + Math.sin(angle) * 0.25,
        Math.cos(angle) * speed, 0.65 + Math.random() * 0.6, Math.sin(angle) * speed,
        0.45 + Math.random() * 0.25, 0.18 + Math.random() * 0.12, 0.05, 3.2, this.rockDustColors[i % 2]!,
      );
    }
  }

  /** Floating hearts rising from a tapped animal, pet or friendly villager. */
  heartBurst(x: number, y: number, height = 0.75, count = 2): void {
    for (let i = 0; i < count; i++) {
      this.hearts.spawn(
        x + (Math.random() - 0.5) * 0.28, height + i * 0.14, y + (Math.random() - 0.5) * 0.28,
        (Math.random() - 0.5) * 0.22, 0.65 + Math.random() * 0.25, (Math.random() - 0.5) * 0.22,
        0.95 + Math.random() * 0.25, 0.34 + Math.random() * 0.08,
      );
    }
  }

  /** Expanding water ripples and optional droplet splash on a pond. */
  rippleBurst(x: number, y: number, splash = true): void {
    this.ripples.spawn(x, y, 0.9, 1.35, 0);
    this.ripples.spawn(x, y, 1.0, 1.85, 0.18);
    if (!splash) return;
    for (let i = 0; i < 6; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.35 + Math.random() * 0.65;
      this.particles.spawn(
        x, 0.05, y,
        Math.cos(angle) * speed, 1.4 + Math.random() * 0.9, Math.sin(angle) * speed,
        0.42 + Math.random() * 0.18, 0.09 + Math.random() * 0.04, 1, 0.5, this.splashColor,
      );
    }
  }

  /** A fish caught: a splash and rings where it was, and a flash of sparkles for a rare one. */
  fishCatch(x: number, y: number, rare: boolean): void {
    this.rippleBurst(x, y, true);
    this.ripples.spawn(x, y, 1.2, 2.4, 0.32);
    this.sparkleBurst(x, y, 0.2, rare ? 14 : 5);
  }

  /** Twinkling sparkles above a tapped decoration or path. */
  sparkleBurst(x: number, y: number, height = 0.45, count = 6): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.25 + Math.random() * 0.45;
      this.particles.spawn(
        x + Math.cos(angle) * 0.22, height + Math.random() * 0.35, y + Math.sin(angle) * 0.22,
        Math.cos(angle) * speed, 0.8 + Math.random() * 0.7, Math.sin(angle) * speed,
        0.55 + Math.random() * 0.25, 0.11 + Math.random() * 0.05, -0.05, 2.2, this.sparkleColor,
      );
    }
  }

  // ---- Interactive reactions & picking ---------------------------------------

  get tradesMap(): ReadonlyMap<number, Trade> {
    return this.trades;
  }

  /** Triggers a quick wiggle/bounce on a building, tree, rock, decor piece or crop. */
  pokeBuilding(b: Building, mode: WiggleMode = 'bounce', cropOnly = false): void {
    if (BUILDINGS[b.kind].flat) return;
    if (cropOnly && !this.drawn.get(b.id)?.cropKey) return;
    for (const w of this.wiggles) {
      if (w.building === b && w.crop === cropOnly) {
        w.start = this.clock;
        w.mode = mode;
        return;
      }
    }
    this.wiggles.push({ building: b, mode, crop: cropOnly, start: this.clock });
  }

  pokeCart(): void {
    if (!this.cart) return;
    for (const w of this.wiggles) {
      if (w.building === null) {
        w.start = this.clock;
        return;
      }
    }
    this.wiggles.push({ building: null, mode: 'bounce', crop: false, start: this.clock });
  }

  /** Lets a villager wave for some seconds: one with a wish, or one who has just moved in. Counts from when they are out of doors. */
  wave(id: number, seconds = 3): void {
    this.crowd.wave(id, seconds);
  }

  pokeCitizen(id: number): void {
    this.crowd.poke(id, this.clock);
  }

  pokeAnimal(penId: number, index: number): void {
    this.herd.poke(penId, index, this.clock);
  }

  pokeCritter(id: number, model: 'duck' | 'dog' | 'cat'): void {
    this.critters.poke(id, model, this.clock);
  }

  /**
   * Cheap screen-space picking for moving creatures (villagers, farm animals,
   * pets, ducks): projects only those candidates and picks the nearest inside a
   * finger-sized radius. Allocates nothing beyond the returned match.
   */
  pickEntity(sx: number, sy: number, state: GameState): PickedEntity | null {
    // Compare normalized distance (d / radius)^2 so each creature keeps its own tight hit radius.
    let bestScore = 1;
    let bestKind: 0 | 1 | 2 | 3 | 4 = 0; // 1=citizen 2=animal 3=pet 4=duck
    let bestId = 0;
    let bestPen = 0;
    let bestIdx = 0;
    let bestAnimal: 'chicken' | 'sheep' | 'cow' = 'chicken';
    let bestCritter: 'duck' | 'dog' | 'cat' = 'duck';
    let bestX = 0;
    let bestY = 0;

    for (const c of state.citizens) {
      if (c.hidden) continue;
      this.vehicles.traffic.stepAside(c, pickPt);
      this.groundToScreen(c.x + pickPt.x, c.y + pickPt.y, 0.45, pickPt);
      const dx = pickPt.x - sx;
      const dy = pickPt.y - sy;
      const score = (dx * dx + dy * dy) / (PICK_CITIZEN_PX * PICK_CITIZEN_PX);
      if (score < bestScore) {
        bestScore = score; bestKind = 1; bestId = c.id; bestX = c.x; bestY = c.y;
      }
    }

    const herd = this.herd;
    for (let s = 0; s < herd.visible; s++) {
      const x = herd.slotX(s);
      const z = herd.slotZ(s);
      const animal = herd.slotAnimal(s);
      const h = animal === 'chicken' ? 0.12 : animal === 'sheep' ? 0.22 : 0.3;
      this.groundToScreen(x, z, h, pickPt);
      const dx = pickPt.x - sx;
      const dy = pickPt.y - sy;
      const score = (dx * dx + dy * dy) / (PICK_ANIMAL_PX * PICK_ANIMAL_PX);
      if (score < bestScore) {
        bestScore = score; bestKind = 2;
        bestPen = herd.slotPen(s); bestIdx = herd.slotIndex(s); bestAnimal = animal;
        bestX = x; bestY = z;
      }
    }

    const critters = this.critters;
    for (let i = 0; i < critters.visible; i++) {
      const x = critters.slotX(i);
      const z = critters.slotZ(i);
      const model = critters.slotModel(i);
      const rad = model === 'duck' ? PICK_DUCK_PX : PICK_PET_PX;
      this.groundToScreen(x, z, model === 'duck' ? 0.16 : 0.18, pickPt);
      const dx = pickPt.x - sx;
      const dy = pickPt.y - sy;
      const score = (dx * dx + dy * dy) / (rad * rad);
      if (score < bestScore) {
        bestScore = score;
        bestKind = model === 'duck' ? 4 : 3;
        bestId = critters.slotId(i); bestCritter = model;
        bestX = x; bestY = z;
      }
    }

    if (bestKind === 1) return { type: 'citizen', id: bestId, x: bestX, y: bestY };
    if (bestKind === 2) return { type: 'animal', penId: bestPen, index: bestIdx, animal: bestAnimal, x: bestX, y: bestY };
    if (bestKind === 3) return { type: 'pet', homeId: bestId, model: bestCritter as 'dog' | 'cat', x: bestX, y: bestY };
    if (bestKind === 4) return { type: 'duck', id: bestId, x: bestX, y: bestY };
    return null;
  }

  /** Whose floating marker is within `reach` pixels of a finger: a building's id, CART_ID for the wagon, less for a villager (see `markOfCitizen`), or 0. They are drawn over everything. */
  private markerUnder(sx: number, sy: number, reach: number): number {
    const m = this.marks;
    let best = reach;
    let id = 0;
    for (let i = 0; i < m.count; i++) {
      this.groundToScreen(m.x[i]!, m.z[i]!, m.y[i]!, pickPt);
      const d = Math.hypot(pickPt.x - sx, pickPt.y - sy);
      if (d < best) {
        best = d;
        id = m.id[i]!;
      }
    }
    return id;
  }

  /** The model that shows at a point on the screen, or whatever lies flat on the ground there (a path, say). */
  private modelUnder(sx: number, sy: number, state: GameState): Touched {
    const g = this.screenToGround(sx, sy);
    const tried = new Set<number>();
    const out: Touched = { building: null, height: -1, cart: false };
    tilesInSight(g.x, g.y, (x, y) => {
      const b = buildingAt(state, x, y);
      if (!b || tried.has(b.id)) return;
      tried.add(b.id);
      const drawn = this.drawn.get(b.id);
      if (!drawn) return;
      const touch = (key: string | null, turns: number): void => {
        if (!key) return;
        const h = sightHeight(this.models.get(key), this.placeMatrix(b, 1, 1, turns).invert(), g.x, g.y);
        if (h <= out.height) return;
        out.height = h;
        out.building = b;
      };
      touch(drawn.key, drawn.turns);
      touch(drawn.extraKey, drawn.extraTurns);
      touch(drawn.cropKey, 0);
    });
    if (this.cart) {
      tmpMatrix.makeTranslation(-this.cart.x - WAGON_W / 2, 0, -this.cart.y - WAGON_H / 2);
      const h = sightHeight(this.models.get(this.wagon), tmpMatrix, g.x, g.y);
      if (h > out.height) return { building: null, height: h, cart: true };
    }
    if (!out.building) out.building = buildingAt(state, Math.floor(g.x), Math.floor(g.y));
    out.height = Math.max(0, out.height);
    return out;
  }

  /**
   * What a finger at a point on the screen means to touch: a floating marker's
   * building, else the building, tree or decor drawn there, not what stands on
   * the ground behind its roof. A thin or small thing just missed (a lamp, the
   * corner of a pen) counts too when the finger itself is on open ground.
   */
  pickBuilding(sx: number, sy: number, state: GameState): Touched {
    const drawn = (this.markerSize() * Math.min(this.width, this.height)) / this.view.span / 2;
    let marked = this.markerUnder(sx, sy, drawn);
    const at = this.modelUnder(sx, sy, state);
    // Just beside a marker, on open ground: the finger meant the marker.
    if (!marked && at.height === 0) marked = this.markerUnder(sx, sy, Math.max(PICK_MARKER_PX, drawn));
    if (marked < CART_ID) return { building: null, height: PICK_MARKER_HEIGHT, cart: false, marker: true, citizen: -marked };
    if (marked >= CHART_ID) {
      const ship = state.ships.slots[marked - CHART_ID]?.ship;
      return { building: null, height: PICK_MARKER_HEIGHT, cart: false, marker: true, ...(ship ? { chart: { x: ship.x + 0.5, y: ship.y + 0.5 } } : {}) };
    }
    if (marked >= SHIP_ID) return { building: null, height: PICK_MARKER_HEIGHT, cart: false, marker: true, ship: marked - SHIP_ID };
    if (marked) return { building: state.byId.get(marked) ?? null, height: PICK_MARKER_HEIGHT, cart: marked === CART_ID, marker: true };
    if (at.building || at.cart) return at;
    // The ship itself, while it wants something.
    const g = this.screenToGround(sx, sy);
    const ship = this.ships.berths.findIndex((b, i) => state.ships.slots[i]?.ship && Math.hypot(b.x - g.x, b.z - g.y) < SHIP_REACH);
    if (ship >= 0) return { building: null, height: PICK_MARKER_HEIGHT, cart: false, ship };
    for (let i = 0; i < 8; i++) {
      const near = this.modelUnder(sx + Math.cos(i * Math.PI / 4) * PICK_SLACK_PX, sy + Math.sin(i * Math.PI / 4) * PICK_SLACK_PX, state);
      if (near.height > 0) return near;
    }
    return at;
  }

  /**
   * A point of a building where a finger means it as things stand: its middle
   * near the ground, else further up or to a side, where no higher roof, no
   * sign and nobody who walks about is in front. Its top when all of it is hidden.
   */
  pointOn(state: GameState, b: Building): { x: number; y: number; h: number } {
    const { w, h: deep } = BUILDINGS[b.kind];
    const top = BUILDINGS[b.kind].flat || isKind(b.kind, 'field') ? 0.3 : this.roofTop(this.drawn.get(b.id)?.key ?? b.kind, 1.5);
    const reach = (this.markerSize() * Math.min(this.width, this.height)) / this.view.span / 2;
    const out = { x: b.x + w / 2, y: b.y + deep / 2, h: 0.3 };
    let crowded: typeof out | null = null;
    for (const [side, front] of POINTS_ON) {
      for (let k = 0; k < 4; k++) {
        if (k > 0 && top <= 0.35) break;
        out.x = b.x + w * side;
        out.y = b.y + deep * front;
        out.h = 0.3 + (Math.max(0.3, top * 0.92) - 0.3) * (k / 3);
        const { x: sx, y: sy } = this.groundToScreen(out.x, out.y, out.h, this.touchPt);
        if (sx < 0 || sy < 0 || sx > this.width || sy > this.height) continue;
        const sign = this.markerUnder(sx, sy, reach);
        if (sign ? sign !== b.id : this.modelUnder(sx, sy, state).building !== b) continue;
        if (!this.pickEntity(sx, sy, state)) return out;
        crowded ??= { ...out };
      }
    }
    return crowded ?? { x: b.x + w / 2, y: b.y + deep / 2, h: top };
  }

  /** The first of these points of the water that nothing stands before, or that is off the screen; null when all are hidden. */
  openWater(state: GameState, points: readonly { x: number; y: number }[]): { x: number; y: number } | null {
    return points.find(({ x, y }) => {
      const { x: sx, y: sy } = this.groundToScreen(x, y, 0, this.touchPt);
      return sx < 0 || sy < 0 || sx > this.width || sy > this.height || this.pickBuilding(sx, sy, state).height <= 0;
    }) ?? null;
  }

  private touchPt = { x: 0, y: 0 };

  /** True when what a finger touched stands in front of a creature at ground point (x, y), hiding it. */
  hides(touched: Touched, sx: number, sy: number, x: number, y: number): boolean {
    const g = this.screenToGround(sx, sy);
    return touched.height > 0 && g.x + g.y + 3 * touched.height > x + y + PICK_HIDDEN;
  }

  /** Projects a moving animal's current screen position into `out`, or returns false if gone. */
  animalScreen(penId: number, index: number, height: number, out: { x: number; y: number }): boolean {
    if (!this.herd.find(penId, index, out)) return false;
    this.groundToScreen(out.x, out.y, height, out);
    return true;
  }

  /** Projects a duck or pet's current screen position into `out`, or returns false if gone. */
  critterScreen(model: 'duck' | 'dog' | 'cat', id: number, height: number, out: { x: number; y: number }): boolean {
    if (!this.critters.find(model, id, out)) return false;
    this.groundToScreen(out.x, out.y, height, out);
    return true;
  }

  // ---- Weather -------------------------------------------------------------

  /** Half the traffic, to save the battery. */
  sparing = false;

  /** Rain, leaves, dust, fireflies and birds: off for low-power play (the light and the sky stay). */
  setEffects(on: boolean): void {
    this.effects = on;
    if (!on) this.birds.clear();
  }

  /** The sky as the picture last showed it (see src/sim/weather.ts). */
  get weather(): Readonly<Sky> {
    return this.sky;
  }

  /** A glow at every lamp and lantern, laid out again only when something is built or cleared. */
  private layoutGlows(state: GameState): void {
    if (!this.glowsDirty) return;
    this.glowsDirty = false;
    const spots = this.glowSpots;
    const pools = this.poolSpots;
    spots.length = pools.length = 0;
    for (const b of state.buildings) {
      const drawn = this.drawn.get(b.id);
      const glows = GLOWS[drawn?.key ?? b.kind];
      if (!glows) continue;
      const [reach, strength] = POOLS[drawn?.key ?? b.kind] ?? POOL;
      const def = BUILDINGS[b.kind];
      const cx = b.x + def.w / 2;
      const cz = b.y + def.h / 2;
      // A lantern string follows its row; a junction hangs a second string across the first.
      for (const turns of drawn?.extraKey ? [drawn.turns, drawn.extraTurns] : [drawn?.turns ?? 0]) {
        const angle = turns * (Math.PI / 2);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        for (const [x, y, z, size] of glows) {
          const px = cx + x * cos + z * sin;
          const pz = cz - x * sin + z * cos;
          spots.push(px, y, pz, size);
          pools.push(px, pz, size * reach, strength);
        }
      }
    }
    this.works.lights(null, pools);
    // Fires at the doors of the first two ages; kept apart from the lamps, which the water mirrors.
    const fires: number[] = [];
    for (const b of state.buildings) {
      const drawn = this.drawn.get(b.id);
      const fire = drawn && HEARTHS[drawn.key];
      if (!fire) continue;
      const def = BUILDINGS[b.kind], angle = drawn.turns * (Math.PI / 2), cos = Math.cos(angle), sin = Math.sin(angle);
      const x = b.x + def.w / 2 + fire[0] * cos + fire[2] * sin, z = b.y + def.h / 2 - fire[0] * sin + fire[2] * cos;
      pools.push(x, z, fire[3] * HEARTH_POOL[0], HEARTH_POOL[1]);
      // Nearer to the viewer, which on the screen is the same place: no wall cuts the glow.
      fires.push(x + 0.6, fire[1] + 0.6, z + 0.6, fire[3]);
    }
    if (this.hall && this.hallStars > 0 && this.drawn.get(this.hall.id)?.extraKey) spots.push(this.hall.x + 1.5, 3.3, this.hall.y + 1.5, 1.6 + 0.4 * this.hallStars);
    this.lampPools.set(pools);
    this.layoutWaterLife(state);
    // The light that falls out of the windows of every house that is lived or worked in.
    const lamps = spots.length;
    spots.push(...fires);
    for (const b of state.buildings) {
      const def = BUILDINGS[b.kind];
      if ((def.housing || (def.jobs && !isKind(b.kind, 'field')) || isKind(b.kind, 'townhall')) && !onWildLand(state, b)) {
        // In front of its own walls: towards the viewer, which on the screen is the same place.
        const near = 0.6 + def.w;
        spots.push(b.x + def.w / 2 + near, 0.4 + near, b.y + def.h / 2 + near, -1.9 * Math.max(def.w, def.h));
      }
    }
    for (const b of this.ships.berths) spots.push(b.x + 1.6, 2, b.z + 1.6, -3);
    this.landmarks.lamps(spots);
    this.works.lights(spots, null);
    this.country.lamps(spots);
    this.lampGlows.set(spots, lamps / 4);
    spots.length = lamps;
  }

  /** True when a point on the ground, with `room` tiles about it, is on screen. */
  private shows = (x: number, z: number, room: number): boolean => {
    const rx = x - this.camera.position.x;
    const ry = -this.camera.position.y;
    const rz = z - this.camera.position.z;
    return Math.abs(rx * RIGHT.x + rz * RIGHT.z) < this.halfW + room && Math.abs(rx * UP.x + ry * UP.y + rz * UP.z) < this.halfH + room;
  };

  /** True when a point on the map is within `margin` tiles of what is on screen (roughly). */
  private inView(x: number, z: number, margin: number): boolean {
    const reach = this.view.span * 1.05 + margin;
    return Math.abs(x - this.view.x) < reach && Math.abs(z - this.view.z) < reach;
  }

  /** A random point on the map near what is on screen. */
  private randomInView(out: { x: number; z: number }): { x: number; z: number } {
    const reach = this.view.span * 0.95;
    out.x = this.view.x + (Math.random() - 0.5) * 2 * reach;
    out.z = this.view.z + (Math.random() - 0.5) * 2 * reach;
    return out;
  }

  private spot = { x: 0, z: 0 };

  /** The weather as last shown (see `ease`): rain, snow, cloud, storm, mist, wind, the wind's direction, fog. */
  private shownSky = new Float64Array(8);
  private skyFirst = true;

  /**
   * Holds what the picture shows of the weather to a pace the eye can follow, however fast the village's clock runs
   * (Settings go up to 60x): a change of weather takes a second or more, and the wind comes round slowly, or every gust
   * and swaying tree would race with it. At the usual speed the weather changes far slower than this. Changes `sky` in
   * place and returns the fog. Snaps for a village just loaded and for a still picture (`dt` 0).
   */
  private ease(sky: Sky, fog: number, dt: number): number {
    const s = this.shownSky;
    const step = this.skyFirst || dt === 0 ? Infinity : dt * WEATHER_PACE;
    const turn = this.skyFirst || dt === 0 ? Infinity : dt * WIND_TURN_PACE;
    this.skyFirst = false;
    sky.rain = s[0] = towards(s[0]!, sky.rain, step);
    sky.snow = s[1] = towards(s[1]!, sky.snow, step);
    sky.cloud = s[2] = towards(s[2]!, sky.cloud, step);
    sky.storm = s[3] = towards(s[3]!, sky.storm, step);
    sky.mist = s[4] = towards(s[4]!, sky.mist, step);
    sky.wind = s[5] = towards(s[5]!, sky.wind, step * 0.5);
    sky.windAngle = s[6] = towards(s[6]!, sky.windAngle, turn);
    return (s[7] = towards(s[7]!, fog, step));
  }

  /**
   * The weather on screen: the light and the sky, rain, rings on the ponds,
   * leaves and petals blown off the trees, raindrops splashing, dust off the
   * roads on a dry windy day, fireflies after dark and birds on a fair day.
   */
  private updateWeather(state: GameState, time: number, dt: number): void {
    const sky = skyAt(state, this.sky);
    const atmo = this.atmosphere;
    const fog = this.ease(sky, this.effects ? seaFog(state) : 0, dt);
    atmo.span = this.view.span;
    atmo.pace = state.speed;
    atmo.update(sky, dt, fog);
    const far = Math.min(1, Math.max(0, (this.view.span - 15) / 24));
    this.fogBanks.update(this.view.x, this.view.z, (this.halfW + Math.sqrt(3) * this.halfH) / Math.SQRT2);
    if (atmo.shadowsMoved) {
      atmo.shadowsMoved = false;
      this.shadowsDirty = true;
    }
    this.particles.material.color.copy(atmo.unlit);
    const windX = Math.cos(sky.windAngle) * sky.wind * WIND_SPEED;
    const windZ = Math.sin(sky.windAngle) * sky.wind * WIND_SPEED;
    this.particles.setWind(windX, windZ);
    const fx = this.effects;
    const rain = fx ? sky.rain : 0;
    this.water.update(time, dt, rain, sky.wind, windX, windZ, atmo.waterLight);
    // Boats out on a fair day, swimmers on a warm one, lanterns on a lantern night.
    this.visibleWaterLife = this.boaters.update(time, dt, boatingWeather(state), swimmingWeather(state))
      + this.waterLights.update(time, dt, atmo.lights * (0.3 + 0.7 * atmo.night), lanternNight(state), far);
    this.wheelAngle = (this.wheelAngle + dt * 1.2) % (Math.PI * 2000);
    this.rain.update(rain, fx ? sky.snow : 0, windX, windZ, this.view.x, this.view.z, this.view.span, time, atmo.unlit);
    if (this.countryDue && this.border.terrain) {
      // Once the ships have found their berths.
      this.countryDue = false;
      const terrain = this.border.terrain;
      this.country.place(this.border.land!, (x, z) => terrain.heightAt(x, z), this.border.stands, this.ships.berths);
    }
    if (this.countryAge !== this.shownAge) {
      // Its pylons carry lamps of their own.
      this.countryAge = this.shownAge;
      this.glowsDirty = true;
    }
    this.country.update(time, dt, this.shownAge, sky.wind, this.detail === Detail.Far, isNight(sky.day), this.shows);
    this.ships.update(time, Math.min(LAST_AGE, Math.max(0, this.shownEra) + 1), sky.wind, this.shows);
    this.lighthouse.update(time, atmo.lights * (0.2 + 0.8 * atmo.night), atmo.uniforms.uFog.value.x, far);
    this.curls.update(fx ? atmo.uniforms.uGale.value.x * (1 - sky.rain * 0.5) : 0, dt, sky.windAngle, this.view.x, this.view.z, this.view.span, atmo.unlit);
    this.layoutGlows(state);
    this.lampPools.dye(this.shownAge);
    this.lampGlows.update(atmo.lights * (0.3 + 0.7 * atmo.night), time, far, lampColor(this.shownAge));

    // The windmills turn and the flags fly with the wind.
    this.sailAngle = (this.sailAngle + dt * (0.25 + 1.6 * sky.wind)) % (Math.PI * 2000);
    this.flagPhase = (this.flagPhase + dt * 2.6 * (0.7 + 1.3 * sky.wind)) % (Math.PI * 2000);

    if (this.landmarks.any) this.landmarks.update(this.detail === Detail.Far, time, this.shows, this.sailAngle, this.flagPhase, sky.wind, this.wheelAngle);
    this.works.update(this.detail === Detail.Far, time, this.shows, this.sailAngle, this.flagPhase, sky.wind, this.wheelAngle);

    this.ground.setBloom(atmo.winter < 0.6);
    this.ground.setBuried(atmo.uniforms.uSnow.value.w > 0.88);

    // Fireflies over the grass and the ponds on a dry night, but not in winter.
    const flies = fx ? Math.round(MAX_FIREFLIES * Math.max(0, atmo.night - 0.3) / 0.7 * (1 - Math.min(1, sky.rain * 3)) * (1 - atmo.winter)) : 0;
    for (let i = 0; i < flies; i++) {
      if (i < this.fireflies.count && this.inView(this.fireflies.homeX(i), this.fireflies.homeZ(i), 2)) continue;
      for (let tries = 0; tries < 6; tries++) {
        const p = this.randomInView(this.spot);
        const tx = Math.floor(p.x);
        const tz = Math.floor(p.z);
        if (!inBounds(tx, tz)) continue;
        const t = tileIndex(tx, tz);
        const id = state.grid[t]!;
        // Over water, open grass or wild trees; not inside a house.
        if (!state.water[t] && id && !NATURE.has(state.byId.get(id)?.kind ?? 'road')) continue;
        this.fireflies.place(i, p.x, 0.35 + Math.random() * 0.5, p.z);
        break;
      }
    }
    // Never larger than the lamps, however far out the view is.
    this.fireflies.update(flies, time, Math.max(1, Math.min(1.7, this.view.span / 16)));
    this.birds.update(fx && atmo.fair > 0.5 && sky.wind < 0.75, dt, time, this.view.x, this.view.z, this.view.span, windX, windZ);
    if (!fx) return;

    // Leaves and petals in the wind: a few always, many in a gust; leaves
    // falling all through autumn, blossom in spring, bare branches in winter.
    const p = this.particles;
    const season = 1 + atmo.autumn * 3 + atmo.spring * 0.4 - atmo.winter * 0.85;
    // In a strong wind more of them, and from far out a little larger than life, so that they are seen to fly.
    const gale = atmo.uniforms.uGale.value.x;
    const leaf = 1 + gale * Math.max(0, this.view.span / 16 - 0.6);
    this.leafDue += dt * (0.5 + sky.wind * sky.wind * 14 + gale * 26) * season * Math.min(1, this.trees.length / 20);
    while (this.leafDue >= 1) {
      this.leafDue -= 1;
      if (p.count >= AMBIENT_CAP || this.trees.length === 0) continue;
      const tree = this.trees[Math.floor(Math.random() * this.trees.length)]!;
      if (!this.inView(tree.x, tree.y, 1)) continue;
      const gust = 0.5 + atmo.gustAt(tree.x, tree.y);
      const pick = Math.random();
      const colors = pick < Math.max(atmo.autumn, gale * 0.6) ? this.autumnLeafColors : pick < atmo.autumn + atmo.spring * 0.7 ? this.springPetalColors : this.windLeafColors;
      const color = colors[Math.floor(Math.random() * colors.length)]!;
      p.spawn(
        tree.x + 0.5 + (Math.random() - 0.5) * 0.8, 1.2 + Math.random() * 1.2, tree.y + 0.5 + (Math.random() - 0.5) * 0.8,
        windX * gust, 0.2, windZ * gust, 3.5 + Math.random() * 2.5, (0.09 + Math.random() * 0.05) * leaf, 0.05, 1.2, color, gust, 0.6 + Math.random() * 1.2,
      );
    }
    // Raindrops splashing on the ground (on the ponds the water shows rings).
    this.splashDue += dt * rain * 60;
    while (this.splashDue >= 1) {
      this.splashDue -= 1;
      if (p.count >= AMBIENT_CAP) continue;
      const at = this.randomInView(this.spot);
      const tx = Math.floor(at.x);
      const tz = Math.floor(at.z);
      if (inBounds(tx, tz) && state.water[tileIndex(tx, tz)]) continue;
      for (let k = 0; k < 2; k++) {
        const a = Math.random() * Math.PI * 2;
        p.spawn(at.x, 0.04, at.z, Math.cos(a) * 0.5, 1.1 + Math.random() * 0.6, Math.sin(a) * 0.5, 0.28, 0.06, 1, 0, this.rainSplashColor);
      }
    }
    // Dust off the roads when it is dry and blowing.
    const dry = 1 - Math.min(1, atmo.wet * 4 + sky.rain * 4);
    this.dustDue += dt * dry * Math.max(0, sky.wind - 0.45) * 10 * Math.min(1, this.roads.length / 10);
    while (this.dustDue >= 1) {
      this.dustDue -= 1;
      if (p.count >= AMBIENT_CAP || this.roads.length === 0) continue;
      const road = this.roads[Math.floor(Math.random() * this.roads.length)]!;
      if (!this.inView(road.x, road.y, 0)) continue;
      const x = road.x + Math.random();
      const z = road.y + Math.random();
      for (let k = 0; k < 3; k++) {
        p.spawn(
          x + (Math.random() - 0.5) * 0.3, 0.05, z + (Math.random() - 0.5) * 0.3,
          windX * 0.6, 0.25 + Math.random() * 0.3, windZ * 0.6, 1.1 + Math.random() * 0.5, 0.2 + Math.random() * 0.12, -0.01, 1.6,
          this.dustColor, 0.8,
        );
      }
    }
  }

  // ---- Frame ---------------------------------------------------------------

  /** All trees and rocks in one geometry, once they are as light as they get. */
  private grove: Grove | null = null;

  private plantGrove(): void {
    const { models } = this;
    const keys = [...LIGHTENED, ...LIGHTENED_STAND_INS].filter((key) => models.has(key));
    this.grove = new Grove(keys.flatMap((key) => [models.get(key), models.screen(key), models.handFar(key) ?? models.far(key)]));
    this.grove.settle(this.scene);
  }

  render(state: GameState, alpha: number, time: number, dt: number): void {
    this.clock = time;
    if (!this.grove && !this.models.lightening) this.plantGrove();
    this.syncBuildings(state);
    this.syncCart(state);
    this.syncMarketCrates(state);
    this.syncGround(state);
    this.syncCrops(state);
    this.animatePops();
    this.animateWiggles();
    this.animateEraTransition();
    this.animateScene();
    this.updateDetail();
    this.updateWeather(state, time, dt);
    if (this.detail === Detail.Chunks) {
      const gust = this.sky.wind;
      for (const pool of this.animated) pool.animate(this.sailAngle, this.flagPhase, gust, this.wheelAngle, this.clock);
    }
    const walker = this.updatePartMotion();
    // Land just bought: the picture is redrawn once, then its darkness fades.
    if (this.wild.sync(state.owned, time, true)) {
      this.landStatsDirty = true;
      this.glowsDirty = true;
    }
    this.wild.update(time);
    this.puffSmoke(dt);
    if (this.effects && time - this.digPuffAt > 0.8) {
      this.digPuffAt = time;
      for (const c of state.citizens) {
        if (c.state !== 'digging' || c.digTile === undefined) continue;
        const tx = (c.digTile % MAP_W) + 0.5;
        const tz = ((c.digTile / MAP_W) | 0) + 0.5;
        this.digBurst(tx, tz, 3);
      }
    }
    this.burstShells(dt);
    this.particles.update(dt);
    this.hearts.update(dt);
    this.ripples.update(dt);
    this.visibleWaterLife += this.fishShadows.update(state, time, true, this.shows, this.atmosphere.night);
    this.updateVisitors(state, alpha, time, dt);
    this.crowd.dress(this.shownAge);
    this.visibleVehicles = this.vehicles.update(state, this.shownAge, dt, time, isNight(this.sky.day), this.effects && !this.arranging, this.sparing);
    this.poseTime.value = time % 1000;
    // Whoever has a wish waves now and then, each at a moment of their own.
    for (let i = 0; i < state.requests.slots.length; i++) {
      const wish = state.requests.slots[i]!.request;
      if (wish && (time + wish.citizen * 1.7) % WISH_WAVE_EVERY < dt) this.crowd.wave(wish.citizen, WISH_WAVE_SECONDS);
    }
    this.visibleCitizens = this.crowd.update(state, this.trades, alpha, time, dt, this.vehicles.traffic);
    this.visibleAnimals = this.herd.update(this.pens, time, walker, this.herdRev);
    this.visibleCritters = this.critters.update(time, walker);
    this.updateIcons(state, alpha, time);
    this.updateOverlays(state, time);
    if (this.cropShadowsDirty && !this.shadowsDirty && (dt === 0 || this.clock - this.cropShadowAt >= CROP_SHADOW_SECONDS)) {
      this.shadowsDirty = true;
    }
    // Avoid combining Frame 0 of an era wave or single-building upgrade with a shadow pass so VBO upload and shadows split across frames.
    const deferWaveStartShadow = dt > 0 && ((this.eraTransition !== null && this.eraTransition.start === this.clock) || this.deferShadowFrame);
    this.deferShadowFrame = false;
    const rebuildShadows = this.shadowsDirty && this.quality.shadows && !deferWaveStartShadow;
    if (rebuildShadows) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowsDirty = false;
      this.cropShadowsDirty = false;
      this.cropShadowAt = this.clock;
    } else if (this.pruneDue && !this.eraAnimating) {
      this.pruneDue = false;
      this.pruneUnused(state);
    }
    this.shadowGroup.visible = rebuildShadows;
    this.stepWarmup(state, dt);
    this.renderer.render(this.scene, this.camera);
    if (this.warmupMesh.visible) {
      this.warmupMesh.visible = false;
      this.warmupMesh.geometry = this.warmupGeo;
    }
    if (!this.eraAnimating) {
      if (this.eraBeam?.visible) this.eraBeam.visible = false;
      if (this.eraRing?.visible) this.eraRing.visible = false;
    }
  }

  private heard: Happening = { strikes: 0, train: null };

  /** What only the picture knows of what one hears (src/world-mix.ts). The same object every time. */
  get happening(): Happening {
    this.heard.strikes = this.atmosphere.strikes;
    this.heard.train = this.country.sounding;
    return this.heard;
  }

  get drawCalls(): number {
    return this.renderer.info.render.calls;
  }

  get triangles(): number {
    return this.renderer.info.render.triangles;
  }

  /** True while background visibility culling for trees and rocks is still running. */
  get lightening(): boolean {
    return this.models.lightening;
  }

  /** Runs any remaining background visibility culling and coarse far-model jobs immediately. */
  finishLightening(): void {
    this.models.finishLightening();
  }

  /**
   * Renders a deterministic steady-state frame at the current camera view and
   * `state.time`: clears transient effects, snaps weather and water life to the
   * current moment, settles any shadow-map rebuild on a warmup pass, and then
   * draws the measured frame with `dt = 0`.
   */
  renderSteady(state: GameState, clock = 0): void {
    this.skipEraTransition();
    this.pops.length = 0;
    this.wiggles.length = 0;
    this.endPartMotion();
    this.particles.clear();
    this.birds.clear();
    this.leafDue = 0;
    this.splashDue = 0;
    this.dustDue = 0;
    this.smokeClock = 0;
    this.smokeRound = 0;
    this.sailAngle = 0;
    this.flagPhase = 0;
    this.wheelAngle = 0;
    this.atmosphere.reset();
    this.boaters.reset();
    this.waterLights.reset();
    this.vehicles.traffic.clear();
    // Pass 1 snaps sky, sun/moon shadow map, detail LOD, water life and lazy layers.
    this.render(state, 0, clock, 0);
    // Pass 2 draws the steady-state frame without a shadow-map rebuild.
    this.render(state, 0, clock, 0);
  }
}
