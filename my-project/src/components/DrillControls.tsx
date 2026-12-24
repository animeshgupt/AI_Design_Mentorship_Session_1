'use client';

// The controls for a line you're learning, shared by the pattern coach and teacher's work.
// "Score me" (left column) counts you in, shows what the mic hears and marks your run. "Hear it" plays the
// line for you, so it sits with the notes, at their top right (HearIt).
// After a run the mic couldn't score, or scored as a miss, you can say how it went yourself.

import { Check, Headphones, Mic, Repeat, Square, X } from 'lucide-react';
import RunFeedback from '@/components/RunFeedback';
import RunView, { type RunLine } from '@/components/RunView';
import type { useScoredRun } from '@/components/useScoredRun';
import { Button } from '@/components/ui/button';
import { scoreText, type RunScore } from '@/lib/runScore';

/** Your own word on the last run, when the mic's was wrong or missing. */
export type Marked = 'clean' | 'missed' | null;

/** Whether the last run can be marked by hand: not when the mic already called it clean. */
export const canMark = (score: RunScore | null, marked: Marked) => !!score && !score.clean && !marked;

export default function DrillControls({
  bpm,
  target,
  feel,
  status,
  newBest,
  streak,
  onDevice = false,
  run,
  line,
  score,
  scoredBpm,
  marked,
  onScore,
  onMark,
  disabled = false,
}: {
  bpm: number;
  target: number;
  feel: string;
  status?: string; // e.g. "learned", next to the target
  newBest?: number | null; // the tempo of a run that beat your best, until the next one
  streak: number;
  onDevice?: boolean; // progress couldn't be saved to the server
  run: ReturnType<typeof useScoredRun>;
  line: RunLine;
  score: RunScore | null;
  scoredBpm: number; // the tempo of the run on screen (the drill's own may have stepped since)
  marked: Marked;
  onScore: () => void;
  onMark: (clean: boolean) => void;
  disabled?: boolean;
}) {
  const noMic = run.mic.status === 'denied' || run.mic.status === 'unsupported';
  const verdict = marked ? (marked === 'clean' ? 'counted as clean' : 'counted as a miss') : score?.clean ? 'clean' : 'counted as a miss';
  const result = !score
    ? null
    : { clean: marked ? marked === 'clean' : score.clean, text: !score.played && !marked ? scoreText(score) : `${score.played ? `${scoreText(score)} · ` : ''}${score.played ? verdict : verdict[0].toUpperCase() + verdict.slice(1)}` };

  return (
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
      {run.running ? (
        <Button onClick={run.stop} className="w-full">
          <Square aria-hidden />
          Stop
        </Button>
      ) : (
        <Button onClick={onScore} disabled={disabled} className="w-full">
          <Mic aria-hidden />
          Score me
        </Button>
      )}

      {!noMic && (run.running || score?.played) && <RunView key={run.running ? 'live' : 'done'} run={run} line={line} bpm={scoredBpm} />}
      <RunFeedback
        running={run.running}
        mic={run.mic}
        result={result}
        prompt="Listening… play after the count-in."
        fallback="Play along, then say how it went."
        meter={false}
      />
      <div aria-live="polite" className="text-sm empty:hidden">
        {!!newBest && !run.running && <p className="font-medium text-success">New best: {newBest} BPM</p>}
        {streak === 1 && !run.running && <p>One more clean run steps up</p>}
      </div>
      {!run.running && canMark(score, marked) && (
        <div role="group" aria-label={score!.played ? 'Mic got it wrong?' : 'How did it go?'} className="flex flex-wrap items-center gap-2">
          <p className="mr-auto text-sm">{score!.played ? 'Mic got it wrong?' : 'How did it go?'}</p>
          <Button variant="outline" size="sm" onClick={() => onMark(true)} disabled={disabled} aria-keyshortcuts="Space">
            <Check aria-hidden />
            {score!.played ? 'Count as clean' : 'Clean'}
          </Button>
          {!score!.played && (
            <Button variant="outline" size="sm" onClick={() => onMark(false)} disabled={disabled}>
              <X aria-hidden />
              Missed
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** The line played for you, once or round and round. */
export function HearIt({
  hearing,
  onHear,
  onStop,
  disabled,
  loop,
  onLoop,
}: {
  hearing: boolean;
  onHear: () => void;
  onStop: () => void;
  disabled?: boolean;
  loop?: boolean;
  onLoop?: () => void;
}) {
  return (
    <div className="ml-auto flex gap-1">
      <Button variant="outline" size="sm" onClick={hearing ? onStop : onHear} disabled={disabled}>
        {hearing ? <Square aria-hidden /> : <Headphones aria-hidden />}
        {hearing ? 'Stop' : 'Hear it'}
      </Button>
      {onLoop && (
        <Button variant="outline" size="icon-sm" aria-label="Loop" title="Loop" aria-pressed={loop} onClick={onLoop}>
          <Repeat aria-hidden />
        </Button>
      )}
    </div>
  );
}
