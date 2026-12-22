// The world's sounds on a stand-in for the browser's audio: what is not heard has no
// nodes, everything is let go again, and time on the timeline only runs forward.
// How it sounds cannot be tested here: see `pnpm sounds`.
import { describe, expect, it } from 'vitest';
import { LAYERS, emptyMix, type WorldMix } from '../src/world-mix';
import { WorldSounds } from '../src/world-sounds';

class Param {
  automationRate = 'a-rate';
  last = -Infinity;
  events = 0;
  constructor(private desk: Desk, public value = 0) {}
  private put(at: number, value: number): void {
    expect(Number.isFinite(at) && Number.isFinite(value)).toBe(true);
    // Written before the moment comes, never after, and in order.
    expect(at).toBeGreaterThanOrEqual(this.desk.currentTime - 1e-9);
    expect(at).toBeGreaterThanOrEqual(this.last - 1e-9);
    this.last = at;
    this.events++;
    this.desk.events++;
  }
  setValueAtTime(value: number, at: number): void { this.put(at, value); }
  exponentialRampToValueAtTime(value: number, at: number): void { this.put(at, value); expect(value).toBeGreaterThan(0); }
  setTargetAtTime(value: number, at: number, takes: number): void { this.put(at, value); expect(takes).toBeGreaterThan(0); }
  cancelScheduledValues(): void { this.last = -Infinity; }
}

class Node {
  gain: Param; pan: Param; frequency: Param; Q: Param; playbackRate: Param;
  loop = false; type = ''; buffer: unknown = null;
  onended: (() => void) | null = null;
  constructor(private desk: Desk, private source = false) {
    this.gain = new Param(desk, 1); this.pan = new Param(desk); this.frequency = new Param(desk); this.Q = new Param(desk); this.playbackRate = new Param(desk, 1);
  }
  connect(): void { this.desk.connected.add(this); }
  disconnect(): void { this.desk.connected.delete(this); }
  start(at: number): void { expect(this.source).toBe(true); expect(at).toBeGreaterThanOrEqual(this.desk.currentTime - 1e-9); this.desk.sounding.add(this); }
  stop(at: number): void { this.desk.ends.push([at, this]); }
}

class Desk {
  currentTime = 0;
  events = 0;
  connected = new Set<Node>();
  sounding = new Set<Node>();
  ends: [number, Node][] = [];
  createGain(): Node { return new Node(this); }
  createStereoPanner(): Node { return new Node(this); }
  createBiquadFilter(): Node { return new Node(this); }
  createBufferSource(): Node { return new Node(this, true); }
  createOscillator(): Node { return new Node(this, true); }
  createBuffer(_channels: number, length: number, sampleRate: number): unknown {
    const data = new Float32Array(length);
    return { duration: length / sampleRate, sampleRate, getChannelData: () => data };
  }
  /** Moves the clock on, and ends what has come to its end. */
  to(time: number): void {
    this.currentTime = time;
    const over = this.ends.filter(([at]) => at <= time);
    this.ends = this.ends.filter(([at]) => at > time);
    for (const [, node] of over) if (this.sounding.delete(node)) node.onended?.();
  }
}

function setUp(): { desk: Desk; world: WorldSounds; run: (seconds: number, mix: WorldMix) => void } {
  const desk = new Desk();
  const world = new WorldSounds(desk as unknown as BaseAudioContext, {} as AudioNode, Math.random);
  const run = (seconds: number, mix: WorldMix): void => {
    for (const end = desk.currentTime + seconds; desk.currentTime < end;) {
      world.update(desk.currentTime, mix);
      desk.to(desk.currentTime + 0.25);
    }
  };
  return { desk, world, run };
}

/** The one node that stays: the volume of the whole. */
const REST = 1;

describe('the sounds of the world', () => {
  it('make nothing for what is not heard', () => {
    const { desk, world, run } = setUp();
    run(20, emptyMix());
    expect(world.heard).toBe(0);
    expect(desk.connected.size).toBe(REST);
    expect(desk.sounding.size).toBe(0);
  });

  it('let go of every layer once it has faded', () => {
    for (const layer of LAYERS) {
      // The murmur is worked out by the browser: not here.
      if (layer === 'town') continue;
      const { desk, world, run } = setUp();
      const mix = emptyMix();
      mix.level[layer] = 0.8;
      mix.gale = 0.7;
      run(60, mix);
      expect(world.heard, layer).toBe(1);
      expect(desk.connected.size, layer).toBeGreaterThan(REST);
      // Loops play on; single phrases do not pile up.
      expect(desk.sounding.size, layer).toBeLessThan(8);
      expect(desk.connected.size, layer).toBeLessThan(40);
      mix.level[layer] = 0;
      run(3, mix);
      expect(world.heard, layer).toBe(1);
      run(20, mix);
      expect(world.heard, layer).toBe(0);
      expect(desk.sounding.size, layer).toBe(0);
      expect(desk.connected.size, layer).toBe(REST);
    }
  });

  it('write little while nothing changes', () => {
    const { desk, run } = setUp();
    const mix = emptyMix();
    mix.level.rain = 0.7;
    mix.downpour = 0.7;
    run(5, mix);
    const before = desk.events;
    run(60, mix);
    expect(desk.events - before).toBe(0);
  });

  it('answer each strike of lightning with one roll of thunder, and none from before', () => {
    const { desk, run } = setUp();
    const mix = emptyMix();
    mix.strikes = 5;
    run(6, mix);
    expect(desk.sounding.size).toBe(0);
    mix.strikes = 6;
    run(1, mix);
    expect(desk.sounding.size).toBe(1);
    run(30, mix);
    expect(desk.sounding.size).toBe(0);
    expect(desk.connected.size).toBe(REST);
  });

  it('stop altogether when told to, and begin again', () => {
    const { desk, world, run } = setUp();
    const mix = emptyMix();
    Object.assign(mix.level, { sea: 0.8, wind: 0.6, birds: 0.8 });
    for (let round = 0; round < 3; round++) {
      run(12, mix);
      expect(world.heard).toBe(3);
      world.stop(desk.currentTime);
      world.stop(desk.currentTime);
      expect(world.heard).toBe(0);
      desk.to(desk.currentTime + 6);
      expect(desk.sounding.size).toBe(0);
      expect(desk.connected.size).toBe(REST);
    }
  });
});
