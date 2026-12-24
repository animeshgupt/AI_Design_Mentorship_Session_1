'use client';

// The line under a scored run: listening, what the mic heard, or that it can't be used.

import { Mic, MicOff } from 'lucide-react';
import type { MicStatus } from '@/components/useMicNotes';
import { cn } from '@/lib/utils';

export default function RunFeedback({
  running,
  mic,
  result,
  prompt,
  fallback,
  meter = true,
}: {
  running: boolean;
  mic: { status: MicStatus; level: number };
  result: { text: string; clean: boolean } | null;
  prompt: string; // while listening
  fallback: string; // what to do without a mic
  meter?: boolean; // the small level bar; off where something bigger shows it
}) {
  const noMic = mic.status === 'denied' || mic.status === 'unsupported';
  if (!running && !result && !noMic) return null;
  return (
    <p className="flex items-center gap-2 text-sm" aria-live="polite">
      {noMic ? (
        <>
          <MicOff aria-hidden className="size-4 text-muted-foreground" />
          <span className="text-muted-foreground">
            {mic.status === 'denied' ? 'The mic is blocked for this site.' : "This browser can't use the mic."} {fallback}
          </span>
        </>
      ) : running ? (
        <>
          <Mic aria-hidden className="size-4 text-primary" />
          <span className="text-muted-foreground">{mic.status === 'on' ? prompt : 'Waiting for the mic…'}</span>
          {meter && (
            <span className="h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden>
              <span className="block h-full bg-primary transition-[width]" style={{ width: `${Math.round(mic.level * 100)}%` }} />
            </span>
          )}
        </>
      ) : result ? (
        <>
          <Mic aria-hidden className={cn('size-4', result.clean ? 'text-success' : 'text-muted-foreground')} />
          <span className={cn(result.clean ? 'text-success' : 'text-foreground')}>{result.text}</span>
        </>
      ) : null}
    </p>
  );
}
