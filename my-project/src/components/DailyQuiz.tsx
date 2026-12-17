'use client';

// The daily quiz: 5 short cards (theory and ear) outside the practice session, about 3 minutes.
// The Today tile and the coach panel both open it; the quiz itself is one dialog, mounted once.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Ear, GraduationCap, Play, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import MusicNotation from '@/components/MusicNotation';
import { Widget } from '@/components/HomeWidgets';
import { cn } from '@/lib/utils';
import { localDateKey } from '@/lib/dates';
import type { QuizCard } from '@/lib/quiz';

const OPEN = 'jazz-coach:open-quiz';
const CHANGED = 'jazz-coach:quiz-changed';

/** Open the daily quiz from anywhere (the Today tile, the coach panel). */
export function openDailyQuiz() {
  window.dispatchEvent(new Event(OPEN));
}

type Today = { configured: boolean; cards: QuizCard[]; answeredToday: number; done: boolean };

async function loadQuiz(round: number): Promise<Today> {
  const res = await fetch(`/api/quiz?today=${localDateKey()}&round=${round}`);
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'Could not load the quiz');
  return json;
}

const minutesFor = (n: number) => Math.max(1, Math.round(n * 0.6));

// ─── Today tile ───────────────────────────────────────────────────────────────

export function DailyQuizTile({ className }: { className?: string }) {
  const [today, setToday] = useState<Today | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(() => {
    loadQuiz(0)
      .then(t => {
        setToday(t);
        setError('');
      })
      .catch(e => setError(e.message));
  }, []);
  useEffect(() => {
    refresh();
    window.addEventListener(CHANGED, refresh);
    return () => window.removeEventListener(CHANGED, refresh);
  }, [refresh]);

  const n = today?.cards.length ?? 0;
  return (
    <Widget icon={<GraduationCap />} label="Daily quiz" className={className}>
      {error ? (
        <small className="text-destructive">{error}</small>
      ) : !today ? (
        <div className="h-10 animate-pulse rounded-inset bg-muted/60" />
      ) : today.done ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-1.5 text-lg font-semibold">
            <Check className="size-5 text-primary" aria-hidden /> Done today
          </p>
          <Button variant="outline" size="sm" className="w-fit pointer-coarse:h-11" onClick={openDailyQuiz}>
            One more round
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <p className="text-lg font-semibold">
              {n} {n === 1 ? 'card' : 'cards'}, about {minutesFor(n)} min
            </p>
            <small className="text-muted-foreground">Spell, name, connect and hear: from this week&apos;s practice.</small>
          </div>
          <Button size="sm" className="w-fit pointer-coarse:h-11" onClick={openDailyQuiz}>
            Start
          </Button>
        </div>
      )}
    </Widget>
  );
}

// ─── Sound: concert pitch, a soft synth ───────────────────────────────────────

function useQuizAudio() {
  const ctxRef = useRef<AudioContext | null>(null);
  useEffect(() => () => void ctxRef.current?.close(), []);
  return useCallback((groups: number[][]) => {
    const ctx = (ctxRef.current ??= new AudioContext());
    void ctx.resume();
    const master = ctx.createGain();
    master.gain.value = 0.18;
    master.connect(ctx.destination);
    const len = groups.length > 2 ? 1.1 : 0.9;
    groups.forEach((group, i) => {
      const t = ctx.currentTime + 0.05 + i * len;
      for (const m of group) {
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.value = 440 * 2 ** ((m - 69) / 12);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(1 / Math.sqrt(group.length), t + 0.02);
        env.gain.exponentialRampToValueAtTime(0.001, t + len * 0.95);
        o.connect(env).connect(master);
        o.start(t);
        o.stop(t + len);
      }
    });
  }, []);
}

// ─── The quiz ─────────────────────────────────────────────────────────────────

type Result = { key: string; topic: string; right: boolean };

