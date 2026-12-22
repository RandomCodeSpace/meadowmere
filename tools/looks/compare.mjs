// Proves that a change which should not be seen is not seen: takes the same eight
// pictures of a grown village from two builds of the game and compares them point by
// point. `pnpm looks <before> [<after>]`, each one of
//   - a commit, branch or tag: built from git in a folder of its own,
//   - `.` (the default for <after>): the files as they are here now,
//   - a folder with a finished build (its index.html).
// `--out <folder>` is where the pages go (test-results/looks), `--save <file>` another village.
// Prints how much differs in each picture, writes index.html with before, after and the
// difference, and ends with code 1 when anything does. Under a minute, one browser.
//
// The pictures stand still: the same save, hour, weather and throws of the dice in both, and
// nothing moves. So this does not see what goes wrong only while something moves (a marker
// that stays behind, a jerk), nor the interface: only the canvas is compared. When the rules
// changed between the two, the village itself may look different, and that shows here too.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer as createHttp } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { devices, webkit } from '@playwright/test';
import { createServer } from 'vite';

const ROOT = resolve(import.meta.dirname, '../..');
/** A point counts as different when one of its colours is off by more than this (of 255): less, nobody can see. */
const SEEN = 2;

const sides = [];
let out = join(ROOT, 'test-results/looks');
let save = join(ROOT, 'tests/fixtures/before-four-resources-attentive-8h.json');
const args = process.argv.slice(2).filter((a) => a !== '--');
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') out = resolve(args[++i]);
  else if (args[i] === '--save') save = resolve(args[++i]);
  else sides.push(args[i]);
}
if (sides.length === 1) sides.push('.');
if (sides.length !== 2) {
  console.error('pnpm looks <before> [<after>] [--out <folder>] [--save <file>]: each a commit, a branch, "." or a built folder');
  process.exit(2);
}

const began = performance.now();
const took = () => `${((performance.now() - began) / 1000).toFixed(0)} s`;
const temp = mkdtempSync(join(tmpdir(), 'meadowmere-looks-'));
const git = (...a) => execFileSync('git', a, { cwd: ROOT, maxBuffer: 1 << 30 });

// ---- The two builds --------------------------------------------------------------------

/** A folder with the finished game of one side, and what to call it. */
function built(side, name) {
  if (side !== '.' && existsSync(join(side, 'index.html')) && !existsSync(join(side, 'package.json'))) return { dir: resolve(side), title: side };
  const dir = join(temp, name);
  let from = ROOT;
  let title = 'the files as they are now';
  if (side !== '.') {
    const commit = git('rev-list', '-1', '--ignore-missing', side, '--').toString().trim();
    if (!commit) throw new Error(`${side} is no commit here, and no folder with a finished build`);
    title = git('log', '-1', '--format=%h %s', commit).toString().trim();
    from = join(temp, `${name}-source`);
    mkdirSync(from);
    execFileSync('tar', ['-x', '-C', from], { input: git('archive', commit), maxBuffer: 1 << 30 });
    symlinkSync(join(ROOT, 'node_modules'), join(from, 'node_modules'));
    if (readFileSync(join(from, 'pnpm-lock.yaml'), 'utf8') !== readFileSync(join(ROOT, 'pnpm-lock.yaml'), 'utf8')) {
      console.warn(`${side} was made with other packages than those installed here`);
    }
  }
  execFileSync(join(ROOT, 'node_modules/.bin/vite'), ['build', '--outDir', dir, '--emptyOutDir', '--logLevel', 'error'], { cwd: from, stdio: ['ignore', 'ignore', 'inherit'] });
  return { dir, title };
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };

