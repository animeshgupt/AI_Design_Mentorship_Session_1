// Client-side: the coach changes you undid today (this device). The adaptive coach itself is always on.

import { localDateKey } from '@/lib/dates';
import { personStorage } from '@/lib/personStorage';

const SKIP_PREFIX = 'jazz-coach:coach-skip:';

/** "kind:goalId" changes you undid today. */
export function skippedToday(): string[] {
  try {
    return JSON.parse(personStorage.getItem(SKIP_PREFIX + localDateKey()) ?? '[]');
  } catch {
    return [];
  }
}

export function skipToday(entry: string) {
  try {
    for (const k of personStorage.keys()) if (k.startsWith(SKIP_PREFIX) && k !== SKIP_PREFIX + localDateKey()) personStorage.removeItem(k);
    personStorage.setItem(SKIP_PREFIX + localDateKey(), JSON.stringify([...new Set([...skippedToday(), entry])]));
  } catch {}
}

/** The plan request's query for the coach: the changes to skip. */
export function coachQuery(): string {
  const skip = skippedToday();
  return skip.length ? `skip=${encodeURIComponent(skip.join(','))}` : '';
}