export function DailyQuizDialog() {
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);
  const [queue, setQueue] = useState<QuizCard[]>([]);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'empty' | 'error'>('loading');
  const [error, setError] = useState('');
  const requeued = useRef(new Set<string>());
  const play = useQuizAudio();

  const start = useCallback((r: number) => {
    setState('loading');
    setRound(r);
    setIndex(0);
    setPicked(null);
    setResults([]);
    requeued.current = new Set();
    loadQuiz(r)
      .then(t => {
        // Today's quiz already done: opening it again starts another round
        if (r === 0 && t.done) return loadQuiz(1).then(t2 => ({ t: t2, r: 1 }));
        return { t, r };
      })
      .then(({ t, r: used }) => {
        setRound(used);
        setQueue(t.cards);
        setState(t.cards.length ? 'ready' : 'empty');
      })
      .catch(e => {
        setError(e.message);
        setState('error');
      });
  }, []);

  useEffect(() => {
    const onOpen = () => {
      setOpen(true);
      start(0);
    };
    window.addEventListener(OPEN, onOpen);
    return () => window.removeEventListener(OPEN, onOpen);
  }, [start]);

  const card = queue[index];
  const finished = state === 'ready' && index >= queue.length;

  function answer(i: number) {
    if (!card || picked !== null) return;
    setPicked(i);
    const right = i === card.answer;
    const firstTry = !results.some(r => r.key === card.key);
    if (firstTry) {
      setResults(rs => [...rs, { key: card.key, topic: card.topic, right }]);
      // Only the first answer counts for spacing; a missed card comes back at the end of today's quiz
      void fetch('/api/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: card.key, right, today: localDateKey() }),
      }).catch(() => {});
    }
    if (!right && !requeued.current.has(card.key)) {
      requeued.current.add(card.key);
      setQueue(q => [...q, card]);
    }
  }

  function next() {
    setPicked(null);
    setIndex(i => i + 1);
    if (index + 1 >= queue.length) window.dispatchEvent(new Event(CHANGED));
  }

  function close(o: boolean) {
    setOpen(o);
    if (!o) window.dispatchEvent(new Event(CHANGED));
  }

  const staffData = useMemo(
    () => (card?.staff ? { lines: [{ notes: card.staff }], concertLabel: '', writtenLabel: 'Written for Eb alto' } : null),
    [card]
  );
  const right = results.filter(r => r.right).length;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-4 overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{round ? 'One more round' : 'Daily quiz'}</DialogTitle>
          <DialogDescription>
            {state === 'ready' && !finished ? `Card ${Math.min(index + 1, queue.length)} of ${queue.length} · names are written for Eb alto` : 'Names are written for Eb alto.'}
          </DialogDescription>
        </DialogHeader>

        {state === 'loading' && <div className="h-48 animate-pulse rounded-inset bg-muted/60" />}
        {state === 'error' && <p className="text-sm text-destructive">{error}</p>}
        {state === 'empty' && (
          <p className="text-sm text-muted-foreground">Nothing to quiz yet. Practise a goal this week and cards will appear.</p>
        )}

        {state === 'ready' && card && !finished && (
          <div className="flex flex-col gap-4">
            <p className="text-lg font-semibold leading-snug">{card.prompt}</p>
            {staffData && <MusicNotation data={staffData} />}
            {card.audio && (
              <Button variant="secondary" className="h-12 w-fit gap-2 px-5" onClick={() => play(card.audio!)}>
                {picked === null ? <Ear aria-hidden /> : <Play aria-hidden />}
                {picked === null ? 'Play it' : 'Play again'}
              </Button>
            )}
            <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="Answers">
              {card.options.map((o, i) => {
                const isAnswer = picked !== null && i === card.answer;
                const isWrongPick = picked === i && i !== card.answer;
                return (
                  <button
                    key={o}
                    type="button"
                    disabled={picked !== null}
                    onClick={() => answer(i)}
                    className={cn(
                      'flex min-h-14 items-center justify-between gap-2 rounded-control border border-border bg-card px-4 py-3 text-left text-base transition-colors',
                      picked === null && 'hover:bg-muted active:scale-[0.99]',
                      isAnswer && 'border-primary bg-primary/10 text-foreground',
                      isWrongPick && 'border-destructive bg-destructive/10',
                      picked !== null && !isAnswer && !isWrongPick && 'opacity-60'
                    )}>
                    <span>{o}</span>
                    {isAnswer && <Check className="size-5 shrink-0 text-primary" aria-label="Right answer" />}
                    {isWrongPick && <X className="size-5 shrink-0 text-destructive" aria-label="Your answer" />}
                  </button>
                );
              })}
            </div>
            {picked !== null && (
              <div className="flex flex-wrap items-center justify-between gap-3" role="status">
                <p className="text-sm">
                  <span className={cn('font-semibold', picked === card.answer ? 'text-primary' : 'text-destructive')}>
                    {picked === card.answer ? 'Right. ' : 'Not quite. '}
                  </span>
                  {card.explain}
                  {picked !== card.answer && queue.slice(index + 1).some(c => c.key === card.key) && ' It comes back at the end.'}
                </p>
                <Button className="h-11 px-6" onClick={next} autoFocus>
                  {index + 1 >= queue.length ? 'Finish' : 'Next'}
                </Button>
              </div>
            )}
          </div>
        )}

        {finished && (
          <div className="flex flex-col gap-4">
            <p className="text-2xl font-semibold">
              {right} of {results.length} right
            </p>
            {results.some(r => !r.right) && (
              <div className="flex flex-col gap-1">
                <small className="text-muted-foreground">Coming back tomorrow:</small>
                <ul className="flex flex-col gap-1 text-sm">
                  {results.filter(r => !r.right).map(r => (
                    <li key={r.key}>{r.topic}</li>
                  ))}
                </ul>
              </div>
            )}
            <small className="text-muted-foreground">Right answers come back later and later: 1, 3, 7, 21, then 60 days.</small>
            <div className="flex flex-wrap gap-2">
              <Button className="h-11" onClick={() => close(false)}>
                Done
              </Button>
              <Button variant="outline" className="h-11" onClick={() => start(round + 1)}>
                One more round
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
