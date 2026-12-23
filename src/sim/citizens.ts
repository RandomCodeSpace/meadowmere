// Villagers: little walkers that leave home, visit somewhere in the village,
// and come back. They make the village feel alive; the economy does not depend
// on where they are standing.

import {
  BASE_KIND, BUILDINGS, CANAL_DIG_SECONDS, CANAL_MAX_WORKERS, FESTIVAL_SQUARE, GREAT_WORK_KINDS, LANDMARK_KINDS, LANDMARK_VISITS, LANDMARK_WORKERS, MAP_H, MAP_W,
  NIGHT_OUTING_CHANCE, OUT_PER_HOME, CLOTH_SHADES, STAY_SECONDS, WORK_SECONDS, type BuildingKind, type LandmarkKind,
} from './defs';
import { festivalOn } from './festivals';
import { isGreatWork, placeOfWork, workGoesOn } from './greatworks';
import { FINISHED, landmarkSite, landmarkStep, wayOut, type LandmarkSite } from './landmarks';
import { findPath, isRoad, isWalkable, throughWoods, type Rect } from './path';
import {
  centreOf, floodCanals, payRaised, hasAdjacentWater, hash2, inBounds, random as draw, tileIndex, townHall,
  type Building, type Citizen, type GameState,
} from './state';
import { isChild } from './variants';
import { isNight, timeOfDay } from './weather';

const SPEED_GRASS = 1.1;
const SPEED_ROAD = 1.6;
/** Path searches allowed per simulation step, so a crowd never stalls a frame. */
const PATHS_PER_STEP = 6;

/**
 * Where villagers have something to do, by the first kind of the family: they
 * stay a while to work, fish, sit or play (src/render/poses.ts draws it).
 */
export const BUSY: ReadonlySet<BuildingKind> = new Set<BuildingKind>([
  'field', 'garden', 'workshop', 'sawmill', 'woodcutter_lodge', 'stonecutter_yard', 'quarry', 'mine',
  'jetty', 'fishing_dock', 'boathouse', 'bench', 'fountain', 'bandstand', 'statue', 'maypole',
]);
/** Where they only call in, look about and go on. */
const CALLS: ReadonlySet<BuildingKind> = new Set<BuildingKind>([
  'townhall', 'well', 'market', 'barn', 'windmill', 'tavern', 'cottage', 'coop', 'sheep_pen', 'cow_pen', 'bakery', 'school', 'chapel', 'clock_tower',
  'tower_of_light', 'sky_lift',
]);
export const isBusyPlace = (kind: BuildingKind): boolean => BUSY.has(BASE_KIND[kind]);
export const VISITABLE: ReadonlySet<BuildingKind> = new Set((Object.keys(BUILDINGS) as BuildingKind[]).filter((kind) => isBusyPlace(kind) || CALLS.has(BASE_KIND[kind])));

let budget = 0;

/** Villagers roll dice of their own, so that where they walk never changes what trade or the orders bring. Not saved. */
const dice = new WeakMap<GameState, { rng: number }>();
function random(state: GameState): number {
  let own = dice.get(state);
  if (!own) dice.set(state, own = { rng: state.seed ^ Math.floor(state.time) });
  return draw(own);
}

function rectOf(b: Building): Rect {
  const def = BUILDINGS[b.kind];
  return { x: b.x, y: b.y, w: def.w, h: def.h };
}

/** A free tile beside the building, preferring the side its door faces (+y). -1 if walled in. */
export function doorTile(state: GameState, b: Building): number {
  const def = BUILDINGS[b.kind];
  const mid = Math.floor(def.w / 2);
  const bx = b.x;
  const by = b.y;
  const bw = def.w;
  const bh = def.h;
  for (let i = 0; i < bw; i++) {
    const x = bx + ((mid + i) % bw);
    const y = by + bh;
    if (isWalkable(state, x, y)) return tileIndex(x, y);
  }
  for (let j = bh - 1; j >= 0; j--) {
    const x = bx + bw;
    const y = by + j;
    if (isWalkable(state, x, y)) return tileIndex(x, y);
  }
  for (let i = 0; i < bw; i++) {
    const x = bx + i;
    const y = by - 1;
    if (isWalkable(state, x, y)) return tileIndex(x, y);
  }
  for (let j = 0; j < bh; j++) {
    const x = bx - 1;
    const y = by + j;
    if (isWalkable(state, x, y)) return tileIndex(x, y);
  }
  return -1;
}

