// The lighthouse on the cape: its lamp and the beam that turns over the sea at
// night, and in fog by day as well. The tower itself is laid into the scenery
// (see border.ts). One draw for the light, none by day in clear air.
//
// And the ships of the village's age: two that cross far out, and two at anchor
// by the village. All are one instanced draw of one model, only those on screen.

import * as THREE from 'three';
import { LIGHTHOUSE } from '../sim/coast';
import { MAP_H } from '../sim/defs';
import { GARDEN_HALF, windGardenSite } from '../sim/greatworks';
import { landmarkSites } from '../sim/landmarks';
import { hash2, inBounds, tileIndex, type GameState } from '../sim/state';
import type { BorderLand } from './border';
import type { ModelLibrary } from './models';
import { motionOf } from './motion';
import { uploadFirst } from './upload';

/** Where the lighthouse stands (half a tile back from the middle of its tile, clear of the edge), how large it is, and the height of its lamp above the ground it stands on. */
export const LAMP = { x: LIGHTHOUSE.x, z: LIGHTHOUSE.y + 0.5, size: 1.15, height: 3.42 * 1.15 } as const;
/** Seconds the beam takes to go round. */
const ROUND = 14;
/** How far the beam reaches, and how wide it is at its end (tiles). */
const REACH = 34;
const SPREAD = 7;

const BEAM_VERTEX = /* glsl */ `
attribute vec3 beam;     // along it (0 at the lamp to 1), across it (-1 to 1), and 1 for the glow round the lamp
uniform vec3 uLamp;
uniform float uFar;      // how far out the view is, 0 to 1
uniform vec4 uTurn;      // the way it points (x, z), strength of the beam, strength of the glow
uniform vec3 uRight;
uniform vec3 uUp;
varying vec3 vBeam;
void main() {
  vBeam = beam;
  vec3 at = uLamp;
  if (beam.z > 0.5) {
    at += (uRight * beam.x + uUp * beam.y) * (5.5 + 5.0 * uFar);
  } else {
    // It sinks a little on its way out, to where it meets the water.
    float reach = beam.x * ${REACH}.0;
    vec2 side = vec2(-uTurn.y, uTurn.x) * beam.y * (0.22 + beam.x * ${SPREAD}.0);
    at += vec3(uTurn.x * reach + side.x, -beam.x * uLamp.y * 0.9, uTurn.y * reach + side.y);
  }
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`;

const BEAM_FRAGMENT = /* glsl */ `
uniform vec4 uTurn;
uniform float uGold;
varying vec3 vBeam;
void main() {
  float light;
  if (vBeam.z > 0.5) {
    float d = max(0.0, 1.0 - length(vBeam.xy));
    light = (d * d * 0.2 + pow(d, 7.0) * 1.3) * uTurn.w;
  } else {
    // Brightest along its middle and near the lamp, gone before its end.
    float across = 1.0 - vBeam.y * vBeam.y;
    light = across * across * pow(1.0 - vBeam.x, 1.5) * uTurn.z;
  }
  // Added to a dark night; in bright fog it takes a little of what is behind it, so it stays gold instead of going white.
  gl_FragColor = vec4(vec3(1.0, 0.72, 0.32) * light, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.a = min(1.0, light * 1.5) * uTurn.w * uGold;
}`;

/** The lamp and the turning beam. */
export class LighthouseLight {
  private mesh: THREE.Mesh;
  private uniforms = {
    uLamp: { value: new THREE.Vector3(LAMP.x, LAMP.height, LAMP.z) },
    uTurn: { value: new THREE.Vector4(1, 0, 0, 0) },
    uRight: { value: new THREE.Vector3() },
    uUp: { value: new THREE.Vector3() },
    uGold: { value: 0 },
    uFar: { value: 0 },
  };
  /** The way it points along the map (x, z), and how bright it falls on the water (z): read by the sea (see effects.ts). */
  readonly onWater = new THREE.Vector3(1, 0, 0);

  constructor(scene: THREE.Scene, right: THREE.Vector3, up: THREE.Vector3) {
    this.uniforms.uRight.value.copy(right);
    this.uniforms.uUp.value.copy(up);
    const beam: number[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[]): void => { beam.push(...a, ...b, ...c, ...a, ...c, ...d); };
    const steps = 6;
    for (let k = 0; k < steps; k++) {
      for (const [v0, v1] of [[-1, 0], [0, 1]] as const) quad([k / steps, v0, 0], [(k + 1) / steps, v0, 0], [(k + 1) / steps, v1, 0], [k / steps, v1, 0]);
    }
    quad([-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('beam', new THREE.Float32BufferAttribute(beam, 3));
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(beam.length), 3));
    // It turns inside this ball, so three.js leaves it out when none of it can show.
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(LAMP.x, LAMP.height, LAMP.z), REACH);
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      vertexShader: BEAM_VERTEX, fragmentShader: BEAM_FRAGMENT, uniforms: this.uniforms,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 17;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** Puts the lamp on top of the tower, `ground` high where it stands; or takes it away (null) where there is no sea. */
  place(ground: number | null): void {
    this.there = ground !== null;
    if (ground !== null) this.uniforms.uLamp.value.y = ground + LAMP.height;
  }

