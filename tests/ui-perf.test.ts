// UI layout thrash and Save battery setting guards.

import { describe, expect, it } from 'vitest';
import topbarSource from '../src/ui/topbar.ts?raw';
import { DEFAULT_SETTINGS } from '../src/ui/settings';

describe('UI layout and Save battery guards', () => {
  it('defaults saveBattery to off', () => {
    expect(DEFAULT_SETTINGS.saveBattery).toBe(false);
  });

  it('never triggers synchronous offsetWidth reflows in TopBar', () => {
    expect(topbarSource).not.toMatch(/\.offsetWidth\b/);
    expect(topbarSource).not.toMatch(/\.offsetHeight\b/);
  });
});
