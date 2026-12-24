'use client';

// A scored run as you play it, like karaoke. On top, a countdown on the beat (4, 3, 2, 1), then the note
// the mic hears beside your sound. Below, the bar you're playing, a box per note with its written name, and
// the next bar under it, which moves up when its turn comes. A blue box goes along with the click, and a
// box turns green once its note is heard. After the run only bars with a missed note stay, two at most.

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
  const barCount = Math.ceil(line.midi.length / perBar);
  const notesOf = (b: number) => line.midi.map((_, i) => i).slice(b * perBar, (b + 1) * perBar);
  const current = Math.min(barCount - 1, Math.max(0, Math.floor(at / perBar)));
  const misses = (b: number) => notesOf(b).filter(i => !right.has(i)).length;
  const shown = running
    ? [current, current + 1].filter(b => b < barCount)
    : Array.from({ length: barCount }, (_, b) => b)
        .filter(misses)
        .sort((a, b) => misses(b) - misses(a))
        .slice(0, 2)
        .sort((a, b) => a - b);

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
      {shown.length > 0 && (
        // Two rows high throughout a run, so nothing below moves when the last bar comes up
        <div className={cn('flex flex-col gap-2', running && barCount > 1 && 'min-h-24')}>
          {shown.map(b => {
            const next = running && b !== current;
            return (
              <div key={`${b}${next ? '-next' : ''}`} data-bar={b} className={cn('flex flex-col gap-1', running && !next && b > 0 && 'animate-in duration-200 slide-in-from-bottom-6 motion-reduce:animate-none')}>
                {!running && barCount > 1 && <small>Bar {b + 1}</small>}
                <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${perBar}, minmax(0, 4rem))` }}>
                  {notesOf(b).map(i => {
                    const got = right.has(i);
                    const missed = !got && hears && (!running || now > (i + 1) * step + GRACE);
                    return (
                      <span
                        key={i}
                        data-note={got ? 'right' : missed ? 'missed' : 'to-play'}
                        data-index={i}
                        data-now={i === at || undefined}
                        className={cn(
                          'flex items-center justify-center rounded-control border-2 font-medium',
                          next ? 'h-9 text-sm text-muted-foreground' : 'h-12',
                          !next && (perBar > 4 ? 'text-sm' : 'text-lg'),
                          got ? 'border-success bg-success/15 text-success' : missed ? 'border-dashed border-warning text-warning' : next ? 'border-transparent bg-foreground/5' : 'border-transparent bg-foreground/10',
                          i === at && 'border-solid border-primary bg-primary text-primary-foreground'
                        )}
                      >
                        {line.names[i]}
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
