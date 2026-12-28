import type { SessionRow } from '@/components/HomeWidgets';

/** How many items the "Last session" tile lists. */
export const LAST_SESSION_ITEMS = 5;

type Item = Pick<SessionRow, 'topic' | 'minutesPracticed'>;

/** The latest items of a session (rows newest first). An item played in several keys is logged
 *  once per key: it becomes one item with its minutes added up. */
export function latestItems(rows: Item[], limit = LAST_SESSION_ITEMS): Item[] {
  const minutes = new Map<string, number>();
  for (const r of rows) minutes.set(r.topic, (minutes.get(r.topic) ?? 0) + r.minutesPracticed);
  return [...minutes].slice(0, limit).map(([topic, minutesPracticed]) => ({ topic, minutesPracticed }));
}
