'use client';

// Goals: what you're working toward — a tune or a skill, with an optional target date. Up to 3
// are active (each session focuses on one), the rest wait in Up next, finished ones stay in Done.
// - GoalSheet: the one place a goal is started or edited: name, date and its practice items.
// - GoalButton: "Set as goal" / "Edit goal" on a tune (Tunes) or a concept (Foundations).
// - GoalsWidget: Home's Goals tile: the three slots in priority order.
// - GoalsPage: three ranked slots (add a tune, skill or practice item to an empty one), Up
//   next, and Done. Goals are added only from an empty slot. Practice items have their own page (PracticeItems.tsx).
// All of them read and change goals through the shared store (PracticeData.tsx), so every view
// updates at once.

import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronRight, Disc3, EllipsisVertical, ExternalLink, Headphones, Play, Plus, Target } from 'lucide-react';
import type { Tune } from '@/lib/tunes';
import { dayKey, ladderState, pacePlan, slotShare, type PacePlan, type ProgressRow } from '@/lib/tuneLadder';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getConcept, getPattern, ladderFor, library } from '@/lib/library';
import type { GoalProgress } from '@/lib/goals';
import type { PracticeLogEntry } from '@/lib/notion';
import { Meter, Widget } from '@/components/HomeWidgets';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PrepPicker, type PrepResponse } from '@/components/TunePrep';
import { MIGRATION_NOTE, usePracticeData } from '@/components/PracticeData';

const MAX_ACTIVE = 3;
const PRETICK = 3; // a new tune goal starts with the coach's top 3 ticked

const inputClass =
  'rounded-control border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/30';

// ─── Tune names and covers (fetched once, shared) ─────────────────────────────

type TuneSummary = Tune;
let tuneCache: Promise<TuneSummary[]> | null = null;

// ─── Ladder progress for every tune (for plans and the Listen task) ───────────

function useLadderRows(): ProgressRow[] {
  const { goals } = usePracticeData();
  const [rows, setRows] = useState<ProgressRow[]>([]);
  // Refetch whenever the shared store refreshes (a "Got it" in the tune player refreshes it)
  useEffect(() => {
    let live = true;
    fetch('/api/tunes/progress')
      .then(r => r.json())
      .then(j => live && setRows(j.rows ?? []))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [goals]);
  return rows;
}

const DAYS_KEY = 'practice-days-per-week';
function usePracticeDays(): [number, (n: number) => void] {
  const [days, setDays] = useState(() => {
    const n = typeof window === 'undefined' ? NaN : Number(localStorage.getItem(DAYS_KEY));
    return n >= 1 && n <= 7 ? n : 5;
  });
  return [
    days,
    (n: number) => {
      const v = Math.min(7, Math.max(1, Math.round(n) || 5));
      localStorage.setItem(DAYS_KEY, String(v));
      setDays(v);
    },
  ];
}

/** Listening, between sessions: 3 listens on 2+ recordings, counted on this device. */
function ListenTask({ tune, rows, compact = false }: { tune: Tune; rows: ProgressRow[]; compact?: boolean }) {
  const { refresh } = usePracticeData();
  const key = `tune-listens:${tune.id}`;
  const [listens, setListens] = useState<string[]>(() => {
    try {
      return typeof window === 'undefined' ? [] : JSON.parse(localStorage.getItem(key) ?? '[]');
    } catch {
      return [];
    }
  });
  const done = rows.some(r => r.tuneId === tune.id && r.rung === 'listen');
  const recs = tune.recordings.filter(r => r.youtubeId);
  if (done || !recs.length) return null;
  const heard = new Set(listens);
  // Point at a recording you haven't heard yet, until you've heard two
  const nextRec = (heard.size < 2 ? recs.find(r => !heard.has(r.youtubeId!)) : undefined) ?? recs[listens.length % recs.length];
  async function listened() {
    const next = [...listens, nextRec.youtubeId!];
    setListens(next);
    localStorage.setItem(key, JSON.stringify(next));
    if (next.length >= 3 && new Set(next).size >= 2) {
      await fetch('/api/tunes/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tuneId: tune.id, startBar: 0, endBar: 0, rung: 'listen', done: true }),
      }).catch(() => {});
      refresh();
    }
  }
  return (
    <div className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-xs', !compact && 'rounded-inset bg-muted/60 px-2.5 py-1.5')}>
      <Headphones className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span>
        Listen between sessions · {Math.min(listens.length, 3)}/3
        {heard.size < 2 ? ` · ${heard.size}/2 recordings` : ''}
      </span>
      <a
        href={`https://www.youtube.com/watch?v=${nextRec.youtubeId}`}
        target="_blank"
        rel="noopener noreferrer"
        onClick={e => e.stopPropagation()}
        className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:text-primary"
      >
        {nextRec.artist || 'Open a recording'}
        <ExternalLink className="size-3" aria-hidden />
      </a>
      <button
        type="button"
        onClick={e => {
          e.stopPropagation();
          void listened();
        }}
        className="rounded-control px-1.5 py-0.5 font-medium text-primary outline-none hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring"
      >
        I listened
      </button>
    </div>
  );
}

const STATUS_TEXT = { ahead: 'Ahead', 'on-track': 'On track', behind: 'Behind' } as const;

function PaceChip({ status }: { status: 'ahead' | 'on-track' | 'behind' | null }) {
  if (!status) return null;
  return (
    <Badge variant={status === 'behind' ? 'destructive' : status === 'ahead' ? 'default' : 'secondary'} className="font-normal">
      {STATUS_TEXT[status]}
    </Badge>
  );
}

