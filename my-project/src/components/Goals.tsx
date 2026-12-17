'use client';

// Goals: what you're working toward — a tune or a skill, with an optional target date. Up to 3
// are active (each session focuses on one), the rest wait in Up next, finished ones stay in Done.
// - GoalSheet: the one place a goal is started or edited: name, date and its practice items.
// - GoalButton: "Set as goal" / "Edit goal" on a tune (Tunes) or a concept (Foundations).
// - GoalsWidget: Home's Goals tile, the only goals screen: three ranked slots (drag or ⋮ to
//   reorder; add a tune, skill or practice item to an empty one), and a drawer with Up next
//   and Done. Practice items have their own page (PracticeItems.tsx).
// All of them read and change goals through the shared store (PracticeData.tsx), so every view
// updates at once.

import { useEffect, useRef, useState } from 'react';
import { Check, Disc3, EllipsisVertical, ExternalLink, Headphones, Play, Plus, Target } from 'lucide-react';
import type { Tune } from '@/lib/tunes';
import { dayKey, ladderState, pacePlan, slotShare, type PacePlan, type ProgressRow } from '@/lib/tuneLadder';
import { CLEAN_DAYS, KEYS_TOTAL, NEW_KEYS_MAX } from '@/lib/patternCoach';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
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

/** The plan for a skill goal with a pattern coach: keys left on this pattern, then 12 per
 *  pattern up the ladder. Each key takes a slot on 2 different days (the two-day rule), and a
 *  session has as many slots as the goal's ramp (2 now, up to 4 as keys stick). */
function skillPlanFor(opts: {
  goal: GoalProgress | undefined;
  targetDate: string | null;
  slot: number;
  activeCount: number;
  days: number;
}): PacePlan | null {
  const g = opts.goal;
  if (!g?.skill || !g.stepsTotal) return null;
  const done = g.stepsDone ?? 0;
  // One entry per key-slot still to play: 2 per key left, 1 for a key that's almost learned
  const remaining = Array.from({ length: g.stepsTotal - done }, (_, i) => g.skill!.ladder[Math.floor((done + i) / KEYS_TOTAL)]).flatMap(
    (p, i) => (i < g.skill!.almost ? [p] : Array(CLEAN_DAYS).fill(p))
  );
  if (!remaining.length) return null;
  const today = dayKey(new Date());
  return pacePlan({
    remaining,
    done,
    total: g.stepsTotal,
    today,
    targetDate: opts.targetDate,
    startedOn: dayKey(g.createdAt),
    practiceDaysPerWeek: opts.days,
    share: opts.slot < 0 ? slotShare(0, 3) / 2 : slotShare(opts.slot, opts.activeCount),
    // The ramp grows as keys stick: plan on a key a session more than now, up to the max
    perSession: Math.min(NEW_KEYS_MAX, (g.newKeys ?? 2) + 1),
    maxPerSession: NEW_KEYS_MAX,
    summarize: slots => {
      const counts = new Map<string, number>();
      for (const p of slots) counts.set(p, (counts.get(p) ?? 0) + 1);
      return [...counts].map(([p, n]) => `${getPattern(p)?.name ?? p}: about ${Math.ceil(n / CLEAN_DAYS)} key${Math.ceil(n / CLEAN_DAYS) === 1 ? '' : 's'}`).join(' · ');
    },
  });
}

