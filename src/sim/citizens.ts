// Villagers: little walkers that leave home, visit somewhere in the village,
// and come back. They make the village feel alive; the economy does not depend
// on where they are standing.

import { BUILDINGS, MAP_H, MAP_W, NIGHT_OUTING_CHANCE, TUNIC_COLORS, type BuildingKind } from './defs';
import { findPath, isRoad, isWalkable, type Rect } from './path';
import { centreOf, random, tileIndex, type Building, type Citizen, type GameState } from './state';
import { isNight, timeOfDay } from './weather';

const SPEED_GRASS = 1.1;
const SPEED_ROAD = 1.6;
/** Path searches allowed per simulation step, so a crowd never stalls a frame. */
const PATHS_PER_STEP = 6;

export const VISITABLE: ReadonlySet<BuildingKind> = new Set<BuildingKind>([
  'townhall', 'well', 'market', 'barn', 'windmill', 'tavern', 'fountain', 'garden', 'field',
  'cottage', 'cottage_2', 'cottage_3', 'bench', 'statue',
  'coop', 'sheep_pen', 'cow_pen',
  'workshop', 'bakery', 'school', 'bandstand', 'chapel', 'clock_tower',
  'townhall_2', 'townhall_3', 'townhall_4', 'townhall_5', 'market_2', 'tavern_2',
  'barn_2', 'coop_2', 'well_2', 'bakery_2', 'workshop_2', 'jetty',
]);

let budget = 0;

function rectOf(b: Building): Rect {
  const def = BUILDINGS[b.kind];
  return { x: b.x, y: b.y, w: def.w, h: def.h };
}

/** A free tile beside the building, preferring the side its door faces (+y). -1 if walled in. */
export function doorTile(state: GameState, b: Building): number {
  const def = BUILDINGS[b.kind];
  const mid = Math.floor(def.w / 2);
  const tiles: [number, number][] = [];
  for (let i = 0; i < def.w; i++) tiles.push([b.x + ((mid + i) % def.w), b.y + def.h]);
  for (let j = def.h - 1; j >= 0; j--) tiles.push([b.x + def.w, b.y + j]);
  for (let i = 0; i < def.w; i++) tiles.push([b.x + i, b.y - 1]);
  for (let j = 0; j < def.h; j++) tiles.push([b.x - 1, b.y + j]);
  for (const [x, y] of tiles) if (isWalkable(state, x, y)) return tileIndex(x, y);
  return -1;
}

function makeCitizen(state: GameState, home: number, x: number, y: number): Citizen {
  return {
    id: state.nextId++, home, x, y, px: x, py: y, dirX: 0, dirY: 1,
    path: [], pi: 0, state: 'home', timer: 0, dest: 0,
    tint: Math.floor(random(state) * TUNIC_COLORS.length), hidden: true, walking: false,
  };
}

export function spawnCitizen(state: GameState, home: Building): Citizen {
  const centre = centreOf(home);
  const c = makeCitizen(state, home.id, centre.x, centre.y);
  c.timer = 1 + random(state) * 8;
  state.citizens.push(c);
  return c;
}

/** Removes one villager living in `homeId`. */
export function removeCitizenOf(state: GameState, homeId: number): void {
  const i = state.citizens.findIndex((c) => c.home === homeId);
  if (i >= 0) state.citizens.splice(i, 1);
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

function startTrip(state: GameState, c: Citizen): void {
  if (budget <= 0) {
    c.timer = 0.2 + random(state) * 0.6;
    return;
  }
  const home = state.byId.get(c.home);
  if (!home || state.places.length === 0) {
    c.timer = 5;
    return;
  }
  const destId = state.places[Math.floor(random(state) * state.places.length)]!;
  const dest = state.byId.get(destId);
  const door = doorTile(state, home);
  if (!dest || dest === home || door < 0) {
    c.timer = 2 + random(state) * 4;
    return;
  }
  budget--;
  const dx = door % MAP_W;
  const dy = (door / MAP_W) | 0;
  const path = findPath(state, dx, dy, rectOf(dest));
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

export function stepCitizens(state: GameState, dt: number): void {
  budget = PATHS_PER_STEP;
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
        if (night && random(state) >= NIGHT_OUTING_CHANCE) c.timer = 6 + random(state) * 10;
        else startTrip(state, c);
        break;
      case 'visiting':
        c.timer -= dt;
        if (c.timer <= 0) {
          if (walker) wander(state, c);
          else headHome(state, c);
        }
        break;
      case 'going':
      case 'returning': {
        const progress = advance(state, c, dt);
        if (progress === 'blocked') {
          reroute(state, c);
        } else if (progress === 'arrived') {
          c.walking = false;
          if (c.state === 'returning') {
            sendHome(state, c);
          } else {
            c.state = 'visiting';
            c.timer = walker ? 0.5 + random(state) * 3 : 2 + random(state) * 5;
          }
        }
        break;
      }
    }
  }
}
