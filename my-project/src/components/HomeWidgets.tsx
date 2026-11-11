'use client';

import { useId, type ReactNode } from 'react';
import { ArrowRight, CalendarDays, Clock, Flame, GraduationCap, Library, Target } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type { GoalProgress } from '@/lib/goals';
import type { PracticeLogEntry } from '@/lib/notion';
import { localDateKey } from '@/lib/dates';

// Weekly target from the home-overview ideation (6 days/week, Thursday is the lesson, 30–40 min/day).
// Hard-coded until the Settings tab exists — this is the one place to change it.
export const WEEKLY_TARGET = { days: 6, minMinutes: 180, maxMinutes: 240, lessonWeekday: 4 /* Thu */ };

export type SessionRow = { topic: string; minutesPracticed: number; selfRating: number; practicedAt: string };

export type HomeData = {
  configured: boolean;
  practicedDates: string[];
  dailyMinutes: Record<string, number>;
  lastSession: SessionRow[];
  goals: GoalProgress[];
  library: PracticeLogEntry[];
};

// Local date, same as StreakCalendar and what's stored in session_log, so all agree on "which day".
const toDateKey = localDateKey;

function daysAgo(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  const then = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((today.getTime() - then.getTime()) / 86_400_000);
}

function agoLabel(dateKey: string): string {
  const n = daysAgo(dateKey);
  return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : `${n} days ago`;
}

