// Soft noise shared by the sky and the water.

import * as THREE from 'three';

const smoothUnit = (t: number): number => t * t * (3 - 2 * t);

/** A small tiling cloud of soft noise, for cloud shadows, mist banks, puddles and light on the water. */
export function noiseTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const lattice = (x: number, y: number, period: number): number => {
    let h = (((x % period) + period) % period) * 374761393 + (((y % period) + period) % period) * 668265263 + period * 97;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const value = (x: number, y: number, period: number): number => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const sx = smoothUnit(x - x0);
    const sy = smoothUnit(y - y0);
    const a = lattice(x0, y0, period);
    const b = lattice(x0 + 1, y0, period);
    const c = lattice(x0, y0 + 1, period);
    const d = lattice(x0 + 1, y0 + 1, period);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      // Three octaves, each tiling across the texture.
      let v = 0;
      let weight = 0;
      for (const [cells, w] of [[4, 0.55], [8, 0.3], [16, 0.15]] as const) {
        v += value((i / size) * cells, (j / size) * cells, cells) * w;
        weight += w;
      }
      const o = (j * size + i) * 4;
      data[o] = data[o + 1] = data[o + 2] = Math.round((v / weight) * 255);
      data[o + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}
