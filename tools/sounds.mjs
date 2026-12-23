// Renders the game's sounds to WAV files and measures them, because no test can
// listen: `pnpm sounds <folder> [<part of a name> ...]` (without names: all). Each layer of the world alone at its full level, the
// thunder, every sound of the taps, five scenes of real villages, and all that is loud at
// once. Runs the game's own code in Playwright's WebKit (Safari's audio engine), offline,
// so a minute of sound takes seconds. The scenes go through the whole of src/audio.ts: its mix
// (src/world-mix.ts), its number of voices, its ceiling. Each is written with taps and without.
//
// Per file: loudness (LUFS, ITU-R BS.1770: whole, the loudest 0.4 s, and the loudest
// 0.05 s, as short as a tap), the whole through a phone's small speaker (nothing
// below 300 Hz), the highest peak, the
// mean (should be 0), and the worst click: how far the sharpest corner of the wave
// stands out of the 20 ms round it. Noise has about 5, the buzz of the town's voices 8;
// a break of a hundredth in the loudest wind, planted at the end to test this, 9 and more.
//
// Ends with code 1 when a rule is broken: the world at least UNDER_TAP below a tap, nothing over
// MOST_PEAK, no more than MOST_VOICES at once, no clicks.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { webkit } from '@playwright/test';
import { createServer } from 'vite';

const RATE = 48000;
const UNDER_TAP = 5, MOST_PEAK = -1, MOST_VOICES = 6;
/** Voices and sparks have corners of their own. */
const CORNERS = 9, CLICK = 6;
const [to = 'test-results/sounds', ...names] = process.argv.slice(2).filter((a) => a !== '--');
const folder = resolve(to);
const asked = ([name]) => names.length === 0 || names.some((part) => name.includes(part));
mkdirSync(folder, { recursive: true });

// ---- In the page: the game's own code ---------------------------------------------

/**
 * Runs in the page. `what` is a layer, 'thunder', 'loops', 'each' (every sound of the taps, `gap` seconds apart), 'busiest' or a
 * scene; `taps` plays with it. Returns the two channels, 32-bit, as base64.
 */
