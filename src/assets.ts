// Resolves logical model pack and menu thumbnail names to their content-hashed
// build filenames (from virtual:asset-manifest), or plain names in dev/tests.

import { PACK_FILES, THUMB_FILES } from 'virtual:asset-manifest';

export const packFile = (logical: string): string => PACK_FILES[logical] ?? logical;
export const thumbFile = (key: string): string => THUMB_FILES[key] ?? `thumbs/${key}.png`;
