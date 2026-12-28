'use client';

// The Quiz tile on Today: today's whole set, one question after the other, without leaving the
// page. Each answer adds a sticker; after the last one the tile shows the score.

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Flame, GraduationCap, Music, Play, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Widget } from '@/components/HomeWidgets';
import MusicNotation from '@/components/MusicNotation';
import { finishDay, loadDaily, saveAnswer, useQuizAudio } from '@/components/DailyQuiz';
import { Wave } from '@/components/QuizViews';
import { NOTE_PAD, type QuizCard } from '@/lib/quiz';
import { cn } from '@/lib/utils';

/** A run through today's set. `asked`: every card in it, for Try again. `again`: a repeat, which
 *  is for practice only and saves nothing. */
type Round = { asked: QuizCard[]; left: QuizCard[]; results: boolean[]; again: boolean };

// Loading, every short question and the score are equally tall, so Today doesn't jump
const STEADY = 'min-h-69.5 flex-1 pointer-coarse:min-h-71.5';

export function DailyQuizTile({ className }: { className?: string }) {
  const [round, setRound] = useState<Round | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [streak, setStreak] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    loadDaily(0)
      .then(t => {
        // Answered earlier today: carry on from there
        setRound({ asked: [...t.answers.map(a => a.card), ...t.cards], left: t.cards, results: t.answers.map(a => a.right), again: false });
        setStreak(t.streak?.current ?? 0);
      })
      .catch(e => setError(e.message));
  }, []);

  const card = round?.left[0];
  const right = !card || picked === null ? null : picked === card.answer;

  const answer = (i: number) => {
    if (!round || !card || picked !== null) return;
    setPicked(i);
    setRound({ ...round, results: [...round.results, i === card.answer] });
    if (!round.again) saveAnswer(card.key, i === card.answer);
  };
  const next = () => {
    if (!round) return;
    setPicked(null);
    setRound({ ...round, left: round.left.slice(1) });
    if (round.left.length > 1 || round.again) return;
    finishDay(round.results.length, round.results.filter(Boolean).length)
      .then(s => s && setStreak(s.current))
      .catch(() => {});
  };

  return (
    <Widget
      icon={<GraduationCap />}
      label="Quiz"
      className={className}
      action={
        streak > 0 && (
          <span className="flex items-center gap-1 text-sm font-semibold tabular-nums text-warning">
            <Flame className="size-4" aria-hidden />
            {streak}
            <span className="sr-only">-day quiz streak</span>
          </span>
        )
      }
    >
      {error ? (
        <small className="text-destructive">{error}</small>
      ) : !round ? (
        <div className={cn(STEADY, 'animate-pulse rounded-inset bg-muted/60')} />
      ) : !card ? (
        <Finished results={round.results} onAgain={() => setRound({ asked: round.asked, left: round.asked, results: [], again: true })} />
      ) : (
        <div className={cn(STEADY, 'flex flex-col justify-between gap-2.5')}>
          <div className="grid text-base font-semibold *:[grid-area:1/1]">
            {/* The question keeps its place under the answer, so nothing moves */}
            <p className={cn(right !== null && 'invisible')}>{plain(card.prompt)}</p>
            <p role="status" className={right ? 'text-success' : 'text-destructive'}>
              {right !== null && `${right ? 'Correct: ' : 'The answer is '}${card.options[card.answer]}`}
            </p>
          </div>
          <Question card={card} picked={picked} onPick={answer} />
          <div className="flex min-h-9 items-center justify-between gap-2 pointer-coarse:min-h-11">
            <Stickers results={round.results} total={round.asked.length} landing={right !== null} />
            {right !== null && <Button size="sm" autoFocus onClick={next}>{round.left.length > 1 ? 'Next' : 'Finish'}</Button>}
          </div>
        </div>
      )}
    </Widget>
  );
}

const plain = (text: string) => text.replace(/ \((written[^)]*|low note first)\)/, '');

type Answering = { card: QuizCard; picked: number | null; onPick: (i: number) => void };

function Question({ card, picked, onPick }: Answering) {
  const sound = useQuizAudio(); // here, not in Listen: it stays loaded from one question to the next
  const staff = useMemo(() => (card.staff ? { lines: card.staff, concertLabel: '', writtenLabel: '' } : null), [card]);
  const wide = card.staff?.some(l => l.notes.length > 5); // a scale pattern: eight notes a line, drawn smaller to fit
  const longest = Math.max(...card.options.map(o => o.length));
  // Notes, chords and scale patterns are read as one line
  const stacked = longest > 24 || card.kind === 'spell' || card.options.some(o => o.includes(' · '));
  return (
    <>
      {staff && <div className="min-h-34.5"><MusicNotation data={staff} compact scale={wide ? 0.72 : 1} /></div>}
      {card.audio && <Listen key={card.key} play={() => sound(card.audio!)} />}
      {card.options.length === NOTE_PAD.length ? (
        <Keyboard card={card} picked={picked} onPick={onPick} />
      ) : (
        <div role="group" aria-label="Answers" className={cn('grid gap-2', longest <= 3 ? 'grid-cols-4' : stacked ? 'grid-cols-1' : 'grid-cols-2')}>
          {card.options.map((o, i) => <Answer key={o} card={card} index={i} picked={picked} onPick={onPick} className="rounded-control border-2 border-b-4"><Words text={o} /></Answer>)}
        </div>
      )}
    </>
  );
}

