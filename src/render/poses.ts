// What villagers do with their hands: they wave, work with a hoe, a hammer or a saw, sit on a bench, fish and play.
// Only a picture, chosen from what the rules say a villager does there now (`choosePose`).
//
// There are no skeletons. When the models load, `posedBody` finds the arms of a body (each sleeve is a piece of its own)
// and adds the tools, folded away, and `posedHead` finds the hands, which belong to the head and its skin. The vertex shader turns the arms and unfolds the tool (`poseCloth`). Which pose, how
// far it has come and where it is in its beat travel in the whole parts of the instance's cloth colour, so a pose costs
// no draw call and no buffer.

import * as THREE from 'three';
import { isDecoration } from '../sim/categories';
import { BASE_KIND, BUILDINGS, CHILD_SIZE, MAP_H, MAP_W, type BuildingKind } from '../sim/defs';
import type { Building, Citizen, GameState } from '../sim/state';
import { isChild } from '../sim/variants';
import { DYED_MARK } from './models';

export const POSE = { none: 0, wave: 1, hoe: 2, hammer: 3, saw: 4, sit: 5, fish: 6, play: 7 } as const;
export type Pose = (typeof POSE)[keyof typeof POSE];

/** Where villagers work with their hands, by the first kind of the family. Others only stand and look. */
const WORK: Partial<Record<BuildingKind, Pose>> = {
  field: POSE.hoe, garden: POSE.hoe, pumpkin_patch_decor: POSE.hoe, flowerbed: POSE.hoe,
  workshop: POSE.hammer, stonecutter_yard: POSE.hammer, quarry: POSE.hammer, mine: POSE.hammer, construction_site: POSE.hammer,
  sawmill: POSE.saw, woodcutter_lodge: POSE.saw,
};

/** What a villager standing at a building does there. */
export function choosePose(c: Citizen, at: Building | undefined): Pose {
  if (c.state !== 'visiting' || c.walking || !at) return POSE.none;
  const kind = BASE_KIND[at.kind] ?? at.kind;
  if (kind === 'bench') return POSE.sit;
  // At a Great Work, while it is being built.
  if (c.working) return POSE.hammer;
  if (isChild(c)) return isDecoration(kind) || BUILDINGS[kind].category === 'services' ? POSE.play : POSE.none;
  if (BUILDINGS[kind].fishing) return POSE.fish;
  return WORK[kind] ?? POSE.none;
}

/** Turns a villager to the nearest water within two tiles (x east, y south), or gives false when there is none. */
export function toWater(state: GameState, x: number, y: number, out: { x: number; y: number }): boolean {
  let best = Infinity;
  const tx = Math.floor(x), ty = Math.floor(y);
  for (let j = Math.max(0, ty - 2); j <= Math.min(MAP_H - 1, ty + 2); j++) {
    for (let i = Math.max(0, tx - 2); i <= Math.min(MAP_W - 1, tx + 2); i++) {
      // A jetty stands on water too, but nobody fishes through its boards.
      if (!state.water[j * MAP_W + i] || state.grid[j * MAP_W + i]) continue;
      const dx = i + 0.5 - x, dy = j + 0.5 - y, d = Math.hypot(dx, dy);
      // Of two as near, the one towards the camera shows the rod.
      const cost = d - (dx + dy) * 0.05;
      if (d > 0.1 && cost < best) { best = cost; out.x = dx / d; out.y = dy / d; }
    }
  }
  return best < Infinity;
}

/** How much higher than its ends the middle of a bridge lies, by age (art/build_ages_water.py), and how high boards lie at all. */
const BRIDGE_RISE = [0.11, 0.3, 0.37, 0.14, 0.34, 0.27, 0.47];
const DECK = 0.2;

/** How high a villager stands on each tile with boards over the water. */
export function deckHeights(state: GameState, age: number): Map<number, number> {
  const decks = new Map<number, number>();
  for (const b of state.buildings) {
    const def = BUILDINGS[b.kind];
    if (!def.onWater) continue;
    const rise = def.onWater === 'bridge' ? BRIDGE_RISE[age - 1] ?? 0 : 0;
    for (let j = 0; j < def.h; j++) {
      for (let i = 0; i < def.w; i++) {
        const u = (i + 0.5) / def.w * 2 - 1, v = (j + 0.5) / def.h * 2 - 1;
        const far = def.h > def.w ? v : u;
        decks.set((b.y + j) * MAP_W + b.x + i, DECK + rise * (1 - far * far));
      }
    }
  }
  return decks;
}

// ---- The body ---------------------------------------------------------------------

