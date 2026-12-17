'use client';

// Reading speed: 20 written notes, one at a time. Play each on the horn (the mic hears it) or tap
// its name; the clock runs from when the note appears. Any octave counts. Results show the middle
// time a note, how that compares with last time, and the notes that took longest.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Timer, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import MusicNotation from '@/components/MusicNotation';
import { MicToggle, NotePad, type ReadingRecord } from '@/components/QuizViews';
import { useMicNotes, useMicPreference } from '@/components/useMicNotes';
import { localDateKey } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { writtenPcOf } from '@/lib/pitch';
import { medianMs, READING_SIZE, readingName, readingNotes, readingPc, seconds } from '@/lib/reading';
import type { NotationData, NotationNote } from '@/lib/notation';

// Chromatic from C; black keys show both names, either is right
const PAD = ['C', 'C#/Db', 'D', 'D#/Eb', 'E', 'F', 'F#/Gb', 'G', 'G#/Ab', 'A', 'A#/Bb', 'B'];
type Answer = { note: NotationNote; right: boolean; ms: number; heard?: string };

export function ReadingDrill({ record, onExit }: { record: ReadingRecord | null; onExit: () => void }) {
  const [phase, setPhase] = useState<'start' | 'run' | 'done'>('start');
  const [seed, setSeed] = useState('');
  const notes = useMemo(() => (seed ? readingNotes(seed) : []), [seed]);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [feedback, setFeedback] = useState<{ picked: number; right: boolean } | null>(null);
  const [micOn, setMicOn] = useMicPreference();
  const shownAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [saved, setSaved] = useState<ReadingRecord | null>(null);

  const note = notes[index];
  useEffect(() => {
    if (phase === 'run') shownAt.current = performance.now();
  }, [phase, index]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const start = () => {
    setSeed(`${Date.now()}`);
    setIndex(0);
    setAnswers([]);
    setFeedback(null);
    setSaved(null);
    setPhase('run');
  };

  const finish = useCallback(
    (all: Answer[]) => {
      setPhase('done');
      const right = all.filter(a => a.right);
      fetch('/api/reading', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ today: localDateKey(), notes: all.length, correct: right.length, medianMs: medianMs(right.map(a => a.ms)), mode: micOn ? 'mic' : 'tap' }),
      })
        .then(r => r.json())
        .then(j => setSaved({ configured: !!j.saved, last: j.last ?? null, best: j.best ?? null }))
        .catch(() => {});
    },
    [micOn]
  );

  const answer = useCallback(
    (pc: number, heard?: string) => {
      if (phase !== 'run' || !note || feedback) return;
      const right = pc === readingPc(note);
      const a: Answer = { note, right, ms: Math.round(performance.now() - shownAt.current), heard };
      const all = [...answers, a];
      setAnswers(all);
      setFeedback({ picked: pc, right });
      timer.current = setTimeout(
        () => {
          setFeedback(null);
          if (index + 1 >= notes.length) finish(all);
          else setIndex(i => i + 1);
        },
        right ? 250 : 1100
      );
    },
    [phase, note, feedback, answers, index, notes.length, finish]
  );

  const onNote = useCallback((m: number) => answer(writtenPcOf(m), PAD[writtenPcOf(m)]), [answer]);
  const mic = useMicNotes(onNote, { enabled: micOn && phase === 'run', paused: !!feedback });

  const staff = useMemo<NotationData | null>(() => (note ? { lines: [{ notes: [note] }], concertLabel: '', writtenLabel: 'Written for Eb alto' } : null), [note]);
  const progress = phase === 'done' ? 1 : notes.length ? index / notes.length : 0;

  return (
    <section aria-label="Reading speed" className="mx-auto flex w-full max-w-3xl flex-col gap-4 pt-2">
      <div className="flex flex-col gap-2">
        <div className="flex w-full items-center gap-3">
          <Button variant="ghost" size="icon" className="-ml-2 shrink-0" onClick={onExit} aria-label="Close reading drill">
            <X aria-hidden />
          </Button>
          <span className="flex-1 truncate text-sm font-semibold">Reading speed</span>
          {phase === 'run' && (
            <span className="text-sm tabular-nums text-muted-foreground">
              {Math.min(index + 1, notes.length)} of {notes.length}
            </span>
          )}
        </div>
        <div className="h-1 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={READING_SIZE} aria-valuenow={answers.length}>
          <div className="h-full rounded-full bg-primary transition-[width] duration-300 ease-spring" style={{ width: `${progress * 100}%` }} />
        </div>
        {phase !== 'done' && <MicToggle on={micOn} status={mic.status} level={mic.level} onChange={setMicOn} />}
      </div>

      <Card className="px-5 sm:px-8">
        {phase === 'start' && (
          <div className="flex flex-col items-center gap-4 py-10 text-center">
            <Timer className="size-10 text-primary" aria-hidden />
            <h2>{READING_SIZE} notes against the clock</h2>
            <p className="max-w-md text-muted-foreground">
              Each note appears on the staff, written for Eb alto. {micOn ? 'Play it on your sax' : 'Tap its name'} as fast as you can. Any octave counts.
            </p>
            {record?.last?.median_ms != null && (
              <small className="tabular-nums">
                Last time {seconds(record.last.median_ms)} a note
                {record.best?.median_ms != null && ` · best ${seconds(record.best.median_ms)}`}
              </small>
            )}
            <Button size="lg" className="h-12 min-w-32 px-6 text-base" onClick={start}>
              Start
            </Button>
          </div>
        )}

        {phase === 'run' && note && staff && (
          <div className="flex flex-col gap-6">
            <div className="relative min-h-40">
              <MusicNotation data={staff} scale={1.6} />
              {feedback && (
                <span
                  role="status"
                  className={cn(
                    'absolute right-0 top-0 flex items-center gap-1.5 rounded-control px-3 py-1.5 text-sm font-semibold',
                    feedback.right ? 'bg-success/15 text-success' : 'bg-destructive/10 text-destructive'
                  )}
                >
                  {feedback.right ? <Check className="size-4" aria-hidden /> : <X className="size-4" aria-hidden />}
                  {feedback.right ? 'Right' : `It's ${readingName(note)}`}
                </span>
              )}
            </div>
            <NotePad
              labels={PAD}
              onPick={i => answer(i)}
              disabled={!!feedback}
              right={feedback ? readingPc(note) : null}
              wrong={feedback && !feedback.right ? feedback.picked : null}
            />
          </div>
        )}

        {phase === 'done' && <Results answers={answers} record={saved ?? record} onAgain={start} onDone={onExit} />}
      </Card>
    </section>
  );
}

