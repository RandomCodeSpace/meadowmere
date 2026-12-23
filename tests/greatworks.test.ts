// The Great Works: where the Wind Garden lies, and how the three are drawn.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import parts from '../art/parts.json';
import { BorderLand } from '../src/render/border';
import { GreatWorksView, MILLS, worksFromLink, worksToLookAt } from '../src/render/greatworkview';
import { Ships } from '../src/render/harbour';
import { ARRIVE } from '../src/render/landmarkview';
import type { ModelLibrary } from '../src/render/models';
import { motionOf, rideAt } from '../src/render/motion';
import { LANDMARK_VIEW, WORLD_SPAN, spanFor } from '../src/render/view';
import { NO_SEA, seaAt } from '../src/sim/coast';
import { GREAT_WORK_KINDS, GREAT_WORK_STEPS, MAP_H, MAP_W } from '../src/sim/defs';
import { GARDEN_HALF, windGardenSite, type GreatWorks } from '../src/sim/greatworks';
import { landmarkSites } from '../src/sim/landmarks';
import { newGame, tileIndex, townHall } from '../src/sim/state';

const SEEDS = Array.from({ length: 200 }, (_, k) => k * 7919 + 101);
/** Villages by the sea, and as many from before it with any of their eastern plots kept as land. */
const VILLAGES = [
  ...SEEDS.map((seed) => ({ seed, waterVersion: 3, headlands: 0 })),
  ...SEEDS.map((seed, k) => ({ seed, waterVersion: 2, headlands: (k * 37) & 0xff })),
];

describe('where the Wind Garden lies', () => {
  it('is in open water past the edge of every village, clear of the landmarks and within reach of the view', () => {
    for (const village of VILLAGES) {
      const name = JSON.stringify(village);
      const site = windGardenSite(village)!;
      expect(site, name).not.toBeNull();
      expect(site.x - GARDEN_HALF, name).toBeGreaterThan(MAP_W);
      for (let a = 0; a < 16; a++) {
        const x = site.x + Math.cos(a * Math.PI / 8) * (GARDEN_HALF - 0.5), z = site.z + Math.sin(a * Math.PI / 8) * (GARDEN_HALF - 0.5);
        expect(seaAt(village, Math.floor(x), Math.floor(z)), `${name} ${a}`).toBe(true);
      }
      for (const { kind, x, z, half } of landmarkSites(village)) expect(Math.hypot(x - site.x, z - site.z), `${name} ${kind}`).toBeGreaterThan(half + GARDEN_HALF);
      // No further from the middle of the screen than a garden's width, and whole in the view from high up on a phone.
      expect(site.x - (MAP_W + LANDMARK_VIEW), name).toBeLessThan(GARDEN_HALF);
      expect((site.x + site.z - (MAP_W + MAP_H) / 2) / Math.sqrt(6) + GARDEN_HALF, name).toBeLessThan(WORLD_SPAN / 2);
      expect((site.x - site.z) / Math.SQRT2 + GARDEN_HALF, name).toBeLessThan((WORLD_SPAN / 2) * (852 / 393));
      expect(windGardenSite(village)).toEqual(site);
    }
  });

  it('is nowhere without a sea', () => {
    expect(windGardenSite({ seed: 5, waterVersion: 2, headlands: NO_SEA })).toBeNull();
  });

  it('is left free by the ships', () => {
    const models = { get: () => new THREE.BoxGeometry(1, 1, 3).toNonIndexed(), still: new Map(), parts: new Map(), resolve: (key: string) => key, has: () => true } as unknown as ModelLibrary;
    for (const state of SEEDS.slice(0, 12).map((seed) => newGame(seed))) {
      const land = new BorderLand(state);
      const site = windGardenSite(state)!;
      const ships = new Ships(new THREE.Scene(), models, () => {});
      const hall = townHall(state)!;
      ships.chart(land);
      ships.moor(state, land, hall.x + 1.5, hall.y + 1.5);
      expect(ships.berths, `${state.seed}`).toHaveLength(2);
      for (const b of ships.berths) expect(Math.hypot(b.x - site.x, b.z - site.z), `${state.seed} berth`).toBeGreaterThan(GARDEN_HALF + 2);
      for (let time = 0; time < 400; time++) {
        ships.update(time, 1, 0.3, () => true);
        for (const w of ships.wakes) if (w.x < 1e4) expect(Math.hypot(w.x - site.x, w.y - site.z), `${state.seed} at ${time}`).toBeGreaterThan(GARDEN_HALF + 1.2);
      }
    }
  });
});

