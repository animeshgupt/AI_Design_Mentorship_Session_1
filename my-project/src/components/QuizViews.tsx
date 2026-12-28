'use client';

// The Quiz page's screens, drawn from props only (no fetching): the overview, one question, and
// the results. DailyQuiz.tsx loads the data and runs a round.

import { useMemo } from 'react';
import { Check, Ear, Flame, GraduationCap, ListOrdered, Mic, MicOff, Music, Music2, Play, Shuffle, Snail, Target, Timer, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Segment, Segmented } from '@/components/ui/segmented';
import { Widget } from '@/components/HomeWidgets';
import MusicNotation from '@/components/MusicNotation';
import { cn } from '@/lib/utils';
import { SECTIONS, type QuizCard, type QuizSection, type SectionStats, type Streak } from '@/lib/quiz';
import type { NotationData } from '@/lib/notation';
import { seconds, type ReadingRun } from '@/lib/reading';
import type { MicStatus } from '@/components/useMicNotes';

export type PracticeChoice = QuizSection | 'mixed';
export type ReadingRecord = { configured: boolean; last: ReadingRun | null; best: ReadingRun | null };
export type OverviewData = {
  configured: boolean;
  cards: QuizCard[];
  answers: Result[];
  answeredToday: number;
  done: boolean;
  stats: SectionStats[];
  weak: { key: string; topic: string; misses: number; section: QuizSection }[];
  streak: Streak | null; // null without the quiz_days table: no streak shown
};

/** "4-day streak" with a flame; nothing before the first finished day. */
export function StreakLine({ streak, best = false, className }: { streak: Streak | null | undefined; best?: boolean; className?: string }) {
  if (!streak || (!streak.current && !streak.best)) return null;
  return (
    <span className={cn('flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm', className)}>
      <span className={cn('flex items-center gap-1 font-semibold', streak.current ? 'text-warning' : 'text-muted-foreground')}>
        <Flame className="size-4" aria-hidden />
        {streak.current ? `${streak.current}-day streak` : 'Start a new streak today'}
      </span>
      {best && streak.best > streak.current && <span className="text-muted-foreground max-sm:hidden">Best {streak.best} days</span>}
    </span>
  );
}
export type Result = { card: QuizCard; right: boolean };

export const SECTION_ICON: Record<QuizSection, typeof Ear> = { notation: Music2, ear: Ear, sequences: ListOrdered };
export const minutesFor = (n: number) => Math.max(1, Math.round(n * 0.6));
const LETTERS = ['A', 'B', 'C', 'D'];

// ─── Small pieces ─────────────────────────────────────────────────────────────

// Degrees and blues, so the stickers look stuck on by hand
const TILTS = [-6, 5, -4, 7, -5];
const BLUES = ['bg-chart-3', 'bg-chart-2', 'bg-chart-4', 'bg-chart-3', 'bg-chart-2'];

/** Today's set as a row of sticker places: a note for a right answer, a cross for a miss. */
export function Stickers({ results, total, landing = false, large = false, className }: { results: boolean[]; total: number; landing?: boolean; large?: boolean; className?: string }) {
  return (
    <div className={cn('flex flex-wrap gap-1.5', large && 'justify-center', className)} role="img" aria-label={`${results.length} of ${total} answered, ${results.filter(Boolean).length} right`}>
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

/** A thin bar for a percentage (or an empty track when there's nothing yet). */
function Meter({ value }: { value: number | null }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
      <div className="h-full rounded-full bg-primary transition-[width] duration-500 ease-spring" style={{ width: `${value ?? 0}%` }} />
    </div>
  );
}

function Choice<T extends string | number>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <Segmented role="radiogroup" aria-label={label}>
      {options.map(o => (
        <Segment
          key={String(o.value)}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </Segment>
      ))}
    </Segmented>
  );
}

/**
 * "Play to answer": the mic listens and your horn answers. Shows whether it's listening, and a
 * small level meter so you can see it hears you.
 */
