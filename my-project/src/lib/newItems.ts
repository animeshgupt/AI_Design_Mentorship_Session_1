// New practice items: ones you've just added (in the coach chat or on Practice items) that haven't
// been played yet and don't belong to a goal. They're in an upcoming plan for sure, oldest first.
// How many join one session isn't fixed: it follows your goals (no pure I/O here, client-safe).
//   - No active goals: nothing competes for the time, so up to NEW_ITEMS_MAX.
//   - The focus goal is due within DEADLINE_DAYS: 1, so the goal keeps the session.
//   - Otherwise 2, or 3 when a backlog of BACKLOG or more is waiting.
// The adaptive coach can pick another number (0 to NEW_ITEMS_MAX) with a reason, which you can undo.

import type { PracticeLogEntry } from '@/lib/notion';
import { STARTER_PREFIX } from '@/lib/starter';

export const NEW_ITEMS_MAX = 4;
export const NEW_ITEM_MINUTES = 5;
export const DEADLINE_DAYS = 14;
export const BACKLOG = 6;

/** Every new item waiting for its first go, oldest first. */
export function waitingNewItems(log: PracticeLogEntry[]): PracticeLogEntry[] {
  return log
    .filter(e => !e.id.startsWith(STARTER_PREFIX) && !e.forTune && !e.tune && !e.timesPracticed && !e.lastPracticed)
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/** How many new items today's session takes when the coach doesn't say otherwise. */
export function usualNewItemCount(s: { waiting: number; activeGoals: number; focusTargetDate?: string | null; today: string }): number {
  const want =
    s.activeGoals === 0
      ? NEW_ITEMS_MAX
      : s.focusTargetDate && daysBetween(s.today, s.focusTargetDate) <= DEADLINE_DAYS
        ? 1
        : s.waiting >= BACKLOG
          ? 3
          : 2;
  return Math.min(s.waiting, want);
}
