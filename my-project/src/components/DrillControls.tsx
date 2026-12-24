'use client';

// The controls for a line you're learning, shared by the pattern coach and teacher's work. They sit
// in the left column, so they're laid out for a narrow space.
// Two jobs, named apart: "Score me" counts you in and the mic marks your run; "Hear it" plays the
// line for you. Clean and Missed are the fallback for when the mic can't hear: behind "Mark it
// yourself", or already open when there's no mic.

import { useState } from 'react';
import { Check, Headphones, Mic, Repeat, Square, X } from 'lucide-react';
import RunFeedback from '@/components/RunFeedback';
import type { MicStatus } from '@/components/useMicNotes';
import { Button } from '@/components/ui/button';
import { scoreText, type RunScore } from '@/lib/runScore';

// Clean takes the place of the button you pressed (kept outside: runs once per mount)
const focusOnShow = (el: HTMLElement | null) => el?.focus({ preventScroll: true });

export default function DrillControls({
  bpm,
  target,
  feel,
  status,
  newBest,
  streak,
  onDevice = false,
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
  newBest?: number | null; // the tempo of a run that beat your best, until the next one
  streak: number;
  onDevice?: boolean; // progress couldn't be saved to the server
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
  const [byHand, setByHand] = useState(false);
  const noMic = run.mic.status === 'denied' || run.mic.status === 'unsupported';

  return (
    <div className="flex flex-col gap-2 short:md:gap-1">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span className="font-heading text-5xl leading-none font-bold tabular-nums">{bpm}</span>
          <div className="min-w-0">
            <p className="text-sm">
              BPM, target <span className="font-medium tabular-nums">{target}</span>
              {status && <span className="ml-1 text-success">· {status}</span>}
            </p>
            <small className="block">
              {feel}
              {onDevice && ' · saved on this device'}
            </small>
          </div>
        </div>
        <div className="flex gap-2">
          {run.running ? (
            <Button onClick={run.stop} className="grow">
              <Square aria-hidden />
              Stop
            </Button>
          ) : (
            <Button onClick={onScore} disabled={disabled} className="grow">
              <Mic aria-hidden />
              Score me
            </Button>
          )}
          {hearing ? (
            <Button variant="outline" onClick={run.stop} className="grow">
              <Square aria-hidden />
              Stop
            </Button>
          ) : (
            <Button variant="outline" onClick={onHear} disabled={run.running} className="grow">
              <Headphones aria-hidden />
              Hear it
            </Button>
          )}
          {onLoop && (
            <Button
              variant="outline"
              size="icon"
              aria-label="Loop"
              title="Loop"
              aria-pressed={loop}
              onClick={onLoop}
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
        <div aria-live="polite" className="text-sm">
          {!!newBest && !run.running && <p className="font-medium text-success">New best: {newBest} BPM</p>}
          {streak === 1 && !run.running && <p>One more clean run steps up</p>}
        </div>
        {/* For when the mic can't hear you */}
        {byHand || noMic ? (
          <div role="group" aria-label="Mark it yourself" className="-ml-3 flex items-center">
            <Button ref={byHand ? focusOnShow : undefined} variant="ghost" size="sm" onClick={onClean} disabled={disabled || run.running} aria-keyshortcuts="Space">
              <Check aria-hidden />
              Clean
            </Button>
            <Button variant="ghost" size="sm" onClick={onMissed} disabled={disabled || run.running}>
              <X aria-hidden />
              Missed
            </Button>
          </div>
        ) : (
          <Button variant="ghost" size="sm" className="-ml-3 self-start" onClick={() => setByHand(true)} disabled={disabled || run.running}>
            Mark it yourself
          </Button>
        )}
      </div>
    </div>
  );
}
