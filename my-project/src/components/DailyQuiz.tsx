'use client';

// The Quiz page: today's daily set (5 spaced cards, about 3 minutes) and free practice by type
// (Notation, Ear, Sequences, or Mixed) in rounds of 5 or 10. The Today tile and the coach panel
// both open this page. Every name is written for Eb alto; sounds play at concert pitch.

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, GraduationCap, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Widget } from '@/components/HomeWidgets';
import { localDateKey } from '@/lib/dates';
import { SECTIONS, type QuizCard, type Streak } from '@/lib/quiz';
import { MicToggle, minutesFor, QuestionView, QuizHome, ResultsView, StreakLine, type OverviewData, type PracticeChoice, type ReadingRecord, type Result } from '@/components/QuizViews';
import { ReadingDrill } from '@/components/ReadingDrill';
import { useMicNotes, useMicPreference } from '@/components/useMicNotes';
import { nameOfPc, writtenPcOf } from '@/lib/pitch';

const OPEN = 'jazz-coach:open-quiz';
const CHANGED = 'jazz-coach:quiz-changed';

/** PracticeApp listens for this to switch to the Quiz page. */
export const QUIZ_OPEN_EVENT = OPEN;
// The page may mount after the event (it's a different view), so it checks this on mount
let pendingStart = false;

/** Go to the Quiz page from anywhere (the Today tile, the coach panel). `start` begins the daily set. */
export function openDailyQuiz(opts: { start?: boolean } = {}) {
  if (opts.start) pendingStart = true;
  window.dispatchEvent(new CustomEvent(OPEN, { detail: opts }));
}

type Daily = { configured: boolean; cards: QuizCard[]; answeredToday: number; done: boolean; streak: Streak | null };
type Run =
  | { mode: 'daily'; round: number }
  | { mode: 'practice'; section: PracticeChoice | 'weak' | 'notes'; count: 5 | 10; round: number }
  | { mode: 'review'; cards: QuizCard[]; round: number }; // the misses from the last round, again

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'Could not load the quiz');
  return json;
}
const loadDaily = (round: number) => getJson<Daily>(`/api/quiz?today=${localDateKey()}&round=${round}`);
const loadOverview = () => getJson<OverviewData>(`/api/quiz?today=${localDateKey()}&overview=1`);
const loadReading = () => getJson<ReadingRecord>('/api/reading');
const loadPractice = (section: string, count: number, round: number) =>
  getJson<{ cards: QuizCard[] }>(`/api/quiz?today=${localDateKey()}&mode=practice&section=${section}&count=${count}&round=${round}`);


// ─── Today tile ───────────────────────────────────────────────────────────────

