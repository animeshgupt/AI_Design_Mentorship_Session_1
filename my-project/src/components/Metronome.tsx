'use client';

import { useEffect, useRef, useState } from 'react';
import { Minus, Plus, Play, Pause } from 'lucide-react';
import { Button } from '@/components/ui/button';

const MIN_BPM = 40;
const MAX_BPM = 240;
const SCHEDULE_AHEAD_SECONDS = 0.1;
const LOOKAHEAD_MS = 25;
const CLICK_DURATION = 0.05;

export default function Metronome() {
  const [bpm, setBpm] = useState(100);
  const [running, setRunning] = useState(false);
  const [pulse, setPulse] = useState(false);

  const bpmRef = useRef(bpm);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const nextNoteTimeRef = useRef(0);
  const schedulerIdRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pulseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    bpmRef.current = bpm;
  }, [bpm]);

  function flashPulse(delayMs: number) {
    setTimeout(() => {
      setPulse(true);
      if (pulseTimeoutRef.current) clearTimeout(pulseTimeoutRef.current);
      pulseTimeoutRef.current = setTimeout(() => setPulse(false), 100);
    }, Math.max(0, delayMs));
  }

  function scheduleClick(time: number) {
    const ctx = audioCtxRef.current!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 1000;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(1, time + 0.001);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + CLICK_DURATION);
    osc.connect(gain).connect(ctx.destination);
    osc.start(time);
    osc.stop(time + CLICK_DURATION);

    flashPulse((time - ctx.currentTime) * 1000);
  }

  function scheduler() {
    const ctx = audioCtxRef.current!;
    while (nextNoteTimeRef.current < ctx.currentTime + SCHEDULE_AHEAD_SECONDS) {
      scheduleClick(nextNoteTimeRef.current);
      nextNoteTimeRef.current += 60 / bpmRef.current;
    }
  }

  function start() {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioContext();
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume();
    }
    nextNoteTimeRef.current = audioCtxRef.current.currentTime + 0.05;
    schedulerIdRef.current = setInterval(scheduler, LOOKAHEAD_MS);
    setRunning(true);
  }

  function stop() {
    if (schedulerIdRef.current) clearInterval(schedulerIdRef.current);
    schedulerIdRef.current = null;
    setRunning(false);
    setPulse(false);
  }

  useEffect(() => {
    return () => {
      if (schedulerIdRef.current) clearInterval(schedulerIdRef.current);
      if (pulseTimeoutRef.current) clearTimeout(pulseTimeoutRef.current);
      audioCtxRef.current?.close();
    };
  }, []);

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-md border border-border bg-background p-3">
      <div className="flex items-center gap-3">
        <span
          className={`size-3 rounded-full transition-transform duration-100 ${
            pulse ? 'scale-125 bg-primary' : 'scale-100 bg-muted'
          }`}
        />
        <div className="flex items-center overflow-hidden rounded-md border border-input">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Decrease tempo"
            disabled={bpm <= MIN_BPM}
            onClick={() => setBpm(b => Math.max(MIN_BPM, b - 4))}
            className="rounded-none"
          >
            <Minus />
          </Button>
          <span className="w-16 text-center text-xs font-medium tabular-nums text-foreground">
            {bpm} BPM
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Increase tempo"
            disabled={bpm >= MAX_BPM}
            onClick={() => setBpm(b => Math.min(MAX_BPM, b + 4))}
            className="rounded-none"
          >
            <Plus />
          </Button>
        </div>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={running ? 'Stop metronome' : 'Start metronome'}
          onClick={() => (running ? stop() : start())}
          className="rounded-md"
        >
          {running ? <Pause /> : <Play />}
        </Button>
      </div>
    </div>
  );
}
