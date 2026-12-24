'use client';

// The tuner on long tones: the written note you're holding, large, under a dial whose needle leans
// left when you're flat and right when you're sharp. Read from the stand, so colour, needle and words
// all say the same thing.

import { useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useMicFrames } from '@/components/useMicNotes';
import { detectPitch, refinePitch } from '@/lib/pitch';
import { DIAL, IN_TUNE, isInTune, Tuner as TunerReading, tuningText, type Reading } from '@/lib/tuner';
import { cn } from '@/lib/utils';

const PREF = 'blue-bridge:tuner'; // on this device: once turned on, it starts with every long tone

// The dial: 50 cents flat to 50 sharp over 120 degrees
const CX = 200;
const CY = 206;
const R = 170;
const angle = (cents: number) => (Math.max(-DIAL, Math.min(DIAL, cents)) / DIAL) * 60;
const point = (cents: number, r: number) => {
  const a = (angle(cents) * Math.PI) / 180;
  return `${(CX + r * Math.sin(a)).toFixed(2)} ${(CY - r * Math.cos(a)).toFixed(2)}`;
};
const arc = (from: number, to: number) => `M ${point(from, R)} A ${R} ${R} 0 0 1 ${point(to, R)}`;
const TICKS = [-50, -40, -30, -20, -10, 0, 10, 20, 30, 40, 50];

export default function Tuner() {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && localStorage.getItem(PREF) === '1');
  const [reading, setReading] = useState<Reading | null>(null);
  const tuner = useRef(new TunerReading());
  const status = useMicFrames(
    (buf, rate) => {
      // Quieter than the quiz listens for: long tones start at pp
      const hz = detectPitch(buf, rate, { minRms: 0.003, clarity: 0.85 });
      setReading(tuner.current.push(hz && refinePitch(buf, rate, hz), performance.now()));
    },
    on,
    4096
  );

  function toggle(next: boolean) {
    setOn(next);
    setReading(null);
    tuner.current = new TunerReading();
    localStorage.setItem(PREF, next ? '1' : '0');
  }

  const noMic = status === 'denied' || status === 'unsupported';
  const shown = status === 'on' ? reading : null;
  const good = !!shown && isInTune(shown);

  return (
    <section aria-label="Tuner" className="mx-auto flex w-full max-w-60 flex-col items-center gap-2 sm:max-w-sm">
      <div className="relative w-full">
        <svg
          viewBox="0 0 400 236"
          className="w-full"
          role="meter"
          aria-label="Tuning"
          aria-valuemin={-50}
          aria-valuemax={50}
          aria-valuenow={shown ? Math.round(shown.cents) : 0}
          aria-valuetext={shown ? `${shown.note}, ${tuningText(shown)}` : 'No note'}
        >
          <g fill="none" strokeWidth={10} strokeLinecap="round">
            <path d={arc(-DIAL, DIAL)} className="stroke-muted" />
            <path d={arc(-IN_TUNE, IN_TUNE)} strokeLinecap="butt" className={cn('stroke-success transition-opacity', !good && 'opacity-40')} />
          </g>
          {TICKS.map(c => (
            <path key={c} d={`M ${point(c, R - 12)} L ${point(c, R - (c === 0 ? 24 : 18))}`} strokeWidth={2} className="stroke-muted-foreground/50" />
          ))}
          {/* In dial units: the dial is smaller on a phone, so its labels are drawn larger to stay 14px */}
          <g className="fill-muted-foreground text-[24px] sm:text-[17px]" fontWeight={500} textAnchor="middle">
            <text x={48} y={158}>Flat</text>
            <text x={352} y={158}>Sharp</text>
          </g>
          {shown && (
            <>
              <path
                d={`M ${CX} ${CY - R + 26} V ${CY - R - 14}`}
                transform={`rotate(${angle(shown.cents).toFixed(2)} ${CX} ${CY})`}
                strokeWidth={9}
                strokeLinecap="round"
                className={good ? 'stroke-success' : 'stroke-warning'}
              />
              <text x={CX} y={174} fontSize={104} fontWeight={700} textAnchor="middle" className="fill-foreground">
                {shown.note}
              </text>
              <text x={CX} y={218} fontSize={24} fontWeight={600} textAnchor="middle" className={good ? 'fill-success' : 'fill-warning'}>
                {tuningText(shown)}
              </text>
            </>
          )}
        </svg>
        {!shown && (
          <div className="absolute inset-x-0 top-1/2 flex justify-center">
            {!on ? (
              <Button onClick={() => toggle(true)}>
                <Mic aria-hidden />
                Start tuner
              </Button>
            ) : noMic ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="alert">
                <MicOff className="size-4 shrink-0" aria-hidden />
                {status === 'denied' ? 'The mic is blocked for this site.' : "This browser can't use the mic."}
              </p>
            ) : (
              <p className="text-lg text-muted-foreground">{status === 'on' ? 'Play a note' : 'Starting the mic…'}</p>
            )}
          </div>
        )}
      </div>
      {/* Keeps its place while off, so the dial doesn't move */}
      <Button variant="ghost" size="sm" className={cn(!on && 'invisible')} onClick={() => toggle(false)}>
        Stop tuner
      </Button>
    </section>
  );
}