export function DailyQuizTile({ className }: { className?: string }) {
  const [today, setToday] = useState<Daily | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(() => {
    loadDaily(0)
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
  // A small tile in the row with Week, Streak and Last session: one number, one line, one button
  return (
    <Widget
      icon={<GraduationCap />}
      label="Quiz"
      className={className}
      action={
        <Button variant="ghost" size="xs" onClick={() => openDailyQuiz()} className="text-muted-foreground pointer-coarse:h-11 pointer-coarse:px-4">
          Open <ArrowRight aria-hidden />
        </Button>
      }
    >
      {error ? (
        <small className="text-destructive">{error}</small>
      ) : !today ? (
        <div className="h-16 animate-pulse rounded-inset bg-muted/60" />
      ) : (
        <div className="flex flex-1 flex-col justify-between gap-3">
          {today.done ? (
            <div>
              <p className="flex items-center gap-1.5 text-3xl font-semibold leading-none">
                <Check className="size-7 text-success" aria-hidden /> Done
              </p>
              <p className="mt-1.5 text-sm text-muted-foreground">Today&apos;s set is finished.</p>
              <StreakLine streak={today.streak} className="mt-2" />
            </div>
          ) : (
            <div>
              <p className="text-3xl font-semibold tabular-nums leading-none">
                {n}
                <span className="ml-1 text-sm font-normal text-muted-foreground">{n === 1 ? 'card' : 'cards'}</span>
              </p>
              <p className="mt-1.5 text-sm text-muted-foreground">Today&apos;s set · about {minutesFor(n)} min</p>
              <StreakLine streak={today.streak} className="mt-2" />
            </div>
          )}
          {!today.done && (
            <Button size="sm" className="w-fit pointer-coarse:h-11" onClick={() => openDailyQuiz({ start: true })}>
              Start
            </Button>
          )}
        </div>
      )}
    </Widget>
  );
}

// ─── Sound: concert pitch, a recorded alto sax ────────────────────────────────

/** Frequency in Hz for a MIDI note (A4 = 69 = 440 Hz). */
export const midiToHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

// Alto sax samples, one per concert note (public/sounds/alto-sax, Musyng Kite, CC BY-SA 3.0).
// Loaded once, the first time a quiz round opens. Notes outside the set are the nearest sample
// pitched up or down; a note not loaded yet falls back to a soft synth.
const SAX_LOW = 46;
const SAX_HIGH = 86;
const saxBuffers = new Map<number, AudioBuffer>();
let saxLoading: Promise<void> | null = null;
function loadSax(ctx: AudioContext) {
  saxLoading ??= Promise.all(
    Array.from({ length: SAX_HIGH - SAX_LOW + 1 }, (_, i) => SAX_LOW + i).map(m =>
      fetch(`/sounds/alto-sax/${m}.mp3`)
        .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then(b => ctx.decodeAudioData(b))
        .then(buf => void saxBuffers.set(m, buf))
        .catch(() => {}) // that note uses the synth
    )
  ).then(() => {});
  return saxLoading;
}

function useQuizAudio() {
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
      for (const m of group) {
        const env = ctx.createGain();
        const level = 1 / Math.sqrt(group.length);
        const nearest = Math.max(SAX_LOW, Math.min(SAX_HIGH, Math.round(m)));
        const buf = saxBuffers.get(nearest);
        if (buf) {
          // The sax: its own attack, held for the note's length, then a short release
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.playbackRate.value = 2 ** ((m - nearest) / 12);
          const end = t + Math.min(len, buf.duration);
          env.gain.setValueAtTime(level, t);
          env.gain.setValueAtTime(level, Math.max(t, end - 0.08));
          env.gain.linearRampToValueAtTime(0.0001, end);
          src.connect(env).connect(master);
          src.start(t);
          src.stop(end + 0.02);
        } else {
          const o = ctx.createOscillator();
          o.type = 'triangle';
          o.frequency.value = midiToHz(m);
          env.gain.setValueAtTime(0, t);
          env.gain.linearRampToValueAtTime(0.2 * level, t + 0.02);
          env.gain.exponentialRampToValueAtTime(0.001, t + len * 0.95);
          o.connect(env).connect(master);
          o.start(t);
          o.stop(t + len);
        }
      }
      total = Math.max(total, i * step + len);
    });
    return total; // seconds until it's quiet
  }, []);
}

// ─── The page ─────────────────────────────────────────────────────────────────