/** The plan for a tune goal: today's pace and where it stands against its date. */
function planFor(opts: {
  tune: Tune | undefined;
  rows: ProgressRow[];
  targetDate: string | null;
  startedOn: string | null;
  slot: number;
  activeCount: number;
  days: number;
}): PacePlan | null {
  if (!opts.tune?.chordChanges.length) return null;
  const today = dayKey(new Date());
  const s = ladderState(opts.tune.chordChanges, opts.rows.filter(r => r.tuneId === opts.tune!.id), today);
  if (!s.remaining.length) return null;
  return pacePlan({
    remaining: s.remaining,
    done: s.done,
    total: s.total,
    today,
    targetDate: opts.targetDate,
    startedOn: opts.startedOn,
    practiceDaysPerWeek: opts.days,
    share: opts.slot < 0 ? slotShare(0, 3) / 2 : slotShare(opts.slot, opts.activeCount),
  });
}

/** The week-by-week outline in the goal sheet. */
function PlanOutline({ plan, slot, days, setDays }: { plan: PacePlan; slot: number; days: number; setDays: (n: number) => void }) {
  const [all, setAll] = useState(false);
  const weeks = all ? plan.weeks : plan.weeks.slice(0, 4);
  return (
    <section className="flex flex-col gap-2 rounded-inset border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm">Plan</h3>
        <PaceChip status={plan.status} />
      </div>
      <small className="text-muted-foreground">
        One new step a session, plus a short recap. {slot < 0 ? 'Once it has a slot, ' : `In slot ${slot + 1}, `}about{' '}
        {plan.sessionsPerWeek} session{plan.sessionsPerWeek === 1 ? '' : 's'} a week go to it
        {plan.stepsPerWeek > plan.sessionsPerWeek ? `, ${plan.stepsPerWeek} steps a week to meet the date` : ''}. Done around{' '}
        {shortDate(plan.finishBy ?? '')}.
      </small>
      {plan.status === 'behind' && plan.suggestedDate && (
        <small className="text-destructive">
          That date is tight. Rather than cram, try {shortDate(plan.suggestedDate)}.
        </small>
      )}
      <ol className="flex flex-col gap-1 text-sm">
        {weeks.map(w => (
          <li key={w.label} className="flex gap-2">
            <span className="w-16 shrink-0 text-muted-foreground">{w.label}</span>
            <span>{w.text}</span>
          </li>
        ))}
      </ol>
      {plan.weeks.length > 4 && (
        <Button size="xs" variant="ghost" className="self-start text-muted-foreground" onClick={() => setAll(a => !a)}>
          {all ? 'Show less' : `Show all ${plan.weeks.length} weeks`}
        </Button>
      )}
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        I practise about
        <input
          type="number"
          min={1}
          max={7}
          value={days}
          onChange={e => setDays(Number(e.target.value))}
          className={`${inputClass} w-14 py-0.5 text-xs`}
        />
        days a week
      </label>
    </section>
  );
}

function useTunes(): TuneSummary[] {
  const [tunes, setTunes] = useState<TuneSummary[]>([]);
  useEffect(() => {
    tuneCache ??= fetch('/api/tunes')
      .then(r => r.json())
      .then(j => (j.tunes ?? []) as TuneSummary[])
      .catch(() => []);
    tuneCache.then(setTunes);
  }, []);
  return tunes;
}

// What a goal is for: a tune, a Foundations skill, or (made from a practice item with no
// concept) just that item. fromItemId: start it from an existing practice item, which becomes
// the goal's first item, keeping its history and pattern.
export type GoalTarget =
  | { tuneId: string; fromItemId?: string }
  | { conceptId: string; fromItemId?: string; label?: string }
  | { itemId: string; label: string };

function sameTarget(goal: GoalProgress, target: GoalTarget): boolean {
  if ('tuneId' in target) return goal.tuneId === target.tuneId;
  if ('conceptId' in target) return goal.conceptId === target.conceptId;
  return false; // a goal made from an item is always new
}

function goalTitle(goal: GoalProgress, tunes: TuneSummary[]): string {
  if (goal.kind === 'tune') return tunes.find(t => t.id === goal.tuneId)?.title ?? goal.tuneId ?? 'Tune';
  return goal.label || getConcept(goal.conceptId ?? '')?.name || 'Skill';
}