  private there = false;

  /** `night` from 0 (day) to 1, and how thick the fog is (0 to 1): the lamp is lit for both. `far`: how far out the view is (0 to 1). */
  update(time: number, night: number, fog: number, far: number): void {
    this.uniforms.uFar.value = far;
    const lit = this.there ? Math.max(night, Math.min(1, fog * 1.4) * 0.75) : 0;
    this.mesh.visible = lit > 0.01;
    const a = ((time % ROUND) / ROUND) * Math.PI * 2;
    const x = Math.cos(a);
    const z = Math.sin(a);
    // Shaded towards the land: a hint of it passes over the village, most of it goes out to sea.
    const seaward = 0.22 + 0.78 * Math.min(1, Math.max(0, x * 1.6 + 0.5));
    const beam = lit * seaward * (0.55 + 0.1 * Math.min(1, fog * 1.5));
    this.uniforms.uTurn.value.set(x, z, beam * 0.34, lit * (0.75 + 0.25 * Math.min(1, fog)));
    this.uniforms.uGold.value = Math.min(1, fog * 1.4);
    this.onWater.set(x, z, beam * night);
  }
}

// ---- Ships ------------------------------------------------------------------------

/** How long a ship rocks when it is greeted. */
const HAIL_SECONDS = 2.2;
const CROSSING = 2;
const ANCHORED = 2;
/** The rows a crossing ship sails between, both far off screen. */
const FROM = -80;
const TO = MAP_H + 90;
/** Tiles off the coast each lane lies, tiles a second, and which way it is sailed. */
const LANES = [{ off: 9, speed: 0.95, south: 1 }, { off: 17, speed: 1.25, south: -1 }] as const;

const SHIP_VERTEX = /* glsl */ `
  #include <begin_vertex>
  if (aMoves > 0.5) {
    // The part that moves by itself, about its own pivot: a flag, a pair of paddle wheels.
    vec3 d = transformed - uPivot;
    float c = cos(uSwing);
    float s = sin(uSwing);
    d = uAbout > 0.5 ? vec3(d.x * c + d.z * s, d.y, d.z * c - d.x * s) : vec3(d.x, d.y * c - d.z * s, d.y * s + d.z * c);
    transformed = uPivot + d;
  }
`;

/** The line the ships' lanes keep to, a number for each row from `FROM` on: outside every point and headland for some way ahead and astern, so that no lane follows the coast into a bay, and round the Wind Garden, whether it is there yet or not. */
function outerShore(land: BorderLand): Float32Array {
  const rows = TO - FROM;
  const outer = new Float32Array(rows);
  const garden = windGardenSite(land.village);
  for (let k = 0; k < rows; k++) {
    let x = 0;
    for (let d = -16; d <= 16; d += 2) x = Math.max(x, land.shore(FROM + k + d));
    if (garden && Math.abs(FROM + k - garden.z) < GARDEN_HALF + 16) x = Math.max(x, garden.x + GARDEN_HALF + 2.2 - LANES[0].off);
    outer[k] = x;
  }
  return outer.map((_, k) => {
    let sum = 0;
    for (let d = -10; d <= 10; d++) sum += outer[Math.min(rows - 1, Math.max(0, k + d))]!;
    return sum / 21;
  });
}

/** Where the lane nearest to the land runs at height `z`, for what stands in the sea itself. */
export function nearestLane(land: BorderLand): (z: number) => number {
  const outer = outerShore(land);
  return (z) => outer[Math.min(outer.length - 1, Math.max(0, Math.round(z - FROM)))]! + LANES[0].off;
}

