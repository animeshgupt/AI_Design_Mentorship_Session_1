'use client';

// The sound for a scored run (pattern coach, teacher's work, tune steps): the line on sax
// samples, and count-in clicks to play along with.

import { useCallback, useEffect, useRef, useState } from 'react';
import { loadSax, playSaxNote } from '@/lib/saxSampler';

// ─── Playback: sax samples and a click, scheduled with Web Audio ─────────────

/** A line with a rhythm of its own: when each note starts and how long it lasts, in beats, and the whole length. */
export type Rhythm = { notes: { at: number; beats: number }[]; beats: number };

/** `samples: false` for clicks only: the sax samples aren't fetched. */
export function usePatternAudio({ samples = true } = {}) {
  const ctxRef = useRef<AudioContext | null>(null);
  const nodes = useRef<AudioScheduledSourceNode[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [playing, setPlaying] = useState(false);
  const firstBeat = useRef<number | null>(null); // of a counted-in run, on the audio clock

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
    firstBeat.current = null;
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
    (midi: number[], bpm: number, feel: 'eighths' | 'quarters', loop: boolean, rhythm?: Rhythm) => {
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
          const own = rhythm?.notes[i]; // else every note is as long as the next
          const t = t0 + (own ? own.at * beat : i * step);
          // Slightly detached, like tonguing each note
          nodes.current.push(playSaxNote(ctx, out, m, t, (own ? own.beats * beat : step) * 0.92));
        });
        // Click on every beat, accent on the bar
        const beats = rhythm?.beats ?? Math.ceil((midi.length * step) / beat);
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
   * the last one. The clicks are set once, on the audio clock, so the tempo can't drift.
   */
  const countIn = useCallback(
    (bpm: number, beats: number, onEnd: () => void, beatsPerBar = 4) => {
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
      firstBeat.current = t0 + countIn * beat;
      const end = t0 + all * beat + 0.3;
      // The audio clock can start late (the mic opening holds it up), so check it rather than trust the wait
      const finish = () => {
        const left = end - ctx.currentTime;
        if (left > 0.02) {
          timer.current = setTimeout(finish, Math.max(50, left * 1000));
          return;
        }
        nodes.current = [];
        setPlaying(false);
        onEnd();
      };
      finish();
    },
    [stop]
  );

  /** Seconds since a counted-in run's first beat, as you hear it; negative during the count-in. */
  const position = useCallback(() => {
    const ctx = ctxRef.current;
    if (!ctx || firstBeat.current === null) return -Infinity;
    return ctx.currentTime - (ctx.outputLatency || 0) - firstBeat.current;
  }, []);

  /** Call from the tap: a browser only lets sound start from one, and the run may wait for the mic. */
  const unlock = useCallback(() => {
    void (ctxRef.current ??= new AudioContext()).resume();
  }, []);

  return { play, countIn, position, unlock, stop, playing };
}
