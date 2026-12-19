// Loads the Blender-made models and turns each into one vertex-coloured
// geometry, so every model can be drawn with a single shared material.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUILDINGS, CROP_ORDER, type BuildingKind } from '../sim/defs';

export const EXTRA_MODELS = ['sprout', 'citizen_body', 'citizen_head', 'windmill_blades'] as const;

export function allModelKeys(): string[] {
  const keys: string[] = [];
  for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
    if (!BUILDINGS[kind].flat) keys.push(kind);
  }
  for (const crop of CROP_ORDER) keys.push(`${crop}_mid`, `${crop}_ripe`);
  keys.push(...EXTRA_MODELS);
  // The animals that live in pens.
  for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
    const animal = BUILDINGS[kind].produce?.animal;
    if (animal && !keys.includes(animal)) keys.push(animal);
  }
  return keys;
}

const WHITE = new THREE.Color(1, 1, 1);

/** Flattens a loaded scene into one geometry with material colours baked into vertices. */
function bake(root: THREE.Object3D): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    let g = mesh.geometry.clone();
    g.applyMatrix4(mesh.matrixWorld);
    if (g.index) g = g.toNonIndexed();
    if (!g.getAttribute('normal')) g.computeVertexNormals();

    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const base = (material as THREE.MeshStandardMaterial | undefined)?.color ?? WHITE;
    const position = g.getAttribute('position');
    const normal = g.getAttribute('normal');
    const existing = g.getAttribute('color');
    const count = position.count;
    const positions = new Float32Array(count * 3);
    const normals = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = position.getX(i);
      positions[i * 3 + 1] = position.getY(i);
      positions[i * 3 + 2] = position.getZ(i);
      normals[i * 3] = normal.getX(i);
      normals[i * 3 + 1] = normal.getY(i);
      normals[i * 3 + 2] = normal.getZ(i);
      colors[i * 3] = base.r * (existing ? existing.getX(i) : 1);
      colors[i * 3 + 1] = base.g * (existing ? existing.getY(i) : 1);
      colors[i * 3 + 2] = base.b * (existing ? existing.getZ(i) : 1);
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(out);
  });
  if (parts.length === 0) return null;
  const merged = parts.length === 1 ? parts[0]! : mergeGeometries(parts, false);
  if (!merged) return null;
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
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
    const loader = new GLTFLoader();
    const keys = allModelKeys();
    let done = 0;
    await Promise.all(keys.map(async (key) => {
      try {
        const gltf = await loader.loadAsync(`${baseUrl}models/${key}.glb`);
        const geometry = bake(gltf.scene);
        if (geometry) this.geometries.set(key, geometry);
        else this.missing.push(key);
      } catch {
        this.missing.push(key);
      }
      onProgress?.(++done, keys.length);
    }));
  }
}
