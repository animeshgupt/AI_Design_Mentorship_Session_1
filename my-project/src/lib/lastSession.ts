import type { SessionRow } from '@/components/HomeWidgets';

/** How many items the "Last session" tile lists. */
export const LAST_SESSION_ITEMS = 5;

/** The latest items of a session (rows newest first). An item played in several keys is logged
 *  once per key: it becomes one row with its minutes added up and its latest rating. */
export function latestItems(rows: SessionRow[], limit = LAST_SESSION_ITEMS): SessionRow[] {
  const byTopic = new Map<string, SessionRow>();
  for (const r of rows) {
    const seen = byTopic.get(r.topic);
    if (!seen) {
      byTopic.set(r.topic, { ...r });
      continue;
    }
    seen.minutesPracticed += r.minutesPracticed;
    seen.selfRating ||= r.selfRating; // 0 = not rated
  }
  return [...byTopic.values()].slice(0, limit);
}
