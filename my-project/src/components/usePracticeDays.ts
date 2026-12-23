'use client';

// How many days a week you mean to practise, remembered in this browser. One number for the week
// on Today, the pace of your goals and the account menu, so all three always agree.

import { useCallback, useSyncExternalStore } from 'react';
import { personStorage } from '@/lib/personStorage';

const KEY = 'practice-days-per-week';
const CHANGE = 'practice-days-change';
export const USUAL_DAYS = 6;

function read(): number {
  try {
    const n = Number(personStorage.getItem(KEY));
    return n >= 1 && n <= 7 ? n : USUAL_DAYS;
  } catch {
    return USUAL_DAYS;
  }
}

function subscribe(cb: () => void) {
  window.addEventListener(CHANGE, cb);
  return () => window.removeEventListener(CHANGE, cb);
}

export function usePracticeDays(): [number, (n: number) => void] {
  const days = useSyncExternalStore(subscribe, read, () => USUAL_DAYS);
  const setDays = useCallback((n: number) => {
    personStorage.setItem(KEY, String(Math.min(7, Math.max(1, Math.round(n) || USUAL_DAYS))));
    window.dispatchEvent(new Event(CHANGE));
  }, []);
  return [days, setDays];
}
