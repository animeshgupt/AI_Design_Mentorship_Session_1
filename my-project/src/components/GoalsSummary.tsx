'use client';

import { useEffect, useState } from 'react';
import type { GoalProgress } from '@/lib/goals';
import type { PracticeLogEntry } from '@/lib/notion';

function ratingLabel(avgRating: number | null): string {
  return avgRating === null ? 'no ratings yet' : `avg ${avgRating.toFixed(1)}`;
}

function dueLabel(targetDate: string): string {
  // Avoid UTC parsing shifting the date a day off in local time.
  const [y, m, d] = targetDate.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// Goals have no name — label is always derived from their topics.
function goalLabel(goal: GoalProgress, log: PracticeLogEntry[]): string {
  const names = goal.topicIds.map(id => log.find(e => e.id === id)?.topic ?? id);
  return names.join(', ') || 'Untitled goal';
}

export default function GoalsSummary() {
  const [goals, setGoals] = useState<GoalProgress[] | null>(null);
  const [log, setLog] = useState<PracticeLogEntry[]>([]);

  useEffect(() => {
    Promise.all([
      fetch('/api/goals').then(res => res.json()),
      fetch('/api/inventory').then(res => res.json()),
    ])
      .then(([goalsJson, invJson]) => {
        setGoals(goalsJson.configured ? goalsJson.goals : []);
        setLog(invJson.log ?? []);
      })
      .catch(() => setGoals([]));
  }, []);

  if (!goals || goals.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium tracking-wider text-muted-foreground uppercase">Goals</span>
      <div className="flex flex-col gap-2">
        {goals.map(goal => (
          <div key={goal.id} className="rounded-inset border border-border p-2.5">
            {/* 1. What the goal is */}
            <p className="line-clamp-2 text-sm font-medium text-foreground" title={goalLabel(goal, log)}>
              {goalLabel(goal, log)}
            </p>
            {/* 2. Neglect signal — the number to notice */}
            <p className="mt-1 text-sm text-foreground">
              <span className="font-semibold tabular-nums">{goal.sessionsInWindow}</span>{' '}
              {goal.sessionsInWindow === 1 ? 'session' : 'sessions'}
              <span className="text-muted-foreground"> · last {goal.windowDays}d</span>
            </p>
            {/* 3–4. Quiet context; date only when set */}
            <p className="mt-0.5 text-xs text-muted-foreground">
              {ratingLabel(goal.avgRating)}
              {goal.targetDate && <> · {dueLabel(goal.targetDate)}</>}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