function Results({ answers, record, onAgain, onDone }: { answers: Answer[]; record: ReadingRecord | null; onAgain: () => void; onDone: () => void }) {
  const right = answers.filter(a => a.right);
  const median = medianMs(right.map(a => a.ms));
  // `record` is from before this run was saved, so "last" is the previous run
  const last = record?.last?.median_ms ?? null;
  const diff = median != null && last != null ? last - median : null;
  const slowest = [...right].sort((a, b) => b.ms - a.ms).slice(0, 3);
  const misses = answers.filter(a => !a.right);
  return (
    <div className="flex flex-col gap-6 py-4">
      <div className="flex flex-col items-center gap-1 text-center">
        <span className="font-heading text-6xl font-bold tabular-nums tracking-tight">{median != null ? seconds(median) : '–'}</span>
        <p className="text-muted-foreground">
          a note · {right.length}/{answers.length} right
        </p>
        {diff != null && Math.abs(diff) >= 50 && (
          <p className={cn('text-sm font-semibold', diff > 0 ? 'text-success' : 'text-muted-foreground')}>
            {diff > 0 ? `${seconds(diff)} faster than last time` : `${seconds(-diff)} slower than last time`}
          </p>
        )}
      </div>
      {(slowest.length > 0 || misses.length > 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {slowest.length > 0 && (
            <div className="flex flex-col gap-2 rounded-inset bg-secondary px-4 py-3">
              <h3>Took longest</h3>
              <ul className="flex flex-col gap-1 text-sm">
                {slowest.map((a, i) => (
                  <li key={i} className="flex justify-between tabular-nums">
                    <span>{readingName(a.note)}</span>
                    <span className="text-muted-foreground">{seconds(a.ms)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {misses.length > 0 && (
            <div className="flex flex-col gap-2 rounded-inset bg-secondary px-4 py-3">
              <h3>Missed</h3>
              <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                {misses.map((a, i) => (
                  <li key={i}>
                    {readingName(a.note)}
                    {a.heard && <span className="text-muted-foreground"> (played {a.heard})</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" className="h-11 px-5" onClick={onAgain}>
          Again
        </Button>
        <Button className="h-11 px-6" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
}


