// The soft world of sound behind the taps: waves, wind, rain, thunder, birds,
// crickets, the murmur of the town, a fire at a door and the train. All of it is made here with
// Web Audio: noise through filters, a few plain tones, and four short loops worked out when
// they are first needed. No files. How loud each is comes from src/world-mix.ts.
//
// `update` is asked a few times a second and writes the changes of the next moment
// ahead of time, always by a slow curve, so nothing clicks. What is not heard has no
// nodes at all. Time is always passed in, never read from the clock, so
// `pnpm sounds` (tools/sounds.mjs) can play whole scenes into files and measure them.

import { LAYERS, MOST, type Layer, type WorldMix } from './world-mix';

type Random = () => number;

/** How loud each layer is at its full level. Measured with `pnpm sounds`: about the same to the ear, and the whole below a tap. */
const LOUD: Record<Layer, number> = { sea: 0.12, wind: 0.1, rain: 0.044, birds: 0.04, crickets: 0.06, town: 0.11, fire: 0.1, train: 0.12 };
const THUNDER = 0.2;
/** The whole world fades in and out over this long when it starts and stops (seconds, to about two thirds). */
const FADE = 1.6;
/** A layer follows its level this slowly (seconds, to about two thirds): one walks away from the sea, it does not switch off. */
const FOLLOW = 1.1;
/** How far ahead birds and waves are written (seconds): more than twice the time between two updates. */
const AHEAD = 1.2;
/** The noise and the loops need nothing above this, and half the rate is half the memory. */
const RATE = 24000;
const NOISE_SECONDS = 9;

const between = (random: Random, a: number, b: number): number => a + (b - a) * random();

/** Puts what a layer does between `now` and `until` on the timeline. */
type Write = (until: number, mix: WorldMix, now: number) => void;

/** A layer that is heard. */
interface Playing {
  rig: Rig;
  /** The level it is on its way to. */
  goal: number;
  /** Since when its goal has been silence, or Infinity. */
  quietAt: number;
  write: Write;
}

/** A number that follows slowly, and is written only when it has moved. */
class Slow {
  private last = NaN;
  constructor(private param: AudioParam, private step: number, private takes = FOLLOW) {}

  to(value: number, at: number): void {
    if (Math.abs(value - this.last) < this.step) return;
    this.last = value;
    this.param.setTargetAtTime(value, at, this.takes);
  }
}

/** Sources that end together, all nodes that go with them, and the one they are heard through. */
class Rig {
  readonly out: GainNode;
  private sources: AudioScheduledSourceNode[] = [];
  private nodes: AudioNode[] = [];

  constructor(readonly ctx: BaseAudioContext, to: AudioNode, level = 0) {
    this.out = ctx.createGain();
    this.out.gain.value = level;
    this.out.connect(to);
    this.nodes.push(this.out);
  }

  gain(value: number, to: AudioNode = this.out): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    g.connect(to);
    this.nodes.push(g);
    return g;
  }

  /** Where it is heard, from -1 (left) to 1. */
  side(value: number, to: AudioNode = this.out): StereoPannerNode {
    const p = this.ctx.createStereoPanner();
    p.pan.value = value;
    p.connect(to);
    this.nodes.push(p);
    return p;
  }

  filter(type: BiquadFilterType, freq: number, q: number, to: AudioNode): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    // One value for each short block of samples is enough for a slow sweep, and much less work than one for each sample.
    if ('automationRate' in f.frequency) f.frequency.automationRate = 'k-rate';
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(to);
    this.nodes.push(f);
    return f;
  }

  loop(buffer: AudioBuffer, at: number, offset: number, to: AudioNode, rate = 1): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.playbackRate.value = rate;
    s.connect(to);
    s.start(at, offset % buffer.duration);
    this.keep(s);
    return s;
  }

  tone(type: OscillatorType, freq: number, at: number, to: AudioNode): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.connect(to);
    o.start(at);
    this.keep(o);
    return o;
  }

  private keep(s: AudioScheduledSourceNode): void {
    this.sources.push(s);
    this.nodes.push(s);
  }

  /** Ends every source at `at`; once the last has ended everything is let go. */
  stop(at: number): void {
    let left = this.sources.length;
    if (left === 0) this.out.disconnect();
    for (const s of this.sources) {
      s.onended = () => {
        s.onended = null;
        if (--left === 0) for (const n of this.nodes) n.disconnect();
      };
      s.stop(at);
    }
  }
}