describe('how they are drawn', () => {
  const state = newGame(101);
  /** A stand-in for the model library: every model a box with the moving parts of the art, each pack there a moment after it is asked for. */
  const setup = (village = state) => {
    const scene = new THREE.Scene();
    const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    const packs = new Set<string>();
    const asked: string[] = [];
    const moving = new Map<string, object[]>();
    for (const [key, { axis, offset }] of Object.entries(parts)) {
      const [model] = key.split('__') as [string];
      moving.set(model, [...(moving.get(model) ?? []), { key, idle: true, axis: new THREE.Vector3(...axis as [number, number, number]), rest: new THREE.Matrix4().makeTranslation(...offset as [number, number, number]) }]);
    }
    const models = {
      still: new Map(), parts: moving, get: () => box, hasWork: (kind: string) => packs.has(kind),
      ensureWork(kind: string) { asked.push(kind); return Promise.resolve(true); },
    };
    const view = new GreatWorksView(scene, models as unknown as ModelLibrary, new THREE.MeshLambertMaterial());
    view.place(village);
    const frame = (works: GreatWorks | undefined, clock: number, wide = false, shows = true): THREE.InstancedMesh[] => {
      view.sync(works, clock);
      view.update(wide, clock, () => shows, 0, 0, 0, 0);
      return scene.children.filter((m) => m.visible && m.layers.test(new THREE.Layers())) as THREE.InstancedMesh[];
    };
    return { view, scene, asked, frame, arrive: () => { for (const kind of GREAT_WORK_KINDS) packs.add(kind); } };
  };
  const all = (step: number): GreatWorks => Object.fromEntries(GREAT_WORK_KINDS.map((kind, k) => [kind, { step, x: 40 + 9 * k, y: 40 }]));

  it('draws and loads nothing in a village that has begun none', () => {
    const { scene, asked, frame } = setup();
    frame(undefined, 0);
    frame({}, 1);
    expect(scene.children).toHaveLength(0);
    expect(asked).toHaveLength(0);
  });

  it('rings the place of the Wind Garden while it waits for its first goods, and a finger finds it there', () => {
    const { scene, frame, view } = setup();
    // The ground as it lies on the screen, ten pixels a tile.
    const project = (x: number, y: number): { x: number; y: number } => ({ x: x * 10, y: y * 10 });
    const at = windGardenSite(newGame(7))!;
    const touch = (dx: number, dy: number) => view.pick(at.x * 10 + dx, at.z * 10 + dy, 10, project);
    frame({}, 0);
    expect(touch(0, 0)).toBeNull();
    view.gardenOpen = true;
    frame({}, 1);
    expect(scene.children).toHaveLength(1);
    expect(touch(0, 0)).toBe('wind_garden');
    expect(touch(12, 8)).toBe('wind_garden');
    expect(touch(200, 0)).toBeNull();
    // Off the screen, or from high up, it draws nothing.
    frame({}, 2, false, false);
    expect(scene.children).toHaveLength(0);
    frame({}, 3, true);
    expect(scene.children).toHaveLength(0);
  });

  it('has the models of one in time for its first step: it asks when the place is chosen, and draws nothing yet', () => {
    const { scene, asked, frame, view } = setup();
    frame({ tower_of_light: { step: 0, x: 40, y: 40 } }, 0);
    expect(scene.children).toHaveLength(0);
    expect(asked).toEqual(['tower_of_light']);
    expect(view.drawn('tower_of_light')).toBe(0);
  });

  it('tells the camera how tall a step is, and the camera goes back until all of it shows', () => {
    const { frame, view, arrive } = setup();
    let told = 0;
    view.onStep = (site) => { told = site.tall; };
    arrive();
    frame({ sky_lift: { step: 1, x: 40, y: 40 } }, 0);
    frame({ sky_lift: { step: 2, x: 40, y: 40 } }, 1);
    // The box of the stand-in reaches half a tile up.
    expect(told).toBe(0.5);
    expect(view.tall('sky_lift')).toBe(0.5);
    expect(view.tall('tower_of_light')).toBe(0);
    // Seen from the fixed camera, what is one tile tall takes √⅔ of a tile of the screen.
    for (const tall of [0.5, 10.4, 26]) for (const pixels of [150, 260]) expect((tall * Math.sqrt(2 / 3) * 393) / spanFor(tall, pixels, 393)).toBeLessThan(pixels);
    // The usual view is wide enough for all that is low.
    expect(spanFor(1.2, 190, 393)).toBeLessThan(18);
  });

  it('asks once for the pack of a work that is begun, and for no other', () => {
    const { asked, frame } = setup();
    for (let t = 0; t < 5; t++) expect(frame({ sky_lift: { step: 3, x: 40, y: 40 } }, t)).toHaveLength(0);
    expect(asked).toEqual(['sky_lift']);
  });

  it('draws each once, with one more draw for what moves, and one from high up', () => {
    const { frame, arrive, scene } = setup();
    arrive();
    expect(frame(all(8), 0).map((m) => m.name).sort()).toEqual([
      'sky_lift_8', 'sky_lift_8__cabin', 'tower_of_light_8', 'tower_of_light_8__lamps', 'wind_garden_8', 'wind_garden_8__rotor',
    ]);
    expect(frame(all(8), 0.1).find((m) => m.name === 'wind_garden_8__rotor')!.count).toBe(MILLS.length);
    expect(frame(all(8), 0.2, true).map((m) => m.name)).toEqual(expect.arrayContaining(['tower_of_light_8_far', 'wind_garden_8_far', 'sky_lift_8_far']));
    expect(frame(all(8), 0.3, true)).toHaveLength(3);
    expect(frame(all(8), 0.4, false, false)).toHaveLength(0);
    // Another village: nothing of them is left.
    frame({}, 0.5);
    expect(scene.children).toHaveLength(0);
  });

  it('still draws the Sky Lift when only its stem is on the screen', () => {
    const { view, frame, arrive, scene } = setup();
    arrive();
    frame({ sky_lift: { step: 8, x: 40, y: 40 } }, 0);
    const lift = scene.children.find((m) => m.name === 'sky_lift_8')!;
    (view as unknown as { shown: { kind: string; tall: number }[] }).shown.find((s) => s.kind === 'sky_lift')!.tall = 26;
    // The ground on the screen lies 20 tiles behind its foot.
    view.update(false, 1, (x, z, room) => Math.hypot(x - 21.5, z - 21.5) < room, 0, 0, 0, 0);
    expect(lift.visible).toBe(true);
    view.update(false, 1, (x, z, room) => Math.hypot(x - 61.5, z - 61.5) < room, 0, 0, 0, 0);
    expect(lift.visible).toBe(false);
  });

  it('shows a step done while the village runs once the camera is there, and tells of it once', () => {
    const { view, frame, arrive } = setup();
    const told: string[] = [];
    view.onStep = (_site, kind, step) => told.push(`${kind} ${step}`);
    view.onShow = (_site, step) => told.push(`shown ${step}`);
    frame(undefined, 0);
    // The first step waits for its pack too.
    frame({ tower_of_light: { step: 1, x: 40, y: 40 } }, 1);
    expect(told).toEqual([]);
    arrive();
    for (let t = 2; t < 2 + ARRIVE - 0.05; t += 0.1) expect(frame({ tower_of_light: { step: 1, x: 40, y: 40 } }, t)).toHaveLength(0);
    for (let t = 2 + ARRIVE; t < 5; t += 0.1) expect(frame({ tower_of_light: { step: 1, x: 40, y: 40 } }, t)).toHaveLength(1);
    expect(told).toEqual(['tower_of_light 1', 'shown 1']);
    // Loaded with a village it simply stands there, and moved it stands elsewhere without a word.
    view.place(state);
    frame({ tower_of_light: { step: 5, x: 40, y: 40 } }, 6);
    frame({ tower_of_light: { step: 5, x: 50, y: 40 } }, 7);
    expect(told).toHaveLength(2);
  });

  it('burns more lamps from step to step, and lights the ground of the town', () => {
    const { view, frame, arrive } = setup();
    arrive();
    const burning = (step: number) => {
      frame(undefined, 0);
      view.place(state);
      frame(all(step), 1);
      const glows: number[] = [], pools: number[] = [];
      view.lights(glows, pools);
      expect(glows.length % 4 + pools.length % 4).toBe(0);
      return { glows: glows.length / 4, widest: Math.max(0, ...pools.filter((_, i) => i % 4 === 2)) };
    };
    const steps = Array.from({ length: GREAT_WORK_STEPS }, (_, i) => burning(i + 1));
    for (let i = 1; i < steps.length; i++) expect(steps[i]!.glows, `step ${i + 1}`).toBeGreaterThanOrEqual(steps[i - 1]!.glows);
    expect(steps[7]!.widest).toBeGreaterThan(12);
  });

  it('turns its rotors where the art has the mills, and takes the cabin up the whole stem', () => {
    // The rotor is a model of the great mill in the middle, the first of them.
    for (const step of [4, 5, 6, 7, 8]) {
      const { offset } = parts[`wind_garden_${step}__rotor` as keyof typeof parts];
      offset.forEach((v, k) => expect(MILLS[0]![k as 0 | 1 | 2], `step ${step}`).toBeCloseTo(v, 1));
      for (const part of ['lamps', 'rotor', 'cabin']) expect(motionOf(`x__${part}`), part).not.toBeNull();
    }
    const { from, reach } = motionOf('sky_lift_8__cabin')!;
    expect(rideAt(0)).toBe(0);
    expect(rideAt(1)).toBe(1);
    const foot = parts.sky_lift_8__cabin.offset[1]! + from;
    expect(foot).toBeGreaterThan(1);
    expect(foot + reach).toBeLessThan(24.5);
    for (let t = 0; t < 4; t += 0.01) expect(Math.abs(rideAt(t + 0.01) - rideAt(t))).toBeLessThan(0.03);
  });

  it('reads the steps of the test link, and finds free places for them', () => {
    expect(worksFromLink('')).toBeNull();
    expect(worksFromLink('?works=8')).toEqual({ tower_of_light: 8, wind_garden: 8, sky_lift: 8 });
    expect(worksFromLink('?a=1&works=tower_of_light:5,nonsense:3,sky_lift:9')).toEqual({ tower_of_light: 5 });
    const works = worksToLookAt({ tower_of_light: 8, wind_garden: 2, sky_lift: 8 }, state);
    expect(Object.keys(works)).toHaveLength(3);
    for (const kind of ['tower_of_light', 'sky_lift'] as const) {
      const { x, y } = works[kind]!;
      for (let k = 0; k < 9; k++) expect(state.grid[tileIndex(x + k % 3, y + Math.floor(k / 3))]).toBeFalsy();
    }
  });
});
