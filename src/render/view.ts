// How far the fixed isometric camera may zoom out and pan. Pure maths, no
// three.js, so it can be tested on its own.
//
// The middle of the screen may go anywhere on the map, right out to its edges
// and corners, so every tile can be brought to the middle of the screen at any
// zoom. Past the map's edge lies scenery (see border.ts), deep enough to fill
// everything the screen can then show: zoomed fully out the screen reaches half
// the map beyond its middle, so with the middle on an edge it reaches that far
// past the edge (`borderReach`), and never shows empty space.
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

/**
 * The widest span (tiles across the short side of the screen): where the
 * screen, its middle on the middle of a map `mapW` × `mapH`, just reaches the
 * map's edges. Zoomed out that far the whole screen is still the game.
 */
export function widestSpan(mapW: number, mapH: number, width: number, height: number): number {
  return Math.min(mapW, mapH) / 2 / groundReach(1, width, height);
}

/**
 * The furthest beyond the map's edge (tiles, along x or z) that any part of
 * the screen not hidden by a menu can show, whatever the screen's shape: the
 * reach at the widest span, with the middle of the screen on the edge.
 */
export function borderReach(mapW: number, mapH: number): number {
  return Math.min(mapW, mapH) / 2;
}

/**
 * Tiles past the northern and western edges the middle of the screen may go:
 * there the mountains stand up the screen (see border.ts), and the view must
 * reach up to their tops and the sky.
 */
export const MOUNTAIN_VIEW = 12;

/** Tiles past the southern and eastern edges the middle of the screen may go in a village with landmarks, to reach the ones that stand there. */
export const LANDMARK_VIEW = 4;
/** How far past its reach from the map's edge (`borderReach`) the scenery goes on: `BORDER` in border.ts. */
export const SPARE = 8;

/**
 * Keeps a view in bounds: the span between `minSpan` and the widest the screen
 * allows (and `maxSpan`), and the middle on the map or a little past it towards
 * the mountains (`MOUNTAIN_VIEW`). Changes `view` in place.
 *
 * `coverBottom` is how many pixels at the bottom of the screen a menu hides.
 * What is left above it has its middle higher up the screen by half the menu,
 * which on the ground is back along -x and -z (up the screen runs along
 * -(1, 0, 1)); so the view may go that much further along +x and +z, and
 * ground at the map's lower edges can still be brought to the middle of what
 * shows above the menu. `beyond` lets it go that many tiles past those edges.
 */
export function fitView(
  view: { x: number; z: number; span: number }, width: number, height: number,
  mapW: number, mapH: number, minSpan: number, maxSpan: number, coverBottom = 0, beyond = 0,
): void {
  view.span = Math.min(maxSpan, widestSpan(mapW, mapH, width, height), Math.max(minSpan, view.span));
  const hidden = (Math.min(Math.max(0, coverBottom), height) * view.span) / Math.min(width, height);
  const up = (SQRT3 * hidden) / 2 / Math.SQRT2;
  // Zoomed far out only as far as there is scenery to show.
  const spare = borderReach(mapW, mapH) + SPARE - groundReach(view.span, width, height) - up;
  const past = up + Math.min(beyond, Math.max(0, spare));
  view.x = Math.min(mapW + past, Math.max(-MOUNTAIN_VIEW, view.x));
  view.z = Math.min(mapH + past, Math.max(-MOUNTAIN_VIEW, view.z));
}

/** The span (tiles across the short side of the screen) of the view from high up, over the whole world. */
export const WORLD_SPAN = 60;

/**
 * Keeps the view from high up in bounds, changing `view` in place: from the
 * widest span of the village up to `WORLD_SPAN`, wider than the map, with the
 * sea to the right, the mountains and the sky along the top and the deep wood
 * at the bottom left. Only the wood has an end (`border` tiles past the map),
 * so only it holds the view back.
 */
export function fitWorld(
  view: { x: number; z: number; span: number }, width: number, height: number, mapW: number, mapH: number, border: number,
): void {
  const widest = widestSpan(mapW, mapH, width, height);
  view.span = Math.max(widest, Math.min(WORLD_SPAN, view.span));
  const reach = groundReach(view.span, width, height);
  const south = Math.min(mapH, mapH + border - reach);
  view.x = Math.min(mapW, Math.max(0, view.x));
  view.z = Math.min(south, Math.max(0, view.z));
}

/**
 * How far over the ground (tiles, along x and z) a point `dx`, `dy` pixels from
 * the middle of the screen lies from the ground at the middle. `short` is the
 * screen's shorter side in pixels.
 */
export function groundOffset(dx: number, dy: number, span: number, short: number): { x: number; z: number } {
  const across = ((dx * span) / short) / Math.SQRT2;
  const down = ((dy * span * SQRT3) / short) / Math.SQRT2;
  return { x: across + down, z: down - across };
}

/**
 * Where something the player is led to goes on the screen, in pixels from the middle of the free part, which reaches `w` and
 * `h` to its sides: `room` inside its edges for the hand and its words, and so that the town hall, `dx` and `dy` pixels away
 * from it, stays as near to the middle as it can. In the middle itself when the hall cannot be in sight with it.
 */
export function besideHall(dx: number, dy: number, w: number, h: number, room: { x: number; y: number }): { x: number; y: number } {
  const [x, y] = [Math.max(0, w - room.x), Math.max(0, h - room.y)];
  if (Math.abs(dx) > w + x || Math.abs(dy) > h + y) return { x: 0, y: 0 };
  return { x: Math.min(x, Math.max(-x, -dx)) + 0, y: Math.min(y, Math.max(-y, -dy)) + 0 };
}

/** The span at which something `tall` tiles high fits into `pixels` of the screen's height, with a tile to spare above and below. */
export const spanFor = (tall: number, pixels: number, short: number): number => ((tall * Math.sqrt(2 / 3) + 2) * short) / pixels;

/**
 * How hard a finger at `at` near either end of `from`..`to` pushes the map
 * along: 0 in the middle, up to -1 at the start and 1 at the end, rising over
 * the last `zone` pixels.
 */
export function edgePush(at: number, from: number, to: number, zone: number): number {
  if (at < from + zone) return -Math.min(1, (from + zone - at) / zone);
  if (at > to - zone) return Math.min(1, (at - to + zone) / zone);
  return 0;
}
