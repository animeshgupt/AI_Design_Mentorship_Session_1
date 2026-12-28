// Generates written-pitch music notation for the player's saxophone (see player.ts) from a
// freeform practice-item topic string (e.g. "Major scale – C", "Dominant 7th arpeggio – Bb").
//
// Approach: parse a root note + scale/arpeggio quality out of the topic (assumed to be
// given in concert pitch, since that's how players usually think/talk about keys), then
// transpose the root for the horn (up a major 6th on alto, a major 9th on tenor) and spell
// every scale degree from that written root using a scale-degree formula relative to the
// major scale — this keeps accidental spelling musically sensible instead of naive
// chromatic pitch-class math.

import { concertPc, horn, writtenPc as writtenPcFor } from './player';

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const NATURAL_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

type Quality =
  | 'major'
  | 'naturalMinor'
  | 'melodicMinor'
  | 'harmonicMinor'
  | 'majorPentatonic'
  | 'minorPentatonic'
  | 'blues'
  | 'wholeTone'
  | 'chromatic'
  | 'majorTriad'
  | 'minorTriad'
  | 'dominant7'
  | 'major7'
  | 'minor7'
  | 'diminished7'
  | 'augmented'
  | 'dorian'
  | 'mixolydian'
  | 'locrian'
  | 'phrygian'
  | 'lydian'
  | 'halfDiminished7';

// How to write the line out: up only, down only, or up and back down.
export type Direction = 'up' | 'down' | 'upDown';

export type ParsedItem = {
  concertRoot: string; // e.g. "Bb"
  quality: Quality | 'iiVI';
  label: string; // human-readable, e.g. "Bb major scale"
  direction: Direction;
  // II–V–I only: which versions to write (one line each)
  modes?: ('major' | 'minor')[];
};

