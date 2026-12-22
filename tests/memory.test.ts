// Guards for ModelLibrary memory management: shared `bases` views, releasing
// unused age packs and obsolete landmark steps, and safe fallback + reload
// when an old-age building is placed, moved, or loaded from an old save.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ModelLibrary } from '../src/render/models';
import { Grove, wear } from '../src/render/shared';
import type { PackedModel } from '../src/render/pack';
import { applyLayout, drop, lift, spotsOf, startEdit } from '../src/sim/arrange';
import { neededAges, lookModel } from '../src/sim/looks';
import { deserialize, serialize } from '../src/sim/save';
import { newGame, placeBuilding } from '../src/sim/state';

function boxModel(name: string, part?: PackedModel['part']): PackedModel {
  // Single unit triangle (3 vertices = 9 floats) is enough for geometry/buffer assertions.
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const colors = new Float32Array([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
  return { name, positions, normals, colors, lit: null, part };
}

describe('ModelLibrary buffer sharing and age/landmark release', () => {
  it('shares BufferAttributes between models.bases, models.still, and full geometry', () => {
    const lib = new ModelLibrary();
    lib.assemble([
      boxModel('windmill_a3'),
      boxModel('windmill_a3__door', { pivot: [0, 0, 0], axis: [0, 1, 0], offset: [0, 0, 0.5] }),
      boxModel('windmill_a3__sails', { pivot: [0, 0, 0], axis: [0, 0, 1], offset: [0, 1.5, 0.5] }),
    ]);

    const full = lib.get('windmill_a3');
    const base = lib.bases.get('windmill_a3')!;
    const still = lib.still.get('windmill_a3')!;

    expect(full.getAttribute('position').count).toBe(9);
    expect(base.getAttribute('position')).toBe(full.getAttribute('position'));
    expect(base.getAttribute('normal')).toBe(full.getAttribute('normal'));
    expect(base.getAttribute('color')).toBe(full.getAttribute('color'));
    expect(base.drawRange.count).toBe(3);

    expect(still.getAttribute('position')).toBe(full.getAttribute('position'));
    expect(still.drawRange.count).toBe(6);

    // Normals are stored as normalized Int16Array (half the memory of Float32Array).
    expect(full.getAttribute('normal').array).toBeInstanceOf(Int16Array);
    expect(full.getAttribute('normal').normalized).toBe(true);
  });

  it('releases unused age packs while preserving active and grace ages, then reloads cleanly on demand', async () => {
    const lib = new ModelLibrary();
    // Simulate loaded ages 1, 5, 6 and base models.
    lib.assemble([
      boxModel('tree_oak'),
      boxModel('cottage_a1'),
      boxModel('cottage_a1__door', { pivot: [0, 0, 0], axis: [0, 1, 0], offset: [0, 0, 0.5] }),
      boxModel('cottage_a5'),
      boxModel('cottage_a6'),
    ]);
    const loadedAges = (lib as unknown as { loadedAges: Set<number | 'landmarks'> }).loadedAges;
    loadedAges.add(1);
    loadedAges.add(5);
    loadedAges.add(6);

    // Keep age 5 (grace) and age 6 (current); age 1 should be freed, base untouched.
    const released = lib.releaseAges(new Set([5, 6]));
    expect(released.sort()).toEqual(['cottage_a1', 'cottage_a1__door']);
    expect(lib.hasAge(1)).toBe(false);
    expect(lib.hasAge(5)).toBe(true);
    expect(lib.hasAge(6)).toBe(true);
    expect(lib.has('tree_oak')).toBe(true);
    expect(lib.has('cottage_a1')).toBe(false);
    expect(lib.bases.has('cottage_a1')).toBe(false);
    expect(lib.parts.has('cottage_a1')).toBe(false);
    expect(lib.keysForAge(6)).toEqual(['cottage_a6']);
    expect(lib.keysForAge(1)).toEqual([]);

    // Asking for the freed age-1 building immediately falls back to a loaded look (never a placeholder).
    const fallback = lib.resolve('cottage_a1');
    expect(fallback).toBe('cottage_a6');
    expect(lib.has(fallback)).toBe(true);
    expect(lib.placeholderKeys).toEqual([]);

    // Re-assembling age 1 (as ensureAge does on reload) restores exact resolution.
    const prevVersion = lib.version;
    lib.assemble([
      boxModel('cottage_a1'),
      boxModel('cottage_a1__door', { pivot: [0, 0, 0], axis: [0, 1, 0], offset: [0, 0, 0.5] }),
    ]);
    loadedAges.add(1);
    expect(lib.version).toBeGreaterThan(prevVersion);
    expect(lib.resolve('cottage_a1')).toBe('cottage_a1');
    expect(lib.has('cottage_a1')).toBe(true);
    expect(lib.bases.get('cottage_a1')?.drawRange.count).toBe(3);
  });

  it('keeps an old-age building valid when placed, moved via arrange, or loaded from an old save', () => {
    // 1. Place an age-1 cottage in a fresh village, then advance the hall to age 6 (era 5) keeping the old cottage.
    const state = newGame(101);
    state.coins = 50000;
    state.wood = 5000;
    state.stone = 5000;
    const hall = state.buildings.find((b) => b.kind.startsWith('townhall'))!;
    const oldCottage = placeBuilding(state, 'cottage', hall.x + 4, hall.y);
    expect(oldCottage).not.toBeNull();
    expect(oldCottage!.kind).toBe('cottage');
    hall.kind = 'townhall_6';
    state.era = 5;
    state.rev++;

    expect(lookModel(oldCottage!.kind, state.era)).toBe('cottage_a1');
    expect(neededAges(state)).toEqual([1, 6]);

    // 2. Move the old-age cottage with arrange/applyLayout: it stays age 1 and neededAges still keeps age 1.
    const draft = startEdit(state);
    const from = lift(draft, oldCottage!.id)!;
    expect(from).not.toBeNull();
    let destX = from.x;
    let destY = from.y;
    for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]] as const) {
      if (drop(draft, oldCottage!.id, from, from.x + dx, from.y + dy) === null) {
        destX = from.x + dx;
        destY = from.y + dy;
        break;
      }
      lift(draft, oldCottage!.id);
    }
    expect(destX !== from.x || destY !== from.y).toBe(true);
    expect(applyLayout(state, spotsOf(draft, state))).toBeNull();
    expect(state.byId.get(oldCottage!.id)!.x).toBe(destX);
    expect(state.byId.get(oldCottage!.id)!.y).toBe(destY);
    expect(neededAges(state)).toEqual([1, 6]);

    // 3. Serialize & reload from the old save: age 1 is still requested and resolves safely even if age 1 was freed.
    const reloaded = deserialize(serialize(state, 1_700_000_000_000))!;
    expect(reloaded).not.toBeNull();
    expect(neededAges(reloaded)).toEqual([1, 6]);

    const lib = new ModelLibrary();
    lib.assemble([boxModel('cottage_a5'), boxModel('cottage_a6'), boxModel('townhall_a6')]);
    const loadedAges = (lib as unknown as { loadedAges: Set<number | 'landmarks'> }).loadedAges;
    loadedAges.add(5);
    loadedAges.add(6);
    // Before age 1 finishes loading, the old cottage falls back cleanly to a loaded cottage look.
    const key = lookModel(reloaded.buildings.find((b) => b.kind === 'cottage')!.kind, reloaded.era)!;
    expect(key).toBe('cottage_a1');
    expect(lib.has(lib.resolve(key))).toBe(true);
    expect(lib.placeholderKeys).toEqual([]);
  });

  it('releases earlier landmark steps and restores them via reloadLandmarks when an older save loads', async () => {
    const lib = new ModelLibrary();
    lib.assemble([
      boxModel('hollow_tree_0'),
      boxModel('hollow_tree_0_far'),
      boxModel('hollow_tree_1'),
      boxModel('hollow_tree_1_far'),
      boxModel('hollow_tree_3'),
      boxModel('hollow_tree_3_far'),
      boxModel('hot_spring_0'),
      boxModel('hot_spring_0_far'),
      boxModel('hot_spring_2'),
      boxModel('hot_spring_2_far'),
    ]);
    const loadedAges = (lib as unknown as { loadedAges: Set<number | 'landmarks'> }).loadedAges;
    loadedAges.add('landmarks');

    const dropped = lib.releaseLandmarkSteps(new Map([
      ['hollow_tree', 3],
      ['hot_spring', 0],
    ]));
    expect(dropped).toBe(4);
    expect(lib.has('hollow_tree_0')).toBe(false);
    expect(lib.has('hollow_tree_1_far')).toBe(false);
    expect(lib.has('hollow_tree_3')).toBe(true);
    expect(lib.has('hollow_tree_3_far')).toBe(true);
    expect(lib.has('hot_spring_0')).toBe(true);
    expect(lib.has('hot_spring_2')).toBe(true);

    // Triggering reloadLandmarks marks landmarks as unloaded so ensureLandmarks can re-fetch.
    await lib.reloadLandmarks();
    expect(lib.hasLandmarks).toBe(false);
  });

  it('keeps the shared Grove tree/rock geometry intact when releasing unused ages or landmark steps', () => {
    const lib = new ModelLibrary();
    lib.assemble([
      boxModel('tree_oak'),
      boxModel('rock'),
      boxModel('cottage_a1'),
      boxModel('cottage_a6'),
      boxModel('hollow_tree_0'),
      boxModel('hollow_tree_3'),
    ]);
    const loadedAges = (lib as unknown as { loadedAges: Set<number | 'landmarks'> }).loadedAges;
    loadedAges.add(1);
    loadedAges.add(6);
    loadedAges.add('landmarks');

    const oakGeo = lib.get('tree_oak');
    const rockGeo = lib.get('rock');
    const grove = new Grove([oakGeo, rockGeo]);
    let groveDisposed = false;
    grove.geometry.addEventListener('dispose', () => { groveDisposed = true; });

    const scene = new THREE.Scene();
    const oakMesh = new THREE.Mesh(oakGeo);
    const rockMesh = new THREE.Mesh(rockGeo);
    scene.add(oakMesh, rockMesh);
    grove.settle(scene);

    // Releasing age 1 and obsolete landmark step 0 must never touch the shared Grove or its base models.
    expect(lib.releaseAges(new Set([6]))).toEqual(['cottage_a1']);
    expect(lib.releaseLandmarkSteps(new Map([['hollow_tree', 3]]))).toBe(1);
    expect(groveDisposed).toBe(false);
    expect(lib.has('tree_oak')).toBe(true);
    expect(lib.has('rock')).toBe(true);
    expect(oakMesh.geometry).toBe(grove.geometry);
    expect(rockMesh.geometry).toBe(grove.geometry);

    // New meshes requesting tree_oak or rock still resolve their stretch in the shared Grove.
    const lateOak = new THREE.Mesh();
    wear(lateOak, lib.get('tree_oak'));
    expect(lateOak.geometry).toBe(grove.geometry);
    (lateOak.onBeforeRender as () => void)();
    expect(grove.geometry.drawRange).toEqual({ start: 0, count: 3 });
    (lateOak.onAfterRender as () => void)();

    // And the released old-age building falls back cleanly without placeholders and restores when reloaded.
    expect(lib.resolve('cottage_a1')).toBe('cottage_a6');
    expect(lib.placeholderKeys).toEqual([]);
    lib.assemble([boxModel('cottage_a1')]);
    loadedAges.add(1);
    expect(lib.resolve('cottage_a1')).toBe('cottage_a1');
  });
});