// ---- What the sounds are made of --------------------------------------------------

/** Plain noise, once for every layer. Looped it has no seam: each sample is a throw of its own. */
function noiseBuffer(ctx: BaseAudioContext, random: Random): AudioBuffer {
  const buffer = ctx.createBuffer(1, RATE * NOISE_SECONDS, RATE);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;
  return buffer;
}

/** Adds `value(t)` for `seconds` into a loop from `at` on, round its end to its start. */
function lay(data: Float32Array, at: number, seconds: number, value: (t: number) => number): void {
  const from = Math.round(at * RATE);
  const n = Math.round(seconds * RATE);
  for (let i = 0; i < n; i++) data[(from + i) % data.length]! += value(i / RATE);
}

/** Single drops falling close by, on leaves and roofs. */
function dropsBuffer(ctx: BaseAudioContext, random: Random): AudioBuffer {
  const seconds = 7;
  const buffer = ctx.createBuffer(1, RATE * seconds, RATE);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < seconds * 26; i++) {
    const freq = between(random, 700, 2600);
    const loud = 0.12 + 0.5 * random() ** 3;
    const fade = between(random, 90, 260);
    lay(data, random() * seconds, 5 / fade, (t) => loud * Math.sin(2 * Math.PI * freq * t * (1 + 6 * t)) * Math.min(1, t * 900) * Math.exp(-t * fade));
  }
  return buffer;
}

/** A wood fire: single sparks, most of them small, and now and then a knot that bursts into a few. */
function crackleBuffer(ctx: BaseAudioContext, random: Random): AudioBuffer {
  const seconds = 8;
  const buffer = ctx.createBuffer(1, RATE * seconds, RATE);
  const data = buffer.getChannelData(0);
  const spark = (at: number, loud: number): void => {
    const freq = between(random, 700, 2400);
    const fade = between(random, 110, 380);
    let air = 0;
    lay(data, at, 5 / fade, (t) => {
      air += 0.5 * (random() * 2 - 1 - air);
      return loud * (0.6 * Math.sin(2 * Math.PI * freq * t) + 0.9 * air) * Math.min(1, t * 700) * Math.exp(-t * fade);
    });
  };
  for (let i = 0; i < seconds * 11; i++) spark(random() * seconds, 0.06 + 0.4 * random() ** 4);
  for (let i = 0; i < seconds * 0.7; i++) {
    const at = random() * seconds;
    for (let k = 2 + Math.floor(random() * 4), t = 0; k > 0; k--, t += between(random, 0.02, 0.07)) spark(at + t, between(random, 0.25, 0.75));
  }
  return buffer;
}

/** One cricket: chirps of three or four short pulses, none quite like the one before. */
function cricketBuffer(ctx: BaseAudioContext, random: Random): AudioBuffer {
  const chirps = 9;
  const every = 0.62;
  const buffer = ctx.createBuffer(1, Math.round(RATE * chirps * every), RATE);
  const data = buffer.getChannelData(0);
  for (let c = 0; c < chirps; c++) {
    const at = c * every + between(random, 0, 0.07);
    const loud = between(random, 0.55, 1);
    const pulses = random() < 0.3 ? 4 : 3;
    for (let p = 0; p < pulses; p++) {
      const long = 0.021;
      const swell = loud * (0.6 + 0.4 * (p / (pulses - 1)));
      lay(data, at + p * 0.036, long, (t) => swell * Math.sin(Math.PI * (t / long)) ** 2 * Math.sin(2 * Math.PI * 4150 * t));
    }
  }
  return buffer;
}

/**
 * The murmur of people talking somewhere: a dozen voices, each a buzz and a breath through two
 * moving vowels, saying syllables of nothing. Worked out off the main thread, a
 * second longer than it lasts, and that second laid over the start: a loop without a seam.
 */
