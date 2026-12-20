// Deterministic performance regression guards. Counts structural budgets
// (meshes, draw-call pools, buffer update ranges, pathfinding lookups, save
// size) rather than wall-clock timings so slow CI machines never flake.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GroundCover } from '../src/render/ground';
import { Detail, ModelPool } from '../src/render/instances';
import { ModelLibrary } from '../src/render/models';
import { uploadFirst } from '../src/render/upload';
import { quarterTurnViews } from '../src/render/visible';
import { BUILDINGS } from '../src/sim/defs';
import { findPath } from '../src/sim/path';
import { serialize } from '../src/sim/save';
import { cropStage, produceReady, regionAt } from '../src/sim/state';
import { merchantHere } from '../src/sim/trade';
import { BENCH_SEED, buildBenchmarkVillage, shiftVillageTime, weatherTimes } from '../tools/perf/village';

describe('performance budgets on the benchmark village', () => {
  const state = buildBenchmarkVillage(BENCH_SEED);

  it('builds a deterministic busy village across all four outer regions', () => {
    expect(state.buildings.length).toBeGreaterThanOrEqual(1400);
    expect(state.buildings.length).toBeLessThanOrEqual(1600);
    expect(state.citizens.length).toBeGreaterThanOrEqual(90);
    expect(state.citizens.length).toBeLessThanOrEqual(120);
    const regions = new Set(state.buildings.map((b) => regionAt(b.x, b.y)));
    expect(regions).toEqual(new Set(['valley', 'hills', 'river', 'forest', 'road']));
  });

  it('keeps serialized save size compact for 1,500 buildings', () => {
    const bytes = new TextEncoder().encode(JSON.stringify(serialize(state, 1700000000000))).length;
    expect(bytes).toBeLessThan(80 * 1024);
  });

  it('keeps sparse ModelPools at one whole-map draw with frustum culling and static matrixAutoUpdate off', () => {
    const scene = new THREE.Scene();
    const boxGeo = new THREE.BoxGeometry(1, 1, 1); // 12 triangles
    const pool = new ModelPool(scene, {
      near: boxGeo,
      far: boxGeo,
      shadow: boxGeo,
      material: new THREE.MeshBasicMaterial(),
      minChunkTris: 6000,
    });
    const m = new THREE.Matrix4();
    // Place 20 sparse instances across 20 different chunks (240 total tris < 6000).
    for (let i = 0; i < 20; i++) {
      pool.add(i + 1, m.makeTranslation((i % 5) * 14 + 2, 0, Math.floor(i / 5) * 14 + 2));
    }
    const screenMeshes = (scene.children as THREE.InstancedMesh[]).filter((c) => c.layers.mask === 1);
    // Only the whole-map screen mesh should exist — no chunk meshes allocated.
    expect(screenMeshes).toHaveLength(1);
    expect(screenMeshes[0]!.visible).toBe(true);
    expect(screenMeshes[0]!.matrixAutoUpdate).toBe(false);
    // And the whole-map mesh frustum-culls when looking far away.
    const cam = new THREE.OrthographicCamera(-6, 6, 6, -6, 0.1, 400);
    cam.position.set(90, 0, 90).addScaledVector(new THREE.Vector3(1, 1, 1).normalize(), 90);
    cam.lookAt(90, 0, 90);
    cam.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
    );
    expect(screenMeshes[0]!.intersectsFrustum(frustum)).toBe(false);
  });

  it('does not flag invisible whole-map buffers for GPU upload when animating chunksOnly parts', () => {
    const scene = new THREE.Scene();
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const parent = new ModelPool(scene, { near: geo, far: geo, shadow: null, material: new THREE.MeshBasicMaterial() });
    const sails = new ModelPool(scene, { near: geo, far: geo, shadow: null, material: new THREE.MeshBasicMaterial(), chunksOnly: true });
    parent.attach(
      { key: 'windmill__sails', idle: true, rest: new THREE.Matrix4().makeTranslation(0, 1.5, 0.5), axis: new THREE.Vector3(0, 0, 1) },
      sails,
    );
    parent.add(1, new THREE.Matrix4().makeTranslation(20, 0, 20));
    const wholeSails = scene.children[1] as THREE.InstancedMesh;
    const beforeVer = wholeSails.instanceMatrix.version;
    parent.animate(1.2, 0.5, 0.3);
    parent.animate(2.4, 1.0, 0.6);
    expect(wholeSails.instanceMatrix.version).toBe(beforeVer);
    parent.setDetail(Detail.Whole);
    sails.setDetail(Detail.Whole);
    expect(wholeSails.visible).toBe(false);
  });

  it('renders ground flowers in one whole-map draw instead of per-chunk meshes', () => {
    const scene = new THREE.Scene();
    const cover = new GroundCover(scene, new THREE.MeshBasicMaterial());
    cover.rebuild(state);
    // Scene holds chunkGroup + whole tufts + whole flowers (no per-chunk flower meshes).
    expect(scene.children).toHaveLength(3);
    const chunkGroup = scene.children[0] as THREE.Group;
    expect(chunkGroup.matrixAutoUpdate).toBe(false);
    // At most 64 tuft chunks (one per 12x12 chunk, zero flower chunks).
    expect(chunkGroup.children.length).toBeLessThanOrEqual(64);
    for (const child of chunkGroup.children) expect(child.matrixAutoUpdate).toBe(false);
  });

  it('never leaks BufferAttribute.updateRanges across repeated uploadFirst calls', () => {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(64 * 4), 4);
    for (let f = 0; f < 100; f++) {
      uploadFirst(attr, 32, 4);
    }
    expect(attr.updateRanges.length).toBe(1);
    expect(attr.updateRanges[0]).toEqual({ start: 0, count: 128 });
  });

  it('reuses cached walkability in findPath without per-tile byId Map lookups', () => {
    const walker = state.citizens.find((c) => !c.hidden && c.home > 0)!;
    const home = state.byId.get(walker.home)!;
    const def = BUILDINGS[home.kind];
    const goal = { x: home.x, y: home.y, w: def.w, h: def.h };
    const sx = Math.floor(walker.x);
    const sy = Math.floor(walker.y);
    // First call warms the walkability cache for state.rev.
    findPath(state, sx, sy, goal);
    const origGet = state.byId.get.bind(state.byId);
    let mapLookups = 0;
    state.byId.get = ((id: number) => {
      mapLookups++;
      return origGet(id);
    }) as typeof state.byId.get;
    try {
      const path = findPath(state, sx, sy, goal);
      expect(path).not.toBeNull();
      expect(mapLookups).toBe(0);
    } finally {
      state.byId.get = origGet;
    }
  });

  it('shifts village weather times without altering crop stages, pen readiness or merchant presence', () => {
    const copy = buildBenchmarkVillage(BENCH_SEED);
    const times = weatherTimes(BENCH_SEED);
    const snapshot = () => ({
      crops: copy.buildings.filter((b) => b.kind === 'field').map((b) => cropStage(copy, b)),
      pens: copy.buildings.filter((b) => BUILDINGS[b.kind].produce).map((b) => produceReady(copy, b)),
      merchant: merchantHere(copy),
    });
    const baseline = snapshot();
    for (const t of [times.clearDay, times.night, times.heavyRain, times.clearDay]) {
      copy.localClock = 0.5;
      shiftVillageTime(copy, t);
      expect(copy.time).toBe(t);
      expect(copy.localClock).toBeNull();
      expect(snapshot()).toEqual(baseline);
    }
  });

  it('bases ModelPool chunking threshold on shadow geometry so background lightening cannot change chunking', () => {
    const scene = new THREE.Scene();
    const full = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(); // 12 triangles
    const light = new THREE.BufferGeometry();
    light.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)); // 1 triangle
    const pool = new ModelPool(scene, {
      near: light,
      far: light,
      shadow: full,
      material: new THREE.MeshBasicMaterial(),
      minChunkTris: 24,
    });
    const m = new THREE.Matrix4();
    pool.add(1, m.makeTranslation(2, 0, 2));
    pool.add(2, m.makeTranslation(16, 0, 2));
    // 2 * 12 = 24 >= minChunkTris (would be 2 * 1 < 24 if based on lightened `near`).
    const screenMeshes = (scene.children as THREE.InstancedMesh[]).filter((c) => c.layers.mask === 1);
    expect(screenMeshes.length).toBe(3); // whole + 2 chunks
  });

  it('drains queued background lightening jobs synchronously via finishLightening', () => {
    const lib = new ModelLibrary();
    const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    const pos = box.getAttribute('position').array as Float32Array;
    const nor = box.getAttribute('normal').array as Float32Array;
    const col = new Float32Array(pos.length).fill(0.5);
    lib.assemble([{ name: 'test_tree', positions: pos, normals: nor, colors: col, lit: null }]);
    lib.lighten(['test_tree'], quarterTurnViews(), 32, 0.25, 16);
    expect(lib.lightening).toBe(true);
    lib.finishLightening();
    expect(lib.lightening).toBe(false);
    expect(lib.triangles('test_tree').screen).toBeLessThan(lib.triangles('test_tree').full);
  });
});
