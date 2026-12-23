// The soft dark disc on the ground under whatever moves: people, animals,
// vehicles, airships. It has a texture of one white point only so that it shares
// its shader program with the icons over the village, which have a real one.

import * as THREE from 'three';

let white: THREE.DataTexture | null = null;

/** The disc's material; `opacity` is how dark it is. */
export function shadeMaterial(opacity: number): THREE.MeshBasicMaterial {
  if (!white) {
    white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    white.needsUpdate = true;
  }
  return new THREE.MeshBasicMaterial({ color: 0x1d2a12, map: white, transparent: true, opacity, depthWrite: false });
}

let disc: THREE.BufferGeometry | null = null;

/** The disc itself, one tile wide, flat on the ground: one for all who draw it. */
export const shadeDisc = (): THREE.BufferGeometry => (disc ??= new THREE.CircleGeometry(0.5, 14).rotateX(-Math.PI / 2));
