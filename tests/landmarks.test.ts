// @ts-expect-error The tests run in Node; the game's types do not know it.
import { readFileSync } from 'node:fs';
// @ts-expect-error As above.
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { NO_SEA, riverAt } from '../src/sim/coast';
import { MAP_H, MAP_W } from '../src/sim/defs';
import { deserialize, type SaveData } from '../src/sim/save';
import { TOWNHALL_X, TOWNHALL_Y, newGame, townHall } from '../src/sim/state';
import { BorderLand } from '../src/render/border';
import { Ships } from '../src/render/harbour';
import { LANDMARK_KINDS } from '../src/sim/defs';
import { FINISHED, landmarkSite, landmarkSites, wayOut, type LandmarkSteps } from '../src/sim/landmarks';
import { findPath, throughWoods } from '../src/sim/path';
import { onPad } from '../src/render/landmarks';
import { ARRIVE, Landmarks, stepsFromLink } from '../src/render/landmarkview';
import { readLand } from '../src/render/landfile';
import type { ModelLibrary } from '../src/render/models';
import { landmarkModelKeys } from '../src/render/pack';
import { Terrain } from '../src/render/terrain';
import { LANDMARK_VIEW, WORLD_SPAN, fitView } from '../src/render/view';

const FILES = import.meta.glob<string>('./fixtures/before-the-sea-*.json', { query: '?raw', import: 'default', eager: true });
const SAVES = Object.values(FILES).map((text) => deserialize(JSON.parse(text) as SaveData)!);
const SEEDS = Array.from({ length: 200 }, (_, k) => k * 7919 + 101);
/** 200 villages by the sea, as many from before it with any of their eastern plots kept as land, and the old saves. */
const VILLAGES = [
  ...SEEDS.map((seed) => ({ seed, waterVersion: 3, headlands: 0 })),
  ...SEEDS.map((seed, k) => ({ seed, waterVersion: 2, headlands: (k * 37) & 0xff })),
  ...SAVES.map(({ seed, waterVersion, headlands }) => ({ seed, waterVersion, headlands })),
];
const lands = VILLAGES.map((village) => ({ name: JSON.stringify(village), land: new BorderLand(village) }));