/** Text that wraps only between words, so "ii-V" is never split at its hyphen. */
function Words({ text }: { text: string }) {
  return <span>{text.split(' ').map((w, i) => <Fragment key={i}>{i > 0 && ' '}<span className="whitespace-nowrap">{w}</span></Fragment>)}</span>;
}

/** `play` starts the sound and says how many seconds it lasts. */
function Listen({ play }: { play: () => number }) {
  const [playing, setPlaying] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      aria-label="Play it"
      onClick={() => {
        clearTimeout(timer.current);
        setPlaying(true);
        timer.current = setTimeout(() => setPlaying(false), play() * 1000);
      }}
      className="flex min-h-22 flex-1 items-center justify-center rounded-inset bg-primary/10 text-primary outline-none transition duration-150 ease-spring hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98]"
    >
      {playing ? <Wave on /> : <Play className="size-9 translate-x-0.5 fill-current" aria-hidden />}
    </button>
  );
}

// Where each of the 12 notes from C sits, in half keys from the left, as on a piano
const KEYS = [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13];

/** The 12 notes as two rows of piano keys: sharps and flats above, between their neighbours. */
function Keyboard({ card, picked, onPick }: Answering) {
  return (
    <div role="group" aria-label="Answers" className="-mx-1 grid grid-cols-14 gap-y-1">
      {card.options.map((o, i) => {
        const black = o.length > 1;
        return (
          <Answer
            key={o}
            card={card}
            index={i}
            picked={picked}
            onPick={onPick}
            style={{ gridColumn: `${KEYS[i]} / span 2`, gridRow: black ? 1 : 2 }}
            className={cn('mx-px rounded-[9px] border border-b-4', black && picked === null && 'border-neutral-950 bg-neutral-800 text-white dark:border-neutral-950 dark:bg-neutral-950')}
          >
            {o}
          </Answer>
        );
      })}
    </div>
  );
}

/** An answer, with a thick lower edge like a key you press down. */
function Answer({ card, index, picked, onPick, className, style, children }: Answering & { index: number; className?: string; style?: React.CSSProperties; children: React.ReactNode }) {
  const isRight = picked !== null && index === card.answer;
  const isWrong = picked === index && !isRight;
  return (
    <button
      type="button"
      disabled={picked !== null}
      onClick={() => onPick(index)}
      style={style}
      className={cn(
        'flex min-h-12 items-center justify-center border-border bg-card px-1 text-center text-base leading-tight font-semibold outline-none transition duration-150 ease-spring focus-visible:ring-2 focus-visible:ring-ring',
        picked === null && 'hover:border-primary/50 active:translate-y-0.5 active:border-b-2',
        className,
        isRight && 'border-success bg-success/10 text-success motion-safe:animate-pop',
        isWrong && 'border-destructive bg-destructive/10 text-destructive motion-safe:animate-shake',
        picked !== null && !isRight && !isWrong && 'opacity-50'
      )}
    >
      {children}
      {isRight && <span className="sr-only">, right answer</span>}
      {isWrong && <span className="sr-only">, your answer</span>}
    </button>
  );
}

// Degrees and blues, so the stickers look stuck on by hand
const TILTS = [-6, 5, -4, 7, -5];
const BLUES = ['bg-chart-3', 'bg-chart-2', 'bg-chart-4', 'bg-chart-3', 'bg-chart-2'];

/** Today's set as a row of sticker places: a note for a right answer, a cross for a miss. */
function Stickers({ results, total, landing = false, large = false }: { results: boolean[]; total: number; landing?: boolean; large?: boolean }) {
  return (
    <div className={cn('flex flex-wrap gap-1.5', large && 'justify-center')} role="img" aria-label={`${results.length} of ${total} answered, ${results.filter(Boolean).length} right`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={cn('border-2 border-dashed border-border', large ? 'size-10 rounded-[11px]' : 'size-7 rounded-[8px]')}>
          {i < results.length && (
            <span
              style={{ '--tilt': `${TILTS[i % TILTS.length]}deg` } as React.CSSProperties}
              className={cn(
                large ? 'size-10 rounded-[11px]' : 'size-7 rounded-[8px]',
                '-m-0.5 grid rotate-(--tilt) place-items-center shadow-[0_0_0_0.5px_rgb(0_0_0/0.08),0_1px_2px_rgb(0_0_0/0.2),0_4px_9px_rgb(0_0_0/0.2)]',
                results[i] ? cn(BLUES[i % BLUES.length], 'text-white') : 'bg-white text-neutral-500',
                landing && i === results.length - 1 && 'animate-stick'
              )}
            >
              {results[i] ? <Music className="size-[62%] [&_circle]:fill-current" strokeWidth={2.4} /> : <X className="size-[62%]" strokeWidth={2.8} />}
            </span>
          )}
        </span>
      ))}
    </div>
  );
}

function Finished({ results, onAgain }: { results: boolean[]; onAgain: () => void }) {
  if (!results.length) return <p className="text-3xl font-semibold leading-none">Done</p>;
  return (
    <div className={cn(STEADY, 'flex flex-col justify-between gap-5')}>
      <div className="flex flex-1 flex-col items-center justify-center gap-5">
        <p className="text-3xl font-semibold tabular-nums leading-none">
          {results.filter(Boolean).length}
          <span className="ml-1 text-sm font-normal text-muted-foreground">of {results.length} right</span>
        </p>
        <Stickers results={results} total={results.length} large />
      </div>
      <Button size="sm" variant="outline" className="self-end" onClick={onAgain}>Try again</Button>
    </div>
  );
}
