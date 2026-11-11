'use client';

import { Button } from '@/components/ui/button';

type TodayItem = {
  topic: string;
  minutesPracticed: number;
  selfRating: number;
};

// Content for the home "Today's session" tile once something has been logged today.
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
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2>Nice work today</h2>
          <p className="text-sm text-muted-foreground">
            {items.length} item{items.length === 1 ? '' : 's'} · {totalMinutes} min practiced
          </p>
        </div>
        <Button variant="outline" onClick={onGenerateAnother} className="w-fit shrink-0 pointer-coarse:h-11">
          Start a new session
        </Button>
      </div>

      <ul className="grid gap-3 sm:grid-cols-2 lg:flex">
        {items.map((item, i) => (
          <li
            key={i}
            className="flex min-w-0 flex-col gap-2 rounded-inset border border-border bg-background/50 p-3 lg:flex-1"
          >
            <span className="text-sm font-medium text-foreground">{item.topic}</span>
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
