// The light over the valley: the sun crossing the sky and the moon after it,
// the colour of the air through the day, clouds drifting over, rain-darkened
// ground, mist lying low in the morning, the land through the seasons (leaves and
// grass, frost and lying snow), lit windows after dark and the wind in
// everything that sways. All of it is uniforms in the materials that already
// draw the valley, so the weather costs no extra passes and no extra draws.
// Reads the sky the rules work out (src/sim/weather.ts); changes nothing.

import * as THREE from 'three';
import { noiseTexture } from './noise';
import { MAP_W, SEASON_BLEND, SUNRISE, SUNSET } from '../sim/defs';
import type { Sky } from '../sim/weather';
import type { WaterLight } from './effects';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

const tmpSky = new THREE.Color();
const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * The look of the air at points through the day (time of day, 0 midnight):
 * the colour and strength of the sun or moon, the sky and ground colours of the
 * ambient light, and the colour mist takes. In between, colours blend.
 */
interface Key {
  at: number;
  sun: number;
  sunPower: number;
  sky: number;
  ground: number;
  ambient: number;
  mist: number;
}

// Night is moonlit blue, but bright enough that the village reads at a glance.
const KEYS: readonly Key[] = [
  { at: 0.0, sun: 0xa8bfff, sunPower: 0.75, sky: 0x8eaaee, ground: 0x505a7c, ambient: 1.6, mist: 0x7f90b8 },
  { at: 0.2, sun: 0xa8bfff, sunPower: 0.75, sky: 0x8eaaee, ground: 0x505a7c, ambient: 1.6, mist: 0x7f90b8 },
  { at: 0.24, sun: 0xb9b2e6, sunPower: 0.0, sky: 0xb7aed6, ground: 0x6c6070, ambient: 1.55, mist: 0xd6d2dc },
  { at: 0.255, sun: 0xff9e6a, sunPower: 0.0, sky: 0xd6b8c8, ground: 0x8a7462, ambient: 1.65, mist: 0xe8e0dc },
  { at: 0.29, sun: 0xffd2a0, sunPower: 1.9, sky: 0xd8e0f0, ground: 0x988260, ambient: 1.9, mist: 0xeeebe6 },
  { at: 0.36, sun: 0xfff1d6, sunPower: 2.6, sky: 0xdcefff, ground: 0x9c8a5c, ambient: 2.1, mist: 0xeef2f2 },
  { at: 0.62, sun: 0xfff1d6, sunPower: 2.6, sky: 0xdcefff, ground: 0x9c8a5c, ambient: 2.1, mist: 0xeef2f2 },
  { at: 0.69, sun: 0xffd698, sunPower: 2.75, sky: 0xe6e8ea, ground: 0x94947c, ambient: 2.2, mist: 0xf6e2cc },
  { at: 0.745, sun: 0xffb06c, sunPower: 2.45, sky: 0xdacfe0, ground: 0x8c8c86, ambient: 2.6, mist: 0xeec4b8 },
  { at: 0.76, sun: 0xff8a60, sunPower: 0.0, sky: 0xc2b2e0, ground: 0x6e6a88, ambient: 1.85, mist: 0xb8a0b8 },
  { at: 0.775, sun: 0xa8bfff, sunPower: 0.0, sky: 0x9cabe2, ground: 0x555a7c, ambient: 1.65, mist: 0x8c98c0 },
  { at: 0.82, sun: 0xa8bfff, sunPower: 0.75, sky: 0x8eaaee, ground: 0x505a7c, ambient: 1.6, mist: 0x7f90b8 },
  { at: 1.0, sun: 0xa8bfff, sunPower: 0.75, sky: 0x8eaaee, ground: 0x505a7c, ambient: 1.6, mist: 0x7f90b8 },
];
/** The sky itself, behind the mountains: low over the peaks, and high up, at points through the day. */
const SKY_KEYS: readonly { at: number; low: number; top: number }[] = [
  { at: 0.0, low: 0x4a62a0, top: 0x22356c },
  { at: 0.2, low: 0x4a62a0, top: 0x22356c },
  { at: 0.25, low: 0xf4bfae, top: 0x8090c4 },
  { at: 0.29, low: 0xffe2c4, top: 0xa6cdf0 },
  { at: 0.37, low: 0xe2f3ff, top: 0x96d0f8 },
  { at: 0.62, low: 0xe2f3ff, top: 0x96d0f8 },
  { at: 0.69, low: 0xffe4ba, top: 0xa4cbee },
  { at: 0.745, low: 0xffb68a, top: 0xb893c8 },
  { at: 0.78, low: 0x9a7fb4, top: 0x4a5596 },
  { at: 0.83, low: 0x4a62a0, top: 0x22356c },
  { at: 1.0, low: 0x4a62a0, top: 0x22356c },
];
const SKY_COLORS = SKY_KEYS.map((k) => ({ low: new THREE.Color(k.low), top: new THREE.Color(k.top) }));
const KEY_COLORS = KEYS.map((k) => ({
  sun: new THREE.Color(k.sun), sky: new THREE.Color(k.sky), ground: new THREE.Color(k.ground), mist: new THREE.Color(k.mist),
}));

/** Overcast and rain grey the light towards these. */
const OVERCAST_SKY = new THREE.Color(0xb4bcc6);
const OVERCAST_GROUND = new THREE.Color(0x6f7068);
const STORM_TINT = new THREE.Color(0x8d97ab);
const WHITE = new THREE.Color(1, 1, 1);
/** The least time between two flashes of lightning (seconds): more than two a second is unpleasant, and unsafe for some people. */
const FLASH_GAP = 0.6;
/** Lightning, cold and bright. */
const FLASH = new THREE.Color(0xdde6ff);
/** Lit windows and lanterns. */
const WINDOW_LIGHT = new THREE.Color(0xffb04a);

/**
 * The colours of the land through the year, in the year's order (spring,
 * summer, autumn, winter): what green leaves and green grass turn towards
 * (keeping their lightness) and how far. `variety`: how much leaves differ
 * from tree to tree (autumn's reds and golds); `frost`: how much snow lies
 * all season, whatever the weather (fresh snow adds to it, up to 1).
 */
