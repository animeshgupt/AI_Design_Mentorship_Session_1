'use client';

import { useEffect, useRef } from 'react';
import type { NotationData, NotationLine } from '@/lib/notation';

const ACCIDENTAL_GLYPH: Record<number, string> = { [-2]: 'bb', [-1]: 'b', 1: '#', 2: '##' };
const LINE_HEIGHT = 150;

export default function MusicNotation({ data }: { data: NotationData }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.innerHTML = '';

    let cancelled = false;

    import('vexflow').then(({ Renderer, Stave, StaveNote, Voice, Formatter, Accidental, Annotation, BarNote }) => {
      if (cancelled || !container) return;

      const width = Math.max(container.clientWidth - 16, 320);

      // One staff per line (e.g. II–V–I major, then minor), stacked in a single SVG.
      function drawLine(line: NotationLine, top: number, context: ReturnType<InstanceType<typeof Renderer>['getContext']>) {
        const stave = new Stave(10, top + 20, width - 20);
        stave.addClef('treble');
        stave.setContext(context).draw();

        const tickables = line.notes.flatMap((n, i) => {
          const note = new StaveNote({ keys: [n.key], duration: 'q', clef: 'treble' });
          const glyph = ACCIDENTAL_GLYPH[n.accidental];
          if (glyph) note.addModifier(new Accidental(glyph), 0);
          if (n.chordSymbol) {
            note.addModifier(
              new Annotation(n.chordSymbol).setVerticalJustification(Annotation.VerticalJustify.TOP),
              0
            );
          }
          // Barline between chords so each chord reads as its own bar
          const endsBar = line.barEvery && (i + 1) % line.barEvery === 0 && i < line.notes.length - 1;
          return endsBar ? [note, new BarNote()] : [note];
        });

        const voice = new Voice({ numBeats: line.notes.length, beatValue: 4 }).setStrict(false);
        voice.addTickables(tickables);
        new Formatter().joinVoices([voice]).format([voice], width - 70);
        voice.draw(context, stave);

        if (line.label) {
          context.save();
          context.setFont('sans-serif', 11);
          context.fillText(line.label, 14, top + 14);
          context.restore();
        }
      }

      const renderer = new Renderer(container, Renderer.Backends.SVG);
      renderer.resize(width, LINE_HEIGHT * data.lines.length);
      const context = renderer.getContext();
      // VexFlow defaults to black fill/stroke — follow the theme instead so
      // notation stays visible against a dark background.
      context.setFillStyle('var(--foreground)');
      context.setStrokeStyle('var(--foreground)');

      data.lines.forEach((line, i) => drawLine(line, i * LINE_HEIGHT, context));
    });

    return () => {
      cancelled = true;
    };
  }, [data]);

  return (
    <div className="flex flex-col gap-2">
      <div ref={containerRef} className="w-full overflow-x-auto rounded-inset border border-border bg-background p-2 [&_svg]:mx-auto" />
      <p className="text-center text-xs text-muted-foreground">{data.writtenLabel}</p>
    </div>
  );
}
