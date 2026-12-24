// Which of a card's keys you practiced. The session player times each key while the clock runs; the log
// screen shows the result, to correct; the log gets one play per key. No I/O here.

import { expandKeyCard, keyLabel, keySetTopic, parseCardId } from '@/lib/assignments';
import { cycleKey } from '@/lib/patternCoach';

/** A card's keys (concert, with the name you read) and the seconds each was open with the clock running. */
export type KeyTimes = { keys: { key: string; name: string }[]; seconds: Record<string, number> };

// Shorter than this is flicking past a key on the way to another
export const KEY_SECONDS = 10;

/** The keys that count as practiced: open long enough, or the longest one when none was. */
export function keysPracticed(t: KeyTimes): string[] {
  const time = (k: string) => t.seconds[k] ?? 0;
  const keys = t.keys.map(k => k.key);
  const long = keys.filter(k => time(k) >= KEY_SECONDS);
  if (long.length) return long;
  const longest = keys.reduce<string | null>((best, k) => (time(k) > (best ? time(best) : 0) ? k : best), null);
  return longest ? [longest] : [];
}

/** A card of several keys that has no times (none were taken): every key it holds, none timed. */
export const untimed = (keys: string[]): KeyTimes => ({ keys: keys.map(key => ({ key, name: keyLabel(key) })), seconds: {} });

type Play = { id: string; topic: string; minutesPracticed: number; key?: string; notes?: string };

/**
 * One logged item as one play per practiced key, its minutes shared out and its note on the first.
 * Teacher's work and your own breakdowns have an id per key; a pattern item keeps its own id.
 */
export function playsPerKey<T extends Play>(item: T, keys: string[]): (T & { key?: string })[] {
  if (parseCardId(item.id)?.key === 'set') {
    return keys.length ? expandKeyCard({ ...item, topic: keySetTopic(item.topic, keys) }, keys) : [];
  }
  if (!keys.length) return [item];
  // Never more minutes than you played: with fewer minutes than keys the last ones get 0
  const each = item.minutesPracticed / keys.length;
  return keys.map((key, i) => ({
    ...item,
    key,
    minutesPracticed: Math.round(each * (i + 1)) - Math.round(each * i),
    ...(i > 0 ? { notes: undefined } : {}),
  }));
}

/** When each key of an item was last practiced before today (session_log rows; `day` is YYYY-MM-DD). */
export function lastPlayedByKey(
  rows: { notion_id: string; key?: string | null; pattern?: string | null; practiced_at: string }[],
  itemId: string,
  pattern: string,
  today: string
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) {
    const mine = r.notion_id === itemId || r.notion_id.startsWith(`routine:key:${itemId}:`);
    if (!mine || !r.key || r.pattern !== pattern || r.practiced_at >= today) continue;
    const key = cycleKey(r.key);
    if (!out[key] || r.practiced_at > out[key]) out[key] = r.practiced_at;
  }
  return out;
}
