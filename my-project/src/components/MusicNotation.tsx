'use client';

import { useEffect, useRef } from 'react';
import type { NotationData } from '@/lib/notation';

const ACCIDENTAL_GLYPH: Record<number, string> = { [-2]: 'bb', [-1]: 'b', 1: '#', 2: '##' };

export default function MusicNotation({ data }: { data: NotationData }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.innerHTML = '';

    let cancelled = false;

    import('vexflow').then(({ Renderer, Stave, StaveNote, Voice, Formatter, Accidental }) => {
      if (cancelled || !container) return;

      const width = Math.max(container.clientWidth, 320);
      const height = 160;

      const renderer = new Renderer(container, Renderer.Backends.SVG);
      renderer.resize(width, height);
      const context = renderer.getContext();
      // VexFlow defaults to black fill/stroke — follow the theme instead so
      // notation stays visible against a dark background.
      context.setFillStyle('var(--foreground)');
      context.setStrokeStyle('var(--foreground)');

      const stave = new Stave(10, 20, width - 20);
      stave.addClef('treble');
      stave.setContext(context).draw();

      const notes = data.keys.map((key, i) => {
        const note = new StaveNote({ keys: [key], duration: 'q', clef: 'treble' });
        const glyph = ACCIDENTAL_GLYPH[data.accidentals[i]];
        if (glyph) note.addModifier(new Accidental(glyph), 0);
        return note;
      });

      const voice = new Voice({ numBeats: notes.length, beatValue: 4 }).setStrict(false);
      voice.addTickables(notes);

      new Formatter().joinVoices([voice]).format([voice], width - 60);
      voice.draw(context, stave);
    });

    return () => {
      cancelled = true;
    };
  }, [data]);

  return (
    <div className="flex flex-col gap-2">
      <div ref={containerRef} className="w-full overflow-x-auto rounded-md border border-border bg-background p-2 [&_svg]:mx-auto" />
      <p className="text-center text-xs text-muted-foreground">{data.writtenLabel}</p>
    </div>
  );
}
