// Procedural sound effects for a cozy village/farm builder.
// Everything is synthesized with the Web Audio API; no audio files.
// Nothing runs at import time: call createAudio(), then unlock() from a user gesture.
// The world behind the taps (waves, wind, birds and so on) is src/world-sounds.ts.
//
// One rule for both. How loud: the world at its loudest stays at least 5 dB below a tap, and nothing that
// leaves here goes over -1 dB (`ceiling`). How many: MAX_VOICES at once, the world's among them. Sound off, or the
// game out of sight: the whole engine rests, and the phone does no work for it. `pnpm sounds` measures it.

import type { WorldMix } from './world-mix';
import { WorldSounds } from './world-sounds';

export type Sfx =
  | 'tap'      // UI button press
  | 'place'    // a building set down on the map
  | 'plant'    // seeds sown in a field
  | 'harvest'  // a ripe crop collected
  | 'coin'     // coins earned
  | 'remove'   // a building cleared away
  | 'error'    // action refused (not enough coins, blocked tile)
  | 'movein'   // a new villager arrives
  | 'quest'    // a goal completed
  | 'levelup'  // the player reaches a new level
  | 'erawave'  // rising flourish as a new era's wave spreads from the town hall
  | 'erapop'   // soft pitched pop as a building shifts into its new era look
  | 'era'      // the village reaches a new settlement era: a fanfare and fireworks
  | 'rustle'   // leaves brushed on a tree, bush or growing crop
  | 'clink'    // soft tap on a rock
  | 'splash'   // plop and ripple on a pond
  | 'quack'    // a duck on the pond
  | 'bell'     // two soft strokes of a ship's bell
  | 'bells'    // one deep stroke of the bell in the town hall's tower
  | 'whistle'  // a steam engine coming in
  | 'whoosh'   // a breeze gets up
  | 'chirp'    // animal or pet greeting
  | 'voice'    // soft villager greeting
  | 'sparkle'; // chime on decor or path

export interface GameAudio {
  /** Call from a user gesture (first pointerdown). Creates/resumes the AudioContext, unless sound is off. Safe to call repeatedly. */
  unlock(): void;
  play(name: Sfx, opts?: { pitch?: number; volume?: number }): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  /**
   * Keeps the sounds of the world going: call it a few times a second. `ask` says what is heard now, and is asked only
   * while it can be; null for silence. Never starts sound by itself: that takes `unlock`.
   */
  world(ask: (() => WorldMix) | null): void;
}

// ---- Tuning knobs ----------------------------------------------------------

const MIN_GAP_MS = 35;        // per-sound flood control
const MAX_VOICES = 6;         // play() calls and what the world sounds with, all together
const MASTER_LEVEL = 0.8;
const LOOKAHEAD = 0.01;       // seconds between scheduling and sounding
const RESUME_GRACE_MS = 400;  // allow scheduling briefly while a resume() is pending
const SILENT = 0.0001;        // exponential ramps cannot reach 0
const CEILING = 0.88;         // -1.1 dB: nothing gets over it
const KNEE = 0.7;             // below this nothing is changed at all
const REST_MS = 400;          // for the last sounds to fade before the engine rests

// Note frequencies (Hz)
const C5 = 523.25, E5 = 659.25, G5 = 783.99, A5 = 880;
const B5 = 987.77, C6 = 1046.5, E6 = 1318.51, G6 = 1567.98;

// ---- Narrow types for Safari specifics -------------------------------------

type AudioContextCtor = new () => AudioContext;
interface LegacyAudioWindow { webkitAudioContext?: AudioContextCtor }
interface AudioSessionNavigator { audioSession?: { type: string } }

// ---- Voices and synthesis helpers ------------------------------------------

/** One play() call: its own output gain plus every source node it started. */
interface Voice {
  ctx: AudioContext;
  out: GainNode;
  noise: AudioBuffer;
  t0: number;     // context time the sound starts
  pitch: number;  // frequency multiplier; durations scale by 1/pitch
  live: number;   // sources that have not ended yet
  ends: number;   // context time the last of them ends
  sources: AudioScheduledSourceNode[];
  onDone: (v: Voice) => void;
}

