'use client';

// The Quiz tile on Today. The quiz's character asks one of today's questions and you answer it
// right there; each answer adds a sticker to the row of five. Next opens the rest on the Quiz tab.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Flame, GraduationCap, Music, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Widget } from '@/components/HomeWidgets';
import MusicNotation from '@/components/MusicNotation';
import { QuizMascot } from '@/components/QuizMascot';
import { loadDaily, openDailyQuiz, QUIZ_CHANGED_EVENT, saveAnswer, type Daily } from '@/components/DailyQuiz';
import { QUIZ_SIZE, tileCard, type QuizCard } from '@/lib/quiz';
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
        <div className="min-h-80 flex-1 animate-pulse rounded-inset bg-muted/60 pointer-coarse:min-h-82" />
      ) : today.done ? (
        <Finished answers={today.answers} />
      ) : (
        <div className="flex flex-1 flex-col justify-between gap-2.5">
          <div className={cn('flex items-center gap-3', !card && 'flex-1')}>
            <QuizMascot mood={right === null ? 'ask' : right ? 'right' : 'wrong'} className={card ? 'size-17' : 'size-24'} />
            <Bubble>{!card ? 'Ready to play?' : right === null ? card.prompt.replace(/ \(.*\)$/, '') : `${right ? 'Yes! ' : 'Oops, '}${right ? '' : 'it’s '}${card.options[card.answer]}`}</Bubble>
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

/** What the character says, in a speech bubble pointing at it. */
function Bubble({ children }: { children: React.ReactNode }) {
  return (
    <p
      role="status"
      className="relative min-w-0 flex-1 rounded-inset bg-muted px-3 py-2 text-base leading-snug font-semibold text-balance before:absolute before:top-1/2 before:-left-1 before:size-3 before:-translate-y-1/2 before:rotate-45 before:rounded-[2px] before:bg-muted"
    >
      {children}
    </p>
  );
}

function Question({ card, picked, onPick }: { card: QuizCard; picked: number | null; onPick: (i: number) => void }) {
  const staff = useMemo(() => (card.staff ? { lines: card.staff, concertLabel: '', writtenLabel: '' } : null), [card]);
  const short = card.options.every(o => o.length <= 3);
  return (
    <>
      <div className="min-h-34.5">{staff && <MusicNotation data={staff} compact />}</div>
      <div role="group" aria-label="Answers" className={cn('grid gap-2', short ? 'grid-cols-4' : 'grid-cols-2')}>
        {card.options.map((o, i) => {
          const isRight = picked !== null && i === card.answer;
          const isWrong = picked === i && !isRight;
          return (
            <button
              key={o}
              type="button"
              disabled={picked !== null}
              onClick={() => onPick(i)}
              className={cn(
                // A thick lower edge, like a key you press down
                'flex min-h-12 items-center justify-center rounded-control border-2 border-b-4 border-border bg-card px-1 text-base leading-tight font-semibold outline-none transition duration-150 ease-spring focus-visible:ring-2 focus-visible:ring-ring',
                picked === null && 'hover:border-primary/50 active:translate-y-0.5 active:border-b-2',
                isRight && 'border-success bg-success/10 text-success motion-safe:animate-pop',
                isWrong && 'border-destructive bg-destructive/10 text-destructive motion-safe:animate-shake',
                picked !== null && !isRight && !isWrong && 'opacity-50'
              )}
            >
              {o}
              {isRight && <span className="sr-only">, right answer</span>}
              {isWrong && <span className="sr-only">, your answer</span>}
            </button>
          );
        })}
      </div>
    </>
  );
}

// Degrees and blues, so the stickers look stuck on by hand
const TILTS = [-6, 5, -4, 7, -5];
const BLUES = ['bg-chart-3', 'bg-chart-2', 'bg-chart-4', 'bg-chart-3', 'bg-chart-2'];

/** Today's set as a row of sticker places: a note for a right answer, a cross for a miss. */
function Stickers({ results, total, landing = false }: { results: boolean[]; total: number; landing?: boolean }) {
  const places = Math.min(QUIZ_SIZE, Math.max(total, results.length));
  const shown = results.slice(-places);
  return (
    <div className="flex gap-1.5" role="img" aria-label={`${results.length} of ${Math.max(total, results.length)} answered, ${results.filter(Boolean).length} right`}>
      {Array.from({ length: places }, (_, i) => (
        <span key={i} className="size-7 rounded-[8px] border-2 border-dashed border-border">
          {i < shown.length && (
            <span
              style={{ '--tilt': `${TILTS[i]}deg` } as React.CSSProperties}
              className={cn(
                '-m-0.5 grid size-7 rotate-(--tilt) place-items-center rounded-[8px] shadow-[0_0_0_0.5px_rgb(0_0_0/0.08),0_1px_2px_rgb(0_0_0/0.2),0_4px_9px_rgb(0_0_0/0.2)]',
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
      <div className="flex flex-1 flex-col items-center justify-center gap-3">
        <QuizMascot mood="done" className="size-28" />
        {answers.length ? (
          <p className="text-3xl font-semibold tabular-nums leading-none">
            {right}
            <span className="ml-1 text-sm font-normal text-muted-foreground">of {answers.length} right</span>
          </p>
        ) : (
          <p className="text-3xl font-semibold leading-none">Done</p>
        )}
        {answers.length > 0 && <Stickers results={answers.map(a => a.right)} total={answers.length} />}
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