async function render({ what, seconds, rate, taps, gap }) {
  const { WorldSounds } = await import('/src/world-sounds.ts');
  const { LAYERS, NOTHING, emptyMix, worldMix } = await import('/src/world-mix.ts');
  let seed = 7;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pack = (channels) => channels.map((data) => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    let text = '';
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(text);
  });
  const both = (out) => pack([out.getChannelData(0), out.getChannelData(1)]);

  /** The game's own audio on an engine that writes instead of sounding, stopped every 0.05 s for `each(audio, t)`. */
  const live = async (each, wait) => {
    const Offline = OfflineAudioContext.prototype;
    let ctx, now = 0;
    globalThis.AudioContext = class extends OfflineAudioContext {
      constructor() { super(2, seconds * rate, rate); ctx = this; }
      get state() { return 'running'; }
      resume() { return Promise.resolve(); }
    };
    const clock = performance.now;
    Object.defineProperty(performance, 'now', { configurable: true, value: () => now * 1000 });
    const { createAudio } = await import('/src/audio.ts');
    const audio = createAudio(random);
    audio.unlock();
    let most = 0;
    for (let k = 1; k < seconds * 20; k++) {
      void Offline.suspend.call(ctx, k / 20).then(async () => {
        // What has ended since is told of first.
        await new Promise((go) => setTimeout(go));
        now = ctx.currentTime;
        each(audio, k / 20);
        most = Math.max(most, audio.voices());
        if (k === 1 && wait) await new Promise((go) => setTimeout(go, wait));
        void Offline.resume.call(ctx);
      });
    }
    const out = await ctx.startRendering();
    Object.defineProperty(performance, 'now', { configurable: true, value: clock });
    return { channels: both(out), most };
  };

  if (what === 'each') {
    // Those the game plays, in the order of its own list.
    const names = ['tap', 'place', 'plant', 'harvest', 'coin', 'remove', 'error', 'movein', 'quest', 'levelup', 'erawave', 'erapop', 'era', 'rustle', 'clink',
      'splash', 'quack', 'bell', 'bells', 'whistle', 'whoosh', 'chirp', 'voice', 'sparkle'];
    seconds = names.length * gap;
    return { names, ...await live((audio, t) => { const i = Math.round(t * 20) - 1; if (i % (gap * 20) === 0 && names[i / (gap * 20)]) audio.play(names[i / (gap * 20)]); }) };
  }
  if (what === 'busiest') {
    // Everything that is loud, as fast as the game lets it, over a storm by the sea.
    const names = ['era', 'place', 'levelup', 'error', 'bells', 'quest', 'whistle', 'harvest', 'coin', 'whoosh', 'erawave', 'remove'];
    const mix = { ...emptyMix(), gale: 1, downpour: 1 };
    Object.assign(mix.level, { sea: 0.85, wind: 0.85, rain: 0.85 });
    return live((audio, t) => {
      const k = Math.round(t * 20);
      if (k % 5 === 1) audio.world(() => mix);
      if (t > 4) for (let i = 0; i < 3; i++) audio.play(names[(k * 3 + i) % names.length]);
    });
  }

  if (LAYERS.includes(what) || what === 'thunder' || what === 'loops') {
    const ctx = new OfflineAudioContext(2, seconds * rate, rate);
    const world = new WorldSounds(ctx, ctx.destination, random);
    if (what === 'loops') {
      const began = performance.now();
      world.loops();
      const took = performance.now() - began;
      await world.prepare();
      return { took, loops: Object.entries(world.loops()).map(([name, b]) => ({ name, rate: b.sampleRate, channels: pack([b.getChannelData(0)]) })) };
    }
    if (what === 'town') await world.prepare();
    const mix = { ...emptyMix(), gale: what === 'wind' ? 0.85 : 0.6, downpour: 0.8 };
    if (what !== 'thunder') mix.level[what] = 1;
    for (let t = 0; t < seconds; t += 0.25) {
      if (what === 'thunder') mix.strikes = Math.floor((t + 8) / 9);
      // It slows down and gathers speed again, and whistles.
      if (what === 'train') { mix.pace = 0.55 + 0.45 * Math.cos(t / 5); mix.calls = Math.floor((t + 4) / 12); }
      world.update(t, mix);
    }
    const began = performance.now();
    const out = await ctx.startRendering();
    return { channels: both(out), took: performance.now() - began };
  }

  const { deserialize } = await import('/src/sim/save.ts');
  const { newGame, townHall } = await import('/src/sim/state.ts');
  const { coastAt } = await import('/src/sim/coast.ts');
  const { emptySky, seasonAt, skyAt } = await import('/src/sim/weather.ts');
  const { BUILDINGS, LEVEL_OF, MAP_H } = await import('/src/sim/defs.ts');
  const saved = async (name) => deserialize(await (await fetch(`/tests/fixtures/${name}.json`)).json());
  const middle = (s) => { const h = townHall(s); return { x: h.x + 1.5, z: h.y + 1.5 }; };
  /** A tap every three seconds, to hear one against the other. */
  const evenly = (audio, t) => { if (t >= 8 && Math.abs((t - 8) % 3) < 0.01) audio.play('tap'); };
  /** What a player does in a minute: [seconds, sound, pitch]. */
  const played = (list) => (audio, t) => { for (const [at, name, pitch = 1] of list) if (Math.abs(at - t) < 0.01) audio.play(name, { pitch }); };
  const scene = {
    'morning-by-the-bay': async () => {
      const s = newGame(101);
      let y = 0;
      for (let r = 0; r < MAP_H; r++) if (coastAt(s, r) < coastAt(s, y)) y = r;
      return { s, view: { x: coastAt(s, y) - 3, z: y, span: 16 }, fits: (sky, season) => season === 'spring' && sky.kind === 'clear' && sky.day > 0.25 && sky.day < 0.29 };
    },
    'rainy-night-in-the-town': async () => {
      const s = await saved('before-four-resources-attentive-8h');
      return { s, view: { ...middle(s), span: 18 }, fits: (sky) => sky.kind === 'storm' && sky.storm === 1 && (sky.day > 0.83 && sky.day < 0.93) };
    },
    'windy-noon-in-the-hills': async () => {
      const s = await saved('before-four-resources-attentive-3h');
      return { s, view: { x: middle(s).x, z: 3, span: 20 }, fits: (sky, season) => season !== 'winter' && sky.kind === 'windy' && sky.day > 0.47 && sky.day < 0.55 };
    },
    'steam-town-by-day-with-the-train': async () => {
      const s = await saved('before-four-resources-attentive-8h');
      for (const b of s.buildings) while (BUILDINGS[b.kind].upgradeTo && LEVEL_OF[b.kind] < 4) b.kind = BUILDINGS[b.kind].upgradeTo;
      s.rev++;
      const { timetable } = await import('/src/render/countryside.ts');
      // In the west, near the halt, with the town behind. In half a minute it comes in, stands, and leaves at the end.
      const train = { x: 0, z: 52.6, pace: 0, calls: 0 };
      let last = 0;
      return {
        s, view: { x: 8, z: 50, span: 15 }, fits: (sky, season) => season === 'summer' && sky.kind === 'clear' && sky.day > 0.42 && sky.day < 0.6,
        train: (t) => {
          const { away, pace } = timetable(t + 4);
          if (pace > 0 && away <= 13 && last > 13) train.calls++;
          last = away;
          train.x = -2.6 - away;
          train.pace = Math.abs(pace);
          return train.pace > 0 ? train : null;
        },
        play: played([[5, 'tap'], [7, 'harvest'], [7.4, 'harvest', 1.06], [7.8, 'harvest', 1.12], [8.2, 'harvest', 1.18], [13, 'tap'], [14, 'place'], [20, 'coin'], [24, 'tap'], [26, 'voice', 1.05],
          [31, 'tap'], [33, 'plant'], [33.3, 'plant', 1.05], [33.6, 'plant', 1.1], [38, 'clink'], [41, 'tap'], [43, 'quest'], [46, 'tap'], [48.5, 'place'], [52, 'harvest'], [52.4, 'harvest', 1.06], [56, 'tap']]),
      };
    },
    'hamlet-at-night-by-the-fire': async () => {
      const s = await saved('before-four-resources-attentive-0.25h');
      return {
        s, view: { ...middle(s), span: 11 }, fits: (sky, season) => season === 'summer' && sky.kind === 'clear' && sky.day > 0.83 && sky.day < 0.95,
        play: played([[6, 'tap'], [9, 'voice'], [13, 'tap'], [14.5, 'place'], [20, 'rustle'], [24, 'tap'], [26, 'harvest'], [26.4, 'harvest', 1.06], [26.8, 'harvest', 1.12], [32, 'chirp'], [36, 'tap'],
          [38, 'plant'], [38.3, 'plant', 1.05], [44, 'coin'], [48, 'tap'], [51, 'splash'], [55, 'tap']]),
      };
    },
  }[what];
  const { s, view, fits, train, play = evenly } = await scene();
  const sky = emptySky();
  const from = s.time;
  const good = (time) => { s.time = time; skyAt(s, sky); return fits(sky, seasonAt(s)); };
  let start = Math.ceil(from);
  while (!(good(start) && good(start + seconds / 2) && good(start + seconds))) if ((start += 5) > from + 4e6) throw new Error(`no such hour for ${what}`);
  const mix = emptyMix();
  const happening = { ...NOTHING };
  const heard = {};
  let next = 3;
  const mixAt = (t) => {
    s.time = start + t;
    skyAt(s, sky);
    // As often as the sky flashes (src/render/sky.ts).
    if (sky.storm > 0.5 && t > next) { happening.strikes++; next = t + 5 + random() * 11; }
    happening.train = train?.(t) ?? null;
    worldMix(s, view, happening, mix);
    for (const [k, v] of Object.entries(mix.level)) if (v > 0) heard[k] = Math.max(heard[k] ?? 0, v);
    return mix;
  };
  // The murmur of the town is worked out beside the game: it has the time of its first moment for that.
  const out = await live((audio, t) => {
    if (Math.round(t * 20) % 5 === 1) audio.world(() => mixAt(t));
    if (taps) play(audio, t);
  }, 1200);
  return { ...out, about: Object.entries(heard).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ') };
}