function serve(dir) {
  const server = createHttp((request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    const file = resolve(dir, `.${path.endsWith('/') ? `${path}index.html` : path}`);
    try {
      if (!file.startsWith(dir + sep)) throw new Error('outside');
      const body = readFileSync(file);
      response.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

// ---- What is looked at -------------------------------------------------------------------

/** Eight pictures: when, and from where. The moments are found with the rules as they are here. */
async function views(village) {
  const vite = await createServer({ configFile: false, root: ROOT, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, ws: false }, optimizeDeps: { noDiscovery: true } });
  try {
    const { deserialize } = await vite.ssrLoadModule('/src/sim/save.ts');
    const { townHall } = await vite.ssrLoadModule('/src/sim/state.ts');
    const { emptySky, skyAt } = await vite.ssrLoadModule('/src/sim/weather.ts');
    const { seaFog } = await vite.ssrLoadModule('/src/sim/vista.ts');
    const { coastAt } = await vite.ssrLoadModule('/src/sim/coast.ts');
    const { MAP_H } = await vite.ssrLoadModule('/src/sim/defs.ts');
    const state = deserialize(village);
    if (!state) throw new Error('the village cannot be read');
    const sky = emptySky();
    const from = Math.ceil(state.time);
    const when = (name, fits) => {
      for (state.time = from; state.time < from + 2e6; state.time += 10) if (fits(skyAt(state, sky))) return state.time;
      throw new Error(`no moment for ${name}`);
    };
    const hall = townHall(state);
    const home = { x: hall.x + 1.5, z: hall.y + 1.5 };
    const shore = { x: Math.min(coastAt(state, MAP_H / 2), 99) - 3, z: MAP_H / 2 };
    const fair = (s) => s.kind === 'clear' && s.cloud < 0.2 && s.mist === 0;
    const noon = when('day', (s) => fair(s) && s.day > 0.42 && s.day < 0.5);
    return [
      { name: 'day, near', time: noon, ...home, span: 8 },
      { name: 'day', time: noon, ...home, span: 18 },
      { name: 'evening, the mountains', time: when('evening', (s) => fair(s) && s.day > 0.73 && s.day < 0.76), x: home.x, z: 3, span: 24 },
      { name: 'night', time: when('night', (s) => fair(s) && s.day > 0.88 && s.day < 0.95), ...home, span: 14 },
      { name: 'rain', time: when('rain', (s) => s.rain > 0.95 && s.day > 0.4 && s.day < 0.6), ...home, span: 16 },
      { name: 'snow', time: when('snow', (s) => s.snow > 0.75 && s.day > 0.4 && s.day < 0.6), ...home, span: 18 },
      { name: 'fog, the sea', time: when('fog', () => seaFog(state) > 0.95), ...shore, span: 24 },
      { name: 'day, from high up', time: noon, world: true },
    ];
  } finally {
    await vite.close();
  }
}

/** Runs in the page: puts the village as it was saved into each hour, and draws it standing still. */
function look({ village, list }) {
  const game = window.meadowmere;
  const { renderer } = game;
  game.setPaused(true);
  renderer.finishLightening();
  if (!game.loadSave(village)) throw new Error('this build cannot read the village');
  // Of two surfaces at one depth the one drawn first shows, and three.js draws in the order things were made: that hangs on
  // which models arrived first. So both builds draw what is solid in an order of its own, by shape and place.
  const place = (o) => (o.instanceMatrix ? [o.count, o.instanceMatrix.array[12], o.instanceMatrix.array[14]] : [1, o.position.x, o.position.z]);
  // The shape is what a mesh draws, which may be a stretch of a geometry it shares (src/render/shared.ts).
  const shape = (o) => {
    o.onBeforeRender();
    const { start, count } = o.geometry.drawRange;
    o.onAfterRender();
    return Math.min(count, o.geometry.getAttribute('position').count - start);
  };
  const key = (item) => item.object.looksKey ??= [shape(item.object), ...place(item.object)];
  renderer.renderer.setOpaqueSort((a, b) => {
    if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
    if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
    const [p, q] = [key(a), key(b)];
    for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return p[i] - q[i];
    return a.id - b.id;
  });
  // The raindrops were thrown when the game started, and three.js throws the same dice for the number of every object it
  // makes: one more object, and all drops would lie elsewhere.
  const drops = renderer.rain?.mesh?.geometry.getAttribute('drop');
  if (drops) {
    window.sameDice();
    for (let i = 0; i < drops.array.length; i++) drops.array[i] = Math.random();
    drops.needsUpdate = true;
  }
  const canvas = document.getElementById('game');
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  const brush = copy.getContext('2d');
  const { state } = game;
  const shots = [];
  for (const { time, x, z, span, world } of list) {
    // What ripens or waits stays as far along as it was saved.
    const on = time - state.time;
    state.time = time;
    state.localClock = null;
    for (const b of state.buildings) {
      if (b.crop) b.crop.plantedAt += on;
      if (b.batchStart > 0) b.batchStart += on;
    }
    for (const visitor of [state.merchant, state.caravan]) for (const at of ['leavesAt', 'nextAt']) if (visitor?.[at] > 0) visitor[at] += on;
    renderer.world = !!world;
    if (world) renderer.worldView(renderer.view);
    else Object.assign(renderer.view, { x, z, span });
    renderer.applyView();
    window.sameDice();
    renderer.scene.traverse((o) => { o.looksKey = undefined; });
    renderer.renderSteady(state, 100);
    // In the same breath, before the browser lets the picture go.
    brush.drawImage(canvas, 0, 0);
    shots.push({ url: copy.toDataURL('image/png'), sky: renderer.sky?.kind ?? '?' });
  }
  return shots;
}

/** Eight pictures of one build. */
async function shoot(browser, dir, village, list) {
  const server = await serve(dir);
  const context = await browser.newContext({ ...devices['iPhone 17 landscape'], deviceScaleFactor: 2, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error(String(e)));
    await page.addInitScript((saved) => {
      // The same throws of the dice in both builds, from the first on, and again for each picture.
      let seed = 1;
      window.sameDice = () => { seed = 1; };
      Math.random = () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      // And no time goes by: in the frames until all is loaded clouds and gusts would drift, each time a little otherwise.
      const frame = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (then) => frame(() => then(0));
      performance.now = () => 0;
      localStorage.setItem('meadowmere.save.v1', JSON.stringify({ ...saved, savedAt: 0 }));
    }, village);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.locator('#loading').waitFor({ state: 'detached', timeout: 60_000 });
    // Once to ask for every model these pictures need, then again when all are there.
    await page.evaluate(look, { village, list });
    await page.waitForLoadState('networkidle');
    await page.waitForFunction(() => {
      const { version } = window.meadowmere.renderer.models;
      const settled = window.lastVersion === version;
      window.lastVersion = version;
      return settled;
    }, undefined, { polling: 400 });
    return await page.evaluate(look, { village, list });
  } finally {
    await context.close();
    server.close();
  }
}

/** Runs in an empty page: how much two pictures differ, and a picture of where: grey what is the same, the brighter the further off. */
async function differ({ before, after, seen }) {
  const pixels = async (url) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const brush = canvas.getContext('2d', { willReadFrequently: true });
    brush.drawImage(image, 0, 0);
    return { canvas, brush, image: brush.getImageData(0, 0, image.width, image.height) };
  };
  const [a, b] = [await pixels(before), await pixels(after)];
  if (a.image.width !== b.image.width || a.image.height !== b.image.height) throw new Error('the two pictures are not of one size');
  const p = a.image.data;
  const q = b.image.data;
  const map = a.brush.createImageData(a.image.width, a.image.height);
  let points = 0;
  let any = 0;
  let sum = 0;
  let most = 0;
  for (let i = 0; i < p.length; i += 4) {
    const off = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2]));
    if (off > 0) any++;
    if (off > seen) points++;
    if (off > most) most = off;
    sum += off;
    const grey = 24 + (p[i] + p[i + 1] + p[i + 2]) / 12;
    const hot = off > seen ? Math.min(1, 0.35 + off / 60) : 0;
    map.data[i] = grey + (255 - grey) * hot;
    map.data[i + 1] = grey * (1 - hot) + 150 * hot * Math.min(1, off / 90);
    map.data[i + 2] = grey * (1 - hot);
    map.data[i + 3] = 255;
  }
  a.brush.putImageData(map, 0, 0);
  const all = p.length / 4;
  return { points, any: any / all, share: points / all, mean: sum / all, most, url: a.canvas.toDataURL('image/png') };
}

