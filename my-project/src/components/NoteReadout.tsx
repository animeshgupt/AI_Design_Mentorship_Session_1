'use client';

// The practice bar's tuner: the written note you're playing, and a marker under it that sits left
// when you're flat, right when you're sharp, and turns green in the middle when you're in tune.
// With nothing to show, the marker rests in the middle, grey, and a few small words say why.

import { Mic, MicOff } from 'lucide-react';
import PracticeModule from '@/components/PracticeModule';
import { useTuner } from '@/components/useTuner';
import { DIAL, isInTune, tuningText } from '@/lib/tuner';
import { cn } from '@/lib/utils';

export default function NoteReadout({ className }: { className?: string }) {
  const { on, setOn, status, reading } = useTuner();
  const good = !!reading && isInTune(reading);
  const noMic = status === 'denied' || status === 'unsupported';
  const resting = { off: 'Mic off', starting: 'Starting', on: 'Play a note', denied: 'Mic blocked', unsupported: 'No mic' }[status];

  return (
    <PracticeModule
      label="Note you're playing"
      running={on}
      onToggle={() => setOn(!on)}
      icon={noMic ? <MicOff /> : <Mic />}
      startLabel="Show my note"
      stopLabel="Stop showing my note"
      className={className}
      track={
        <div
          className="relative h-1.5 rounded-full bg-foreground/15"
          role="meter"
          aria-label="Flat or sharp"
          aria-valuemin={-50}
          aria-valuemax={50}
          aria-valuenow={reading ? Math.round(reading.cents) : 0}
          aria-valuetext={reading ? `${reading.note}, ${tuningText(reading)}` : 'No note'}
        >
          {/* The middle: in tune */}
          <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-foreground/35" />
          <span
            className={cn(
              'absolute top-1/2 size-3.5 -translate-1/2 rounded-full',
              !reading ? 'bg-muted-foreground' : good ? 'bg-success' : 'bg-warning'
            )}
            style={{ left: `${50 + (Math.max(-DIAL, Math.min(DIAL, reading?.cents ?? 0)) / DIAL) * 50}%` }}
          />
        </div>
      }
    >
      <span
        className={cn(
          'w-11 text-center min-[360px]:w-14 font-semibold whitespace-nowrap sm:w-24',
          reading ? 'text-2xl leading-none sm:text-4xl sm:leading-none' : 'text-xs leading-tight font-medium text-muted-foreground max-sm:whitespace-normal sm:text-sm'
        )}
      >
        {reading?.note ?? resting}
      </span>
    </PracticeModule>
  );
}
