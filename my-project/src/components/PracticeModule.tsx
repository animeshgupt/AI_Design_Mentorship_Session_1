'use client';

import type { ReactNode } from 'react';
import { Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * One tool in the session player's practice bar (timer, metronome): a caption, a live readout,
 * and the play/pause toggle for *that* tool — so every control sits inside what it controls.
 * Both tools share one height, tall enough for a readout you can read from the music stand; the bar's
 * action buttons use PRACTICE_BAR_HEIGHT.
 */
export const PRACTICE_BAR_HEIGHT = 'h-14';

export default function PracticeModule({
  label,
  aside,
  running,
  onToggle,
  startLabel,
  stopLabel,
  children,
  footer,
  className,
}: {
  label: string; // short caption, e.g. "Timer"
  aside?: ReactNode; // small extra next to the caption, e.g. beat dots
  running: boolean;
  onToggle: () => void;
  startLabel: string; // accessible name for the toggle, e.g. "Start timer"
  stopLabel: string;
  children: ReactNode; // the readout / inline controls
  footer?: ReactNode; // pinned to the bottom edge, e.g. a progress line
  className?: string;
}) {
  return (
    <div
      className={cn(
        'relative flex h-14 items-center gap-1 overflow-hidden rounded-inset border bg-background pr-1.5 pl-2 sm:h-20 sm:gap-3 sm:pr-2 sm:pl-3 transition-colors',
        // Running state is shown by the border and the filled toggle, not colour alone (icon changes too)
        running ? 'border-primary/60' : 'border-border',
        className
      )}
    >
      <div className="flex min-w-0 flex-col justify-center gap-0.5">
        {/* On a phone the two tools share a row, so the readout speaks for itself */}
        <div className="flex items-center gap-2 max-sm:sr-only">
          <span className="text-xs font-semibold text-muted-foreground">{label}</span>
          {aside}
        </div>
        {children}
      </div>
      <Button
        variant={running ? 'default' : 'outline'}
        size="icon"
        aria-label={running ? stopLabel : startLabel}
        title={running ? stopLabel : startLabel}
        aria-pressed={running}
        onClick={onToggle}
        className="ml-auto shrink-0"
      >
        {running ? <Pause /> : <Play />}
      </Button>
      {footer}
    </div>
  );
}
