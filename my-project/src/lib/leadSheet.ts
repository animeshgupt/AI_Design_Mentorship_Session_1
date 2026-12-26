// The sheet music the app writes for a tune, to match the recording that's playing: in the key the
// recording is in, with the changes it plays, at written pitch for the player's horn. It carries the
// published melody where the song is out of copyright (data/tunes/melodies.json, see
// scripts/import-melodies.py) and a guide-tone line everywhere else, unless you had the melody written
// out from your own recording (heardMelody.ts). Client-safe, no drawing here.

import raw from '../../data/tunes/melodies.json';
import { chordStarts } from './chordRun';
import { writtenChord } from './chords';
import { inThirds, type MelodyNote } from './heardMelody';
import { keyAccidentals, noteAt, notePosition, writtenKeyName, type NotationNote } from './notation';
import { pcOfName } from './pitch';
import { horn, player } from './player';
import { matchRecording } from './recordingKey';
import { chordTools, transposeChord } from './tuneLadder';
import type { Tune } from './tunes';

type Melody = { composer: string; year: number; key: string; time: string; pickup?: string; bars: string[] };
const melodies = raw.songs as Record<string, Melody>;

export type SheetNote = {
  note: NotationNote | null; // null = a rest
  duration: string; // VexFlow: w h q 8 16
  dots: number;
  triplet: boolean;
  tied: boolean; // held into the next note
  of?: number; // the heard note it writes, by its place in the list
};
export type SheetBar = {
  bar: number; // of the form, 1-based; 0 = the pickup
  notes: SheetNote[];
  chords: { symbol: string; at: number }[]; // at: how far into the bar, 0 to 1
};
export type LeadSheetData = {
  kind: 'melody' | 'heard' | 'guides';
  key: string | null; // written, "E minor"
  keySignature: string; // VexFlow: "Em"
  composer?: string;
  year?: number;
  offset: number; // add to the recording's bar to get the sheet's (its head can be marked a bar out)
  lined: boolean; // the bars are the form's, so its parts (A, B) start where they should
  pickup: SheetBar | null;
  bars: SheetBar[];
};

const LETTERS = 'CDEFGAB';
const mod12 = (n: number) => ((n % 12) + 12) % 12;
const LOWEST = 3 * 12 + 10; // written Bb3
const HIGHEST = 6 * 12 + 2; // written D6: above it is hard to read and to play

export const hasMelody = (tuneId: string): boolean => tuneId in melodies;

