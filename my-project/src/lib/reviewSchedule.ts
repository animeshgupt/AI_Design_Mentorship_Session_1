// When each person's weekly review is written. Vercel's free plan runs a job once a day, some time
// within its hour, so vercel.json has two: 10:00 and 15:00 UTC (early and mid-morning in the US).
// Each run writes the reviews for lessons that start before the next run could have one ready.

import { addDays, localDateKey } from './dates';
import type { Player } from './player';

/** UTC hours, matching vercel.json. */
export const REVIEW_HOURS = [10, 15];
const HOUR = 3_600_000;
/** People without lessons get theirs for Monday morning. */
const NO_LESSON = { day: 1, time: '08:00' };

type Lesson = Pick<Player, 'lessonDay' | 'lessonTime' | 'timeZone'>;

/** The moment a clock shows `time` on `day` in `timeZone`. */
export function momentOf(day: string, time: string, timeZone: string): number {
  const wanted = Date.parse(`${day}T${time}:00Z`);
  const shown = (at: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(at).map(x => [x.type, x.value]));
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
  };
  // Twice, for a day when the clocks change
  let at = wanted;
  for (let i = 0; i < 2; i++) at += wanted - shown(at);
  return at;
}

/** The scheduled start of the run happening at `now`. */
export function runStart(now: number): number {
  const midnight = Math.floor(now / (24 * HOUR)) * 24 * HOUR;
  const starts = [-24, 0].flatMap(d => REVIEW_HOURS.map(h => midnight + (d + h) * HOUR));
  return Math.max(...starts.filter(s => s <= now));
}

/** Whether this run writes the person's review: their lesson falls between this run's end and the next one's. */
export function reviewDue(p: Lesson, now: number): boolean {
  const start = runStart(now);
  const next = Math.min(...[0, 24].flatMap(d => REVIEW_HOURS.map(h => Math.floor(start / (24 * HOUR)) * 24 * HOUR + (d + h) * HOUR)).filter(s => s > start));
  const [from, to] = [start + HOUR, next + HOUR];
  const zone = p.timeZone ?? 'UTC';
  const { day, time } = p.lessonDay === null || !p.lessonTime ? NO_LESSON : { day: p.lessonDay, time: p.lessonTime };
  const first = localDateKey(new Date(from), zone);
  return [first, addDays(first, 1)].some(d => {
    if (new Date(`${d}T12:00:00Z`).getUTCDay() !== day) return false;
    const at = momentOf(d, time, zone);
    return at >= from && at < to;
  });
}