interface ToneSpec {
  freq: number;           // Hz at pitch 1
  dur: number;            // seconds at pitch 1 (attack + decay)
  at?: number;            // start offset, seconds at pitch 1
  type?: OscillatorType;  // default 'sine'
  gain?: number;          // peak level, default 0.3
  attack?: number;        // seconds, default 0.004
  glide?: number;         // end-frequency multiplier (pitch bend over dur)
  partial?: number;       // overtone ratio: ~4 marimba, ~3 kalimba-ish
  partialGain?: number;   // overtone level relative to gain, default 0.15
}

interface NoiseSpec {
  freq: number;           // filter frequency at pitch 1
  dur: number;
  at?: number;
  filter?: BiquadFilterType; // default 'bandpass'
  q?: number;
  gain?: number;          // default 0.2
  attack?: number;        // default 0.005
  sweep?: number;         // end filter-frequency multiplier
}

function track(v: Voice, src: AudioScheduledSourceNode, chain: AudioNode[]): void {
  v.live++;
  v.sources.push(src);
  src.onended = () => {
    src.onended = null;
    src.disconnect();
    for (const n of chain) n.disconnect();
    if (--v.live === 0) v.onDone(v);
  };
}

/** Attack/decay envelope gain feeding the voice output. */
function envelope(v: Voice, t: number, dur: number, peak: number, attack: number): GainNode {
  const env = v.ctx.createGain();
  const atk = Math.min(attack, dur * 0.5);
  env.gain.setValueAtTime(SILENT, t);
  env.gain.linearRampToValueAtTime(Math.max(peak, SILENT), t + atk);
  env.gain.exponentialRampToValueAtTime(SILENT, t + dur);
  env.connect(v.out);
  return env;
}

function osc(v: Voice, type: OscillatorType, freq: number, t: number, dur: number,
  peak: number, attack: number, glide?: number): void {
  const nyquistSafe = v.ctx.sampleRate * 0.45;
  const f = Math.min(freq, nyquistSafe);
  const env = envelope(v, t, dur, peak, attack);
  const o = v.ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (glide) o.frequency.exponentialRampToValueAtTime(Math.min(f * glide, nyquistSafe), t + dur);
  o.connect(env);
  track(v, o, [env]);
  o.start(t);
  o.stop(t + dur + 0.02);
  v.ends = Math.max(v.ends, t + dur);
}

/** Enveloped tone, optionally with a fast-decaying overtone for a wooden/plucked colour. */
function tone(v: Voice, s: ToneSpec): void {
  const k = 1 / v.pitch;
  const t = v.t0 + (s.at ?? 0) * k;
  const dur = s.dur * k;
  const f = s.freq * v.pitch;
  const gain = s.gain ?? 0.3;
  const attack = s.attack ?? 0.004;
  osc(v, s.type ?? 'sine', f, t, dur, gain, attack, s.glide);
  if (s.partial) {
    osc(v, 'sine', f * s.partial, t, dur * 0.35, gain * (s.partialGain ?? 0.15), 0.002, s.glide);
  }
}

/** Filtered burst from the shared noise buffer (rustles, puffs, thud bodies). */
function noise(v: Voice, s: NoiseSpec): void {
  const { ctx } = v;
  const k = 1 / v.pitch;
  const t = v.t0 + (s.at ?? 0) * k;
  const dur = s.dur * k;
  const maxF = ctx.sampleRate * 0.45;
  const f = Math.min(s.freq * v.pitch, maxF);
  const env = envelope(v, t, dur, s.gain ?? 0.2, s.attack ?? 0.005);
  const filt = ctx.createBiquadFilter();
  filt.type = s.filter ?? 'bandpass';
  filt.Q.value = s.q ?? 1;
  filt.frequency.setValueAtTime(f, t);
  if (s.sweep) filt.frequency.exponentialRampToValueAtTime(Math.min(f * s.sweep, maxF), t + dur);
  filt.connect(env);
  const src = ctx.createBufferSource();
  src.buffer = v.noise;
  src.connect(filt);
  track(v, src, [filt, env]);
  const offset = Math.random() * Math.max(0, v.noise.duration - dur - 0.05);
  src.start(t, offset);
  src.stop(t + dur + 0.02);
  v.ends = Math.max(v.ends, t + dur);
}

// ---- Recipes: one short function per sound ---------------------------------

