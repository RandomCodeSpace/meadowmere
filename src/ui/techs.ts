// The pictures of what the school teaches: a sheet of their own, which the
// phone fetches when the first of them shows. art/build_research_icons.py
// renders it, a row for each age in the order of the tree.

import { TECH_ORDER, type TechKind } from '../sim/defs';

/** The strip's own pictures stand after the technologies, in the sheet's last row. */
const TILES: readonly string[] = [...TECH_ORDER, 'research', 'scholar'];
export const TECH_COLUMNS = 6;
export const TECH_ROWS = Math.ceil(TILES.length / TECH_COLUMNS);

/** A technology's picture, or `research` (a book) or `scholar`. Decoration: what it is in says it in words. */
export function techIcon(name: TechKind | 'research' | 'scholar'): string {
  const i = TILES.indexOf(name);
  const at = `${(i % TECH_COLUMNS) * 100 / (TECH_COLUMNS - 1)}% ${Math.floor(i / TECH_COLUMNS) * 100 / (TECH_ROWS - 1)}%`;
  return `<span class="art tech" aria-hidden="true" style="background-size:${TECH_COLUMNS * 100}% ${TECH_ROWS * 100}%;background-position:${at}"></span>`;
}
