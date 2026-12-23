// Shared settings types and defaults so startup code does not pull SettingsView into the main bundle.

import type { Cloud } from '../cloud/sync';
import type { BackupResult, SaveData } from '../sim/save';
import type { GameState } from '../sim/state';
import type { PanelView } from './panel';

export type Sharpness = 'full' | 'balanced' | 'saver';

export interface Settings {
  sound: boolean;
  /** Waves, wind, rain, birds and the murmur of the town behind the taps, while `sound` is on. */
  worldSounds: boolean;
  perf: boolean;
  shadows: boolean;
  sharpness: Sharpness;
  /** The time of day follows the phone's own clock instead of the game's twenty-minute day. */
  followClock: boolean;
  /** Rain, leaves, dust, fireflies and birds. Off for low-power play. */
  weatherFx: boolean;
  /** Fewer frames while watching the village; snaps back to full rate on any touch or animation. */
  saveBattery: boolean;
  /** How many times the "lift to build" tip has been shown while placing (it stops after a few). */
  placeTips: number;
}

// The frame-rate meter is for testing; a new player should not meet it on the first screen.
export const DEFAULT_SETTINGS: Settings = {
  sound: true, worldSounds: true, perf: false, shadows: true, sharpness: 'full', followClock: false, weatherFx: true, saveBattery: false, placeTips: 0,
};

/** What the settings need from the rest of the interface. */
export interface SettingsHost {
  settings: Settings;
  baseUrl: string;
  cloud?: Cloud;
  /** The 500-walker performance test is on. */
  stress: boolean;
  /** The player tapped the version number often enough: the cards for testing show, until the game is closed. */
  tests: boolean;
  open(view: PanelView | null): void;
  toast(text: string, kind?: 'good' | 'bad' | 'info'): void;
  /** Takes over changed settings. */
  apply(): void;
  speed(value: number): void;
  setStress(on: boolean): void;
  phoneCheck(): void;
  backup(): Promise<string>;
  inspectBackup(code: string): Promise<BackupResult>;
  restore(state: GameState): void;
  reset(): void;
}

export type SettingsTab = 'play' | 'looks' | 'village' | 'cloud';
export type { SaveData };
