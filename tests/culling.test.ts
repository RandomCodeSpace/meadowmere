// Drawing only what the camera can see: the map chunks the instanced models are
// split into (src/render/instances.ts), and the triangles of trees and rocks the
// camera can never see (src/render/visible.ts).

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MAP_H, MAP_W } from '../src/sim/defs';
import { ModelLibrary } from '../src/render/models';
import { decodePack } from '../src/render/pack';
import { CHUNK, CHUNKS_X, CHUNKS_Y, Detail, ModelPool, SHADOW_LAYER, chunkAt } from '../src/render/instances';
import { LIGHTENED, clusterTriangles, quarterTurnViews, screenCullKind, singleTurnViews, visibleTriangles, type ViewSet } from '../src/render/visible';
import { buildModelPack } from '../tools/assets.mjs';

/** A box from (x0, y0, z0) to (x1, y1, z1) as a triangle list, every face wound counter-clockwise seen from outside. */
function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Float32Array {
  const p = (x: number, y: number, z: number): number[] => [x ? x1 : x0, y ? y1 : y0, z ? z1 : z0];
  const quad = (a: number[], b: number[], c: number[], d: number[]): number[] => [...a, ...b, ...c, ...a, ...c, ...d];
  return Float32Array.from([
    ...quad(p(0, 1, 0), p(0, 1, 1), p(1, 1, 1), p(1, 1, 0)), // top (+y)
    ...quad(p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)), // bottom (-y)
    ...quad(p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1)), // +x
    ...quad(p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), p(0, 1, 0)), // -x
    ...quad(p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)), // +z
    ...quad(p(0, 0, 0), p(0, 1, 0), p(1, 1, 0), p(1, 0, 0)), // -z
  ]);
}

describe('visible triangles', () => {
  it('keeps the faces of a box the camera sees from some quarter turn, and never its underside', () => {
    const seen = visibleTriangles(box(-0.5, 0, -0.5, 0.5, 1, 0.5), quarterTurnViews(), 64);
    // Top and the four sides; the bottom faces the ground.
    expect(Array.from(seen)).toEqual([1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1]);
  });

  it('sees only the +x, +z and top faces of an unturned box', () => {
    const one: ViewSet = { axes: [quarterTurnViews().axes[0]!] };
    const seen = visibleTriangles(box(-0.5, 0, -0.5, 0.5, 1, 0.5), one, 64);
    expect(Array.from(seen)).toEqual([1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0]);
  });

  it('drops a box hidden inside another', () => {
    const outer = box(-1, 0, -1, 1, 2, 1);
    const inner = box(-0.3, 0.5, -0.3, 0.3, 1, 0.3);
    const both = new Float32Array(outer.length + inner.length);
    both.set(outer);
    both.set(inner, outer.length);
    const seen = visibleTriangles(both, quarterTurnViews([0.045, 0.027], [[0.72, 0.3]]), 96);
    expect(Array.from(seen.subarray(12))).toEqual(new Array(12).fill(0));
  });
});

describe('coarse far models', () => {
  it('merges vertices closer than a cell and drops the triangles that collapse', () => {
    // One big triangle and one tiny one inside a single cell.
    const positions = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0.01, 0.01, 0, 0.02, 0.01, 0, 0.01, 0.02, 0]);
    const coarse = clusterTriangles(positions, 0.25);
    expect(Array.from(coarse.from)).toEqual([0]);
    expect(coarse.positions.length).toBe(9);
  });
});

/** Nearest depth at every sample of a grid, the way the GPU would find it (front faces only). */
function depthImage(positions: Float32Array, axes: Float64Array, res: number, frame: [number, number, number]): Float32Array {
  const [minX, minY, scale] = frame;
  const depth = new Float32Array(res * res).fill(-Infinity);
  const project = (v: number): [number, number, number] => {
    const x = positions[v * 3]!; const y = positions[v * 3 + 1]!; const z = positions[v * 3 + 2]!;
    return [
      (x * axes[0]! + y * axes[1]! + z * axes[2]! - minX) * scale,
      (x * axes[3]! + y * axes[4]! + z * axes[5]! - minY) * scale,
      x * axes[6]! + y * axes[7]! + z * axes[8]!,
    ];
  };
  for (let t = 0; t < positions.length / 9; t++) {
    const [a, b, c] = [project(t * 3), project(t * 3 + 1), project(t * 3 + 2)];
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (area <= 0) continue;
    for (let py = 0; py < res; py++) {
      for (let px = 0; px < res; px++) {
        // Samples a third of the way into each cell: not where visible.ts samples.
        const qx = px + 0.33; const qy = py + 0.33;
        const u = ((qx - a[0]) * (c[1] - a[1]) - (qy - a[1]) * (c[0] - a[0])) / area;
        const w = ((b[0] - a[0]) * (qy - a[1]) - (b[1] - a[1]) * (qx - a[0])) / area;
        if (u < 0 || w < 0 || u + w > 1) continue;
        const d = a[2] + u * (b[2] - a[2]) + w * (c[2] - a[2]);
        const i = py * res + px;
        if (d > depth[i]!) depth[i] = d;
      }
    }
  }
  return depth;
}

