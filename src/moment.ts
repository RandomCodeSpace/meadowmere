// The moment an age begins: the light runs over the town, the name of the age
// stands over its new hall, then the camera glides out to what the age brings
// to the land, one line says what it is, and it comes home to the hall.
//
// Only the order of things and where the camera is: what is drawn, said and
// heard is asked of the game (`MomentHost`), so tests can play it through.

/** Where the camera looks: the middle of the screen on the ground, and how much shows. */
export interface View { x: number; z: number; span: number }

export interface MomentHost {
  view(): View;
  look(view: View): void;
  /** Clears the screen for it, and gives everything back. */
  hush(on: boolean): void;
  /** Where to look for what the age brings outside, or null when there is nothing to show yet. Asked just before the camera leaves. */
  scene(): View | null;
  /** The scene begins. */
  raise(): void;
  /** One short line about it, or null to take it away. */
  say(on: boolean): void;
  /** It is over, or was ended: everything goes on by itself from here. */
  over(): void;
}

/** Seconds: to the middle of the town, the name over the hall, out, the scene, and home. */
export const TOWN = 1.1;
export const NAME = 2.3;
export const OUT = 1.1;
export const THERE = 3.1;
export const HOME = 1;
/** How much closer the camera creeps to the hall while the name stands there, and to the scene. */
const CREEP = 0.1;

type Part = 'wave' | 'name' | 'out' | 'there' | 'home';

const ease = (t: number): number => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };

export class AgeMoment {
  private part: Part | null = null;
  private t = 0;
  private from: View = { x: 0, z: 0, span: 0 };
  private to: View = { x: 0, z: 0, span: 0 };
  private home: View = { x: 0, z: 0, span: 0 };
  private town: View = { x: 0, z: 0, span: 0 };
  private trip = false;
  private still = false;

  constructor(private host: MomentHost) {}

  /** True from the first light until the player has the village back. */
  get active(): boolean {
    return this.part !== null;
  }

  /** What is going on, for tests. */
  get now(): Part | null {
    return this.part;
  }

  /**
   * The light starts to spread. `town`: the whole town with its hall in the middle; `home`: where the camera ends.
   * `trip`: it goes out to the land. `still`: the player wants less motion, or is busy: the camera stays where it is.
   */
  begin(town: View, home: View, { trip, still }: { trip: boolean; still: boolean }): void {
    this.drop();
    this.town = town;
    this.home = home;
    this.trip = trip && !still;
    this.still = still;
    if (!still) this.host.hush(true);
    this.enter('wave', this.still ? this.host.view() : town);
  }

  /** The light has reached the last house and the name is up. */
  named(): void {
    if (this.part === 'wave') this.enter('name', { ...this.town, span: this.town.span * (1 - CREEP) });
  }

  update(dt: number): void {
    if (!this.part) return;
    this.t += dt;
    const { part, t } = this;
    if (part === 'wave') this.move(t / TOWN);
    else if (part === 'name') {
      this.move(t / NAME);
      if (t < NAME) return;
      const scene = this.trip ? this.host.scene() : null;
      if (!scene) {
        this.goHome();
        return;
      }
      this.host.raise();
      this.enter('out', scene);
    } else if (part === 'out') {
      this.move(t / OUT);
      if (t < OUT) return;
      this.host.say(true);
      this.enter('there', { ...this.to, span: this.to.span * (1 - CREEP) });
    } else if (part === 'there') {
      this.move(t / THERE);
      if (t < THERE) return;
      this.host.say(false);
      this.goHome();
    } else {
      this.move(t / HOME);
      if (t >= HOME) this.finish();
    }
  }

  /** A tap: the player has the village back at once, with the hall in sight. True when there was anything to end. */
  end(): boolean {
    if (!this.part) return false;
    if (!this.still) this.host.look(this.home);
    this.finish();
    return true;
  }

  /** The player moves the map by hand, or another village is loaded: it ends where the camera is. */
  drop(): void {
    if (this.part) this.finish();
  }

  private goHome(): void {
    if (this.still) this.finish();
    else this.enter('home', this.home);
  }

  private enter(part: Part, to: View): void {
    this.part = part;
    this.t = 0;
    this.from = { ...this.host.view() };
    this.to = to;
  }

  private move(t: number): void {
    if (this.still) return;
    const k = ease(t), { from, to } = this;
    this.host.look({ x: from.x + (to.x - from.x) * k, z: from.z + (to.z - from.z) * k, span: from.span + (to.span - from.span) * k });
  }

  private finish(): void {
    this.part = null;
    this.host.say(false);
    if (!this.still) this.host.hush(false);
    this.host.over();
  }
}
