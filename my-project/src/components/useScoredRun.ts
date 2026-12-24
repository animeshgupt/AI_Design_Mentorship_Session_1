'use client';

// One run with the mic: count-in clicks, then the click carries on while you play and every note
// heard is kept with its time. When it ends, `onEnd` gets the notes to score. The mic is asked
// for on the first run and then kept while the card is open.

import { useCallback, useRef, useState } from 'react';
import { useMicNotes } from '@/components/useMicNotes';
import type { usePatternAudio } from '@/components/usePatternAudio';
import type { HeardNote } from '@/lib/runScore';

export function useScoredRun(audio: ReturnType<typeof usePatternAudio>) {
  const [micOn, setMicOn] = useState(false);
  const [running, setRunning] = useState(false);
  const heard = useRef<HeardNote[]>([]);
  const [shown, setShown] = useState<HeardNote[]>([]); // the same notes, to draw as they come in
  const startedAt = useRef(0); // performance.now() of the first beat after the count-in
  const mic = useMicNotes(
    useCallback((midi: number) => {
      const at = (performance.now() - startedAt.current) / 1000;
      if (at <= -0.3) return; // the count-in doesn't count
      heard.current = [...heard.current, { midi, at }];
      setShown(heard.current);
    }, []),
    { enabled: micOn, paused: !running }
  );

  function start(run: { bpm: number; beats: number; beatsPerBar?: number; onEnd: (heard: HeardNote[]) => void }) {
    setMicOn(true);
    heard.current = [];
    setShown([]);
    setRunning(true);
    startedAt.current = audio.countIn(
      run.bpm,
      run.beats,
      () => {
        setRunning(false);
        run.onEnd(heard.current);
      },
      run.beatsPerBar
    );
  }
  function stop() {
    audio.stop();
    setRunning(false);
  }
  /** Seconds since the first beat; negative during the count-in. */
  const elapsed = useCallback(() => (performance.now() - startedAt.current) / 1000, []);

  return { start, stop, running, mic, elapsed, heard: shown };
}
