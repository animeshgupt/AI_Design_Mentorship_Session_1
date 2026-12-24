'use client';

// The item's clock, between Previous and Done: tap to pause or carry on. The ring is the time left and
// empties as you practice; the small numbers under the icon say the same. Paused is grey.

import { Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const R = 30; // in a 64 px circle, for a 4 px ring
const LENGTH = 2 * Math.PI * R;

/** 4:05 */
function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export default function RoundTimer({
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
      <Button variant="ghost" size="round" aria-label={label} title={label} aria-pressed={running} onClick={onToggle}>
        {running ? <Pause /> : <Play />}
        <span className={cn('text-xs leading-none tabular-nums', running && (over ? 'text-primary' : 'text-foreground'))}>
          {over && '+'}
          {minutes}
          {/* Ten minutes over and up, the seconds don't fit the ring */}
          {over && minutes.length > 1 ? 'm' : <><span className="normal-nums">:</span>{seconds}</>}
        </span>
      </Button>
      <svg
        viewBox="0 0 64 64"
        className="pointer-events-none absolute inset-0 -rotate-90"
        fill="none"
        strokeWidth={4}
        role="progressbar"
        aria-label="Time on this item"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(used * 100)}
        aria-valuetext={over ? `${time} over` : `${time} left of ${clock(target)}`}
      >
        <circle cx={32} cy={32} r={R} className="stroke-foreground/15" />
        {used < 1 && (
          <circle
            cx={32}
            cy={32}
            r={R}
            strokeLinecap="round"
            strokeDasharray={LENGTH}
            // Empties clockwise from the top
            strokeDashoffset={-LENGTH * used}
            className={cn('transition-colors', running ? 'stroke-primary' : 'stroke-muted-foreground')}
          />
        )}
      </svg>
    </div>
  );
}
