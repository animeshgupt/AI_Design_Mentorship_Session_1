'use client';

import { PopoverContent } from '@/components/ui/popover';
import type { DayItem } from '@/lib/dayTunes';
import { shownTitle } from '@/lib/notation';

/** What was played on one day: opens from its sticker (Streak) and its bar (This week). */
export function DayDetails({ date, items, minutes, isLesson }: { date: Date; items: DayItem[]; minutes: number; isLesson?: boolean }) {
  const name = date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
  return (
    <PopoverContent align="center" aria-label={name} className="flex w-68 flex-col gap-2 text-sm">
      <p className="flex items-baseline justify-between gap-3 font-semibold">
        {name}
        {(minutes > 0 || !isLesson) && <span className="text-xs font-normal text-muted-foreground tabular-nums">{minutes} min</span>}
      </p>
      {isLesson && <p className="text-muted-foreground">Lesson day</p>}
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
  );
}
