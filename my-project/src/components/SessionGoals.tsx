'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { GoalProgress } from '@/lib/goals';
import type { PracticeLogEntry } from '@/lib/notion';

function ratingLabel(avgRating: number | null): string {
  return avgRating === null ? 'no ratings yet' : `${avgRating.toFixed(1)} / 5 avg`;
}

// Goals have no name — label is always derived from their topics.
function goalLabel(goal: GoalProgress, log: PracticeLogEntry[]): string {
  const names = goal.topicIds.map(id => log.find(e => e.id === id)?.topic ?? id);
  return names.join(', ') || 'Untitled goal';
}

// Read-only view of ongoing goals, surfaced on the Session tab for orientation
// before practicing. Editing (topic assignment, target date, delete) lives in
// the Inventory tab, where the topics themselves live — this is visibility only.
export default function SessionGoals() {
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
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Ongoing Goals</CardTitle>
        <CardDescription>Manage topics and target dates from the Inventory tab</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {goals.map(goal => (
          <div key={goal.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2.5 text-sm">
            <span className="font-medium text-foreground">{goalLabel(goal, log)}</span>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span>{goal.sessionsInWindow} session{goal.sessionsInWindow === 1 ? '' : 's'} / {goal.windowDays}d</span>
              <span>{ratingLabel(goal.avgRating)}</span>
              {goal.targetDate && <span>Due {goal.targetDate}</span>}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
