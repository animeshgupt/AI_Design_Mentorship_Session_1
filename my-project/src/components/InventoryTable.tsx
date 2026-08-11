'use client';

import { useEffect, useState } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { X } from 'lucide-react';
import type { PracticeLogEntry } from '@/lib/notion';
import type { GoalProgress } from '@/lib/goals';

const inputClass =
  'w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30';

function ratingLabel(avgRating: number | null): string {
  return avgRating === null ? 'no ratings yet' : `${avgRating.toFixed(1)} / 5 avg`;
}

// Goals have no name — label is always derived from their topics.
function goalLabel(goal: { topicIds: string[] }, log: PracticeLogEntry[]): string {
  const names = goal.topicIds.map(id => log.find(e => e.id === id)?.topic ?? id);
  return names.join(', ') || 'Untitled goal';
}

async function requestJson(url: string, init: RequestInit): Promise<any> {
  const res = await fetch(url, init);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
  return json;
}

async function patchGoal(id: string, patch: Record<string, unknown>) {
  await requestJson('/api/goals', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, ...patch }),
  });
}

function GoalCard({
  goal,
  log,
  onChanged,
  onDelete,
  onError,
}: {
  goal: GoalProgress;
  log: PracticeLogEntry[];
  onChanged: () => void;
  onDelete: (id: string) => void;
  onError: (message: string) => void;
}) {
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-6">
        <div className="flex flex-col gap-0.5">
          <span className="text-sm font-medium text-foreground">{goalLabel(goal, log)}</span>
          <span className="text-xs text-muted-foreground">
            {goal.sessionsInWindow} session{goal.sessionsInWindow === 1 ? '' : 's'} / last {goal.windowDays}d ·{' '}
            {ratingLabel(goal.avgRating)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={goal.targetDate ?? ''}
            onChange={async e => {
              try {
                await patchGoal(goal.id, { targetDate: e.target.value || null });
                onChanged();
              } catch (err: any) {
                onError(err.message);
              }
            }}
            className={`${inputClass} w-auto`}
          />
          <Button variant="ghost" size="sm" onClick={() => onDelete(goal.id)}>
            Delete
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function InventoryTable() {
  const [log, setLog] = useState<PracticeLogEntry[] | null>(null);
  const [goals, setGoals] = useState<GoalProgress[] | null>(null);
  const [goalsConfigured, setGoalsConfigured] = useState(true);
  const [error, setError] = useState('');
  const [goalError, setGoalError] = useState('');
  const [creatingFor, setCreatingFor] = useState<string | null>(null);
  const [newTargetDate, setNewTargetDate] = useState('');

  function load() {
    Promise.all([
      fetch('/api/inventory').then(res => res.json()),
      fetch('/api/goals').then(res => res.json()),
    ])
      .then(([invJson, goalsJson]) => {
        if (invJson.error) throw new Error(invJson.error);
        setLog(invJson.log);
        setGoalsConfigured(goalsJson.configured ?? true);
        setGoals(goalsJson.goals ?? []);
      })
      .catch(e => setError(e.message));
  }

  useEffect(load, []);

  function goalsForItem(id: string): GoalProgress[] {
    return (goals ?? []).filter(g => g.topicIds.includes(id));
  }

  async function removeFromGoal(itemId: string, goalId: string) {
    const goal = goals!.find(g => g.id === goalId)!;
    try {
      await patchGoal(goalId, { topicIds: goal.topicIds.filter(id => id !== itemId) });
      setGoalError('');
      load();
    } catch (err: any) {
      setGoalError(err.message);
    }
  }

  async function createGoalForItem(itemId: string) {
    try {
      await requestJson('/api/goals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topicIds: [itemId], targetDate: newTargetDate || null }),
      });
      setGoalError('');
      setCreatingFor(null);
      setNewTargetDate('');
      load();
    } catch (err: any) {
      setGoalError(err.message);
    }
  }

  async function deleteGoal(id: string) {
    try {
      await requestJson('/api/goals', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      setGoalError('');
      load();
    } catch (err: any) {
      setGoalError(err.message);
    }
  }

  if (error) {
    return <p className="text-sm text-destructive">{error}</p>;
  }

  if (!log || !goals) {
    return <p className="text-sm text-muted-foreground">Loading inventory…</p>;
  }

  if (!log.length) {
    return (
      <p className="text-sm text-muted-foreground">
        No practice items yet. Add some via the chat.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {goalError && <p className="text-sm text-destructive">{goalError}</p>}

      {goalsConfigured && goals.length > 0 && (
        <div className="flex flex-col gap-2">
          {goals.map(goal => (
            <GoalCard key={goal.id} goal={goal} log={log} onChanged={load} onDelete={deleteGoal} onError={setGoalError} />
          ))}
        </div>
      )}

      <div className="max-h-[32rem] overflow-y-auto rounded-md border border-border">
        <Table>
          <TableHeader className="sticky top-0 z-10 bg-card">
            <TableRow>
              <TableHead className="whitespace-normal">Topic</TableHead>
              <TableHead className="text-right">Times</TableHead>
              <TableHead className="text-right">Minutes</TableHead>
              <TableHead>Last Practiced</TableHead>
              <TableHead>Rating</TableHead>
              <TableHead className="whitespace-normal">Notes</TableHead>
              {goalsConfigured && <TableHead className="whitespace-normal">Goal</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {log.map((item, i) => (
              <TableRow key={item.id} className={i % 2 === 1 ? 'bg-muted/30' : undefined}>
                <TableCell className="max-w-[16rem] min-w-[10rem] whitespace-normal font-medium">
                  {item.topic}
                </TableCell>
                <TableCell className="text-right text-muted-foreground">{item.timesPracticed}</TableCell>
                <TableCell className="text-right text-muted-foreground">{item.totalMinutes}</TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {item.lastPracticed || '—'}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {item.selfRating ? (
                    <span aria-label={`${item.selfRating} out of 5`}>
                      {'★'.repeat(item.selfRating)}
                      <span className="text-muted-foreground">{'☆'.repeat(5 - item.selfRating)}</span>
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="min-w-[12rem] whitespace-normal text-muted-foreground">
                  {item.notes || '—'}
                </TableCell>
                {goalsConfigured && (
                  <TableCell className="min-w-[14rem] whitespace-normal">
                    <div className="flex flex-wrap items-center gap-1">
                      {goalsForItem(item.id).map(g => (
                        <Badge key={g.id} variant="outline" className="gap-1">
                          {g.targetDate ? `Due ${g.targetDate}` : goalLabel(g, log)}
                          <button
                            aria-label={`Remove from goal`}
                            onClick={() => removeFromGoal(item.id, g.id)}
                          >
                            <X className="size-3" />
                          </button>
                        </Badge>
                      ))}

                      {creatingFor === item.id ? (
                        <div className="mt-1 flex w-full items-center gap-1">
                          <input
                            type="date"
                            value={newTargetDate}
                            onChange={e => setNewTargetDate(e.target.value)}
                            autoFocus
                            className={`${inputClass} w-auto`}
                          />
                          <Button size="sm" onClick={() => createGoalForItem(item.id)} disabled={!newTargetDate}>
                            Confirm
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setCreatingFor(null)}>
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setNewTargetDate('');
                            setCreatingFor(item.id);
                          }}
                        >
                          + Add goal
                        </Button>
                      )}
                    </div>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
