// The goal check: run before every plan. Each goal that isn't finished must still point at
// something in your inventory: a tune goal at a tune in Tunes and its practice item, a skill goal
// at its Foundations concept (if it has one) and at least one practice item. A goal whose tune,
// skill or items were deleted or archived is left out of the plan and shown to you, so you
// choose: remove the goal, or put its practice item back. Nothing is removed on its own.
//
// Pure (no I/O): the caller passes the tunes it could find.

import { goalItems, type Goal } from './goals';
import { getConcept } from './library';
import type { PracticeLogEntry } from './notion';

/** A goal set a moment ago may not have its Notion item yet (Notion can lag): not flagged. */
export const GRACE_MINUTES = 10;

export type StaleReason = 'tune-gone' | 'skill-gone' | 'item-gone';

export type StaleGoal = {
  id: string;
  kind: Goal['kind'];
  status: Goal['status'];
  name: string;
  reason: StaleReason;
  message: string; // one plain sentence for the plan card
  canRestore: boolean; // the app can put the practice item back (tunes in Tunes, Foundations skills)
};

export function checkGoals(
  goals: Goal[],
  log: PracticeLogEntry[],
  opts: { tuneTitles: Record<string, string>; now?: Date }
): { live: Goal[]; stale: StaleGoal[] } {
  const now = (opts.now ?? new Date()).getTime();
  const live: Goal[] = [];
  const stale: StaleGoal[] = [];
  for (const g of goals) {
    if (g.status === 'done') {
      live.push(g);
      continue;
    }
    const concept = g.conceptId ? getConcept(g.conceptId) : undefined;
    const tuneTitle = g.tuneId ? opts.tuneTitles[g.tuneId] : undefined;
    const name = (g.kind === 'tune' ? tuneTitle ?? g.tuneId : g.label || concept?.name) || 'A goal';
    const fresh = now - new Date(g.createdAt).getTime() < GRACE_MINUTES * 60_000;
    const flag = (reason: StaleReason, message: string, canRestore: boolean) =>
      stale.push({ id: g.id, kind: g.kind, status: g.status, name, reason, message, canRestore });

    if (g.kind === 'tune' && !tuneTitle) {
      flag('tune-gone', `${name} is a goal, but the tune isn't in Tunes any more.`, false);
    } else if (g.kind === 'skill' && g.conceptId && !concept) {
      flag('skill-gone', `${name} is a goal, but its skill isn't in Foundations any more.`, false);
    } else if (!fresh && !hasOwnItem(g, log)) {
      const restorable = g.kind === 'tune' || !!concept;
      flag(
        'item-gone',
        `${name} is a goal, but its practice item was deleted or archived.`,
        restorable
      );
    } else {
      live.push(g);
    }
  }
  return { live, stale };
}

/** A tune goal needs the tune's own item; a skill goal needs at least one of its items. */
function hasOwnItem(g: Goal, log: PracticeLogEntry[]): boolean {
  if (g.kind === 'tune') return log.some(e => e.tune === g.tuneId);
  return goalItems(g, log).length > 0;
}