async function murmurBuffer(noise: AudioBuffer, random: Random): Promise<AudioBuffer> {
  const seconds = 14;
  const over = 1.5;
  const ctx = new OfflineAudioContext(1, Math.round(RATE * (seconds + over)), RATE);
  const rig = new Rig(ctx, ctx.destination, 1);
  const low = rig.filter('lowpass', 1500, 0.5, rig.out);
  for (let v = 0; v < 12; v++) {
    const pitch = v % 2 ? between(random, 170, 235) : between(random, 95, 140);
    const mouth = rig.gain(0, low);
    const vowel = [rig.filter('bandpass', 500, 5, mouth), rig.filter('bandpass', 1300, 7, rig.gain(0.5, mouth))];
    const buzz = rig.tone('sawtooth', pitch, 0, vowel[0]!);
    buzz.connect(vowel[1]!);
    // Breath, so that it is speech and not a horn.
    const breath = rig.gain(0.5, vowel[1]!);
    rig.loop(noise, 0, (v / 12) * NOISE_SECONDS, breath);
    for (let t = between(random, 0, 2); t < seconds + over;) {
      // A few words, then the other one speaks.
      const syllables = 3 + Math.floor(random() * 9);
      const loud = between(random, 0.3, 1);
      const mood = between(random, 0.88, 1.2);
      for (let s = 0; s < syllables && t < seconds + over; s++) {
        const long = between(random, 0.11, 0.24);
        // The voice moves all the time, and falls towards the end: held tones would be a choir.
        buzz.frequency.setTargetAtTime(pitch * mood * between(random, 0.82, 1.32) * (1 - (0.22 * s) / syllables), t, 0.07);
        vowel[0]!.frequency.setTargetAtTime(between(random, 320, 760), t, 0.03);
        vowel[1]!.frequency.setTargetAtTime(between(random, 900, 1900), t, 0.03);
        mouth.gain.setTargetAtTime(loud * between(random, 0.6, 1), t, 0.025);
        mouth.gain.setTargetAtTime(loud * 0.05, t + long * 0.55, 0.03);
        t += long;
      }
      mouth.gain.setTargetAtTime(0, t, 0.06);
      t += between(random, 0.7, 3.6);
    }
  }
  const long = (await ctx.startRendering()).getChannelData(0);
  const buffer = new AudioBuffer({ length: RATE * seconds, numberOfChannels: 1, sampleRate: RATE });
  const data = buffer.getChannelData(0);
  data.set(long.subarray(0, data.length));
  const n = Math.round(RATE * over);
  for (let i = 0; i < n; i++) {
    const k = ((i + 0.5) / n) * (Math.PI / 2);
    data[i] = long[i]! * Math.sin(k) + long[data.length + i]! * Math.cos(k);
  }
  return buffer;
}

/** The buffers, each made when a layer first asks for it. */
class Stock {
  private made = new Map<string, AudioBuffer>();
  private murmuring: Promise<void> | null = null;

  private taken = 0;

  constructor(private ctx: BaseAudioContext, private random: Random) {}

  /**
   * Where in the noise a source that starts at `at` begins. All play the same noise, in thirteen places half a second and
   * more apart: two of them a few hundredths of a second apart would sound like a pipe.
   */
  apart(at: number): number {
    return (((this.taken++ % 13) * 0.618034 % 1) * NOISE_SECONDS + at) % NOISE_SECONDS;
  }

  private get(name: string, make: (ctx: BaseAudioContext, random: Random) => AudioBuffer): AudioBuffer {
    let buffer = this.made.get(name);
    if (!buffer) this.made.set(name, (buffer = make(this.ctx, this.random)));
    return buffer;
  }

  get noise(): AudioBuffer { return this.get('noise', noiseBuffer); }
  get drops(): AudioBuffer { return this.get('drops', dropsBuffer); }
  get crackle(): AudioBuffer { return this.get('crackle', crackleBuffer); }
  get cricket(): AudioBuffer { return this.get('cricket', cricketBuffer); }
  /** The town's, or null while it is still being worked out: asking starts that. */
  get murmur(): AudioBuffer | null {
    void this.prepare();
    return this.made.get('murmur') ?? null;
  }

  /** Works the murmur out, once. */
  prepare(): Promise<void> {
    return (this.murmuring ??= murmurBuffer(this.noise, this.random).then(
      (buffer) => { this.made.set('murmur', buffer); },
      () => undefined, // A town without a murmur.
    ));
  }
}

// ---- The layers -------------------------------------------------------------------

/** Sets a layer up from `at` on; null while what it needs is not there yet. */
type Make = (rig: Rig, stock: Stock, random: Random, at: number) => Write | null;