// ---- Measuring --------------------------------------------------------------------

/** A second-order filter over a whole channel. */
function biquad(x, [b0, b1, b2, a1, a2]) {
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v;
    y[i] = v;
  }
  return y;
}

function highpass(freq, q = Math.SQRT1_2) {
  const w = (2 * Math.PI * freq) / RATE;
  const alpha = Math.sin(w) / (2 * q);
  const c = Math.cos(w);
  return [(1 + c) / 2, -(1 + c), (1 + c) / 2, -2 * c, 1 - alpha].map((v) => v / (1 + alpha));
}

/** The two filters of BS.1770 at 48 kHz: how the head and the ear weigh sound. */
const EAR = [
  [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585],
  [1, -2, 1, -1.99004745483398, 0.99007225036621],
];
const db = (power) => 10 * Math.log10(Math.max(power, 1e-12));
const lufs = (power) => db(power) - 0.691;

/** Loudness: gated over the whole, the loudest 0.4 s, and the loudest 0.05 s. */
function loudness(channels) {
  const heard = channels.map((c) => EAR.reduce(biquad, c));
  const blocks = (seconds) => {
    const block = Math.round(seconds * RATE);
    const powers = [];
    for (let at = 0; at + block <= heard[0].length; at += block / 4) {
      let sum = 0;
      for (const c of heard) for (let i = at; i < at + block; i++) sum += c[i] * c[i];
      powers.push(sum / block);
    }
    return powers;
  };
  const powers = blocks(0.4);
  const mean = (list) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
  const loud = powers.filter((p) => lufs(p) > -70);
  const gate = lufs(mean(loud)) - 10;
  return { whole: lufs(mean(loud.filter((p) => lufs(p) > gate))), most: lufs(Math.max(...powers)), moment: lufs(blocks(0.05).reduce((a, b) => Math.max(a, b), 0)) };
}