/** The week-by-week outline in the goal sheet. */
function PlanOutline({
  plan,
  slot,
  days,
  setDays,
  keys = false,
  keysNow = 2,
}: {
  plan: PacePlan;
  slot: number;
  days: number;
  setDays: (n: number) => void;
  keys?: boolean; // a skill's pattern keys, not a tune's ladder steps
  keysNow?: number; // skills: new keys a session right now (the ramp)
}) {
  const [all, setAll] = useState(false);
  const weeks = all ? plan.weeks : plan.weeks.slice(0, 4);
  return (
    <section className="flex flex-col gap-2 rounded-inset border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm">Plan</h3>
        <PaceChip status={plan.status} />
      </div>
      <small className="text-muted-foreground">
        {keys
          ? `${keysNow} new keys a session now, rising to ${NEW_KEYS_MAX} as they stick. A key is learned once it's clean at tempo on 2 different days; learned keys come back as short recaps.`
          : 'One new step a session, plus a short recap.'}{' '}
        {slot < 0 ? 'Once it has a slot, ' : `In slot ${slot + 1}, `}about{' '}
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
  const [finish, setFinish] = useState(''); // skills: '' = the whole pattern ladder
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
    setFinish(goal?.finishPattern ?? '');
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
  const skillPlan = skillPlanFor({ goal, targetDate: date || null, slot: planSlot, activeCount: Math.max(1, active.length), days });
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
        ...(finish ? { finishPattern: finish } : {}),
        items: [...picked],
        replaceId: replaceId || undefined,
      })
    );

  const save = () =>
    act(() =>
      goalAction('PATCH', {
        id: goal!.id,
        targetDate: date || null,
        ...(tuneId ? {} : { label: label.trim() || name }),
        // Only when changed, so other edits still save before the finish_pattern column exists
        ...(!tuneId && finish !== (goal!.finishPattern ?? '') ? { finishPattern: finish || null } : {}),
      })
    );

  const addSelected = () => {
    const n = picked.size;
    return act(async () => {
      await goalAction('PATCH', { id: goal!.id, addItems: [...picked] });
      setPicked(new Set());
      setNote(`Added ${n} to your practice items.`);
    }, false);
  };

  const firstRung = concept ? getPattern(ladderFor(concept.type)[0])?.name : undefined;
  // Skills: the patterns the goal can finish after (its concept's ladder)
  const skillConcept = concept ?? (goal?.conceptId ? getConcept(goal.conceptId) : undefined);
  const finishOptions = !tuneId && skillConcept ? ladderFor(skillConcept.type).filter(p => getPattern(p)) : [];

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

          {finishOptions.length > 1 && (
            <label className="flex flex-col gap-1 text-sm">
              Finish after
              <select className={`${inputClass} w-fit`} value={finish} onChange={e => setFinish(e.target.value)}>
                {finishOptions.map(p => (
                  <option key={p} value={p}>
                    {getPattern(p)!.name} in all 12 keys
                  </option>
                ))}
                <option value="">The whole ladder ({finishOptions.length} patterns)</option>
              </select>
            </label>
          )}

          <label className="flex flex-col gap-1 text-sm">
            Target date (optional)
            <input type="date" className={`${inputClass} w-fit`} value={date} onChange={e => setDate(e.target.value)} />
          </label>

          {plan && <PlanOutline plan={plan} slot={planSlot} days={days} setDays={setDays} />}
          {skillPlan && <PlanOutline plan={skillPlan} slot={planSlot} days={days} setDays={setDays} keys keysNow={goal?.newKeys ?? 2} />}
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

// Active goals in slot order (priority), and the goals waiting in Up next, in order
function arrange(goals: GoalProgress[]) {
  const byPos = (a: GoalProgress, b: GoalProgress) => a.position - b.position;
  return {
    slots: goals.filter(g => g.status === 'active').sort(byPos).slice(0, MAX_ACTIVE),
    next: goals.filter(g => g.status === 'next').sort(byPos),
    done: goals.filter(g => g.status === 'done').sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? '')),
  };
}

type PickKind = 'tune' | 'skill' | 'item';

/** Listening homework still to do for a tune goal (null when done or nothing to listen to). */
function listensPending(tune: Tune | undefined, rows: ProgressRow[]): number | null {
  if (!tune || !tune.recordings.some(r => r.youtubeId)) return null;
  if (rows.some(r => r.tuneId === tune.id && r.rung === 'listen')) return null;
  try {
    const n = (JSON.parse(localStorage.getItem(`tune-listens:${tune.id}`) ?? '[]') as string[]).length;
    return Math.min(n, 3);
  } catch {
    return 0;
  }
}

