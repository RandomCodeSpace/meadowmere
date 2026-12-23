// What the late ages put on the land outside the town: where it stands, in many villages, and the train's timetable.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
// @ts-expect-error The tests run in Node; the game's types do not know it.
import { readFileSync } from 'node:fs';
// @ts-expect-error As above.
import { gunzipSync } from 'node:zlib';
import { BORDER, BorderLand } from '../src/render/border';
import { Countryside, SEEN, planCountry, timetable, type Country } from '../src/render/countryside';
import { readLand } from '../src/render/landfile';
import { ModelLibrary } from '../src/render/models';
import { LAND_MODELS, allModelKeys, packAgeOf, type PackedModel } from '../src/render/pack';
import { Terrain } from '../src/render/terrain';
import { MAP_H, MAP_W } from '../src/sim/defs';
import { GARDEN_HALF, windGardenSite } from '../src/sim/greatworks';
import { newGame, RIVER_HALF } from '../src/sim/state';
import { readModel } from '../tools/assets.mjs';

const bytes = gunzipSync(readFileSync('public/land.bin'));
const file = readLand(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
const landOf = (seed: number): BorderLand => new BorderLand(newGame(seed), true);
const outside = (x: number, z: number): number => Math.max(-x, x - MAP_W, -z, z - MAP_H);

describe('the country round the town', () => {
  const seeds = [101, 7, 20261221, 4711, 99, 31337];
  const plans: { seed: number; land: BorderLand; terrain: Terrain; plan: Country }[] = seeds.map((seed) => {
    const land = landOf(seed);
    const terrain = new Terrain(file, land, (x, z, h, slope) => land.wood(x, z, h, slope));
    return { seed, land, terrain, plan: planCountry(land, (x, z) => terrain.heightAt(x, z), [], []) };
  });

  it('hangs no garden before a landmark or the Wind Garden, as the player sees it', () => {
    for (const { seed, land, terrain, plan } of plans) {
      const works = windGardenSite(land.village)!;
      const sights = [...land.landmarks.map((l) => ({ ...l, y: Math.max(0, terrain.heightAt(l.x, l.z)), tall: 2 })), { ...works, kind: 'wind_garden', half: GARDEN_HALF, y: 0, tall: 7 }];
      // On the screen a tile up is a tile back.
      for (const g of plan.gardens) for (const s of sights) for (let up = 0; up <= s.tall; up += 0.5) {
        const k = g.y - s.y - up;
        expect(Math.hypot(g.x - k - s.x, g.z - k - s.z), `${seed} ${s.kind}`).toBeGreaterThan(s.half + 1.2);
      }
    }
  });

  it('stands past the edge of the map, clear of the landmarks, the river and each other', () => {
    for (const { seed, land, plan } of plans) {
      const things = [...plan.pylons.map((s) => ({ ...s, room: 0.5 })), ...plan.turbines.map((s) => ({ ...s, room: 0.6 })), ...plan.rows.map((s) => ({ ...s, room: 1.5 }))];
      for (const s of [...things, ...plan.gardens.map((g) => ({ ...g, room: 1.4 }))]) {
        expect(outside(s.x, s.z), `${seed}`).toBeGreaterThan(s.room);
        for (const l of land.landmarks) expect(Math.hypot(l.x - s.x, l.z - s.z), `${seed} ${l.kind}`).toBeGreaterThan(l.half + s.room - 0.2);
      }
      for (const s of things) expect(land.riverDistance(s.x, s.z), `${seed}`).toBeGreaterThan(RIVER_HALF);
      for (const [i, a] of plan.turbines.entries()) for (const b of plan.turbines.slice(0, i)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(5);
    }
  });

  it('hides nothing of the land behind what stands in the sea or hangs over it', () => {
    for (const { seed, land, plan } of plans) {
      for (const s of [...plan.turbines.map((t) => ({ ...t, y: 0 })), ...plan.gardens]) {
        if (s.x < MAP_W) continue;
        for (let high = s.y; high < Math.max(7, s.y + 2); high += 0.5) {
          const x = s.x - high, z = s.z - high;
          if (x < MAP_W && z >= 0) expect(land.inland(x, z), `${seed} ${s.x} ${s.z}`).toBeLessThan(0);
        }
      }
    }
  });

  it('has a few of each in every village', () => {
    for (const { seed, plan } of plans) {
      expect(plan.pylons.length, `${seed} pylons`).toBeGreaterThanOrEqual(6);
      expect(plan.turbines.length, `${seed} turbines`).toBeGreaterThanOrEqual(5);
      expect(plan.rows.length, `${seed} sun rows`).toBeGreaterThanOrEqual(3);
      expect(plan.gardens.length, `${seed} gardens`).toBeGreaterThanOrEqual(3);
    }
  });

  it('runs the railway beside the old road on level ground, so gently that a stiff train keeps to the rails', () => {
    for (const { seed, land, terrain } of plans) {
      for (let x = -1; x > -BORDER + 1; x--) {
        expect(land.railZ(x) - land.roadZ(x), `${seed} at ${x}`).toBeGreaterThan(2.5);
        expect(Math.abs(terrain.heightAt(x, land.railZ(x))), `${seed} at ${x}`).toBeLessThan(0.05);
        const middle = (land.railZ(x) + land.railZ(Math.max(-BORDER, x - 7))) / 2;
        if (x > -BORDER + 8) expect(Math.abs(land.railZ(x - 3.5) - middle), `${seed} at ${x}`).toBeLessThan(0.16);
      }
      for (const l of land.landmarks) if (l.x < 0) expect(Math.abs(land.railZ(l.x) - l.z), `${seed} ${l.kind}`).toBeGreaterThan(l.half * 0.75 + 0.4);
    }
  });

  it('flies the airships round the map, never over it, and clear of the hills', () => {
    for (const { seed, terrain, plan } of plans) {
      for (const s of plan.flight) {
        // It is three tiles high: nothing on the map lies behind it, as the viewer sees it.
        for (let high = s.y; high < s.y + 3; high += 0.5) expect(outside(s.x - high, s.z - high), `${seed} at ${s.x} ${s.z}`).toBeGreaterThan(-0.6);
        expect(s.y - terrain.heightAt(s.x, s.z), `${seed}`).toBeGreaterThan(1.5);
        expect(s.y).toBeGreaterThan(5);
        expect(s.y).toBeLessThan(10);
      }
      const gaps = plan.flight.map((s, i) => Math.abs(s.y - plan.flight[(i + 1) % plan.flight.length]!.y));
      expect(Math.max(...gaps), `${seed}`).toBeLessThan(1);
    }
  });

  it('turns the wires to the viewer', () => {
    const { land, terrain } = plans[0]!;
    const scene = new THREE.Scene();
    const lib = new ModelLibrary();
    lib.assemble([{ name: 'land_pylon_a5', lit: null, positions: new Float32Array(9), normals: new Float32Array(9), colors: new Float32Array(9) }]);
    const country = new Countryside(scene, lib, new THREE.MeshLambertMaterial());
    country.place(land, (x, z) => terrain.heightAt(x, z), [], []);
    country.update(0, 0.1, 5, 0.5, false, false, () => true);
    const wires = (scene.children[0] as THREE.InstancedMesh).geometry.getAttribute('position');
    expect(wires.count).toBeGreaterThan(500);
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let v = 0; v < wires.count; v += 3) {
      a.fromBufferAttribute(wires, v); b.fromBufferAttribute(wires, v + 1).sub(a); c.fromBufferAttribute(wires, v + 2).sub(a);
      const facing = b.cross(c);
      expect(facing.x + facing.y + facing.z).toBeGreaterThan(0);
    }
  });

  it('brings the train in slowly, lets it stand, and takes it away again without a jump', () => {
    let last = timetable(0).away, stood = 0, gone = 0, most = 0;
    for (let t = 0.1; t < 400; t += 0.1) {
      const { away } = timetable(t);
      if (Math.abs(away - last) < 20) most = Math.max(most, Math.abs(away - last));
      if (away === 0) stood++;
      if (away >= BORDER) gone++;
      last = away;
    }
    expect(most).toBeLessThan(0.35);
    expect(stood).toBeGreaterThan(200);
    expect(gone).toBeGreaterThan(200);
  });

  it('packs every model with its own age, and draws each thing in its ages only', () => {
    const packed = allModelKeys();
    for (const key of LAND_MODELS) {
      expect(readModel(key), key).not.toBeNull();
      expect(packed).toContain(key);
      expect(packAgeOf(key)).toBe(Number(key.slice(-1)));
    }
    const stub = (name: string, part?: PackedModel['part']): PackedModel => ({
      name, part, lit: null, positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), colors: new Float32Array(9).fill(0.5),
    });
    const lib = new ModelLibrary();
    const turning = { pivot: [0, 0, 0], axis: [0, 1, 0], offset: [0, 0, 0] } as NonNullable<PackedModel['part']>;
    lib.assemble([...LAND_MODELS.map((key) => stub(key)), stub('land_turbine_a6__rotor', turning), stub('land_garden_a7__rings', turning)]);
    const country = new Countryside(new THREE.Scene(), lib, new THREE.MeshLambertMaterial());
    const { land, terrain } = plans[0]!;
    country.place(land, (x, z) => terrain.heightAt(x, z), [], []);
    const draws = (age: number, far = false): number => {
      country.update(45, 0.1, age, 0.5, far, false, () => true);
      return country.visible;
    };
    expect([1, 2, 3].map((age) => draws(age))).toEqual([0, 0, 0]);
    // The ear hears it wherever the eye looks: once around, one whistle, on its way in; nothing while it stands or is gone.
    const heard = new Set<number>();
    let quiet = 0;
    for (let t = 200; t < 200 + 132; t += 0.5) {
      country.update(t, 0.5, 4, 0.5, false, false, () => false);
      const train = country.sounding;
      if (!train) quiet += 0.5;
      else { heard.add(train.calls); expect(train.pace).toBeLessThanOrEqual(1); }
    }
    expect(heard.size).toBe(2);
    expect(quiet).toBeGreaterThan(60);
    country.update(45, 0.1, 3, 0.5, false, false, () => true);
    expect(country.sounding).toBeNull();
    // Track and train; those with wires; turbines and panels on three or four sides with their rotors; and what flies.
    expect(draws(4)).toBe(2);
    expect(draws(5)).toBe(3);
    expect(draws(5, true)).toBe(2);
    expect(draws(6)).toBeLessThanOrEqual(5);
    expect(draws(6, true)).toBe(2);
    expect(draws(7)).toBeLessThanOrEqual(8);
    // From high up: all that stands still, the rotors, the airships and the gardens.
    expect(draws(7, true)).toBe(4);
    expect(Object.keys(SEEN)).toHaveLength(6);
  });
});
