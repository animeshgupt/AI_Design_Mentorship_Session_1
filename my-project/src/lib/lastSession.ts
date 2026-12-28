import type { SessionRow } from '@/components/HomeWidgets';

type Item = Pick<SessionRow, 'topic' | 'minutesPracticed'>;

/** A session's items, last played first (rows come newest first). An item played in several keys is logged
 *  once per key: it becomes one item with its minutes added up. */
export function sessionItems(rows: Item[]): Item[] {
  const minutes = new Map<string, number>();
  for (const r of rows) minutes.set(r.topic, (minutes.get(r.topic) ?? 0) + r.minutesPracticed);
  return [...minutes].map(([topic, minutesPracticed]) => ({ topic, minutesPracticed }));
}