interface SeasonLook {
  leaf: number;
  leafMix: number;
  grass: number;
  grassMix: number;
  variety: number;
  frost: number;
}
const SEASON_LOOKS: readonly SeasonLook[] = [
  { leaf: 0x9be05a, leafMix: 0.35, grass: 0x9ee35e, grassMix: 0.25, variety: 0, frost: 0 },
  { leaf: 0x4f9a2c, leafMix: 0.25, grass: 0x6cb33e, grassMix: 0.18, variety: 0, frost: 0 },
  { leaf: 0xe89a2a, leafMix: 0.8, grass: 0xb3a164, grassMix: 0.42, variety: 1, frost: 0 },
  { leaf: 0x86a08e, leafMix: 0.88, grass: 0xb9ab88, grassMix: 0.8, variety: 0, frost: 0.5 },
];
const SEASON_COLORS = SEASON_LOOKS.map((l) => ({ leaf: new THREE.Color(l.leaf), grass: new THREE.Color(l.grass) }));
/**
 * Snow lying, as what it reflects (linear), faintly blue. The sun and the sky
 * light it like everything else, so shadows still fall on it. Below white
 * because full noon light is brighter than 1.
 */
const SNOW = new THREE.Color(0.66, 0.7, 0.77);

/** Height (tiles) above which the mountains are white, through the seasons (spring, summer, autumn, winter), and once fresh snow lies down to the valley. */
const SNOW_LINE: readonly number[] = [4.8, 5.8, 5, 1.6];
const SNOW_LINE_FRESH = -1.5;

/** The sun at noon, as the village was always lit: from (-0.45, 1, 0.55). */
const NOON_AZIMUTH = Math.atan2(0.55, -0.45);
const NOON_ELEVATION = Math.atan2(1, Math.hypot(0.45, 0.55));
/** How far the sun swings either side of noon, and how low it starts and ends the day. */
const SWING = 55 * DEG;
const LOW_ELEVATION = 7 * DEG;
/** The moon stands still: high, from the other side of the sky to the evening sun. */
const MOON_FROM = new THREE.Vector3(Math.cos(105 * DEG), Math.tan(52 * DEG), Math.sin(105 * DEG)).normalize();
/** Along the ground, the way the camera looks (it stands towards +x, +z), and across the screen to its right. */
const LOOK_X = -Math.SQRT1_2;
const LOOK_Z = -Math.SQRT1_2;
const SCREEN_RIGHT_X = Math.SQRT1_2;
const SCREEN_RIGHT_Z = -Math.SQRT1_2;
/** The water's path of light lies this far across the screen by moonlight. */
const MOON_PATH_AT = 0.62;
/** The shadow map is redrawn once the light has moved this far (radians), not every frame. */
const SHADOW_STEP = 1.1 * DEG;

// ---- Shaders ---------------------------------------------------------------------

const ATMO_UNIFORMS = /* glsl */ `
uniform sampler2D uAtmoNoise;
uniform vec4 uCloud;      // drift x, drift z, where cover starts, how dark its shadow is
uniform vec4 uMist;       // density, drift x, drift z, unused
uniform vec3 uMistColor;
uniform float uClear;     // how far the corner with the tools is kept free of fog (0 to 1)
uniform vec4 uFog;        // the sea's fog: thickness, how far west it has come (x), drift x, drift z
uniform vec4 uGale;       // how far a strong wind is up (0 to 1), its gusts' way on, and the way it blows (x, z)
uniform vec4 uMood;       // evening (0 to 1), storm, lightning, night
uniform float uWet;
uniform vec3 uSheen;
uniform vec3 uWindowGlow;
uniform float uLightsOn;
uniform vec3 uLeaf;       // the season's leaf colour, at the lightness of a mid green
uniform vec3 uGrass;      // the season's grass colour
uniform vec4 uSeason;     // leaves, grass, variety, frost
uniform vec4 uSnow;       // snow colour, how much lies
uniform float uSnowLine;  // height above which snow lies on the mountains (tiles)
uniform vec3 uSkyLow;     // the sky just over the mountains, and high up
uniform vec3 uSkyTop;
uniform vec2 uSkyScreen;  // drawing-buffer size in pixels
uniform float uRipe;      // 1 on ripe wheat (see RIPE_COLOR)
uniform float uSnowHold;  // how well snow stays on this material (1), or not at all (0: people, animals); above 1 a standing crop
// How much of a puddle a point of the ground is. Only the terrain sets it (see ground.ts).
float atmoPuddle = 0.0;
`;

/** The sky at a pixel. Whatever fades into the distance takes this same colour, so it melts into the sky behind it. */
export const SKY_GLSL = /* glsl */ `
vec3 skyBehind() {
  return mix(uSkyLow, uSkyTop, smoothstep(0.3, 1.05, gl_FragCoord.y / uSkyScreen.y));
}`;

/**
 * How much of the sea's fog lies over a point: thick out at sea and thinning
 * inland, in banks with clearer air between them, and lighter in the middle of
 * the screen, so that what the player looks at stays clear.
 */
export const FOG_GLSL = /* glsl */ `
// The lower right corner of the screen holds the tools: up close no fog lies there. From far out it may, or the sea would show a hole.
float fogCorner() {
  vec2 at = (gl_FragCoord.xy / uSkyScreen - vec2(1.0, 0.0)) * vec2(1.5, 1.15);
  return 1.0 - uClear * (1.0 - smoothstep(0.45, 1.0, length(at)));
}
float seaFogAt(sampler2D clouds, vec3 at) {
  float ashore = smoothstep(uFog.y, uFog.y + 30.0, at.x);
  if (ashore <= 0.0) return 0.0;
  float bank = smoothstep(0.34, 0.64, texture2D(clouds, at.xz * vec2(0.021, 0.033) + uFog.zw).r * 0.7 + texture2D(clouds, at.zx * 0.057 - uFog.wz * 1.7).r * 0.3);
  float low = 1.0 - smoothstep(0.3 + bank, 1.0 + bank * 2.6, at.y);
  vec2 off = (gl_FragCoord.xy / uSkyScreen - 0.5) * vec2(1.5, 2.0);
  return uFog.x * ashore * low * (0.24 + 0.66 * bank + 0.16 * ashore) * (0.5 + 0.5 * smoothstep(0.15, 0.85, length(off))) * fogCorner();
}`;

