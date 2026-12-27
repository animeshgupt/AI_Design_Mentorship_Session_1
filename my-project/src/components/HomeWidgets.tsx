'use client';

import { useId, useState, type ReactNode } from 'react';
import { ArrowRight, CalendarDays, Clock, Flame, GraduationCap, Library, Music } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type { PracticeLogEntry } from '@/lib/notion';
import { localDateKey } from '@/lib/dates';
import type { DayTune } from '@/lib/dayTunes';
import { latestItems } from '@/lib/lastSession';
import { usePracticeDays } from '@/components/usePracticeDays';
import { player } from '@/lib/player';
import { shownTitle } from '@/lib/notation';

// From the home-overview ideation: 30–40 minutes a day, on the days a week you mean to practise.
// The lesson day comes from your profile.
const DAILY_TARGET = { min: 30, max: 40 };

export type SessionRow = { topic: string; minutesPracticed: number; selfRating: number; practicedAt: string };

export type HomeData = {
  configured: boolean;
  practicedDates: string[];
  dailyMinutes: Record<string, number>;
  lastSession: SessionRow[];
  library: PracticeLogEntry[];
  dayTunes: Record<string, DayTune>; // practice date → the tune on that day's sticker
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
  summary,
  action,
  className,
  children,
}: {
  icon: ReactNode;
  label: string;
  summary?: ReactNode; // beside the label, on its baseline
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const labelId = useId();
  return (
    <Card size="sm" role="region" aria-labelledby={labelId} className={cn('gap-4 px-5', className)}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-5">
          <span id={labelId} className="flex shrink-0 items-center gap-2 text-sm font-semibold text-muted-foreground">
            <span className="text-primary [&>svg]:size-4" aria-hidden>{icon}</span>
            {/* The words, not the icon, set the line the summary sits on */}
            <span className="self-baseline">{label}</span>
          </span>
          {summary}
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

export function Meter({ value, max, className }: { value: number; max: number; className?: string }) {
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
        <span key={n} className={cn('h-1.5 w-3 rounded-full', n <= rating ? 'bg-primary' : 'bg-foreground/15')} />
      ))}
    </span>
  );
}

// ─── This week ────────────────────────────────────────────────────────────────

