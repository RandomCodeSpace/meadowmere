// The guard that keeps a finger on the map off the buttons beside it.

import { DOUBLE_TAP_MS, DOUBLE_TAP_SLOP } from '../input/controls';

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
