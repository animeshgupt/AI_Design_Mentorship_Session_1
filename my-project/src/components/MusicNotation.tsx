'use client';

import { useEffect, useRef, useState } from 'react';
import type { NotationData, NotationLine } from '@/lib/notation';

const ACCIDENTAL_GLYPH: Record<number, string> = { [-2]: 'bb', [-1]: 'b', 1: '#', 2: '##' };
const LINE_HEIGHT = 150;
// Narrower than this (a phone), a line of several bars is split into one staff per bar
const SPLIT_BELOW = 420;

function oneBarPerLine(line: NotationLine): NotationLine[] {
  const size = line.barEvery;
  if (!size || size < 4 || line.notes.length <= size) return [line];
  return Array.from({ length: Math.ceil(line.notes.length / size) }, (_, i) => ({
    ...line,
    label: i ? undefined : line.label,
    notes: line.notes.slice(i * size, (i + 1) * size),
  }));
}

/**
 * `compact`: a short staff with no label below (quiz answer choices).
 * `caption`: the line under the staff that names it; off where a title already does.
 * `roomy`: up to two lines are drawn larger when the screen has the room, to read from the stand.
 * `scale`: draw everything larger (the quiz question staff), still fitting the width.
 */
export default function MusicNotation({ data, compact = false, caption = !compact, roomy = false, scale: fixedScale = 1 }: { data: NotationData; compact?: boolean; caption?: boolean; roomy?: boolean; scale?: number }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState(0);

  // The box gets narrower or wider when the Coach panel opens or an iPad is turned: draw it again to fit
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let settle: ReturnType<typeof setTimeout>;
    const observer = new ResizeObserver(() => {
      clearTimeout(settle);
      settle = setTimeout(() => setBoxWidth(container.clientWidth), 100);
    });
    observer.observe(container);
    return () => {
      clearTimeout(settle);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;

    // VexFlow spaces notes by measuring its music font. Drawn before that font has loaded, the
    // measures are wrong and the last notes fall off the staff, so wait for it.
    const loadVexFlow = async () => {
      const vexflow = await import('vexflow');
      await Promise.all(['Bravura', 'Academico'].map(f => document.fonts.load(`30px ${f}`))).catch(() => {});
      return vexflow;
    };

    loadVexFlow().then(({ Renderer, Stave, StaveNote, Voice, Formatter, Accidental, Annotation, BarNote, Beam }) => {
      if (cancelled || !container) return;
      container.innerHTML = '';

      // Drawn at `width` and then scaled up, so the scaled staff fills the box without scrolling
      const narrow = !compact && container.clientWidth < SPLIT_BELOW;
      const lines = narrow ? data.lines.flatMap(oneBarPerLine) : data.lines;
      const lineHeight = compact || (narrow && lines.length > 1) ? 120 : LINE_HEIGHT;
      const hasRoom = data.lines.length <= 2 && container.clientWidth >= 900 && window.innerHeight >= 840;
      const scale = roomy && hasRoom ? 1.3 : fixedScale;
      const fullWidth = Math.max(container.clientWidth - 16, compact ? 180 : 280);
      const width = Math.max(fullWidth / scale, compact ? 180 : 280);

      // Words on the staff use the app's text font (globals.css), not VexFlow's own
      const textFont = getComputedStyle(container).fontFamily;

      // One staff per line (e.g. II–V–I major, then minor), stacked in a single SVG.
      function drawLine(line: NotationLine, top: number, context: ReturnType<InstanceType<typeof Renderer>['getContext']>) {
        const stave = new Stave(10, top + 20, width - 20);
        stave.addClef('treble');
        // Ledger lines are grey by default, too faint in dark mode
        stave.setDefaultLedgerLineStyle({ strokeStyle: 'var(--foreground)', lineWidth: 1.5 });
        if (line.keySignature) stave.addKeySignature(line.keySignature);
        stave.setContext(context).draw();
        // Stacked chords, one a bar (a progression's voicings)
        if (line.chords?.length) {
          const ticks = line.chords.flatMap((notes, ci) => {
            const chord = new StaveNote({ keys: notes.map(n => n.key), duration: 'w', clef: 'treble' });
            notes.forEach((n, i) => {
              const glyph = ACCIDENTAL_GLYPH[n.accidental];
              if (glyph) chord.addModifier(new Accidental(glyph), i);
            });
            return ci < line.chords!.length - 1 ? [chord, new BarNote()] : [chord];
          });
          const v = new Voice({ numBeats: 4 * line.chords.length, beatValue: 4 }).setStrict(false);
          v.addTickables(ticks);
          new Formatter().joinVoices([v]).format([v], width - 70);
          v.draw(context, stave);
          return;
        }
        if (!line.notes.length) return; // a key signature on its own

        // A chord: every note at once, stacked (accidentals by position in the chord)
        if (line.stacked) {
          const chord = new StaveNote({ keys: line.notes.map(n => n.key), duration: 'w', clef: 'treble' });
          line.notes.forEach((n, i) => {
            const glyph = ACCIDENTAL_GLYPH[n.accidental];
            if (glyph) chord.addModifier(new Accidental(glyph), i);
          });
          const v = new Voice({ numBeats: 4, beatValue: 4 }).setStrict(false);
          v.addTickables([chord]);
          new Formatter().joinVoices([v]).format([v], Math.min(width - 70, 160));
          v.draw(context, stave);
          return;
        }

        const drawn: InstanceType<typeof StaveNote>[] = [];
        const tickables = line.notes.flatMap((n, i) => {
          const note = new StaveNote({ keys: [n.key], duration: line.value ?? 'q', clef: 'treble', autoStem: true });
          drawn.push(note);
          const glyph = ACCIDENTAL_GLYPH[n.accidental];
          if (glyph) note.addModifier(new Accidental(glyph), 0);
          if (n.chordSymbol) {
            // "b", as in the tune charts: the font has no ♭, and Safari's stand-in leaves gaps around it
            note.addModifier(
              new Annotation(n.chordSymbol.replace(/♭/g, 'b')).setFont(textFont, 13, 600).setVerticalJustification(Annotation.VerticalJustify.TOP),
              0
            );
          }
          // Barline between chords so each chord reads as its own bar
          const endsBar = line.barEvery && (i + 1) % line.barEvery === 0 && i < line.notes.length - 1;
          return endsBar ? [note, new BarNote()] : [note];
        });

        const voice = new Voice({ numBeats: line.notes.length, beatValue: 4 }).setStrict(false);
        voice.addTickables(tickables);
        // Eighths and sixteenths are joined in fours
        const beams = line.value === '8' || line.value === '16' ? Array.from({ length: Math.ceil(drawn.length / 4) }, (_, i) => new Beam(drawn.slice(i * 4, i * 4 + 4), true)) : [];
        new Formatter().joinVoices([voice]).format([voice], width - 70);
        voice.draw(context, stave);
        beams.forEach(b => b.setContext(context).draw());

        if (line.label) {
          context.save();
          context.setFont(textFont, 11);
          context.fillText(line.label, 14, top + 14);
          context.restore();
        }
      }

      const renderer = new Renderer(container, Renderer.Backends.SVG);
      const height = lineHeight * lines.length;
      renderer.resize(width * scale, height * scale);
      const context = renderer.getContext();
      if (scale !== 1) context.scale(scale, scale);
      // VexFlow defaults to black fill/stroke — follow the theme instead so
      // notation stays visible against a dark background.
      context.setFillStyle('var(--foreground)');
      context.setStrokeStyle('var(--foreground)');

      lines.forEach((line, i) => drawLine(line, i * lineHeight, context));
    });

    return () => {
      cancelled = true;
    };
  }, [data, compact, roomy, fixedScale, boxWidth]);

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={containerRef}
        // VexFlow draws stems black whatever the theme
        className="w-full overflow-x-auto rounded-inset border border-border bg-background p-2 [&_.vf-stem]:stroke-foreground [&_svg]:mx-auto" />
      {caption && data.writtenLabel && <p className="mx-auto text-center text-xs text-muted-foreground">{data.writtenLabel}</p>}
    </div>
  );
}