function makeCitizen(state: GameState, home: number, x: number, y: number): Citizen {
  return {
    id: state.nextId++, home, x, y, px: x, py: y, dirX: 0, dirY: 1,
    path: [], pi: 0, state: 'home', timer: 0, dest: 0,
    tint: Math.floor(draw(state) * CLOTH_SHADES), hidden: true, walking: false,
  };
}

export function spawnCitizen(state: GameState, home: Building): Citizen {
  const centre = centreOf(home);
  const c = makeCitizen(state, home.id, centre.x, centre.y);
  c.timer = 1 + draw(state) * 8;
  state.citizens.push(c);
  return c;
}

/** Releases any planned canal tile assigned to `c`. */
function releaseDig(state: GameState, c: Citizen): void {
  if (c.digTile === undefined) return;
  const canal = state.canals.get(c.digTile);
  if (canal && canal.worker === c.id) canal.worker = 0;
  c.digTile = undefined;
}

/** Removes one villager living in `homeId`. */
export function removeCitizenOf(state: GameState, homeId: number): void {
  const i = state.citizens.findIndex((c) => c.home === homeId);
  if (i >= 0) {
    releaseDig(state, state.citizens[i]!);
    state.citizens.splice(i, 1);
  }
}

export function stressWalkerCount(state: GameState): number {
  let n = 0;
  for (const c of state.citizens) if (c.home === 0) n++;
  return n;
}

/** Sets how many extra wanderers roam the map (performance test). */
export function setStressWalkers(state: GameState, count: number): void {
  let have = stressWalkerCount(state);
  if (have > count) {
    let kept = 0;
    state.citizens = state.citizens.filter((c) => c.home !== 0 || kept++ < count);
    return;
  }
  let attempts = 0;
  while (have < count && attempts++ < count * 40) {
    const x = Math.floor(MAP_W / 2 + (random(state) - 0.5) * 30);
    const y = Math.floor(MAP_H / 2 + (random(state) - 0.5) * 30);
    if (!isWalkable(state, x, y)) continue;
    const c = makeCitizen(state, 0, x + 0.5, y + 0.5);
    c.state = 'visiting';
    c.hidden = false;
    c.timer = random(state) * 3;
    state.citizens.push(c);
    have++;
  }
}

function sendHome(state: GameState, c: Citizen): void {
  releaseDig(state, c);
  leaveSite(c);
  c.woods = false;
  const home = state.byId.get(c.home);
  if (home) {
    const centre = centreOf(home);
    c.x = c.px = centre.x;
    c.y = c.py = centre.y;
  }
  c.state = 'home';
  c.hidden = true;
  c.walking = false;
  c.path = [];
  c.pi = 0;
  c.timer = 4 + random(state) * 10;
}

function leaveSite(c: Citizen): void {
  c.site = c.way = undefined;
  c.working = false;
}

function relocateWalker(state: GameState, c: Citizen): void {
  for (let i = 0; i < 30; i++) {
    const x = Math.floor(c.x + (random(state) - 0.5) * 8);
    const y = Math.floor(c.y + (random(state) - 0.5) * 8);
    if (isWalkable(state, x, y)) {
      c.x = c.px = x + 0.5;
      c.y = c.py = y + 0.5;
      break;
    }
  }
  c.state = 'visiting';
  c.walking = false;
  c.path = [];
  c.pi = 0;
  c.timer = 0.5 + random(state) * 2;
}

function setPath(c: Citizen, path: number[], state: Citizen['state']): void {
  c.path = path;
  c.pi = 0;
  c.state = state;
  c.walking = true;
  c.hidden = false;
  c.working = false;
}

/** Only check when leaving home. Residents already outside can still take a digging job. */
function canGoOut(state: GameState, home: number): boolean {
  let out = 0;
  for (const c of state.citizens) {
    if (c.home === home && !c.hidden && ++out >= OUT_PER_HOME) return false;
  }
  return true;
}

