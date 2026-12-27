// How much a session holds: its length, and how many things in it are new. Every kind of new thing
// counts toward one limit, so a session never piles them up. Pure, client-safe.
//   - The goal: a tune's next step and one new drill key, or a skill's new keys.
//   - A new lick, which takes the place of a new key.
//   - Teacher's work: keys not played yet.
//   - Items you've just added.
// The warm-up isn't counted, and the fun ending never has anything new. A day with a new lick has
// no fun ending, and is that much shorter.

export const SESSION_MIN = 30;
export const SESSION_MAX = 35;
export const NEW_THINGS_MAX = 4;
/** What's left for teacher's work and added items when a goal takes its half. */
const BESIDE_GOAL = 2;

/** How the new things beside the goal are shared. `teacherKeys`: unplayed keys teacher's work may bring. */
export function newShare(s: { hasGoal: boolean; waiting: number }) {
  const room = s.hasGoal ? BESIDE_GOAL : NEW_THINGS_MAX;
  return { room, teacherKeys: s.hasGoal && s.waiting ? 1 : 2 };
}

/** Keys you've started stay; of the untouched ones, only the first `max`. */
export function limitNewKeys(keys: string[], untouched: (key: string) => boolean, max: number): string[] {
  let left = max;
  return keys.filter(k => !untouched(k) || left-- > 0);
}

/** Takes minutes off the longest items until they fit. `floor`: the fewest an item may have. */
export function fitMinutes<T extends { minutes: number }>(items: T[], max: number, floor: (item: T) => number): T[] {
  const out = items.map(i => ({ ...i }));
  for (let over = out.reduce((t, i) => t + i.minutes, 0) - max; over > 0; over--) {
    const spare = out.filter(i => i.minutes > floor(i)).sort((a, b) => b.minutes - a.minutes)[0];
    if (!spare) break;
    spare.minutes--;
  }
  return out;
}