export function WeekWidget({ data, className }: { data: HomeData; className?: string }) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));

  const [targetDays] = usePracticeDays();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const key = toDateKey(d);
    return {
      key,
      label: d.toLocaleDateString(undefined, { weekday: 'short' }),
      minutes: data.dailyMinutes[key] ?? 0,
      isLesson: d.getDay() === player().lessonDay,
      isToday: key === toDateKey(today),
      isFuture: d > today,
    };
  });

  const weekMinutes = days.reduce((s, d) => s + d.minutes, 0);
  // The lesson day is a day off, unless you mean to practise every day
  const daysPracticed = days.filter(d => d.minutes > 0 && (!d.isLesson || targetDays === 7)).length;
  // Headroom above the tallest bar (or the target line) so value labels never clip.
  const chartMax = Math.max(DAILY_TARGET.min * 1.5, ...days.map(d => d.minutes)) * 1.15;
  const pct = (m: number) => `${(m / chartMax) * 100}%`;

  return (
    <Widget
      icon={<CalendarDays />}
      label="This week"
      className={className}
      action={
        <span className="text-xs text-muted-foreground tabular-nums">
          {daysPracticed}/{targetDays} days
        </span>
      }
    >
      <p className="text-sm text-muted-foreground">
        <span className="text-2xl font-semibold text-foreground tabular-nums">{weekMinutes}</span> of{' '}
        {DAILY_TARGET.min * targetDays}–{DAILY_TARGET.max * targetDays} min
      </p>

      {/* The graph is the widget: minutes per day against the daily target line */}
      <div className="relative">
        <ul className="relative grid h-28 grid-cols-7 items-end gap-2 sm:gap-3" aria-label="Minutes practiced per day this week">
          {/* Daily target line */}
          <li
            aria-hidden
            className="pointer-events-none absolute inset-x-0 border-t border-dashed border-primary/50"
            style={{ bottom: pct(DAILY_TARGET.min) }}
          >
            <span className="absolute -top-5 right-0 bg-card pl-1 text-xs text-muted-foreground">
              {DAILY_TARGET.min} min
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
                        ? d.minutes >= DAILY_TARGET.min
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

  // This month in whole weeks from Monday, with the neighbouring months' days faded
  const now = new Date();
  const [year, month, today] = [now.getFullYear(), now.getMonth(), now.getDate()];
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const dayCount = new Date(year, month + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((lead + dayCount) / 7) * 7 }, (_, i) => new Date(year, month, i + 1 - lead));

  return (
    <Widget
      icon={<Flame />}
      label="Streak"
      className={className}
      action={
        <p className="text-3xl font-semibold tabular-nums leading-none">
          {streak}
          <span className="ml-1 text-sm font-normal text-muted-foreground">day{streak === 1 ? '' : 's'}</span>
        </p>
      }
    >
      {!data.practicedDates.length && <p className="text-sm text-muted-foreground">No sessions yet</p>}
      <div className="@container isolate flex flex-col gap-2">
        <div className="grid grid-cols-7 text-center text-xs text-muted-foreground" aria-hidden>
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <span key={d}>{d}</span>)}
        </div>
        <ol
          className="grid grid-cols-7 gap-y-1 text-center text-sm font-medium tabular-nums"
          aria-label={now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
        >
          {cells.map(date => {
            const key = toDateKey(date);
            const day = date.getDate();
            if (date.getMonth() !== month) {
              return <li key={key} aria-hidden className="grid h-10.5 place-items-center opacity-30">{day}</li>;
            }
            const isToday = day === today;
            return (
              <li key={key} aria-current={isToday ? 'date' : undefined} className="relative grid h-10.5 place-items-center">
                {practiced.has(key) ? (
                  <>
                    <DaySticker day={day} tune={data.dayTunes[key]} />
                    <span
                      className={cn(
                        // Above the next day's sticker, which it can touch in a narrow tile
                        'absolute top-5.5 left-1/2 z-1 min-w-5 @min-[17.5rem]:top-6 @min-[17.5rem]:left-[calc(50%+3px)] rounded-[7px] px-0.5 text-xs leading-4.5 font-semibold tracking-tight shadow-[0_1px_3px_rgb(0_0_0/0.25)]',
                        isToday ? 'bg-primary text-primary-foreground' : 'bg-white dark:bg-neutral-700'
                      )}
                    >
                      {day}
                    </span>
                  </>
                ) : (
                  <span className={cn(isToday && 'grid size-9 place-items-center rounded-full bg-primary/10 text-primary')}>{day}</span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </Widget>
  );
}

// Degrees; neighbouring days lean different ways, as if stuck on by hand
const TILTS = [-5, 4, -4, 6, -6, 5];

/** A practiced day's sticker, slightly askew in its date's place: the tune's cover, or a note when
 *  there was no tune. It stays light paper in dark mode, like a real sticker. */
function DaySticker({ day, tune }: { day: number; tune?: DayTune }) {
  const [failed, setFailed] = useState(0);
  const cover = tune?.covers[failed];
  // Narrow tiles (four in a row on a laptop) get a smaller sticker
  const look = 'size-7 rounded-[8px] @min-[17.5rem]:size-8.5 @min-[17.5rem]:rounded-[9px] bg-white shadow-[0_0_0_0.5px_rgb(0_0_0/0.08),0_1px_2px_rgb(0_0_0/0.2),0_4px_9px_rgb(0_0_0/0.2)]';
  const tilt = { rotate: `${TILTS[day % TILTS.length]}deg` };
  const label = tune ? `Practiced ${tune.title}` : 'Practiced';
  if (!cover) {
    return (
      <span role="img" aria-label={label} style={tilt} className={cn(look, 'grid place-items-center text-neutral-900')}>
        <Music className="size-[65%] [&_circle]:fill-current" strokeWidth={2.4} aria-hidden />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- remote covers at fixed sizes, as in TunesView
    <img key={cover} src={cover} alt={label} loading="lazy" onError={() => setFailed(f => f + 1)} style={tilt} className={cn(look, 'object-cover')} />
  );
}

// ─── Last session ─────────────────────────────────────────────────────────────

export function LastSessionWidget({ data, className }: { data: HomeData; className?: string }) {
  const rows = data.lastSession;
  const total = rows.reduce((s, r) => s + r.minutesPracticed, 0);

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
          <p className="text-2xl font-semibold tabular-nums leading-none">
            {total}
            <span className="ml-1 text-sm font-normal text-muted-foreground">min</span>
          </p>
          <ul className="flex flex-col gap-2">
            {latestItems(rows).map(r => (
              <li key={r.topic} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate" title={shownTitle(r.topic)}>{shownTitle(r.topic)}</span>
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
      label="Practice items"
      className={className}
      action={
        <Button variant="ghost" size="sm" onClick={onOpenLibrary} className="-my-1.5 -mr-3 pointer-coarse:-my-2.5">
          Open <ArrowRight aria-hidden />
        </Button>
      }
    >
      {items.length === 0 ? (
        // Empty Practice Log: say where items come from instead of showing 0 / 0
        <p className="text-sm text-muted-foreground">
          None yet. Set a tune or skill as a goal and its practice items appear here.
        </p>
      ) : (
      <>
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
                <span className="min-w-0 truncate" title={shownTitle(i.topic)}>{shownTitle(i.topic)}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{agoLabel(i.lastPracticed)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      </>
      )}
    </Widget>
  );
}
