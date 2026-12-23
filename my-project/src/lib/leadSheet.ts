// The sheet music the app writes for a tune, to match the recording that's playing: in the key the
// recording is in, with the changes it plays, at written pitch for the player's horn. It carries the
// published melody where the song is out of copyright (data/tunes/melodies.json, see
// scripts/import-melodies.py) and a guide-tone line everywhere else. Client-safe, no drawing here.

import raw from '../../data/tunes/melodies.json';
import { chordStarts } from './chordRun';
import { writtenChord } from './chords';
import { noteAt, notePosition, writtenKeyName, type NotationNote } from './notation';
import { pcOfName } from './pitch';
import { player } from './player';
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
};
export type SheetBar = {
  bar: number; // of the form, 1-based; 0 = the pickup
  notes: SheetNote[];
  chords: { symbol: string; at: number }[]; // at: how far into the bar, 0 to 1
};
export type LeadSheetData = {
  kind: 'melody' | 'guides';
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

/** Major, minor or dominant: enough to tell whether two chords do the same job. */
const quality = (chord: string) => (/:(min|hdim|dim)/.test(chord) ? 'm' : /:(7|9|13|\(3,.*b7)/.test(chord) ? '7' : 'M');

/** The chords in order, holds and repeats left out, as pitch class and quality. */
function progression(bars: string[]): { pc: number; quality: string }[] {
  const out: { pc: number; quality: string }[] = [];
  for (const chord of bars.flatMap(tokens)) {
    const pc = rootPc(chord);
    const last = out.at(-1);
    if (pc !== null && !(last?.pc === pc && last.quality === quality(chord))) out.push({ pc, quality: quality(chord) });
  }
  return out;
}

/**
 * How a recording sits against the catalog's changes: `shift`, how many semitones it is above them
 * (recordings of one tune are in many keys), and `fit`, the share of bars that play the same chord then.
 * The key comes from the chord moves both share, wherever they fall, since a head can be marked a bar
 * early or played at half time; `fit` counts the bars exactly where they stand, unless they agree
 * better a bar or two over: `offset`, how far on in the form the recording's first bar is.
 */
export function matchRecording(catalog: string[], recorded: string[]): { shift: number; fit: number; offset: number } {
  const moves = (chords: ReturnType<typeof progression>, up: number) => {
    const count = new Map<string, number>();
    chords.slice(1).forEach((c, i) => {
      const move = `${mod12(chords[i].pc + up)}${chords[i].quality}>${mod12(c.pc + up)}${c.quality}`;
      count.set(move, (count.get(move) ?? 0) + 1);
    });
    return count;
  };
  const theirs = moves(progression(recorded), 0);
  const home = progression(catalog);
  let shift = 0;
  let most = 0;
  for (let up = 0; up < 12; up++) {
    const shared = [...moves(home, up)].reduce((n, [move, times]) => n + Math.min(times, theirs.get(move) ?? 0), 0);
    if (shared > most) [shift, most] = [up, shared]; // the catalog's own key wins a tie
  }
  const fitAt = (offset: number) => {
    let same = 0;
    let compared = 0;
    catalog.forEach((bar, i) => {
      const a = rootPc(tokens(bar)[0]);
      const b = rootPc(tokens(recorded[i - offset])[0]);
      if (a === null || b === null) return;
      compared++;
      if (mod12(a + shift) === b) same++;
    });
    return compared ? same / compared : 0;
  };
  const fits = [0, 1, -1, 2, -2].map(offset => ({ offset, fit: fitAt(offset) }));
  const [here] = fits;
  const best = fits.reduce((a, b) => (b.fit > a.fit ? b : a));
  return { shift, ...(here.fit < 0.5 && best.fit >= 0.5 ? best : here) };
}

const KEY = /^([A-G][#b]?) (major|minor)$/;

/** Moves a note by letters and semitones together, so it stays spelled in the new key. */
function moved(name: string, octave: number, letters: number, semitones: number): NotationNote {
  const from = notePosition({ key: `${name.toLowerCase()}/${octave}`, accidental: [...name.slice(1)].reduce((n, c) => n + (c === '#' ? 1 : -1), 0) });
  const letter = from.letterIndex + letters;
  const note = noteAt(letter, from.absolute + semitones);
  // A double sharp or flat reads worse than its plain neighbour
  return Math.abs(note.accidental) > 1 ? noteAt(letter + Math.sign(note.accidental), from.absolute + semitones) : note;
}

function parseBar(bar: string, move: (name: string, octave: number) => NotationNote): SheetNote[] {
  return bar.split(' ').map(token => {
    const m = /^(?:r|([A-G][#b]*)(\d))\/(w|h|q|8|16)(\.*)(t?)(~?)$/.exec(token);
    if (!m) throw new Error(`Can't read the note "${token}"`);
    return { note: m[1] ? move(m[1], Number(m[2])) : null, duration: m[3], dots: m[4].length, triplet: !!m[5], tied: !!m[6] };
  });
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

/**
 * The sheet for one chorus. `recorded`: the chords this recording plays in each bar of the form ('' = the
 * last one carries on); without them (no timings) the catalog's changes and key stand in.
 */
export function leadSheet(
  tune: Pick<Tune, 'id' | 'concertKey' | 'chordChanges' | 'timeSignature'>,
  recorded: string[] | null,
  beatsPerBar = Number((tune.timeSignature ?? '4/4').split('/')[0]) || 4
): LeadSheetData | null {
  const melody = melodies[tune.id];
  const form = tune.chordChanges.length;
  if (!form && !melody) return null;
  const { shift, fit, offset } = recorded ? matchRecording(tune.chordChanges, recorded) : { shift: 0, fit: 1, offset: 0 };
  // The recording's own chords, unless its head is marked a bar out, or over a stretch without any, or
  // (under a melody) they don't fall on the same bars; then the catalog's, in the recording's key
  const opens = !!recorded?.slice(0, 4).some(b => tokens(b).some(c => rootPc(c) !== null));
  const changes =
    recorded && opens && !offset && (!melody || fit >= 0.5) ? recorded : tune.chordChanges.map(b => tokensWithHolds(b).map(c => (c === '%' ? c : transposeChord(c, shift))).join(' '));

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
  const lined = fit >= 0.5 || !recorded || changes !== recorded;
  const shared = {
    offset,
    lined,
    key: written ? `${written} ${mode}` : null,
    keySignature: written ? `${written}${mode === 'minor' ? 'm' : ''}` : 'C',
  };

  if (melody && written) {
    const from = KEY.exec(melody.key)![1];
    const letters = LETTERS.indexOf(written[0]) - LETTERS.indexOf(from[0]);
    const letterUp = ((letters % 7) + 7) % 7;
    // G to Gb is no letters and a semitone down, not eleven up
    const away = mod12(pcOfName(written)! - pcOfName(from)!);
    const plain = [0, 2, 4, 5, 7, 9, 11][letterUp];
    const semitones = away - plain > 6 ? away - 12 : plain - away > 6 ? away + 12 : away;
    // The octave: as high as the horn's easy range allows, so the low notes stay on it
    const all = [melody.pickup ?? '', ...melody.bars].flatMap(b => (b ? parseBar(b, (n, o) => moved(n, o, letterUp, semitones)) : []));
    const heights = all.flatMap(n => (n.note ? [notePosition(n.note).absolute] : []));
    const octaves = [-2, -1, 0, 1, 2].map(o => {
      const out = Math.max(0, LOWEST - (Math.min(...heights) + o * 12)) + Math.max(0, Math.max(...heights) + o * 12 - HIGHEST);
      const centre = heights.reduce((a, b) => a + b, 0) / heights.length + o * 12;
      return { o, cost: out * 100 + Math.abs(centre - (4 * 12 + 11)) }; // B4, the middle line
    });
    const { o } = octaves.reduce((a, b) => (b.cost < a.cost ? b : a));
    const move = (n: string, octave: number) => moved(n, octave + o, letterUp, semitones);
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
// in Ani's sessions, a search for the rest.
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
