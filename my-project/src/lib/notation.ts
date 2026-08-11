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

export type ParsedItem = {
  concertRoot: string; // e.g. "Bb"
  quality: Quality;
  label: string; // human-readable, e.g. "Bb major scale"
};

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

export function parseTechniqueItem(topic: string): ParsedItem | null {
  // Strip the "(Eb sax)" annotation some topics carry — it's a reminder, not the root note.
  const cleaned = topic.replace(/\(\s*e\s*b\s*sax\s*\)/gi, '');
  const lower = cleaned.toLowerCase();

  const rootMatch = cleaned.match(/(?<![A-Za-z])([A-G])(#|b)?(?![A-Za-z])/);
  if (!rootMatch) return null;
  const concertRoot = rootMatch[1].toUpperCase() + (rootMatch[2] ?? '');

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

  return { concertRoot, quality, label: `${concertRoot} ${qualityLabel}` };
}

export type NotationData = {
  keys: string[]; // VexFlow key strings, e.g. "a/4", "c#/5"
  accidentals: number[]; // parallel array of accidental semitone offsets per key
  concertLabel: string;
  writtenLabel: string;
};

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
  const concertLetterIndex = LETTERS.indexOf(rootLetterChar);
  const concertAccidental = rootAccidentalChar === '#' ? 1 : rootAccidentalChar === 'b' ? -1 : 0;
  const concertPc = (((NATURAL_PC[rootLetterChar] + concertAccidental) % 12) + 12) % 12;

  // Transpose up a major 6th (9 semitones, +5 diatonic letter steps) for Eb alto sax.
  const writtenLetterIndex = (concertLetterIndex + 5) % 7;
  const writtenPc = (concertPc + 9) % 12;
  const writtenRoot = spellPitchClass(writtenLetterIndex, writtenPc);

  const baseOctave = 4;
  const rootAbsolute = baseOctave * 12 + writtenPc;

  const keys: string[] = [];
  const accidentals: number[] = [];

  if (parsed.quality === 'chromatic') {
    for (let semitone = 0; semitone <= 12; semitone++) {
      const absolute = rootAbsolute + semitone;
      const pc = ((absolute % 12) + 12) % 12;
      // Ascend using the written root's letter progression, picking the nearest sensible letter.
      const letterIndex = writtenLetterIndex + Math.round((semitone / 12) * 7);
      const { letter, accidental } = spellPitchClass(letterIndex, pc);
      const octave = Math.floor(absolute / 12);
      keys.push(`${letter.toLowerCase()}${ACCIDENTAL_SUFFIX[accidental] ?? ''}/${octave}`);
      accidentals.push(accidental);
    }
  } else {
    for (const { degree, alter } of DEGREE_PATTERNS[parsed.quality]) {
      const semitoneOffset = MAJOR_REF[degree - 1] + alter;
      const absolute = rootAbsolute + semitoneOffset;
      const pc = ((absolute % 12) + 12) % 12;
      const letterIndex = writtenLetterIndex + (degree - 1);
      const { letter, accidental } = spellPitchClass(letterIndex, pc);
      const octave = Math.floor(absolute / 12);
      keys.push(`${letter.toLowerCase()}${ACCIDENTAL_SUFFIX[accidental] ?? ''}/${octave}`);
      accidentals.push(accidental);
    }
  }

  const writtenRootName = `${writtenRoot.letter}${ACCIDENTAL_SUFFIX[writtenRoot.accidental] ?? ''}`;

  return {
    keys,
    accidentals,
    concertLabel: `${parsed.concertRoot} ${QUALITY_LABEL[parsed.quality]} (concert pitch)`,
    writtenLabel: `${writtenRootName} ${QUALITY_LABEL[parsed.quality]} (written for Eb alto sax)`,
  };
}