describe('where the landmarks stand', () => {
  it('has a place for all twelve in every village, always the same one', () => {
    expect(SAVES).toHaveLength(3);
    for (const { name, land } of lands) {
      const sites = landmarkSites(land.village);
      expect(sites.map((s) => s.kind).sort(), name).toEqual([...LANDMARK_KINDS].sort());
      expect(landmarkSites({ ...land.village })).toEqual(sites);
    }
    // Villages differ in where they stand, and in which stands first.
    const first = new Set(lands.map(({ land }) => landmarkSites(land.village).find((s) => s.area === 'forest')!.kind));
    expect(first.size).toBe(3);
  });

  it('is never on the map, so never on land a village can own', () => {
    for (const { name, land } of lands) {
      for (const { kind, x, z, half } of landmarkSites(land.village)) {
        // The lighthouse has its place already.
        if (kind !== 'old_lighthouse') expect(Math.max(-x, x - MAP_W, -z, z - MAP_H), `${name} ${kind}`).toBeGreaterThanOrEqual(half + 0.2);
      }
    }
  });

  it('can be brought to the middle of the screen at the usual zoom, whatever the screen and the menu', () => {
    for (const [width, height] of [[852, 393], [932, 430], [667, 375], [1180, 820], [1920, 1080]] as const) {
      for (const cover of [0, height * 0.3]) {
        for (const { name, land } of lands) {
          for (const { kind, x, z } of landmarkSites(land.village)) {
            const view = { x, z, span: 18 };
            fitView(view, width, height, MAP_W, MAP_H, 6, 40, cover, LANDMARK_VIEW);
            expect(view, `${name} ${kind} on ${width}x${height}`).toEqual({ x, z, span: 18 });
          }
        }
      }
    }
    // Without landmarks the view keeps its old limits.
    const view = { x: MAP_W + 3, z: MAP_H + 3, span: 18 };
    fitView(view, 852, 393, MAP_W, MAP_H, 6, 40);
    expect(view).toEqual({ x: MAP_W, z: MAP_H, span: 18 });
  });

  it('hides no landmark behind another', () => {
    for (const { name, land } of lands) {
      const sites = landmarkSites(land.village);
      for (const front of sites) {
        for (const back of sites) {
          const up = (front.x + front.z - back.x - back.z) / Math.sqrt(6);
          if (front === back || up < 0 || up > 5) continue;
          const aside = Math.abs(front.x - front.z - back.x + back.z) / Math.SQRT2;
          expect(aside, `${name} ${front.kind} before ${back.kind}`).toBeGreaterThan((front.half + back.half) * 0.75);
        }
      }
    }
  });

  it('leaves the road free where the merchant and the caravan come into sight, seven tiles past the edge', () => {
    for (const { land } of lands) {
      const { x, half } = landmarkSites(land.village).find((s) => s.kind === 'stone_bridge')!;
      expect(x + half).toBeLessThan(-7.5);
    }
  });

  it('shows whole in the view from high up on a phone held sideways', () => {
    // The camera looks along -(1, 1, 1): ground x + z further up the screen, x - z across it; what is `tall` rises above its ground.
    const [tall, aspect] = [6, 852 / 393];
    for (const { name, land } of lands) {
      for (const { kind, x, z, half } of landmarkSites(land.village)) {
        const up = ((MAP_W + MAP_H) / 2 - (x + z)) / Math.sqrt(6);
        const across = Math.abs(x - z) / Math.SQRT2;
        // The lighthouse stands on its cape, off to the right.
        if (kind === 'old_lighthouse') continue;
        expect(up + tall * Math.sqrt(2 / 3), `${name} ${kind}`).toBeLessThan(WORLD_SPAN / 2);
        expect(up - half, `${name} ${kind}`).toBeGreaterThan(-WORLD_SPAN / 2);
        expect(across + half, `${name} ${kind}`).toBeLessThan((WORLD_SPAN / 2) * aspect);
      }
    }
  });

  it('is on dry ground clear of river and road, but for what belongs in the water or on the road', () => {
    for (const { name, land } of lands) {
      for (const { kind, x, z, half } of landmarkSites(land.village)) {
        const at = `${name} ${kind}`;
        for (const dx of [-1, 1]) for (const dz of [-1, 1]) expect(riverAt(land.village, Math.floor(x + dx), Math.floor(z + dz)), at).toBe(false);
        if (kind === 'sunken_harbour' || kind === 'whale_bones') {
          for (const dx of [-1.5, 1.5]) for (const dz of [-1.5, 1.5]) expect(land.inland(x + dx, z + dz), at).toBeLessThan(0);
        } else if (kind !== 'old_lighthouse') expect(land.inland(x, z), at).toBeGreaterThan(half + 0.7);
        if (x < 0) {
          const off = Math.abs(z - land.roadZ(x));
          if (kind === 'travellers_inn') expect(off, at).toBeGreaterThan(half + 1);
          else expect(off, at).toBeLessThan(0.01);
        }
      }
    }
  });

  it('leaves room between any two of them', () => {
    for (const { name, land } of lands) {
      const sites = landmarkSites(land.village);
      for (const a of sites) for (const b of sites) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z), `${name} ${a.kind} ${b.kind}`).toBeGreaterThan(a.half + b.half + 0.9);
    }
  });

  it('leaves the ships their lanes and their berths', () => {
    const models = { get: () => new THREE.BoxGeometry(1, 1, 3).toNonIndexed(), still: new Map(), parts: new Map(), resolve: (key: string) => key, has: () => true } as unknown as ModelLibrary;
    for (const state of [...SAVES, ...SEEDS.slice(0, 12).map((seed) => newGame(seed))]) {
      const land = new BorderLand(state);
      const wet = landmarkSites(land.village).filter((s) => s.kind === 'sunken_harbour' || s.kind === 'whale_bones');
      const ships = new Ships(new THREE.Scene(), models, () => {});
      const hall = townHall(state)!;
      ships.chart(land);
      ships.moor(state, land, hall.x + 1.5, hall.y + 1.5);
      for (const { kind, x, z } of wet) for (const b of ships.berths) expect(Math.hypot(b.x - x, b.z - z), `${state.seed} ${kind} berth`).toBeGreaterThan(5);
      for (let time = 0; time < 400; time++) {
        ships.update(time, 1, 0.3, () => true);
        for (const { kind, x, z, half } of wet) for (const w of ships.wakes) if (w.x < 1e4) expect(Math.hypot(w.x - x, w.y - z), `${state.seed} ${kind} at ${time}`).toBeGreaterThan(half + 0.6);
      }
    }
  });

  it('can be walked to from the town hall of a new village, nearly every one', () => {
    let reached = 0;
    const states = SEEDS.slice(0, 12).map((seed) => newGame(seed));
    for (const state of [...SAVES, ...states]) {
      for (const kind of LANDMARK_KINDS) {
        const way = wayOut(landmarkSite(state, kind)!, (x, y) => throughWoods(state, x, y));
        expect(way, `${state.seed} ${kind}`).toBeGreaterThanOrEqual(0);
        if (!states.includes(state)) continue;
        if (findPath(state, TOWNHALL_X, TOWNHALL_Y + 3, { x: way % MAP_W, y: Math.floor(way / MAP_W), w: 1, h: 1 }, undefined, true)) reached++;
      }
    }
    expect(reached / (states.length * LANDMARK_KINDS.length)).toBeGreaterThan(0.95);
  });

  it('has none by a coast that is not there', () => {
    const sites = landmarkSites({ seed: 5, waterVersion: 2, headlands: NO_SEA });
    expect(sites.map((s) => s.area)).not.toContain('coast');
    expect(sites).toHaveLength(9);
  });
});

