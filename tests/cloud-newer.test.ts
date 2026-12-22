// An older game that meets a village saved by a newer one: it says so in plain
// words and leaves the cloud copy alone, however it came to look at it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serialize, type SaveData } from '../src/sim/save';
import { newGame } from '../src/sim/state';
import type { Hud } from '../src/ui/hud';

const newer = (): SaveData => {
  const save = JSON.parse(JSON.stringify(serialize(newGame(5), 1))) as SaveData;
  save.b.push([save.nextId, 'school_9' as never, 60, 60, 0, 50, 0, 0]);
  save.nextId++;
  return save;
};

describe('a cloud copy from a newer game', () => {
  const calls: { path: string; method: string }[] = [];
  let stored: Map<string, string>;

  beforeEach(() => {
    calls.length = 0;
    stored = new Map();
    vi.resetModules();
    vi.stubEnv('VITE_CLOUD_URL', 'https://cloud.test');
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v), removeItem: (k: string) => stored.delete(k),
    });
    vi.stubGlobal('document', { hidden: false });
    vi.stubGlobal('window', { addEventListener: () => undefined, setTimeout: () => 0 });
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const path = url.replace('https://cloud.test', '');
      calls.push({ path, method: init.method ?? 'GET' });
      // Another device has saved since: a save on top of what this one knows is refused.
      if (init.method === 'PUT') return new Response('{}', { status: 409 });
      return new Response(JSON.stringify({ revision: 8, created: 1, save: newer() }));
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([
    ['signs in', null, 'resume'], ['opens the game again', 7, 'resume'], ['saves while playing', 7, 'tick'], ['puts the game away', 7, 'hide'],
  ] as const)('is left alone, and the player told to update, when an older game %s', async (_, base, reason) => {
    const { Cloud, NEWER } = await import('../src/cloud/sync');
    const { sessionKey } = await import('../src/cloud/api');
    stored.set(sessionKey, JSON.stringify({ token: 't', base, saved: 1 }));
    const toasts: string[] = [];
    const hud = { sheetKind: null, refreshCloud: () => undefined, toast: (text: string) => toasts.push(text), cloudChoice: () => expect.fail('there is nothing to choose') };
    const restore = vi.fn();
    const cloud = new Cloud(hud as unknown as Hud, () => serialize(newGame(6), 2), restore, null);
    cloud.sync(reason);
    await vi.waitFor(() => expect(cloud.status).toBe(NEWER));
    expect(NEWER).toContain('Please update the game');
    expect(toasts).toEqual([NEWER]);
    expect(restore).not.toHaveBeenCalled();
    // Nothing more is sent from then on: the copy stays as it is.
    const sent = calls.length;
    for (const again of ['resume', 'tick', 'hide', 'speed'] as const) cloud.sync(again);
    await new Promise((done) => setTimeout(done, 20));
    expect(calls).toHaveLength(sent);
    expect(calls.filter((c) => c.method !== 'GET').every((c) => c.method === 'PUT' && base !== null)).toBe(true);
  });
});
