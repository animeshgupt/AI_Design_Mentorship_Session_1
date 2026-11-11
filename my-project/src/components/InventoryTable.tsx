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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { X } from 'lucide-react';
import type { PracticeLogEntry } from '@/lib/notion';
import type { GoalProgress } from '@/lib/goals';
import { itemColor } from '@/components/SessionTimeline';

const inputClass =
  'w-full rounded-control border border-input bg-background px-2.5 py-1.5 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30';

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

// "2026-11-30" → "Due Nov 30" (parsed as a local date so it doesn't shift a day)
function dueLabel(targetDate: string | null): string {
  if (!targetDate) return 'No target date';
  const [y, m, d] = targetDate.split('-').map(Number);
  return `Due ${new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}

// Styled to match the item cards in the home screen's "Today's session" tile (SessionTimeline horizontal)
function GoalCard({
  goal,
  index,
  log,
  onChanged,
  onDelete,
  onError,
}: {
  goal: GoalProgress;
  index: number;
  log: PracticeLogEntry[];
  onChanged: () => void;
  onDelete: (id: string) => void;
  onError: (message: string) => void;
}) {
  const label = goalLabel(goal, log);
  return (
    <li className="flex w-72 shrink-0 snap-start flex-col gap-3 rounded-inset bg-muted/40 p-4 ring-1 ring-border">
      {/* Header: number + due date, quiet delete in the corner */}
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
          <span
            className="flex size-6 items-center justify-center rounded-full bg-background text-xs font-semibold text-foreground"
            style={{ boxShadow: `0 0 0 2px ${itemColor(index)}` }}
          >
            {index + 1}
          </span>
          {dueLabel(goal.targetDate)}
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Delete goal: ${label}`}
          onClick={() => onDelete(goal.id)}
          className="-mr-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive pointer-coarse:size-11"
        >
          <X />
        </Button>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="line-clamp-2 text-sm font-medium text-foreground" title={label}>
          {label}
        </span>
        <p className="text-xs text-muted-foreground">
          {goal.sessionsInWindow} session{goal.sessionsInWindow === 1 ? '' : 's'} / last {goal.windowDays}d ·{' '}
          {ratingLabel(goal.avgRating)}
        </p>
      </div>

      {/* Target date — pinned to the bottom so every card's picker lines up */}
      <div className="mt-auto pt-1">
        <input
          type="date"
          aria-label={`Target date for ${label}`}
          value={goal.targetDate ?? ''}
          onChange={async e => {
            try {
              await patchGoal(goal.id, { targetDate: e.target.value || null });
              onChanged();
            } catch (err: any) {
              onError(err.message);
            }
          }}
          className={inputClass}
        />
      </div>
    </li>
  );
}

// The Library frame — used for the table and for its loading/error/empty states
function LibraryCard({ children }: { children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Library</CardTitle>
        <CardDescription>All practice items pulled from Notion — add any to a goal from the Goal column</CardDescription>
      </CardHeader>
      <CardContent>{children}</CardContent>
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
    return (
      <LibraryCard>
        <p className="text-sm text-destructive">{error}</p>
      </LibraryCard>
    );
  }

  if (!log || !goals) {
    return (
      <LibraryCard>
        <p className="text-sm text-muted-foreground">Loading library…</p>
      </LibraryCard>
    );
  }

  if (!log.length) {
    return (
      <LibraryCard>
        <p className="text-sm text-muted-foreground">No practice items yet. Add some via the chat.</p>
      </LibraryCard>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {goalError && <p className="text-sm text-destructive">{goalError}</p>}

      {/* Goals frame — its own card, separate from the Library table */}
      {goalsConfigured && goals.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Goals</CardTitle>
            <CardDescription>Progress over the last few weeks — change a target date or delete a goal here</CardDescription>
          </CardHeader>
          <CardContent>
            {/* Horizontal list — scrolls sideways once there are more goals than fit */}
            {/* p-0.5 keeps the cards' outline ring from being clipped by the scroll container */}
            <ol className="flex snap-x gap-3 overflow-x-auto p-0.5 pb-2">
              {goals.map((goal, i) => (
                <GoalCard
                  key={goal.id}
                  goal={goal}
                  index={i}
                  log={log}
                  onChanged={load}
                  onDelete={deleteGoal}
                  onError={setGoalError}
                />
              ))}
            </ol>
          </CardContent>
        </Card>
      )}

      <LibraryCard>
      <div className="max-h-[32rem] overflow-y-auto rounded-inset border border-border">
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
      </LibraryCard>
    </div>
  );
}
