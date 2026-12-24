'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Stepper } from '@/components/ui/stepper';
import { micRunOn, onMicRun } from '@/lib/micRun';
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

  // A scored run has its own click: stay quiet, and keep the tempo as it is, until it's over
  const held = useSyncExternalStore(onMicRun, micRunOn, () => false);
  const stopRef = useRef(stop);
  useEffect(() => {
    stopRef.current = stop;
  });
  useEffect(() => onMicRun(() => micRunOn() && stopRef.current()), []);

  // The line below shows the beats, so 4/4 goes without saying; anything else is named
  const feel = [signatureLabel !== '4/4' && signatureLabel, clicksPerBeat > 1 && subdivision].filter(Boolean).join(' · ');

  return (
    <PracticeModule
      label={`Metronome, ${signatureLabel}`}
      running={running}
      onToggle={() => (running ? stop() : start())}
      disabled={held}
      startLabel="Start metronome"
      stopLabel="Stop metronome"
      className={className}
      track={
        // One segment per beat, lit as it sounds. Beat 1 is darker at rest and taller when lit.
        <div className="flex h-1.5 gap-1" aria-hidden="true">
          {Array.from({ length: beats }, (_, i) => (
            <span
              key={i}
              data-beat={activeBeat === i ? 'on' : undefined}
              className={cn(
                'flex-1 rounded-full transition duration-75',
                activeBeat === i ? cn('bg-primary', i === 0 && 'scale-y-200') : i === 0 ? 'bg-foreground/35' : 'bg-foreground/15'
              )}
            />
          ))}
        </div>
      }
    >
      <Stepper
        plain
        less="Decrease tempo"
        more="Increase tempo"
        lessDisabled={held || bpm <= MIN_BPM}
        moreDisabled={held || bpm >= MAX_BPM}
        onLess={() => changeBpm(-4)}
        onMore={() => changeBpm(4)}
      >
        <span className="flex flex-col items-center sm:min-w-32 sm:flex-row sm:items-baseline sm:justify-center sm:gap-1.5">
          <span className="min-w-12 text-center text-2xl leading-none font-semibold whitespace-nowrap tabular-nums text-foreground sm:min-w-0 sm:text-4xl sm:leading-none">
            {bpm}<span className="sr-only"> BPM</span>
          </span>
          <span className="text-xs leading-tight whitespace-nowrap text-muted-foreground" aria-hidden="true">
            {feel || 'BPM'}
          </span>
        </span>
      </Stepper>
    </PracticeModule>
  );
}