describe('lightened trees and rocks', () => {
  const pack = buildModelPack({ compress: false });
  const models = decodePack(pack.bytes.buffer.slice(pack.bytes.byteOffset, pack.bytes.byteOffset + pack.bytes.byteLength) as ArrayBuffer);
  // Exactly the models the renderer lightens: every look-alike of the trees,
  // bushes and rocks, and the flowerbed and haystack, but not their hand-made
  // distance models (`*_far`), which are drawn as they are.
  const library = new ModelLibrary();
  library.assemble(models);
  it('draws complete assemblies and omits only the idle parts from their chunk geometry', () => {
    for (const [key, parts] of library.parts) {
      const count = (model: string) => library.get(model).getAttribute('position').count;
      const baseGeo = library.bases.get(key)!;
      const base = Math.min(baseGeo.getAttribute('position').count, baseGeo.drawRange.count);
      expect(baseGeo.getAttribute('position'), key).toBe(library.get(key).getAttribute('position'));
      expect(count(key), key).toBe(base + parts.reduce((sum, p) => sum + count(p.key), 0));
      const idle = parts.filter((p) => p.idle).reduce((sum, p) => sum + count(p.key), 0);
      expect(library.still.get(key)?.drawRange.count ?? count(key), key).toBe(count(key) - idle);
    }
    expect(library.still.has('windmill_a3')).toBe(true);
    expect(library.still.has('water_mill_a3')).toBe(true);
    for (const key of ['tree_oak', 'cow', 'cottage_a2', 'well_a2', 'barn_a2', 'merchant_wagon']) {
      expect(library.still.has(key), key).toBe(false);
    }
  });

  const nature = models.filter((m) => LIGHTENED.has(m.name)).map(({ name }) => ({
    name, positions: library.get(name).getAttribute('position').array as Float32Array,
  }));

  it('look the same from every quarter turn, sampled on a grid of their own', () => {
    expect(new Set(nature.map((m) => m.name))).toEqual(LIGHTENED);
    expect(library.get('tree_oak').getAttribute('position').count).toBeGreaterThan(library.get('tree_oak__canopy').getAttribute('position').count);
    expect(nature.some((m) => m.name.includes('_far'))).toBe(false);
    expect(nature.map((m) => m.name)).toEqual(expect.arrayContaining(['flowerbed', 'haystack']));
    expect(nature.length).toBeGreaterThanOrEqual(8);
    const views = quarterTurnViews([0.045, 0.027], [[0.72, 0.3], [0.85, 0.65]]);
    let dropped = 0;
    let total = 0;
    for (const model of nature) {
      const seen = visibleTriangles(model.positions, views, 384);
      const kept: number[] = [];
      for (let t = 0; t < seen.length; t++) {
        if (seen[t]) kept.push(...model.positions.subarray(t * 9, t * 9 + 9));
      }
      const lighter = Float32Array.from(kept);
      dropped += seen.length - kept.length / 9;
      total += seen.length;
      // Check the plain quarter-turn views, at a different resolution and sample offset.
      for (let turn = 0; turn < 4; turn++) {
        // The first view of each turn is the plain one.
        const axes = views.axes[turn * (views.axes.length / 4)]!;
        let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
        for (let v = 0; v < model.positions.length / 3; v++) {
          const x = model.positions[v * 3]!; const y = model.positions[v * 3 + 1]!; const z = model.positions[v * 3 + 2]!;
          const sx = x * axes[0]! + y * axes[1]! + z * axes[2]!;
          const sy = x * axes[3]! + y * axes[4]! + z * axes[5]!;
          minX = Math.min(minX, sx); maxX = Math.max(maxX, sx); minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
        }
        const res = 257;
        const frame: [number, number, number] = [minX, minY, res / Math.max(maxX - minX, maxY - minY)];
        const before = depthImage(model.positions, axes, res, frame);
        const after = depthImage(lighter, axes, res, frame);
        let covered = 0;
        let differ = 0;
        for (let i = 0; i < before.length; i++) {
          if (before[i] === -Infinity) continue;
          covered++;
          if (Math.abs(before[i]! - after[i]!) > 1e-3) differ++;
        }
        expect(differ / covered, `${model.name}, turned ${turn}`).toBeLessThan(0.001);
      }
    }
    // And they really are lighter. The crowns waste little to begin with, so what
    // counts is what is left to draw, on average over all of them.
    expect(dropped / total).toBeGreaterThan(0.1);
    expect((total - dropped) / nature.length).toBeLessThan(280);
  // Renders every tree and rock from four sides: about 1 s here, several on a shared CI runner.
  }, 30000);

  it('indexes fixed buildings sharing full buffers and updates stillStretch without a second geometry, while keeping nature non-indexed', () => {
    const lib = new ModelLibrary();
    lib.assemble(models);

    const stretch = lib.stillStretch('windmill_a3')!;
    expect(stretch).toBeDefined();
    const initialStillVerts = lib.still.get('windmill_a3')!.drawRange.count;
    expect(stretch.count).toBe(initialStillVerts);

    lib.cullBackfaces('windmill_a3', singleTurnViews([0, 0], [[0.72, 0.3]]));
    lib.lighten(['tree_oak'], quarterTurnViews([0.045, 0.027], [[0.72, 0.3]]), 128, 0.2, 64);
    lib.finishLightening();

    // Fixed building: reorders full's triangles in place so screen and shadow share one BufferGeometry.
    const millFull = lib.get('windmill_a3');
    const nearStretch = lib.nearStretch('windmill_a3')!;
    expect(millFull.index).toBeNull();
    expect(nearStretch).toBeDefined();
    expect(nearStretch.geometry).toBe(millFull);
    expect(stretch.geometry).toBe(millFull);
    expect(stretch.count).toBeGreaterThan(0);
    expect(stretch.count).toBeLessThan(initialStillVerts);
    expect(nearStretch.count).toBeGreaterThan(stretch.count);
    expect(nearStretch.count).toBeLessThan(millFull.getAttribute('position').count);

    // Nature: non-indexed screen so Grove packs all trees and rocks into one geometry.
    expect(lib.screen('tree_oak').index).toBeNull();
  });
});

