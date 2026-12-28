'use client';

// The Quiz page: today's daily set (5 spaced cards, about 3 minutes) and free practice by type
// (Notation, Ear, Sequences, or Mixed) in rounds of 5 or 10. The Today tile (QuizTile.tsx) runs
// today's set too. Every name is written for the player's horn; sounds play at concert pitch.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GraduationCap, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { localDateKey } from '@/lib/dates';
import { NOTE_PAD, SECTIONS, type QuizCard, type Streak } from '@/lib/quiz';
import { MicToggle, QuestionView, QuizHome, ResultsView, type OverviewData, type PracticeChoice, type ReadingRecord, type Result } from '@/components/QuizViews';
import { ReadingDrill } from '@/components/ReadingDrill';
import { useMicNotes, useMicPreference } from '@/components/useMicNotes';
import { writtenPcOf } from '@/lib/pitch';
import { loadSax, playSaxNote } from '@/lib/saxSampler';

const CHANGED = 'jazz-coach:quiz-changed';

export type Daily = { configured: boolean; cards: QuizCard[]; answers: Result[]; answeredToday: number; done: boolean; streak: Streak | null };
type Run =
  | { mode: 'daily'; round: number }
  | { mode: 'practice'; section: PracticeChoice | 'weak'; count: 5 | 10; round: number }
  | { mode: 'review'; cards: QuizCard[]; round: number }; // the misses from the last round, again

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'Could not load the quiz');
  return json;
}
export const loadDaily = (round: number) => getJson<Daily>(`/api/quiz?today=${localDateKey()}&round=${round}`);
/** Only the first answer to a card counts for its spacing, so call this once per card and round. */
export function saveAnswer(key: string, right: boolean, practice = false) {
  void fetch('/api/quiz', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, right, today: localDateKey(), practice }),
  }).catch(() => {});
}
/** Today's set is finished: record the day, and get the streak with it. */
export const finishDay = (cards: number, correct: number): Promise<Streak | null> =>
  fetch('/api/quiz', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ finished: { cards, correct }, today: localDateKey() }),
  })
    .then(r => r.json())
    .then(j => j.streak ?? null);
const loadOverview = () => getJson<OverviewData>(`/api/quiz?today=${localDateKey()}&overview=1`);
const loadReading = () => getJson<ReadingRecord>('/api/reading');
const loadPractice = (section: string, count: number, round: number) =>
  getJson<{ cards: QuizCard[] }>(`/api/quiz?today=${localDateKey()}&mode=practice&section=${section}&count=${count}&round=${round}`);


// ─── Sound: concert pitch, a recorded sax ─────────────────────────────────────

/** Frequency in Hz for a MIDI note (A4 = 69 = 440 Hz). */
export const midiToHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

export function useQuizAudio() {
  const ctxRef = useRef<AudioContext | null>(null);
  const masterRef = useRef<GainNode | null>(null);
  useEffect(() => {
    const ctx = (ctxRef.current ??= new AudioContext());
    void loadSax(ctx);
    return () => {
      void ctx.close();
      ctxRef.current = null; // the decoded samples carry over to a new context
    };
  }, []);
  return useCallback((audio: NonNullable<QuizCard['audio']>, slow = false) => {
    const ctx = (ctxRef.current ??= new AudioContext());
    void ctx.resume();
    void loadSax(ctx);
    // A fresh output each time, so a replay cuts off the one still sounding
    masterRef.current?.disconnect();
    const master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);
    masterRef.current = master;
    const step = audio.step * (slow ? 1.7 : 1);
    let total = 0;
    audio.groups.forEach((group, i) => {
      const t = ctx.currentTime + 0.05 + i * step;
      const len = Math.max(step, group.length > 1 ? 1.2 : 0.3);
      for (const m of group) playSaxNote(ctx, master, m, t, len, 1 / Math.sqrt(group.length));
      total = Math.max(total, i * step + len);
    });
    return total; // seconds until it's quiet
  }, []);
}

// ─── The page ─────────────────────────────────────────────────────────────────

