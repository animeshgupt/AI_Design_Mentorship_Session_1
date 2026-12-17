'use client';

// Teacher's work on Today: type what your teacher assigned, see what the coach understood
// (notes on the staff in written Eb, keys, how it's spread to the lesson, the small steps),
// change anything, then save. Saved work shows up in each session's Technique part.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Loader2, NotebookPen, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Widget } from '@/components/HomeWidgets';
import MusicNotation from '@/components/MusicNotation';
import { usePracticeData } from '@/components/PracticeData';
import {
  ALL_KEYS,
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
  const [adding, setAdding] = useState(false);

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
      action={
        !adding && (
          <Button variant="ghost" size="xs" onClick={() => setAdding(true)} className="text-muted-foreground pointer-coarse:h-11 pointer-coarse:px-4">
            <Plus aria-hidden /> Add
          </Button>
        )
      }
    >
      {error && <small className="text-destructive">{error}</small>}
      {!configured && <small className="text-muted-foreground">Run supabase/migrations/20261220_assignments.sql in Supabase to save teacher&apos;s work.</small>}
      {adding && (
        <AddAssignment
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            changed();
          }}
        />
      )}
      {!list && !error ? (
        <div className="h-16 animate-pulse rounded-inset bg-muted/60" />
      ) : active.length ? (
        <ul className="flex flex-col gap-3">
          {active.map(a => (
            <AssignmentRow key={a.id} a={a} onChange={changed} />
          ))}
        </ul>
      ) : (
        !adding && (
          <p className="text-sm text-muted-foreground">
            Type in what your teacher gave you this week. The coach breaks it into keys and steps and fits it into your sessions until the lesson.
          </p>
        )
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
        <h3 className="text-base">{a.title}</h3>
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

function AddAssignment({ onCancel, onSaved }: { onCancel: () => void; onSaved: () => void }) {
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<AssignmentDraft | null>(null);
  const [busy, setBusy] = useState<'' | 'reading' | 'saving'>('');
  const [error, setError] = useState('');
  const today = localDateKey();

  const read = () => {
    setBusy('reading');
    setError('');
    call('POST', { text, today })
      .then(j => setDraft(j.draft))
      .catch(e => setError(e.message))
      .finally(() => setBusy(''));
  };
  const save = () => {
    if (!draft) return;
    setBusy('saving');
    setError('');
    call('POST', { draft, today })
      .then(onSaved)
      .catch(e => setError(e.message))
      .finally(() => setBusy(''));
  };

  return (
    <div className="flex flex-col gap-3 rounded-inset border border-border p-4">
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">What did your teacher assign?</span>
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          rows={3}
          maxLength={600}
          placeholder="e.g. 1, 3, flat 5, 6 and flat 7 in all keys"
          className={cn(inputClass, 'resize-y')}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button onClick={read} disabled={!text.trim() || !!busy}>
          {busy === 'reading' ? <Loader2 className="animate-spin" aria-hidden /> : draft ? <RotateCcw aria-hidden /> : null}
          {busy === 'reading' ? 'Reading it…' : draft ? 'Read it again' : 'Read it'}
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={!!busy}>
          Cancel
        </Button>
      </div>
      {error && <small className="text-destructive">{error}</small>}
      {draft && <DraftReview draft={draft} today={today} onChange={setDraft} onSave={save} saving={busy === 'saving'} />}
    </div>
  );
}

/** A breakdown from the Coach chat: the same review, saved from the chat. */
export function DraftCard({ initial }: { initial: AssignmentDraft }) {
  const { planChanged } = usePracticeData();
  const [draft, setDraft] = useState(initial);
  const [state, setState] = useState<'' | 'saving' | 'saved'>('');
  const [error, setError] = useState('');
  const today = localDateKey();
  if (state === 'saved') {
    return (
      <p className="flex items-center gap-1.5 rounded-inset bg-muted px-3 py-2 text-sm">
        <Check className="size-4 text-success" aria-hidden /> Saved: {draft.title} is in your sessions from the next plan.
      </p>
    );
  }
  return (
    <div className="w-full rounded-inset border border-border bg-card p-3">
      <DraftReview
        draft={draft}
        today={today}
        onChange={setDraft}
        saving={state === 'saving'}
        onSave={() => {
          setState('saving');
          setError('');
          call('POST', { draft, today })
            .then(() => {
              setState('saved');
              planChanged();
            })
            .catch(e => {
              setError(e.message);
              setState('');
            });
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
  onSave,
  saving,
}: {
  draft: AssignmentDraft;
  today: string;
  onChange: (d: AssignmentDraft) => void;
  onSave: () => void;
  saving: boolean;
}) {
  const set = (p: Partial<AssignmentDraft>) => onChange({ ...draft, ...p });
  const share = useMemo(() => todayShare(draft, [], today), [draft, today]);
  const firstKey = draft.keys[0];
  const notation = draft.formula && firstKey ? assignmentNotation(draft.formula, firstKey, draft.shape) : null;
  const keyBased = draft.keys.length > 0;
  const toggleKey = (k: string) => {
    const keys = draft.keys.includes(k) ? draft.keys.filter(x => x !== k) : ALL_KEYS.filter(x => x === k || draft.keys.includes(x));
    // Keep at least one key: an empty list would turn it into "not key-based"
    if (keys.length) set({ keys, split: keys.length > 1 ? draft.split : 'spread' });
  };
  const maxMinutes = draft.split === 'all' ? Math.max(1, Math.floor(MAX_BLOCK_MINUTES / Math.max(1, draft.keys.length))) : keyBased ? MAX_MINUTES_PER_KEY : MAX_BLOCK_MINUTES;

  return (
    <div className="flex flex-col gap-4 border-t border-border pt-4">
      <div className="flex flex-col gap-1">
        <span className="text-sm font-semibold text-muted-foreground">Here&apos;s what I understood</span>
        <h3 className="text-lg">{draft.title}</h3>
        <p className="text-sm">{draft.understood}</p>
        {draft.question && (
          <p className="rounded-inset bg-primary/10 px-3 py-2 text-sm text-primary">
            {draft.question} <span className="text-foreground/70">If it&apos;s wrong, add the answer above and read it again.</span>
          </p>
        )}
      </div>

      {notation && (
        <div className="rounded-inset bg-background p-2">
          <MusicNotation data={notation} />
        </div>
      )}

      {keyBased && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Keys (written), easiest first</legend>
          <div className="flex flex-wrap gap-1.5">
            {ALL_KEYS.map(k => {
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

      {keyBased && draft.keys.length > 1 && (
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
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">Ready by</span>
          <input type="date" min={today} value={draft.due} onChange={e => e.target.value && set({ due: e.target.value })} className={cn(inputClass, 'w-44')} />
        </label>
      </div>

      {draft.howTo.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">Each key, step by step</span>
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm">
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
