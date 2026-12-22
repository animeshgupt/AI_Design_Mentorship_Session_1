'use client';

// Shown while the coach plans today's session in one pass (10 to 20 seconds): four beats that
// light up in turn, like a metronome's count-in, and a line saying what the coach is doing.
// With reduced motion the beats stay still and only the line changes.

import { useEffect, useState } from 'react';

const STEPS = [
  'Your coach is reading your recent sessions and notes…',
  'Checking your goals and quiz weak spots…',
  "Picking today's items…",
  'Fitting it into 30 to 40 minutes…',
];

export default function PlanLoader({ fresh }: { fresh?: boolean }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep(s => Math.min(STEPS.length - 1, s + 1)), 4000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="flex items-center gap-4" role="status">
      <div className="flex items-end gap-1.5" aria-hidden>
        {[0, 1, 2, 3].map(i => (
          <span
            key={i}
            className="plan-beat block size-2.5 rounded-full bg-primary/25 motion-safe:animate-[plan-beat_2s_ease-in-out_infinite]"
            style={{ animationDelay: `${i * 0.5}s` }}
          />
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        {fresh && step === 0 ? 'Building a fresh plan…' : STEPS[step]}
      </p>
    </div>
  );
}
