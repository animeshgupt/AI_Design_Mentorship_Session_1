'use client';

// One shared copy of your goals and practice items for the whole app, so every view (Home,
// Goals, Practice items, Tunes, Foundations, the session plan) shows the same thing and updates
// as soon as anything changes — no reload.
// - Every goal change goes through goalAction(), which saves it, reloads both and tells
//   onGoalsChanged listeners (Home uses that to rebuild today's plan around the new goal).
// - Anything else that changes the practice log (a logged session, a new item from chat or the
//   tune player) calls refresh(). If that reload finds the active goals changed (a goal set in
//   the coach chat, say), the listeners are told too.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { GoalProgress } from '@/lib/goals';
import type { PracticeLogEntry } from '@/lib/notion';

export const MIGRATION_NOTE =
  'Goals need a one-time update in Supabase before they can be saved: run supabase/migrations/20261214_goals_simplify.sql in the SQL Editor.';

export type GoalsData = { configured: boolean; migrated: boolean; goals: GoalProgress[]; focusId: string | null };

type PracticeData = {
  goals: GoalsData | null;
  goalsError: string;
  log: PracticeLogEntry[] | null;
  logError: string;
  onGoalsChanged: (fn: () => void) => () => void; // subscribe; returns unsubscribe
  refresh: () => Promise<boolean>; // true: the active goals changed, and the listeners were told
  goalAction: (method: 'POST' | 'PATCH' | 'DELETE', body: object) => Promise<void>; // throws with a readable message
  planChanged: () => void; // something else today's plan is built from changed (teacher's work)
};

const Ctx = createContext<PracticeData | null>(null);

export function PracticeDataProvider({ children }: { children: ReactNode }) {
  const [goals, setGoals] = useState<GoalsData | null>(null);
  const [goalsError, setGoalsError] = useState('');
  const [log, setLog] = useState<PracticeLogEntry[] | null>(null);
  const [logError, setLogError] = useState('');
  const listeners = useRef(new Set<() => void>());
  // The active goals as last loaded ("id:position" list), to notice a change from anywhere
  const activeKey = useRef<string | null>(null);
  const onGoalsChanged = useCallback((fn: () => void) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);

  const refresh = useCallback(async () => {
    let told = false;
    await Promise.all([
      fetch('/api/goals')
        .then(r => r.json())
        .then(j => {
          if (j.error) throw new Error(j.error);
          setGoals(j);
          setGoalsError('');
          const key = (j.goals as GoalProgress[])
            .filter(g => g.status === 'active')
            .map(g => `${g.id}:${g.position}`)
            .sort()
            .join(',');
          const changed = activeKey.current !== null && activeKey.current !== key;
          activeKey.current = key;
          if (changed) listeners.current.forEach(fn => fn());
          told = changed;
        })
        .catch(e => setGoalsError(e.message || "Couldn't load your goals")),
      fetch('/api/inventory')
        .then(r => r.json())
        .then(j => {
          if (!Array.isArray(j.log)) throw new Error(j.error || "Couldn't load your practice items");
          setLog(j.log);
          setLogError('');
        })
        .catch(e => setLogError(e.message)),
    ]);
    return told;
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const goalAction = useCallback(
    async (method: 'POST' | 'PATCH' | 'DELETE', body: object) => {
      const res = await fetch('/api/goals', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.needsMigration ? MIGRATION_NOTE : j.error || 'Something went wrong');
      const before = activeKey.current;
      await refresh();
      // refresh() already told the listeners if the active goals changed; tell them about any other change
      if (activeKey.current === before) listeners.current.forEach(fn => fn());
    },
    [refresh]
  );

  const planChanged = useCallback(() => listeners.current.forEach(fn => fn()), []);

  const value = useMemo(
    () => ({ goals, goalsError, log, logError, onGoalsChanged, refresh, goalAction, planChanged }),
    [goals, goalsError, log, logError, onGoalsChanged, refresh, goalAction, planChanged]
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePracticeData(): PracticeData {
  const v = useContext(Ctx);
  if (!v) throw new Error('usePracticeData must be used inside PracticeDataProvider');
  return v;
}
