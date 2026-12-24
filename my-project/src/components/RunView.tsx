'use client';

// A scored run as you play it. On top, a countdown on the beat (4, 3, 2, 1), then the note the mic hears
// beside your sound. Below, the line itself, a box per note with its written name: a blue box moves along
// with the click, and a box turns green once its note is heard. After the run the line stays, so you can
// see which notes were missed.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { useScoredRun } from '@/components/useScoredRun';
import { nameOfPc, writtenPcOf } from '@/lib/pitch';
import { rightNotes } from '@/lib/runScore';
import { cn } from '@/lib/utils';

const SOUND_BARS = 28;
const SILENT: number[] = new Array(SOUND_BARS).fill(0);
// How long a note stays "still to come" after its time: the mic needs a moment, and you can be a little late
const GRACE = 0.4;

export type RunLine = { midi: number[]; names: string[]; perBeat: number; perBar?: number };

export default function RunView({ run, line, bpm }: { run: ReturnType<typeof useScoredRun>; line: RunLine; bpm: number }) {
  const { running, elapsed, heard, mic } = run;
  const [now, setNow] = useState(-Infinity); // seconds since the first beat, negative in the count-in
  const [sound, setSound] = useState(SILENT);
  const level = useRef(0);
  useEffect(() => {
    level.current = mic.level;
  }, [mic.level]);
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let sounded = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      setNow(elapsed());
      if (t - sounded < 50) return;
      sounded = t;
      setSound(s => [...s.slice(1), level.current]);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, elapsed]);

  // On a phone it opens under the practice bar: bring it above, as far as it takes and no further
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void box.current?.scrollIntoView({ block: 'nearest' });
  }, []);

  const right = useMemo(() => rightNotes(line.midi, heard.map(h => h.midi)), [line, heard]);
  const step = 60 / bpm / line.perBeat;
  const counting = now < 0;
  const at = running && !counting ? Math.floor(now / step) : -1;

  const last = heard.at(-1);
  // Spelled as on the staff when the line has that note
  const same = last ? line.midi.findIndex(m => (m - last.midi) % 12 === 0) : -1;
  const note = !last ? '' : same >= 0 ? line.names[same] : nameOfPc(writtenPcOf(last.midi));
  const left = Math.ceil(-now / (60 / bpm)); // beats until you play
  const hears = mic.status === 'on' || mic.status === 'starting';

  const perBar = line.perBar ?? 4;
  const bars = Array.from({ length: Math.ceil(line.midi.length / perBar) }, (_, b) => line.midi.slice(b * perBar, (b + 1) * perBar));

  return (
    <div ref={box} className="flex scroll-mb-[calc(var(--practice-bar-h,7rem)+3rem)] flex-col gap-3" aria-hidden data-testid="run-view">
      {running && (
        <div className="flex h-12 items-center gap-3">
          <span
            data-testid={counting ? 'countdown' : 'heard-note'}
            className={cn('w-16 shrink-0 font-heading text-5xl leading-none font-bold tabular-nums', counting && 'text-primary')}
          >
            {counting ? (left <= 4 ? left : '') : note || '–'}
          </span>
          {hears && (
            <span className="flex h-full min-w-0 flex-1 items-center gap-0.5">
              {sound.map((v, i) => (
                <span key={i} className="min-h-1 flex-1 rounded-full bg-primary/60" style={{ height: `${Math.round(v * 100)}%` }} />
              ))}
            </span>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-x-3 gap-y-2">
        {bars.map((notes, b) => (
          <span key={b} className="flex gap-1">
            {notes.map((_, n) => {
              const i = b * perBar + n;
              const got = right.has(i);
              const missed = !got && hears && (!running || now > (i + 1) * step + GRACE);
              return (
                <span
                  key={i}
                  data-note={got ? 'right' : missed ? 'missed' : 'to-play'}
                  data-now={i === at || undefined}
                  className={cn(
                    'flex size-8 items-center justify-center rounded-control border-2 text-sm font-medium',
                    got ? 'border-success bg-success/15 text-success' : missed ? 'border-dashed border-warning text-warning' : 'border-transparent bg-foreground/10',
                    i === at && 'border-solid border-primary bg-primary text-primary-foreground'
                  )}
                >
                  {line.names[i]}
                </span>
              );
            })}
          </span>
        ))}
      </div>
    </div>
  );
}
