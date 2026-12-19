// Loads the model pack (see pack.ts) and turns each model into one
// vertex-coloured geometry, so every model can be drawn with a single shared material.

import * as THREE from 'three';
import { BUILDINGS } from '../sim/defs';
import { allModelKeys, decodePack, isGzip } from './pack';

/** The pack's bytes, unwrapped from gzip when the server did not already do that. */
async function fetchPack(url: string, onProgress?: (done: number, total: number) => void): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  // Count the bytes as they arrive, for the loading bar. The length is only
  // the file's own when the server did not compress it on the way.
  const total = response.headers.get('Content-Encoding') ? 0 : Number(response.headers.get('Content-Length')) || 0;
  let buffer: ArrayBuffer;
  if (response.body && total > 0 && onProgress) {
    const bytes = new Uint8Array(total);
    const reader = response.body.getReader();
    let done = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (done + chunk.value.length > total) throw new Error(`${url}: longer than its Content-Length`);
      bytes.set(chunk.value, done);
      done += chunk.value.length;
      onProgress(done, total);
    }
    buffer = bytes.buffer.slice(0, done);
  } else {
    buffer = await response.arrayBuffer();
  }
  if (!isGzip(new Uint8Array(buffer))) return buffer;
  if (typeof DecompressionStream !== 'function') {
    throw new Error('This browser cannot decompress the model pack');
  }
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

/** A plain coloured block, used when a model file is missing so the game still runs. */
function placeholder(key: string): THREE.BufferGeometry {
  const def = (BUILDINGS as Record<string, { w: number; h: number } | undefined>)[key];
  const w = (def?.w ?? 1) * 0.8;
  const d = (def?.h ?? 1) * 0.8;
  const tall = key.startsWith('citizen') ? 0.4 : key.includes('_') || key === 'sprout' || key === 'field' ? 0.15 : 0.9;
  const g = new THREE.BoxGeometry(key.startsWith('citizen') ? 0.2 : w, tall, key.startsWith('citizen') ? 0.2 : d).toNonIndexed();
  g.translate(0, tall / 2, 0);
  g.deleteAttribute('uv');
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  const color = new THREE.Color().setHSL((hash % 360) / 360, 0.45, 0.55);
  const count = g.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([color.r, color.g, color.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

export class ModelLibrary {
  private geometries = new Map<string, THREE.BufferGeometry>();
  /** Model keys that fell back to a placeholder block. */
  readonly missing: string[] = [];

  get(key: string): THREE.BufferGeometry {
    let g = this.geometries.get(key);
    if (!g) {
      g = placeholder(key);
      this.geometries.set(key, g);
    }
    return g;
  }

  async load(baseUrl: string, onProgress?: (done: number, total: number) => void): Promise<void> {
    const keys = allModelKeys();
    try {
      for (const model of decodePack(await fetchPack(`${baseUrl}models.bin`, onProgress))) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(model.positions, 3));
        geometry.setAttribute('normal', new THREE.BufferAttribute(model.normals, 3));
        geometry.setAttribute('color', new THREE.BufferAttribute(model.colors, 3));
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        this.geometries.set(model.name, geometry);
      }
    } catch (error) {
      console.warn('Could not load the models; drawing placeholder blocks.', error);
    }
    for (const key of keys) {
      if (!this.geometries.has(key)) this.missing.push(key);
    }
    onProgress?.(keys.length, keys.length);
  }
}
