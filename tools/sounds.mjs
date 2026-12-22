// Renders the world's sounds to WAV files and measures them, because no test can
// listen: `pnpm sounds <folder>`. Each layer alone at its full level, the thunder,
// three scenes of real villages through the game's own mix (src/world-mix.ts), and
// a tap to hold them against. Runs the game's own code in Playwright's WebKit
// (Safari's audio engine), offline, so a minute of sound takes seconds.
//
// Per file: loudness (LUFS, ITU-R BS.1770: whole, the loudest 0.4 s, and the loudest
// 0.05 s, as short as a tap), the whole through a phone's small speaker (nothing
// below 300 Hz), the highest peak, the
// mean (should be 0), and the worst click: how far the sharpest corner of the wave
// stands out of the 20 ms round it. Noise has about 5, the buzz of the town's voices 8;
// a break of a hundredth in the loudest wind, planted at the end to test this, 9 and more.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { webkit } from '@playwright/test';
import { createServer } from 'vite';

const RATE = 48000;
const folder = resolve(process.argv.slice(2).find((a) => a !== '--') ?? 'test-results/sounds');
mkdirSync(folder, { recursive: true });

// ---- In the page: the game's own code ---------------------------------------------

/** Runs in the page. `what` is a layer, 'thunder', a scene or 'tap'; returns the two channels, 32-bit, as base64. */
async function render({ what, seconds, rate }) {
  const { WorldSounds } = await import('/src/world-sounds.ts');
  const { LAYERS, emptyMix, worldMix } = await import('/src/world-mix.ts');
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

  if (what === 'tap') {
    // The game's own way to a tap, on a context that writes instead of sounding.
    let made;
    globalThis.AudioContext = class extends OfflineAudioContext {
      constructor() { super(2, seconds * rate, rate); made = this; }
    };
    const { createAudio } = await import('/src/audio.ts');
    const audio = createAudio();
    audio.unlock();
    audio.play('tap');
    const out = await made.startRendering();
    return { channels: pack([out.getChannelData(0), out.getChannelData(1)]) };
  }

  const ctx = new OfflineAudioContext(2, seconds * rate, rate);
  const world = new WorldSounds(ctx, ctx.destination, random);
  if (what === 'loops') {
    const began = performance.now();
    world.loops();
    const took = performance.now() - began;
    await world.prepare();
    return { took, loops: Object.entries(world.loops()).map(([name, b]) => ({ name, rate: b.sampleRate, channels: pack([b.getChannelData(0)]) })) };
  }

  await world.prepare();
  let mixAt;
  let about = '';
  if (LAYERS.includes(what) || what === 'thunder') {
    const mix = { ...emptyMix(), gale: 0.6, downpour: 0.8 };
    if (what === 'wind') mix.gale = 0.85;
    if (what !== 'thunder') mix.level[what] = 1;
    mixAt = (t) => {
      if (what === 'thunder') mix.strikes = Math.floor((t + 8) / 9);
      return mix;
    };
  } else {
    const { deserialize } = await import('/src/sim/save.ts');
    const { newGame, townHall } = await import('/src/sim/state.ts');
    const { coastAt } = await import('/src/sim/coast.ts');
    const { emptySky, seasonAt, skyAt } = await import('/src/sim/weather.ts');
    const { MAP_H } = await import('/src/sim/defs.ts');
    const saved = async (name) => deserialize(await (await fetch(`/tests/fixtures/${name}.json`)).json());
    const middle = (s) => { const h = townHall(s); return { x: h.x + 1.5, z: h.y + 1.5 }; };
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
    }[what];
    const { s, view, fits } = await scene();
    const sky = emptySky();
    const from = s.time;
    const good = (time) => { s.time = time; skyAt(s, sky); return fits(sky, seasonAt(s)); };
    let start = Math.ceil(from);
    while (!(good(start) && good(start + seconds / 2) && good(start + seconds))) if ((start += 5) > from + 4e6) throw new Error(`no such hour for ${what}`);
    const mix = emptyMix();
    let strikes = 0;
    let next = 3;
    mixAt = (t) => {
      s.time = start + t;
      skyAt(s, sky);
      // As often as the sky flashes (src/render/sky.ts).
      if (sky.storm > 0.5 && t > next) { strikes++; next = t + 5 + random() * 11; }
      return worldMix(s, view, strikes, mix);
    };
    const first = mixAt(0);
    about = Object.entries(first.level).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ');
  }
  let most = 0;
  for (let t = 0; t < seconds; t += 0.25) {
    world.update(t, mixAt(t));
    most = Math.max(most, world.heard);
  }
  const began = performance.now();
  const out = await ctx.startRendering();
  return { channels: pack([out.getChannelData(0), out.getChannelData(1)]), about, most, took: performance.now() - began };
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

const PARTS = [
  ['tap', 1], ['sea', 40], ['wind', 40], ['rain', 30], ['thunder', 30], ['birds', 40], ['crickets', 30], ['town', 30],
  ['morning-by-the-bay', 45], ['rainy-night-in-the-town', 45], ['windy-noon-in-the-hills', 45],
];

const server = await createServer({ configFile: false, root: resolve(import.meta.dirname, '..'), logLevel: 'error', optimizeDeps: { noDiscovery: true }, server: { port: 0, host: '127.0.0.1' } });
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await webkit.launch();
const rows = [];
let tap;
try {
  const page = await browser.newPage();
  await page.route('**/listen', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Listening</title>' }));
  page.on('pageerror', (e) => console.error(String(e)));
  await page.goto(`${base}/listen`);

  for (const [what, seconds] of PARTS) {
    const { channels, about, most, took } = await page.evaluate(render, { what, seconds, rate: RATE });
    const sound = channels.map(floats);
    writeFileSync(join(folder, `${what}.wav`), wav(sound));
    // The first seconds fade in: measured from there on.
    const settled = what === 'tap' ? sound : sound.map((c) => c.subarray(6 * RATE));
    const loud = loudness(settled);
    const phone = loudness(settled.map((c) => biquad(biquad(c, highpass(300)), highpass(300))));
    const clicks = sound.map((c) => click(c)).reduce((a, b) => (a.worst > b.worst ? a : b));
    if (what === 'tap') tap = { sound, peak: peak(sound), ...loud };
    rows.push({ what, loud, phone, peak: peak(sound), mean: Math.max(...sound.map((c) => Math.abs(mean(c)))), clicks, about, most, took, seconds });
    if (what.includes('-')) {
      // Once more with a tap every three seconds, to hear one against the other.
      for (let t = 8; t < seconds - 1; t += 3) tap.sound.forEach((c, i) => { for (let k = 0; k < c.length; k++) sound[i][t * RATE + k] += c[k]; });
      writeFileSync(join(folder, `${what}-with-taps.wav`), wav(sound));
    }
  }

  const f = (v) => v.toFixed(1).padStart(7);
  console.log('                               LUFS  0.4 s  0.05 s  phone   peak   mean     worst click');
  for (const r of rows) {
    console.log(`${r.what.padEnd(28)}${f(r.loud.whole)}${f(r.loud.most)}${f(r.loud.moment)}${f(r.phone.whole)}${f(r.peak)}  ${r.mean.toExponential(0)}  ${f(r.clicks.worst)} at ${r.clicks.at.toFixed(2)} s`
      + (r.took ? `   ${(r.took / r.seconds / 10).toFixed(2)}% of one core` : '') + (r.about ? `   ${r.about}` : ''));
  }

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
} finally {
  await browser.close();
  await server.close();
}
