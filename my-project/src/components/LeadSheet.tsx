'use client';

// The sheet music the app writes for a tune (src/lib/leadSheet.ts): the melody or the guide-tone line
// with the chords above, four bars a row (two on a phone). A tap enlarges it. The bar the recording is
// on is tinted, as on the chart.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ExternalLink, Plus, Trash2, Undo2 } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import type { Fixing } from '@/components/useHeardMelody';
import { licensedSheetUrl, type LeadSheetData, type SheetBar, type SheetNote } from '@/lib/leadSheet';
import type { Fix } from '@/lib/heardMelody';
import type { FormPart } from '@/lib/tuneStage';
import type { Tune } from '@/lib/tunes';
import { cn } from '@/lib/utils';

type Box = { bar: number; left: number; top: number; width: number; height: number };
type Spot = { of: number; label: string; left: number; top: number };
/** Fixing the notes heard on a recording: tap one, then change it. */
type Picking = { picked: number | null; pick: (of: number) => void };

const ROW = 124; // one row of music, before scaling
const STAVE_TOP = 28; // VexFlow leaves its own room above the staff, where the chords go
const MARGIN = 4;

/** `phrase`: a few bars on their own (a lick), drawn large and without bar numbers. */
export function Staves({ sheet, parts, currentBar, label, picking, phrase = false }: { sheet: LeadSheetData; parts: FormPart[]; currentBar: number | null; label: string; picking?: Picking; phrase?: boolean }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const drawRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [spots, setSpots] = useState<Spot[]>([]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(Math.floor(el.clientWidth)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const host = drawRef.current;
    if (!host || !width) return;
    let cancelled = false;

    (async () => {
      const VF = await import('vexflow');
      // VexFlow measures its music font, so it has to be there first (see MusicNotation)
      await Promise.all(['Bravura', 'Academico'].map(f => document.fonts.load(`30px ${f}`))).catch(() => {});
      if (cancelled) return;
      const { Accidental, Beam, Dot, Formatter, Fraction, Renderer, Stave, StaveNote, StaveTie, Tuplet, Voice } = VF;
      host.innerHTML = '';

      // Busy bars get more room, but no bar less than a fair part of the row. A short last row keeps its
      // bars' size. A note that needs an accidental takes half as much again.
      const weight = (b: SheetBar) => {
        const size = b.notes.reduce((n, x) => n + (x.note?.accidental ? 1.5 : 1), 0);
        return b.bar === 0 ? 1 + size : Math.max(6, 2 + size);
      };
      // A phrase of a few bars is one row, as large as fits (a bar a row on a phone)
      const perRow = phrase ? (width >= 520 ? sheet.bars.length : 1) : width >= 520 ? 4 : 2;
      const busiest = Math.max(...sheet.bars.map((b, i) => (perRow === 1 ? weight(b) + (i === 0 && sheet.pickup ? weight(sheet.pickup) : 0) : 0)), perRow === 1 ? 0 : [sheet.pickup, ...sheet.bars].reduce((n, b) => n + (b ? weight(b) : 0), 0));
      const scale = phrase ? Math.min(1.6, Math.max(0.8, width / (60 + busiest * 22))) : width >= 1000 ? 1.35 : width >= 760 ? 1.1 : perRow === 4 || sheet.kind !== 'guides' ? 0.9 : 1;
      const full = width / scale;
      const rows = Array.from({ length: Math.ceil(sheet.bars.length / perRow) }, (_, r) => sheet.bars.slice(r * perRow, (r + 1) * perRow));
      const renderer = new Renderer(host, Renderer.Backends.SVG);
      // A triplet's 3 can hang under the last row's beams
      const below = phrase && sheet.bars.some(b => b.notes.some(n => n.triplet)) ? 24 : 8;
      renderer.resize(width, (rows.length * ROW + below) * scale);
      const context = renderer.getContext();
      context.scale(scale, scale);
      context.setFillStyle('var(--foreground)');
      context.setStrokeStyle('var(--foreground)');
      const font = getComputedStyle(host).fontFamily;
      const placed: Box[] = [];

      const make = (n: SheetNote) => {
        const rest = !n.note;
        const note = new StaveNote({
          keys: [n.note?.key ?? (n.duration === 'w' ? 'd/5' : 'b/4')],
          duration: `${n.duration}${rest ? 'r' : ''}`,
          dots: n.dots,
          clef: 'treble',
          autoStem: !rest,
        });
        for (let i = 0; i < n.dots; i++) Dot.buildAndAttach([note], { all: true });
        return note;
      };
      type Drawn = { note: InstanceType<typeof StaveNote>; from: SheetNote; row: number; bar: number };
      const drawn: Drawn[] = [];

      rows.forEach((bars, r) => {
        const top = r * ROW;
        // The pickup sits in front of bar 1
        const measures: SheetBar[] = r === 0 && sheet.pickup ? [sheet.pickup, ...bars] : bars;
        const head = new Stave(MARGIN, top + STAVE_TOP, 200).addClef('treble').addKeySignature(sheet.keySignature);
        const lead = head.getNoteStartX() - MARGIN;
        const total = measures.reduce((n, b) => n + weight(b), 0) * (bars.length < perRow ? perRow / bars.length : 1);
        const unit = (full - 2 * MARGIN - lead) / total;

        let x = MARGIN;
        measures.forEach((bar, i) => {
          const w = weight(bar) * unit + (i === 0 ? lead : 0);
          const stave = new Stave(x, top + STAVE_TOP, w);
          stave.setDefaultLedgerLineStyle({ strokeStyle: 'var(--foreground)', lineWidth: 1.5 });
          if (i === 0) stave.addClef('treble').addKeySignature(sheet.keySignature);
          if (bar.bar === sheet.bars.length) stave.setEndBarType(VF.BarlineType.END);
          stave.setContext(context).draw();

          const notes = bar.notes.map(make);
          const voice = new Voice({ numBeats: 4, beatValue: 4 }).setMode(Voice.Mode.SOFT).addTickables(notes);
          // Tuplets come in threes here, and have to be set before the notes are spaced
          const tuplets = [];
          for (let k = 0; k + 2 < notes.length; k++) {
            if (bar.notes[k].triplet) {
              tuplets.push(new Tuplet(notes.slice(k, k + 3), { bracketed: bar.notes[k].duration !== '8' }));
              k += 2;
            }
          }
          const beams = Beam.generateBeams(notes, { groups: [new Fraction(1, 4)] });
          Accidental.applyAccidentals([voice], sheet.keySignature);
          new Formatter().joinVoices([voice]).format([voice], Math.max(20, stave.getNoteEndX() - stave.getNoteStartX() - 14));
          voice.draw(context, stave);
          beams.forEach(b => b.setContext(context).draw());
          tuplets.forEach(t => t.setContext(context).draw());
          notes.forEach((note, k) => drawn.push({ note, from: bar.notes[k], row: r, bar: bar.bar }));

          // Chords above, each over the beat it starts on
          const start = stave.getNoteStartX();
          const end = x + w;
          let ticks = 0;
          const all = notes.reduce((n, note) => n + note.getTicks().value(), 0);
          const beats = notes.map(note => {
            const at = ticks / all;
            ticks += note.getTicks().value();
            return { at, x: note.getAbsoluteX() };
          });
          const xAt = (at: number) => {
            const k = beats.findLastIndex(b => b.at <= at + 0.001);
            const a = beats[k] ?? { at: 0, x: start };
            const b = beats[k + 1] ?? { at: 1, x: end };
            return a.x + ((b.x - a.x) * Math.max(0, at - a.at)) / (b.at - a.at);
          };
          context.save();
          context.setFont(font, 16, 600);
          const GAP = 6;
          const wide = bar.chords.map(c => context.measureText(c.symbol).width);
          const from = xAt(0) - 4;
          const size = Math.min(16, (16 * (end - from - GAP * bar.chords.length)) / Math.max(1, wide.reduce((n, w) => n + w, 0)));
          context.setFont(font, size, 600);
          const widths = wide.map(w => (w * size) / 16);
          // Never over the one before, nor past the barline: move it over rather than shrink it
          const lefts: number[] = [];
          bar.chords.forEach((c, k) => lefts.push(Math.max(xAt(c.at) - 4, k ? lefts[k - 1] + widths[k - 1] + GAP : 0)));
          for (let k = lefts.length - 1, limit = end; k >= 0; k--) {
            lefts[k] = Math.min(lefts[k], limit - GAP - widths[k]);
            limit = lefts[k];
          }
          bar.chords.forEach((c, k) => context.fillText(c.symbol, lefts[k], top + 24));
          context.restore();
          if (bar.bar > 0) placed.push({ bar: bar.bar, left: x * scale, top: (top + 6) * scale, width: w * scale, height: (ROW - 8) * scale });
          x += w;
        });

        // The part's letter, else the bar number, over the clef
        if (phrase) return;
        const first = bars[0].bar;
        const part = parts.find(p => sheet.lined && p.startBar === first && /^[A-Z]$/.test(p.label));
        context.save();
        context.setFont(font, part ? 15 : 11, part ? 700 : 400);
        context.fillText(part ? part.label : String(first), MARGIN, top + 24);
        context.restore();
      });

      // Held notes, over the barline and from one row to the next
      drawn.forEach(({ note, from, row }, i) => {
        const next = drawn[i + 1];
        if (!from.tied || !from.note || !next?.from.note) return;
        const ends = next.row === row ? [{ firstNote: note, lastNote: next.note }] : [{ firstNote: note }, { lastNote: next.note }];
        ends.forEach(e => new StaveTie({ ...e, firstIndexes: [0], lastIndexes: [0] }).setContext(context).draw());
      });
      setBoxes(placed);
      // Where each heard note is; one held over a barline counts where it starts
      const heads = drawn.filter(({ from }, i) => from.of !== undefined && from.of !== drawn[i - 1]?.from.of);
      setSpots(
        heads.map(({ note, from, bar }) => ({
          of: from.of!,
          label: `${from.note!.key.split('/')[0].replace(/^./, c => c.toUpperCase())}, ${bar ? `bar ${bar}` : 'pickup'}`,
          left: (note.getAbsoluteX() + note.getGlyphWidth() / 2) * scale,
          top: note.getYs()[0] * scale,
        }))
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [sheet, parts, width, phrase]);

  const here = currentBar === null ? undefined : boxes.find(b => b.bar === currentBar + sheet.offset);
  return (
    <div ref={boxRef} role={picking ? 'group' : 'img'} aria-label={label} className="relative w-full">
      {here && <div aria-hidden data-current-bar={here.bar} className="absolute rounded-inset bg-primary/10" style={{ left: here.left, top: here.top, width: here.width, height: here.height }} />}
      {/* VexFlow draws stems black whatever the theme */}
      <div ref={drawRef} className="relative [&_.vf-stem]:stroke-foreground" />
      {picking &&
        spots.map(s => (
          <button
            key={s.of}
            type="button"
            aria-label={s.label}
            aria-pressed={picking.picked === s.of}
            onClick={() => picking.pick(s.of)}
            className={cn(
              'absolute h-11 w-6 -translate-x-1/2 -translate-y-1/2 rounded-control outline-none hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring',
              picking.picked === s.of && 'bg-primary/25 hover:bg-primary/25'
            )}
            style={{ left: s.left, top: s.top }}
          />
        ))}
    </div>
  );
}

const FIXES: { fix: Fix; name: string; icon: typeof ArrowUp }[] = [
  { fix: 'up', name: 'Half step up', icon: ArrowUp },
  { fix: 'down', name: 'Half step down', icon: ArrowDown },
  { fix: 'earlier', name: 'Earlier', icon: ArrowLeft },
  { fix: 'later', name: 'Later', icon: ArrowRight },
  { fix: 'add', name: 'Add a note', icon: Plus },
  { fix: 'remove', name: 'Remove', icon: Trash2 },
];

function DeleteMelody({ remove }: { remove: () => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        setOpen(next);
        setState('idle');
      }}
    >
      <DialogTrigger data-slot="button" className={cn(buttonVariants({ variant: 'outline' }), 'ml-auto')}>Delete melody</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete this melody?</DialogTitle>
          <DialogDescription>Your fixes go too. To get it back you&apos;d write it out again from the audio file.</DialogDescription>
        </DialogHeader>
        {state === 'failed' && (
          <p role="alert" className="text-sm text-destructive">
            Couldn&apos;t delete it. Try again.
          </p>
        )}
        <DialogFooter>
          <DialogClose data-slot="button" className={buttonVariants({ variant: 'ghost' })}>Cancel</DialogClose>
          <Button
            variant="destructive"
            disabled={state === 'busy'}
            onClick={async () => {
              setState('busy');
              if (!(await remove())) setState('failed'); // done: the sheet goes back, and this with it
            }}
          >
            {state === 'busy' ? 'Deleting…' : 'Delete'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function LeadSheet({
  tune,
  sheet,
  parts,
  currentBar,
  action,
  fixing,
}: {
  tune: Pick<Tune, 'id' | 'title'>;
  sheet: LeadSheetData;
  parts: FormPart[];
  currentBar: number | null; // the bar of the form the recording is on
  action?: ReactNode;
  /** For notes heard on your recording. */
  fixing?: Fixing;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const name = { melody: 'Melody', heard: 'Melody', guides: 'Guide-tone line' }[sheet.kind];
  const about = { melody: `${sheet.composer}, ${sheet.year}`, heard: 'from your recording', guides: '' }[sheet.kind];
  const picking = fixing && open ? { picked, pick: setPicked } : undefined;
  const staves = (
    <Staves sheet={sheet} parts={parts} currentBar={currentBar} picking={picking} label={`${name} and chords for ${tune.title}${sheet.key ? ` in ${sheet.key}` : ''}`} />
  );
  const frame = 'block w-full rounded-inset border border-border bg-card p-2';
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3>
          {name}
          <small className="ml-3 font-normal tracking-normal text-muted-foreground">{[sheet.key, about].filter(Boolean).join(' · ')}</small>
        </h3>
        <div className="flex flex-wrap items-center gap-1">
          {sheet.kind === 'guides' && (
            <a href={licensedSheetUrl(tune)} target="_blank" rel="noreferrer" data-slot="button" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
              <ExternalLink aria-hidden />
              Buy the melody
            </a>
          )}
          {fixing && (
            <Button
              variant="outline"
              size="sm"
              aria-pressed={open}
              onClick={() => {
                setOpen(!open);
                setPicked(null);
              }}
            >
              Fix notes
            </Button>
          )}
          {action}
        </div>
      </div>
      {picking && fixing && (
        <div role="toolbar" aria-label="Fix notes" className="flex flex-wrap items-center gap-1">
          {FIXES.map(({ fix, name, icon: Icon }) => (
            <Button key={fix} variant="outline" size="icon" aria-label={name} title={name} disabled={picked === null} onClick={() => picked !== null && setPicked(fixing.change(picked, fix))}>
              <Icon aria-hidden />
            </Button>
          ))}
          <Button
            variant="outline"
            size="icon"
            aria-label="Undo"
            title="Undo"
            disabled={!fixing.undo}
            onClick={() => {
              fixing.undo?.();
              setPicked(null);
            }}
          >
            <Undo2 aria-hidden />
          </Button>
          {picked === null && <span className="ml-2 text-sm text-muted-foreground">Tap a note</span>}
          <DeleteMelody remove={fixing.remove} />
        </div>
      )}
      {picking ? (
        <div className={frame}>{staves}</div>
      ) : (
        <Dialog>
          <DialogTrigger aria-label="Enlarge the sheet music" className={cn(frame, 'cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-ring')}>
            {staves}
          </DialogTrigger>
          {/* As wide as the screen, to read from the stand */}
          <DialogContent className="max-h-dvh sm:max-h-[calc(100dvh-2rem)] sm:max-w-none">
            <DialogTitle>{tune.title}</DialogTitle>
            {staves}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
