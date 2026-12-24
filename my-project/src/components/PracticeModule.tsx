'use client';

import type { ReactNode } from 'react';
import { Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * One tool in the session player's practice bar (timer, metronome): its play/pause toggle, a big
 * live readout, and under it a line that moves with the tool (time filling up, beats going by).
 * Both tools have the same shape, so they read as a pair from the music stand. No box of its own:
 * the bar is already one.
 */
export default function PracticeModule({
  label,
  running,
  onToggle,
  disabled = false,
  startLabel,
  stopLabel,
  children,
  track,
  className,
}: {
  label: string; // for screen readers, e.g. "Timer": the readout speaks for itself
  running: boolean;
  onToggle: () => void;
  disabled?: boolean;
  startLabel: string; // accessible name for the toggle, e.g. "Start timer"
  stopLabel: string;
  children: ReactNode; // the readout / inline controls
  track: ReactNode; // the line under the readout, as wide as it is
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn('flex items-center gap-2 sm:gap-4', className)}>
      {/* On is the blue tint, not solid blue: Done is the bar's one main action */}
      <Button
        variant="outline"
        size="icon-lg"
        aria-label={running ? stopLabel : startLabel}
        title={running ? stopLabel : startLabel}
        aria-pressed={running}
        onClick={onToggle}
        disabled={disabled}
      >
        {running ? <Pause /> : <Play />}
      </Button>
      <div className="flex min-w-0 flex-col gap-1 sm:gap-1.5">
        <div className="flex h-11 items-center sm:h-12">{children}</div>
        {track}
      </div>
    </div>
  );
}
