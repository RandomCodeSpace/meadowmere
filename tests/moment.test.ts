// The moment an age begins, played through without a screen.
import { describe, expect, it } from 'vitest';
import { AgeMoment, HOME, NAME, OUT, THERE, TOWN, type MomentHost, type View } from '../src/moment';

const TOWNS: View = { x: 48, z: 47, span: 20 };
const HALL: View = { x: 48, z: 47, span: 14 };
const OUTSIDE: View = { x: -6, z: 52, span: 11 };

function play(scene: View | null = OUTSIDE): { moment: AgeMoment; said: string[]; view: View; run(seconds: number): void } {
  const said: string[] = [];
  const view: View = { x: 60, z: 40, span: 13 };
  const host: MomentHost = {
    view: () => ({ ...view }), look: (v) => { Object.assign(view, v); },
    hush: (on) => { said.push(on ? 'hush' : 'back'); }, scene: () => scene, raise: () => { said.push('raise'); },
    say: (on) => { if (on || said.at(-1) === 'line') said.push(on ? 'line' : 'quiet'); }, over: () => { said.push('over'); },
  };
  const moment = new AgeMoment(host);
  return { moment, said, view, run: (seconds) => { for (let t = 0; t < seconds - 1e-9; t += 1 / 60) moment.update(1 / 60); } };
}

describe('the moment an age begins', () => {
  it('goes to the town, out to what is new, and home to the hall, in that order', () => {
    const { moment, said, view, run } = play();
    moment.begin(TOWNS, HALL, { trip: true, still: false });
    run(TOWN + 0.1);
    expect(view).toEqual(TOWNS);
    // It waits for the light to reach the last house, however long that takes.
    run(3);
    expect(moment.now).toBe('wave');
    moment.named();
    run(NAME + OUT + 0.1);
    expect(moment.now).toBe('there');
    expect([view.x, view.z]).toEqual([OUTSIDE.x, OUTSIDE.z]);
    expect(said).toEqual(['hush', 'raise', 'line']);
    run(THERE + HOME + 0.2);
    expect(moment.active).toBe(false);
    expect(view).toEqual(HALL);
    expect(said).toEqual(['hush', 'raise', 'line', 'quiet', 'back', 'over']);
    // All of it, after the light, is short.
    expect(NAME + OUT + THERE + HOME).toBeLessThan(8);
  });

  it('never jumps: from one frame to the next the camera moves a little', () => {
    const { moment, view, run } = play();
    moment.begin(TOWNS, HALL, { trip: true, still: false });
    let last = { ...view }, most = 0, zoom = 0;
    for (let i = 0; i < 700; i++) {
      if (i === 200) moment.named();
      run(1 / 60);
      most = Math.max(most, Math.hypot(view.x - last.x, view.z - last.z));
      zoom = Math.max(zoom, Math.abs(view.span / last.span - 1));
      last = { ...view };
    }
    expect(most).toBeLessThan(1.6);
    expect(zoom).toBeLessThan(0.04);
  });

  it('ends at once with a tap, whatever is going on, with the hall in sight', () => {
    for (const wait of [0.3, NAME * 0.5, NAME + OUT * 0.5, NAME + OUT + 1, NAME + OUT + THERE + 0.3]) {
      const { moment, said, view, run } = play();
      moment.begin(TOWNS, HALL, { trip: true, still: false });
      if (wait > 0.5) moment.named();
      run(wait);
      expect(moment.end()).toBe(true);
      expect(view).toEqual(HALL);
      expect(said.slice(-2)).toEqual(['back', 'over']);
      expect(moment.end()).toBe(false);
      run(5);
      expect(view).toEqual(HALL);
    }
  });

  it('stays in the town when there is nothing to show or the player is busy, and quite still for less motion', () => {
    for (const [scene, trip] of [[null, true], [OUTSIDE, false]] as const) {
      const { moment, said, view, run } = play(scene);
      moment.begin(TOWNS, HALL, { trip, still: false });
      moment.named();
      run(NAME + HOME + 0.2);
      expect(moment.active).toBe(false);
      expect(view).toEqual(HALL);
      expect(said).toEqual(['hush', 'back', 'over']);
    }
    const { moment, said, view, run } = play();
    moment.begin(TOWNS, HALL, { trip: true, still: true });
    moment.named();
    run(NAME + 0.2);
    expect(moment.active).toBe(false);
    expect(view).toEqual({ x: 60, z: 40, span: 13 });
    expect(said).toEqual(['over']);
  });

  it('lets go where the camera is when the player takes hold of the map', () => {
    const { moment, view, run } = play();
    moment.begin(TOWNS, HALL, { trip: true, still: false });
    moment.named();
    run(NAME + OUT + 1);
    const at = { ...view };
    moment.drop();
    expect(moment.active).toBe(false);
    run(2);
    expect(view).toEqual(at);
  });
});
