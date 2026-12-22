// The lighthouse on the cape: its lamp and the beam that turns over the sea at
// night, and in fog by day as well. The tower itself is laid into the scenery
// (see border.ts). One draw for the light, none by day in clear air.

import * as THREE from 'three';
import { LIGHTHOUSE } from '../sim/coast';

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
uniform vec4 uTurn;      // the way it points (x, z), strength of the beam, strength of the glow
uniform vec3 uRight;
uniform vec3 uUp;
varying vec3 vBeam;
void main() {
  vBeam = beam;
  vec3 at = uLamp;
  if (beam.z > 0.5) {
    at += (uRight * beam.x + uUp * beam.y) * 5.5;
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
    light = (d * d * 0.16 + pow(d, 8.0) * 0.9) * uTurn.w;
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

  /** `night` from 0 (day) to 1, and how thick the fog is (0 to 1): the lamp is lit for both. */
  update(time: number, night: number, fog: number): void {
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