/** Parts of a posed body (attribute `limb`): what the shader moves together. */
export const LIMB = { body: 0, right: 1, left: 2, rod: 3, hammer: 4, hoe: 5, saw: 6, rightHand: 7, leftHand: 8, childRight: 9, childLeft: 10 } as const;
/** The joint of the right arm; the left one mirrors it. A body faces +z, so its right hand is at -x. */
const SHOULDER = new THREE.Vector3(-0.07, 0.255, 0);
/** How far forward (radians) the arms hold each tool in the middle of its beat. The shader has the same numbers. */
const HOLD: Readonly<Record<number, number>> = { [LIMB.rod]: 1.2, [LIMB.hammer]: 1.3, [LIMB.hoe]: 1.1, [LIMB.saw]: 1.15 };
const HAND = new THREE.Vector3(-0.13, 0.155, 0.01);

/** What a loose piece of a model reaches from and to: lowest and highest point, left and right. */
interface Piece { low: number; high: number; left: number; right: number }

/** The loose piece each vertex of a model belongs to: triangles that share a corner hang together. */
function pieces(positions: ArrayLike<number>): Piece[] {
  const count = positions.length / 3;
  const ids = new Map<string, number>();
  const parent: number[] = [];
  const root = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!; return i; };
  const at = new Int32Array(count);
  for (let v = 0; v < count; v++) {
    const key = `${Math.round(positions[v * 3]! * 5000)},${Math.round(positions[v * 3 + 1]! * 5000)},${Math.round(positions[v * 3 + 2]! * 5000)}`;
    let id = ids.get(key);
    if (id === undefined) { id = parent.length; ids.set(key, id); parent.push(id); }
    at[v] = id;
  }
  for (let v = 0; v + 2 < count; v += 3) {
    parent[root(at[v]!)] = root(at[v + 1]!);
    parent[root(at[v + 1]!)] = root(at[v + 2]!);
  }
  const found = new Map<number, Piece>();
  const of: Piece[] = [];
  for (let v = 0; v < count; v++) {
    const r = root(at[v]!), x = positions[v * 3]!, y = positions[v * 3 + 1]!;
    let piece = found.get(r);
    if (!piece) found.set(r, piece = { low: y, high: y, left: x, right: x });
    piece.low = Math.min(piece.low, y);
    piece.high = Math.max(piece.high, y);
    piece.left = Math.min(piece.left, x);
    piece.right = Math.max(piece.right, x);
    of.push(piece);
  }
  return of;
}

/** Which vertices of a body are the right and the left arm: pieces of their own beside the chest. */
export function findArms(positions: ArrayLike<number>): Uint8Array {
  return Uint8Array.from(pieces(positions), ({ low, left, right }) =>
    low > 0.13 && Math.abs(left + right) > 0.17 ? (left < 0 ? LIMB.right : LIMB.left) : LIMB.body);
}

/** Which vertices of a head are its hands: they hang below it, one on each side. */
export function findHands(positions: ArrayLike<number>, child: boolean): Uint8Array {
  return Uint8Array.from(pieces(positions), ({ high, left, right }) =>
    high > 0.2 || Math.abs(left + right) < 0.1 ? LIMB.body : left < 0 ? (child ? LIMB.childRight : LIMB.rightHand) : (child ? LIMB.childLeft : LIMB.leftHand));
}

/** The head a villager is drawn with: the model, its hands marked, and every colour its own (none takes the cloth's). */
export function posedHead(source: THREE.BufferGeometry, child: boolean): THREE.BufferGeometry {
  if (!source.getAttribute('position')) return source;
  const head = source.index ? source.toNonIndexed() : source.clone();
  head.setAttribute('limb', new THREE.Float32BufferAttribute(Float32Array.from(findHands(head.getAttribute('position').array, child)), 1));
  const own = Float32Array.from(head.getAttribute('color').array);
  for (let o = 1; o < own.length; o += 3) own[o]! += DYED_MARK;
  head.setAttribute('color', new THREE.BufferAttribute(own, 3));
  return head;
}

