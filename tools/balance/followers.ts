import { FOLLOWERS, playFollower, type FollowerRun } from '../../tests/follower';

const MINUTES = 90;

export type FollowerResult = { player: number; n: number } & Omit<FollowerRun, 'stood'> & { stood: [string, number][] };

/** Plays new village number `n` with one of the players who follow the hand: 1 to 9 are those of tests/hand-to-village.test.ts. */
export function runFollower(player: number, n: number): FollowerResult {
  const run = playFollower(FOLLOWERS[player]!, n, MINUTES);
  return { ...run, player, n, stood: [...run.stood] };
}

const minute = (m: number | null): string => (m === null ? '-' : m.toFixed(1));

/** For each player: when the hand showed the stroke, when the Village came, the goal that stood longest, hunger, and how long the hand rested beside something ripe. */
export function formatFollowers(results: readonly FollowerResult[]): string {
  const out = [`Players who follow the hand, minutes in villages 1 to ${results.length / FOLLOWERS.length}:`];
  for (const [player, { who, pace, away, here }] of FOLLOWERS.entries()) {
    const runs = results.filter((r) => r.player === player).sort((a, b) => a.n - b.n);
    const longest = runs.map((r) => r.stood.reduce((most, goal) => (goal[1] > most[1] ? goal : most)));
    const middle = runs.map((r) => r.village ?? Infinity).sort((a, b) => a - b)[runs.length >> 1]!;
    out.push(
      `${who} (a tap every ${pace} s${away ? `, ${here} s of play, ${away} s away` : ''})`,
      `  stroke shown  ${runs.map((r) => minute(r.lesson)).join('  ')}`,
      `  Village       ${runs.map((r) => minute(r.village)).join('  ')}  middle ${minute(middle === Infinity ? null : middle)}`,
      `  longest goal  ${longest.map(([goal, minutes]) => `${goal} ${minute(minutes)}`).join('  ')}`,
      `  seconds without food  ${runs.map((r) => r.hungry).join('  ')}`,
      `  silent beside something ripe  ${runs.map((r) => r.silent).join('  ')}`,
    );
  }
  return out.join('\n');
}
