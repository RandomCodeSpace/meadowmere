// Small visual effects drawn over the village: the animated pond surface and
// short-lived particles (harvest bursts, dust when something is built).
// Nothing here reads or changes the rules; the renderer feeds it positions.

import * as THREE from 'three';
import { MAP_H, MAP_W } from '../sim/defs';
import { tileIndex } from '../sim/state';
import { uploadFirst } from './upload';
import { noiseTexture } from './noise';
import { waveTexture } from './soil';
import { LAMP } from './harbour';
import { FOG_GLSL, SKY_GLSL, type Atmosphere } from './sky';
import { WildLand } from './wild';

const TAU = Math.PI * 2;

// ---- Water -------------------------------------------------------------------

/** How much water the middle of a tile shows, 0 to 1, from the tiles round it: what the corners the outline is drawn from make of it. */
function drawnOver(x: number, y: number, wet: (x: number, y: number) => number): number {
  let sum = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += wet(x + dx, y + dy) * (2 - Math.abs(dx)) * (2 - Math.abs(dy));
  return sum / 16;
}

/** A tile that shows no more water than this in the middle is dry there. On a straight bank it is a quarter. */
const DRY = 0.29;
/** Water that shows less than this in the middle is thin (a ditch, a corner): nothing may be taken from it, or it would close. */
const THIN = 0.6;

/**
 * How much of the four tiles round corner (x, y) is water, 0 to 1. Where a tree
 * stands with water on two sides, less: the rounded bank would cut across the
 * tree's own tile, and it would stand with its foot in the pond.
 */
export function bankShare(x: number, y: number, wet: (x: number, y: number) => number, tree: (x: number, y: number) => boolean): number {
  let near = 0;
  let keep = 1;
  let thin = false;
  for (let ty = y - 1; ty <= y; ty++) {
    for (let tx = x - 1; tx <= x; tx++) {
      if (wet(tx, ty)) {
        near++;
        thin ||= drawnOver(tx, ty, wet) < THIN;
      } else if (tree(tx, ty)) keep = Math.min(keep, DRY / Math.max(DRY, drawnOver(tx, ty, wet)));
    }
  }
  return (near / 4) * (thin ? 1 : keep);
}

/**
 * Tiles past each edge of the map the water may carry on into the scenery
 * there (see border.ts): the surface and its field cover the map and this
 * much round it.
 */
export const WATER_MARGIN = 60;
const FIELD_W = MAP_W + 2 * WATER_MARGIN + 1;
const FIELD_H = MAP_H + 2 * WATER_MARGIN + 1;
/** How far out the sea past that goes on, in the same colours as at the field's edge. */
const SEA_REACH = 220;
/** The field counts tiles from the shore up to this many. */
const SEA_DEEP = 24;
/** Height of the water surface above the ground mesh, in tiles. */
const WATER_Y = 0.012;

/** Where in the field's textures a point of the map lies (GLSL). */
export const fieldUv = (at: string): string => `(${at} + ${WATER_MARGIN}.5) / vec2(${FIELD_W}.0, ${FIELD_H}.0)`;
/**
 * The water's outline (GLSL): water where it passes a half. `share` is the field's own value at the point `at`, and the banks
 * wander a little round it, so a straight run of tiles is no ruled line. Whatever must end where the water does asks this too.
 */
export const drawnCover = (share: string, at: string): string =>
  `${share} + (texture2D(uNoise, ${at} * 0.105).r + texture2D(uNoise, ${at}.yx * 0.27).r * 0.6 - 0.8) * 0.34 * (1.0 - abs(${share} * 2.0 - 1.0))`;

const WATER_VERTEX = /* glsl */ `
varying vec2 vTile;
void main() {
  vTile = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** What a tile past the map is (see `Shores`), as bits. */
export const WET = 1;
export const RIVER = 2;
export const SEA = 4;
export const POST = 8;
/** In the map of posts: a tree, which the drawn water keeps off (see `bankShare`). */
export const TREE_ROOTS = 2;

/** The water that follows from the village's land alone: the sea, and what lies past the map's edges. */
export interface Shores {
  /** Changes when any of it does. */
  key: string;
  /** What tile (x, y) is, as the bits above: the whole of it past the map, on the map only whether it is SEA. */
  tile: (x: number, y: number) => number;
  /** Tiles from a point to the drawn shore, below 0 at sea (see shoreline.ts). */
  inland: (x: number, z: number) => number;
  /** True on a tile of fresh water at a mouth, where the drawn shore already follows its banks. */
  joins: (x: number, y: number) => boolean;
  /** Which way the river runs in row `y`, into `out` (unit length). */
  flow: (y: number, out: { x: number; y: number }) => void;
}

// The pond's outline comes from a tiny texture holding, for every tile corner,
// how much of its surroundings is water (r), how far from the shore (g), whether
// it is the flowing river (b), and how much of it stands in the water: posts of
// jetties and bridges, rocks on the bank (a). Sampling it smoothly rounds off the
// square tiles; the same values give the shore foam, the darker middle, the
// current and the wakes.
const WATER_FRAGMENT = /* glsl */ `
${WildLand.glsl}
uniform sampler2D uField;
uniform sampler2D uSea;  // tiles from the shore, out at sea (r), which way the river runs (g, b), and whether the water is the sea (a)
uniform vec4 uPhase;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uReef;      // the sea by the beach, over the shelf, and far out
uniform vec3 uShelf;
uniform vec3 uOcean;
uniform vec4 uCloud;     // clouds drifting over (see sky.ts)
uniform vec3 uSkyLow;
uniform vec3 uSkyTop;
uniform vec2 uSkyScreen;
uniform float uClear;
uniform vec4 uFog;       // the sea's fog, and its colour (see sky.ts)
uniform vec3 uMistColor;
uniform vec4 uMood;      // evening, storm, lightning, night
uniform vec3 uFoam;
uniform vec3 uSand;
uniform vec3 uLight;
uniform vec2 uRain;
uniform vec4 uFlow;      // unused, the current's clock, its cross-fade, how dark it is (0 day, 1 night)
uniform vec3 uSkyTint;   // the sky the water mirrors
uniform vec4 uSun;       // towards the sun or moon (xyz), strength of its glints (w)
uniform vec3 uSunColor;
uniform vec4 uSheen;     // dullness (rain), path strength, path centre across the screen, sparkle
uniform vec2 uScreen;    // drawing-buffer size in pixels
uniform sampler2D uNoise; // soft tiling noise (noise.ts)
uniform sampler2D uWaves; // how small waves tip the surface (soil.ts)
uniform vec2 uBlow;      // how far the wind has carried the crests
uniform vec4 uTide;      // how far the swell has rolled in (xyz), and how many crests the wind raises on the sea (w)
uniform vec4 uWakes[2];  // ships under way: where, and the way each sails
uniform vec3 uBeam;      // the lighthouse's beam: the way it points, how bright
varying vec2 vTile;
${SKY_GLSL}
${FOG_GLSL}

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

