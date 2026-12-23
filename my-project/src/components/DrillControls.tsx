'use client';

// The controls for a line you're learning, shared by the pattern coach and teacher's work. They sit
// in the left column, so they're laid out for a narrow space.
// Two jobs, named apart: "Score me" counts you in and the mic marks your run; "Hear it" plays the
// line for you. "Mark it yourself" is the fallback for when the mic can't hear.

import type { ReactNode } from 'react';
import { Check, Headphones, Mic, Repeat, Square, X } from 'lucide-react';
import RunFeedback from '@/components/RunFeedback';
import type { MicStatus } from '@/components/useMicNotes';
import { Button } from '@/components/ui/button';
import { scoreText, type RunScore } from '@/lib/runScore';
import { cn } from '@/lib/utils';

export default function DrillControls({
  bpm,
  target,
  feel,
  status,
  best,
  streak,
  run,
  score,
  onScore,
  onHear,
  hearing,
  loop,
  onLoop,
  onClean,
  onMissed,
  disabled = false,
}: {
  bpm: number;
  target: number;
  feel: string;
  status?: string; // e.g. "learned", next to the target
  best?: ReactNode;
  streak: number;
  run: { running: boolean; stop: () => void; mic: { status: MicStatus; level: number } };
  score: RunScore | null;
  onScore: () => void;
  onHear: () => void;
  hearing: boolean; // the line is playing for you
  loop?: boolean;
  onLoop?: () => void;
  onClean: () => void;
  onMissed: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2 short:md:gap-1">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span className="font-heading text-5xl leading-none font-bold tabular-nums">{bpm}</span>
          <div className="min-w-0">
            <p className="text-sm">
              BPM · target <span className="font-medium tabular-nums">{target}</span>
              {status && <span className="ml-1 text-success">· {status}</span>}
            </p>
            <small className="block">
              {feel}
              {best && <> · {best}</>}
              <span aria-live="polite">{streak === 1 && <> · <span>One more clean run steps up</span></>}</span>
            </small>
          </div>
        </div>
        <div className="flex gap-2">
          {run.running ? (
            <Button size="lg" onClick={run.stop} className="grow px-3">
              <Square aria-hidden />
              Stop
            </Button>
          ) : (
            <Button size="lg" onClick={onScore} disabled={disabled} className="grow px-3">
              <Mic aria-hidden />
              Score me
            </Button>
          )}
          {hearing ? (
            <Button variant="secondary" size="lg" onClick={run.stop} className="grow px-3">
              <Square aria-hidden />
              Stop
            </Button>
          ) : (
            <Button variant="secondary" size="lg" onClick={onHear} disabled={run.running} className="grow px-3">
              <Headphones aria-hidden />
              Hear it
            </Button>
          )}
          {onLoop && (
            <Button
              variant={loop ? 'secondary' : 'ghost'}
              size="icon-lg"
              aria-label="Loop"
              title="Loop"
              aria-pressed={loop}
              onClick={onLoop}
              className={cn(!loop && 'text-muted-foreground')}
            >
              <Repeat aria-hidden />
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <RunFeedback
          running={run.running}
          mic={run.mic}
          result={score && { clean: score.clean, text: `${scoreText(score)}${!score.played ? '' : score.clean ? ' · clean' : ' · counted as a miss'}` }}
          prompt="Listening… play the line after the count-in."
          fallback="Mark it yourself."
        />
        {/* For when the mic can't hear you */}
        <div role="group" aria-label="Mark it yourself" className="-mr-2.5 flex items-center">
          <small className="mr-auto" aria-hidden>
            Mark it yourself
          </small>
          <Button variant="ghost" size="sm" onClick={onClean} disabled={disabled || run.running} aria-keyshortcuts="Space" className="px-2 pointer-coarse:h-11">
            <Check aria-hidden />
            Clean
          </Button>
          <Button variant="ghost" size="sm" onClick={onMissed} disabled={disabled || run.running} className="px-2 pointer-coarse:h-11">
            <X aria-hidden />
            Missed
          </Button>
        </div>
      </div>
    </div>
  );
}