/** A free tile in the square round the town hall, where a festival is, or null. */
function squareSpot(state: GameState, hall: Building): Rect | null {
  const { w, h } = BUILDINGS[hall.kind];
  for (let i = 0; i < 8; i++) {
    const x = hall.x - FESTIVAL_SQUARE + Math.floor(random(state) * (w + 2 * FESTIVAL_SQUARE));
    const y = hall.y - FESTIVAL_SQUARE + Math.floor(random(state) * (h + 2 * FESTIVAL_SQUARE));
    if (isWalkable(state, x, y)) return { x, y, w: 1, h: 1 };
  }
  return null;
}

function startTrip(state: GameState, c: Citizen): void {
  if (budget <= 0) {
    c.timer = 0.2 + random(state) * 0.6;
    return;
  }
  const home = state.byId.get(c.home);
  if (!home || state.places.length === 0 || !canGoOut(state, c.home)) {
    c.timer = 5;
    return;
  }
  // During a festival everybody goes to the square.
  const hall = festivalOn(state) ? townHall(state) : undefined;
  const spot = hall ? squareSpot(state, hall) : null;
  if (!spot && visitLandmark(state, c, home)) return;
  let destId = spot ? hall!.id : 0;
  // Of three places they think of, one with something to do, and of those the nearest.
  let least = Infinity;
  for (let i = 0; i < 3 && !spot; i++) {
    const id = state.places[Math.floor(random(state) * state.places.length)]!;
    const b = state.byId.get(id);
    if (!b) continue;
    const cost = Math.abs(b.x - home.x) + Math.abs(b.y - home.y) + (isBusyPlace(b.kind) ? 0 : MAP_W);
    if (cost < least) { least = cost; destId = id; }
  }
  const dest = state.byId.get(destId);
  const door = doorTile(state, home);
  if (!dest || dest === home || door < 0) {
    c.timer = 2 + random(state) * 4;
    return;
  }
  budget--;
  const dx = door % MAP_W;
  const dy = (door / MAP_W) | 0;
  const path = findPath(state, dx, dy, spot ?? rectOf(dest));
  if (!path) {
    c.timer = 3 + random(state) * 4;
    return;
  }
  c.x = c.px = dx + 0.5;
  c.y = c.py = dy + 0.5;
  c.dest = destId;
  setPath(c, path, 'going');
}

function headHome(state: GameState, c: Citizen): void {
  const home = state.byId.get(c.home);
  if (!home) return;
  if (budget <= 0) {
    c.timer = 0.2 + random(state) * 0.4;
    return;
  }
  budget--;
  const path = findPath(state, Math.floor(c.x), Math.floor(c.y), rectOf(home), undefined, c.woods);
  if (!path) sendHome(state, c);
  else setPath(c, path, 'returning');
}

function wander(state: GameState, c: Citizen): void {
  if (budget <= 0) {
    c.timer = 0.2 + random(state) * 0.6;
    return;
  }
  const tx = Math.floor(c.x + (random(state) - 0.5) * 18);
  const ty = Math.floor(c.y + (random(state) - 0.5) * 18);
  if (!isWalkable(state, tx, ty)) {
    c.timer = 0.3;
    return;
  }
  budget--;
  const path = findPath(state, Math.floor(c.x), Math.floor(c.y), { x: tx, y: ty, w: 1, h: 1 }, 800);
  if (!path || path.length === 0) c.timer = 0.5 + random(state);
  else setPath(c, path, 'going');
}

/** Where a villager can walk: on open ground and paths, and on the way to a landmark and back between wild trees too. */
const mayStand = (state: GameState, c: Citizen, x: number, y: number): boolean => (c.woods ? throughWoods : isWalkable)(state, x, y);

type Progress = 'moving' | 'arrived' | 'blocked';

function advance(state: GameState, c: Citizen, dt: number): Progress {
  const speed = isRoad(state, Math.floor(c.x), Math.floor(c.y)) ? SPEED_ROAD : SPEED_GRASS;
  let left = speed * dt;
  while (left > 0 && c.pi < c.path.length) {
    const tile = c.path[c.pi]!;
    const tileX = tile % MAP_W;
    const tileY = (tile / MAP_W) | 0;
    const dx = tileX + 0.5 - c.x;
    const dy = tileY + 0.5 - c.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-6) {
      c.pi++;
      continue;
    }
    // Something may have been built on the route since it was planned.
    if (!mayStand(state, c, tileX, tileY)) return 'blocked';
    c.dirX = dx / dist;
    c.dirY = dy / dist;
    if (dist <= left) {
      c.x = tileX + 0.5;
      c.y = tileY + 0.5;
      left -= dist;
      c.pi++;
    } else {
      c.x += c.dirX * left;
      c.y += c.dirY * left;
      left = 0;
    }
  }
  return c.pi >= c.path.length ? 'arrived' : 'moving';
}

