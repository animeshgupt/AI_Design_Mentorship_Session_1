// A practice session in progress, saved per day in this browser so a refresh, a swipe back or a
// crash doesn't lose it: the items (chat edits included), where you are, the time on each item
// and tempo changes. Cleared once the session is logged or discarded, or a new plan replaces it.

import { localDateKey } from '@/lib/dates';
import type { KeyTimes } from '@/lib/keysPlayed';
import { personStorage } from '@/lib/personStorage';

export type SavedSession<Item = unknown> = {
  items: Item[];
  currentIndex: number;
  elapsedByItem: Record<string, number>; // seconds on each item so far
  actuals: Record<string, number>; // minutes for items marked done (what gets logged)
  changedTempos: Record<string, number>;
  keyTimes?: Record<string, KeyTimes>; // seconds on each key, for cards that have keys
  stage: 'playing' | 'review'; // review: every item done, waiting to be rated and logged
};

const PREFIX = 'jazz-coach:session:';

export function loadSession<Item>(): SavedSession<Item> | null {
  try {
    const raw = personStorage.getItem(PREFIX + localDateKey());
    return raw ? (JSON.parse(raw) as SavedSession<Item>) : null;
  } catch {
    return null;
  }
}

export function saveSession<Item>(session: SavedSession<Item>) {
  try {
    // Only today's session is worth resuming; drop earlier days'
    for (const k of personStorage.keys()) {
      if (k.startsWith(PREFIX) && k !== PREFIX + localDateKey()) personStorage.removeItem(k);
    }
    personStorage.setItem(PREFIX + localDateKey(), JSON.stringify(session));
  } catch {
    // Storage unavailable (private mode etc.): the session just won't survive a refresh
  }
}

export function clearSession() {
  try {
    personStorage.removeItem(PREFIX + localDateKey());
  } catch {
    // nothing to clear
  }
}
