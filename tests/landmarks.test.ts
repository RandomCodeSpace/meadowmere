import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { NO_SEA, riverAt } from '../src/sim/coast';
import { MAP_H, MAP_W } from '../src/sim/defs';
import { deserialize, type SaveData } from '../src/sim/save';
import { newGame, townHall } from '../src/sim/state';
import { BorderLand } from '../src/render/border';
import { Ships } from '../src/render/harbour';
import { LANDMARKS, SITE_HALF, landmarkSites } from '../src/render/landmarks';
import type { ModelLibrary } from '../src/render/models';
import { MOUNTAIN_VIEW, WORLD_SPAN } from '../src/render/view';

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
const ALL = Object.values(LANDMARKS).flat();

describe('where the landmarks stand', () => {
  it('has a place for all twelve in every village, always the same one', () => {
    expect(SAVES).toHaveLength(3);
    for (const { name, land } of lands) {
      const sites = landmarkSites(land);
      expect(sites.map((s) => s.kind).sort(), name).toEqual([...ALL].sort());
      expect(landmarkSites(new BorderLand(land.village))).toEqual(sites);
    }
    // Villages differ in where they stand, and in which stands first.
    const first = new Set(lands.map(({ land }) => landmarkSites(land).find((s) => s.area === 'forest')!.kind));
    expect(first.size).toBe(3);
  });

  it('is never on the map, so never on land a village can own, and in sight from its edge', () => {
    for (const { name, land } of lands) {
      for (const { kind, x, z } of landmarkSites(land)) {
        const past = Math.max(-x, x - MAP_W, -z, z - MAP_H);
        // The lighthouse has its place already.
        if (kind !== 'old_lighthouse') expect(past, `${name} ${kind}`).toBeGreaterThanOrEqual(SITE_HALF);
        // The camera's middle reaches MOUNTAIN_VIEW past the western edge and to the others.
        expect(past - (x < 0 ? MOUNTAIN_VIEW : 0), `${name} ${kind}`).toBeLessThanOrEqual(7);
      }
    }
  });

  it('shows whole in the view from high up on a phone held sideways', () => {
    // The camera looks along -(1, 1, 1): ground x + z further up the screen, x - z across it; what is `tall` rises above its ground.
    const [tall, aspect] = [5, 852 / 393];
    for (const { name, land } of lands) {
      for (const { kind, x, z } of landmarkSites(land)) {
        const up = ((MAP_W + MAP_H) / 2 - (x + z)) / Math.sqrt(6);
        const across = Math.abs(x - z) / Math.SQRT2;
        // The lighthouse stands on its cape, off to the right.
        if (kind === 'old_lighthouse') continue;
        expect(up + tall * Math.sqrt(2 / 3), `${name} ${kind}`).toBeLessThan(WORLD_SPAN / 2);
        expect(up - SITE_HALF, `${name} ${kind}`).toBeGreaterThan(-WORLD_SPAN / 2);
        expect(across + SITE_HALF, `${name} ${kind}`).toBeLessThan((WORLD_SPAN / 2) * aspect);
      }
    }
  });

  it('is on dry ground clear of river and road, but for what belongs in the water or on the road', () => {
    for (const { name, land } of lands) {
      for (const { kind, x, z } of landmarkSites(land)) {
        const at = `${name} ${kind}`;
        for (const dx of [-1, 1]) for (const dz of [-1, 1]) expect(riverAt(land.village, Math.floor(x + dx), Math.floor(z + dz)), at).toBe(false);
        if (kind === 'sunken_harbour' || kind === 'whale_bones') {
          for (const dx of [-1.5, 1.5]) for (const dz of [-1.5, 1.5]) expect(land.inland(x + dx, z + dz), at).toBeLessThan(0);
        } else if (kind !== 'old_lighthouse') expect(land.inland(x, z), at).toBeGreaterThan(SITE_HALF + 1);
        if (x < 0) {
          const off = Math.abs(z - land.roadZ(x));
          if (kind === 'travellers_inn') expect(off, at).toBeGreaterThan(SITE_HALF + 1);
          else expect(off, at).toBeLessThan(0.01);
        }
      }
    }
  });

  it('leaves room between any two of them', () => {
    for (const { name, land } of lands) {
      const sites = landmarkSites(land);
      for (const a of sites) for (const b of sites) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z), `${name} ${a.kind} ${b.kind}`).toBeGreaterThan(2 * SITE_HALF + 1);
    }
  });

  it('leaves the ships their lanes and their berths', () => {
    const models = { get: () => new THREE.BoxGeometry(1, 1, 3).toNonIndexed(), still: new Map(), parts: new Map() } as unknown as ModelLibrary;
    for (const state of [...SAVES, ...SEEDS.slice(0, 12).map((seed) => newGame(seed))]) {
      const land = new BorderLand(state);
      const wet = landmarkSites(land).filter((s) => s.kind === 'sunken_harbour' || s.kind === 'whale_bones');
      const ships = new Ships(new THREE.Scene(), models, () => {});
      const hall = townHall(state)!;
      ships.chart(land);
      ships.moor(state, land, hall.x + 1.5, hall.y + 1.5);
      for (const { kind, x, z } of wet) for (const b of ships.berths) expect(Math.hypot(b.x - x, b.z - z), `${state.seed} ${kind} berth`).toBeGreaterThan(5);
      for (let time = 0; time < 400; time++) {
        ships.update(time, 1, 0.3, () => true);
        for (const { kind, x, z } of wet) for (const w of ships.wakes) if (w.x < 1e4) expect(Math.hypot(w.x - x, w.y - z), `${state.seed} ${kind} at ${time}`).toBeGreaterThan(SITE_HALF + 0.9);
      }
    }
  });

  it('has none by a coast that is not there', () => {
    const sites = landmarkSites(new BorderLand({ seed: 5, waterVersion: 2, headlands: NO_SEA }));
    expect(sites.map((s) => s.area)).not.toContain('coast');
    expect(sites).toHaveLength(9);
  });
});
