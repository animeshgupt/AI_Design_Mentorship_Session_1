'use client';

import { useId, type ReactNode } from 'react';
import { ArrowRight, CalendarDays, Clock, GraduationCap, Library } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type { PracticeLogEntry } from '@/lib/notion';
import { localDateKey } from '@/lib/dates';
import type { DayItem, DayTune } from '@/lib/dayTunes';
import { sessionItems } from '@/lib/lastSession';
import { DayDetails } from '@/components/DayDetails';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { usePracticeDays } from '@/components/usePracticeDays';
import { player } from '@/lib/player';
import { shownTitle } from '@/lib/notation';

// Minutes to practise on a day, from the home-overview ideation. The lesson day comes from your profile.
const DAILY_TARGET = 30;

export type SessionRow = { topic: string; minutesPracticed: number; selfRating: number; practicedAt: string };

export type HomeData = {
  configured: boolean;
  practicedDates: string[];
  dailyMinutes: Record<string, number>;
  lastSession: SessionRow[];
  library: PracticeLogEntry[];
  dayTunes: Record<string, DayTune>; // practice date → the tune on that day's sticker
  dayItems: Record<string, DayItem[]>; // practice date → what was played, for the last month or so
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
      date: d,
      label: d.toLocaleDateString(undefined, { weekday: 'short' }),
      minutes: data.dailyMinutes[key] ?? 0,
      isLesson: d.getDay() === player().lessonDay,
      isToday: key === toDateKey(today),
    };
  });

  // The lesson day is a day off, unless you mean to practise every day
  const daysPracticed = days.filter(d => d.minutes > 0 && (!d.isLesson || targetDays === 7)).length;
  const chartMax = Math.max(DAILY_TARGET * 1.25, ...days.map(d => d.minutes));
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
      {/* The graph is the widget: minutes per day against the daily target line. It takes all the
          height the row gives it; the space above is for the tallest bar's number */}
      <div className="group/week relative mt-3 min-h-32 flex-1">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 border-t border-dashed border-primary/50"
          style={{ bottom: pct(DAILY_TARGET) }}
        >
          {/* Sunday's bar and its number go where the label is */}
          {!days[6].minutes && (
            <span className="absolute -top-5 right-0 z-1 bg-card pl-1 text-xs text-muted-foreground">{DAILY_TARGET} min</span>
          )}
        </div>
        <ul className="absolute inset-0 grid grid-cols-7 gap-2 sm:gap-3" aria-label="Minutes practiced per day this week">
          {days.map((d, i) => (
            <li key={d.key} className="flex h-full min-h-0 justify-center">
              {d.isLesson || d.minutes > 0 ? (
                <Popover>
                  <PopoverTrigger
                    aria-label={d.isLesson ? `${d.label}: lesson day` : `${d.label}: ${d.minutes} minutes`}
                    className={cn(
                      'group flex h-full w-full max-w-12 touch-manipulation flex-col items-center justify-end rounded-control outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      // The day you open stays, the others step back
                      'transition-opacity group-has-data-popup-open/week:not-data-popup-open:opacity-35'
                    )}
                  >
                    {d.isLesson ? (
                      <span className="flex h-full w-full flex-col items-center justify-end rounded-t-bar bg-[repeating-linear-gradient(135deg,var(--muted)_0_6px,transparent_6px_12px)] pb-2 text-muted-foreground">
                        <GraduationCap className="size-4 transition-transform duration-300 ease-spring group-hover:-translate-y-1 group-hover:-rotate-12 group-active:scale-85 group-data-popup-open:-translate-y-1 group-data-popup-open:-rotate-12" />
                      </span>
                    ) : (
                      <>
                        {/* A new number pops in, such as after you log a session */}
                        <span key={d.minutes} className="z-1 mb-1 animate-pop bg-card px-0.5 text-xs leading-none font-medium tabular-nums" style={{ animationDelay: `${i * 50 + 250}ms`, animationFillMode: 'backwards' }}>
                          {d.minutes}
                        </span>
                        <span className="flex w-full shrink animate-grow items-end transition-[height] duration-500 ease-spring" style={{ height: pct(d.minutes), animationDelay: `${i * 50}ms` }}>
                          <span
                            className={cn(
                              'h-full w-full origin-bottom rounded-t-bar transition-transform duration-300 ease-spring group-hover:scale-x-110 group-active:scale-x-115 group-active:scale-y-92 group-data-popup-open:scale-x-110',
                              d.minutes >= DAILY_TARGET ? 'bg-primary' : 'bg-primary/60'
                            )}
                          />
                        </span>
                      </>
                    )}
                  </PopoverTrigger>
                  <DayDetails date={d.date} items={data.dayItems[d.key] ?? []} minutes={d.minutes} isLesson={d.isLesson} />
                </Popover>
              ) : (
                <>
                  <span className="sr-only">{d.label}: 0 minutes</span>
                  <span aria-hidden className="h-1 w-full max-w-12 self-end rounded-t-bar bg-muted" />
                </>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="-mt-2 grid grid-cols-7 gap-2 sm:gap-3" aria-hidden>
        {days.map(d => (
          <span key={d.key} className={cn('text-center text-xs', d.isToday ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
            {d.label}
            <span className={cn('mx-auto mt-1 block size-1 rounded-full', d.isToday && 'bg-primary')} />
          </span>
        ))}
      </div>
    </Widget>
  );
}

// ─── Last session ─────────────────────────────────────────────────────────────

// The tile is as tall as its row, and lists the items that fit. It asks for this many itself,
// for when it stands alone (on a phone) or beside a shorter tile.
const LAST_SESSION_MIN = 5;

export function LastSessionWidget({ data, className }: { data: HomeData; className?: string }) {
  const rows = data.lastSession;
  const items = sessionItems(rows);
  const least = Math.min(items.length, LAST_SESSION_MIN);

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
        <div className="relative flex-1 text-sm" style={{ minHeight: `calc(${least} * 1lh + ${least - 1} * 0.5rem + 1px)` }}>
          {/* An item that doesn't fit wraps into a second column, which is cut off: no half rows */}
          <ul className="absolute inset-0 flex flex-col flex-wrap content-start gap-2 overflow-clip">
            {items.map(r => (
              <li key={r.topic} className="flex h-lh w-full items-center justify-between gap-3">
                <span className="min-w-0 truncate" title={shownTitle(r.topic)}>{shownTitle(r.topic)}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{r.minutesPracticed}m</span>
              </li>
            ))}
          </ul>
        </div>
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