const MAKE: Record<Layer, Make> = {
  /** Three waves take turns, each rising, breaking and running back up the sand, over the sound of open water. */
  sea(rig, stock, random, at) {
    const whole = rig.side(0);
    const side = new Slow(whole.pan, 0.04);
    const body = [-0.7, 0.7].map((side) => {
      const level = rig.gain(0.3, rig.side(side, whole));
      const tone = rig.filter('lowpass', 420, 0.3, level);
      rig.loop(stock.noise, at, stock.apart(at), rig.filter('highpass', 140, 0.5, tone));
      return level;
    });
    const waves = [-0.35, 0.4, 0].map((side) => {
      const where = rig.side(side, whole);
      const swell = rig.gain(0, where);
      const tone = rig.filter('lowpass', 400, 0.4, swell);
      const foam = rig.gain(0, where);
      const hiss = rig.filter('highpass', 2600, 0.4, foam);
      const source = rig.loop(stock.noise, at, stock.apart(at), rig.filter('highpass', 200, 0.5, tone));
      source.connect(hiss);
      return { swell, tone, foam };
    });
    let next = at + 0.2;
    let turn = 0;
    return (until, mix, now) => {
      side.to(mix.seaSide * 0.45, now);
      for (; next < until; turn++) {
        const { swell, tone, foam } = waves[turn % 3]!;
        const size = between(random, 0.5, 1) * (0.8 + 0.35 * mix.gale);
        const rise = between(random, 2.2, 3.4);
        const breaks = next + rise;
        swell.gain.setTargetAtTime(0.6 * size, next, rise * 0.45);
        tone.frequency.setTargetAtTime(1100, next, rise * 0.55);
        swell.gain.setTargetAtTime(0.9 * size, breaks, 0.6);
        tone.frequency.setTargetAtTime(1500 + 900 * size, breaks, 0.55);
        // Against the swell, or the two would cancel out where they meet.
        foam.gain.setTargetAtTime(-0.12 * size, breaks + 0.35, 0.55);
        swell.gain.setTargetAtTime(0, breaks + 1.1, 1.2);
        tone.frequency.setTargetAtTime(420, breaks + 1.1, 1);
        foam.gain.setTargetAtTime(0, breaks + 1.8, 1.1);
        for (const level of body) level.gain.setTargetAtTime(between(random, 0.22, 0.36), next, 2);
        next += between(random, 4.2, 6.4) - 1.3 * mix.gale;
      }
    };
  },

  /** Air through two wide bands that wander with the gusts, and a thin whistle when it blows hard. */
  wind(rig, stock, random, at) {
    const voices = [-0.6, 0.6].map((side) => {
      const level = rig.gain(0.4, rig.side(side));
      const tone = rig.filter('bandpass', 320, 0.7, level);
      rig.loop(stock.noise, at, stock.apart(at), tone);
      return { level, tone, next: at };
    });
    const whistle = rig.gain(0);
    const reed = rig.filter('bandpass', 800, 11, whistle);
    rig.loop(stock.noise, at, stock.apart(at), reed);
    let nextWhistle = at + 1;
    return (until, mix) => {
      for (const v of voices) {
        while (v.next < until) {
          const gust = random() ** 1.3;
          const takes = between(random, 0.6, 1.3);
          v.level.gain.setTargetAtTime(0.25 + 0.75 * gust, v.next, takes);
          v.tone.frequency.setTargetAtTime(230 + 170 * mix.gale + 420 * mix.gale * gust, v.next, takes);
          v.next += between(random, 1.4, 3.6);
        }
      }
      for (; nextWhistle < until; nextWhistle += between(random, 2, 5)) {
        const hard = Math.max(0, mix.gale - 0.45) * 1.6;
        whistle.gain.setTargetAtTime(0.55 * hard * random(), nextWhistle, 1.1);
        reed.frequency.setTargetAtTime(between(random, 560, 1050), nextWhistle, 1.4);
      }
    };
  },

  /** The even rush of rain further off, and single drops close by. */
  rain(rig, stock, random, at) {
    const tones = [-0.7, 0.7].map((side) => {
      const tone = rig.filter('lowpass', 3000, 0.3, rig.gain(0.5, rig.side(side)));
      rig.loop(stock.noise, at, stock.apart(at), rig.filter('highpass', 650, 0.4, tone));
      return new Slow(tone.frequency, 60);
    });
    const drops = rig.gain(0);
    const close = new Slow(drops.gain, 0.02);
    [-0.5, 0.5].forEach((side, i) => rig.loop(stock.drops, at, random() * 7, rig.side(side, drops), i ? 0.87 : 1));
    return (_until, mix, now) => {
      for (const tone of tones) tone.to(2200 + 3000 * mix.downpour, now);
      close.to(0.9 * mix.near, now);
    };
  },

  /** Now and then a bird sings a phrase, somewhere. */
  birds(rig, _stock, random, at) {
    let next = at + between(random, 0.2, 1.5);
    return (until, mix) => {
      for (; next < until; next += between(random, 1.8, 7) / (0.4 + mix.level.birds)) sing(rig.ctx, rig.out, random, next);
    };
  },

  /** Two crickets that never fall into step, each with its pauses. */
  crickets(rig, stock, random, at) {
    const voices = [[-0.6, 1], [0.55, 0.89]].map(([side, rate]) => {
      const level = rig.gain(0.5, rig.side(side!));
      // Nothing of them lies lower: that would only be the loop played at another rate.
      rig.loop(stock.cricket, at, random() * 5, rig.filter('highpass', 3000, 0.7, level), rate);
      return { level, next: at };
    });
    return (until) => {
      for (const v of voices) {
        for (; v.next < until; v.next += between(random, 3, 8)) v.level.gain.setTargetAtTime(random() < 0.2 ? 0 : between(random, 0.35, 1), v.next, 0.7);
      }
    };
  },

  /** People talking, further off than one can understand. Null until their murmur is worked out. */
  town(rig, stock, random, at) {
    const { murmur } = stock;
    if (!murmur) return null;
    [[-0.55, 1], [0.55, 0.94]].forEach(([side, rate], i) => rig.loop(murmur, at, i * 6.3 + random(), rig.gain(0.7, rig.side(side!)), rate));
    return () => undefined;
  },

  /** Flames that breathe, and the wood that cracks in them. */
  fire(rig, stock, random, at) {
    const whole = rig.side(0);
    const side = new Slow(whole.pan, 0.04);
    const flame = rig.gain(0.4, whole);
    const tone = rig.filter('bandpass', 380, 0.6, flame);
    rig.loop(stock.noise, at, stock.apart(at), tone);
    [[-0.3, 1], [0.35, 0.83]].forEach(([side, rate], i) => rig.loop(stock.crackle, at, i * 3.7 + random(), rig.gain(0.8, rig.side(side!, whole)), rate));
    let next = at;
    return (until, mix, now) => {
      side.to(mix.fireSide * 0.6, now);
      for (; next < until; next += between(random, 0.25, 0.9)) {
        const flare = random() ** 2;
        flame.gain.setTargetAtTime(0.28 + 0.35 * flare, next, between(random, 0.1, 0.25));
        tone.frequency.setTargetAtTime(330 + 260 * flare, next, 0.2);
      }
    };
  },

  /** The engine's beats, four to a turn of the wheels and the first the hardest, as fast as it goes; and its whistle. */
  train(rig, stock, random, at) {
    const whole = rig.side(0);
    const side = new Slow(whole.pan, 0.04);
    const beat = rig.gain(0, whole);
    const steam = rig.loop(stock.noise, at, stock.apart(at), rig.filter('bandpass', 620, 0.8, beat));
    steam.connect(rig.filter('bandpass', 1900, 0.9, rig.gain(0.35, beat)));
    // The wheels on the rails, under it all.
    const roll = rig.gain(0, whole);
    const rolling = new Slow(roll.gain, 0.02);
    rig.loop(stock.noise, at, stock.apart(at), rig.filter('bandpass', 260, 0.7, roll));
    let next = at + 0.1;
    let turn = 0;
    let calls = -1;
    return (until, mix, now) => {
      side.to(mix.trainSide * 0.6, now);
      rolling.to(0.3 * mix.pace, now);
      for (; next < until; turn++) {
        beat.gain.setTargetAtTime((turn % 4 ? 0.75 : 1) * between(random, 0.85, 1), next, 0.014);
        beat.gain.setTargetAtTime(0.04, next + 0.05, 0.055);
        next += between(random, 0.98, 1.02) / (1.1 + 3.6 * mix.pace);
      }
      if (calls >= 0 && mix.calls > calls) whistle(rig.ctx, whole, stock, now + 0.1);
      calls = mix.calls;
    };
  },
};

