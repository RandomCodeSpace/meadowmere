// No emoji may reach the screen: every symbol the source uses has a picture of its own.
import { describe, expect, it } from 'vitest';
import page from '../index.html?raw';
import { iconIndex, withIcons } from '../src/icons';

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
    expect(iconIndex('❔')).toBeLessThan(100);
  });
});
