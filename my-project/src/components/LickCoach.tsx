'use client';

// The lick at the end of a session: hear it, read it, play it back, in one key and then a few more.
// Not scored: this part is for fun.

import { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Headphones, Repeat, Square } from 'lucide-react';
import Drone from '@/components/Drone';
import { AREA } from '@/components/itemLayout';
import { Staves } from '@/components/LeadSheet';
import { Button, buttonVariants } from '@/components/ui/button';
import { usePatternAudio } from '@/components/usePatternAudio';
import { findLick, lickChord, lickSheet, lickSound, listenUrl, type LickCard } from '@/lib/licks';
import { cn } from '@/lib/utils';

const NO_PARTS: [] = [];

export default function LickCoach({
  card,
  bpm,
  onKey,
}: {
  card: LickCard;
  bpm: number; // the session's metronome
  // The key on screen, and today's keys with the names you read: the session times each one
  onKey: (key: string, keys: { key: string; name: string }[]) => void;
}) {
  const lick = findLick(card.id);
  const [index, setIndex] = useState(0);
  const [loop, setLoop] = useState(true);
  const { play, stop, playing } = usePatternAudio();
  const key = card.keys[index];
  const names = useMemo(() => (lick ? card.keys.map(k => lickChord(lick, k)) : []), [lick, card.keys]);
  const sheet = useMemo(() => lick && lickSheet(lick, key), [lick, key]);

  const report = useRef(onKey);
  useEffect(() => {
    report.current = onKey;
  });
  useEffect(() => {
    if (names[index]) report.current(names[index].key, names);
  }, [names, index]);

  if (!lick || !sheet) return <p className={AREA.music}>This lick isn&apos;t in the app any more.</p>;

  function hear() {
    const { midi, rhythm } = lickSound(sheet!);
    play(midi, bpm, 'eighths', loop, rhythm);
  }

  return (
    <section aria-label="Lick" className="contents">
      <div className={AREA.music}>
        <div className="flex flex-wrap items-center gap-1">
          {names.length > 1 && (
            <div role="group" aria-label="Today's keys" className="flex flex-wrap gap-1">
              {names.map((n, i) => (
                <Button
                  key={n.key}
                  size="sm"
                  variant="outline"
                  aria-pressed={i === index}
                  onClick={() => {
                    stop();
                    setIndex(i);
                  }}
                >
                  {n.name}
                </Button>
              ))}
            </div>
          )}
        </div>
        <div className="rounded-inset border border-border bg-background p-2">
          <Staves sheet={sheet} parts={NO_PARTS} currentBar={null} phrase label={`${lick.name}, on ${names[index].name}`} />
        </div>
      </div>
      <div className={AREA.side}>
        <div className="flex flex-col gap-2">
          <div className="flex gap-2">
            <Button size="lg" className="flex-1" onClick={() => (playing ? stop() : hear())}>
              {playing ? <Square aria-hidden /> : <Headphones aria-hidden />}
              {playing ? 'Stop' : 'Hear it'}
            </Button>
            <Button
              size="icon-lg"
              variant="outline"
              aria-label="Loop"
              title="Loop"
              aria-pressed={loop}
              onClick={() => {
                stop();
                setLoop(l => !l);
              }}
            >
              <Repeat aria-hidden />
            </Button>
          </div>
          <a href={listenUrl(lick)} target="_blank" rel="noreferrer" data-slot="button" className={cn(buttonVariants({ variant: 'outline' }))}>
            <ExternalLink aria-hidden />
            {lick.tune ? 'Find the recording' : 'Hear others play it'}
          </a>
          <Drone key={names[index].key} concertKey={names[index].key} main={false} />
        </div>
      </div>
    </section>
  );
}