// Short soft wavelets: flat crescents lying across the view, one in some cells of
// a loose grid, each swelling and fading on its own beat. Never a long line.
float wavelets(vec2 p, float share, float salt) {
  vec2 g = vec2(p.x - p.y, p.x + p.y) * vec2(0.62, 0.95);
  g.x += 0.5 * mod(floor(g.y), 2.0);
  float h = fract(sin(dot(floor(g) + salt, vec2(127.1, 311.7))) * 43758.5453);
  if (h > share) return 0.0;
  vec2 at = fract(g) - vec2(0.5 + 0.24 * (fract(h * 57.31) - 0.5), 0.5 + 0.4 * (fract(h * 91.7) - 0.5));
  float size = 0.7 + 0.5 * fract(h * 23.9);
  float body = smoothstep(0.34, 0.06, abs(at.x) / size) * smoothstep(0.13, 0.03, abs(at.y + at.x * at.x * 1.5) / size);
  return body * smoothstep(0.05, 0.95, sin(uPhase.x + h * 251.0));
}

// Crests the wind raises on the open sea: short curved backs of foam, bright in front and
// trailing off behind, here and there in loose rows, running with the wind.
float crests(vec2 p, float share, float salt) {
  vec2 g = vec2(p.x - p.y, p.x + p.y) * vec2(0.3, 0.52);
  g.x += 0.37 * mod(floor(g.y), 3.0);
  float h = fract(sin(dot(floor(g) + salt, vec2(127.1, 311.7))) * 43758.5453);
  if (h > share) return 0.0;
  vec2 at = fract(g) - vec2(0.5 + 0.16 * (fract(h * 57.31) - 0.5), 0.5);
  float size = 0.7 + 0.5 * fract(h * 23.9);
  float back = (at.y + at.x * at.x * 1.3) / size;
  // Broken foam: thick in its middle, ragged behind.
  float ragged = texture2D(uNoise, p * vec2(0.41, 0.53)).r;
  float body = smoothstep(0.31, 0.02, abs(at.x) / size) * smoothstep(-0.34, -0.03, back + (ragged - 0.5) * 0.3) * smoothstep(0.05, 0.0, back);
  return body * body * (0.55 + 0.9 * ragged) * smoothstep(0.1, 0.8, sin(uPhase.x * 2.0 + h * 251.0));
}

// The current at one moment of its clock: soft patches of light drawn out along
// the flow, and the slope of the surface for the glints.
vec3 current(float along, float side) {
  float a = texture2D(uNoise, vec2(along * 0.085, side * 0.24)).r;
  float b = texture2D(uNoise, vec2(along * 0.19 + 0.3, side * 0.43)).r;
  return vec3(smoothstep(0.46, 0.72, a * 0.62 + b * 0.38), (a - 0.5) * 1.1, (b - 0.5) * 0.8);
}

