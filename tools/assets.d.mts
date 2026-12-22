// Types for tools/assets.mjs, so the TypeScript tests and vite.config.ts can use it.
import type { Plugin } from 'vite';

export const MODELS_DIR: string;
export const THUMBS_DIR: string;
export const THUMB_SIZE: number;

export interface BakedModel {
  positions: Float64Array;
  normals: Float64Array;
  /** Linear RGB. */
  colors: Float64Array;
  /** Per vertex, 1 where its material is one of LIT_COLORS (it glows after dark). */
  lit: Uint8Array;
}

export function bakeGlb(bytes: Uint8Array): BakedModel | null;
export function readModel(key: string): Uint8Array | null;
export function packedThumbnails(military?: boolean): string[];
export function buildModelPack(options?: { compress?: boolean; military?: boolean }): { bytes: Uint8Array; missing: string[]; count: number };
export function buildModelPacks(options?: { compress?: boolean; military?: boolean }): {
  files: Map<string, { bytes: Uint8Array; count: number }>;
  missing: string[];
  count: number;
};

export const PALETTE_MAX_RMSE: number;
export const PALETTE_MAX_P99: number;
export function decodePng(bytes: Uint8Array): { width: number; height: number; rgba: Uint8Array };
export function resizeRgba(src: Uint8Array, sw: number, sh: number, dw: number, dh: number): Uint8Array;
export function encodePng(rgba: Uint8Array, width: number, height: number, thorough?: boolean): Uint8Array;
export function encodePalettePng(rgba: Uint8Array, width: number, height: number, thorough?: boolean): Uint8Array;
export function measurePaletteError(orig: Uint8Array, quant: Uint8Array): { rmse: number; p99: number };
export function buildThumbnail(key: string, thorough?: boolean): Uint8Array;

export function gameAssets(): Plugin;
