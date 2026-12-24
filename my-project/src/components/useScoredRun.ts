'use client';

// One run with the mic: count-in clicks, then the click carries on while you play and every note
// heard is kept with its time. When it ends, `onEnd` gets the notes to score. The mic is asked
// for on the first run and then kept while the card is open; the count-in waits until it's there.
// Everything (the clicks, what's drawn, the notes' times) reads one clock: the audio's.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useMicNotes } from '@/components/useMicNotes';
import type { usePatternAudio } from '@/components/usePatternAudio';
import { setMicRun } from '@/lib/micRun';
import type { HeardNote } from '@/lib/runScore';

type Run = { bpm: number; beats: number; beatsPerBar?: number; onEnd: (heard: HeardNote[]) => void };

export function useScoredRun(audio: ReturnType<typeof usePatternAudio>) {
  const [micOn, setMicOn] = useState(false);
  const [running, setRunning] = useState(false);
  const heard = useRef<HeardNote[]>([]);
  const [shown, setShown] = useState<HeardNote[]>([]); // the same notes, to draw as they come in
  const waiting = useRef<Run | null>(null); // asked for, not counted in yet
  const { countIn, position, unlock } = audio;
  const mic = useMicNotes(
    useCallback((midi: number) => {
      const at = position();
      if (at <= -0.3) return; // the count-in doesn't count
      heard.current = [...heard.current, { midi, at }];
      setShown(heard.current);
    }, [position]),
    { enabled: micOn, paused: !running }
  );

  const micSettled = mic.status !== 'off' && mic.status !== 'starting';
  useEffect(() => {
    const run = waiting.current;
    if (!running || !micSettled || !run) return;
    waiting.current = null;
    countIn(
      run.bpm,
      run.beats,
      () => {
        setRunning(false);
        run.onEnd(heard.current);
      },
      run.beatsPerBar
    );
  }, [running, micSettled, countIn]);
  useEffect(() => {
    if (!running) return;
    setMicRun(true);
    return () => setMicRun(false);
  }, [running]);

  function start(run: Run) {
    audio.stop();
    unlock();
    setMicOn(true);
    heard.current = [];
    setShown([]);
    waiting.current = run;
    setRunning(true);
  }
  function stop() {
    waiting.current = null;
    audio.stop();
    setRunning(false);
  }
  return { start, stop, running, mic, elapsed: position, heard: shown };
}
