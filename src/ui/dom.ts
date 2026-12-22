// Small helpers for writing the interface: only what changed is written, and numbers are short.

import { withIcons } from '../icons';
import { prepareSheet } from './pages';

export const $ = <T extends HTMLElement>(selector: string): T => document.querySelector(selector) as T;

const lastText = new WeakMap<Element, string>();

/** Writes text (a rules' symbol in it becomes its picture). True when it was not there already. */
export function setText(el: Element, text: string): boolean {
  if (lastText.get(el) === text) return false;
  lastText.set(el, text);
  if (/\p{Extended_Pictographic}/u.test(text)) el.innerHTML = withIcons(escapeHtml(text));
  else el.textContent = text;
  return true;
}

export function setHtml(el: Element, html: string): void {
  if (lastText.get(el) === html) return;
  lastText.set(el, html);
  el.innerHTML = withIcons(html);
  if (el instanceof HTMLElement && el.id === 'sheet-card') prepareSheet(el);
}

/** Writes the next text or markup even when it is the same as the last. */
export function forget(el: Element): void {
  lastText.delete(el);
}

export function toggle(el: Element, name: string, on: boolean): void {
  if (el.classList.contains(name) !== on) el.classList.toggle(name, on);
}

export function setAttr(el: Element, name: string, value: string): void {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

export const number = (n: number): string => {
  const v = Math.floor(n);
  if (v >= 0 && v < 1000) return String(v);
  const s = String(v);
  const neg = s.charCodeAt(0) === 45 ? 1 : 0;
  let out = '';
  for (let i = s.length - 1, g = 0; i >= neg; i--, g++) {
    if (g > 0 && g % 3 === 0) out = ',' + out;
    out = s[i]! + out;
  }
  return neg ? '-' + out : out;
};

/** Short form for a narrow place: 12,345 becomes 12.3k. */
export const compact = (n: number): string => (n >= 10000 ? `${(Math.floor(n / 100) / 10).toFixed(1)}k` : number(n));

/** A rate a minute: whole numbers from ten up, one decimal below. */
export const rate = (n: number): string => (n >= 10 ? number(Math.round(n)) : String(Math.round(n * 10) / 10));

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => (
    ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'
  ));
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) return s % 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s / 60}m`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

/** A time of day (0 midnight) as the phone shows times, e.g. "8:40 PM". `step` rounds down to that many minutes. */
let lastClockKey = -1;
let lastClockText = '';
export function clockText(day: number, step = 1): string {
  const minutes = Math.floor((day * 1440) / step) * step;
  const key = minutes * 16 + step;
  if (key === lastClockKey) return lastClockText;
  lastClockKey = key;
  lastClockText = clockFormat.format(new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60));
  return lastClockText;
}
const clockFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
