// Villagers: little walkers that leave home, visit somewhere in the village,
// and come back. They make the village feel alive; the economy does not depend
// on where they are standing.

import {
  BASE_KIND, BUILDINGS, CANAL_DIG_SECONDS, CANAL_MAX_WORKERS, FESTIVAL_SQUARE, MAP_H, MAP_W, NIGHT_OUTING_CHANCE, OUT_PER_HOME, CLOTH_SHADES, STAY_SECONDS,
  WORK_SECONDS, type BuildingKind,
} from './defs';
import { festivalOn } from './festivals';
import { findPath, isRoad, isWalkable, type Rect } from './path';
import {
  centreOf, floodCanals, payRaised, hasAdjacentWater, inBounds, random as draw, tileIndex, townHall,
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
  const path = findPath(state, Math.floor(c.x), Math.floor(c.y), rectOf(home));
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
    if (!isWalkable(state, tileX, tileY)) return 'blocked';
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
  const target = state.byId.get(c.state === 'returning' ? c.home : c.dest);
  if (target && budget > 0) {
    budget--;
    const path = findPath(state, Math.floor(c.x), Math.floor(c.y), rectOf(target));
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
    // Prefer a free adult already out visiting, then one at home.
    let worker: Citizen | null = null;
    for (const c of state.citizens) {
      if (c.home === 0 || isChild(c) || c.digTile !== undefined || (c.greetTimer ?? 0) > 0) continue;
      if (c.state === 'visiting') {
        worker = c;
        break;
      }
      if (c.state === 'home' && !worker && canGoOut(state, c.home)) worker = c;
    }
    if (!worker) break;
    let sx: number;
    let sy: number;
    if (worker.state === 'home') {
      const home = state.byId.get(worker.home);
      const door = home ? doorTile(state, home) : -1;
      if (door < 0) continue;
      sx = door % MAP_W;
      sy = (door / MAP_W) | 0;
    } else {
      sx = Math.floor(worker.x);
      sy = Math.floor(worker.y);
    }
    budget--;
    const path = findPath(state, sx, sy, { x: tx, y: ty, w: 1, h: 1 });
    if (!path) continue;
    worker.x = worker.px = sx + 0.5;
    worker.y = worker.py = sy + 0.5;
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

export function stepCitizens(state: GameState, dt: number): void {
  budget = PATHS_PER_STEP;
  assignDiggers(state);
  // After dark most villagers who come home stay in until morning; the few
  // still out finish their visit and walk home as usual.
  const night = isNight(timeOfDay(state));
  for (const c of state.citizens) {
    c.px = c.x;
    c.py = c.y;
    const walker = c.home === 0;

    if (!c.hidden && !isWalkable(state, Math.floor(c.x), Math.floor(c.y))) {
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
          } else {
            c.state = 'visiting';
            const at = state.byId.get(c.dest);
            const [min, max] = festivalOn(state) || (at && isBusyPlace(at.kind)) ? WORK_SECONDS : STAY_SECONDS;
            c.timer = walker ? 0.5 + random(state) * 3 : min + random(state) * (max - min);
          }
        }
        break;
      }
    }
  }
}
