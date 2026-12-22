'use client';

// The adaptive coach in the app:
// - CoachDecisions: on the plan card, one line per change the coach made, with its reason and
//   "Do it the usual way".
// - CoachSuggestion: a quiet inline card after a low rating, with Accept / Keep going.
// - WeeklyReview: in the coach panel, a list of suggestions to apply or skip.
// - WeeklyReviewToday: on Today, the review that ran by itself before Thursday's lesson.
// - AdaptiveCoachToggle: the on/off setting (this device).

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { cn } from '@/lib/utils';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { PART_LABEL, type SessionPart } from '@/lib/sessionParts';
import { adaptiveCoachOn, setAdaptiveCoach, subscribeAdaptiveCoach } from '@/lib/coachSetting';

export type CoachDecisionView = { id: string; kind: string; goalId: string; part: SessionPart | null; label: string; reason: string };

function CoachTag({ part }: { part?: SessionPart | null }) {
  return (
    <Badge variant="secondary" className="text-primary">
      <Sparkles aria-hidden />
      Coach{part ? ` · ${PART_LABEL[part]}` : ''}
    </Badge>
  );
}

export function CoachDecisions({ decisions, onUsualWay }: { decisions: CoachDecisionView[]; onUsualWay: (d: CoachDecisionView) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  if (!decisions.length) return null;
  return (
    <ul className="flex flex-col gap-1.5" aria-label="Changes the coach made">
      {decisions.map(d => (
        <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-inset bg-muted px-3 py-2 text-sm">
          <span className="flex min-w-0 flex-col gap-0.5">
            <CoachTag part={d.part} />
            <span className="font-medium">{d.label}</span>
            <span className="text-xs text-muted-foreground">{d.reason}</span>
          </span>
          <Button
            size="xs"
            variant="ghost"
            disabled={busy === d.id}
            onClick={() => {
              setBusy(d.id);
              onUsualWay(d);
            }}
          >
            Do it the usual way
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function CoachSuggestion({ label, reason, onAccept, onDismiss }: { label: string; reason: string; onAccept: () => void; onDismiss: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-inset border border-border bg-background px-3 py-2 text-sm">
      <span className="flex min-w-0 flex-col gap-0.5">
        <CoachTag />
        <span className="font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">{reason}</span>
      </span>
      <span className="flex gap-1">
        <Button size="xs" onClick={onAccept}>
          Accept
        </Button>
        <Button size="xs" variant="ghost" onClick={onDismiss}>
          Keep going
        </Button>
      </span>
    </div>
  );
}

type WeeklyItem = CoachDecisionView & { proposal: Record<string, unknown> };
type StoredReview = { id: string; createdAt: string; source: 'auto' | 'asked'; summary: string; proposals: WeeklyItem[] };

/** The latest kept review (the Thursday run or one you asked for), from the last 7 days. */
function useLatestReview(keep: (r: StoredReview) => boolean = () => true): [StoredReview | null, (r: StoredReview) => void] {
  const [review, setReview] = useState<StoredReview | null>(null);
  useEffect(() => {
    let live = true;
    fetch('/api/coach/weekly')
      .then(r => (r.ok ? r.json() : null))
      .then(d => live && d?.review && keep(d.review) && setReview(d.review))
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once, when the card opens
  }, []);
  return [review, setReview];
}

const whenText = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });

/** The review's summary and its suggestions, each to apply or skip. */
function WeeklyList({ summary, items }: { summary: string; items: WeeklyItem[] }) {
  const [handled, setHandled] = useState<Record<string, 'applied' | 'skipped'>>({});
  async function apply(item: WeeklyItem) {
    setHandled(h => ({ ...h, [item.id]: 'applied' }));
    await fetch('/api/coach/weekly', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ apply: item.proposal }),
    }).catch(() => {});
  }
  return (
    <>
      {summary && <p className="text-xs text-muted-foreground">{summary}</p>}
      {!items.length && <p className="text-xs text-muted-foreground">Nothing to change this week.</p>}
      <ul className="flex flex-col gap-1.5">
        {items.map(item => (
          <li key={item.id} className="flex flex-col gap-1 rounded-inset bg-muted px-3 py-2 text-sm">
            <span className="font-medium">{item.label}</span>
            <span className="text-xs text-muted-foreground">{item.reason}</span>
            {handled[item.id] ? (
              <small className="text-muted-foreground">{handled[item.id] === 'applied' ? 'Applied: the coach plans with it.' : 'Skipped.'}</small>
            ) : (
              <span className="flex gap-1">
                <Button size="xs" onClick={() => apply(item)}>
                  Apply
                </Button>
                <Button size="xs" variant="ghost" onClick={() => setHandled(h => ({ ...h, [item.id]: 'skipped' }))}>
                  Skip
                </Button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/** In the coach panel: the latest review if there is one, and a button to run a fresh one. */
export function WeeklyReview() {
  const [review, setReview] = useLatestReview();
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [error, setError] = useState('');

  async function run() {
    setState('loading');
    setError('');
    try {
      const res = await fetch('/api/coach/weekly', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error ?? 'The review failed');
      setReview({ id: crypto.randomUUID(), createdAt: data.createdAt ?? new Date().toISOString(), source: 'asked', summary: data.summary ?? '', proposals: data.proposals ?? [] });
      setState('idle');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState('error');
    }
  }

  return (
    <section className="flex flex-col gap-2" aria-label="Weekly review">
      <Button size="sm" variant="secondary" onClick={run} disabled={state === 'loading'}>
        <Sparkles aria-hidden />
        {state === 'loading' ? 'Reviewing your week…' : review ? 'Review again' : 'Weekly review'}
      </Button>
      {state === 'error' && <p className="text-xs text-destructive">{error}</p>}
      {review && state !== 'loading' && (
        <>
          <small className="text-muted-foreground">
            {review.source === 'auto' ? 'Ran by itself' : 'You asked'} on {whenText(review.createdAt)}
          </small>
          <WeeklyList key={review.id} summary={review.summary} items={review.proposals} />
        </>
      )}
    </section>
  );
}

/**
 * On Today: the review that ran by itself before Thursday's lesson, for 2 days after it ran
 * (so it's there Thursday afternoon to take to the lesson). Nothing shows otherwise.
 */
export function WeeklyReviewToday({ className }: { className?: string }) {
  const [review] = useLatestReview(r => r.source === 'auto' && Date.now() - new Date(r.createdAt).getTime() <= 2 * 86_400_000);
  if (!review) return null;
  return (
    <section aria-label="Weekly review for your lesson" className={cn('flex flex-col gap-2 rounded-surface bg-card p-5 shadow-sm ring-1 ring-border', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2">
          <Sparkles aria-hidden className="size-4 text-primary" />
          Your week, for Thursday&apos;s lesson
        </h2>
        <small className="text-muted-foreground">Ready {whenText(review.createdAt)}</small>
      </div>
      <WeeklyList key={review.id} summary={review.summary} items={review.proposals} />
    </section>
  );
}

export function useAdaptiveCoach(): boolean {
  return useSyncExternalStore(subscribeAdaptiveCoach, adaptiveCoachOn, () => true);
}

export function AdaptiveCoachToggle({ onChange }: { onChange?: (on: boolean) => void }) {
  const on = useAdaptiveCoach();
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
      <input
        type="checkbox"
        checked={on}
        onChange={e => {
          setAdaptiveCoach(e.target.checked);
          onChange?.(e.target.checked);
        }}
        className="size-4 rounded-control border border-input accent-primary focus-visible:ring-2 focus-visible:ring-ring/30"
      />
      Adaptive coach
    </label>
  );
}

export type AfterRungSuggestion = {
  label: string;
  reason: string;
  proposal: Record<string, unknown> & { kind: string; bpm?: number };
  step?: { rung: string; part: { startBar: number; endBar: number } | null } | null;
};

/**
 * After a low rating: ask the coach for one suggestion (only with the adaptive coach on).
 * `accept` saves it and hands it back for the player to act on.
 */
export function useAfterRung() {
  const [suggestion, setSuggestion] = useState<AfterRungSuggestion | null>(null);
  const asked = useRef(false);
  async function ask(body: { itemId?: string; tuneId?: string; rating: number; notes?: string }) {
    if (!adaptiveCoachOn() || asked.current) return;
    asked.current = true; // once per card: the coach isn't a nag
    const res = await fetch('/api/coach/after-rung', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) : null;
    if (data?.suggestion) setSuggestion(data.suggestion);
  }
  async function accept(): Promise<AfterRungSuggestion | null> {
    const s = suggestion;
    setSuggestion(null);
    if (s) {
      await fetch('/api/coach/after-rung', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accept: s.proposal }) }).catch(() => {});
    }
    return s;
  }
  return { suggestion, ask, accept, dismiss: () => setSuggestion(null) };
}
