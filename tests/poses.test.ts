// What the villagers do with their hands: which pose goes with which place, and how it reaches the shader.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COMING, LIMB, POSE, choosePose, deckHeights, findArms, findHands, posedBody, posedHead, toWater, writeCloth } from '../src/render/poses';
import { BASE_KIND, BUILDINGS, CITIZEN_BODIES, CITIZEN_CHILD_HEAD, CITIZEN_HEADS, CITIZEN_JOB_HEADS, CLOTH_COLORS, MAP_W, STAY_SECONDS, WORK_SECONDS, type BuildingKind } from '../src/sim/defs';
import { BUSY, VISITABLE, isBusyPlace, setStressWalkers } from '../src/sim/citizens';
import { citizenModel } from '../src/sim/looks';
import { deserialize, type SaveData } from '../src/sim/save';
import { step } from '../src/sim/sim';
import { insertBuilding, newGame, removeBuilding, type Building, type Citizen, type GameState } from '../src/sim/state';
import { isChild } from '../src/sim/variants';
import { bakeGlb, readModel } from '../tools/assets.mjs';
import packed from './fixtures/before-four-resources-attentive-3h.json';

const citizen = (id: number, more: Partial<Citizen> = {}): Citizen => ({
  id, home: 1, x: 40.5, y: 40.5, px: 40.5, py: 40.5, dirX: 0, dirY: 1, path: [], pi: 0, state: 'visiting', timer: 3, dest: 2, tint: 0, hidden: false, walking: false, ...more,
});
const ids = Array.from({ length: 200 }, (_, i) => i + 1);
const adult = ids.find((id) => !isChild({ id, home: 1 }))!, child = ids.find((id) => isChild({ id, home: 1 }))!;
const at = (kind: BuildingKind): Building => ({ kind }) as Building;

/** A village with open ground round (40, 40). */
function meadow(): GameState {
  const state = newGame(1);
  for (const b of [...state.buildings]) if (Math.abs(b.x - 40) < 8 && Math.abs(b.y - 40) < 8) removeBuilding(state, b.id);
  for (let y = 32; y < 48; y++) for (let x = 32; x < 48; x++) state.water[y * MAP_W + x] = 0;
  return state;
}