function reroute(state: GameState, c: Citizen): void {
  if (c.digTile !== undefined) {
    const canal = state.canals.get(c.digTile);
    if (canal && canal.phase === 'planned' && budget > 0) {
      budget--;
      const tx = c.digTile % MAP_W;
      const ty = (c.digTile / MAP_W) | 0;
      const path = findPath(state, Math.floor(c.x), Math.floor(c.y), { x: tx, y: ty, w: 1, h: 1 });
      if (path) {
        setPath(c, path, 'going');
        return;
      }
    }
    releaseDig(state, c);
  }
  if (c.site !== undefined) {
    if (c.way !== undefined && budget > 0) {
      budget--;
      const path = findPath(state, Math.floor(c.x), Math.floor(c.y), tileRect(c.way), undefined, true);
      if (path) {
        setPath(c, path, 'going');
        return;
      }
    }
    leaveSite(c);
    c.state = 'returning';
  }
  const target = state.byId.get(c.state === 'returning' ? c.home : c.dest);
  if (target && budget > 0) {
    budget--;
    const path = findPath(state, Math.floor(c.x), Math.floor(c.y), rectOf(target), undefined, c.woods);
    if (path) {
      setPath(c, path, c.state);
      return;
    }
  }
  if (c.home === 0) relocateWalker(state, c);
  else sendHome(state, c);
}

/** Seconds a villager pauses and faces the camera after being tapped. */
export const GREET_SECONDS = 2.5;

/** Unit direction pointing from the map toward the fixed isometric camera. */
const CAMERA_DIR = Math.SQRT1_2;

/** Stops a visible villager briefly so they turn toward the camera and wave hello. */
export function greetCitizen(state: GameState, id: number): Citizen | null {
  const c = state.citizens.find((x) => x.id === id);
  if (!c || c.hidden) return null;
  c.greetTimer = GREET_SECONDS;
  c.walking = false;
  c.dirX = CAMERA_DIR;
  c.dirY = CAMERA_DIR;
  return c;
}

/** Points a villager standing next to tile index `tile` towards its middle. */
function faceTile(c: Citizen, tile: number): void {
  const tx = (tile % MAP_W) + 0.5;
  const ty = ((tile / MAP_W) | 0) + 0.5;
  const dx = tx - c.x;
  const dy = ty - c.y;
  const len = Math.hypot(dx, dy);
  if (len > 1e-6) {
    c.dirX = dx / len;
    c.dirY = dy / len;
  }
}

/** Priority for which planned canal tile to dig first: touching water, then touching dug ditch, then lowest index. */
function digPriority(state: GameState, i: number): number {
  const x = i % MAP_W;
  const y = (i / MAP_W) | 0;
  if (hasAdjacentWater(state, x, y)) return 0;
  const dirs: [number, number][] = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (const [dx, dy] of dirs) {
    const nx = x + dx;
    const ny = y + dy;
    if (inBounds(nx, ny) && state.canals.get(tileIndex(nx, ny))?.phase === 'dug') return 1;
  }
  return 2;
}

/** Finishes digging a planned canal tile, awarding XP and flooding connected ditches. */
export function finishDig(state: GameState, i: number): void {
  const canal = state.canals.get(i);
  if (!canal || canal.phase !== 'planned') return;
  canal.phase = 'dug';
  canal.progress = CANAL_DIG_SECONDS;
  canal.worker = 0;
  let dug = 0;
  for (const c of state.canals.values()) if (c.phase !== 'planned') dug++;
  payRaised(state, 'canal', dug);
  state.rev++;
  state.waterRev++;
  floodCanals(state);
}