const tokens = (bar: string | undefined) => (bar ?? '').split(/\s+/).filter(t => t && t !== '%');
const tokensWithHolds = (bar: string) => bar.split(/\s+/).filter(Boolean);
const rootPc = (chord: string | undefined) => pcOfName(/^[A-G][#b]?/.exec(chord ?? '')?.[0] ?? '');

const KEY = /^([A-G][#b]?) (major|minor)$/;

/** Moves a note by letters and semitones together, so it stays spelled in the new key. */
function moved(name: string, octave: number, letters: number, semitones: number): NotationNote {
  const from = notePosition({ key: `${name.toLowerCase()}/${octave}`, accidental: [...name.slice(1)].reduce((n, c) => n + (c === '#' ? 1 : -1), 0) });
  const letter = from.letterIndex + letters;
  const note = noteAt(letter, from.absolute + semitones);
  // A double sharp or flat reads worse than its plain neighbour
  return Math.abs(note.accidental) > 1 ? noteAt(letter + Math.sign(note.accidental), from.absolute + semitones) : note;
}

export function parseBar(bar: string, move: (name: string, octave: number) => NotationNote): SheetNote[] {
  return bar.split(' ').map(token => {
    const m = /^(?:r|([A-G][#b]*)(\d))\/(w|h|q|8|16)(\.*)(t?)(~?)$/.exec(token);
    if (!m) throw new Error(`Can't read the note "${token}"`);
    return { note: m[1] ? move(m[1], Number(m[2])) : null, duration: m[3], dots: m[4].length, triplet: !!m[5], tied: !!m[6] };
  });
}

/** Moves bars spelled in one major or minor key to another, in the octave that sits best on the horn. */
export function moverTo(from: string, written: string, bars: string[]): (name: string, octave: number) => NotationNote {
  const letters = LETTERS.indexOf(written[0]) - LETTERS.indexOf(from[0]);
  const letterUp = ((letters % 7) + 7) % 7;
  // G to Gb is no letters and a semitone down, not eleven up
  const away = mod12(pcOfName(written)! - pcOfName(from)!);
  const plain = [0, 2, 4, 5, 7, 9, 11][letterUp];
  const semitones = away - plain > 6 ? away - 12 : plain - away > 6 ? away + 12 : away;
  // The octave: as high as the horn's easy range allows, so the low notes stay on it
  const all = bars.flatMap(b => (b ? parseBar(b, (n, o) => moved(n, o, letterUp, semitones)) : []));
  const heights = all.flatMap(n => (n.note ? [notePosition(n.note).absolute] : []));
  const octaves = [-2, -1, 0, 1, 2].map(o => {
    const out = Math.max(0, LOWEST - (Math.min(...heights) + o * 12)) + Math.max(0, Math.max(...heights) + o * 12 - HIGHEST);
    const centre = heights.reduce((a, b) => a + b, 0) / heights.length + o * 12;
    return { o, cost: out * 100 + Math.abs(centre - (4 * 12 + 11)) }; // B4, the middle line
  });
  const { o } = octaves.reduce((a, b) => (b.cost < a.cost ? b : a));
  return (n: string, octave: number) => moved(n, octave + o, letterUp, semitones);
}

/** Lengths in beats → the notes that fill them, longest first (tied together when it takes two). */
function lengths(beats: number): { duration: string; dots: number }[] {
  const values: [number, string, number][] = [[6, 'w', 1], [4, 'w', 0], [3, 'h', 1], [2, 'h', 0], [1.5, 'q', 1], [1, 'q', 0], [0.5, '8', 0], [0.25, '16', 0]];
  const out = [];
  for (let left = Math.round(beats * 4) / 4; left >= 0.25; ) {
    const [size, duration, dots] = values.find(v => v[0] <= left)!;
    out.push({ duration, dots });
    left -= size;
  }
  return out;
}

const NATURALS = [0, 2, 4, 5, 7, 9, 11];

/** Written pitch → a note spelled for its key: the key's own notes plain, the rest as the chord names them, else with the key's accidentals. */
function spelledIn(written: string, minor: boolean): (absolute: number, tones: string[]) => NotationNote {
  const tonic = LETTERS.indexOf(written[0]);
  const root = pcOfName(written)!;
  const steps = minor ? [0, 2, 3, 5, 7, 8, 10] : NATURALS;
  const flats = keyAccidentals(written, minor) === 'flat';
  return (absolute, tones) => {
    const pc = mod12(absolute);
    const degree = steps.indexOf(mod12(pc - root));
    if (degree >= 0) return noteAt((tonic + degree) % 7, absolute);
    const tone = tones.find(t => pcOfName(t) === pc);
    if (tone) return noteAt(LETTERS.indexOf(tone[0]), absolute);
    const natural = NATURALS.indexOf(pc);
    return noteAt(natural >= 0 ? natural : NATURALS.indexOf(mod12(pc + (flats ? 1 : -1))), absolute);
  };
}

/** A heard melody as full bars: rests between the notes, held notes tied over beats and barlines. */
function heardBars(notes: MelodyNote[], form: number, beatsPerBar: number, spell: (absolute: number, at: number) => NotationNote): { pickup: SheetNote[] | null; bars: SheetNote[][] } {
  const EPS = 0.01;
  const written = notes.map(n => n.midi - 12 + horn().above);
  // As played when it fits the horn, else the nearest octave that does
  const off = (o: number) => written.reduce((n, w) => n + Math.max(0, LOWEST - (w + o * 12)) + Math.max(0, w + o * 12 - HIGHEST), 0);
  const octave = [0, 1, -1, 2, -2].reduce((a, b) => (off(b) < off(a) ? b : a));
  const drawn = written.map((w, i) => {
    let absolute = w + octave * 12;
    while (absolute < LOWEST) absolute += 12;
    while (absolute > HIGHEST + 3) absolute -= 12;
    return spell(absolute, notes[i].at);
  });

  const triplets = new Set(notes.map(n => Math.floor(n.at + EPS)).filter(b => inThirds(notes, b)));
  // In a triplet beat everything falls on its thirds, elsewhere on sixteenths
  const snap = (t: number) => (triplets.has(Math.floor(t + EPS)) ? Math.round(t * 3) / 3 : Math.round(t * 4) / 4);
  const spans = notes.map((n, i) => ({ start: snap(n.at), end: snap(Math.min(n.at + n.beats, notes[i + 1]?.at ?? Infinity)) }));

  const bar = (from: number): SheetNote[] => {
    const to = from + beatsPerBar;
    const out: SheetNote[] = [];
    const add = (start: number, end: number, of: number | null, held: boolean) => {
      const note = of === null ? null : drawn[of];
      const put = (duration: string, dots: number, triplet: boolean) => out.push({ note, duration, dots, triplet, tied: note !== null, of: of ?? undefined });
      let t = start;
      while (t < end - EPS) {
        const beat = Math.floor(t + EPS);
        if (triplets.has(beat)) {
          put('8', 0, true);
          t = Math.round((t + 1 / 3) * 3) / 3;
          continue;
        }
        // Up to the end, or to the next beat that's in triplets
        let until = end;
        for (let b = beat + 1; b < end - EPS && until === end; b++) if (triplets.has(b)) until = b;
        for (const l of lengths(until - t)) put(l.duration, l.dots, false);
        t = until;
      }
      if (!held && out.length) out[out.length - 1].tied = false;
    };
    let t = from;
    spans.forEach((n, i) => {
      const start = Math.max(from, n.start);
      const end = Math.min(to, n.end);
      if (end <= start + EPS || start < t - EPS) return;
      if (start > t + EPS) add(t, start, null, false);
      add(start, end, i, n.end > to + EPS);
      t = end;
    });
    if (t < to - EPS) add(t, to, null, false);
    return out;
  };
  const before = notes.some(n => n.at < -EPS && n.at >= -beatsPerBar / 2 - EPS);
  return {
    // Only what leads into bar 1: from the first note of the half bar before it
    pickup: before ? bar(-beatsPerBar).filter((_, i, all) => all.slice(0, i + 1).some(x => x.note)) : null,
    bars: Array.from({ length: form }, (_, i) => bar(i * beatsPerBar)),
  };
}

/**
 * The sheet for one chorus. `recorded`: the chords this recording plays in each bar of the form ('' = the
 * last one carries on); without them (no timings) the catalog's changes and key stand in. `heard`: the
 * melody written out from that recording, which stands on its bars as they are.
 */
export function leadSheet(
  tune: Pick<Tune, 'id' | 'concertKey' | 'chordChanges' | 'timeSignature'>,
  recorded: string[] | null,
  beatsPerBar = Number((tune.timeSignature ?? '4/4').split('/')[0]) || 4,
  heard?: MelodyNote[]
): LeadSheetData | null {
  const melody = heard ? undefined : melodies[tune.id];
  const form = tune.chordChanges.length;
  if (!form && !melody) return null;
  const match = recorded ? matchRecording(tune.chordChanges, recorded) : { shift: 0, fit: 1, offset: 0 };
  const { shift, fit } = match;
  const offset = heard ? 0 : match.offset;
  // The recording's own chords, unless its head is marked a bar out, or over a stretch without any, or
  // (under a melody) they don't fall on the same bars; then the catalog's, in the recording's key
  const opens = !!recorded?.slice(0, 4).some(b => tokens(b).some(c => rootPc(c) !== null));
  const changes =
    recorded && (heard || (opens && !offset)) && (!melody || fit >= 0.5) ? recorded : tune.chordChanges.map(b => tokensWithHolds(b).map(c => (c === '%' ? c : transposeChord(c, shift))).join(' '));

  const home = KEY.exec(tune.concertKey ?? '');
  // The sheet's own mode wins: it's what the melody is written in
  const mode = (melody ? KEY.exec(melody.key)?.[2] : home?.[2]) ?? 'major';
  const root = home ? transposeChord(home[1], shift) : null;
  const written = root && writtenKeyName(root, mode === 'minor');

  const chordsIn = (i: number) => {
    const names = tokens(changes[i]);
    const starts = chordStarts(names.length, tune.chordChanges[i], beatsPerBar);
    return names.map((c, k) => ({ chord: c, at: Math.round(starts[k] * 2) / 2 / beatsPerBar })); // on a beat or its half
  };
  const symbols = (i: number) =>
    chordsIn(i).map(({ chord, at }) => ({ symbol: writtenChord(chord)?.symbol ?? (/^[NX]$/.test(chord) ? 'N.C.' : chord), at }));
  const lined = (fit >= 0.5 && !(heard && match.offset)) || !recorded || changes !== recorded;
  const shared = {
    offset,
    lined,
    key: written ? `${written} ${mode}` : null,
    keySignature: written ? `${written}${mode === 'minor' ? 'm' : ''}` : 'C',
  };

  if (heard) {
    const spell = spelledIn(written ?? 'C', mode === 'minor');
    const chords = changes.flatMap((_, i) => chordsIn(i).map(c => ({ at: (i + c.at) * beatsPerBar, tones: writtenChord(c.chord)?.tones ?? [] })));
    const { pickup, bars } = heardBars(heard, form, beatsPerBar, (absolute, at) => spell(absolute, chords.findLast(c => c.at <= at + 0.01)?.tones ?? []));
    return {
      kind: 'heard',
      ...shared,
      pickup: pickup && { bar: 0, notes: pickup, chords: [] },
      bars: bars.map((notes, i) => ({ bar: i + 1, notes, chords: symbols(i) })),
    };
  }

  if (melody && written) {
    const move = moverTo(KEY.exec(melody.key)![1], written, [melody.pickup ?? '', ...melody.bars]);
    return {
      kind: 'melody',
      ...shared,
      composer: melody.composer,
      year: melody.year,
      pickup: melody.pickup ? { bar: 0, notes: parseBar(melody.pickup, move), chords: [] } : null,
      bars: melody.bars.map((b, i) => ({ bar: i + 1, notes: parseBar(b, move), chords: symbols(i) })),
    };
  }

  // No melody we may show: the guide-tone line, one note a chord, each as near the last as it can be
  const flat = chordTools(changes.slice(0, form).flatMap(tokens));
  let next = 0;
  let held: NotationNote | null = null;
  let last = 4 * 12 + 11;
  const pitch = (name: string): NotationNote | null => {
    const pc = pcOfName(name);
    if (pc === null) return null;
    const up = mod12(pc - last);
    let absolute = last + (up > 6 ? up - 12 : up);
    // A long line drifts: bring it back inside the staff
    if (absolute < 4 * 12 + 2) absolute += 12;
    if (absolute > 5 * 12 + 7) absolute -= 12;
    last = absolute;
    return noteAt(LETTERS.indexOf(name[0]), absolute);
  };
  const bars = Array.from({ length: form }, (_, i): SheetBar => {
    const here = chordsIn(i);
    const parts: { beats: number; fresh: boolean; note: NotationNote | null }[] = [];
    if (!here.length || here[0].at > 0) parts.push({ beats: (here[0]?.at ?? 1) * beatsPerBar, fresh: false, note: held });
    here.forEach((c, k) => {
      held = pitch(flat[next++].guide);
      parts.push({ beats: ((here[k + 1]?.at ?? 1) - c.at) * beatsPerBar, fresh: true, note: held });
    });
    return {
      bar: i + 1,
      chords: symbols(i),
      notes: parts.flatMap(p =>
        lengths(p.beats).map((l, k, all) => ({ note: p.note, ...l, triplet: false, tied: !!p.note && k < all.length - 1 }))
      ),
    };
  });
  // A bar that only carries the chord on holds its note over
  bars.forEach((b, i) => {
    if (i && !b.chords.length && b.notes[0]?.note) bars[i - 1].notes.at(-1)!.tied = true;
  });
  return { kind: 'guides', ...shared, pickup: null, bars };
}

// Where to get the melody of a song that's still in copyright: licensed alto sax sheets for the tunes
// in the owner's sessions, a search for the rest.
const ALTO_SHEETS: Record<string, string> = {
  'autumn-leaves': 'https://www.sheetmusicdirect.com/en-US/se/ID_No/170821/Product.aspx',
  'all-the-things-you-are': 'https://www.sheetmusicdirect.com/en-US/se/ID_No/114543/Product.aspx',
  airegin: 'https://www.sheetmusicdirect.com/se/ID_No/419089/Product.aspx', // Stan Getz's version
  recordame: 'https://www.sheetmusicdirect.com/en-US/se/ID_No/1260899/Product.aspx',
};
export function licensedSheetUrl(tune: Pick<Tune, 'id' | 'title'>): string {
  const { instrument } = player();
  return (
    (instrument === 'alto' && ALTO_SHEETS[tune.id]) ||
    `https://www.google.com/search?q=${encodeURIComponent(`${tune.title} ${instrument} sax sheet music buy`)}`
  );
}