/** Per vertex: where it is in the world (x, height, z), how much it faces up, and whether it is a lit window. */
const ATMO_VERTEX = /* glsl */ `
  vec4 atmoPos = vec4(transformed, 1.0);
  vec3 atmoNormal = objectNormal;
  #ifdef USE_INSTANCING
    atmoPos = instanceMatrix * atmoPos;
    atmoNormal = mat3(instanceMatrix) * atmoNormal;
  #endif
  atmoPos = modelMatrix * atmoPos;
  vAtmo = vec4(atmoPos.xyz, normalize(mat3(modelMatrix) * atmoNormal).y);
`;

/** How far one building's brightness strays from the art's, so that no two are quite alike. */
export const BUILDING_SHADE = { dim: 0.9, bright: 1.1 } as const;
const glf = (v: number): string => v.toFixed(3);

/**
 * The marks on a model's colours (see models.ts), taken off again here. `vLit.x`
 * is 1 on a window whose building has its lights on: each building switches on
 * at its own moment as the evening comes, and 2 on a light that keeps its own
 * colour. `vLit.y` is 1 on buildings and 1.25 on homes, which the
 * seasons do not turn, and 2 on their sun panels, which no snow lies on. No two are quite alike: each takes its own shade, a home
 * its own tint too, from a hash of where it stands.
 */
const LIT_VERTEX = /* glsl */ `
  vLit = vec2(0.0);
  #ifdef USE_COLOR
    if (color.r > 1.5 || color.b > 1.5) {
      #ifdef USE_INSTANCING
        vec2 litAt = floor(instanceMatrix[3].xz * 2.0 + 0.5);
      #else
        vec2 litAt = floor(modelMatrix[3].xz * 2.0 + 0.5);
      #endif
      // What drives and flies lights up at one moment, wherever it is: from its place it would blink on its way.
      if (uSnowHold <= 0.0) litAt = vec2(0.0);
      if (color.r > 1.5) {
        float own = step(3.5, color.r);
        vColor.r *= (color.r - 2.0 - 2.0 * own) / color.r;
        vLit.y = own;
        vLit.x = (1.0 + own) * step(fract(sin(dot(litAt, vec2(12.9898, 78.233))) * 43758.5453), uLightsOn);
      } else {
        float mark = floor(color.b * 0.5);
        vColor.b *= (color.b - 2.0 * mark) / color.b;
        vLit.y = mark > 2.5 ? 2.0 : mark > 1.5 ? 1.25 : 1.0;
        float shade = fract(sin(dot(litAt, vec2(41.317, 27.163))) * 24634.6345);
        float hue = fract(sin(dot(litAt, vec2(17.071, 63.719))) * 35791.7123);
        if (mark < 1.5) vColor.rgb *= mix(${glf(BUILDING_SHADE.dim)}, ${glf(BUILDING_SHADE.bright)}, shade);
        else if (mark < 2.5) vColor.rgb *= (0.86 + 0.26 * hue) * mix(vec3(0.94, 1.02, 1.14), vec3(1.1, 0.97, 0.78), shade);
      }
    }
  #endif
`;

/**
 * The season on whatever is green (leaves, grass, hedges, crops): turned
 * towards the season's colour, keeping its lightness. Things standing up
 * (leaves) take the leaf colour, the ground the grass colour; in autumn each
 * tree turns its own way, from gold to red. Evergreens are a bluer green, and
 * stay as they are all year.
 */
const SEASON_COLOR = /* glsl */ `
  if (uSeason.x + uSeason.y > 0.0 && vLit.y < 0.5) {
    vec3 c = diffuseColor.rgb;
    float green = smoothstep(0.03, 0.22, (c.g - max(c.r, c.b)) / max(c.g, 0.001))
      * (1.0 - smoothstep(0.75, 1.0, c.b / max(c.r, 0.001)));
    if (green > 0.0) {
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      #ifdef SOIL
        float tall = smoothstep(0.04, 0.3, vAtmo.y) * (1.0 - soilOn); // a meadow on the mountain is still grass, however high
      #else
        float tall = smoothstep(0.04, 0.3, vAtmo.y);
      #endif
      vec3 tint = mix(uGrass, uLeaf, tall);
      if (uSeason.z > 0.0) {
        float tree = texture2D(uAtmoNoise, floor(vAtmo.xz * 1.5) * 0.093).r;
        tint = mix(tint, tint * vec3(1.08, 0.55, 0.5), uSeason.z * tall * smoothstep(0.42, 0.62, tree));
        tint = mix(tint, tint * vec3(1.0, 1.25, 0.9), uSeason.z * tall * (1.0 - smoothstep(0.3, 0.45, tree)));
      }
      vec3 turned = tint * lum / max(dot(tint, vec3(0.2126, 0.7152, 0.0722)), 0.001);
      diffuseColor.rgb = mix(c, turned, green * mix(uSeason.y, uSeason.x, tall));
    }
  }
`;

/**
 * Snow lying on whatever faces up: a white blanket on the ground, thinner on
 * the slope of a roof and the crown of a tree, with bare patches between while
 * only a little lies. It goes on before the light, so shadows fall on it.
 * Trodden ground (the blue of the wild map, see wild.ts) shows through. A crop
 * standing in it (`uSnowHold` above 1) pales to straw, and holds snow on its ears.
 * A building stays what it is in deep snow, because its colour says what it is
 * for: homes, pale stone, parapets and calm roofs hold patches of snow, a roof, an
 * awning or a sign in a strong colour only a few, and the plum of the hall none.
 */
