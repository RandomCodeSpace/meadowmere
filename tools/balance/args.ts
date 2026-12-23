import type { BalanceConfig } from './types';

export interface CliOptions extends BalanceConfig {
  styles: string[] | null;
  /** Where the report goes; null for a new private folder. */
  outPath: string | null;
  loopholes: boolean;
  loopholesOnly: boolean;
  jobs: number;
  quick: boolean;
  compare: [string, string] | null;
  /** Whether the players restore landmarks. */
  landmarks: boolean;
  /** A folder for the villages at the start and the end of each age, or null. */
  saves: string | null;
  /** In so many villages play the players who follow the hand, instead of the bot's own; 0 for the bot's own. */
  followers: number;
}

export function parseArgs(
  argv: string[],
  defaults: { jobs: number },
): CliOptions {
  let seeds = [101, 202, 303];
  let seedsExplicit = false;
  let activeHours = 2;
  let awayHours = 72;
  let apm = 24;
  let stallMinutes = 10;
  let styles: string[] | null = null;
  let outPath: string | null = null;
  let loopholes = false;
  let loopholesOnly = false;
  let jobs = Math.max(1, defaults.jobs);
  let quick = false;
  let compare: [string, string] | null = null;
  let landmarks = true;
  let saves: string | null = null;
  let followers = 0;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--seeds' && next) {
      seeds = next.split(',').map((s) => Number.parseInt(s.trim(), 10)).filter(Number.isFinite);
      seedsExplicit = true;
      i++;
    } else if (arg === '--hours' && next) {
      activeHours = Number.parseFloat(next);
      i++;
    } else if (arg === '--away-hours' && next) {
      awayHours = Number.parseFloat(next);
      i++;
    } else if (arg === '--apm' && next) {
      apm = Number.parseFloat(next);
      i++;
    } else if (arg === '--stall-minutes' && next) {
      stallMinutes = Number.parseFloat(next);
      i++;
    } else if (arg === '--styles' && next) {
      styles = next.split(',').map((s) => s.trim()).filter(Boolean);
      i++;
    } else if (arg === '--out' && next) {
      outPath = next;
      i++;
    } else if (arg === '--saves' && next) {
      saves = next;
      i++;
    } else if (arg === '--jobs' && next) {
      const parsed = Number.parseInt(next, 10);
      if (Number.isFinite(parsed) && parsed >= 1) jobs = parsed;
      i++;
    } else if (arg === '--loopholes') {
      loopholes = true;
    } else if (arg === '--loopholes-only') {
      loopholes = true;
      loopholesOnly = true;
    } else if (arg === '--quick') {
      quick = true;
    } else if (arg === '--followers') {
      followers = Number(next) || 9;
      if (Number(next)) i++;
    } else if (arg === '--no-landmarks') {
      landmarks = false;
    } else if (arg === '--compare' && next && argv[i + 2]) {
      compare = [next, argv[i + 2]!];
      i += 2;
    }
  }
  if (quick && !seedsExplicit) {
    seeds = [101, 202];
  }
  return { seeds, activeHours, awayHours, apm, stallMinutes, styles, outPath, loopholes, loopholesOnly, jobs, quick, compare, landmarks, saves, followers };
}