const RECIPES: Record<Sfx, (v: Voice) => void> = {
  tap: (v) => tone(v, { freq: A5, dur: 0.07, gain: 0.3, partial: 4, partialGain: 0.12 }),
  place: (v) => {
    tone(v, { freq: 170, glide: 0.55, dur: 0.18, type: 'triangle', gain: 0.55, attack: 0.003 });
    tone(v, { freq: 392, dur: 0.08, gain: 0.16, partial: 3.9, partialGain: 0.1 });
    noise(v, { freq: 700, filter: 'lowpass', dur: 0.07, gain: 0.22 });
  },
  plant: (v) => {
    tone(v, { freq: 520, glide: 1.6, dur: 0.06, gain: 0.26 });
    tone(v, { freq: 640, glide: 1.6, dur: 0.07, at: 0.05, gain: 0.22 });
    noise(v, { freq: 2200, q: 0.8, dur: 0.1, gain: 0.1, sweep: 0.7 });
  },
  harvest: (v) => {
    noise(v, { freq: 3200, q: 1.2, dur: 0.13, gain: 0.28, sweep: 0.55, attack: 0.012 });
    tone(v, { freq: G5, dur: 0.18, at: 0.02, gain: 0.26, partial: 3, partialGain: 0.15 });
  },
  coin: (v) => {
    tone(v, { freq: B5, dur: 0.12, gain: 0.24, partial: 4, partialGain: 0.1 });
    tone(v, { freq: E6, dur: 0.18, at: 0.06, gain: 0.24, partial: 4, partialGain: 0.1 });
  },
  remove: (v) => {
    tone(v, { freq: 420, glide: 0.45, dur: 0.15, type: 'triangle', gain: 0.32 });
    noise(v, { freq: 1400, filter: 'lowpass', dur: 0.16, gain: 0.22, sweep: 0.35 });
  },
  error: (v) => {
    tone(v, { freq: 200, glide: 0.7, dur: 0.1, type: 'triangle', gain: 0.45, attack: 0.003 });
    tone(v, { freq: 170, glide: 0.7, dur: 0.13, at: 0.13, type: 'triangle', gain: 0.45, attack: 0.003 });
  },
  movein: (v) => {
    noise(v, { freq: 900, filter: 'lowpass', dur: 0.04, gain: 0.12 });
    tone(v, { freq: E5, dur: 0.14, at: 0.02, gain: 0.26, partial: 4, partialGain: 0.12 });
    tone(v, { freq: A5, dur: 0.17, at: 0.09, gain: 0.26, partial: 4, partialGain: 0.12 });
  },
  quest: (v) => {
    const notes = [C5, E5, G5, C6];
    notes.forEach((freq, i) => {
      const last = i === notes.length - 1;
      tone(v, { freq, at: i * 0.065, dur: last ? 0.2 : 0.14, gain: 0.24, partial: 4, partialGain: 0.12 });
    });
  },
  levelup: (v) => {
    [C5, E5, G5, C6, E6].forEach((freq, i) => {
      tone(v, { freq, at: i * 0.075, dur: 0.2, gain: 0.22, partial: 4, partialGain: 0.15 });
    });
    const at = 0.38; // closing chord, ends by ~0.88 s
    tone(v, { freq: C6, at, dur: 0.5, gain: 0.2, partial: 4, partialGain: 0.2 });
    tone(v, { freq: E6, at: at + 0.01, dur: 0.46, gain: 0.14 });
    tone(v, { freq: G6, at: at + 0.02, dur: 0.42, gain: 0.12, partial: 2, partialGain: 0.1 });
    noise(v, { freq: 7000, filter: 'highpass', at, dur: 0.3, gain: 0.035, attack: 0.02 });
  },
  erawave: (v) => {
    // A warm chime at the town hall, followed by a shimmering rising sweep as the wave departs.
    tone(v, { freq: 261.63, glide: 1.5, dur: 0.45, type: 'triangle', gain: 0.24, attack: 0.015 });
    tone(v, { freq: C5, dur: 0.28, at: 0.06, gain: 0.2, partial: 4, partialGain: 0.14 });
    tone(v, { freq: G5, dur: 0.34, at: 0.18, gain: 0.18, partial: 3, partialGain: 0.12 });
    noise(v, { freq: 1200, q: 1.4, dur: 0.55, at: 0.04, gain: 0.12, sweep: 2.8, attack: 0.06 });
  },
  erapop: (v) => {
    // Soft pitched marimba pop; caller raises `pitch` across the wave.
    tone(v, { freq: C5, dur: 0.14, gain: 0.16, partial: 4, partialGain: 0.14 });
    noise(v, { freq: 1800, filter: 'bandpass', q: 1.2, dur: 0.05, gain: 0.08, sweep: 1.4 });
  },
  era: (v) => {
    // A rising fanfare, a held chord, and three soft firework pops with their crackle.
    [G5, C6, E6, G6].forEach((freq, i) => {
      tone(v, { freq, at: i * 0.11, dur: 0.24, gain: 0.22, partial: 4, partialGain: 0.16 });
    });
    const at = 0.5;
    tone(v, { freq: C6, at, dur: 0.9, gain: 0.2, partial: 4, partialGain: 0.2 });
    tone(v, { freq: E6, at: at + 0.01, dur: 0.85, gain: 0.15 });
    tone(v, { freq: G6, at: at + 0.02, dur: 0.8, gain: 0.13, partial: 2, partialGain: 0.1 });
    for (const pop of [0.75, 1.1, 1.4]) {
      noise(v, { freq: 900, filter: 'lowpass', at: pop, dur: 0.12, gain: 0.3, attack: 0.002 });
      noise(v, { freq: 6500, filter: 'highpass', at: pop + 0.05, dur: 0.4, gain: 0.05, attack: 0.02 });
    }
  },
  rustle: (v) => {
    noise(v, { freq: 2400, q: 0.9, dur: 0.14, gain: 0.2, sweep: 0.6, attack: 0.01 });
    noise(v, { freq: 3800, q: 1.2, at: 0.04, dur: 0.11, gain: 0.12, sweep: 0.55, attack: 0.01 });
  },
  clink: (v) => {
    tone(v, { freq: 920, glide: 0.85, dur: 0.06, type: 'triangle', gain: 0.22, partial: 2.7, partialGain: 0.2 });
    noise(v, { freq: 1100, filter: 'lowpass', dur: 0.05, gain: 0.14 });
  },
  splash: (v) => {
    tone(v, { freq: 310, glide: 2.1, dur: 0.09, gain: 0.22, attack: 0.006 });
    noise(v, { freq: 1900, q: 0.7, at: 0.015, dur: 0.16, gain: 0.14, sweep: 0.45, attack: 0.01 });
  },
  quack: (v) => {
    tone(v, { freq: 440, glide: 0.78, dur: 0.085, type: 'sawtooth', gain: 0.11, attack: 0.008 });
    tone(v, { freq: 510, glide: 0.72, dur: 0.09, at: 0.095, type: 'sawtooth', gain: 0.09, attack: 0.008 });
    noise(v, { freq: 1600, q: 2.5, dur: 0.08, gain: 0.06, sweep: 0.8 });
  },
  bell: (v) => {
    for (const at of [0, 0.3]) {
      tone(v, { freq: B5, at, dur: 0.5, gain: 0.09, attack: 0.004, partial: 2.76, partialGain: 0.25 });
      tone(v, { freq: B5 * 1.19, at: at + 0.004, dur: 0.35, gain: 0.04 });
    }
  },
  bells: (v) => {
    // The hum, the strike and the third of a cast bell.
    tone(v, { freq: 196, dur: 1.9, gain: 0.2, attack: 0.006 });
    tone(v, { freq: 392, dur: 1.5, gain: 0.16, attack: 0.004, partial: 2.76, partialGain: 0.3 });
    tone(v, { freq: 466.16, dur: 1.1, gain: 0.08 });
    noise(v, { freq: 2600, dur: 0.05, gain: 0.07 });
  },
  whistle: (v) => {
    // A short call and a long one, three pipes with the steam that blows them.
    for (const [at, dur] of [[0, 0.22], [0.32, 0.85]] as const) {
      for (const freq of [554.37, 698.46, 830.61]) tone(v, { freq, at, dur, type: 'triangle', gain: 0.085, attack: 0.05, glide: 0.985 });
      noise(v, { freq: 2300, q: 0.8, at, dur, gain: 0.07, attack: 0.04 });
    }
  },
  whoosh: (v) => {
    noise(v, { freq: 420, q: 0.7, dur: 1.5, gain: 0.2, sweep: 2.6, attack: 0.55 });
    noise(v, { freq: 900, q: 0.8, at: 0.5, dur: 1.2, gain: 0.1, sweep: 0.5, attack: 0.4 });
  },
  chirp: (v) => {
    tone(v, { freq: 620, glide: 1.35, dur: 0.08, gain: 0.2, attack: 0.006 });
    tone(v, { freq: 780, glide: 1.15, dur: 0.09, at: 0.065, gain: 0.16, attack: 0.006 });
  },
  voice: (v) => {
    tone(v, { freq: 460, glide: 1.18, dur: 0.08, type: 'triangle', gain: 0.16, attack: 0.012 });
    tone(v, { freq: 560, glide: 0.92, dur: 0.09, at: 0.075, type: 'triangle', gain: 0.14, attack: 0.012 });
  },
  sparkle: (v) => {
    tone(v, { freq: C6, dur: 0.12, gain: 0.16, partial: 4, partialGain: 0.15 });
    tone(v, { freq: E6, dur: 0.14, at: 0.05, gain: 0.13, partial: 3, partialGain: 0.12 });
  },
};

