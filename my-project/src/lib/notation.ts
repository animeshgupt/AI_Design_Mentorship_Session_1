// Generates written-pitch music notation for Eb alto saxophone from a
// freeform practice-item topic string (e.g. "Major scale – C", "Dominant 7th arpeggio – Bb").
//
// Approach: parse a root note + scale/arpeggio quality out of the topic (assumed to be
// given in concert pitch, since that's how players usually think/talk about keys), then
// transpose the root up a major 6th (the standard Eb alto sax transposition) and spell
// every scale degree from that written root using a scale-degree formula relative to the
// major scale — this keeps accidental spelling musically sensible instead of naive
// chromatic pitch-class math.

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
  | 'augmented';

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
  const isScale = /scale/.test(lower);
  if (!isArpeggio && !isScale) return null;

  let quality: Quality | null = null;
  let qualityLabel = '';

  if (isArpeggio) {
    if (/diminished/.test(lower)) {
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
    if (/chromatic/.test(lower)) {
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

export type NotationLine = {
  label?: string; // e.g. "Major" / "Minor" when one item has several lines
  notes: NotationNote[];
  barEvery?: number; // draw a barline after every N notes (one chord per bar)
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
]);

/**
 * Concert key → the alto's written key name, spelled readably (concert F → "D", F# → "Eb").
 * The single source for key names shown to the player, so text and notation can't disagree.
 */
export function writtenKeyName(concertKey: string, minor = false): string | null {
  if (!KEY_PATTERN.test(concertKey)) return null;
  const acc = concertKey[1] === '#' ? 1 : concertKey[1] === 'b' ? -1 : 0;
  const writtenPc = (((NATURAL_PC[concertKey[0]] + acc + 9) % 12) + 12) % 12;
  return (minor ? READABLE_MINOR_KEYS : READABLE_MAJOR_KEYS)[writtenPc];
}

// Lowest written note on alto sax (Bb3) — keep generated lines at or above it.
const LOWEST_WRITTEN = 3 * 12 + 10;

function spellNote(letterIndex: number, absolute: number): NotationNote {
  const pc = ((absolute % 12) + 12) % 12;
  const { letter, accidental } = spellPitchClass(letterIndex, pc);
  // Octave follows the letter, not the raw semitone count (B#3 is the same pitch as C4).
  const natural = NATURAL_PC[letter];
  const octave = Math.round((absolute - accidental - natural) / 12);
  return { key: `${letter.toLowerCase()}${ACCIDENTAL_SUFFIX[accidental] ?? ''}/${octave}`, accidental };
}

function noteName(n: NotationNote): string {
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
};

export function generateNotation(parsed: ParsedItem): NotationData {
  const rootLetterChar = parsed.concertRoot[0];
  const rootAccidentalChar = parsed.concertRoot.slice(1);
  const concertAccidental = rootAccidentalChar === '#' ? 1 : rootAccidentalChar === 'b' ? -1 : 0;
  const concertPc = (((NATURAL_PC[rootLetterChar] + concertAccidental) % 12) + 12) % 12;

  // Transpose up a major 6th (9 semitones) for Eb alto sax, then spell the written key the way
  // a player would read it — e.g. concert F# gives written Eb, not D# (which needs double sharps).
  const writtenPc = (concertPc + 9) % 12;
  const preferred = (MINOR_QUALITIES.has(parsed.quality) ? READABLE_MINOR_KEYS : READABLE_MAJOR_KEYS)[writtenPc];
  const writtenLetterIndex = LETTERS.indexOf(preferred[0]);
  const writtenRoot = spellPitchClass(writtenLetterIndex, writtenPc);

  // Written root in octave 4 (alto's comfortable middle register); a scale or arpeggio then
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
      writtenLabel: `II–V–I in ${writtenRootName} (${modeText}) · concert ${parsed.concertRoot}`,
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
    writtenLabel: `${writtenRootName} ${QUALITY_LABEL[parsed.quality]}${directionText} · concert ${parsed.concertRoot}`,
  };
}
