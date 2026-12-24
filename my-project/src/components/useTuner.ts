'use client';

// The tuner behind both the note in the practice bar and the large dial on warm-ups: one switch,
// remembered on this device, so turning either on or off does the same to the other.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useMicFrames, type MicStatus } from '@/components/useMicNotes';
import { detectPitch, refinePitch } from '@/lib/pitch';
import { Tuner, type Reading } from '@/lib/tuner';

const PREF = 'blue-bridge:tuner'; // once turned on, it starts with every session
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const isOn = () => localStorage.getItem(PREF) === '1';

function setTuner(on: boolean) {
  localStorage.setItem(PREF, on ? '1' : '0');
  for (const l of listeners) l();
}

export function useTuner(): { on: boolean; setOn: (on: boolean) => void; status: MicStatus; reading: Reading | null } {
  const on = useSyncExternalStore(subscribe, isOn, () => false);
  const [reading, setReading] = useState<Reading | null>(null);
  const tuner = useRef(new Tuner());
  useEffect(() => {
    tuner.current = new Tuner(); // the last note doesn't come back when it's turned on again
  }, [on]);
  const status = useMicFrames(
    (buf, rate) => {
      // Quieter than the quiz listens for: long tones start at pp
      const hz = detectPitch(buf, rate, { minRms: 0.003, clarity: 0.85 });
      setReading(tuner.current.push(hz && refinePitch(buf, rate, hz), performance.now()));
    },
    on,
    4096
  );
  return { on, setOn: setTuner, status, reading: status === 'on' ? reading : null };
}
