// The world's sounds on a stand-in for the browser's audio: what is not heard has no
// nodes, everything is let go again, and time on the timeline only runs forward.
// How it sounds cannot be tested here: see `pnpm sounds`.
import { describe, expect, it, vi } from 'vitest';
import { createAudio, type Sfx } from '../src/audio';
import { LAYERS, MOST, emptyMix, type WorldMix } from '../src/world-mix';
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
  linearRampToValueAtTime(value: number, at: number): void { this.put(at, value); }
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
  curve: Float32Array | null = null;
  threshold = { value: 0 }; knee = { value: 0 }; ratio = { value: 0 }; attack = { value: 0 }; release = { value: 0 };
  connect(to: unknown): unknown { this.desk.connected.add(this); return to; }
  disconnect(): void { this.desk.connected.delete(this); }
  start(at: number): void {
    expect(this.source).toBe(true);
    // 0 is now, as in the browser.
    if (at !== 0) expect(at).toBeGreaterThanOrEqual(this.desk.currentTime - 1e-9);
    this.desk.sounding.add(this);
    // The single silent sample that wakes an iPhone ends by itself.
    if ((this.buffer as { duration: number } | null)?.duration === 1 / this.desk.sampleRate) this.desk.ends.push([this.desk.currentTime, this]);
  }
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
  createWaveShaper(): Node { return (this.shaper = new Node(this)); }
  createDynamicsCompressor(): Node { return new Node(this); }
  shaper: Node | null = null;
  destination = {};
  sampleRate = 48000;
  state = 'suspended';
  resume(): Promise<void> { this.state = 'running'; return Promise.resolve(); }
  suspend(): Promise<void> { this.state = 'suspended'; return Promise.resolve(); }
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

  it('let the train whistle once for each call, and not for one from before', () => {
    const { desk, run } = setUp();
    const mix = emptyMix();
    Object.assign(mix, { pace: 0.8, calls: 4 });
    mix.level.train = 0.7;
    run(5, mix);
    const rolling = desk.sounding.size;
    mix.calls = 5;
    run(0.5, mix);
    expect(desk.sounding.size).toBe(rolling + 4);
    run(5, mix);
    expect(desk.sounding.size).toBe(rolling);
  });

  it('are never more than three at once, thunder and what still fades among them', () => {
    const { desk, world, run } = setUp();
    const mix = emptyMix();
    for (let i = 0; i < 200; i++) {
      for (const layer of LAYERS) mix.level[layer] = layer !== 'town' && Math.random() < 0.4 ? 0.7 : 0;
      if (i % 3 === 0) mix.strikes++;
      run(2, mix);
      expect(world.voices(desk.currentTime)).toBeLessThanOrEqual(MOST);
    }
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

describe('the taps and the world together', () => {
  /** The game's audio on the stand-in, with the page's clock and visibility in hand. */
  function play(): { desk: Desk; audio: ReturnType<typeof createAudio>; made: () => number; page: { visibilityState: string }; to: (time: number) => void } {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const desk = new Desk();
    let made = 0;
    const page = { visibilityState: 'visible', addEventListener: () => undefined };
    vi.stubGlobal('document', page);
    vi.stubGlobal('addEventListener', () => undefined);
    vi.stubGlobal('AudioContext', class { constructor() { made++; return desk as unknown as object; } });
    // The page's clock goes on while the engine rests, and its own stands still.
    let clock = 0;
    const to = (time: number): void => {
      for (; clock < time - 1e-6; clock += 0.05) {
        vi.advanceTimersByTime(50);
        if (desk.state === 'running') desk.to(desk.currentTime + 0.05);
      }
    };
    return { desk, audio: createAudio(), made: () => made, page, to };
  }
  const loud = (): WorldMix => {
    const mix = emptyMix();
    Object.assign(mix.level, { sea: 0.9, wind: 0.9, birds: 0.9 });
    return mix;
  };
  const JINGLES: Sfx[] = ['era', 'bells', 'whistle', 'whoosh', 'levelup', 'quest', 'coin', 'place', 'harvest', 'tap', 'error', 'erawave'];

  it('are six voices at the most, and a tap never cuts a fanfare short', () => {
    const { audio, to } = play();
    const mix = loud();
    audio.unlock();
    let most = 0;
    for (let i = 1; i < 600; i++) {
      to(i * 0.05);
      if (i % 5 === 0) audio.world(() => mix);
      audio.play(JINGLES[i % JINGLES.length]!);
      most = Math.max(most, audio.voices());
    }
    expect(most).toBe(6);
    // The fanfare has the most left of all: whatever comes, it sounds to its end.
    to(40);
    audio.play('era');
    const fanfare = audio.voices();
    for (let i = 1; i < 25; i++) { to(40 + i * 0.05); audio.play('tap'); audio.play('coin'); audio.play('place'); }
    to(41.5);
    expect(audio.voices()).toBeGreaterThanOrEqual(fanfare);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('never leave louder than -1 dB, and are not touched while they are softer than -3', () => {
    const { audio, desk } = play();
    audio.unlock();
    const curve = desk.shaper!.curve!;
    expect(Math.max(...curve)).toBeLessThan(10 ** (-1 / 20));
    expect(Math.min(...curve)).toBeGreaterThan(-(10 ** (-1 / 20)));
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      if (Math.abs(x) < 0.7) expect(curve[i]).toBeCloseTo(x, 6);
      if (i > 0) expect(curve[i]).toBeGreaterThanOrEqual(curve[i - 1]!);
    }
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('do nothing at all while sound is off', () => {
    const { audio, desk, made, to } = play();
    // Without birds: a phrase that is already written sleeps with the engine, and is over when it wakes.
    const mix = emptyMix();
    Object.assign(mix.level, { sea: 0.9, wind: 0.9, rain: 0.9 });
    let asked = 0;
    const ask = (): WorldMix => { asked++; return mix; };
    // Off from the start: not even an engine.
    audio.setMuted(true);
    audio.unlock();
    audio.play('tap');
    audio.world(ask);
    expect([made(), asked]).toEqual([0, 0]);
    // Turned on by the tap that already asked for sound.
    audio.setMuted(false);
    expect([made(), desk.state]).toEqual([1, 'running']);
    for (let t = 0.25; t < 5; t += 0.25) { to(t); audio.world(ask); }
    expect(asked).toBeGreaterThan(10);
    expect(audio.voices()).toBe(3);
    // Off: it fades, rests, and nobody asks, writes or wakes it.
    audio.setMuted(true);
    to(6);
    expect(desk.state).toBe('suspended');
    expect(desk.sounding.size).toBe(0);
    const before = [asked, desk.events, desk.connected.size];
    for (let t = 6; t < 12; t += 0.25) { to(t); audio.world(ask); audio.play('tap'); audio.unlock(); }
    expect([asked, desk.events, desk.connected.size]).toEqual(before);
    expect(desk.state).toBe('suspended');
    audio.setMuted(false);
    expect(desk.state).toBe('running');
    // Off and on again at once: it does not fall asleep afterwards.
    audio.setMuted(true);
    audio.setMuted(false);
    vi.advanceTimersByTime(2000);
    expect(desk.state).toBe('running');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});