export function QuizPage({ titleRef }: { titleRef?: React.Ref<HTMLHeadingElement> }) {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [error, setError] = useState('');
  const [run, setRun] = useState<Run | null>(null);
  const [count, setCount] = useState<5 | 10>(5);
  const [reading, setReading] = useState<ReadingRecord | null>(null);
  const [readingOpen, setReadingOpen] = useState(false);
  const refresh = useCallback(() => {
    loadOverview()
      .then(o => {
        setOverview(o);
        setError('');
      })
      .catch(e => setError(e.message));
    loadReading()
      .then(setReading)
      .catch(() => setReading(null)); // the drill still runs without its history
  }, []);
  const endRun = () => {
    setRun(null);
    setReadingOpen(false);
    refresh();
  };
  useEffect(() => {
    refresh();
    window.addEventListener(CHANGED, refresh);
    return () => window.removeEventListener(CHANGED, refresh);
  }, [refresh]);

  if (readingOpen) return <ReadingDrill record={reading} onExit={endRun} />;

  // A round takes the overview's place on the Quiz tab (the top bar stays)
  if (run) {
    return (
      <QuizRunner
        key={JSON.stringify({ ...run, cards: run.mode === 'review' ? run.cards.map(c => c.key) : undefined })}
        run={run}
        onExit={endRun}
        onAgain={() => setRun(run.mode === 'review' ? { mode: 'practice', section: 'mixed', count: 5, round: 0 } : { ...run, round: run.round + 1 })}
        onReview={cards => setRun({ mode: 'review', cards, round: 0 })}
      />
    );
  }

  return (
      <QuizHome
        overview={overview}
        error={error}
        count={count}
        onCount={setCount}
        onStartDaily={round => setRun({ mode: 'daily', round })}
        onPractice={section => setRun({ mode: 'practice', section, count, round: 0 })}
        onPracticeWeak={() => setRun({ mode: 'practice', section: 'weak', count: 5, round: 0 })}
        onReading={() => setReadingOpen(true)}
        reading={reading}
        titleRef={titleRef}
      />
  );
}

// ─── One round: a focused card on the Quiz tab ────────────────────────────────

