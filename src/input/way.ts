// A finger tells where it is once a frame at most: on a busy phone a quick one
// passes a whole field between two of its points.

export interface Spot { gx: number; gy: number }

/** Calls `visit` for points on the way from `from` to `to`, never more than `step` tiles apart: `to` is the last, `from` is not among them. */
export function onTheWay(from: Spot, to: Spot, step: number, visit: (gx: number, gy: number) => void): void {
  const n = Math.max(1, Math.ceil(Math.hypot(to.gx - from.gx, to.gy - from.gy) / step));
  for (let i = 1; i <= n; i++) visit(from.gx + ((to.gx - from.gx) * i) / n, from.gy + ((to.gy - from.gy) * i) / n);
}