function shortDate(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function finishedText(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

// A goal's practice items (same rule as goalItems in lib/goals.ts, which is server-only):
// the tune's own item, plus items whose Tune field is "for:<tune id>", "for:skill:<concept>"
// or, for a skill with no concept, "for:goal:<goal id>"
function itemsForGoal(goal: GoalProgress, log: PracticeLogEntry[]): PracticeLogEntry[] {
  const ref = goal.kind === 'tune' ? goal.tuneId ?? '' : goal.conceptId ? `skill:${goal.conceptId}` : `goal:${goal.id}`;
  return log.filter(e => e.forTune === ref || (goal.kind === 'tune' && e.tune === goal.tuneId));
}

// Edit: a concept-less skill goal is found by id through targetOf → goalId
function targetOf(goal: GoalProgress): GoalTarget {
  if (goal.kind === 'tune') return { tuneId: goal.tuneId ?? '' };
  return goal.conceptId ? { conceptId: goal.conceptId } : { itemId: `goal:${goal.id}`, label: goal.label };
}

/** "Make this a goal" on a practice item: a tune goal for its tune, else a skill goal. */
export function targetFromItem(item: PracticeLogEntry): GoalTarget {
  const tune = item.tune || (item.forTune && !/^(skill|goal):/.test(item.forTune) ? item.forTune : '');
  if (tune) return { tuneId: tune, fromItemId: item.id };
  const concept = item.concepts?.find(c => getConcept(c));
  return concept ? { conceptId: concept, fromItemId: item.id, label: item.topic } : { itemId: item.id, label: item.topic };
}

// ─── The goal sheet ───────────────────────────────────────────────────────────

export function GoalSheet({
  target,
  open,
  onOpenChange,
}: {
  target: GoalTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { goals, goalAction } = usePracticeData();
  const tunes = useTunes();
  // An existing concept-less goal is addressed as itemId "goal:<id>" (see targetOf)
  const byId = target && 'itemId' in target && target.itemId.startsWith('goal:') ? target.itemId.slice(5) : undefined;
  const goal = target
    ? goals?.goals.find(g => g.status !== 'done' && (byId ? g.id === byId : sameTarget(g, target)))
    : undefined;
  const tuneId = target && 'tuneId' in target ? target.tuneId : undefined;
  const concept = target && 'conceptId' in target ? getConcept(target.conceptId) : undefined;
  const fromItemId = target && 'fromItemId' in target ? target.fromItemId : target && 'itemId' in target && !byId ? target.itemId : undefined;
  const presetLabel = target && 'label' in target ? target.label ?? '' : '';
  const tuneTitle = tuneId ? tunes.find(t => t.id === tuneId)?.title ?? 'this tune' : '';
  const name = tuneId ? tuneTitle : presetLabel || concept?.name || 'Skill';

  const [label, setLabel] = useState('');
  const [date, setDate] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [replaceId, setReplaceId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  // A fresh form each time the sheet opens, filled from the goal if there is one. Set while
  // rendering (not in an effect) so the first paint already shows the right values.
  const [openedFor, setOpenedFor] = useState('');
  const key = open && target ? JSON.stringify(target) : '';
  if (key !== openedFor) {
    setOpenedFor(key);
    setLabel(goal?.label ?? presetLabel);
    setDate(goal?.targetDate ?? '');
    setPicked(new Set());
    setReplaceId('');
    setError('');
    setNote('');
  }

  const active = goals?.goals.filter(g => g.status === 'active') ?? [];
  const full = !goal && active.length >= MAX_ACTIVE;
  // The pace plan, for tune goals: which slot it's in (or would take), and the date being set
  const ladderRows = useLadderRows();
  const [days, setDays] = usePracticeDays();
  const tuneObj = tuneId ? tunes.find(t => t.id === tuneId) : undefined;
  const activeSorted = [...active].sort((a, b) => a.position - b.position);
  const planSlot = goal
    ? goal.status === 'active'
      ? activeSorted.findIndex(g => g.id === goal.id)
      : -1
    : full && !replaceId
      ? -1
      : Math.min(active.length, MAX_ACTIVE - 1);
  const plan = planFor({
    tune: tuneObj,
    rows: ladderRows,
    targetDate: date || null,
    startedOn: goal ? dayKey(goal.createdAt) : dayKey(new Date()),
    slot: planSlot,
    activeCount: goal || full ? Math.max(1, active.length) : active.length + 1,
    days,
  });
  const notReady = !goals?.migrated;

  // New tune goal: tick the top suggestion of each section (up to PRETICK) once they load
  function preTick(data: PrepResponse) {
    if (goal) return;
    const existing = new Set(data.existing);
    setPicked(new Set(data.suggestions.filter(s => !existing.has(s.id)).slice(0, PRETICK).map(s => s.id)));
  }

  function toggle(id: string) {
    setPicked(p => {
      const next = new Set(p);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function act(fn: () => Promise<void>, close = true) {
    setBusy(true);
    setError('');
    try {
      await fn();
      if (close) onOpenChange(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const start = () =>
    act(() =>
      goalAction('POST', {
        tuneId,
        conceptId: concept?.id,
        fromItemId,
        label: label.trim() || undefined,
        targetDate: date || null,
        items: [...picked],
        replaceId: replaceId || undefined,
      })
    );

  const save = () =>
    act(() => goalAction('PATCH', { id: goal!.id, targetDate: date || null, ...(tuneId ? {} : { label: label.trim() || name }) }));

  const addSelected = () => {
    const n = picked.size;
    return act(async () => {
      await goalAction('PATCH', { id: goal!.id, addItems: [...picked] });
      setPicked(new Set());
      setNote(`Added ${n} to your practice items.`);
    }, false);
  };

  const firstRung = concept ? getPattern(ladderFor(concept.type)[0])?.name : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{goal ? `Edit goal: ${goal.label || name}` : `Start a goal: ${name}`}</DialogTitle>
          <DialogDescription>
            {goal
              ? goal.status === 'active'
                ? 'An active goal: sessions take turns focusing on it.'
                : 'Waiting in Up next: it becomes active when a slot frees up.'
              : tuneId
                ? 'Sessions built around this goal work on these practice items first, then the tune itself.'
                : 'Sessions built around this goal work on it in a new key or pattern each time.'}
          </DialogDescription>
        </DialogHeader>

        <div className="-mx-1 flex min-h-0 flex-col gap-4 overflow-y-auto px-1">
          {notReady && <p className="rounded-inset bg-muted px-3 py-2 text-sm text-muted-foreground">{MIGRATION_NOTE}</p>}

          {!tuneId && (
            <label className="flex flex-col gap-1 text-sm">
              Goal, in your words
              <input
                className={inputClass}
                value={label}
                onChange={e => setLabel(e.target.value)}
                placeholder={`e.g. ${name} in all 12 keys`}
              />
            </label>
          )}

          <label className="flex flex-col gap-1 text-sm">
            Target date (optional)
            <input type="date" className={`${inputClass} w-fit`} value={date} onChange={e => setDate(e.target.value)} />
          </label>

          {plan && <PlanOutline plan={plan} slot={planSlot} days={days} setDays={setDays} />}
          {tuneObj && <ListenTask tune={tuneObj} rows={ladderRows} />}

          {tuneId ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-sm">Practice items</h3>
              <small className="text-muted-foreground">
                {goal
                  ? `Practice these to make ${tuneTitle} easier. Tick more to add them.`
                  : `Practice these to make ${tuneTitle} easier. We've ticked the top 3.`}
              </small>
              <PrepPicker tuneId={tuneId} title={tuneTitle} picked={picked} onToggle={toggle} disabled={busy} onLoaded={preTick} />
              {goal && (
                <div className="flex flex-wrap items-center gap-3">
                  <Button size="sm" variant="outline" onClick={addSelected} disabled={!picked.size || busy}>
                    <Plus aria-hidden />
                    Add selected{picked.size ? ` (${picked.size})` : ''}
                  </Button>
                  {note && <small className="text-muted-foreground" role="status">{note}</small>}
                </div>
              )}
            </section>
          ) : (
            !goal && (
              <p className="text-sm text-muted-foreground">
                {fromItemId
                  ? 'This practice item becomes the goal\'s first item, keeping its history and pattern.'
                  : `Adds one practice item: ${label.trim() || name}${firstRung ? `, starting with ${firstRung}` : ''}.`}
              </p>
            )
          )}

          {full && (
            <div className="flex flex-col gap-2 rounded-inset bg-muted px-3 py-2 text-sm">
              <p>{MAX_ACTIVE} goals are already active, so this one goes to Up next.</p>
              <label className="flex flex-wrap items-center gap-2">
                Or make it active instead of
                <select className={inputClass} value={replaceId} onChange={e => setReplaceId(e.target.value)}>
                  <option value="">(keep it in Up next)</option>
                  {active.map(g => (
                    <option key={g.id} value={g.id}>
                      {goalTitle(g, tunes)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>

        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

        <DialogFooter className="gap-2 sm:justify-between">
          {goal ? (
            <>
              <div className="flex gap-2">
                <Button variant="ghost" disabled={busy} onClick={() => act(() => goalAction('PATCH', { id: goal.id, action: 'done' }))}>
                  <Check aria-hidden />
                  Mark done
                </Button>
                <Button variant="ghost" disabled={busy} onClick={() => act(() => goalAction('DELETE', { id: goal.id }))}>
                  Remove goal
                </Button>
              </div>
              <Button onClick={save} disabled={busy || notReady}>
                {busy ? 'Saving…' : 'Save'}
              </Button>
            </>
          ) : (
            <Button onClick={start} disabled={busy || notReady} className="sm:ml-auto">
              <Target aria-hidden />
              {busy
                ? 'Starting…'
                : tuneId && picked.size
                  ? `Start this goal with ${picked.size} practice item${picked.size === 1 ? '' : 's'}`
                  : 'Start this goal'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── "Set as goal" / "Edit goal" on a tune or a concept ──────────────────────

export function GoalButton({ target }: { target: GoalTarget }) {
  const { goals } = usePracticeData();
  const [open, setOpen] = useState(false);
  const goal = goals?.goals.find(g => sameTarget(g, target) && g.status !== 'done');
  const done = goals?.goals.find(g => sameTarget(g, target) && g.status === 'done');

  return (
    <div className="flex flex-wrap items-center gap-2">
      {goal && (
        <Badge variant={goal.status === 'active' ? 'default' : 'secondary'}>
          <Target aria-hidden />
          {goal.status === 'active' ? 'Active goal' : 'Goal: up next'}
        </Badge>
      )}
      <Button size="sm" variant="outline" disabled={!goals} onClick={() => setOpen(true)}>
        {!goal && <Target aria-hidden />}
        {goal ? 'Edit goal' : 'Set as goal'}
      </Button>
      {!goal && done?.finishedAt && <small className="text-muted-foreground">Done {finishedText(done.finishedAt)}</small>}
      <GoalSheet target={target} open={open} onOpenChange={setOpen} />
    </div>
  );
}

// ─── Home: the Goals widget ───────────────────────────────────────────────────

function Cover({ goal, tunes, size = 'size-10' }: { goal: GoalProgress; tunes: TuneSummary[]; size?: string }) {
  const url = goal.kind === 'tune' ? tunes.find(t => t.id === goal.tuneId)?.albumArt?.url : undefined;
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className={`${size} shrink-0 rounded-inset object-cover`} />
  ) : (
    <span className={`flex ${size} shrink-0 items-center justify-center rounded-inset bg-muted text-primary`} aria-hidden>
      <Target className="size-4" />
    </span>
  );
}

// Active goals in slot order (priority), and the goals waiting in Up next, in order
function arrange(goals: GoalProgress[]) {
  const byPos = (a: GoalProgress, b: GoalProgress) => a.position - b.position;
  return {
    slots: goals.filter(g => g.status === 'active').sort(byPos).slice(0, MAX_ACTIVE),
    next: goals.filter(g => g.status === 'next').sort(byPos),
    done: goals.filter(g => g.status === 'done').sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? '')),
  };
}

export function GoalsWidget({ onSeeAll, className }: { onSeeAll: () => void; className?: string }) {
  const { goals, goalsError } = usePracticeData();
  const tunes = useTunes();
  const ladderRows = useLadderRows();
  const [sheetFor, setSheetFor] = useState<GoalTarget | null>(null);
  const slots = goals ? arrange(goals.goals).slots : [];

  return (
    <Widget
      icon={<Target />}
      label="Goals"
      className={className}
      action={
        <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={onSeeAll}>
          See all
          <ChevronRight aria-hidden />
        </Button>
      }
    >
      {!goals ? (
        goalsError ? (
          <p className="text-sm text-destructive">{goalsError}</p>
        ) : (
          <div className="h-24 animate-pulse rounded-inset bg-muted/60" aria-busy="true" />
        )
      ) : (
        <ol className="flex flex-col gap-2">
          {!goals.migrated && <small className="text-muted-foreground">{MIGRATION_NOTE}</small>}
          {[0, 1, 2].map(i => {
            const g = slots[i];
            return (
              <li key={g?.id ?? `empty-${i}`}>
                {g ? (
                  <button
                    type="button"
                    onClick={() => setSheetFor(targetOf(g))}
                    className="flex w-full items-center gap-3 rounded-inset p-1.5 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="w-3 shrink-0 text-xs text-muted-foreground tabular-nums">{i + 1}</span>
                    <Cover goal={g} tunes={tunes} />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">{goalTitle(g, tunes)}</span>
                        {g.id === goals.focusId && <Badge variant="secondary">Today</Badge>}
                        {g.targetDate && <small className="ml-auto shrink-0 text-muted-foreground">by {shortDate(g.targetDate)}</small>}
                      </span>
                      {!!g.stepsTotal && <Meter value={g.stepsDone ?? 0} max={g.stepsTotal} className="h-1.5" />}
                      {g.nextStep && <small className="truncate text-muted-foreground">{g.nextStep}</small>}
                    </span>
                  </button>
                ) : null}
                {g?.kind === 'tune' && tunes.find(t => t.id === g.tuneId) && (
                  <div className="pl-8">
                    <ListenTask tune={tunes.find(t => t.id === g.tuneId)!} rows={ladderRows} compact />
                  </div>
                )}
                {!g && (
                  <button
                    type="button"
                    onClick={onSeeAll}
                    className="flex w-full items-center gap-3 rounded-inset border border-dashed border-border p-2 text-left text-sm text-muted-foreground outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="w-3 shrink-0 text-xs tabular-nums">{i + 1}</span>
                    <Plus className="size-4" aria-hidden />
                    Add goal
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <GoalSheet target={sheetFor} open={!!sheetFor} onOpenChange={o => !o && setSheetFor(null)} />
    </Widget>
  );
}

// ─── Adding a goal: pick a tune, a skill or a practice item ───────────────────

type PickKind = 'tune' | 'skill' | 'item';

// ─── Goal slot cards ──────────────────────────────────────────────────────────

const SLOT_SHELL = 'relative flex h-full flex-col overflow-hidden rounded-surface border transition duration-200 ease-out';

type DropTarget = {
  className?: string;
  dropping: boolean;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: () => void;
  onDrop: (e: React.DragEvent) => void;
};

function SlotNumber({ slot }: { slot: number }) {
  return (
    <span className="flex size-8 items-center justify-center rounded-full bg-background/80 text-sm font-semibold tabular-nums shadow-sm backdrop-blur">
      {slot + 1}
    </span>
  );
}

/** An empty slot: the same card shape, dashed, with one + button that offers a tune, skill or item. */
function EmptySlot({
  slot,
  onPick,
  className,
  dropping,
  ...drop
}: DropTarget & { slot: number; onPick: (kind: PickKind) => void }) {
  const [choosing, setChoosing] = useState(false);
  return (
    <li
      {...drop}
      className={cn(
        SLOT_SHELL,
        'min-h-64 items-center justify-center gap-3 border-2 border-dashed p-4',
        dropping ? 'border-primary bg-primary/5' : 'border-border',
        className
      )}
    >
      <span className="absolute top-3 left-3 opacity-60">
        <SlotNumber slot={slot} />
      </span>
      {slot === 0 && <small className="absolute top-4 left-14 text-muted-foreground">Main focus</small>}
      {choosing ? (
        <div className="flex flex-col items-center gap-2" role="group" aria-label="Add a goal">
          <small className="text-muted-foreground">Add a…</small>
          <div className="flex flex-wrap justify-center gap-1.5">
            {(
              [
                ['tune', 'Tune'],
                ['skill', 'Skill'],
                ['item', 'Practice item'],
              ] as const
            ).map(([k, label], n) => (
              <Button
                key={k}
                size="sm"
                variant="outline"
                autoFocus={n === 0}
                onClick={() => {
                  setChoosing(false);
                  onPick(k);
                }}
              >
                {label}
              </Button>
            ))}
          </div>
          <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => setChoosing(false)}>
            Cancel
          </Button>
        </div>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setChoosing(true)} aria-label={`Add a goal to slot ${slot + 1}`}>
          <Plus aria-hidden />
          Add goal
        </Button>
      )}
    </li>
  );
}

/** The kebab menu on a goal card: Edit, Mark done, Move to Up next, Remove (+ priority moves). */
function GoalMenu({ name, items }: { name: string; items: { label: string; onSelect: () => void; disabled?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className="relative"
      onBlur={e => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOpen(false)}
      onKeyDown={e => e.key === 'Escape' && setOpen(false)}
    >
      <Button
        size="icon-sm"
        variant="secondary"
        className="bg-background/80 shadow-sm backdrop-blur"
        aria-label={`Options for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
      >
        <EllipsisVertical aria-hidden />
      </Button>
      {open && (
        <div role="menu" className="absolute top-full right-0 z-20 mt-1 flex min-w-44 flex-col rounded-inset border border-border bg-popover p-1 shadow-lg">
          {items.map(it => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              disabled={it.disabled}
              onClick={() => {
                setOpen(false);
                it.onSelect();
              }}
              className="rounded-control px-2.5 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted disabled:opacity-40"
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function dueSoon(date: string | null): boolean {
  if (!date) return false;
  const days = (new Date(`${date}T00:00:00`).getTime() - Date.now()) / 86_400_000;
  return days <= 7;
}

/** A filled slot: a poster card — cover on top, then name, next step, progress and items. */
function SlotCard({
  goal: g,
  slot,
  tunes,
  items,
  isToday,
  busy,
  dragging,
  canRaise,
  canLower,
  dragProps,
  onEdit,
  onPractice,
  onAction,
  onMove,
  rows,
  activeCount,
  days,
  className,
  dropping,
  ...drop
}: DropTarget & {
  goal: GoalProgress;
  slot: number;
  tunes: TuneSummary[];
  items: PracticeLogEntry[];
  isToday: boolean;
  busy: boolean;
  dragging: boolean;
  canRaise: boolean;
  canLower: boolean;
  dragProps: React.HTMLAttributes<HTMLLIElement> & { draggable: boolean };
  onEdit: () => void;
  onPractice?: () => void;
  onAction: (method: 'PATCH' | 'DELETE', body: object) => void;
  onMove: (delta: number) => void;
  rows: ProgressRow[];
  activeCount: number;
  days: number;
}) {
  const name = goalTitle(g, tunes);
  const tune = g.kind === 'tune' ? tunes.find(t => t.id === g.tuneId) : undefined;
  const cover = tune?.albumArt?.url;
  const pace = g.targetDate
    ? planFor({ tune, rows, targetDate: g.targetDate, startedOn: dayKey(g.createdAt), slot, activeCount, days })
    : null;
  const pct = g.stepsTotal ? Math.round(((g.stepsDone ?? 0) / g.stepsTotal) * 100) : null;
  const main = slot === 0;
  return (
    <li
      {...dragProps}
      {...drop}
      className={cn(
        SLOT_SHELL,
        'group cursor-grab bg-card shadow-sm active:cursor-grabbing',
        'motion-safe:hover:-translate-y-1 hover:shadow-lg',
        dropping ? 'border-primary ring-2 ring-primary' : main ? 'border-primary/40' : 'border-border',
        dragging && 'opacity-50',
        className
      )}
    >
      {/* Poster: the album cover, or a concept glyph on a soft theme gradient */}
      <div className={cn('relative w-full overflow-hidden bg-muted', main ? 'aspect-[21/9]' : 'aspect-video')}>
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cover} alt="" draggable={false} className="size-full object-cover" />
        ) : (
          <div className="flex size-full items-center justify-center bg-linear-to-br from-primary/25 via-primary/10 to-muted text-primary" aria-hidden>
            {g.kind === 'tune' ? <Disc3 className="size-14 opacity-70" /> : <Target className="size-14 opacity-70" />}
          </div>
        )}
        <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
          <span className="flex items-center gap-2">
            <SlotNumber slot={slot} />
            {main && <Badge>Main focus</Badge>}
            {isToday && <Badge variant="secondary">Today</Badge>}
          </span>
          <span className="flex items-center gap-1.5">
            {g.targetDate && (
              <span
                className={cn(
                  'rounded-control px-2 py-0.5 text-xs font-medium shadow-sm backdrop-blur',
                  dueSoon(g.targetDate) ? 'bg-destructive/90 text-white' : 'bg-background/80'
                )}
              >
                by {shortDate(g.targetDate)}
              </span>
            )}
            <GoalMenu
              name={name}
              items={[
                { label: 'Edit', onSelect: onEdit },
                { label: 'Mark done', onSelect: () => onAction('PATCH', { id: g.id, action: 'done' }), disabled: busy },
                { label: 'Move to Up next', onSelect: () => onAction('PATCH', { id: g.id, action: 'later' }), disabled: busy },
                { label: 'Raise priority', onSelect: () => onMove(-1), disabled: busy || !canRaise },
                { label: 'Lower priority', onSelect: () => onMove(1), disabled: busy || !canLower },
                { label: 'Remove', onSelect: () => onAction('DELETE', { id: g.id }), disabled: busy },
              ]}
            />
          </span>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex flex-col gap-0.5">
          <small className="text-muted-foreground">{g.kind === 'tune' ? 'Tune' : 'Skill'}</small>
          <h3 className="truncate">{name}</h3>
        </div>
        {g.nextStep &&
          (onPractice ? (
            <button
              type="button"
              onClick={onPractice}
              className="flex items-center gap-2 self-start rounded-control text-left text-sm outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
              title="Plan today's session around this goal"
            >
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                <Play className="size-3 fill-current" aria-hidden />
              </span>
              {g.nextStep}
            </button>
          ) : (
            <p className="text-sm">{g.nextStep}</p>
          ))}
        {pct !== null && (
          <div className="flex items-center gap-2">
            <Meter value={g.stepsDone ?? 0} max={g.stepsTotal!} className="h-1.5 flex-1" />
            <small className="w-9 text-right text-muted-foreground tabular-nums">{pct}%</small>
            <PaceChip status={pace?.status ?? null} />
          </div>
        )}
        {tune && <ListenTask tune={tune} rows={rows} />}
        <div className="mt-auto flex flex-wrap gap-1">
          {items.slice(0, 3).map(e => (
            <Badge key={e.id} variant="outline" className="max-w-full truncate font-normal">
              {e.topic}
            </Badge>
          ))}
          {items.length > 3 && (
            <Badge variant="secondary" className="font-normal">
              +{items.length - 3}
            </Badge>
          )}
          {items.length === 0 && <small className="text-muted-foreground">No practice items yet</small>}
        </div>
      </div>
    </li>
  );
}

// One picker for every way to add a goal: tabs for a tune, a skill or a practice item
function GoalPicker({
  kind: openKind,
  onClose,
  onChoose,
}: {
  kind: PickKind | null; // the tab it opens on; null: closed
  onClose: () => void;
  onChoose: (target: GoalTarget) => void;
}) {
  const { goals, log } = usePracticeData();
  const tunes = useTunes();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<PickKind>('tune');
  const [openedOn, setOpenedOn] = useState<PickKind | null>(null);
  const open = !!openKind;
  if (openKind !== openedOn) {
    setOpenedOn(openKind);
    if (openKind) {
      setKind(openKind);
      setQuery('');
    }
  }
  const current = (goals?.goals ?? []).filter(g => g.status !== 'done');
  const q = query.trim().toLowerCase();
  const match = (s: string) => !q || s.toLowerCase().includes(q);

  let rows: { key: string; label: string; detail?: string; target: GoalTarget }[] = [];
  if (kind === 'tune') {
    const taken = new Set(current.map(g => g.tuneId));
    rows = tunes.filter(t => !taken.has(t.id) && match(t.title)).map(t => ({ key: t.id, label: t.title, target: { tuneId: t.id } }));
  } else if (kind === 'skill') {
    const taken = new Set(current.map(g => g.conceptId));
    rows = library.concepts
      .filter(c => c.type !== 'interval' && !taken.has(c.id) && match(c.name))
      .map(c => ({ key: c.id, label: c.name, detail: c.family, target: { conceptId: c.id } }));
  } else if (kind === 'item') {
    const inGoals = new Set(current.flatMap(g => itemsForGoal(g, log ?? []).map(e => e.id)));
    rows = (log ?? [])
      .filter(e => !inGoals.has(e.id) && match(e.topic))
      .map(e => ({ key: e.id, label: e.topic, detail: e.source || undefined, target: targetFromItem(e) }));
  }


  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="flex max-h-[80vh] flex-col gap-3 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add a goal</DialogTitle>
          <DialogDescription>
            {kind === 'item' ? 'It becomes the goal’s first practice item and keeps its history.' : 'Then set a date and its practice items.'}
          </DialogDescription>
        </DialogHeader>
        <Tabs value={kind} onValueChange={v => setKind(v as PickKind)}>
          <TabsList className="w-full">
            <TabsTrigger value="tune">Tune</TabsTrigger>
            <TabsTrigger value="skill">Skill</TabsTrigger>
            <TabsTrigger value="item">Practice item</TabsTrigger>
          </TabsList>
        </Tabs>
        <input
          type="search"
          autoFocus
          className={inputClass}
          placeholder="Search…"
          aria-label="Search"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
        <ul className="-mx-1 flex min-h-0 flex-col gap-1 overflow-y-auto px-1">
          {rows.length === 0 && <li className="text-sm text-muted-foreground">Nothing matches.</li>}
          {rows.slice(0, 200).map(r => (
            <li key={r.key}>
              <button
                type="button"
                onClick={() => onChoose(r.target)}
                className="flex w-full items-baseline justify-between gap-2 rounded-inset px-3 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="truncate">{r.label}</span>
                {r.detail && <small className="shrink-0 text-muted-foreground">{r.detail}</small>}
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

// ─── Goals page (under Library) ───────────────────────────────────────────────

export function GoalsPage({ onPractice }: { onPractice?: (goalId: string) => void }) {
  const { goals, goalsError, log, goalAction } = usePracticeData();
  const tunes = useTunes();
  const ladderRows = useLadderRows();
  const [days] = usePracticeDays();
  const [sheetFor, setSheetFor] = useState<GoalTarget | null>(null);
  const [picking, setPicking] = useState<PickKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropSlot, setDropSlot] = useState<number | null>(null);

  async function run(steps: [method: 'PATCH' | 'DELETE', body: object][]) {
    setBusy(true);
    setError('');
    try {
      for (const [method, body] of steps) await goalAction(method, body);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const { slots, next, done } = arrange(goals?.goals ?? []);
  const orderOf = (s: GoalProgress[], n: GoalProgress[]) => ['order', [...s, ...n, ...done].map(g => g.id)] as const;
  const reorder = (s: GoalProgress[], n: GoalProgress[]) => run([['PATCH', { order: orderOf(s, n)[1] }]]);

  /** Put a goal into slot i (0-based): reorders, fills an empty slot, or swaps with the occupant. */
  function placeInSlot(id: string, i: number) {
    const goal = (goals?.goals ?? []).find(g => g.id === id);
    if (!goal) return;
    const occupant = slots[i];
    if (goal.status === 'active') {
      const s = slots.filter(g => g.id !== id);
      s.splice(Math.min(i, s.length), 0, goal);
      return reorder(s, next);
    }
    if (occupant) {
      // Swap: the incoming goal takes the occupant's slot; the occupant waits in Up next
      return run([['PATCH', { id, action: 'activate', replaceId: occupant.id }]]);
    }
    const s = [...slots];
    s.splice(Math.min(i, s.length), 0, goal);
    return run([
      ['PATCH', { id, action: 'activate' }],
      ['PATCH', { order: orderOf(s, next.filter(g => g.id !== id))[1] }],
    ]);
  }

  function moveWithin(list: GoalProgress[], id: string, delta: number, isSlots: boolean) {
    const from = list.findIndex(g => g.id === id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= list.length) return;
    const l = [...list];
    [l[from], l[to]] = [l[to], l[from]];
    return isSlots ? reorder(l, next) : reorder(slots, l);
  }

  const dragProps = (id: string) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData('text/plain', id);
      e.dataTransfer.effectAllowed = 'move';
      setDragId(id);
    },
    onDragEnd: () => {
      setDragId(null);
      setDropSlot(null);
    },
  });
  const dropProps = (i: number) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!dragId) return;
      e.preventDefault();
      setDropSlot(i);
    },
    onDragLeave: () => setDropSlot(s => (s === i ? null : s)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const id = e.dataTransfer.getData('text/plain') || dragId;
      setDragId(null);
      setDropSlot(null);
      if (id) placeInSlot(id, i);
    },
  });

  return (
    <div className="flex flex-col gap-4">
      <h1 className="sr-only">Goals</h1>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Goals</CardTitle>
          <CardDescription>
            Three slots, in priority order. Slot 1 is your main focus: sessions take turns 1, 2, 1, 3, and a goal due
            within two weeks goes first. Drag to reorder, or drag one in from Up next.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {goalsError && <p className="text-sm text-destructive">{goalsError}</p>}
          {goals && !goals.migrated && (
            <p className="rounded-inset bg-muted px-3 py-2 text-sm text-muted-foreground">{MIGRATION_NOTE}</p>
          )}
          {!goals && !goalsError && <div className="h-40 animate-pulse rounded-inset bg-muted/60" aria-busy="true" />}

          {goals && (
            <>
              <ol className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                {[0, 1, 2].map(i => {
                  const g = slots[i];
                  const span = i === 0 ? 'md:col-span-2' : '';
                  const target = { ...dropProps(i), className: span, dropping: dropSlot === i };
                  return g ? (
                    <SlotCard
                      key={g.id}
                      goal={g}
                      slot={i}
                      tunes={tunes}
                      rows={ladderRows}
                      activeCount={slots.length}
                      days={days}
                      items={itemsForGoal(g, log ?? [])}
                      isToday={g.id === goals.focusId}
                      busy={busy}
                      dragging={dragId === g.id}
                      canRaise={i > 0}
                      canLower={i < slots.length - 1}
                      dragProps={dragProps(g.id)}
                      {...target}
                      onEdit={() => setSheetFor(targetOf(g))}
                      onPractice={onPractice ? () => onPractice(g.id) : undefined}
                      onAction={(method, body) => run([[method, body]])}
                      onMove={delta => moveWithin(slots, g.id, delta, true)}
                    />
                  ) : (
                    <EmptySlot key={`empty-${i}`} slot={i} {...target} onPick={k => setPicking(k)} />
                  );
                })}
              </ol>

              <section className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm">Up next</h3>
                </div>
                {next.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nothing waiting. Move a goal here from a slot to free it up.</p>
                ) : (
                  <ol className="flex flex-col gap-1.5">
                    {next.map((g, i) => (
                      <li
                        key={g.id}
                        {...dragProps(g.id)}
                        className={`flex cursor-grab flex-wrap items-center gap-2 rounded-inset border border-border px-3 py-2 text-sm active:cursor-grabbing ${dragId === g.id ? 'opacity-50' : ''}`}
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {goalTitle(g, tunes)}
                          {g.targetDate && <small className="ml-2 text-muted-foreground">by {shortDate(g.targetDate)}</small>}
                        </span>
                        <select
                          aria-label={`Move ${goalTitle(g, tunes)} to a slot`}
                          className={`${inputClass} py-1 text-xs`}
                          value=""
                          disabled={busy}
                          onChange={e => e.target.value && placeInSlot(g.id, Number(e.target.value))}
                        >
                          <option value="">Move to slot…</option>
                          {[0, 1, 2].map(s => (
                            <option key={s} value={s}>
                              Slot {s + 1}
                              {slots[s] ? ` (swap with ${goalTitle(slots[s], tunes)})` : ' (empty)'}
                            </option>
                          ))}
                        </select>
                        <Button size="xs" variant="ghost" onClick={() => setSheetFor(targetOf(g))}>
                          Edit
                        </Button>
                        <Button size="xs" variant="ghost" disabled={busy} onClick={() => run([['DELETE', { id: g.id }]])}>
                          Remove
                        </Button>
                        <span className="flex">
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-label={`Move ${goalTitle(g, tunes)} up`}
                            disabled={busy || i === 0}
                            onClick={() => moveWithin(next, g.id, -1, false)}
                          >
                            <ArrowUp aria-hidden />
                          </Button>
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-label={`Move ${goalTitle(g, tunes)} down`}
                            disabled={busy || i === next.length - 1}
                            onClick={() => moveWithin(next, g.id, 1, false)}
                          >
                            <ArrowDown aria-hidden />
                          </Button>
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              {done.length > 0 && (
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-1 text-sm font-medium">
                    <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden />
                    Done ({done.length})
                  </summary>
                  <ul className="mt-2 flex flex-col gap-1.5">
                    {done.map(g => (
                      <li key={g.id} className="flex flex-wrap items-center gap-2 rounded-inset border border-border px-3 py-2 text-sm">
                        <span className="min-w-0 flex-1 truncate">{goalTitle(g, tunes)}</span>
                        {g.finishedAt && <small className="text-muted-foreground">finished {finishedText(g.finishedAt)}</small>}
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={busy || slots.length >= MAX_ACTIVE}
                          onClick={() => run([['PATCH', { id: g.id, action: 'activate' }]])}
                        >
                          Work on it again
                        </Button>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
            </>
          )}
        </CardContent>
      </Card>
      <GoalPicker
        kind={picking}
        onClose={() => setPicking(null)}
        onChoose={t => {
          setPicking(null);
          setSheetFor(t);
        }}
      />
      <GoalSheet target={sheetFor} open={!!sheetFor} onOpenChange={o => !o && setSheetFor(null)} />
    </div>
  );
}
