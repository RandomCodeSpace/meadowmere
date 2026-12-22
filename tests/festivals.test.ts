// The decorations of the season festivals, which the art makes ahead of the rules (art/build_festivals.py).

import { describe, expect, it } from 'vitest';
import parts from '../art/parts.json';
import { motionOf } from '../src/render/motion';
import { bakeGlb, readModel } from '../tools/assets.mjs';

const NAMES = ['kites', 'chimes', 'blossom_wheel', 'sun_catcher', 'whale', 'firefly_jar', 'straw_giant', 'harvest_crown', 'leaf_owl', 'ice_garden', 'lantern_tower', 'snow_bear'];

describe('the season festivals', () => {
  it('has twelve decorations, each with one part that moves, a light of its own colour and at most 700 triangles', () => {
    for (const name of NAMES) {
      const own = Object.keys(parts).filter((k) => k.startsWith(`festival_${name}__`));
      expect(own, name).toHaveLength(1);
      expect(motionOf(own[0]!), own[0]).not.toBeNull();
      const pieces = [`festival_${name}`, own[0]!].map((key) => bakeGlb(readModel(key)!)!);
      expect(pieces.reduce((n, p) => n + p.positions.length / 9, 0), name).toBeLessThanOrEqual(700);
      expect(pieces.some((p) => p.lit.includes(2)), name).toBe(true);
    }
  });

  it('leaves the heads and tails of the animals to the animals', () => {
    for (const key of ['cat__head', 'cat__tail', 'cow__head', 'dog__tail', 'merchant_wagon__head']) expect(motionOf(key), key).toBeNull();
  });
});
