'use client';

import { Button } from '@/components/ui/button';
import { CARD_ROW, ROW_CARD } from '@/components/SessionTimeline';
import { cn } from '@/lib/utils';
import { shownTitle } from '@/lib/notation';

type TodayItem = {
  topic: string;
  minutesPracticed: number;
  selfRating: number;
};

// Content for the home "Session" tile once something has been logged today.
// Renders no card of its own — the bento tile is the container.
export default function TodayRecap({
  items,
  onGenerateAnother,
}: {
  items: TodayItem[];
  onGenerateAnother: () => void;
}) {
  const totalMinutes = items.reduce((sum, i) => sum + i.minutesPracticed, 0);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2>Nice work today</h2>
          <p className="text-sm text-muted-foreground">
            {items.length} item{items.length === 1 ? '' : 's'} · {totalMinutes} min
          </p>
        </div>
        <Button size="lg" variant="secondary" onClick={onGenerateAnother} className="w-fit shrink-0 px-5 pointer-coarse:h-12">
          Start a new session
        </Button>
      </div>

      <ul aria-label="Session items" className={CARD_ROW}>
        {items.map((item, i) => (
          <li
            key={i}
            className={cn(ROW_CARD, 'flex flex-col gap-2 rounded-inset border border-border bg-background/50 p-3')}
          >
            <span className="text-sm font-medium text-foreground">{shownTitle(item.topic)}</span>
            <div className="mt-auto flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground tabular-nums">{item.minutesPracticed} min</span>
              <span className="flex gap-0.5" aria-label={`Rated ${item.selfRating} of 5`}>
                {[1, 2, 3, 4, 5].map(n => (
                  <span
                    key={n}
                    className={`h-1.5 w-3 rounded-full ${n <= item.selfRating ? 'bg-primary' : 'bg-muted'}`}
                  />
                ))}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
