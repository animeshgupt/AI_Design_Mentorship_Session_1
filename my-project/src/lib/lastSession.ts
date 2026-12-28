import type { SessionRow } from '@/components/HomeWidgets';

/** How many items the "Last session" tile lists. */
export const LAST_SESSION_ITEMS = 5;

/** The latest items of a session (rows newest first), by name. An item played in several keys
 *  is logged once per key and named once here. */
export function latestItems(rows: Pick<SessionRow, 'topic'>[], limit = LAST_SESSION_ITEMS): string[] {
  return [...new Set(rows.map(r => r.topic))].slice(0, limit);
}
