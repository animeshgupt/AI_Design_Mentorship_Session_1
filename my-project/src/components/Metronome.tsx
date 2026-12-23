'use client';

import { useEffect, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import PracticeModule from '@/components/PracticeModule';

const MIN_BPM = 40;
const MAX_BPM = 240;
export const DEFAULT_BPM = 100;
const SCHEDULE_AHEAD_SECONDS = 0.1;
const LOOKAHEAD_MS = 25;
const CLICK_DURATION = 0.05;

// Clicks per beat for each Notion "Subdivision" option. Subdivisions are heard, not shown.
const SUBDIVISION_CLICKS: Record<string, number> = {
  None: 1,
  Eighths: 2,
  Triplets: 3,
  Sixteenths: 4,
};

// Pitch + volume per click type: the downbeat stands out, subdivisions sit underneath.
const CLICK_SOUND = {
  downbeat: { freq: 1500, gain: 1 },
  beat: { freq: 1000, gain: 0.8 },
  subdivision: { freq: 800, gain: 0.3 },
};

// "6/8" → 6. BPM counts the bottom-number note, so the top number is the beats per bar.
function beatsPerBar(timeSignature?: string): number {
  const top = Number(timeSignature?.split('/')[0]);
  return Number.isInteger(top) && top > 0 ? top : 4;
}

export default function Metronome({
  initialBpm,
  sharedBpm,
  timeSignature,
  subdivision,
  onBpmChange,
  className,
}: {
  initialBpm?: number | null;
  sharedBpm?: number; // the drill on screen has a tempo: show and click that one (onBpmChange sets it)
  timeSignature?: string;
  subdivision?: string;
  onBpmChange?: (bpm: number) => void;
  className?: string;
}) {
  const beats = beatsPerBar(timeSignature);
  const clicksPerBeat = SUBDIVISION_CLICKS[subdivision ?? ''] ?? 1;
  const signatureLabel = timeSignature || '4/4';

  const [ownBpm, setBpm] = useState(() =>
    Math.min(MAX_BPM, Math.max(MIN_BPM, initialBpm || DEFAULT_BPM))
  );
  const bpm = sharedBpm ?? ownBpm;
  const [running, setRunning] = useState(false);
  const [activeBeat, setActiveBeat] = useState(-1);

  const bpmRef = useRef(bpm);
  const runningRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const nextNoteTimeRef = useRef(0);
  const clickIndexRef = useRef(0); // position within the bar, counted in subdivision clicks
  const schedulerIdRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    bpmRef.current = bpm;
  }, [bpm]);

  function changeBpm(delta: number) {
    const next = Math.min(MAX_BPM, Math.max(MIN_BPM, bpm + delta));
    setBpm(next);
    onBpmChange?.(next);
  }

  // Light up the beat when its click actually sounds, not when it's scheduled ahead of time.
  function showBeat(beat: number, delayMs: number) {
    setTimeout(() => {
      if (runningRef.current) setActiveBeat(beat);
    }, Math.max(0, delayMs));
  }

  function scheduleClick(time: number, kind: keyof typeof CLICK_SOUND) {
    const ctx = audioCtxRef.current!;
    const { freq, gain: peak } = CLICK_SOUND[kind];
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak, time + 0.001);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + CLICK_DURATION);
    osc.connect(gain).connect(ctx.destination);
    osc.start(time);
    osc.stop(time + CLICK_DURATION);
  }

  function scheduler() {
    const ctx = audioCtxRef.current!;
    const clicksPerBar = beats * clicksPerBeat;
    while (nextNoteTimeRef.current < ctx.currentTime + SCHEDULE_AHEAD_SECONDS) {
      const index = clickIndexRef.current;
      const time = nextNoteTimeRef.current;

      if (index % clicksPerBeat === 0) {
        const beat = index / clicksPerBeat;
        scheduleClick(time, beat === 0 ? 'downbeat' : 'beat');
        showBeat(beat, (time - ctx.currentTime) * 1000);
      } else {
        scheduleClick(time, 'subdivision');
      }

      clickIndexRef.current = (index + 1) % clicksPerBar;
      nextNoteTimeRef.current += 60 / bpmRef.current / clicksPerBeat;
    }
  }

  function start() {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioContext();
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume();
    }
    clickIndexRef.current = 0;
    nextNoteTimeRef.current = audioCtxRef.current.currentTime + 0.05;
    runningRef.current = true;
    schedulerIdRef.current = setInterval(scheduler, LOOKAHEAD_MS);
    setRunning(true);
  }

  function stop() {
    if (schedulerIdRef.current) clearInterval(schedulerIdRef.current);
    schedulerIdRef.current = null;
    runningRef.current = false;
    setRunning(false);
    setActiveBeat(-1);
  }

  useEffect(() => {
    return () => {
      runningRef.current = false;
      if (schedulerIdRef.current) clearInterval(schedulerIdRef.current);
      audioCtxRef.current?.close();
    };
  }, []);

  return (
    <PracticeModule
      label={`Metronome · ${signatureLabel}${clicksPerBeat > 1 ? ` · ${subdivision}` : ''}`}
      aside={
        // One indicator per beat — beat 1 larger to mark the bar
        <div className="flex items-center gap-1" aria-hidden="true">
          {Array.from({ length: beats }, (_, i) => (
            <span
              key={i}
              className={cn(
                'rounded-full transition-transform duration-75',
                i === 0 ? 'size-2' : 'size-1.5',
                activeBeat === i ? 'scale-150 bg-primary' : 'bg-muted-foreground/30'
              )}
            />
          ))}
        </div>
      }
      running={running}
      onToggle={() => (running ? stop() : start())}
      startLabel="Start metronome"
      stopLabel="Stop metronome"
      className={className}
    >
      {/* Tempo stepper — segmented control: wrapper shapes the corners, inner buttons stay square */}
      <div className="flex w-fit items-center overflow-hidden rounded-control sm:border sm:border-input">
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Decrease tempo"
          disabled={bpm <= MIN_BPM}
          onClick={() => changeBpm(-4)}
          className="rounded-none max-sm:h-11 pointer-coarse:w-9 sm:pointer-coarse:h-9"
        >
          <Minus />
        </Button>
        <span className="w-12 text-center text-xl leading-tight font-semibold tabular-nums text-foreground sm:w-24 sm:text-2xl">
          {bpm} <span className="text-xs leading-tight font-normal text-muted-foreground max-sm:block">BPM</span>
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Increase tempo"
          disabled={bpm >= MAX_BPM}
          onClick={() => changeBpm(4)}
          className="rounded-none max-sm:h-11 pointer-coarse:w-9 sm:pointer-coarse:h-9"
        >
          <Plus />
        </Button>
      </div>
    </PracticeModule>
  );
}