/** Bento tile shell — label row with icon, then content. */
export function Widget({
  icon,
  label,
  action,
  className,
  children,
}: {
  icon: ReactNode;
  label: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const labelId = useId();
  return (
    <Card size="sm" role="region" aria-labelledby={labelId} className={cn('gap-4 px-5', className)}>
      <div className="flex items-center justify-between gap-2">
        <span id={labelId} className="flex items-center gap-2 text-xs font-medium tracking-wider text-muted-foreground uppercase">
          <span className="text-primary [&>svg]:size-4" aria-hidden>{icon}</span>
          {label}
        </span>
        {action}
      </div>
      {children}
    </Card>
  );
}

function Meter({ value, max, className }: { value: number; max: number; className?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className={cn('h-2 w-full overflow-hidden rounded-full bg-muted', className)}>
      <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function RatingPips({ rating }: { rating: number }) {
  return (
    <span className="flex gap-0.5" aria-label={`Rated ${rating} of 5`}>
      {[1, 2, 3, 4, 5].map(n => (
        <span key={n} className={cn('h-1.5 w-3 rounded-full', n <= rating ? 'bg-primary' : 'bg-muted')} />
      ))}
    </span>
  );
}

function Ring({ value, max, children }: { value: number; max: number; children: ReactNode }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div className="relative size-14 shrink-0">
      <svg viewBox="0 0 56 56" className="size-14 -rotate-90" aria-hidden>
        <circle cx="28" cy="28" r={r} fill="none" strokeWidth="6" className="stroke-muted" />
        <circle
          cx="28" cy="28" r={r} fill="none" strokeWidth="6" strokeLinecap="round"
          className="stroke-primary transition-[stroke-dashoffset] duration-500"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-xs font-semibold tabular-nums">
        {children}
      </span>
    </div>
  );
}

// ─── This week ────────────────────────────────────────────────────────────────

export function WeekWidget({ data, className }: { data: HomeData; className?: string }) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const key = toDateKey(d);
    return {
      key,
      label: d.toLocaleDateString(undefined, { weekday: 'short' }),
      minutes: data.dailyMinutes[key] ?? 0,
      isLesson: d.getDay() === WEEKLY_TARGET.lessonWeekday,
      isToday: key === toDateKey(today),
      isFuture: d > today,
    };
  });

  const weekMinutes = days.reduce((s, d) => s + d.minutes, 0);
  const daysPracticed = days.filter(d => d.minutes > 0 && !d.isLesson).length;
  const dailyTarget = Math.round(WEEKLY_TARGET.minMinutes / WEEKLY_TARGET.days); // 30
  // Headroom above the tallest bar (or the target line) so value labels never clip.
  const chartMax = Math.max(dailyTarget * 1.5, ...days.map(d => d.minutes)) * 1.15;
  const pct = (m: number) => `${(m / chartMax) * 100}%`;

  return (
    <Widget
      icon={<CalendarDays />}
      label="This week"
      className={className}
      action={
        <span className="text-xs text-muted-foreground tabular-nums">
          {daysPracticed}/{WEEKLY_TARGET.days} days
        </span>
      }
    >
      <p className="text-sm text-muted-foreground">
        <span className="text-2xl font-semibold text-foreground tabular-nums">{weekMinutes}</span> of{' '}
        {WEEKLY_TARGET.minMinutes}–{WEEKLY_TARGET.maxMinutes} min
      </p>

      {/* The graph is the widget: minutes per day against the daily target line */}
      <div className="relative">
        <ul className="relative grid h-28 grid-cols-7 items-end gap-2 sm:gap-3" aria-label="Minutes practiced per day this week">
          {/* Daily target line */}
          <li
            aria-hidden
            className="pointer-events-none absolute inset-x-0 border-t border-dashed border-primary/50"
            style={{ bottom: pct(dailyTarget) }}
          >
            <span className="absolute -top-5 right-0 bg-card pl-1 text-xs text-muted-foreground">
              {dailyTarget} min/day
            </span>
          </li>

          {days.map(d => (
            <li key={d.key} className="relative flex h-full flex-col items-center justify-end">
              <span className="sr-only">
                {d.isLesson ? `${d.label}: lesson day` : `${d.label}: ${d.minutes} minutes`}
              </span>
              {d.isLesson ? (
                <div
                  aria-hidden
                  title="Lesson day"
                  className="flex h-full w-full max-w-12 flex-col items-center justify-end gap-1 rounded-md bg-[repeating-linear-gradient(135deg,var(--muted)_0_6px,transparent_6px_12px)] pb-2 text-muted-foreground"
                >
                  <GraduationCap className="size-4" />
                </div>
              ) : (
                <>
                  {d.minutes > 0 && (
                    <span aria-hidden className="mb-1 text-xs font-medium tabular-nums">
                      {d.minutes}
                    </span>
                  )}
                  <div
                    aria-hidden
                    title={`${d.minutes} min`}
                    className={cn(
                      'w-full max-w-12 rounded-t-md transition-[height] duration-500 ease-out',
                      d.minutes > 0
                        ? d.minutes >= dailyTarget
                          ? 'bg-primary'
                          : 'bg-primary/60'
                        : 'h-1 rounded-md bg-muted'
                    )}
                    style={d.minutes > 0 ? { height: pct(d.minutes) } : undefined}
                  />
                </>
              )}
            </li>
          ))}
        </ul>

        {/* Day labels */}
        <div className="mt-2 grid grid-cols-7 gap-2 sm:gap-3" aria-hidden>
          {days.map(d => (
            <span
              key={d.key}
              className={cn(
                'text-center text-xs',
                d.isToday ? 'font-semibold text-foreground' : 'text-muted-foreground'
              )}
            >
              {d.label}
              {d.isToday && <span className="mx-auto mt-1 block size-1 rounded-full bg-primary" />}
            </span>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-primary" aria-hidden /> Hit {dailyTarget} min
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-primary/60" aria-hidden /> Under
        </span>
        <span className="flex items-center gap-1.5">
          <GraduationCap className="size-3.5" aria-hidden /> Lesson
        </span>
        <span className="ml-auto">Restarts Monday</span>
      </div>
    </Widget>
  );
}

// ─── Streak ───────────────────────────────────────────────────────────────────

export function StreakWidget({ data, className }: { data: HomeData; className?: string }) {
  const practiced = new Set(data.practicedDates);
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  if (!practiced.has(toDateKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (practiced.has(toDateKey(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Last 28 days as a compact heat strip, oldest first.
  const strip = Array.from({ length: 28 }, (_, i) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (27 - i));
    return practiced.has(toDateKey(d));
  });
  const last = data.practicedDates.slice().sort().at(-1);

  return (
    <Widget icon={<Flame />} label="Streak" className={className}>
      <div>
        <p className="text-3xl font-semibold tabular-nums leading-none">
          {streak}
          <span className="ml-1 text-sm font-normal text-muted-foreground">day{streak === 1 ? '' : 's'}</span>
        </p>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {last ? `Last practiced ${agoLabel(last).toLowerCase()}` : 'No sessions yet'}
        </p>
      </div>
      <div
        className="grid grid-cols-7 gap-1"
        role="img"
        aria-label={`Practiced ${strip.filter(Boolean).length} of the last 28 days`}
      >
        {strip.map((on, i) => (
          <span key={i} className={cn('aspect-square rounded-sm', on ? 'bg-primary' : 'bg-muted')} />
        ))}
      </div>
    </Widget>
  );
}

// ─── Goals ────────────────────────────────────────────────────────────────────

function goalLabel(goal: GoalProgress, library: PracticeLogEntry[]): string {
  return goal.topicIds.map(id => library.find(e => e.id === id)?.topic ?? id).join(', ') || 'Untitled goal';
}

function dueLabel(targetDate: string): { text: string; past: boolean } {
  const [y, m, d] = targetDate.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return {
    text: date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    past: date < today,
  };
}

export function GoalsWidget({
  data,
  onOpenLibrary,
  className,
}: {
  data: HomeData;
  onOpenLibrary: () => void;
  className?: string;
}) {
  return (
    <Widget
      icon={<Target />}
      label="Goals"
      className={className}
      action={
        <Button variant="ghost" size="xs" onClick={onOpenLibrary} className="text-muted-foreground pointer-coarse:h-11 pointer-coarse:px-4">
          Manage
        </Button>
      }
    >
      {data.goals.length === 0 ? (
        <p className="text-sm text-muted-foreground">No goals yet — group topics into a goal from the Library.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {data.goals.map(goal => {
            const due = goal.targetDate ? dueLabel(goal.targetDate) : null;
            return (
              <li key={goal.id} className="flex items-center gap-3">
                <Ring value={goal.avgRating ?? 0} max={5}>
                  {goal.avgRating === null ? '–' : goal.avgRating.toFixed(1)}
                </Ring>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm font-medium" title={goalLabel(goal, data.library)}>
                    {goalLabel(goal, data.library)}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground tabular-nums">{goal.sessionsInWindow}</span>{' '}
                    session{goal.sessionsInWindow === 1 ? '' : 's'} · last {goal.windowDays}d
                    {due && <> · {due.past ? 'was due' : 'due'} {due.text}</>}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Widget>
  );
}

// ─── Last session ─────────────────────────────────────────────────────────────

export function LastSessionWidget({ data, className }: { data: HomeData; className?: string }) {
  const rows = data.lastSession;
  const total = rows.reduce((s, r) => s + r.minutesPracticed, 0);
  const avg = rows.length ? rows.reduce((s, r) => s + r.selfRating, 0) / rows.length : 0;

  return (
    <Widget
      icon={<Clock />}
      label="Last session"
      className={className}
      action={rows[0] && <span className="text-xs text-muted-foreground">{agoLabel(rows[0].practicedAt)}</span>}
    >
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing logged yet.</p>
      ) : (
        <>
          <div className="flex gap-6">
            <div>
              <p className="text-2xl font-semibold tabular-nums leading-none">{total}</p>
              <p className="mt-1 text-xs text-muted-foreground">minutes</p>
            </div>
            <div>
              <p className="text-2xl font-semibold tabular-nums leading-none">{rows.length}</p>
              <p className="mt-1 text-xs text-muted-foreground">items</p>
            </div>
            <div>
              <p className="text-2xl font-semibold tabular-nums leading-none">{avg.toFixed(1)}</p>
              <p className="mt-1 text-xs text-muted-foreground">avg rating</p>
            </div>
          </div>
          <ul className="flex flex-col gap-2">
            {rows.map((r, i) => (
              <li key={i} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate" title={r.topic}>{r.topic}</span>
                <span className="flex shrink-0 items-center gap-3">
                  <span className="text-xs text-muted-foreground tabular-nums">{r.minutesPracticed}m</span>
                  <RatingPips rating={r.selfRating} />
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Widget>
  );
}

// ─── Library ──────────────────────────────────────────────────────────────────

export function LibraryWidget({
  data,
  onOpenLibrary,
  className,
}: {
  data: HomeData;
  onOpenLibrary: () => void;
  className?: string;
}) {
  const items = data.library;
  const practiced = items.filter(i => i.timesPracticed > 0);
  const untouched = items.length - practiced.length;
  const slipping = practiced
    .filter(i => i.lastPracticed)
    .sort((a, b) => a.lastPracticed.localeCompare(b.lastPracticed))
    .slice(0, 3);

  return (
    <Widget
      icon={<Library />}
      label="Library"
      className={className}
      action={
        <Button variant="ghost" size="xs" onClick={onOpenLibrary} className="text-muted-foreground pointer-coarse:h-11 pointer-coarse:px-4">
          Open <ArrowRight aria-hidden />
        </Button>
      }
    >
      <div className="flex gap-6">
        <div>
          <p className="text-2xl font-semibold tabular-nums leading-none">{practiced.length}</p>
          <p className="mt-1 text-xs text-muted-foreground">practiced</p>
        </div>
        <div>
          <p className="text-2xl font-semibold tabular-nums leading-none">{untouched}</p>
          <p className="mt-1 text-xs text-muted-foreground">not started</p>
        </div>
      </div>
      <Meter value={practiced.length} max={items.length} />
      {slipping.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs text-muted-foreground">Longest since practiced</p>
          <ul className="flex flex-col gap-1.5">
            {slipping.map(i => (
              <li key={i.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate" title={i.topic}>{i.topic}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{agoLabel(i.lastPracticed)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Widget>
  );
}
