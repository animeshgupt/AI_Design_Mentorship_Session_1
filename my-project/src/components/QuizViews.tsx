'use client';

// The Quiz page's screens, drawn from props only (no fetching): the overview, one question, and
// the results. DailyQuiz.tsx loads the data and runs a round.

import { useMemo } from 'react';
import { Check, Ear, Flame, GraduationCap, ListOrdered, Mic, MicOff, Music2, Play, RotateCcw, Shuffle, Snail, Target, Timer, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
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
      {best && streak.best > streak.current && <span className="text-muted-foreground">Best {streak.best} days</span>}
    </span>
  );
}
export type Result = { card: QuizCard; right: boolean };

export const SECTION_ICON: Record<QuizSection, typeof Ear> = { notation: Music2, ear: Ear, sequences: ListOrdered };
const sectionLabel = (s: QuizSection) => SECTIONS.find(x => x.id === s)?.label ?? s;
export const minutesFor = (n: number) => Math.max(1, Math.round(n * 0.6));
const LETTERS = ['A', 'B', 'C', 'D'];

// ─── Small pieces ─────────────────────────────────────────────────────────────

/** A ring that fills as today's set is answered. */
function ProgressRing({ value, total, done }: { value: number; total: number; done: boolean }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  const frac = total ? Math.min(1, value / total) : 0;
  return (
    <div className="relative size-20 shrink-0">
      <svg viewBox="0 0 72 72" className="size-20 -rotate-90" aria-hidden>
        <circle cx="36" cy="36" r={r} fill="none" strokeWidth="7" className="stroke-muted" />
        <circle
          cx="36"
          cy="36"
          r={r}
          fill="none"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
          className={cn('transition-[stroke-dashoffset] duration-700 ease-spring', done ? 'stroke-success' : 'stroke-primary')}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center">
        {done ? (
          <Check className="size-8 text-success motion-safe:animate-pop" aria-hidden />
        ) : (
          <span className="text-lg font-semibold tabular-nums">
            {value}
            <span className="text-sm text-muted-foreground">/{total}</span>
          </span>
        )}
      </span>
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

function Segmented<T extends string | number>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex items-center gap-0.5 rounded-control bg-secondary p-0.5">
      {options.map(o => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'rounded-[calc(var(--radius-control)-2px)] px-3.5 py-1.5 text-sm font-medium outline-none transition focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11',
            value === o.value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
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
      <Button variant={on ? 'secondary' : 'ghost'} size="sm" aria-pressed={on} className="gap-1.5 pointer-coarse:h-11" onClick={() => onChange(!on)}>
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
  selected,
  count,
  onSelect,
  onCount,
  onStartDaily,
  onPractise,
  onPractiseWeak,
  onNameNotes,
  onReading,
  reading,
  titleRef,
}: {
  overview: OverviewData | null;
  error?: string;
  selected: PracticeChoice | null;
  count: 5 | 10;
  onSelect: (s: PracticeChoice | null) => void;
  onCount: (c: 5 | 10) => void;
  onStartDaily: (round: number) => void;
  onPractise: (s: PracticeChoice) => void;
  onPractiseWeak: () => void;
  onNameNotes: () => void;
  onReading: () => void;
  reading: ReadingRecord | null;
  titleRef?: React.Ref<HTMLHeadingElement>;
}) {
  const n = overview?.cards.length ?? 0;
  const answered = overview?.answeredToday ?? 0;
  const total = Math.max(5, answered + n);
  const tiles: { id: PracticeChoice; label: string; blurb: string; icon: typeof Ear; stats?: SectionStats }[] = [
    ...SECTIONS.map(s => ({ id: s.id, label: s.label, blurb: s.blurb, icon: SECTION_ICON[s.id], stats: overview?.stats.find(x => x.section === s.id) })),
    { id: 'mixed', label: 'Mixed', blurb: 'A bit of everything, due cards first', icon: Shuffle },
  ];
  const mixedDue = overview?.stats.reduce((a, s) => a + s.due, 0);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-0.5 pt-2">
        <h1 ref={titleRef}>Quiz</h1>
        <small>Multiple choice. Names are written for Eb alto; sounds play at concert pitch.</small>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {/* Today's set */}
      <Card className="flex-row flex-wrap items-center gap-5 px-6">
        {overview ? <ProgressRing value={Math.min(answered, total)} total={total} done={overview.done} /> : <div className="size-20 shrink-0 animate-pulse rounded-full bg-muted" />}
        <div className="flex min-w-48 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
              <GraduationCap className="size-4 text-primary" aria-hidden /> Today&apos;s set
            </span>
            <StreakLine streak={overview?.streak} best />
          </span>
          {!overview ? (
            <div className="h-6 w-40 animate-pulse rounded-inset bg-muted" />
          ) : overview.done ? (
            <>
              <h3>Done today</h3>
              <small>
                {answered} answered. Come back tomorrow for what&apos;s due, or practise by type below.
              </small>
            </>
          ) : (
            <>
              <h3>
                {n} {n === 1 ? 'card' : 'cards'} · about {minutesFor(n)} min
              </h3>
              <small>Due cards first, then up to 2 new ones from this week&apos;s practice.</small>
            </>
          )}
        </div>
        {overview &&
          (overview.done ? (
            <Button variant="outline" size="lg" className="h-12 px-5" onClick={() => onStartDaily(1)}>
              One more round
            </Button>
          ) : (
            <Button size="lg" className="h-12 min-w-32 px-6 text-base" onClick={() => onStartDaily(0)}>
              {answered ? 'Continue' : 'Start'}
            </Button>
          ))}
      </Card>

      {/* Drills: name the note by ear, and reading speed. Both can be answered on the horn. */}
      <section aria-labelledby="drills" className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 id="drills">Drills</h2>
          <small>Tap the answer, or turn on Play to answer and play it on your sax.</small>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <DrillTile icon={Ear} title="Name the note" blurb="Hear the key, then one note. Which is it? 10 cards." onStart={onNameNotes} />
          <DrillTile
            icon={Timer}
            title="Reading speed"
            blurb="20 notes on the staff, against the clock."
            detail={
              reading?.last?.median_ms != null
                ? `Last ${seconds(reading.last.median_ms)} a note${reading.best?.median_ms != null ? ` · best ${seconds(reading.best.median_ms)}` : ''}`
                : undefined
            }
            onStart={onReading}
          />
        </div>
      </section>

      {/* Practise by type: pick a tile, then 5 or 10, then Start */}
      <section aria-labelledby="by-type" className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 id="by-type">Practise by type</h2>
          <small>Answers move the spacing but don&apos;t count toward today&apos;s set.</small>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {tiles.map(t => {
            const on = selected === t.id;
            const Icon = t.icon;
            const due = t.id === 'mixed' ? mixedDue : t.stats?.due;
            return (
              <Card key={t.id} size="sm" className={cn('gap-0 p-0 transition-shadow duration-200', on && 'ring-2 ring-primary')}>
                <button
                  type="button"
                  aria-expanded={on}
                  onClick={() => onSelect(on ? null : t.id)}
                  className="flex w-full flex-col gap-3 p-5 text-left outline-none focus-visible:bg-muted/60 hover:bg-muted/40 transition-colors"
                >
                  <span className="flex items-start gap-3">
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-inset bg-primary/10 text-primary">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <h3>{t.label}</h3>
                      <small>{t.blurb}</small>
                    </span>
                  </span>
                  <span className="flex items-end gap-4">
                    <span className="flex flex-col">
                      <span className="text-xl font-semibold tabular-nums">{due ?? '–'}</span>
                      <small>due</small>
                    </span>
                    {t.id !== 'mixed' && (
                      <span className="flex flex-1 flex-col gap-1.5">
                        <span className="flex items-baseline justify-between gap-2">
                          <small>Right, last 7 days</small>
                          <span className="text-sm font-semibold tabular-nums">{t.stats?.accuracy7 != null ? `${t.stats.accuracy7}%` : '–'}</span>
                        </span>
                        <Meter value={t.stats?.accuracy7 ?? null} />
                      </span>
                    )}
                  </span>
                </button>
                {on && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3">
                    <Segmented
                      label="Round length"
                      value={count}
                      onChange={onCount}
                      options={[
                        { value: 5, label: '5 cards' },
                        { value: 10, label: '10 cards' },
                      ]}
                    />
                    <Button className="h-10 px-5" onClick={() => onPractise(t.id)}>
                      Start
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      </section>

      {/* Weak spots */}
      {overview && overview.weak.length > 0 && (
        <section aria-labelledby="weak" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <h2 id="weak">Weak spots</h2>
              <small>The cards you&apos;ve missed most.</small>
            </div>
            <Button variant="outline" className="h-10 gap-1.5" onClick={onPractiseWeak}>
              <Target aria-hidden /> Practise these
            </Button>
          </div>
          <Card size="sm" className="gap-0 py-0">
            <ul className="divide-y divide-border">
              {overview.weak.map(w => {
                const Icon = SECTION_ICON[w.section];
                return (
                  <li key={w.key} className="flex items-center gap-3 px-5 py-3">
                    <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-sm">{w.topic}</span>
                    <Badge variant="secondary" className="shrink-0 tabular-nums">
                      missed {w.misses}×
                    </Badge>
                  </li>
                );
              })}
            </ul>
          </Card>
        </section>
      )}

      {overview && !overview.configured && <small>Answers aren&apos;t saved yet: the quiz_cards table isn&apos;t set up.</small>}
    </div>
  );
}

function DrillTile({ icon: Icon, title, blurb, detail, onStart }: { icon: typeof Ear; title: string; blurb: string; detail?: string; onStart: () => void }) {
  return (
    <Card size="sm" className="flex-row items-center gap-3 p-5">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-inset bg-primary/10 text-primary">
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h3>{title}</h3>
        <small>{blurb}</small>
        {detail && <small className="font-medium text-foreground tabular-nums">{detail}</small>}
      </span>
      <Button className="h-10 shrink-0 px-5" onClick={onStart}>
        Start
      </Button>
    </Card>
  );
}

// ─── One question ─────────────────────────────────────────────────────────────

/** Bars that move while a sound plays. */
function Wave({ on }: { on: boolean }) {
  return (
    <span className="flex h-6 items-center gap-1" aria-hidden>
      {[0, 1, 2, 3, 4].map(i => (
        <span
          key={i}
          className={cn('h-full w-1 origin-center rounded-full bg-current transition-opacity', on ? 'motion-safe:animate-wave opacity-100' : 'scale-y-30 opacity-30')}
          style={{ animationDelay: `${i * 0.12}s` }}
        />
      ))}
    </span>
  );
}

export function QuestionView({
  card,
  picked,
  playing,
  onPick,
  onPlay,
  heard,
}: {
  card: QuizCard;
  picked: number | null; // -1: you played a note that isn't one of the choices
  playing: boolean;
  onPick: (i: number) => void;
  onPlay: (slow: boolean) => void;
  heard?: string | null; // the note the mic heard you play
}) {
  const staffData = useMemo<NotationData | null>(() => (card.staff ? { lines: card.staff, concertLabel: '', writtenLabel: 'Written for Eb alto' } : null), [card]);
  const optionStaffs = useMemo<NotationData[] | null>(() => card.optionStaffs?.map(l => ({ lines: [l], concertLabel: '', writtenLabel: '' })) ?? null, [card]);
  const Icon = SECTION_ICON[card.section];
  const answered = picked !== null;
  const lettersOnly = card.options.every((o, i) => o === LETTERS[i]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col items-start gap-3">
        <Badge variant="secondary" className="gap-1">
          <Icon aria-hidden /> {sectionLabel(card.section)}
        </Badge>
        <h2 className="text-balance">{card.prompt}</h2>
      </div>

      {staffData && (
        <div className="min-h-40">
          <MusicNotation data={staffData} scale={1.35} />
        </div>
      )}

      {card.audio && (
        <div className="flex flex-col items-center gap-3 py-2">
          <button
            type="button"
            onClick={() => onPlay(false)}
            aria-label={answered ? 'Play again' : 'Play it'}
            className="flex size-24 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg outline-none transition duration-200 ease-spring hover:brightness-110 focus-visible:ring-4 focus-visible:ring-ring/40 active:scale-95"
          >
            {playing ? <Wave on /> : <Play className="size-10 translate-x-0.5 fill-current" aria-hidden />}
          </button>
          <div className="flex gap-2">
            <Button variant="outline" className="h-10 gap-1.5" onClick={() => onPlay(false)}>
              <RotateCcw aria-hidden /> Play again
            </Button>
            <Button variant="outline" className="h-10 gap-1.5" onClick={() => onPlay(true)}>
              <Snail aria-hidden /> Slower
            </Button>
          </div>
        </div>
      )}

      {card.options.length > 4 ? (
        <NotePad labels={card.options} onPick={onPick} disabled={answered} right={answered ? card.answer : null} wrong={answered && picked !== card.answer ? picked : null} />
      ) : (
      <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label="Answers">
        {card.options.map((o, i) => {
          const isRight = answered && i === card.answer;
          const isWrongPick = picked === i && i !== card.answer;
          return (
            <button
              key={o}
              type="button"
              disabled={answered}
              onClick={() => onPick(i)}
              aria-keyshortcuts={`${i + 1} ${LETTERS[i]}`}
              className={cn(
                'group flex min-h-14 flex-col gap-2 rounded-inset border-2 border-border bg-card p-3 text-left text-base outline-none transition duration-200 ease-spring focus-visible:ring-2 focus-visible:ring-ring',
                !answered && 'hover:border-primary/50 hover:bg-muted/40 active:scale-[0.98]',
                isRight && 'border-success bg-success/10',
                isWrongPick && 'border-destructive bg-destructive/10 motion-safe:animate-shake',
                answered && !isRight && !isWrongPick && 'opacity-50'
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
        <span className="font-heading text-6xl font-bold tabular-nums tracking-tight">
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
                  <Button variant="ghost" size="sm" className="shrink-0 gap-1 pointer-coarse:h-11" onClick={() => onReplay(card)}>
                    <Play aria-hidden /> Hear it
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <small>They come back tomorrow. Right answers come back later and later: 1, 3, 7, 21, then 60 days.</small>
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {misses.length > 0 && (
          <Button variant="outline" className="h-11 px-5" onClick={onReview}>
            Review misses
          </Button>
        )}
        <Button variant="outline" className="h-11 px-5" onClick={onAgain}>
          {practice ? 'Another round' : 'One more round'}
        </Button>
        <Button className="h-11 px-6" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
}
