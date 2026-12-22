// Draws the twelve landmarks (see src/sim/landmarks.ts), each at the step its
// restoring has reached. A land laid without them draws and loads nothing.
//
// Up close each is one draw, left out when off screen, and one more for a part
// that moves; from high up all twelve are one draw of their far models, and the
// shadow map draws all of them as one. They share the buildings' material. Their
// lamps are among the village's lamp glows and their steam and mist among the
// chimney smoke, so none of that costs a draw.

import * as THREE from 'three';
import { LANDMARK_KINDS, type LandmarkKind } from '../sim/defs';
import { FINISHED, type LandmarkSite, type LandmarkSteps } from '../sim/landmarks';
import type { BorderLand } from './border';
import { SHADOW_LAYER, movePart } from './instances';
import type { ModelLibrary, ModelPart } from './models';
import { motionOf, type Motion } from './motion';
import type { Terrain } from './terrain';

/** The sea laps a little over the foot of what stands in it. */
const IN_WATER = -0.02;
/** Seconds from a step being done to its showing: the camera is on its way there meanwhile (see main.ts). */
export const ARRIVE = 0.95;
/** Seconds a landmark takes to spring up. */
const SPRING = 0.75;

/** Lamps of a finished landmark, by the model: x, height, z and the size of the glow. */
const LAMPS: Partial<Record<LandmarkKind, readonly (readonly [number, number, number, number])[]>> = {
  sunken_harbour: [[-1.09, 1.39, 1.05, 1.5], [-0.6, 1.95, 0.2, 1.4]],
  whale_bones: [[-0.59, 1.24, 0, 0.6], [0.19, 1.38, 0, 0.6]],
  hot_spring: [[0.82, 1.64, -0.8, 1.2], [1.32, 1.02, -0.3, 0.7], [-0.4, 0.36, 0.82, 0.7], [-1.1, 0.36, 0, 0.7]],
  star_watch: [[0.36, 1.55, 0.36, 0.9], [1, 0.54, 0.9, 0.7], [0.94, 0.54, 0.02, 0.7]],
  ice_cave: [[1.05, 1.2, 0.05, 0.9], [0.05, 1.2, 1.05, 0.9]],
  hollow_tree: [[0.42, 0.45, 0.42, 1.7], [0.82, 2.24, 0.29, 0.8], [0.19, 2.2, 0.8, 0.8]],
  stone_circle: [[0, 0.72, 0, 2.6]],
  water_wheel: [[-0.02, 1.5, 0.06, 1.2], [0.1, 1.42, -0.5, 1.2]],
  travellers_inn: [[-1.1, 1.1, 0.94, 0.8], [-0.4, 1.2, 0.5, 1.3]],
  stone_bridge: [[-1.24, 0.95, 0.46, 0.7], [1.24, 0.95, 0.46, 0.7], [-1.24, 0.95, -0.46, 0.7], [1.24, 0.95, -0.46, 0.7]],
  ancient_gate: [[0.7, 0.62, 1.03, 1], [0.7, 0.62, -1.03, 1]],
};

/** What rises from a landmark: where, whether it is cold and sinks instead, and how many rounds of smoke pass between two puffs. */
interface Vent { x: number; y: number; z: number; cold: boolean; every: number }
const VENTS: Partial<Record<LandmarkKind, (step: number) => readonly (readonly [number, number, number, boolean, number])[]>> = {
  // Even the ruin still steams a little: that is how one finds it.
  hot_spring: (step) => step === 0 ? [[0.56, 0.25, 0.6, false, 6]]
    : [[0.55, 0.3, 0.55, false, step > 1 ? 2 : 4], [0.1, 0.62, -0.05, false, step > 1 ? 3 : 5], ...(step > 1 ? [[-0.55, 1, -0.55, false, 3] as const] : [])],
  ice_cave: (step) => step === 0 ? [[0.95, 0.35, 0.95, true, 5]] : [[1.02, 0.42, 0.72, true, step === FINISHED ? 2 : 3], [0.72, 0.42, 1.02, true, step === FINISHED ? 2 : 3]],
  travellers_inn: (step) => step === FINISHED ? [[-1, 3.2, -0.34, false, 2]] : [],
};