/** The sharpest corner of a wave against the 20 ms round it, and where it is (seconds). */
function click(x, rate = RATE) {
  const n = x.length;
  const bend = new Float64Array(n);
  for (let i = 2; i < n; i++) bend[i] = x[i] - 2 * x[i - 1] + x[i - 2];
  const half = Math.round(rate * 0.01);
  let sum = 0, worst = 0, at = 0;
  for (let i = 0; i < n + half; i++) {
    if (i < n) sum += bend[i] ** 2;
    if (i >= 2 * half + 1) sum -= bend[i - 2 * half - 1] ** 2;
    const mid = i - half;
    // What nobody hears is no click: corners below -90 dB.
    if (mid < 0 || Math.abs(bend[mid]) < 3e-5) continue;
    const ratio = Math.abs(bend[mid]) / Math.sqrt(sum / (2 * half + 1));
    if (ratio > worst) { worst = ratio; at = mid / rate; }
  }
  return { worst, at };
}

const peak = (channels) => 20 * Math.log10(Math.max(1e-6, ...channels.map((c) => c.reduce((m, v) => Math.max(m, Math.abs(v)), 0))));
const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
const floats = (text) => { const b = Buffer.from(text, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };

function wav(channels) {
  const n = channels[0].length;
  const out = Buffer.alloc(44 + n * 4);
  out.write('RIFF', 0); out.writeUInt32LE(36 + n * 4, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20);
  out.writeUInt16LE(2, 22); out.writeUInt32LE(RATE, 24); out.writeUInt32LE(RATE * 4, 28); out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36); out.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) for (const c of [0, 1]) {
    // A throw of the dice under the last bit, so that quiet sounds fade out instead of crumbling.
    const v = channels[c][i] * 32767 + Math.random() - Math.random();
    out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v))), 44 + i * 4 + c * 2);
  }
  return out;
}