/** A bar of a tool, from end to end, as it looks while the arms hold it. */
interface Bar { limb: number; from: [number, number, number]; to: [number, number, number]; wide: number; deep?: number; color: number }
// Forward is +z, up is +y; (0, 0, 0) is the hand.
const BARS: readonly Bar[] = [
  { limb: LIMB.rod, from: [0, -0.05, -0.08], to: [0, 0.3, 0.52], wide: 0.02, color: 0x8a5a2e },
  { limb: LIMB.rod, from: [0, 0.3, 0.52], to: [0, -0.24, 0.56], wide: 0.008, color: 0xf4f7f7 },
  { limb: LIMB.rod, from: [0, -0.24, 0.56], to: [0, -0.19, 0.56], wide: 0.04, color: 0xe2504a },
  { limb: LIMB.hammer, from: [0, -0.04, -0.03], to: [0, 0.2, 0.06], wide: 0.026, color: 0xa56e3a },
  { limb: LIMB.hammer, from: [0, 0.185, -0.03], to: [0, 0.155, 0.13], wide: 0.075, color: 0x6c7a86 },
  { limb: LIMB.hoe, from: [0.03, 0.17, -0.12], to: [0.03, -0.17, 0.3], wide: 0.024, color: 0xb98a50 },
  { limb: LIMB.hoe, from: [0.03, -0.165, 0.295], to: [0.03, -0.215, 0.2], wide: 0.1, deep: 0.02, color: 0x6c7a86 },
  { limb: LIMB.saw, from: [0, 0, 0], to: [0, 0.01, 0.09], wide: 0.05, color: 0xa56e3a },
  { limb: LIMB.saw, from: [0, -0.01, 0.08], to: [0, -0.05, 0.42], wide: 0.014, deep: 0.085, color: 0xc3ced6 },
];

/** The body a villager is drawn with: the model, marked, and with the tools in its right hand. */
export function posedBody(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const position = source.getAttribute('position');
  if (!position) return source;
  const flat = source.index ? source.toNonIndexed() : source;
  const p = Array.from(flat.getAttribute('position').array), c = Array.from(flat.getAttribute('color').array);
  const nor = flat.getAttribute('normal');
  const n: number[] = [];
  for (let i = 0; i < nor.count; i++) n.push(nor.getX(i), nor.getY(i), nor.getZ(i));
  const limb = Array.from(findArms(p));
  const color = new THREE.Color(), way = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const rest = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), bar = new THREE.Matrix4();
  for (const { limb: tool, from, to, wide, deep, color: hex } of BARS) {
    // The hand while it holds the tool, and the way back from there to an arm that hangs down.
    const hold = new THREE.Matrix4().makeRotationX(-HOLD[tool]!);
    const hand = HAND.clone().sub(SHOULDER).applyMatrix4(hold).add(SHOULDER);
    rest.makeTranslation(SHOULDER.x, SHOULDER.y, SHOULDER.z).multiply(hold.invert()).multiply(new THREE.Matrix4().makeTranslation(-SHOULDER.x, -SHOULDER.y, -SHOULDER.z));
    a.set(...from).add(hand);
    b.set(...to).add(hand);
    way.subVectors(b, a);
    turn.setFromUnitVectors(up, way.clone().normalize());
    const box = new THREE.BoxGeometry(wide, way.length(), deep ?? wide).toNonIndexed();
    bar.compose(a.add(b).multiplyScalar(0.5), turn, new THREE.Vector3(1, 1, 1));
    box.applyMatrix4(bar).applyMatrix4(rest);
    color.setHex(hex);
    const at = box.getAttribute('position').array, facing = box.getAttribute('normal').array;
    for (let v = 0; v < at.length / 3; v++) {
      // Nobody sees the two ends of a thin bar (the third and fourth side of a box, six corners each).
      if (wide < 0.03 && !deep && v >= 12 && v < 24) continue;
      p.push(at[v * 3]!, at[v * 3 + 1]!, at[v * 3 + 2]!);
      n.push(facing[v * 3]!, facing[v * 3 + 1]!, facing[v * 3 + 2]!);
      c.push(color.r, color.g + DYED_MARK, color.b);
      limb.push(tool);
    }
  }
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  body.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  body.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  body.setAttribute('limb', new THREE.Float32BufferAttribute(limb, 1));
  return body;
}

// ---- The shader --------------------------------------------------------------------

/** Steps of a pose's coming (0 to 1) and of its beat, as whole numbers beside the colour. */
export const COMING = 15;
export const BEATS = 8;

/** Writes the colour of the cloth and, in the same three numbers, the pose. `coming` is 0 to 1. */
export function writeCloth(out: Float32Array, at: number, tint: { r: number; g: number; b: number }, pose: Pose, coming: number, id: number): void {
  out[at] = tint.r + 2 * pose;
  out[at + 1] = tint.g + 2 * (id % BEATS);
  out[at + 2] = tint.b + 2 * Math.round(coming * COMING);
}