export function QuizPage({ titleRef }: { titleRef?: React.Ref<HTMLHeadingElement> }) {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [error, setError] = useState('');
  // Opened from the tile's Start: begin today's set straight away
  const [run, setRun] = useState<Run | null>(() => {
    if (!pendingStart) return null;
    pendingStart = false;
    return { mode: 'daily', round: 0 };
  });
  const [selected, setSelected] = useState<PracticeChoice | null>(null);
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

  // Start pressed while this page is already open
  useEffect(() => {
    const onOpen = (e: Event) => {
      if (!(e as CustomEvent<{ start?: boolean }>).detail?.start) return;
      pendingStart = false;
      setRun({ mode: 'daily', round: 0 });
    };
    window.addEventListener(OPEN, onOpen);
    return () => window.removeEventListener(OPEN, onOpen);
  }, []);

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
        selected={selected}
        count={count}
        onSelect={setSelected}
        onCount={setCount}
        onStartDaily={round => setRun({ mode: 'daily', round })}
        onPractise={section => setRun({ mode: 'practice', section, count, round: 0 })}
        onPractiseWeak={() => setRun({ mode: 'practice', section: 'weak', count: 5, round: 0 })}
        onNameNotes={() => setRun({ mode: 'practice', section: 'notes', count: 10, round: 0 })}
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
  const [heard, setHeard] = useState<string | null>(null);
  const [micOn, setMicOn] = useMicPreference();
  const requeued = useRef(new Set<string>());
  const playTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sound = useQuizAudio();
  const practice = run.mode !== 'daily';

  useEffect(() => {
    if (run.mode === 'review') return;
    const load =
      run.mode === 'daily'
        ? // Today's set already done: starting it again gives another round
          loadDaily(run.round).then(t => (run.round === 0 && t.done ? loadDaily(1).then(t2 => ({ cards: t2.cards, r: 1 })) : { cards: t.cards, r: run.round }))
        : loadPractice(run.section, run.count, run.round).then(t => ({ cards: t.cards, r: run.round }));
    load
      .then(({ cards, r }) => {
        setRound(r);
        setQueue(cards);
        setState(cards.length ? 'ready' : 'empty');
      })
      .catch(e => {
        setError(e.message);
        setState('error');
      });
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
    fetch('/api/quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ finished: { cards: results.length, correct: results.filter(r => r.right).length }, today: localDateKey() }),
    })
      .then(r => r.json())
      .then(j => {
        setStreak(j.streak ?? null);
        window.dispatchEvent(new Event(CHANGED));
      })
      .catch(() => {});
  }, [finished, run.mode, results]);

  const play = useCallback(
    (audio: NonNullable<QuizCard['audio']>, slow = false) => {
      const secs = sound(audio, slow);
      setPlaying(true);
      clearTimeout(playTimer.current);
      playTimer.current = setTimeout(() => setPlaying(false), secs * 1000);
    },
    [sound]
  );

  const answer = useCallback(
    (i: number, played: string | null = null) => {
      if (!card || picked !== null) return;
      setPicked(i);
      setHeard(played);
      const right = i === card.answer;
      if (!results.some(r => r.card.key === card.key)) {
        setResults(rs => [...rs, { card, right }]);
        // Only the first answer counts for spacing; a missed card comes back at the end of the round
        void fetch('/api/quiz', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: card.key, right, today: localDateKey(), practice }),
        }).catch(() => {});
      }
      if (!right && !requeued.current.has(card.key)) {
        requeued.current.add(card.key);
        setQueue(q => [...q, card]);
      }
    },
    [card, picked, results, practice]
  );

  // Played on the horn: the written note, matched to a choice (a note that isn't one is wrong)
  const canPlay = !!card?.optionPcs && !finished;
  const onNote = useCallback(
    (concertMidi: number) => {
      if (!card?.optionPcs || picked !== null) return;
      const pc = writtenPcOf(concertMidi);
      const i = card.optionPcs.indexOf(pc);
      answer(i, i >= 0 ? card.options[i] : nameOfPc(pc));
    },
    [card, picked, answer]
  );
  const mic = useMicNotes(onNote, { enabled: micOn && canPlay, paused: playing || picked !== null });

  const next = useCallback(() => {
    setPicked(null);
    setHeard(null);
    setIndex(i => i + 1);
    if (index + 1 >= queue.length) window.dispatchEvent(new Event(CHANGED));
  }, [index, queue.length]);

  // Keys: 1–4 or A–D answer, Enter (or →) goes on, Esc closes
  useEffect(() => {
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
            : run.section === 'notes'
              ? 'Name the note'
              : (SECTIONS.find(s => s.id === run.section)?.label ?? '');
  const shown = Math.min(index + 1, queue.length);
  const progress = finished ? 1 : queue.length ? index / queue.length : 0;

  return (
    <section aria-label={title} className="mx-auto flex w-full max-w-3xl flex-col gap-4 pt-2">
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
        <div className="w-full">
          {state === 'loading' && <div className="h-64 animate-pulse rounded-surface bg-muted/60" />}
          {state === 'error' && <p className="text-sm text-destructive">{error}</p>}
          {state === 'empty' && (
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <GraduationCap className="size-10 text-muted-foreground" aria-hidden />
              <p className="text-muted-foreground">{practice ? 'No cards for this yet.' : 'Nothing to quiz yet. Practise a goal this week and cards will appear.'}</p>
              <Button variant="outline" onClick={onExit}>
                Back to Quiz
              </Button>
            </div>
          )}
          {state === 'ready' && card && !finished && (
            <QuestionView key={`${card.key}:${index}`} card={card} picked={picked} heard={heard} playing={playing} onPick={i => answer(i)} onPlay={slow => card.audio && play(card.audio, slow)} />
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

      {/* Next, pinned to the bottom of the screen (right side) once you've answered */}
      {state === 'ready' && card && !finished && picked !== null && (
        <div className="pointer-events-none sticky bottom-0 -mt-20 flex justify-end pb-[max(1rem,env(safe-area-inset-bottom))] pr-4 sm:pr-8">
          <div className="flex justify-end">
            <Button autoFocus className="pointer-events-auto h-12 min-w-36 px-6 text-base shadow-lg" onClick={next}>
              {index + 1 >= queue.length ? 'See results' : 'Next'}
              <kbd className="ml-1 hidden rounded bg-primary-foreground/20 px-1.5 text-xs font-normal sm:inline">↵</kbd>
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
