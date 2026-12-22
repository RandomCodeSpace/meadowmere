// No emoji may reach the screen: every symbol the source uses has a picture of its own.
// @ts-expect-error The tests run in Node; the game's types do not know it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import page from '../index.html?raw';
import { ICONS_FILE, ICON_COLUMNS, ICON_ROWS, emblem, icon, iconIndex, iconName, withIcons } from '../src/icons';
import { ERAS } from '../src/sim/defs';

const styles = readFileSync('src/styles.css', 'utf8') as string;
const menus = readFileSync('src/ui/menus.css', 'utf8') as string;
const sources: Record<string, string> = {
  ...import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }),
  'index.html': page,
};

describe('icons', () => {
  it('draws a picture for every symbol in the source', () => {
    const plain = new Set<string>();
    for (const [file, text] of Object.entries(sources)) {
      for (const [symbol] of text.matchAll(/\p{Emoji_Presentation}\uFE0F?|\p{Extended_Pictographic}\uFE0F/gu)) {
        if (!withIcons(symbol).includes('class="art"')) plain.add(`${symbol} in ${file}`);
      }
    }
    expect(Object.keys(sources).length).toBeGreaterThan(30);
    expect([...plain]).toEqual([]);
  });

  it('names the picture file in one place', () => {
    const named = Object.entries(sources).filter(([, text]) => /icons\/village\.\w+'/.test(text)).map(([file]) => file);
    expect(named).toEqual(['../src/icons.ts']);
  });

  it('has a tile in the picture file for every name', () => {
    expect(iconIndex('❔')).toBe(99);
    // Pictures that came later stand after it, and none past the sheet.
    for (const symbol of ['🍾', '🎺', '📖', '🧭', '🎈', '🎨']) {
      expect(iconIndex(symbol)).toBeGreaterThan(99);
      expect(iconIndex(symbol)).toBeLessThan(ICON_COLUMNS * ICON_ROWS);
    }
    expect(iconName('no symbol')).toBe('unknown');
    expect(styles).toContain(`background-size: ${ICON_COLUMNS * 100}% ${ICON_ROWS * 100}%`);
    expect(icon('paint')).toContain(`${(10 * 100) / (ICON_ROWS - 1)}%`);
  });

  it('keeps the sheet that loads before play small, and as large as its rows say', () => {
    const file = readFileSync(`public/${ICONS_FILE}`);
    expect(file.length).toBeLessThan(125_000);
    // The size in the header of a WebP with transparency (VP8X): less one, in three bytes each.
    const size = (at: number): number => file[at]! + file[at + 1]! * 256 + file[at + 2]! * 65536 + 1;
    expect([size(24), size(27)]).toEqual([ICON_COLUMNS * 96, ICON_ROWS * 96]);
  });

  it('has an emblem for every age, in a sheet that nothing asks for before one shows', () => {
    const at = ERAS.map((_, i) => emblem(i + 1));
    expect(new Set(at).size).toBe(ERAS.length);
    expect(at[0]).toContain('background-position:0% 0');
    expect(at.at(-1)).toContain('background-position:100% 0');
    expect(menus).toContain(`background-size: ${ERAS.length * 100}% 100%`);
    expect(readFileSync('public/icons/emblems.webp').length).toBeLessThan(50_000);
    expect(page).not.toContain('emblems');
  });
});