/** A grown villager with nothing to do: one already out visiting before one at home. `from`: whom to ask first, so that one who finds no way does not keep the others from going. */
function freeAdult(state: GameState, from = 0): Citizen | null {
  let found: Citizen | null = null;
  for (let i = 0; i < state.citizens.length; i++) {
    const c = state.citizens[(from + i) % state.citizens.length]!;
    if (c.home === 0 || isChild(c) || c.working || c.digTile !== undefined || c.site !== undefined || c.woods || (c.greetTimer ?? 0) > 0) continue;
    if (c.state === 'visiting') return c;
    if (c.state === 'home' && !found && canGoOut(state, c.home)) found = c;
  }
  return found;
}

/** The tile a villager sets off from: where they stand, or their own door. -1 when the door is blocked. */
function startOf(state: GameState, c: Citizen): number {
  if (c.state !== 'home') return tileIndex(Math.floor(c.x), Math.floor(c.y));
  const home = state.byId.get(c.home);
  return home ? doorTile(state, home) : -1;
}

/** Assigns free adult villagers to unassigned planned canal tiles. */
function assignDiggers(state: GameState): void {
  if (state.canals.size === 0 || budget <= 0) return;
  // Clear stale worker ids (e.g. after loading a save) and count active diggers.
  let active = 0;
  const planned: number[] = [];
  for (const [i, canal] of state.canals) {
    if (canal.phase !== 'planned') {
      canal.worker = 0;
      continue;
    }
    if (canal.worker) {
      const w = state.citizens.find((c) => c.id === canal.worker);
      if (w && w.digTile === i) {
        active++;
        continue;
      }
      canal.worker = 0;
    }
    planned.push(i);
  }
  if (planned.length === 0 || active >= CANAL_MAX_WORKERS) return;
  planned.sort((a, b) => digPriority(state, a) - digPriority(state, b) || a - b);

  for (const tile of planned) {
    if (active >= CANAL_MAX_WORKERS || budget <= 0) break;
    const tx = tile % MAP_W;
    const ty = (tile / MAP_W) | 0;
    const canal = state.canals.get(tile)!;
    const worker = freeAdult(state);
    if (!worker) break;
    const from = startOf(state, worker);
    if (from < 0) continue;
    budget--;
    const path = findPath(state, from % MAP_W, (from / MAP_W) | 0, { x: tx, y: ty, w: 1, h: 1 });
    if (!path) continue;
    worker.x = worker.px = (from % MAP_W) + 0.5;
    worker.y = worker.py = ((from / MAP_W) | 0) + 0.5;
    worker.digTile = tile;
    canal.worker = worker.id;
    active++;
    if (path.length === 0) {
      worker.state = 'digging';
      worker.walking = false;
      worker.hidden = false;
      worker.path = [];
      worker.pi = 0;
      faceTile(worker, tile);
    } else {
      setPath(worker, path, 'going');
    }
  }
}

// ---- Out to the landmarks --------------------------------------------------------------

const tileRect = (tile: number): Rect => ({ x: tile % MAP_W, y: (tile / MAP_W) | 0, w: 1, h: 1 });

/** Sends a villager off to a landmark: over the map to the tile nearest to it, and on from there (see `beyond`). False when there is no way. */
function sendTo(state: GameState, c: Citizen, kind: LandmarkKind): boolean {
  const site = landmarkSite(state, kind);
  const from = startOf(state, c);
  const way = site ? wayOut(site, (x, y) => throughWoods(state, x, y)) : -1;
  if (from < 0 || way < 0) return false;
  budget--;
  const path = findPath(state, from % MAP_W, (from / MAP_W) | 0, tileRect(way), undefined, true);
  if (!path) return false;
  c.x = c.px = (from % MAP_W) + 0.5;
  c.y = c.py = ((from / MAP_W) | 0) + 0.5;
  c.site = kind;
  c.woods = true;
  c.way = way;
  c.timer = 5 + random(state) * 6;
  setPath(c, path, 'going');
  return true;
}

/** Seconds between sending two villagers out, and before trying again where there was no way or nobody free. */
const CALL_SECONDS = 3;
const CALL_AGAIN = 20;

