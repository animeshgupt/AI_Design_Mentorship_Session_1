'use client';

import { useEffect, useRef, useState } from 'react';
import { Flame, Music } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Widget, type HomeData } from '@/components/HomeWidgets';
import { localDateKey } from '@/lib/dates';
import type { DayItem, DayTune } from '@/lib/dayTunes';
import { shownTitle } from '@/lib/notation';
import { cn } from '@/lib/utils';

/** Days in a row up to today, or up to yesterday while today isn't practiced yet. */
function streakOf(practiced: Set<string>): number {
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  if (!practiced.has(localDateKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (practiced.has(localDateKey(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

/** This month as a calendar, with a sticker on each practiced day. The first session logged today
 *  sticks today's on while you watch: the tile stays as it was until today's square is on screen. */
export function StreakWidget({ data, className }: { data: HomeData; className?: string }) {
  const now = new Date();
  const todayKey = localDateKey(now);
  const logged = data.practicedDates.includes(todayKey);
  const [today, setToday] = useState<'before' | 'landing' | 'stuck'>(logged ? 'stuck' : 'before');
  const todayRef = useRef<HTMLLIElement>(null);
  const cover = data.dayTunes[todayKey]?.covers[0];

  useEffect(() => {
    if (!logged || today !== 'before' || !todayRef.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const land = () => setToday('landing');
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      seen.disconnect();
      // Have the cover ready, so a blank sticker doesn't land; don't wait long for it
      timer = setTimeout(land, cover ? 1500 : 300);
      if (!cover) return;
      const image = new Image();
      image.onload = image.onerror = () => {
        clearTimeout(timer);
        timer = setTimeout(land, 300);
      };
      image.src = cover;
    }, { threshold: 0.9, rootMargin: window.innerWidth < 640 ? '0px 0px -150px' : '0px' }); // a phone's bottom bars cover that much
    seen.observe(todayRef.current);
    return () => {
      seen.disconnect();
      clearTimeout(timer);
    };
  }, [logged, today, cover]);

  const landing = today === 'landing';
  const practiced = new Set(data.practicedDates);
  const streak = streakOf(practiced);
  practiced.delete(todayKey);
  const before = streakOf(practiced);
  if (logged && today !== 'before') practiced.add(todayKey);
  const shown = today === 'before' ? before : streak;

  // The month in whole weeks from Monday, with the neighbouring months' days faded
  const [year, month] = [now.getFullYear(), now.getMonth()];
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const dayCount = new Date(year, month + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((lead + dayCount) / 7) * 7 }, (_, i) => new Date(year, month, i + 1 - lead));

  return (
    <Widget
      icon={<Flame />}
      label="Streak"
      className={className}
      action={
        <p className="flex items-baseline text-3xl font-semibold tabular-nums leading-none">
          {landing ? (
            <span className="h-[1em] overflow-hidden">
              <span className="block animate-roll" aria-hidden>{before}</span>
              <span className="block animate-roll">{streak}</span>
            </span>
          ) : (
            shown
          )}
          <span className="ml-1 text-sm font-normal text-muted-foreground">day{shown === 1 ? '' : 's'}</span>
        </p>
      }
    >
      {!data.practicedDates.length && <p className="text-sm text-muted-foreground">No sessions yet</p>}
      <div className="@container isolate flex flex-col gap-2">
        <div className="grid grid-cols-7 text-center text-xs text-muted-foreground" aria-hidden>
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <span key={d}>{d}</span>)}
        </div>
        <ol
          className="grid grid-cols-7 gap-y-0.5 text-center text-sm font-medium tabular-nums"
          aria-label={now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
        >
          {cells.map(date => {
            const key = localDateKey(date);
            const day = date.getDate();
            if (date.getMonth() !== month) {
              return <li key={key} aria-hidden className="grid h-11 place-items-center opacity-30">{day}</li>;
            }
            const isToday = key === todayKey;
            return (
              <li key={key} ref={isToday ? todayRef : undefined} aria-current={isToday ? 'date' : undefined} className="grid h-11 place-items-center">
                {practiced.has(key) ? (
                  <PracticedDay
                    date={date}
                    isToday={isToday}
                    tune={data.dayTunes[key]}
                    items={data.dayItems[key] ?? []}
                    minutes={data.dailyMinutes[key] ?? 0}
                    landing={isToday && landing}
                    onLanded={() => setToday('stuck')}
                  />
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

/** A practiced day: its sticker with the date in a badge. Tapping it lifts the sticker and shows
 *  what was played. */
function PracticedDay({ date, isToday, tune, items, minutes, landing, onLanded }: {
  date: Date;
  isToday: boolean;
  tune?: DayTune;
  items: DayItem[];
  minutes: number;
  landing: boolean;
  onLanded: () => void;
}) {
  const day = date.getDate();
  const name = date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`${name}, practiced${tune ? ` ${tune.title}` : ''}`}
        style={{ '--tilt': `${TILTS[day % TILTS.length]}deg` } as React.CSSProperties}
        className={cn(
          'group relative grid h-11 w-full touch-manipulation place-items-center rounded-control outline-none focus-visible:ring-2 focus-visible:ring-ring data-popup-open:z-2',
          landing && 'z-2'
        )}
      >
        <Sticker tune={tune} landing={landing} onLanded={onLanded} />
        <span
          className={cn(
            // Above the next day's sticker, which it can touch in a narrow tile
            'absolute top-6 left-1/2 z-1 min-w-5 rounded-[7px] px-0.5 text-xs leading-4.5 font-semibold tracking-tight shadow-[0_1px_3px_rgb(0_0_0/0.25)] transition-opacity group-data-popup-open:opacity-0 @min-[17.5rem]:left-[calc(50%+3px)]',
            isToday ? 'bg-primary text-primary-foreground' : 'bg-white dark:bg-neutral-700',
            landing && 'animate-stick-badge'
          )}
        >
          {day}
        </span>
      </PopoverTrigger>
      <PopoverContent align="center" aria-label={name} className="flex w-68 flex-col gap-2 text-sm">
        <p className="flex items-baseline justify-between gap-3 font-semibold">
          {name}
          <span className="text-xs font-normal text-muted-foreground tabular-nums">{minutes} min</span>
        </p>
        {items.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {items.map(i => (
              <li key={i.topic} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 wrap-break-word">{shownTitle(i.topic)}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{i.minutes}m</span>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** The tune's cover, or a note when there was no tune. It stays light paper in dark mode, like a
 *  real sticker. */
function Sticker({ tune, landing, onLanded }: { tune?: DayTune; landing: boolean; onLanded: () => void }) {
  const [failed, setFailed] = useState(0);
  const cover = tune?.covers[failed];
  return (
    <span
      onAnimationEnd={landing ? onLanded : undefined}
      className={cn(
        // Narrow tiles (four in a row on a laptop) get a smaller sticker
        'grid size-7 rotate-(--tilt) place-items-center overflow-hidden rounded-[8px] bg-white text-neutral-900 @min-[17.5rem]:size-8.5 @min-[17.5rem]:rounded-[9px]',
        'shadow-[0_0_0_0.5px_rgb(0_0_0/0.08),0_1px_2px_rgb(0_0_0/0.2),0_4px_9px_rgb(0_0_0/0.2)]',
        'transition-[scale,rotate,translate] duration-200 ease-spring group-hover:-translate-y-0.5 group-hover:scale-105 group-active:scale-90',
        'group-data-popup-open:-translate-y-1 group-data-popup-open:scale-120 group-data-popup-open:rotate-0',
        landing && 'animate-stick'
      )}
    >
      {cover ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote covers at fixed sizes, as in TunesView
        <img key={cover} src={cover} alt="" loading={landing ? 'eager' : 'lazy'} onError={() => setFailed(f => f + 1)} className="size-full object-cover" />
      ) : (
        <Music className="size-[65%] [&_circle]:fill-current" strokeWidth={2.4} aria-hidden />
      )}
    </span>
  );
}