/** One landmark up close. */
interface Shown {
  site: LandmarkSite;
  /** The height of the ground under it. */
  y: number;
  /** The step it shows, or -1. */
  step: number;
  mesh: THREE.InstancedMesh | null;
  parts: { part: ModelPart; motion: Motion; mesh: THREE.InstancedMesh }[];
  /** When it sprang up, on the renderer's clock. */
  since: number;
  /** A step reached while the village runs, and when it is to show. */
  next: number;
  due: number;
}

const matrix = new THREE.Matrix4();
const at = new THREE.Vector3();
const turn = new THREE.Quaternion();
const size = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Landmarks {
  private shown: Shown[] = [];
  /** All of them from high up, and all of them for the shadow map: one mesh each. */
  private far: THREE.InstancedMesh | null = null;
  private shade: THREE.InstancedMesh | null = null;
  private stale = false;
  private frames = 0;
  /** Counts up whenever what stands there changes: the lamps are laid out again. */
  rev = 0;
  readonly vents: Vent[] = [];
  /** Told of a step done while the village runs, before it shows. */
  onStep: ((site: LandmarkSite, step: number) => void) | null = null;
  /** Told as it shows. */
  onShow: ((site: LandmarkSite, y: number, step: number) => void) | null = null;

  constructor(private scene: THREE.Scene, private models: ModelLibrary, private material: THREE.Material) {}

  /** Puts up the landmarks of a village just loaded. Its land knows whether it has any. */
  place(land: BorderLand, terrain: Terrain): void {
    this.clear();
    for (const site of land.landmarks) {
      const y = site.wet ? IN_WATER : terrain.heightAt(site.x, site.z);
      this.shown.push({ site, y, step: -1, mesh: null, parts: [], since: -1e3, next: -1, due: 0 });
    }
    this.frames = 0;
  }

  get any(): boolean {
    return this.shown.length > 0;
  }

  /** The lighthouse as it stands now: the height of the ground under it when its lamp is lit, or null while it is dark. */
  get lamp(): number | null {
    const tower = this.shown.find((s) => s.site.kind === 'old_lighthouse');
    return tower && tower.step === FINISHED ? tower.y : null;
  }

  /**
   * Shows every landmark at its step. One that goes up while the village runs waits until the camera is there and then
   * springs up; anything else simply is as it is.
   */
  sync(steps: LandmarkSteps, clock: number, prune = true): void {
    const ready = this.models.hasLandmarks;
    // The first frame comes before their pack does.
    if (!ready && ++this.frames === 2) void this.models.ensureLandmarks();
    let reload = false;
    for (const s of this.shown) {
      const step = Math.min(FINISHED, Math.max(0, Math.floor(steps[s.site.kind] ?? 0)));
      if (!ready) {
        // Until their pack is here the cape shows the lighthouse everyone knows, if it is whole.
        if (s.site.kind === 'old_lighthouse' && step === FINISHED && s.step !== step) this.show(s, step, 'lighthouse');
        continue;
      }
      const key = `${s.site.kind}_${step}`;
      const has = (name: string): boolean => (typeof this.models.has === 'function' ? this.models.has(name) : true);
      if (!has(key) || !has(`${key}_far`)) {
        reload = true;
        continue;
      }
      if (step === s.step && s.mesh?.name === key) {
        s.next = -1;
        continue;
      }
      if (s.step >= 0 && step > s.step) {
        if (s.next !== step) {
          s.next = step;
          s.due = clock + ARRIVE;
          this.onStep?.(s.site, step);
        }
        if (clock < s.due) continue;
        s.since = clock;
      }
      const rose = s.next === step;
      s.next = -1;
      this.show(s, step, key);
      if (rose) this.onShow?.(s.site, s.y, step);
    }
    if (reload) {
      void this.models.reloadLandmarks?.();
      return;
    }
    const hasModel = (name: string): boolean => (typeof this.models.has === 'function' ? this.models.has(name) : true);
    if (this.stale && ready && this.shown.every((s) => s.step < 0 || (hasModel(`${s.site.kind}_${s.step}`) && hasModel(`${s.site.kind}_${s.step}_far`)))) {
      this.merge();
      if (prune && this.shown.length > 0) {
        const keep = new Map<string, number>();
        for (const s of this.shown) {
          if (s.step >= 0) keep.set(s.site.kind, s.step);
        }
        this.models.releaseLandmarkSteps?.(keep);
      }
    }
  }

  private stand(s: Shown, clock: number, out: THREE.Matrix4): THREE.Matrix4 {
    // It springs up a little too high and settles.
    const t = Math.min(1, Math.max(0, (clock - s.since) / SPRING));
    const tall = t < 1 ? 1 - 0.32 * Math.exp(-5 * t) * Math.cos(t * 11) * (1 - t) : 1;
    return out.compose(at.set(s.site.x, s.y, s.site.z), turn.setFromAxisAngle(UP, s.site.turn), size.set(s.site.size * (2 - tall), s.site.size * tall, s.site.size * (2 - tall)));
  }

  private one(geometry: THREE.BufferGeometry, name: string): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, this.material, 1);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  private show(s: Shown, step: number, key: string): void {
    this.hide(s);
    s.step = step;
    const { models } = this;
    s.mesh = this.one(models.still.get(key) ?? models.get(key), key);
    s.mesh.setMatrixAt(0, this.stand(s, Infinity, matrix));
    for (const part of models.parts.get(key) ?? []) {
      const motion = part.idle ? motionOf(part.key) : null;
      if (!motion) continue;
      const mesh = this.one(models.get(part.key), part.key);
      // It moves: its box is that of the whole landmark.
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      s.parts.push({ part, motion, mesh });
    }
    this.stale = true;
    this.rev++;
    this.vents.length = 0;
    for (const { site, y, step: now } of this.shown) {
      const cos = Math.cos(site.turn) * site.size;
      const sin = Math.sin(site.turn) * site.size;
      for (const [vx, vy, vz, cold, every] of now < 0 ? [] : VENTS[site.kind]?.(now) ?? []) {
        this.vents.push({ x: site.x + vx * cos + vz * sin, y: y + vy * site.size, z: site.z - vx * sin + vz * cos, cold, every });
      }
    }
  }

  private hide(s: Shown): void {
    for (const mesh of [s.mesh, ...s.parts.map((p) => p.mesh)]) {
      if (!mesh) continue;
      this.scene.remove(mesh);
      // The geometry is the library's.
      mesh.dispose();
    }
    s.mesh = null;
    s.parts = [];
    s.step = -1;
  }

  clear(): void {
    for (const s of this.shown) this.hide(s);
    this.shown = [];
    this.vents.length = 0;
    this.dropMerged();
    this.stale = false;
    this.rev++;
  }

  private dropMerged(): void {
    for (const mesh of [this.far, this.shade]) {
      if (!mesh) continue;
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.far = this.shade = null;
  }

  /** Lays all the far models into one mesh, and the whole ones into one for the shadow map. */
  private merge(): void {
    this.stale = false;
    this.dropMerged();
    const lay = (keyOf: (s: Shown) => string, names: readonly string[]): THREE.InstancedMesh => {
      const pieces = this.shown.filter((s) => s.step >= 0).map((s) => ({ s, g: this.models.get(keyOf(s)) }));
      const count = pieces.reduce((n, { g }) => n + g.getAttribute('position').count, 0);
      const geometry = new THREE.BufferGeometry();
      const normal = new THREE.Matrix3();
      for (const name of names) {
        const out = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
        let o = 0;
        for (const { s, g } of pieces) {
          const from = g.getAttribute(name);
          this.stand(s, Infinity, matrix);
          normal.getNormalMatrix(matrix);
          for (let k = 0; k < from.count; k++) {
            at.fromBufferAttribute(from, k);
            if (name === 'position') at.applyMatrix4(matrix);
            else if (name === 'normal') at.applyMatrix3(normal).normalize();
            out.setXYZ(o++, at.x, at.y, at.z);
          }
        }
        geometry.setAttribute(name, out);
      }
      const mesh = this.one(geometry, 'landmarks');
      mesh.setMatrixAt(0, matrix.identity());
      mesh.frustumCulled = false;
      return mesh;
    };
    this.far = lay((s) => `${s.site.kind}_${s.step}_far`, ['position', 'normal', 'color']);
    this.shade = lay((s) => `${s.site.kind}_${s.step}`, ['position', 'normal']);
    this.shade.layers.set(SHADOW_LAYER);
    this.shade.castShadow = true;
    this.shade.receiveShadow = false;
  }

  /** Adds the lamps of the finished ones to the village's (x, height, z, size apiece). */
  lamps(out: number[]): void {
    for (const { site, y, step } of this.shown) {
      if (step !== FINISHED) continue;
      const cos = Math.cos(site.turn) * site.size;
      const sin = Math.sin(site.turn) * site.size;
      for (const [lx, ly, lz, glow] of LAMPS[site.kind] ?? []) {
        // Nearer to the viewer, which on the screen is the same place: the ground and the walls do not cut it.
        const near = glow * site.size * 1.3;
        out.push(site.x + lx * cos + lz * sin + near, y + ly * site.size + near, site.z - lx * sin + lz * cos + near, glow * site.size);
      }
    }
  }

  /** Where a sign for a landmark floats: beside it, to its right on the screen. Null for one the village has not. */
  beside(kind: LandmarkKind): { x: number; y: number; z: number } | null {
    const s = this.shown.find((o) => o.site.kind === kind);
    if (!s) return null;
    const off = (s.site.half + 0.7) * Math.SQRT1_2;
    return { x: s.site.x + off, y: s.y + 0.9, z: s.site.z - off };
  }

  /** The landmark a point on the screen falls on, or null. `project` gives where a ground point at a height shows, `unit` how many pixels a tile across the screen is. */
  pick(sx: number, sy: number, unit: number, project: (x: number, y: number, height: number) => { x: number; y: number }): LandmarkKind | null {
    let best: LandmarkKind | null = null;
    let bestD = 1;
    for (const { site, y, mesh } of this.shown) {
      if (!mesh) continue;
      const tall = (mesh.geometry.boundingBox ?? (mesh.geometry.computeBoundingBox(), mesh.geometry.boundingBox!)).max.y * site.size;
      // An oval from its foot, nearest to the viewer, to its top.
      const foot = project(site.x + site.half * 0.6, site.z + site.half * 0.6, y);
      const top = project(site.x, site.z, y + tall);
      const dx = (sx - top.x) / Math.max(26, site.half * 1.15 * unit);
      const dy = (sy - (foot.y + top.y) / 2) / Math.max(26, (foot.y - top.y) / 2 + 8);
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = site.kind;
      }
    }
    return best;
  }

  /** `wide`: seen from high up. `shows` says whether a point with some room about it is on screen; the rest is as for `ModelPool.animate`. */
  update(wide: boolean, clock: number, shows: (x: number, z: number, room: number) => boolean, sail: number, flutter: number, gust: number, wheel: number): void {
    const high = wide && this.far !== null;
    if (this.far) this.far.visible = high;
    for (let i = 0; i < this.shown.length; i++) {
      const s = this.shown[i]!;
      if (!s.mesh) continue;
      const near = !high && shows(s.site.x, s.site.z, 9);
      s.mesh.visible = near;
      if (near && clock - s.since < SPRING + 0.5) {
        s.mesh.setMatrixAt(0, this.stand(s, clock, matrix));
        s.mesh.instanceMatrix.needsUpdate = true;
      }
      for (let k = 0; k < s.parts.length; k++) {
        const { part, motion, mesh } = s.parts[k]!;
        mesh.visible = near;
        if (!near) continue;
        this.stand(s, clock, matrix);
        movePart(matrix, part, motion, i, sail, flutter, gust, wheel, clock);
        mesh.setMatrixAt(0, matrix);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }
}

/** Every landmark at one step, or those named in `hollow_tree:2,ice_cave:3` (the others as ruins): what the test link asks for. Null when it asks for none. */
export function stepsFromLink(search: string): LandmarkSteps | null {
  const asked = new URLSearchParams(search).get('landmarks');
  if (asked === null) return null;
  const every = /^[0-3]$/.test(asked) ? asked : undefined;
  const named = new Map([...asked.matchAll(/([a-z_]+):([0-3])/g)].map(([, kind, step]) => [kind, step]));
  // Only the names the game knows are ever written, never one from the address.
  const steps: Partial<Record<LandmarkKind, number>> = {};
  for (const kind of LANDMARK_KINDS) {
    const step = every ?? named.get(kind);
    if (step !== undefined) steps[kind] = Number(step);
  }
  return steps;
}

