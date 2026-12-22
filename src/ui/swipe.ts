// Sideways swipes that turn a page, for the cards of the build menu and the
// paged sheets, and the guard that keeps a finger on the map off the buttons.

import { DOUBLE_TAP_MS, DOUBLE_TAP_SLOP } from '../input/controls';
import { stage } from './stage';

/** How far (pixels) a finger moves sideways before it is a swipe, and before letting go turns the page. */
const SLOP = 10;
const TURN = 34;

/**
 * Turns pages when a finger swipes sideways over `area`: `turn(1)` for the next
 * page (a swipe to the left), `turn(-1)` for the one before.
 * `strip`, if any, follows the finger. A swipe never presses what is under it.
 */
export function onSwipe(area: HTMLElement, turn: (by: 1 | -1) => void, strip?: () => HTMLElement | null): void {
  let id = -1;
  let swiping = false;
  let swiped = false;
  const from = { x: 0, y: 0 };
  const at = { x: 0, y: 0 };
  const follow = (dx: number): void => {
    const el = strip?.();
    if (el) el.style.transform = dx ? `translateX(${Math.round(dx * 0.5)}px)` : '';
  };
  area.addEventListener('pointerdown', (e) => {
    swiped = false;
    if (!e.isPrimary || (e.target as Element).closest('input, textarea, select')) return;
    id = e.pointerId;
    swiping = false;
    stage.fromPage(e.clientX, e.clientY, from);
  });
  window.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    stage.fromPage(e.clientX, e.clientY, at);
    const dx = at.x - from.x;
    if (!swiping && Math.abs(dx) > SLOP && Math.abs(dx) > 1.5 * Math.abs(at.y - from.y)) swiping = true;
    if (swiping) follow(dx);
  });
  const end = (e: PointerEvent): void => {
    if (e.pointerId !== id) return;
    id = -1;
    if (!swiping) return;
    swiping = false;
    swiped = true;
    follow(0);
    const dx = at.x - from.x;
    if (e.type === 'pointerup' && Math.abs(dx) >= TURN) turn(dx < 0 ? 1 : -1);
  };
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  area.addEventListener('click', (e) => {
    if (!swiped || e.detail === 0) return;
    swiped = false;
    e.stopPropagation();
    e.preventDefault();
  }, true);
}

/**
 * WebKit sends the click of a tap to a button up to a finger's width away. A
 * tap on the map just above the tools would then act on the map and press the
 * tool as well. A press that began outside `ui` presses nothing in it. Nor
 * does the second of two quick taps on the map, when the first one opened a
 * menu under the finger.
 */
export function keepMapTapsOff(ui: HTMLElement): void {
  let inside = true;
  const map = { time: -Infinity, x: 0, y: 0 };
  document.addEventListener('pointerdown', (e) => {
    inside = ui.contains(e.target as Node);
    if (!inside) {
      map.time = e.timeStamp;
      map.x = e.clientX;
      map.y = e.clientY;
    } else if (e.timeStamp - map.time < DOUBLE_TAP_MS && Math.hypot(e.clientX - map.x, e.clientY - map.y) < DOUBLE_TAP_SLOP) {
      inside = false;
    }
  }, true);
  ui.addEventListener('click', (e) => {
    // A click with no press (detail 0) comes from a keyboard or a screen reader.
    if (inside || e.detail === 0) return;
    e.stopPropagation();
    e.preventDefault();
  }, true);
}
