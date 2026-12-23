'use client';

// Teacher's work on Today: type what your teacher assigned, see what the coach understood
// (notes on the staff in written pitch, keys, how it's spread to the lesson, the small steps),
// change anything, then save. Saved work shows up in each session's Technique part.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Check, Loader2, NotebookPen, Trash2 } from 'lucide-react';
import AnswerButtons from '@/components/AnswerButtons';
import { Button } from '@/components/ui/button';
import type { DraftState } from '@/lib/chatStore';
import { Widget } from '@/components/HomeWidgets';
import MusicNotation from '@/components/MusicNotation';
import { usePracticeData } from '@/components/PracticeData';
import {
  allKeys,
  assignmentNotation,
  keyLabel,
  MAX_BLOCK_MINUTES,
  MAX_MINUTES_PER_KEY,
  todayShare,
  type Assignment,
  type AssignmentDraft,
  type Split,
  type TodayShare,
} from '@/lib/assignments';
import { localDateKey } from '@/lib/dates';
import { breakdownOf } from '@/lib/itemBreakdown';
import { cn } from '@/lib/utils';

type Listed = Assignment & { today: TodayShare | null };

const inputClass =
  'w-full rounded-control border border-input bg-background px-2.5 py-1.5 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30';

async function call(method: string, body?: object, query = '') {
  const res = await fetch(`/api/assignments${query}`, {
    method,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw new Error(j.error || 'Something went wrong');
  return j;
}

function shortDate(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

/** "C, G, F · 4 min each" (written keys) */
function shareText(a: Pick<AssignmentDraft, 'formula' | 'keys'>, share: TodayShare): string {
  if (!a.keys.length) return `${share.minutesEach} min`;
  const keys = share.keys.map(k => (k ? keyLabel(k, a.formula) : '')).join(', ');
  return `${keys} · ${share.minutesEach} min each`;
}

export function TeacherWorkWidget({ className }: { className?: string }) {
  const { planChanged, onGoalsChanged } = usePracticeData();
  const [list, setList] = useState<Listed[] | null>(null);
  const [configured, setConfigured] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    call('GET', undefined, `?today=${localDateKey()}`)
      .then(j => {
        setList(j.assignments);
        setConfigured(j.configured);
        setError('');
      })
      .catch(e => setError(e.message));
  }, []);
  useEffect(load, [load]);
  // Saved from the Coach chat too: reload when anything the plan is built from changes
  useEffect(() => onGoalsChanged(load), [onGoalsChanged, load]);

  const active = list?.filter(a => a.status === 'active') ?? [];
  const changed = () => {
    load();
    planChanged();
  };

  return (
    <Widget
      icon={<NotebookPen />}
      label="Teacher's work"
      className={className}
    >
      {error && <small className="text-destructive">{error}</small>}
      {!configured && <small className="text-muted-foreground">Run supabase/migrations/20261220_assignments.sql in Supabase to save teacher&apos;s work.</small>}
      {!list && !error ? (
        <div className="h-16 animate-pulse rounded-inset bg-muted/60" />
      ) : active.length ? (
        <ul className="flex flex-col gap-3">
          {active.map(a => (
            <AssignmentRow key={a.id} a={a} onChange={changed} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          Tell the Coach chat what your teacher gave you.
        </p>
      )}
    </Widget>
  );
}

function AssignmentRow({ a, onChange }: { a: Listed; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState('');
  const act = (method: 'PATCH' | 'DELETE', body: object) => {
    setBusy(true);
    call(method, body)
      .then(onChange)
      .catch(e => setError(e.message))
      .finally(() => setBusy(false));
  };
  const firstKey = a.today?.keys.find(Boolean) ?? a.keys[0];
  const notation = a.formula && firstKey ? assignmentNotation(a.formula, firstKey, a.shape) : null;
  return (
    <li className="flex flex-col gap-3 rounded-inset bg-muted/50 p-4 sm:flex-row sm:items-start sm:gap-5">
      {notation && (
        <div className="w-full shrink-0 rounded-inset bg-background p-2 sm:w-96">
          <MusicNotation data={notation} />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <h3>{a.title}</h3>
        <p className="text-sm text-muted-foreground">{a.understood}</p>
        {a.today && (
          <p className="text-sm">
            <span className="font-medium">Today:</span> {shareText(a, a.today)}
            {a.keys.length > 1 && (
              <span className="text-muted-foreground">
                {' '}
                · {a.today.covered}/{a.today.total} keys played
              </span>
            )}
          </p>
        )}
        <p className="text-xs text-muted-foreground">Until {shortDate(a.due)}</p>
        {error && <small className="text-destructive">{error}</small>}
      </div>
      <div className="flex shrink-0 gap-1.5 sm:flex-col">
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => act('PATCH', { id: a.id, status: 'done' })}>
          <Check aria-hidden /> Done
        </Button>
        {confirmRemove ? (
          <Button variant="destructive" size="sm" disabled={busy} onClick={() => act('DELETE', { id: a.id })}>
            Remove?
          </Button>
        ) : (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirmRemove(true)} aria-label={`Remove ${a.title}`}>
            <Trash2 aria-hidden />
          </Button>
        )}
      </div>
    </li>
  );
}

const FROM_TEACHER = /\b(teacher|assign(ed|ment)?|homework|lesson)\b/i;

/**
 * A breakdown from the Coach chat, checked and saved here. Teacher's work is saved as an
 * assignment (spread over the days to the lesson); your own practice as a Practice Log item that
 * keeps the breakdown (one card per key when planned), and `afterSavedItem` can then ask whether
 * it should be a goal. The chat keeps the card's state, so it survives a refresh and a saved card
 * can't be saved twice.
 */
export function DraftCard({
  state: card,
  onChange,
  onAnswer,
  onOwnAnswer,
  busy = false,
  afterSavedItem,
}: {
  state: DraftState;
  onChange: (next: DraftState) => void;
  onAnswer: (answer: string) => void; // the card's question: read it again with this answer
  onOwnAnswer: () => void; // …or type one
  busy?: boolean; // the coach is answering
  afterSavedItem?: (itemId: string, topic: string) => ReactNode;
}) {
  const { planChanged, refresh } = usePracticeData();
  const { draft } = card;
  const teacher = card.teacher ?? FROM_TEACHER.test(draft.raw);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const today = localDateKey();
  if (card.saved) {
    const { itemId } = card.saved;
    return (
      <div className="flex w-full flex-col gap-2">
        <p className="flex items-center gap-1.5 rounded-inset bg-muted px-3 py-2 text-sm">
          <Check className="size-4 shrink-0 text-success" aria-hidden />
          <span className="min-w-0 wrap-anywhere">Saved: {draft.title} is in your sessions from the next plan.</span>
        </p>
        {itemId && afterSavedItem?.(itemId, draft.title)}
      </div>
    );
  }
  const saveItem = async (): Promise<string> => {
    const res = await fetch('/api/inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: draft.title, notes: draft.understood, source: 'Me', breakdown: breakdownOf(draft) }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.error) throw new Error(j.error || 'Something went wrong');
    return j.id;
  };
  return (
    <div className="flex w-full flex-col items-start gap-3 rounded-inset border border-border bg-card p-3 wrap-anywhere">
      <div className="inline-flex rounded-control bg-secondary p-0.5" role="group" aria-label="Whose practice is it?">
        {(
          [
            [false, 'My own practice'],
            [true, 'From my teacher'],
          ] as [boolean, string][]
        ).map(([v, label]) => (
          <button
            key={label}
            type="button"
            aria-pressed={teacher === v}
            onClick={() => onChange({ ...card, teacher: v })}
            className={cn('rounded-control px-3 py-1.5 text-sm', teacher === v ? 'bg-background font-medium text-foreground shadow-sm' : 'text-muted-foreground')}
          >
            {label}
          </button>
        ))}
      </div>
      <DraftReview
        draft={draft}
        today={today}
        onChange={d => onChange({ ...card, draft: d })}
        onAnswer={onAnswer}
        onOwnAnswer={onOwnAnswer}
        busy={busy}
        ownPractice={!teacher}
        saving={saving}
        onSave={() => {
          setSaving(true);
          setError('');
          (teacher ? call('POST', { draft, today }).then(() => undefined) : saveItem())
            .then(async itemId => {
              onChange({ ...card, teacher, saved: { itemId } });
              // The new item is known everywhere, then the plan is rebuilt with it
              if (!(await refresh())) planChanged();
            })
            .catch(e => setError(e.message))
            .finally(() => setSaving(false));
        }}
      />
      {error && <small className="text-destructive">{error}</small>}
    </div>
  );
}

function DraftReview({
  draft,
  today,
  onChange,
  onAnswer,
  onOwnAnswer,
  busy,
  onSave,
  saving,
  ownPractice = false,
}: {
  draft: AssignmentDraft;
  today: string;
  onChange: (d: AssignmentDraft) => void;
  onAnswer: (answer: string) => void;
  onOwnAnswer: () => void;
  busy: boolean;
  onSave: () => void;
  saving: boolean;
  ownPractice?: boolean; // your own: no lesson date, keys go round a few a session
}) {
  const set = (p: Partial<AssignmentDraft>) => onChange({ ...draft, ...p });
  const share = useMemo(() => todayShare(draft, [], today), [draft, today]);
  const firstKey = draft.keys[0];
  const notation = draft.formula && firstKey ? assignmentNotation(draft.formula, firstKey, draft.shape) : null;
  const keyBased = draft.keys.length > 0;
  const toggleKey = (k: string) => {
    const keys = draft.keys.includes(k) ? draft.keys.filter(x => x !== k) : allKeys().filter(x => x === k || draft.keys.includes(x));
    // Keep at least one key: an empty list would turn it into "not key-based"
    if (keys.length) set({ keys, split: keys.length > 1 ? draft.split : 'spread' });
  };
  const maxMinutes = draft.split === 'all' ? Math.max(1, Math.floor(MAX_BLOCK_MINUTES / Math.max(1, draft.keys.length))) : keyBased ? MAX_MINUTES_PER_KEY : MAX_BLOCK_MINUTES;

  return (
    <div className="flex w-full min-w-0 flex-col gap-4 border-t border-border pt-4">
      <div className="flex flex-col gap-1">
        <h3>{draft.title}</h3>
        <p className="text-sm">{draft.understood}</p>
        {draft.question && (
          <div className="mt-2 flex flex-col gap-2 rounded-inset bg-primary/10 p-3">
            <p className="text-sm font-medium">{draft.question}</p>
            <AnswerButtons
              options={draft.questionOptions ?? []}
              disabled={busy || saving}
              // The first answer is the reading the card already shows
              onPick={(answer, i) => (i === 0 ? set({ question: null, questionOptions: [] }) : onAnswer(answer))}
              onOwn={onOwnAnswer}
            />
          </div>
        )}
      </div>

      {notation && (
        <div className="rounded-inset bg-background p-2">
          <MusicNotation data={notation} />
        </div>
      )}

      {keyBased && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Keys</legend>
          <div className="flex flex-wrap gap-1.5">
            {allKeys().map(k => {
              const on = draft.keys.includes(k);
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleKey(k)}
                  className={cn(
                    'h-9 min-w-11 rounded-control border px-2 text-sm font-medium',
                    on ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted'
                  )}
                >
                  {keyLabel(k, draft.formula)}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {!ownPractice && keyBased && draft.keys.length > 1 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">How to fit it in</span>
          <div className="inline-flex self-start rounded-control bg-secondary p-0.5">
            {(
              [
                ['spread', 'A few keys a day until the lesson'],
                ['all', 'Every key, every session'],
              ] as [Split, string][]
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                aria-pressed={draft.split === v}
                onClick={() =>
                  set({
                    split: v,
                    minutesPerKey: v === 'all' ? Math.max(1, Math.min(draft.minutesPerKey, Math.floor(MAX_BLOCK_MINUTES / draft.keys.length))) : draft.minutesPerKey,
                  })
                }
                className={cn(
                  'rounded-control px-3 py-1.5 text-sm',
                  draft.split === v ? 'bg-background font-medium text-foreground shadow-sm' : 'text-muted-foreground'
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">{keyBased ? 'Minutes per key' : 'Minutes per session'}</span>
          <input
            type="number"
            min={1}
            max={maxMinutes}
            value={draft.minutesPerKey}
            onChange={e => set({ minutesPerKey: Math.max(1, Math.min(maxMinutes, Number(e.target.value) || 1)) })}
            className={cn(inputClass, 'w-24')}
          />
        </label>
        {!ownPractice && (
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Ready by</span>
            <input type="date" min={today} value={draft.due} onChange={e => e.target.value && set({ due: e.target.value })} className={cn(inputClass, 'w-44')} />
          </label>
        )}
      </div>

      {draft.howTo.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">Steps</span>
          <ol className="flex list-decimal flex-col gap-1 pl-6 text-sm">
            {draft.howTo.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </div>
      )}

      <p className="text-sm">
        <span className="font-medium">First session:</span> {shareText(draft, share)}
      </p>

      <div>
        <Button onClick={onSave} disabled={saving}>
          {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
          Save to my sessions
        </Button>
      </div>
    </div>
  );
}
