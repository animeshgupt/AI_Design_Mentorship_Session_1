'use client';

// The item's clock, between Previous and Done: tap to pause or carry on. Its border is the time left and
// empties as you practice; the numbers beside the icon say the same. Paused is grey.

import { Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// The border of a 104 x 48 px button with rounded-control (12 px) corners, 4 px wide. Clockwise from the top middle.
const BORDER = 'M 52 2 H 92 A 10 10 0 0 1 102 12 V 36 A 10 10 0 0 1 92 46 H 12 A 10 10 0 0 1 2 36 V 12 A 10 10 0 0 1 12 2 Z';

/** 4:05 */
function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export default function TimerButton({
  elapsed,
  target,
  running,
  onToggle,
}: {
  elapsed: number; // seconds practiced on this item
  target: number; // its planned seconds
  running: boolean;
  onToggle: () => void;
}) {
  const over = elapsed > target;
  const used = Math.min(elapsed / target, 1);
  const time = clock(Math.abs(target - elapsed));
  const [minutes, seconds] = time.split(':');
  const label = running ? 'Pause timer' : 'Start timer';

  return (
    <div role="group" aria-label="Timer" className="relative shrink-0">
      <Button variant="ghost" size="lg" className="w-26 px-0" aria-label={label} title={label} aria-pressed={running} onClick={onToggle}>
        {running ? <Pause /> : <Play />}
        <span className={cn('tabular-nums', running && (over ? 'text-primary' : 'text-foreground'))}>
          {over && '+'}
          {minutes}
          <span className="normal-nums">:</span>
          {seconds}
        </span>
      </Button>
      <svg
        viewBox="0 0 104 48"
        className="pointer-events-none absolute inset-0"
        fill="none"
        strokeWidth={4}
        role="progressbar"
        aria-label="Time on this item"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(used * 100)}
        aria-valuetext={over ? `${time} over` : `${time} left of ${clock(target)}`}
      >
        <path d={BORDER} className="stroke-foreground/15" />
        {used < 1 && (
          <path
            d={BORDER}
            pathLength={100}
            strokeLinecap="round"
            strokeDasharray={100}
            strokeDashoffset={-100 * used}
            className={cn('transition-colors', running ? 'stroke-primary' : 'stroke-muted-foreground')}
          />
        )}
      </svg>
    </div>
  );
}