const SNOW_COLOR = /* glsl */ `
  float snowOn = min(1.0, uSnow.w * uSnowHold);
  if (snowOn > 0.0 && vLit.y < 1.5) {
    float up = clamp(vAtmo.w, 0.0, 1.0);
    float ears = 0.0;
    if (uSnowHold > 1.0) {
      diffuseColor.rgb = mix(diffuseColor.rgb, dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)) * vec3(1.2, 1.04, 0.72), 0.55 * smoothstep(0.0, 0.45, uSnow.w));
      ears = smoothstep(0.24, 0.5, vAtmo.y);
    }
    // Two sizes of drift that do not repeat together, so no pattern shows from far out.
    float fine = texture2D(uAtmoNoise, vAtmo.xz * 0.23).r - 0.5;
    float broad = texture2D(uAtmoNoise, vAtmo.zx * 0.041).r - 0.5;
    float worn2 = wildLayers.b * (1.0 - step(0.05, vAtmo.y));
    #ifdef SOIL
      worn2 = max(worn2, soilTrodden * 1.85);
    #endif
    // Roofs and crowns keep at least part of their own colour, however much falls.
    float slope = smoothstep(0.02, 0.15, 1.0 - up);
    if (vLit.y > 0.5) {
      vec3 c = diffuseColor.rgb;
      float most = max(max(c.r, c.g), max(c.b, 0.001));
      float strong = smoothstep(0.22, 0.38, 1.0 - min(min(c.r, c.g), c.b) / most);
      strong *= 1.0 - step(c.g, c.r) * smoothstep(0.76, 0.81, c.g / max(c.r, 0.001)); // cream and sandstone are pale too
      strong *= 1.0 - step(1.1, vLit.y); // a home has no colour of use to keep: snow lies on it as on pale stone
      float plum = step(c.g * 1.2, c.r) * step(c.g * 1.4, c.b);
      float high = smoothstep(0.1, 0.2, vAtmo.y); // the paving round a house lies under the snow of the street
      slope = max(slope, high);
      // Patches smaller than a roof, or one house would be white and the next one bare.
      fine = 0.4 * fine + 0.75 * high * (texture2D(uAtmoNoise, vAtmo.xz * 0.61 + vAtmo.y * 0.37).r - 0.5);
      worn2 += high * (0.08 + 0.26 * strong + 9.0 * plum);
    }
    float lie = smoothstep(0.0, mix(0.16, 0.07, slope), snowOn * mix(0.5, 0.3, slope) + fine * mix(0.63, 1.0, slope) + broad * mix(0.63, 0.25, slope) - slope * 0.21 - worn2 * 0.42);
    diffuseColor.rgb = mix(diffuseColor.rgb, uSnow.rgb, lie * smoothstep(0.0, 0.3, snowOn) * max(smoothstep(0.3, 0.55, up), 0.6 * ears));
  }
`;

/**
 * Ripe wheat, which has the gold of straw roofs and orange boards in the art: lemon ears over a green foot, so that a field
 * between homes is a field. Linear colours, how much of each is taken, and between which heights (tiles) the foot ends.
 */
export const RIPE_WHEAT = { ears: [0.9, 0.8, 0.15], earsMix: 0.8, foot: [0.17, 0.42, 0.05], footMix: 0.92, from: 0.2, to: 0.52 } as const;
const vec = (rgb: readonly number[]): string => `vec3(${rgb.map(glf).join(', ')})`;
const RIPE_COLOR = /* glsl */ `
  if (uRipe > 0.5) {
    float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    diffuseColor.rgb = mix(diffuseColor.rgb, ${vec(RIPE_WHEAT.ears)} * (0.5 + 0.95 * lum), ${glf(RIPE_WHEAT.earsMix)});
    diffuseColor.rgb = mix(diffuseColor.rgb, ${vec(RIPE_WHEAT.foot)} * (0.6 + lum), ${glf(RIPE_WHEAT.footMix)} * (1.0 - smoothstep(${glf(RIPE_WHEAT.from)}, ${glf(RIPE_WHEAT.to)}, vAtmo.y)));
  }
`;

const ATMO_FRAGMENT = /* glsl */ `
  // Clouds drifting over: soft patches of shade on everything below them.
  if (uCloud.w > 0.0) {
    vec2 c = vAtmo.xz + uCloud.xy;
    float cover = texture2D(uAtmoNoise, c * 0.021).r * 0.7 + texture2D(uAtmoNoise, c * 0.053 + 0.37).r * 0.3;
    gl_FragColor.rgb *= 1.0 - uCloud.w * smoothstep(uCloud.z, uCloud.z + 0.14, cover);
  }
  // A strong wind runs over the grass in waves: light where it lays the blades down.
  if (uGale.x > 0.0) {
    vec2 g = vec2(dot(vAtmo.xz, uGale.zw), dot(vAtmo.xz, vec2(-uGale.w, uGale.z)));
    float wave = texture2D(uAtmoNoise, vec2(g.x * 0.045 - uGale.y, g.y * 0.014)).r * 0.6 + texture2D(uAtmoNoise, vec2(g.x * 0.09 - uGale.y * 2.0, g.y * 0.031)).r * 0.4;
    gl_FragColor.rgb *= 1.0 + uGale.x * smoothstep(0.6, 0.95, vAtmo.w) * (1.0 - smoothstep(0.0, 0.4, vAtmo.y)) * (smoothstep(0.42, 0.66, wave) - 0.4) * 0.26;
  }
  // Rain: everything facing up keeps a faint sheen, and the few puddles mirror the sky.
  if (uWet > 0.0) {
    float up = clamp(vAtmo.w, 0.0, 1.0);
    gl_FragColor.rgb += uSheen * uWet * up * up * 0.3;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uSheen * 7.0, atmoPuddle);
  }
  // Morning mist: drifting banks that lie low, with clear air between them and tall things poking out.
  if (uMist.x > 0.0) {
    float bank = smoothstep(0.32, 0.72, texture2D(uAtmoNoise, vAtmo.xz * 0.037 + uMist.yz).r);
    float low = 1.0 - smoothstep(0.0, 0.3 + bank * 1.3, vAtmo.y);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uMistColor, uMist.x * low * (0.12 + 0.88 * bank));
  }
  // Evening: the low sun behind things lines their edges with gold.
  #if NUM_DIR_LIGHTS > 0
    if (uMood.x > 0.0) {
      float rim = 1.0 - clamp(normal.z, 0.0, 1.0);
      gl_FragColor.rgb += directionalLights[0].color * diffuseColor.rgb * uMood.x * rim * rim * max(dot(normal, directionalLights[0].direction) + 0.25, 0.0) * smoothstep(0.1, 0.8, vAtmo.y) * 0.5;
    }
  #endif
  // Lightning catches whatever stands high, from the side it strikes on, cold and hard.
  if (uMood.z > 0.0) gl_FragColor.rgb += vec3(0.5, 0.58, 0.78) * uMood.z * smoothstep(1.0, 9.0, vAtmo.y) * (0.25 + 0.75 * max(dot(normal, normalize(vec3(0.75, 0.55, 0.35))), 0.0));
  if (uFog.x > 0.0) gl_FragColor.rgb = mix(gl_FragColor.rgb, uMistColor, seaFogAt(uAtmoNoise, vAtmo.xyz) * 0.9);
  // Far behind the northern and western edges the land melts into the sky, its low ground first and the tops last (by the sea further off).
  // Air: what lies further up the screen is paler and bluer.
  float far = smoothstep(30.0, 150.0, 96.0 - vAtmo.x - vAtmo.z);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uSkyLow, uSkyTop, 0.45), far * 0.42);
  float behind = max(-vAtmo.x, -vAtmo.z - max(0.0, vAtmo.x - 60.0) * 0.4) - max(vAtmo.y, 0.0) * 0.5;
  if (behind > 38.0) gl_FragColor.rgb = mix(gl_FragColor.rgb, skyBehind(), smoothstep(38.0, 54.0, behind));
`;