// ---- The run ------------------------------------------------------------------------

const GAP = 2.5;
const LAYERS = [['sea', 40], ['wind', 40], ['rain', 30], ['thunder', 30], ['birds', 40], ['crickets', 30], ['town', 30], ['fire', 30], ['train', 40]];
const SCENES = [['morning-by-the-bay', 45], ['rainy-night-in-the-town', 45], ['windy-noon-in-the-hills', 45], ['steam-town-by-day-with-the-train', 60], ['hamlet-at-night-by-the-fire', 60]];

// What the build makes, and nothing here asks for.
const manifest = { name: 'no-manifest', resolveId: (id) => (id === 'virtual:asset-manifest' ? `\0${id}` : null), load: (id) => (id === '\0virtual:asset-manifest' ? 'export const PACK_FILES = {}, THUMB_FILES = {};' : null) };
const server = await createServer({ configFile: false, plugins: [manifest], root: resolve(import.meta.dirname, '..'), logLevel: 'error', optimizeDeps: { noDiscovery: true }, server: { port: 0, host: '127.0.0.1' } });
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await webkit.launch();
const rows = [];
const broken = [];
const f = (v) => v.toFixed(1).padStart(7);
/** A line of the table as soon as it is known: the first is the tap, which the others are held against. */
function print(r) {
  console.log(`${r.what.padEnd(42)}${f(r.loud.whole)}${f(r.loud.most)}${f(r.loud.moment)}${f(r.phone.whole)}${f(r.peak)}  ${r.mean.toExponential(0)}  ${f(r.clicks.worst)} at ${r.clicks.at.toFixed(2)} s`
    + `  ${f(r.loud.moment - rows[0].loud.moment)}` + (r.work ? `   ${r.work.toFixed(2)}% of one core` : '') + (r.most ? `   ${r.most} voices` : '') + (r.about ? `   ${r.about}` : ''));
}
/** Measures one sound and keeps the row. The first seconds of the world fade in: `from` is where to begin. */
function take(what, sound, from, more = {}) {
  const settled = from ? sound.map((c) => c.subarray(from * RATE)) : sound;
  const row = {
    what, loud: loudness(settled), phone: loudness(settled.map((c) => biquad(biquad(c, highpass(300)), highpass(300)))), peak: peak(sound),
    mean: Math.max(...sound.map((c) => Math.abs(mean(c)))), clicks: sound.map((c) => click(c)).reduce((a, b) => (a.worst > b.worst ? a : b)), ...more,
  };
  rows.push(row);
  if (rows.length === 1) console.log('                                             LUFS  0.4 s  0.05 s  phone   peak   mean     worst click          0.05 s against a tap');
  print(row);
  if (row.peak > MOST_PEAK) broken.push(`${what}: a peak of ${row.peak.toFixed(1)} dB`);
  if (row.most > MOST_VOICES) broken.push(`${what}: ${row.most} voices at once`);
  return row;
}
try {
  const page = await browser.newPage();
  await page.route('**/listen', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Listening</title>' }));
  page.on('pageerror', (e) => console.error(String(e)));
  await page.goto(`${base}/listen`);

  const all = await page.evaluate(render, { what: 'each', seconds: 0, rate: RATE, gap: GAP });
  const line = all.channels.map(floats);
  let tap;
  all.names.forEach((name, i) => {
    const sound = line.map((c) => c.slice(i * GAP * RATE, (i + 1) * GAP * RATE));
    if (name === 'tap') writeFileSync(join(folder, 'tap.wav'), wav(sound));
    const row = take(name, sound, 0);
    if (name === 'tap') tap = row.loud.moment;
  });
  const world = (row) => {
    if (row.loud.moment > tap - UNDER_TAP) broken.push(`${row.what}: only ${(tap - row.loud.moment).toFixed(1)} dB below a tap`);
    if (row.clicks.worst > (/town|fire/.test(row.about ?? row.what) ? CORNERS : CLICK)) broken.push(`${row.what}: a click of ${row.clicks.worst.toFixed(1)} at ${row.clicks.at.toFixed(2)} s`);
  };
  for (const [what, seconds] of LAYERS.filter(asked)) {
    const { channels, took } = await page.evaluate(render, { what, seconds, rate: RATE });
    const sound = channels.map(floats);
    writeFileSync(join(folder, `${what}.wav`), wav(sound));
    world(take(what, sound, 6, { work: took / seconds / 10 }));
  }
  for (const [what, seconds] of SCENES.filter(asked)) for (const taps of [false, true]) {
    const { channels, about, most } = await page.evaluate(render, { what, seconds, rate: RATE, taps });
    const sound = channels.map(floats);
    const name = taps ? `${what}-with-taps` : what;
    writeFileSync(join(folder, `${name}.wav`), wav(sound));
    const row = take(name, sound, 6, { most, about: taps ? '' : about });
    if (!taps) world(row);
  }
  if (asked(['busiest'])) {
    const { channels, most } = await page.evaluate(render, { what: 'busiest', seconds: 16, rate: RATE });
    const sound = channels.map(floats);
    writeFileSync(join(folder, 'busiest.wav'), wav(sound));
    take('busiest', sound, 4, { most });
  }

  if (names.length === 0) {
    // Is a click found at all? The wave breaks off by a hundredth and slides back.
    const [wind] = (await page.evaluate(render, { what: 'wind', seconds: 10, rate: RATE })).channels.map(floats);
    for (let i = 8 * RATE; i < wind.length; i++) wind[i] += 0.01 * Math.exp((8 * RATE - i) / 200);
    const planted = click(wind);
    console.log(`\nA break of 0.01 planted at 8 s in the wind: ${planted.worst.toFixed(1)} at ${planted.at.toFixed(2)} s`);

    const { loops, took } = await page.evaluate(render, { what: 'loops', seconds: 1, rate: RATE });
    console.log('\nLoops: the step over the seam against the usual step, and the loudness of the half second over it against the whole (dB)');
    for (const { name, rate, channels } of loops) {
      const x = floats(channels[0]);
      const n = x.length;
      let steps = 0;
      for (let i = 1; i < n; i++) steps += (x[i] - x[i - 1]) ** 2;
      const power = (from, count) => { let s = 0; for (let i = 0; i < count; i++) s += x[(from + i + n) % n] ** 2; return s / count; };
      // Twice round, so that the seam lies in the middle.
      const twice = new Float32Array(n * 2);
      twice.set(x); twice.set(x, n);
      const seam = click(twice.subarray(n - rate / 10, n + rate / 10), rate);
      const quarter = Math.round(rate / 4);
      console.log(`${name.padEnd(10)}${(n / rate).toFixed(2)} s  step ${(Math.abs(x[0] - x[n - 1]) / Math.sqrt(steps / n)).toFixed(2)}  sharpest corner within 0.1 s ${seam.worst.toFixed(1)}  ${db(power(-quarter, 2 * quarter) / power(0, n)).toFixed(1)} dB  ${(n * 4 / 1e6).toFixed(1)} MB`);
    }
    console.log(`Made on the main thread in ${took.toFixed(0)} ms (the murmur aside: it is worked out off it).\n\n${folder}`);
  }
  console.log(broken.length ? `\nBROKEN RULES\n${broken.join('\n')}` : '\nAll rules hold.');
  if (broken.length) process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
