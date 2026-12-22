import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Atmosphere } from '../src/render/sky';
import { emptySky } from '../src/sim/weather';

const atmosphere = (): Atmosphere => new Atmosphere(new THREE.DirectionalLight(), new THREE.HemisphereLight(), new THREE.Vector3());

describe('lightning', () => {
  it('never flashes more than twice in any second, however long the storm and however often one breaks out', () => {
    for (const broken of [false, true]) {
      const air = atmosphere();
      const sky = emptySky();
      const flashes: number[] = [];
      let before = 0;
      for (let frame = 0; frame < 60 * 1800; frame++) {
        // At 60x the village's storms come and go within seconds.
        sky.storm = broken && Math.floor(frame / 150) % 2 ? 0 : 1;
        air.update(sky, 1 / 60, 0);
        if (air.flash > before) flashes.push(frame / 60);
        before = air.flash;
      }
      expect(flashes.length).toBeGreaterThan(50);
      for (let i = 1; i < flashes.length; i++) expect(flashes[i]! - flashes[i - 1]!).toBeGreaterThan(0.5);
    }
  });
});

describe('snow on the ground', () => {
  it('settles sooner while the clock runs fast, so a short snowfall leaves the land white', () => {
    const cover = (pace: number): number => {
      const air = atmosphere();
      const sky = emptySky();
      air.update(sky, 1 / 60, 0);
      air.pace = pace;
      sky.snow = 0.8;
      for (let frame = 0; frame < 60 * 5; frame++) air.update(sky, 1 / 60, 0);
      return air.snowCover;
    };
    expect(cover(1)).toBeLessThan(0.15);
    expect(cover(60)).toBeGreaterThan(0.9);
  });
});