// A concert key the brief picked, e.g. "Bb" or "F#" — anything else is ignored.
const KEY_PATTERN = /^[A-G](#|b)?$/;

// Each pattern is a list of (scale degree 1-8, alteration in semitones vs. the major scale
// degree of the same number). Degree 8 is the octave.
const DEGREE_PATTERNS: Record<Exclude<Quality, 'chromatic'>, { degree: number; alter: number }[]> = {
  major: [1, 2, 3, 4, 5, 6, 7, 8].map(degree => ({ degree, alter: 0 })),
  naturalMinor: [
    { degree: 1, alter: 0 },
    { degree: 2, alter: 0 },
    { degree: 3, alter: -1 },
    { degree: 4, alter: 0 },
    { degree: 5, alter: 0 },
    { degree: 6, alter: -1 },
    { degree: 7, alter: -1 },
    { degree: 8, alter: 0 },
  ],
  // Ascending form — 6th and 7th raised relative to natural minor.
  melodicMinor: [
    { degree: 1, alter: 0 },
    { degree: 2, alter: 0 },
    { degree: 3, alter: -1 },
    { degree: 4, alter: 0 },
    { degree: 5, alter: 0 },
    { degree: 6, alter: 0 },
    { degree: 7, alter: 0 },
    { degree: 8, alter: 0 },
  ],
  // 7th raised relative to natural minor; 6th stays flat (the augmented 2nd between 6 and 7 is intentional).
  harmonicMinor: [
    { degree: 1, alter: 0 },
    { degree: 2, alter: 0 },
    { degree: 3, alter: -1 },
    { degree: 4, alter: 0 },
    { degree: 5, alter: 0 },
    { degree: 6, alter: -1 },
    { degree: 7, alter: 0 },
    { degree: 8, alter: 0 },
  ],
  majorPentatonic: [1, 2, 3, 5, 6, 8].map(degree => ({ degree, alter: 0 })),
  minorPentatonic: [
    { degree: 1, alter: 0 },
    { degree: 3, alter: -1 },
    { degree: 4, alter: 0 },
    { degree: 5, alter: 0 },
    { degree: 7, alter: -1 },
    { degree: 8, alter: 0 },
  ],
  blues: [
    { degree: 1, alter: 0 },
    { degree: 3, alter: -1 },
    { degree: 4, alter: 0 },
    { degree: 4, alter: 1 },
    { degree: 5, alter: 0 },
    { degree: 7, alter: -1 },
    { degree: 8, alter: 0 },
  ],
  wholeTone: [
    { degree: 1, alter: 0 },
    { degree: 2, alter: 0 },
    { degree: 3, alter: 0 },
    { degree: 4, alter: 1 },
    { degree: 5, alter: 1 },
    { degree: 6, alter: 1 },
    { degree: 8, alter: 0 },
  ],
  majorTriad: [
    { degree: 1, alter: 0 },
    { degree: 3, alter: 0 },
    { degree: 5, alter: 0 },
    { degree: 8, alter: 0 },
  ],
  minorTriad: [
    { degree: 1, alter: 0 },
    { degree: 3, alter: -1 },
    { degree: 5, alter: 0 },
    { degree: 8, alter: 0 },
  ],
  dominant7: [
    { degree: 1, alter: 0 },
    { degree: 3, alter: 0 },
    { degree: 5, alter: 0 },
    { degree: 7, alter: -1 },
    { degree: 8, alter: 0 },
  ],
  major7: [
    { degree: 1, alter: 0 },
    { degree: 3, alter: 0 },
    { degree: 5, alter: 0 },
    { degree: 7, alter: 0 },
    { degree: 8, alter: 0 },
  ],
  minor7: [
    { degree: 1, alter: 0 },
    { degree: 3, alter: -1 },
    { degree: 5, alter: 0 },
    { degree: 7, alter: -1 },
    { degree: 8, alter: 0 },
  ],
  diminished7: [
    { degree: 1, alter: 0 },
    { degree: 3, alter: -1 },
    { degree: 5, alter: -1 },
    { degree: 6, alter: 0 },
    { degree: 8, alter: 0 },
  ],
  dorian: [
    { degree: 1, alter: 0 },
    { degree: 2, alter: 0 },
    { degree: 3, alter: -1 },
    { degree: 4, alter: 0 },
    { degree: 5, alter: 0 },
    { degree: 6, alter: 0 },
    { degree: 7, alter: -1 },
    { degree: 8, alter: 0 },
  ],
  mixolydian: [
    { degree: 1, alter: 0 },
    { degree: 2, alter: 0 },
    { degree: 3, alter: 0 },
    { degree: 4, alter: 0 },
    { degree: 5, alter: 0 },
    { degree: 6, alter: 0 },
    { degree: 7, alter: -1 },
    { degree: 8, alter: 0 },
  ],
  locrian: [
    { degree: 1, alter: 0 },
    { degree: 2, alter: -1 },
    { degree: 3, alter: -1 },
    { degree: 4, alter: 0 },
    { degree: 5, alter: -1 },
    { degree: 6, alter: -1 },
    { degree: 7, alter: -1 },
    { degree: 8, alter: 0 },
  ],
  phrygian: [
    { degree: 1, alter: 0 },
    { degree: 2, alter: -1 },
    { degree: 3, alter: -1 },
    { degree: 4, alter: 0 },
    { degree: 5, alter: 0 },
    { degree: 6, alter: -1 },
    { degree: 7, alter: -1 },
    { degree: 8, alter: 0 },
  ],
  lydian: [1, 2, 3, 4, 5, 6, 7, 8].map(degree => ({ degree, alter: degree === 4 ? 1 : 0 })),
  halfDiminished7: [
    { degree: 1, alter: 0 },
    { degree: 3, alter: -1 },
    { degree: 5, alter: -1 },
    { degree: 7, alter: -1 },
    { degree: 8, alter: 0 },
  ],
  augmented: [
    { degree: 1, alter: 0 },
    { degree: 3, alter: 0 },
    { degree: 5, alter: 1 },
    { degree: 8, alter: 0 },
  ],
};

const MAJOR_REF = [0, 2, 4, 5, 7, 9, 11, 12]; // semitones for scale degree 1-8

function spellPitchClass(letterIndex: number, targetPc: number): { letter: string; accidental: number } {
  const letter = LETTERS[((letterIndex % 7) + 7) % 7];
  const natural = NATURAL_PC[letter];
  let diff = (((targetPc - natural) % 12) + 12) % 12;
  if (diff > 6) diff -= 12;
  return { letter, accidental: diff };
}

const ACCIDENTAL_SUFFIX: Record<number, string> = { [-2]: 'bb', [-1]: 'b', 0: '', 1: '#', 2: '##' };

function parseDirection(lower: string): Direction {
  const asc = /ascend/.test(lower);
  const desc = /descend/.test(lower);
  if (desc && !asc && !/both/.test(lower)) return 'down';
  if (desc || /both|up and down|up & down/.test(lower)) return 'upDown';
  return 'up';
}

/**
 * @param fallbackKey concert key chosen by the session brief, used when the topic itself
 *   doesn't name one (e.g. "Major triads", "II–V–I patterns"). A key in the topic always wins.
 */
export function parseTechniqueItem(topic: string, fallbackKey?: string): ParsedItem | null {
  // Strip the "(Eb sax)" annotation some topics carry — it's a reminder, not the root note.
  const cleaned = topic.replace(/\(\s*e\s*b\s*sax\s*\)/gi, '');
  const lower = cleaned.toLowerCase();

  const rootMatch = cleaned.match(/(?<![A-Za-z])([A-G])(#|b)?(?![A-Za-z])/);
  const concertRoot = rootMatch
    ? rootMatch[1].toUpperCase() + (rootMatch[2] ?? '')
    : fallbackKey && KEY_PATTERN.test(fallbackKey)
      ? fallbackKey
      : null;
  if (!concertRoot) return null;

  const direction = parseDirection(lower);

  // II–V–I (also written ii-V-I, 2-5-1, 251). Major unless the topic says minor; both if it says both.
  if (/\bii\s*[–—-]\s*v\s*[–—-]\s*i\b|\b2\s*[–—-]\s*5\s*[–—-]\s*1\b|\b251\b/.test(lower)) {
    const hasMinor = /minor/.test(lower);
    const hasMajor = /major/.test(lower);
    const modes: ('major' | 'minor')[] = hasMinor && !hasMajor ? ['minor'] : hasMinor ? ['major', 'minor'] : ['major'];
    return { concertRoot, quality: 'iiVI', label: `${concertRoot} II–V–I`, direction, modes };
  }

  const isArpeggio = /arpeggio|triad|chord/.test(lower);
  const isScale = /scale|\b(dorian|phrygian|lydian|mixolydian|aeolian|locrian)\b/.test(lower);
  if (!isArpeggio && !isScale) return null;

  let quality: Quality | null = null;
  let qualityLabel = '';

  if (isArpeggio) {
    if (/half[- ]?diminished|m7b5|ø/.test(lower)) {
      quality = 'halfDiminished7';
      qualityLabel = 'half-diminished arpeggio';
    } else if (/diminished/.test(lower)) {
      quality = 'diminished7';
      qualityLabel = 'diminished 7th arpeggio';
    } else if (/augmented/.test(lower)) {
      quality = 'augmented';
      qualityLabel = 'augmented arpeggio';
    } else if (/dominant/.test(lower) || (/7th|seventh/.test(lower) && !/major|minor/.test(lower))) {
      quality = 'dominant7';
      qualityLabel = 'dominant 7th arpeggio';
    } else if (/major/.test(lower) && /7th|seventh/.test(lower)) {
      quality = 'major7';
      qualityLabel = 'major 7th arpeggio';
    } else if (/minor/.test(lower) && /7th|seventh/.test(lower)) {
      quality = 'minor7';
      qualityLabel = 'minor 7th arpeggio';
    } else if (/minor/.test(lower)) {
      quality = 'minorTriad';
      qualityLabel = 'minor arpeggio';
    } else {
      quality = 'majorTriad';
      qualityLabel = 'major arpeggio';
    }
  } else {
    if (/\b(lydian|phrygian) dominant\b/.test(lower)) {
      return null; // their own scales, which this can't write: nothing beats the wrong notes
    } else if (/\baeolian\b/.test(lower)) {
      quality = 'naturalMinor';
      qualityLabel = 'aeolian scale';
    } else if (/\bphrygian\b/.test(lower)) {
      quality = 'phrygian';
      qualityLabel = 'phrygian scale';
    } else if (/\blydian\b/.test(lower)) {
      quality = 'lydian';
      qualityLabel = 'lydian scale';
    } else if (/\bdorian\b/.test(lower)) {
      quality = 'dorian';
      qualityLabel = 'dorian scale';
    } else if (/\bmixolydian\b/.test(lower)) {
      quality = 'mixolydian';
      qualityLabel = 'mixolydian scale';
    } else if (/\blocrian\b/.test(lower)) {
      quality = 'locrian';
      qualityLabel = 'locrian scale';
    } else if (/chromatic/.test(lower)) {
      quality = 'chromatic';
      qualityLabel = 'chromatic scale';
    } else if (/whole.?tone/.test(lower)) {
      quality = 'wholeTone';
      qualityLabel = 'whole tone scale';
    } else if (/blues/.test(lower)) {
      quality = 'blues';
      qualityLabel = 'blues scale';
    } else if (/pentatonic/.test(lower) && /minor/.test(lower)) {
      quality = 'minorPentatonic';
      qualityLabel = 'minor pentatonic scale';
    } else if (/pentatonic/.test(lower)) {
      quality = 'majorPentatonic';
      qualityLabel = 'major pentatonic scale';
    } else if (/melodic/.test(lower) && /minor/.test(lower)) {
      quality = 'melodicMinor';
      qualityLabel = 'melodic minor scale';
    } else if (/harmonic/.test(lower) && /minor/.test(lower)) {
      quality = 'harmonicMinor';
      qualityLabel = 'harmonic minor scale';
    } else if (/minor/.test(lower)) {
      quality = 'naturalMinor';
      qualityLabel = 'natural minor scale';
    } else {
      quality = 'major';
      qualityLabel = 'major scale';
    }
  }

  if (!quality) return null;

  return { concertRoot, quality, label: `${concertRoot} ${qualityLabel}`, direction };
}

export type NotationNote = {
  key: string; // VexFlow key string, e.g. "a/4", "c#/5"
  accidental: number; // semitone offset shown as an accidental (0 = none)
  chordSymbol?: string; // printed above this note — marks the start of a chord
};

export type NoteValue = 'w' | '8' | '16';

export type NotationLine = {
  label?: string; // e.g. "Major" / "Minor" when one item has several lines
  notes: NotationNote[];
  barEvery?: number; // draw a barline after every N notes (one chord per bar)
  value?: NoteValue; // how long each note is; a quarter if not set
  stacked?: boolean; // all the notes sound together: one chord, stacked on the staff
  keySignature?: string; // a major key's signature at the start, e.g. "D" (written)
  chords?: NotationNote[][]; // stacked chords, one a bar (used instead of notes)
};

export type NotationData = {
  lines: NotationLine[];
  concertLabel: string;
  writtenLabel: string;
};

// Readable written key per pitch class: the spelling with the fewest sharps/flats.
// Minor keys differ where the major spelling would be awkward (C# minor, not Db minor).
const READABLE_MAJOR_KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const READABLE_MINOR_KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const MINOR_QUALITIES = new Set<ParsedItem['quality']>([
  'naturalMinor',
  'melodicMinor',
  'harmonicMinor',
  'minorPentatonic',
  'blues',
  'minorTriad',
  'minor7',
  'diminished7',
  'dorian',
  'phrygian',
  'locrian',
  'halfDiminished7',
]);

/**
 * Concert key → the player's written key name, spelled readably (on alto, concert F → "D", F# → "Eb").
 * The single source for key names shown to the player, so text and notation can't disagree.
 */
export function writtenKeyName(concertKey: string, minor = false): string | null {
  if (!KEY_PATTERN.test(concertKey)) return null;
  const acc = concertKey[1] === '#' ? 1 : concertKey[1] === 'b' ? -1 : 0;
  const writtenPc = writtenPcFor(NATURAL_PC[concertKey[0]] + acc);
  return (minor ? READABLE_MINOR_KEYS : READABLE_MAJOR_KEYS)[writtenPc];
}

// The titles tunePrep.ts gives a tune's practice items name the CONCERT key, because the notation is
// worked out from them: "E minor II–V–I – Autumn Leaves", "D mixolydian scale (then G7, C7) – …".
const TUNE_ITEM_TITLE = /^([A-G][#b]?) ((?:major|minor) II[–-]V[–-]I|[a-z ]+ scale(?: \(then [^)]*\))?) – /;
const MINOR_TITLE = /minor|dorian|phrygian|aeolian|locrian/;

/** The concert key a tune's practice item names in its stored title, if it names one. */
export const titleKey = (topic: string): string | undefined => TUNE_ITEM_TITLE.exec(topic)?.[1];

/** The tune at the end of a title tunePrep.ts gave ("… – Autumn Leaves"), if it's one of those. */
export const tuneOfTitle = (topic: string): string | undefined =>
  /^Guide tones \(3rds and 7ths\) through the changes – (.+)$/.exec(topic)?.[1] ?? (topic.slice(TUNE_ITEM_TITLE.exec(topic)?.[0].length ?? topic.length) || undefined);

// A title that is only a scale, arpeggio or II–V–I in a key ("Bb blues scale") gets its notes from that
// key too, read as concert. Anything looser ("Blues licks in F") is left as you wrote it.
const NOTES_TITLE =
  /^([A-G][#b]?) ((?:[a-z0-9-]+ ){0,3}(?:scale|arpeggio|triad|dorian|phrygian|lydian|mixolydian|aeolian|locrian|II[–-]V[–-]I)(?:, (?:up|down|ascending|descending)[a-z ]*)?)$/i;

const isMinorItem = (p: ParsedItem | null) =>
  !!p && (p.quality === 'iiVI' ? !!p.modes && !p.modes.includes('major') : MINOR_QUALITIES.has(p.quality));

function rekeyTitle(topic: string, rename: (root: string, minor: boolean) => string | null): string {
  const plain = NOTES_TITLE.exec(topic);
  const parsed = plain && parseTechniqueItem(topic);
  if (parsed) return `${rename(plain[1], isMinorItem(parsed)) ?? plain[1]} ${plain[2]}`;
  const m = TUNE_ITEM_TITLE.exec(topic);
  if (!m) return topic;
  const rest = m[2].replace(/([A-G][#b]?)7/g, (all, root) => `${rename(root, false) ?? all.slice(0, -1)}7`);
  return `${rename(m[1], MINOR_TITLE.test(m[2])) ?? m[1]} ${rest} – ${topic.slice(m[0].length)}`;
}

/**
 * A practice item's title as the player reads it: in the written key for their horn. For display
 * only. Everything that reads a key out of a title (the notation, the coach, the plan) needs the
 * stored title, so never pass this one on or save it.
 */
export const shownTitle = (topic: string): string => rekeyTitle(topic, writtenKeyName);

/** Back from a title the player edited to the one to store. */
export const storedTitle = (shown: string): string => rekeyTitle(shown, root => {
  const concert = concertNameFor(root);
  // Written Gb on alto is concert Bbb, which no title can name: store A
  return concert && concert.length > 2 ? CONCERT_KEYS[parseNoteName(concert)!.pc] : concert;
});

// Lowest written note on a saxophone (Bb3) — keep generated lines at or above it.
const LOWEST_WRITTEN = 3 * 12 + 10;

function spellNote(letterIndex: number, absolute: number): NotationNote {
  const pc = ((absolute % 12) + 12) % 12;
  const { letter, accidental } = spellPitchClass(letterIndex, pc);
  // Octave follows the letter, not the raw semitone count (B#3 is the same pitch as C4).
  const natural = NATURAL_PC[letter];
  const octave = Math.round((absolute - accidental - natural) / 12);
  return { key: `${letter.toLowerCase()}${ACCIDENTAL_SUFFIX[accidental] ?? ''}/${octave}`, accidental };
}

/** A written note from a letter (index into C D E F G A B, any octave) and an absolute pitch
 *  (12 × octave + pitch class, written). Used by the pattern coach. */
export function noteAt(letterIndex: number, absolute: number): NotationNote {
  return spellNote(letterIndex, absolute);
}

/** "Bb3" or "F#5" as a note on the staff. */
export function writtenNote(name: string): NotationNote {
  const [, pitch, octave] = /^([A-G][#b]?)(\d)$/.exec(name)!;
  return { key: `${pitch.toLowerCase()}/${octave}`, accidental: pitch.endsWith('#') ? 1 : pitch.endsWith('b') ? -1 : 0 };
}

const BEATS: Record<NoteValue, number> = { w: 4, '8': 0.5, '16': 0.25 };

/** When each note starts and how long it lasts, in beats; undefined when they're all quarters. */
export function lineRhythm({ lines }: NotationData): { notes: { at: number; beats: number }[]; beats: number } | undefined {
  if (!lines.some(l => l.value)) return undefined;
  let at = 0;
  const notes = lines.flatMap(l =>
    l.notes.map(() => {
      const beats = l.value ? BEATS[l.value] : 1;
      at += beats;
      return { at: at - beats, beats };
    })
  );
  return { notes, beats: at };
}

/** A written note's absolute pitch (12 × octave + pitch class) and letter index (C = 0). */
export function notePosition(n: NotationNote): { absolute: number; letterIndex: number } {
  const [pitch, octave] = n.key.split('/');
  const letter = pitch[0].toUpperCase();
  return { absolute: Number(octave) * 12 + NATURAL_PC[letter] + n.accidental, letterIndex: LETTERS.indexOf(letter) };
}

export function noteName(n: NotationNote): string {
  const [pitch] = n.key.split('/');
  return pitch[0].toUpperCase() + pitch.slice(1);
}

// Up the line, then back down without repeating the top note.
function applyDirection(notes: NotationNote[], direction: Direction): NotationNote[] {
  if (direction === 'down') return [...notes].reverse();
  if (direction === 'upDown') return [...notes, ...[...notes].reverse().slice(1)];
  return notes;
}

// Chord tones as (degree, alteration vs. the major-scale degree), arpeggiated 1-3-5-7.
const CHORD_TONES: Record<'m7' | '7' | 'maj7' | 'm7b5', { degree: number; alter: number }[]> = {
  m7: [{ degree: 1, alter: 0 }, { degree: 3, alter: -1 }, { degree: 5, alter: 0 }, { degree: 7, alter: -1 }],
  '7': [{ degree: 1, alter: 0 }, { degree: 3, alter: 0 }, { degree: 5, alter: 0 }, { degree: 7, alter: -1 }],
  maj7: [{ degree: 1, alter: 0 }, { degree: 3, alter: 0 }, { degree: 5, alter: 0 }, { degree: 7, alter: 0 }],
  m7b5: [{ degree: 1, alter: 0 }, { degree: 3, alter: -1 }, { degree: 5, alter: -1 }, { degree: 7, alter: -1 }],
};

const CHORD_SUFFIX: Record<keyof typeof CHORD_TONES, string> = { m7: 'm7', '7': '7', maj7: 'maj7', m7b5: 'm7♭5' };

// One II–V–I line: ii on degree 2, V on degree 5 (placed a 4th below the tonic when that's in
// range, so the line doesn't climb out of the comfortable register), I on the tonic.
function iiVILine(tonicLetter: number, tonicAbs: number, mode: 'major' | 'minor'): NotationLine {
  const vBelow = tonicAbs - 5;
  const chords: { letterOffset: number; rootAbs: number; type: keyof typeof CHORD_TONES }[] = [
    { letterOffset: 1, rootAbs: tonicAbs + 2, type: mode === 'major' ? 'm7' : 'm7b5' },
    { letterOffset: vBelow >= LOWEST_WRITTEN ? -3 : 4, rootAbs: vBelow >= LOWEST_WRITTEN ? vBelow : tonicAbs + 7, type: '7' },
    { letterOffset: 0, rootAbs: tonicAbs, type: mode === 'major' ? 'maj7' : 'm7' },
  ];

  const notes: NotationNote[] = [];
  for (const chord of chords) {
    const rootLetter = tonicLetter + chord.letterOffset;
    CHORD_TONES[chord.type].forEach(({ degree, alter }, i) => {
      const note = spellNote(rootLetter + degree - 1, chord.rootAbs + MAJOR_REF[degree - 1] + alter);
      if (i === 0) note.chordSymbol = `${noteName(note)}${CHORD_SUFFIX[chord.type]}`;
      notes.push(note);
    });
  }
  return { label: mode === 'major' ? 'Major' : 'Minor', notes, barEvery: 4 };
}

const QUALITY_LABEL: Record<Quality, string> = {
  major: 'major scale',
  naturalMinor: 'natural minor scale',
  melodicMinor: 'melodic minor scale',
  harmonicMinor: 'harmonic minor scale',
  majorPentatonic: 'major pentatonic scale',
  minorPentatonic: 'minor pentatonic scale',
  blues: 'blues scale',
  wholeTone: 'whole tone scale',
  chromatic: 'chromatic scale',
  majorTriad: 'major arpeggio',
  minorTriad: 'minor arpeggio',
  dominant7: 'dominant 7th arpeggio',
  major7: 'major 7th arpeggio',
  minor7: 'minor 7th arpeggio',
  diminished7: 'diminished 7th arpeggio',
  augmented: 'augmented arpeggio',
  dorian: 'dorian scale',
  mixolydian: 'mixolydian scale',
  locrian: 'locrian scale',
  phrygian: 'phrygian scale',
  lydian: 'lydian scale',
  halfDiminished7: 'half-diminished arpeggio',
};

export function generateNotation(parsed: ParsedItem): NotationData {
  const rootLetterChar = parsed.concertRoot[0];
  const rootAccidentalChar = parsed.concertRoot.slice(1);
  const concertAccidental = rootAccidentalChar === '#' ? 1 : rootAccidentalChar === 'b' ? -1 : 0;
  const rootConcertPc = NATURAL_PC[rootLetterChar] + concertAccidental;

  // Transpose for the horn, then spell the written key the way a player would read it: on alto,
  // concert F# gives written Eb, not D# (which needs double sharps).
  const writtenPc = writtenPcFor(rootConcertPc);
  const preferred = (isMinorItem(parsed) ? READABLE_MINOR_KEYS : READABLE_MAJOR_KEYS)[writtenPc];
  const writtenLetterIndex = LETTERS.indexOf(preferred[0]);
  const writtenRoot = spellPitchClass(writtenLetterIndex, writtenPc);

  // Written root in octave 4 (the horn's comfortable middle register); a scale or arpeggio then
  // spans at most up to the octave above, well inside the horn's range.
  const baseOctave = 4;
  const rootAbsolute = baseOctave * 12 + writtenPc;
  const writtenRootName = `${writtenRoot.letter}${ACCIDENTAL_SUFFIX[writtenRoot.accidental] ?? ''}`;

  if (parsed.quality === 'iiVI') {
    const lines = (parsed.modes ?? ['major']).map(mode => {
      const line = iiVILine(writtenLetterIndex, rootAbsolute, mode);
      // Each chord's notes go up (or up-and-down) on their own; the chord order stays ii → V → I.
      if (parsed.direction === 'up') return line;
      const notes: NotationNote[] = [];
      for (let i = 0; i < line.notes.length; i += 4) {
        const chord = line.notes.slice(i, i + 4);
        const shaped = applyDirection(chord.map(n => ({ ...n, chordSymbol: undefined })), parsed.direction);
        shaped[0].chordSymbol = chord[0].chordSymbol; // symbol stays on the chord's first written note
        notes.push(...shaped);
      }
      // One chord per bar: 4 notes going one way, 7 going up and back down
      return { ...line, notes, barEvery: parsed.direction === 'upDown' ? 7 : 4 };
    });
    const modeText = (parsed.modes ?? ['major']).join(' + ');
    return {
      lines: lines.length > 1 ? lines : lines.map(l => ({ ...l, label: undefined })),
      concertLabel: `II–V–I in ${parsed.concertRoot} (${modeText}), concert pitch`,
      writtenLabel: `II–V–I in ${writtenRootName} (${modeText})`,
    };
  }

  const notes: NotationNote[] = [];

  if (parsed.quality === 'chromatic') {
    for (let semitone = 0; semitone <= 12; semitone++) {
      // Ascend using the written root's letter progression, picking the nearest sensible letter.
      const letterIndex = writtenLetterIndex + Math.round((semitone / 12) * 7);
      notes.push(spellNote(letterIndex, rootAbsolute + semitone));
    }
  } else {
    for (const { degree, alter } of DEGREE_PATTERNS[parsed.quality]) {
      notes.push(spellNote(writtenLetterIndex + (degree - 1), rootAbsolute + MAJOR_REF[degree - 1] + alter));
    }
  }

  const directionText = parsed.direction === 'upDown' ? ', up and down' : parsed.direction === 'down' ? ', descending' : '';

  return {
    lines: [{ notes: applyDirection(notes, parsed.direction) }],
    concertLabel: `${parsed.concertRoot} ${QUALITY_LABEL[parsed.quality]}${directionText}, concert pitch`,
    // Written pitch first (what the player reads and fingers); concert key kept small for reference
    writtenLabel: `${writtenRootName} ${QUALITY_LABEL[parsed.quality]}${directionText}`,
  };
}

// ---------------------------------------------------------------------------
// Foundations: spell any degree formula ("1 2 b3 4 5 6 b7", "1 3 5 b7 b9") from a
// concert root, in written pitch. Additive helpers used by FoundationsView;
// nothing above depends on them.

/** The 12 concert keys offered in the Foundations key picker. */
export const CONCERT_KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

type Step = { degree: number; alter: number };

function parseFormula(formula: string): Step[] {
  const steps: Step[] = [];
  for (const token of formula.trim().split(/\s+/)) {
    const m = /^(bb|b|##|#)?(\d+)$/.exec(token);
    if (!m) continue;
    const alter = ({ bb: -2, b: -1, '##': 2, '#': 1 } as Record<string, number>)[m[1] ?? ''] ?? 0;
    steps.push({ degree: Number(m[2]), alter });
  }
  return steps;
}

// Semitones above the root for a degree (9 = 2 an octave up) plus its alteration.
function stepSemitones({ degree, alter }: Step): number {
  const d = (degree - 1) % 7;
  return MAJOR_REF[d] + 12 * Math.floor((degree - 1) / 7) + alter;
}

function parseNoteName(name: string): { letterIndex: number; pc: number } | null {
  const m = /^([A-G])(bb|b|##|#)?$/.exec(name);
  if (!m) return null;
  const acc = ({ bb: -2, b: -1, '##': 2, '#': 1 } as Record<string, number>)[m[2] ?? ''] ?? 0;
  return { letterIndex: LETTERS.indexOf(m[1]), pc: (((NATURAL_PC[m[1]] + acc) % 12) + 12) % 12 };
}

function nameOf(letterIndex: number, pc: number): string {
  const { letter, accidental } = spellPitchClass(letterIndex, pc);
  return `${letter}${ACCIDENTAL_SUFFIX[accidental] ?? ''}`;
}

export type SpelledFormula = {
  writtenRoot: string; // e.g. "A" for concert C on alto
  names: string[]; // written note names in formula order, e.g. ["A", "B", "C", ...]
  notes: NotationNote[]; // the same notes for the staff, root in octave 4
  semitones: number[]; // each note's distance above the root, for sorting chord tones
};

/**
 * Spell a degree formula from a concert root, in the player's written pitch.
 * The written root's spelling (A# vs Bb) is whichever needs the fewest accidentals
 * across the whole formula, avoiding double sharps/flats where another spelling can;
 * ties go to the readable key spelling used everywhere else.
 */
export type Accidentals = 'sharp' | 'flat';

/**
 * Whether a written key's signature uses sharps or flats ("F#" minor → sharp, "Bb" → flat);
 * undefined for C major / A minor. Lets chords inside a key area be spelled to match it.
 */
export function keyAccidentals(writtenKey: string, minor = false): Accidentals | undefined {
  const k = parseNoteName(writtenKey);
  if (!k) return undefined;
  // Position on the circle of fifths from C (major) / A (minor): 1..6 sharps, -1..-6 flats
  const majorPc = minor ? (k.pc + 3) % 12 : k.pc;
  const fifths = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5][majorPc];
  const named = /#/.test(writtenKey) ? 'sharp' : /b/.test(writtenKey.slice(1)) ? 'flat' : undefined;
  return named ?? (fifths > 0 ? 'sharp' : fifths < 0 ? 'flat' : undefined);
}

/** @param prefer spell the root with sharps or flats (the key area's signature) when both are readable */
export function spellFormula(concertRoot: string, formula: string, prefer?: Accidentals): SpelledFormula | null {
  const root = parseNoteName(concertRoot);
  const steps = parseFormula(formula);
  if (!root || steps.length === 0) return null;
  const writtenPc = writtenPcFor(root.pc);
  const readable = READABLE_MAJOR_KEYS[writtenPc];

  let best: { score: number; letterIndex: number } | null = null;
  for (let letterIndex = 0; letterIndex < 7; letterIndex++) {
    const rootAcc = spellPitchClass(letterIndex, writtenPc).accidental;
    if (Math.abs(rootAcc) > 1) continue;
    let score = 0;
    for (const step of steps) {
      const acc = Math.abs(spellPitchClass(letterIndex + step.degree - 1, writtenPc + stepSemitones(step)).accidental);
      score += acc + (acc >= 2 ? 5 : 0);
    }
    if (LETTERS[letterIndex] !== readable[0]) score += 0.5; // tie-break toward the readable key
    // In a sharp key, C#7 not Db7 (and the reverse in a flat key)
    if (prefer && rootAcc !== 0 && (rootAcc > 0) !== (prefer === 'sharp')) score += 3;
    if (!best || score < best.score) best = { score, letterIndex };
  }
  if (!best) return null;

  const rootAbsolute = 4 * 12 + writtenPc;
  const notes = steps.map(step => spellNote(best.letterIndex + step.degree - 1, rootAbsolute + stepSemitones(step)));
  return {
    writtenRoot: nameOf(best.letterIndex, writtenPc),
    names: notes.map(noteName),
    notes,
    semitones: steps.map(stepSemitones),
  };
}

/** Concert key → its written name spelled the same way spellFormula spells the root. */
export function concertNameFor(writtenRoot: string): string | null {
  const w = parseNoteName(writtenRoot);
  if (!w) return null;
  return nameOf(w.letterIndex + 7 - horn().letters, concertPc(w.pc));
}

/**
 * For a mode on `degree` of a parent scale: the parent scale's root, written and concert.
 * E.g. on alto, concert C Dorian (written A Dorian), degree 2 of major → { written: "G", concert: "Bb" }.
 */
export function modeParentRoot(
  writtenModeRoot: string,
  degree: number,
  parentFormula: string,
): { written: string; concert: string } | null {
  const w = parseNoteName(writtenModeRoot);
  const step = parseFormula(parentFormula)[degree - 1];
  if (!w || !step) return null;
  const written = nameOf(w.letterIndex - (degree - 1), w.pc - stepSemitones(step));
  return { written, concert: concertNameFor(written) ?? '' };
}

const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7 };

/**
 * Written chord roots for roman numerals ("ii", "bVII", "#iv") in a concert key.
 * The written tonic uses the readable key spelling (minor spelling for minor keys).
 */
export function progressionRoots(
  concertTonic: string,
  numerals: string[],
  minor = false,
): { writtenTonic: string; roots: string[] } | null {
  const writtenTonic = writtenKeyName(concertTonic, minor);
  const t = writtenTonic && parseNoteName(writtenTonic);
  if (!writtenTonic || !t) return null;
  const roots = numerals.map(numeral => {
    const m = /^(b|#)?([ivIV]+)$/.exec(numeral);
    const degree = m ? ROMAN[m[2].toLowerCase()] : undefined;
    if (!m || !degree) return '?';
    const alter = m[1] === 'b' ? -1 : m[1] === '#' ? 1 : 0;
    return nameOf(t.letterIndex + degree - 1, t.pc + MAJOR_REF[degree - 1] + alter);
  });
  return { writtenTonic, roots };
}
