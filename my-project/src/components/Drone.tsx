'use client';

// A drone to improvise over: the key's root and fifth, soft and steady, at CONCERT pitch (so it
// matches your horn when you play in the written key the card names).

import { useEffect, useRef, useState } from 'react';
import { AudioLines, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function rootMidi(concertKey: string): number {
  const m = /^([A-G])(#|b)?$/.exec(concertKey);
  const pc = m ? (PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12 : 0;
  return 36 + pc; // C2 up to B2: low, under the horn
}

export default function Drone({ concertKey, main = true }: { concertKey: string; main?: boolean }) {
  const ctxRef = useRef<AudioContext | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const [on, setOn] = useState(false);

  function stop() {
    stopRef.current?.();
    stopRef.current = null;
    setOn(false);
  }

  function start() {
    const ctx = (ctxRef.current ??= new AudioContext());
    void ctx.resume();
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, ctx.currentTime);
    out.gain.linearRampToValueAtTime(0.18, ctx.currentTime + 1.2);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 900;
    tone.connect(out).connect(ctx.destination);
    const root = rootMidi(concertKey);
    const oscs = [
      [root, 'sawtooth', 0.35],
      [root + 12, 'triangle', 0.5],
      [root + 19, 'triangle', 0.25], // the fifth, an octave up
    ].map(([m, type, level]) => {
      const o = ctx.createOscillator();
      o.type = type as OscillatorType;
      o.frequency.value = 440 * 2 ** (((m as number) - 69) / 12);
      const g = ctx.createGain();
      g.gain.value = level as number;
      o.connect(g).connect(tone);
      o.start();
      return o;
    });
    stopRef.current = () => {
      const t = ctx.currentTime;
      out.gain.cancelScheduledValues(t);
      out.gain.setValueAtTime(out.gain.value, t);
      out.gain.linearRampToValueAtTime(0, t + 0.4);
      oscs.forEach(o => o.stop(t + 0.45));
    };
    setOn(true);
  }

  useEffect(
    () => () => {
      stopRef.current?.();
      void ctxRef.current?.close();
    },
    []
  );

  return on ? (
    <Button variant="outline" onClick={stop}>
      <Square aria-hidden />
      Stop drone
    </Button>
  ) : (
    <Button variant={main ? 'default' : 'outline'} onClick={start}>
      <AudioLines aria-hidden />
      Start drone
    </Button>
  );
}