// ---- The run -------------------------------------------------------------------------------

const escape = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const percent = (v) => (v === 0 ? '0' : v < 0.0001 ? '< 0.01%' : `${(v * 100).toFixed(2)}%`);

let different = 0;
try {
  const village = JSON.parse(readFileSync(save, 'utf8'));
  const list = await views(village);
  const [before, after] = [built(sides[0], 'before'), built(sides[1], 'after')];
  console.log(`before  ${before.title}\nafter   ${after.title}\nboth built after ${took()}\n`);
  const browser = await webkit.launch();
  try {
    const first = await shoot(browser, before.dir, village, list);
    const second = await shoot(browser, after.dir, village, list);
    const judge = await browser.newPage();
    mkdirSync(out, { recursive: true });
    const cards = [];
    console.log(`${'picture'.padEnd(26)}different    furthest off   mean      weather`);
    for (let i = 0; i < list.length; i++) {
      const d = await judge.evaluate(differ, { before: first[i].url, after: second[i].url, seen: SEEN });
      if (d.points > 0) different++;
      const files = ['before', 'after', 'difference'].map((what, k) => {
        const file = `${i + 1}-${what}.png`;
        writeFileSync(join(out, file), Buffer.from([first[i].url, second[i].url, d.url][k].split(',')[1], 'base64'));
        return `<figure><img src="${file}" alt=""><figcaption>${what}</figcaption></figure>`;
      });
      const sky = first[i].sky === second[i].sky ? first[i].sky : `${first[i].sky} / ${second[i].sky}`;
      console.log(`${list[i].name.padEnd(26)}${percent(d.share).padStart(9)}${String(d.most).padStart(12)} of 255${d.mean.toFixed(3).padStart(9)}    ${sky}`);
      cards.push(`<section><h2>${escape(list[i].name)} <small>${d.points ? `${percent(d.share)} of the points differ, by at most ${d.most} of 255, ${d.mean.toFixed(2)} on average` : 'the same'}</small></h2><div>${files.join('')}</div></section>`);
    }
    writeFileSync(join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Looks compared</title>
<style>body{margin:16px;background:#f6f1e0;color:#3d3520;font:15px system-ui}h1{font-size:20px}h2{margin:20px 0 6px;font-size:16px}small{font-weight:400}div{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}figure{margin:0}img{width:100%;border-radius:4px}</style>
<h1>${different ? `${different} of ${list.length} pictures differ` : 'Nothing to be seen has changed'}</h1><p>before: ${escape(before.title)}<br>after: ${escape(after.title)}</p>
${cards.join('\n')}
`);
  } finally {
    await browser.close();
  }
  console.log(`\n${different ? `${different} of ${list.length} pictures differ` : 'nothing to be seen has changed'} (${took()})\n${join(out, 'index.html')}`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
process.exitCode = different ? 1 : 0;