void main() {
  vec2 uvField = ${fieldUv('vTile')};
  vec4 field = texture2D(uField, uvField);
  vec4 open = texture2D(uSea, uvField);
  float salt = open.a;
  float cover = ${drawnCover('field.r', 'vTile')};
  // The sea draws up the beach and back, no two places at once.
  float wash = sin(uPhase.w + (texture2D(uNoise, vTile * 0.047).r - 0.5) * 9.0);
  cover += salt * wash * 0.045 * (1.0 - smoothstep(0.55, 0.9, field.r));
  // A soft-edged beach reaches a little way past the waterline.
  float beach = smoothstep(0.13, 0.27, cover);
  if (beach < 0.004) discard;
  float inside = smoothstep(0.455, 0.515, cover);
  float depth = smoothstep(0.35, 0.9, field.g);
  float river = field.b;
  // Deeper still in the river's channel.
  vec3 color = mix(uShallow, uDeep, clamp(depth * (1.0 + 0.25 * river), 0.0, 1.0));

  // Slow swell: broad soft patches of light and shade that drift in circles.
  vec2 p = vTile;
  vec2 driftA = vec2(cos(uPhase.z), sin(uPhase.z));
  vec2 driftB = vec2(cos(uPhase.y), sin(uPhase.y));
  float broadLight = texture2D(uNoise, p * 0.058 + driftA * 0.045).r;
  float fineLight = texture2D(uNoise, p.yx * 0.163 - driftB * 0.05).r;
  float swell = (broadLight * 0.6 + fineLight * 0.4 - 0.5) * 3.0;
  color *= 1.0 + swell * 0.07 * (1.0 - 0.5 * river);
  color = mix(color, uShallow * 1.1, smoothstep(0.12, 0.6, swell) * 0.2 * (1.0 - river));
  // Small waves, two trains of them crossing.
  vec2 ripple = texture2D(uWaves, mat2(0.86, 0.5, -0.5, 0.86) * p * 0.071 + vec2(-uTide.x, uTide.y * 2.0)).rg + texture2D(uWaves, mat2(0.62, -0.78, 0.78, 0.62) * p * 0.163 + vec2(uTide.z, -uTide.x)).rg * 0.7 - 0.85;
  float off = open.r * ${SEA_DEEP}.0;
  if (salt > 0.0) {
    // The sea: turquoise by the beach, over a pale shelf into deep blue, in broad uneven patches.
    float shelf = off + (broadLight - 0.5) * 7.0 * smoothstep(0.5, 5.0, off);
    vec3 sea = mix(uReef, uShelf, smoothstep(1.0, 5.5, shelf));
    sea = mix(sea, uOcean, smoothstep(4.0, 15.0, shelf));
    // A slow swell rolls in from the open water: long soft backs of light, never a line.
    float roll = texture2D(uNoise, vec2(p.x * 0.062 + uTide.x, p.y * 0.021 + uTide.y)).r * 0.65
      + texture2D(uNoise, vec2(p.x * 0.118 + uTide.z, p.y * 0.047 - uTide.y)).r * 0.35;
    sea *= 1.0 + (roll - 0.5) * 0.34 * smoothstep(0.0, 5.0, off) + swell * 0.02;
    // By night it lies darker than the ponds: open water under an open sky.
    // Under a wet grey sky the colour goes out of it.
    sea = mix(sea, vec3(dot(sea, vec3(0.3, 0.5, 0.2))) * vec3(0.72, 0.98, 1.06), uSheen.x * 0.5);
    sea *= 1.0 - 0.46 * uFlow.w;
    // In a storm it goes the grey-green of slate; in the evening rose, with gold on the backs of the swell.
    sea = mix(sea, vec3(dot(sea, vec3(0.3, 0.5, 0.2))) * vec3(0.55, 0.78, 0.86), uMood.y * 0.75);
    // Evening: deep blue-violet, darker than the land. The gold lies on the waves only (see below).
    sea = mix(sea, mix(vec3(0.12, 0.17, 0.33), vec3(0.045, 0.065, 0.2), smoothstep(0.5, 12.0, shelf)) * (1.0 + (roll - 0.5) * 0.5), uMood.x * 0.88);
    color = mix(color, sea, salt);
    depth = mix(depth, smoothstep(0.0, 3.0, off), salt);
  }
  float glint = wavelets(p, mix(0.3, uTide.w * 0.5, salt), 0.0);
  if (salt * uTide.w > 0.0) glint = max(glint, salt * smoothstep(1.0, 4.0, off) * (crests(p - uBlow, uTide.w, 1.0) + 0.8 * crests(p * 1.45 - uBlow * 1.2 + 0.4, uTide.w * 0.8, 5.0)));
  // The surface's tilt, for what it mirrors: from the same patches.
  vec2 tilt = vec2(fineLight - 0.5, broadLight - 0.5) * 0.42;

  tilt = tilt * 0.35 + ripple * (0.42 + uTide.w);
  // Their near sides are deeper in colour, their backs take the sky.
  color *= 1.0 + dot(ripple, vec2(0.5)) * (0.13 + 0.4 * uTide.w) * (0.4 + 1.2 * broadLight);

  // The river runs down the map, bending as its channel bends, faster in the
  // middle than by the banks. Two copies of the ripples, half a beat apart,
  // fade into each other so the current never jumps.
  float wake = 0.0;
  if (river > 0.01) {
    vec2 dir = normalize(open.gb * 2.0 - 1.0 + vec2(0.0, 0.001));
    vec2 across = vec2(dir.y, -dir.x);
    float speed = mix(0.3, 1.0, depth);
    float along = dot(p, dir);
    float side = dot(p, across);
    vec3 c0 = current(along - uFlow.y * speed, side);
    vec3 c1 = current(along - uFlow.z * speed + 1.7, side + 0.37);
    float w = abs(1.0 - 2.0 * fract(uFlow.y * 0.25));
    vec3 c = mix(c0, c1, w);
    color = mix(color, uShallow * 1.16, c.x * 0.6 * river * (0.45 + 0.55 * depth));
    tilt = mix(tilt, vec2(c.y * dir.y - c.z * dir.x, c.y * -dir.x + c.z * dir.y) * 0.5, river);
    // The wavelets go down with the water.
    float carried = mix(wavelets(p - dir * uFlow.y * speed, 0.36, 3.0), wavelets(p - dir * uFlow.z * speed + 0.5, 0.36, 7.0), w);
    glint = mix(glint, carried, river);
    // Wakes trail downstream of posts and rocks in the current.
    float up = texture2D(uField, uvField - dir * vec2(0.55 / ${FIELD_W}.0, 0.55 / ${FIELD_H}.0) * 1.0).a;
    float up2 = texture2D(uField, uvField - dir * vec2(1.3 / ${FIELD_W}.0, 1.3 / ${FIELD_H}.0)).a;
    wake = max(up, up2 * 0.7) * river * (0.25 + 0.75 * c.x);
  }
  color = mix(color, uFoam, glint * (0.35 + 0.4 * depth) * (1.0 - uSheen.x * 0.7) * (1.0 - 0.6 * uFlow.w));

  color = mix(color, vec3(0.09, 0.135, 0.29) * (1.0 + swell * 0.12), uMood.x * 0.85 * (1.0 - salt));

  // The water pales towards the shore and ends in one soft edge of foam, uneven
  // and lapping in and out.
  float shore = 1.0 - smoothstep(0.5, 0.74, cover);
  float lap = 0.5 + 0.5 * sin(uPhase.w + p.x * 0.8 + p.y * 0.6);
  float uneven = texture2D(uNoise, p * 0.31 + driftA * 0.03).r - 0.5;
  color = mix(color, uShallow * 1.12, smoothstep(0.05, 0.75, shore) * 0.4);
  float posts = smoothstep(0.08, 0.45, field.a);
  float foam = smoothstep(0.62 + uneven * 0.55 - lap * 0.1, 0.98, shore) * 0.72 + posts * 0.5 + wake * 0.4;
  float surf = 0.0;
  if (salt > 0.0) {
    // The sea on the beach: a wide broken line of foam where it ends, and the next wave behind it, both torn by the same lace.
    float lace = texture2D(uWaves, p * 0.21 + driftB * 0.02).b * 0.6 + texture2D(uNoise, p * 0.47 - driftA * 0.03).r * 0.4;
    float sway = (texture2D(uNoise, p * 0.083 + 0.2).r - 0.5) * 1.5;
    float out1 = (cover - 0.47) * 2.4;
    float first = smoothstep(-0.02, 0.05, out1) * smoothstep(1.15 + sway * 0.8, 0.3, out1) * smoothstep(0.42, 0.53, lace + 0.2 - out1 * 0.27);
    float wave2 = off - 1.75 - sway * 0.9 - wash * 0.3;
    float second = smoothstep(0.34, 0.02, abs(wave2)) * smoothstep(0.47, 0.6, lace + 0.1 * wash) * smoothstep(0.35, 0.62, texture2D(uNoise, p.yx * 0.061 + 0.6).r + 0.08);
    surf = max(first, second * 0.7);
    // Behind a ship: churned water, and two soft arms that spread and thin out.
    for (int n = 0; n < 2; n++) {
      vec2 d = p - uWakes[n].xy;
      float astern = -dot(d, uWakes[n].zw);
      if (astern < -2.4 || astern > 13.0) continue;
      float beside = abs(dot(d, vec2(-uWakes[n].w, uWakes[n].z)));
      float arm = smoothstep(0.35 + max(astern, 0.0) * 0.05, 0.0, abs(beside - 0.5 - max(astern + 1.6, 0.0) * 0.2 + (lace - 0.5) * 0.5)) * smoothstep(-2.4, -1.0, astern) * smoothstep(12.0, 1.0, astern);
      float churn = smoothstep(0.75, 0.1, beside) * smoothstep(0.9, 2.2, astern) * smoothstep(9.0, 2.0, astern);
      surf = max(surf, max(arm * 0.6, churn) * smoothstep(0.42, 0.7, lace + 0.1));
    }
    surf *= smoothstep(0.08, 0.6, salt) * (1.0 - 0.45 * uFlow.w);
    foam *= 1.0 - salt;
  }
  color = mix(color, uFoam, clamp(foam, 0.0, 1.0));
  if (uRain.x > 0.0) {
    float rings = rainRings(p * 1.7, uRain.y, 0.0) + rainRings(p * 1.7 + 0.5, uRain.y + 0.37, 9.0);
    color = mix(color, uFoam, clamp(rings, 0.0, 1.0) * 0.55);
  }

  // The sky mirrored in it: more of it where the ripples tip the surface
  // towards the camera, greyer and duller in the rain.
  vec3 n = normalize(vec3(-tilt.x, 1.0, -tilt.y));
  vec3 toEye = vec3(0.57735);
  float facing = dot(n, toEye);
  float fresnel = 0.1 + 0.5 * pow(1.0 - facing, 2.0);
  // In the evening that sky is the blue one behind us, not the bright one round the sun.
  color = mix(color, mix(uSkyTint, vec3(0.2, 0.2, 0.42), uMood.x * 0.85), fresnel * inside * (1.0 - 0.35 * depth * (1.0 - river)));

  color = mix(color, uFoam, surf);
  // Wet sand darkens just before the water starts.
  vec3 sand = uSand * (1.0 - 0.16 * smoothstep(0.36, 0.46, cover));
  // Nothing lies under the open sea, so there the water itself is all there is.
  // In a mouth the water stays thick up to its bank: only a real beach is that clear.
  float waterAlpha = inside * mix(mix(0.72, 0.95, smoothstep(0.0, 0.6, depth + field.r * 0.4)), mix(0.35, 1.0, smoothstep(0.0, 2.4, off + (fineLight - 0.5) * 1.6)), salt * salt * salt * salt);
  vec3 lit = mix(sand, color, inside) * uLight;

  // Light off the water: the sun's glitter where the ripples catch it, and
  // when the sun is low before the camera (or the moon is out) a path of
  // sparkles across the water towards it. Not dimmed by the hour: it is the light.
  vec3 r = reflect(-toEye, n);
  float spec = pow(max(dot(r, uSun.xyz), 0.0), 90.0) * 1.6 + pow(max(dot(r, uSun.xyz), 0.0), 9.0) * 0.12;
  float across = gl_FragCoord.x / uScreen.x - uSheen.z;
  float path = exp(-across * across * 28.0) * uSheen.y;
  float sparkle = smoothstep(0.5, 1.0, glint + swell * 0.2);
  // A low sun or the moon also warms (or silvers) the whole surface a little, more where it glitters.
  float broad = uSheen.y * 0.1 * (0.35 + sparkle * 1.2);
  vec3 shine = uSunColor * (spec * uSun.w + glint * uSun.w * 0.35 + path * (0.1 + sparkle * uSheen.w) + broad) * (1.0 - uSheen.x);
  lit += shine * inside * (1.0 - 0.8 * uMood.x);
  if (uMood.x > 0.0) {
    // The low sun on the water: a broad path of light over the sea, broken into short soft streaks where a wave turns
    // its face that way; gold along the middle, rose towards its edges, and a stray glint far outside.
    vec2 flat2 = vec2(p.x - p.y, p.x + p.y);
    float faces = texture2D(uWaves, vec2(flat2.x * 0.075 + uTide.x, flat2.y * 0.13 - uTide.y)).b * 0.5
      + texture2D(uWaves, vec2(flat2.x * 0.17 - uTide.z, flat2.y * 0.31 + uTide.x)).b * 0.5;
    // Thicker here and thinner there, so it lies in patches and not in rows.
    faces += (broadLight - 0.5) * 0.3 + (fineLight - 0.5) * 0.12;
    float aside = gl_FragCoord.x / uScreen.x - 0.7;
    float lane = exp(-aside * aside * 7.0) * mix(0.45, 1.0, salt);
    float caught = smoothstep(0.57 - 0.13 * lane, 0.75 - 0.12 * lane, faces);
    vec3 warm = mix(vec3(0.72, 0.29, 0.29), vec3(1.0, 0.6, 0.25), lane);
    lit = mix(lit, warm, uMood.x * inside * min(1.0, caught * (0.3 + 0.62 * lane) + lane * lane * 0.1));
  }

  if (salt * uBeam.z > 0.0) {
    // The lighthouse's beam sweeping over the sea.
    vec2 from = vTile - vec2(${LAMP.x.toFixed(1)}, ${LAMP.z.toFixed(1)});
    float along = dot(from, uBeam.xy);
    float side = dot(from, vec2(-uBeam.y, uBeam.x)) / (1.0 + max(along, 0.0) * 0.17);
    lit += vec3(1.0, 0.82, 0.5) * uBeam.z * inside * smoothstep(0.0, 5.0, along) * (1.0 - smoothstep(16.0, 44.0, along)) * exp(-side * side * 1.6) * (0.2 + 0.5 * sparkle + swell * 0.05);
  }
  gl_FragColor = vec4(lit, max(waterAlpha, max(foam, surf) * inside));
  // On wild land the pond and its beach are muted like the ground around them.
  gl_FragColor.rgb = mix(wildShade(gl_FragColor.rgb, vTile), gl_FragColor.rgb, salt);
  if (salt > 0.0) {
    // Cloud shadows wander over the sea as over the land, and far off in the north it melts into the sky.
    if (uCloud.w > 0.0) {
      vec2 c = vTile + uCloud.xy;
      float cloud = texture2D(uNoise, c * 0.021).r * 0.7 + texture2D(uNoise, c * 0.053 + 0.37).r * 0.3;
      gl_FragColor.rgb *= 1.0 - 0.6 * uCloud.w * smoothstep(uCloud.z, uCloud.z + 0.14, cloud) * salt;
    }
    gl_FragColor.rgb = mix(gl_FragColor.rgb, skyBehind(), smoothstep(16.0, 40.0, -vTile.y - max(0.0, vTile.x - 60.0) * 0.6) * salt);
  }
  if (uFog.x > 0.0) gl_FragColor.rgb = mix(gl_FragColor.rgb, uMistColor, min(0.94, seaFogAt(uNoise, vec3(vTile.x, 0.0, vTile.y)) * (0.95 + salt * 0.25)));
  #include <colorspace_fragment>
}`;

/** What the water mirrors and how it shines, set each frame from the sky (see sky.ts). */
export interface WaterLight {
  /** Colour of the sky over it. */
  sky: THREE.Color;
  /** Towards the sun by day, the moon by night (unit length). */
  toLight: THREE.Vector3;
  /** Colour of that light. */
  lightColor: THREE.Color;
  /** How strong its glitter is, 0 to about 1. */
  glitter: number;
  /** How strong the path of sparkles towards a low sun or the moon is, 0 to 1, and where across the screen (0 to 1). */
  path: number;
  pathAt: number;
  /** How much the rain dulls the water, 0 to 1. */
  dull: number;
  /** How dark it is, 0 (day) to 1 (night). */
  night: number;
}

const CHUNK_SIZE = 12;
const CHUNKS_X = (FIELD_W - 1) / CHUNK_SIZE;
const CHUNKS_Y = (FIELD_H - 1) / CHUNK_SIZE;
const CHUNK_COUNT = CHUNKS_X * CHUNKS_Y;
const MAX_WATER_TILES = (FIELD_W - 1) * (FIELD_H - 1);
const FRESHEN_WEIGHTS = (() => {
  const R = 7;
  const out = new Float32Array((2 * R) * (2 * R));
  let k = 0;
  for (let dy = -R; dy < R; dy++) for (let dx = -R; dx < R; dx++) out[k++] = 1 / (4 + dx * dx + dy * dy);
  return out;
})();

/**
 * The surface of every pond and the river: one mesh over the water tiles, one
 * material, one draw call. Rebuilds only the affected 12×12 chunk(s) and field
 * texture corners when water changes; zero per-frame allocations.
 */
export class Water {
  private mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;
  private fieldData = new Uint8Array(FIELD_W * FIELD_H * 4);
  private field: THREE.DataTexture;
  private seaData = new Uint8Array(FIELD_W * FIELD_H * 4);
  private sea: THREE.DataTexture;
  private tide = new THREE.Vector4();
  private blow = new THREE.Vector2();
  private phase = new THREE.Vector4();
  /** How hard it is raining on the ponds (0 to 1), and the rings' own clock. */
  private rain = new THREE.Vector2();
  private flow = new THREE.Vector4();
  private sun = new THREE.Vector4(0, 1, 0, 0);
  private sheen = new THREE.Vector4();
  private screen = new THREE.Vector2(1, 1);
  private uniforms: Record<string, THREE.IUniform>;
  /** The maps the surface was last built for, for incremental dirty-box updates. */
  private wetMap = new Uint8Array(MAX_WATER_TILES);
  private riverMap = new Uint8Array(MAX_WATER_TILES);
  private postsMap = new Uint8Array(MAX_WATER_TILES);
  private lastShores = '';
  /** Whether there is a sea, which goes on past the field (see `packGeometry`). */
  private hasSea = false;
  /** The sea's tiles, and tiles inland of its drawn shore at every corner of the field. */
  private seaTiles = new Uint8Array(MAX_WATER_TILES);
  /** Tiles of fresh water at the mouths, whose banks belong to the drawn shore. */
  private mouthTiles = new Uint8Array(MAX_WATER_TILES);
  private shoreAt = new Float32Array(FIELD_W * FIELD_H);
  /** Cached quads per 12×12 chunk (each quad = 4 vertices × 3 floats = 12 floats). */
  private chunkVerts: (Float32Array | null)[] = new Array(CHUNK_COUNT).fill(null);
  private chunkQuads = new Int32Array(CHUNK_COUNT);
  /** Pre-allocated buffers for the single merged mesh geometry. */
  private posBuffer = new Float32Array((MAX_WATER_TILES + 3) * 12);
  private idxBuffer = new Uint32Array((MAX_WATER_TILES + 3) * 6);
  private posAttr: THREE.BufferAttribute;
  private idxAttr: THREE.BufferAttribute;
  /** What the outline of the water is drawn from (see `drawnCover`). */
  readonly shore: Record<'uField' | 'uNoise', THREE.IUniform>;
  /** Number of 12×12 chunks rebuilt on the last call that changed geometry. */
  lastRebuiltChunks = 0;

  constructor(scene: THREE.Scene, wild: WildLand, atmosphere: Atmosphere, beam: THREE.Vector3, wakes: THREE.Vector4[]) {
    this.sea = new THREE.DataTexture(this.seaData, FIELD_W, FIELD_H, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.sea.magFilter = this.sea.minFilter = THREE.LinearFilter;
    this.sea.wrapS = this.sea.wrapT = THREE.ClampToEdgeWrapping;
    const air = atmosphere.uniforms;
    this.field = new THREE.DataTexture(this.fieldData, FIELD_W, FIELD_H, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.field.magFilter = this.field.minFilter = THREE.LinearFilter;
    this.field.wrapS = this.field.wrapT = THREE.ClampToEdgeWrapping;
    this.uniforms = {
      uField: { value: this.field },
      uSea: { value: this.sea },
      uTide: { value: this.tide },
      uBlow: { value: this.blow },
      uBeam: { value: beam },
      uWakes: { value: wakes },
      uReef: { value: new THREE.Color(0x86d6cc) },
      uShelf: { value: new THREE.Color(0x5fb4cc) },
      uOcean: { value: new THREE.Color(0x3581b2) },
      uCloud: air.uCloud,
      uSkyLow: air.uSkyLow,
      uSkyTop: air.uSkyTop,
      uSkyScreen: air.uSkyScreen,
      uFog: air.uFog,
      uClear: air.uClear,
      uMistColor: air.uMistColor,
      uMood: air.uMood,
      uPhase: { value: this.phase },
      uShallow: { value: new THREE.Color(0x8cc4cf) },
      uDeep: { value: new THREE.Color(0x4f98b8) },
      uFoam: { value: new THREE.Color(0xf4fbff) },
      uSand: { value: new THREE.Color(0xdccfa8) },
      // The pond is not lit like the rest; it takes the light of the hour from this.
      uLight: { value: atmosphere.unlit },
      uRain: { value: this.rain },
      uFlow: { value: this.flow },
      uSkyTint: { value: new THREE.Color(0xdcefff) },
      uSun: { value: this.sun },
      uSunColor: { value: new THREE.Color(1, 1, 1) },
      uSheen: { value: this.sheen },
      uScreen: { value: this.screen },
      uNoise: { value: noiseTexture() },
      uWaves: { value: waveTexture() },
      ...wild.uniforms,
    };
    this.shore = { uField: this.uniforms.uField!, uNoise: this.uniforms.uNoise! };
    this.material = new THREE.ShaderMaterial({
      vertexShader: WATER_VERTEX,
      fragmentShader: WATER_FRAGMENT,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
    });
    const geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.posBuffer, 3);
    this.idxAttr = new THREE.BufferAttribute(this.idxBuffer, 1);
    geometry.setAttribute('position', this.posAttr);
    geometry.setIndex(this.idxAttr);
    geometry.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /**
   * Rebuilds the surface for a map, updating only the field texture corners and
   * 12×12 chunks affected by changes since the previous call. `water` is 1 on
   * every tile of water (ponds, river, filled canals, dug fish ponds, the sea),
   * `river` 1 on the river's tiles, `posts` 1 where something stands in the
   * water or on its bank (jetty/bridge posts, canal crossings, rocks) and TREE_ROOTS where a tree stands by it, and
   * `shores` is the sea and the water past the map's edges.
   */
  rebuild(water: Uint8Array, river: Uint8Array, posts: Uint8Array, shores: Shores): void {
    const w = FIELD_W - 1;
    const h = FIELD_H - 1;
    const m = WATER_MARGIN;
    const clampTile = (x: number, y: number): number =>
      Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x));
    const wet = (x: number, y: number): number => this.wetMap[clampTile(x, y)]!;
    const tree = (x: number, y: number): boolean => (this.postsMap[clampTile(x, y)]! & TREE_ROOTS) !== 0;

    // The sea and the scenery only change on village load. Edits to canals still update just nearby chunks.
    const full = shores.key !== this.lastShores;
    if (full) this.chartSea(shores);
    let minX = w;
    let maxX = -1;
    let minY = h;
    let maxY = -1;
    let wetChanged = false;
    for (let y = full ? 0 : m; y < (full ? h : m + MAP_H); y++) {
      for (let x = full ? 0 : m; x < (full ? w : m + MAP_W); x++) {
        const g = y * w + x;
        const inside = x >= m && y >= m && x < m + MAP_W && y < m + MAP_H;
        const t = tileIndex(x - m, y - m);
        const beyond = inside ? 0 : shores.tile(x - m, y - m);
        const waterHere = inside ? water[t]! : beyond & WET;
        const flow = inside ? river[t]! : beyond & RIVER ? 1 : 0;
        const post = inside ? posts[t]! : beyond & POST ? 1 : 0;
        const wDiff = this.wetMap[g] !== waterHere;
        if (!full && !wDiff && this.riverMap[g] === flow && this.postsMap[g] === post) continue;
        if (wDiff) wetChanged = true;
        this.wetMap[g] = waterHere;
        this.riverMap[g] = flow;
        this.postsMap[g] = post;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) return;
    this.lastShores = shores.key;
    if (full && this.hasSea) this.freshen();

    if (maxX >= 0) {
      // Update only corners within the 3-tile depth kernel of the dirty box.
      const ci0 = Math.max(0, minX - 3);
      const ci1 = Math.min(FIELD_W - 1, maxX + 4);
      const cj0 = Math.max(0, minY - 3);
      const cj1 = Math.min(FIELD_H - 1, maxY + 4);
      const data = this.fieldData;
      const wetMap = this.wetMap;
      const riverMap = this.riverMap;
      const postsMap = this.postsMap;
      // 2D prefix sum over wetMap (padded by 3 tiles on each side via clamped reads)
      // computes the exact 6×6 depth sum `wide` in O(1) instead of 36 closure calls per corner.
      const padW = w + 6;
      const padH = h + 6;
      const psStride = padW + 1;
      const wetPS = this.wetPrefix ?? (this.wetPrefix = new Int32Array((padW + 1) * (padH + 1)));
      for (let py = 0; py < padH; py++) {
        const sy = py < 3 ? 0 : py >= h + 3 ? h - 1 : py - 3;
        const srcRow = sy * w;
        const dstRow = (py + 1) * psStride;
        const prevRow = py * psStride;
        let rowSum = 0;
        for (let px = 0; px < padW; px++) {
          const sx = px < 3 ? 0 : px >= w + 3 ? w - 1 : px - 3;
          rowSum += wetMap[srcRow + sx]!;
          wetPS[dstRow + px + 1] = wetPS[prevRow + px + 1]! + rowSum;
        }
      }
      for (let j = cj0; j <= cj1; j++) {
        const y0 = j > 0 ? j - 1 : 0;
        const y1 = j < h ? j : h - 1;
        const r0 = y0 * w;
        const r1 = y1 * w;
        const psTop = j * psStride;
        const psBot = (j + 6) * psStride;
        const fieldRow = j * FIELD_W;
        for (let i = ci0; i <= ci1; i++) {
          const wide = wetPS[psBot + i + 6]! - wetPS[psTop + i + 6]! - wetPS[psBot + i]! + wetPS[psTop + i]!;
          const x0 = i > 0 ? i - 1 : 0;
          const x1 = i < w ? i : w - 1;
          const k00 = r0 + x0, k10 = r0 + x1, k01 = r1 + x0, k11 = r1 + x1;
          const stands = (postsMap[k00]! & 1) + (postsMap[k10]! & 1) + (postsMap[k01]! & 1) + (postsMap[k11]! & 1);
          const flowing = riverMap[k00]! | riverMap[k10]! | riverMap[k01]! | riverMap[k11]!;
          const o = (fieldRow + i) * 4;
          let share = bankShare(i, j, wet, tree);
          // The sea ends where its shore is drawn: one curve, not the tiles' own edge. Ponds and rivers keep theirs.
          if (this.hasSea && this.shoreAt[fieldRow + i]! < 3) {
            const drawn = Math.min(1, Math.max(0, 0.5 - this.shoreAt[fieldRow + i]! * 0.5));
            share = this.nearSea(i, j) ? drawn : Math.max(share, drawn);
          }
          data[o] = Math.round(share * 255);
          data[o + 1] = Math.round((wide / 36) * 255);
          data[o + 2] = flowing ? 255 : 0;
          data[o + 3] = Math.round((stands / 4) * 255);
        }
      }
      this.field.needsUpdate = true;
    }

    if (!wetChanged) {
      this.lastRebuiltChunks = 0;
      return;
    }

    // Rebuild quads only for 12×12 chunks overlapping the 1-tile-padded dirty box.
    const cx0 = Math.max(0, Math.floor((minX - 1) / CHUNK_SIZE));
    const cx1 = Math.min(CHUNKS_X - 1, Math.floor((maxX + 1) / CHUNK_SIZE));
    const cy0 = Math.max(0, Math.floor((minY - 1) / CHUNK_SIZE));
    const cy1 = Math.min(CHUNKS_Y - 1, Math.floor((maxY + 1) / CHUNK_SIZE));
    let rebuilt = 0;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        this.rebuildChunk(cx, cy, wet);
        rebuilt++;
      }
    }
    this.lastRebuiltChunks = rebuilt;
    this.packGeometry();
  }

  /** Works out how far each corner lies from the shore, where the water is the sea, and which way the river runs. */
  private chartSea(shores: Shores): void {
    const w = FIELD_W - 1;
    const h = FIELD_H - 1;
    const m = WATER_MARGIN;
    this.hasSea = false;
    this.seaTiles.fill(0);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        this.mouthTiles[y * w + x] = shores.joins(x - m, y - m) ? 1 : 0;
        if (!(shores.tile(x - m, y - m) & SEA)) continue;
        this.seaTiles[y * w + x] = 1;
        this.hasSea = true;
      }
    }
    const dir = { x: 0, y: 1 };
    const data = this.seaData;
    for (let j = 0; j < FIELD_H; j++) {
      shores.flow(j - m, dir);
      for (let i = 0; i < FIELD_W; i++) {
        const o = (j * FIELD_W + i) * 4;
        const inland = this.hasSea ? shores.inland(i - m, j - m) : 99;
        this.shoreAt[j * FIELD_W + i] = inland;
        data[o] = Math.round((Math.min(SEA_DEEP, Math.max(0, 0.5 - inland)) / SEA_DEEP) * 255);
        data[o + 1] = Math.round((dir.x * 0.5 + 0.5) * 255);
        data[o + 2] = Math.round((dir.y * 0.5 + 0.5) * 255);
        // The sea begins a little inland of the first wave, so its beach is the sea's too.
        // Up a brook it gives way to fresh water over a few tiles.
        data[o + 3] = Math.round(255 * Math.min(1, Math.max(0, (6 - inland) / 3.2)));
      }
    }
    this.sea.needsUpdate = true;
  }

  private wetPrefix: Int32Array | null = null;
  private freshPrefix: Int32Array | null = null;

  /** Where a brook or the river comes in, its water turns to sea over a few tiles, not at the edge of one. */
  private freshen(): void {
    const w = FIELD_W - 1;
    const h = FIELD_H - 1;
    const R = 7;
    const wetMap = this.wetMap;
    const seaTiles = this.seaTiles;
    const psW = w + 1;
    const freshPS = this.freshPrefix ?? (this.freshPrefix = new Int32Array(psW * (h + 1)));
    for (let y = 0; y < h; y++) {
      const row = y * w;
      const dst = (y + 1) * psW;
      const prev = y * psW;
      let s = 0;
      for (let x = 0; x < w; x++) {
        if (wetMap[row + x] && !seaTiles[row + x]) s++;
        freshPS[dst + x + 1] = freshPS[prev + x + 1]! + s;
      }
    }
    const weights = FRESHEN_WEIGHTS;
    const shoreAt = this.shoreAt;
    const seaData = this.seaData;
    for (let j = R; j < FIELD_H - R; j++) {
      const jy0 = j - R;
      const jy1 = Math.min(h, j + R);
      const psTop = jy0 * psW;
      const psBot = jy1 * psW;
      const fRow = j * FIELD_W;
      for (let i = R; i < FIELD_W - R; i++) {
        const sh = shoreAt[fRow + i]!;
        if (sh > 9 || sh < -7) continue;
        const ix0 = i - R;
        const ix1 = Math.min(w, i + R);
        // O(1) prefix-sum check: skip the 14×14 kernel completely when no fresh water lies within R tiles.
        if (freshPS[psBot + ix1]! - freshPS[psTop + ix1]! - freshPS[psBot + ix0]! + freshPS[psTop + ix0]! === 0) continue;
        let fresh = 0;
        let sea = 0;
        let wi = 0;
        for (let dy = -R; dy < R; dy++) {
          const row = Math.min(h - 1, j + dy) * w;
          for (let dx = -R; dx < R; dx++) {
            const k = row + Math.min(w - 1, i + dx);
            const near = weights[wi++]!;
            if (seaTiles[k]) sea += near;
            else if (wetMap[k]) fresh += near;
          }
        }
        if (fresh === 0) continue;
        const o = (fRow + i) * 4 + 3;
        const t = Math.min(1, Math.max(0, (sea / (sea + fresh) - 0.1) / 0.75));
        seaData[o] = Math.round(seaData[o]! * t * t * (3 - 2 * t));
      }
    }
    this.sea.needsUpdate = true;
  }

  /** True where the water round a corner is all the sea's, or a mouth's that the drawn shore follows too. */
  private nearSea(i: number, j: number): boolean {
    const w = FIELD_W - 1;
    for (let y = Math.max(0, j - 2); y < Math.min(FIELD_H - 1, j + 2); y++) {
      for (let x = Math.max(0, i - 2); x < Math.min(w, i + 2); x++) {
        const k = y * w + x;
        if (this.wetMap[k] && !this.seaTiles[k] && !this.mouthTiles[k]) return false;
      }
    }
    return true;
  }

  private rebuildChunk(cx: number, cy: number, wet: (x: number, y: number) => number): void {
    const ci = cy * CHUNKS_X + cx;
    const x0 = cx * CHUNK_SIZE;
    const y0 = cy * CHUNK_SIZE;
    let q = 0;
    let verts = this.chunkVerts[ci];
    // All water, as most of the sea is: one large quad does.
    let all = true;
    for (let y = y0; y < y0 + CHUNK_SIZE && all; y++) for (let x = x0; x < x0 + CHUNK_SIZE; x++) if (!wet(x, y)) all = false;
    if (all) {
      // It reaches a hair over its neighbours' edges: their corners do not all lie on its own, and nothing may show between.
      const lap = 0.02;
      const [a, b, c, d] = [x0 - WATER_MARGIN - lap, y0 - WATER_MARGIN - lap, x0 - WATER_MARGIN + CHUNK_SIZE + lap, y0 - WATER_MARGIN + CHUNK_SIZE + lap];
      if (!verts) this.chunkVerts[ci] = verts = new Float32Array(CHUNK_SIZE * CHUNK_SIZE * 12);
      verts.set([a, WATER_Y, b, c, WATER_Y, b, c, WATER_Y, d, a, WATER_Y, d]);
      this.chunkQuads[ci] = 1;
      return;
    }
    for (let y = y0; y < y0 + CHUNK_SIZE; y++) {
      for (let x = x0; x < x0 + CHUNK_SIZE; x++) {
        let touches = false;
        for (let dy = -1; dy <= 1 && !touches; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (wet(x + dx, y + dy)) {
              touches = true;
              break;
            }
          }
        }
        // The drawn shore of the sea may cut the corner of a step in the tiles.
        if (!touches && this.hasSea && this.shoreAt[y * FIELD_W + x]! < 1.6) touches = true;
        if (!touches) continue;
        if (!verts) {
          verts = new Float32Array(CHUNK_SIZE * CHUNK_SIZE * 12);
          this.chunkVerts[ci] = verts;
        }
        const o = q * 12;
        verts[o] = x - WATER_MARGIN; verts[o + 1] = WATER_Y; verts[o + 2] = y - WATER_MARGIN;
        verts[o + 3] = x - WATER_MARGIN + 1; verts[o + 4] = WATER_Y; verts[o + 5] = y - WATER_MARGIN;
        verts[o + 6] = x - WATER_MARGIN + 1; verts[o + 7] = WATER_Y; verts[o + 8] = y - WATER_MARGIN + 1;
        verts[o + 9] = x - WATER_MARGIN; verts[o + 10] = WATER_Y; verts[o + 11] = y - WATER_MARGIN + 1;
        q++;
      }
    }
    this.chunkQuads[ci] = q;
  }

  private packGeometry(): void {
    const pos = this.posBuffer;
    const idx = this.idxBuffer;
    let vCount = 0;
    let iCount = 0;
    const put = (verts: ArrayLike<number>, q: number): void => {
      pos.set(verts, vCount * 3);
      for (let k = 0; k < q; k++) {
        const v = vCount + k * 4;
        idx[iCount++] = v;
        idx[iCount++] = v + 2;
        idx[iCount++] = v + 1;
        idx[iCount++] = v;
        idx[iCount++] = v + 3;
        idx[iCount++] = v + 2;
      }
      vCount += q * 4;
    };
    for (let c = 0; c < CHUNK_COUNT; c++) {
      const q = this.chunkQuads[c]!;
      if (q > 0) put(this.chunkVerts[c]!.subarray(0, q * 12), q);
    }
    if (this.hasSea) {
      // The sea goes on past the field, north, east and south of it.
      const m = WATER_MARGIN;
      const far = MAP_W + SEA_REACH;
      for (const [x0, z0, x1, z1] of [[MAP_W + m, -m, far, MAP_H + m], [MAP_W, -SEA_REACH, far, -m], [MAP_W, MAP_H + m, far, MAP_H + SEA_REACH]] as const) {
        put([x0, WATER_Y, z0, x1, WATER_Y, z0, x1, WATER_Y, z1, x0, WATER_Y, z1], 1);
      }
    }
    this.posAttr.clearUpdateRanges();
    this.idxAttr.clearUpdateRanges();
    if (vCount > 0) {
      this.posAttr.addUpdateRange(0, vCount * 3);
      this.idxAttr.addUpdateRange(0, iCount);
    }
    this.posAttr.needsUpdate = true;
    this.idxAttr.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, iCount);
    this.mesh.visible = iCount > 0;
  }

  /** The size of the drawing buffer in pixels, for the path of light across the screen. */
  setScreen(width: number, height: number): void {
    this.screen.set(Math.max(1, width), Math.max(1, height));
  }

  /**
   * Moves the waves and the current on, and lights the water for the hour and
   * the weather. The phases wrap, so they stay exact however long the game
   * runs. `rain` and `wind` from 0 to 1; `windX` and `windZ` the wind along the map in tiles per second.
   */
  update(time: number, dt: number, rain: number, wind: number, windX: number, windZ: number, light: WaterLight): void {
    this.phase.set((time * 0.55) % TAU, (time * 0.4) % TAU, (time * 0.27) % TAU, (time * 1.1) % TAU);
    // The noise repeats every whole number, so the swell can roll in for ever without a jump.
    this.tide.set((time * 0.011) % 1, (time * 0.0023) % 1, (time * 0.017 + 0.4) % 1, Math.min(0.32, 0.65 * Math.max(0, wind - 0.38)));
    // Slowly: a crest runs about its own length while it lasts. Wrapped far beyond what one stands for.
    this.blow.x = (this.blow.x + windX * dt * 0.35) % 4096;
    this.blow.y = (this.blow.y + windZ * dt * 0.35) % 4096;
    this.rain.set(rain * 0.9, time % 1000);
    // The current's clock runs over four seconds; the second copy half a beat behind.
    const beat = (time % 4) / 4;
    this.flow.y = beat * 4;
    this.flow.z = ((beat + 0.5) % 1) * 4;
    (this.uniforms.uSkyTint!.value as THREE.Color).copy(light.sky);
    (this.uniforms.uSunColor!.value as THREE.Color).copy(light.lightColor);
    this.sun.set(light.toLight.x, light.toLight.y, light.toLight.z, light.glitter);
    this.sheen.set(light.dull, light.path, light.pathAt, 1.1 - light.dull);
    this.flow.w = light.night;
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
  /** Smoke: how thick it is at its thickest (0 to 1), or 0 for a solid speck. It spreads and thins instead of shrinking. */
  private soft = new Float32Array(MAX_PARTICLES);
  /** Per speck, how thick its smoke is now, or 0 to draw the round dot. */
  private haze = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PARTICLES), 1).setUsage(THREE.DynamicDrawUsage);
  /** The wind, along the map (tiles per second). */
  private windX = 0;
  private windZ = 0;
  readonly material: THREE.MeshBasicMaterial;
  /** Camera rotation as a 3x3 matrix, so each speck can be written without any maths objects. */
  private facing = new Float32Array(9);

  constructor(scene: THREE.Scene, cameraQuaternion: THREE.Quaternion) {
    const material = new THREE.MeshBasicMaterial({ map: dotTexture(), transparent: true, depthWrite: false });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aHaze;\nvarying float vHaze;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHaze = aHaze;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vHaze;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          if (vHaze > 0.0) {
            float edge = max(0.0, 1.0 - 2.0 * length(vMapUv - 0.5));
            diffuseColor.a = vHaze * edge * edge * (3.0 - 2.0 * edge);
          }`);
    };
    this.material = material;
    const quad = new THREE.PlaneGeometry(1, 1);
    quad.setAttribute('aHaze', this.haze);
    this.mesh = new THREE.InstancedMesh(quad, material, MAX_PARTICLES);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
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

  /** Removes every live particle without allocating. */
  clear(): void {
    this.alive = 0;
    this.colorDirty = false;
    this.mesh.count = 0;
  }

  /** The wind that carries leaves and smoke, along the map in tiles per second. */
  setWind(x: number, z: number): void {
    this.windX = x;
    this.windZ = z;
  }

  /**
   * `carry`: how much the wind takes it along (0 to 1). `tumble`: turns per
   * second for a flat thing (a leaf) that flips over as it falls, else 0.
   * `soft`: how thick a puff of smoke is (0 to 1), or 0 for a solid speck.
   */
  spawn(
    x: number, y: number, z: number, vx: number, vy: number, vz: number,
    life: number, size: number, weight: number, drag: number, color: THREE.Color, carry = 0, tumble = 0, soft = 0,
  ): void {
    if (this.alive >= MAX_PARTICLES) return;
    const i = this.alive++;
    this.x[i] = x; this.y[i] = y; this.z[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0; this.life[i] = life; this.size[i] = size; this.weight[i] = weight; this.drag[i] = drag;
    this.carry[i] = carry; this.tumble[i] = tumble; this.soft[i] = soft;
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
    const haze = this.haze.array as Float32Array;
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
          this.carry[i] = this.carry[last]!; this.tumble[i] = this.tumble[last]!; this.soft[i] = this.soft[last]!;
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
      const soft = this.soft[i]!;
      let s = this.size[i]! * Math.min(1, t * 8) * (t < 0.5 ? 1 : 1 - (t - 0.5) * 2);
      if (soft > 0) {
        // Smoke spreads as it rises, and thins out to nothing.
        s = this.size[i]! * (0.4 + 0.9 * t);
        haze[i] = Math.max(0.001, soft * Math.min(1, t * 7) * (1 - t));
      } else {
        haze[i] = 0;
      }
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
    uploadFirst(this.haze, this.alive, 1);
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
  private mesh: THREE.InstancedMesh | null = null;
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

  constructor(private scene: THREE.Scene, cameraQuaternion: THREE.Quaternion) {
    const e = new THREE.Matrix4().makeRotationFromQuaternion(cameraQuaternion).elements;
    this.facing.set([e[0]!, e[1]!, e[2]!, e[4]!, e[5]!, e[6]!, e[8]!, e[9]!, e[10]!]);
  }

  private ensureMesh(): THREE.InstancedMesh {
    if (!this.mesh) {
      const material = new THREE.MeshBasicMaterial({
        map: heartTexture(), transparent: true, depthTest: false, depthWrite: false,
      });
      const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, MAX_HEARTS);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = 22;
      mesh.count = 0;
      mesh.visible = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(mesh);
      this.mesh = mesh;
    }
    return this.mesh;
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number): void {
    if (this.alive >= MAX_HEARTS) return;
    this.ensureMesh();
    const i = this.alive++;
    this.x[i] = x; this.y[i] = y; this.z[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0; this.life[i] = life; this.size[i] = size;
  }

  update(dt: number): void {
    const mesh = this.mesh;
    if (!mesh) return;
    if (this.alive === 0) {
      mesh.count = 0;
      mesh.visible = false;
      return;
    }
    const matrices = mesh.instanceMatrix.array as Float32Array;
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
    mesh.count = this.alive;
    mesh.visible = this.alive > 0;
    if (this.alive > 0) uploadFirst(mesh.instanceMatrix, this.alive, 16);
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
  private mesh: THREE.InstancedMesh | null = null;
  private alive = 0;
  private x = new Float32Array(MAX_RIPPLES);
  private z = new Float32Array(MAX_RIPPLES);
  private age = new Float32Array(MAX_RIPPLES);
  private life = new Float32Array(MAX_RIPPLES);
  private maxSize = new Float32Array(MAX_RIPPLES);

  constructor(private scene: THREE.Scene) {}

  private ensureMesh(): THREE.InstancedMesh {
    if (!this.mesh) {
      const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      const material = new THREE.MeshBasicMaterial({
        map: rippleTexture(), transparent: true, opacity: 0.72, depthWrite: false,
      });
      const mesh = new THREE.InstancedMesh(geometry, material, MAX_RIPPLES);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = 14;
      mesh.count = 0;
      mesh.visible = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(mesh);
      this.mesh = mesh;
    }
    return this.mesh;
  }

  spawn(x: number, z: number, life: number, maxSize: number, delay = 0): void {
    if (this.alive >= MAX_RIPPLES) return;
    this.ensureMesh();
    const i = this.alive++;
    this.x[i] = x; this.z[i] = z;
    this.age[i] = -delay; this.life[i] = life; this.maxSize[i] = maxSize;
  }

  update(dt: number): void {
    const mesh = this.mesh;
    if (!mesh) return;
    if (this.alive === 0) {
      mesh.count = 0;
      mesh.visible = false;
      return;
    }
    const matrices = mesh.instanceMatrix.array as Float32Array;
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
    mesh.count = this.alive;
    mesh.visible = this.alive > 0;
    if (this.alive > 0) uploadFirst(mesh.instanceMatrix, this.alive, 16);
  }
}
