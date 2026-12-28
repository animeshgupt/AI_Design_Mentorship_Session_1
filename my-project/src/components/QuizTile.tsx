'use client';

// The Quiz tile on Today. It asks one of today's questions and you answer it right there; each answer adds a sticker to the row of five. Next opens the rest on the Quiz tab.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Flame, GraduationCap, Music, Play, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Widget } from '@/components/HomeWidgets';
import MusicNotation from '@/components/MusicNotation';
import { loadDaily, openDailyQuiz, QUIZ_CHANGED_EVENT, saveAnswer, useQuizAudio, type Daily } from '@/components/DailyQuiz';
import { Wave } from '@/components/QuizViews';
import { NOTE_PAD, QUIZ_SIZE, tileCard, type QuizCard } from '@/lib/quiz';
import { cn } from '@/lib/utils';

export function DailyQuizTile({ className }: { className?: string }) {
  const [today, setToday] = useState<Daily | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(() => {
    loadDaily(0)
      .then(t => {
        setToday(t);
        setPicked(null);
        setError('');
      })
      .catch(e => setError(e.message));
  }, []);
  useEffect(() => {
    refresh();
    window.addEventListener(QUIZ_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(QUIZ_CHANGED_EVENT, refresh);
  }, [refresh]);

  const card = today ? tileCard(today.cards) : null;
  const right = picked === null ? null : picked === card?.answer;
  const answer = (i: number) => {
    if (!card || picked !== null) return;
    setPicked(i);
    saveAnswer(card.key, i === card.answer);
  };
  const results = [...(today?.answers.map(a => a.right) ?? []), ...(right === null ? [] : [right])];
  const streak = today?.streak?.current ?? 0;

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
      ) : !today ? (
        // As tall as a question, so the page doesn't move when it arrives
        <div className="min-h-69.5 flex-1 animate-pulse rounded-inset bg-muted/60 pointer-coarse:min-h-71.5" />
      ) : today.done ? (
        <Finished answers={today.answers} />
      ) : (
        <div className="flex flex-1 flex-col justify-between gap-2.5">
          <div className="grid text-base font-semibold *:[grid-area:1/1]">
            {/* The question keeps its place under the answer, so nothing moves */}
            <p className={cn(right !== null && 'invisible')}>{card ? plain(card.prompt) : `${today.cards.length} ${today.cards.length === 1 ? 'question' : 'questions'}`}</p>
            <p role="status" className={right ? 'text-success' : 'text-destructive'}>
              {card && right !== null && `${right ? 'Correct: ' : 'The answer is '}${card.options[card.answer]}`}
            </p>
          </div>
          {card && <Question card={card} picked={picked} onPick={answer} />}
          <div className="flex h-9 items-center justify-between gap-2 pointer-coarse:h-11">
            <Stickers results={results} total={results.length + today.cards.length - (right === null ? 0 : 1)} landing={right !== null} />
            {card && right !== null ? (
              <Button size="sm" onClick={() => openDailyQuiz({ first: { card, right } })}>Next</Button>
            ) : (
              !card && <Button size="sm" onClick={() => openDailyQuiz({ start: true })}>Start</Button>
            )}
          </div>
        </div>
      )}
    </Widget>
  );
}

const plain = (text: string) => text.replace(/ \(written[^)]*\)| \(low note first\)/, '');

type Answering = { card: QuizCard; picked: number | null; onPick: (i: number) => void };

function Question({ card, picked, onPick }: Answering) {
  const staff = useMemo(() => (card.staff ? { lines: card.staff, concertLabel: '', writtenLabel: '' } : null), [card]);
  const longest = Math.max(...card.options.map(o => o.length));
  return (
    <>
      {staff && <div className="min-h-34.5"><MusicNotation data={staff} compact /></div>}
      {card.audio && <Listen audio={card.audio} />}
      {card.options.length === NOTE_PAD.length ? (
        <Keyboard card={card} picked={picked} onPick={onPick} />
      ) : (
        <div role="group" aria-label="Answers" className={cn('grid gap-2', longest <= 3 ? 'grid-cols-4' : card.kind === 'spell' ? 'grid-cols-1' : 'grid-cols-2')}>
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

function Listen({ audio }: { audio: NonNullable<QuizCard['audio']> }) {
  const sound = useQuizAudio();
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
        timer.current = setTimeout(() => setPlaying(false), sound(audio) * 1000);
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
        const names = o.split('/');
        const black = names.length > 1;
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
            {black ? <span className="text-xs leading-tight"><span className="sr-only">{o}</span><span aria-hidden>{names[0]}<br />{names[1]}</span></span> : o}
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
  const places = Math.min(QUIZ_SIZE, Math.max(total, results.length));
  const shown = results.slice(-places);
  return (
    <div className="flex gap-1.5" role="img" aria-label={`${results.length} of ${Math.max(total, results.length)} answered, ${results.filter(Boolean).length} right`}>
      {Array.from({ length: places }, (_, i) => (
        <span key={i} className={cn('border-2 border-dashed border-border', large ? 'size-10 rounded-[11px]' : 'size-7 rounded-[8px]')}>
          {i < shown.length && (
            <span
              style={{ '--tilt': `${TILTS[i]}deg` } as React.CSSProperties}
              className={cn(
                large ? 'size-10 rounded-[11px]' : 'size-7 rounded-[8px]',
                '-m-0.5 grid rotate-(--tilt) place-items-center shadow-[0_0_0_0.5px_rgb(0_0_0/0.08),0_1px_2px_rgb(0_0_0/0.2),0_4px_9px_rgb(0_0_0/0.2)]',
                shown[i] ? cn(BLUES[i], 'text-white') : 'bg-white text-neutral-500',
                landing && i === shown.length - 1 && 'animate-stick'
              )}
            >
              {shown[i] ? <Music className="size-[62%] [&_circle]:fill-current" strokeWidth={2.4} /> : <X className="size-[62%]" strokeWidth={2.8} />}
            </span>
          )}
        </span>
      ))}
    </div>
  );
}

function Finished({ answers }: { answers: Daily['answers'] }) {
  const right = answers.filter(a => a.right).length;
  const missed = answers.filter(a => !a.right).map(a => a.card);
  return (
    <div className="flex flex-1 flex-col justify-between gap-4">
      <div className="flex flex-1 flex-col items-center justify-center gap-5">
        {answers.length ? (
          <p className="text-3xl font-semibold tabular-nums leading-none">
            {right}
            <span className="ml-1 text-sm font-normal text-muted-foreground">of {answers.length} right</span>
          </p>
        ) : (
          <p className="text-3xl font-semibold leading-none">Done</p>
        )}
        {answers.length > 0 && <Stickers results={answers.map(a => a.right)} total={answers.length} large />}
      </div>
      {missed.length > 0 && (
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0 text-sm font-medium">{missed[0].topic}</span>
          <Button size="sm" variant="outline" onClick={() => openDailyQuiz({ review: missed })}>Try again</Button>
        </div>
      )}
    </div>
  );
}
