// How far the fixed isometric camera may zoom out and pan: never so far that
// any part of the screen shows ground beyond the map's edge. Pure maths, no
// three.js, so it can be tested on its own.
//
// The camera looks along -(1, 1, 1). A screen of `halfW` × `halfH` world units
// (half its width and height) covers a rectangle of ground turned 45°: across
// the screen runs along (1, 0, -1), and up the screen along -(1, 0, 1)
// stretched by √3 (the ground is seen at a slant). Its corners lie at most
// (halfW + √3·halfH) / √2 tiles from the middle along x, and the same along z.

const SQRT3 = Math.sqrt(3);

/** Tiles from the middle of the screen to its furthest ground along x (and along z), for a span and screen size. */
export function groundReach(span: number, width: number, height: number): number {
  const short = Math.min(width, height);
  const halfW = (span * width) / short / 2;
  const halfH = (span * height) / short / 2;
  return (halfW + SQRT3 * halfH) / Math.SQRT2;
}

/** The widest span (tiles across the short side of the screen) that keeps the whole screen on a map `mapW` × `mapH`. */
export function widestSpan(mapW: number, mapH: number, width: number, height: number): number {
  return Math.min(mapW, mapH) / 2 / groundReach(1, width, height);
}

/**
 * Keeps a view on the map: the span between `minSpan` and the widest the
 * screen allows (and `maxSpan`), and the middle far enough from every edge
 * that no corner of the screen leaves the map. Changes `view` in place.
 */
export function fitView(
  view: { x: number; z: number; span: number }, width: number, height: number,
  mapW: number, mapH: number, minSpan: number, maxSpan: number,
): void {
  view.span = Math.min(maxSpan, widestSpan(mapW, mapH, width, height), Math.max(minSpan, view.span));
  const reach = groundReach(view.span, width, height);
  view.x = Math.min(mapW - reach, Math.max(reach, view.x));
  view.z = Math.min(mapH - reach, Math.max(reach, view.z));
}
