'use client';

import { useEffect, useState } from 'react';
import type { GoalProgress } from '@/lib/goals';
import type { PracticeLogEntry } from '@/lib/notion';

function ratingLabel(avgRating: number | null): string {
  return avgRating === null ? 'no ratings yet' : `${avgRating.toFixed(1)}/5`;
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
          <div key={goal.id} className="rounded-md border border-border p-2.5 text-sm">
            <p className="font-medium text-foreground">{goalLabel(goal, log)}</p>
            <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
              <span>{goal.sessionsInWindow}x / {goal.windowDays}d</span>
              <span>{ratingLabel(goal.avgRating)}</span>
            </div>
            {goal.targetDate && (
              <p className="mt-1 text-xs text-muted-foreground">Target: {goal.targetDate}</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