/** Two calls of the engine's three pipes, a short one and a long one, from as far off as the train is. */
function whistle(ctx: BaseAudioContext, to: AudioNode, stock: Stock, at: number): void {
  const rig = new Rig(ctx, to, 1);
  const level = rig.gain(0);
  for (const freq of [554.37, 698.46, 830.61]) {
    const pipe = rig.tone('triangle', freq, at, rig.gain(0.16, level));
    // The steam drops a little at the end of the long one.
    pipe.frequency.setTargetAtTime(freq * 0.975, at + 1.25, 0.12);
  }
  rig.loop(stock.noise, at, stock.apart(at), rig.filter('bandpass', 2300, 0.8, rig.gain(0.12, level)));
  for (const [from, long] of [[0, 0.24], [0.42, 0.9]] as const) {
    level.gain.setTargetAtTime(1, at + from, 0.03);
    level.gain.setTargetAtTime(0, at + from + long, 0.05);
  }
  rig.stop(at + 1.9);
}

/** One phrase of one of four birds: a single tone that glides from note to note. */
function sing(ctx: BaseAudioContext, to: AudioNode, random: Random, at: number): void {
  // Most are far away.
  const rig = new Rig(ctx, to, 0.25 + 0.75 * random() ** 2);
  const level = rig.gain(0, rig.side(between(random, -0.8, 0.8)));
  const voice = rig.tone('sine', 3000, at, level);
  let t = at + 0.02;
  const note = (from: number, to_: number, long: number, volume = 1): void => {
    voice.frequency.setValueAtTime(from, t);
    voice.frequency.exponentialRampToValueAtTime(to_, t + long);
    level.gain.setTargetAtTime(volume, t, 0.012);
    level.gain.setTargetAtTime(0, t + long * 0.7, 0.016);
    t += long;
  };
  const kind = random();
  if (kind < 0.3) {
    // A tit: high, low, high, low.
    const high = between(random, 3700, 4300);
    for (let i = 3 + Math.floor(random() * 3); i > 0; i--) {
      note(high, high * 0.98, 0.11);
      t += 0.05;
      note(high * 0.79, high * 0.77, 0.13, 0.8);
      t += 0.08;
    }
  } else if (kind < 0.6) {
    // A warbler: a quick run of small slides.
    for (let i = 5 + Math.floor(random() * 6); i > 0; i--) {
      const f = between(random, 2500, 3900);
      note(f, f * between(random, 0.84, 1.2), between(random, 0.06, 0.13), between(random, 0.5, 1));
      t += between(random, 0.05, 0.1);
    }
  } else if (kind < 0.85) {
    // A blackbird: slow and round, and lower.
    for (let i = 3 + Math.floor(random() * 3); i > 0; i--) {
      const f = between(random, 1650, 2500);
      note(f, f * between(random, 0.86, 1.16), between(random, 0.15, 0.3), between(random, 0.7, 1));
      t += between(random, 0.07, 0.16);
    }
  } else {
    // A trill that falls a little.
    const f = between(random, 3100, 3700);
    const notes = 9 + Math.floor(random() * 6);
    for (let i = 0; i < notes; i++) {
      note(f * (1.05 - (0.12 * i) / notes), f * (0.95 - (0.12 * i) / notes), 0.045, 0.5 + 0.5 * Math.sin((Math.PI * (i + 1)) / (notes + 1)));
      t += 0.035;
    }
  }
  rig.stop(t + 0.25);
}

