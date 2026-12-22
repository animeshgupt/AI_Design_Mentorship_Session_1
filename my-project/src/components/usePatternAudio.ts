'use client';

// The sound for a scored run (pattern coach, teacher's work, tune steps): the line on alto sax
// samples, and count-in clicks to play along with.

import { useCallback, useEffect, useRef, useState } from 'react';
import { loadSax, playSaxNote } from '@/lib/saxSampler';

// ─── Playback: alto sax samples and a click, scheduled with Web Audio ─────────────

/** `samples: false` for clicks only: the sax samples aren't fetched. */
export function usePatternAudio({ samples = true } = {}) {
  const ctxRef = useRef<AudioContext | null>(null);
  const nodes = useRef<AudioScheduledSourceNode[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [playing, setPlaying] = useState(false);

  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    for (const n of nodes.current) {
      try {
        n.stop();
      } catch {
        /* already stopped */
      }
    }
    nodes.current = [];
    setPlaying(false);
  }, []);

  useEffect(() => {
    // Fetch the samples as soon as the coach opens, so the first Hear it is the sax
    if (samples) void loadSax((ctxRef.current ??= new AudioContext()));
    return () => {
      stop();
      void ctxRef.current?.close();
      ctxRef.current = null;
    };
  }, [stop, samples]);

  const play = useCallback(
    (midi: number[], bpm: number, feel: 'eighths' | 'quarters', loop: boolean) => {
      stop();
      const ctx = (ctxRef.current ??= new AudioContext());
      void ctx.resume();
      const beat = 60 / bpm;
      const step = feel === 'eighths' ? beat / 2 : beat;
      const out = ctx.createGain();
      out.gain.value = 0.8;
      out.connect(ctx.destination);

      const schedule = (t0: number) => {
        midi.forEach((m, i) => {
          const t = t0 + i * step;
          // Slightly detached, like tonguing each note
          nodes.current.push(playSaxNote(ctx, out, m, t, step * 0.92));
        });
        // Click on every beat, accent on the bar
        const beats = Math.ceil((midi.length * step) / beat);
        for (let b = 0; b < beats; b++) {
          const t = t0 + b * beat;
          const o = ctx.createOscillator();
          o.frequency.value = b % 4 === 0 ? 1500 : 1000;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.25, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
          o.connect(g).connect(ctx.destination);
          o.start(t);
          o.stop(t + 0.05);
          nodes.current.push(o);
        }
        return beats * beat;
      };

      setPlaying(true);
      let t0 = ctx.currentTime + 0.1;
      const run = () => {
        const length = schedule(t0);
        t0 += length;
        timer.current = setTimeout(
          () => {
            if (loop) {
              nodes.current = [];
              run();
            } else setPlaying(false);
          },
          (t0 - ctx.currentTime - 0.15) * 1000
        );
      };
      run();
    },
    [stop]
  );

  /**
   * Clicks only, for you to play along: a bar of count-in, then `beats` more. Calls `onEnd` after
   * the last one. Returns when the first beat after the count-in sounds, in performance.now() ms.
   */
  const countIn = useCallback(
    (bpm: number, beats: number, onEnd: () => void, beatsPerBar = 4): number => {
      stop();
      const ctx = (ctxRef.current ??= new AudioContext());
      void ctx.resume();
      const beat = 60 / bpm;
      const t0 = ctx.currentTime + 0.15;
      const countIn = beatsPerBar < 3 ? beatsPerBar * 2 : beatsPerBar; // a bar (two short ones)
      const all = countIn + beats;
      for (let b = 0; b < all; b++) {
        const t = t0 + b * beat;
        const o = ctx.createOscillator();
        // The count-in is higher, so you hear where the line starts
        o.frequency.value = b < countIn ? 1800 : (b - countIn) % beatsPerBar === 0 ? 1500 : 1000;
        const g = ctx.createGain();
        g.gain.setValueAtTime(b < countIn ? 0.3 : 0.18, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
        o.connect(g).connect(ctx.destination);
        o.start(t);
        o.stop(t + 0.05);
        nodes.current.push(o);
      }
      setPlaying(true);
      const first = performance.now() + (t0 + countIn * beat - ctx.currentTime) * 1000;
      timer.current = setTimeout(
        () => {
          nodes.current = [];
          setPlaying(false);
          onEnd();
        },
        (t0 + all * beat - ctx.currentTime) * 1000 + 300
      );
      return first;
    },
    [stop]
  );

  return { play, countIn, stop, playing };
}
