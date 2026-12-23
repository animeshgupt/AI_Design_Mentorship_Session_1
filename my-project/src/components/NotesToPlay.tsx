'use client';

// Notes with no scoring of their own (a scale, a quiz weak spot): read them, or hear them first.

import { useMemo, type ReactNode } from 'react';
import { Headphones, Square } from 'lucide-react';
import MusicNotation from '@/components/MusicNotation';
import { AREA } from '@/components/itemLayout';
import { Button } from '@/components/ui/button';
import { usePatternAudio } from '@/components/usePatternAudio';
import { assignmentMidi } from '@/lib/assignments';
import type { NotationData } from '@/lib/notation';

export default function NotesToPlay({ notation, bpm, keys }: { notation: NotationData; bpm: number; keys?: ReactNode }) {
  const { play, stop, playing } = usePatternAudio();
  const midi = useMemo(() => assignmentMidi(notation), [notation]);

  return (
    <>
      <div className={AREA.music}>
        {keys}
        <MusicNotation data={notation} roomy />
      </div>
      <div className={AREA.side}>
        <Button variant="secondary" size="lg" onClick={() => (playing ? stop() : play(midi, bpm, 'quarters', false))} className="flex w-full">
          {playing ? <Square aria-hidden /> : <Headphones aria-hidden />}
          {playing ? 'Stop' : 'Hear it'}
        </Button>
      </div>
    </>
  );
}