// ---- Engine ------------------------------------------------------------------

const clamp = (x: number | undefined, lo: number, hi: number, dflt: number): number =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : dflt;

/** Leaves everything up to KNEE as it is and bends what is louder, so that it never gets over CEILING. Costs no delay. */
function ceiling(c: BaseAudioContext): WaveShaperNode {
  const curve = new Float32Array(4097);
  const room = CEILING - KNEE;
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    const over = Math.abs(x) - KNEE;
    curve[i] = over <= 0 ? x : Math.sign(x) * (KNEE + room * Math.tanh(over / room));
  }
  const node = c.createWaveShaper();
  node.curve = curve;
  return node;
}

/** `voices` is how many sound now, and `random` the dice of the world, for the tests and `pnpm sounds`. */
export function createAudio(random = Math.random): GameAudio & { voices(): number } {
  let ctx: AudioContext | null = null;
  /** Where the taps go in, and what all sound goes out through: 1, or 0 while sound is off. */
  let master: GainNode | null = null;
  let gate: GainNode | null = null;
  let noiseBuf: AudioBuffer | null = null;
  let muted = false;
  /** A gesture asked for sound while it was off: turned on, it may begin at once. */
  let asked = false;
  let failed = false;
  let worldSounds: WorldSounds | null = null;
  let worldFailed = false;
  let resumeAskedAt = -Infinity;
  const voices: Voice[] = [];
  const lastPlayed = new Map<Sfx, number>();

  const resume = (): void => {
    if (!ctx || muted || ctx.state === 'running' || ctx.state === 'closed') return;
    // Safari can also report 'interrupted' (missing from lib.dom's AudioContextState).
    resumeAskedAt = performance.now();
    try { ctx.resume().catch(() => undefined); } catch { /* ignore */ }
  };

  /** Sound off, or the game out of sight: the world fades at once, then the engine rests. */
  const rest = (): void => {
    if (!ctx) return;
    worldSounds?.stop(ctx.currentTime, 0.04);
    setTimeout(() => {
      if (!(muted || document.visibilityState === 'hidden') || ctx?.state !== 'running') return;
      try { ctx.suspend().catch(() => undefined); } catch { /* ignore */ }
    }, REST_MS);
  };
  const onVisible = (): void => { if (document.visibilityState === 'visible') resume(); else rest(); };
  // Any later gesture also retries a resume (after calls, Siri, app switches).
  const onGesture = (): void => { if (ctx && ctx.state !== 'running') resume(); };

  const finish = (v: Voice): void => {
    v.out.disconnect();
    v.sources.length = 0;
    const i = voices.indexOf(v);
    if (i >= 0) voices.splice(i, 1);
  };

  const steal = (v: Voice): void => {
    const i = voices.indexOf(v);
    if (i >= 0) voices.splice(i, 1);
    const now = v.ctx.currentTime;
    const g = v.out.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + 0.03);
    for (const s of v.sources) {
      try { s.stop(now + 0.035); } catch { /* already stopped */ }
    }
  };

  function unlock(): void {
    asked = true;
    if (failed || muted) return;
    try {
      if (!ctx) {
        const g = globalThis as typeof globalThis & LegacyAudioWindow;
        const Ctor: AudioContextCtor | undefined =
          typeof g.AudioContext === 'function' ? g.AudioContext : g.webkitAudioContext;
        if (!Ctor) { failed = true; return; }

        // Mix with the player's music and follow the ring/silent switch (Safari 17+).
        const nav = navigator as Navigator & AudioSessionNavigator;
        try { if (nav.audioSession) nav.audioSession.type = 'ambient'; } catch { /* ignore */ }

        const c = new Ctor();
        const comp = c.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.knee.value = 12;
        comp.ratio.value = 4;
        comp.attack.value = 0.003;
        comp.release.value = 0.15;
        const m = c.createGain();
        m.gain.value = MASTER_LEVEL;
        m.connect(comp);
        const out = c.createGain();
        comp.connect(out);
        out.connect(ceiling(c)).connect(c.destination);

        // One second of white noise, generated once and shared by every noise burst.
        const buf = c.createBuffer(1, c.sampleRate, c.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

        ctx = c; master = m; gate = out; noiseBuf = buf;
        document.addEventListener('visibilitychange', onVisible);
        addEventListener('pageshow', onVisible);
        for (const type of ['pointerdown', 'touchend', 'click']) {
          document.addEventListener(type, onGesture, { capture: true, passive: true });
        }
      }
      // A silent one-sample buffer started inside the gesture fully unlocks older iOS.
      // Once sound is running there is nothing left to unlock.
      if (ctx.state !== 'running') {
        const kick = ctx.createBufferSource();
        kick.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        kick.connect(ctx.destination);
        kick.onended = () => { kick.onended = null; kick.disconnect(); };
        kick.start(0);
      }
      resume();
    } catch {
      failed = ctx === null;
    }
  }

  function play(name: Sfx, opts?: { pitch?: number; volume?: number }): void {
    if (!ctx || !master || !noiseBuf || muted) return;
    try {
      if (ctx.state !== 'running') {
        resume();
        // Don't queue sounds on a stalled clock (they would burst out on resume),
        // except just after a resume request, e.g. the very first unlocking tap.
        if (performance.now() - resumeAskedAt > RESUME_GRACE_MS) return;
      }
      const volume = clamp(opts?.volume, 0, 1, 1);
      if (volume <= 0) return;
      const nowMs = performance.now();
      const last = lastPlayed.get(name);
      if (last !== undefined && nowMs - last < MIN_GAP_MS) return;
      lastPlayed.set(name, nowMs);

      // The one that is over soonest gives way: it is nearly silent already, and no fanfare is cut short by a tap.
      while (voices.length > 0 && voices.length + worldVoices() >= MAX_VOICES) steal(voices.reduce((a, b) => (b.ends < a.ends ? b : a)));

      const out = ctx.createGain();
      out.gain.value = volume;
      out.connect(master);
      const v: Voice = {
        ctx, out, noise: noiseBuf,
        t0: ctx.currentTime + LOOKAHEAD,
        pitch: clamp(opts?.pitch, 0.5, 2, 1),
        live: 0, ends: 0, sources: [], onDone: finish,
      };
      voices.push(v);
      RECIPES[name](v);
      if (v.live === 0) finish(v);
    } catch {
      /* never let audio break the game */
    }
  }

  const worldVoices = (): number => (ctx && worldSounds ? worldSounds.voices(ctx.currentTime) : 0);

  function world(ask: (() => WorldMix) | null): void {
    if (!ctx || !gate || muted || worldFailed) return;
    try {
      if (!ask) worldSounds?.stop(ctx.currentTime);
      else if (ctx.state === 'running' && document.visibilityState === 'visible') {
        // Past the taps' compressor: neither may push the other down.
        worldSounds ??= new WorldSounds(ctx, gate, random);
        worldSounds.update(ctx.currentTime, ask(), MAX_VOICES - voices.length);
      }
    } catch {
      worldFailed = true; // an old browser: the taps go on
    }
  }

  function setMuted(m: boolean): void {
    if (muted === m) return;
    muted = m;
    if (!m && asked) unlock();
    if (!ctx || !gate) return;
    try {
      const now = ctx.currentTime;
      gate.gain.cancelScheduledValues(now);
      gate.gain.setTargetAtTime(m ? 0 : 1, now, 0.015);
      if (m) rest();
    } catch { /* ignore */ }
  }

  return { unlock, play, setMuted, isMuted: () => muted, world, voices: () => voices.length + worldVoices() };
}