function QuizRunner({ run, onExit, onAgain, onReview }: { run: Run; onExit: () => void; onAgain: () => void; onReview: (cards: QuizCard[]) => void }) {
  const [queue, setQueue] = useState<QuizCard[]>(run.mode === 'review' ? run.cards : []);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'empty' | 'error'>(run.mode === 'review' ? 'ready' : 'loading');
  const [error, setError] = useState('');
  const [round, setRound] = useState(run.round);
  const [playing, setPlaying] = useState(false);
  const [listened, setListened] = useState(false); // to this question
  const [heard, setHeard] = useState<string | null>(null);
  const [micOn, setMicOn] = useMicPreference();
  const requeued = useRef(new Set<string>());
  const playTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sound = useQuizAudio();
  const practice = run.mode !== 'daily';

  useEffect(() => {
    if (run.mode === 'review') return;
    let stale = false; // a second load must not reset a set already under way
    const load =
      run.mode === 'daily'
        ? // Today's set already done: starting it again gives another round
          loadDaily(run.round).then(t => (run.round === 0 && t.done ? loadDaily(1).then(t2 => ({ cards: t2.cards, r: 1 })) : { cards: t.cards, r: run.round }))
        : loadPractice(run.section, run.count, run.round).then(t => ({ cards: t.cards, r: run.round }));
    load
      .then(({ cards, r }) => {
        if (stale) return;
        setRound(r);
        setQueue(cards);
        setState(cards.length ? 'ready' : 'empty');
      })
      .catch(e => {
        if (stale) return;
        setError(e.message);
        setState('error');
      });
    return () => {
      stale = true;
    };
  }, [run]);

  useEffect(() => () => clearTimeout(playTimer.current), []);
  // Each new question starts at the top of the page
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [index]);

  const card = queue[index];
  const finished = state === 'ready' && index >= queue.length;

  // Today's set finished: record the day for the streak (free practice doesn't count)
  const [streak, setStreak] = useState<Streak | null>(null);
  const markedDay = useRef(false);
  useEffect(() => {
    if (!finished || run.mode !== 'daily' || markedDay.current) return;
    markedDay.current = true;
    finishDay(results.length, results.filter(r => r.right).length)
      .then(streak => {
        setStreak(streak);
        window.dispatchEvent(new Event(CHANGED));
      })
      .catch(() => {});
  }, [finished, run.mode, results]);

  const play = useCallback(
    (audio: NonNullable<QuizCard['audio']>, slow = false) => {
      const secs = sound(audio, slow);
      setPlaying(true);
      setListened(true);
      clearTimeout(playTimer.current);
      playTimer.current = setTimeout(() => setPlaying(false), secs * 1000);
    },
    [sound]
  );

  const locked = !!card?.audio && !listened; // hear it before you answer
  const answer = useCallback(
    (i: number, played: string | null = null) => {
      if (!card || locked || picked !== null) return;
      setPicked(i);
      setHeard(played);
      const right = i === card.answer;
      if (!results.some(r => r.card.key === card.key)) {
        setResults(rs => [...rs, { card, right }]);
        // Only the first answer counts for spacing; a missed card comes back at the end of the round
        saveAnswer(card.key, right, practice);
      }
      if (!right && !requeued.current.has(card.key)) {
        requeued.current.add(card.key);
        setQueue(q => [...q, card]);
      }
    },
    [card, locked, picked, results, practice]
  );

  // Played on the horn: the written note, matched to a choice (a note that isn't one is wrong)
  const canPlay = !!card?.optionPcs && !finished;
  const onNote = useCallback(
    (concertMidi: number) => {
      if (!card?.optionPcs || picked !== null) return;
      const pc = writtenPcOf(concertMidi);
      const i = card.optionPcs.indexOf(pc);
      answer(i, i >= 0 ? card.options[i] : NOTE_PAD[pc]);
    },
    [card, picked, answer]
  );
  const mic = useMicNotes(onNote, { enabled: micOn && canPlay, paused: playing || locked || picked !== null });

  const next = useCallback(() => {
    setPicked(null);
    setHeard(null);
    setListened(false);
    setIndex(i => i + 1);
    if (index + 1 >= queue.length) window.dispatchEvent(new Event(CHANGED));
  }, [index, queue.length]);

  // Keys: 1–4 or A–D answer, Enter (or →) goes on, Esc closes. A layout effect, so a key pressed
  // the moment a card appears isn't lost
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') return onExit();
      if (!card || finished) return;
      const i = '1234'.indexOf(e.key) >= 0 ? '1234'.indexOf(e.key) : 'abcd'.indexOf(e.key.toLowerCase());
      if (picked === null && i >= 0 && e.key.length === 1 && card.options.length <= 4) {
        e.preventDefault();
        answer(i);
      } else if (picked !== null && (e.key === 'Enter' || e.key === 'ArrowRight')) {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [card, finished, picked, answer, next, onExit]);

  const title =
    run.mode === 'daily'
      ? round
        ? 'One more round'
        : "Today's set"
      : run.mode === 'review'
        ? 'Review misses'
        : run.section === 'mixed'
          ? 'Mixed'
          : run.section === 'weak'
            ? 'Weak spots'
            : (SECTIONS.find(s => s.id === run.section)?.label ?? '');
  const shown = Math.min(index + 1, queue.length);
  const progress = finished ? 1 : queue.length ? index / queue.length : 0;

  return (
    <section aria-label={title} className="flex flex-col gap-4 pt-2">
      {/* Close, title, progress */}
      <div className="flex flex-col gap-2">
        <div className="flex w-full items-center gap-3">
          <Button variant="ghost" size="icon" className="-ml-2 shrink-0" onClick={onExit} aria-label="Close quiz">
            <X aria-hidden />
          </Button>
          <span className="flex-1 truncate text-sm font-semibold">{title}</span>
          {state === 'ready' && !finished && (
            <span className="text-sm tabular-nums text-muted-foreground">
              {shown} of {queue.length}
            </span>
          )}
        </div>
        <div className="h-1 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={queue.length} aria-valuenow={finished ? queue.length : index}>
          <div className="h-full rounded-full bg-primary transition-[width] duration-500 ease-spring" style={{ width: `${progress * 100}%` }} />
        </div>
        {canPlay && state === 'ready' && <MicToggle on={micOn} status={mic.status} level={mic.level} onChange={setMicOn} />}
      </div>

      <Card className="overflow-x-hidden px-5 pb-24 sm:px-8">
        <div className="@container w-full">
          {state === 'loading' && <div className="h-64 animate-pulse rounded-surface bg-muted/60" />}
          {state === 'error' && <p className="text-sm text-destructive">{error}</p>}
          {state === 'empty' && (
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <GraduationCap className="size-10 text-muted-foreground" aria-hidden />
              <p className="text-muted-foreground">{practice ? 'No cards for this yet.' : 'Nothing to quiz yet. Practice a goal this week and cards will appear.'}</p>
              <Button variant="outline" onClick={onExit}>
                Back to Quiz
              </Button>
            </div>
          )}
          {state === 'ready' && card && !finished && (
            <QuestionView key={`${card.key}:${index}`} card={card} picked={picked} heard={heard} playing={playing} locked={locked} onPick={i => answer(i)} onPlay={slow => card.audio && play(card.audio, slow)} />
          )}
          {finished && (
            <ResultsView
              results={results}
              practice={practice}
              streak={streak}
              onReplay={c => c.audio && play(c.audio)}
              onReview={() => onReview(results.filter(r => !r.right).map(r => r.card))}
              onAgain={onAgain}
              onDone={onExit}
            />
          )}
        </div>
      </Card>

      {/* Next, pinned to the bottom of the screen (right side) once you've answered; on a phone, above the tabs */}
      {state === 'ready' && card && !finished && picked !== null && (
        <div className="pointer-events-none sticky bottom-0 -mt-20 flex justify-end pb-[max(1rem,env(safe-area-inset-bottom))] pr-4 max-sm:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] max-sm:pb-4 sm:pr-8">
          <div className="flex justify-end">
            <Button autoFocus className="pointer-events-auto shadow-lg" onClick={next}>
              {index + 1 >= queue.length ? 'See results' : 'Next'}
              <kbd className="ml-1 hidden rounded bg-primary-foreground/20 px-1.5 text-xs font-normal sm:inline">↵</kbd>
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