/** While a landmark is being restored, a few villagers walk out and work there. The work does not wait for them. */
function callToLandmark(state: GameState): void {
  const job = state.restoring;
  if (!job || budget <= 0 || state.time < (job.callAt ?? 0)) return;
  job.callAt = state.time + CALL_SECONDS;
  let out = 0;
  for (const c of state.citizens) if (c.site === job.kind) out++;
  if (out >= LANDMARK_WORKERS) return;
  const c = freeAdult(state, Math.floor(state.time));
  if (!c || !sendTo(state, c, job.kind)) job.callAt = state.time + CALL_AGAIN;
}

/** And to a Great Work in the valley while there is something to do. Nobody goes out to the garden in the sea. */
function callToWorks(state: GameState): void {
  for (let i = 0; i < GREAT_WORK_KINDS.length; i++) {
    const kind = GREAT_WORK_KINDS[i]!;
    const work = state.works[kind];
    if (!work || budget <= 0 || state.time < (work.callAt ?? 0)) continue;
    work.callAt = state.time + CALL_SECONDS;
    const place = workGoesOn(state, kind) ? placeOfWork(state, kind) : undefined;
    if (!place) continue;
    let out = 0;
    for (const c of state.citizens) if (c.dest === place.id && (c.state === 'going' || c.working)) out++;
    if (out >= LANDMARK_WORKERS) continue;
    const c = freeAdult(state, Math.floor(state.time));
    const from = c ? startOf(state, c) : -1;
    if (!c || from < 0) continue;
    budget--;
    const path = findPath(state, from % MAP_W, (from / MAP_W) | 0, rectOf(place));
    if (!path) continue;
    c.x = c.px = (from % MAP_W) + 0.5;
    c.y = c.py = ((from / MAP_W) | 0) + 0.5;
    c.dest = place.id;
    setPath(c, path, 'going');
  }
}

/** Now and then an outing goes to a finished landmark. True when this one does. */
function visitLandmark(state: GameState, c: Citizen, home: Building): boolean {
  if (hash2(c.id, Math.floor(state.time), state.seed + 953) >= LANDMARK_VISITS) return false;
  const finished = LANDMARK_KINDS.filter((kind) => landmarkStep(state, kind) === FINISHED);
  return finished.length > 0 && home.id > 0 && sendTo(state, c, finished[Math.floor(hash2(c.id, Math.floor(state.time), state.seed + 967) * finished.length)]!);
}

/** True while there is work or something to see for a villager on the way to a landmark. */
const wantedThere = (state: GameState, kind: LandmarkKind): boolean => state.restoring?.kind === kind || landmarkStep(state, kind) === FINISHED;

const spot = { x: 0, y: 0 };

/** Where a villager stands at a landmark, into `spot`: before it, a few side by side. By one in the sea they stay on the shore. */
function spotAt(site: LandmarkSite, c: Citizen): void {
  const wx = (c.way! % MAP_W) + 0.5;
  const wy = ((c.way! / MAP_W) | 0) + 0.5;
  spot.x = wx;
  spot.y = wy;
  if (site.wet) return;
  const dx = wx - site.x;
  const dy = wy - site.z;
  const away = Math.hypot(dx, dy) || 1;
  const out = Math.min(away, site.half + 0.35);
  const aside = (c.id % LANDMARK_WORKERS) - 1;
  spot.x = site.x + (dx / away) * out - (dy / away) * aside;
  spot.y = site.z + (dy / away) * out + (dx / away) * aside;
}

/** A step straight towards a point. True once there. */
function towards(c: Citizen, x: number, y: number, dt: number): boolean {
  const dx = x - c.x;
  const dy = y - c.y;
  const dist = Math.hypot(dx, dy);
  const step = SPEED_GRASS * dt;
  c.walking = dist > step;
  if (dist > 1e-6) {
    c.dirX = dx / dist;
    c.dirY = dy / dist;
  }
  const share = dist > step ? step / dist : 1;
  c.x += dx * share;
  c.y += dy * share;
  return !c.walking;
}