/** Thunder a long way off: a low roll of a few swells, no crack. Returns when it is over. */
function thunder(ctx: BaseAudioContext, to: AudioNode, loud: number, stock: Stock, random: Random, at: number): number {
  const rig = new Rig(ctx, to, loud * between(random, 0.55, 1));
  const level = rig.gain(0, rig.side(between(random, -0.5, 0.5)));
  const tone = rig.filter('lowpass', 520, 0.6, level);
  rig.loop(stock.noise, at, stock.apart(at), rig.filter('highpass', 70, 0.5, tone));
  tone.frequency.setTargetAtTime(150, at + 0.4, 1.6);
  let t = at;
  for (let i = 4 + Math.floor(random() * 4), left = 1; i > 0; i--, left *= 0.74) {
    level.gain.setTargetAtTime(left, t, between(random, 0.22, 0.4));
    level.gain.setTargetAtTime(left * 0.2, t + 0.6, 0.28);
    t += between(random, 0.8, 1.5);
  }
  level.gain.setTargetAtTime(0, t, 0.8);
  rig.stop(t + 4.5);
  return t + 4.5;
}

// ---- The whole --------------------------------------------------------------------

export class WorldSounds {
  private whole: GainNode;
  private stock: Stock;
  private playing = new Map<Layer, Playing>();
  private strikes = -1;
  /** Until when the last thunder rolls. */
  private rolls = -Infinity;
  private on = false;