export class Ships {
  private mesh: THREE.InstancedMesh | null = null;
  private material: THREE.MeshLambertMaterial;
  private age = 0;
  private drawnKey = '';
  private modelsVersion = -1;
  private hadReal = false;
  private lanes: Float32Array[] = [];
  /** Where the ships at anchor lie. */
  readonly berths: { x: number; z: number; heading: number }[] = [];
  private uniforms = { uPivot: { value: new THREE.Vector3() }, uSwing: { value: 0 }, uAbout: { value: 1 } };
  private spins = false;
  private matrix = new THREE.Matrix4();
  private at = new THREE.Vector3();
  private turn = new THREE.Quaternion();
  private tilt = new THREE.Euler(0, 0, 0, 'YXZ');
  private size = new THREE.Vector3();
  /** Where each crossing ship is and the way it sails (x, z each), for its wake (see effects.ts). Far away while there is none. */
  readonly wakes = Array.from({ length: CROSSING }, () => new THREE.Vector4(1e5, 0, 0, 1));
  visible = 0;

  /** `patch` gives a material the valley's light and weather (see WildLand.patch). */
  constructor(private scene: THREE.Scene, private models: ModelLibrary, private patch: (shader: THREE.WebGLProgramParametersWithUniforms) => void) {
    // Reuse one material across every age so raising the hall never recompiles the ship shader.
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.material.onBeforeCompile = (shader) => {
      this.patch(shader);
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aMoves;\nuniform vec3 uPivot;\nuniform float uSwing;\nuniform float uAbout;')
        .replace('#include <begin_vertex>', SHIP_VERTEX)
        // Its windows are lit all at once, not by where it is: it sails.
        .replace('#include <project_vertex>', 'if (vLit.x > 0.5 || color.r > 1.5) vLit.x = step(0.3, uLightsOn);\n#include <project_vertex>');
    };
    this.material.customProgramCacheKey = () => 'ship';
  }

  /** Lays the lanes along a village's coast. Called when a village loads. */
  chart(land: BorderLand): void {
    this.lanes = [];
    if (!land.sea) return;
    const outer = outerShore(land);
    for (const lane of LANES) this.lanes.push(outer.map((x) => x + lane.off));
  }

  /** Finds the open water nearest the town hall for the ships at anchor. Called when the map changes. */
  moor(state: GameState, land: BorderLand, hallX: number, hallZ: number): void {
    this.berths.length = 0;
    if (!land.sea) return;
    const garden = windGardenSite(land.village);
    const wet = landmarkSites(land.village).filter((site) => site.wet);
    for (let n = 0; n < ANCHORED; n++) {
      let best = Infinity;
      let bx = 0;
      let bz = 0;
      for (let z = 16; z < MAP_H - 10; z++) {
        for (let x = Math.max(40, Math.floor(land.shore(z))); x < land.shore(z) + 14 && x < 112; x++) {
          const out = -land.inland(x, z);
          if (out < 2 || out > 7) continue;
          if (garden && Math.hypot(garden.x - x, garden.z - z) < GARDEN_HALF + 2.5) continue;
          if (wet.some((site) => Math.hypot(site.x - x, site.z - z) < site.half + 3.2)) continue;
          const d = Math.hypot(x - hallX, z - hallZ) + (n ? 0 : 0.5 * Math.abs(out - 2.6));
          if (d >= best || this.berths.some((b) => Math.hypot(b.x - x, b.z - z) < 7.5) || !this.free(state, x, z)) continue;
          best = d;
          bx = x;
          bz = z;
        }
      }
      if (best === Infinity) return;
      // Along the shore, bow out to sea.
      const gx = land.inland(bx + 1, bz) - land.inland(bx - 1, bz);
      const gz = land.inland(bx, bz + 1) - land.inland(bx, bz - 1);
      const along = Math.atan2(-gz, gx);
      this.berths.push({ x: bx, z: bz, heading: (Math.sin(along) < 0 ? along + Math.PI : along) + (hash2(bx, bz, 5) - 0.5) * 0.5 });
    }
  }

  /** Whether nothing is built on the water round a point. */
  private free(state: GameState, x: number, z: number): boolean {
    for (let j = z - 2; j < z + 2; j++) for (let i = x - 2; i < x + 2; i++) if (inBounds(i, j) && state.grid[tileIndex(i, j)]) return false;
    return true;
  }

  /** Drawn ship model key (for tests). */
  get modelKey(): string {
    return this.drawnKey;
  }

  /** Ensures the mesh holds the best loaded ship model for `age`, swapping when a new age pack arrives. */
  private ensureLoaded(age: number): void {
    if (age === this.age && this.modelsVersion === this.models.version) return;
    this.age = age;
    this.modelsVersion = this.models.version;
    const key = this.models.resolve(`ship_a${age}`);
    const real = this.models.has(key);
    if (key === this.drawnKey && (this.hadReal || !real)) return;
    this.hadReal = real;
    this.load(key);
  }

