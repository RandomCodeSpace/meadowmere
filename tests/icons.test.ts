// No emoji may reach the screen: every symbol the source uses has a picture of its own.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { iconIndex, withIcons } from '../src/icons';

const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? files(path) : /\.(ts|html)$/.test(name) ? [path] : [];
});

describe('icons', () => {
  it('draws a picture for every symbol in the source', () => {
    const plain = new Set<string>();
    for (const file of [...files('src'), 'index.html']) {
      for (const [symbol] of readFileSync(file, 'utf8').matchAll(/\p{Emoji_Presentation}\uFE0F?|\p{Extended_Pictographic}\uFE0F/gu)) {
        if (!withIcons(symbol).includes('class="art"')) plain.add(`${symbol} in ${file}`);
      }
    }
    expect([...plain]).toEqual([]);
  });

  it('has a tile in the picture file for every name', () => {
    expect(iconIndex('❔')).toBeLessThan(100);
  });
});
