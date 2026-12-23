// Marks on the ground while a building is in hand that a villager wishes for:
// a ring round their home, and every free tile by it where it counts; or for a
// Great Work, the ground where it fits. One draw, none while there is nothing to mark.

import * as THREE from 'three';
import { BUILDINGS, MAP_W } from '../sim/defs';
import type { WishSpots } from '../sim/requests';

const MOST = 128;
/** How far the ring stands out from the home, in tiles. */
const ROUND_HOME = 0.9;
const HOME = new THREE.Color(0xffffff);
const FREE = new THREE.Color(0xb4ff9a);

/** A flat square of one tile with round corners: a strong edge, and a faint sheet inside it. */
function tileMark(): THREE.BufferGeometry {
  const round = (size: number, r: number): [number, number][] => {
    const out: [number, number][] = [];
    const c = size / 2 - r;
    for (const [sx, sy, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]] as const) {
      for (let i = 0; i <= 5; i++) {
        const a = (from + i / 5) * (Math.PI / 2);
        out.push([sx * c + Math.cos(a) * r, sy * c + Math.sin(a) * r]);
      }
    }
    return out;
  };
  const outer = round(0.9, 0.2);
  const inner = round(0.76, 0.13);
  const n = outer.length;
  // The edge between the two outlines, then the sheet inside from its middle.
  const points = [...outer, ...inner, ...inner, [0, 0] as [number, number]];
  const index: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    index.push(i, n + i, j, j, n + i, n + j, 2 * n + i, 3 * n, 2 * n + j);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap(([x, z]) => [x, 0, z]), 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(points.flatMap((_, i) => [1, 1, 1, i < 2 * n ? 1 : 0.45]), 4));
  geometry.setIndex(index);
  return geometry;
}

export class Spots {
  private material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  readonly mesh = new THREE.InstancedMesh(tileMark(), this.material, MOST);

  private marked = false;

  constructor() {
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }

  show(spots: WishSpots | null): void {
    this.marked = !!spots;
    if (!spots) return;
    const { home, tiles } = spots;
    const m = new THREE.Matrix4();
    let n = 0;
    if (home) {
      const { w, h } = BUILDINGS[home.kind];
      this.mesh.setMatrixAt(n, m.makeScale(w + ROUND_HOME, 1, h + ROUND_HOME).setPosition(home.x + w / 2, 0.036, home.y + h / 2));
      this.mesh.setColorAt(n++, HOME);
    }
    for (const tile of tiles) {
      if (n === MOST) break;
      this.mesh.setMatrixAt(n, m.makeTranslation((tile % MAP_W) + 0.5, 0.036, Math.floor(tile / MAP_W) + 0.5));
      this.mesh.setColorAt(n++, FREE);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }

  /** `hushed`: something else has the player's eyes just now. */
  update(time: number, hushed: boolean): void {
    this.mesh.visible = this.marked && !hushed;
    if (this.mesh.visible) this.material.opacity = 0.85 + Math.sin(time * 4) * 0.15;
  }
}
