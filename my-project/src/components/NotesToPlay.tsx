'use client';

// Notes with no scoring of their own (a warm-up, a scale, a quiz weak spot): read them, or hear them first.

import { useMemo, type ReactNode } from 'react';
import { Headphones, Square } from 'lucide-react';
import MusicNotation from '@/components/MusicNotation';
import { AREA } from '@/components/itemLayout';
import { Button } from '@/components/ui/button';
import { usePatternAudio } from '@/components/usePatternAudio';
import { assignmentMidi } from '@/lib/assignments';
import { lineRhythm, type NotationData } from '@/lib/notation';
import { cn } from '@/lib/utils';

export default function NotesToPlay({ notation, bpm, keys, tuner }: { notation: NotationData; bpm: number; keys?: ReactNode; tuner?: ReactNode }) {
  const { play, stop, playing } = usePatternAudio();
  const midi = useMemo(() => assignmentMidi(notation), [notation]);

  return (
    <>
      <div className={AREA.music}>
        {keys}
        <MusicNotation data={notation} roomy />
      </div>
      <div className={cn(AREA.side, 'flex flex-col gap-4')}>
        <Button variant="outline" size="lg" onClick={() => (playing ? stop() : play(midi, bpm, 'quarters', false, lineRhythm(notation)))} className="flex w-full">
          {playing ? <Square aria-hidden /> : <Headphones aria-hidden />}
          {playing ? 'Stop' : 'Hear it'}
        </Button>
        {tuner}
      </div>
    </>
  );
}