/** Past the map's edge: out to the landmark, at work or looking at it, and back to the map. */
function beyond(state: GameState, c: Citizen, dt: number): void {
  const site = c.site === undefined ? undefined : landmarkSite(state, c.site);
  if (!site || c.way === undefined) {
    sendHome(state, c);
    return;
  }
  const work = state.restoring?.kind === c.site;
  if (work || (wantedThere(state, c.site!) && c.timer > 0)) {
    spotAt(site, c);
    c.working = false;
    if (!towards(c, spot.x, spot.y, dt)) return;
    const away = Math.hypot(site.x - c.x, site.z - c.y) || 1;
    c.dirX = (site.x - c.x) / away;
    c.dirY = (site.z - c.y) / away;
    c.working = work;
    if (!work) c.timer -= dt;
    return;
  }
  c.working = false;
  if (!towards(c, (c.way % MAP_W) + 0.5, ((c.way / MAP_W) | 0) + 0.5, dt)) return;
  if (!throughWoods(state, c.way % MAP_W, (c.way / MAP_W) | 0)) {
    sendHome(state, c);
    return;
  }
  leaveSite(c);
  // And home again the way they came: through the woods until they are there.
  c.state = 'visiting';
  c.timer = 0.2;
}

export function stepCitizens(state: GameState, dt: number): void {
  budget = PATHS_PER_STEP;
  assignDiggers(state);
  callToLandmark(state);
  callToWorks(state);
  // After dark most villagers who come home stay in until morning; the few
  // still out finish their visit and walk home as usual.
  const night = isNight(timeOfDay(state));
  for (const c of state.citizens) {
    c.px = c.x;
    c.py = c.y;
    const walker = c.home === 0;

    if (!c.hidden && c.state !== 'beyond' && !mayStand(state, c, Math.floor(c.x), Math.floor(c.y))) {
      // A building was placed where this villager stood.
      c.greetTimer = 0;
      if (walker) relocateWalker(state, c);
      else sendHome(state, c);
      continue;
    }

    if ((c.greetTimer ?? 0) > 0) {
      c.greetTimer = Math.max(0, c.greetTimer! - dt);
      c.walking = false;
      continue;
    }

    switch (c.state) {
      case 'beyond':
        beyond(state, c, dt);
        break;
      case 'home':
        c.timer -= dt;
        if (c.timer > 0) break;
        if (night && !festivalOn(state) && random(state) >= NIGHT_OUTING_CHANCE) c.timer = 6 + random(state) * 10;
        else startTrip(state, c);
        break;
      case 'visiting':
        c.timer -= dt;
        if (c.timer <= 0) {
          if (walker) wander(state, c);
          else headHome(state, c);
        }
        break;
      case 'digging': {
        const tile = c.digTile;
        const canal = tile !== undefined ? state.canals.get(tile) : undefined;
        if (tile === undefined || !canal || canal.phase !== 'planned' || canal.worker !== c.id) {
          releaseDig(state, c);
          c.state = 'visiting';
          c.timer = 0.5;
          break;
        }
        c.walking = false;
        faceTile(c, tile);
        canal.progress += dt;
        if (canal.progress >= CANAL_DIG_SECONDS) {
          c.digTile = undefined;
          finishDig(state, tile);
          c.state = 'visiting';
          c.timer = 0.2;
        }
        break;
      }
      case 'going':
      case 'returning': {
        if (c.digTile !== undefined) {
          const canal = state.canals.get(c.digTile);
          if (!canal || canal.phase !== 'planned' || canal.worker !== c.id) {
            releaseDig(state, c);
            headHome(state, c);
            break;
          }
        }
        if (c.site !== undefined && !wantedThere(state, c.site)) {
          leaveSite(c);
          headHome(state, c);
          break;
        }
        const progress = advance(state, c, dt);
        if (progress === 'blocked') {
          reroute(state, c);
        } else if (progress === 'arrived') {
          c.walking = false;
          if (c.state === 'returning') {
            sendHome(state, c);
          } else if (c.digTile !== undefined) {
            c.state = 'digging';
            faceTile(c, c.digTile);
          } else if (c.site !== undefined) {
            c.state = 'beyond';
          } else {
            c.state = 'visiting';
            const at = state.byId.get(c.dest);
            // Whoever comes to a Great Work while it is being built lends a hand.
            c.working = !!at && isGreatWork(at.kind) && !isChild(c) && workGoesOn(state, at.kind);
            const [min, max] = c.working || festivalOn(state) || (at && isBusyPlace(at.kind)) ? WORK_SECONDS : STAY_SECONDS;
            c.timer = walker ? 0.5 + random(state) * 3 : min + random(state) * (max - min);
          }
        }
        break;
      }
    }
  }
}