export function MicToggle({ on, status, level, onChange }: { on: boolean; status: MicStatus; level: number; onChange: (on: boolean) => void }) {
  const note =
    status === 'denied'
      ? 'Mic blocked. Allow it for this site in your browser settings.'
      : status === 'unsupported'
        ? "This browser can't use the mic."
        : status === 'starting'
          ? 'Starting the mic…'
          : status === 'on'
            ? 'Listening: play the note'
            : null;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button variant="outline" size="sm" aria-pressed={on} onClick={() => onChange(!on)}>
        {on ? <Mic aria-hidden /> : <MicOff aria-hidden />} Play to answer
      </Button>
      {on && note && (
        <small role="status" className={cn('flex items-center gap-2', status === 'denied' || status === 'unsupported' ? 'text-destructive' : 'text-muted-foreground')}>
          {status === 'on' && (
            <span className="h-1.5 w-12 overflow-hidden rounded-full bg-muted" aria-hidden>
              <span className="block h-full rounded-full bg-success transition-[width] duration-75" style={{ width: `${Math.round(level * 100)}%` }} />
            </span>
          )}
          {note}
        </small>
      )}
    </span>
  );
}

/** A grid of note names to tap: 12 notes from the key's tonic (or C), like a keyboard laid flat. */
export function NotePad({
  labels,
  onPick,
  disabled,
  right,
  wrong,
}: {
  labels: string[];
  onPick: (i: number) => void;
  disabled?: boolean;
  right?: number | null;
  wrong?: number | null;
}) {
  return (
    <div className="grid grid-cols-4 gap-2 sm:grid-cols-6" role="group" aria-label="Notes">
      {labels.map((l, i) => {
        const isRight = right === i;
        const isWrong = wrong === i;
        return (
          <button
            key={l}
            type="button"
            disabled={disabled}
            onClick={() => onPick(i)}
            className={cn(
              'flex min-h-14 items-center justify-center rounded-inset border-2 border-border bg-card px-1 text-lg font-semibold outline-none transition duration-150 ease-spring focus-visible:ring-2 focus-visible:ring-ring',
              !disabled && 'hover:border-primary/50 hover:bg-muted/40 active:scale-95',
              isRight && 'border-success bg-success/10',
              isWrong && 'border-destructive bg-destructive/10 motion-safe:animate-shake',
              disabled && !isRight && !isWrong && 'opacity-50'
            )}
          >
            {l}
            {isRight && <span className="sr-only"> (right answer)</span>}
            {isWrong && <span className="sr-only"> (your answer)</span>}
          </button>
        );
      })}
    </div>
  );
}

// ─── Overview ─────────────────────────────────────────────────────────────────