/** Lambert materials: rain darkens what it falls on, windows glow after dark, then the air over it all. */
function patchShader(shader: THREE.WebGLProgramParametersWithUniforms, uniforms: Record<string, THREE.IUniform>): void {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${ATMO_UNIFORMS}\nvarying vec4 vAtmo;\nvarying vec2 vLit;`)
    .replace('#include <color_vertex>', `#include <color_vertex>\n${LIT_VERTEX}`)
    .replace('#include <project_vertex>', `#include <project_vertex>\n${ATMO_VERTEX}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${ATMO_UNIFORMS}\n${SKY_GLSL}\n${FOG_GLSL}\nvarying vec4 vAtmo;\nvarying vec2 vLit;`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${SEASON_COLOR}\n${RIPE_COLOR}\ndiffuseColor.rgb *= 1.0 - uWet * 0.2;\n${SNOW_COLOR}`)
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vLit.x > 1.5 ? diffuseColor.rgb * uWindowGlow.r : vLit.x * uWindowGlow;')
    .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${ATMO_FRAGMENT}`);
}

/**
 * The wind in things that sway. Each instance leans the way the wind blows,
 * more in a gust, and gusts roll across the valley in the wind's direction.
 * `uSwayShape`: height the sway starts at, lean per unit of height above it at
 * full strength, and how far down it goes under deep snow (0: it stands out of it).
 */
const SWAY_VERTEX = /* glsl */ `
  #ifdef USE_INSTANCING
    vec3 swayAt = instanceMatrix[3].xyz;
    mat3 swayTurn = mat3(instanceMatrix);
  #else
    vec3 swayAt = vec3(0.0);
    mat3 swayTurn = mat3(1.0);
  #endif
  float swayStep = swayAt.x * 0.9 + swayAt.z * 0.6;
  float gust = smoothstep(0.15, 1.0, sin(dot(swayAt.xz, uWind.xy) * 0.17 - uWind.w));
  // A breeze only stirs things; from a strong wind on they bend together.
  float force = uWind.z * mix(0.36, 1.0, smoothstep(0.5, 0.8, uWind.z));
  float lean = force * (0.35 + 0.65 * gust);
  float flutter = sin(uSwayTime.x + swayStep) * (0.11 + 0.6 * force) * (0.5 + 0.5 * gust);
  float side = sin(uSwayTime.y + swayStep * 1.4) * (0.09 + 0.45 * force);
  vec2 push = uWind.xy * (lean * 0.68 + flutter * 0.2) + vec2(-uWind.y, uWind.x) * side * 0.12;
  float swayReach = max(0.0, transformed.y - uSwayShape.x) * uSwayShape.y;
  // The push is along the map; the model may be turned and scaled.
  vec3 swayLocal = transpose(swayTurn) * vec3(push.x, 0.0, push.y) / dot(swayTurn[0], swayTurn[0]);
  transformed.xz += swayLocal.xz * swayReach;
  if (uSwayShape.z > 0.0 && uSnow.w > 0.0) {
    // Snow covers it tuft by tuft, each at a moment of its own, and first where drifts gather: never all at once, and never in rows.
    float drift = sin(swayAt.x * 0.41 + 2.0 * sin(swayAt.z * 0.23)) * sin(swayAt.z * 0.37 + swayAt.x * 0.11);
    float own = 0.5 * fract(sin(dot(swayAt.xz, vec2(12.9898, 78.233))) * 43758.5453) + 0.25 + 0.25 * drift;
    transformed.y -= uSwayShape.z * smoothstep(own * 0.76, own * 0.76 + 0.12, uSnow.w);
  }
`;

export interface SwayShape {
  /** Height the sway starts from (a tree's trunk stays put). */
  from: number;
  /** Lean per unit of height above that, at full strength. */
  lean: number;
  /** How far it sinks as snow covers it: its own height, for what is small enough. */
  sinks?: number;
}

/**
 * Everything in the picture that changes with the time of day and the weather.
 * One per renderer; the materials share its uniforms.
 */