describe('the poses of the villagers', () => {
  it('follow from where a villager has stopped', () => {
    expect(choosePose(citizen(adult), at('field'))).toBe(POSE.hoe);
    expect(choosePose(citizen(adult), at('workshop_3'))).toBe(POSE.hammer);
    expect(choosePose(citizen(adult), at('sawmill'))).toBe(POSE.saw);
    expect(choosePose(citizen(adult), at('jetty'))).toBe(POSE.fish);
    expect(choosePose(citizen(adult), at('bench'))).toBe(POSE.sit);
    expect(choosePose(citizen(adult), at('market'))).toBe(POSE.none);
    expect(choosePose(citizen(child), at('fountain'))).toBe(POSE.play);
    expect(choosePose(citizen(child), at('workshop'))).toBe(POSE.none);
    for (const c of [citizen(adult, { walking: true, state: 'going' }), citizen(adult, { state: 'digging' })]) expect(choosePose(c, at('field'))).toBe(POSE.none);
    expect(choosePose(citizen(adult), undefined)).toBe(POSE.none);
    // At a Great Work they hammer only while there is something to do.
    expect(choosePose(citizen(adult, { working: true }), at('tower_of_light'))).toBe(POSE.hammer);
    expect(choosePose(citizen(adult), at('tower_of_light'))).toBe(POSE.none);
  });

  it('turn whoever fishes to open water, never to the boards of the jetty', () => {
    const state = meadow();
    const out = { x: 0, y: 0 };
    expect(toWater(state, 40.5, 40.5, out)).toBe(false);
    for (let y = 39; y < 42; y++) for (let x = 40; x < 43; x++) state.water[y * MAP_W + x] = 1;
    insertBuilding(state, 'jetty', 40, 39);
    expect(toWater(state, 40.5, 40.5, out)).toBe(true);
    expect(out.x).toBeGreaterThan(0.6);
    expect(Math.hypot(out.x, out.y)).toBeCloseTo(1);
  });

  it('stand on the boards of a jetty and a bridge, whose middle is the highest', () => {
    const state = meadow();
    insertBuilding(state, 'jetty', 40, 39);
    insertBuilding(state, 'bridge', 43, 39);
    const decks = deckHeights(state, 3);
    const h = (x: number, y: number): number => decks.get(y * MAP_W + x) ?? 0;
    expect([h(40, 39), h(40, 41)]).toEqual([0.2, 0.2]);
    expect(h(43, 40)).toBeGreaterThan(h(43, 39));
    expect(h(43, 39)).toBeCloseTo(h(43, 41));
    expect(h(41, 40)).toBe(0);
    expect(decks.size).toBe(BUILDINGS.jetty.h + BUILDINGS.bridge.w * BUILDINGS.bridge.h);
  });

  it('finds both arms of every body, and nothing else', () => {
    for (let age = 1; age <= 7; age++) {
      for (const body of CITIZEN_BODIES) {
        const key = citizenModel(body, age);
        const { positions } = bakeGlb(readModel(key)!)!;
        const limbs = findArms(positions);
        let right = 0, left = 0;
        for (let v = 0; v < limbs.length; v++) {
          if (limbs[v] === LIMB.body) continue;
          if (limbs[v] === LIMB.right) right++; else left++;
          expect(positions[v * 3 + 1]!, key).toBeGreaterThan(0.12);
          expect(Math.sign(positions[v * 3]!), key).toBe(limbs[v] === LIMB.right ? -1 : 1);
        }
        expect(right, key).toBe(left);
        expect(right / 3, key).toBeGreaterThanOrEqual(20);
        expect(right / 3, key).toBeLessThanOrEqual(40);
      }
    }
  });

  it('finds the two hands of every head', () => {
    const keys = [CITIZEN_CHILD_HEAD, ...Object.values(CITIZEN_JOB_HEADS), ...[1, 2, 3, 4, 5, 6, 7].flatMap((age) => CITIZEN_HEADS.map((h) => citizenModel(h, age)))];
    for (const key of keys) {
      const child = key === CITIZEN_CHILD_HEAD;
      const limbs = Array.from(findHands(bakeGlb(readModel(key)!)!.positions, child));
      for (const hand of child ? [LIMB.childRight, LIMB.childLeft] : [LIMB.rightHand, LIMB.leftHand]) expect(limbs.filter((l) => l === hand).length / 3, `${key} ${hand}`).toBe(20);
      expect(new Set(limbs).size, key).toBe(3);
    }
  });

  it('puts the tools into a body once, for a hundred triangles or so', () => {
    const baked = bakeGlb(readModel('citizen_body_a1')!)!;
    const source = new THREE.BufferGeometry();
    for (const [name, data] of [['position', baked.positions], ['normal', baked.normals], ['color', baked.colors]] as const) source.setAttribute(name, new THREE.Float32BufferAttribute(Float32Array.from(data), 3));
    const body = posedBody(source);
    const count = body.getAttribute('position').count;
    expect(count - source.getAttribute('position').count).toBeLessThanOrEqual(330);
    expect(new Set(body.getAttribute('limb').array)).toEqual(new Set([LIMB.body, LIMB.right, LIMB.left, LIMB.rod, LIMB.hammer, LIMB.hoe, LIMB.saw]));
    // A body whose models have not come yet stays as it is.
    const empty = new THREE.BufferGeometry();
    expect(posedBody(empty)).toBe(empty);
    expect(posedHead(empty, false)).toBe(empty);
  });

  it('carries the pose beside the colour of the cloth, and both can be read again', () => {
    const out = new Float32Array(3);
    for (const hex of CLOTH_COLORS.flat()) {
      const tint = new THREE.Color(hex);
      for (const pose of Object.values(POSE)) {
        writeCloth(out, 0, tint, pose, 0.4, 13);
        const code = Array.from(out, (v) => Math.floor(v * 0.5));
        expect(code).toEqual([pose, 13 % 8, Math.round(0.4 * COMING)]);
        expect(out[0]! - 2 * code[0]!).toBeCloseTo(tint.r, 4);
        expect(out[1]! - 2 * code[1]!).toBeCloseTo(tint.g, 4);
        expect(out[2]! - 2 * code[2]!).toBeCloseTo(tint.b, 4);
      }
    }
  });
});

describe('where villagers go', () => {
  const village = (): GameState => deserialize(structuredClone(packed) as unknown as SaveData)!;

  it('are every place that has a pose, whatever its tier, and they stay there longer', () => {
    for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
      if (choosePose(citizen(adult), at(kind)) !== POSE.none && VISITABLE.has(kind)) expect(isBusyPlace(kind), kind).toBe(true);
    }
    for (const base of BUSY) {
      expect(VISITABLE.has(base), base).toBe(true);
      for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) if (BASE_KIND[kind] === base) expect(VISITABLE.has(kind), kind).toBe(true);
      expect([adult, child].some((id) => choosePose(citizen(id), at(base)) !== POSE.none), base).toBe(true);
    }
    const state = village();
    const stays = { busy: 0, calls: 0 };
    const seen = new Map<number, string>();
    for (let i = 0; i < 4000; i++) {
      step(state, 0.1);
      for (const c of state.citizens) {
        const was = seen.get(c.id);
        seen.set(c.id, c.state);
        if (c.state !== 'visiting' || was !== 'going') continue;
        const busy = isBusyPlace(state.byId.get(c.dest)!.kind);
        const [min, max] = busy ? WORK_SECONDS : STAY_SECONDS;
        expect(c.timer).toBeGreaterThanOrEqual(min);
        expect(c.timer).toBeLessThanOrEqual(max);
        if (busy) stays.busy++; else stays.calls++;
      }
    }
    expect(stays.busy).toBeGreaterThan(stays.calls);
    expect(stays.calls).toBeGreaterThan(0);
  });

  it('change nothing in what the village earns, eats or feels', () => {
    const quiet = village(), crowded = village();
    // Forty more walkers roll many more dice, and none of the village's.
    setStressWalkers(crowded, 40);
    crowded.rng = quiet.rng;
    for (let i = 0; i < 4000; i++) { step(quiet, 0.1); step(crowded, 0.1); }
    const what = (s: GameState): unknown => [s.rng, s.coins, s.food, s.xp, s.time, s.merchant, s.buildings.map((b) => [b.id, b.happiness, b.residents])];
    expect(what(crowded)).toEqual(what(quiet));
  });
});