  constructor(private ctx: BaseAudioContext, to: AudioNode, private random: Random = Math.random) {
    this.whole = ctx.createGain();
    this.whole.gain.value = 0;
    this.whole.connect(to);
    this.stock = new Stock(ctx, random);
  }

  /** How many layers sound now. */
  get heard(): number { return this.playing.size; }
  /** The same with the thunder: never more than MOST. */
  voices(now: number): number { return this.playing.size + (now < this.rolls ? 1 : 0); }

  /** Works out what takes a moment, for a scene that must have it from its start. */
  prepare(): Promise<void> { return this.stock.prepare(); }

  /** The loops by name, to be measured. */
  loops(): Record<string, AudioBuffer | null> {
    const { noise, drops, cricket, crackle, murmur } = this.stock;
    return { noise, drops, cricket, crackle, murmur };
  }

  /**
   * What the world sounds like from `now` on (seconds of the context's clock). Ask at least twice a second. What is not
   * heard yet begins only while fewer than `room` voices sound: else it waits for the next time.
   */
  update(now: number, mix: WorldMix, room = MOST): void {
    if (!this.on) {
      this.on = true;
      this.whole.gain.cancelScheduledValues(now);
      this.whole.gain.setTargetAtTime(1, now, FADE);
    }
    const most = Math.min(MOST, room);
    for (const layer of LAYERS) this.follow(layer, now, mix, most);
    // A flash is seen at once and heard later. The ones from before this began are over, and one roll at a time is enough.
    if (this.strikes >= 0 && mix.strikes > this.strikes && now >= this.rolls && this.playing.size < most) {
      this.rolls = thunder(this.ctx, this.whole, THUNDER * (0.5 + 0.5 * mix.near), this.stock, this.random, now + between(this.random, 1.2, 3.8));
    }
    this.strikes = mix.strikes;
  }

  private follow(layer: Layer, now: number, mix: WorldMix, most: number): void {
    const level = mix.level[layer];
    let p = this.playing.get(layer);
    if (!p) {
      if (level === 0 || this.voices(now) >= most) return;
      const rig = new Rig(this.ctx, this.whole);
      const write = MAKE[layer](rig, this.stock, this.random, now);
      if (!write) {
        rig.stop(now);
        return;
      }
      p = { rig, goal: 0, quietAt: Infinity, write };
      this.playing.set(layer, p);
    }
    const goal = level * LOUD[layer];
    if (Math.abs(goal - p.goal) > 0.02 * LOUD[layer] || (goal === 0 && p.goal !== 0)) {
      p.rig.out.gain.setTargetAtTime(goal, now, FOLLOW);
      p.goal = goal;
    }
    if (goal > 0) p.quietAt = Infinity;
    else if (p.quietAt === Infinity) p.quietAt = now;
    // Six times two thirds: nothing is left of it.
    if (now - p.quietAt > FOLLOW * 6) {
      p.rig.stop(now);
      this.playing.delete(layer);
      return;
    }
    p.write(now + AHEAD, mix, now);
  }

  /** Fades the world away, by `seconds` to about two thirds, and lets go of everything. */
  stop(now: number, seconds = 0.12): void {
    if (!this.on) return;
    this.on = false;
    this.strikes = -1;
    this.whole.gain.cancelScheduledValues(now);
    this.whole.gain.setTargetAtTime(0, now, seconds);
    for (const p of this.playing.values()) p.rig.stop(now + seconds * 7);
    this.playing.clear();
  }
}
