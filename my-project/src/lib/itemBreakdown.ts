// Your own practice, broken down by the Coach chat and saved as a Practice Log item (not
// teacher's work): the item keeps the breakdown (degrees, keys, steps, minutes per key), and when
// a plan includes the item it becomes one card per key with notation, like teacher's work.
// Keys go round in playing order: the ones not played yet first, then the longest unplayed.
// Cards are logged as "routine:assignment:<item id>:<key>", and log-session counts them toward
// the item itself (times practised, minutes, rating). No I/O here.

import { assignmentItems, playsOf, type Assignment, type AssignmentDraft, type TodayShare } from '@/lib/assignments';
import { shownTitle } from '@/lib/notation';
import type { PracticeLogEntry } from '@/lib/notion';

/** What an item keeps from the chat's breakdown card. */
export type ItemBreakdown = Pick<AssignmentDraft, 'formula' | 'shape' | 'keys' | 'minutesPerKey' | 'howTo' | 'understood'>;

/** At most this many keys of one item in a session. */
export const MAX_KEYS_PER_SESSION = 3;

export function breakdownOf(d: AssignmentDraft): ItemBreakdown {
  return { formula: d.formula, shape: d.shape, keys: d.keys, minutesPerKey: d.minutesPerKey, howTo: d.howTo, understood: d.understood };
}

/** Today's keys for an item given the minutes the plan gave it. */
export function itemShare(b: ItemBreakdown, plays: { key: string | null; day: string }[], minutes: number, today: string): TodayShare {
  const before = plays.filter(p => p.day < today);
  if (!b.keys.length) return { keys: [null], minutesEach: Math.max(1, minutes), covered: before.length ? 1 : 0, total: 1, round: 1 };
  const last: Record<string, string> = {};
  for (const p of before) if (p.key && (!last[p.key] || p.day > last[p.key])) last[p.key] = p.day;
  const covered = b.keys.filter(k => last[k]).length;
  let order = b.keys.filter(k => !last[k]);
  let round = 1;
  if (!order.length) {
    round = 2;
    order = [...b.keys].sort((x, y) => (last[x] < last[y] ? -1 : last[x] > last[y] ? 1 : 0));
  }
  const n = Math.max(1, Math.min(MAX_KEYS_PER_SESSION, order.length, Math.floor(minutes / Math.max(1, b.minutesPerKey)) || 1));
  const keys = order.slice(0, n);
  return { keys, minutesEach: Math.max(1, Math.floor(minutes / keys.length)), covered, total: b.keys.length, round };
}

type Planned = { notionId: string; minutes: number; part?: string } & Record<string, unknown>;

/** Replaces each planned item that has a breakdown with its cards for today, in the same place. */
export function expandBreakdowns<T extends Planned>(
  items: T[],
  log: PracticeLogEntry[],
  sessions: { notion_id: string; practiced_at: string }[],
  today: string
): (T | ReturnType<typeof assignmentItems>[number])[] {
  const byId = new Map(log.map(e => [e.id, e]));
  return items.flatMap((item): (T | ReturnType<typeof assignmentItems>[number])[] => {
    const e = byId.get(item.notionId);
    if (!e?.breakdown) return [item];
    const b = e.breakdown;
    const a: Assignment = {
      ...b,
      id: e.id,
      raw: e.topic,
      title: shownTitle(e.topic),
      split: 'spread',
      due: today,
      question: null,
      createdAt: e.createdAt ?? '',
      status: 'active',
    };
    const share = itemShare(b, playsOf(sessions, e.id), item.minutes, today);
    return assignmentItems(a, share, 'Your own breakdown.').map(c => ({ ...c, ...(item.part ? { part: item.part as 'technique' } : {}) }));
  });
}