export class Atmosphere {
  readonly uniforms = {
    uAtmoNoise: { value: noiseTexture() },
    uCloud: { value: new THREE.Vector4() },
    uMist: { value: new THREE.Vector4() },
    uMistColor: { value: new THREE.Color() },
    uFog: { value: new THREE.Vector4() },
    uClear: { value: 0 },
    uGale: { value: new THREE.Vector4() },
    uMood: { value: new THREE.Vector4() },
    uWet: { value: 0 },
    uSheen: { value: new THREE.Color() },
    uWindowGlow: { value: new THREE.Color() },
    uLightsOn: { value: 0 },
    uLeaf: { value: new THREE.Color() },
    uGrass: { value: new THREE.Color() },
    uSeason: { value: new THREE.Vector4() },
    uSnow: { value: new THREE.Vector4() },
    uRipe: { value: 0 },
    uSnowHold: { value: 1 },
    uSnowLine: { value: SNOW_LINE[1]! },
    uSkyLow: { value: new THREE.Color() },
    uSkyTop: { value: new THREE.Color() },
    uSkyScreen: { value: new THREE.Vector2(1, 1) },
  };
  /** The wind for swaying things: direction (x, z), strength, gust phase. */
  readonly wind = new THREE.Vector4(1, 0, 0.3, 0);
  readonly swayTime = new THREE.Vector2();
  /** Light on things drawn without lighting (the pond, specks of dust): 1 by day, lower at night. */
  readonly unlit = new THREE.Color(1, 1, 1);
  /** How dark it is, from 0 (day) to 1 (night). */
  night = 0;
  /** How far the evening's rose and gold lies over everything, from 0 to 1 (a little of it at dawn). */
  dusk = 0;
  /**
   * How fast the village's clock runs (1 to 60): snow settles and the ground gets wet and dries that much sooner, or a
   * short shower would leave no trace; up to a pace that still looks like weather.
   */
  pace = 1;
  /** The zoom of the view (tiles across the short side of the screen). Set before `update`. */
  span = 16;
  /** How far the lamps and windows are lit, from 0 to 1. */
  lights = 0;
  /** How wet the ground is: follows the rain, and dries more slowly than it gets wet. */
  wet = 0;
  /** How much snow lies: settles while it snows, melts more slowly. */
  snowCover = 0;
  /** How far into autumn the year is, from 0 to 1 at its height: leaves fall. */
  autumn = 0;
  /** How far into spring, from 0 to 1: petals in the wind. */
  spring = 0;
  /** How far into winter, from 0 to 1: bare branches, few leaves. */
  winter = 0;
  /** The sun is out and the sky is clear enough for birds and dust. */
  fair = 0;
  /** A flash of lightning, fading from 1. */
  flash = 0;
  /** How many times lightning has struck (a double flash is one): each is followed by thunder. */
  strikes = 0;
  /** Set when the light has moved far enough that the shadow map should be redrawn. */
  shadowsMoved = false;
  /** What the water mirrors and how it shines (see effects.ts). */
  readonly waterLight: WaterLight = {
    sky: new THREE.Color(), toLight: new THREE.Vector3(0, 1, 0), lightColor: new THREE.Color(), glitter: 0, path: 0, pathAt: 0.5, dull: 0, night: 0,
  };

  private lightDir = new THREE.Vector3().copy(MOON_FROM);
  private wantDir = new THREE.Vector3();
  private sunColor = new THREE.Color();
  private skyColor = new THREE.Color();
  private groundColor = new THREE.Color();
  private gustPhase = 0;
  private galePhase = 0;
  private flutter = new THREE.Vector2();
  private cloudDrift = new THREE.Vector2();
  private mistDrift = new THREE.Vector2();
  private fogDrift = new THREE.Vector2();
  private nextFlash = 4;
  private flashes = 0;
  private first = true;

  constructor(private sun: THREE.DirectionalLight, private hemi: THREE.HemisphereLight, private centre: THREE.Vector3) {}

  /**
   * Adds the weather and the lit windows to a Lambert material's shaders. Call from `onBeforeCompile`.
   * `snowHold`: how well snow stays on it, from 0 to 1, or more for a standing crop (see SNOW_COLOR). Only a uniform, so the materials still share a program.
   */
  patch(shader: THREE.WebGLProgramParametersWithUniforms, snowHold = 1): void {
    patchShader(shader, this.uniforms);
    if (snowHold !== 1) shader.uniforms.uSnowHold = { value: snowHold };
  }