describe('map chunks', () => {
  it('puts every point of the map, and the scenery beyond its edge, in a chunk', () => {
    expect(CHUNKS_X * CHUNK).toBeGreaterThanOrEqual(MAP_W);
    expect(CHUNKS_Y * CHUNK).toBeGreaterThanOrEqual(MAP_H);
    expect(chunkAt(0, 0)).toBe(0);
    expect(chunkAt(CHUNK + 0.5, 0.5)).toBe(1);
    expect(chunkAt(0.5, CHUNK + 0.5)).toBe(CHUNKS_X);
    expect(chunkAt(-3, -3)).toBe(0);
    expect(chunkAt(MAP_W + 3, MAP_H + 3)).toBe(CHUNKS_X * CHUNKS_Y - 1);
  });

  /** A camera looking down at (x, z) as the game's does, `span` tiles across. */
  function frustumAt(x: number, z: number, span: number): THREE.Frustum {
    const camera = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0.1, 400);
    camera.position.set(x, 0, z).addScaledVector(new THREE.Vector3(1, 1, 1).normalize(), 90);
    camera.lookAt(x, 0, z);
    camera.updateMatrixWorld();
    return new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
  }

  it('keeps a hinged part on a turned and scaled parent through animation and removal', () => {
    const scene = new THREE.Scene();
    const near = new THREE.BoxGeometry();
    const options = { near, far: near, shadow: null, material: new THREE.MeshBasicMaterial() };
    const parent = new ModelPool(scene, options);
    const sails = new ModelPool(scene, { ...options, chunksOnly: true });
    const rest = new THREE.Matrix4().makeTranslation(0, 1.85, 0.7);
    parent.attach({ key: 'windmill__sails', idle: true, rest, axis: new THREE.Vector3(0, 0, 1) }, sails);
    const matrix = new THREE.Matrix4().makeRotationY(Math.PI / 2).scale(new THREE.Vector3(0.8, 0.5, 0.8));
    matrix.setPosition(11.9, 0, 6);
    parent.add(3, matrix);
    const mesh = scene.children[1] as THREE.InstancedMesh;
    const expected = matrix.clone().multiply(rest);
    const actual = new THREE.Matrix4();
    mesh.getMatrixAt(0, actual);
    expect(actual.elements).toEqual(Array.from(Float32Array.from(expected.elements)));
    parent.animate(0.9, 0, 0);
    mesh.getMatrixAt(0, actual);
    expected.multiply(new THREE.Matrix4().makeRotationZ(3.9));
    actual.elements.forEach((x, i) => expect(x).toBeCloseTo(expected.elements[i]!, 5));
    parent.setDetail(Detail.Whole);
    sails.setDetail(Detail.Whole);
    expect(scene.children.filter((m) => m.visible)).toHaveLength(1);
    parent.remove(3);
    expect(sails.count).toBe(0);
  });

  it('swaps just the reacting instance out of its chunk and keeps its complete shadow', () => {
    const scene = new THREE.Scene();
    const near = new THREE.BoxGeometry();
    const pool = new ModelPool(scene, { near, far: near, shadow: near, material: new THREE.MeshBasicMaterial() });
    const pos = new THREE.Matrix4().makeTranslation(2, 0, 3);
    pool.add(1, pos);
    pool.add(2, new THREE.Matrix4().makeTranslation(4, 0, 5));
    const mesh = new THREE.Group();
    const visible = () => (scene.children as THREE.InstancedMesh[]).filter((m) => m.visible).map((m) => m.count);
    pool.replaceChunk(1, mesh);
    expect(mesh.matrix.equals(pos)).toBe(true);
    expect(visible()).toEqual([2, 1]);
    pool.replaceChunk(1, null);
    expect(visible()).toEqual([2, 2]);
    pool.remove(1);
    pool.replaceChunk(1, null);
    expect(visible()).toEqual([1, 1]);
  });

  it('draws a model per chunk on screen, for the whole map zoomed out, and always for the shadow map', () => {
    const scene = new THREE.Scene();
    const tree = new THREE.BoxGeometry(0.6, 2, 0.6).translate(0, 1, 0);
    const far = new THREE.BoxGeometry(0.6, 2, 0.6).translate(0, 1, 0);
    const pool = new ModelPool(scene, { near: tree, far, shadow: tree, material: new THREE.MeshBasicMaterial() });
    const at = (x: number, z: number): THREE.Matrix4 => new THREE.Matrix4().makeTranslation(x, 0, z);
    pool.add(1, at(2.5, 2.5));
    pool.add(2, at(5.5, 3.5));
    pool.add(3, at(40.5, 40.5));
    // A tree in the woods just beyond the edge joins the nearest chunk.
    pool.add(-1, at(-2.5, 1.5));
    expect(pool.count).toBe(4);

    const meshes = scene.children as THREE.InstancedMesh[];
    const shadow = meshes.filter((m) => m.layers.isEnabled(SHADOW_LAYER));
    const screen = meshes.filter((m) => !m.layers.isEnabled(SHADOW_LAYER));
    expect(shadow).toHaveLength(1);
    expect(shadow[0]!.castShadow).toBe(true);
    expect(shadow[0]!.count).toBe(4);
    expect(shadow[0]!.visible).toBe(true);
    // Whole map near and far, then two chunks.
    expect(screen.map((m) => m.count)).toEqual([4, 4, 3, 1]);
    expect(screen.map((m) => m.visible)).toEqual([false, false, true, true]);
    expect(screen.every((m) => !m.castShadow && m.receiveShadow)).toBe(true);

    const [, , corner, middle] = screen;
    // Looking at the corner of the map, the middle chunk is left out; looking at the middle, the corner.
    expect(corner!.intersectsFrustum(frustumAt(4, 4, 8))).toBe(true);
    expect(middle!.intersectsFrustum(frustumAt(4, 4, 8))).toBe(false);
    expect(corner!.intersectsFrustum(frustumAt(40, 40, 8))).toBe(false);
    expect(middle!.intersectsFrustum(frustumAt(40, 40, 8))).toBe(true);
    // The tree beyond the edge is inside its chunk's box.
    expect(corner!.intersectsFrustum(frustumAt(-3, 1, 1))).toBe(true);
    // A tall tree just below the screen still reaches up into it.
    expect(middle!.intersectsFrustum(frustumAt(40.5 - 2.2, 40.5 - 2.2, 3))).toBe(true);

    pool.setDetail(Detail.Whole);
    expect(screen.map((m) => m.visible)).toEqual([true, false, false, false]);
    pool.setDetail(Detail.Far);
    expect(screen.map((m) => m.visible)).toEqual([false, true, false, false]);
    expect(shadow[0]!.visible).toBe(true);

    pool.setDetail(Detail.Chunks);
    pool.remove(3);
    expect(pool.count).toBe(3);
    expect(middle!.count).toBe(0);
    expect(middle!.visible).toBe(false);
    expect(shadow[0]!.count).toBe(3);
  });

  it('keeps the instances through growing', () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const pool = new ModelPool(scene, { near: geometry, far: geometry, shadow: null, material: new THREE.MeshBasicMaterial() });
    const m = new THREE.Matrix4();
    for (let i = 0; i < 40; i++) pool.add(i + 1, m.makeTranslation(i % 12, 0, Math.floor(i / 12)));
    const meshes = scene.children as THREE.InstancedMesh[];
    // No shadow mesh for a model that casts none; the whole-map mesh and one chunk.
    expect(meshes).toHaveLength(2);
    expect(meshes.map((x) => x.count)).toEqual([40, 40]);
    const got = new THREE.Matrix4();
    meshes[1]!.getMatrixAt(39, got);
    expect(got.elements[12]).toBe(39 % 12);
    expect(got.elements[14]).toBe(3);
  });

  it('classifies fixed buildings, crops, nature and turned models for screen culling', () => {
    expect(screenCullKind('tree_oak')).toBe('quarter');
    expect(screenCullKind('wheat_ripe')).toBe('crop');
    expect(screenCullKind('cottage_a7')).toBe('fixed');
    expect(screenCullKind('windmill_a3')).toBe('fixed');
    expect(screenCullKind('fence_a1')).toBeNull();
    expect(screenCullKind('water_mill_a3')).toBeNull();
    expect(screenCullKind('fishing_dock_a7')).toBeNull();
    expect(screenCullKind('jetty_a7')).toBeNull();
    expect(screenCullKind('windmill_a3__sails')).toBeNull();
    expect(screenCullKind('tree_oak_far')).toBeNull();
  });

  it('merges sparse animated and chunksOnly pools into one draw until both instance and triangle thresholds are crossed', () => {
    const scene = new THREE.Scene();
    const near = new THREE.BoxGeometry(1, 1, 1);
    const stretch = { geometry: near, start: 0, count: 18 };
    const parent = new ModelPool(scene, {
      near, far: near, chunkStretch: stretch, shadow: near, material: new THREE.MeshBasicMaterial(),
      minChunkTris: 24, minChunkInstances: 3,
    });
    const part = new ModelPool(scene, {
      near, far: near, chunksOnly: true, shadow: null, material: new THREE.MeshBasicMaterial(),
      minChunkTris: 24, minChunkInstances: 3,
    });
    const rest = new THREE.Matrix4().makeTranslation(0, 1, 0);
    parent.attach({ key: 'windmill__sails', idle: true, rest, axis: new THREE.Vector3(0, 0, 1) }, part);

    const m = (x: number, z: number): THREE.Matrix4 => new THREE.Matrix4().makeTranslation(x, 0, z);
    parent.add(1, m(2, 2));
    parent.add(2, m(40, 40));
    expect(parent.isChunked).toBe(false);
    expect(part.isChunked).toBe(false);
    // In Detail.Chunks, sparse parent draws its single stillMesh and sparse part draws its single whole mesh.
    const visibleScreen = () => (scene.children as THREE.InstancedMesh[]).filter((x) => x.visible && !x.castShadow);
    expect(visibleScreen()).toHaveLength(2);
    parent.animate(0.5, 0, 0);
    expect(part.count).toBe(2);

    // A 3rd instance crosses both minChunkInstances (3) and minChunkTris (36 >= 24) and materializes per-chunk draws.
    parent.add(3, m(60, 60));
    expect(parent.isChunked).toBe(true);
    expect(part.isChunked).toBe(true);
    expect(visibleScreen()).toHaveLength(6);
  });
});