export function QuizHome({
  overview,
  error,
  count,
  onCount,
  onStartDaily,
  onPractice,
  onPracticeWeak,
  onReading,
  reading,
  titleRef,
}: {
  overview: OverviewData | null;
  error?: string;
  count: 5 | 10;
  onCount: (c: 5 | 10) => void;
  onStartDaily: (round: number) => void;
  onPractice: (s: PracticeChoice) => void;
  onPracticeWeak: () => void;
  onReading: () => void;
  reading: ReadingRecord | null;
  titleRef?: React.Ref<HTMLHeadingElement>;
}) {
  const n = overview?.cards.length ?? 0;
  const weak = overview?.weak ?? [];
  const tiles: { id: PracticeChoice; label: string; icon: typeof Ear; stats?: SectionStats }[] = [
    ...SECTIONS.map(s => ({ id: s.id, label: s.label, icon: SECTION_ICON[s.id], stats: overview?.stats.find(x => x.section === s.id) })),
    { id: 'mixed', label: 'Mixed', icon: Shuffle },
  ];
  const mixedDue = overview?.stats.reduce((a, s) => a + s.due, 0);

  // The same grid as Today, so the tabs line up
  return (
    <div className="grid auto-rows-min gap-4 md:grid-cols-2 xl:grid-cols-4">
      <h1 ref={titleRef} className="pt-2 md:col-span-2 xl:col-span-4">
        Quiz
      </h1>

      {error && <p className="text-sm text-destructive md:col-span-2 xl:col-span-4">{error}</p>}

      <Widget
        icon={<GraduationCap />}
        label="Today's set"
        action={<StreakLine streak={overview?.streak} best className="justify-end" />}
        className={cn('md:col-span-2', !weak.length && 'xl:col-span-3')}
      >
        {!overview ? (
          <div className="min-h-28 flex-1 animate-pulse rounded-inset bg-muted/60" />
        ) : (
          <div className="flex flex-1 flex-col justify-between gap-5">
            <Stickers results={overview.answers.map(a => a.right)} total={Math.max(5, overview.answers.length + n)} large className="justify-start" />
            <div className="flex items-center justify-between gap-3">
              <h3>{overview.done ? 'Done today' : `${n} ${n === 1 ? 'card' : 'cards'}, about ${minutesFor(n)} min`}</h3>
              {overview.done ? (
                <Button variant="outline" size="lg" onClick={() => onStartDaily(1)}>
                  One more round
                </Button>
              ) : (
                <Button size="lg" onClick={() => onStartDaily(0)}>
                  {overview.answeredToday ? 'Continue' : 'Start'}
                </Button>
              )}
            </div>
          </div>
        )}
      </Widget>

      {/* Name written notes against the clock, on the horn or by tapping */}
      <Widget icon={<Timer />} label="Reading speed" className={cn(!weak.length && 'md:col-span-2 xl:col-span-1')}>
        <div className="flex flex-1 items-end justify-between gap-5 md:flex-col md:items-start">
          {reading?.last?.median_ms != null ? (
            <div className="flex flex-col gap-1">
              <p className="text-3xl leading-none font-semibold">
                {seconds(reading.last.median_ms)}
                <span className="ml-1.5 text-sm font-normal text-muted-foreground">a note</span>
              </p>
              {reading.best?.median_ms != null && <small>Best {seconds(reading.best.median_ms)}</small>}
            </div>
          ) : (
            <h3>20 notes against the clock</h3>
          )}
          <Button variant="outline" className="self-end" onClick={onReading}>
            Start
          </Button>
        </div>
      </Widget>

      {weak.length > 0 && (
        <Widget icon={<Target />} label="Weak spots">
          <div className="flex flex-1 flex-col justify-between gap-4">
            <ul className="flex flex-col gap-2">
              {weak.map(w => (
                <li key={w.key} className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0">{w.topic}</span>
                  <small className="shrink-0 tabular-nums">missed {w.misses}×</small>
                </li>
              ))}
            </ul>
            <Button variant="outline" className="self-end" onClick={onPracticeWeak}>
              Practice these
            </Button>
          </div>
        </Widget>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 md:col-span-2 xl:col-span-4">
        <h2>Practice by type</h2>
        <Choice
          label="Round length"
          value={count}
          onChange={onCount}
          options={[
            { value: 5, label: '5 cards' },
            { value: 10, label: '10 cards' },
          ]}
        />
      </div>
      {tiles.map(t => {
        const Icon = t.icon;
        const accuracy = t.stats?.accuracy7;
        return (
          <Widget key={t.id} icon={<Icon />} label={t.label}>
            <div className="flex flex-1 flex-col justify-between gap-4">
              {accuracy != null && (
                <div className="flex flex-col gap-1.5">
                  <Meter value={accuracy} />
                  <small className="tabular-nums">{accuracy}% right this week</small>
                </div>
              )}
              <div className="mt-auto flex items-end justify-between gap-3">
                <p className="text-3xl leading-none font-semibold tabular-nums">
                  {(t.id === 'mixed' ? mixedDue : t.stats?.due) ?? '–'}
                  <span className="ml-1.5 text-sm font-normal text-muted-foreground">due</span>
                </p>
                <Button variant="outline" onClick={() => onPractice(t.id)}>
                  Start
                </Button>
              </div>
            </div>
          </Widget>
        );
      })}

      {overview && !overview.configured && <small className="md:col-span-2 xl:col-span-4">Answers aren&apos;t saved yet: the quiz_cards table isn&apos;t set up.</small>}
    </div>
  );
}

// ─── One question ─────────────────────────────────────────────────────────────

/** The picture of a question you hear: an outline speaker on its own, with no panel behind it, so
 *  it reads as sound and not as a video. Its waves travel outward while the sound plays. */
export function Speaker({ playing, className }: { playing: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 28 16" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M12.5 2.2a.8.8 0 0 0-1.3-.6L7.4 4.7a1.6 1.6 0 0 1-1 .4H2.8a1.2 1.2 0 0 0-1.2 1.2v3.4a1.2 1.2 0 0 0 1.2 1.2h3.6a1.6 1.6 0 0 1 1 .4l3.8 3.1a.8.8 0 0 0 1.3-.6z" />
      {['M16.4 5.9a3.6 3.6 0 0 1 0 4.2', 'M19.9 3.6a7.4 7.4 0 0 1 0 8.8', 'M23.4 1.3a11 11 0 0 1 0 13.4'].map((d, i) => (
        <path key={d} d={d} className={cn(playing && 'motion-safe:animate-wave')} style={{ animationDelay: `${i * 0.16}s` }} />
      ))}
    </svg>
  );
}

// Room for two columns (a laptop, an iPad on its side): the question and answers on the left, what
// you read or hear on the right. The card around it is the @container
export const QUIZ_SPLIT = '@3xl:grid-cols-2 @3xl:grid-rows-[auto_auto_1fr] @3xl:gap-x-10';
export const QUIZ_RIGHT = '@3xl:col-start-2 @3xl:row-start-1 @3xl:row-span-3';

export function QuestionView({
  card,
  picked,
  playing,
  locked,
  onPick,
  onPlay,
  heard,
}: {
  card: QuizCard;
  picked: number | null; // -1: you played a note that isn't one of the choices
  playing: boolean;
  locked: boolean; // a listening question you haven't played yet: no answering
  onPick: (i: number) => void;
  onPlay: (slow: boolean) => void;
  heard?: string | null; // the note the mic heard you play
}) {
  const staffData = useMemo<NotationData | null>(() => (card.staff ? { lines: card.staff, concertLabel: '', writtenLabel: '' } : null), [card]);
  const optionStaffs = useMemo<NotationData[] | null>(() => card.optionStaffs?.map(l => ({ lines: [l], concertLabel: '', writtenLabel: '' })) ?? null, [card]);
  const answered = picked !== null;
  const lettersOnly = card.options.every((o, i) => o === LETTERS[i]);

  const split = !!(staffData || card.audio);
  return (
    <div className={cn('grid grid-cols-[minmax(0,1fr)] gap-6', split && QUIZ_SPLIT)}>
      <h2 className="text-balance">{card.prompt}</h2>

      {staffData && (
        <div className={cn('min-h-40', QUIZ_RIGHT)}>
          <MusicNotation data={staffData} scale={1.35} />
        </div>
      )}

      {card.audio && (
        <div className={cn('flex flex-col items-center justify-center gap-3 py-2', !staffData && QUIZ_RIGHT)}>
          <button
            type="button"
            onClick={() => onPlay(false)}
            aria-label={answered ? 'Play again' : 'Play it'}
            className="flex size-32 items-center justify-center rounded-surface text-primary outline-none transition duration-200 ease-spring hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring active:scale-95"
          >
            <Speaker playing={playing} className="h-14" />
          </button>
          <Button variant="outline" onClick={() => onPlay(true)}>
            <Snail aria-hidden /> Slower
          </Button>
        </div>
      )}

      {card.options.length > 4 ? (
        <NotePad labels={card.options} onPick={onPick} disabled={answered || locked} right={answered ? card.answer : null} wrong={answered && picked !== card.answer ? picked : null} />
      ) : (
      <div className={cn('grid gap-3 sm:grid-cols-2', split && '@3xl:grid-cols-1')} role="group" aria-label="Answers">
        {card.options.map((o, i) => {
          const isRight = answered && i === card.answer;
          const isWrongPick = picked === i && i !== card.answer;
          return (
            <button
              key={o}
              type="button"
              disabled={answered || locked}
              onClick={() => onPick(i)}
              aria-keyshortcuts={`${i + 1} ${LETTERS[i]}`}
              className={cn(
                'group flex min-h-14 flex-col gap-2 rounded-inset border-2 border-border bg-card p-3 text-left text-base outline-none transition duration-200 ease-spring focus-visible:ring-2 focus-visible:ring-ring',
                !answered && !locked && 'hover:border-primary/50 hover:bg-muted/40 active:scale-[0.98]',
                isRight && 'border-success bg-success/10',
                isWrongPick && 'border-destructive bg-destructive/10 motion-safe:animate-shake',
                (answered || locked) && !isRight && !isWrongPick && 'opacity-50'
              )}
            >
              <span className="flex items-center gap-3">
                <span
                  className={cn(
                    'flex size-8 shrink-0 items-center justify-center rounded-control bg-secondary text-sm font-semibold text-muted-foreground',
                    isRight && 'bg-success text-white',
                    isWrongPick && 'bg-destructive text-white'
                  )}
                >
                  {isRight ? <Check className="size-4 motion-safe:animate-pop" aria-hidden /> : isWrongPick ? <X className="size-4" aria-hidden /> : LETTERS[i]}
                </span>
                {!lettersOnly && <span className="min-w-0 flex-1 font-medium">{o}</span>}
                {isRight && <span className="sr-only">Right answer</span>}
                {isWrongPick && <span className="sr-only">Your answer</span>}
              </span>
              {optionStaffs?.[i] && <MusicNotation data={optionStaffs[i]} compact />}
            </button>
          );
        })}
      </div>
      )}

      {answered && (
        <div
          role="status"
          className={cn(
            'flex items-start gap-3 rounded-inset px-4 py-3 text-sm',
            picked === card.answer ? 'bg-success/10' : 'bg-destructive/10'
          )}
        >
          {picked === card.answer ? <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> : <X className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />}
          <p>
            {heard && <span>You played {heard}. </span>}
            <span className="font-semibold">{picked === card.answer ? 'Right. ' : `Not quite: it's ${card.options[card.answer]}. `}</span>
            {card.explain}
          </p>
        </div>
      )}
    </div>
  );
}

// ─── Results ──────────────────────────────────────────────────────────────────

export function ResultsView({
  results,
  practice,
  onReplay,
  onReview,
  onAgain,
  onDone,
  streak,
}: {
  results: Result[];
  practice: boolean;
  onReplay: (card: QuizCard) => void;
  onReview: () => void;
  onAgain: () => void;
  onDone: () => void;
  streak?: Streak | null; // after today's set: the streak including today
}) {
  const right = results.filter(r => r.right).length;
  const misses = results.filter(r => !r.right);
  const bySection = SECTIONS.map(s => ({ ...s, rs: results.filter(r => r.card.section === s.id) })).filter(s => s.rs.length);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col items-center gap-1 py-4 text-center">
        <span className="font-heading text-6xl font-bold tabular-nums">
          {right}
          <span className="text-3xl text-muted-foreground">/{results.length}</span>
        </span>
        <p className="text-muted-foreground">{right === results.length ? 'All right. Nice work.' : `${right} right on the first try`}</p>
        {streak && streak.current > 0 && (
          <p className="mt-1 flex items-center gap-1 text-sm font-semibold text-warning motion-safe:animate-pop">
            <Flame className="size-4" aria-hidden /> Streak: {streak.current} {streak.current === 1 ? 'day' : 'days'}
          </p>
        )}
      </div>

      {bySection.length > 1 && (
        <div className="grid gap-3 sm:grid-cols-3">
          {bySection.map(s => {
            const Icon = SECTION_ICON[s.id];
            const r = s.rs.filter(x => x.right).length;
            return (
              <div key={s.id} className="flex flex-col gap-2 rounded-inset bg-secondary px-4 py-3">
                <span className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Icon className="size-4 text-primary" aria-hidden /> {s.label}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {r}/{s.rs.length}
                  </span>
                </span>
                <Meter value={Math.round((r / s.rs.length) * 100)} />
              </div>
            );
          })}
        </div>
      )}

      {misses.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3>To go over</h3>
          <ul className="flex flex-col divide-y divide-border rounded-inset border border-border">
            {misses.map(({ card }) => (
              <li key={card.key} className="flex items-center gap-3 px-4 py-3">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-medium">{card.topic}</span>
                  <small>Answer: {card.options[card.answer]}</small>
                </div>
                {card.audio && (
                  <Button variant="ghost" size="sm" className="shrink-0" onClick={() => onReplay(card)}>
                    <Play aria-hidden /> Hear it
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {misses.length > 0 && (
          <Button variant="outline" onClick={onReview}>
            Review misses
          </Button>
        )}
        <Button variant="outline" onClick={onAgain}>
          {practice ? 'Another round' : 'One more round'}
        </Button>
        <Button onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
}