  /** Adds the wind to a material's vertex shader, with its own shape. Call from `onBeforeCompile`. */
  patchSway(shader: THREE.WebGLProgramParametersWithUniforms, shape: SwayShape): void {
    shader.uniforms.uWind = { value: this.wind };
    shader.uniforms.uSwayTime = { value: this.swayTime };
    shader.uniforms.uSwayShape = { value: new THREE.Vector3(shape.from, shape.lean, shape.sinks ?? 0) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uWind;\nuniform vec2 uSwayTime;\nuniform vec3 uSwayShape;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SWAY_VERTEX}`);
  }

  /** Moves the light and the weather on. `fog`: how thick the fog off the sea is (see vista.ts). `dt` in seconds of the render clock. */
  update(sky: Sky, dt: number, fog: number): void {
    const t = sky.day;
    // ---- Colours of the hour
    let i = 0;
    while (i < KEYS.length - 2 && t >= KEYS[i + 1]!.at) i++;
    const a = KEYS[i]!;
    const b = KEYS[i + 1]!;
    const f = clamp01((t - a.at) / (b.at - a.at));
    const ca = KEY_COLORS[i]!;
    const cb = KEY_COLORS[i + 1]!;
    this.sunColor.copy(ca.sun).lerp(cb.sun, f);
    this.skyColor.copy(ca.sky).lerp(cb.sky, f);
    this.groundColor.copy(ca.ground).lerp(cb.ground, f);
    const mistColor = this.uniforms.uMistColor.value.copy(ca.mist).lerp(cb.mist, f);
    let sunPower = a.sunPower + (b.sunPower - a.sunPower) * f;
    let ambient = a.ambient + (b.ambient - a.ambient) * f;

    const day = t >= SUNRISE && t < SUNSET;
    // 0 at noon to 1 through the night, eased across dusk and dawn.
    this.night = t < 0.5 ? 1 - smooth((t - 0.2) / 0.08) : smooth((t - 0.745) / 0.06);
    // Clouds take the colour out of an evening.
    this.dusk = (t < 0.5 ? smooth((t - 0.235) / 0.03) * (1 - smooth((t - 0.275) / 0.035)) * 0.7 : smooth((t - 0.665) / 0.05) * (1 - smooth((t - 0.752) / 0.022)))
      * (1 - 0.85 * smooth((sky.cloud - 0.45) / 0.45));
    const lightsTarget = Math.max(t < 0.5 ? 1 - smooth((t - 0.235) / 0.05) : smooth((t - 0.715) / 0.06), sky.storm * 0.7, sky.rain * 0.3);

    let j = 0;
    while (j < SKY_KEYS.length - 2 && t >= SKY_KEYS[j + 1]!.at) j++;
    const g = clamp01((t - SKY_KEYS[j]!.at) / (SKY_KEYS[j + 1]!.at - SKY_KEYS[j]!.at));
    const low = this.uniforms.uSkyLow.value.copy(SKY_COLORS[j]!.low).lerp(SKY_COLORS[j + 1]!.low, g);
    const top = this.uniforms.uSkyTop.value.copy(SKY_COLORS[j]!.top).lerp(SKY_COLORS[j + 1]!.top, g);

    // ---- Weather on the light
    const overcast = smooth((sky.cloud - 0.3) / 0.7);
    sunPower *= 1 - 0.62 * overcast;
    ambient *= 1 - 0.04 * overcast - 0.02 * sky.rain;
    this.skyColor.lerp(OVERCAST_SKY, overcast * 0.55 * (1 - this.night * 0.6));
    this.groundColor.lerp(OVERCAST_GROUND, overcast * 0.4 * (1 - this.night * 0.6));
    if (sky.storm > 0) {
      this.skyColor.lerp(STORM_TINT, sky.storm * 0.35);
      sunPower *= 1 - 0.3 * sky.storm;
    }
    mistColor.lerp(this.skyColor, 0.25);

    // Lightning: now and then a flash, sometimes a double one, far off.
    this.flash = Math.max(0, this.flash - dt * 7);
    if (sky.storm > 0.5) {
      this.nextFlash -= dt;
      if (this.nextFlash <= 0) {
        this.flash = 0.75 + Math.random() * 0.25;
        if (this.flashes > 0) {
          this.flashes--;
          this.nextFlash = FLASH_GAP + Math.random() * 0.3;
        } else {
          this.strikes++;
          this.flashes = Math.random() < 0.45 ? 1 : 0;
          this.nextFlash = 5 + Math.random() * 11;
        }
      }
    } else {
      this.flashes = 0;
    }
    ambient += this.flash * 1.1;

    // A clouded sky is one soft grey, darker in a storm, and lit up by the lightning.
    const grey = overcast * 0.8;
    const dim = (1 - 0.72 * this.night) * (1 - 0.32 * sky.storm);
    low.lerp(tmpSky.copy(OVERCAST_SKY).lerp(WHITE, 0.35).multiplyScalar(dim), grey).lerp(FLASH, this.flash * 0.75);
    top.lerp(tmpSky.copy(OVERCAST_SKY).multiplyScalar(dim * 0.86), grey).lerp(FLASH, this.flash * 0.6);

    this.hemi.color.copy(this.skyColor).lerp(FLASH, this.flash * 0.5);
    this.hemi.groundColor.copy(this.groundColor);
    this.hemi.intensity = ambient;
    this.sun.color.copy(this.sunColor);
    this.sun.intensity = sunPower;
    // Shadows soften under cloud, and are faint by moonlight.
    this.sun.shadow.intensity = (1 - 0.65 * overcast) * (day ? 1 : 0.6);

    // ---- Where the light comes from
    if (day) {
      const u = (t - SUNRISE) / (SUNSET - SUNRISE);
      const azimuth = NOON_AZIMUTH + (u - 0.5) * 2 * SWING;
      const elevation = LOW_ELEVATION + (NOON_ELEVATION - LOW_ELEVATION) * Math.sin(Math.PI * u);
      const flat = Math.cos(elevation);
      this.wantDir.set(Math.cos(azimuth) * flat, Math.sin(elevation), Math.sin(azimuth) * flat);
    } else {
      this.wantDir.copy(MOON_FROM);
    }
    if (this.first || this.wantDir.angleTo(this.lightDir) > SHADOW_STEP) {
      this.lightDir.copy(this.wantDir);
      this.sun.position.copy(this.centre).addScaledVector(this.lightDir, 90);
      this.sun.updateMatrixWorld();
      this.shadowsMoved = true;
    }

    // Light on unlit things follows the ambient light.
    const level = Math.min(1, (ambient + sunPower * 0.35) / 2.9);
    this.unlit.copy(this.skyColor).lerp(WHITE, 0.55).multiplyScalar(0.25 + 0.75 * level);

    // ---- Wet ground, lamps
    const ground = dt * Math.min(10, Math.max(1, this.pace));
    const rate = sky.rain > 0.05 ? ground / 25 : -ground / 120;
    this.wet = this.first ? (sky.rain > 0.05 ? 1 : 0) : clamp01(this.wet + rate);
    this.lights = this.first ? lightsTarget : this.lights + (lightsTarget - this.lights) * Math.min(1, dt * 0.8);
    this.uniforms.uWet.value = this.wet * 0.9;
    this.uniforms.uSheen.value.copy(this.skyColor).multiplyScalar(0.06 * (0.4 + 0.6 * level));
    this.uniforms.uLightsOn.value = this.lights;
    this.uniforms.uWindowGlow.value.copy(WINDOW_LIGHT).multiplyScalar(this.lights * (0.5 + 1.05 * this.night));

    // ---- The season on the land: each season's look, turning into the next over the end of it
    const year = sky.year;
    const s = Math.floor(year) & 3;
    const next = (s + 1) & 3;
    const into = year - Math.floor(year);
    const turn = smooth((into - (1 - SEASON_BLEND)) / SEASON_BLEND);
    const la = SEASON_LOOKS[s]!;
    const lb = SEASON_LOOKS[next]!;
    this.uniforms.uLeaf.value.copy(SEASON_COLORS[s]!.leaf).lerp(SEASON_COLORS[next]!.leaf, turn);
    this.uniforms.uGrass.value.copy(SEASON_COLORS[s]!.grass).lerp(SEASON_COLORS[next]!.grass, turn);
    const frost = la.frost + (lb.frost - la.frost) * turn;
    this.uniforms.uSeason.value.set(
      la.leafMix + (lb.leafMix - la.leafMix) * turn,
      la.grassMix + (lb.grassMix - la.grassMix) * turn,
      la.variety + (lb.variety - la.variety) * turn,
      frost,
    );
    this.autumn = s === 2 ? 1 - turn : s === 1 ? turn : 0;
    this.spring = s === 0 ? 1 - turn : s === 3 ? turn : 0;
    this.winter = s === 3 ? 1 - turn : s === 2 ? turn : 0;
    // Snow settles over a minute or so of snowfall and melts over a few minutes.
    const settle = sky.snow > 0.05 ? ground / 50 : -ground / 200;
    this.snowCover = this.first ? (sky.snow > 0.05 ? 1 : 0) : clamp01(this.snowCover + settle);
    const line = SNOW_LINE[s]! + (SNOW_LINE[next]! - SNOW_LINE[s]!) * turn;
    // Fresh snow whitens the mountains from the top down before much lies in the valley.
    this.uniforms.uSnowLine.value = line + (SNOW_LINE_FRESH - line) * smooth(this.snowCover * 1.8);
    const snowLift = 1 + 0.3 * overcast * (1 - this.night);
    this.uniforms.uSnow.value.set(
      // Under a grey sky snow is still the brightest thing in sight; by moonlight it is silver, not blue.
      SNOW.r * snowLift * (1 + 0.25 * this.night), SNOW.g * snowLift * (1 + 0.06 * this.night), SNOW.b * snowLift * (1 - 0.18 * this.night),
      Math.min(1, frost * (1 - sky.rain * 0.5) + this.snowCover * 0.55),
    );

    // ---- Clouds and mist drift with the wind
    const wx = Math.cos(sky.windAngle);
    const wz = Math.sin(sky.windAngle);
    const drift = (0.25 + sky.wind * 1.6) * dt;
    this.cloudDrift.x = (this.cloudDrift.x - wx * drift) % 2000;
    this.cloudDrift.y = (this.cloudDrift.y - wz * drift) % 2000;
    this.mistDrift.x = (this.mistDrift.x - wx * dt * 0.004) % 1;
    this.mistDrift.y = (this.mistDrift.y - wz * dt * 0.004) % 1;
    // Patches of shade when part of the sky is cloud; under a full overcast the light is even.
    const patchy = smooth(sky.cloud / 0.35) * (1 - overcast * 0.75);
    const sunlit = clamp01(sunPower / 2.6) * (1 - this.night);
    this.uniforms.uCloud.value.set(this.cloudDrift.x, this.cloudDrift.y, 0.78 - sky.cloud * 0.42, 0.3 * patchy * sunlit);
    // Up close the streets and doors stay in sight; from further out fog and mist may lie as thick as they like.
    const close = 1 - smooth((this.span - 14) / 16);
    this.uniforms.uMist.value.set(sky.mist * (0.6 - 0.25 * close), this.mistDrift.x, this.mistDrift.y, 0);
    // The sea's fog rolls in to the west, whatever the breeze: a thin bank stays off the shore, the thickest reaches the valley.
    this.fogDrift.x = (this.fogDrift.x + dt * 0.0055) % 1;
    this.fogDrift.y = (this.fogDrift.y + dt * 0.0012) % 1;
    this.uniforms.uClear.value = 1 - smooth((this.span - 20) / 12);
    this.uniforms.uFog.value.set(fog * (1 - 0.45 * close), MAP_W + 4 - 52 * fog, this.fogDrift.x, this.fogDrift.y);
    low.lerp(mistColor, fog * 0.55);

    // ---- The wind in things that sway
    const strength = sky.wind;
    this.gustPhase = (this.gustPhase + dt * (0.6 + strength * 1.8)) % TAU;
    this.flutter.x = (this.flutter.x + dt * (1.1 + strength * 1.6)) % TAU;
    this.flutter.y = (this.flutter.y + dt * (0.8 + strength * 1.2)) % TAU;
    this.uniforms.uMood.value.set(this.dusk, sky.storm, this.flash, this.night);
    const gale = smooth((strength - 0.5) / 0.25);
    this.galePhase = (this.galePhase + dt * strength * 0.3) % 1;
    this.uniforms.uGale.value.set(gale, this.galePhase, wx, wz);
    this.wind.set(wx, wz, strength, this.gustPhase);
    this.swayTime.copy(this.flutter);

    this.fair = day ? clamp01(1 - sky.cloud * 1.4) * (1 - sky.rain) : 0;

    // ---- The water: the sky it mirrors, the sun's glitter, and a path of
    // sparkles towards a low sun in front of the camera, or the moon.
    const water = this.waterLight;
    // By night the water mirrors a darker sky than the light the village is lit by.
    water.sky.copy(this.skyColor).lerp(WHITE, 0.15 * (1 - this.night)).multiplyScalar(1 - 0.5 * this.night);
    water.night = this.night;
    water.toLight.copy(this.wantDir).normalize();
    water.lightColor.copy(this.sunColor);
    const clearSky = (1 - overcast * 0.85) * (1 - sky.rain);
    water.dull = clamp01(sky.rain * 0.9 + overcast * 0.25);
    const flat = Math.hypot(this.wantDir.x, this.wantDir.z) || 1;
    const fx = this.wantDir.x / flat;
    const fz = this.wantDir.z / flat;
    if (day) {
      const front = clamp01(fx * LOOK_X + fz * LOOK_Z);
      const elevation = Math.asin(clamp01(this.wantDir.y / this.wantDir.length()));
      const low = 1 - smooth((elevation - 4 * DEG) / (32 * DEG));
      const strength = clamp01(sunPower / 2.6);
      water.glitter = strength * clearSky;
      water.path = front * low * strength * clearSky;
      water.pathAt = 0.5 + 0.25 * (fx * SCREEN_RIGHT_X + fz * SCREEN_RIGHT_Z);
    } else {
      water.glitter = 0.2 * clearSky * this.night;
      water.path = 0.35 * clearSky * this.night;
      water.pathAt = MOON_PATH_AT;
    }
    this.first = false;
  }

  /** How strong the gust is at a point on the map right now, from 0 to 1 (the same wave as the sway). */
  gustAt(x: number, z: number): number {
    const s = Math.sin((x * this.wind.x + z * this.wind.y) * 0.17 - this.wind.w);
    const t = clamp01((s - 0.15) / 0.85);
    return t * t * (3 - 2 * t);
  }

  /** Starts over without easing, as for a village just loaded. */
  reset(): void {
    this.first = true;
  }
}


/**
 * The sky, drawn behind everything on whatever the land leaves open (past the
 * mountains in the north and west): one screen-wide quad, at the very back, so
 * only the pixels that show it cost anything.
 */
export function skyBackdrop(uniforms: Atmosphere['uniforms']): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { uSkyLow: uniforms.uSkyLow, uSkyTop: uniforms.uSkyTop, uSkyScreen: uniforms.uSkyScreen },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: `uniform vec3 uSkyLow;\nuniform vec3 uSkyTop;\nuniform vec2 uSkyScreen;\n${SKY_GLSL}
void main() {
  gl_FragColor = vec4(skyBehind(), 1.0);
  #include <colorspace_fragment>
}`,
    depthWrite: false,
  }));
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  // After everything solid, before the water and what floats in the air.
  mesh.renderOrder = 1;
  return mesh;
}
