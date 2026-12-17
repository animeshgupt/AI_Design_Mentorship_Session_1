// Client-side: the "Adaptive coach" setting (this device, on by default) and the coach changes
// you put back to the usual way today. Off = the plan is built exactly as before the coach.

import { localDateKey } from '@/lib/dates';

const KEY = 'jazz-coach:adaptive-coach';
const SKIP_PREFIX = 'jazz-coach:coach-skip:';
const listeners = new Set<() => void>();

export function adaptiveCoachOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setAdaptiveCoach(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {}
  listeners.forEach(l => l());
}

export function subscribeAdaptiveCoach(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** "kind:goalId" changes you undid today. */
export function skippedToday(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SKIP_PREFIX + localDateKey()) ?? '[]');
  } catch {
    return [];
  }
}

export function skipToday(entry: string) {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(SKIP_PREFIX) && k !== SKIP_PREFIX + localDateKey()) localStorage.removeItem(k);
    localStorage.setItem(SKIP_PREFIX + localDateKey(), JSON.stringify([...new Set([...skippedToday(), entry])]));
  } catch {}
}

/** The plan request's query for the coach: off, or the changes to skip. */
export function coachQuery(): string {
  if (!adaptiveCoachOn()) return 'coach=off';
  const skip = skippedToday();
  return skip.length ? `skip=${encodeURIComponent(skip.join(','))}` : '';
}
