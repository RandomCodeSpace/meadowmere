// A village on this device is never lost to a save the game cannot read.
import { describe, expect, it } from 'vitest';
import { BEFORE_KEY, KEPT_KEY, SAVE_KEY, SPARE_PARTS, VERSION_KEY, openVillage, type Shelf } from '../src/keep';
import { deserialize, serialize, type SaveData } from '../src/sim/save';
import { newGame } from '../src/sim/state';
import old from './fixtures/before-research-8h.json';
import late from './fixtures/sky-city-23h.json';

function shelf(save?: unknown): Shelf & { kept: Map<string, string> } {
  const kept = new Map<string, string>();
  if (save !== undefined) kept.set(SAVE_KEY, typeof save === 'string' ? save : JSON.stringify(save));
  return { kept, getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value) };
}

/** A town of eight hours, as today's game saves it. */
const town = (): SaveData => JSON.parse(JSON.stringify(serialize(deserialize(old)!, 0))) as SaveData;
/** A Sky City with the landmarks and every other part a late save has, improving all of two kinds. */
const skyCity = (): SaveData => JSON.parse(JSON.stringify({ ...serialize(deserialize(late)!, 0), ia: ['cottage', 'field'] })) as SaveData;
const places = (save: SaveData): string[] => deserialize(save)!.buildings.map((b) => `${b.id} ${b.kind} ${b.x},${b.y}`).sort();

describe('opening the village of this device', () => {
  it('opens a sound save whole, and keeps a copy of it once for each version of the game', () => {
    const save = town();
    const device = shelf(save);
    expect(openVillage(device, 'one')).toMatchObject({ how: 'whole', save: { level: save.level } });
    const first = device.kept.get(SAVE_KEY);
    expect(device.kept.get(BEFORE_KEY)).toBe(first);
    expect(device.kept.has(KEPT_KEY)).toBe(false);
    device.setItem(SAVE_KEY, JSON.stringify({ ...save, coins: 5 }));
    openVillage(device, 'one');
    expect(device.kept.get(BEFORE_KEY)).toBe(first);
    openVillage(device, 'two');
    expect(JSON.parse(device.kept.get(BEFORE_KEY)!).coins).toBe(5);
    expect(device.kept.get(VERSION_KEY)).toBe('two');
  });

  it('knows a device with no village, or with no storage', () => {
    expect(openVillage(shelf(), 'one')).toEqual({ how: 'none', state: null, save: null });
    const blocked = (): never => { throw new Error('blocked'); };
    expect(openVillage({ getItem: blocked, setItem: blocked }, 'one').how).toBe('none');
  });

  it.each([['a town', town], ['a Sky City', skyCity]])('opens %s with every building in its place when any one part is damaged', (_, village) => {
    const save = village();
    const whole = places(save);
    for (const part of SPARE_PARTS) {
      const device = shelf({ ...save, [part]: 'damaged' });
      const raw = device.kept.get(SAVE_KEY)!;
      const { how, state } = openVillage(device, 'one');
      expect(state, part).not.toBeNull();
      expect(state!.buildings.map((b) => `${b.id} ${b.kind} ${b.x},${b.y}`).sort(), part).toEqual(whole);
      expect(state!.coins, part).toBe(save.coins);
      expect(state!.level, part).toBe(save.level);
      if (how !== 'whole') expect(device.kept.get(KEPT_KEY), part).toBe(raw);
    }
  });

  it('leaves out a festival bar that is too full, and nothing else', () => {
    const save = town();
    const { how, state } = openVillage(shelf({ ...save, fe: [[1e6, 0, 0, 0], -1, [], 0, 0, 0, 0] }), 'one');
    expect(how).toBe('mended');
    expect(state!.festivals.bars).toEqual([0, 0, 0, 0]);
    expect(state!.known).toEqual(deserialize(save)!.known);
  });

  it('leaves out the landmarks, or the list of what is being improved, and nothing else', () => {
    const save = skyCity();
    const whole = deserialize(save)!;
    expect(Object.keys(whole.landmarks).length).toBeGreaterThan(5);
    const ruins = openVillage(shelf({ ...save, lm: [{ hollow_tree: 9 }, 0, 0, 0] }), 'one');
    expect(ruins.how).toBe('mended');
    expect(ruins.state!.landmarks).toEqual({ old_lighthouse: 3 });
    const list = openVillage(shelf({ ...save, ia: 7 }), 'one');
    expect(list.state!.improveAll).toEqual([]);
    expect(list.state!.landmarks).toEqual(whole.landmarks);
    for (const { state } of [ruins, list]) {
      expect(state!.known).toEqual(whole.known);
      expect(state!.festivals.won).toEqual(whole.festivals.won);
      expect(state!.era).toBe(6);
    }
  });

  it('opens with several damaged parts, and without buildings of a newer game', () => {
    const save = town();
    const rows = save.b as unknown[][];
    const homes = rows.filter((row) => String(row[1]).startsWith('cottage')).slice(0, 3);
    const b = rows.map((row) => (homes.includes(row) ? [row[0], 'castle_of_tomorrow', ...row.slice(2)] : row));
    const { how, state } = openVillage(shelf({ ...save, b, fe: 1, rq: 2 }), 'one');
    expect(how).toBe('mended');
    expect(state!.buildings.length).toBe(save.b.length - 3);
  });

  it('goes back to the village before the update when the save is beyond help, and keeps the damaged one', () => {
    const save = town();
    const device = shelf(save);
    openVillage(device, 'one');
    const cut = JSON.stringify(save).slice(0, -900);
    device.setItem(SAVE_KEY, cut);
    const { how, state } = openVillage(device, 'one');
    expect(how).toBe('before');
    expect(state!.buildings.length).toBe(save.b.length);
    expect(device.kept.get(KEPT_KEY)).toBe(cut);
  });

  it('keeps a village it cannot open at all, also after a new one has begun and broken', () => {
    const cut = JSON.stringify(town()).slice(0, -900);
    const device = shelf(cut);
    expect(openVillage(device, 'one')).toEqual({ how: 'lost', state: null, save: null });
    device.setItem(SAVE_KEY, JSON.stringify(serialize(newGame(1), 0)));
    expect(openVillage(device, 'one').how).toBe('whole');
    device.setItem(SAVE_KEY, '{"v":1');
    expect(openVillage(device, 'one').how).not.toBe('lost');
    expect(device.kept.get(KEPT_KEY)).toBe(cut);
  });

  it('brings a village back that an older game put aside, and only when it was played for longer', () => {
    const save = town();
    const device = shelf(serialize(newGame(1), 0));
    const young = device.kept.get(SAVE_KEY)!;
    device.setItem(VERSION_KEY, 'old');
    device.setItem(KEPT_KEY, JSON.stringify(save));
    expect(openVillage(device, 'old').how).toBe('whole');
    const { how, state } = openVillage(device, 'new');
    expect(how).toBe('again');
    expect(state!.buildings.length).toBe(save.b.length);
    expect(JSON.parse(device.kept.get(SAVE_KEY)!).time).toBe(save.time);
    expect(device.kept.get(KEPT_KEY)).toBe(young);
    // Now the young one lies aside: it stays there.
    expect(openVillage(device, 'newer').how).toBe('whole');
    expect(JSON.parse(device.kept.get(SAVE_KEY)!).time).toBe(save.time);
  });
});
