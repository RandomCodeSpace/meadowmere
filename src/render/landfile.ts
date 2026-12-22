// How the baked land is kept in land.bin (see tools/land.mjs, which writes it).
// Node runs this file directly in the tool, so it imports nothing.

/** Tiles of land past each edge of the map. */
export const LAND_BORDER = 56;
/** Samples of the height to a tile. */
export const LAND_RES = 2;
/** Steps of the kept height to a tile. */
export const LAND_SCALE = 64;

export interface LandFile {
  /** Samples across and down, from (-LAND_BORDER, -LAND_BORDER). */
  width: number;
  height: number;
  heights: Float32Array;
  /** How much water runs over a point, 0 to 255, at half the detail of the heights. */
  flowWidth: number;
  flow: Uint8Array;
}

/** Reads land.bin, already unwrapped from gzip. */
export function readLand(buffer: ArrayBuffer): LandFile {
  const [, width, height, flowWidth, flowHeight] = new Uint32Array(buffer, 0, 5) as unknown as [number, number, number, number, number];
  const bytes = new Uint8Array(buffer, 20);
  let at = 0;
  const values = (w: number, h: number): Int32Array => {
    const out = new Int32Array(w * h);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const k = j * w + i;
        const d = bytes[at + k]! | (bytes[at + w * h + k]! << 8);
        const a = i ? out[k - 1]! : 0;
        const b = j ? out[k - w]! : 0;
        const c = i && j ? out[k - w - 1]! : 0;
        out[k] = Math.max(0, a + b - c) + (d & 1 ? -((d + 1) >> 1) : d >> 1);
      }
    }
    at += w * h * 2;
    return out;
  };
  const heights = Float32Array.from(values(width, height), (v) => v / LAND_SCALE);
  return { width, height, heights, flowWidth, flow: Uint8Array.from(values(flowWidth, flowHeight)) };
}