const f = (v: number): string => v.toFixed(4);
const POSE_HEAD = /* glsl */ `
attribute float limb;
uniform float uPoseTime;
mat3 poseTurn;
vec3 poseJoint;
vec3 poseHand;
float poseSize;
float poseLong;
float poseFold;
mat3 poseRaise(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, -s, 0.0, s, c); }
mat3 poseOut(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
`;
const POSE_CLOTH = /* glsl */ `
  // The whole parts of the instance's colour say what the hands do (see poses.ts).
  vec3 poseCode = floor(instanceColor * 0.5);
  vec3 clothColor = instanceColor - 2.0 * poseCode;
  vColor.rgb = color.g > 1.5 ? vec3(color.r, color.g - 2.0, color.b) : color.rgb * clothColor;
  float coming = poseCode.b / ${f(COMING)};
  coming = coming * coming * (3.0 - 2.0 * coming);
  float beat = uPoseTime + poseCode.g * 0.79;
  int pose = int(poseCode.r + 0.5);
  bool leftArm = limb == 2.0 || limb == 8.0 || limb == 10.0;
  bool hand = limb > 6.5;
  float side = leftArm ? 1.0 : -1.0;
  float raise = 0.0, spread = 0.0;
  poseSize = 1.0;
  poseLong = 1.0;
  poseFold = pose == ${POSE.sit} ? coming : 0.0;
  if (limb > 0.5 && pose > 0) {
    if (pose == ${POSE.wave}) {
      if (!leftArm) { spread = 2.05 + 0.5 * sin(beat * 9.0); poseLong = 1.0 + 1.1 * coming; }
    } else if (pose == ${POSE.hammer}) {
      // Up slowly, down at once.
      float t = fract(beat * 0.9);
      raise = leftArm ? 0.8 : ${f(HOLD[LIMB.hammer]!)} + mix(-0.5, 0.95, t < 0.72 ? smoothstep(0.0, 0.72, t) : 1.0 - smoothstep(0.72, 0.84, t));
    } else if (pose == ${POSE.hoe}) {
      raise = ${f(HOLD[LIMB.hoe]!)} + 0.32 * sin(beat * 3.6);
    } else if (pose == ${POSE.saw}) {
      raise = leftArm ? 0.9 : ${f(HOLD[LIMB.saw]!)};
    } else if (pose == ${POSE.sit}) {
      raise = 0.55;
    } else if (pose == ${POSE.fish}) {
      // Now and then a small pull at the line.
      raise = ${f(HOLD[LIMB.rod]!)} + 0.05 * sin(beat * 1.3) + 0.22 * smoothstep(0.93, 0.97, sin(beat * 0.8));
    } else {
      spread = 1.8 + 0.5 * sin(beat * 7.0 + side);
      poseLong = 1.0 + 0.8 * coming;
    }
    // A tool is folded away in the hand until its pose comes.
    if (limb > 2.5 && !hand) poseSize = limb == ${f(LIMB.rod)} && pose == ${POSE.fish} || limb == ${f(LIMB.hammer)} && pose == ${POSE.hammer}
      || limb == ${f(LIMB.hoe)} && pose == ${POSE.hoe} || limb == ${f(LIMB.saw)} && pose == ${POSE.saw} ? coming : 0.0;
  } else if (limb > 2.5 && !hand) poseSize = 0.0;
  float small = limb > 8.5 ? ${f(CHILD_SIZE)} : 1.0;
  poseJoint = vec3(${f(-SHOULDER.x)} * side, ${f(SHOULDER.y)}, 0.0) * small;
  // A longer arm carries the hand further out, but does not stretch it.
  poseHand = hand ? vec3(${f(-HAND.x)} * side, ${f(HAND.y - 0.01)}, ${f(HAND.z + 0.01)}) * small - poseJoint : vec3(0.0);
  poseTurn = poseOut(side * spread * coming) * poseRaise(raise * coming);
  float poseSlide = pose == ${POSE.saw} && limb > 0.5 && !leftArm ? 0.055 * sin(beat * 6.5) * coming : 0.0;
`;
const POSE_PLACE = /* glsl */ `
  if (limb > 0.5) {
    vec3 reach = transformed - poseJoint;
    transformed = poseSize <= 0.0 ? poseJoint : poseJoint + poseTurn * (limb > 6.5 ? reach + poseHand * vec3(0.0, poseLong - 1.0, 0.0) : reach * vec3(1.0, poseLong, 1.0) * poseSize);
    transformed.z += poseSlide;
  } else if (poseFold > 0.0) {
    // Whoever sits has the legs, or the skirt, in front.
    float below = max(0.0, 0.14 - transformed.y);
    transformed.y += below * 0.72 * poseFold;
    transformed.z += below * 0.95 * poseFold;
  }
`;

/** Lets the bodies and heads of villagers take a pose. `time` is shared by all of them; the cloth colour is read here too (see `dyeCloth`). */
export function poseCloth<T extends THREE.Material>(material: T, time: { value: number }): T {
  const patch = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    patch.call(material, shader, renderer);
    shader.uniforms.uPoseTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${POSE_HEAD}`)
      .replace('#include <color_vertex>', `#include <color_vertex>\n${POSE_CLOTH}`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nif (limb > 0.5) objectNormal = poseTurn * objectNormal;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${POSE_PLACE}`);
  };
  material.customProgramCacheKey = () => 'wild-cloth';
  return material;
}
