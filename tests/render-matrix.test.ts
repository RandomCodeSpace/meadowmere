// Guards for scene.matrixWorldAutoUpdate = false, ModelPool parent groups, FishShadows caching, and WaterLights uploads.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Detail, ModelPool, SHADOW_LAYER, type PoolParents } from '../src/render/instances';
import { FishShadows, WaterLights } from '../src/render/waterlife';
import type { ModelLibrary } from '../src/render/models';
import { newGame, tileIndex } from '../src/sim/state';

const RENDER_SOURCES = import.meta.glob('../src/render/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** Math scratch variables whose `.position` / `.scale` / `.quaternion` / `.matrix` are not scene Object3Ds. */
const SCRATCH_TARGET = /^(?:tmp[A-Z]\w*|partMatrix|rotation|position|scale|quaternion|matrix|turn|this\.(?:iconFacing|at|size|tilt)|u[A-Z]\w*)$/;
/** Non-Object3D controller classes store scratch math fields directly on `this` (e.g. `this.matrix`, `this.position`). */
const SCRATCH_SELF_FIELD = /^(?:position|scale|quaternion|matrix)$/;

describe('matrixWorldAutoUpdate = false guard across src/render', () => {
  it('never sets matrixWorldNeedsUpdate = true anywhere in src/render', () => {
    const violations: string[] = [];
    for (const [path, text] of Object.entries(RENDER_SOURCES)) {
      const file = path.slice(path.lastIndexOf('/') + 1);
      const lines = text.split(/\r?\n/);
      lines.forEach((line, i) => {
        if (/\bmatrixWorldNeedsUpdate\s*=\s*true\b/.test(line)) {
          violations.push(`${file}:${i + 1}: ${line.trim()}`);
        }
      });
    }
    expect(
      violations,
      'scene.matrixWorldAutoUpdate is false; call updateMatrixWorld() / updateMatrixWorld(true) instead of setting matrixWorldNeedsUpdate = true',
    ).toEqual([]);
  });

  it('calls updateMatrixWorld after every Object3D transform mutation in src/render', () => {
    const violations: string[] = [];
    const mutatorRe = /\b([A-Za-z_$][\w$.!]*?)\.(?:(position|quaternion|scale)\.(?:set|copy|add|addScaledVector|setFromMatrixPosition|setFromAxisAngle|setFromEuler|setScalar)\(|(rotation)\.[xyz]\s*=|(matrix)\.(?:fromArray|copy|compose|make\w+)\(|(lookAt)\()/;

    for (const [path, text] of Object.entries(RENDER_SOURCES)) {
      const file = path.slice(path.lastIndexOf('/') + 1);
      const extendsObject3D = /\bextends\s+THREE\./.test(text);
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
        const m = mutatorRe.exec(line);
        if (!m) continue;
        const target = m[1]!;
        const prop = m[2] ?? m[3] ?? m[4] ?? m[5] ?? '';
        if (SCRATCH_TARGET.test(target)) continue;
        if (!extendsObject3D && target === 'this' && SCRATCH_SELF_FIELD.test(prop)) continue;
        // Skip BufferAttribute / Geometry / Uniform / plain data helpers.
        if (/\b(?:geometry|uniforms|instanceMatrix)\b/.test(target)) continue;
        // Check that updateMatrixWorld( is called on the target (or its parent mesh) within the next 16 lines.
        const windowText = lines.slice(i, Math.min(lines.length, i + 17)).join('\n');
        const root = target.replace(/!$/, '');
        const hasUpdate =
          windowText.includes(`${root}.updateMatrixWorld(`)
          || windowText.includes(`${root}!.updateMatrixWorld(`)
          || (root === 'child' && windowText.includes('mesh.updateMatrixWorld(true)'));
        if (!hasUpdate) {
          violations.push(`${file}:${i + 1}: ${trimmed}`);
        }
      }
    }
    expect(
      violations,
      'scene.matrixWorldAutoUpdate is false; every Object3D transform change in src/render must call updateMatrixWorld() (or updateMatrixWorld(true) when children move)',
    ).toEqual([]);
  });
});

describe('ModelPool parent groups and manual matrixWorld updates', () => {
  function makeParents(scene: THREE.Scene): PoolParents {
    const parents: PoolParents = {
      chunks: new THREE.Group(),
      whole: new THREE.Group(),
      alwaysWhole: new THREE.Group(),
      far: new THREE.Group(),
      shadow: new THREE.Group(),
    };
    for (const g of Object.values(parents)) {
      g.matrixAutoUpdate = false;
      scene.add(g);
    }
    return parents;
  }

  it('updates the world matrix of every light once, even of one that never moves', () => {
    const text = RENDER_SOURCES['../src/render/renderer.ts']!;
    const lights = [...text.matchAll(/private (\w+) = new THREE\.\w*Light\(/g)].map((m) => m[1]!);
    expect(lights).toEqual(expect.arrayContaining(['hemi', 'sun']));
    for (const light of lights) expect(text, light).toContain(`this.${light}.updateMatrixWorld()`);
  });

  it('places sparse, chunked, far, and shadow meshes into their dedicated parent groups and reparents on materializeChunks', () => {
    const scene = new THREE.Scene();
    scene.matrixWorldAutoUpdate = false;
    const parents = makeParents(scene);
    const near = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(); // 12 tris
    const far = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    const pool = new ModelPool(parents, {
      near,
      far,
      shadow: near,
      material: new THREE.MeshBasicMaterial(),
      minChunkTris: 24,
    });
    const m = new THREE.Matrix4();
    pool.add(1, m.makeTranslation(2, 0, 2));
    // Sparse: near is in alwaysWhole, far in far, shadow in shadow, chunks empty.
    expect(parents.alwaysWhole.children).toHaveLength(1);
    expect(parents.whole.children).toHaveLength(0);
    expect(parents.far.children).toHaveLength(1);
    expect(parents.shadow.children).toHaveLength(1);
    expect(parents.chunks.children).toHaveLength(0);
    expect(parents.shadow.children[0]!.layers.isEnabled(SHADOW_LAYER)).toBe(true);
    expect(pool.isChunked).toBe(false);

    // Adding a second instance crosses 24 tris -> materializeChunks moves near from alwaysWhole into whole.
    pool.add(2, m.makeTranslation(18, 0, 2));
    expect(pool.isChunked).toBe(true);
    expect(parents.alwaysWhole.children).toHaveLength(0);
    expect(parents.whole.children).toHaveLength(1);
    expect(parents.chunks.children).toHaveLength(2);

    // setChunkMatrix updates only the chunk buffer and leaves the whole/shadow matrix intact.
    const wholeMesh = parents.whole.children[0] as THREE.InstancedMesh;
    const chunkMesh = parents.chunks.children[0] as THREE.InstancedMesh;
    const wholeVerBefore = wholeMesh.instanceMatrix.version;
    const squashed = new THREE.Matrix4().makeScale(0.7, 0.55, 0.7).setPosition(2, 0, 2);
    expect(pool.setChunkMatrix(1, squashed)).toBe(true);
    expect(wholeMesh.instanceMatrix.version).toBe(wholeVerBefore);
    const gotWhole = new THREE.Matrix4();
    const gotChunk = new THREE.Matrix4();
    wholeMesh.getMatrixAt(0, gotWhole);
    chunkMesh.getMatrixAt(0, gotChunk);
    expect(gotWhole.elements[5]).toBeCloseTo(1, 5);
    expect(gotChunk.elements[5]).toBeCloseTo(0.55, 5);
  });

  it('updates replacement and child matrixWorld immediately in replaceChunk even with matrixWorldAutoUpdate = false', () => {
    const scene = new THREE.Scene();
    scene.matrixWorldAutoUpdate = false;
    const parents = makeParents(scene);
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const pool = new ModelPool(parents, { near: geo, far: geo, shadow: geo, material: new THREE.MeshBasicMaterial() });
    pool.add(1, new THREE.Matrix4().makeTranslation(7, 0, 9));

    const group = new THREE.Group();
    group.matrixAutoUpdate = false;
    const leaf = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    leaf.position.set(0, 1, 0);
    leaf.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    group.add(leaf);
    scene.add(group);

    pool.replaceChunk(1, group);
    expect(group.matrixWorld.elements[12]).toBeCloseTo(7, 5);
    expect(group.matrixWorld.elements[14]).toBeCloseTo(9, 5);
    expect(leaf.matrixWorld.elements[12]).toBeCloseTo(7, 5);
    expect(leaf.matrixWorld.elements[13]).toBeCloseTo(1, 5);
    expect(leaf.matrixWorld.elements[14]).toBeCloseTo(9, 5);
    // Rotated 90 deg around Y -> local +X maps to world -Z.
    expect(leaf.matrixWorld.elements[2]).toBeCloseTo(-1, 5);
    pool.setDetail(Detail.Whole);
    pool.dispose();
  });
});

describe('FishShadows and WaterLights per-frame upload guards', () => {
  it('caches activeFish across frames at the same state.time and culls off-screen fish', () => {
    const scene = new THREE.Scene();
    const geo = new THREE.BoxGeometry(0.2, 0.2, 0.4);
    const shadows = new FishShadows(scene, geo);
    const state = newGame(101);
    // Advance to a time where fish are showing.
    let shown = 0;
    for (let t = 10; t < 300; t += 10) {
      state.time = t;
      shown = shadows.update(state, t, true);
      if (shown > 0) break;
    }
    expect(shown).toBeGreaterThan(0);
    // Off-screen predicate hides all fish while keeping cache valid.
    expect(shadows.update(state, state.time + 0.016, true, () => false)).toBe(0);
    // On-screen predicate brings the exact same count back.
    expect(shadows.update(state, state.time + 0.032, true, () => true)).toBe(shown);
  });

  it('uploads static WaterLights reflections once on non-lantern nights', () => {
    const origCreate = globalThis.document?.createElement;
    // Stub minimal canvas for glowTexture() in Node test environment.
    const fakeCtx = {
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillStyle: '',
      fillRect: () => {},
    };
    const fakeDoc = { createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx }) };
    if (!origCreate) (globalThis as unknown as { document: unknown }).document = fakeDoc;
    try {
      const scene = new THREE.Scene();
      const box = new THREE.BoxGeometry(0.2, 0.2, 0.2);
      const fakeModels = { get: () => box } as unknown as ModelLibrary;
      const wl = new WaterLights(scene, new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), fakeModels, new THREE.MeshBasicMaterial(), { uField: { value: null }, uNoise: { value: null } });
      const wet = new Uint8Array(96 * 96);
      wet[tileIndex(50, 50)] = 1;
      wl.set([49, 1, 49, 1.5], [], [], wet, []);
      const mesh = scene.children.find((c) => (c as THREE.InstancedMesh).geometry?.getAttribute?.('spot')) as THREE.InstancedMesh;
      const spots = mesh.geometry.getAttribute('spot') as THREE.InstancedBufferAttribute;
      expect(wl.update(1, 0.016, 1, false, 0)).toBe(1);
      const v1 = spots.version;
      expect(wl.update(1.016, 0.016, 1, false, 0)).toBe(1);
      expect(spots.version).toBe(v1);
      expect(wl.update(1.032, 0.016, 1, false, 0)).toBe(1);
      expect(spots.version).toBe(v1);
      // Calling set() invalidates and uploads once more.
      wl.set([49, 1, 49, 1.5], [], [], wet, []);
      expect(wl.update(1.048, 0.016, 1, false, 0)).toBe(1);
      expect(spots.version).toBeGreaterThan(v1);
    } finally {
      if (!origCreate) delete (globalThis as unknown as { document?: unknown }).document;
    }
  });
});
