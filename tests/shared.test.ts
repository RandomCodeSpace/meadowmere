// Meshes that draw their own stretch of one geometry: trees and rocks, and buildings without their moving part.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ModelPool } from '../src/render/instances';
import { Grove, drawStretch, wear } from '../src/render/shared';

/** A model of `triangles` triangles whose every number is `mark`. */
function model(triangles: number, mark: number, Numbers: typeof Float32Array | typeof Int16Array = Float32Array): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const Kind = name === 'normal' ? Numbers : Float32Array;
    g.setAttribute(name, new THREE.BufferAttribute(new Kind(triangles * 9).fill(mark), 3, Kind === Int16Array));
  }
  return g;
}

/** What a draw would show of a mesh now, on the screen or in the shadow map: runs the hooks as three.js does. */
function drawn(mesh: THREE.Mesh, pass: 'Render' | 'Shadow'): [start: number, count: number] {
  const hook = (when: 'Before' | 'After'): void => (mesh[`on${when}${pass}`] as () => void)();
  hook('Before');
  const { start, count } = mesh.geometry.drawRange;
  hook('After');
  return [start, count];
}

describe('one geometry for many', () => {
  it('draws a stretch on the screen and in the shadow map, and leaves the geometry whole for everybody else', () => {
    const whole = model(10, 1);
    const mesh = new THREE.Mesh();
    drawStretch(mesh, { geometry: whole, start: 6, count: 9 });
    expect(mesh.geometry).toBe(whole);
    expect(drawn(mesh, 'Render')).toEqual([6, 9]);
    expect(drawn(mesh, 'Shadow')).toEqual([6, 9]);
    expect(whole.drawRange).toEqual({ start: 0, count: Infinity });
  });

  it('lays models end to end, changes over the meshes that draw them, and gives new ones their stretch', () => {
    const trees = [model(2, 1, Int16Array), model(5, 2, Int16Array), model(1, 3, Int16Array)];
    const other = model(4, 9, Int16Array);
    const scene = new THREE.Scene();
    const meshes = [...trees, other].map((g) => new THREE.Mesh(g));
    scene.add(...meshes);
    let freed = 0;
    for (const g of trees) g.addEventListener('dispose', () => freed++);
    // The same one twice is laid down once.
    const grove = new Grove([...trees, trees[1]!]);
    grove.settle(scene);
    expect(freed).toBe(3);
    expect(grove.geometry.getAttribute('position').count).toBe(8 * 3);
    const normals = grove.geometry.getAttribute('normal') as THREE.BufferAttribute;
    expect(normals.array).toBeInstanceOf(Int16Array);
    expect(normals.normalized).toBe(true);
    meshes.slice(0, 3).forEach((mesh, i) => {
      expect(mesh.geometry).toBe(grove.geometry);
      const [start, count] = drawn(mesh, 'Render');
      expect(count).toBe(trees[i]!.getAttribute('position').count);
      const values = (grove.geometry.getAttribute('position').array as Float32Array).slice(start * 3, (start + count) * 3);
      expect(new Set(values)).toEqual(new Set([i + 1]));
    });
    expect(meshes[3]!.geometry).toBe(other);
    const late = new THREE.Mesh();
    wear(late, trees[2]!);
    expect(drawn(late, 'Shadow')).toEqual([21, 3]);
  });

  it('leaves out a model whose numbers are of another kind, which then draws by itself', () => {
    const odd = model(3, 7, Float32Array);
    const grove = new Grove([model(2, 1, Int16Array), odd]);
    expect(grove.geometry.getAttribute('position').count).toBe(6);
    const mesh = new THREE.Mesh();
    wear(mesh, odd);
    expect(mesh.geometry).toBe(odd);
  });

  it('draws a building without its moving part from the whole model, however many there are', () => {
    const whole = model(12, 1);
    const still = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'color']) still.setAttribute(name, whole.getAttribute(name));
    still.setDrawRange(0, 24);
    const parent = new THREE.Group();
    const pool = new ModelPool(parent, { near: whole, far: whole, chunk: still, shadow: whole, material: new THREE.MeshBasicMaterial() });
    // More than a mesh holds at first, in two chunks.
    for (let i = 0; i < 20; i++) pool.add(i, new THREE.Matrix4().makeTranslation(i % 2 ? 3 : 40, 0, 3));
    const all = parent.children as THREE.InstancedMesh[];
    expect(new Set(all.map((mesh) => mesh.geometry))).toEqual(new Set([whole]));
    const chunks = all.filter((mesh) => mesh.visible && !mesh.castShadow);
    expect(chunks).toHaveLength(2);
    for (const mesh of chunks) expect(drawn(mesh, 'Render')).toEqual([0, 24]);
    // Its shadow and the view from far out have the part.
    for (const mesh of all.filter((m) => !chunks.includes(m))) expect(drawn(mesh, mesh.castShadow ? 'Shadow' : 'Render')).toEqual([0, Infinity]);
  });
});