/** Changing goals from Home: run actions, reorder, move into a slot, drag and drop. */
function useGoalBoard() {
  const { goals, goalAction } = usePracticeData();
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
  const orderOf = (s: GoalProgress[], n: GoalProgress[]) => [...s, ...n, ...done].map(g => g.id);
  const reorder = (s: GoalProgress[], n: GoalProgress[]) => run([['PATCH', { order: orderOf(s, n) }]]);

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
      ['PATCH', { order: orderOf(s, next.filter(g => g.id !== id)) }],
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

  // Remove asks first (an in-app dialog), then deletes; Up next fills the freed slot
  const [removing, setRemoving] = useState<GoalProgress | null>(null);
  const askRemove = (g: GoalProgress) => {
    setError('');
    setRemoving(g);
  };
  async function confirmRemove() {
    if (!removing) return;
    setBusy(true);
    setError('');
    try {
      await goalAction('DELETE', { id: removing.id });
      setRemoving(null);
    } catch (e) {
      setError(`Couldn't remove it: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  return {
    busy,
    error,
    slots,
    next,
    done,
    run,
    placeInSlot,
    moveWithin,
    dragProps,
    dropProps,
    dragId,
    dropSlot,
    removing,
    askRemove,
    confirmRemove,
    cancelRemove: () => setRemoving(null),
  };
}

type Board = ReturnType<typeof useGoalBoard>;
type DropProps = ReturnType<Board['dropProps']>;

/** One compact poster tile on Home: cover, slot, name, next step, progress; play on hover. */
function HomeSlot({
  goal: g,
  slot,
  tunes,
  rows,
  days,
  isToday,
  board,
  onEdit,
  onPractice,
}: {
  goal: GoalProgress;
  slot: number;
  tunes: TuneSummary[];
  rows: ProgressRow[];
  days: number;
  isToday: boolean;
  board: Board;
  onEdit: () => void;
  onPractice?: () => void;
}) {
  const name = goalTitle(g, tunes);
  const tune = g.kind === 'tune' ? tunes.find(t => t.id === g.tuneId) : undefined;
  const cover = tune?.albumArt?.url;
  const listened = listensPending(tune, rows);
  const pct = g.stepsTotal ? Math.round(((g.stepsDone ?? 0) / g.stepsTotal) * 100) : null;
  const { busy, slots, run, moveWithin } = board;
  const pace = g.targetDate
    ? g.skill
      ? skillPlanFor({ goal: g, targetDate: g.targetDate, slot, activeCount: slots.length, days })
      : planFor({ tune, rows, targetDate: g.targetDate, startedOn: dayKey(g.createdAt), slot, activeCount: slots.length, days })
    : null;
  const dropping = board.dropSlot === slot;
  return (
    <li
      {...board.dragProps(g.id)}
      {...board.dropProps(slot)}
      className={cn(
        'group relative aspect-[4/3] cursor-grab rounded-surface border border-border bg-muted shadow-sm transition duration-200 ease-out active:cursor-grabbing sm:aspect-[5/4] lg:aspect-[16/10]',
        'motion-safe:hover:-translate-y-1 hover:shadow-lg focus-within:shadow-lg',
        isToday && 'ring-2 ring-primary ring-offset-2 ring-offset-card',
        dropping && 'border-primary ring-2 ring-primary',
        board.dragId === g.id && 'opacity-50'
      )}
    >
      {/* Picture layers, clipped to the tile (the tile itself isn't, so the ⋮ menu can open past it) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]" aria-hidden>
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={cover}
            alt=""
            draggable={false}
            className="absolute inset-0 size-full object-cover transition duration-300 ease-out motion-safe:group-hover:scale-[1.04]"
          />
        ) : (
          <div className="absolute inset-0 flex items-start justify-center bg-linear-to-br from-primary/25 via-primary/10 to-muted pt-8 text-primary">
            {g.kind === 'tune' ? <Disc3 className="size-12 opacity-60" /> : <Target className="size-12 opacity-60" />}
          </div>
        )}
        {/* Scrim so the text reads over any cover, in light and dark */}
        <div className="absolute inset-0 bg-linear-to-t from-background via-background/70 to-transparent" />
      </div>

      {/* The whole tile opens the goal */}
      <button
        type="button"
        onClick={onEdit}
        aria-label={`${name}${isToday ? ", today's focus" : ''}. Edit goal`}
        className="absolute inset-0 rounded-surface outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      />

      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-2 p-2.5">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="flex size-7 items-center justify-center rounded-full bg-background/85 text-xs font-semibold tabular-nums shadow-sm backdrop-blur">
            {slot + 1}
          </span>
          {slot === 0 && <Badge>Main focus</Badge>}
          {isToday && <Badge variant="secondary">Today</Badge>}
        </span>
        <span className="flex items-center gap-1.5">
          {listened !== null && (
            <span
              className="flex items-center gap-1 rounded-control bg-background/85 px-1.5 py-0.5 text-xs shadow-sm backdrop-blur"
              title={`Listening homework: ${listened} of 3`}
            >
              <span className="size-1.5 rounded-full bg-primary" aria-hidden />
              <Headphones className="size-3" aria-hidden />
              <span className="sr-only">Listening homework:</span>
              {listened}/3
            </span>
          )}
          {g.targetDate && (
            <span
              className={cn(
                'rounded-control px-2 py-0.5 text-xs font-medium shadow-sm backdrop-blur',
                dueSoon(g.targetDate) ? 'bg-destructive/90 text-white' : 'bg-background/85'
              )}
            >
              by {shortDate(g.targetDate)}
            </span>
          )}
          <span className="pointer-events-auto">
            <GoalMenu
              name={name}
              items={[
                { label: 'Edit', onSelect: onEdit },
                { label: 'Mark done', onSelect: () => run([['PATCH', { id: g.id, action: 'done' }]]), disabled: busy },
                { label: 'Move to Up next', onSelect: () => run([['PATCH', { id: g.id, action: 'later' }]]), disabled: busy },
                { label: 'Raise priority', onSelect: () => moveWithin(slots, g.id, -1, true), disabled: busy || slot === 0 },
                { label: 'Lower priority', onSelect: () => moveWithin(slots, g.id, 1, true), disabled: busy || slot >= slots.length - 1 },
                { label: 'Remove…', onSelect: () => board.askRemove(g), disabled: busy },
              ]}
            />
          </span>
        </span>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-1.5 p-3 pr-14">
        <span className="truncate font-heading text-base font-semibold">{name}</span>
        {g.nextStep && <small className="truncate text-muted-foreground">{g.nextStep}</small>}
        {pct !== null && (
          <span className="flex items-center gap-2">
            <Meter value={g.stepsDone ?? 0} max={g.stepsTotal!} className="h-1 flex-1" />
            <small className="text-muted-foreground tabular-nums">{g.progressText ?? `${pct}%`}</small>
            <PaceChip status={pace?.status ?? null} />
          </span>
        )}
      </div>

      {onPractice && (
        <Button
          size="icon"
          onClick={onPractice}
          aria-label={`Practise ${name} now`}
          className={cn(
            'absolute right-3 bottom-3 rounded-full shadow-lg transition duration-200',
            'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100',
            'motion-safe:translate-y-1 motion-safe:group-hover:translate-y-0 motion-safe:group-focus-within:translate-y-0'
          )}
        >
          <Play className="fill-current" aria-hidden />
        </Button>
      )}
    </li>
  );
}

/** An empty Home slot: a dashed tile with one +, which offers a tune, skill or practice item. */
function HomeEmptySlot({
  slot,
  onPick,
  dropping,
  drop,
}: {
  slot: number;
  onPick: (kind: PickKind) => void;
  dropping: boolean;
  drop: DropProps;
}) {
  const [choosing, setChoosing] = useState(false);
  return (
    <li
      {...drop}
      className={cn(
        'relative flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-surface border-2 border-dashed p-3 text-muted-foreground transition duration-200 ease-out hover:border-primary/50 hover:bg-primary/5 sm:aspect-[5/4] lg:aspect-[16/10]',
        dropping ? 'border-primary bg-primary/5' : 'border-border'
      )}
    >
      <span className="absolute top-2.5 left-2.5 flex size-7 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums">
        {slot + 1}
      </span>
      {choosing ? (
        <div className="flex flex-col items-center gap-1.5" role="group" aria-label={`Add a goal to slot ${slot + 1}`}>
          {(
            [
              ['tune', 'Tune'],
              ['skill', 'Skill'],
              ['item', 'Practice item'],
            ] as const
          ).map(([k, label], n) => (
            <Button
              key={k}
              size="xs"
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
          <Button size="xs" variant="ghost" onClick={() => setChoosing(false)}>
            Cancel
          </Button>
        </div>
      ) : (
        <Button
          size="icon"
          variant="outline"
          className="rounded-full"
          onClick={() => setChoosing(true)}
          aria-label={`Add a goal to slot ${slot + 1}`}
        >
          <Plus aria-hidden />
        </Button>
      )}
    </li>
  );
}

/** Up next and Done, in a drawer from the right: the same actions the old Goals page had. */
function GoalListsDrawer({
  open,
  onOpenChange,
  board,
  tunes,
  onEdit,
  onPractice,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  board: Board;
  tunes: TuneSummary[];
  onEdit: (g: GoalProgress) => void;
  onPractice?: (goalId: string) => void;
}) {
  const { busy, error, slots, next, done, run, placeInSlot, moveWithin } = board;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          // A drawer pinned to the right edge (edge-pinned panels are square), sliding in from the right
          'inset-y-0 right-0 left-auto flex h-dvh max-h-dvh w-full max-w-md flex-col gap-4 rounded-none pt-5 *:data-grabber:hidden',
          'data-starting-style:translate-x-full data-starting-style:translate-y-0 data-ending-style:translate-x-full data-ending-style:translate-y-0',
          'sm:top-0 sm:right-0 sm:bottom-0 sm:left-auto sm:h-dvh sm:max-h-dvh sm:w-full sm:max-w-md sm:translate-x-0 sm:translate-y-0 sm:rounded-none',
          'sm:data-starting-style:translate-x-full sm:data-starting-style:translate-y-0 sm:data-starting-style:scale-100 sm:data-starting-style:opacity-100',
          'sm:data-ending-style:translate-x-full sm:data-ending-style:translate-y-0 sm:data-ending-style:scale-100 sm:data-ending-style:opacity-100'
        )}
      >
        <DialogHeader>
          <DialogTitle>Up next and Done</DialogTitle>
          <DialogDescription>
            Three goals are active at a time. Sessions take turns between slots: 1, 2, 1, 3, then repeat, and a goal due
            within two weeks goes first.
          </DialogDescription>
        </DialogHeader>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm">Up next ({next.length})</h3>
          {next.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing waiting. Use ⋮ → Move to Up next on a goal to free its slot.</p>
          ) : (
            <ol className="flex flex-col gap-1.5">
              {next.map((g, i) => (
                <li key={g.id} className="flex flex-wrap items-center gap-2 rounded-inset border border-border px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    {goalTitle(g, tunes)}
                    {g.targetDate && <small className="ml-2 text-muted-foreground">by {shortDate(g.targetDate)}</small>}
                  </span>
                  {onPractice && (
                    <Button size="xs" variant="ghost" onClick={() => onPractice(g.id)}>
                      <Play aria-hidden />
                      Start now
                    </Button>
                  )}
                  <GoalMenu
                    name={goalTitle(g, tunes)}
                    items={[
                      ...[0, 1, 2].map(slot => ({
                        label: `Move to slot ${slot + 1}${slots[slot] ? ` (swap with ${goalTitle(slots[slot], tunes)})` : ' (empty)'}`,
                        onSelect: () => placeInSlot(g.id, slot),
                        disabled: busy,
                      })),
                      { label: 'Edit', onSelect: () => onEdit(g) },
                      { label: 'Move up', onSelect: () => moveWithin(next, g.id, -1, false), disabled: busy || i === 0 },
                      { label: 'Move down', onSelect: () => moveWithin(next, g.id, 1, false), disabled: busy || i === next.length - 1 },
                      { label: 'Remove…', onSelect: () => board.askRemove(g), disabled: busy },
                    ]}
                  />
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm">Done ({done.length})</h3>
          {done.length === 0 ? (
            <p className="text-sm text-muted-foreground">Finished goals land here.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {done.map(g => (
                <li key={g.id} className="flex flex-wrap items-center gap-2 rounded-inset border border-border px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{goalTitle(g, tunes)}</span>
                  {g.finishedAt && <small className="text-muted-foreground">finished {finishedText(g.finishedAt)}</small>}
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={busy || slots.length >= MAX_ACTIVE}
                    title={slots.length >= MAX_ACTIVE ? 'All three slots are full' : undefined}
                    onClick={() => run([['PATCH', { id: g.id, action: 'activate' }]])}
                  >
                    Work on it again
                  </Button>
                  <Button size="xs" variant="ghost" className="text-muted-foreground" disabled={busy} onClick={() => board.askRemove(g)}>
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      </DialogContent>
    </Dialog>
  );
}

/** "Remove this goal?" — says what happens, and shows the error if the server says no. */
function RemoveGoalDialog({ board, tunes }: { board: Board; tunes: TuneSummary[] }) {
  const g = board.removing;
  return (
    <Dialog open={!!g} onOpenChange={o => !o && !board.busy && board.cancelRemove()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Remove {g ? goalTitle(g, tunes) : 'this goal'}?</DialogTitle>
          <DialogDescription>
            The goal goes away. Its practice items stay in Practice items
            {g?.kind === 'tune' ? ", and the tune's learning progress is kept if you add it again" : ''}.
            {g?.status === 'active' ? ' The next goal in Up next takes its slot.' : ''}
          </DialogDescription>
        </DialogHeader>
        {board.error && (
          <p role="alert" className="rounded-inset bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {board.error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={board.busy} onClick={board.cancelRemove}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={board.busy} onClick={() => void board.confirmRemove()}>
            {board.busy ? 'Removing…' : 'Remove'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Home's Goals tile: the three slots, plus Up next and Done. Goals live here (no separate page). */
export function GoalsWidget({ onPractice, className }: { onPractice?: (goalId: string) => void; className?: string }) {
  const { goals, goalsError } = usePracticeData();
  const tunes = useTunes();
  const ladderRows = useLadderRows();
  const [days] = usePracticeDays();
  const board = useGoalBoard();
  const [sheetFor, setSheetFor] = useState<GoalTarget | null>(null);
  const [picking, setPicking] = useState<PickKind | null>(null);
  const [lists, setLists] = useState(false);
  const { slots, next, done } = board;

  return (
    <Widget icon={<Target />} label="Goals" className={cn('overflow-visible', className)}>
      {!goals ? (
        goalsError ? (
          <p className="text-sm text-destructive">{goalsError}</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3" aria-busy="true">
            {[0, 1, 2].map(i => (
              <div key={i} className="aspect-[4/3] animate-pulse rounded-surface bg-muted/60 sm:aspect-[5/4] lg:aspect-[16/10]" />
            ))}
          </div>
        )
      ) : (
        <>
          {!goals.migrated && <small className="text-muted-foreground">{MIGRATION_NOTE}</small>}
          <ol className="grid gap-3 p-0.5 sm:grid-cols-3">
            {[0, 1, 2].map(i => {
              const g = slots[i];
              return g ? (
                <HomeSlot
                  key={g.id}
                  goal={g}
                  slot={i}
                  tunes={tunes}
                  rows={ladderRows}
                  days={days}
                  isToday={g.id === goals.focusId}
                  board={board}
                  onEdit={() => setSheetFor(targetOf(g))}
                  onPractice={onPractice && (() => onPractice(g.id))}
                />
              ) : (
                <HomeEmptySlot
                  key={`empty-${i}`}
                  slot={i}
                  onPick={setPicking}
                  dropping={board.dropSlot === i}
                  drop={board.dropProps(i)}
                />
              );
            })}
          </ol>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <button
              type="button"
              onClick={() => setLists(true)}
              className="rounded-control underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
            >
              Up next ({next.length}) · Done ({done.length})
            </button>
            <small className="pointer-coarse:hidden">Drag a tile to change its priority.</small>
            {board.error && !lists && !board.removing && (
              <p role="alert" className="w-full rounded-inset bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {board.error}
              </p>
            )}
          </div>
        </>
      )}
      <GoalListsDrawer
        open={lists}
        onOpenChange={setLists}
        board={board}
        tunes={tunes}
        onEdit={g => {
          setLists(false);
          setSheetFor(targetOf(g));
        }}
        onPractice={
          onPractice &&
          (id => {
            setLists(false);
            onPractice(id);
          })
        }
      />
      <GoalPicker
        kind={picking}
        onClose={() => setPicking(null)}
        onChoose={t => {
          setPicking(null);
          setSheetFor(t);
        }}
      />
      <GoalSheet target={sheetFor} open={!!sheetFor} onOpenChange={o => !o && setSheetFor(null)} />
      <RemoveGoalDialog board={board} tunes={tunes} />
    </Widget>
  );
}

// ─── Adding a goal: pick a tune, a skill or a practice item ───────────────────

/** The kebab menu on a goal card: Edit, Mark done, Move to Up next, Remove (+ priority moves). */
function GoalMenu({ name, items }: { name: string; items: { label: string; onSelect: () => void; disabled?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // Close on a press outside or Esc. (Not on blur: Safari doesn't focus a clicked button, so a
  // blur-to-close menu shut before its item's click landed and nothing happened.)
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div
      ref={ref}
      className="relative"
      // Pressing the menu mustn't start a tile drag
      draggable={false}
      onDragStart={e => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <Button
        size="icon-sm"
        variant="secondary"
        className="bg-background/80 shadow-sm backdrop-blur pointer-coarse:size-11"
        aria-label={`Options for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={e => {
          e.stopPropagation();
          setOpen(o => !o);
        }}
      >
        <EllipsisVertical aria-hidden />
      </Button>
      {open && (
        <div role="menu" className="absolute top-full right-0 z-30 mt-1 flex min-w-44 flex-col rounded-inset border border-border bg-popover/95 p-1 shadow-lg backdrop-blur-xl">
          {items.map(it => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              disabled={it.disabled}
              onClick={e => {
                e.stopPropagation();
                setOpen(false);
                it.onSelect();
              }}
              className="rounded-control px-2.5 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted disabled:opacity-40 pointer-coarse:py-3"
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

