// The game is always laid out and drawn landscape.
//
// iOS home-screen apps ignore the manifest's orientation and cannot lock it,
// and many players keep the system rotation lock on, which pins the page
// upright. So when the screen is upright, styles.css turns the whole stage
// (the canvas and the interface over it, as one) a quarter turn clockwise.
// The player then holds the phone in the usual landscape grip: turned a
// quarter anticlockwise from upright, Dynamic Island on the left and the home
// indicator on the right (what iOS calls landscape right, the way most games
// open). When the screen is already landscape nothing is turned.
//
// The browser hit-tests the turned interface by itself. Only our own maths
// on page positions needs to know: pointer positions (clientX/clientY),
// getBoundingClientRect and elementFromPoint are in page coordinates, while
// the renderer, the guide and every CSS position inside the stage are in
// stage coordinates. These functions convert between the two.

/** The same query that styles.css turns the stage on. */
const UPRIGHT = '(orientation: portrait)';

export interface StageRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * An installed iPhone game draws under a see-through status bar, but iOS still
 * makes the page shorter by the status bar's height, which left a strip of
 * page background along the bottom of an upright phone. Installed, the game
 * owns the whole screen, so size the page to the screen itself. `screen` on
 * iOS is always given upright, whichever way the phone is turned.
 */
function fillScreen(upright: boolean): void {
  const installed = (navigator as Navigator & { standalone?: boolean }).standalone === true
    || matchMedia('(display-mode: standalone)').matches;
  if (!installed || !screen.width || !screen.height) return;
  const short = Math.min(screen.width, screen.height);
  const long = Math.max(screen.width, screen.height);
  // A screen-sized body can still be clipped by a shorter fixed root.
  const root = document.documentElement;
  root.classList.add('installed');
  root.style.width = (upright ? short : long) + 'px';
  root.style.height = (upright ? long : short) + 'px';
  // Keep the controls inside the part WebKit actually accepts taps on.
  const end = Math.max(0, long - (upright ? innerHeight : innerWidth));
  root.style.setProperty('--safe-right', upright
    ? `max(env(safe-area-inset-bottom, 0px), env(safe-area-inset-top, 0px), ${end}px)`
    : `max(env(safe-area-inset-right, 0px), ${end}px)`);
}

class Stage {
  /** True while the stage is turned a quarter clockwise on an upright screen. */
  turned = false;
  /** Size of the stage as laid out (always the landscape size), in CSS pixels. */
  width = 1;
  height = 1;
  private query: MediaQueryList | null = null;

  /** Reads the turn and the size again. Call on resize and when the screen turns. */
  measure(): void {
    this.query ??= typeof matchMedia === 'function' ? matchMedia(UPRIGHT) : null;
    fillScreen(!!this.query?.matches);
    const el = document.getElementById('stage');
    this.turned = !!this.query?.matches && !!el;
    this.width = Math.max(1, el ? el.clientWidth : innerWidth);
    this.height = Math.max(1, el ? el.clientHeight : innerHeight);
  }

  /** Calls `listener` whenever the screen turns between upright and sideways. */
  onTurn(listener: () => void): void {
    this.query ??= typeof matchMedia === 'function' ? matchMedia(UPRIGHT) : null;
    this.query?.addEventListener('change', listener);
  }

  /** Page position to stage position, written into `out`. */
  fromPage(x: number, y: number, out: { x: number; y: number }): { x: number; y: number } {
    if (this.turned) {
      // A quarter clockwise: the stage's left edge is the page's top, its top edge the page's right.
      out.x = y;
      out.y = this.height - x;
    } else {
      out.x = x;
      out.y = y;
    }
    return out;
  }

  /** Stage position to page position, written into `out`. */
  toPage(x: number, y: number, out: { x: number; y: number }): { x: number; y: number } {
    if (this.turned) {
      const px = this.height - y;
      out.y = x;
      out.x = px;
    } else {
      out.x = x;
      out.y = y;
    }
    return out;
  }

  /** A page rectangle (from getBoundingClientRect) in stage coordinates. */
  rect(r: DOMRectReadOnly): StageRect {
    if (!this.turned) return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    return {
      left: r.top,
      top: this.height - r.right,
      right: r.bottom,
      bottom: this.height - r.left,
      width: r.height,
      height: r.width,
    };
  }

  private probe = { x: 0, y: 0 };

  /** The element a finger at this stage position would touch. */
  elementAt(x: number, y: number): Element | null {
    const p = this.toPage(x, y, this.probe);
    return document.elementFromPoint(p.x, p.y);
  }
}

export const stage = new Stage();