  /** The mesh for one resolved ship model, its moving part marked. Only one age is ever kept. */
  private load(key: string): void {
    this.drawnKey = key;
    const full = this.models.get(key);
    const still = this.models.still.get(key)?.drawRange.count;
    const geometry = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'color']) geometry.setAttribute(name, full.getAttribute(name));
    const count = full.getAttribute('position').count;
    const moves = new Float32Array(count);
    if (still !== undefined) moves.fill(1, still);
    geometry.setAttribute('aMoves', new THREE.BufferAttribute(moves, 1));
    const part = this.models.parts.get(key)?.find((p) => p.idle);
    if (part) {
      this.uniforms.uPivot.value.setFromMatrixPosition(part.rest);
      this.uniforms.uAbout.value = part.axis.y > 0.5 ? 1 : 0;
      this.spins = motionOf(part.key)?.way === 'turn';
    } else {
      this.spins = false;
    }
    if (this.mesh) {
      const old = this.mesh.geometry;
      this.mesh.geometry = geometry;
      // Detach shared model attributes before disposing so only `aMoves` is freed.
      old.deleteAttribute('position');
      old.deleteAttribute('normal');
      old.deleteAttribute('color');
      old.dispose();
      return;
    }
    const mesh = this.mesh = new THREE.InstancedMesh(geometry, this.material, CROSSING + ANCHORED);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.visible = false;
    this.scene.add(mesh);
  }

  /** Where a ship was greeted, and when: it rocks for a moment in answer. */
  private hailed = { x: 0, z: 0, at: -HAIL_SECONDS };

  hail(x: number, z: number, time: number): void {
    this.hailed.x = x;
    this.hailed.z = z;
    this.hailed.at = time;
  }

  /** The ships drawn now, for a finger to find (see `GameRenderer.boatUnder`). */
  get drawn(): THREE.InstancedMesh | null {
    return this.mesh;
  }

  private place(n: number, x: number, z: number, heading: number, size: number, time: number, sea: number): void {
    const h = this.hailed;
    const p = (time - h.at) / HAIL_SECONDS;
    const answer = p < 1 && Math.hypot(x - h.x, z - h.z) < 3.5 ? Math.sin(p * Math.PI * 5) * (1 - p) * 0.13 : 0;
    this.tilt.set(Math.sin(time * 0.9 + n * 2) * 0.022 * sea, heading, Math.sin(time * 1.25 + n) * 0.04 * sea + answer);
    this.at.set(x, 0.01 + Math.sin(time * 1.1 + n * 1.7) * 0.025 * sea, z);
    this.matrix.compose(this.at, this.turn.setFromEuler(this.tilt), this.size.setScalar(size));
    this.mesh!.setMatrixAt(this.visible++, this.matrix);
  }

  /** Moves the ships on. `age` from 1; `wind` from 0 to 1; `shows` says whether a point with some room about it is on screen. */
  update(time: number, age: number, wind: number, shows: (x: number, z: number, room: number) => boolean): void {
    this.visible = 0;
    const sea = 0.6 + wind * 1.7;
    for (let n = 0; n < CROSSING; n++) {
      const wake = this.wakes[n]!;
      wake.x = 1e5;
      const line = this.lanes[n];
      if (!line) continue;
      const lane = LANES[n]!;
      // Each comes by again a while after it has gone.
      const way = TO - FROM - 4;
      const gone = (time * lane.speed + n * 150 + 75) % (way + 45);
      if (gone > way) continue;
      const k = lane.south > 0 ? gone + 1 : way - gone + 1;
      const i = Math.floor(k);
      const x = line[i]! + (line[i + 1]! - line[i]!) * (k - i);
      const z = FROM + k;
      if (!shows(x, z, 10)) continue;
      this.ensureLoaded(age);
      const slope = (line[i + 2]! - line[i]!) / 2;
      const length = Math.hypot(slope, 1) * lane.south;
      wake.set(x, z, slope / length, 1 / length);
      this.place(n, x, z, Math.atan2(slope / length, 1 / length), 1.25, time, sea);
    }
    for (let n = 0; n < this.berths.length; n++) {
      const b = this.berths[n]!;
      if (!shows(b.x, b.z, 4)) continue;
      this.ensureLoaded(age);
      this.place(CROSSING + n, b.x, b.z, b.heading + Math.sin(time * 0.11 + n * 2) * 0.09, 1, time, sea * 0.7);
    }
    const mesh = this.mesh;
    if (!mesh) return;
    mesh.count = this.visible;
    mesh.visible = this.visible > 0;
    if (!this.visible) return;
    uploadFirst(mesh.instanceMatrix, this.visible, 16);
    this.uniforms.uSwing.value = this.spins ? (time * 2.2) % (Math.PI * 2) : Math.sin(time * (3 + wind * 5)) * (0.12 + wind * 0.25);
  }
}
