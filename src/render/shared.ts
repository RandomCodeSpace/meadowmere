// Several meshes that draw from one geometry, each its own stretch of it.
//
// Every geometry is a set of buffers of its own on the graphics card, and there
// are many small ones: a tree alone has three (as the screen draws it, for its
// shadow, and from far out). `Grove` lays all trees and rocks end to end in one.
// A building with a moving part needs no second copy either: without the part it
// is the first stretch of the whole model (see `ModelLibrary.still`).

import * as THREE from 'three';

/** A run of vertices of a geometry. */
export interface Stretch {
  geometry: THREE.BufferGeometry;
  start: number;
  count: number;
}

/**
 * Lets a mesh draw only a stretch, on screen and in the shadow map. The range belongs to the geometry in three.js, so it
 * is set just before each draw and taken back right after: whoever else draws the same geometry gets all of it.
 */
export function drawStretch(mesh: THREE.Mesh, stretch: Stretch): void {
  const narrow = (): void => stretch.geometry.setDrawRange(stretch.start, stretch.count);
  const widen = (): void => stretch.geometry.setDrawRange(0, Infinity);
  mesh.geometry = stretch.geometry;
  mesh.onBeforeRender = mesh.onBeforeShadow = narrow;
  mesh.onAfterRender = mesh.onAfterShadow = widen;
}

const ATTRIBUTES = ['position', 'normal', 'color'] as const;

/** The stretch that stands for a geometry which has moved into a `Grove`. */
const moved = new WeakMap<THREE.BufferGeometry, Stretch>();

/** Gives a mesh a geometry to draw, or its stretch of the grove if it has moved there. */
export function wear(mesh: THREE.Mesh, geometry: THREE.BufferGeometry): void {
  const stretch = moved.get(geometry);
  if (stretch) drawStretch(mesh, stretch);
  else mesh.geometry = geometry;
}

/** Many small geometries end to end in one. */
export class Grove {
  readonly geometry = new THREE.BufferGeometry();

  /** Takes in all that have the same kind of numbers as the first (they come from one library, so that is every one). */
  constructor(sources: Iterable<THREE.BufferGeometry>) {
    const all = [...new Set(sources)];
    const like = (g: THREE.BufferGeometry): boolean => ATTRIBUTES.every((name) => {
      const a = g.getAttribute(name) as THREE.BufferAttribute | undefined, b = all[0]!.getAttribute(name) as THREE.BufferAttribute;
      return !!a && a.array.constructor === b.array.constructor && a.normalized === b.normalized && a.itemSize === b.itemSize;
    });
    const taken = all.filter((g) => !g.index && like(g));
    const total = taken.reduce((sum, g) => sum + g.getAttribute('position').count, 0);
    if (total === 0) return;
    for (const name of ATTRIBUTES) {
      const first = taken[0]!.getAttribute(name) as THREE.BufferAttribute;
      const Numbers = first.array.constructor as new (length: number) => THREE.TypedArray;
      const array = new Numbers(total * first.itemSize);
      let at = 0;
      for (const g of taken) {
        const { array: part } = g.getAttribute(name) as THREE.BufferAttribute;
        array.set(part, at);
        at += part.length;
      }
      this.geometry.setAttribute(name, new THREE.BufferAttribute(array, first.itemSize, first.normalized));
    }
    this.geometry.computeBoundingBox();
    this.geometry.computeBoundingSphere();
    let start = 0;
    for (const g of taken) {
      const { count } = g.getAttribute('position');
      moved.set(g, { geometry: this.geometry, start, count });
      start += count;
      // What it held on the graphics card so far.
      g.dispose();
    }
  }

  /** Changes over every mesh that still draws one of the geometries by itself. */
  settle(scene: THREE.Object3D): void {
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh) wear(o, o.geometry as THREE.BufferGeometry);
    });
  }
}