const bytes = gunzipSync(readFileSync('public/land.bin'));
const file = readLand(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
const terrainOf = (land: BorderLand): Terrain => new Terrain(file, land, (x, z, h, slope) => land.wood(x, z, h, slope));

describe('the ground they stand on', () => {
  it('is level and clear of woods, and as it always was in a village without them', () => {
    for (const village of [VILLAGES[0]!, VILLAGES[205]!, VILLAGES[VILLAGES.length - 1]!]) {
      const land = new BorderLand(village, true);
      expect(land.landmarks).toEqual(landmarkSites(village));
      const terrain = terrainOf(land);
      for (const site of land.landmarks) {
        if (!onPad(site)) continue;
        const ground = terrain.heightAt(site.x, site.z);
        for (let a = 0; a < 6.3; a += 0.5) {
          const [x, z] = [site.x + Math.cos(a) * site.half, site.z + Math.sin(a) * site.half];
          if (x >= 0 || z <= 0 || z >= MAP_H) expect(Math.abs(terrain.heightAt(x, z) - ground), `${site.kind} at ${a}`).toBeLessThan(0.12);
          expect(terrain.woodAt(x, z), site.kind).toBeLessThan(0.05);
        }
      }
      const bare = new BorderLand(village);
      expect(bare.landmarks).toHaveLength(0);
      const plain = terrainOf(bare);
      // Far from any of them nothing differs.
      for (let x = -40; x < MAP_W + 40; x += 3) for (const z of [-30, -20, MAP_H + 20, MAP_H + 34]) expect(terrain.heightAt(x, z)).toBeCloseTo(plain.heightAt(x, z), 5);
    }
  });
});

describe('how they are drawn', () => {
  const land = new BorderLand(VILLAGES[0]!, true);
  const terrain = terrainOf(land);
  /** A stand-in for the model library: every model a box, their pack there once asked for. */
  const setup = (landmarks = land) => {
    const scene = new THREE.Scene();
    const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    box.setAttribute('color', new THREE.BufferAttribute(new Float32Array(36 * 3), 3));
    const asked: string[] = [];
    const models = {
      hasLandmarks: false, asked, still: new Map(), parts: new Map(),
      get: () => box,
      ensureLandmarks() { this.hasLandmarks = true; asked.push('pack'); return Promise.resolve(true); },
    };
    const marks = new Landmarks(scene, models as unknown as ModelLibrary, new THREE.MeshLambertMaterial());
    marks.place(landmarks, terrain);
    const frame = (steps: LandmarkSteps, clock: number, wide = false, shows = true): number => {
      marks.sync(steps, clock);
      marks.update(wide, clock, () => shows, 0, 0, 0, 0);
      return scene.children.filter((m) => m.visible && m.layers.test(new THREE.Layers())).length;
    };
    return { marks, asked, frame, scene };
  };
  const all = (step: number): LandmarkSteps => Object.fromEntries(LANDMARK_KINDS.map((k) => [k, step]));

  it('draws and loads nothing in a village without any', () => {
    const { marks, asked, scene } = setup(new BorderLand(VILLAGES[0]!));
    expect(marks.any).toBe(false);
    expect(scene.children).toHaveLength(0);
    expect(asked).toHaveLength(0);
  });

  it('asks for the pack after the first frame, then draws one mesh each up close and one for all from high up', () => {
    const { asked, frame, marks } = setup();
    expect(frame(all(2), 0)).toBe(0);
    expect(asked).toHaveLength(0);
    frame(all(2), 0.1);
    expect(asked).toHaveLength(1);
    expect(frame(all(2), 0.2)).toBe(12);
    expect(frame(all(2), 0.3, true)).toBe(1);
    expect(frame(all(2), 0.4, false, false)).toBe(0);
    // Not finished: no lamp is lit yet, the lighthouse is dark.
    const spots: number[] = [];
    marks.lamps(spots);
    expect(spots).toHaveLength(0);
    expect(marks.lamp).toBeNull();
  });

  it('shows a step done while the village runs once the camera is there, and tells of it once', () => {
    const { marks, frame } = setup();
    const told: string[] = [];
    marks.onStep = (site, step) => told.push(`${site.kind} ${step}`);
    marks.onShow = (site, y, step) => told.push(`shown ${site.kind} ${step} ${y > -1}`);
    for (const t of [0, 0.1, 0.2]) frame({ old_lighthouse: 2 }, t);
    expect(told).toHaveLength(0);
    for (let t = 1; t < 1 + ARRIVE - 0.05; t += 0.1) frame({ old_lighthouse: 3 }, t);
    expect(told).toEqual(['old_lighthouse 3']);
    expect(marks.lamp).toBeNull();
    for (let t = 1 + ARRIVE; t < 4; t += 0.1) frame({ old_lighthouse: 3 }, t);
    expect(told).toEqual(['old_lighthouse 3', 'shown old_lighthouse 3 true']);
    expect(marks.lamp).toBeGreaterThan(1.8);
  });

  it('reads the steps of the test link', () => {
    expect(stepsFromLink('')).toBeNull();
    expect(stepsFromLink('?landmarks=3')).toEqual(all(FINISHED));
    expect(stepsFromLink('?a=1&landmarks=hollow_tree:2,ice_cave:1,nonsense:3,star_watch:9')).toEqual({ hollow_tree: 2, ice_cave: 1 });
    expect(Object.keys(stepsFromLink('?landmarks=__proto__:3,constructor:2,hollow_tree:0')!)).toEqual(['hollow_tree']);
  });

  it('has a model and a far model for every step', () => {
    expect(landmarkModelKeys()).toHaveLength(96);
  });
});
