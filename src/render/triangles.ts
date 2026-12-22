// Models laid into the land past the map, gathered into one mesh a block (see border.ts).

import { OWN_COLOR } from './soil';

/** Numbers for each vertex: place, normal, colour, and what the ground's shader makes of it (`aPath` in soil.ts). */
const STRIDE = 10;

/** A growing list of triangles, for the models laid into the land. */
export class Triangles {
  data = new Float32Array(STRIDE * 3 * 512);
  /** Vertices so far. */
  count = 0;

  private room(vertices: number): number {
    const need = (this.count + vertices) * STRIDE;
    if (need > this.data.length) {
      const bigger = new Float32Array(Math.max(need, this.data.length * 2));
      bigger.set(this.data);
      this.data = bigger;
    }
    const at = this.count * STRIDE;
    this.count += vertices;
    return at;
  }

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, r: number, g: number, b: number, path = OWN_COLOR): void {
    const o = this.room(1);
    const d = this.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = nx; d[o + 4] = ny; d[o + 5] = nz; d[o + 6] = r; d[o + 7] = g; d[o + 8] = b; d[o + 9] = path;
  }

  /** One attribute as an array of its own: `from` its first number in a vertex, `size` how many. */
  take(from: number, size: number): Float32Array {
    const out = new Float32Array(this.count * size);
    for (let v = 0; v < this.count; v++) for (let k = 0; k < size; k++) out[v * size + k] = this.data[v * STRIDE + from + k]!;
    return out;
  }
}
